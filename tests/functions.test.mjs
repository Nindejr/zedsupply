// The server functions' request handling, with stand-ins for the database, sign-in and WhatsApp.
// db/tests/functions.mjs runs the same handlers against a real test database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { placeOrder, paymentWebhook, sendNotifications, dailyJobs, scheduleAllowed, startPayment, validSignature, courierQuote, courierWebhook, EMAILS, TEMPLATES, aiAssist, AI_MODEL } from '../supabase/functions/_shared/handlers.ts';

const ORIGIN = 'https://nindejr.github.io';
const CRON = 'test-cron-secret-0123456789abcdef0123';
function fakeDeps(env = {}, rows = () => [{ r: { ok: true } }]) {
  const calls = [];
  return {
    calls,
    env: name => ({ SUPABASE_ANON_KEY: 'anon-key', PAYMENT_CONTRACT_VALIDATED: 'true', ...env })[name],
    userIdForToken: async token => (token === 'good-token' ? 42 : null),
    sql: async (text, params) => { calls.push({ text, params }); const r = rows(text, params); if (r instanceof Error) throw r; return r; },
    fetch: async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return new Response('{}', { status: env.FAIL_FETCH ? 500 : 200 }); }
  };
}
const post = (body, headers = {}) => new Request('https://x.supabase.co/functions/v1/f', {
  method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('place-order rejects oversized carts instead of silently dropping lines', async () => {
  const d = fakeDeps();
  const res = await placeOrder(post({ contact_name: 'Guest', recipient_phone: '+260970000001',
    items: Array.from({ length: 51 }, () => ({ product_id: 'L001', quantity: 1 })) }), d);
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /50/);
  assert.equal(d.calls.length, 0);
});

test('place-order takes the buyer from the sign-in, never from the body', async () => {
  const d = fakeDeps();
  const res = await placeOrder(post({ ref: 'ZS-ABCD1234', user_id: 1, items: [{ product_id: 'L001', quantity: 2, price: 1 }] }, { authorization: 'Bearer good-token' }), d);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  const sent = JSON.parse(d.calls[0].params[0]);
  assert.equal(sent.user_id, 42);
  assert.deepEqual(sent.items, [{ product_id: 'L001', quantity: 2 }]);   // the browser's price is dropped
});

test('place-order: guests need a name and phone; expired sign-ins are refused', async () => {
  let res = await placeOrder(post({ ref: 'ZS-ABCD1234', items: [{ product_id: 'L001' }] }, { authorization: 'Bearer anon-key' }), fakeDeps());
  assert.equal(res.status, 400);
  res = await placeOrder(post({ ref: 'ZS-ABCD1234', items: [] }, { authorization: 'Bearer stale' }), fakeDeps());
  assert.equal(res.status, 401);
  const d = fakeDeps();
  res = await placeOrder(post({ ref: 'ZS-ABCD1234', contact_name: 'Guest', recipient_phone: '+260970000001', user_id: 9, items: [{ product_id: 'L001' }] }), d);
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(d.calls[0].params[0]).user_id, undefined);
});

test('place-order passes the database\'s own messages on, and hides other errors', async () => {
  const stock = Object.assign(new Error('Only 0 left of Last one'), { code: 'P0001' });
  let res = await placeOrder(post({ ref: 'ZS-ABCD1234', contact_name: 'G', recipient_phone: '+1', items: [{}] }), fakeDeps({}, () => stock));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'Only 0 left of Last one');
  const crash = Object.assign(new Error('relation "x" does not exist'), { code: '42P01' });
  const quiet = console.error; console.error = () => {};
  res = await placeOrder(post({ ref: 'ZS-ABCD1234', contact_name: 'G', recipient_phone: '+1', items: [{}] }), fakeDeps({}, () => crash));
  console.error = quiet;
  assert.equal(res.status, 500);
  assert.doesNotMatch((await res.json()).error, /relation/);
  assert.equal((await placeOrder(post('not json'), fakeDeps())).status, 400);
  assert.equal((await placeOrder(post('x'.repeat(40000)), fakeDeps())).status, 400);
});

test('payment webhooks need the right signature and record each payment', async () => {
  const env = { PAYMENT_PROVIDER: 'generic', PAYMENT_WEBHOOK_SECRET: 's3cret' };
  const body = JSON.stringify({ transaction_id: 'TX-1', order_ref: 'ZS-ABCD1234', amount: 250, currency: 'ZMW', status: 'SUCCESSFUL', method: 'mtn' });
  const sig = createHmac('sha256', 's3cret').update(body).digest('hex');
  assert.equal((await paymentWebhook(post(body), fakeDeps())).status, 503);
  assert.equal((await paymentWebhook(post(body, { 'x-signature': 'deadbeef' }), fakeDeps(env))).status, 401);
  const d = fakeDeps(env, () => [{ r: { payment_status: 'paid' } }]);
  const res = await paymentWebhook(post(body, { 'x-signature': 'sha256=' + sig }), d);
  assert.equal(res.status, 200);
  assert.deepEqual(d.calls[0].params.slice(0, 6), ['generic', 'TX-1', 'ZS-ABCD1234', 250, 'paid', 'mtn']);
  assert.equal(d.calls[0].params[6], body, 'store the original signed payment payload');
  assert.match(d.calls[0].text, /\$7::text::jsonb/);
  const odd = JSON.stringify({ transaction_id: 'TX-2', order_ref: 'ZS-ABCD1234', amount: 1, currency: 'ZMW', status: 'weird' });
  assert.equal((await paymentWebhook(post(odd, { 'x-signature': createHmac('sha256', 's3cret').update(odd).digest('hex') }), fakeDeps(env))).status, 400);
  assert.equal(await validSignature('s3cret', body, sig.slice(0, -1) + (sig.endsWith('0') ? '1' : '0')), false);
});

test('schedules need a long CRON_SECRET, sent exactly', async () => {
  const call = token => post({}, token === undefined ? {} : { authorization: token });
  assert.equal(scheduleAllowed(call('Bearer ' + CRON), fakeDeps({ CRON_SECRET: CRON })), true);
  // A short secret leaves the schedules off, even when the caller sends it
  assert.equal(scheduleAllowed(call('Bearer cron'), fakeDeps({ CRON_SECRET: 'cron' })), false);
  assert.equal(scheduleAllowed(call('Bearer '), fakeDeps({})), false);
  for (const token of [undefined, CRON, 'Bearer ' + CRON.slice(0, -1), 'Bearer ' + CRON + 'x', 'Bearer ' + CRON.slice(0, -1) + 'X', 'bearer ' + CRON]) {
    assert.equal(scheduleAllowed(call(token), fakeDeps({ CRON_SECRET: CRON })), false, String(token));
  }
  assert.equal((await dailyJobs(call('Bearer cron'), fakeDeps({ CRON_SECRET: 'cron' }, () => [{ n: 1 }]))).status, 401);
});

test('notifications wait until WhatsApp is set up, then send approved templates', async () => {
  const auth = { authorization: 'Bearer ' + CRON };
  assert.equal((await sendNotifications(post({}), fakeDeps({ CRON_SECRET: CRON }))).status, 401);
  let res = await sendNotifications(post({}, auth), fakeDeps({ CRON_SECRET: CRON }));
  assert.deepEqual(await res.json(), { configured: false, sent: 0 });
  const queued = [{ id: 1, to_address: '+260971110001', template: 'payment_received', payload: { ref: 'ZS-ABCD1234', amount: 250 } },
    { id: 2, to_address: '+260971110002', template: 'mystery', payload: {} }];
  const d = fakeDeps({ CRON_SECRET: CRON, WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_ID: '123' }, text => (text.includes('claim_notifications()') ? queued : []));
  res = await sendNotifications(post({}, auth), d);
  assert.deepEqual(await res.json(), { configured: true, sent: 1, tried: 2 });
  const msg = d.calls.find(c => c.url).body;
  assert.equal(msg.to, '260971110001');
  assert.equal(msg.template.name, 'payment_received');
  assert.deepEqual(msg.template.components[0].parameters.map(p => p.text), ['ZS-ABCD1234', 'K250.00']);
  assert.ok(d.calls.some(c => c.text && c.text.includes("'skipped'") && c.params[0] === 2));
});

test('requests enforce byte limits even with chunked multibyte JSON', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode(JSON.stringify({ notes: '界'.repeat(12000), items: [] }))); },
    cancel() { cancelled = true; }
  });
  const d = fakeDeps();
  const req = new Request('https://x/f', { method: 'POST', body: stream, duplex: 'half' });
  assert.equal((await placeOrder(req, d)).status, 400);
  assert.equal(cancelled, true);
  assert.equal(d.calls.length, 0);
});

test('signed webhooks reject null, arrays and nonfinite amounts without database work', async () => {
  for (const body of ['null', '[]', '{"transaction_id":"T","order_ref":"ZS-ABCD1234","amount":"Infinity","status":"paid"}']) {
    const d = fakeDeps({ PAYMENT_PROVIDER: 'generic', PAYMENT_WEBHOOK_SECRET: 'secret' });
    const sig = createHmac('sha256', 'secret').update(body).digest('hex');
    const res = await paymentWebhook(post(body, { 'x-signature': sig }), d);
    assert.equal(res.status, 400);
    assert.equal(d.calls.length, 0);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }
});

test('notification transport failures release the claim and allow the remaining batch to send', async () => {
  const d = fakeDeps({ CRON_SECRET: CRON, WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_ID: '123' }, sql =>
    sql.includes('claim_notifications()') ? [1, 2].map(id => ({ id, claim_token: 'lease-' + id, to_address: '+260971110001', template: 'order_confirmed', payload: { ref: 'ZS-ABCD1234' } })) : []);
  let count = 0;
  d.fetch = async () => { if (++count === 1) throw new Error('timeout'); return new Response('{}'); };
  const res = await sendNotifications(post({}, { authorization: 'Bearer ' + CRON }), d);
  assert.equal((await res.json()).sent, 1);
  assert.ok(d.calls.some(c => c.text.includes('Delivery interrupted') && c.params[1] === 'lease-1'));
  assert.ok(d.calls.some(c => c.text.includes("status = 'sent'") && c.params[1] === 'lease-2'));
});

test('expired payment sign-ins never fall back to guest authorization', async () => {
  const d = fakeDeps({ PAYMENT_API_URL: 'https://pay.example', PAYMENT_API_KEY: 'k' });
  const res = await startPayment(post({ order_ref: 'ZS-ABCD1234', phone: '+260971110001' }, { authorization: 'Bearer expired' }), d);
  assert.equal(res.status, 401);
  assert.equal(d.calls.length, 0);
});

test('payments stay off until provider acceptance and reject foreign currency events', async () => {
  const body = JSON.stringify({transaction_id:'T-1',order_ref:'ZS-ABCD1234',amount:100,currency:'USD',status:'paid'});
  const sig = createHmac('sha256','secret').update(body).digest('hex');
  const env = {PAYMENT_PROVIDER:'generic',PAYMENT_WEBHOOK_SECRET:'secret'};
  assert.equal((await paymentWebhook(post(body,{'x-signature':sig}),fakeDeps({...env,PAYMENT_CONTRACT_VALIDATED:'false'}))).status,503);
  const d = fakeDeps(env);
  assert.equal((await paymentWebhook(post(body,{'x-signature':sig}),d)).status,400);
  assert.equal(d.calls.length,0);
});

test('replayed payment attempts never send another provider prompt', async () => {
  const d = fakeDeps({PAYMENT_API_URL:'https://pay.example',PAYMENT_API_KEY:'key'}, () => [{r:{id:'attempt',reference:'stable-reference',amount:100,send:false,state:'unknown'}}]);
  const res = await startPayment(post({order_ref:'ZS-ABCD1234',phone:'+260970000001',attempt_key:'PAY-12345678'},{authorization:'Bearer good-token'}),d);
  assert.equal(res.status,200);
  assert.equal((await res.json()).replayed,true);
  assert.equal(d.calls.some(c => c.url),false);
});

test('daily jobs need the schedule\'s secret', async () => {
  assert.equal((await dailyJobs(post({}), fakeDeps())).status, 401);
  const res = await dailyJobs(post({}, { authorization: 'Bearer ' + CRON }), fakeDeps({ CRON_SECRET: CRON }, () => [{ n: 2 }]));
  assert.deepEqual(await res.json(), { payouts_released: 2, laybys_expired: 2, cart_reminders: 2, late_credits: 2, scheduled_prices: 2, price_alerts: 2, records_purged: 2 });
});

test('start-payment asks for the deposit on a new lay-by, and only for the buyer\'s own order', async () => {
  const env = { PAYMENT_API_URL: 'https://pay.example/collect', PAYMENT_API_KEY: 'k' };
  assert.equal((await startPayment(post({ order_ref: 'ZS-ABCD1234', phone: '+260971110001' }), fakeDeps())).status, 503);
  const order = [{ r: { id: 'attempt-id', reference: 'ZS-ABCD1234-ATTEMPT', amount: 600, send: true, state: 'created' } }];
  let d = fakeDeps(env, () => order);
  let res = await startPayment(post({ order_ref: 'ZS-ABCD1234', phone: '0971110001' }, { authorization: 'Bearer good-token' }), d);
  assert.equal(res.status, 400);   // needs the full +260 number
  res = await startPayment(post({ order_ref: 'ZS-ABCD1234', phone: '+260971110001', attempt_key: 'PAY-12345678' }, { authorization: 'Bearer good-token' }), d);
  assert.equal(res.status, 200);
  assert.equal(d.calls.find(c => c.url).body.amount, 600);
  d = fakeDeps(env, () => order);
  res = await startPayment(post({ order_ref: 'ZS-ABCD1234', phone: '+260971110001' }), d);
  assert.equal(res.status, 401);   // a phone number is not verified account authorization
  assert.ok(!d.calls.some(c => c.url));
});

// ---------- Courier quotes, courier tracking and email receipts ----------
const rateQuote = { speed: 'express', total: 383, pending: false, parcels: [
  { seller_id: 'da', zone: 'town', speed: 'express', fee: 93, free: false, pending: false, weight_kg: 6, from_town: 'Lusaka', from_province: 'lusaka', to_town: 'Lusaka', to_province: 'lusaka' },
  { seller_id: 'db', zone: 'country', speed: 'express', fee: 290, free: false, pending: false, weight_kg: 1, from_town: 'Kitwe', from_province: 'copperbelt', to_town: 'Lusaka', to_province: 'lusaka' }] };
const quoteDeps = (env = {}, courierReply = { amount: 120, currency: 'ZMW', min_days: 1, max_days: 2 }) => {
  const d = fakeDeps(env, text => text.includes('save_delivery_quote') ? [{ id: 'quote-1' }] : text.includes('delivery_quote') ? [{ q: structuredClone(rateQuote) }] : []);
  d.fetch = async (url, init) => { d.calls.push({ url, body: JSON.parse(init.body) }); return new Response(JSON.stringify(courierReply), { status: 200 }); };
  return d;
};
const LIVE = { COURIER_API_URL: 'https://courier.example/rates', COURIER_API_KEY: 'k', COURIER_API_COURIER: 'zampost', COURIER_CONTRACT_VALIDATED: 'true' };

test('courier-quote prices the cart from the rate card, passing only known fields', async () => {
  const d = quoteDeps();
  const res = await courierQuote(post({ buyer_town: 'Lusaka', delivery_speed: 'express', user_id: 9, items: [{ product_id: 'DA1', quantity: 3, price: 1 }] }), d);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual([body.total, body.quote_id, body.parcels[0].source], [383, null, 'rate_card']);
  const sent = JSON.parse(d.calls[0].params[0]);
  assert.deepEqual(sent.items, [{ product_id: 'DA1', quantity: 3 }]);
  assert.equal(sent.user_id, undefined);
  assert.equal(d.calls.some(c => c.url), false, 'no courier is asked without a connected courier');
  assert.equal((await courierQuote(post({ items: [] }), quoteDeps())).status, 400);
});

test('courier-quote asks a connected courier for its live price and saves the quote', async () => {
  const d = quoteDeps(LIVE);
  const body = await (await courierQuote(post({ buyer_town: 'Lusaka', courier_id: 'zampost', items: [{ product_id: 'DA1' }, { product_id: 'DB1' }] }), d)).json();
  assert.equal(body.quote_id, 'quote-1');
  const saved = d.calls.find(c => c.text?.includes('save_delivery_quote'));
  assert.match(d.calls[0].text, /delivery_quote\(\$1::text::jsonb\)/);
  assert.match(saved.text, /save_delivery_quote\(\$1::text::jsonb,\s*\$2::text::jsonb\)/);
  assert.equal(JSON.parse(saved.params[0]).buyer_town, 'Lusaka');
  assert.deepEqual(JSON.parse(saved.params[1]).parcels, body.parcels);
  assert.deepEqual(body.parcels.map(p => [p.fee, p.source]), [[120, 'courier_api'], [120, 'courier_api']]);
  assert.equal(body.total, 240);
  const ask = d.calls.find(c => c.url && c.body.origin.town === 'Kitwe').body;
  assert.deepEqual([ask.destination.town, ask.weight_kg, ask.currency], ['Lusaka', 1, 'ZMW']);
  // A different courier, an unvalidated contract or a bad answer leaves the rate card in place
  for (const [env, choice, answer] of [[LIVE, 'dhl', undefined], [{ ...LIVE, COURIER_CONTRACT_VALIDATED: '' }, 'zampost', undefined],
    [LIVE, 'zampost', { amount: 120, currency: 'USD' }], [LIVE, 'zampost', { amount: -5, currency: 'ZMW' }], [LIVE, 'zampost', { amount: 1.234, currency: 'ZMW' }]]) {
    const r = await (await courierQuote(post({ courier_id: choice, items: [{ product_id: 'DA1' }] }), quoteDeps(env, answer))).json();
    assert.deepEqual([r.total, r.quote_id], [383, null], JSON.stringify([choice, answer]));
  }
});

test('courier prices reject empty and nonnumeric amounts instead of making delivery free', async () => {
  for (const amount of [null, '', ' ', false, true, [], {}]) {
    const d = quoteDeps(LIVE, { amount, currency: 'ZMW' });
    const result = await (await courierQuote(post({ courier_id: 'zampost', items: [{ product_id: 'DA1' }] }), d)).json();
    assert.equal(result.total, 383, JSON.stringify(amount));
    assert.equal(result.quote_id, null);
  }
});

test('courier-webhook needs the courier\'s signature, maps its statuses and records each event once', async () => {
  const env = { COURIER_WEBHOOK_SECRET: 'cwsec', COURIER_WEBHOOK_COURIER: 'dropsync', COURIER_CONTRACT_VALIDATED: 'true' };
  const event = JSON.stringify({ event_id: 'ev-1', tracking_number: 'TRK-0001', status: 'Out_For_Delivery', location: 'Lusaka', occurred_at: '2026-11-05T09:00:00Z' });
  const sign = b => createHmac('sha256', 'cwsec').update(b).digest('hex');
  assert.equal((await courierWebhook(post(event, { 'x-signature': sign(event) }), fakeDeps({}))).status, 503);
  assert.equal((await courierWebhook(post(event, { 'x-signature': 'bad' }), fakeDeps(env))).status, 401);
  const d = fakeDeps(env, () => [{ r: { recorded: true } }]);
  const res = await courierWebhook(post(event, { 'x-signature': sign(event) }), d);
  assert.equal(res.status, 200);
  assert.deepEqual(d.calls[0].params.slice(0, 4), ['dropsync', 'ev-1', 'TRK-0001', 'out_for_delivery']);
  const odd = JSON.stringify({ event_id: 'ev-2', tracking_number: 'TRK-0001', status: 'teleported' });
  assert.equal((await courierWebhook(post(odd, { 'x-signature': sign(odd) }), fakeDeps(env))).status, 400);
  const unknown = Object.assign(new Error('Unknown tracking number'), { code: 'P0001' });
  assert.equal((await courierWebhook(post(event, { 'x-signature': sign(event) }), fakeDeps(env, () => unknown))).status, 422);
});

test('send-notifications emails receipts when an email provider is set up, separately from WhatsApp', async () => {
  const queued = [{ id: 7, claim_token: 'lease-7', to_address: 'buyer@example.com', template: 'order_receipt', payload: { ref: 'ZS-ABCD1234', name: 'Chanda <b>', total: 883 } },
    { id: 8, claim_token: 'lease-8', to_address: 'buyer@example.com', template: 'back_in_stock', payload: {} }];
  const d = fakeDeps({ CRON_SECRET: CRON, EMAIL_API_KEY: 'ek', EMAIL_FROM: 'Zed Supply <orders@example.com>' }, (text, params) => (text.includes('claim_notifications($1)') && params[0] === 'email' ? queued : []));
  const res = await sendNotifications(post({}, { authorization: 'Bearer ' + CRON }), d);
  assert.deepEqual(await res.json(), { configured: false, sent: 0, email: { sent: 1, tried: 2 } });
  const mail = d.calls.find(c => c.url);
  assert.equal(mail.url, 'https://api.resend.com/emails');
  assert.deepEqual(mail.body.to, ['buyer@example.com']);
  assert.match(mail.body.subject, /ZS-ABCD1234/);
  assert.match(mail.body.html, /Chanda &lt;b&gt;/);
  assert.match(mail.body.text, /K883\.00/);
  assert.ok(d.calls.some(c => c.text && c.text.includes('No email template') && c.params[0] === 8));
});


test('shared gift receipt notifications omit prices on both channels', () => {
  const p = {ref:'ZS-GIFT0001',name:'Buyer',total:123.45,hide_prices:true};
  const email = EMAILS.order_receipt(p, 'https://example.test/');
  for (const text of [email.html, email.text, ...TEMPLATES.order_receipt(p)]) assert.doesNotMatch(text, /123\.45|K[0-9]/);
  assert.match(email.text, /prices are left out/);
});

test('place-order gives a guest their handover code; signed-in buyers read theirs from the account', async () => {
  const rows = text => text.includes('order_handover_codes') ? [{ code: '482913' }] : [{ r: { order_id: 41, ref: 'ZS-ABCD1234', total: 100 } }];
  let d = fakeDeps({}, rows);
  let body = await (await placeOrder(post({ ref: 'ZS-ABCD1234', contact_name: 'Guest', recipient_phone: '+260970000001', items: [{ product_id: 'L001' }] }), d)).json();
  assert.equal(body.handover_code, '482913');
  assert.deepEqual(d.calls[1].params, [41]);
  d = fakeDeps({}, rows);
  body = await (await placeOrder(post({ ref: 'ZS-ABCD1234', items: [{ product_id: 'L001' }] }, { authorization: 'Bearer good-token' }), d)).json();
  assert.equal(body.handover_code, undefined);
  assert.equal(d.calls.length, 1);
});

test('cart reminders name what was left and say how to stop them', () => {
  assert.deepEqual(TEMPLATES.cart_reminder({ name: 'Chipo', title: 'Solar lantern', more: 2 }), ['Chipo', 'Solar lantern and 2 more items']);
  assert.deepEqual(TEMPLATES.cart_reminder({ title: 'Phone charger', more: 0 }), ['there', 'Phone charger']);
  assert.equal(TEMPLATES.cart_reminder({ name: 'A', title: 'Kettle', more: 1 })[1], 'Kettle and 1 more item');
  const email = EMAILS.cart_reminder({ name: 'Mutale <i>', title: 'Lamp & shade', more: 1 }, 'https://example.test/');
  assert.equal(email.subject, 'You left something in your Zed Supply cart');
  assert.match(email.html, /Mutale &lt;i&gt;/);
  assert.match(email.html, /Lamp &amp; shade and 1 more item/);
  assert.match(email.html, /href="https:\/\/example\.test\/index\.html#\/cart"/);
  assert.match(email.text, /turn off cart reminders in My Account: https:\/\/example\.test\/index\.html#\/account/);
  assert.doesNotMatch(email.text, /K[0-9]/);
});

// ---------- AI listing helper ----------
const aiRows = (text) => text.includes('FROM departments') ? [{ id: 'kitchen', name: 'Kitchen' }, { id: 'solar', name: 'Solar' }]
  : text.includes('ai_reserve') ? [{ id: 7 }] : [];
const aiDraft = { title: 'Electric kettle, 1.7 litre', description: 'A kettle.', features: ['1.7 litre', 'Auto shut-off'], department_id: 'kitchen',
  tags: ['kettle'], alt: 'A white kettle', questions: ['What is the wattage?'] };
function aiDeps(answer, rows = aiRows) {
  const d = fakeDeps({}, rows);
  d.sent = [];
  d.claude = async params => { d.sent.push(params); if (answer instanceof Error) throw answer; return answer; };
  return d;
}
const aiReply = (draft = aiDraft, extra = {}) => ({ model: AI_MODEL, stop_reason: 'end_turn', usage: { input_tokens: 1500, output_tokens: 400 },
  content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(draft) }], ...extra });
const aiPost = (body, token = 'good-token') => post({ task: 'listing_draft', ...body }, token ? { authorization: 'Bearer ' + token } : {});

test('the AI helper needs sign-in and a configured key, and checks the request before spending', async () => {
  assert.equal((await aiAssist(aiPost({ notes: 'kettle' }, null), aiDeps(aiReply()))).status, 401);
  const noKey = fakeDeps({}, aiRows);
  const r = await aiAssist(aiPost({ notes: 'kettle' }), noKey);
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /isn't set up yet/);
  for (const body of [{ notes: '' }, { notes: 'x'.repeat(1501) }, { task: 'poem', notes: 'x' }, { notes: 'x', images: [{ media_type: 'image/gif', data: 'AAAA' }] },
    { notes: 'x', images: [{ media_type: 'image/png', data: 'not base64!' }] }, { notes: 'x', images: Array(4).fill({ media_type: 'image/png', data: 'AAAA' }) }]) {
    const d = aiDeps(aiReply());
    assert.equal((await aiAssist(aiPost(body), d)).status, 400, JSON.stringify(body).slice(0, 60));
    assert.equal(d.sent.length, 0);
    assert.equal(d.calls.length, 0);
  }
});

test('the AI helper drafts a listing with Claude, with structured output, a fallback and the departments', async () => {
  const d = aiDeps(aiReply());
  const res = await aiAssist(aiPost({ title: 'Kettle', notes: 'White kettle, 1.7 L, auto shut-off', images: [{ media_type: 'image/webp', data: 'UklGRg==' }] }), d);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.draft, aiDraft);
  const p = d.sent[0];
  assert.equal(p.model, 'claude-opus-5-5');
  assert.deepEqual([p.betas, p.fallbacks, p.output_config.effort, p.output_config.format.type], [['server-side-fallback-2026-07-01'], 'default', 'low', 'json_schema']);
  assert.deepEqual(p.output_config.format.schema.properties.department_id.enum, ['kitchen', 'solar', '']);
  assert.equal(p.system[0].cache_control.type, 'ephemeral');
  assert.equal(p.messages[0].content[0].type, 'image');
  assert.match(p.messages[0].content[1].text, /White kettle[\s\S]*kitchen: Kitchen/);
  // The request is reserved first and finished with the token counts
  assert.deepEqual(d.calls.find(c => c.text.includes('ai_reserve')).params, [42, 'listing_draft']);
  assert.deepEqual(d.calls.find(c => c.text.includes('ai_finish')).params, [7, 'done', 'claude-opus-5-5', 1500, 400]);
});

test('the AI helper cleans the draft, and reports limits, refusals and failures plainly', async () => {
  // Too long, unknown department, extra items: trimmed to what the form accepts
  let d = aiDeps(aiReply({ ...aiDraft, title: 'T'.repeat(200), department_id: 'weapons', features: Array(9).fill('f'), tags: Array(12).fill('t') }));
  let body = await (await aiAssist(aiPost({ notes: 'x' }), d)).json();
  assert.equal(body.draft.title.length, 120);
  assert.equal(body.draft.department_id, '');
  assert.equal(body.draft.features.length, 6);
  assert.equal(body.draft.tags.length, 8);
  // A daily limit from the database
  const limited = (text) => text.includes('ai_reserve') ? Object.assign(new Error("You've used today's 20 AI drafts. Try again tomorrow."), { code: 'P0001' }) : aiRows(text);
  d = aiDeps(aiReply(), limited);
  let res = await aiAssist(aiPost({ notes: 'x' }), d);
  assert.equal(res.status, 403);
  assert.match((await res.json()).error, /today's 20 AI drafts/);
  assert.equal(d.sent.length, 0);
  // A refusal (after any fallback) is logged and explained
  d = aiDeps(aiReply(aiDraft, { stop_reason: 'refusal', content: [] }));
  res = await aiAssist(aiPost({ notes: 'x' }), d);
  assert.equal(res.status, 422);
  assert.equal(d.calls.find(c => c.text.includes('ai_finish')).params[1], 'refused');
  // Busy, failing or cut-off answers
  d = aiDeps(Object.assign(new Error('rate limited'), { status: 429 }));
  res = await aiAssist(aiPost({ notes: 'x' }), d);
  assert.equal(res.status, 429);
  assert.equal(d.calls.find(c => c.text.includes('ai_finish')).params[1], 'failed');
  d = aiDeps(aiReply(aiDraft, { stop_reason: 'max_tokens' }));
  assert.equal((await aiAssist(aiPost({ notes: 'x' }), d)).status, 502);
  d = aiDeps(aiReply(aiDraft, { content: [{ type: 'text', text: 'not json' }] }));
  assert.equal((await aiAssist(aiPost({ notes: 'x' }), d)).status, 502);
});

test('a late-delivery credit message gives the amount, the code and the last day, on both channels', () => {
  const p = { ref: 'ZS-LATE0001', amount: 6, code: 'LATEAB12CD34', ends: '2027-03-09' };
  assert.deepEqual(TEMPLATES.late_delivery_credit(p), ['ZS-LATE0001', 'K6', 'LATEAB12CD34', '9 Mar 2027']);
  const email = EMAILS.late_delivery_credit({ ...p, ref: 'ZS-<b>' }, 'https://example.test/');
  assert.equal(email.subject, 'A K6 credit for your late delivery: ZS-<b>');
  assert.match(email.html, /ZS-&lt;b&gt;/);
  assert.match(email.html, /LATEAB12CD34/);
  assert.match(email.text, /use the code LATEAB12CD34 at checkout by 9 Mar 2027/);
  assert.match(email.text, /index\.html#\/order\/ZS-%3Cb%3E/);
});

test('JSON reaches the database as text cast in SQL, never as a bare jsonb parameter', async () => {
  // postgres.js encodes a parameter the server describes as jsonb with JSON.stringify, so a JSON
  // string passed to $1::jsonb arrives as one quoted string (found on staging, December 2026)
  const { readFileSync } = await import('node:fs');
  const src = readFileSync('supabase/functions/_shared/handlers.ts', 'utf8');
  assert.doesNotMatch(src, /\$\d+::jsonb/);
  assert.match(src, /app\.place_order\(\$1::text::jsonb\)/);
});
