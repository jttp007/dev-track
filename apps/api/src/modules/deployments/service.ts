import type { z } from 'zod';
import { addDays, startOfDay, type CreateEnvironment, type DeliveryQuery, type DeploymentDetail, type DeploymentQuery, type IngestDeployment } from '@devtrack/shared';
import { actingUser, type Ctx } from '../../platform/context.ts';
import { decodeCursor, encodeCursor, scopeOf } from '../../platform/cursor.ts';
import { db, isUniqueViolation, transaction, type Tx } from '../../platform/db.ts';
import { AppError, invalidField, invalidTransition, notFound } from '../../platform/errors.ts';
import * as activity from '../activity/service.ts';
import { hashToken, newToken } from '../auth/service.ts';
import { requireOpenProject } from '../projects/service.ts';
import { deliveryMetrics } from './metrics.ts';
import * as repo from './repository.ts';

const environmentDto = (e: { id: string; projectId: string; name: string; isProduction: boolean }) => ({ id: e.id, projectId: e.projectId, name: e.name, isProduction: e.isProduction });
export const listEnvironments = async (ctx: Ctx, projectId: string) => ({ items: (await repo.environments(db, ctx.workspace.id, projectId)).map(environmentDto) });
export async function createEnvironment(ctx: Ctx, input: z.output<typeof CreateEnvironment>) {
  try {
    return await transaction(async (tx) => {
      await requireOpenProject(tx, ctx, input.projectId);
      const row = await repo.createEnvironment(tx, { workspaceId: ctx.workspace.id, ...input, createdAt: ctx.now });
      await activity.record(tx, ctx, { type: 'environment.created', entity: { type: 'environment', id: row.id, label: row.name }, projectId: input.projectId, data: { isProduction: row.isProduction } });
      return environmentDto(row);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw invalidField('name', 'This project already has an environment with this name');
    throw error;
  }
}

const tokenDto = (t: { id: string; projectId: string; name: string; createdAt: Date; lastUsedAt: Date | null }) => ({ id: t.id, projectId: t.projectId, name: t.name, createdAt: t.createdAt, lastUsedAt: t.lastUsedAt });
export const listTokens = async (ctx: Ctx, projectId: string) => ({ items: (await repo.tokens(db, ctx.workspace.id, projectId)).map(tokenDto) });
export async function createToken(ctx: Ctx, input: { projectId: string; name: string }) {
  // The prefix lets secret scanners and people recognize a leaked token.
  const token = `dvt_${newToken()}`;
  return transaction(async (tx) => {
    await requireOpenProject(tx, ctx, input.projectId);
    const row = await repo.createToken(tx, { workspaceId: ctx.workspace.id, ...input, tokenHash: hashToken(token), createdById: actingUser(ctx), createdAt: ctx.now });
    await activity.record(tx, ctx, { type: 'token.created', entity: { type: 'token', id: row.id, label: row.name }, projectId: input.projectId });
    return { ...tokenDto(row), token };
  });
}
export async function revokeToken(ctx: Ctx, id: string) {
  await transaction(async (tx) => {
    const token = await repo.findToken(tx, ctx.workspace.id, id);
    if (!token || !(await repo.revokeToken(tx, id, ctx.now)).count) throw notFound('Token');
    await activity.record(tx, ctx, { type: 'token.revoked', entity: { type: 'token', id, label: token.name }, projectId: token.projectId });
  });
}

/** Turns a bearer token into a context that can act in one project only. */
export async function authenticateToken(header: string | undefined, requestId: string, now: Date): Promise<{ ctx: Ctx; project: { id: string; key: string } }> {
  const value = /^Bearer (dvt_[\w-]{20,100})$/.exec(header ?? '')?.[1];
  const token = value ? await repo.usableToken(db, hashToken(value)) : null;
  if (!token || token.project.archivedAt) throw new AppError(401, 'unauthenticated', 'The token is missing, wrong or revoked');
  if (now.getTime() - (token.lastUsedAt?.getTime() ?? 0) > 60_000) await repo.touchToken(db, token.id, now);
  const { id, slug, timeZone } = token.project.workspace;
  return { ctx: { requestId, now, actor: { type: 'INTEGRATION', id: token.id }, workspace: { id, slug, timeZone, role: 'VIEWER' } }, project: { id: token.project.id, key: token.project.key } };
}

const entity = (d: { id: string; commitSha: string }) => ({ type: 'deployment', id: d.id, label: d.commitSha.slice(0, 7) });

/** Saving the same report again changes nothing. A late "running" cannot undo a result that is already known. */
export async function ingest(ctx: Ctx, project: { id: string; key: string }, input: IngestDeployment) {
  const id = await transaction(async (tx) => {
    const environment = (await repo.environments(tx, ctx.workspace.id, project.id)).find((e) => e.name === input.environment);
    if (!environment) throw invalidField('environment', `This project has no environment "${input.environment}". An admin can add it`);
    await repo.lock(tx, `${project.id}:${input.source}:${input.externalId}`);
    const known = await repo.findExternal(tx, project.id, input.source, input.externalId);
    const { commits, environment: _, startedAt, finishedAt, ...rest } = input;
    const data = { ...rest, environmentId: environment.id, startedAt: new Date(startedAt), finishedAt: finishedAt ? new Date(finishedAt) : null, updatedAt: ctx.now };
    if (known && known.status !== 'RUNNING') return known.id;
    const row = known ? await repo.update(tx, known.id, data) : await repo.create(tx, { workspaceId: ctx.workspace.id, projectId: project.id, ...data, createdAt: ctx.now });
    await saveCommits(tx, ctx, project, row.id, commits);
    const event = { entity: entity(row), projectId: project.id };
    if (row.status === 'RUNNING' && !known) await activity.record(tx, ctx, { type: 'deployment.started', ...event, data: { environment: environment.name } });
    if (row.status !== 'RUNNING') await activity.record(tx, ctx, { type: 'deployment.finished', ...event, data: { environment: environment.name, status: row.status } });
    return row.id;
  });
  return get(ctx, id);
}

async function saveCommits(tx: Tx, ctx: Ctx, project: { id: string; key: string }, deploymentId: string, commits: IngestDeployment['commits']) {
  if (!commits.length) return;
  await repo.addCommits(tx, commits.map((c, position) => ({ deploymentId, position, sha: c.sha, committedAt: new Date(c.committedAt), subject: c.subject })));
  const keys = new RegExp(`\\b${project.key}-(\\d{1,9})\\b`, 'gi');
  const numbers = [...new Set(commits.flatMap((c) => [...c.subject.matchAll(keys)].map((m) => Number(m[1]))))];
  if (numbers.length) await repo.linkTasks(tx, ctx.workspace.id, deploymentId, project.id, numbers);
}

const toDto = (d: repo.Row) => ({
  id: d.id, project: d.project, environment: d.environment, source: d.source, workflowName: d.workflowName, runUrl: d.runUrl, commitSha: d.commitSha, status: d.status,
  startedAt: d.startedAt, finishedAt: d.finishedAt, failureDetectedAt: d.failureDetectedAt, recoveredAt: d.recoveredAt, commitCount: d._count.commits, taskCount: d._count.tasks,
});

export async function list(ctx: Ctx, query: z.output<typeof DeploymentQuery>) {
  const { cursor, limit, ...f } = query;
  const scope = scopeOf([ctx.workspace.id, 'deployments', f]);
  const [at, after] = cursor ? decodeCursor(scope, cursor) : [];
  const zone = ctx.workspace.timeZone;
  const rows = await repo.list(db, {
    workspaceId: ctx.workspace.id, projectId: f.projectId, project: { archivedAt: null }, status: f.status && { in: f.status }, environment: f.production === undefined ? undefined : { isProduction: f.production },
    tasks: f.taskId ? { some: { taskId: f.taskId } } : undefined,
    startedAt: { gte: f.from && startOfDay(f.from, zone), lt: f.to && startOfDay(addDays(f.to, 1), zone) },
    ...(at && after ? { OR: [{ startedAt: { lt: new Date(at) } }, { startedAt: new Date(at), id: { lt: after } }] } : {}),
  }, limit + 1);
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return { items: items.map(toDto), nextCursor: last && rows.length > limit ? encodeCursor(scope, [last.startedAt.toISOString(), last.id]) : null };
}

export const running = async (ctx: Ctx) => ({ items: (await repo.running(db, ctx.workspace.id)).map(toDto) });

export async function get(ctx: Ctx, id: string) {
  const row = await repo.find(db, ctx.workspace.id, id);
  if (!row) throw notFound('Deployment');
  return { ...toDto(row), steps: row.steps as DeploymentDetail['steps'], commits: row.commits, tasks: row.tasks.map(({ task }) => ({ id: task.id, key: `${task.project.key}-${task.number}`, title: task.title, status: task.status })) };
}

/** The release reached people and caused a problem there. */
export async function reportFailure(ctx: Ctx, id: string, detectedAt = ctx.now.toISOString()) {
  await transaction(async (tx) => {
    const row = await repo.find(tx, ctx.workspace.id, id);
    if (!row) throw notFound('Deployment');
    if (!row.environment.isProduction || row.status !== 'SUCCEEDED') throw invalidTransition('Only a successful production deployment can cause a problem for users');
    if (row.failureDetectedAt) throw invalidTransition('A problem is already recorded for this deployment');
    const at = new Date(detectedAt);
    if (at < row.finishedAt! || at > ctx.now) throw invalidField('detectedAt', 'Choose a time between the deployment and now');
    await repo.update(tx, id, { failureDetectedAt: at, updatedAt: ctx.now });
    await activity.record(tx, ctx, { type: 'deployment.failure_reported', entity: entity(row), projectId: row.projectId, data: { environment: row.environment.name } });
  });
  return get(ctx, id);
}
export async function reportRecovery(ctx: Ctx, id: string, recoveredAt = ctx.now.toISOString()) {
  await transaction(async (tx) => {
    const row = await repo.find(tx, ctx.workspace.id, id);
    if (!row) throw notFound('Deployment');
    if (!row.failureDetectedAt || row.recoveredAt) throw invalidTransition('There is no open problem on this deployment');
    const at = new Date(recoveredAt);
    if (at < row.failureDetectedAt || at > ctx.now) throw invalidField('recoveredAt', 'Choose a time between the start of the problem and now');
    await repo.update(tx, id, { recoveredAt: at, updatedAt: ctx.now });
    await activity.record(tx, ctx, { type: 'deployment.recovered', entity: entity(row), projectId: row.projectId, data: { environment: row.environment.name } });
  });
  return get(ctx, id);
}

export async function metrics(ctx: Ctx, { projectId, from, to }: z.output<typeof DeliveryQuery>) {
  const zone = ctx.workspace.timeZone;
  const range = [ctx.workspace.id, projectId ?? null, startOfDay(from, zone), startOfDay(addDays(to, 1), zone)] as const;
  const [rows, lead] = await Promise.all([repo.production(db, ...range), repo.leadTimes(db, ...range)]);
  return deliveryMetrics(rows, lead.map((l) => l.hours), from, to, zone);
}
