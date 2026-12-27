import type { Ctx } from '../../platform/context.ts';
import { db } from '../../platform/db.ts';
import * as repo from './repository.ts';

/** Every word must match the beginning of a word in the text, so results appear while typing. */
export const toTsQuery = (q: string) => q.split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 10).map((word) => `${word}:*`).join(' & ');

export async function search(ctx: Ctx, q: string) {
  const ws = ctx.workspace.id;
  const tsquery = toTsQuery(q);
  if (!tsquery) return { projects: [], tasks: [] };
  const key = /^(?:([a-z][a-z0-9]*)-)?(\d{1,9})$/i.exec(q);
  const [projects, byKey, byText, byComment] = await Promise.all([
    repo.projects(db, ws, tsquery), key ? repo.byKey(db, ws, key[1]?.toUpperCase() ?? null, Number(key[2])) : [], repo.tasks(db, ws, tsquery), repo.tasksByComment(db, ws, tsquery),
  ]);
  const seen = new Set<string>();
  const tasks = [
    ...byKey.map((t) => ({ ...t, match: 'key' as const })), ...byText.map((t) => ({ ...t, match: 'text' as const })), ...byComment.map((t) => ({ ...t, match: 'comment' as const })),
  ].filter((t) => !seen.has(t.id) && seen.add(t.id));
  return { projects, tasks: tasks.slice(0, 12) };
}
