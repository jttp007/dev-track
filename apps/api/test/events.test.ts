import { expect, test } from 'vitest';
import type { Comment, Milestone, SprintDetail, Task, TeamDetail } from '@devtrack/shared';
import { events, join, makeProject, makeSprint, makeTask, owner } from './helpers.ts';

test('every event type that people cause is written by a real action, always with a known actor', async () => {
  const c = await owner();
  await c.ok('PATCH', '', { name: 'Renamed' });
  const mate = await join(c, 'MEMBER');
  await c.ok('PATCH', `/members/${mate.me.id}`, { role: 'ADMIN' });
  const team = await c.ok<TeamDetail>('POST', '/teams', { name: 'Core' });
  await c.ok('PATCH', `/teams/${team.id}`, { name: 'Core team', version: team.version });
  await c.ok('POST', `/teams/${team.id}/members`, { userId: mate.me.id });
  await c.ok('DELETE', `/teams/${team.id}/members/${mate.me.id}`);
  await c.ok('DELETE', `/teams/${team.id}`);
  const project = await makeProject(c);
  await c.ok('PATCH', `/projects/${project.id}`, { name: 'New name', version: project.version });
  let milestone = await c.ok<Milestone>('POST', '/milestones', { projectId: project.id, name: 'Beta' });
  for (const change of [{ name: 'Beta 2' }, { completed: true }, { completed: false }]) milestone = await c.ok<Milestone>('PATCH', `/milestones/${milestone.id}`, { ...change, version: milestone.version });
  const empty = await makeSprint(c, project.id);
  await c.ok('PATCH', `/sprints/${empty.id}`, { goal: 'A goal', version: 1 });
  await c.ok('DELETE', `/sprints/${empty.id}`);
  let sprint = await makeSprint(c, project.id);
  let task = await makeTask(c, project.id);
  for (const change of [{ title: 'New title' }, { status: 'TODO' }, { assigneeId: mate.me.id }, { milestoneId: milestone.id }, { sprintId: sprint.id }, { milestoneId: null }]) {
    task = await c.ok<Task>('PATCH', `/tasks/${task.id}`, { ...change, version: task.version });
  }
  const comment = await c.ok<Comment>('POST', `/tasks/${task.id}/comments`, { body: 'Hello' });
  await c.ok('PATCH', `/comments/${comment.id}`, { body: 'Hello again' });
  await c.ok('DELETE', `/comments/${comment.id}`);
  sprint = await c.ok<SprintDetail>('POST', `/sprints/${sprint.id}/start`, { version: sprint.version });
  await c.ok('POST', `/sprints/${sprint.id}/complete`, { version: sprint.version, moveOpenTasksTo: null });
  await c.ok('DELETE', `/tasks/${task.id}`);
  await c.ok('DELETE', `/milestones/${milestone.id}`);
  await c.ok('DELETE', `/projects/${project.id}`);
  await c.ok('DELETE', `/members/${mate.me.id}`);

  const rows = await events(c);
  expect([...new Set(rows.map((e) => e.type))].sort()).toEqual([
    'comment.added', 'comment.deleted', 'comment.edited', 'member.invited', 'member.joined', 'member.removed', 'member.role_changed',
    'milestone.archived', 'milestone.completed', 'milestone.created', 'milestone.reopened', 'milestone.updated', 'project.archived', 'project.created', 'project.updated',
    'sprint.archived', 'sprint.completed', 'sprint.created', 'sprint.started', 'sprint.updated',
    'task.archived', 'task.assignee_changed', 'task.created', 'task.milestone_changed', 'task.sprint_changed', 'task.status_changed', 'task.updated',
    'team.archived', 'team.created', 'team.member_added', 'team.member_removed', 'team.updated', 'workspace.created', 'workspace.updated',
  ]);
  expect(rows.every((e) => e.actorId === (e.type === 'member.joined' ? mate.me.id : c.me.id) && /^[0-9a-f-]{36}$/.test(e.requestId ?? ''))).toBe(true);
});
