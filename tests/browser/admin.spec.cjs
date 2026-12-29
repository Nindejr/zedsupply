// The admin panel (/admin/) against local stand-ins for Supabase Auth and the database.
// Nothing is activated and no message or money moves.
const { test, expect } = require('@playwright/test');
const { accessibilityViolations } = require('./accessibility.cjs');
const fs = require('node:fs');
const live = fs.readFileSync('js/catalogue.js', 'utf8').replace("api: { enabled: false, url: '', key: '' }", "api: { enabled: true, url: 'https://test-project.supabase.co', key: 'test-publishable-key' }");
const token = aal => 'h.' + Buffer.from(JSON.stringify({ sub: 'staff-auth-id', aal })).toString('base64url') + '.s';

const application = { id: 'app-1', business: 'Kafue Solar Traders', contact_name: 'Mwila Banda', phone: '+260977123456', email: 'buyer@example.test', town: 'Kafue', pacra: null,
  categories: ['Solar, Power & Energy'], about: 'Solar lamps and panels', status: 'new', staff_note: null, seller_id: null, created_at: '2026-11-03T08:00:00Z' };
// Sales by day ending 7 November 2026: K0 on the first day, then rising
function salesReport(days) {
  const series = Array.from({ length: days }, (_, i) => ({ day: new Date(Date.UTC(2026, 10, 7 - (days - 1 - i))).toISOString().slice(0, 10), orders: i % 3, sales: i % 3 ? 100 * i : 0 }));
  const total = series.reduce((a, d) => a + d.sales, 0), orders = series.reduce((a, d) => a + d.orders, 0);
  return { days, from: series[0].day, to: '2026-11-07', series, totals: { orders, sales: total, discounts: 150, delivery: 400 }, previous: { orders: orders * 2, sales: total / 2 }, cancelled: 1,
    products: [{ id: 'SA1', title: 'Cement', units: 12, sales: 1800 }, { id: 'SA2', title: 'Solar lamp', units: 3, sales: 600 }],
    departments: [{ id: 'build', name: 'Building', sales: 1800 }], payments: [{ method: 'mtn_momo', orders: 5, sales: 2000 }, { method: 'cod', orders: 1, sales: 400 }] };
}
const vouchers = [{ code: 'TAKE50', label: 'K50 off your first order', percent: null, amount: 50, max_off: null, min_spend: 200, active: true, starts: null, ends: '2026-12-31', max_uses: 100, uses_per_buyer: 1, uses: 3, discount_given: 150, sales: 1200, last_used: '2026-11-06T10:00:00Z' },
  { code: 'BIG20', label: null, percent: 20, amount: null, max_off: 150, min_spend: 0, active: false, starts: null, ends: null, max_uses: null, uses_per_buyer: null, uses: 0, discount_given: 0, sales: 0, last_used: null }];
async function setup(page, { roles = ['owner'], staff = true, enrolled = false, applications = [], beforeAiMigration = false } = {}) {
  const calls = [], state = { aal: 'aal1', enrolled };
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === '127.0.0.1') {
      if (url.pathname.endsWith('/js/catalogue.js')) return route.fulfill({ contentType: 'application/javascript', body: live });
      return route.continue();
    }
    if (url.hostname !== 'test-project.supabase.co') return route.fulfill({ status: 200, body: '' });
    let body = null; try { body = req.postDataJSON(); } catch (e) { /* none */ }
    calls.push({ path: url.pathname, body, query: url.search });
    const p = url.pathname;
    let data = [];
    if (p === '/auth/v1/otp') data = {};
    else if (p === '/auth/v1/verify') data = { access_token: token('aal1'), refresh_token: 'r1', expires_in: 3600 };
    else if (p === '/auth/v1/user') data = { id: 'staff-auth-id', email: 'staff@example.test', email_confirmed_at: '2026-11-01T00:00:00Z', factors: state.enrolled ? [{ id: 'f1', factor_type: 'totp', status: 'verified' }] : [] };
    else if (p === '/auth/v1/factors') data = { id: 'f1', type: 'totp', totp: { qr_code: '<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>', secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/x' } };
    else if (p === '/auth/v1/factors/f1/challenge') data = { id: 'c1' };
    else if (p === '/auth/v1/factors/f1/verify') {
      if (body.code !== '123456') return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ msg: 'Invalid TOTP code entered' }) });
      state.aal = 'aal2'; state.enrolled = true; data = { access_token: token('aal2'), refresh_token: 'r2', expires_in: 3600 };
    }
    else if (p === '/rest/v1/users') data = [{ id: 9, name: 'Mutinta Staff', email: 'staff@example.test', phone: null, is_staff: staff }];
    else if (p === '/rest/v1/rpc/staff_me') data = { staff, mfa_required: true, aal: state.aal, ready: staff && state.aal === 'aal2', roles: staff && state.aal === 'aal2' ? roles : [], name: 'Mutinta Staff' };
    else if (p === '/rest/v1/rpc/staff_dashboard') data = { orders_today: 4, sales_today: 1840, to_confirm: 2, fee_to_quote: 1, to_dispatch: 3, in_transit: 1, payments_to_check: 1, cancellations: 0, returns: 0, complaints: 1, seller_applications: 2, rider_applications: 0, listings_to_review: 1, messages_failed: 1, messages_waiting: 0, staff_actions_today: 5 };
    else if (p === '/rest/v1/orders' && url.search.includes('ref=eq.ZS-ADMIN001')) data = [{ id: 41, ref: 'ZS-ADMIN001', status: 'placed', created_at: '2026-11-07T08:00:00Z', contact_name: 'Chanda Mwila', recipient_phone: '+260970000001', buyer_town: 'Lusaka', deliver_to: 'Kabulonga, Lusaka', fulfilment: 'delivery', total_zmw: 300, delivery_zmw: null, paid_zmw: 0, payment_status: 'unpaid', heavy_delivery: true,
      order_items: [{ id: 1, quantity: 2, unit_price_zmw: 150, product_id: 'SA1', products: { title: 'Cement', seller_id: 'sa-store' } }], order_cancellations: [], payments: [], payment_attempts: [], order_parcels: [{ seller_id: 'sa-store', speed: 'truck', fee_zmw: null }], shipment_events: [] }];
    else if (p === '/rest/v1/orders') data = [{ id: 41, ref: 'ZS-ADMIN001', status: 'placed', created_at: '2026-11-07T08:00:00Z', contact_name: 'Chanda Mwila', recipient_phone: '+260970000001', fulfilment: 'delivery', total_zmw: 300, delivery_zmw: null }];
    else if (p === '/rest/v1/rpc/staff_notifications') data = [{ id: 7, channel: 'whatsapp', to: '+260970000001', template: 'handover_code', status: 'failed', attempts: 5, last_error: 'Provider HTTP 400', created_at: '2026-11-07T08:00:00Z', order_ref: 'ZS-ADMIN001', payload: { ref: 'ZS-ADMIN001' } }];
    else if (p === '/rest/v1/rpc/staff_audit') data = [{ id: 3, action: 'set_delivery_fee', target: 'ZS-ADMIN001', detail: { fee: 350 }, at: '2026-11-07T09:00:00Z', by: 'Mutinta Staff' }];
    else if (p === '/rest/v1/rpc/delivery_settings') data = { rates: [{ id: 1, courier: null, zone: 'town', speed: 'standard', fee: 45, kg: 5, perKg: 5, days: [1, 2], active: true }], freeDelivery: { min: null, zones: [] }, defaultKg: 1, origin: null, sameDay: { cutoff: 11, towns: [] }, closedDays: [0] };
    else if (p === '/rest/v1/rpc/staff_sellers_for_listings') data = [{ id: 'sa-store', name: 'Admin test store', city: 'Lusaka', verified: true, vat_registered: false, tpin: null }];
    else if (p === '/rest/v1/seller_applications' || p === '/rest/v1/rider_applications') data = applications;
    else if (p === '/rest/v1/rpc/staff_approve_application') data = body.store_id;
    else if (p === '/rest/v1/rpc/staff_list') data = [{ id: 9, name: 'Mutinta Staff', email: 'staff@example.test', you: true, roles: ['owner'], last_action: '2026-11-07T09:00:00Z' },
      { id: 12, name: 'Bwalya Ops', email: 'ops@example.test', you: false, roles: ['operations'], last_action: null }];
    else if (p === '/rest/v1/rpc/staff_set_roles') data = { email: body.account_email, roles: body.new_roles };
    else if (p === '/rest/v1/rpc/staff_shop_settings') data = { vat_registered: false, vat_registration_verified: false, vat_rate: 16, vat_included: true, commission_pct: 0, payout_hold_days: 3, cod_max_zmw: 1500, cod_min_delivered: 1,
      layby_enabled: false, layby_deposit_pct: 20, layby_weeks: 8, support_reply_hours: null, staff_mfa_required: true, site_url: 'https://nindejr.github.io/zedsupply/',
      ...(beforeAiMigration ? {} : { ai_enabled: true, ai_daily_per_person: 20, ai_daily_for_shop: 300, late_credit_pct: 7, order_cutoff_hour: 14 }) };
    else if (p === '/rest/v1/seller_payouts') data = [{ id: 31, seller_id: 'sa-store', amount_zmw: 270, commission_zmw: 30, status: 'due', release_after: '2026-11-06T00:00:00Z', paid_at: null, reference: null, created_at: '2026-11-01T00:00:00Z', sellers: { name: 'Admin test store' }, orders: { ref: 'ZS-ADMIN001' } },
      { id: 32, seller_id: 'sa-store', amount_zmw: 90, commission_zmw: 10, status: 'due', release_after: '2026-11-06T00:00:00Z', paid_at: null, reference: null, created_at: '2026-11-02T00:00:00Z', sellers: { name: 'Admin test store' }, orders: { ref: 'ZS-ADMIN002' } }];
    else if (p === '/rest/v1/rpc/staff_mark_payouts_paid') data = body.payout_ids.length;
    else if (p === '/rest/v1/rpc/staff_listing_reports') data = [{ id: 5, product_id: 'SA1', title: 'Designer handbag', image: '', listing_status: 'active', seller_id: 'sa-store', seller: 'Admin test store',
      reason: 'counterfeit', details: 'The logo is wrong', status: 'open', created_at: '2026-12-08T09:00:00Z', reports_on_listing: 2 }];
    else if (p === '/rest/v1/rpc/staff_ai_usage') data = { requests: 12, done: 11, people: 3, input_tokens: 18400, output_tokens: 4100 };
    else if (p === '/rest/v1/rpc/staff_sales_report') data = salesReport(body.p_days);
    else if (p === '/rest/v1/rpc/staff_vouchers') data = vouchers;
    else if (p === '/rest/v1/rpc/staff_save_voucher') data = { code: body.v.code, created: !vouchers.some(v => v.code === body.v.code) };
    else if (p.startsWith('/rest/v1/rpc/staff_')) data = null;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  });
  return { calls, state };
}
async function signIn(page) {
  await page.goto('/admin/index.html');
  await page.getByLabel('Staff email').fill('staff@example.test');
  await page.getByRole('button', { name: 'Send sign-in email' }).click();
  await page.getByLabel('Email code').fill('123456');
  await page.getByRole('button', { name: 'Continue' }).click();
}

test('staff sign in, set up an authenticator app, and see what needs attention', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const { calls } = await setup(page);
  await signIn(page);
  const otp = calls.find(c => c.path === '/auth/v1/otp');
  expect(otp.body).toEqual({ email: 'staff@example.test', create_user: false });
  expect(new URLSearchParams(otp.query).get('redirect_to')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/admin\/index\.html$/);
  // No authenticator yet: set one up
  await expect(page.getByRole('heading', { name: 'Set up your authenticator app' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('zs-admin-link'))).toBeNull();
  // Supabase sends raw SVG markup; it shows as an image that has actually loaded
  await expect(page.locator('.admin-qr')).toBeVisible();
  expect(await page.locator('.admin-qr').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(page.locator('.admin-key')).toHaveText('JBSWY3DPEHPK3PXP');
  await expect(page.locator('#admin-nav')).toBeHidden();
  await page.getByLabel('6-digit code from the app').fill('654321');
  await page.getByRole('button', { name: 'Finish set-up' }).click();
  await expect(page.locator('#ad-enrol [role="status"]')).toHaveText('Invalid TOTP code entered');
  await page.getByLabel('6-digit code from the app').fill('123 456');
  await page.getByRole('button', { name: 'Finish set-up' }).click();
  // Ready: the dashboard and every section for the owner
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  await expect(page.locator('.admin-tile').filter({ hasText: 'Delivery fees to quote' })).toContainText('1');
  await expect(page.locator('.admin-tile').filter({ hasText: 'Sales today' })).toContainText('K1,840');
  const nav = page.getByRole('navigation', { name: 'Admin sections' });
  for (const s of ['Dashboard', 'Orders', 'Payments', 'Support', 'Applications', 'Listings', 'Delivery prices', 'Messages', 'Audit log']) await expect(nav.getByRole('link', { name: new RegExp('^' + s) })).toBeVisible();
  await expect(page.locator('#admin-who')).toContainText('Mutinta Staff · Owner');
  expect(await accessibilityViolations(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});

// Supabase's built-in email sender sends a link, not a code: the link returns with the session in the fragment
const linkHash = '#access_token=' + token('aal1') + '&refresh_token=r1&expires_in=3600&token_type=bearer&type=magiclink';
async function askForLink(page, mail = 'Staff@Example.test') {
  await page.goto('/admin/index.html');
  await page.getByLabel('Staff email').fill(mail);
  await page.getByRole('button', { name: 'Send sign-in email' }).click();
  await expect(page.getByLabel('Email code')).toBeVisible();
}
// The link opens a fresh page, as it does from an email
async function openLink(page, hash = linkHash) {
  await page.goto('about:blank');
  await page.goto('/admin/index.html' + hash);
}

test('the sign-in link from the email signs staff in, in the browser that asked for it', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await setup(page);
  await askForLink(page);
  await openLink(page);
  await expect(page.getByRole('heading', { name: 'Set up your authenticator app' })).toBeVisible();
  // The tokens leave the address bar and the request is used up
  expect(new URL(page.url()).hash).toBe('#/dashboard');
  expect(await page.evaluate(() => localStorage.getItem('zs-admin-link'))).toBeNull();
  await page.getByLabel('6-digit code from the app').fill('123456');
  await page.getByRole('button', { name: 'Finish set-up' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a sign-in link is refused when this browser did not ask, it is stale, it is for another email, or it expired', async ({ page }) => {
  const { calls } = await setup(page);
  const signedIn = () => page.evaluate(() => sessionStorage.getItem('zs-auth-session'));
  // Nobody asked for a link in this browser
  await openLink(page);
  await expect(page.locator('#ad-email [role="status"]')).toContainText('same browser where you asked for it');
  expect(new URL(page.url()).hash).toBe('#/dashboard');
  expect(await signedIn()).toBeNull();
  expect(calls.some(c => c.path === '/auth/v1/user')).toBe(false);
  // Asked more than an hour ago
  await askForLink(page);
  await page.evaluate(() => { const v = JSON.parse(localStorage.getItem('zs-admin-link')); v.at -= 3601e3; localStorage.setItem('zs-admin-link', JSON.stringify(v)); });
  await openLink(page);
  await expect(page.locator('#ad-email [role="status"]')).toContainText('within an hour');
  expect(await signedIn()).toBeNull();
  // A link for a different account than the one asked for is rejected before loading a profile
  await askForLink(page, 'someone.else@example.test');
  await openLink(page);
  await expect(page.locator('#ad-email [role="status"]')).toContainText('different email address');
  expect(await signedIn()).toBeNull();
  expect(calls.some(c => c.path === '/auth/v1/logout')).toBe(false);
  // An expired or used link comes back with an error instead of a session
  await askForLink(page);
  await openLink(page, '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  await expect(page.locator('#ad-email [role="status"]')).toContainText('expired or was already used');
  expect(new URL(page.url()).hash).toBe('#/dashboard');
});

test('an enrolled staff member confirms with the app code, quotes a delivery fee, confirms an order and resends a message', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const { calls } = await setup(page, { enrolled: true });
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Confirm it\'s you' })).toBeVisible();
  await page.getByLabel('6-digit code from your authenticator app').fill('123456');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  await page.locator('.admin-tile').filter({ hasText: 'Delivery fees to quote' }).click();
  await expect(page.getByRole('heading', { name: 'Orders', level: 1 })).toBeVisible();
  expect(calls.filter(c => c.path === '/rest/v1/orders').pop().query).toContain('delivery_zmw=is.null');
  await page.getByRole('link', { name: 'ZS-ADMIN001' }).click();
  await expect(page.getByRole('heading', { name: 'Order ZS-ADMIN001' })).toBeVisible();
  await expect(page.getByLabel('Delivery fee (K)')).toBeVisible();
  await page.getByLabel('Delivery fee (K)').fill('350');
  await page.getByLabel('Note (kept in the log)').fill('Truck from the Lusaka depot');
  await page.getByRole('button', { name: 'Set delivery fee' }).click();
  await expect(page.locator('#admin-toast')).toHaveText('Delivery fee set');
  expect(calls.find(c => c.path === '/rest/v1/rpc/staff_set_delivery_fee').body).toEqual({ order_ref: 'ZS-ADMIN001', fee: 350, note: 'Truck from the Lusaka depot' });
  await page.getByRole('button', { name: 'Confirm order' }).click();
  await expect.poll(() => calls.find(c => c.path === '/rest/v1/rpc/staff_order_step') && calls.find(c => c.path === '/rest/v1/rpc/staff_order_step').body).toEqual({ order_id: 41, step: 'confirmed' });
  // Messages: a failed one is sent again; the handover code itself isn't shown
  await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: /^Messages/ }).click();
  await expect(page.locator('.admin-table')).toContainText('handover code');
  await page.getByRole('button', { name: 'Send again' }).click();
  await expect.poll(() => (calls.find(c => c.path === '/rest/v1/rpc/staff_retry_notification') || {}).body).toEqual({ notification_id: 7 });
  // Audit log search
  await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: 'Audit log' }).click();
  await page.getByLabel('Search the log').fill('ZS-ADMIN001');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/staff_audit').pop().body.search).toBe('ZS-ADMIN001');
  await expect(page.locator('.admin-table')).toContainText('set delivery fee');
  // Delivery prices use the shared editor and the logged staff functions
  await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: 'Delivery prices' }).click();
  await page.getByLabel('Rate 1: fee in kwacha').fill('50');
  await page.getByRole('button', { name: 'Save delivery prices' }).click();
  await expect.poll(() => (calls.find(c => c.path === '/rest/v1/rpc/staff_save_delivery_rate') || {}).body).toEqual({ courier: null, zone: 'town', speed: 'standard', fee: 50, included_kg: 5, per_kg: 5, min_days: 1, max_days: 2, active: true });
  expect(errors).toEqual([]);
});

test('roles decide which sections show, and a buyer account is refused', async ({ page }) => {
  await setup(page, { roles: ['support'], enrolled: true });
  await signIn(page);
  await page.getByLabel('6-digit code from your authenticator app').fill('123456');
  await page.getByRole('button', { name: 'Confirm' }).click();
  const nav = page.getByRole('navigation', { name: 'Admin sections' });
  await expect(nav.getByRole('link', { name: /^Support/ })).toBeVisible();
  await expect(nav.getByRole('link', { name: /^Delivery prices/ })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: /^Payments/ })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: /^Listings/ })).toHaveCount(0);
  await page.goto('/admin/index.html#/orders/ZS-ADMIN001');
  await expect(page.getByRole('heading', { name: 'Order ZS-ADMIN001' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirm order' })).toHaveCount(0);
  await expect(page.getByLabel('Delivery fee (K)')).toHaveCount(0);
});

test('a buyer account is refused, and without the connection the page explains', async ({ page, context }) => {
  await setup(page, { staff: false });
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Staff only' })).toBeVisible();
  await expect(page.locator('#admin-nav')).toBeHidden();
  const plain = await context.newPage();
  await plain.goto('/admin/index.html');
  await expect(plain.getByRole('heading', { name: 'Admin panel' })).toBeVisible();
  await expect(plain.locator('main')).toContainText('works once the shop is connected');
  expect(await plain.evaluate(() => document.querySelector('meta[name="robots"]').content)).toBe('noindex, nofollow');
});

async function confirmApp(page) {
  await page.getByLabel('6-digit code from your authenticator app').fill('123456');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
}
const navTo = (page, name) => page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: new RegExp('^' + name) }).click();

test('listing moderation shows real photos, opens the original, and explains missing or broken images', async ({ page }) => {
  await setup(page, { enrolled: true });
  await page.route('**/rest/v1/products?**', route => route.fulfill({ json: [
    { id: 'photo-1', title: 'Studio product', price_zmw: 150, seller_id: 'store', department_id: 'tech', image: 'assets/products/C001.webp' },
    { id: 'photo-2', title: 'Missing photo', price_zmw: 150, seller_id: 'store', department_id: 'tech', image: '' },
    { id: 'photo-3', title: 'Broken photo', price_zmw: 150, seller_id: 'store', department_id: 'tech', image: 'assets/products/missing-review-photo.webp' },
    { id: 'photo-4', title: 'Unsafe photo', price_zmw: 150, seller_id: 'store', department_id: 'tech', image: 'javascript:alert(1)' },
    { id: 'photo-5', title: 'Hosted photo', price_zmw: 150, seller_id: 'store', department_id: 'tech', image: 'https://test-project.supabase.co/storage/v1/object/public/products/photo.webp' }
  ] }));
  await page.route('**/storage/v1/object/public/products/photo.webp', route => route.fulfill({ contentType: 'image/webp', body: fs.readFileSync('assets/products/C001.webp') }));
  await signIn(page); await confirmApp(page); await navTo(page, 'Listings');
  const image = page.getByRole('img', { name: 'Studio product', exact: true });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBe(600);
  await expect(page.getByRole('link', { name: 'Open photo of Studio product (opens in a new tab)', exact: true })).toHaveAttribute('href', /\/assets\/products\/C001.webp$/);
  await expect.poll(() => page.getByRole('img', { name: 'Hosted photo', exact: true }).evaluate(img => img.naturalWidth)).toBe(600);
  for (const title of ['Missing photo', 'Broken photo', 'Unsafe photo']) {
    await expect(page.locator('tr', { has: page.getByRole('rowheader').filter({ hasText: title }) }).getByText('Photo unavailable')).toBeVisible();
  }
  expect(await accessibilityViolations(page, 'main')).toEqual([]);
});

test('pending admin reads cannot redraw private content after sign-out', async ({ page }) => {
  await setup(page, { enrolled: true });
  await signIn(page); await confirmApp(page);
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  let requested = false;
  await page.route('**/rest/v1/orders?**', async route => {
    requested = true;
    await pending;
    await route.fulfill({ json: [{ id: 41, ref: 'PRIVATE-ORDER', contact_name: 'Private buyer', status: 'placed' }] });
  });
  await navTo(page, 'Orders');
  await expect.poll(() => requested).toBe(true);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Staff sign-in' })).toBeVisible();
  await Promise.all([page.waitForResponse(response => response.url().includes('/rest/v1/orders?')), Promise.resolve().then(release)]);
  await expect(page.getByRole('heading', { name: 'Staff sign-in' })).toBeVisible();
  await expect(page.locator('#admin-nav')).toBeHidden();
  await expect(page.locator('main')).not.toContainText('PRIVATE-ORDER');
});

test('status colours distinguish completed work from unpaid and in-progress work', async ({ page }) => {
  await setup(page, { enrolled: true });
  await signIn(page); await confirmApp(page);
  const classes = await page.evaluate(() => Object.fromEntries(['paid', 'unpaid', 'active', 'inactive', 'delivered', 'delivery pending', 'verified', 'failed'].map(status => {
    const node = document.createElement('div'); node.innerHTML = window.ZSAdmin.status(status);
    return [status, node.firstChild.className];
  })));
  for (const status of ['paid', 'active', 'delivered', 'verified']) expect(classes[status]).toContain('status--ok');
  for (const status of ['unpaid', 'inactive', 'delivery pending']) expect(classes[status]).toContain('status--wait');
  expect(classes.failed).toContain('status--bad');
});

test('applications page through, filter by status and search, as the old staff screen did', async ({ page }) => {
  const many = Array.from({ length: 26 }, (_, i) => ({ ...application, id: 'app-' + i, business: 'Shop number ' + i }));
  const { calls } = await setup(page, { enrolled: true, applications: many });
  await signIn(page); await confirmApp(page);
  const reads = () => calls.filter(c => c.path === '/rest/v1/seller_applications').map(c => decodeURIComponent(c.query));
  await navTo(page, 'Applications');
  await expect(page.locator('main article')).toHaveCount(25);
  expect(reads().at(-1)).toContain('status=in.(new,review)');
  expect(reads().at(-1)).toContain('order=created_at.asc,id.asc&limit=26&offset=0');
  await expect(page.locator('main')).toContainText('Showing 1–25, oldest first.');
  await page.getByRole('link', { name: 'Next page', exact: true }).click();
  await expect.poll(() => reads().at(-1)).toContain('offset=25');
  await expect(page.getByRole('link', { name: 'Previous page', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Awaiting applicant', exact: true }).click();
  await expect.poll(() => reads().at(-1)).toContain('status=in.(info_needed)');
  await page.getByRole('searchbox', { name: 'Search applications' }).fill('0977 123456');
  await page.getByRole('button', { name: 'Search applications', exact: true }).click();
  await expect.poll(() => reads().at(-1)).toContain('or=(business.ilike."*0977 123456*",contact_name.ilike."*0977 123456*",email.ilike."*0977 123456*",phone.ilike."*977123456*",town.ilike."*0977 123456*",pacra.ilike."*0977 123456*")');
  expect(reads().at(-1)).toContain('offset=0');
  await page.getByRole('searchbox', { name: 'Search applications' }).fill('Kafue, (x)"');
  await page.getByRole('button', { name: 'Search applications', exact: true }).click();
  await expect.poll(() => reads().at(-1)).toContain('business.ilike."*Kafue x*"');
  // Riders have their own views, including the in-person checks
  await page.getByRole('link', { name: 'Riders', exact: true }).click();
  await expect(page.getByRole('link', { name: 'In-person checks', exact: true })).toBeVisible();
});

test('staff review, ask about and approve a seller application', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const { calls } = await setup(page, { enrolled: true, applications: [application] });
  await signIn(page); await confirmApp(page);
  await navTo(page, 'Applications');
  const card = page.locator('article', { hasText: 'Kafue Solar Traders' });
  await expect(card).toContainText('+260977123456');
  await card.getByRole('button', { name: 'Mark under review' }).click();
  await expect.poll(() => (calls.find(c => c.path === '/rest/v1/rpc/staff_review_application') || {}).body).toEqual({ application: 'app-1', decision: 'review', note: null });
  // The list reloads after each decision; wait for it before typing
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/seller_applications').length).toBe(2);
  await card.getByLabel('Message to the applicant', { exact: true }).fill('Please add your PACRA number.');
  await card.getByRole('button', { name: 'Ask for more information' }).click();
  await expect.poll(() => (calls.filter(c => c.path === '/rest/v1/rpc/staff_review_application')[1] || {}).body).toEqual({ application: 'app-1', decision: 'info_needed', note: 'Please add your PACRA number.' });
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/seller_applications').length).toBe(3);
  await expect(card.getByLabel('Store ID (used in web addresses)')).toHaveValue('kafue-solar-traders');
  await card.getByRole('button', { name: 'Approve and open store' }).click();
  await expect.poll(() => (calls.find(c => c.path === '/rest/v1/rpc/staff_approve_application') || {}).body).toEqual({ application: 'app-1', store_id: 'kafue-solar-traders', store_name: 'Kafue Solar Traders', note: null });
  await expect(page.locator('#admin-toast')).toContainText('Store kafue-solar-traders is open');
  expect(errors).toEqual([]);
});

test('changing a delivery rate\'s route removes its old price, and the editor then holds the saved rates', async ({ page }) => {
  const { calls } = await setup(page, { enrolled: true });
  await signIn(page); await confirmApp(page);
  await page.route('**/rest/v1/rpc/delivery_settings', route => route.fulfill({ json: { rates: [{ id: 1, courier: null, zone: 'town', speed: 'standard', fee: 45, kg: 5, perKg: 5, days: [1, 2], active: true },
    { id: 2, courier: null, zone: 'town', speed: 'express', fee: 85, kg: 5, perKg: 8, days: [1, 1], active: true }], freeDelivery: { min: null, zones: ['town'] }, defaultKg: 1, origin: null, sameDay: { cutoff: 11, towns: [] }, closedDays: [0] } }));
  await navTo(page, 'Delivery prices');
  const editor = page.locator('#delivery-editor');
  await editor.getByLabel('Rate 1: where it goes').selectOption('province');
  await editor.getByLabel('Rate 1: fee in kwacha').fill('19.90');
  await editor.getByRole('button', { name: 'Remove Rate 2' }).click();
  await editor.getByLabel('For items worth at least (K)').fill('1500');
  await page.unroute('**/rest/v1/rpc/delivery_settings');
  await page.route('**/rest/v1/rpc/delivery_settings', route => route.fulfill({ json: { rates: [{ id: 9, courier: null, zone: 'province', speed: 'standard', fee: 19.9, kg: 5, perKg: 5, days: [1, 2], active: true }],
    freeDelivery: { min: 1500, zones: ['town'] }, defaultKg: 1, origin: null, sameDay: { cutoff: 11, towns: [] }, closedDays: [0] } }));
  await editor.getByRole('button', { name: 'Save delivery prices' }).click();
  await expect(page.locator('#admin-toast')).toHaveText('Delivery prices saved');
  expect(calls.filter(c => c.path.endsWith('/staff_delete_delivery_rate')).map(c => c.body.rate_id)).toEqual([2, 1]);
  expect(calls.find(c => c.path.endsWith('/staff_save_delivery_rate')).body).toEqual({ courier: null, zone: 'province', speed: 'standard', fee: 19.9, included_kg: 5, per_kg: 5, min_days: 1, max_days: 2, active: true });
  expect(calls.find(c => c.path.endsWith('/staff_set_delivery_settings')).body).toEqual({ free_min: 1500, free_zones: ['town'], default_kg: 1, origin_town: null, origin_province: null, same_day_cutoff: 11, same_day_towns: [], closed_days: [0] });
  // After saving, the editor shows the database's rates, so saving again deletes nothing more
  await expect(page.locator('#delivery-editor [data-rate-id="9"]')).toHaveCount(1);
  await page.locator('#delivery-editor').getByRole('button', { name: 'Save delivery prices' }).click();
  await expect.poll(() => calls.filter(c => c.path.endsWith('/staff_save_delivery_rate')).length).toBe(2);
  expect(calls.filter(c => c.path.endsWith('/staff_delete_delivery_rate'))).toHaveLength(2);
});

test('the owner manages staff roles and shop settings; finance records a payout; lists download as CSV', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const { calls } = await setup(page, { enrolled: true, beforeAiMigration: true });
  await signIn(page); await confirmApp(page);
  // Staff
  await navTo(page, 'Staff');
  const ops = page.locator('article', { hasText: 'ops@example.test' });
  await expect(ops.getByLabel(/^Operations/)).toBeChecked();
  await ops.getByLabel(/^Support/).check();
  await ops.getByRole('button', { name: 'Save roles' }).click();
  await expect.poll(() => (calls.find(c => c.path === '/rest/v1/rpc/staff_set_roles') || {}).body).toEqual({ account_email: 'ops@example.test', new_roles: ['operations', 'support'] });
  // Each save reloads the list; wait for it before using the page again
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/staff_list').length).toBe(2);
  const add = page.locator('#ad-staff-new');
  await add.getByLabel('Their email').fill('new@example.test');
  await add.getByRole('button', { name: 'Add to staff' }).click();
  await expect(add.locator('[role="status"]')).toHaveText('Choose at least one role.');
  await add.getByLabel(/^Finance/).check();
  await add.getByRole('button', { name: 'Add to staff' }).click();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/staff_set_roles').at(-1).body).toEqual({ account_email: 'new@example.test', new_roles: ['finance'] });
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/staff_list').length).toBe(3);
  page.once('dialog', d => d.accept());
  await page.locator('article', { hasText: 'ops@example.test' }).getByRole('button', { name: 'Remove from staff' }).click();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/staff_set_roles').at(-1).body).toEqual({ account_email: 'ops@example.test', new_roles: [] });
  // Settings: only what changed is sent
  await navTo(page, 'Settings');
  await expect(page.getByRole('group', { name: 'AI listing helper' })).toHaveCount(0);
  await page.getByLabel('Commission (%)').fill('12.5');
  await page.getByLabel('Lay-by is available').check();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect.poll(() => (calls.find(c => c.path === '/rest/v1/rpc/staff_set_shop_settings') || {}).body).toEqual({ changes: { commission_pct: 12.5, layby_enabled: true } });
  // Payouts: one seller's due payouts, with the transfer reference
  await navTo(page, 'Payouts');
  const store = page.locator('article', { hasText: 'Admin test store' });
  await expect(store).toContainText('K360');
  await store.getByLabel('Transfer reference').fill('MTN-778899');
  page.once('dialog', d => d.accept());
  await store.getByRole('button', { name: 'Record K360 as paid' }).click();
  await expect.poll(() => (calls.find(c => c.path === '/rest/v1/rpc/staff_mark_payouts_paid') || {}).body).toEqual({ payout_ids: [31, 32], transfer_reference: 'MTN-778899' });
  // CSV: a formula-looking cell is kept as text
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^zed-supply-payouts-due-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = fs.readFileSync(await download.path(), 'utf8');
  expect(csv.split('\r\n')[0]).toBe('\ufeffSeller,Store ID,Order,Amount (K),Commission (K),Status,Release after,Paid,Reference');
  expect(csv).toContain('Admin test store,sa-store,ZS-ADMIN001,270,30,due');
  expect(await accessibilityViolations(page, 'main')).toEqual([]);
  expect(errors).toEqual([]);
});

test('finance and operations see sales by day, the best sellers and how buyers paid', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const { calls } = await setup(page, { roles: ['finance'], enrolled: true });
  await signIn(page); await confirmApp(page);
  await expect.poll(() => (calls.filter(c => c.path === '/rest/v1/rpc/staff_sales_report').pop() || {}).body).toEqual({ p_days: 30 });
  const sales = page.locator('.admin-sales');
  await expect(sales.getByRole('heading', { name: 'Sales', level: 2 })).toBeVisible();
  await expect(sales.locator('.admin-tile').filter({ hasText: 'Orders' })).toContainText('50% down on the previous 30 days');
  await expect(sales.locator('.admin-tile').filter({ hasText: 'Given in vouchers' })).toContainText('K150');
  // One bar per day with sales, and every day can be hovered
  await expect(sales.locator('.admin-chart__hits rect')).toHaveCount(30);
  await expect(sales.locator('.admin-chart__bars path')).toHaveCount(20);
  await sales.locator('.admin-chart__hits rect').nth(29).hover();
  await expect(sales.locator('.admin-chart__tip')).toBeVisible();
  await expect(sales.locator('.admin-chart__tip')).toContainText('Sat 7 Nov');
  await expect(sales.locator('.admin-chart__tip')).toContainText('K2,900 · 2 orders');
  await expect(sales.locator('.admin-bars').first()).toContainText('Cement');
  await expect(sales).toContainText('Cash on delivery');
  await expect(sales).toContainText('Mtn momo');
  // The same figures as a table and a CSV
  await sales.getByText('Show as a table').click();
  await expect(sales.locator('.admin-chart__table tbody tr')).toHaveCount(30);
  const [download] = await Promise.all([page.waitForEvent('download'), sales.getByRole('button', { name: 'Download CSV' }).click()]);
  expect(download.suggestedFilename()).toBe('zed-supply-sales-2026-10-09-to-2026-11-07.csv');
  expect(fs.readFileSync(await download.path(), 'utf8')).toContain('2026-11-07,2,2900');
  await sales.getByRole('link', { name: '7 days', exact: true }).click();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/staff_sales_report').pop().body).toEqual({ p_days: 7 });
  await expect(page.locator('.admin-chart__hits rect')).toHaveCount(7);
  expect(await accessibilityViolations(page, 'main')).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});

test('other roles see the dashboard without sales', async ({ page }) => {
  const { calls } = await setup(page, { roles: ['support'], enrolled: true });
  await signIn(page); await confirmApp(page);
  await expect(page.locator('.admin-tile').filter({ hasText: 'Open complaints' })).toBeVisible();
  await expect(page.locator('.admin-sales')).toHaveCount(0);
  expect(calls.filter(c => c.path === '/rest/v1/rpc/staff_sales_report')).toHaveLength(0);
  await expect(page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: /^Vouchers/ })).toHaveCount(0);
});

test('the catalogue role creates, changes and switches off vouchers; finance only sees them', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const { calls } = await setup(page, { roles: ['catalogue'], enrolled: true });
  await signIn(page); await confirmApp(page);
  await navTo(page, 'Vouchers');
  const row = page.locator('tr', { has: page.getByRole('rowheader').filter({ hasText: 'TAKE50' }) });
  await expect(row).toContainText('K50 off over K200');
  await expect(row).toContainText('100 uses in all, once per buyer');
  await expect(row).toContainText('3 of 100');
  await expect(row).toContainText('K150 off K1,200 of orders');
  // A new percentage voucher with a cap
  const f = page.locator('#ad-voucher');
  await f.getByLabel('Code').fill('save15');
  await f.getByLabel('Amount off (% or K)').fill('15');
  await f.getByLabel('Most it takes off (K)').fill('300');
  await f.getByLabel('Ends').fill('2026-12-24');
  await f.getByLabel('Uses per buyer').fill('2');
  await f.getByLabel('What buyers see').fill('15% off for the festive season');
  await f.getByRole('button', { name: 'Create voucher' }).click();
  await expect.poll(() => (calls.find(c => c.path === '/rest/v1/rpc/staff_save_voucher') || {}).body).toEqual({ v: { code: 'SAVE15', label: '15% off for the festive season', percent: 15, amount: null,
    max_off: 300, min_spend: 0, active: true, starts: null, ends: '2026-12-24', max_uses: null, uses_per_buyer: 2 } });
  await expect(page.locator('#admin-toast')).toHaveText('SAVE15 created');
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/staff_vouchers').length).toBe(2);
  // Switch one off: everything else stays as it was
  await page.locator('tr', { has: page.getByRole('rowheader').filter({ hasText: 'TAKE50' }) }).getByRole('button', { name: 'Switch off' }).click();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/staff_save_voucher').at(-1).body).toEqual({ v: { code: 'TAKE50', label: 'K50 off your first order', percent: null, amount: 50,
    max_off: null, min_spend: 200, active: false, starts: null, ends: '2026-12-31', max_uses: 100, uses_per_buyer: 1 } });
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/staff_vouchers').length).toBe(3);
  // Change one: the form holds its values and a kwacha amount has no cap
  await page.locator('tr', { has: page.getByRole('rowheader').filter({ hasText: 'TAKE50' }) }).getByRole('link', { name: 'Change' }).click();
  await expect(page.getByRole('heading', { name: 'Change TAKE50' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Code', exact: true })).toHaveAttribute('readonly', '');
  await expect(page.getByLabel('A kwacha amount')).toBeChecked();
  await expect(page.getByLabel('Most it takes off (K)')).toBeDisabled();
  await expect(page.getByLabel('Minimum spend (K)')).toHaveValue('200');
  expect(await accessibilityViolations(page, 'main')).toEqual([]);
  expect(errors).toEqual([]);
});

test('finance sees voucher use but can\'t change vouchers', async ({ page }) => {
  await setup(page, { roles: ['finance'], enrolled: true });
  await signIn(page); await confirmApp(page);
  await navTo(page, 'Vouchers');
  await expect(page.locator('main')).toContainText('TAKE50');
  await expect(page.locator('#ad-voucher')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Switch off' })).toHaveCount(0);
  await expect(page.locator('main')).toContainText('The catalogue role creates and changes vouchers.');
});

test('the owner sees what the AI helper used, and can switch it off or change its limits', async ({ page }) => {
  const { calls } = await setup(page, { enrolled: true });
  await signIn(page); await confirmApp(page);
  await navTo(page, 'Settings');
  await expect(page.locator('main')).toContainText('Last 30 days: 12 drafts (11 finished) for 3 people, 18,400 input and 4,100 output tokens.');
  await expect(page.getByLabel(/^Sellers can draft listings with AI/)).toBeChecked();
  await page.getByLabel(/^Sellers can draft listings with AI/).uncheck();
  await page.getByLabel('AI drafts a day for each person').fill('10');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect.poll(() => (calls.find(c => c.path === '/rest/v1/rpc/staff_set_shop_settings') || {}).body).toEqual({ changes: { ai_enabled: false, ai_daily_per_person: 10 } });
});

test('the owner sets the late-delivery credit and the order cut-off', async ({ page }) => {
  const { calls } = await setup(page, { enrolled: true });
  await signIn(page); await confirmApp(page);
  await navTo(page, 'Settings');
  await expect(page.getByRole('group', { name: 'Delivery promise' })).toBeVisible();
  await expect(page.getByLabel('Credit when a parcel is late (% of its delivery fee)')).toHaveValue('7');
  await page.getByLabel('Credit when a parcel is late (% of its delivery fee)').fill('10');
  await page.getByLabel('Orders after this hour count from the next working day').fill('15');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect.poll(() => (calls.find(c => c.path === '/rest/v1/rpc/staff_set_shop_settings') || {}).body).toEqual({ changes: { late_credit_pct: 10, order_cutoff_hour: 15 } });
});

test('catalogue staff see reported listings, and pause one while closing its report', async ({ page }) => {
  const { calls } = await setup(page, { roles: ['catalogue'], enrolled: true });
  await signIn(page); await confirmApp(page);
  await navTo(page, 'Listings');
  const row = page.locator('tr', { has: page.getByRole('rowheader').filter({ hasText: 'Designer handbag' }) });
  await expect(page.getByRole('heading', { name: 'Reported by buyers' })).toBeVisible();
  await expect(row).toContainText('Fake or counterfeit');
  await expect(row).toContainText('The logo is wrong');
  await expect(row).toContainText('2 open reports on this listing');
  await row.getByLabel('Note for the log').fill('Asked the seller for receipts');
  await row.getByRole('button', { name: 'Pause listing and close' }).click();
  await expect.poll(() => (calls.find(c => c.path === '/rest/v1/rpc/staff_decide_listing_report') || {}).body).toEqual({ report_id: 5, decision: 'actioned', note: 'Asked the seller for receipts', pause_listing: true });
  await expect(page.locator('#admin-toast')).toHaveText('Listing paused and report closed');
});

test('catalogue staff record a store\'s TPIN and VAT status, and VAT needs a TPIN', async ({ page }) => {
  const { calls } = await setup(page, { enrolled: true, roles: ['catalogue'] });
  await signIn(page); await confirmApp(page); await navTo(page, 'Listings');
  const row = page.locator('tr', { has: page.getByRole('rowheader').filter({ hasText: 'Admin test store' }) });
  await expect(page.getByText('a store that isn\'t registered must not charge VAT')).toBeVisible();
  await row.getByLabel('TPIN for Admin test store').fill('100 123 4567');
  await row.getByLabel('Registered for VAT (Admin test store)').check();
  await row.getByRole('button', { name: 'Save tax details for Admin test store' }).click();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/staff_set_seller_tax').length).toBe(1);
  expect(calls.find(c => c.path === '/rest/v1/rpc/staff_set_seller_tax').body).toEqual({ sid: 'sa-store', tpin: '1001234567', vat_registered: true });
});

test('admin sign-in explains a missing account and the email limit in plain words', async ({ page }) => {
  await setup(page);
  const replies = [
    { status: 422, json: { code: 422, error_code: 'otp_disabled', msg: 'Signups not allowed for otp' } },
    { status: 429, json: { code: 429, error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded' } }
  ];
  await page.route('https://test-project.supabase.co/auth/v1/otp**', route => route.fulfill(replies.shift()));
  await page.goto('/admin/index.html');
  await page.getByLabel('Staff email').fill('new.person@example.test');
  await page.getByRole('button', { name: 'Send sign-in email' }).click();
  await expect(page.getByText('There is no Zed Supply account for this email. Sign in to the shop once with it (My Account), then ask the owner to add you as staff.')).toBeVisible();
  await expect(page.getByText(/Signups not allowed/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Send sign-in email' }).click();
  await expect(page.getByText('Too many sign-in emails have been sent in the last hour. Please wait an hour, then try again.')).toBeVisible();
  await expect(page.getByText(/rate limit/)).toHaveCount(0);
});
