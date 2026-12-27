/* Zed Supply — Store insights in the Seller Centre (#/insights). js/backend-ui.js loads this file,
   and the chart builder js/admin-charts.js before it, the first time a seller opens the page.
   The figures come from the seller_insights database function (migration 049): orders, returns,
   reviews, stock and payouts the shop already holds. Nothing here tracks buyers.
   Every value from the server is escaped before it reaches the page. */
(function () {
  'use strict';

  var PRESETS = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last 12 months'], ['custom', 'Choose dates']];
  var LEVELS = { good: 'Good', fair: 'Fair', at_risk: 'At risk' };

  function today() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lusaka' }); }
  function shift(day, by) { var d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + by); return d.toISOString().slice(0, 10); }
  function validDay(v) { return /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !isNaN(new Date(v + 'T12:00:00Z')); }

  // The period from the address (?days=30, or ?from=…&to=…), else the last 30 days
  function range(query) {
    var end = today(), days = query.get('days'), from = query.get('from'), to = query.get('to');
    if (validDay(from) && validDay(to)) return { preset: 'custom', from: from, to: to };
    var n = ['7', '30', '90', '365'].indexOf(days) !== -1 ? Number(days) : 30;
    return { preset: String(n), from: shift(end, 1 - n), to: end };
  }

  function mount(root, data, o) {
    var esc = o.esc, kw = o.kwacha, S = window.ZSStats, C = window.ZSCharts;
    var cur = (data.kpis && data.kpis.cur) || {}, pre = (data.kpis && data.kpis.pre) || {};
    var money = function (v) { return v == null ? '–' : kw(Number(v)); };
    var count = function (v) { return v == null ? '–' : Number(v).toLocaleString('en-US'); };
    var pct = function (v) { return v == null ? '–' : String(Number(v)).replace(/\.0$/, '') + '%'; };
    var day = function (d) { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); };
    var label = function (b) { return data.unit === 'month' ? new Date(b + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : (data.unit === 'week' ? 'Week of ' : '') + day(b); };

    // A tile: the figure, the same number of days before it, and the change (red when it's worse).
    // Rates change by percentage points; other figures by percent, or just up or down from zero.
    function tile(name, key, fmt, worseUp, hint, points, from) {
      var a = (from || cur)[key], b = (from ? from.pre : pre)[key], before = 'the previous ' + esc(String(data.days)) + ' days', prev;
      if (a == null || b == null) prev = 'Nothing to compare with in ' + before;
      else if (Number(a) === Number(b)) prev = 'Same as ' + before;
      else {
        var up = Number(a) > Number(b), by = points ? Math.abs(Math.round((a - b) * 10) / 10) + ' points' : Number(b) === 0 ? (up ? 'up' : 'down') : Math.abs(Math.round(S.change(a, b) * 10) / 10) + '%';
        prev = '<span class="si-delta ' + (up === !!worseUp ? 'is-bad' : 'is-good') + '">' + (up ? '▲ ' : '▼ ') + esc(by) + '</span> on ' + before + ' (' + esc(fmt(b)) + ')';
      }
      return '<li class="si-kpi"><span class="si-kpi__name">' + esc(name) + '</span><strong class="si-kpi__value">' + esc(fmt(a)) + '</strong>' +
        '<span class="si-kpi__prev">' + prev + '</span>' + (hint ? '<span class="si-kpi__hint">' + esc(hint) + '</span>' : '') + '</li>';
    }
    function list(rows, empty, line) {
      return rows && rows.length ? '<ul class="orders si-list">' + rows.map(line).join('') + '</ul>' : '<p class="pmeta">' + esc(empty) + '</p>';
    }
    function productLink(p) { return '<a href="#/product/' + encodeURIComponent(p.product_id) + '"><strong>' + esc(p.title || p.product_id) + '</strong></a>'; }
    var stockText = function (s) { return s == null ? 'stock not counted' : count(s) + ' in stock'; };

    var series = data.series || [], labels = series.map(function (s) { return label(s.b); });
    var stores = o.stores || [];
    var picker = stores.length > 1 ? '<nav class="si-stores" aria-label="Your stores"><ul class="chips">' + stores.map(function (s) {
      return '<li><a class="chip" href="#/insights/' + encodeURIComponent(s.seller_id) + '"' + (s.seller_id === o.sid ? ' aria-current="page"' : '') + '>' + esc(s.seller_id) + '</a></li>';
    }).join('') + '</ul></nav>' : '';
    var perf = data.performance || {}, pay = data.payouts, rev = data.reviews || {}, lst = data.listings || {};

    // Views and baskets (migration 050): anonymous daily totals, counted from counting_since
    var tr = o.traffic, trafficHTML = '';
    if (tr && tr.kpis) {
      var tc = Object.assign({ pre: tr.kpis.pre || {} }, tr.kpis.cur || {}), ts = tr.series || [];
      var since = tr.counting_since ? 'Counting began on ' + day(tr.counting_since) + (tr.counting_since > data.from ? ', so earlier days show none' : '') + '. ' : 'Nothing has been counted yet. ';
      trafficHTML =
        '<section class="card si-card si-card--wide" id="si-traffic" aria-labelledby="si-traffic-title"><h2 id="si-traffic-title">Views and baskets</h2>' +
          '<p class="pmeta">How often your listings were opened and added to a basket. We count one view and one basket addition per item per internet connection each day (Zambian time). People sharing a connection may count as one. We exclude signed-in members of your store team and Zed Supply staff. ' + esc(since) + 'No names or cookies are involved.</p>' +
          '<ul class="si-kpis">' + tile('Views', 'views', count, false, null, false, tc) + tile('Added to basket', 'baskets', count, false, null, false, tc) +
            tile('Views that became a basket', 'basket_rate', pct, false, null, true, tc) + tile('Views that became an order', 'order_rate', pct, false, null, true, tc) + '</ul>' +
          '<div class="si-split"><div><h3>From view to order</h3>' + C.funnel({ steps: [{ label: 'Viewed', value: tc.views }, { label: 'Added to basket', value: tc.baskets }, { label: 'Ordered', value: tc.orders }] }) + '</div>' +
          '<div><h3>Views over time</h3>' + C.line({ label: 'Views over time', width: (root.clientWidth || 0) >= 900 ? 700 : C.width, labels: ts.map(function (x) { return label(x.b); }), series: [
            { name: 'Views', values: ts.map(function (x) { return Number(x.views); }), area: true },
            { name: 'Added to basket', values: ts.map(function (x) { return Number(x.baskets); }) }] }) + '</div></div>' +
          ((tr.products || []).length ? '<h3>By item</h3><div class="cmp" role="region" tabindex="0" aria-label="Views by item (scrolls sideways)"><table><caption class="visually-hidden">Views, baskets and orders by item</caption>' +
            '<thead><tr><th scope="col">Item</th><th scope="col">Views</th><th scope="col">Added to basket</th><th scope="col">Orders</th><th scope="col">Views that became an order</th></tr></thead><tbody>' +
            tr.products.map(function (p) { return '<tr><th scope="row">' + productLink(p) + '</th><td>' + count(p.views) + '</td><td>' + count(p.baskets) + '</td><td>' + count(p.orders) + '</td><td>' + esc(pct(p.order_rate)) + '</td></tr>'; }).join('') +
            '</tbody></table></div>' : '') +
        '</section>';
    }

    root.innerHTML =
      '<p class="si-lead"><strong>' + esc(data.store ? data.store.name : o.sid) + '</strong> · ' + esc(day(data.from)) + ' to ' + esc(day(data.to)) +
        '. Figures from your orders, returns, reviews and stock. Zed Supply doesn\'t track who browses your store.</p>' + picker +
      '<form class="form form--card si-period" id="si-period"><div class="field"><label for="si-preset">Period</label><select id="si-preset">' +
        PRESETS.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === o.preset ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select></div>' +
        '<div class="field si-custom"' + (o.preset === 'custom' ? '' : ' hidden') + '><label for="si-from">From</label><input id="si-from" type="date" max="' + today() + '" value="' + esc(data.from) + '"></div>' +
        '<div class="field si-custom"' + (o.preset === 'custom' ? '' : ' hidden') + '><label for="si-to">To</label><input id="si-to" type="date" max="' + today() + '" value="' + esc(data.to) + '"></div>' +
        '<button class="btn btn--primary" type="submit">Show</button><p class="form-status" role="status" tabindex="-1"></p></form>' +
      '<h2 class="visually-hidden">Headline figures</h2><ul class="si-kpis">' +
        tile('Net sales', 'net_sales', money, false, 'Paid sales less refunds') + tile('Sales', 'sales', money) +
        tile('Not yet paid', 'unpaid', money, true) + tile('Refunds', 'refunds', money, true) +
        tile('Orders', 'orders', count) + tile('Items sold', 'units', count) + tile('Average order', 'avg_order', money) +
        tile('Buyers', 'buyers', count) + tile('Cancelled orders', 'cancel_rate', pct, true, null, true) + tile('Items returned', 'return_rate', pct, true, null, true) + '</ul>' +
      '<div class="si-grid">' +
        '<section class="card si-card si-card--wide" id="si-trend" aria-labelledby="si-trend-title"><h2 id="si-trend-title">Sales over time</h2>' +
          '<p class="pmeta">By the day each order was placed' + (data.unit === 'day' ? '' : ', grouped by ' + esc(data.unit)) + '. Paid is the part already paid for.</p>' +
          C.line({ label: 'Sales over time', labels: labels, format: 'money', width: (root.clientWidth || 0) >= 700 ? C.wide : C.width, series: [
            { name: 'Sales', values: series.map(function (s) { return Number(s.sales); }), area: true },
            { name: 'Paid', values: series.map(function (s) { return Number(s.paid); }) }] }) + '</section>' +
        trafficHTML +
        '<section class="card si-card" aria-labelledby="si-orders-title"><h2 id="si-orders-title">Orders</h2>' +
          C.bars({ label: 'Orders', labels: labels, series: [{ name: 'Orders', values: series.map(function (s) { return Number(s.orders); }) }] }) + '</section>' +
        '<section class="card si-card" aria-labelledby="si-top-title"><h2 id="si-top-title">Best sellers</h2>' +
          ((data.top || []).length ? C.bars({ label: 'Best sellers by sales', horizontal: true, format: 'money', labels: data.top.map(function (t) { return t.title || t.product_id; }),
            series: [{ name: 'Sales', values: data.top.map(function (t) { return Number(t.sales); }) }] }) : '') +
          list(data.top, 'No sales in this period.', function (t) {
            return '<li class="order-row"><span>' + productLink(t) + '<br><span class="pmeta">' + count(t.units) + ' sold on ' + count(t.orders) + ' order' + (Number(t.orders) === 1 ? '' : 's') + ' · ' + esc(stockText(t.stock)) + '</span></span><span>' + esc(money(t.sales)) + '</span></li>';
          }) + '</section>' +
        '<section class="card si-card" aria-labelledby="si-slow-title"><h2 id="si-slow-title">In stock, not selling</h2>' +
          '<p class="pmeta">Live listings with stock and no sales in this period. A better photo, a clearer title or a price check can help.</p>' +
          list(data.slow, 'Every live listing sold at least once in this period.', function (p) {
            return '<li class="order-row"><span>' + productLink(p) + '<br><span class="pmeta">' + esc(stockText(p.stock)) + ' · ' + esc(money(p.price)) + '</span></span></li>';
          }) + '</section>' +
        '<section class="card si-card" aria-labelledby="si-low-title"><h2 id="si-low-title">Running low</h2>' +
          '<p class="pmeta">Live listings with 3 or fewer left. Restock before they sell out.</p>' +
          list(data.low_stock, 'Nothing is running low.', function (p) {
            return '<li class="order-row"><span>' + productLink(p) + '</span><span class="badge">' + esc(count(p.stock)) + ' left</span></li>';
          }) +
          '<p class="pmeta">Listings: ' + count(lst.active) + ' live · ' + count(lst.out_of_stock) + ' sold out · ' + count(lst.paused) + ' paused · ' + count(lst.pending) + ' waiting for review</p></section>' +
        '<section class="card si-card" aria-labelledby="si-perf-title"><h2 id="si-perf-title">Store performance</h2>' +
          '<p class="si-score"><strong>' + esc(perf.score == null ? '–' : String(perf.score)) + '</strong> out of 100 · <span class="badge si-level si-level--' + esc(perf.level || 'none') + '">' + esc(LEVELS[perf.level] || 'Not rated') + '</span></p>' +
          '<p class="pmeta">Over the last 90 days, whatever period you choose above.</p><dl class="totals">' +
            '<div><dt>Orders</dt><dd>' + count(perf.orders_90d) + '</dd></div><div><dt>Cancelled</dt><dd>' + count(perf.cancelled) + '</dd></div>' +
            '<div><dt>Sent after 48 hours</dt><dd>' + count(perf.late_dispatch) + '</dd></div><div><dt>Complaints upheld</dt><dd>' + count(perf.upheld_complaints) + '</dd></div>' +
            '<div><dt>Average reply to offers</dt><dd>' + (perf.reply_hours == null ? '–' : esc(String(perf.reply_hours)) + ' h') + '</dd></div></dl>' +
          '<p class="pmeta">Reviews in this period: ' + count(rev.n) + (rev.average == null ? '' : ', averaging ' + esc(String(rev.average)) + ' stars') + '.</p></section>' +
        (pay ? '<section class="card si-card" aria-labelledby="si-pay-title"><h2 id="si-pay-title">Payouts</h2><dl class="totals">' +
            '<div><dt>Held until delivery is confirmed</dt><dd>' + esc(money(pay.held)) + '</dd></div><div><dt>Due to you</dt><dd>' + esc(money(pay.due)) + '</dd></div>' +
            '<div><dt>Paid to you in this period</dt><dd>' + esc(money(pay.paid)) + '</dd></div><div><dt>Zed Supply commission in this period</dt><dd>' + esc(money(pay.commission)) + '</dd></div></dl></section>' : '') +
      '</div>' +
      '<details class="card si-how"><summary>How these figures are worked out</summary><ul>' +
        '<li><strong>Sales</strong> is the price of your items on orders placed in the period, except cancelled orders. Shop-wide vouchers and delivery fees aren\'t included.</li>' +
        '<li><strong>Not yet paid</strong> is the part of sales on orders the buyer hasn\'t fully paid yet, such as cash on delivery or a lay-by.</li>' +
        '<li><strong>Refunds</strong> are refunds on returns of your items, counted on the day the refund was made.</li>' +
        '<li><strong>Net sales</strong> is sales, less not yet paid, less refunds.</li>' +
        '<li><strong>Orders</strong> counts orders with at least one of your items. On an order with other stores\' items, only your items count.</li>' +
        '<li><strong>Cancelled orders</strong> is the share of orders placed in the period that were cancelled. <strong>Items returned</strong> is items with a return request (not declined) for every item sold.</li>' +
        '<li>Each figure is compared with the same number of days just before. Dates follow Zambian time.</li></ul></details>' +
      '<div class="si-tip" role="tooltip" hidden></div>';

    bind(root, o);
  }

  function bind(root, o) {
    var form = root.querySelector('#si-period'), preset = root.querySelector('#si-preset'), tipEl = root.querySelector('.si-tip');
    preset.addEventListener('change', function () {
      root.querySelectorAll('.si-custom').forEach(function (f) { f.hidden = preset.value !== 'custom'; });
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var status = form.querySelector('.form-status'), base = '#/insights/' + encodeURIComponent(o.sid);
      status.textContent = ''; status.className = 'form-status';
      if (preset.value !== 'custom') { location.hash = base + '?days=' + preset.value; return; }
      var from = root.querySelector('#si-from').value, to = root.querySelector('#si-to').value, err = '';
      if (!validDay(from) || !validDay(to)) err = 'Choose a start and an end date.';
      else if (from > to) err = 'Choose a start date on or before the end date.';
      else if (to > today()) err = 'The end date can\'t be in the future.';
      else if ((new Date(to) - new Date(from)) / 864e5 + 1 > 731) err = 'Choose two years or less.';
      if (err) { status.textContent = err; status.className = 'form-status is-error'; status.focus(); return; }
      location.hash = base + '?from=' + from + '&to=' + to;
    });
    // Chart tooltips on hover and keyboard focus, and legend buttons that hide a line
    function showTip(t) {
      tipEl.textContent = t.getAttribute('data-tip'); tipEl.hidden = false;
      var b = t.getBoundingClientRect(), rb = root.getBoundingClientRect(), w = tipEl.offsetWidth;
      tipEl.style.left = Math.max(0, Math.min(rb.width - w, b.left - rb.left + b.width / 2 - w / 2)) + 'px';
      tipEl.style.top = (b.top - rb.top - tipEl.offsetHeight - 8 < 0 ? b.bottom - rb.top + 8 : b.top - rb.top - tipEl.offsetHeight - 8) + 'px';
    }
    function tipTarget(ev) { return ev.target.closest && ev.target.closest('[data-tip]'); }
    root.addEventListener('pointerover', function (ev) { var t = tipTarget(ev); if (t) showTip(t); });
    root.addEventListener('focusin', function (ev) { var t = tipTarget(ev); if (t) showTip(t); });
    root.addEventListener('pointerout', function (ev) { if (tipTarget(ev)) tipEl.hidden = true; });
    root.addEventListener('focusout', function () { tipEl.hidden = true; });
    root.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') tipEl.hidden = true; });
    root.addEventListener('click', function (ev) {
      var leg = ev.target.closest && ev.target.closest('.ax-legend__item');
      if (!leg) return;
      var on = leg.getAttribute('aria-pressed') !== 'true';
      leg.setAttribute('aria-pressed', String(on));
      leg.closest('.si-card').querySelectorAll('svg [data-series="' + leg.getAttribute('data-series') + '"]').forEach(function (el) { el.classList.toggle('is-off', !on); });
    });
  }

  window.ZSInsights = { mount: mount, range: range, today: today };
})();
