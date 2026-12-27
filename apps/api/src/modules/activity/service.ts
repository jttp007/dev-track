import type { z } from 'zod';
import { addDays, startOfDay, type ActivityQuery, type EventType } from '@devtrack/shared';
import type { Ctx } from '../../platform/context.ts';
import { decodeCursor, encodeCursor, scopeOf } from '../../platform/cursor.ts';
import { db, type Tx } from '../../platform/db.ts';
import * as repo from './repository.ts';

export interface NewEvent {
  type: EventType;
  entity: { type: string; id: string; label: string };
  projectId?: string | null;
  data?: Record<string, unknown>;
}

/** The only way history is written: inside the transaction of the change it describes. */
export async function record(tx: Tx, ctx: Ctx, event: NewEvent) {
  const row = await repo.insert(tx, {
    workspaceId: ctx.workspace.id,
    projectId: event.projectId ?? null,
    type: event.type,
    entityType: event.entity.type,
    entityId: event.entity.id,
    entityLabel: event.entity.label,
    actorType: ctx.actor.type,
    actorId: ctx.actor.id,
    requestId: ctx.requestId,
    data: (event.data ?? {}) as object,
    occurredAt: ctx.now,
  });
  // Same transaction: the change, its history and the intention to publish exist together or not at all.
  if (!ctx.quiet) await repo.addToOutbox(tx, row.id);
  return row;
}

/** A published row has done its work after a week. The event itself stays. */
export const cleanOutbox = (now: Date) => repo.deletePublished(db, new Date(now.getTime() - 7 * 86_400_000));

export async function list(ctx: Ctx, query: z.output<typeof ActivityQuery>) {
  const { cursor, limit, ...filters } = query;
  const scope = scopeOf([ctx.workspace.id, 'activity', filters]);
  const beforeSeq = cursor ? BigInt(decodeCursor(scope, cursor)[0]!) : undefined;
  const zone = ctx.workspace.timeZone;
  const rows = await repo.list(db, ctx.workspace.id, {
    projectId: filters.projectId, entityId: filters.entityId, actorId: filters.actorId, type: filters.type && { in: filters.type }, seq: beforeSeq && { lt: beforeSeq },
    occurredAt: { gte: filters.from && startOfDay(filters.from, zone), lt: filters.to && startOfDay(addDays(filters.to, 1), zone) },
  }, limit + 1);
  return { items: await describeAll(ctx, rows.slice(0, limit)), nextCursor: rows.length > limit ? encodeCursor(scope, [String(rows[limit - 1]!.seq)]) : null };
}

/** The first events of one record, oldest first. */
export async function ofEntity(ctx: Ctx, entityId: string, limit: number) {
  const rows = await repo.ofEntity(db, ctx.workspace.id, entityId, limit + 1);
  return { items: await describeAll(ctx, rows.slice(0, limit)), truncated: rows.length > limit };
}

async function describeAll(ctx: Ctx, items: Awaited<ReturnType<typeof repo.list>>) {
  const unique = (ids: (string | null)[]) => [...new Set(ids.filter((id) => id !== null))];
  const [users, projects] = await Promise.all([
    repo.userNames(db, unique(items.map((e) => e.actorId))),
    repo.projectRefs(db, ctx.workspace.id, unique(items.map((e) => e.projectId))),
  ]);
  const names = new Map(users.map((u) => [u.id, u.name]));
  const refs = new Map(projects.map((p) => [p.id, p]));
  return items.map((e) => ({
    id: e.id, seq: String(e.seq), type: e.type, entityType: e.entityType, entityId: e.entityId, entityLabel: e.entityLabel,
    project: (e.projectId && refs.get(e.projectId)) || null,
    actor: { type: e.actorType, id: e.actorId, name: (e.actorId && names.get(e.actorId)) || (e.actorType === 'INTEGRATION' ? 'Integration' : 'DevTrack') },
    data: e.data as Record<string, unknown>,
    occurredAt: e.occurredAt,
  }));
}
