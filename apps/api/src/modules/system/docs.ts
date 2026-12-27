import { fileURLToPath } from 'node:url';
import express, { type Router } from 'express';
import { z } from 'zod';
import * as contracts from '@devtrack/shared';
import type { Route } from '../../platform/http.ts';

const names = new Map<unknown, string>(Object.entries(contracts).filter(([, value]) => value instanceof z.ZodType).map(([name, value]) => [value, name]));
type Json = Record<string, unknown>;
const schemaOf = (schema: z.ZodType, io: 'input' | 'output') => {
  const { $schema: _, ...json } = z.toJSONSchema(schema, { io, unrepresentable: 'any' });
  return json as Json;
};

/** Built from the same declarations that serve the requests, so the document cannot fall behind the code. */
export function openApi(routes: Route[]) {
  const schemas: Json = {};
  const responseSchema = (schema: z.ZodType) => {
    const name = names.get(schema);
    if (!name) return schemaOf(schema, 'output');
    schemas[name] ??= schemaOf(schema, 'output');
    return { $ref: `#/components/schemas/${name}` };
  };
  const parameters = (schema: z.ZodType | undefined, place: 'path' | 'query') => {
    if (!schema) return [];
    const { properties = {}, required = [] } = schemaOf(schema, 'input') as { properties?: Json; required?: string[] };
    return Object.entries(properties).map(([name, s]) => ({ name, in: place, required: place === 'path' || required.includes(name), schema: s }));
  };
  const problem = { description: 'The request was refused. `code` says why', content: { 'application/problem+json': { schema: responseSchema(contracts.Problem) } } };
  const paths: Record<string, Json> = {};
  for (const r of routes) {
    const status = r.contentType ? 200 : r.response ? (r.status ?? 200) : 204;
    const content = r.contentType ? { [r.contentType]: { schema: { type: 'string' } } } : r.response && { 'application/json': { schema: responseSchema(r.response) } };
    (paths[`/api/v1${r.path.replace(/:(\w+)/g, '{$1}')}`] ??= {})[r.method] = {
      tags: [r.tag], summary: r.summary, description: r.access === 'public' ? 'No sign-in needed.' : r.access === 'token' ? 'For machines with an ingestion token.' : r.access === 'user' ? 'For any signed-in person.' : `Lowest role: ${r.access.toLowerCase()}.`,
      security: r.access === 'public' ? [] : [{ [r.access === 'token' ? 'token' : 'session']: [] }],
      parameters: [
        ...parameters(r.params, 'path'), ...parameters(r.query, 'query'),
        ...(r.method === 'get' || r.access === 'token' ? [] : [{ name: 'X-Requested-With', in: 'header', required: true, schema: { const: 'devtrack' } }]),
      ],
      requestBody: r.body && { required: true, content: { 'application/json': { schema: schemaOf(r.body, 'input') } } },
      responses: { [status]: { description: 'Success', content }, default: problem },
    };
  }
  return {
    openapi: '3.1.1', info: { title: 'DevTrack API', version: '1', description: 'Conventions for errors, lists and concurrent edits are in docs/api-conventions.md.' },
    paths, components: { schemas, securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'devtrack_session' }, token: { type: 'http', scheme: 'bearer' } } },
  };
}

export function docs(routes: Route[]): Router {
  const document = JSON.stringify(openApi(routes));
  const router = express.Router();
  router.get('/openapi.json', (_req, res) => void res.type('json').send(document));
  // The package's own start page loads an example API, so these two files replace it.
  router.get('/docs/start.js', (_req, res) => void res.type('js').send("SwaggerUIBundle({ url: '/openapi.json', dom_id: '#ui', supportedSubmitMethods: [] });"));
  router.get('/docs', (_req, res) => void res.type('html').send(
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>DevTrack API</title><link rel="stylesheet" href="/docs/swagger-ui.css"><div id="ui"></div><script src="/docs/swagger-ui-bundle.js"></script><script src="/docs/start.js"></script></html>',
  ));
  router.use('/docs', express.static(fileURLToPath(new URL('.', import.meta.resolve('swagger-ui-dist/package.json'))), { index: false }));
  return router;
}
