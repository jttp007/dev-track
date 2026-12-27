import { expect, test } from '@playwright/test';
import { column, demo, newEmail, newProject, newTask, newWorkspace, signUp } from './helpers.ts';

test('from sign-up to a finished task: project, milestone, task, comment, filter, archive', async ({ page }) => {
  await newWorkspace(page);
  await newProject(page);
  await page.getByRole('link', { name: 'Milestones' }).click();
  await page.getByRole('button', { name: 'New milestone' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Beta');
  await page.getByRole('dialog').getByRole('button', { name: 'Save milestone' }).click();
  await expect(page.getByText('0 of 0 tasks')).toBeVisible();

  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Tasks' }).click();
  await newTask(page, 'Write the welcome text', { Milestone: 'Beta', Priority: 'High', 'Estimate in points': '3' });
  await newTask(page, 'Choose a font');
  await page.getByLabel('Priority', { exact: true }).selectOption('HIGH');
  await expect(page.getByRole('status').filter({ hasText: '1 task' })).toBeVisible();
  await page.getByRole('link', { name: /Write the welcome text/ }).click();

  await page.getByLabel('Assignee').selectOption({ label: 'Ana Torres' });
  await expect(page.getByText('assigned this task to Ana Torres')).toBeVisible();
  await page.getByLabel('New comment').fill('Ready to check @An');
  await page.getByRole('button', { name: 'Ana Torres', exact: true }).click();
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(page.locator('strong', { hasText: '@Ana Torres' })).toBeVisible();
  await page.getByLabel('Status').selectOption({ label: 'Done' });
  await expect(page.getByText('moved this task from Backlog to Done')).toBeVisible();

  await page.getByRole('button', { name: 'Archive' }).click();
  await page.getByRole('button', { name: 'Archive task' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Website/ })).toBeVisible();
  await expect(page.getByText('Write the welcome text')).toBeHidden();
});

test('a card moved by menu, mouse or keyboard keeps its place after a reload', async ({ page }) => {
  await newWorkspace(page);
  await newProject(page);
  for (const title of ['One', 'Two', 'Three']) await newTask(page, title, { Status: 'To do' });
  const titles = (name: string) => column(page, name).getByRole('listitem').getByRole('link');
  await expect(titles('To do')).toHaveText(['One', 'Two', 'Three']);
  const saved = () => page.waitForResponse((r) => r.url().endsWith('/move') && r.ok());

  let done = saved();
  await page.getByRole('button', { name: 'Move WEB-1', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Move to In progress' }).click();
  await done;

  // Mouse: drop "Three" onto the In progress column, above "One".
  const from = (await titles('To do').filter({ hasText: 'Three' }).boundingBox())!;
  const to = (await titles('In progress').filter({ hasText: 'One' }).boundingBox())!;
  done = saved();
  await page.mouse.move(from.x + 8, from.y + 6);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + 10, { steps: 4 });
  await page.mouse.move(to.x + 20, to.y - 40, { steps: 12 });
  await page.mouse.move(to.x + 20, to.y - 20, { steps: 4 });
  await page.mouse.up();
  await done;
  await expect(titles('In progress')).toHaveCount(2);

  // Keyboard: "Two" goes one column to the right.
  done = saved();
  await page.getByRole('button', { name: 'Move WEB-2 with the keyboard' }).focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  await page.keyboard.press('Space');
  await done;
  await expect(titles('In progress')).toHaveCount(3);
  const order = await titles('In progress').allTextContents();
  await page.reload();
  await expect(titles('In progress')).toHaveText(order);
  await expect(titles('To do')).toHaveCount(0);
});

test('an invited person joins with the link and sees only what the role allows', async ({ page, browser }) => {
  const name = await newWorkspace(page);
  await newProject(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Members' }).click();
  const email = newEmail();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Role', { exact: true }).selectOption({ label: 'Viewer' });
  await page.getByRole('button', { name: 'Create invitation' }).click();
  const link = await page.getByLabel('Invitation link').inputValue();

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(link);
  await expect(guest.getByRole('heading', { name: `Join ${name}` })).toBeVisible();
  await signUp(guest, 'Luis Vega', email, link);
  await guest.getByRole('button', { name: 'Join workspace' }).click();
  await guest.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects' }).click();
  await expect(guest.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await expect(guest.getByRole('button', { name: 'New project' })).toBeHidden();
  await guest.getByRole('link', { name: /Website/ }).click();
  await expect(guest.getByRole('button', { name: 'New task' })).toBeHidden();

  await page.reload();
  await page.getByLabel('Role of Luis Vega').selectOption({ label: 'Member' });
  await expect(page.getByText('Role changed')).toBeVisible();
  await guest.reload();
  await expect(guest.getByRole('button', { name: 'New task', exact: true })).toBeVisible();
});

test('a sprint from plan to velocity', async ({ page }) => {
  await newWorkspace(page);
  await newProject(page);
  for (const [title, points] of [['Search', '5'], ['Filters', '3'], ['Footer', '2']] as const) await newTask(page, title, { 'Estimate in points': points });
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Sprints' }).click();
  await page.getByRole('button', { name: 'New sprint' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Sprint 1');
  await dialog.getByLabel('Starts').fill('2026-12-21');
  await dialog.getByLabel('Ends').fill('2026-12-31');
  await dialog.getByRole('button', { name: 'Save sprint' }).click();

  const inSprint = page.getByRole('table', { name: 'Tasks in this sprint' });
  await page.getByRole('button', { name: 'Add WEB-1 to the sprint' }).click();
  await expect(inSprint.getByRole('link', { name: /Search/ })).toBeVisible();
  await page.getByRole('button', { name: 'Add WEB-2 to the sprint' }).click();
  await expect(inSprint.getByRole('link', { name: /Filters/ })).toBeVisible();
  await page.getByRole('button', { name: 'Start sprint' }).click();
  await expect(dialog).toContainText('2 tasks with 8 points');
  await dialog.getByRole('button', { name: 'Start sprint' }).click();
  await page.getByRole('button', { name: 'Add WEB-3 to the sprint' }).click();
  await expect(inSprint.getByText('Added later')).toBeVisible();

  await inSprint.getByRole('link', { name: /Search/ }).click();
  await page.getByLabel('Status').selectOption({ label: 'Done' });
  await expect(page.getByText('moved this task from Backlog to Done')).toBeVisible();
  await page.goBack();
  await page.getByRole('button', { name: 'Complete sprint' }).click();
  await expect(dialog).toContainText('1 task finished, 2 unfinished');
  await dialog.getByRole('button', { name: 'Complete sprint' }).click();
  await expect(inSprint.getByText('Spilled over')).toHaveCount(2);

  await page.getByRole('link', { name: 'Website' }).first().click();
  await page.getByRole('button', { name: 'Show Velocity as a table' }).click();
  await expect(page.getByRole('table', { name: 'Velocity' }).getByRole('row').nth(1)).toHaveText('Sprint 185');
});

test('two people edit the same text: the second one is told, and loses nothing', async ({ page, context }) => {
  await newWorkspace(page);
  await newProject(page);
  await newTask(page, 'Draft');
  await column(page, 'Backlog').getByRole('link', { name: 'Draft' }).click();
  await page.getByRole('button', { name: 'Edit text' }).click();
  await page.getByLabel('Description').fill('My long and careful text');

  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByRole('button', { name: 'Edit text' }).click();
  await other.getByLabel('Description').fill('Their text');
  await other.getByRole('button', { name: 'Save text' }).click();
  await expect(other.getByText('Task saved')).toBeVisible();

  await page.getByRole('button', { name: 'Save text' }).click();
  await expect(page.getByRole('alert')).toContainText('Their text');
  await expect(page.getByLabel('Description')).toHaveValue('My long and careful text');
  await page.getByRole('button', { name: 'Replace it with my text when I save' }).click();
  await page.getByRole('button', { name: 'Save text' }).click();
  await expect(page.getByText('Task saved')).toBeVisible();
  await expect(page.getByText('My long and careful text')).toBeVisible();
});

test('every Overview number opens a list with that many tasks, and search finds a comment', async ({ page }) => {
  await demo(page);
  for (const label of ['Overdue', 'Due in 7 days', 'Finished this week']) {
    const card = page.getByRole('main').getByRole('link', { name: new RegExp(`^${label}`) });
    const value = Number(/(\d+)/.exec((await card.innerText()).replace(label, ''))![1]);
    await card.click();
    await expect(page.getByRole('status').filter({ hasText: new RegExp(`^${value} tasks?$`) })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  }
  await page.keyboard.press('/');
  await page.keyboard.type('three formats');
  await expect(page.getByRole('option').first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText('The old data has three formats')).toBeVisible();
});

test('an assignment reaches the other person\'s bell, and a report is built in the background', async ({ browser }) => {
  // Yuki works in the demonstration workspace and has it open; Marta assigns a task there.
  const [marta, yuki] = await Promise.all([browser.newPage(), browser.newPage()]);
  await Promise.all([demo(marta, 'marta@example.com'), demo(yuki, 'yuki@example.com')]);
  await marta.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Tasks' }).click();
  const title = `Check the export ${Date.now()}`;
  await newTask(marta, title, { Project: 'Infrastructure renewal', Assignee: 'Yuki Tanaka' });
  await expect(async () => {
    await yuki.reload();
    await yuki.getByRole('link', { name: /^Notifications, \d+ unread$/ }).click();
    await expect(yuki.getByRole('link', { name: new RegExp(title) })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await yuki.getByRole('link', { name: new RegExp(title) }).click();
  await expect(yuki.getByRole('heading', { level: 1, name: title })).toBeVisible();

  await marta.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects' }).click();
  await marta.getByRole('link', { name: 'Billing API' }).click();
  await marta.getByRole('link', { name: 'Reports' }).click();
  await marta.getByRole('button', { name: 'New status report' }).click();
  await marta.getByRole('button', { name: 'Create report' }).click();
  await expect(marta.getByRole('status').filter({ hasText: 'Ready' })).toBeVisible();
  await expect(marta.getByRole('heading', { name: 'Finished tasks' })).toBeVisible();
  const download = marta.waitForEvent('download');
  await marta.getByRole('link', { name: 'Tasks as CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^BILL-tasks-.*\.csv$/);
});

test('a pipeline reports a release with a token, and a person records a problem and its recovery', async ({ page, request }) => {
  await newWorkspace(page);
  await newProject(page);
  await newTask(page, 'Ship the thing');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Deployments' }).click();
  const environments = page.locator('section, div').filter({ has: page.getByRole('button', { name: 'Add environment' }) }).last();
  await environments.getByLabel('Name').fill('production');
  await environments.getByLabel('Used by customers').selectOption({ label: 'Yes, this is production' });
  await page.getByRole('button', { name: 'Add environment' }).click();
  await expect(page.getByText('Production', { exact: true })).toBeVisible();
  await page.getByPlaceholder('GitHub Actions').fill('CI');
  await page.getByRole('button', { name: 'Create token' }).click();
  const token = await page.locator('code').filter({ hasText: /^dvt_/ }).innerText();

  const now = Date.now();
  const report = await request.post('/api/v1/ingest/deployments', {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      environment: 'production', source: 'e2e', externalId: '1', commitSha: 'abcdef1234', workflowName: 'Release', status: 'SUCCEEDED', startedAt: new Date(now - 90_000).toISOString(), finishedAt: new Date(now - 1000).toISOString(),
      steps: [{ name: 'Run the tests', result: 'SUCCEEDED', seconds: 42 }], commits: [{ sha: 'abcdef1234', committedAt: new Date(now - 7_200_000).toISOString(), subject: 'WEB-1 Ship the thing' }],
    },
  });
  expect(report.status()).toBe(200);

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Deployments' }).click();
  await page.getByRole('link', { name: 'Website abcdef1' }).click();
  await expect(page.getByRole('cell', { name: 'Run the tests' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'WEB-1 Ship the thing' })).toBeVisible();
  await page.getByRole('button', { name: 'Record a problem' }).click();
  await page.getByRole('button', { name: 'Record the recovery' }).click();
  await expect(page.getByText('Caused a problem, solved')).toBeVisible();
  await page.getByRole('link', { name: 'All deployments' }).click();
  await expect(page.getByText('1 of 1 caused a problem')).toBeVisible();
});

test('a task tells its whole story, the flow opens its tasks, and an activity filter survives a reload', async ({ page }) => {
  await demo(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Insights' }).click();
  const flow = page.getByRole('figure', { name: 'How tasks entered and left the sprint' });
  const group = flow.getByRole('button', { name: /Planned/ });
  const count = Number((await group.innerText()).match(/\d+/)![0]);
  await group.click();
  await expect(page.getByText(`${count} tasks in this group`)).toBeVisible();
  const rows = page.getByRole('table', { name: 'Tasks in the chosen group' }).getByRole('row');
  await expect(rows).toHaveCount(count + 1);

  // The number beside a bar is the number of tasks in the list that it opens.
  const bug = page.getByRole('list', { name: 'Finished tasks by type' }).getByRole('link', { name: /Bug/ });
  const bugs = (await bug.innerText()).match(/\d+/)![0];
  await bug.click();
  await expect(page.getByRole('status').filter({ hasText: `${bugs} tasks` })).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Activity' }).click();
  await page.getByLabel('What').selectOption({ label: 'Comments' });
  await page.getByLabel('Person').selectOption({ label: 'Yuki Tanaka' });
  const first = page.getByRole('main').getByRole('listitem').first();
  await expect(first).toContainText('Yuki Tanaka commented on');
  await page.reload();
  await expect(page.getByLabel('Person').locator('option:checked')).toHaveText('Yuki Tanaka');
  await expect(first).toContainText('Yuki Tanaka commented on');
  await first.getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
  await expect(page.getByText('created this task')).toBeVisible();
});

test('trends narrow by project and period, and agree with the live pages', async ({ page }) => {
  await demo(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Analytics' }).click();
  await expect(page.getByText(/^Data up to/)).toBeVisible();
  const card = (label: string) => page.locator('div').filter({ has: page.getByText(label, { exact: true }) }).last();
  await page.getByLabel('Project', { exact: true }).selectOption({ label: 'Billing API' });
  await page.getByLabel('Period', { exact: true }).selectOption({ label: 'Last 12 weeks' });
  await expect(page.getByRole('table', { name: 'Projects side by side' }).getByRole('row')).toHaveCount(2);
  const finished = (await card('Finished tasks').innerText()).match(/\n(\d+)/)![1]!;
  const cycle = (await card('Cycle time').innerText()).match(/[\d.]+ (days|h)/)![0];
  const search = new URL(page.url()).search;
  await page.goto(page.url().replace('/analytics', '/insights'));
  expect(new URL(page.url()).search).toBe(search);
  await expect(card('Finished tasks')).toContainText(finished);
  await expect(card('Cycle time')).toContainText(cycle);
});

test('the assistant answers from records, links to them, and says when it does not know', async ({ page }) => {
  await demo(page);
  await page.getByRole('link', { name: 'Projects' }).first().click();
  await page.getByRole('link', { name: 'Billing API' }).first().click();
  await page.getByRole('button', { name: 'Ask the assistant' }).click();
  const chat = page.getByRole('log', { name: 'Conversation' });
  // The question names no project, so the one on screen counts.
  await page.getByLabel('Your question').fill('How is the progress?');
  await page.keyboard.press('Enter');
  const fact = chat.getByRole('list', { name: 'Recorded facts' }).getByText(/^Billing API: \d+ of \d+ tasks are done/);
  await expect(fact).toBeVisible();
  const numbers = /(\d+) of (\d+)/.exec((await fact.textContent())!)!;
  await expect(page.getByText(`${numbers[1]} of ${numbers[2]} tasks`, { exact: false }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Open as a page' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Assistant' })).toBeVisible();
  await expect(chat.getByRole('heading', { name: 'How is the progress?' })).toBeVisible();
  await page.getByLabel('Your question').fill('What is the weather in Berlin?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(chat.getByText('No record', { exact: false })).toBeVisible();
  await page.getByLabel('Your question').fill('What is overdue?');
  await page.keyboard.press('Enter');
  await expect(chat.getByText('Suggested by the assistant, not recorded').last()).toBeVisible();
  await chat.getByRole('link', { name: /^Source \d+: Tasks in Billing API that are overdue/ }).first().click();
  await expect(page).toHaveURL(/\/tasks\?projectId=.*due=overdue/);

  // The conversation is kept, and can be deleted.
  await page.goBack();
  await expect(chat.getByRole('article')).toHaveCount(3);
  await page.getByRole('button', { name: 'Delete the conversation "How is the progress?"' }).first().click();
  await expect(page.getByText('Conversation deleted')).toBeVisible();
});

test('a period on the Insights page can be summarized in words', async ({ page }) => {
  await demo(page);
  await page.getByRole('link', { name: 'Insights' }).click();
  await page.getByRole('button', { name: 'Summarize' }).click();
  const facts = page.getByRole('list', { name: 'Recorded facts' });
  await expect(facts.getByText(/successful production releases/)).toBeVisible();
  await expect(page.getByText('Written by: Built-in rules.')).toBeVisible();
});

test('without the analytics database, only the Analytics page is affected, and it says so', async ({ page }) => {
  await demo(page);
  const title = 'Analytics is not available at the moment. Everything else works';
  await page.route('**/analytics/freshness', (route) => route.fulfill({ status: 503, contentType: 'application/problem+json', json: { type: '/problems/analytics-unavailable', title, status: 503, code: 'analytics_unavailable', requestId: 'x', errors: [] } }));
  await page.getByRole('link', { name: 'Analytics' }).click();
  await expect(page.getByText(title)).toBeVisible();
});
