import type { SourceType } from '@devtrack/shared';
import { Prisma, type Db } from '../../platform/db.ts';

export type RecordType = Exclude<SourceType, 'event' | 'metric'>;
export interface Ref { type: RecordType; id: string }
/** A record as it is now. `title` and `body` were written by people; `fields` are its other columns. */
export interface LiveRecord extends Ref { workspaceId: string; projectId: string; projectKey: string; label: string; title: string; body: string; link: string; fields: Record<string, string | number> }

/**
 * Everything the assistant may find, and nothing that is archived or deleted. Search and answers both read this list,
 * so a removed text is gone at once, even while its index entry still exists.
 */
const live = (zone: string) => {
  const day = (column: string) => Prisma.sql`to_char(${Prisma.raw(column)} AT TIME ZONE ${zone}, 'YYYY-MM-DD')`;
  return Prisma.sql`(
  SELECT 'task' AS type, t.id, t.workspace_id, t.project_id, p.key AS project_key, p.key || '-' || t.number AS label, t.title, t.description AS body, '/tasks/' || p.key || '-' || t.number AS link,
    jsonb_build_object('status', t.status, 'priority', t.priority, 'type', t.type, 'points', t.estimate, 'assignee', u.name, 'milestone', m.name, 'sprint', s.name, 'due', t.due_date::text, 'created', ${day('t.created_at')}, 'finished', ${day('t.completed_at')}) AS fields
  FROM tasks t JOIN projects p ON p.id = t.project_id LEFT JOIN users u ON u.id = t.assignee_id LEFT JOIN milestones m ON m.id = t.milestone_id LEFT JOIN sprints s ON s.id = t.sprint_id
  WHERE t.archived_at IS NULL AND p.archived_at IS NULL
  UNION ALL
  SELECT 'comment', c.id, c.workspace_id, t.project_id, p.key, 'Comment on ' || p.key || '-' || t.number, '', regexp_replace(c.body, '@\\[([^\\]]+)\\]\\([0-9a-f-]+\\)', '@\\1', 'g'), '/tasks/' || p.key || '-' || t.number,
    jsonb_build_object('author', u.name, 'written', ${day('c.created_at')})
  FROM comments c JOIN tasks t ON t.id = c.task_id JOIN projects p ON p.id = t.project_id JOIN users u ON u.id = c.author_id
  WHERE c.deleted_at IS NULL AND t.archived_at IS NULL AND p.archived_at IS NULL
  UNION ALL
  SELECT 'milestone', m.id, m.workspace_id, m.project_id, p.key, 'Milestone in ' || p.key, m.name, m.description, '/projects/' || p.key || '/milestones',
    jsonb_build_object('due', m.due_date::text, 'completed', ${day('m.completed_at')}, 'tasks', (SELECT count(*) FROM tasks t WHERE t.milestone_id = m.id AND t.archived_at IS NULL AND t.status <> 'CANCELED'),
      'done', (SELECT count(*) FROM tasks t WHERE t.milestone_id = m.id AND t.archived_at IS NULL AND t.status = 'DONE'))
  FROM milestones m JOIN projects p ON p.id = m.project_id WHERE m.archived_at IS NULL AND p.archived_at IS NULL
  UNION ALL
  SELECT 'sprint', s.id, s.workspace_id, s.project_id, p.key, 'Sprint in ' || p.key, s.name, s.goal, '/sprints/' || s.id, jsonb_build_object('state', s.state, 'starts', s.starts_on::text, 'ends', s.ends_on::text)
  FROM sprints s JOIN projects p ON p.id = s.project_id WHERE s.archived_at IS NULL AND p.archived_at IS NULL
  UNION ALL
  SELECT 'project', p.id, p.workspace_id, p.id, p.key, 'Project ' || p.key, p.name, p.description, '/projects/' || p.key, jsonb_build_object('projectStatus', p.status, 'starts', p.start_date::text, 'target', p.target_date::text)
  FROM projects p WHERE p.archived_at IS NULL
  UNION ALL
  SELECT 'deployment', d.id, d.workspace_id, d.project_id, p.key, p.key || ' release ' || left(d.commit_sha, 7), d.workflow_name,
    coalesce((SELECT string_agg(k.subject, E'\n' ORDER BY k.committed_at) FROM deployment_commits k WHERE k.deployment_id = d.id), ''), '/deployments/' || d.id,
    jsonb_build_object('environment', e.name, 'result', d.status, 'started', ${day('d.started_at')}, 'finished', ${day('d.finished_at')}, 'problem', ${day('d.failure_detected_at')}, 'recovered', ${day('d.recovered_at')})
  FROM deployments d JOIN projects p ON p.id = d.project_id JOIN environments e ON e.id = d.environment_id WHERE p.archived_at IS NULL
)`;
};
const columns = Prisma.sql`r.type, r.id, r.workspace_id AS "workspaceId", r.project_id AS "projectId", r.project_key AS "projectKey", r.label, r.title, r.body, r.link, jsonb_strip_nulls(r.fields) AS fields`;

/** In the order of `refs`. Records that are gone, or that belong to another workspace, are missing. */
export async function records(db: Db, workspaceId: string, zone: string, refs: Ref[]): Promise<LiveRecord[]> {
  if (!refs.length) return [];
  const rows = await db.$queryRaw<LiveRecord[]>`SELECT ${columns} FROM ${live(zone)} r WHERE r.workspace_id = ${workspaceId}::uuid AND r.id = ANY(${refs.map((r) => r.id)}::uuid[])`;
  return refs.flatMap((ref) => rows.find((r) => r.id === ref.id && r.type === ref.type) ?? []);
}
export const byLabel = (db: Db, workspaceId: string, zone: string, keys: string[]) =>
  db.$queryRaw<LiveRecord[]>`SELECT ${columns} FROM ${live(zone)} r WHERE r.workspace_id = ${workspaceId}::uuid AND r.type = 'task' AND r.label = ANY(${keys})`;
/** The newest comments of these tasks: reasons and decisions are often there, in words that the question does not use. */
export const commentsOn = (db: Db, workspaceId: string, taskIds: string[], take: number) => db.$queryRaw<Ref[]>`
  SELECT 'comment' AS type, id FROM comments WHERE workspace_id = ${workspaceId}::uuid AND task_id = ANY(${taskIds}::uuid[]) AND deleted_at IS NULL ORDER BY id DESC LIMIT ${take}`;
export const allRefs = (db: Db) => db.$queryRaw<(Ref & { workspaceId: string })[]>`SELECT type, id, workspace_id AS "workspaceId" FROM ${live('UTC')} r ORDER BY id`;

export interface SearchInput { workspaceId: string; question: string; vector: number[]; model: string; projectId: string | null; types: RecordType[] | null; limit: number }
/** `both`: rank by meaning and rank by words, joined (reciprocal rank fusion). The other two exist to measure what each half adds. */
export type SearchMode = 'both' | 'vector' | 'words';
export const search = (db: Db, q: SearchInput, mode: SearchMode = 'both') => {
  // The workspace is part of the search itself. Only records that are gone since the last index job are filtered afterwards.
  const mine = Prisma.sql`c.workspace_id = ${q.workspaceId}::uuid AND c.embedding_model = ${q.model}
    AND (${q.projectId}::uuid IS NULL OR c.project_id = ${q.projectId}::uuid) AND (${q.types}::text[] IS NULL OR c.source_type = ANY(${q.types}::text[]))`;
  return db.$queryRaw<(Ref & { distance: number | null; matched: number })[]>`
  WITH asked AS MATERIALIZED (SELECT string_agg(quote_literal(w), ' | ')::tsquery AS any_word, array_agg(quote_literal(w)::tsquery) AS each_word FROM unnest(tsvector_to_array(to_tsvector('english', ${q.question}))) w),
  near AS (
    SELECT c.source_type AS type, c.source_id AS id, min(c.embedding <=> ${JSON.stringify(q.vector)}::vector) AS distance
    FROM ai_chunks c WHERE ${mine} GROUP BY 1, 2 ORDER BY 3, 2 LIMIT 50
  ),
  alike AS (
    SELECT c.source_type AS type, c.source_id AS id, max((SELECT count(*) FROM unnest(asked.each_word) w WHERE t.words @@ w))::int AS matched, max(ts_rank_cd(t.words, asked.any_word, 1)) AS weight
    FROM asked CROSS JOIN ai_chunks c CROSS JOIN LATERAL (SELECT to_tsvector('english', c.content) AS words) t
    WHERE ${mine} AND to_tsvector('english', c.content) @@ asked.any_word GROUP BY 1, 2 ORDER BY 3 DESC, 4 DESC, 2 LIMIT 50
  ),
  ranked AS (
    SELECT type, id, n.distance, coalesce(a.matched, 0) AS matched, n.place AS by_vector, a.place AS by_words
    FROM (SELECT *, rank() OVER (ORDER BY distance) AS place FROM near) n FULL JOIN (SELECT *, rank() OVER (ORDER BY matched DESC, weight DESC) AS place FROM alike) a USING (type, id)
  )
  SELECT k.type, k.id, k.distance, k.matched FROM ranked k JOIN ${live('UTC')} r ON r.type = k.type AND r.id = k.id AND r.workspace_id = ${q.workspaceId}::uuid
  WHERE ${mode} = 'both' OR CASE ${mode} WHEN 'vector' THEN by_vector ELSE by_words END IS NOT NULL
  ORDER BY CASE ${mode} WHEN 'vector' THEN 1.0 / by_vector WHEN 'words' THEN 1.0 / by_words ELSE coalesce(1.0 / (60 + by_vector), 0) + coalesce(1.0 / (60 + by_words), 0) END DESC, k.id
  LIMIT ${q.limit}`;
};

export const indexed = (db: Db, ref: Ref) => db.aiChunk.findFirst({ where: { sourceType: ref.type, sourceId: ref.id }, select: { contentHash: true, embeddingModel: true } });
/** One writer per record at a time. */
export const lock = (db: Db, ref: Ref) => db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${ref.type}:${ref.id}`}, 0))`;
export const removeChunks = (db: Db, ref: Ref) => db.aiChunk.deleteMany({ where: { sourceType: ref.type, sourceId: ref.id } });
/** A project that is gone takes everything in it along, and a task its comments. They would take places in the search from living records. */
export const removeWithContent = (db: Db, ref: Ref) => db.$executeRaw`
  DELETE FROM ai_chunks WHERE (source_type = ${ref.type} AND source_id = ${ref.id}::uuid) OR (${ref.type} = 'project' AND project_id = ${ref.id}::uuid)
    OR (${ref.type} = 'task' AND source_type = 'comment' AND source_id IN (SELECT id FROM comments WHERE task_id = ${ref.id}::uuid))`;
export const addChunks = (db: Db, record: LiveRecord, hash: string, model: string, parts: { content: string; vector: number[] }[]) => db.$executeRaw`
  INSERT INTO ai_chunks (id, workspace_id, project_id, source_type, source_id, part, content, content_hash, embedding_model, embedding)
  SELECT uuidv7(), ${record.workspaceId}::uuid, ${record.projectId}::uuid, ${record.type}, ${record.id}::uuid, (p->>'part')::int, p->>'content', ${hash}, ${model}, (p->>'vector')::vector
  FROM jsonb_array_elements(${JSON.stringify(parts.map((p, part) => ({ part, content: p.content, vector: JSON.stringify(p.vector) })))}::jsonb) p`;
/** Entries of records that are archived or deleted. */
export const removeOrphans = (db: Db) => db.$executeRaw`DELETE FROM ai_chunks c WHERE NOT EXISTS (SELECT FROM ${live('UTC')} r WHERE r.type = c.source_type AND r.id = c.source_id)`;

// Conversations. Every query names the person: nobody else can open them, whatever their role.

const conversation = { id: true, title: true, updatedAt: true } as const;
export const conversations = (db: Db, workspaceId: string, userId: string) => db.aiConversation.findMany({ where: { workspaceId, userId }, select: conversation, orderBy: { updatedAt: 'desc' }, take: 50 });
export const findConversation = (db: Db, workspaceId: string, userId: string, id: string) =>
  db.aiConversation.findFirst({ where: { workspaceId, userId, id }, select: { ...conversation, messages: { orderBy: { id: 'asc' } } } });
export const createConversation = (db: Db, data: Prisma.AiConversationUncheckedCreateInput) => db.aiConversation.create({ data, select: conversation });
export const touchConversation = (db: Db, id: string, at: Date) => db.aiConversation.update({ where: { id }, data: { updatedAt: at }, select: conversation });
export const removeConversation = (db: Db, workspaceId: string, userId: string, id: string) => db.aiConversation.deleteMany({ where: { workspaceId, userId, id } });
export const addMessage = (db: Db, data: Prisma.AiMessageUncheckedCreateInput) => db.aiMessage.create({ data });

export const settings = (db: Db, workspaceId: string) => db.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { name: true, aiExternal: true, aiDailyTokenLimit: true } });
export const saveSettings = (db: Db, workspaceId: string, data: { aiExternal?: boolean; aiDailyTokenLimit?: number }) => db.workspace.update({ where: { id: workspaceId }, data, select: { name: true } });
export const tokensOn = async (db: Db, workspaceId: string, day: Date) => (await db.aiUsage.findUnique({ where: { workspaceId_day: { workspaceId, day } } }))?.tokens ?? 0;
export const addTokens = (db: Db, workspaceId: string, day: Date, tokens: number) =>
  db.$executeRaw`INSERT INTO ai_usage (workspace_id, day, tokens) VALUES (${workspaceId}::uuid, ${day}, ${tokens}) ON CONFLICT (workspace_id, day) DO UPDATE SET tokens = ai_usage.tokens + excluded.tokens`;
