import { readFileSync } from 'node:fs';
import pg from 'pg';

/**
 * Builds the marts for tests, without Python. The SQL is the real one from data/sql; only the copying is a stand-in for data/etl,
 * which has its own tests (npm run test:data). Both read the same list of columns.
 */
const file = (name: string) => readFileSync(new URL(`../../../data/${name}`, import.meta.url), 'utf8');

/** `adminUrl` may create databases. The warehouse gets empty tables. */
export async function resetWarehouse(adminUrl: string, warehouseUrl: string) {
  const name = new URL(warehouseUrl).pathname.slice(1);
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  if (!(await admin.query('SELECT FROM pg_database WHERE datname = $1', [name])).rowCount) await admin.query(`CREATE DATABASE ${pg.escapeIdentifier(name)}`);
  await admin.end();
  const warehouse = new pg.Client({ connectionString: warehouseUrl });
  await warehouse.connect();
  await warehouse.query(`DROP SCHEMA IF EXISTS raw, staging, marts, etl CASCADE; ${file('setup/warehouse.sql')}`);
  await warehouse.end();
}

const sources: Record<string, { from?: string; where?: string }> = {
  workspaces: { where: 'id = ANY($1)' },
  deployment_commits: { where: 'deployment_id IN (SELECT id FROM deployments WHERE workspace_id = ANY($1))' },
  status_events: { from: "(SELECT *, entity_id AS task_id, coalesce(data->>'to', data->>'status') AS status FROM activity_events WHERE type IN ('task.created', 'task.status_changed')) e" },
};
/** Returns the rules that the data breaks. */
export async function buildMarts(sourceUrl: string, warehouseUrl: string, workspaceIds: string[]): Promise<{ rule: string }[]> {
  const tables = JSON.parse(file('etl/extract.json')) as Record<string, { columns: string[] }>;
  const [from, to] = [new pg.Client({ connectionString: sourceUrl }), new pg.Client({ connectionString: warehouseUrl })];
  await Promise.all([from.connect(), to.connect()]);
  try {
    for (const [name, { columns }] of Object.entries(tables)) {
      const source = sources[name] ?? {};
      const { rows: [row] } = await from.query<{ rows: string }>(`SELECT coalesce(json_agg(x), '[]')::text AS rows FROM (SELECT ${columns.join(', ')} FROM ${source.from ?? name} WHERE ${source.where ?? 'workspace_id = ANY($1)'}) x`, [workspaceIds]);
      await to.query(`TRUNCATE raw.${name}`);
      await to.query(`INSERT INTO raw.${name} (${columns.join(', ')}) SELECT ${columns.join(', ')} FROM json_populate_recordset(NULL::raw.${name}, $1)`, [row!.rows]);
    }
    await to.query(file('sql/1_staging.sql'));
    await to.query(file('sql/2_marts.sql'));
    const checks = await to.query<{ rule: string; broken: string }>(file('sql/3_checks.sql'));
    await to.query('INSERT INTO marts.refresh (extracted_at) VALUES (now()) ON CONFLICT (only_row) DO UPDATE SET extracted_at = excluded.extracted_at');
    return checks.rows.filter((c) => Number(c.broken));
  } finally {
    await Promise.all([from.end(), to.end()]);
  }
}
