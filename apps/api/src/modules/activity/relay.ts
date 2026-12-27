import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import type { Message } from '../../platform/broker.ts';
import { config } from '../../platform/config.ts';
import { logger } from '../../platform/logger.ts';

const BATCH = 100;
const PAUSE = config.NODE_ENV === 'test' ? 50 : 500;

/**
 * Publishes the outbox. The advisory lock belongs to this one database connection, so only one worker publishes at a
 * time and another takes over as soon as the connection ends. A crash after publishing and before marking sends some
 * events twice, which consumers tolerate.
 */
export function startRelay(target: { connected(): boolean; publish(messages: Message[]): Promise<void> }): () => Promise<void> {
  let stopping = false;
  async function publishBatch(client: pg.Client): Promise<number> {
    const { rows } = await client.query<Message>(`
      SELECT e.id, e.seq::text, e.type, e.workspace_id AS "workspaceId", e.project_id AS "projectId",
        json_build_object('type', e.entity_type, 'id', e.entity_id, 'label', e.entity_label) AS entity,
        json_build_object('type', e.actor_type, 'id', e.actor_id) AS actor, e.request_id AS "requestId", e.data, e.occurred_at AS "occurredAt"
      FROM outbox_messages o JOIN activity_events e ON e.id = o.event_id
      WHERE o.published_at IS NULL ORDER BY e.seq LIMIT ${BATCH}`);
    if (!rows.length) return 0;
    await target.publish(rows);
    await client.query('UPDATE outbox_messages SET published_at = now() WHERE event_id = ANY($1::uuid[])', [rows.map((r) => r.id)]);
    for (const { id, type, requestId } of rows) logger.info({ eventId: id, type, requestId }, 'event published');
    return rows.length;
  }

  const running = (async () => {
    while (!stopping) {
      const client = new pg.Client({ connectionString: config.DATABASE_URL, connectionTimeoutMillis: 5000, keepAlive: true });
      client.on('error', () => undefined);
      try {
        await client.connect();
        const lock = async () => (await client.query<{ ok: boolean }>("SELECT pg_try_advisory_lock(hashtext('devtrack.outbox')) AS ok")).rows[0]!.ok;
        while (!stopping && !(await lock())) await sleep(PAUSE * 4);
        while (!stopping) if (!target.connected() || (await publishBatch(client)) < BATCH) await sleep(PAUSE);
      } catch (error) {
        logger.warn({ err: error }, 'outbox relay will try again');
        await sleep(PAUSE * 2);
      } finally {
        await client.end().catch(() => undefined);
      }
    }
  })();
  return async () => { stopping = true; await running; };
}
