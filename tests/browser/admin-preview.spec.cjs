// The local admin preview (npm run preview:admin, js/admin-preview.js): the admin on this computer
// with sample data, no database or staff account, and nothing sent anywhere.
const { test, expect } = require('@playwright/test');
const { accessibilityViolations } = require('./accessibility.cjs');

async function watch(page) {
  const outside = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    outside.push(url.href);
    return route.abort();
  });
  return { outside, errors };
}

test('the preview opens the admin as the owner without signing in, and sends nothing', async ({ page }) => {
  const { outside, errors } = await watch(page);
  await page.goto('/admin/index.html?preview=1#/analytics');
  await expect(page.locator('.admin-preview-bar')).toContainText('Local preview');
  await expect(page.locator('.admin-preview-bar')).toContainText('Sample data as Owner');
  await expect(page.getByRole('heading', { name: 'Analytics', level: 1 })).toBeVisible();
  await expect(page.locator('.ax-kpi').filter({ hasText: 'Sales' }).first().locator('.ax-kpi__value')).toHaveText('K149,691');
  await expect(page.getByRole('navigation', { name: 'Analytics areas' }).getByRole('link', { name: 'Security and audit' })).toBeVisible();
  // Other sections work too
  await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: /^Orders/ }).click();
  await expect(page.getByRole('link', { name: 'ZS-PREVIEW1' })).toBeVisible();
  // Saving says nothing was saved
  await page.goto('/admin/index.html#/analytics/settings');
  await page.getByLabel('Target', { exact: true }).fill('9000');
  await page.getByRole('button', { name: 'Save target' }).click();
  await expect(page.locator('#admin-toast')).toContainText('Preview: nothing is saved');
  expect(await accessibilityViolations(page)).toEqual([]);
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

test('the preview can show another role, and leaving it returns to the normal page', async ({ page }) => {
  const { outside, errors } = await watch(page);
  await page.goto('/admin/index.html');
  await page.evaluate(() => sessionStorage.setItem('zs-auth-session', 'existing-session'));
  await page.goto('/admin/index.html?preview=1&role=finance#/analytics');
  await expect(page.locator('.admin-preview-bar')).toContainText('Sample data as Finance');
  const tabs = page.getByRole('navigation', { name: 'Analytics areas' });
  await expect(tabs.getByRole('link', { name: 'Financial' })).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Security and audit' })).toHaveCount(0);
  const session = () => page.evaluate(() => sessionStorage.getItem('zs-auth-session'));
  expect(await session()).toBe('existing-session');
  await page.getByRole('link', { name: 'Leave preview' }).click();
  await expect(page.locator('.admin-preview-bar')).toHaveCount(0);
  await expect(page.locator('#admin-main')).toContainText('connected to its database');
  expect(await session()).toBe('existing-session');
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

test('preview saved views keep distinct IDs across edits and deletions', async ({ page }) => {
  await page.goto('/admin/index.html?preview=1#/analytics');
  await expect(page.locator('.admin-preview-bar')).toBeVisible();
  const result = await page.evaluate(async () => {
    const rpc = window.ZSAdmin.rpc;
    const save = name => rpc('staff_save_analytics_view', { p_name: name, p_config: { hash: '#/analytics' } });
    const first = await save('First');
    const second = await save('Second');
    await rpc('staff_delete_analytics_view', { p_id: first });
    const third = await save('Third');
    const edited = await save('Second');
    await rpc('staff_delete_analytics_view', { p_id: third });
    return { second, edited, names: (await rpc('staff_analytics_views', {})).map(v => v.name) };
  });
  expect(result.edited).toBe(result.second);
  expect(result.names).toEqual(['Second']);
});
