import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, test } from 'vitest';
import type { Comment, Milestone, Problem, TeamDetail } from '@devtrack/shared';
import { routes } from '../src/routes.ts';
import { ask, Client, join, makeProject, makeSprint, makeTask, origin, owner, password, signUp } from './helpers.ts';

let boss: Client;
let stranger: Client;
/** One real record of each kind in the first workspace, by the path segment before `:id`. */
let ids: Record<string, string>;
/** Valid bodies, so a request reaches the lookup instead of stopping at validation. */
let bodies: Record<string, object>;

beforeAll(async () => {
  [boss, stranger] = await Promise.all([owner(), owner()]);
  const project = await makeProject(boss);
  const task = await makeTask(boss, project.id);
  const sprint = await makeSprint(boss, project.id);
  const milestone = await boss.ok<Milestone>('POST', '/milestones', { projectId: project.id, name: 'Beta' });
  const team = await boss.ok<TeamDetail>('POST', '/teams', { name: 'Core' });
  const comment = await boss.ok<Comment>('POST', `/tasks/${task.id}/comments`, { body: 'Secret words' });
  const invitation = await boss.ok<{ id: string }>('POST', '/invitations', { email: 'new@example.com', role: 'MEMBER' });
  const report = await boss.ok<{ id: string }>('POST', '/reports', { projectId: project.id, from: '2026-12-01', to: '2026-12-31' });
  await boss.ok('POST', '/environments', { projectId: project.id, name: 'production', isProduction: true });
  const token = await boss.ok<{ id: string; token: string }>('POST', '/ingestion-tokens', { projectId: project.id, name: 'CI' });
  const deployment = (await new Client().send<{ id: string }>('POST', '/ingest/deployments', {
    environment: 'production', source: 'test', externalId: '1', commitSha: 'abcdef0', workflowName: 'Deploy', status: 'SUCCEEDED', startedAt: '2026-12-01T10:00:00Z', finishedAt: '2026-12-01T10:05:00Z',
  }, { Authorization: `Bearer ${token.token}` })).body;
  const { conversation } = await ask(boss, { question: 'What is overdue?' });
  ids = { conversations: conversation.id, projects: project.id, tasks: task.id, sprints: sprint.id, milestones: milestone.id, teams: team.id, comments: comment.id, invitations: invitation.id, members: boss.me.id, reports: report.id, deployments: deployment.id, 'ingestion-tokens': token.id };
  bodies = {
    'patch projects': { name: 'Mine', version: 1 }, 'patch tasks': { title: 'Mine', version: 1 }, 'patch sprints': { name: 'Mine', version: 1 }, 'patch milestones': { name: 'Mine', version: 1 },
    'patch teams': { name: 'Mine', version: 1 }, 'patch comments': { body: 'Mine' }, 'patch members': { role: 'VIEWER' },
    'post tasks/move': { status: 'DONE', afterTaskId: null, version: 1 }, 'post tasks/comments': { body: 'Hi' }, 'post sprints/start': { version: 1 },
    'post sprints/complete': { version: 1, moveOpenTasksTo: null }, 'post teams/members': { userId: boss.me.id }, 'post deployments/failure': {}, 'post deployments/recovery': {},
  };
});

const fill = (path: string, ws: string) =>
  path.replace(':workspaceId', ws).replace(/([a-z-]+)\/:id/, (_, kind: string) => {
    if (!ids[kind]) throw new Error(`Add a "${kind}" record to this test, so its routes are checked for isolation`);
    return `${kind}/${ids[kind]}`;
  }).replace(':userId', boss.me.id);

describe('every route', () => {
  test('answers 401 without a session unless it is public', async () => {
    const publicRoutes = routes.filter((r) => r.access === 'public').map((r) => r.path).sort();
    expect(publicRoutes).toEqual(['/auth/sign-in', '/auth/sign-up', '/invitations/preview']);
    for (const r of routes.filter((r) => r.access !== 'public')) {
      const reply = await new Client().send(r.method.toUpperCase(), fill(r.path, boss.ws));
      expect(reply.status, `${r.method} ${r.path}`).toBe(401);
    }
  });

  test('hides a workspace from people who do not belong to it', async () => {
    for (const r of routes.filter((r) => r.path.includes(':workspaceId'))) {
      const reply = await stranger.send<Problem>(r.method.toUpperCase(), fill(r.path, boss.ws));
      expect(reply.status, `${r.method} ${r.path}`).toBe(404);
    }
  });

  test('cannot reach another workspace\'s record through one\'s own workspace', async () => {
    for (const r of routes.filter((r) => r.path.includes('/:id'))) {
      const [, kind, action] = /\/([a-z-]+)\/:id(?:\/([a-z]+))?/.exec(r.path)!;
      const name = `${r.method} ${kind}${action ? `/${action}` : ''}`;
      const needsBody = r.body !== undefined;
      if (needsBody && !bodies[name]) throw new Error(`Add a valid body for "${name}" to this test`);
      const reply = await stranger.send(r.method.toUpperCase(), fill(r.path, stranger.ws), needsBody ? bodies[name] : undefined);
      expect(reply.status, name).toBe(404);
    }
  });
});

test('lists, search and activity never show another workspace', async () => {
  for (const path of ['/tasks', '/projects', '/milestones', '/sprints', '/teams', '/search?q=secret', '/search?q=task', `/activity?projectId=${ids.projects}`, `/tasks?projectId=${ids.projects}`, '/deployments', `/environments?projectId=${ids.projects}`, `/ingestion-tokens?projectId=${ids.projects}`, `/reports?projectId=${ids.projects}`]) {
    expect(JSON.stringify(await stranger.ok('GET', path)), path).not.toContain(ids.projects);
    expect(JSON.stringify(await stranger.ok('GET', path)), path).not.toContain(ids.tasks);
  }
  const project = await makeProject(stranger);
  const cases: [string, object][] = [
    ['assigneeId', { assigneeId: boss.me.id }], ['sprintId', { sprintId: ids.sprints }], ['milestoneId', { milestoneId: ids.milestones }],
  ];
  for (const [path, extra] of cases) {
    const reply = await stranger.fail('POST', '/tasks', { projectId: project.id, title: 'Link', ...extra });
    expect([reply.status, reply.body.errors[0]?.path]).toEqual([422, path]);
  }
});

describe('roles', () => {
  test('match the role table', async () => {
    const [admin, member, viewer] = await Promise.all([join(boss, 'ADMIN'), join(boss, 'MEMBER'), join(boss, 'VIEWER')]);
    const status = async (c: Client, method: string, path: string, body?: object) => (await c.fail(method, path, body)).status;
    const task = { projectId: ids.projects, title: 'From a role test' };
    expect([await status(viewer, 'GET', '/tasks'), await status(viewer, 'POST', '/tasks', task), await status(member, 'POST', '/tasks', task)]).toEqual([200, 403, 201]);
    expect([await status(member, 'POST', '/teams', { name: 'X' }), await status(admin, 'POST', '/teams', { name: 'X' })]).toEqual([403, 201]);
    expect([await status(member, 'POST', '/invitations', { email: 'a@example.com', role: 'MEMBER' }), await status(admin, 'POST', '/invitations', { email: 'a@example.com', role: 'MEMBER' })]).toEqual([403, 201]);
    expect(await status(admin, 'POST', '/invitations', { email: 'b@example.com', role: 'ADMIN' })).toBe(403);
    expect([await status(admin, 'PATCH', `/members/${member.me.id}`, { role: 'ADMIN' }), await status(boss, 'PATCH', `/members/${member.me.id}`, { role: 'VIEWER' })]).toEqual([403, 200]);
    expect([await status(admin, 'DELETE', `/members/${boss.me.id}`), await status(admin, 'DELETE', `/members/${viewer.me.id}`)]).toEqual([403, 204]);
    expect(await status(viewer, 'GET', '/tasks')).toBe(404);
    // Comments: only the author edits; an admin may delete.
    const comment = await boss.ok<Comment>('POST', `/tasks/${ids.tasks}/comments`, { body: 'Owner\'s words' });
    expect([await status(admin, 'PATCH', `/comments/${comment.id}`, { body: 'Changed' }), await status(admin, 'DELETE', `/comments/${comment.id}`)]).toEqual([403, 204]);
  });

  test('the last owner cannot leave or step down', async () => {
    const solo = await owner();
    expect((await solo.fail('DELETE', `/members/${solo.me.id}`)).body.code).toBe('invalid_transition');
    expect((await solo.fail('PATCH', `/members/${solo.me.id}`, { role: 'ADMIN' })).body.code).toBe('invalid_transition');
  });
});

describe('sessions and requests', () => {
  test('a password change ends the other sessions, and sign-out ends this one', async () => {
    const first = await signUp();
    const second = new Client();
    await second.send('POST', '/auth/sign-in', { email: first.me.email.toUpperCase(), password });
    expect((await second.send('GET', '/me')).status).toBe(200);
    expect((await first.send('POST', '/me/password', { currentPassword: 'wrong', newPassword: 'another long password' })).status).toBe(422);
    expect((await first.send('POST', '/me/password', { currentPassword: password, newPassword: 'another long password' })).status).toBe(204);
    expect([(await first.send('GET', '/me')).status, (await second.send('GET', '/me')).status]).toEqual([200, 401]);
    const { cookie } = first;
    await first.send('POST', '/auth/sign-out');
    first.cookie = cookie;
    expect((await first.send('GET', '/me')).status).toBe(401);
  });

  test('an unknown email and a wrong password look the same', async () => {
    const known = await signUp();
    const wrong = await new Client().send<Problem>('POST', '/auth/sign-in', { email: known.me.email, password: 'nope' });
    const unknown = await new Client().send<Problem>('POST', '/auth/sign-in', { email: `${randomUUID()}@example.com`, password: 'nope' });
    expect([wrong.status, wrong.body.title]).toEqual([unknown.status, unknown.body.title]);
  });

  test('cross-site forms, wrong types and bad input are refused with a problem document', async () => {
    const noHeader = await fetch(`${origin}/api/v1/auth/sign-in`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(noHeader.status).toBe(403);
    expect((await boss.send('POST', '/workspaces', undefined, { 'Content-Type': 'text/plain' })).status).toBe(415);
    const invalid = await boss.fail('POST', '/tasks', { projectId: ids.projects, title: ' ', extra: 1 });
    expect(invalid.status).toBe(422);
    expect(invalid.headers.get('content-type')).toContain('application/problem+json');
    expect(invalid.body).toMatchObject({ code: 'validation_failed', requestId: invalid.headers.get('x-request-id') });
    expect(invalid.body.errors).toContainEqual({ path: 'title', message: 'Enter a title' });
    expect((await boss.fail('GET', '/tasks?limit=1000')).status).toBe(400);
    expect((await boss.fail('GET', '/tasks/not-a-task-id')).status).toBe(404);
  });

  test('an invitation works once, only for its address, and a newer one replaces it', async () => {
    const guest = await signUp();
    const invite = () => boss.ok<{ link: string }>('POST', '/invitations', { email: guest.me.email, role: 'MEMBER' }).then((i) => ({ token: i.link.split('#')[1]! }));
    const old = await invite();
    const current = await invite();
    expect((await guest.send('POST', '/invitations/accept', old)).status).toBe(404);
    expect((await stranger.send('POST', '/invitations/accept', current)).status).toBe(403);
    expect((await new Client().send('POST', '/invitations/preview', current)).body).toMatchObject({ email: guest.me.email, role: 'MEMBER' });
    expect((await guest.send('POST', '/invitations/accept', current)).status).toBe(200);
    expect((await guest.send('POST', '/invitations/accept', current)).status).toBe(404);
  });
});
