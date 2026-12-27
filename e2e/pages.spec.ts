import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { demo } from './helpers.ts';

/** Every page: no accessibility violations, no sideways scrolling and no console errors, on a phone, a tablet and a computer. */
const paths = ['', '/projects', '/projects/WEB', '/projects/WEB/tasks', '/projects/WEB/sprints', '/projects/WEB/milestones', '/projects/WEB/activity', '/projects/WEB/reports', '/deployments', '/insights', '/analytics', '/assistant', '/activity', '/infrastructure', '/notifications', '/tasks', '/tasks/WEB-1', '/sprints', '/teams', '/settings', '/settings/workspace', '/settings/members', '/settings/assistant', '/settings/integrations'];

for (const width of [375, 768, 1280]) {
  test(`pages at ${width} px`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 820 });
    await demo(page);
    const base = new URL(page.url()).pathname;
    for (const path of paths) {
      await page.goto(base + path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations.map((v) => `${path}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} scrolls sideways`).toBeLessThanOrEqual(0);
    }
    expect(errors).toEqual([]);
  });
}

test('the navigation drawer works on a phone, with the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await demo(page);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Teams' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Teams' })).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
});
