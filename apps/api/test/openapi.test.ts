import { expect, test } from 'vitest';
import { z } from 'zod';
import { routes } from '../src/routes.ts';
import { makeProject, makeSprint, makeTask, origin, owner } from './helpers.ts';

interface Doc { paths: Record<string, Record<string, { responses: Record<string, { content?: Record<string, { schema: object }> }> }>>; components: { schemas: Record<string, object> } }

test('the API document covers every route, and real answers match it', async () => {
  // Zod reads references from $defs, OpenAPI keeps them under components.
  const doc = JSON.parse((await (await fetch(`${origin}/openapi.json`)).text()).replaceAll('#/components/schemas/', '#/$defs/')) as Doc;
  expect(Object.values(doc.paths).flatMap((p) => Object.keys(p))).toHaveLength(routes.length);

  const c = await owner();
  const project = await makeProject(c);
  const task = await makeTask(c, project.id, { dueDate: '2027-01-01', estimate: 3 });
  const sprint = await makeSprint(c, project.id);
  const checks: [string, string][] = [
    ['tasks', '/tasks'], ['tasks/{id}', `/tasks/${task.id}`], ['projects', '/projects'], ['sprints/{id}', `/sprints/${sprint.id}`], ['overview', '/overview'], ['activity', '/activity'],
    ['members', '/members'], ['notifications', '/notifications'], ['search', '/search?q=task'],
  ];
  for (const [path, url] of checks) {
    const { schema } = doc.paths[`/api/v1/workspaces/{workspaceId}/${path}`]!.get!.responses['200']!.content!['application/json']!;
    // Read back from the published JSON, not from our own Zod objects.
    const published = z.fromJSONSchema({ ...schema, $defs: doc.components.schemas } as Parameters<typeof z.fromJSONSchema>[0]);
    const result = published.safeParse(await c.ok('GET', url));
    expect(result.error?.issues, path).toBeUndefined();
  }
  expect((await fetch(`${origin}/docs`)).status).toBe(200);
  expect((await fetch(`${origin}/docs/swagger-ui-bundle.js`)).status).toBe(200);
});
