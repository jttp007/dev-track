import pg from 'pg';
import { buildMarts, resetWarehouse } from './marts.ts';

/** Marts for the browser tests, from the demonstration data. */
const [source, warehouse] = [process.env.MIGRATION_DATABASE_URL!, process.env.ANALYTICS_DATABASE_URL!];
await resetWarehouse(source, warehouse);
const client = new pg.Client({ connectionString: source });
await client.connect();
const { rows } = await client.query<{ id: string }>('SELECT id FROM workspaces');
await client.end();
const broken = await buildMarts(source, warehouse, rows.map((r) => r.id));
if (broken.length) throw new Error(`Checks failed: ${JSON.stringify(broken)}`);
