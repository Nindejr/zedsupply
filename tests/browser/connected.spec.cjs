// Staging contract tests: all Auth, database and payment endpoints are local stand-ins.
// They validate the integration without activating services or sending messages/money.
const { test, expect } = require('@playwright/test');
const { accessibilityViolations } = require('./accessibility.cjs');
const fs = require('node:fs');
const source = fs.readFileSync('js/catalogue.js','utf8').replace("api: { enabled: false, url: '', key: '' }", "api: { enabled: true, url: 'https://test-project.supabase.co', key: 'test-publishable-key' }");
const product = { id:'LIVE1',title:'Approved studio lamp',department_id:'tech',subcategory_id:'phones',seller_id:'live-store',price_zmw:100,stock_qty:3,stock_status:'in',
  image:'assets/products/L002.webp',alt:'Studio lamp',options:[],variants:[],components:[],images:[],tiers:[],seller:{id:'live-store',name:'Live store',city:'Lusaka',verified:false} };

const application = {id:'app-1',business:'Kafue Solar Traders',contact_name:'Mwila Banda',phone:'+260977123456',email:'buyer@example.test',town:'Kafue',pacra:null,
  categories:['Solar, Power & Energy'],about:'Solar lamps and panels',status:'new',staff_note:null,seller_id:null,created_at:'2026-11-03T08:00:00Z',updated_at:'2026-11-03T08:00:00Z',decided_at:null};
const TRACK_TOKEN = '0123456789abcdef0123456789abcdef';
async function setup(page, { staff = false, teamRole = 'owner', memberRole = 'owner', trafficFails = false, applications = [], quote = {total:100,subtotal:100,vat:0,currency:'ZMW',delivery_pending:true} } = {}) {
  const calls = [], remind = {on:false,channel:null};
  await page.addInitScript(() => {
    localStorage.setItem('zs-consent','denied');
    localStorage.setItem('zs-user',JSON.stringify({id:999,name:'Untrusted local profile',is_staff:true}));
    localStorage.setItem('zs-location',JSON.stringify({town:'Lusaka',province:'lusaka',area:'Test area',mode:'delivery',remember:true}));
  });
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === '127.0.0.1') {
      if (url.pathname.endsWith('/js/catalogue.js')) return route.fulfill({contentType:'application/javascript',body:source});
      return route.continue();
    }
    if (url.hostname !== 'test-project.supabase.co') return route.fulfill({status:200,body:''});
    const binary = url.pathname.startsWith('/storage/'), body = binary ? req.postDataBuffer() : req.postDataJSON(); calls.push({path:url.pathname,body,headers:req.headers(),query:url.search});
    let data = {};
    if (url.pathname === '/auth/v1/verify') data = {access_token:'verified-test-token',refresh_token:'refresh-test',expires_in:3600};
    else if (url.pathname === '/auth/v1/user') data = {id:'verified-auth-id',email_confirmed_at:'2026-11-01T00:00:00Z'};
    else if (url.pathname === '/rest/v1/users') data = [{id:7,name:'Verified Buyer',email:'buyer@example.test',phone:'+260970000001',is_staff:false}];
    else if (url.pathname === '/rest/v1/rpc/catalogue_page' || url.pathname === '/rest/v1/rpc/catalogue_browse') data = [product];
    else if (url.pathname === '/rest/v1/rpc/checkout_quote') data = quote;
    else if (url.pathname === '/rest/v1/rpc/cancel_options') data = {state:'instant',message:'You can cancel now, free of charge. Nothing has been paid and the order isn\'t confirmed yet.'};
    else if (url.pathname === '/rest/v1/rpc/cancel_my_order') data = {state:'cancelled',message:'Your order is cancelled. <b>Refund</b> due'};
    else if (url.pathname === '/rest/v1/rpc/order_tracking_link') data = body.share === false ? {token:null} : {token:TRACK_TOKEN,until:null};
    else if (url.pathname === '/rest/v1/rpc/track_parcel') data = body.token === TRACK_TOKEN ? {available:true,ref:'ZS-LIVE0001',status:'dispatched',fulfilment:'delivery',dispatched_at:'2026-11-02T08:00:00Z',delivered_at:null,
      parcels:[{store:'Live store',speed:'standard',latest_date:'2026-11-04',updates:[{status:'in_transit',at:'2026-11-02T10:00:00Z'}]}],
      events:[{status:'dispatched',at:'2026-11-02T08:00:00Z',handover:false}]} : {available:false};
    else if (url.pathname === '/rest/v1/rpc/seller_orders') data = [{ref:'ZS-LIVE0001',status:'confirmed',town:'Lusaka',contact_open:true,contact_closes:null,items:[{title:'Live product',quantity:1}]},
      {ref:'ZS-LIVE0002',status:'placed',town:'Kitwe',contact_open:false,contact_closes:null,items:[{title:'Live product',quantity:2}]}];
    else if (url.pathname === '/rest/v1/rpc/seller_order_contact') data = {ref:'ZS-LIVE0001',name:'Verified Buyer',phone:'+260970000001',deliver_to:'Kabulonga, Lusaka',town:'Lusaka',fulfilment:'delivery',closes:null};
    else if (url.pathname === '/rest/v1/rpc/seller_price_rules') data = [{id:'LIVE1',title:'Approved studio lamp',status:'approved',price:100,floor:null,ceiling:null,alert_cheaper:true,
      schedules:[{id:41,price:90,starts_on:'2026-12-20',ends_on:'2026-12-27',status:'scheduled'}],alerts:[{id:5,rival_product_id:'RIVAL1',rival_price:95,own_price:100,at:'2026-12-11T05:00:00Z'}]}];
    else if (['/rest/v1/rpc/seller_set_price_rule','/rest/v1/rpc/seller_schedule_price','/rest/v1/rpc/seller_cancel_price_schedule','/rest/v1/rpc/seller_dismiss_price_alert'].includes(url.pathname)) data = {ok:true};
    else if (url.pathname === '/rest/v1/rpc/my_data') data = {exported_at:'2026-12-11T08:00:00Z',account:{id:7,name:'Verified Buyer',email:'buyer@example.test'},orders:[]};
    else if (url.pathname === '/rest/v1/rpc/delete_my_account') data = {deleted:true,sign_in_removed:true};
    else if (url.pathname === '/rest/v1/rpc/cart_reminder_settings') data = {on:remind.on,channel:remind.channel,can_whatsapp:true,can_email:true};
    else if (url.pathname === '/rest/v1/rpc/set_cart_reminders') { remind.on = body.turn_on; remind.channel = body.turn_on ? body.p_channel : null; data = {on:remind.on,channel:remind.channel}; }
    else if (url.pathname === '/rest/v1/rpc/save_cart') data = {saved:remind.on,lines:body.items.length};
    else if (url.pathname === '/functions/v1/ai-assist') data = {model:'claude-opus-5-5',draft:{title:'Solar lantern, 300 lumen',description:'A rechargeable solar lantern for the home.',
      features:['300 lumen','Charges by sun or USB'],department_id:'solar',tags:['lamp','light'],alt:'A green solar lantern',questions:['How long does the battery last?']}};
    else if (url.pathname === '/rest/v1/rpc/voucher_check') data = body.p_code === 'TAKE50' ? {valid:true,code:'TAKE50',label:'K50 off your order',percent:null,amount:50,max_off:null,min_spend:0,ends:null}
      : body.p_code === 'BIG20' ? {valid:true,code:'BIG20',label:null,percent:20,amount:null,max_off:15,min_spend:50,ends:null} : {valid:false,reason:'That voucher has been used up'};
    else if (url.pathname === '/rest/v1/order_parcels') data = [{seller_id:'live-store',speed:'express',fee_zmw:85,free:false,courier_id:'dhl',tracking_ref:'JD0001',courier_status:'in_transit',min_days:1,max_days:1,
      latest_date:'2026-11-03',late_credit_code:'LATEAB12CD34',late_credit_zmw:6,late_credit_ends:'2027-02-01'}];
    else if (url.pathname === '/rest/v1/rpc/shop_promises') data = {late_credit_pct:7,order_cutoff_hour:14};
    else if (url.pathname === '/rest/v1/rpc/seller_trust') data = {verified:true,member_since:'2026-10-01',orders_delivered:48,rating:4.6,reviews:31,reply_hours:2,upheld_complaints_90d:0,on_time_parcels:40,on_time_pct:92};
    else if (url.pathname === '/rest/v1/rpc/report_listing') data = {reported:true,already:body.p_reason === 'unsafe'};
    else if (url.pathname === '/rest/v1/courier_tracking_events') data = [{seller_id:'live-store',status:'in_transit',description:'At the Lusaka hub',location:'Lusaka',occurred_at:'2026-11-02T08:00:00Z'}];
    else if (url.pathname === '/rest/v1/rpc/order_receipt') data = {ref:'ZS-LIVE0001',created_at:'2026-11-01T08:00:00Z',status:'placed',payment_status:'unpaid',payment_method:'mtn',name:'Verified Buyer',
      fulfilment:'delivery',deliver_to:'Test area, Lusaka',subtotal:100,discount:0,vat:0,total:100,delivery:85,delivery_speed:'express',grand_total:185,hide_prices:false,
      items:[{title:'Approved studio lamp',seller:'Live store',quantity:1,unit_price:100}],parcels:[{seller:'Live store',seller_id:'live-store',speed:'express',fee:85,free:false,courier_id:'dhl',tracking:'JD0001'}]};
    else if (url.pathname === '/rest/v1/rpc/send_receipt') data = {queued:true,channel:body.channel};
    else if (url.pathname === '/rest/v1/rpc/delivery_settings') data = {rates:[{id:1,courier:null,zone:'town',speed:'standard',fee:45,kg:5,perKg:5,days:[1,2],active:true},
      {id:2,courier:null,zone:'town',speed:'express',fee:85,kg:5,perKg:8,days:[1,1],active:true}],freeDelivery:{min:null,zones:['town']},defaultKg:1,origin:null,sameDay:{cutoff:11,towns:[]},closedDays:[0]};
    else if (url.pathname === '/functions/v1/courier-quote') data = {quote_id:'quote-live-1',speed:body.delivery_speed,total:60,pending:false,currency:'ZMW',
      parcels:[{seller_id:'live-store',zone:'town',speed:body.delivery_speed,fee:60,free:false,pending:false,courier_id:body.courier_id,min_days:1,max_days:1,source:'courier_api'}]};
    else if (url.pathname.startsWith('/rest/v1/rpc/staff_') && url.pathname.includes('delivery')) data = url.pathname.endsWith('save_delivery_rate') ? 9 : null;
    else if (url.pathname === '/functions/v1/place-order') data = {ref:body.ref,total:100,order_id:41};
    else if (url.pathname === '/rest/v1/rpc/my_seller_invites') data = [{id:'invite-1',store:'Live store',role:'dispatch',expires_at:'2026-11-10T00:00:00Z'}];
    else if (url.pathname === '/rest/v1/rpc/seller_respond_invite') data = 'live-store';
    else if (url.pathname === '/rest/v1/seller_members') data = [{seller_id:'live-store',role:memberRole}];
    else if (url.pathname === '/rest/v1/rpc/seller_team') data = {store:{id:'live-store',name:'Live store'},my_role:'owner',
      members:[{user_id:7,name:'Verified Buyer',role:'owner',you:true,email:'buyer@example.test',added_at:'2026-11-01T00:00:00Z'},
        {user_id:8,name:'Packer',role:'dispatch',you:false,email:'packer@example.test',added_at:'2026-11-02T00:00:00Z'}],
      invites:[{id:'invite-2',email:'later@example.test',role:'finance',expires_at:'2026-11-09T00:00:00Z'}],
      log:[{action:'joined',subject:'Packer',role:'dispatch',actor:'Packer',created_at:'2026-11-02T00:00:00Z'}]};
    else if (url.pathname === '/rest/v1/rpc/seller_insights') data = insightsFor(body);
    else if (url.pathname === '/rest/v1/rpc/seller_traffic') {
      if (trafficFails) return route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({message:'Traffic unavailable'})});
      data = trafficFor(body);
    }
    else if (url.pathname.startsWith('/rest/v1/rpc/seller_')) data = null;
    else if (url.pathname === '/rest/v1/seller_applications') data = applications;
    else if (url.pathname === '/rest/v1/rpc/submit_seller_application') data = 'app-1';
    else if (url.pathname === '/rest/v1/rpc/set_business_details') data = null;
    else if (url.pathname === '/rest/v1/order_handover_codes') data = [{code:'482913'}];
    else if (url.pathname === '/rest/v1/rpc/record_handover') data = body.handover_code === '482913' ? {ok:true,status:'delivered'} : {ok:false,attempts_left:4};
    else if (url.pathname === '/rest/v1/rpc/staff_approve_application') data = body.store_id;
    else if (url.pathname === '/rest/v1/rpc/staff_review_application') data = null;
    else if (url.pathname === '/rest/v1/orders') data = [{id:41,ref:'ZS-LIVE0001',status:'placed',created_at:'2026-11-01T00:00:00Z',total_zmw:100,delivery_zmw:null,paid_zmw:0,payment_status:'unpaid',fulfilment:'delivery',order_items:[{id:81,product_id:'LIVE1',quantity:1,unit_price_zmw:100,order_item_addons:[]}]}];
    else data = [];
    if (url.pathname === '/rest/v1/users') data[0].is_staff = staff;
    // Business details saved with set_business_details come back with the profile
    const biz = calls.filter(c => c.path === '/rest/v1/rpc/set_business_details').pop();
    if (biz && url.pathname === '/rest/v1/users') Object.assign(data[0], {business_name:biz.body.business,business_tpin:biz.body.tpin,business_address:biz.body.address});
    if (url.pathname === '/rest/v1/rpc/seller_team') data.my_role = teamRole;
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
  });
  return calls;
}
// Store insights for live-store: two days of sales, a best seller whose title carries HTML, and payouts
function insightsFor(body) {
  const days = Math.round((new Date(body.p_to) - new Date(body.p_from)) / 864e5) + 1;
  return {store:{id:'live-store',name:'Live store'},from:body.p_from,to:body.p_to,unit:'day',days,
    kpis:{cur:{sales:250,unpaid:50,refunds:100,net_sales:100,orders:2,placed:3,cancelled:1,units:3,buyers:2,returned:1,avg_order:125,cancel_rate:33.3,return_rate:33.3},
      pre:{sales:100,unpaid:0,refunds:0,net_sales:100,orders:1,placed:1,cancelled:0,units:1,buyers:1,returned:0,avg_order:100,cancel_rate:0,return_rate:0}},
    series:[{b:body.p_from,sales:200,paid:200,orders:1},{b:body.p_to,sales:50,paid:0,orders:1}],
    top:[{product_id:'LIVE1',title:'Studio lamp <img src=x data-xss=1>',units:2,sales:200,orders:1,stock:3,status:'active'}],
    slow:[{product_id:'LIVE2',title:'Desk fan',stock:9,price:300,since:'2026-06-01T00:00:00Z'}],
    low_stock:[{product_id:'LIVE3',title:'Lamp shade',stock:2}],
    listings:{active:4,paused:0,pending:1,out_of_stock:0},reviews:{n:2,average:4.5},
    performance:{level:'fair',score:72,cancelled:1,orders_90d:4,reply_hours:3.5,late_dispatch:0,upheld_complaints:0},
    payouts:{held:180,due:0,paid:0,commission:20}};
}
function trafficFor(body) {
  const days = Math.round((new Date(body.p_to) - new Date(body.p_from)) / 864e5) + 1;
  return {from:body.p_from,to:body.p_to,unit:'day',days,counting_since:'2026-12-01',
    kpis:{cur:{views:400,baskets:40,orders:2,basket_rate:10,order_rate:0.5},pre:{views:200,baskets:30,orders:1,basket_rate:15,order_rate:0.5}},
    series:[{b:body.p_from,views:300,baskets:30},{b:body.p_to,views:100,baskets:10}],
    products:[{product_id:'LIVE1',title:'Studio lamp <b data-xss=1>',views:300,baskets:30,orders:2,order_rate:0.7},{product_id:'LIVE2',title:'Desk fan',views:100,baskets:10,orders:0,order_rate:0}]};
}
async function signIn(page) {
  await page.goto('/index.html?demo=0#/account');
  await page.getByLabel('Your name',{exact:true}).fill('Verified Buyer');
  await page.getByLabel('Email',{exact:true}).fill('buyer@example.test');
  await page.getByRole('button',{name:'Send code',exact:true}).click();
  await page.getByLabel('Email code',{exact:true}).fill('123456');
  await page.getByRole('button',{name:'Verify and sign in',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Hello, Verified Buyer'})).toBeVisible();
}
test('verified sign-in, server search and quote-before-order use trusted identity and pricing', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page);
  await signIn(page);
  await page.goto('/index.html?demo=0#/search?q=lamp');
  await expect(page.locator('.pcard')).toHaveCount(1);
  await page.locator('.ptitle').click();
  await expect(page.getByRole('heading',{name:'Approved studio lamp',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Add to cart',exact:true}).click();
  await page.goto('/index.html?demo=0#/cart');
  await expect(page.getByRole('button',{name:'Review server total',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Review server total',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Review your server total'})).toBeVisible();
  expect(calls.filter(c => c.path.endsWith('/place-order'))).toHaveLength(0);
  await page.getByRole('button',{name:'Place order for K100 before delivery',exact:true}).click();
  await expect(page.getByRole('heading',{name:/Order ZS-/})).toBeVisible();
  const placed = calls.find(c => c.path.endsWith('/place-order'));
  expect(placed.body.expected_total_zmw).toBe(100);
  expect(placed.body.user_id).toBeUndefined();
  expect(placed.body.items).toEqual([{product_id:'LIVE1',variant_id:null,quantity:1,addons:[],commitment_id:null}]);
  expect(placed.headers.authorization).toBe('Bearer verified-test-token');
  expect(calls.find(c => c.path === '/rest/v1/orders').query).toContain('user_id=eq.7');
  expect(errors).toEqual([]);
});

test('a changed checkout field invalidates the reviewed quote', async ({page}) => {
  const calls = await setup(page); await signIn(page);
  await page.goto('/index.html?demo=0#/product/LIVE1');
  await page.getByRole('button',{name:'Add to cart',exact:true}).click();
  await page.goto('/index.html?demo=0#/cart');
  await page.getByRole('button',{name:'Review server total',exact:true}).click();
  await expect(page.getByRole('button',{name:'Place order for K100 before delivery',exact:true})).toBeVisible();
  await page.getByLabel('Recipient phone (+260…)').fill('+260970000002');
  await expect(page.getByRole('button',{name:'Place order for K100 before delivery',exact:true})).toHaveCount(0);
  expect(calls.filter(c => c.path.endsWith('/place-order'))).toHaveLength(0);
});
test('a store invitation is accepted from My Account and owners manage the team', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  const invite = page.locator('#team-invites');
  await expect(invite).toContainText('Live store invited you to join as Dispatch');
  await invite.getByRole('button',{name:'Accept',exact:true}).click();
  await expect(page).toHaveURL(/#\/team\/live-store$/);
  expect(calls.find(c => c.path === '/rest/v1/rpc/seller_respond_invite').body).toEqual({invite:'invite-1',accept:true});
  await expect(page.getByRole('heading',{name:'People on this team'})).toBeVisible();
  await expect(page.locator('main')).toContainText('Your role: Owner');
  await expect(page.locator('main')).toContainText('Packer joined as Dispatch');
  await page.getByLabel('Role for Packer').selectOption('listings');
  await expect.poll(() => calls.find(c => c.path === '/rest/v1/rpc/seller_set_member_role')?.body).toEqual({sid:'live-store',member:8,member_role:'listings'});
  await page.getByLabel('Email',{exact:true}).fill('new@example.test');
  await page.getByLabel('Role',{exact:true}).selectOption('manager');
  await page.getByRole('button',{name:'Send invitation',exact:true}).click();
  await expect.poll(() => calls.find(c => c.path === '/rest/v1/rpc/seller_invite')?.body).toEqual({sid:'live-store',invitee_email:'new@example.test',member_role:'manager'});
  await page.getByRole('button',{name:'Cancel invitation for later@example.test'}).click();
  await expect.poll(() => calls.find(c => c.path === '/rest/v1/rpc/seller_cancel_invite')?.body).toEqual({invite:'invite-2'});
  page.once('dialog', d => d.accept());
  await page.getByRole('button',{name:'Remove Packer'}).click();
  await expect.poll(() => calls.find(c => c.path === '/rest/v1/rpc/seller_remove_member')?.body).toEqual({sid:'live-store',member:8});
  expect(await accessibilityViolations(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('staff retain team management controls with a non-owner store role', async ({page}) => {
  await setup(page, { staff: true, teamRole: 'dispatch' });
  await signIn(page);
  await page.goto('/index.html?demo=0#/team/live-store');
  await expect(page.locator('main')).toContainText('Your role: Dispatch · Managing as Zed Supply staff');
  await expect(page.getByLabel('Role for Packer')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send invitation', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel invitation for later@example.test' })).toBeVisible();
});

test('a signed-in seller applies from Sell on Zed Supply', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  await page.goto('/index.html?demo=0#/sell');
  await expect(page.getByRole('heading',{name:'Seller application'})).toBeVisible();
  await expect(page.getByLabel('Contact person *')).toHaveValue('Verified Buyer');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await page.getByLabel('Business name *').fill('Kafue Solar Traders');
  await page.getByLabel('Phone or WhatsApp *').fill('0977 123456');
  await page.locator('#ap-town').fill('Kafue');
  await page.getByLabel('Solar, Power & Energy').check();
  await page.getByLabel(/I agree that Zed Supply may use these details/).check();
  await page.getByRole('button',{name:'Send application',exact:true}).click();
  await expect.poll(() => calls.find(c => c.path === '/rest/v1/rpc/submit_seller_application')?.body).toEqual({business:'Kafue Solar Traders',contact_name:'Verified Buyer',
    phone:'0977 123456',town:'Kafue',pacra:null,categories:['Solar, Power & Energy'],about:null});
  expect(calls.some(c => c.path.includes('formspree') || c.path.includes('wa.me'))).toBe(false);
  expect(errors).toEqual([]);
});
test('an applicant sees a request for more information and updates the application', async ({page}) => {
  const calls = await setup(page, { applications: [{ ...application, status: 'info_needed', staff_note: 'Please add your PACRA number.' }] });
  await signIn(page);
  const box = page.locator('#seller-application');
  await expect(box).toContainText('More information needed');
  await expect(box).toContainText('Please add your PACRA number.');
  await box.getByRole('link',{name:'Update your application'}).click();
  await expect(page.getByRole('heading',{name:'Update your application'})).toBeVisible();
  await expect(page.getByLabel('Business name *')).toHaveValue('Kafue Solar Traders');
  await expect(page.getByLabel('Solar, Power & Energy')).toBeChecked();
  page.once('dialog', d => d.accept());
  await page.getByRole('button',{name:'Withdraw application',exact:true}).click();
  await expect.poll(() => calls.find(c => c.path === '/rest/v1/rpc/withdraw_seller_application')?.body).toEqual({application:'app-1'});
});
test('the buyer sees a private handover code and the rider records delivery with it', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page);
  await signIn(page);
  await page.goto('/index.html?demo=0#/order/ZS-LIVE0001');
  await expect(page.locator('.handover__code')).toHaveText('482 913');
  await expect(page.getByRole('link',{name:'Someone else receiving it? Send them the code'})).toHaveAttribute('href', /^https:\/\/wa\.me\/\?text=.*482%20913/);
  expect(calls.some(c => c.path === '/rest/v1/order_handover_codes' && c.query.includes('order_id=eq.41'))).toBe(true);
  // The rider enters it in Store fulfilment: a wrong code says how many tries are left
  await page.goto('/index.html?demo=0#/fulfilment');
  await page.getByLabel('Order reference').fill('ZS-LIVE0001');
  await page.getByLabel('Event').selectOption('delivered');
  await page.getByLabel("Buyer's handover code (delivery or collection)").fill('111 111');
  await page.getByRole('button',{name:'Save event'}).click();
  await expect(page.locator('#shipment-form [role="status"]')).toHaveText("That code isn't right. 4 tries left.");
  await page.getByLabel("Buyer's handover code (delivery or collection)").fill('482 913');
  await page.getByRole('button',{name:'Save event'}).click();
  await expect(page.locator('#shipment-form [role="status"]')).toHaveText("Delivery confirmed with the buyer's code.");
  const sent = calls.filter(c => c.path === '/rest/v1/rpc/record_handover').map(c => c.body);
  expect(sent).toEqual([{order_ref:'ZS-LIVE0001',store_id:'live-store',handover_code:'111111',message:null},{order_ref:'ZS-LIVE0001',store_id:'live-store',handover_code:'482913',message:null}]);
  // No photo upload was needed
  expect(calls.some(c => c.path.startsWith('/storage/'))).toBe(false);
  expect(errors).toEqual([]);
});

test('a business buyer saves their details once and they go with the order', async ({page}) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page);
  await signIn(page);
  await page.getByLabel('Business name',{exact:true}).fill('Mwila Farms');
  await page.getByLabel('TPIN (optional)').fill('12-34');
  await page.getByRole('button',{name:'Save business details'}).click();
  await expect(page.locator('#biz-form .form-status')).toHaveText('Enter the TPIN as 10 digits, or leave it empty.');
  await expect(page.getByLabel('TPIN (optional)')).toBeFocused();
  await page.getByLabel('TPIN (optional)').fill('1234567890');
  await page.getByLabel('Billing address (optional)').fill('Plot 4, Chongwe');
  await page.getByRole('button',{name:'Save business details'}).click();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/set_business_details').length).toBe(1);
  expect(calls.find(c => c.path === '/rest/v1/rpc/set_business_details').body).toEqual({business:'Mwila Farms',tpin:'1234567890',address:'Plot 4, Chongwe'});
  // The refreshed profile carries them, so the account shows them and checkout fills them in
  await expect(page.getByRole('button',{name:'Remove business details'})).toBeVisible();
  await expect(page.getByLabel('Business name',{exact:true})).toHaveValue('Mwila Farms');
  await page.goto('/index.html?demo=0#/search?q=lamp');
  await page.locator('.ptitle').click();
  await page.getByRole('button',{name:'Add to cart',exact:true}).click();
  await page.goto('/index.html?demo=0#/cart');
  await expect(page.getByLabel("I'm buying for a business")).toBeChecked();
  await expect(page.getByLabel('Business name *')).toHaveValue('Mwila Farms');
  await page.getByRole('button',{name:'Review server total',exact:true}).click();
  await page.getByRole('button',{name:/Place order for/}).click();
  await expect.poll(() => calls.filter(c => c.path === '/functions/v1/place-order').length).toBe(1);
  const order = calls.find(c => c.path === '/functions/v1/place-order').body;
  expect([order.business_name, order.business_tpin, order.business_address]).toEqual(['Mwila Farms','1234567890','Plot 4, Chongwe']);
  expect(errors).toEqual([]);
});

test('the cart checks a voucher with the server, shows what it takes off, and the order carries the code', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page, {quote:{total:50,subtotal:100,discount:50,vat:0,currency:'ZMW',delivery_pending:true}});
  await signIn(page);
  await page.goto('/index.html?demo=0#/product/LIVE1');
  await page.getByRole('button',{name:'Add to cart',exact:true}).click();
  await page.goto('/index.html?demo=0#/cart');
  // A stale local promotion must not bypass the server's current usage limits.
  await page.evaluate(() => window.ZS_CATALOGUE.vouchers.push({code:'USED1',percent:90,minSpend:0}));
  const voucher = page.getByLabel('Voucher code',{exact:true});
  await voucher.fill('used1');
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.locator('.voucher ~ .form-status.is-error')).toHaveText('That voucher has been used up.');
  expect(calls.filter(c => c.path === '/rest/v1/rpc/voucher_check').pop().body).toEqual({p_code:'USED1'});
  // A percentage with a cap: 20% of K100 would be K20, capped at K15
  await voucher.fill('big20');
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.getByText('BIG20 applied: 20% off, up to K15, on orders of K50 or more.')).toBeVisible();
  await expect(page.locator('#co-totals')).toContainText('Voucher BIG20');
  await expect(page.locator('#co-totals')).toContainText('−K15');
  // A kwacha amount, with the label staff wrote
  await voucher.fill('TAKE50');
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.getByText('TAKE50 applied: K50 off your order.')).toBeVisible();
  await expect(page.locator('#co-totals')).toContainText('−K50');
  await page.getByRole('button',{name:'Review server total',exact:true}).click();
  const review = page.locator('#server-checkout-review');
  await expect(review).toContainText('Voucher TAKE50');
  await expect(review).toContainText('after the voucher');
  expect(calls.filter(c => c.path === '/rest/v1/rpc/checkout_quote').pop().body.p.voucher_code).toBe('TAKE50');
  await page.getByRole('button',{name:'Place order for K50 before delivery',exact:true}).click();
  await expect(page.getByRole('heading',{name:/Order ZS-/})).toBeVisible();
  expect(calls.find(c => c.path.endsWith('/place-order')).body.voucher_code).toBe('TAKE50');
  // Voucher answers live only in this tab's memory, never in the browser's storage
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /voucher-(server|why)/.test(k)))).toEqual([]);
  // Placing the order clears the voucher
  await page.goto('/index.html?demo=0#/product/LIVE1');
  await page.getByRole('button',{name:'Add to cart',exact:true}).click();
  await page.goto('/index.html?demo=0#/cart');
  await expect(page.getByLabel('Voucher code',{exact:true})).toHaveValue('');
  expect(errors).toEqual([]);
});

test('a priced server quote shows delivery and the order total, and the order is held to that fee', async ({page}) => {
  const calls = await setup(page, {quote:{total:100,subtotal:100,vat:0,currency:'ZMW',delivery:85,delivery_speed:'standard',delivery_pending:false,grand_total:185}});
  await signIn(page);
  await page.goto('/index.html?demo=0#/product/LIVE1');
  await page.getByRole('button',{name:'Add to cart',exact:true}).click();
  await page.goto('/index.html?demo=0#/cart');
  await page.getByLabel('Email (optional)').fill('buyer@example.test');
  await page.getByRole('button',{name:'Review server total',exact:true}).click();
  const review = page.locator('#server-checkout-review');
  await expect(review).toContainText('Delivery · Standard');
  await expect(review).toContainText('Order total');
  await page.getByRole('button',{name:'Place order · K185',exact:true}).click();
  await expect(page.getByText('Thank you, your order is placed')).toBeVisible();
  const placed = calls.find(c => c.path.endsWith('/place-order'));
  expect([placed.body.expected_total_zmw, placed.body.expected_delivery_zmw, placed.body.delivery_speed, placed.body.receipt_email]).toEqual([100, 85, 'standard', 'buyer@example.test']);
  // The order page lists each parcel with its courier, tracking number and updates
  const parcel = page.locator('.parcel');
  await expect(parcel).toContainText('Express · K85');
  await expect(parcel).toContainText('Tracking number JD0001');
  await expect(parcel.locator('.track-events')).toContainText('At the Lusaka hub');
  await expect(parcel.getByRole('link',{name:/Track with DHL Express/})).toHaveAttribute('href', /tracking-id=JD0001/);
});
test('the server receipt is drawn in the storefront design and can be sent by email', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  await page.goto('/index.html?demo=0#/receipt/ZS-LIVE0001');
  const receipt = page.locator('#receipt');
  await expect(receipt.getByRole('heading',{name:'Order receipt'})).toBeVisible();
  await expect(receipt).toContainText('Approved studio lamp');
  await expect(receipt).toContainText('Live store · Express · DHL Express');
  await expect(receipt.locator('.is-total')).toContainText('K185');
  await page.getByLabel('Send by').selectOption('email');
  await expect(page.getByLabel('To',{exact:true})).toHaveValue('buyer@example.test');
  await page.getByRole('button',{name:'Send receipt',exact:true}).click();
  await expect(page.locator('#send-receipt [role="status"]')).toContainText('arrives in a few minutes');
  expect(calls.find(c => c.path === '/rest/v1/rpc/send_receipt').body).toEqual({order_ref:'ZS-LIVE0001',channel:'email',destination:'buyer@example.test'});
  expect(errors).toEqual([]);
});

for (const wished of [false, true]) test('connected wishlist purchase survives refresh (saved first: ' + wished + ')', async ({page}) => {
  await setup(page); await signIn(page);
  // Match the order reference returned by the order-read fixture.
  await page.route('**/functions/v1/place-order', route => route.fulfill({json:{ref:'ZS-LIVE0001',total:100,order_id:41}}));
  await page.evaluate(saved => localStorage.setItem('zs-wish', JSON.stringify(saved ? ['LIVE1'] : [])), wished);
  await page.goto('/index.html?demo=0#/product/LIVE1');
  await page.getByRole('button',{name:'Add to cart',exact:true}).click();
  await page.goto('/index.html?demo=0#/cart');
  await page.getByRole('button',{name:'Review server total',exact:true}).click();
  await page.getByRole('button',{name:/Place order for/}).click();
  await expect(page.getByText('Thank you, your order is placed')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('zs-bought')).LIVE1)).toBeTruthy();
  const prompt = page.locator('[data-wish-prompt]');
  await expect(prompt).toHaveCount(wished ? 1 : 0);
  await page.reload();
  await expect(page.getByText('Thank you, your order is placed')).toBeVisible();
  await expect(prompt).toHaveCount(wished ? 1 : 0);
  if (wished) {
    await prompt.getByRole('button',{name:'Keep on wishlist'}).click();
    await page.reload();
    await expect(page.getByText('Thank you, your order is placed')).toBeVisible();
    await expect(prompt).toHaveCount(0);
  }
});

test('delivery prices come from the database, and a courier\'s live price is charged as shown', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  expect(calls.some(c => c.path === '/rest/v1/rpc/delivery_settings')).toBe(true);
  await page.goto('/index.html?demo=0#/product/LIVE1');
  await page.getByRole('button',{name:'Add to cart',exact:true}).click();
  await page.goto('/index.html?demo=0#/cart');
  // The rate card from the database: K45 standard in town
  await expect(page.locator('label[for="co-speed-standard"]')).toContainText('K45');
  await expect(page.locator('#co-totals')).toContainText('Delivery · StandardK45');
  // Choosing a courier asks the server for its live price, which replaces the rate card
  await page.locator('input[name="co-ship"]:not([value=""])').first().check();
  await expect(page.locator('#co-totals')).toContainText('Delivery · StandardK60');
  await expect(page.locator('#co-totals')).toContainText('Live price from');
  const quote = calls.find(c => c.path === '/functions/v1/courier-quote');
  expect([quote.body.buyer_town, quote.body.items]).toEqual(['Lusaka', [{product_id:'LIVE1',variant_id:null,quantity:1}]]);
  await page.getByRole('button',{name:'Review server total',exact:true}).click();
  await page.getByRole('button',{name:'Place order for K100 before delivery',exact:true}).click();
  await expect(page.getByText('Thank you, your order is placed')).toBeVisible();
  const placed = calls.find(c => c.path.endsWith('/place-order'));
  expect(placed.body.delivery_quote_id).toBe('quote-live-1');
  expect(errors).toEqual([]);
});

test('staff go to the admin panel from My Account, and the old staff addresses open it', async ({page}) => {
  await setup(page, {staff:true}); await signIn(page);
  await expect(page.getByRole('link',{name:'Admin panel',exact:true})).toHaveAttribute('href', 'admin/index.html');
  await expect(page.getByRole('link',{name:'Seller applications',exact:true})).toHaveCount(0);
  for (const [old, section] of [['staff-applications', 'applications'], ['staff-riders', 'applications?show=riders'], ['staff-delivery', 'delivery'], ['staff-support', 'support']]) {
    await page.goto('/index.html?demo=0#/' + old);
    await expect(page).toHaveURL(new RegExp('/admin/index\\.html#/' + section.replace('?', '\\?') + '$'));
  }
});

test('cart reminders are off until the buyer switches them on, and only then is the cart saved', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  const saves = () => calls.filter(c => c.path === '/rest/v1/rpc/save_cart');
  const box = page.locator('#cart-reminders');
  await expect(box.getByRole('heading',{name:'Cart reminders'})).toBeVisible();
  await expect(box.getByLabel('Remind me once if I leave items in my cart for a day')).not.toBeChecked();
  // Off: adding to the cart sends nothing
  await page.goto('/index.html?demo=0#/product/LIVE1');
  await page.getByRole('button',{name:'Add to cart',exact:true}).click();
  await page.waitForTimeout(2000);
  expect(saves()).toHaveLength(0);
  // On, by WhatsApp: the current cart is saved straight away
  await page.goto('/index.html?demo=0#/account');
  await box.getByLabel('Remind me once if I leave items in my cart for a day').check();
  await expect(box.getByLabel('Email')).toBeChecked();
  await box.getByLabel('WhatsApp').check();
  await box.getByRole('button',{name:'Save reminder choice'}).click();
  await expect(box.getByRole('status')).toHaveText('Cart reminders are on, by WhatsApp.');
  expect(calls.filter(c => c.path === '/rest/v1/rpc/set_cart_reminders').pop().body).toEqual({turn_on:true,p_channel:'whatsapp'});
  await expect.poll(() => saves().length).toBe(1);
  expect(saves()[0].body).toEqual({items:[{product_id:'LIVE1',quantity:1}]});
  // A change to the cart is saved once it settles
  await page.goto('/index.html?demo=0#/cart');
  await page.getByRole('button',{name:/^Remove/}).first().click();
  await expect.poll(() => saves().length).toBe(2);
  expect(saves()[1].body).toEqual({items:[]});
  // Off again deletes the saved copy, and nothing more is sent
  await page.goto('/index.html?demo=0#/account');
  await box.getByLabel('Remind me once if I leave items in my cart for a day').uncheck();
  await expect(box.locator('#cr-how')).toBeHidden();
  await box.getByRole('button',{name:'Save reminder choice'}).click();
  await expect(box.getByRole('status')).toHaveText('Cart reminders are off, and your saved cart is deleted.');
  expect(calls.filter(c => c.path === '/rest/v1/rpc/set_cart_reminders').pop().body).toEqual({turn_on:false,p_channel:null});
  await page.goto('/index.html?demo=0#/product/LIVE1');
  await page.getByRole('button',{name:'Add to cart',exact:true}).click();
  await page.waitForTimeout(2000);
  expect(saves()).toHaveLength(2);
  expect(errors).toEqual([]);
});

test('a voucher entered before signing in is checked again after, and a rejected code never goes with the order', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page);
  // Signed out: the cart asks the buyer to sign in
  await page.goto('/index.html?demo=0#/product/LIVE1');
  await page.getByRole('button',{name:'Add to cart',exact:true}).click();
  await page.goto('/index.html?demo=0#/cart');
  await page.getByLabel('Voucher code',{exact:true}).fill('TAKE50');
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.locator('.voucher ~ .form-status.is-error')).toHaveText('Sign in to use a voucher.');
  expect(calls.filter(c => c.path === '/rest/v1/rpc/voucher_check')).toHaveLength(0);
  // After signing in, the stored code is checked on its own
  await signIn(page);
  await page.goto('/index.html?demo=0#/cart');
  await expect(page.getByText('TAKE50 applied: K50 off your order.')).toBeVisible();
  expect(calls.filter(c => c.path === '/rest/v1/rpc/voucher_check')).toHaveLength(1);
  // A code the server rejected stays on screen but isn't sent with the order
  await page.getByLabel('Notes for your order (optional)').fill('Call at the gate');
  await page.getByLabel('Voucher code',{exact:true}).fill('USED1');
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.locator('.voucher ~ .form-status.is-error')).toHaveText('That voucher has been used up.');
  await expect(page.getByLabel('Notes for your order (optional)')).toHaveValue('Call at the gate');
  await page.getByRole('button',{name:'Review server total',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Review your server total'})).toBeVisible();
  expect(calls.filter(c => c.path === '/rest/v1/rpc/checkout_quote').pop().body.p).toMatchObject({voucher_code:'',notes:'Call at the gate'});
  // A reload rechecks eligibility for the current session
  await page.reload();
  await expect(page.locator('.voucher ~ .form-status.is-error')).toHaveText('That voucher has been used up.');
  expect(calls.filter(c => c.path === '/rest/v1/rpc/voucher_check')).toHaveLength(3);
  expect(errors).toEqual([]);
});

test('a signed-in seller drafts a listing with the AI helper, checks it, and keeps what they wrote', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page);
  // Signed out: no AI helper on the form
  await page.goto('/index.html?demo=0#/search?q=lamp');
  await expect(page.locator('.pcard')).toHaveCount(1);
  await page.evaluate(() => { window.ZS.store.set('seller', {id:'live-store'}); location.hash = '#/listing/new'; });
  await expect(page.locator('#lf-title')).toBeVisible();
  await expect(page.locator('#lf-ai')).toHaveCount(0);
  await signIn(page);
  await page.goto('/index.html?demo=0#/search?q=lamp');
  await expect(page.locator('.pcard')).toHaveCount(1);
  await page.evaluate(() => { location.hash = '#/listing/new'; });
  const ai = page.locator('#lf-ai');
  await expect(ai.getByRole('heading',{name:'Draft with AI'})).toBeVisible();
  await expect(ai).toContainText('sent to Anthropic');
  // Nothing to go on yet
  await ai.getByRole('button',{name:'Draft my listing'}).click();
  await expect(ai.locator('.form-status.is-error')).toHaveText('Add a few notes, the product name or a photo first.');
  expect(calls.filter(c => c.path === '/functions/v1/ai-assist')).toHaveLength(0);
  // The seller's own name is kept; empty fields are filled
  await page.locator('#lf-title').fill('Big solar lamp');
  await ai.getByLabel('Notes for the draft').fill('Green solar lantern, 300 lumen, USB charging');
  await ai.getByRole('button',{name:'Draft my listing'}).click();
  await expect(ai.locator('.form-status.is-success')).toContainText('Draft added');
  const sent = calls.find(c => c.path === '/functions/v1/ai-assist');
  expect(sent.body).toEqual({task:'listing_draft',title:'Big solar lamp',notes:'Green solar lantern, 300 lumen, USB charging',images:[]});
  expect(sent.headers.authorization).toBe('Bearer verified-test-token');
  await expect(page.locator('#lf-title')).toHaveValue('Big solar lamp');
  await expect(page.locator('#lf-description')).toHaveValue('A rechargeable solar lantern for the home.');
  await expect(page.locator('#lf-tags')).toHaveValue('lamp light');
  await expect(page.locator('#lf-alt')).toHaveValue('');
  await expect(page.locator('#lf-category')).toHaveValue('solar');
  await expect(page.locator('#lf-features')).toHaveValue(['300 lumen', 'Charges by sun or USB'].join(String.fromCharCode(10)));
  await expect(ai.locator('.lf-ai-q')).toContainText('How long does the battery last?');
  // Asked to replace, the draft's name is used
  await ai.getByLabel("Replace text I've already written").check();
  await ai.getByRole('button',{name:'Draft my listing'}).click();
  await expect(page.locator('#lf-title')).toHaveValue('Solar lantern, 300 lumen');
  // Edits made after the request starts survive, even in replace mode.
  let finishDraft;
  const draftDelay = new Promise(resolve => { finishDraft = resolve; });
  const delayedDraft = async route => {
    await draftDelay;
    await route.fallback();
  };
  await page.route('**/functions/v1/ai-assist', delayedDraft);
  await ai.getByRole('button',{name:'Draft my listing'}).click();
  await page.locator('#lf-description').fill('Seller-verified description');
  finishDraft();
  await expect(ai.locator('.form-status.is-success')).toContainText('Draft added');
  await expect(page.locator('#lf-description')).toHaveValue('Seller-verified description');
  await page.unroute('**/functions/v1/ai-assist', delayedDraft);
  // A limit or failure is shown as it comes
  await page.route('**/functions/v1/ai-assist', route => route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({error:"You've used today's 20 AI drafts. Try again tomorrow."})}));
  await ai.getByRole('button',{name:'Draft my listing'}).click();
  await expect(ai.getByRole('alert')).toHaveText("You've used today's 20 AI drafts. Try again tomorrow.");
  await expect(ai.getByRole('button',{name:'Draft my listing'})).toBeEnabled();
  expect(errors).toEqual([]);
});

test('when the signal drops, the voucher check and the AI helper say so plainly, and the buyer stays signed in', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await setup(page); await signIn(page);
  await page.goto('/index.html?demo=0#/search?q=lamp');
  await expect(page.locator('.pcard')).toHaveCount(1);
  await page.route('**/rest/v1/rpc/voucher_check', route => route.abort('internetdisconnected'));
  await page.route('**/functions/v1/ai-assist', route => route.abort('internetdisconnected'));
  await page.evaluate(() => { window.ZS.store.set('seller', {id:'live-store'}); location.hash = '#/listing/new'; });
  const ai = page.locator('#lf-ai');
  await ai.getByLabel('Notes for the draft').fill('Solar lantern');
  await ai.getByRole('button',{name:'Draft my listing'}).click();
  await expect(ai.getByRole('alert')).toHaveText("You're offline or the connection dropped. Check your signal and try again.");
  await page.evaluate(() => { location.hash = '#/product/LIVE1'; });
  await page.getByRole('button',{name:'Add to cart',exact:true}).click();
  await page.evaluate(() => { location.hash = '#/cart'; });
  await page.getByLabel('Voucher code',{exact:true}).fill('TAKE50');
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.locator('#voucher-status')).toHaveText("You're offline or the connection dropped. Check your signal and try again.");
  expect(await page.evaluate(() => !!window.ZSBackend.profile())).toBe(true);
  expect(errors).toEqual([]);
});

test('the promise shows the late-delivery credit at 7% of the delivery fee, and the order page shows a credit earned', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  expect(calls.some(c => c.path === '/rest/v1/rpc/shop_promises')).toBe(true);
  await page.goto('/index.html?demo=0#/search?q=lamp');
  await expect(page.locator('.pcard')).toHaveCount(1);
  await page.evaluate(() => { location.hash = '#/product/LIVE1'; });
  const promise = page.locator('.promise').first();
  await expect(promise).toContainText("If it's late, 7% of the delivery fee comes back to you as credit");
  await expect(promise).toContainText('Faulty, damaged or wrong: free return within 7 days');
  await expect(promise.getByRole('link',{name:'Returns'})).toHaveAttribute('href','help.html#returns');
  // At checkout the credit is worked out from the fee: 7% of K45 is K3
  await page.getByRole('button',{name:'Add to cart',exact:true}).click();
  await page.evaluate(() => { location.hash = '#/cart'; });
  await expect(page.locator('#co-totals .promise')).toContainText("If it's late, you get K3 credit (7% of the delivery fee)");
  // A credit earned shows on the order page with its code
  await page.goto('/index.html?demo=0#/order/ZS-LIVE0001');
  const credit = page.locator('.late-credit');
  await expect(credit).toContainText('came after the day we promised');
  await expect(credit).toContainText('K6 off your next order');
  await expect(credit.locator('.late-credit__code')).toHaveText('LATEAB12CD34');
  await expect(credit).toContainText('by Mon 1 Feb');
  await expect(page.locator('.parcel')).toContainText('Promised by Tue 3 Nov');
  expect(errors).toEqual([]);
});

test('the seller panel shows the server record with on-time delivery, and a signed-in buyer reports a listing', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page);
  // Signed out: the report needs a sign-in
  await page.goto('/index.html?demo=0#/search?q=lamp');
  await expect(page.locator('.pcard')).toHaveCount(1);
  await page.evaluate(() => { location.hash = '#/product/LIVE1'; });
  const trust = page.locator('[data-seller-trust="live-store"] .trust');
  await expect(trust).toContainText('4.6 seller rating');
  await expect(trust).toContainText('48 orders delivered');
  await expect(trust).toContainText('92% delivered on time');
  expect(calls.filter(c => c.path === '/rest/v1/rpc/seller_trust')).toHaveLength(1);
  const report = page.locator('#report-listing');
  await report.locator('summary').click();
  await report.getByLabel('Fake or counterfeit').check();
  await report.getByRole('button',{name:'Send report'}).click();
  await expect(report.locator('#report-status')).toHaveText('Sign in to report a listing, or send it on WhatsApp.');
  expect(calls.filter(c => c.path === '/rest/v1/rpc/report_listing')).toHaveLength(0);
  await page.context().route('https://wa.me/**', route => route.fulfill({ body: 'WhatsApp' }));
  const [whatsapp] = await Promise.all([
    page.context().waitForEvent('page'),
    report.getByRole('button', { name: 'Send on WhatsApp' }).click()
  ]);
  const message = new URL(whatsapp.url()).searchParams.get('text');
  expect(message).toContain('(LIVE1). Problem: Fake or counterfeit.');
  expect(message).not.toContain('Test area');
  expect(calls.filter(c => c.path === '/rest/v1/rpc/report_listing')).toHaveLength(0);
  await whatsapp.close();
  // Signed in: it reaches the catalogue team
  await signIn(page);
  await page.goto('/index.html?demo=0#/search?q=lamp');
  await expect(page.locator('.pcard')).toHaveCount(1);
  await page.evaluate(() => { location.hash = '#/product/LIVE1'; });
  await report.locator('summary').click();
  await report.getByLabel('Something else', { exact: true }).check();
  await report.getByRole('button',{name:'Send report'}).click();
  await expect(report.locator('#report-status')).toHaveText("Tell us what's wrong with the listing.");
  await report.getByLabel(/^Details/).fill('Photos are from another shop');
  await report.getByRole('button',{name:'Send report'}).click();
  await expect(report.locator('#report-status')).toHaveText('Thank you. The catalogue team will look at this listing.');
  expect(calls.filter(c => c.path === '/rest/v1/rpc/report_listing').pop().body).toEqual({p_product:'LIVE1',p_reason:'other',p_details:'Photos are from another shop'});
  await report.getByLabel('Unsafe').check();
  await report.getByRole('button',{name:'Send report'}).click();
  await expect(report.locator('#report-status')).toHaveText("You've already reported this listing. We're looking at it.");
  expect(errors).toEqual([]);
});

test('department pages browse every listing on the server by subcategory, stock and price, and carry on in order', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page);
  const browse = () => calls.filter(c => c.path === '/rest/v1/rpc/catalogue_browse').map(c => c.body);
  await page.goto('/index.html?demo=0#/dept/tech');
  await expect(page.getByRole('link',{name:'All Electronics'})).toHaveAttribute('aria-current','page');
  await expect.poll(() => browse().length).toBe(1);
  expect(browse()[0]).toMatchObject({department:'tech', subcategory:null, sort:'', in_stock:false, after_id:'', after_value:null, page_size:25});
  await expect(page.getByRole('heading',{level:1})).toHaveCount(1);
  await page.getByRole('link',{name:'Mobile Phones & Accessories'}).click();
  await expect(page.getByRole('heading',{name:'Mobile Phones & Accessories',level:1})).toBeVisible();
  expect(browse().pop()).toMatchObject({department:'tech', subcategory:'phones'});
  // The server sorts and filters everything; the page shows its order as it comes
  const rows = Array.from({length: 25}, (_, i) => ({...product, id:'LIVEP' + String(i).padStart(2, '0'), title:'Item ' + i, subcategory_id:'phones', price_zmw: 10 + i * 5}));
  await page.route('**/rest/v1/rpc/catalogue_browse', route => { calls.push({path:'/rest/v1/rpc/catalogue_browse', body:route.request().postDataJSON()}); route.fulfill({json: rows}); });
  await page.getByLabel('Sort by').selectOption('asc');
  await page.getByLabel('In stock').check();
  await page.locator('#server-search').getByRole('button',{name:'Search',exact:true}).click();
  await expect(page.locator('.pcard')).toHaveCount(24);
  await expect(page.locator('.pcard .ptitle').first()).toHaveText('Item 0');
  expect(browse().pop()).toMatchObject({subcategory:'phones', sort:'asc', in_stock:true});
  await expect(page.getByRole('status').filter({hasText:'Showing'})).toHaveText('Showing 24 results on this page. More are on the next page.');
  // The next page starts after the last listing and its price
  await page.getByRole('link',{name:'Next page'}).click();
  await expect.poll(() => browse().pop()).toMatchObject({subcategory:'phones', sort:'asc', in_stock:true, after_id:'LIVEP23', after_value:125});
  expect(errors).toEqual([]);
});

test('before the browse function is on the server, department pages filter one page at a time and say so', async ({page}) => {
  await setup(page);
  await page.route('**/rest/v1/rpc/catalogue_browse', route => route.fulfill({status:404, contentType:'application/json', body:JSON.stringify({message:'Could not find the function'})}));
  let pageRows = [
    {...product, id:'LIVE1', title:'Phone case', subcategory_id:'phones', price_zmw:100, stock_qty:3},
    {...product, id:'LIVE2', title:'Earbuds', subcategory_id:'headphones', price_zmw:250, stock_qty:3},
    {...product, id:'LIVE3', title:'Phone charger', subcategory_id:'phones', price_zmw:60, stock_qty:0}
  ];
  await page.route('**/rest/v1/rpc/catalogue_page', route => route.fulfill({json: pageRows}));
  await page.goto('/index.html?demo=0#/dept/tech?sub=phones&sort=asc');
  await expect(page.locator('.pcard')).toHaveCount(2);
  await expect(page.locator('.pcard .ptitle').first()).toHaveText('Phone charger');
  await page.goto('/index.html?demo=0#/dept/tech?sub=phones&stock=1');
  await expect(page.locator('.pcard')).toHaveCount(1);
  await expect(page.locator('.pcard .ptitle')).toHaveText('Phone case');
  pageRows = Array.from({length: 25}, (_, i) => ({...product, id:'LIVEP' + i, title:'Item ' + i, subcategory_id: i ? 'headphones' : 'phones'}));
  await page.goto('/index.html?demo=0#/dept/tech?sub=phones&sort=asc');
  await expect(page.getByRole('status').filter({hasText:'Showing'})).toHaveText('Showing 1 result on this page, sorted and filtered within this page. More are on the next page.');
  pageRows = Array.from({length: 25}, (_, i) => ({...product, id:'LIVEQ' + i, title:'Item ' + i, subcategory_id:'headphones'}));
  await page.goto('/index.html?demo=0#/dept/tech?sub=phones');
  await expect(page.getByText('None of the listings on this page match. Try the next page.')).toBeVisible();
});

test('orders page through, show product names, and a cart drops listings that are gone', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  const order = i => ({id:100 + i,ref:'ZS-PAGE' + String(i).padStart(4, '0'),status:'placed',created_at:'2026-11-01T00:00:00Z',total_zmw:100,delivery_zmw:null,paid_zmw:0,payment_status:'unpaid',fulfilment:'delivery',
    order_items:[{id:1,product_id:'LIVE1',quantity:1,unit_price_zmw:100,products:{title:'Approved studio lamp'},order_item_addons:[]}]});
  await page.route('**/rest/v1/orders?**', route => {
    const q = new URL(route.request().url()).searchParams;
    const offset = Number(q.get('offset') || 0), limit = Number(q.get('limit'));
    route.fulfill({json: Array.from({length: Math.min(limit, 30 - offset)}, (_, i) => order(offset + i))});
  });
  await page.goto('/index.html?demo=0#/orders');
  await expect(page.locator('.order-row')).toHaveCount(24);
  await page.getByRole('link',{name:'Next page'}).click();
  await expect(page.locator('.order-row')).toHaveCount(6);
  await expect(page.getByRole('link',{name:'Next page'})).toHaveCount(0);
  await page.getByRole('link',{name:'ZS-PAGE0024'}).click();
  await expect(page.getByRole('link',{name:'Approved studio lamp'})).toHaveAttribute('href','#/product/LIVE1');
  // A listing that's gone is taken out of the cart, with a message
  await page.unroute('**/rest/v1/orders?**');
  await page.route('**/rest/v1/rpc/catalogue_page', route => { const b = route.request().postDataJSON(); route.fulfill({json: b.product_id === 'GONE1' ? [] : [product]}); });
  await page.evaluate(() => { window.ZS.setCart([{id:'LIVE1',qty:1},{id:'GONE1',qty:2}]); });
  await page.goto('/index.html?demo=0#/cart');
  await expect(page.getByText('Removed 1 unavailable item from your cart.')).toBeVisible();
  expect(await page.evaluate(() => window.ZS.cart().map(l => l.id))).toEqual(['LIVE1']);
  await expect(page.getByRole('button',{name:'Review server total',exact:true})).toBeVisible();
  expect(errors).toEqual([]);
});

test('a signed-in buyer downloads a copy of their data and deletes their account', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  const box = page.locator('#your-data');
  await expect(box.getByRole('heading',{name:'Your data'})).toBeVisible();
  const download = page.waitForEvent('download');
  await box.getByRole('button',{name:'Download my data'}).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^zed-supply-my-data-\d{4}-\d{2}-\d{2}\.json$/);
  expect(JSON.parse(require('fs').readFileSync(await file.path(),'utf8')).account.email).toBe('buyer@example.test');
  // Nothing is deleted until DELETE is typed
  await box.getByLabel('To delete your account, type DELETE').fill('delete');
  await box.getByRole('button',{name:'Delete my account'}).click();
  expect(calls.some(c => c.path === '/rest/v1/rpc/delete_my_account')).toBe(false);
  await box.getByLabel('To delete your account, type DELETE').fill('DELETE');
  await box.getByRole('button',{name:'Delete my account'}).click();
  await expect(page.getByRole('heading',{name:'Sign in with a one-time code'})).toBeVisible();
  expect(calls.find(c => c.path === '/rest/v1/rpc/delete_my_account').body).toEqual({confirm:'DELETE'});
  expect(calls.some(c => c.path === '/auth/v1/logout')).toBe(true);
  expect(errors).toEqual([]);
});

test('a delivery photo loses where it was taken before it is uploaded', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  await page.goto('/index.html?demo=0#/fulfilment');
  // A real JPEG with an EXIF block carrying a marker where a phone would put GPS coordinates
  const jpeg = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; c.getContext('2d').fillRect(0, 0, 20, 30); return c.toDataURL('image/jpeg').split(',')[1]; }), 'base64');
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), Buffer.from('GPS-15.4167S-28.2833E')]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 255]), payload]);
  await page.getByLabel('Order reference').fill('ZS-LIVE0001');
  await page.getByLabel('Event').selectOption('delivered');
  await page.getByLabel('Private receipt evidence (for delivery or collection without the code)').setInputFiles({name:'IMG_0001.jpg',mimeType:'image/jpeg',buffer:Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)])});
  await page.getByRole('button',{name:'Save event'}).click();
  await expect(page.locator('#shipment-form [role="status"]')).toHaveText('Shipment event saved.');
  const upload = calls.find(c => c.path.startsWith('/storage/v1/object/delivery-proofs/'));
  expect(upload.path).toMatch(/\.jpeg$/);
  expect(upload.body.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  expect(upload.body.includes('GPS-15.4167S')).toBe(false);
  expect(upload.body.includes('Exif')).toBe(false);
  expect(errors).toEqual([]);
});

test('an unreadable delivery photo is never uploaded', async ({page}) => {
  const calls = await setup(page); await signIn(page);
  await page.goto('/index.html?demo=0#/fulfilment');
  await page.getByLabel('Order reference').fill('ZS-LIVE0001');
  await page.getByLabel('Event').selectOption('delivered');
  await page.getByLabel('Private receipt evidence (for delivery or collection without the code)').setInputFiles({
    name: 'unreadable.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('unreadable photo')
  });
  await page.getByRole('button',{name:'Save event'}).click();
  await expect(page.locator('#shipment-form [role="status"]')).toContainText('could not be processed to remove location data');
  expect(calls.some(c => c.path.startsWith('/storage/v1/object/delivery-proofs/'))).toBe(false);
  expect(calls.some(c => c.path === '/rest/v1/rpc/record_shipment')).toBe(false);
});

test('the order page says first whether cancelling is instant, and cancels with the reason given', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  await page.goto('/index.html?demo=0#/order/ZS-LIVE0001');
  const box = page.locator('#order-cancel');
  await expect(box.getByText('You can cancel now, free of charge.', {exact:false})).toBeVisible();
  await box.getByLabel('Reason (optional)').fill('Ordered twice');
  await box.getByRole('button',{name:'Cancel order now'}).click();
  // The server's message is shown as text, never as markup
  await expect(page.locator('#toast')).toHaveText('Your order is cancelled. <b>Refund</b> due');
  await expect(page.locator('#toast b')).toHaveCount(0);
  expect(calls.find(c => c.path === '/rest/v1/rpc/cancel_my_order').body).toEqual({order_ref:'ZS-LIVE0001',reason:'Ordered twice'});
  // A parcel already on its way can't be cancelled: no button, just the reason
  await page.route('**/rest/v1/rpc/cancel_options', route => route.fulfill({json:{state:'too_late',message:'This order is on its way, so it can\'t be cancelled now. Once it arrives you can ask for a return.'}}));
  await page.reload();
  await expect(box.getByText('on its way, so it can\'t be cancelled', {exact:false})).toBeVisible();
  await expect(box.getByRole('button')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a buyer shares a tracking link that shows progress only, and can stop sharing', async ({page, browser}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  await page.route(/\/rest\/v1\/orders\?/, route => route.fulfill({json:[{id:41,ref:'ZS-LIVE0001',status:'dispatched',created_at:'2026-11-01T00:00:00Z',total_zmw:100,delivery_zmw:45,paid_zmw:145,payment_status:'paid',fulfilment:'delivery',order_items:[{id:81,product_id:'LIVE1',quantity:1,unit_price_zmw:100,order_item_addons:[]}]}]}));
  await page.goto('/index.html?demo=0#/order/ZS-LIVE0001');
  const box = page.locator('#order-share');
  await box.getByRole('button',{name:'Get a tracking link'}).click();
  const link = box.getByLabel('Tracking link');
  await expect(link).toHaveValue(new RegExp('#/track/' + TRACK_TOKEN + '$'));
  await expect(box.getByRole('link',{name:/Send on WhatsApp/})).toHaveAttribute('href', new RegExp('^https://wa\\.me/\\?text=.*' + TRACK_TOKEN));
  const sharedUrl = await link.inputValue();
  await box.getByRole('button',{name:'Stop sharing'}).click();
  await expect(box.getByRole('status')).toHaveText('Sharing stopped. The old link no longer works.');
  expect(calls.filter(c => c.path === '/rest/v1/rpc/order_tracking_link').map(c => c.body)).toEqual([{order_ref:'ZS-LIVE0001'},{order_ref:'ZS-LIVE0001',share:false}]);
  const guest = await browser.newPage({serviceWorkers:'block'});
  try {
    const guestCalls = await setup(guest);
    await guest.goto(sharedUrl);
    await expect(guest.getByRole('heading',{name:'Order ZS-LIVE0001'})).toBeVisible();
    await expect(guest.getByText('Live store')).toBeVisible();
    await expect(guest.locator('.track-events__what').first()).toHaveText('On the way');
    const tracked = guestCalls.find(c => c.path === '/rest/v1/rpc/track_parcel');
    expect(tracked.body).toEqual({token:TRACK_TOKEN});
    expect(tracked.headers.authorization).toBeUndefined();
    await guest.goto(new URL('/index.html?demo=0#/track/ffffffffffffffffffffffffffffffff', page.url()).href);
    await expect(guest.getByText('This tracking link has expired or was switched off.')).toBeVisible();
  } finally {
    await guest.close();
  }
  expect(errors).toEqual([]);
});

test('a store opens the buyer\'s contact only for confirmed orders, from its order list', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  await page.goto('/index.html?demo=0#/fulfilment');
  const list = page.locator('#store-orders');
  await expect(list.locator('[data-store-order="ZS-LIVE0001"]')).toContainText('Live product × 1');
  await expect(list.locator('[data-store-order="ZS-LIVE0002"]')).toContainText('Contact opens once confirmed');
  await expect(list.getByText('+260970000001')).toHaveCount(0);
  await list.getByRole('button',{name:'Show buyer contact for ZS-LIVE0001'}).click();
  await expect(list.getByRole('link',{name:'+260970000001'})).toHaveAttribute('href','tel:+260970000001');
  await expect(list.getByText('Kabulonga, Lusaka')).toBeVisible();
  await expect(page.getByLabel('Order reference')).toHaveValue('ZS-LIVE0001');
  expect(calls.find(c => c.path === '/rest/v1/rpc/seller_order_contact').body).toEqual({order_ref:'ZS-LIVE0001',store_id:'live-store'});
  expect(errors).toEqual([]);
});

test('a seller sets price limits, schedules a price, and sees a cheaper listing without any automatic change', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  await page.goto('/index.html?demo=0#/pricing');
  await expect(page.getByRole('heading',{level:1,name:'Price rules'})).toBeVisible();
  await expect(page.getByText('We never change your prices for you.')).toBeVisible();
  const item = page.locator('details.pr-item').first();
  await expect(item).toHaveAttribute('open','');
  await expect(item.getByRole('link',{name:'See their listing'})).toHaveAttribute('href','#/product/RIVAL1');
  await item.getByLabel('Lowest price (K)').fill('80');
  await item.getByLabel('Highest price (K)').fill('150');
  await item.getByLabel('Tell me when another seller lists it for less').uncheck();
  await item.getByRole('button',{name:'Save limits'}).click();
  await expect(item.getByText('Limits saved.')).toBeVisible();
  expect(calls.find(c => c.path === '/rest/v1/rpc/seller_set_price_rule').body).toEqual({pid:'LIVE1',lowest:80,highest:150,alert_cheaper:false});
  await item.getByLabel('Scheduled price (K)').fill('85');
  await item.getByLabel('From').fill('2027-01-05');
  await item.getByRole('button',{name:'Schedule price'}).click();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/seller_schedule_price').length).toBe(1);
  expect(calls.find(c => c.path === '/rest/v1/rpc/seller_schedule_price').body).toEqual({pid:'LIVE1',new_price:85,starts:'2027-01-05',ends:null});
  await page.locator('details.pr-item').first().getByRole('button',{name:'Cancel this scheduled price'}).click();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/seller_cancel_price_schedule').length).toBe(1);
  expect(calls.find(c => c.path === '/rest/v1/rpc/seller_cancel_price_schedule').body).toEqual({schedule_id:41});
  await page.locator('details.pr-item').first().getByRole('button',{name:'Dismiss'}).click();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/seller_dismiss_price_alert').length).toBe(1);
  expect(calls.find(c => c.path === '/rest/v1/rpc/seller_dismiss_price_alert').body).toEqual({alert_id:5});
  expect(calls.some(c => /rest\/v1\/products/.test(c.path) && c.body)).toBe(false);
  expect(errors).toEqual([]);
});

test('a store owner sees store insights, changes the period, and server text stays text', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = await setup(page); await signIn(page);
  await page.goto('/index.html?demo=0#/seller');
  await page.getByRole('link',{name:'Store insights'}).click();
  await expect(page.getByRole('heading',{level:1,name:'Store insights'})).toBeVisible();
  const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Lusaka'}));
  const ago = n => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0,10); };
  expect(calls.find(c => c.path === '/rest/v1/rpc/seller_insights').body).toEqual({sid:'live-store',p_from:ago(29),p_to:today});
  const net = page.locator('.si-kpi').filter({hasText:'Net sales'});
  await expect(net.locator('.si-kpi__value')).toHaveText('K100');
  await expect(net).toContainText('Same as the previous 30 days');
  const sales = page.locator('.si-kpi').filter({hasText:/^Sales/});
  await expect(sales).toContainText('▲ 150% on the previous 30 days (K100)');
  await expect(page.locator('.si-kpi').filter({hasText:'Refunds'}).locator('.si-delta')).toHaveClass(/is-bad/);
  await expect(page.locator('.si-kpi').filter({hasText:'Cancelled orders'})).toContainText('▲ 33.3 points');
  await expect(page.getByRole('heading',{name:'Payouts'})).toBeVisible();
  await expect(page.getByText('Held until delivery is confirmed')).toBeVisible();
  await expect(page.locator('#si-root').getByRole('link',{name:'Lamp shade'})).toHaveAttribute('href','#/product/LIVE3');
  await expect(page.locator('.si-list').getByRole('link',{name:'Studio lamp <img src=x data-xss=1>'})).toBeVisible();
  expect(await page.locator('[data-xss]').count()).toBe(0);
  // Charts: the legend hides a line, and a focused point shows its figures
  const legend = page.locator('#si-trend .ax-legend__item').first();
  await legend.click();
  await expect(legend).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('#si-trend svg .ax-series').first()).toHaveClass(/is-off/);
  await page.locator('#si-trend .ax-hit').first().focus();
  await expect(page.locator('.si-tip')).toBeVisible();
  await expect(page.locator('.si-tip')).toContainText('Sales K200');
  expect(await accessibilityViolations(page)).toEqual([]);
  // Another period
  await page.getByLabel('Period').selectOption('7');
  await page.getByRole('button',{name:'Show'}).click();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/seller_insights').length).toBe(2);
  expect(calls.filter(c => c.path === '/rest/v1/rpc/seller_insights')[1].body).toEqual({sid:'live-store',p_from:ago(6),p_to:today});
  await expect(page.locator('.si-kpi').filter({hasText:'Net sales'})).toContainText('the previous 7 days');
  // Chosen dates are checked before asking the server
  await page.getByLabel('Period').selectOption('custom');
  await page.getByLabel('From',{exact:true}).fill(ago(1));
  await page.getByLabel('To',{exact:true}).fill(ago(3));
  await page.getByRole('button',{name:'Show'}).click();
  await expect(page.getByText('Choose a start date on or before the end date.')).toBeVisible();
  await page.getByLabel('From',{exact:true}).fill(ago(10));
  await page.getByRole('button',{name:'Show'}).click();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/seller_insights').length).toBe(3);
  expect(calls.filter(c => c.path === '/rest/v1/rpc/seller_insights')[2].body).toEqual({sid:'live-store',p_from:ago(10),p_to:ago(3)});
  await expect(page.getByLabel('Period')).toHaveValue('custom');
  expect(errors).toEqual([]);
});

test('store insights are refused to a store role without sales', async ({page}) => {
  const calls = await setup(page, { memberRole: 'listings' }); await signIn(page);
  await page.goto('/index.html?demo=0#/insights');
  await expect(page.getByText('Store insights need a store role that includes sales')).toBeVisible();
  expect(calls.some(c => c.path === '/rest/v1/rpc/seller_insights')).toBe(false);
});

test('without seller accounts, store insights explain when they open', async ({page}) => {
  await page.goto('/index.html#/insights');
  await expect(page.getByRole('heading',{level:1,name:'Store insights'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Opens with seller accounts'})).toBeVisible();
});

test('store insights show views, baskets and the funnel, and still load without them', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await setup(page); await signIn(page);
  await page.goto('/index.html?demo=0#/insights');
  const traffic = page.locator('#si-traffic');
  await expect(traffic.getByRole('heading',{name:'Views and baskets'})).toBeVisible();
  await expect(traffic).toContainText('Counting began on 1 Dec');
  await expect(traffic.locator('.si-kpi').filter({hasText:/^Views/}).first()).toContainText('▲ 100% on the previous 30 days (200)');
  await expect(traffic.locator('.si-kpi').filter({hasText:'became a basket'})).toContainText('▼ 5 points');
  await expect(traffic.locator('.si-kpi').filter({hasText:'became a basket'}).locator('.si-delta')).toHaveClass(/is-bad/);
  await expect(traffic.locator('.ax-funnel li')).toHaveCount(3);
  await expect(traffic.locator('.ax-funnel li').nth(1)).toContainText('Added to basket 40');
  await expect(traffic.locator('table').getByRole('link',{name:'Studio lamp <b data-xss=1>'})).toBeVisible();
  expect(await page.locator('[data-xss]').count()).toBe(0);
  expect(await accessibilityViolations(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('store insights still show sales when views and baskets fail to load', async ({page}) => {
  await setup(page, { trafficFails: true }); await signIn(page);
  await page.goto('/index.html?demo=0#/insights');
  await expect(page.locator('.si-kpi').filter({hasText:'Net sales'})).toBeVisible();
  await expect(page.locator('#si-traffic')).toHaveCount(0);
});

test('opening a product and adding it to the basket each count once, with no personal details', async ({page}) => {
  const calls = await setup(page);
  await page.goto('/index.html?demo=0#/product/LIVE1');
  await expect(page.getByRole('heading',{level:1,name:'Approved studio lamp'})).toBeVisible();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/count_product_event').length).toBe(1);
  expect(calls.find(c => c.path === '/rest/v1/rpc/count_product_event').body).toEqual({p_product:'LIVE1',p_kind:'view'});
  await page.getByRole('button',{name:/^Add to cart/}).first().click();
  await page.getByRole('button',{name:/^Add to cart/}).first().click();
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/count_product_event').length).toBe(2);
  expect(calls.filter(c => c.path === '/rest/v1/rpc/count_product_event')[1].body).toEqual({p_product:'LIVE1',p_kind:'basket'});
  // Going back to the same product in this visit doesn't count again
  await page.goto('/index.html?demo=0#/cart'); await page.goto('/index.html?demo=0#/product/LIVE1');
  await expect(page.getByRole('heading',{level:1,name:'Approved studio lamp'})).toBeVisible();
  await page.waitForTimeout(300);
  expect(calls.filter(c => c.path === '/rest/v1/rpc/count_product_event').length).toBe(2);
  expect(calls.filter(c => c.path === '/rest/v1/rpc/count_product_event').every(c => !c.headers.authorization)).toBe(true);
  // Keep the tab open into the next Lusaka day.
  await page.clock.setFixedTime(new Date(await page.evaluate(() => Date.now()) + 86400000));
  await page.goto('/index.html?demo=0#/cart');
  await expect(page.getByRole('heading',{level:1,name:/Cart/i})).toBeVisible();
  await page.goto('/index.html?demo=0#/product/LIVE1');
  await expect.poll(() => calls.filter(c => c.path === '/rest/v1/rpc/count_product_event').length).toBe(3);
});

test('the sample shop never counts views', async ({page}) => {
  const counts = [];
  page.on('request', r => { if (r.url().includes('count_product_event')) counts.push(r.url()); });
  await page.goto('/index.html?demo=1#/product/L041');
  await expect(page.getByRole('heading',{level:1,name:'Wooden shape learning puzzle'})).toBeVisible();
  await page.goto('/index.html?demo=1#/cart'); await page.goto('/index.html?demo=1#/product/L041');
  await page.waitForTimeout(500);
  expect(counts).toEqual([]);
});

test('the wishlist loads saved database listings after a reload and names the ones that are gone', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await setup(page);
  await page.route('**/rest/v1/rpc/catalogue_page', route => { const b = route.request().postDataJSON(); route.fulfill({json: b.product_id === 'GONE1' ? [] : [product]}); });
  await page.addInitScript(() => localStorage.setItem('zs-wish', JSON.stringify(['LIVE1', 'GONE1'])));
  // Straight to the wishlist, as after a reload or the header link from another page
  await page.goto('/index.html?demo=0#/wishlist');
  await expect(page.getByRole('heading', {name: 'Your wishlist'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Approved studio lamp'}).first()).toBeVisible();
  await expect(page.getByText('1 saved item is no longer available.')).toBeVisible();
  await page.getByRole('button', {name: 'Remove it'}).click();
  await expect(page.getByText('1 saved item is no longer available.')).toHaveCount(0);
  expect(await page.evaluate(() => window.ZS.wish())).toEqual(['LIVE1']);
  await expect(page.getByRole('link', {name: 'Approved studio lamp'}).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('returning to a loading wishlist checks again and ignores the old result', async ({page}) => {
  await setup(page);
  await page.addInitScript(() => localStorage.setItem('zs-wish', JSON.stringify(['LIVE1'])));
  let release, calls = 0;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/rest/v1/rpc/catalogue_page', async route => {
    const first = ++calls === 1;
    if (first) await pending;
    await route.fulfill({json:first ? [] : [product]});
  });
  await page.goto('/index.html?demo=0#/wishlist');
  await expect.poll(() => calls).toBe(1);
  await page.goto('/index.html?demo=0#/account');
  await expect(page.locator('#wish-loading')).toHaveCount(0);
  await page.goto('/index.html?demo=0#/wishlist');
  try {
    await expect(page.getByRole('link', {name:'Approved studio lamp'}).first()).toBeVisible();
  } finally { release(); }
  await expect(page.getByText(/saved item is no longer available/)).toHaveCount(0);
  expect(calls).toBe(2);
});

test('a failed wishlist check offers a safe retry and rechecks missing items next visit', async ({page}) => {
  await setup(page);
  await page.addInitScript(() => localStorage.setItem('zs-wish', JSON.stringify(['LIVE1'])));
  let calls = 0;
  await page.route('**/rest/v1/rpc/catalogue_page', route => {
    if (++calls === 1) return route.fulfill({status:400,json:{message:'Catalogue unavailable'}});
    return route.fulfill({json:calls === 2 ? [] : [product]});
  });
  await page.goto('/index.html?demo=0#/wishlist');
  await expect(page.getByRole('button',{name:'Remove it'})).toHaveCount(0);
  await page.locator('#wish-retry').click();
  await expect(page.getByRole('button',{name:'Remove it'})).toBeVisible();
  await expect(page.getByText(/Tap the comet on any product/)).toHaveCount(0);
  await page.goto('/index.html?demo=0#/account');
  await expect(page.getByRole('button',{name:'Remove it'})).toHaveCount(0);
  await page.goto('/index.html?demo=0#/wishlist');
  await expect(page.getByRole('link',{name:'Approved studio lamp'}).first()).toBeVisible();
  expect(await page.evaluate(() => window.ZS.wish())).toEqual(['LIVE1']);
});

test('the compare list keeps saved database listings after a reload and names the ones that are gone', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await setup(page);
  const second = {...product, id:'LIVE2', title:'Approved desk fan', price_zmw:80};
  await page.route('**/rest/v1/rpc/catalogue_page', route => { const b = route.request().postDataJSON(); route.fulfill({json: b.product_id === 'LIVE1' ? [product] : b.product_id === 'LIVE2' ? [second] : []}); });
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('zs-compare', JSON.stringify(['LIVE1', 'LIVE2', 'GONE1'])); } });
  await page.goto('/index.html?demo=0#/compare');
  await expect(page.getByRole('heading', {name: 'Compare products'})).toBeVisible();
  await expect(page.locator('.cmp').getByRole('link', {name: 'Approved studio lamp'})).toBeVisible();
  await expect(page.locator('.cmp').getByRole('link', {name: 'Approved desk fan'})).toBeVisible();
  await expect(page.getByText('1 product in your compare list is no longer available.')).toBeVisible();
  await page.locator('#cmp-gone').click();
  await expect(page.getByText(/no longer available/)).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('zs-compare')))).toEqual(['LIVE1', 'LIVE2']);
  // Adding from a product page after a reload keeps the products this page hasn't loaded yet
  await page.evaluate(() => localStorage.setItem('zs-compare', JSON.stringify(['LIVE2'])));
  await page.goto('/index.html?demo=0#/product/LIVE1');
  await page.locator('#pdp-compare').click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('zs-compare')))).toEqual(['LIVE2', 'LIVE1']);
  expect(errors).toEqual([]);
});
