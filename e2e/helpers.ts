import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

export const password = 'correct horse battery';
export const newEmail = () => `${randomUUID()}@example.com`;

export async function signUp(page: Page, name = 'Ana Torres', email = newEmail(), path = '/sign-up') {
  await page.goto(path);
  if (path !== '/sign-up') await page.getByRole('link', { name: 'create an account' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  return email;
}

export async function newWorkspace(page: Page, name = `Studio ${randomUUID().slice(0, 6)}`) {
  await signUp(page);
  await page.getByLabel('Workspace name').fill(name);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Start with a project' }).or(page.getByText('Start with a project'))).toBeVisible();
  return name;
}

export async function newProject(page: Page, name = 'Website', key = 'WEB') {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'New project' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Key').fill(key);
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

/** From any page with a New task button. */
export async function newTask(page: Page, title: string, fields: Record<string, string> = {}) {
  await page.getByRole('button', { name: 'New task', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill(title);
  for (const [label, value] of Object.entries(fields)) {
    const field = dialog.getByLabel(label, { exact: true });
    if (await field.evaluate((e) => e.tagName === 'SELECT')) await field.selectOption({ label: value });
    else await field.fill(value);
  }
  await dialog.getByRole('button', { name: 'Create task' }).click();
  await expect(dialog).toBeHidden();
}

export async function demo(page: Page, email = 'demo@example.com') {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('devtrack-demo');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
}
export const column = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
