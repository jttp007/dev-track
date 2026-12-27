import pg from 'pg';

/** Empties the local development database. `npm run db:reset` then applies the migrations and the seed again. */
const url = new URL(process.env.MIGRATION_DATABASE_URL ?? '');
if (!['127.0.0.1', 'localhost'].includes(url.hostname) || process.env.NODE_ENV === 'production') throw new Error('Only a local development database can be reset');
const client = new pg.Client({ connectionString: url.href });
await client.connect();
await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT USAGE ON SCHEMA public TO devtrack_app;');
await client.end();
console.log('Database emptied');
