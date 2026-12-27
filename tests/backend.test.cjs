const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = { module: { exports: {} }, AbortSignal, Date, crypto: require('node:crypto').webcrypto };
vm.runInNewContext(fs.readFileSync('js/backend.js','utf8'),context);
const { create, mapProduct } = context.module.exports;
const config = { enabled: true, url: 'https://test-project.supabase.co', key: 'publishable' };
function setup(responder, cfg = config) {
  const data = new Map(), calls = [];
  const client = create({ config: cfg, storage: { getItem: k => data.get(k), setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k) },
    fetch: async (url, init) => { calls.push({ url, init }); return responder(url,init); } });
  return { client, data, calls };
}
const answer = (data,status = 200) => new Response(JSON.stringify(data), { status });

test('backend stays inert while activation is disabled', async () => {
  const x = setup(() => { throw new Error('must not call'); }, { ...config, enabled: false });
  await x.client.initialize();
  await assert.rejects(x.client.sendCode('a@example.test','A'), /not activated/);
  assert.equal(x.calls.length, 0);
});
test('an OTP result becomes an account only after server identity and contact confirmation', async () => {
  const x = setup(url => url.endsWith('/verify') ? answer({ access_token:'verified-token',refresh_token:'refresh',expires_in:3600 }) :
    url.endsWith('/user') ? answer({ id:'auth-1',email_confirmed_at:'2026-11-01' }) : answer([{ id:7,name:'Buyer',email:'a@example.test' }]));
  await x.client.verifyCode('a@example.test','123456');
  assert.equal(x.client.profile().id,7);
  assert.equal(x.calls.find(c => c.url.endsWith('/user')).init.headers.authorization,'Bearer verified-token');
  assert(x.data.has('zs-auth-session'));
});
test('a sign-in link asks Supabase to return to the given page, and its session is checked with the server', async () => {
  const x = setup(url => url.includes('/otp') ? answer({}) : url.endsWith('/user') ? answer({ id:'auth-1',email:'s@example.test',email_confirmed_at:'2026-11-01' }) : answer([{ id:9,name:'Staff',email:'s@example.test' }]));
  await x.client.sendCode('s@example.test','',true,'https://shop.example/admin/');
  assert.equal(x.calls[0].url,'https://test-project.supabase.co/auth/v1/otp?redirect_to=https%3A%2F%2Fshop.example%2Fadmin%2F');
  const profile = await x.client.signInFromLink(new URLSearchParams('access_token=a.b.c&refresh_token=r&expires_in=3600'), 's@example.test');
  assert.equal(profile.id,9);
  const saved = x.data.get('zs-auth-session');
  await assert.rejects(x.client.signInFromLink(new URLSearchParams('access_token=x.y.z&refresh_token=other'), 'other@example.test'), /different email/);
  assert.equal(x.data.get('zs-auth-session'), saved);
  assert.equal(x.client.profile(), profile);
  assert.equal(x.calls.find(c => c.url.endsWith('/user')).init.headers.authorization,'Bearer a.b.c');
  await assert.rejects(x.client.signInFromLink(new URLSearchParams('access_token=not-a-token&refresh_token=r')), /incomplete/);
  const u = setup(url => url.endsWith('/user') ? answer({ id:'auth-2',email:'s@example.test' }) : answer([]));
  await assert.rejects(u.client.signInFromLink(new URLSearchParams('access_token=a.b.c&refresh_token=r'), 's@example.test'), /Confirm your email/);
  assert.equal(u.data.has('zs-auth-session'), false);
  await assert.rejects(x.client.signInFromLink(new URLSearchParams('access_token=a.b.c')), /incomplete/);
});
test('unconfirmed contacts cannot obtain an application profile', async () => {
  const x = setup(url => url.endsWith('/verify') ? answer({ access_token:'unconfirmed',refresh_token:'r',expires_in:3600 }) : answer({ id:'auth-1' }));
  await assert.rejects(x.client.verifyCode('a@example.test','123456'), /Confirm your email/);
  assert.equal(x.client.profile(),null);
  assert.equal(x.data.has('zs-auth-session'),false);
});
test('expired sessions clear on rejection and never use local profile storage as identity', async () => {
  const x = setup(() => answer({ msg:'expired' },401));
  x.data.set('zs-auth-session', JSON.stringify({ access_token:'old',refresh_token:'old',expires_at:1 }));
  await x.client.initialize();
  assert.equal(x.client.profile(),null);
  assert.equal(x.data.has('zs-auth-session'),false);
});
test('server variant identities and paid add-ons remain available for checkout mapping', () => {
  const product = mapProduct({ id:'LIVE',title:'Phone',department_id:'tech',seller_id:'seller',price_zmw:'500',stock_qty:2,
    options:[{ id:1,kind:'colour',name:'Colour',values:[{ id:10,label:'Blue',hex:'#0057AE' }] }],
    variants:[{ id:40,sku:'BLUE',stock_qty:2,values:[{option_id:1,value_id:10}] }],
    components:[{ id:80,name:'Cable',kind:'addon',addon_price_zmw:'20.50',quantity:1 }] });
  assert.equal(product.variants[0].colour,'Blue');
  assert.equal(product.inBox[0].addonZMW,20.5);
  assert.equal(product._server.variants[0].id,40);
  assert.equal(product._server.components[0].id,80);
});
test('losing signal gives a plain message and never signs anyone out', async () => {
  // Opened offline with a saved sign-in: the session is kept for when the signal returns
  let online = false;
  const x = setup(url => {
    if (!online) throw new TypeError('Failed to fetch');
    return url.endsWith('/user') ? answer({ id:'auth-1',email_confirmed_at:'2026-11-01' }) : url.includes('/token') ? answer({ access_token:'new',refresh_token:'r2',expires_in:3600 }) : answer([{ id:7,name:'Buyer',email:'a@example.test' }]);
  });
  x.data.set('zs-auth-session', JSON.stringify({ access_token:'old',refresh_token:'r1',expires_at:1 }));
  await x.client.initialize();
  assert.equal(x.client.profile(), null);
  assert.equal(x.client.hasSession(), true);
  assert(x.data.has('zs-auth-session'));
  const err = await x.client.rpc('cart_reminder_settings', {}).catch(e => e);
  assert.equal(err.offline, true);
  assert.equal(err.status, 0);
  assert.match(err.message, /offline or the connection dropped/);
  assert(x.data.has('zs-auth-session'));
  // Back online, the same session is restored
  online = true;
  await x.client.initialize();
  assert.equal(x.client.profile().id, 7);
});
test('a timed-out request says so, and a refused refresh still signs out', async () => {
  const slow = setup(() => { const e = new Error('The operation timed out.'); e.name = 'TimeoutError'; throw e; });
  slow.data.set('zs-auth-session', JSON.stringify({ access_token:'ok',refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+3600 }));
  await slow.client.initialize();
  const err = await slow.client.rpc('cart_reminder_settings', {}).catch(e => e);
  assert.match(err.message, /too slow and the request timed out/);
  assert(slow.data.has('zs-auth-session'));
  const refused = setup(() => answer({ msg:'Invalid refresh token' }, 400));
  refused.data.set('zs-auth-session', JSON.stringify({ access_token:'old',refresh_token:'bad',expires_at:1 }));
  await refused.client.initialize();
  assert.equal(refused.data.has('zs-auth-session'), false);
});

test('a rejected background product count preserves the signed-in shopper', async () => {
  const x = setup(url => url.endsWith('/user') ? answer({ id:'auth-1', email_confirmed_at:'2026-11-01' })
    : url.includes('/users?') ? answer([{ id:7, name:'Shopper' }]) : answer({ msg:'expired' },401));
  x.data.set('zs-auth-session', JSON.stringify({ access_token:'current',refresh_token:'r',expires_at:Date.now()/1000+3600 }));
  await x.client.initialize();
  await assert.rejects(x.client.rpc('count_product_event', { p_product:'LIVE1', p_kind:'view' }), /expired/);
  assert.equal(x.client.profile().id,7);
  assert.equal(x.data.has('zs-auth-session'),true);
  await assert.rejects(x.client.rpc('seller_insights', {}), /expired/);
  assert.equal(x.client.hasSession(),false);
});

test('a public call leaves out an expired sign-in instead of being refused', async () => {
  const x = setup(url => url.endsWith('/user') ? answer({ id:'auth-1', email_confirmed_at:'2026-11-01' })
    : url.includes('/users?') ? answer([{ id:7, name:'Shopper' }]) : answer({ ok:true }));
  x.data.set('zs-auth-session', JSON.stringify({ access_token:'fresh',refresh_token:'r',expires_at:Date.now()/1000+3600 }));
  await x.client.initialize();
  await x.client.rpc('count_product_event', { p_product:'LIVE1', p_kind:'view' });
  assert.equal(x.calls.at(-1).init.headers.authorization, 'Bearer fresh');
  const realNow = Date.now;
  Date.now = () => realNow() + 2 * 3600 * 1000;
  try {
    await x.client.rpc('count_product_event', { p_product:'LIVE1', p_kind:'view' });
    assert.equal(x.calls.at(-1).init.headers.authorization, undefined);
    assert.equal(x.client.profile().id, 7);
  } finally { Date.now = realNow; }
});
