import { today, type Ctx } from '../../platform/context.ts';
import { db, isUniqueViolation, toDay, transaction } from '../../platform/db.ts';
import { AppError, notFound, versionConflict } from '../../platform/errors.ts';
import * as activity from '../activity/service.ts';
import { requireMember } from '../workspaces/service.ts';
import * as repo from './repository.ts';

type Row = NonNullable<Awaited<ReturnType<typeof repo.find>>>;
const entity = (t: { id: string; name: string }) => ({ type: 'team', id: t.id, label: t.name });

function toDto(team: Row, counts: Awaited<ReturnType<typeof repo.counts>>) {
  const own = counts.find((c) => c.team_id === team.id);
  return {
    id: team.id, name: team.name, description: team.description, version: team.version, archivedAt: team.archivedAt,
    members: team.members.map((m) => m.member.user).sort((a, b) => a.name.localeCompare(b.name)),
    projectCount: own?.projects ?? 0, openTaskCount: own?.open_tasks ?? 0,
  };
}

export async function list(ctx: Ctx) {
  const [teams, counts] = await Promise.all([repo.list(db, ctx.workspace.id), repo.counts(db, ctx.workspace.id)]);
  return { items: teams.map((t) => toDto(t, counts)) };
}

export async function get(ctx: Ctx, id: string) {
  const [team, counts, projects, workload] = await Promise.all([
    repo.find(db, ctx.workspace.id, id), repo.counts(db, ctx.workspace.id), repo.projects(db, ctx.workspace.id, id), repo.workload(db, ctx.workspace.id, id, today(ctx)),
  ]);
  if (!team) throw notFound('Team');
  const dto = toDto(team, counts);
  return {
    ...dto,
    projects: projects.map((p) => ({ ...p, targetDate: toDay(p.targetDate) })),
    workload: dto.members.map((person) => {
      const own = workload.find((w) => w.user_id === person.id);
      return { person, open: own?.open ?? 0, overdue: own?.overdue ?? 0 };
    }),
  };
}

export async function create(ctx: Ctx, input: { name: string; description: string }) {
  const id = await transaction(async (tx) => {
    const team = await repo.create(tx, { workspaceId: ctx.workspace.id, ...input, createdAt: ctx.now, updatedAt: ctx.now });
    await activity.record(tx, ctx, { type: 'team.created', entity: entity(team) });
    return team.id;
  });
  return get(ctx, id);
}

async function requireLive(tx: Parameters<typeof repo.find>[0], ctx: Ctx, id: string) {
  const team = await repo.find(tx, ctx.workspace.id, id);
  if (!team || team.archivedAt) throw notFound('Team');
  return team;
}

export async function update(ctx: Ctx, id: string, { version, ...changes }: { name?: string; description?: string; version: number }) {
  await transaction(async (tx) => {
    const team = await requireLive(tx, ctx, id);
    if (!(await repo.update(tx, ctx.workspace.id, id, version, { ...changes, updatedAt: ctx.now })).count) throw versionConflict();
    await activity.record(tx, ctx, { type: 'team.updated', entity: entity({ ...team, name: changes.name ?? team.name }), data: { changes: Object.keys(changes) } });
  });
  return get(ctx, id);
}

export async function archive(ctx: Ctx, id: string) {
  await transaction(async (tx) => {
    const team = await requireLive(tx, ctx, id);
    if ((await repo.projects(tx, ctx.workspace.id, id)).length) {
      throw new AppError(409, 'invalid_transition', 'This team still has projects. Give them to another team first');
    }
    await repo.update(tx, ctx.workspace.id, id, team.version, { archivedAt: ctx.now, updatedAt: ctx.now });
    await activity.record(tx, ctx, { type: 'team.archived', entity: entity(team) });
  });
}

export async function addMember(ctx: Ctx, id: string, userId: string) {
  try {
    await transaction(async (tx) => {
      const team = await requireLive(tx, ctx, id);
      const person = await requireMember(tx, ctx, userId, 'userId');
      await repo.addMember(tx, ctx.workspace.id, id, userId);
      await activity.record(tx, ctx, { type: 'team.member_added', entity: entity(team), data: { member: { id: person.id, name: person.name } } });
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error; // Already in the team: the wanted result.
  }
  return get(ctx, id);
}

export async function removeMember(ctx: Ctx, id: string, userId: string) {
  await transaction(async (tx) => {
    const team = await requireLive(tx, ctx, id);
    const person = team.members.find((m) => m.userId === userId)?.member.user;
    if (!person) throw notFound('Team member');
    await repo.removeMember(tx, ctx.workspace.id, id, userId);
    await activity.record(tx, ctx, { type: 'team.member_removed', entity: entity(team), data: { member: person } });
  });
}

export const requireTeam = requireLive;
