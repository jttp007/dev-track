import { expect, test } from 'vitest';
import type { SprintDetail, Task, Velocity } from '@devtrack/shared';
import { events, makeProject, makeSprint, makeTask, owner } from './helpers.ts';

const flow = (s: SprintDetail) => Object.fromEntries(s.items.map((i) => [i.task.title, [i.origin, i.outcome, i.pointsAtEntry, i.pointsAtExit]]));

test('a sprint records what was planned, added, finished, spilled and dropped', async () => {
  const c = await owner();
  const p = await makeProject(c);
  let one = await makeSprint(c, p.id, { name: 'One' });
  let two = await makeSprint(c, p.id, { name: 'Two' });
  const add = (title: string, estimate: number, sprintId: string) => makeTask(c, p.id, { title, estimate, sprintId, status: 'TODO' });
  const patch = (t: Task, body: object) => c.ok<Task>('PATCH', `/tasks/${t.id}`, { ...body, version: t.version });

  const done = await add('Done', 3, one.id);
  const spilled = await add('Spilled', 5, one.id);
  const canceled = await add('Canceled', 1, one.id);
  const pulled = await add('Pulled out', 2, one.id);
  const early = await add('Removed before start', 8, one.id);
  await patch(early, { sprintId: null });

  one = await c.ok<SprintDetail>('POST', `/sprints/${one.id}/start`, { version: one.version });
  expect(one).toMatchObject({ state: 'ACTIVE', taskCount: 4, points: 11, doneCount: 0 });
  await add('Late', 2, one.id);
  await patch(done, { status: 'DONE', estimate: 4 });
  await patch(canceled, { status: 'CANCELED' });
  await patch(pulled, { sprintId: null });

  // One active sprint per project; finished work cannot join a sprint; a stale version is refused.
  expect((await c.fail('POST', `/sprints/${two.id}/start`, { version: two.version })).body.code).toBe('invalid_transition');
  expect((await c.fail('POST', '/tasks', { projectId: p.id, title: 'X', status: 'DONE', sprintId: one.id })).status).toBe(422);
  expect((await c.fail('POST', `/sprints/${one.id}/complete`, { version: 1, moveOpenTasksTo: null })).body.code).toBe('version_conflict');

  one = await c.ok<SprintDetail>('POST', `/sprints/${one.id}/complete`, { version: one.version, moveOpenTasksTo: two.id });
  expect(flow(one)).toEqual({
    Done: ['PLANNED', 'COMPLETED', 3, 4], Spilled: ['PLANNED', 'SPILLED', 5, 5], Canceled: ['PLANNED', 'DROPPED', 1, 1], 'Pulled out': ['PLANNED', 'DROPPED', 2, 2], Late: ['ADDED_LATER', 'SPILLED', 2, 2],
  });
  expect((await events(c, one.id)).at(-1)).toMatchObject({ type: 'sprint.completed', data: { completed: 1, spilled: 2, dropped: 1, movedTo: { id: two.id } } });

  two = await c.ok<SprintDetail>('GET', `/sprints/${two.id}`);
  two = await c.ok<SprintDetail>('POST', `/sprints/${two.id}/start`, { version: two.version });
  expect(flow(two)).toEqual({ Spilled: ['CARRIED_OVER', null, 5, null], Late: ['CARRIED_OVER', null, 2, null] });

  // Velocity by hand: planned 3 + 5 + 1 + 2 = 11, completed 4 (the estimate when the sprint closed).
  expect((await c.ok<Velocity>('GET', `/sprints/velocity?projectId=${p.id}`)).items).toMatchObject([{ name: 'One', plannedPoints: 11, completedPoints: 4 }]);

  // Unfinished work can also return to the backlog.
  await c.ok<SprintDetail>('POST', `/sprints/${two.id}/complete`, { version: two.version, moveOpenTasksTo: null });
  expect((await c.ok<Task>('GET', `/tasks/${spilled.id}`)).sprint).toBeNull();
});

test('two people starting two sprints at once: one succeeds', async () => {
  const c = await owner();
  const p = await makeProject(c);
  const sprints = [await makeSprint(c, p.id), await makeSprint(c, p.id)];
  const replies = await Promise.all(sprints.map((s) => c.fail('POST', `/sprints/${s.id}/start`, { version: 1 })));
  expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
});
