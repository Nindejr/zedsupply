/* Zed Supply — admin analytics (#/analytics): statistics worked out on the server from the shop's
   own records (public.staff_analytics, migration 045), drawn with js/admin-charts.js.

   - Areas: each one is a tab, shown only when the staff member's roles allow it. The owner
     decides which roles see which area (Dashboard settings), and the server checks every request.
   - One filter bar drives every chart: reporting period, comparison, province, department,
     payment, fulfilment, time zone and display currency. Filters live in the address, so a view
     can be bookmarked or shared with a colleague who has the same access.
   - Nothing is invented. Where the database has no source (visits, devices, costs, server load),
     the tab says which source to connect. Forecasts and targets are labelled as such.
   KPI definitions are in KPI below and in ANALYTICS.md. */
(function () {
  'use strict';
  var A = window.ZSAdmin = window.ZSAdmin || { sections: [] };
  var C = window.ZSCharts, S = window.ZSStats, F = window.ZSFormat;
  if (!C || !S || !F) return;
  function e(t) { return F.esc(t); }

  var AREAS = [
    ['overview', 'Executive overview'], ['sales', 'Sales and revenue'], ['finance', 'Financial'], ['products', 'Products and inventory'],
    ['orders', 'Orders and deliveries'], ['customers', 'Users and customers'], ['support', 'Customer care'], ['marketing', 'Marketing and conversions'],
    ['geography', 'Geography'], ['traffic', 'Website traffic'], ['system', 'System performance'], ['security', 'Security and audit'], ['data_quality', 'Data quality']];
  var EXTRA = [['reports', 'Reports and exports'], ['settings', 'Dashboard settings']];
  var AREA_NAME = {}; AREAS.concat(EXTRA).forEach(function (a) { AREA_NAME[a[0]] = a[1]; });
  var ROLES = [['operations', 'Operations'], ['support', 'Support'], ['catalogue', 'Catalogue'], ['finance', 'Finance']];

  // Each figure: what it is, how it's worked out, and where to see more
  var KPI = {
    sales: { name: 'Sales', format: 'money', area: 'sales', def: 'What buyers were charged for orders placed in the period that weren\'t cancelled: item prices after vouchers, plus delivery fees and any VAT added.', formula: 'Σ (order total + delivery fee), orders not cancelled' },
    net_sales: { name: 'Net sales', format: 'money', area: 'finance', def: 'Sales less refunds paid out in the same period.', formula: 'Sales − refunds' },
    orders: { name: 'Orders', format: 'num', area: 'orders', def: 'Orders placed in the period that weren\'t cancelled.', formula: 'count(orders), status ≠ cancelled' },
    aov: { name: 'Average order value', format: 'money', area: 'sales', def: 'Typical spend per order.', formula: 'Sales ÷ orders' },
    items: { name: 'Items sold', format: 'num', area: 'products', def: 'Units on orders that weren\'t cancelled.', formula: 'Σ quantity' },
    buyers: { name: 'Buyers', format: 'num', area: 'customers', def: 'Different people who ordered: each account once, and each guest once by phone number.', formula: 'count(distinct buyer)' },
    new_buyers: { name: 'New buyers', format: 'num', area: 'customers', def: 'Buyers whose first ever order was in the period.', formula: 'count(buyers whose first order ≥ start)' },
    returning_buyers: { name: 'Returning buyers', format: 'num', area: 'customers', def: 'Buyers in the period who had ordered before it.', formula: 'Buyers − new buyers' },
    cancel_rate: { name: 'Cancellation rate', format: 'pct', area: 'orders', lowerBetter: true, def: 'Share of orders placed in the period that were cancelled.', formula: 'cancelled ÷ all placed × 100' },
    collected: { name: 'Collected', format: 'money', area: 'finance', def: 'Payments recorded against orders placed in the period.', formula: 'Σ paid on those orders' },
    refunds: { name: 'Refunds', format: 'money', area: 'finance', lowerBetter: true, def: 'Refunds paid out in the period.', formula: 'Σ refund events' },
    commission: { name: 'Commission earned', format: 'money', area: 'finance', def: 'Zed Supply\'s commission on seller payouts created in the period (not cancelled).', formula: 'Σ payout commission' },
    signups: { name: 'New accounts', format: 'num', area: 'customers', def: 'Buyer accounts created in the period (staff excluded).', formula: 'count(users created)' },
    on_time_rate: { name: 'On-time delivery', format: 'pct', area: 'orders', def: 'Parcels with a promised day that arrived by it, for orders placed in the period. Parcels still on their way count once their day has passed.', formula: '(promised − late) ÷ promised × 100' }
  };
  var DEFAULT_KPIS = ['sales', 'orders', 'aov', 'buyers', 'new_buyers', 'returning_buyers', 'net_sales', 'commission', 'items', 'cancel_rate', 'signups', 'on_time_rate'];
  // Sources the database doesn't hold, and what connecting each one involves
  var SOURCES = {
    web_analytics: { title: 'Visits, devices and traffic sources', body: 'Visitors, sessions, page views, bounce and engagement rates, landing and exit pages, traffic sources and referrers, organic and paid search, devices, browsers, screen sizes, visitor locations, Core Web Vitals and real-time visitors are measured by Google Analytics 4, which runs on the shop for visitors who accept analytics cookies. To show them here, connect the GA4 Data API: a Google Cloud service account with Viewer access to the property, its key kept as a Supabase secret, and a server function that reads the reports. Heatmaps and session recordings stay in Microsoft Clarity.', links: [['Google Analytics', 'https://analytics.google.com/'], ['Microsoft Clarity', 'https://clarity.microsoft.com/']] },
    hosting_metrics: { title: 'Server, database and bandwidth', body: 'Database load, CPU and memory, storage, bandwidth, API response times and HTTP errors are in the Supabase dashboard (Reports and Logs). To show them here, connect the Supabase Management API with an access token kept as a secret, never in the website.', links: [['Supabase dashboard', 'https://supabase.com/dashboard']] },
    uptime_monitor: { title: 'Uptime and incidents', body: 'Uptime, downtime, page load checks and incident history need an outside monitor that checks the shop every few minutes (several have free plans). Connect its API to show the history here.', links: [] },
    auth_logs: { title: 'Sign-in attempts', body: 'Successful and failed sign-ins, lockouts and suspicious sign-in activity are in Supabase\'s Auth logs. They appear here automatically when this database can read the Auth audit log; otherwise see Authentication → Logs in the Supabase dashboard.', links: [['Supabase dashboard', 'https://supabase.com/dashboard']] },
    expenses: { title: 'Costs, profit and margins', body: 'The shop records sales, refunds, commission and payouts, but not its own costs (stock purchases, salaries, rent, delivery contracts, advertising). Operating expenses, gross and net profit and margins need an expenses ledger, or an export from the accounting system.', links: [] },
    advertising: { title: 'Advertising spend and returns', body: 'Return on advertising spend, cost per click, customer acquisition cost and campaign results need spend figures from Google Ads, Meta and LinkedIn (through their reporting APIs), or entered by finance each month.', links: [] }
  };
  var PERIODS = [['live', 'Real time (today, refreshing)'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'],
    ['this_week', 'This week'], ['last_week', 'Last week'], ['this_month', 'This month'], ['last_month', 'Last month'], ['this_quarter', 'This quarter'], ['last_quarter', 'Last quarter'],
    ['this_year', 'This year'], ['last_year', 'Last year'], ['ytd', 'Year to date'], ['all', 'All time (five years)'], ['custom', 'Custom dates']];
  var ZONES = ['Africa/Lusaka', 'Africa/Johannesburg', 'Africa/Nairobi', 'UTC', 'Europe/London', 'Asia/Shanghai', 'America/New_York'];
  var CURRENCIES = [['ZMW', 'K'], ['USD', 'US$'], ['ZAR', 'R'], ['GBP', '£'], ['EUR', '€'], ['CNY', '¥']];
  // Orders store the checkout's payment option id (js/catalogue.js settings.payments); payments
  // store the method the provider reports. The filter offers only what orders can carry.
  var PAY_NAMES = { mtn: 'MTN MoMo', airtel: 'Airtel Money', zamtel: 'Zamtel Mobile Money', bank: 'Bank transfer', card: 'Card', cod: 'Cash on delivery',
    cash: 'Cash', mobile_money: 'Mobile money', 'not chosen': 'Not chosen' };
  var PAY_FILTER = ['mtn', 'airtel', 'zamtel', 'bank', 'card', 'cod', 'not chosen'];

  // ---------- Preferences (this device only; nothing personal) ----------
  var PREF_KEY = 'zs-analytics-prefs';
  function prefs() { try { return Object.assign({ kpis: DEFAULT_KPIS.slice(), hidden: [], refresh: 0, currency: 'ZMW', rate: 1 }, JSON.parse(localStorage.getItem(PREF_KEY) || '{}')); } catch (err) { return { kpis: DEFAULT_KPIS.slice(), hidden: [], refresh: 0, currency: 'ZMW', rate: 1 }; } }
  function savePrefs(p) { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (err) { /* private browsing: kept for this visit only */ } }
  function applyCurrency(p) {
    var c = CURRENCIES.filter(function (x) { return x[0] === p.currency; })[0] || CURRENCIES[0];
    F.currency = { code: c[0], symbol: c[1], rate: c[0] === 'ZMW' ? 1 : Number(p.rate) > 0 ? Number(p.rate) : 1 };
  }

  // ---------- Dates ----------
  function todayIn(tz) { try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); } catch (err) { return new Date().toISOString().slice(0, 10); } }
  function addDays(iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function iso(d) { return d.toISOString().slice(0, 10); }
  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '') || value.startsWith('0000')) return false;
    var d = new Date(value + 'T12:00:00Z');
    return Number.isFinite(d.getTime()) && iso(d) === value;
  }
  function range(period, tz, from, to) {
    var t = todayIn(tz), d = new Date(t + 'T12:00:00Z'), y = d.getUTCFullYear(), m = d.getUTCMonth(), q = Math.floor(m / 3), dow = (d.getUTCDay() + 6) % 7;
    var r = {
      live: [t, t], today: [t, t], yesterday: [addDays(t, -1), addDays(t, -1)], '7d': [addDays(t, -6), t], '30d': [addDays(t, -29), t], '90d': [addDays(t, -89), t],
      this_week: [addDays(t, -dow), t], last_week: [addDays(t, -dow - 7), addDays(t, -dow - 1)],
      this_month: [iso(new Date(Date.UTC(y, m, 1))), t], last_month: [iso(new Date(Date.UTC(y, m - 1, 1))), iso(new Date(Date.UTC(y, m, 0)))],
      this_quarter: [iso(new Date(Date.UTC(y, q * 3, 1))), t], last_quarter: [iso(new Date(Date.UTC(y, q * 3 - 3, 1))), iso(new Date(Date.UTC(y, q * 3, 0)))],
      this_year: [y + '-01-01', t], last_year: [(y - 1) + '-01-01', (y - 1) + '-12-31'], ytd: [y + '-01-01', t], all: [addDays(t, -1829), t]
    }[period];
    if (period === 'custom') {
      var f = validDate(from) ? from : addDays(t, -29), u = validDate(to) ? to : t;
      if (u > t) u = t; if (f > u) f = u; if (addDays(f, 1829) < u) f = addDays(u, -1829);
      return [f, u];
    }
    return r || [addDays(t, -29), t];
  }
  function bucketLabel(b, unit) {
    var d = new Date(b + 'T12:00:00Z');
    if (unit === 'month') return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    return (unit === 'week' ? 'w/c ' : '') + d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }
  function niceDate(isoDate) { return isoDate ? new Date(isoDate + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''; }

  // ---------- State from the address ----------
  var state = {}, access = null, revision = 0, timer = null, lastData = null;
  function readState(arg, q) {
    var p = prefs();
    state = {
      area: arg || 'overview', period: q.get('p') || '30d', from: q.get('from') || '', to: q.get('to') || '',
      compare: q.get('cmp') !== '0', tz: ZONES.indexOf(q.get('tz')) !== -1 ? q.get('tz') : 'Africa/Lusaka', filters: {}
    };
    ['province', 'department', 'payment_method', 'fulfilment'].forEach(function (k) { var v = q.get(k); if (v && /^[a-z0-9_ -]{1,40}$/.test(v)) state.filters[k] = v; });
    if (PERIODS.every(function (x) { return x[0] !== state.period; })) state.period = '30d';
    applyCurrency(p);
  }
  function hrefFor(area, patch) {
    var s = Object.assign({}, state, patch || {}), f = Object.assign({}, state.filters, (patch && patch.filters) || {}), q = new URLSearchParams();
    if (s.period !== '30d') q.set('p', s.period);
    if (s.period === 'custom') { q.set('from', s.from); q.set('to', s.to); }
    if (!s.compare) q.set('cmp', '0');
    if (s.tz !== 'Africa/Lusaka') q.set('tz', s.tz);
    Object.keys(f).forEach(function (k) { if (f[k]) q.set(k, f[k]); });
    var qs = q.toString();
    return '#/analytics/' + (area || s.area) + (qs ? '?' + qs : '');
  }
  function go(area, patch) { var h = hrefFor(area, patch); if (location.hash === h) A.route(); else location.hash = h; }

  // ---------- Data ----------
  function load(area, r) {
    var filters = Object.assign({}, state.filters);
    if (state.tz !== 'Africa/Lusaka') filters.tz = state.tz;
    return A.rpc('staff_analytics', { p_area: area, p_from: r[0], p_to: r[1], p_filters: filters });
  }
  // Only a completed, current request can supply figures for downloads.
  function setExport(data) {
    lastData = data;
    A.$$('.ax-top [data-ax-export]').forEach(function (b) { b.disabled = !data; });
  }

  // ---------- Building blocks ----------
  function card(id, title, inner, opts) {
    opts = opts || {};
    return '<section class="card ax-card' + (opts.wide ? ' ax-card--wide' : '') + '" id="ax-' + id + '" aria-labelledby="ax-' + id + '-h"><header class="ax-card__head"><h3 id="ax-' + id + '-h">' + e(title) +
      (opts.badge ? ' <span class="ax-badge ax-badge--' + e(opts.badge) + '">' + e({ forecast: 'Forecast', target: 'Target', sample: 'Sample data', estimate: 'Estimate' }[opts.badge] || opts.badge) + '</span>' : '') + '</h3>' +
      '<div class="ax-tools" role="group" aria-label="' + e(title) + ' tools">' + (opts.noTools ? '' :
        '<button type="button" class="ax-tool" data-ax="full" aria-label="Show ' + e(title) + ' full screen">Expand</button>' +
        '<button type="button" class="ax-tool" data-ax="svg" aria-label="Download ' + e(title) + ' as SVG">SVG</button>' +
        '<button type="button" class="ax-tool" data-ax="png" aria-label="Download ' + e(title) + ' as PNG">PNG</button>' +
        '<button type="button" class="ax-tool" data-ax="csv" aria-label="Download ' + e(title) + ' figures as CSV">CSV</button>') +
      '<button type="button" class="ax-tool" data-ax="collapse" aria-expanded="true" aria-label="Collapse ' + e(title) + '">Hide</button></div></header>' +
      (opts.help ? '<p class="hint ax-help">' + e(opts.help) + '</p>' : '') + '<div class="ax-card__body">' + inner + '</div></section>';
  }
  function source(key) {
    var s = SOURCES[key];
    return '<div class="ax-source" role="note"><p class="ax-source__label">Needs a data source</p><h4>' + e(s.title) + '</h4><p>' + e(s.body) + '</p>' +
      (s.links.length ? '<p>' + s.links.map(function (l) { return '<a href="' + e(l[1]) + '" target="_blank" rel="noopener noreferrer">' + e(l[0]) + '<span class="visually-hidden"> (opens in a new tab)</span></a>'; }).join(' · ') + '</p>' : '') + '</div>';
  }
  function change(cur, pre, lowerBetter) {
    var c = S.change(cur, pre);
    if (c == null || !state.compare) return '<span class="ax-delta is-flat">' + (state.compare ? 'no earlier figure' : '') + '</span>';
    var good = lowerBetter ? c < 0 : c > 0, tone = Math.abs(c) < 0.05 ? 'is-flat' : good ? 'is-good' : 'is-bad';
    return '<span class="ax-delta ' + tone + '"><span aria-hidden="true">' + (c > 0 ? '▲' : c < 0 ? '▼' : '■') + '</span> ' + e(F.pct(Math.abs(c))) + '<span class="visually-hidden">' + (c > 0 ? ' up' : ' down') + '</span> on the period before</span>';
  }
  function stat(label, value, note) { return '<div class="ax-stat"><dt>' + e(label) + '</dt><dd>' + e(value) + (note ? '<small>' + e(note) + '</small>' : '') + '</dd></div>'; }
  function stats(list) { return '<dl class="ax-statlist">' + list.join('') + '</dl>'; }
  function grid(inner) { return '<div class="ax-grid">' + inner + '</div>'; }
  function group(title, inner, open) { return '<details class="ax-group"' + (open === false ? '' : ' open') + '><summary><h2>' + e(title) + '</h2></summary>' + inner + '</details>'; }
  function labels(data, series) { return (series || []).map(function (s) { return bucketLabel(s.b, data.unit); }); }
  function pick(list, key) { return (list || []).map(function (x) { return Number(x[key]) || 0; }); }
  function objItems(obj, names) { return Object.keys(obj || {}).map(function (k) { return { key: k, label: (names && names[k]) || k.replace(/_/g, ' '), value: Number(obj[k]) || 0 }; }); }
  function sum(obj) { return Object.keys(obj || {}).reduce(function (t, k) { return t + (Number(obj[k]) || 0); }, 0); }

  // ---------- Insights: plain statements backed by the figures shown ----------
  function insights(d) {
    var out = [], k = d.kpis || {};
    Object.keys(KPI).forEach(function (id) {
      var x = k[id]; if (!x || id === 'on_time_rate') return;
      var c = S.change(x.cur, x.pre), base = Math.max(Number(x.cur) || 0, Number(x.pre) || 0);
      if (c != null && Math.abs(c) >= 15 && (KPI[id].format !== 'num' || base >= 5)) {
        var good = KPI[id].lowerBetter ? c < 0 : c > 0;
        out.push({ tone: good ? 'good' : 'bad', text: KPI[id].name + ' ' + (c > 0 ? 'rose' : 'fell') + ' ' + F.pct(Math.abs(c), 0) + ' to ' + F.by(KPI[id].format)(x.cur) + ', against ' + F.by(KPI[id].format)(x.pre) + ' in the period before.', area: KPI[id].area });
      }
    });
    var sales = pick(d.series, 'sales'), odd = S.anomalies(sales, 2.5);
    odd.forEach(function (p) { out.push({ tone: 'info', text: 'Unusual ' + (p.z > 0 ? 'high' : 'low') + ' sales on ' + bucketLabel(d.series[p.i].b, d.unit) + ': ' + F.money(sales[p.i]) + ', ' + Math.abs(p.z).toFixed(1) + ' standard deviations from the average.', area: 'sales' }); });
    if (d.targets && d.targets.sales) {
      var pct = (Number(k.sales && k.sales.cur) || 0) / d.targets.sales * 100;
      out.push({ tone: pct >= 100 ? 'good' : pct >= 80 ? 'info' : 'bad', text: 'Sales are at ' + F.pct(pct, 0) + ' of the target for these dates (' + F.money(d.targets.sales) + ').', area: 'overview' });
    }
    var sn = d.snapshot || {};
    if (sn.out_of_stock) out.push({ tone: 'bad', text: sn.out_of_stock + (sn.out_of_stock === 1 ? ' active listing is' : ' active listings are') + ' out of stock and ' + (sn.low_stock || 0) + ' running low.', area: 'products' });
    if (sn.to_confirm > 10) out.push({ tone: 'bad', text: sn.to_confirm + ' orders are waiting to be confirmed.', area: 'orders' });
    if (sn.payments_to_check) out.push({ tone: 'bad', text: sn.payments_to_check + ' payment' + (sn.payments_to_check === 1 ? ' needs' : 's need') + ' checking with the provider.', area: 'finance' });
    if (k.cancel_rate && k.cancel_rate.cur > 10) out.push({ tone: 'bad', text: 'One order in ' + Math.round(100 / k.cancel_rate.cur) + ' was cancelled. Check the reasons in Customer care.', area: 'support' });
    if (k.returning_buyers && k.buyers && k.buyers.cur >= 10) out.push({ tone: 'info', text: F.pct(k.returning_buyers.cur / k.buyers.cur * 100, 0) + ' of buyers had ordered before.', area: 'customers' });
    if (!out.length) out.push({ tone: 'info', text: 'No big changes in this period. Insights appear when a figure moves by 15% or more, an unusual day stands out, or stock and orders need attention.' });
    return out;
  }
  function insightsHTML(list) {
    return '<ul class="ax-insights">' + list.map(function (i) { return '<li class="is-' + i.tone + '">' + e(i.text) + (i.area ? ' <a href="' + e(hrefFor(i.area)) + '">See ' + e(AREA_NAME[i.area]) + '</a>' : '') + '</li>'; }).join('') + '</ul>';
  }

  // ---------- Areas ----------
  var R = {};
  R.overview = function (d) {
    var p = prefs(), k = d.kpis || {}, order = p.kpis.filter(function (id) { return KPI[id] && p.hidden.indexOf(id) === -1; });
    var sales = pick(d.series, 'sales'), lab = labels(d, d.series), fc = sales.length >= 7 && S.sum(sales) > 0 ? S.forecast(sales, Math.min(7, Math.ceil(sales.length / 3))) : null;
    var cards = '<ul class="ax-kpis" id="ax-kpis" aria-label="Key figures. Drag to rearrange, or use Dashboard settings">' + order.map(function (id) {
      var x = k[id] || {}, def = KPI[id], fmt = F.by(def.format), spark = id === 'sales' ? sales : id === 'orders' ? pick(d.series, 'orders') : id === 'signups' ? pick(d.series, 'signups') : null;
      return '<li class="ax-kpi" draggable="true" data-kpi="' + id + '"><a class="ax-kpi__link" href="' + e(hrefFor(def.area)) + '"><span class="ax-kpi__name">' + e(def.name) + '</span><strong class="ax-kpi__value">' + e(fmt(x.cur)) + '</strong>' +
        (x.pre != null ? change(x.cur, x.pre, def.lowerBetter) : '<span class="ax-delta is-flat">' + (id === 'on_time_rate' ? 'this period only' : '') + '</span>') + (spark ? C.spark(spark) : '') +
        (state.compare && x.pre != null ? '<small class="ax-kpi__prev">Before: ' + e(fmt(x.pre)) + '</small>' : '') + '</a>' +
        '<button type="button" class="ax-info" data-help="' + id + '" aria-label="How ' + e(def.name) + ' is worked out">i</button></li>';
    }).join('') + '</ul>';
    var series = [{ name: 'Sales', values: sales }];
    if (state.compare && d.previous_series) series.push({ name: 'Period before', values: pick(d.previous_series, 'sales'), dashed: true, color: 'var(--ax-muted)' });
    var line;
    if (fc) {
      var ext = lab.concat(fc.points.map(function (_, i) { return 'Forecast ' + (i + 1); }));
      line = C.line({ width: C.wide, label: 'Sales by ' + d.unit, labels: ext, format: 'money', area: false,
        series: series.map(function (s) { return Object.assign({}, s, { values: s.values.concat(fc.points.map(function () { return null; })) }); }).concat([{
          name: 'Forecast', dashed: true, color: 'var(--ax-3)', values: sales.map(function (_, i) { return i === sales.length - 1 ? sales[i] : null; }).concat(fc.points.map(function (q) { return q.value; })),
          band: sales.map(function () { return null; }).concat(fc.points.map(function (q) { return { low: q.low, high: q.high }; })) }]) });
    } else line = C.line({ width: C.wide, label: 'Sales by ' + d.unit, labels: lab, format: 'money', series: series, area: true });
    var sn = d.snapshot || {};
    var html = '<div class="ax-insights-box"><h2>What stands out</h2>' + insightsHTML(insights(d)) + '</div>' + cards +
      grid(card('sales-trend', 'Sales trend', line, { wide: true, badge: fc ? 'forecast' : '', help: fc ? 'The dashed line after the last ' + d.unit + ' is a straight-line forecast from this period (shaded: the likely range, 95%). Fit r² ' + fc.r2.toFixed(2) + '. Forecasts are estimates, not figures.' : '' }) +
        card('targets', 'Against target', C.gauge({ label: 'Sales against target', value: k.sales && k.sales.cur, target: d.targets && d.targets.sales, format: 'money', hint: 'Finance or the owner can set monthly targets in Dashboard settings.' }) +
          (d.targets && d.targets.orders ? C.gauge({ label: 'Orders against target', value: k.orders && k.orders.cur, target: d.targets.orders }) : ''), { badge: 'target', noTools: !(d.targets && d.targets.sales) }) +
        card('signups', 'New accounts and orders', C.bars({ label: 'New accounts and orders by ' + d.unit, labels: lab, series: [{ name: 'Orders', values: pick(d.series, 'orders') }, { name: 'New accounts', values: pick(d.series, 'signups') }] })) +
        card('now', 'Right now', stats([stat('Registered buyers', F.num(sn.registered_users)), stat('Active listings', F.num(sn.active_listings)), stat('Low on stock', F.num(sn.low_stock)), stat('Out of stock', F.num(sn.out_of_stock)),
          stat('Orders to confirm', F.num(sn.to_confirm)), stat('Orders to dispatch', F.num(sn.to_dispatch)), stat('Open complaints', F.num(sn.open_complaints)), stat('Payments to check', F.num(sn.payments_to_check))]), { noTools: true }));
    return html + source('web_analytics');
  };

  R.sales = function (d) {
    var lab = labels(d, d.series), dep = d.departments || [], pm = d.payment_methods || [], w = d.waterfall || {};
    var steps = [{ label: 'Items', value: Number(w.items) || 0 }, { label: 'Vouchers', value: -(Number(w.discounts) || 0) }];
    if (Number(w.vat_added)) steps.push({ label: 'VAT added', value: Number(w.vat_added) });
    steps.push({ label: 'Delivery', value: Number(w.delivery) || 0 }, { label: 'Refunds', value: -(Number(w.refunds) || 0) }, { label: 'Net', total: true });
    var ma = S.movingAverage(pick(d.series, 'sales'), Math.min(7, Math.max(2, Math.floor(lab.length / 4))));
    return grid(
      card('sales-series', 'Sales over time', C.line({ width: C.wide, label: 'Sales by ' + d.unit, labels: lab, format: 'money', series: [{ name: 'Sales', values: pick(d.series, 'sales'), area: true }, { name: 'Moving average', values: ma, dashed: true, color: 'var(--ax-3)' }] }), { wide: true, help: 'The dashed line is the moving average, which smooths out single busy or quiet days.' }) +
      card('sales-parts', 'Where the money came from', C.waterfall({ label: 'Sales build-up', steps: steps, format: 'money' }), { help: 'Item prices, less vouchers, plus VAT where it\'s added and delivery fees, less refunds paid out.' }) +
      card('sales-stack', 'Discounts, delivery and refunds', C.bars({ label: 'Discounts, delivery and refunds', labels: lab, format: 'money', stacked: true, series: [{ name: 'Delivery fees', values: pick(d.series, 'delivery') }, { name: 'Vouchers', values: pick(d.series, 'discounts') }, { name: 'Refunds', values: pick(d.series, 'refunds') }] })) +
      card('sales-dept', 'Sales by department', dep.length ? C.treemap({ label: 'Sales by department', items: dep.map(function (x) { return { key: x.id, label: x.name, value: Number(x.sales) }; }), format: 'money', drill: true }) : C.empty(), { help: 'Select a department to filter every chart by it.' }) +
      card('sales-products', 'Best-selling products', (d.products || []).length ? C.bars({ label: 'Best-selling products', horizontal: true, labels: d.products.map(function (x) { return x.title; }), format: 'money', series: [{ name: 'Sales', values: pick(d.products, 'sales') }] }) : C.empty()) +
      card('sales-pay', 'Payment methods', C.donut({ label: 'Sales by payment method', items: pm.map(function (x) { return { key: x.key, label: PAY_NAMES[x.key] || x.key, value: Number(x.sales) }; }), format: 'money', drill: 'payment_method' })) +
      card('sales-fulfil', 'Delivery or collection', C.donut({ label: 'Orders by fulfilment', pie: true, items: (d.fulfilment || []).map(function (x) { return { key: x.key, label: x.key === 'collection' ? 'Collection' : 'Delivery', value: Number(x.orders) }; }), drill: 'fulfilment' })) +
      card('sales-values', 'Order values', C.box({ label: 'Order values', stats: d.order_values, format: 'money' }), { help: 'The box is the middle half of orders; the line inside is the median, the thin line the mean.' }) +
      card('sales-hist', 'How much people spend', C.bars({ label: 'Orders by value', labels: (d.histogram || []).map(function (b) { return b.to == null ? F.short(b.from, true) + '+' : F.short(b.from, true) + '–' + F.short(b.to); }), series: [{ name: 'Orders', values: pick(d.histogram, 'n') }] })) +
      card('sales-heat', 'When orders come in', C.heatmap({ width: C.wide, label: 'Orders by weekday and hour', cells: d.heatmap }), { wide: true, help: 'Darker squares: more orders. Times are in ' + state.tz + '.' }) +
      card('sales-cal', 'Daily sales', C.calendar({ label: 'Sales by day', days: (d.daily || []).map(function (x) { return { d: x.d, v: x.sales }; }), from: d.from, to: d.to, format: 'money' }), { wide: true }));
  };

  R.finance = function (d) {
    var lab = labels(d, d.series);
    return stats([stat('Commission earned', F.money(d.commission)), stat('VAT on orders', F.money(d.vat)), stat('Vouchers given', F.money(d.discounts)),
      stat('Refunds', F.money(d.refunds && d.refunds.amount), F.num(d.refunds && d.refunds.n) + ' refunds'), stat('Still to collect', F.money(d.outstanding && d.outstanding.amount), F.num(d.outstanding && d.outstanding.orders) + ' orders'),
      stat('Lay-by still owed', F.money(d.layby_outstanding && d.layby_outstanding.amount)), stat('Payouts due now', F.money(d.payouts_due_now && d.payouts_due_now.amount), F.num(d.payouts_due_now && d.payouts_due_now.n) + ' payouts')]) +
      grid(card('fin-series', 'Collected, refunded and commission', C.line({ width: C.wide, label: 'Money in and out by ' + d.unit, labels: lab, format: 'money', series: [{ name: 'Collected', values: pick(d.series, 'collected') }, { name: 'Refunded', values: pick(d.series, 'refunded') }, { name: 'Commission', values: pick(d.series, 'commission') }] }), { wide: true }) +
        card('fin-pay', 'Payments by status', C.bars({ label: 'Payments by status', labels: (d.payments || []).map(function (x) { return x.key; }), format: 'money', series: [{ name: 'Amount', values: pick(d.payments, 'amount') }] })) +
        card('fin-methods', 'Paid by method', C.donut({ label: 'Payments by method', items: (d.methods || []).map(function (x) { return { label: PAY_NAMES[x.key] || x.key, value: Number(x.amount) }; }), format: 'money' })) +
        card('fin-attempts', 'Mobile money prompts', C.bars({ label: 'Payment prompts by state', labels: (d.attempts || []).map(function (x) { return x.key; }), series: [{ name: 'Prompts', values: pick(d.attempts, 'n') }] }), { help: 'Unknown prompts are checked with the provider before they\'re marked paid or failed.' }) +
        card('fin-payouts', 'Seller payouts', C.bars({ label: 'Seller payouts by status', labels: (d.payouts || []).map(function (x) { return x.key; }), format: 'money', stacked: true, series: [{ name: 'To sellers', values: pick(d.payouts, 'amount') }, { name: 'Commission', values: pick(d.payouts, 'commission') }] }))) +
      source('expenses');
  };

  R.products = function (d) {
    var st = d.stock || {}, sold = (d.best || []).filter(function (x) { return Number(x.units) > 0; });
    return stats([stat('Active listings', F.num((d.status || {}).active)), stat('Waiting for review', F.num((d.status || {}).pending)), stat('Low on stock', F.num(st.low)), stat('Out of stock', F.num(st.out)),
      stat('On request', F.num(st.on_request)), stat('Units in stock', F.num(st.units)), stat('Stock value at listed prices', F.money(st.value_at_price), 'not cost; cost prices aren\'t recorded'), stat('Listings with no sales', F.num(d.unsold_count)),
      stat('Average rating', d.ratings && d.ratings.average ? F.num(d.ratings.average, 2) + ' / 5' : '–'), stat('In carts now', F.num(d.carts && d.carts.lines), F.num(d.carts && d.carts.buyers) + ' buyers')]) +
      grid(card('prod-dept', 'Departments', C.bars({ label: 'Sales and listings by department', horizontal: true, labels: (d.departments || []).map(function (x) { return x.name; }), format: 'money', series: [{ name: 'Sales', values: pick(d.departments, 'sales') }],
          drill: (d.departments || []).map(function (x) { return x.id; }) }), { help: 'Select a department to filter by it.' }) +
        card('prod-best', 'Best sellers', sold.length ? C.bars({ label: 'Best sellers by units', horizontal: true, labels: sold.map(function (x) { return x.title; }), series: [{ name: 'Units', values: pick(sold, 'units') }] }) : C.empty()) +
        card('prod-scatter', 'Price and units sold', C.scatter({ label: 'Price and units sold', points: sold.map(function (x) { return { label: x.title, x: Number(x.sales) / Math.max(1, Number(x.units)), y: Number(x.units) }; }), xLabel: 'average price', yLabel: 'units sold', xFormat: 'money' })) +
        card('prod-low', 'Low and out of stock', table(['Product', 'Units', 'Status'], (d.low_stock || []).map(function (x) { return [x.title, x.units == null ? '–' : F.num(x.units), x.units === 0 ? 'Out of stock' : x.status === 'request' ? 'On request' : 'Low']; }))) +
        card('prod-slow', 'Slow movers', table(['Product', 'Units', 'Listed'], (d.slow || []).map(function (x) { return [x.title, F.num(x.units), niceDate(x.added)]; })), { help: 'In stock, listed over 30 days ago, and no sales in the 90 days to the end of the period.' }) +
        card('prod-ratings', 'Ratings', C.bars({ label: 'Published reviews by star rating', labels: ['5', '4', '3', '2', '1'].map(function (s) { return s + ' stars'; }), series: [{ name: 'Reviews', values: ['5', '4', '3', '2', '1'].map(function (s) { return Number(((d.ratings || {}).distribution || {})[s]) || 0; }) }] })) +
        card('prod-sellers', 'Sellers', table(['Seller', 'Listings', 'Units', 'Sales'], (d.sellers || []).map(function (x) { return [x.name, F.num(x.listings), F.num(x.units), F.money(x.sales)]; }))) +
        card('prod-returns', 'Most returned', table(['Product', 'Returns'], (d.returns || []).map(function (x) { return [x.title, F.num(x.returns)]; }))) +
        card('prod-alerts', 'Waiting buyers', stats([stat('Back-in-stock alerts', F.num((d.alerts || {}).back_in_stock)), stat('Price-drop alerts', F.num((d.alerts || {}).price_drop)), stat('Cheaper rival listings', F.num((d.alerts || {}).rival_cheaper))]), { noTools: true })) +
      source('web_analytics');
  };
  function table(head, rows) {
    if (!rows.length) return C.empty();
    return '<div class="cmp admin-table" role="region" tabindex="0" aria-label="' + e(head[0]) + ' list (scrolls sideways)"><table><thead><tr>' + head.map(function (h) { return '<th scope="col">' + e(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c, i) { return i ? '<td>' + e(c) + '</td>' : '<th scope="row">' + e(c) + '</th>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }

  R.orders = function (d) {
    var lab = labels(d, d.series), f = d.funnel || {}, pr = d.promises || {}, bl = d.backlog || {}, cour = d.couriers || [];
    return stats([stat('To confirm now', F.num(bl.to_confirm), bl.oldest_unconfirmed_hours ? 'oldest ' + F.hours(bl.oldest_unconfirmed_hours) : ''), stat('To dispatch now', F.num(bl.to_dispatch)), stat('On the way now', F.num(bl.in_transit)),
      stat('Delivery fee to quote', F.num(bl.fee_to_quote)), stat('Median time to dispatch', F.hours((d.hours_to_dispatch || {}).median)), stat('Median time to deliver', F.hours((d.hours_to_deliver || {}).median)),
      stat('On time', pr.promised ? F.pct((pr.promised - pr.late) / pr.promised * 100) : '–', F.num(pr.late) + ' late of ' + F.num(pr.promised)), stat('Late-delivery credits', F.money(pr.credit_amount), F.num(pr.credits) + ' credits'),
      stat('Failed delivery attempts', F.num(d.failed_deliveries)), stat('Delivery fees charged', F.money(d.delivery_fees))]) +
      grid(card('ord-funnel', 'From order to delivery', C.funnel({ steps: [{ label: 'Placed', value: f.placed }, { label: 'Confirmed', value: f.confirmed }, { label: 'Dispatched', value: f.dispatched }, { label: 'Delivered', value: f.delivered }] }), { noTools: true, help: 'Orders placed in the period, by how far they\'ve got.' }) +
        card('ord-stack', 'Orders by status', C.bars({ width: C.wide, label: 'Orders by current status, by day placed', labels: lab, stacked: true, series: ['placed', 'confirmed', 'dispatched', 'delivered', 'cancelled'].map(function (s) { return { name: s.charAt(0).toUpperCase() + s.slice(1), values: pick(d.series, s) }; }) }), { wide: true }) +
        card('ord-couriers', 'Delivery partners', C.bars({ label: 'Parcels by delivery partner', horizontal: true, stacked: true, labels: cour.map(function (c) { return c.key; }), series: [{ name: 'On time or pending', values: cour.map(function (c) { return Math.max(0, c.parcels - c.late); }) }, { name: 'Late', values: pick(cour, 'late'), color: 'var(--ax-bad)' }] })) +
        card('ord-dispatch', 'Hours to dispatch', C.box({ label: 'Hours from order to dispatch', stats: d.hours_to_dispatch, format: 'hours' })) +
        card('ord-deliver', 'Hours to deliver', C.box({ label: 'Hours from order to delivery', stats: d.hours_to_deliver, format: 'hours' })) +
        card('ord-speeds', 'Delivery speeds', C.donut({ label: 'Parcels by speed', items: (d.speeds || []).map(function (x) { return { label: x.key.replace(/_/g, ' '), value: Number(x.n) }; }) })) +
        card('ord-cancel', 'Cancellation requests', C.donut({ label: 'Cancellation requests by outcome', items: objItems(d.cancellations) })));
  };

  R.customers = function (d) {
    var a = d.accounts || {}, b = d.buyers || {}, act = d.active || {}, sat = d.satisfaction || {}, en = d.engagement || {};
    return stats([stat('Registered buyers', F.num(a.registered)), stat('Buyers in period', F.num(b.total)), stat('New buyers', F.num(b.new)), stat('Guest buyers', F.num(b.guests)),
      stat('Ordered again', F.pct(b.repeat_rate), 'share of all buyers with 2+ orders'), stat('Average lifetime spend', F.money(b.lifetime_value), F.num(b.lifetime_orders, 1) + ' orders each'),
      stat('Active: last day', F.num(act.day)), stat('Active: last 7 days', F.num(act.week)), stat('Active: last 30 days', F.num(act.month)), stat('Average rating', sat.average_rating ? F.num(sat.average_rating, 2) + ' / 5' : '–'),
      stat('Complaints per 100 orders', F.num(sat.complaints_per_100_orders, 2)), stat('Deleted accounts', F.num(a.deleted)), stat('Business buyers', F.num(a.business)), stat('Seller team members', F.num(a.sellers))]) +
      grid(card('cus-signups', 'New accounts', C.line({ width: C.wide, label: 'New accounts by ' + d.unit, labels: labels(d, d.signups), series: [{ name: 'New accounts', values: pick(d.signups, 'n'), area: true }] }), { wide: true }) +
        card('cus-cohorts', 'Who comes back', C.cohort(d.cohorts), { wide: true, help: 'Each row is the buyers whose first order was in that month; each column the share who ordered again that many months later.' }) +
        card('cus-freq', 'Orders per buyer', C.bars({ label: 'Buyers by number of orders', labels: (d.frequency || []).map(function (x) { return x.orders >= 6 ? '6 or more' : String(x.orders); }), series: [{ name: 'Buyers', values: pick(d.frequency, 'buyers') }] })) +
        card('cus-spend', 'Lifetime spend', C.box({ label: 'Lifetime spend per buyer', stats: d.spend, format: 'money' })) +
        card('cus-top', 'Top buyers', table(['Buyer', 'Orders', 'Spend'], (d.top || []).map(function (x) { return [x.label, F.num(x.orders), F.money(x.spend)]; })), { help: 'Shown by account number, or the last four digits of a guest\'s phone; open Orders to see who they are.' }) +
        card('cus-contact', 'Contact details on file', C.donut({ label: 'Accounts by contact detail', items: [{ label: 'Email', value: a.with_email }, { label: 'Phone', value: a.with_phone }] }), { help: 'Accounts can have both, so these overlap.' }) +
        card('cus-engage', 'Engagement', stats([stat('Cart reminders on', F.num(en.cart_reminders_on)), stat('Saved searches', F.num(en.saved_searches)), stat('Product alerts waiting', F.num(en.alerts)), stat('Questions asked', F.num(en.questions))]), { noTools: true })) +
      source('auth_logs');
  };

  R.support = function (d) {
    var c = d.complaints || {}, r = d.returns || {}, q = d.questions || {}, ot = c.on_time || {};
    return stats([stat('Complaints', F.num(c.total)), stat('Open now', F.num(c.open_now)), stat('Replied on time', ot.due ? F.pct(ot.met / ot.due * 100) : '–', F.num(ot.met) + ' of ' + F.num(ot.due)),
      stat('Median first reply', F.hours((c.first_reply_hours || {}).median)), stat('Median time to resolve', F.hours((c.resolve_hours || {}).median)), stat('Upheld', F.pct(c.upheld_rate)), stat('Escalated', F.num(c.escalated)),
      stat('Returns', F.num(r.total)), stat('Refunded for returns', F.money(r.refunded)), stat('Questions answered', q.asked ? F.pct(q.answered / q.asked * 100) : '–', F.num(q.answered) + ' of ' + F.num(q.asked))]) +
      grid(card('sup-series', 'Complaints opened and resolved', C.line({ width: C.wide, label: 'Complaints by ' + d.unit, labels: labels(d, c.series), series: [{ name: 'Opened', values: pick(c.series, 'n') }, { name: 'Resolved', values: pick(c.series, 'resolved') }] }), { wide: true }) +
        card('sup-types', 'What complaints are about', C.bars({ label: 'Complaints by type', horizontal: true, labels: (c.types || []).map(function (x) { return x.key.replace(/_/g, ' '); }), series: [{ name: 'Complaints', values: pick(c.types, 'n') }] })) +
        card('sup-status', 'Complaint status', C.donut({ label: 'Complaints by status', items: objItems(c.status, { sent: 'New', review: 'In review', seller: 'With seller', resolved: 'Resolved', closed: 'Closed' }) })) +
        card('sup-returns', 'Returns by reason', C.donut({ label: 'Returns by reason', items: (r.kinds || []).map(function (x) { return { label: x.key.replace(/_/g, ' '), value: Number(x.n) }; }) })) +
        card('sup-resolve', 'Hours to resolve', C.box({ label: 'Hours to resolve a complaint', stats: c.resolve_hours, format: 'hours' })) +
        card('sup-reviews', 'New reviews', C.bars({ label: 'New published reviews by stars', labels: ['5', '4', '3', '2', '1'].map(function (s) { return s + ' stars'; }), series: [{ name: 'Reviews', values: ['5', '4', '3', '2', '1'].map(function (s) { return Number(((d.reviews || {}).distribution || {})[s]) || 0; }) }] }), { help: F.num((d.reviews || {}).hidden) + ' hidden by staff in this period.' }) +
        card('sup-reports', 'Listing reports', table(['Reason', 'Reports', 'Still open'], (d.listing_reports || []).map(function (x) { return [x.key.replace(/_/g, ' '), F.num(x.n), F.num(x.open)]; }))) +
        card('sup-cancel', 'Cancellation requests', C.donut({ label: 'Cancellation requests', items: objItems(d.cancellations) })));
  };

  R.marketing = function (d) {
    var v = d.vouchers || {}, cr = d.cart_reminders || {}, al = d.alerts || {};
    return stats([stat('Orders with a voucher', F.num(v.orders), F.pct(v.share) + ' of orders'), stat('Voucher discounts', F.money(v.discount)), stat('Sales with vouchers', F.money(v.sales)), stat('Active vouchers', F.num(v.active)),
      stat('Cart reminders sent', F.num(cr.sent)), stat('Ordered within 7 days', cr.sent ? F.pct(cr.ordered_within_7_days / cr.sent * 100) : '–', 'of reminders; not proof the reminder caused it'), stat('Live deals', F.num(d.deals)), stat('Alerts sent', F.num(al.notified))]) +
      grid(card('mkt-codes', 'Voucher codes', C.bars({ label: 'Orders by voucher code', horizontal: true, labels: (v.codes || []).map(function (x) { return x.key; }), series: [{ name: 'Orders', values: pick(v.codes, 'orders') }] })) +
        card('mkt-promos', 'Promotions', table(['Promotion', 'Dates', 'Products', 'Units', 'Sales'], (d.promotions || []).map(function (x) { return [x.title, niceDate(x.starts) + ' – ' + niceDate(x.ends), F.num(x.products), F.num(x.units), F.money(x.sales)]; })), { help: 'Units and sales of the promotion\'s products on orders placed during it.' }) +
        card('mkt-msgs', 'Messages sent', C.bars({ label: 'Messages sent by kind', horizontal: true, labels: (d.messages || []).map(function (x) { return x.key.replace(/_/g, ' ') + ' (' + x.channel + ')'; }), series: [{ name: 'Sent', values: pick(d.messages, 'n') }] }))) +
      source('web_analytics') + source('advertising');
  };

  R.geography = function (d) {
    var pv = d.provinces || [];
    return grid(card('geo-map', 'Sales by province', C.provinceMap({ label: 'Sales by province', provinces: pv, metric: 'sales', metricName: 'Sales', format: 'money', drill: true }), { wide: true, help: 'Select a province to filter every chart by it.' }) +
      card('geo-orders', 'Orders and buyers by province', C.bars({ label: 'Orders and buyers by province', horizontal: true, labels: pv.map(function (p) { return p.name; }), series: [{ name: 'Orders', values: pick(pv, 'orders') }, { name: 'Buyers', values: pick(pv, 'buyers') }], drill: pv.map(function (p) { return p.id; }) })) +
      card('geo-days', 'Days to deliver by province', table(['Province', 'Average days', 'Sellers based there'], pv.map(function (p) { return [p.name, p.delivery_days == null ? '–' : F.num(p.delivery_days, 1), F.num(p.sellers)]; }))) +
      card('geo-towns', 'Top towns', table(['Town', 'Orders', 'Sales'], (d.towns || []).map(function (t) { return [t.name, F.num(t.orders), F.money(t.sales)]; })), { help: F.num(d.unknown) + ' orders had no recognised town or province.' })) +
      '<p class="hint">Districts aren\'t recorded on orders yet, so the finest level is the town.</p>' + source('web_analytics');
  };

  R.traffic = function (d) {
    var s = ((d.searches || {}).saved) || [];
    return source('web_analytics') + grid(card('trf-search', 'What buyers save searches for', table(['Search', 'Saved'], s.map(function (x) { return [x.key, F.num(x.n)]; })), { help: 'From searches buyers saved to their account. Every search, and searches with no results, are counted by Google Analytics once connected.' }));
  };

  R.system = function (d) {
    var m = d.messages || {}, ai = d.ai || {};
    return stats([stat('Messages waiting now', F.num(m.backlog_now)), stat('Message failure rate', F.pct(m.failure_rate)), stat('Median time to send', m.delay_seconds && m.delay_seconds.median != null ? F.num(m.delay_seconds.median / 60, 1) + ' min' : '–'),
      stat('AI helper requests', F.num(ai.requests)), stat('AI tokens', F.num((Number(ai.input_tokens) || 0) + (Number(ai.output_tokens) || 0))), stat('Courier updates received', F.num(d.courier_events)), stat('Delivery quotes', F.num(d.delivery_quotes))]) +
      grid(card('sys-msgs', 'Messages by channel', C.bars({ label: 'Messages by channel and outcome', stacked: true, labels: (m.channels || []).map(function (x) { return x.key; }), series: [{ name: 'Sent', values: pick(m.channels, 'sent') }, { name: 'Failed', values: pick(m.channels, 'failed'), color: 'var(--ax-bad)' }, { name: 'Waiting', values: pick(m.channels, 'waiting') }] })) +
        card('sys-errors', 'Most common sending errors', table(['Error', 'Messages'], (m.errors || []).map(function (x) { return [x.key, F.num(x.n)]; }))) +
        card('sys-pay', 'Payment prompts by state', C.donut({ label: 'Payment prompts by state', items: objItems(d.payments) }))) +
      source('hosting_metrics') + source('uptime_monitor');
  };

  R.security = function (d) {
    var a = d.actions || {}, st = d.staff || {}, h = d.handover || {};
    return stats([stat('Staff actions', F.num(a.total)), stat('Staff accounts', F.num(st.accounts)), stat('Authenticator app required', st.mfa_required ? 'Yes' : 'No'),
      stat('Staff with an authenticator app', st.with_app == null ? 'not readable here' : F.num(st.with_app) + ' of ' + F.num(st.accounts)),
      stat('Wrong handover codes entered', F.num(h.failed_attempts), F.num(h.orders_with_3_or_more) + ' orders with 3 or more'), stat('Account deletion requests', F.num(d.account_deletions)), stat('Buyer contact views by sellers', F.num(d.buyer_contact_views))]) +
      grid(card('sec-series', 'Staff actions over time', C.line({ width: C.wide, label: 'Staff actions by ' + d.unit, labels: labels(d, a.series), series: [{ name: 'Actions', values: pick(a.series, 'n'), area: true }] }), { wide: true }) +
        card('sec-actions', 'Actions by kind', C.bars({ label: 'Staff actions by kind', horizontal: true, labels: (a.by_action || []).map(function (x) { return x.key.replace(/_/g, ' '); }), series: [{ name: 'Actions', values: pick(a.by_action, 'n') }] })) +
        card('sec-staff', 'Actions by staff member', C.bars({ label: 'Staff actions by person', horizontal: true, labels: (a.by_staff || []).map(function (x) { return x.key; }), series: [{ name: 'Actions', values: pick(a.by_staff, 'n') }] })) +
        card('sec-heat', 'When staff act', C.heatmap({ width: C.wide, label: 'Staff actions by weekday and hour', cells: a.heatmap, unit: 'actions' }), { wide: true, help: 'Activity at unusual hours is worth a second look.' }) +
        card('sec-access', 'Access and settings changes', table(['When', 'Change', 'Target', 'By'], (a.access_changes || []).map(function (x) { return [analyticsTime(x.at), x.action.replace(/_/g, ' '), x.target, x.by || '']; }))) +
        card('sec-roles', 'Roles held', C.donut({ label: 'Staff roles', items: objItems(st.roles) }))) +
      (d.sign_ins && d.sign_ins.connected ? grid(card('sec-signins', 'Sign-in events', C.bars({ label: 'Auth events', horizontal: true, labels: Object.keys(d.sign_ins.events || {}), series: [{ name: 'Events', values: Object.keys(d.sign_ins.events || {}).map(function (k) { return d.sign_ins.events[k]; }) }] }))) : source('auth_logs'));
  };

  R.data_quality = function (d) {
    var p = d.products || {}, o = d.orders || {}, u = d.users || {}, s = d.sync || {}, f = d.freshness || {};
    function row(label, n, total, fix) { return [label, F.num(n), total ? F.pct(n / total * 100) : '', n ? fix : 'Nothing to fix']; }
    var issues = [
      row('Active listings with no photo', p.no_image, p.active, 'Listings'), row('Photos with no description for screen readers', p.no_alt, p.active, 'Listings'),
      row('Descriptions under 60 characters', p.short_description, p.active, 'Listings'), row('Listings with no subcategory', p.no_subcategory, p.active, 'Listings'),
      row('Out of stock but marked in stock', p.stock_mismatch, p.active, 'Listings'), row('Waiting for review over 2 days', p.pending_review_over_2_days, null, 'Listings'),
      row('Orders with no payment method (this period)', o.no_payment_method, null, 'Orders'), row('Orders with no recognised town (this period)', o.no_province, null, 'Orders'),
      row('Delivery fees unquoted over 2 days', o.fee_unquoted_over_2_days, null, 'Orders'), row('Orders paid more than their total', o.paid_more_than_total, null, 'Payments'),
      row('Accounts with no email or phone', u.no_contact, null, 'Staff and users'), row('Phone numbers on more than one account', u.possible_duplicates, null, 'Staff and users'),
      row('Messages that failed', s.messages_failed, null, 'Messages'), row('Messages stuck while sending', s.messages_stuck, null, 'Messages'),
      row('Payment prompts with an unknown result', s.payments_unknown, null, 'Payments'), row('Payment prompts with no answer after 30 minutes', s.payments_stale, null, 'Payments')];
    var open = issues.filter(function (r) { return r[1] !== '0'; }).length;
    function age(ts) { if (!ts) return 'never'; var h = (Date.now() - new Date(ts).getTime()) / 36e5; return F.hours(h) + ' ago'; }
    return '<p class="ax-quality ' + (open ? 'is-warn' : 'is-ok') + '">' + (open ? open + ' of ' + issues.length + ' checks found something to fix.' : 'All ' + issues.length + ' checks passed.') + '</p>' +
      grid(card('dq-issues', 'Checks', table(['Check', 'Records', 'Share', 'Where to fix'], issues), { wide: true }) +
        card('dq-fresh', 'Latest records', stats([stat('Order', age(f.last_order)), stat('Payment', age(f.last_payment)), stat('Message sent', age(f.last_message_sent)), stat('New account', age(f.last_signup)), stat('Staff action', age(f.last_staff_action)), stat('Courier update', age(f.last_courier_event))]), { noTools: true, help: 'A long gap can mean a quiet spell, or a schedule or connection that has stopped.' }));
  };

  // ---------- Reports ----------
  function reportsView(allowed) {
    var areas = allowed.filter(function (a) { return a !== 'traffic'; });
    return '<form class="form admin-form ax-report-form" id="ax-report"><fieldset class="field"><legend>Include</legend><div class="checks">' + areas.map(function (a) {
      return '<div class="check"><input type="checkbox" id="ax-r-' + a + '" value="' + a + '"' + (a === 'overview' || a === 'sales' ? ' checked' : '') + '><label for="ax-r-' + a + '">' + e(AREA_NAME[a]) + '</label></div>';
    }).join('') + '</div></fieldset><div class="btn-row"><button class="btn btn--primary" type="submit">Build the report</button></div><p class="form-status" role="status"></p></form><div id="ax-report-out"></div>' +
      '<div class="ax-source" role="note"><p class="ax-source__label">Needs set-up</p><h4>Scheduled and emailed reports</h4><p>Reports built here can be printed, saved as PDF from the print window, or downloaded as CSV and JSON. Sending them by email on a schedule needs the email service (EMAIL_API_KEY) and a scheduled server job; both are listed in INTEGRATION-READINESS.md.</p></div>';
  }
  function buildReport(list, mine) {
    var out = A.$('#ax-report-out'), r = range(state.period, state.tz, state.from, state.to);
    var request = ++revision;
    setExport(null);
    out.innerHTML = '<p role="status">Building the report…</p>';
    return Promise.all(list.map(function (a) { return load(a, r).then(function (d) { return [a, d]; }); })).then(function (parts) {
      if (mine !== A.ticket() || request !== revision) return;
      setExport({ report: true, parts: parts, period: r });
      var ov = parts.filter(function (p) { return p[0] === 'overview'; })[0];
      out.innerHTML = '<article class="ax-report" id="ax-report-doc"><header><h2>Zed Supply report: ' + e(niceDate(r[0])) + ' to ' + e(niceDate(r[1])) + '</h2><p class="pmeta">Generated ' + e(analyticsTime(new Date().toISOString())) + ' · times in ' + e(state.tz) + ' · ' + e(filterText()) + '</p></header>' +
        (ov ? '<h3>Summary</h3>' + insightsHTML(insights(ov[1])) + '<dl class="ax-statlist">' + DEFAULT_KPIS.map(function (k) { var x = (ov[1].kpis || {})[k] || {}; return stat(KPI[k].name, F.by(KPI[k].format)(x.cur), x.pre != null ? 'before: ' + F.by(KPI[k].format)(x.pre) : ''); }).join('') + '</dl>' : '') +
        parts.filter(function (p) { return p[0] !== 'overview'; }).map(function (p) { return '<section class="ax-report__part"><h3>' + e(AREA_NAME[p[0]]) + '</h3>' + R[p[0]](p[1]) + '</section>'; }).join('') + '</article>' +
        '<div class="btn-row"><button class="btn btn--secondary" type="button" data-ax-export="print">Print or save as PDF</button><button class="btn btn--secondary" type="button" data-ax-export="json">Download JSON</button><button class="btn btn--secondary" type="button" data-ax-export="csv">Download CSV</button></div>';
    });
  }

  // ---------- Settings ----------
  function settingsView(acc) {
    var p = prefs(), html = '';
    html += card('set-kpis', 'Key figures on the overview', '<p class="hint">Tick the figures to show and put them in order. You can also drag the cards on the overview.</p><ol class="ax-order" id="ax-order">' + p.kpis.filter(function (k) { return KPI[k]; }).map(function (k, i, list) {
      return '<li data-kpi="' + k + '"><div class="check"><input type="checkbox" id="ax-k-' + k + '"' + (p.hidden.indexOf(k) === -1 ? ' checked' : '') + '><label for="ax-k-' + k + '">' + e(KPI[k].name) + '</label></div><span class="btn-row">' +
        '<button type="button" class="link-btn" data-move="-1"' + (i ? '' : ' disabled') + ' aria-label="Move ' + e(KPI[k].name) + ' up">Up</button><button type="button" class="link-btn" data-move="1"' + (i < list.length - 1 ? '' : ' disabled') + ' aria-label="Move ' + e(KPI[k].name) + ' down">Down</button></span></li>';
    }).join('') + '</ol><button type="button" class="btn btn--secondary btn--sm" id="ax-kpi-reset">Restore the standard layout</button>', { noTools: true });
    html += card('set-display', 'Display', '<form class="form admin-form" id="ax-display"><div class="field-row"><div class="field"><label for="ax-cur">Show amounts in</label><select id="ax-cur">' + CURRENCIES.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === p.currency ? ' selected' : '') + '>' + c[0] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="ax-rate">Rate: 1 ZMW in that currency</label><input id="ax-rate" type="number" min="0.000001" step="any" inputmode="decimal" value="' + e(p.currency === 'ZMW' ? 1 : p.rate) + '"></div></div>' +
      '<p class="hint">Records are kept in Zambian Kwacha. Other currencies are converted at the rate you enter here, on this device only, and are labelled as converted.</p>' +
      '<div class="field"><label for="ax-auto">Refresh automatically</label><select id="ax-auto">' + [[0, 'Off'], [1, 'Every minute'], [5, 'Every 5 minutes'], [15, 'Every 15 minutes']].map(function (o) { return '<option value="' + o[0] + '"' + (Number(p.refresh) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="btn-row"><button class="btn btn--primary" type="submit">Save display settings</button></div><p class="form-status" role="status"></p></form>', { noTools: true });
    if (acc.owner && acc.matrix) {
      html += card('set-access', 'Who sees each area', '<p class="hint">The owner sees every area. Changes take effect on the server straight away and are recorded in the audit log.</p><div class="cmp admin-table" role="region" tabindex="0" aria-label="Access by area (scrolls sideways)"><table><thead><tr><th scope="col">Area</th>' +
        ROLES.map(function (r) { return '<th scope="col">' + r[1] + '</th>'; }).join('') + '<th scope="col"><span class="visually-hidden">Save</span></th></tr></thead><tbody>' + acc.matrix.map(function (m) {
          return '<tr data-area="' + e(m.area) + '"><th scope="row">' + e(AREA_NAME[m.area]) + '</th>' + ROLES.map(function (r) {
            return '<td><input type="checkbox" class="ax-acc" value="' + r[0] + '" aria-label="' + e(r[1] + ' sees ' + AREA_NAME[m.area]) + '"' + (m.roles.indexOf(r[0]) !== -1 ? ' checked' : '') + '></td>';
          }).join('') + '<td><button type="button" class="btn btn--secondary btn--sm" data-save-access="' + e(m.area) + '">Save<span class="visually-hidden"> ' + e(AREA_NAME[m.area]) + '</span></button></td></tr>';
        }).join('') + '</tbody></table></div>', { noTools: true, wide: true });
    }
    if (A.can('finance')) {
      html += card('set-targets', 'Monthly targets', '<form class="form admin-form" id="ax-target"><div class="field-row"><div class="field"><label for="ax-t-metric">Figure</label><select id="ax-t-metric"><option value="sales">Sales (K)</option><option value="orders">Orders</option><option value="new_customers">New buyers</option></select></div>' +
        '<div class="field"><label for="ax-t-month">Month</label><input id="ax-t-month" type="month" required value="' + todayIn(state.tz).slice(0, 7) + '"></div><div class="field"><label for="ax-t-value">Target</label><input id="ax-t-value" type="number" min="0" step="any" inputmode="decimal" placeholder="Leave empty to remove"></div></div>' +
        '<div class="btn-row"><button class="btn btn--primary" type="submit">Save target</button></div><p class="form-status" role="status"></p></form><div id="ax-target-list"><p role="status">Loading targets…</p></div>', { noTools: true });
    }
    html += card('set-views', 'Your saved views', '<div id="ax-views-list"><p role="status">Loading…</p></div>', { noTools: true });
    return grid(html);
  }

  // ---------- Page ----------
  function filterBar(allowed) {
    var r = range(state.period, state.tz, state.from, state.to), D = (window.ZS_CATALOGUE || {}), deps = (D.departments || []).slice().sort(function (a, b) { return String(a.name).localeCompare(b.name); });
    var provs = [['lusaka', 'Lusaka'], ['copperbelt', 'Copperbelt'], ['central', 'Central'], ['southern', 'Southern'], ['eastern', 'Eastern'], ['northern', 'Northern'], ['muchinga', 'Muchinga'], ['luapula', 'Luapula'], ['northwestern', 'North-Western'], ['western', 'Western']];
    function sel(id, label, list, cur, any) { return '<div class="field"><label for="' + id + '">' + label + '</label><select id="' + id + '">' + (any ? '<option value="">' + any + '</option>' : '') + list.map(function (o) { return '<option value="' + e(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + e(o[1]) + '</option>'; }).join('') + '</select></div>'; }
    return '<form class="ax-filters" id="ax-filters" aria-label="Filters for every chart">' +
      sel('ax-period', 'Period', PERIODS, state.period) +
      '<div class="field ax-custom"' + (state.period === 'custom' ? '' : ' hidden') + '><label for="ax-from">From</label><input type="date" id="ax-from" value="' + e(r[0]) + '" max="' + e(todayIn(state.tz)) + '"></div>' +
      '<div class="field ax-custom"' + (state.period === 'custom' ? '' : ' hidden') + '><label for="ax-to">To</label><input type="date" id="ax-to" value="' + e(r[1]) + '" max="' + e(todayIn(state.tz)) + '"></div>' +
      sel('ax-province', 'Province', provs, state.filters.province, 'All provinces') +
      sel('ax-department', 'Department', deps.map(function (d) { return [d.id, d.name]; }), state.filters.department, 'All departments') +
      sel('ax-payment', 'Payment', PAY_FILTER.map(function (k) { return [k, PAY_NAMES[k]]; }), state.filters.payment_method, 'All payments') +
      sel('ax-fulfil', 'Fulfilment', [['delivery', 'Delivery'], ['collection', 'Collection']], state.filters.fulfilment, 'Delivery and collection') +
      sel('ax-tz', 'Time zone', ZONES.map(function (z) { return [z, z.replace('_', ' ')]; }), state.tz) +
      '<div class="check ax-compare"><input type="checkbox" id="ax-cmp"' + (state.compare ? ' checked' : '') + '><label for="ax-cmp">Compare with the period before</label></div>' +
      '<div class="btn-row"><button type="submit" class="btn btn--primary btn--sm">Apply</button><button type="button" class="btn btn--secondary btn--sm" id="ax-reset">Reset filters</button></div></form>';
  }
  function filterText() {
    var parts = [], r = range(state.period, state.tz, state.from, state.to);
    parts.push((PERIODS.filter(function (p) { return p[0] === state.period; })[0] || [0, ''])[1] + ' (' + niceDate(r[0]) + (r[0] !== r[1] ? ' – ' + niceDate(r[1]) : '') + ')');
    Object.keys(state.filters).forEach(function (k) { parts.push(k.replace('_', ' ') + ': ' + state.filters[k]); });
    if (Object.keys(state.filters).length) parts.push('Order filters apply to refunds and to payments and attempts on the Financial tab. New accounts, commission and payouts cover the whole shop.');
    if (F.currency && F.currency.code !== 'ZMW') parts.push('amounts converted to ' + F.currency.code + ' at ' + F.currency.rate + ' per K1');
    return parts.join(' · ');
  }
  function skeleton() { return '<div class="ax-grid" aria-hidden="true">' + [1, 2, 3, 4].map(function () { return '<div class="card ax-skeleton"><span></span><span></span><span></span></div>'; }).join('') + '</div>'; }

  function render(arg, q, mine) {
    clearInterval(timer); timer = null;
    ++revision; lastData = null; views = [];
    readState(arg, q);
    return A.rpc('staff_analytics_access').then(function (acc) {
      if (mine !== A.ticket()) return;
      access = acc;
      var allowed = acc.areas || [], tabs = allowed.concat(['reports', 'settings']);
      if (!allowed.length && state.area !== 'settings') {
        A.show('Analytics', '<p class="notice">Your staff roles don\'t include any analytics areas yet. The owner can share areas in Dashboard settings.</p>');
        return;
      }
      if (tabs.indexOf(state.area) === -1) state.area = allowed[0];
      var p = prefs();
      A.show('Analytics', '<div class="ax-root" id="ax-root"><div class="ax-top"><p class="ax-updated" id="ax-updated" aria-live="polite"></p><div class="btn-row">' +
        '<button type="button" class="btn btn--secondary btn--sm" id="ax-refresh">Refresh now</button>' +
        '<label class="visually-hidden" for="ax-view">Saved views</label><select id="ax-view" class="ax-view"><option value="">Saved views…</option></select>' +
        '<button type="button" class="btn btn--secondary btn--sm" id="ax-save-view">Save this view</button>' +
        '<button type="button" class="btn btn--secondary btn--sm" data-ax-export="csv">CSV</button><button type="button" class="btn btn--secondary btn--sm" data-ax-export="xls">Excel</button>' +
        '<button type="button" class="btn btn--secondary btn--sm" data-ax-export="json">JSON</button><button type="button" class="btn btn--secondary btn--sm" data-ax-export="print">Print / PDF</button></div></div>' +
        '<div class="ax-find"><label for="ax-find">Find a figure</label><input id="ax-find" type="search" placeholder="e.g. refunds, late deliveries, best sellers" autocomplete="off"><ul id="ax-find-out" class="ax-find__out" hidden></ul></div>' +
        filterBar(allowed) +
        '<nav class="ax-tabs" aria-label="Analytics areas"><ul>' + tabs.map(function (a) { return '<li><a href="' + e(hrefFor(a)) + '"' + (a === state.area ? ' aria-current="page"' : '') + '>' + e(AREA_NAME[a]) + '</a></li>'; }).join('') + '</ul></nav>' +
        '<h2 class="ax-area-title">' + e(AREA_NAME[state.area]) + (state.period === 'live' ? ' <span class="ax-badge ax-badge--live">Live</span>' : '') + '</h2><p class="pmeta ax-filtertext">' + e(filterText()) + '</p>' +
        '<div id="ax-body">' + skeleton() + '</div><div class="ax-tip" id="ax-tip" role="tooltip" hidden></div>' +
        '<dialog class="ax-dialog" id="ax-dialog" aria-labelledby="ax-dialog-h"><h2 id="ax-dialog-h"></h2><div id="ax-dialog-body"></div><form method="dialog"><button class="btn btn--secondary" type="submit">Close</button></form></dialog></div>');
      bindPage(allowed, mine);
      fillViews();
      return draw(mine).then(function () {
        if (mine !== A.ticket() || state.area === 'reports' || state.area === 'settings') return;
        var every = state.period === 'live' ? 1 : Number(p.refresh) || 0;
        if (every) timer = setInterval(function () { if (mine !== A.ticket()) clearInterval(timer); else if (document.visibilityState === 'visible' && A.$('#ax-root')) draw(mine); else if (!A.$('#ax-root')) clearInterval(timer); }, every * 60000);
      });
    });
  }

  function draw(mine) {
    var request = ++revision;
    setExport(null);
    var body = A.$('#ax-body'); if (!body) return Promise.resolve();
    if (state.area === 'settings') { body.innerHTML = settingsView(access); bindSettings(mine); stamp(); return Promise.resolve(); }
    if (state.area === 'reports') { body.innerHTML = reportsView(access.areas || []); bindReports(mine); stamp(); return Promise.resolve(); }
    return load(state.area, range(state.period, state.tz, state.from, state.to)).then(function (d) {
      if (mine !== A.ticket() || request !== revision || !A.$('#ax-body')) return;
      body.innerHTML = R[state.area](d);
      bindArea();
      A.$('.ax-filtertext').textContent = filterText();
      stamp(d.generated_at);
      setExport(d);
      return true;
    }, function (err) {
      if (mine !== A.ticket() || request !== revision || !A.$('#ax-body')) return;
      body.innerHTML = '<div class="notice" role="alert"><p>' + e((err && err.message) || 'These figures couldn’t be loaded.') + '</p><button type="button" class="btn btn--secondary btn--sm" id="ax-retry">Try again</button></div>';
      A.$('#ax-retry').addEventListener('click', function () { draw(mine); });
    });
  }
  function analyticsTime(at) {
    if (!at) return '';
    return new Date(at).toLocaleString('en-GB', {
      timeZone: state.tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
    });
  }
  function stamp(at) { var el = A.$('#ax-updated'); if (el) el.textContent = 'Last updated ' + analyticsTime(at || new Date().toISOString()) + ' (' + state.tz + ')'; }

  // ---------- Behaviour ----------
  function bindPage(allowed, mine) {
    var form = A.$('#ax-filters');
    A.$('#ax-tz').addEventListener('change', function () {
      var max = todayIn(this.value);
      A.$('#ax-from').max = max;
      A.$('#ax-to').max = max;
    });
    A.$('#ax-period').addEventListener('change', function () { A.$$('.ax-custom').forEach(function (el) { el.hidden = A.$('#ax-period').value !== 'custom'; }); });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = {}, pv = A.$('#ax-province').value, dp = A.$('#ax-department').value, pm = A.$('#ax-payment').value, fu = A.$('#ax-fulfil').value;
      if (pv) f.province = pv; if (dp) f.department = dp; if (pm) f.payment_method = pm; if (fu) f.fulfilment = fu;
      state.filters = f;
      go(state.area, { period: A.$('#ax-period').value, from: A.$('#ax-from').value, to: A.$('#ax-to').value, compare: A.$('#ax-cmp').checked, tz: A.$('#ax-tz').value, filters: f });
    });
    A.$('#ax-reset').addEventListener('click', function () { state.filters = {}; go(state.area, { period: '30d', from: '', to: '', compare: true, tz: 'Africa/Lusaka', filters: {} }); });
    A.$('#ax-refresh').addEventListener('click', function () { if (state.area === 'settings' || state.area === 'reports') return A.route();
      draw(mine).then(function (ok) { if (ok) A.toast('Figures refreshed', 'success'); }); });
    A.$('#ax-save-view').addEventListener('click', function () {
      var name = window.prompt('Name this view (for example "Monthly board figures")');
      if (!name || !name.trim()) return;
      var p = prefs();
      A.rpc('staff_save_analytics_view', { p_name: name.trim().slice(0, 60), p_config: { hash: hrefFor(state.area), kpis: p.kpis, hidden: p.hidden } }).then(function () { A.toast('View saved', 'success'); fillViews(); }, function (err) { A.toast((err && err.message) || 'The view wasn’t saved', 'error'); });
    });
    A.$('#ax-view').addEventListener('change', function () {
      var v = (views || []).filter(function (x) { return String(x.id) === A.$('#ax-view').value; })[0];
      if (!v) return;
      var c = v.config || {}, p = prefs();
      if (Array.isArray(c.kpis)) { p.kpis = c.kpis.filter(function (k) { return KPI[k]; }); p.hidden = (c.hidden || []).filter(function (k) { return KPI[k]; }); savePrefs(p); }
      if (/^#\/analytics\/[a-z_]+(\?[\w=&%.:/+-]*)?$/.test(c.hash || '')) location.hash = c.hash; else A.route();
    });
    A.$$('[data-ax-export]').forEach(function (b) { b.addEventListener('click', function () { exportAs(b.getAttribute('data-ax-export')); }); });
    var root = A.$('#ax-root'), tipEl = A.$('#ax-tip');
    function showTip(t) {
      var text = t.getAttribute('data-tip'); if (!text) return;
      tipEl.textContent = text; tipEl.hidden = false;
      var b = t.getBoundingClientRect(), rb = root.getBoundingClientRect(), w = tipEl.offsetWidth;
      tipEl.style.left = Math.max(0, Math.min(rb.width - w, b.left - rb.left + b.width / 2 - w / 2)) + 'px';
      tipEl.style.top = (b.top - rb.top - tipEl.offsetHeight - 8 < 0 ? b.bottom - rb.top + 8 : b.top - rb.top - tipEl.offsetHeight - 8) + 'px';
    }
    root.addEventListener('pointerover', function (ev) { var t = ev.target.closest && ev.target.closest('[data-tip]'); if (t) showTip(t); });
    root.addEventListener('focusin', function (ev) { var t = ev.target.closest && ev.target.closest('[data-tip]'); if (t) showTip(t); });
    root.addEventListener('pointerout', function (ev) { if (ev.target.closest && ev.target.closest('[data-tip]')) tipEl.hidden = true; });
    root.addEventListener('focusout', function () { tipEl.hidden = true; });
    root.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') tipEl.hidden = true; if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.hasAttribute && ev.target.hasAttribute('data-drill')) { ev.preventDefault(); drill(ev.target); } });
    root.addEventListener('click', function (ev) {
      var t = ev.target;
      var dr = t.closest && t.closest('[data-drill]'); if (dr) { drill(dr); return; }
      var tool = t.closest && t.closest('[data-ax]'); if (tool) { cardTool(tool); return; }
      var leg = t.closest && t.closest('.ax-legend__item'); if (leg) {
        var on = leg.getAttribute('aria-pressed') !== 'true'; leg.setAttribute('aria-pressed', String(on));
        A.$$('svg [data-series="' + leg.getAttribute('data-series') + '"]', leg.closest('.ax-card')).forEach(function (el) { el.classList.toggle('is-off', !on); });
        return;
      }
      var info = t.closest && t.closest('[data-help]'); if (info) { help(info.getAttribute('data-help')); }
    });
    // Find a figure: names and definitions of the figures, and the cards on this tab
    var find = A.$('#ax-find'), out = A.$('#ax-find-out');
    find.addEventListener('input', function () {
      var term = find.value.trim().toLowerCase();
      if (term.length < 2) { out.hidden = true; return; }
      var hits = Object.keys(KPI).filter(function (k) { return allowed.indexOf(KPI[k].area) !== -1 && (KPI[k].name + ' ' + KPI[k].def).toLowerCase().indexOf(term) !== -1; }).map(function (k) { return { text: KPI[k].name + ' (' + AREA_NAME[KPI[k].area] + ')', href: hrefFor(KPI[k].area) }; })
        .concat(A.$$('.ax-card h3').filter(function (h) { return h.textContent.toLowerCase().indexOf(term) !== -1; }).map(function (h) { return { text: h.textContent + ' (this tab)', href: '#' + h.closest('.ax-card').id }; }))
        .concat(allowed.filter(function (a) { return AREA_NAME[a].toLowerCase().indexOf(term) !== -1; }).map(function (a) { return { text: AREA_NAME[a], href: hrefFor(a) }; })).slice(0, 8);
      out.innerHTML = hits.length ? hits.map(function (h) { return '<li><a href="' + e(h.href) + '"' + (h.href.charAt(1) !== '/' ? ' data-local="1"' : '') + '>' + e(h.text) + '</a></li>'; }).join('') : '<li>No matching figure. Try another word.</li>';
      out.hidden = false;
    });
    // The list closes on Escape, or when focus or a click moves elsewhere, so it never covers the filters
    find.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') out.hidden = true; });
    A.$('.ax-find').addEventListener('focusout', function (ev) { if (!ev.relatedTarget || !A.$('.ax-find').contains(ev.relatedTarget)) out.hidden = true; });
    out.addEventListener('click', function (ev) {
      var a = ev.target.closest('a[data-local]'); if (!a) return;
      ev.preventDefault(); var el = document.getElementById(a.getAttribute('href').slice(1)); out.hidden = true;
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.querySelector('h3').setAttribute('tabindex', '-1'); el.querySelector('h3').focus({ preventScroll: true }); }
    });
  }
  function drill(el) {
    var v = el.getAttribute('data-drill'), cardEl = el.closest('.ax-card'), id = cardEl ? cardEl.id : '';
    var key = /dept|department/.test(id) ? 'department' : /geo|prov/.test(id) ? 'province' : /pay/.test(id) ? 'payment_method' : /fulfil/.test(id) ? 'fulfilment' : '';
    if (!key || !/^[a-z0-9_ -]{1,40}$/.test(v)) return;
    var f = Object.assign({}, state.filters); f[key] = v;
    A.toast('Filtered by ' + key.replace('_', ' ') + ': ' + v, 'success');
    go(state.area, { filters: f });
  }
  function help(id) {
    var k = KPI[id], dlg = A.$('#ax-dialog'); if (!k || !dlg) return;
    A.$('#ax-dialog-h').textContent = k.name;
    A.$('#ax-dialog-body').innerHTML = '<p>' + e(k.def) + '</p><p><strong>How it\'s worked out:</strong> <code>' + e(k.formula) + '</code></p><p class="pmeta">Compared with the same number of days just before. Times are in ' + e(state.tz) + '.</p>';
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  function bindArea() {
    var list = A.$('#ax-kpis'); if (!list) return;
    var dragged = null;
    list.addEventListener('dragstart', function (ev) { dragged = ev.target.closest('.ax-kpi'); if (dragged) { dragged.classList.add('is-drag'); ev.dataTransfer.effectAllowed = 'move'; try { ev.dataTransfer.setData('text/plain', dragged.getAttribute('data-kpi')); } catch (err) { /* older browsers */ } } });
    list.addEventListener('dragover', function (ev) {
      if (!dragged) return; ev.preventDefault();
      var over = ev.target.closest('.ax-kpi'); if (!over || over === dragged) return;
      var b = over.getBoundingClientRect(), after = (ev.clientX - b.left) / b.width > 0.5;
      list.insertBefore(dragged, after ? over.nextSibling : over);
    });
    list.addEventListener('dragend', function () {
      if (!dragged) return; dragged.classList.remove('is-drag'); dragged = null;
      var p = prefs(), shown = A.$$('.ax-kpi', list).map(function (li) { return li.getAttribute('data-kpi'); });
      p.kpis = shown.concat(p.kpis.filter(function (k) { return shown.indexOf(k) === -1; })); savePrefs(p);
      A.toast('Layout saved on this device', 'success');
    });
  }
  function cardTool(btn) {
    var cardEl = btn.closest('.ax-card'), what = btn.getAttribute('data-ax'), title = cardEl.querySelector('h3').firstChild.textContent.trim(), name = 'zed-supply-' + title.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + range(state.period, state.tz, state.from, state.to).join('-');
    if (what === 'collapse') { var bodyEl = cardEl.querySelector('.ax-card__body'), open = btn.getAttribute('aria-expanded') === 'true'; bodyEl.hidden = open; btn.setAttribute('aria-expanded', String(!open)); btn.textContent = open ? 'Show' : 'Hide'; return; }
    if (what === 'full') {
      if (document.fullscreenElement) { document.exitFullscreen(); return; }
      if (cardEl.requestFullscreen) cardEl.requestFullscreen().catch(function () { cardEl.classList.toggle('is-full'); }); else cardEl.classList.toggle('is-full');
      return;
    }
    if (what === 'csv') {
      var tb = cardEl.querySelector('table');
      if (!tb) { A.toast('This card has no figures to download', 'error'); return; }
      var rows = A.$$('tr', tb).map(function (tr) { return A.$$('th,td', tr).map(function (c) { return c.textContent.trim(); }); });
      A.csv(name + '.csv', rows[0], rows.slice(1));
      return;
    }
    var s = cardEl.querySelector('.ax-card__body svg:not(.ax-spark)');
    if (!s) { A.toast('This card has no chart to download', 'error'); return; }
    var clone = s.cloneNode(true), src = A.$$('*', s), dst = A.$$('*', clone);
    // Colours come from the page's stylesheet; copy them in so the file looks the same on its own
    src.forEach(function (el, i) { var cs = getComputedStyle(el); ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'fill-opacity', 'font-size', 'font-weight'].forEach(function (p) { dst[i].style.setProperty(p, cs.getPropertyValue(p)); }); });
    var w = s.viewBox.baseVal.width, h = s.viewBox.baseVal.height, bg = solidColour(getComputedStyle(cardEl).backgroundColor);
    clone.removeAttribute('role'); clone.setAttribute('width', w); clone.setAttribute('height', h);
    clone.insertAdjacentHTML('afterbegin', '<rect width="100%" height="100%" fill="' + bg + '"/>');
    // Capture the filters before the asynchronous logo load. Allow room for narrow charts.
    var caption = e('Zed Supply · ' + title + ' · ' + filterText());
    brandLogo().then(function (logo) {
      if (!logo) { A.toast('The Zed Supply logo could not load. Please try the download again.', 'error'); return; }
      var ctx = document.createElement('canvas').getContext('2d');
      ctx.font = 'bold 13px Arial, sans-serif';
      var width = Math.max(w, 210 + Math.ceil(ctx.measureText(title).width)), top = 66;
      clone.setAttribute('x', (width - w) / 2);
      clone.setAttribute('y', top);
      var text = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + (h + top) + '" viewBox="0 0 ' + width + ' ' + (h + top) + '"><title>' + caption + '</title>' +
        '<rect width="100%" height="100%" fill="' + bg + '"/>' +
        '<rect width="100%" height="' + top + '" fill="#fff"/>' +
        '<image href="' + logo + '" x="10" y="8" width="170" height="50"/>' +
        '<text x="196" y="33" dominant-baseline="middle" font-family="Arial, sans-serif" font-size="13" font-weight="700" fill="#0A2A66">' + e(title) + '</text>' +
        new XMLSerializer().serializeToString(clone) + '</svg>';
      if (what === 'svg') { save(new Blob([text], { type: 'image/svg+xml' }), name + '.svg'); return; }
      picture(text, width, h + top, name);
    });
  }
  // Cards are partly see-through glass; a picture needs the colour they show over the page,
  // or the chart comes out washed out (and layered twice beside narrow charts)
  function solidColour(colour) {
    var parse = function (c) { var m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return null; var p = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    var c = parse(colour), page = parse(getComputedStyle(document.body).backgroundColor);
    if (!c) return '#FFFFFF';
    if (!page || page.a < 1) page = { r: 255, g: 255, b: 255, a: 1 };
    var mix = function (k) { return Math.round(c[k] * c.a + page[k] * (1 - c.a)); };
    return 'rgb(' + mix('r') + ', ' + mix('g') + ', ' + mix('b') + ')';
  }
  // The print logo as a data address, so it travels inside downloaded pictures
  var logoData = null;
  function brandLogo() {
    if (logoData) return logoData;
    logoData = new Promise(function (resolve) {
      var im = new Image();
      im.onload = function () {
        try { var cv = document.createElement('canvas'); cv.width = im.naturalWidth; cv.height = im.naturalHeight; cv.getContext('2d').drawImage(im, 0, 0); resolve(cv.toDataURL('image/png')); }
        catch (err) { resolve(null); }
      };
      im.onerror = function () { resolve(null); };
      im.src = '../assets/brand/logo-print.png';
    });
    logoData.then(function (d) { if (!d) logoData = null; });
    return logoData;
  }
  function picture(text, width, height, name) {
    var img = new Image(), scale = 2;
    img.onload = function () {
      var cv = document.createElement('canvas'); cv.width = width * scale; cv.height = height * scale;
      var ctx = cv.getContext('2d'); ctx.scale(scale, scale); ctx.drawImage(img, 0, 0);
      cv.toBlob(function (b) { if (b) save(b, name + '.png'); else A.toast('The picture couldn’t be made in this browser', 'error'); }, 'image/png');
    };
    img.onerror = function () { A.toast('The picture couldn’t be made in this browser', 'error'); };
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(text)));
  }
  function save(blob, name) {
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    A.toast('Downloaded ' + name, 'success');
  }
  // Every list in the figures as rows: section, name, value
  function flatten(obj, prefix, rows) {
    Object.keys(obj || {}).forEach(function (k) {
      var v = obj[k], path = prefix ? prefix + '.' + k : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, path, rows);
      else if (Array.isArray(v)) v.forEach(function (item, i) { if (item && typeof item === 'object') Object.keys(item).forEach(function (f) { rows.push([path, i + 1, f, typeof item[f] === 'object' ? JSON.stringify(item[f]) : item[f]]); }); else rows.push([path, i + 1, '', item]); });
      else rows.push([path, '', '', v]);
    });
    return rows;
  }
  function exportAs(kind) {
    if (kind === 'print') { window.print(); return; }
    if (!lastData) { A.toast('Open a tab with figures first', 'error'); return; }
    var r = lastData.report ? lastData.period : [lastData.from, lastData.to], base = 'zed-supply-' + (lastData.report ? 'report' : state.area) + '-' + r[0] + '-to-' + r[1];
    var meta = { generated: new Date().toISOString(), period: r, time_zone: state.tz, filters: state.filters, currency: 'ZMW (records); amounts in files are not converted' };
    if (kind === 'json') { save(new Blob([JSON.stringify({ meta: meta, data: lastData.report ? Object.fromEntries(lastData.parts) : lastData }, null, 2)], { type: 'application/json' }), base + '.json'); return; }
    var rows = lastData.report ? [].concat.apply([], lastData.parts.map(function (p) { return flatten(p[1], p[0], []); })) : flatten(lastData, state.area, []);
    if (kind === 'xls') {
      // A spreadsheet Excel opens directly (SpreadsheetML), values as numbers where they are numbers
      var cell = function (v) { var n = typeof v === 'number' || (/^-?\d+(\.\d+)?$/.test(String(v)) && String(v).length < 16); return '<Cell><Data ss:Type="' + (n ? 'Number' : 'String') + '">' + e(v == null ? '' : v) + '</Data></Cell>'; };
      var xml = '<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="brand"><Font ss:Bold="1" ss:Size="16" ss:Color="#0A2A66"/></Style></Styles><Worksheet ss:Name="Figures"><Table>' +
        // Who it's from and what it covers, above the figures
        '<Row><Cell ss:StyleID="brand"><Data ss:Type="String">Zed Supply</Data></Cell></Row>' +
        '<Row>' + cell('Analytics ' + (lastData.report ? 'report' : state.area.replace(/_/g, ' ')) + ', ' + r[0] + ' to ' + r[1] + ' (' + state.tz + ') · ' + filterText()) + '</Row>' +
        '<Row>' + cell('Downloaded ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC') + '</Row><Row></Row>' +
        '<Row>' + ['Section', 'Row', 'Field', 'Value'].map(cell).join('') + '</Row>' + rows.map(function (rw) { return '<Row>' + rw.map(cell).join('') + '</Row>'; }).join('') + '</Table></Worksheet></Workbook>';
      save(new Blob([xml], { type: 'application/vnd.ms-excel' }), base + '.xls'); return;
    }
    A.csv(base + '.csv', ['Section', 'Row', 'Field', 'Value'], rows);
  }
  var views = [];
  function fillViews() {
    var mine = A.ticket();
    A.rpc('staff_analytics_views').then(function (list) {
      if (mine !== A.ticket()) return;
      views = list || [];
      var sel = A.$('#ax-view'); if (sel) sel.innerHTML = '<option value="">Saved views…</option>' + views.map(function (v) { return '<option value="' + e(v.id) + '">' + e(v.name) + '</option>'; }).join('');
      var box = A.$('#ax-views-list');
      if (box) {
        box.innerHTML = views.length ? '<ul class="admin-list">' + views.map(function (v) { return '<li>' + e(v.name) + ' <button type="button" class="link-btn link-btn--danger" data-del-view="' + e(v.id) + '">Delete<span class="visually-hidden"> ' + e(v.name) + '</span></button></li>'; }).join('') + '</ul>' : C.empty('No saved views yet. Choose filters, then “Save this view”.');
        A.$$('[data-del-view]', box).forEach(function (b) { b.addEventListener('click', function () { A.rpc('staff_delete_analytics_view', { p_id: Number(b.getAttribute('data-del-view')) }).then(function () { A.toast('View deleted', 'success'); fillViews(); }); }); });
      }
    }, function () { /* saved views are optional; the page works without them */ });
  }
  function bindReports(mine) {
    var form = A.$('#ax-report');
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var list = A.$$('input[type="checkbox"]:checked', form).map(function (c) { return c.value; }), st = form.querySelector('[role="status"]');
      if (!list.length) { st.className = 'form-status is-error'; st.textContent = 'Tick at least one area.'; return; }
      st.className = 'form-status'; st.textContent = '';
      var pending = buildReport(list, mine), request = revision;
      pending.then(function () { if (mine !== A.ticket() || request !== revision) return; A.$$('[data-ax-export]', A.$('#ax-report-out')).forEach(function (b) { b.addEventListener('click', function () { exportAs(b.getAttribute('data-ax-export')); }); }); },
        function (err) { if (mine !== A.ticket() || request !== revision) return; st.className = 'form-status is-error'; st.textContent = (err && err.message) || 'The report couldn’t be built.'; A.$('#ax-report-out').innerHTML = ''; });
    });
  }
  function bindSettings(mine) {
    var order = A.$('#ax-order');
    function saveOrder() {
      var p = prefs(); p.kpis = A.$$('li', order).map(function (li) { return li.getAttribute('data-kpi'); });
      p.hidden = A.$$('li', order).filter(function (li) { return !li.querySelector('input').checked; }).map(function (li) { return li.getAttribute('data-kpi'); });
      savePrefs(p);
    }
    order.addEventListener('change', function () { saveOrder(); A.toast('Saved on this device', 'success'); });
    order.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-move]'); if (!b) return;
      var li = b.closest('li'), dir = Number(b.getAttribute('data-move')), sib = dir < 0 ? li.previousElementSibling : li.nextElementSibling;
      if (!sib) return;
      order.insertBefore(li, dir < 0 ? sib : sib.nextSibling); saveOrder();
      A.$$('li', order).forEach(function (x, i, all) { x.querySelector('[data-move="-1"]').disabled = i === 0; x.querySelector('[data-move="1"]').disabled = i === all.length - 1; });
      b.disabled ? li.querySelector('[data-move="' + (-dir) + '"]').focus() : b.focus();
    });
    A.$('#ax-kpi-reset').addEventListener('click', function () { var p = prefs(); p.kpis = DEFAULT_KPIS.slice(); p.hidden = []; savePrefs(p); draw(mine); A.toast('Standard layout restored', 'success'); });
    A.$('#ax-display').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var p = prefs(), st = ev.target.querySelector('[role="status"]'), cur = A.$('#ax-cur').value, rate = Number(A.$('#ax-rate').value);
      if (cur !== 'ZMW' && !(rate > 0)) { st.className = 'form-status is-error'; st.textContent = 'Enter how much 1 ZMW is in ' + cur + '.'; return; }
      p.currency = cur; p.rate = cur === 'ZMW' ? 1 : rate; p.refresh = Number(A.$('#ax-auto').value) || 0; savePrefs(p); applyCurrency(p);
      st.className = 'form-status is-success'; st.textContent = 'Saved on this device.';
    });
    A.$$('[data-save-access]').forEach(function (b) {
      b.addEventListener('click', function () {
        var row = b.closest('tr'), area = b.getAttribute('data-save-access'), roles = A.$$('.ax-acc:checked', row).map(function (c) { return c.value; });
        b.disabled = true;
        A.rpc('staff_set_analytics_access', { p_area: area, p_roles: roles }).then(function () { A.toast(AREA_NAME[area] + ': access saved', 'success'); },
          function (err) { A.toast((err && err.message) || 'Access wasn’t saved', 'error'); }).then(function () { b.disabled = false; });
      });
    });
    var tf = A.$('#ax-target');
    if (tf) {
      var list = function () {
        A.rpc('staff_analytics_targets').then(function (t) {
          var box = A.$('#ax-target-list'); if (!box) return;
          box.innerHTML = (t || []).length ? table(['Month', 'Figure', 'Target'], t.map(function (x) { return [new Date(x.month + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), { sales: 'Sales', orders: 'Orders', new_customers: 'New buyers' }[x.metric], x.metric === 'sales' ? F.money(x.target) : F.num(x.target)]; })) : C.empty('No targets yet.');
        }, function (err) { var box = A.$('#ax-target-list'); if (box) box.innerHTML = '<p class="form-status is-error">' + e(err.message) + '</p>'; });
      };
      list();
      tf.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var st = tf.querySelector('[role="status"]'), v = A.$('#ax-t-value').value;
        A.rpc('staff_set_analytics_target', { p_metric: A.$('#ax-t-metric').value, p_month: A.$('#ax-t-month').value + '-01', p_target: v === '' ? null : Number(v) }).then(function () {
          st.className = 'form-status is-success'; st.textContent = v === '' ? 'Target removed.' : 'Target saved.'; list();
        }, function (err) { st.className = 'form-status is-error'; st.textContent = (err && err.message) || 'The target wasn’t saved.'; });
      });
    }
  }

  // Analytics sits after the dashboard in the admin menu
  var def = { id: 'analytics', title: 'Analytics', render: render };
  var at = A.sections.map(function (s) { return s.id; }).indexOf('dashboard');
  A.sections.splice(at === -1 ? A.sections.length : at + 1, 0, def);
  A.analytics = { range: range, insights: insights, KPI: KPI, hrefFor: hrefFor, readState: readState, state: function () { return state; } };
})();
