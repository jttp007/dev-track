import { beforeAll, describe, expect, test } from 'vitest';
import type { ActivityPage, Board, Comment, CommentList, Milestone, Overview, Project, SearchResults, Task, TaskPage } from '@devtrack/shared';
import { addDays, dateIn } from '@devtrack/shared';
import { db } from '../src/platform/db.ts';
import { type Client, events, join, makeProject, makeSprint, makeTask, owner } from './helpers.ts';

let c: Client;
let project: Project;
beforeAll(async () => {
  c = await owner();
  project = await makeProject(c);
});
const patch = (t: Task, body: object) => c.ok<Task>('PATCH', `/tasks/${t.id}`, { ...body, version: t.version });
const column = async (projectId: string, status: string) =>
  (await c.ok<Board>('GET', `/board?projectId=${projectId}`)).columns.find((x) => x.status === status)!.tasks.map((t) => t.title);

describe('tasks', () => {
  test('numbers are unique when many people create at once', async () => {
    const own = await makeProject(c);
    const created = await Promise.all(Array.from({ length: 12 }, (_, i) => makeTask(c, own.id, { title: `T${i}` })));
    expect(created.map((t) => t.number).sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect((await c.ok<Task>('GET', `/tasks/${created[0]!.key.toLowerCase()}`)).id).toBe(created[0]!.id);
  });

  test('every kind of change writes one event with the actor, the time and both values', async () => {
    const mate = await join(c, 'MEMBER', 'Marta Ruiz');
    const milestone = await c.ok<Milestone>('POST', '/milestones', { projectId: project.id, name: 'Beta' });
    const sprint = await makeSprint(c, project.id, { name: 'Sprint E' });
    let task = await makeTask(c, project.id, { title: 'First title' });
    task = await patch(task, { title: 'Second title', description: 'Private text', priority: 'HIGH' });
    task = await patch(task, { status: 'IN_PROGRESS' });
    task = await patch(task, { assigneeId: mate.me.id });
    task = await patch(task, { milestoneId: milestone.id });
    task = await patch(task, { sprintId: sprint.id });
    task = await patch(task, { status: 'DONE' });
    expect(task.completedAt).not.toBeNull();
    await patch(task, { title: 'Second title' }); // No change, no event.
    await c.ok('DELETE', `/tasks/${task.id}`);

    const rows = await events(c, task.id);
    expect(rows.map((e) => [e.type, e.data])).toEqual([
      ['task.created', { title: 'First title', type: 'FEATURE', status: 'BACKLOG', priority: 'MEDIUM', assignee: null }],
      ['task.updated', { changes: { title: { from: 'First title', to: 'Second title' }, description: { changed: true }, priority: { from: 'MEDIUM', to: 'HIGH' } } }],
      ['task.status_changed', { from: 'BACKLOG', to: 'IN_PROGRESS' }],
      ['task.assignee_changed', { from: null, to: { id: mate.me.id, name: 'Marta Ruiz' } }],
      ['task.milestone_changed', { from: null, to: { id: milestone.id, name: 'Beta' } }],
      ['task.sprint_changed', { from: null, to: { id: sprint.id, name: 'Sprint E' } }],
      ['task.status_changed', { from: 'IN_PROGRESS', to: 'DONE' }],
      ['task.sprint_changed', { from: { id: sprint.id, name: 'Sprint E' }, to: null }],
      ['task.archived', {}],
    ]);
    expect(rows.every((e) => e.actorId === c.me.id && e.actorType === 'USER' && e.entityLabel === task.key && Date.now() - e.occurredAt.getTime() < 60_000)).toBe(true);
    expect(JSON.stringify(rows.map((r) => r.data))).not.toContain('Private text');
  });

  test('a failed change leaves no event behind', async () => {
    const task = await makeTask(c, project.id);
    const other = await makeProject(c);
    const foreign = await makeSprint(c, other.id);
    // The status change succeeds first inside the transaction; the foreign sprint then fails it.
    expect((await c.fail('PATCH', `/tasks/${task.id}`, { status: 'TODO', sprintId: foreign.id, version: 1 })).status).toBe(422);
    expect((await events(c, task.id)).map((e) => e.type)).toEqual(['task.created']);
    expect((await c.ok<Task>('GET', `/tasks/${task.id}`)).status).toBe('BACKLOG');
  });

  test('two edits of the same version: one wins, one gets a conflict', async () => {
    const task = await makeTask(c, project.id);
    const replies = await Promise.all(['One', 'Two'].map((title) => c.fail('PATCH', `/tasks/${task.id}`, { title, version: 1 })));
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(replies.find((r) => r.status === 409)!.body.code).toBe('version_conflict');
  });

  test('archived projects are read-only', async () => {
    const own = await makeProject(c);
    const task = await makeTask(c, own.id);
    await c.ok('DELETE', `/projects/${own.id}`);
    expect((await c.fail('PATCH', `/tasks/${task.id}`, { title: 'X', version: 1 })).body.code).toBe('invalid_transition');
    expect((await c.fail('POST', '/tasks', { projectId: own.id, title: 'X' })).body.code).toBe('invalid_transition');
  });
});

describe('board', () => {
  test('cards keep the place they were dropped in', async () => {
    const own = await makeProject(c);
    const [a, b, d] = [await makeTask(c, own.id, { title: 'A', status: 'TODO' }), await makeTask(c, own.id, { title: 'B', status: 'TODO' }), await makeTask(c, own.id, { title: 'D', status: 'TODO' })];
    const move = (t: Task, status: string, after: Task | null, version = t.version) => c.ok<Task>('POST', `/tasks/${t.id}/move`, { status, afterTaskId: after?.id ?? null, version });
    await move(d!, 'TODO', a!);
    expect(await column(own.id, 'TODO')).toEqual(['A', 'D', 'B']);
    await move(b!, 'TODO', null);
    expect(await column(own.id, 'TODO')).toEqual(['B', 'A', 'D']);
    const done = await move(a!, 'DONE', null);
    expect(done.completedAt).not.toBeNull();
    expect((await move(a!, 'IN_REVIEW', null, done.version)).completedAt).toBeNull();
    // Reordering inside a column is not history; changing the status is.
    expect((await events(c, d!.id)).map((e) => e.type)).toEqual(['task.created']);
    expect((await events(c, a!.id)).filter((e) => e.type === 'task.status_changed').map((e) => e.data)).toEqual([{ from: 'TODO', to: 'DONE' }, { from: 'DONE', to: 'IN_REVIEW' }]);
  });

  test('simultaneous moves to the same place all succeed with distinct positions', async () => {
    const own = await makeProject(c);
    const anchor = await makeTask(c, own.id, { title: 'Anchor', status: 'TODO' });
    const cards = await Promise.all(Array.from({ length: 8 }, (_, i) => makeTask(c, own.id, { title: `C${i}` })));
    await Promise.all(cards.map((t) => c.ok('POST', `/tasks/${t.id}/move`, { status: 'TODO', afterTaskId: anchor.id, version: 1 })));
    const ranks = (await db.task.findMany({ where: { projectId: own.id, status: 'TODO' }, select: { rank: true } })).map((t) => t.rank);
    expect(new Set(ranks).size).toBe(9);
    expect((await column(own.id, 'TODO'))[0]).toBe('Anchor');
  });
});

test('pages of tasks contain every task once, for each sort order, and cursors cannot be reused elsewhere', async () => {
  const own = await makeProject(c);
  await Promise.all(Array.from({ length: 11 }, (_, i) => makeTask(c, own.id, { title: `T${i}`, dueDate: i % 3 ? `2027-02-0${1 + (i % 4)}` : null })));
  for (const sort of ['-updatedAt', '-createdAt', 'createdAt', 'dueDate']) {
    const seen: Task[] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const result: TaskPage = await c.ok<TaskPage>('GET', `/tasks?projectId=${own.id}&sort=${sort}&limit=4${cursor && `&cursor=${encodeURIComponent(cursor)}`}`);
      expect(result.total).toBe(11);
      seen.push(...result.items);
      cursor = result.nextCursor;
    }
    expect(new Set(seen.map((t) => t.id)).size, sort).toBe(11);
    if (sort === 'dueDate') {
      const dates = seen.map((t) => t.dueDate ?? '9999');
      expect(dates).toEqual([...dates].sort());
    }
  }
  const first = await c.ok<TaskPage>('GET', `/tasks?projectId=${own.id}&limit=4`);
  expect((await c.fail('GET', `/tasks?limit=4&cursor=${encodeURIComponent(first.nextCursor!)}`)).status).toBe(400);
  expect((await c.fail('GET', `/tasks?projectId=${own.id}&limit=4&cursor=${encodeURIComponent(`x${first.nextCursor}`)}`)).status).toBe(400);
});

test('comments: mentions are recorded, deleted words are gone', async () => {
  const task = await makeTask(c, project.id);
  const comment = await c.ok<Comment>('POST', `/tasks/${task.id}/comments`, { body: `Please look @[Ana](${c.me.id})` });
  await c.ok('PATCH', `/comments/${comment.id}`, { body: `Please look again @[Ana](${c.me.id})` });
  await c.ok('DELETE', `/comments/${comment.id}`);
  expect((await c.ok<CommentList>('GET', `/tasks/${task.id}/comments`)).items).toMatchObject([{ body: '', deleted: true }]);
  const rows = (await events(c, task.id)).slice(1);
  expect(rows.map((e) => [e.type, e.data])).toEqual([
    ['comment.added', { commentId: comment.id, mentionedUserIds: [c.me.id] }], ['comment.edited', { commentId: comment.id, mentionedUserIds: [] }], ['comment.deleted', { commentId: comment.id }],
  ]);
});

test('search finds tasks by key, words and comments, and projects by name', async () => {
  const own = await makeProject(c, { name: 'Zeppelin hangar' });
  const byText = await makeTask(c, own.id, { title: 'Repair the quokka feeder', description: 'It squeaks loudly' });
  const byComment = await makeTask(c, own.id, { title: 'Other work' });
  await c.ok('POST', `/tasks/${byComment.id}/comments`, { body: 'Blocked by the marmalade shortage' });
  const find = (q: string) => c.ok<SearchResults>('GET', `/search?q=${encodeURIComponent(q)}`);
  expect((await find(byText.key)).tasks[0]).toMatchObject({ id: byText.id, match: 'key' });
  expect((await find('quok fee')).tasks).toMatchObject([{ id: byText.id, match: 'text' }]);
  expect((await find('squeaks')).tasks).toMatchObject([{ id: byText.id, match: 'text' }]);
  expect((await find('marmalade')).tasks).toMatchObject([{ id: byComment.id, match: 'comment' }]);
  expect((await find('zepp')).projects).toMatchObject([{ id: own.id }]);
  expect(await find('\' & | ! :*')).toEqual({ projects: [], tasks: [] });
});

test('each Overview number equals the total of the list it links to, in the workspace\'s time zone', async () => {
  const w = await owner('America/Panama');
  const p = await makeProject(w);
  const now = dateIn(new Date(), 'America/Panama');
  for (const dueDate of [addDays(now, -1), now, addDays(now, 7), addDays(now, 8), null]) await makeTask(w, p.id, { dueDate });
  await makeTask(w, p.id, { dueDate: addDays(now, -3), status: 'DONE' });
  await makeTask(w, p.id, { status: 'DONE' });
  const archived = await makeTask(w, p.id, { status: 'DONE' });
  await w.ok('DELETE', `/tasks/${archived.id}`);
  const o = await w.ok<Overview>('GET', '/overview');
  const total = async (q: string) => (await w.ok<TaskPage>('GET', `/tasks?${q}`)).total;
  expect(o.counts).toMatchObject({ overdue: 1, dueSoon: 2, finishedThisWeek: 2, activeProjects: 1 });
  expect([await total('due=overdue'), await total('due=next7'), await total(`completedFrom=${o.weekStart}`)]).toEqual([1, 2, 2]);
  expect(o.weekly).toHaveLength(12);
  expect(o.weekly.at(-1)).toEqual({ weekStart: o.weekStart, created: 7, finished: 2 });
  expect(o.projects).toMatchObject([{ taskCount: 7, doneCount: 2, overdueCount: 1 }]);
});

test('activity pages run from newest to oldest without gaps', async () => {
  const own = await makeProject(c);
  for (let i = 0; i < 5; i++) await makeTask(c, own.id);
  const first = await c.ok<ActivityPage>('GET', `/activity?projectId=${own.id}&limit=4`);
  const second = await c.ok<ActivityPage>('GET', `/activity?projectId=${own.id}&limit=4&cursor=${encodeURIComponent(first.nextCursor!)}`);
  const seqs = [...first.items, ...second.items].map((e) => Number(e.seq));
  expect(seqs).toHaveLength(6);
  expect(seqs).toEqual([...seqs].sort((a, b) => b - a));
  expect(second.nextCursor).toBeNull();
  expect(first.items[0]!.actor.name).toBe('Ana Torres');
});
