import type { Db, Prisma } from '../../platform/db.ts';

const people = { members: { include: { member: { include: { user: { select: { id: true, name: true } } } } } } } satisfies Prisma.TeamInclude;

export const list = (db: Db, workspaceId: string) =>
  db.team.findMany({ where: { workspaceId, archivedAt: null }, include: people, orderBy: { name: 'asc' } });
export const find = (db: Db, workspaceId: string, id: string) => db.team.findFirst({ where: { workspaceId, id }, include: people });
export const create = (db: Db, data: Prisma.TeamUncheckedCreateInput) => db.team.create({ data });
export const update = (db: Db, workspaceId: string, id: string, version: number, data: Prisma.TeamUncheckedUpdateManyInput) =>
  db.team.updateMany({ where: { workspaceId, id, version }, data: { ...data, version: { increment: 1 } } });
export const addMember = (db: Db, workspaceId: string, teamId: string, userId: string) => db.teamMember.create({ data: { workspaceId, teamId, userId } });
export const removeMember = (db: Db, workspaceId: string, teamId: string, userId: string) => db.teamMember.deleteMany({ where: { workspaceId, teamId, userId } });

export const counts = (db: Db, workspaceId: string) =>
  db.$queryRaw<{ team_id: string; projects: number; open_tasks: number }[]>`
    SELECT p.team_id, count(DISTINCT p.id)::int AS projects,
           count(t.id) FILTER (WHERE t.status NOT IN ('DONE', 'CANCELED') AND t.archived_at IS NULL)::int AS open_tasks
    FROM projects p LEFT JOIN tasks t ON t.project_id = p.id
    WHERE p.workspace_id = ${workspaceId}::uuid AND p.archived_at IS NULL AND p.team_id IS NOT NULL
    GROUP BY p.team_id`;

export const projects = (db: Db, workspaceId: string, teamId: string) =>
  db.project.findMany({ where: { workspaceId, teamId, archivedAt: null }, select: { id: true, key: true, name: true, status: true, targetDate: true }, orderBy: { name: 'asc' } });

export const workload = (db: Db, workspaceId: string, teamId: string, today: string) =>
  db.$queryRaw<{ user_id: string; open: number; overdue: number }[]>`
    SELECT t.assignee_id AS user_id, count(*)::int AS open, count(*) FILTER (WHERE t.due_date < ${today}::date)::int AS overdue
    FROM tasks t JOIN projects p ON p.id = t.project_id
    WHERE t.workspace_id = ${workspaceId}::uuid AND p.team_id = ${teamId}::uuid AND p.archived_at IS NULL
      AND t.assignee_id IS NOT NULL AND t.archived_at IS NULL AND t.status NOT IN ('DONE', 'CANCELED')
    GROUP BY t.assignee_id`;
