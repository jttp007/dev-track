import type { DeploymentStatus } from '@devtrack/shared';
import type { Db, Prisma } from '../../platform/db.ts';

export const environments = (db: Db, workspaceId: string, projectId: string) => db.environment.findMany({ where: { workspaceId, projectId }, orderBy: [{ isProduction: 'desc' }, { name: 'asc' }] });
export const createEnvironment = (db: Db, data: Prisma.EnvironmentUncheckedCreateInput) => db.environment.create({ data });

export const tokens = (db: Db, workspaceId: string, projectId: string) => db.ingestionToken.findMany({ where: { workspaceId, projectId, revokedAt: null }, orderBy: { id: 'desc' } });
export const createToken = (db: Db, data: Prisma.IngestionTokenUncheckedCreateInput) => db.ingestionToken.create({ data });
export const findToken = (db: Db, workspaceId: string, id: string) => db.ingestionToken.findFirst({ where: { workspaceId, id, revokedAt: null } });
export const revokeToken = (db: Db, id: string, now: Date) => db.ingestionToken.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: now } });
export const usableToken = (db: Db, tokenHash: string) =>
  db.ingestionToken.findFirst({ where: { tokenHash, revokedAt: null }, include: { project: { select: { id: true, key: true, archivedAt: true, workspace: true } } } });
export const touchToken = (db: Db, id: string, now: Date) => db.ingestionToken.update({ where: { id }, data: { lastUsedAt: now } });

/** One report about a deployment at a time, so "started" and "finished" cannot overtake each other half-way. */
export const lock = (db: Db, key: string) => db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
export const findExternal = (db: Db, projectId: string, source: string, externalId: string) => db.deployment.findUnique({ where: { projectId_source_externalId: { projectId, source, externalId } } });
export const create = (db: Db, data: Prisma.DeploymentUncheckedCreateInput) => db.deployment.create({ data });
export const update = (db: Db, id: string, data: Prisma.DeploymentUncheckedUpdateInput) => db.deployment.update({ where: { id }, data });
export const addCommits = (db: Db, data: Prisma.DeploymentCommitCreateManyInput[]) => db.deploymentCommit.createMany({ data, skipDuplicates: true });
export const linkTasks = (db: Db, workspaceId: string, deploymentId: string, projectId: string, numbers: number[]) => db.$executeRaw`
  INSERT INTO deployment_tasks (workspace_id, deployment_id, task_id)
  SELECT workspace_id, ${deploymentId}::uuid, id FROM tasks WHERE workspace_id = ${workspaceId}::uuid AND project_id = ${projectId}::uuid AND number = ANY(${numbers}::int[])
  ON CONFLICT DO NOTHING`;

const include = {
  project: { select: { id: true, key: true, name: true } }, environment: { select: { id: true, name: true, isProduction: true } }, _count: { select: { commits: true, tasks: true } },
} satisfies Prisma.DeploymentInclude;
export type Row = Prisma.DeploymentGetPayload<{ include: typeof include }>;
export const list = (db: Db, where: Prisma.DeploymentWhereInput, take: number) => db.deployment.findMany({ where, include, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }], take });
/** The last successful deployment of each environment: what runs there now. */
export const running = async (db: Db, workspaceId: string) => {
  const ids = await db.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT ON (d.environment_id) d.id FROM deployments d JOIN projects p ON p.id = d.project_id
    WHERE d.workspace_id = ${workspaceId}::uuid AND d.status = 'SUCCEEDED' AND p.archived_at IS NULL ORDER BY d.environment_id, d.finished_at DESC, d.id DESC`;
  return db.deployment.findMany({ where: { workspaceId, id: { in: ids.map((r) => r.id) } }, include, orderBy: [{ project: { name: 'asc' } }, { environment: { isProduction: 'desc' } }, { environment: { name: 'asc' } }] });
};
export const find = (db: Db, workspaceId: string, id: string) =>
  db.deployment.findFirst({
    where: { workspaceId, id },
    include: {
      ...include, commits: { orderBy: { position: 'asc' }, select: { sha: true, committedAt: true, subject: true } },
      tasks: { select: { task: { select: { id: true, number: true, title: true, status: true, project: { select: { key: true } } } } }, orderBy: { task: { number: 'asc' } } },
    },
  });

/** Every production deployment that finished in the period. A released commit counts at the first successful deployment that contains it. */
export const production = (db: Db, workspaceId: string, projectId: string | null, from: Date, until: Date) =>
  db.$queryRaw<{ status: DeploymentStatus; finishedAt: Date; failureDetectedAt: Date | null; recoveredAt: Date | null }[]>`
  SELECT d.status::text AS status, d.finished_at AS "finishedAt", d.failure_detected_at AS "failureDetectedAt", d.recovered_at AS "recoveredAt"
  FROM deployments d JOIN environments e ON e.id = d.environment_id JOIN projects p ON p.id = d.project_id
  WHERE d.workspace_id = ${workspaceId}::uuid AND e.is_production AND p.archived_at IS NULL AND (${projectId}::uuid IS NULL OR d.project_id = ${projectId}::uuid)
    AND d.finished_at >= ${from} AND d.finished_at < ${until}`;
export const leadTimes = (db: Db, workspaceId: string, projectId: string | null, from: Date, until: Date) => db.$queryRaw<{ hours: number }[]>`
  WITH first AS (
    SELECT DISTINCT ON (d.project_id, c.sha) c.committed_at, d.finished_at
    FROM deployment_commits c JOIN deployments d ON d.id = c.deployment_id JOIN environments e ON e.id = d.environment_id JOIN projects p ON p.id = d.project_id
    WHERE d.workspace_id = ${workspaceId}::uuid AND e.is_production AND d.status = 'SUCCEEDED' AND p.archived_at IS NULL AND (${projectId}::uuid IS NULL OR d.project_id = ${projectId}::uuid)
    ORDER BY d.project_id, c.sha, d.finished_at
  )
  SELECT (extract(epoch FROM finished_at - committed_at) / 3600)::float8 AS hours FROM first WHERE finished_at >= ${from} AND finished_at < ${until}`;
