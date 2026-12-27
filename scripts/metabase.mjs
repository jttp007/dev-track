// Creates or updates the Metabase dashboards from data/metabase/*.json. Changes made by hand to these dashboards are replaced;
// save your own work under another name. (Metabase can export its content to files only in the paid edition.)
import { readdirSync, readFileSync } from 'node:fs';

const base = process.env.METABASE_URL ?? 'http://localhost:3030';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw new Error('This script uses development passwords. It only works with a local Metabase.');
// The only account of a tool that is open on this computer only.
const account = { email: 'admin@example.com', password: 'devtrack-metabase-1' };
let session = '';
const call = async (method, path, body) => {
  const response = await fetch(`${base}/api${path}`, { method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(session && { 'X-Metabase-Session': session }) }, signal: AbortSignal.timeout(60_000) });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
};

const properties = await call('GET', '/session/properties');
if (!properties['has-user-setup']) {
  await call('POST', '/setup', { token: properties['setup-token'], user: { first_name: 'DevTrack', last_name: 'Admin', site_name: 'DevTrack', ...account }, prefs: { site_name: 'DevTrack', allow_tracking: false } });
}
session = (await call('POST', '/session', { username: account.email, password: account.password })).id;

const listOf = (reply) => reply.data ?? reply;
const ensure = async (path, name, body) => listOf(await call('GET', path)).find((x) => x.name === name && !x.archived) ?? call('POST', path, { name, ...body });
const database = await ensure('/database', 'DevTrack analytics', {
  engine: 'postgres',
  details: { host: 'db', port: 5432, dbname: 'devtrack_analytics', user: 'devtrack_marts', password: 'devtrack_marts_dev', ssl: false, 'schema-filters-type': 'inclusion', 'schema-filters-patterns': 'marts' },
});
const collection = await ensure('/collection', 'DevTrack', {});
const existing = (await call('GET', `/collection/${collection.id}/items`)).data;

const day = (offset) => new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
const inputs = [{ name: 'project', label: 'Project', type: 'text', widget: 'string/=' }, { name: 'from', label: 'From', type: 'date', widget: 'date/single', default: day(181) }, { name: 'to', label: 'To', type: 'date', widget: 'date/single', default: day(0) }];

for (const file of readdirSync('data/metabase').filter((f) => f.endsWith('.json'))) {
  const { name, description, cards } = JSON.parse(readFileSync(`data/metabase/${file}`, 'utf8'));
  const dashcards = [];
  let [row, col, height] = [0, 0, 0];
  for (const card of cards) {
    const sql = card.sql.join('\n');
    const used = inputs.filter((i) => sql.includes(`{{${i.name}}}`));
    const tags = Object.fromEntries(used.map((i) => [i.name, { id: `${file}-${i.name}`, name: i.name, 'display-name': i.label, type: i.type, ...(i.default && { default: i.default, required: true }) }]));
    // Titles repeat between dashboards, for example "Production releases", so the stored name carries the dashboard.
    const body = { name: `${name}: ${card.name}`, display: card.display, visualization_settings: card.settings ?? {}, collection_id: collection.id, dataset_query: { type: 'native', database: database.id, native: { query: sql, 'template-tags': tags } } };
    const old = existing.find((x) => x.model === 'card' && x.name === body.name);
    const { id } = old ? await call('PUT', `/card/${old.id}`, body) : await call('POST', '/card', body);
    const result = await call('POST', `/card/${id}/query`, {});
    if (result.status !== 'completed') throw new Error(`"${body.name}" does not work: ${result.error}`);
    const [width, cardHeight] = card.size;
    if (col + width > 24) [row, col, height] = [row + height, 0, 0];
    dashcards.push({ id: -dashcards.length - 1, card_id: id, row, col, size_x: width, size_y: cardHeight, visualization_settings: { 'card.title': card.name }, parameter_mappings: used.map((i) => ({ card_id: id, parameter_id: i.name, target: ['variable', ['template-tag', i.name]] })) });
    col += width;
    height = Math.max(height, cardHeight);
  }
  const parameters = inputs.map((i) => ({ id: i.name, name: i.label, slug: i.name, type: i.widget, ...(i.default && { default: i.default }) }));
  const old = existing.find((x) => x.model === 'dashboard' && x.name === name);
  const dashboard = old ?? await call('POST', '/dashboard', { name, description, collection_id: collection.id });
  await call('PUT', `/dashboard/${dashboard.id}`, { name, description, parameters, dashcards });
  console.log(`${name}: ${base}/dashboard/${dashboard.id} (${cards.length} cards, each one tried)`);
}
