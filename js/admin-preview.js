/* Zed Supply — local admin preview (npm run preview:admin).
   Opens the admin panel on this computer without a database or a staff account, so changes can
   be seen before they go to staging. It does nothing unless BOTH are true:
   - the page is served from this computer (localhost or 127.0.0.1), never the published sites;
   - the address has ?preview=1 (remembered for this tab; ?preview=0 turns it off).
   Then it stands in for Supabase inside the page: sign-in is skipped, and the admin's requests are
   answered with sample data. The analytics figures are the server's real output for the fictional
   activity in db/staging-activity.sql over the last 7, 30 and 90 days (npm run preview:data writes
   tests/browser/admin-preview-analytics.json, served as admin/preview-data.js); the nearest range is
   shown, with its dates moved up to today. Nothing is sent anywhere and nothing
   is saved; a banner says so. ?role=finance (or operations, support, catalogue) previews that role. */
(function () {
  'use strict';
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  if (!local) return;
  var q = new URLSearchParams(location.search);
  try {
    if (q.get('preview') === '0') { sessionStorage.removeItem('zs-admin-preview'); }
    else if (q.get('preview') === '1') sessionStorage.setItem('zs-admin-preview', q.get('role') || 'owner');
  } catch (e) { /* private browsing: preview only while ?preview=1 stays in the address */ }
  var role; try { role = sessionStorage.getItem('zs-admin-preview'); } catch (e) { role = q.get('preview') === '1' ? (q.get('role') || 'owner') : null; }
  if (!role) return;
  if (['owner', 'operations', 'support', 'catalogue', 'finance'].indexOf(role) === -1) role = 'owner';

  var BASE = 'https://admin-preview.supabase.co';
  var settings = (window.ZS_CATALOGUE = window.ZS_CATALOGUE || {}).settings = window.ZS_CATALOGUE.settings || {};
  settings.api = { enabled: true, url: BASE, key: 'local-preview' };
  // A signed-in staff session that has passed the authenticator step (aal2), valid for a day
  var claims = btoa(JSON.stringify({ sub: 'preview-staff', aal: 'aal2' })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  // Keep sample credentials in this page only. The shop shares this tab's sessionStorage.
  var sampleSession = JSON.stringify({ access_token: 'preview.' + claims + '.local', refresh_token: 'preview', expires_at: Math.floor(Date.now() / 1000) + 86400 });
  window.ZSAdminPreviewStorage = {
    getItem: function (key) { return key === 'zs-auth-session' ? sampleSession : null; },
    setItem: function (key, value) { if (key === 'zs-auth-session') sampleSession = String(value); },
    removeItem: function (key) { if (key === 'zs-auth-session') sampleSession = null; }
  };

  // ---------- Sample data (fictional; nothing here is a real person or order) ----------
  var day = function (n) { return new Date(Date.now() - n * 864e5).toISOString(); };
  var fixture = null, loading = null;
  function analytics() {
    if (fixture) return Promise.resolve(fixture);
    if (loading) return loading;
    // Served by the local server only (tests/static-server.cjs), as a script: the admin page's
    // security policy runs only its own scripts and connects only to Supabase
    loading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'preview-data.js';
      s.onload = function () { if (window.ZSAdminPreviewData) { fixture = window.ZSAdminPreviewData; resolve(fixture); } else reject(new Error('missing')); };
      s.onerror = function () { reject(new Error('missing')); };
      document.head.appendChild(s);
    });
    loading.catch(function () { loading = null; });
    return loading;
  }
  // Moves every date in the stored figures forward by the days since they were made, so the
  // charts end today
  function shiftDates(value, generated) {
    var today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lusaka' }).format(new Date());
    var offset = generated ? Math.round((Date.parse(today) - Date.parse(generated)) / 864e5) : 0;
    if (!offset) return value;
    return JSON.parse(JSON.stringify(value), function (key, v) {
      if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(v)) return v;
      var moved = new Date(Date.parse(v.slice(0, 10)) + offset * 864e5).toISOString().slice(0, 10);
      return moved + v.slice(10);
    });
  }
  var AREA_ROLES = { overview: ['operations', 'finance'], sales: ['operations', 'finance'], finance: ['finance'], products: ['operations', 'catalogue', 'finance'],
    orders: ['operations'], customers: ['operations', 'finance'], support: ['operations', 'support'], marketing: ['catalogue', 'finance'], geography: ['operations', 'finance'],
    traffic: ['operations', 'catalogue', 'finance'], system: ['operations'], security: [], data_quality: ['operations', 'catalogue'] };
  var nextViewId = 1, views = [], targets = [{ metric: 'sales', month: new Date().toISOString().slice(0, 8) + '01', target: 5000 }];
  var order = { id: 41, ref: 'ZS-PREVIEW1', status: 'placed', created_at: day(0.2), contact_name: 'Sample Buyer', recipient_phone: '+260970000001', buyer_town: 'Lusaka',
    deliver_to: 'Sample address, Lusaka', fulfilment: 'delivery', total_zmw: 300, delivery_zmw: null, paid_zmw: 0, payment_status: 'unpaid', heavy_delivery: true,
    order_items: [{ id: 1, quantity: 2, unit_price_zmw: 150, product_id: 'SA1', products: { title: 'Sample cement bag', seller_id: 'sample-store' } }],
    order_cancellations: [], payments: [], payment_attempts: [], order_parcels: [{ seller_id: 'sample-store', speed: 'truck', fee_zmw: null }], shipment_events: [] };
  function salesReport(days) {
    var series = [];
    for (var i = 0; i < days; i++) series.push({ day: day(days - 1 - i).slice(0, 10), orders: i % 3, sales: i % 3 ? 100 * i : 0 });
    var total = series.reduce(function (a, d) { return a + d.sales; }, 0), orders = series.reduce(function (a, d) { return a + d.orders; }, 0);
    return { days: days, from: series[0].day, to: series[series.length - 1].day, series: series, totals: { orders: orders, sales: total, discounts: 150, delivery: 400 }, previous: { orders: orders * 2, sales: total / 2 }, cancelled: 1,
      products: [{ id: 'SA1', title: 'Sample cement bag', units: 12, sales: 1800 }, { id: 'SA2', title: 'Sample solar lamp', units: 3, sales: 600 }],
      departments: [{ id: 'hardware', name: 'Hardware', sales: 1800 }], payments: [{ method: 'mobile_money', orders: 5, sales: 2000 }, { method: 'cod', orders: 1, sales: 400 }] };
  }
  var READS = {
    staff_me: function () { return { staff: true, mfa_required: true, aal: 'aal2', ready: true, roles: [role], name: 'Preview staff' }; },
    staff_dashboard: function () { return { orders_today: 4, sales_today: 1840, to_confirm: 2, fee_to_quote: 1, to_dispatch: 3, in_transit: 1, payments_to_check: 1, cancellations: 0, returns: 0, complaints: 1, seller_applications: 1, rider_applications: 0, listings_to_review: 1, messages_failed: 1, messages_waiting: 0, staff_actions_today: 5 }; },
    staff_notifications: function () { return [{ id: 7, channel: 'whatsapp', to: '+260970000001', template: 'handover_code', status: 'failed', attempts: 5, last_error: 'Provider HTTP 400 (sample)', created_at: day(0.2), order_ref: 'ZS-PREVIEW1', payload: { ref: 'ZS-PREVIEW1' } }]; },
    staff_audit: function () { return [{ id: 3, action: 'set_delivery_fee', target: 'ZS-PREVIEW1', detail: { fee: 350 }, at: day(0.1), by: 'Preview staff' }]; },
    delivery_settings: function () { return { rates: [{ id: 1, courier: null, zone: 'town', speed: 'standard', fee: 45, kg: 5, perKg: 5, days: [1, 2], active: true }], freeDelivery: { min: null, zones: [] }, defaultKg: 1, origin: null, sameDay: { cutoff: 11, towns: [] }, closedDays: [0] }; },
    staff_sellers_for_listings: function () { return [{ id: 'sample-store', name: 'Sample Store', city: 'Lusaka', verified: true, vat_registered: false, tpin: null }]; },
    staff_list: function () { return [{ id: 9, name: 'Preview staff', email: 'owner@preview.invalid', you: true, roles: [role], last_action: day(0.1) }, { id: 12, name: 'Sample colleague', email: 'ops@preview.invalid', you: false, roles: ['operations'], last_action: null }]; },
    staff_shop_settings: function () { return { vat_registered: false, vat_registration_verified: false, vat_rate: 16, vat_included: true, commission_pct: 0, payout_hold_days: 3, cod_max_zmw: 1500, cod_min_delivered: 1, layby_enabled: false, layby_deposit_pct: 20, layby_weeks: 8, support_reply_hours: null, staff_mfa_required: true, site_url: location.origin + '/', ai_enabled: true, ai_daily_per_person: 20, ai_daily_for_shop: 300, late_credit_pct: 7, order_cutoff_hour: 14 }; },
    staff_listing_reports: function () { return [{ id: 5, product_id: 'SA1', title: 'Sample handbag', image: '', listing_status: 'active', seller_id: 'sample-store', seller: 'Sample Store', reason: 'counterfeit', details: 'Sample report', status: 'open', created_at: day(1), reports_on_listing: 2 }]; },
    staff_ai_usage: function () { return { requests: 12, done: 11, people: 3, input_tokens: 18400, output_tokens: 4100 }; },
    staff_sales_report: function (b) { return salesReport(Math.min(366, Math.max(1, Number(b && b.p_days) || 30))); },
    staff_vouchers: function () { return [{ code: 'SAMPLE50', label: 'K50 off (sample)', percent: null, amount: 50, max_off: null, min_spend: 200, active: true, starts: null, ends: null, max_uses: 100, uses_per_buyer: 1, uses: 3, discount_given: 150, sales: 1200, last_used: day(1) }]; },
    staff_analytics_access: function () {
      return analytics().then(function (d) {
        if (role === 'owner') return d.access;
        return { owner: false, areas: Object.keys(AREA_ROLES).filter(function (a) { return AREA_ROLES[a].indexOf(role) !== -1; }) };
      });
    },
    staff_analytics: function (b) {
      return analytics().then(function (d) {
        var days = Math.round((Date.parse(b.p_to) - Date.parse(b.p_from)) / 864e5) + 1;
        var range = d.ranges ? d.ranges[days <= 14 ? '7' : days <= 60 ? '30' : '90'] : d.areas;
        var data = range && range[b.p_area] && shiftDates(range[b.p_area], d.generated);
        if (!data) throw { status: 400, message: 'Unknown analytics area' };
        return Object.assign({}, data, { from: b.p_from, to: b.p_to, filters: b.p_filters || {}, generated_at: new Date().toISOString(), sample: true });
      });
    },
    staff_analytics_views: function () { return views; },
    staff_analytics_targets: function () { return targets; }
  };
  var SAVES = {
    staff_save_analytics_view: function (b) {
      var view = views.find(function (v) { return v.name === b.p_name; });
      if (!view) {
        view = { id: nextViewId++, name: b.p_name };
        views.push(view);
      }
      view.config = b.p_config;
      return view.id;
    },
    staff_delete_analytics_view: function (b) { views = views.filter(function (v) { return v.id !== b.p_id; }); return null; },
    staff_set_analytics_target: function (b) { targets = targets.filter(function (t) { return !(t.metric === b.p_metric && t.month === b.p_month); }); if (b.p_target != null) targets.push({ metric: b.p_metric, month: b.p_month, target: b.p_target }); return null; }
  };

  // ---------- The stand-in ----------
  var nativeFetch = window.fetch.bind(window), noticeShown = 0;
  function reply(status, data) { return new Response(JSON.stringify(data), { status: status, headers: { 'content-type': 'application/json' } }); }
  function notSaved() {
    if (Date.now() - noticeShown < 1500) return;
    noticeShown = Date.now();
    setTimeout(function () { if (window.ZSAdmin && window.ZSAdmin.toast) window.ZSAdmin.toast('Preview: nothing is saved, and no message or payment is sent.', 'success'); }, 400);
  }
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : input.url;
    if (url.indexOf(BASE) !== 0) return nativeFetch(input, init);
    var path = url.slice(BASE.length).split('?')[0], method = (init && init.method) || 'GET', body = null;
    try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) { body = null; }
    return Promise.resolve().then(function () {
      if (path === '/auth/v1/user') return { id: 'preview-staff', email_confirmed_at: day(30), factors: [{ id: 'preview-factor', factor_type: 'totp', status: 'verified' }] };
      if (path === '/auth/v1/logout') { try { sessionStorage.removeItem('zs-admin-preview'); } catch (e) { /* ignore */ } return {}; }
      if (path.indexOf('/auth/') === 0) return {};
      if (path === '/rest/v1/users') return [{ id: 9, name: 'Preview staff', email: 'owner@preview.invalid', phone: null, is_staff: true }];
      var rpc = path.indexOf('/rest/v1/rpc/') === 0 ? path.slice(13) : null;
      if (rpc && READS[rpc]) return READS[rpc](body);
      if (rpc && SAVES[rpc]) { notSaved(); return SAVES[rpc](body); }
      if (rpc) { notSaved(); return null; }
      if (path === '/rest/v1/orders') return [order];
      if (path === '/rest/v1/seller_payouts') return [{ id: 31, seller_id: 'sample-store', amount_zmw: 270, commission_zmw: 30, status: 'due', release_after: day(1), paid_at: null, reference: null, created_at: day(5), sellers: { name: 'Sample Store' }, orders: { ref: 'ZS-PREVIEW1' } }];
      if (path === '/rest/v1/seller_applications') return [{ id: 'app-1', business: 'Sample Solar Traders', contact_name: 'Sample Applicant', phone: '+260977000000', email: 'applicant@preview.invalid', town: 'Kafue', pacra: null, categories: ['Solar, Power & Energy'], about: 'Sample application', status: 'new', staff_note: null, seller_id: null, created_at: day(2) }];
      if (method !== 'GET') { notSaved(); return null; }
      return [];
    }).then(function (data) { return reply(200, data); }, function (err) { return reply((err && err.status) || 500, { message: (err && err.message) || 'Preview could not answer this request' }); });
  };

  // A banner on every page of the preview, with a way out
  document.addEventListener('DOMContentLoaded', function () {
    var bar = document.createElement('div');
    bar.className = 'admin-preview-bar';
    bar.setAttribute('role', 'note');
    bar.innerHTML = '<strong>Local preview</strong> <span>Sample data as ' + role.charAt(0).toUpperCase() + role.slice(1) + '. Nothing is saved or sent.</span> ' +
      '<a href="?preview=0">Leave preview</a>';
    document.body.insertBefore(bar, document.body.firstChild);
    fetchCheck();
  });
  function fetchCheck() {
    analytics().catch(function () {
      var bar = document.querySelector('.admin-preview-bar span');
      if (bar) bar.textContent = 'Analytics sample figures were not found. Start the preview with npm run preview:admin.';
    });
  }
})();
