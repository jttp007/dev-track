import { createHash } from 'node:crypto';
import type { Consumer, Message } from '../../platform/broker.ts';
import { db, transaction } from '../../platform/db.ts';
import { enqueue, type JobData } from '../../platform/jobs.ts';
import { localEmbeddings as embeddings } from './embed.ts';
import * as repo from './repository.ts';

const PART = 1000;
/** Long texts are cut between paragraphs. Every part repeats the title, so it can be understood alone. */
export function split(title: string, body: string): string[] {
  const parts: string[] = [];
  for (const paragraph of body.split(/\n\s*\n/).flatMap((p) => p.match(new RegExp(`[^]{1,${PART}}(?:\\s|$)|[^]{1,${PART}}`, 'g')) ?? [])) {
    if (parts.length && parts.at(-1)!.length + paragraph.length < PART) parts.push(`${parts.pop()}\n\n${paragraph.trim()}`);
    else parts.push(paragraph.trim());
  }
  return (parts.length ? parts : ['']).map((part) => `${title}\n${part}`.trim());
}
const partsOf = (r: repo.LiveRecord) => split([r.label, r.title].filter(Boolean).join(': '), r.body);
const hashOf = (parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

/** Brings the index entry of one record up to date with the record as it is now. The order of the calls does not matter. */
export async function indexRecord(workspaceId: string, ref: repo.Ref): Promise<'indexed' | 'unchanged' | 'removed'> {
  const [[record], known] = await Promise.all([repo.records(db, workspaceId, 'UTC', [ref]), repo.indexed(db, ref)]);
  if (!record) return (await repo.removeWithContent(db, ref)) ? 'removed' : 'unchanged';
  const parts = partsOf(record);
  const hash = hashOf(parts);
  if (known?.contentHash === hash && known.embeddingModel === embeddings.model) return 'unchanged';
  // Outside the transaction: another provider may need seconds.
  const vectors = await embeddings.embed(parts);
  await transaction(async (tx) => {
    await repo.lock(tx, ref);
    const [now] = await repo.records(tx, workspaceId, 'UTC', [ref]);
    // Somebody saved a newer text meanwhile. The job runs again and reads that one.
    if (!now || hashOf(partsOf(now)) !== hash) throw new Error('The record changed while it was indexed');
    await repo.removeChunks(tx, ref);
    await repo.addChunks(tx, record, hash, embeddings.model, parts.map((content, i) => ({ content, vector: vectors[i]! })));
  });
  return 'indexed';
}

/** Which record an event is about. */
export const refOf = (m: Pick<Message, 'type' | 'entity' | 'data'>): repo.Ref =>
  m.type.startsWith('comment.') ? { type: 'comment', id: String(m.data.commentId) } : { type: m.entity.type as repo.RecordType, id: m.entity.id };

/** An event only says that something changed. A job then reads the record, so a slow provider holds up nothing else. */
export const consumer: Consumer = {
  name: 'index', patterns: ['task.created', 'task.updated', 'task.archived', 'comment.*', 'milestone.*', 'sprint.created', 'sprint.updated', 'sprint.archived', 'project.*', 'deployment.*'],
  // The ID is the event's, not the record's: a finished job keeps its ID for a week, and a second edit must not be skipped.
  handle: async (message) => { await enqueue('index', `index:${message.id}`, { requestId: message.requestId, workspaceId: message.workspaceId, ...refOf(message) }); },
};
export const runIndexJob = async (data: JobData) => { await indexRecord(data.workspaceId!, { type: data.type as repo.RecordType, id: data.id! }); };

/**
 * Compares every record with its entry and repairs what is different: after the seed, a lost queue or a new embedding model.
 * shortcut: reads record by record, about a thousand per second here. Read in batches when an installation has hundreds of thousands.
 */
export async function reindexAll() {
  const refs = await repo.allRefs(db);
  const result = { indexed: 0, unchanged: 0, removed: await repo.removeOrphans(db) };
  for (let i = 0; i < refs.length; i += 8) for (const done of await Promise.all(refs.slice(i, i + 8).map((r) => indexRecord(r.workspaceId, r)))) result[done]++;
  return result;
}
