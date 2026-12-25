// Statistics, formatting and charts behind the admin analytics (js/admin-charts.js), and the
// analytics page's period ranges and insights (js/admin-analytics.js)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync('js/admin-charts.js', 'utf8'), sandbox);
const S = sandbox.window.ZSStats, C = sandbox.window.ZSCharts, F = sandbox.window.ZSFormat;

test('summary statistics match hand-worked figures', () => {
  const v = [2, 4, 4, 4, 5, 5, 7, 9];
  assert.equal(S.sum(v), 40);
  assert.equal(S.mean(v), 5);
  assert.equal(S.median(v), 4.5);
  assert.equal(S.quantile(v, 0.25), 4);
  assert.equal(S.quantile(v, 0.75), 5.5);
  assert.ok(Math.abs(S.stddev(v) - 2.13809) < 1e-4, 'sample standard deviation');
  assert.equal(S.mean([]), null);
  assert.equal(S.median([]), null);
  assert.equal(S.stddev([3]), 0);
  assert.equal(S.mean(['3', null, 'x', 5]), 4, 'ignores values that are not numbers');
});

test('percentage change and comparisons', () => {
  assert.equal(S.change(120, 100), 20);
  assert.equal(S.change(50, 100), -50);
  assert.equal(S.change(5, 0), null, 'no change against nothing');
  assert.equal(S.change(null, 4), null);
  assert.equal(S.change(-5, -10), 50);
});

test('moving average, forecast, anomalies and correlation', () => {
  assert.deepEqual(Array.from(S.movingAverage([1, 2, 3, 4, 5], 3)), [null, null, 2, 3, 4]);
  const f = S.forecast([10, 20, 30, 40], 2);
  assert.equal(f.slope, 10);
  assert.equal(f.r2, 1);
  assert.deepEqual(Array.from(f.points.map(p => p.value)), [50, 60]);
  assert.equal(f.points[0].low, 50, 'a perfect fit has no spread');
  assert.equal(S.forecast([1, 2], 3), null, 'too few points');
  assert.ok(S.forecast([5, 3, 1], 3).points.every(p => p.value >= 0 && p.low >= 0), 'never below zero');
  const odd = S.anomalies([10, 11, 9, 10, 12, 10, 11, 9, 10, 95], 2.5);
  assert.equal(odd.length, 1); assert.equal(odd[0].i, 9);
  assert.deepEqual(Array.from(S.anomalies([1, 2, 3], 2)), [], 'needs a week of points');
  assert.equal(S.correlation([1, 2, 3, 4], [2, 4, 6, 8]), 1);
  assert.equal(S.correlation([1, 2, 3, 4], [8, 6, 4, 2]), -1);
  assert.equal(S.correlation([1, 1, 1], [1, 2, 3]), null);
  assert.ok(Math.abs(S.proportionMargin(0.5, 100) - 9.8) < 1e-9);
});

test('formatting in kwacha, other currencies, percentages and hours', () => {
  F.currency = { code: 'ZMW', symbol: 'K', rate: 1 };
  assert.equal(F.money(1234.5), 'K1,234.50');
  assert.equal(F.money(-20), '−K20');
  assert.equal(F.money(null), '–');
  assert.equal(F.short(12500, true), 'K13k');
  assert.equal(F.short(2500000, true), 'K2.5m');
  assert.equal(F.pct(12.34), '12.3%');
  assert.equal(F.pct(10), '10%');
  assert.equal(F.hours(0.5), '30 min');
  assert.equal(F.hours(30), '30 h');
  assert.equal(F.hours(72), '3 days');
  F.currency = { code: 'USD', symbol: 'US$', rate: 0.04 };
  assert.equal(F.money(1000), 'US$40');
  F.currency = { code: 'ZMW', symbol: 'K', rate: 1 };
  assert.equal(F.esc('<b a="1">'), '&lt;b a=&quot;1&quot;&gt;');
});

const SERIES = { label: 'Sales', labels: ['1 Jan', '2 Jan', '3 Jan'], format: 'money', series: [{ name: 'Sales', values: [100, 250, 175] }, { name: 'Before', values: [80, 90, 100], dashed: true }] };

test('every chart is labelled for screen readers and carries its figures as a table', () => {
  const charts = {
    line: C.line(SERIES),
    bars: C.bars({ label: 'Orders', labels: ['A', 'B'], series: [{ name: 'Orders', values: [3, 5] }] }),
    stacked: C.bars({ label: 'Mix', labels: ['A', 'B'], stacked: true, series: [{ name: 'x', values: [1, 2] }, { name: 'y', values: [3, 4] }] }),
    ranking: C.bars({ label: 'Top', horizontal: true, labels: ['A', 'B'], series: [{ name: 'Units', values: [9, 4] }] }),
    donut: C.donut({ label: 'Share', items: [{ label: 'Cash', value: 3 }, { label: 'Card', value: 1 }] }),
    heatmap: C.heatmap({ label: 'Busy', cells: [{ dow: 1, hour: 9, n: 4 }, { dow: 5, hour: 18, n: 2 }] }),
    waterfall: C.waterfall({ label: 'Build-up', format: 'money', steps: [{ label: 'Items', value: 100 }, { label: 'Vouchers', value: -10 }, { label: 'Net', total: true }] }),
    treemap: C.treemap({ label: 'Parts', items: [{ label: 'A', value: 5 }, { label: 'B', value: 3 }, { label: 'C', value: 1 }] }),
    map: C.provinceMap({ label: 'Provinces', metric: 'sales', provinces: [{ id: 'lusaka', name: 'Lusaka', sales: 500 }, { id: 'western', name: 'Western', sales: 20 }] })
  };
  Object.entries(charts).forEach(([name, html]) => {
    assert.match(html, /<svg[^>]+role="img"[^>]+aria-label="[^"]+"/, name + ' is labelled');
    assert.match(html, /<table>/, name + ' has its figures as a table');
    assert.doesNotMatch(html, /NaN|undefined/, name + ' has no broken numbers');
  });
  assert.match(charts.line, /is-dashed/, 'the comparison line is dashed');
  assert.match(charts.line, /data-tip="1 Jan: Sales K100 · Before K80"/);
  assert.match(charts.donut, /Cash is the largest at 75%/);
  assert.match(charts.waterfall, /ending at K90/);
  assert.match(charts.map, /not to scale/);
  assert.match(charts.heatmap, /busiest on Mon at 9:00/);
});

test('charts with nothing to show say so instead of drawing empty axes', () => {
  assert.match(C.line({ labels: [], series: [] }), /admin-empty/);
  assert.match(C.bars({ labels: [], series: [] }), /admin-empty/);
  assert.match(C.donut({ items: [{ label: 'x', value: 0 }] }), /admin-empty/);
  assert.match(C.funnel({ steps: [{ label: 'Placed', value: 0 }] }), /admin-empty/);
  assert.match(C.heatmap({ cells: [] }), /admin-empty/);
  assert.match(C.box({ stats: { n: 0 } }), /admin-empty/);
  assert.match(C.scatter({ points: [{ x: 1, y: 1 }] }), /Not enough/);
  assert.match(C.gauge({ value: 5, target: null }), /No target set/);
  assert.equal(C.spark([1]), '');
});

test('labels from the shop are escaped inside charts', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const html = [
    C.bars({ label: evil, labels: [evil], horizontal: true, series: [{ name: evil, values: [1] }] }),
    C.donut({ label: evil, items: [{ label: evil, value: 1 }] }),
    C.treemap({ items: [{ label: evil, value: 4 }] }),
    C.scatter({ points: [{ label: evil, x: 1, y: 2 }, { label: 'b', x: 2, y: 3 }], xLabel: evil, yLabel: 'y' })
  ].join('');
  assert.doesNotMatch(html, /<img/);
});

test('funnel, gauge, box plot and cohort read correctly', () => {
  const f = C.funnel({ steps: [{ label: 'Placed', value: 4 }, { label: 'Confirmed', value: 2 }, { label: 'Delivered', value: 1 }] });
  assert.match(f, /Confirmed: 2 \(50% of the first step, 50% of the step before\)/);
  assert.match(f, /Delivered: 1 \(25% of the first step, 50% of the step before\)/);
  assert.match(C.gauge({ label: 'Target', value: 75, target: 100 }), /75%/);
  const box = C.box({ format: 'money', stats: { n: 4, min: 100, q1: 150, median: 450, q3: 500, p90: 500, max: 500, mean: 348.75, stddev: 180, mode: 500 } });
  assert.match(box, /median K450/);
  const cohort = C.cohort([{ month: '2026-01-01', size: 4, retained: [4, 2, null] }]);
  assert.match(cohort, /2 of 4 ordered \(50%\)/);
  assert.match(cohort, /is-future/);
});

test('analytics page: period ranges, address round trip and insights', () => {
  const store = {};
  const box = {
    window: { ZSStats: S, ZSCharts: C, ZSFormat: F, ZSAdmin: { sections: [{ id: 'dashboard' }, { id: 'orders' }] } },
    localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } },
    URLSearchParams, Intl, Date, location: { hash: '' }
  };
  vm.runInNewContext(fs.readFileSync('js/admin-analytics.js', 'utf8'), box);
  const A = box.window.ZSAdmin, X = A.analytics;
  assert.deepEqual(A.sections.map(s => s.id), ['dashboard', 'analytics', 'orders'], 'analytics sits after the dashboard');
  const tz = 'Africa/Lusaka', today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  assert.deepEqual(Array.from(X.range('today', tz)), [today, today]);
  const week = X.range('7d', tz); assert.equal((new Date(week[1]) - new Date(week[0])) / 864e5, 6);
  const lm = X.range('last_month', tz); assert.match(lm[0], /-01$/);
  assert.equal(new Date(lm[1] + 'T12:00:00Z').getUTCDate(), new Date(Date.UTC(+lm[1].slice(0, 4), +lm[1].slice(5, 7), 0)).getUTCDate(), 'ends on the last day of the month');
  assert.deepEqual(Array.from(X.range('custom', tz, '2026-03-01', '2026-02-01')), ['2026-02-01', '2026-02-01'], 'a reversed custom range is put right');
  assert.equal(X.range('custom', tz, '2026-03-01', '2999-01-01')[1], today, 'never past today');
  assert.deepEqual(Array.from(X.range('custom', tz, '2025-13-40', '2025-02-29')), Array.from(X.range('30d', tz)));
  const all = X.range('all', tz); assert.equal((new Date(all[1]) - new Date(all[0])) / 864e5, 1829, 'five years at most, as the server allows');

  X.readState('sales', new URLSearchParams('p=custom&from=2026-01-01&to=2026-01-31&province=lusaka&department=%3Cx%3E&cmp=0&tz=Mars/Base'));
  const st = X.state();
  assert.equal(st.filters.province, 'lusaka');
  assert.equal(st.filters.department, undefined, 'unsafe filter values are dropped');
  assert.equal(st.tz, 'Africa/Lusaka', 'unknown time zones fall back to Lusaka');
  assert.equal(X.hrefFor('orders'), '#/analytics/orders?p=custom&from=2026-01-01&to=2026-01-31&cmp=0&province=lusaka');

  X.readState('overview', new URLSearchParams(''));
  const ins = X.insights({ unit: 'day', kpis: { sales: { cur: 2000, pre: 1000 }, refunds: { cur: 300, pre: 100 }, orders: { cur: 3, pre: 1 } }, series: [], snapshot: { out_of_stock: 2, low_stock: 5 }, targets: { sales: 4000 } });
  const text = ins.map(i => i.text).join(' | ');
  assert.match(text, /Sales rose 100% to K2,000/);
  assert.ok(ins.find(i => /Refunds rose/.test(i.text)).tone === 'bad', 'more refunds is bad news');
  assert.doesNotMatch(text, /Orders rose/, 'tiny counts are not called a trend');
  assert.match(text, /50% of the target/);
  assert.match(text, /2 active listings are out of stock and 5 running low/);
  assert.match(X.insights({ kpis: {}, series: [], snapshot: {} })[0].text, /No big changes/);
});

test('the admin preview stays off on the published sites and without ?preview=1', () => {
  const run = (hostname, search) => {
    const store = {}, settings = { api: { enabled: false, url: '', key: '' } };
    const native = () => 'native';
    const box = {
      window: { ZS_CATALOGUE: { settings }, fetch: native }, location: { hostname, search, origin: 'http://' + hostname },
      sessionStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
      document: { addEventListener() {} }, URLSearchParams, btoa: s => Buffer.from(s, 'binary').toString('base64'), Response: class {}, Date, JSON
    };
    vm.runInNewContext(fs.readFileSync('js/admin-preview.js', 'utf8'), box);
    return { api: settings.api, fetchReplaced: box.window.fetch !== native, store };
  };
  for (const host of ['nindejr.github.io', 'zedsupply-staging.pages.dev']) {
    const r = run(host, '?preview=1');
    assert.equal(r.api.enabled, false, host + ' keeps its own settings');
    assert.deepEqual(Object.keys(r.store), [], host + ' stores nothing');
    assert.equal(r.fetchReplaced, false, host + ' talks to its real backend');
  }
  assert.equal(run('127.0.0.1', '').api.enabled, false, 'local, but not asked for');
  const on = run('127.0.0.1', '?preview=1&role=finance');
  assert.equal(on.api.enabled, true);
  assert.match(on.api.url, /^https:\/\/admin-preview\.supabase\.co$/);
  assert.equal(on.store['zs-admin-preview'], 'finance');
  assert.equal(on.fetchReplaced, true);
});
