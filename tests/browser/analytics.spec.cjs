// Admin analytics (#/analytics) against a local stand-in for Supabase. The figures are the real
// output of public.staff_analytics for the fixtures in db/tests/analytics.sql (see the fixture's
// note), so the page is tested against what the server actually sends.
const { test, expect } = require('@playwright/test');
const { accessibilityViolations } = require('./accessibility.cjs');
const fs = require('node:fs');
const live = fs.readFileSync('js/catalogue.js', 'utf8').replace("api: { enabled: false, url: '', key: '' }", "api: { enabled: true, url: 'https://test-project.supabase.co', key: 'test-publishable-key' }");
const fixture = JSON.parse(fs.readFileSync('tests/browser/analytics-fixture.json', 'utf8'));
const token = aal => 'h.' + Buffer.from(JSON.stringify({ sub: 'staff-auth-id', aal })).toString('base64url') + '.s';
const ALL = ['overview', 'sales', 'finance', 'products', 'orders', 'customers', 'support', 'marketing', 'geography', 'traffic', 'system', 'security', 'data_quality'];
const FINANCE = ['overview', 'sales', 'finance', 'products', 'customers', 'marketing', 'geography', 'traffic'];

async function setup(page, { roles = ['owner'] } = {}) {
  const calls = [], views = [], owner = roles.includes('owner'), state = { aal: 'aal1' };
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === '127.0.0.1') {
      if (url.pathname.endsWith('/js/catalogue.js')) return route.fulfill({ contentType: 'application/javascript', body: live });
      return route.continue();
    }
    if (url.hostname !== 'test-project.supabase.co') return route.fulfill({ status: 200, body: '' });
    let body = null; try { body = req.postDataJSON(); } catch (e) { /* none */ }
    const p = url.pathname;
    calls.push({ path: p, body });
    let data = null;
    if (p === '/auth/v1/otp') data = {};
    else if (p === '/auth/v1/verify') data = { access_token: token('aal1'), refresh_token: 'r1', expires_in: 3600 };
    else if (p === '/auth/v1/user') data = { id: 'staff-auth-id', email_confirmed_at: '2026-11-01T00:00:00Z', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] };
    else if (p === '/auth/v1/factors/f1/challenge') data = { id: 'c1' };
    else if (p === '/auth/v1/factors/f1/verify') { state.aal = 'aal2'; data = { access_token: token('aal2'), refresh_token: 'r2', expires_in: 3600 }; }
    else if (p === '/rest/v1/users') data = [{ id: 9, name: 'Mutinta Staff', email: 'staff@example.test', phone: null, is_staff: true }];
    else if (p === '/rest/v1/rpc/staff_me') data = { staff: true, mfa_required: true, aal: state.aal, ready: state.aal === 'aal2', roles: state.aal === 'aal2' ? roles : [], name: 'Mutinta Staff' };
    else if (p === '/rest/v1/rpc/staff_analytics_access') data = owner ? fixture.access : { areas: FINANCE, owner: false };
    else if (p === '/rest/v1/rpc/staff_analytics') {
      if (!(owner ? ALL : FINANCE).includes(body.p_area)) return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: 'Your staff role doesn’t include this analytics area', code: '42501' }) });
      data = { ...fixture.areas[body.p_area], from: body.p_from, to: body.p_to, filters: body.p_filters };
    }
    else if (p === '/rest/v1/rpc/staff_analytics_views') data = views;
    else if (p === '/rest/v1/rpc/staff_save_analytics_view') { views.push({ id: views.length + 1, name: body.p_name, config: body.p_config }); data = views.length; }
    else if (p === '/rest/v1/rpc/staff_analytics_targets') data = [{ metric: 'sales', month: '2026-12-01', target: 31000 }];
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  });
  return { calls, views };
}
async function signIn(page, hash) {
  await page.goto('/admin/index.html' + (hash || '#/analytics'));
  await page.getByLabel('Staff email').fill('staff@example.test');
  await page.getByRole('button', { name: 'Send sign-in email' }).click();
  await page.getByLabel('Email code').fill('123456');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('6-digit code from your authenticator app').fill('123456');
  await page.getByRole('button', { name: 'Confirm' }).click();
}
const tabs = page => page.getByRole('navigation', { name: 'Analytics areas' });

test('the owner sees every area, figures from the server, insights and working filters', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const { calls } = await setup(page);
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Analytics', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: 'Analytics' })).toHaveAttribute('aria-current', 'page');
  for (const name of ['Executive overview', 'Sales and revenue', 'Security and audit', 'Data quality', 'Reports and exports', 'Dashboard settings']) await expect(tabs(page).getByRole('link', { name })).toBeVisible();
  // Key figures exactly as the server worked them out
  const kpi = name => page.locator('.ax-kpi').filter({ has: page.locator('.ax-kpi__name', { hasText: new RegExp('^' + name + '$') }) });
  await expect(kpi('Sales').locator('.ax-kpi__value')).toHaveText('K1,195');
  await expect(kpi('Orders').locator('.ax-kpi__value')).toHaveText('3');
  await expect(kpi('Average order value').locator('.ax-kpi__value')).toHaveText('K398.33');
  await expect(kpi('Cancellation rate').locator('.ax-kpi__value')).toHaveText('25%');
  await expect(kpi('Sales')).toContainText('19.5% up on the period before');
  await expect(page.locator('.ax-insights')).toContainText('Sales rose 20% to K1,195');
  await expect(page.locator('.ax-source').first()).toContainText('Google Analytics 4');
  await expect(page.locator('#ax-updated')).toContainText('Last updated');
  // The first request: the last 30 days in Lusaka time, no filters
  const first = calls.find(c => c.path === '/rest/v1/rpc/staff_analytics').body;
  expect(first.p_area).toBe('overview'); expect(first.p_filters).toEqual({});
  expect((new Date(first.p_to) - new Date(first.p_from)) / 864e5).toBe(29);
  // How a figure is worked out
  await kpi('Average order value').getByRole('button', { name: 'How Average order value is worked out' }).click();
  await expect(page.locator('#ax-dialog')).toContainText('Sales ÷ orders');
  await page.locator('#ax-dialog').getByRole('button', { name: 'Close' }).click();
  // Filters reach the server and stay in the address
  await page.getByLabel('Period', { exact: true }).selectOption('90d');
  await page.getByLabel('Province', { exact: true }).selectOption('lusaka');
  await page.getByLabel('Payment', { exact: true }).selectOption('mtn');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page).toHaveURL(/#\/analytics\/overview\?p=90d&province=lusaka&payment_method=mtn$/);
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/staff_analytics').pop().body.p_filters).toEqual({ province: 'lusaka', payment_method: 'mtn' });
  await expect(page.locator('.ax-filtertext')).toContainText('province: lusaka');
  await page.getByRole('button', { name: 'Reset filters' }).click();
  await expect(page).toHaveURL(/#\/analytics\/overview$/);
  await expect(page.getByLabel('Province', { exact: true })).toHaveValue('');
  expect(await accessibilityViolations(page, 'main')).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});

test('every area draws from real server output, with tooltips, legends and drill-down', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const { calls } = await setup(page);
  await signIn(page);
  await expect(page.locator('.ax-kpi').first()).toBeVisible();
  for (const [area, heading, check] of [
    ['sales', 'Sales and revenue', 'Best-selling products'], ['finance', 'Financial', 'Still to collect'], ['products', 'Products and inventory', 'Low and out of stock'],
    ['orders', 'Orders and deliveries', 'From order to delivery'], ['customers', 'Users and customers', 'Who comes back'], ['support', 'Customer care', 'What complaints are about'],
    ['marketing', 'Marketing and conversions', 'Voucher codes'], ['geography', 'Geography', 'Sales by province'], ['traffic', 'Website traffic', 'Visits, devices and traffic sources'],
    ['system', 'System performance', 'Messages by channel'], ['security', 'Security and audit', 'Staff actions over time'], ['data_quality', 'Data quality', 'checks found something to fix']]) {
    await tabs(page).getByRole('link', { name: heading, exact: true }).click();
    await expect(page.getByRole('heading', { name: heading, level: 2 })).toBeVisible();
    await expect(page.locator('#ax-body')).toContainText(check);
    await expect(page.locator('#ax-body')).not.toContainText(/NaN|undefined|\[object/);
    expect(calls.filter(c => c.path === '/rest/v1/rpc/staff_analytics').pop().body.p_area).toBe(area);
  }
  // Sales: a tooltip on keyboard focus, a legend that hides a series, and the figures as a table
  await tabs(page).getByRole('link', { name: 'Sales and revenue' }).click();
  const trend = page.locator('#ax-sales-series');
  await trend.locator('.ax-hit').last().focus();
  await expect(page.locator('#ax-tip')).toBeVisible();
  await expect(page.locator('#ax-tip')).toContainText('Sales K');
  await trend.getByRole('button', { name: 'Moving average' }).click();
  await expect(trend.getByRole('button', { name: 'Moving average' })).toHaveAttribute('aria-pressed', 'false');
  await expect(trend.locator('.ax-series[data-series="1"]')).toHaveClass(/is-off/);
  await page.locator('#ax-sales-products').getByText('Show the figures').click();
  await expect(page.locator('#ax-sales-products table')).toContainText('Lantern');
  await page.locator('#ax-sales-products').getByRole('button', { name: 'Collapse Best-selling products' }).click();
  await expect(page.locator('#ax-sales-products .ax-card__body')).toBeHidden();
  // Geography: selecting a province filters every chart by it
  await tabs(page).getByRole('link', { name: 'Geography' }).click();
  await expect(page.locator('#ax-geo-map')).toContainText('not drawn to scale');
  await page.locator('#ax-geo-map .ax-prov[data-drill="lusaka"]').click();
  await expect(page).toHaveURL(/#\/analytics\/geography\?province=lusaka$/);
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/staff_analytics').pop().body.p_filters).toEqual({ province: 'lusaka' });
  // Find a figure
  await page.getByLabel('Find a figure').fill('refund');
  await expect(page.locator('#ax-find-out')).toContainText('Refunds (Financial)');
  await page.getByLabel('Find a figure').press('Escape');
  await expect(page.locator('#ax-find-out')).toBeHidden();
  expect(await accessibilityViolations(page, 'main')).toEqual([]);
  expect(errors).toEqual([]);
});

test('exports, saved views, targets and the owner\'s access settings work', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const { calls, views } = await setup(page);
  await signIn(page, '#/analytics/sales');
  await expect(page.locator('#ax-sales-series svg')).toBeVisible();
  for (const [button, ext] of [['JSON', '.json'], ['CSV', '.csv'], ['Excel', '.xlsx']]) {
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.ax-top').getByRole('button', { name: button, exact: true }).click()]);
    expect(download.suggestedFilename()).toMatch(new RegExp('^zed-supply-sales-\\d{4}-\\d{2}-\\d{2}-to-\\d{4}-\\d{2}-\\d{2}\\' + ext + '$'));
    const text = fs.readFileSync(await download.path(), 'utf8');
    if (ext === '.json') expect(JSON.parse(text).data.waterfall.items).toBe(1100);
    else expect(text).toContain('sales.waterfall');
    if (ext === '.xlsx') {
      expect(text.startsWith('PK')).toBe(true);
      expect(text).toContain('xl/media/logo.png');
      expect(text).toContain('name="Zed Supply"');
      expect(text).toMatch(/Analytics sales, \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}/);
    }
  }
  const [svg] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Sales over time as SVG' }).click()]);
  const svgText = fs.readFileSync(await svg.path(), 'utf8');
  expect(svgText).toMatch(/^<svg[^>]+xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  // The picture carries the Zed Supply logo above the chart
  expect(svgText).toMatch(/<title>Zed Supply · Sales over time/);
  expect(svgText).toMatch(/<image href="data:image\/png;base64,[A-Za-z0-9+/=]{1000,}"/);
  const [png] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Sales over time as PNG' }).click()]);
  expect(fs.readFileSync(await png.path()).subarray(1, 4).toString()).toBe('PNG');
  // Save the current view, then open it from the list
  page.once('dialog', d => d.accept('Board figures'));
  await page.getByRole('button', { name: 'Save this view' }).click();
  await expect(page.locator('#admin-toast')).toHaveText('View saved');
  expect(views[0].name).toBe('Board figures');
  expect(views[0].config.hash).toBe('#/analytics/sales');
  await expect(page.getByLabel('Saved views')).toContainText('Board figures');
  // Settings: the owner shares an area with a role; finance targets
  await tabs(page).getByRole('link', { name: 'Dashboard settings' }).click();
  await expect(page.getByRole('heading', { name: 'Who sees each area' })).toBeVisible();
  const row = page.locator('tr[data-area="security"]');
  await row.getByLabel('Operations sees Security and audit').check();
  await row.getByRole('button', { name: 'Save Security and audit' }).click();
  await expect(page.locator('#admin-toast')).toHaveText('Security and audit: access saved');
  expect(calls.find(c => c.path === '/rest/v1/rpc/staff_set_analytics_access').body).toEqual({ p_area: 'security', p_roles: ['operations'] });
  await expect(page.locator('#ax-target-list')).toContainText('December 2026');
  await page.getByLabel('Month', { exact: true }).fill('2027-01');
  await page.getByLabel('Target', { exact: true }).fill('40000');
  await page.getByRole('button', { name: 'Save target' }).click();
  await expect(page.locator('#ax-target [role="status"]')).toHaveText('Target saved.');
  expect(calls.find(c => c.path === '/rest/v1/rpc/staff_set_analytics_target').body).toEqual({ p_metric: 'sales', p_month: '2027-01-01', p_target: 40000 });
  // Key figures: hide one and it leaves the overview
  await page.getByRole('checkbox', { name: 'Average order value' }).uncheck();
  await tabs(page).getByRole('link', { name: 'Executive overview' }).click();
  await expect(page.locator('.ax-kpi').first()).toBeVisible();
  await expect(page.locator('.ax-kpi__name', { hasText: 'Average order value' })).toHaveCount(0);
  // Reports: several areas in one printable document
  await tabs(page).getByRole('link', { name: 'Reports and exports' }).click();
  await page.getByLabel('Orders and deliveries').check();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.locator('#ax-report-doc')).toContainText('Zed Supply report');
  await expect(page.locator('#ax-report-doc')).toContainText('From order to delivery');
  expect(await accessibilityViolations(page, 'main')).toEqual([]);
  expect(errors).toEqual([]);
});

test('finance sees only the areas shared with finance, and no access settings', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const { calls } = await setup(page, { roles: ['finance'] });
  await signIn(page, '#/analytics/security');
  await expect(page.getByRole('heading', { name: 'Executive overview', level: 2 })).toBeVisible();
  await expect(tabs(page).getByRole('link', { name: 'Security and audit' })).toHaveCount(0);
  await expect(tabs(page).getByRole('link', { name: 'Orders and deliveries' })).toHaveCount(0);
  expect(calls.filter(c => c.path === '/rest/v1/rpc/staff_analytics').map(c => c.body.p_area)).not.toContain('security');
  await tabs(page).getByRole('link', { name: 'Dashboard settings' }).click();
  await expect(page.getByRole('heading', { name: 'Monthly targets' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Who sees each area' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('failed refresh clears downloads and a late response cannot replace a newer result', async ({ page }) => {
  await setup(page);
  await signIn(page);
  const download = page.locator('.ax-top [data-ax-export="json"]');
  await expect(download).toBeEnabled();
  await page.locator('#ax-tz').selectOption('UTC');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.locator('#ax-updated')).toContainText('11:19 (UTC)');
  const refresh = page.locator('#ax-refresh');
  const endpoint = '**/rpc/staff_analytics';
  const fail = route => route.fulfill({ status: 403, json: { message: 'Area unavailable', code: '42501' } });
  await page.route(endpoint, fail, { times: 1 });
  await refresh.click();
  await expect(page.locator('#ax-retry')).toBeVisible();
  await expect(download).toBeDisabled();
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  const started = page.waitForRequest(endpoint);
  await page.route(endpoint, async route => { await blocked; await fail(route); }, { times: 1 });
  await page.locator('#ax-retry').click();
  await started;
  await refresh.click();
  await expect(download).toBeEnabled();
  const late = page.waitForResponse(endpoint);
  release();
  await (await late).finished();
  await expect(page.locator('#ax-kpis')).toBeVisible();
  await expect(download).toBeEnabled();
  await tabs(page).getByRole('link', { name: 'Dashboard settings' }).click();
  await expect(page.locator('#ax-display')).toBeVisible();
  await expect(download).toBeDisabled();
});

test('printed analytics start with the Zed Supply logo and keep the last-updated time', async ({ page }) => {
  await setup(page);
  await signIn(page, '#/analytics/sales');
  await expect(page.locator('#ax-sales-series svg')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  const logo = await page.evaluate(() => getComputedStyle(document.body, '::before').content);
  expect(logo).toContain('assets/brand/logo-print.png');
  await expect(page.locator('.admin-bar')).toBeHidden();
  await expect(page.locator('#ax-updated')).toBeVisible();
  await expect(page.locator('.ax-top .btn-row')).toBeHidden();
  const loaded = await page.evaluate(() => new Promise(resolve => { const im = new Image(); im.onload = () => resolve(im.naturalWidth); im.onerror = () => resolve(0); im.src = '../assets/brand/logo-print.png'; }));
  expect(loaded).toBe(520);
});

test('chart downloads require the logo and show the title on narrow charts', async ({ page }) => {
  await setup(page);
  await signIn(page, '#/analytics/sales');
  const button = page.getByRole('button', { name: 'Download Payment methods as SVG' });
  await page.route('**/logo-print.png*', route => route.abort(), { times: 1 });
  await button.click();
  await expect(page.locator('#admin-toast')).toContainText('logo could not load');
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const svg = fs.readFileSync(await file.path(), 'utf8');
  expect(svg).toContain('>Payment methods</text>');
  expect(svg).toContain('<image href="data:image/png;base64,');
  // A solid background: the cards' see-through glass would wash the picture out
  expect(svg).not.toMatch(/fill="rgba\(/);
});
