import { expect, test } from 'vitest';
import { db } from '../src/platform/db.ts';
import './helpers.ts';
import { makeProject, makeTask, owner } from './helpers.ts';

test('the hand-written constraints and indexes exist', async () => {
  const names = (await db.$queryRaw<{ name: string }[]>`
    SELECT conname AS name FROM pg_constraint WHERE contype = 'c' AND connamespace = 'public'::regnamespace
    UNION SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`).map((r) => r.name);
  expect(names).toEqual(expect.arrayContaining([
    'users_email_lowercase', 'tasks_completed_at_matches_status', 'tasks_estimate_range', 'projects_dates_ordered', 'sprints_dates_ordered', 'sprint_memberships_outcome_when_closed',
    'sprints_one_active_per_project', 'sprint_memberships_one_open_per_task', 'tasks_text_search', 'projects_text_search', 'comments_text_search',
  ]));
  const [rank] = await db.$queryRaw<{ collation: string }[]>`SELECT collation_name AS collation FROM information_schema.columns WHERE table_name = 'tasks' AND column_name = 'rank'`;
  expect(rank!.collation).toBe('C');
});

test('the application role cannot rewrite history or change the schema', async () => {
  await expect(db.$executeRaw`UPDATE activity_events SET type = 'forged'`).rejects.toThrow(/permission denied/);
  await expect(db.$executeRaw`DELETE FROM activity_events`).rejects.toThrow(/permission denied/);
  await expect(db.$executeRaw`CREATE TABLE sneaky (id int)`).rejects.toThrow(/permission denied/);
});

test('the database itself refuses links between workspaces', async () => {
  const [a, b] = await Promise.all([owner(), owner()]);
  const [task, foreign] = [await makeTask(a, (await makeProject(a)).id), await makeProject(b)];
  await expect(db.$executeRaw`UPDATE tasks SET project_id = ${foreign.id}::uuid WHERE id = ${task.id}::uuid`).rejects.toThrow(/foreign key/);
  await expect(db.$executeRaw`UPDATE tasks SET assignee_id = ${b.me.id}::uuid WHERE id = ${task.id}::uuid`).rejects.toThrow(/foreign key/);
});
