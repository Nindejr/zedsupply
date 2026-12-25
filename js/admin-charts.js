/* Zed Supply — charts and statistics for the admin analytics (js/admin-analytics.js).
   Plain SVG built from strings, so it runs under the admin page's strict Content-Security-Policy
   with no third-party code. Every chart:
   - has a short text summary for screen readers (role="img" and aria-label) and its figures as a
     table underneath, so nothing is only visual;
   - marks hoverable and focusable parts with data-tip (the analytics page shows the tooltip);
   - uses the --ax-* colours from css/admin.css, checked against the light and dark surfaces.
   ZSStats holds the statistics (also used by the tests in tests/analytics.test.cjs). */
(function (root) {
  'use strict';

  // ---------- Statistics ----------
  var S = {};
  S.nums = function (a) { return (a || []).filter(function (v) { return v != null && v !== ''; }).map(Number).filter(function (v) { return isFinite(v); }); };
  S.sum = function (a) { return S.nums(a).reduce(function (t, v) { return t + v; }, 0); };
  S.mean = function (a) { var v = S.nums(a); return v.length ? S.sum(v) / v.length : null; };
  S.quantile = function (a, q) {
    var v = S.nums(a).sort(function (x, y) { return x - y; });
    if (!v.length) return null;
    var pos = (v.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return v[lo] + (v[hi] - v[lo]) * (pos - lo);
  };
  S.median = function (a) { return S.quantile(a, 0.5); };
  S.stddev = function (a) {
    var v = S.nums(a), m = S.mean(v);
    if (v.length < 2) return 0;
    return Math.sqrt(v.reduce(function (t, x) { return t + (x - m) * (x - m); }, 0) / (v.length - 1));
  };
  // Percentage change from the previous figure; null when there's nothing to compare with
  S.change = function (cur, pre) {
    if (cur == null || pre == null || cur === '' || pre === '') return null;
    cur = Number(cur); pre = Number(pre);
    if (!isFinite(cur) || !isFinite(pre) || pre === 0) return null;
    return (cur - pre) / Math.abs(pre) * 100;
  };
  // Trailing moving average; the first n-1 points have too few values and are null
  S.movingAverage = function (a, n) {
    var v = (a || []).map(Number);
    return v.map(function (_, i) { if (i < n - 1) return null; var t = 0; for (var k = i - n + 1; k <= i; k++) t += v[k]; return t / n; });
  };
  // Least-squares straight line through the values, projected `steps` ahead, with r² and a
  // rough 95% band (±1.96 × the residual standard error). A forecast, not a promise.
  S.forecast = function (a, steps) {
    var y = (a || []).map(Number), n = y.length;
    if (n < 3) return null;
    var xm = (n - 1) / 2, ym = S.mean(y), sxy = 0, sxx = 0;
    y.forEach(function (v, i) { sxy += (i - xm) * (v - ym); sxx += (i - xm) * (i - xm); });
    var slope = sxx ? sxy / sxx : 0, icept = ym - slope * xm, ssr = 0, sst = 0;
    y.forEach(function (v, i) { var f = icept + slope * i; ssr += (v - f) * (v - f); sst += (v - ym) * (v - ym); });
    var se = Math.sqrt(ssr / Math.max(1, n - 2)), out = [];
    for (var k = 1; k <= steps; k++) { var p = icept + slope * (n - 1 + k); out.push({ value: Math.max(0, p), low: Math.max(0, p - 1.96 * se), high: Math.max(0, p + 1.96 * se) }); }
    return { slope: slope, intercept: icept, r2: sst ? 1 - ssr / sst : 0, se: se, points: out };
  };
  // Points more than `z` standard deviations from the mean (needs at least 7 points)
  S.anomalies = function (a, z) {
    var v = (a || []).map(Number), m = S.mean(v), sd = S.stddev(v);
    if (v.length < 7 || !sd) return [];
    return v.map(function (x, i) { return { i: i, z: (x - m) / sd }; }).filter(function (p) { return Math.abs(p.z) >= (z || 2.5); });
  };
  S.correlation = function (xs, ys) {
    var n = Math.min(xs.length, ys.length);
    if (n < 3) return null;
    var mx = S.mean(xs.slice(0, n)), my = S.mean(ys.slice(0, n)), sxy = 0, sxx = 0, syy = 0;
    for (var i = 0; i < n; i++) { var dx = xs[i] - mx, dy = ys[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
    return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
  };
  // Margin of error for a proportion p of n (95%), in percentage points
  S.proportionMargin = function (p, n) { return n > 0 ? 1.96 * Math.sqrt(p * (1 - p) / n) * 100 : null; };

  // ---------- Formatting ----------
  var F = {};
  F.esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  F.num = function (n, dp) { if (n == null || !isFinite(n)) return '–'; return Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: dp == null ? 0 : dp }); };
  F.money = function (n) {
    if (n == null || !isFinite(n)) return '–';
    var v = Math.round((Number(n) + Number.EPSILON) * 100) / 100, cur = F.currency || { code: 'ZMW', symbol: 'K', rate: 1 };
    v = v * (cur.rate || 1);
    return (v < 0 ? '−' : '') + cur.symbol + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: Math.abs(v) % 1 ? 2 : 0, maximumFractionDigits: 2 });
  };
  F.short = function (n, money) {
    if (n == null || !isFinite(n)) return '–';
    var cur = F.currency || { symbol: 'K', rate: 1 }, v = Number(n) * (money ? cur.rate || 1 : 1), a = Math.abs(v), p = money ? cur.symbol : '';
    var t = a >= 1e9 ? (a / 1e9).toFixed(1).replace(/\.0$/, '') + 'bn' : a >= 1e6 ? (a / 1e6).toFixed(1).replace(/\.0$/, '') + 'm' : a >= 1e4 ? (a / 1e3).toFixed(0) + 'k' : a >= 1e3 ? (a / 1e3).toFixed(1).replace(/\.0$/, '') + 'k' : (a % 1 ? a.toFixed(1) : String(a));
    return (v < 0 ? '−' : '') + p + t;
  };
  F.pct = function (n, dp) { return n == null || !isFinite(n) ? '–' : Number(n).toFixed(dp == null ? 1 : dp).replace(/\.0$/, '') + '%'; };
  F.hours = function (h) { if (h == null || !isFinite(h)) return '–'; return h < 1 ? Math.round(h * 60) + ' min' : h < 48 ? F.num(h, 1) + ' h' : F.num(h / 24, 1) + ' days'; };
  F.by = function (kind) { return kind === 'money' ? F.money : kind === 'pct' ? F.pct : kind === 'hours' ? F.hours : function (v) { return F.num(v, 1); }; };
  F.axis = function (kind) { return kind === 'money' ? function (v) { return F.short(v, true); } : kind === 'pct' ? function (v) { return F.pct(v, 0); } : function (v) { return F.short(v); }; };

  // ---------- Shared pieces ----------
  // Drawing width: about a half-width card, so text stays near its set size. Full-width cards
  // pass width: C.wide so their text doesn't grow with them.
  var C = { colours: 8, width: 520, wide: 1000 };
  function col(i) { return 'var(--ax-' + ((i % C.colours) + 1) + ')'; }
  function niceStep(x) { if (!(x > 0)) return 1; var m = Math.pow(10, Math.floor(Math.log10(x))), f = x / m; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * m; }
  function scale(max, min, whole) {
    min = Math.min(0, min || 0); max = Math.max(max, 0);
    if (max === min) max = min + 1;
    var step = niceStep((max - min) / 4);
    if (whole) step = Math.max(1, Math.round(step));
    var lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
    var ticks = []; for (var t = lo; t <= hi + step / 1e6; t += step) ticks.push(Math.round(t * 1e6) / 1e6);
    return { lo: lo, hi: hi, ticks: ticks };
  }
  function tip(text) { return ' tabindex="0" data-tip="' + F.esc(text) + '"'; }
  function table(caption, head, rows) {
    return '<details class="ax-table"><summary>Show the figures</summary><div class="cmp admin-table" role="region" tabindex="0" aria-label="' + F.esc(caption) + ' (scrolls sideways)"><table><caption class="visually-hidden">' + F.esc(caption) + '</caption><thead><tr>' +
      head.map(function (h) { return '<th scope="col">' + F.esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c, i) { return i ? '<td>' + F.esc(c) + '</td>' : '<th scope="row">' + F.esc(c) + '</th>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div></details>';
  }
  function legend(items) {
    return '<ul class="ax-legend">' + items.map(function (it, i) {
      return '<li><button type="button" class="ax-legend__item" data-series="' + i + '" aria-pressed="true"><span class="ax-swatch' + (it.dashed ? ' is-dashed' : '') + '" style="--c:' + (it.color || col(i)) + '"></span>' + F.esc(it.name) + '</button></li>';
    }).join('') + '</ul>';
  }
  function svg(w, h, label, body) {
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + F.esc(label) + '" xmlns="http://www.w3.org/2000/svg" font-family="Arial, sans-serif">' + body + '</svg>';
  }
  function empty(text) { return '<p class="admin-empty">' + F.esc(text || 'No records in this period.') + '</p>'; }
  C.empty = empty;
  C.colour = col;

  // ---------- Line and area: trends over time, with the previous period and forecasts ----------
  // o: { label, labels: [..], series: [{ name, values, dashed, kind, color, area }], format, stacked }
  C.line = function (o) {
    var W = o.width || C.width, H = 250, L = 56, R = 12, T = 12, B = 30, pw = W - L - R, ph = H - T - B;
    var n = o.labels.length, fmt = F.by(o.format), ax = F.axis(o.format), series = o.series.filter(function (s) { return s.values && s.values.length; });
    if (!n || !series.length) return empty();
    var stackTop = o.stacked ? o.labels.map(function (_, i) { return series.reduce(function (t, s) { return t + (Number(s.values[i]) || 0); }, 0); }) : null;
    var all = [].concat.apply([], series.map(function (s) { return s.values.concat(s.band ? s.band.map(function (b) { return b && b.high; }) : []); })).map(Number).filter(isFinite);
    var sc = scale(o.stacked ? Math.max.apply(null, stackTop) : Math.max.apply(null, all.concat([0])), Math.min.apply(null, all.concat([0])));
    var x = function (i) { return L + (n === 1 ? pw / 2 : i * pw / (n - 1)); }, y = function (v) { return T + ph - (v - sc.lo) / (sc.hi - sc.lo) * ph; };
    var g = '<g class="ax-gridlines">' + sc.ticks.map(function (t) { return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '"/><text x="' + (L - 6) + '" y="' + (y(t) + 4).toFixed(1) + '" text-anchor="end">' + F.esc(ax(t)) + '</text>'; }).join('') + '</g>';
    var xs = [0, Math.floor((n - 1) / 2), n - 1].filter(function (v, i, a) { return a.indexOf(v) === i; });
    g += '<g class="ax-x">' + xs.map(function (i, k) { return '<text x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (xs.length === 1 ? 'middle' : k === 0 ? 'start' : k === xs.length - 1 ? 'end' : 'middle') + '">' + F.esc(o.labels[i]) + '</text>'; }).join('') + '</g>';
    var base = series.map(function () { return []; }), acc = o.labels.map(function () { return 0; });
    var paths = series.map(function (s, si) {
      var pts = s.values.map(function (v, i) {
        if (v == null || !isFinite(v)) return null;
        var lo = o.stacked ? acc[i] : sc.lo < 0 ? 0 : sc.lo, hi = o.stacked ? acc[i] + Number(v) : Number(v);
        base[si][i] = lo; if (o.stacked) acc[i] = hi;
        return [x(i), y(hi), y(lo)];
      });
      var c = s.color || col(si), d = '', a = '', started = false;
      pts.forEach(function (p) { if (!p) { started = false; return; } d += (started ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1); started = true; });
      var band = '';
      if (s.band) {
        var up = '', down = '';
        s.band.forEach(function (b, i) { if (b) up += (up ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(b.high).toFixed(1); });
        for (var i = s.band.length - 1; i >= 0; i--) if (s.band[i]) down += 'L' + x(i).toFixed(1) + ',' + y(s.band[i].low).toFixed(1);
        if (up) band = '<path class="ax-band" d="' + up + down + 'Z" style="fill:' + c + '"/>';
      }
      if (s.area || o.area || o.stacked) {
        var seg = pts.filter(Boolean);
        if (seg.length) a = '<path class="ax-area" d="M' + seg[0][0].toFixed(1) + ',' + seg[0][2].toFixed(1) + seg.map(function (p) { return 'L' + p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join('') +
          seg.slice().reverse().map(function (p) { return 'L' + p[0].toFixed(1) + ',' + p[2].toFixed(1); }).join('') + 'Z" style="fill:' + c + '"/>';
      }
      var dots = pts.map(function (p, i) { return p && (n <= 40 || s.marks && s.marks.indexOf(i) !== -1) ? '<circle class="ax-dot' + (s.marks && s.marks.indexOf(i) !== -1 ? ' is-flag' : '') + '" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="' + (s.marks && s.marks.indexOf(i) !== -1 ? 5 : 3) + '" style="fill:' + c + '"/>' : ''; }).join('');
      return '<g class="ax-series" data-series="' + si + '">' + band + a + '<path class="ax-line' + (s.dashed ? ' is-dashed' : '') + '" d="' + d + '" style="stroke:' + c + '"/>' + dots + '</g>';
    }).join('');
    var slot = pw / Math.max(1, n - 1), hits = o.labels.map(function (lab, i) {
      var text = lab + ': ' + series.map(function (s) { return s.name + ' ' + (s.values[i] == null ? '–' : fmt(s.values[i])); }).join(' · ');
      return '<rect class="ax-hit" x="' + (x(i) - slot / 2).toFixed(1) + '" y="' + T + '" width="' + Math.max(4, slot).toFixed(1) + '" height="' + ph + '"' + tip(text) + '/>';
    }).join('');
    var latest = series[0].values.filter(function (v) { return v != null; });
    var summary = (o.label || 'Trend') + ': ' + series.map(function (s) { var v = s.values.filter(function (q) { return q != null; }); return s.name + ' from ' + fmt(v[0]) + ' to ' + fmt(v[v.length - 1]); }).join('; ') + '.';
    return legend(series) + svg(W, H, summary, g + paths + '<g class="ax-hits">' + hits + '</g>') +
      table(o.label || 'Trend', ['Period'].concat(series.map(function (s) { return s.name; })), o.labels.map(function (lab, i) { return [lab].concat(series.map(function (s) { return s.values[i] == null ? '–' : fmt(s.values[i]); })); })) + (latest.length ? '' : '');
  };

  // ---------- Bars: comparisons (vertical), rankings (horizontal) and stacked parts ----------
  // o: { label, labels, series: [{ name, values }], format, horizontal, stacked }
  C.bars = function (o) {
    var n = o.labels.length, series = o.series, fmt = F.by(o.format), ax = F.axis(o.format);
    if (!n) return empty();
    var totals = o.labels.map(function (_, i) { return series.reduce(function (t, s) { return t + Math.max(0, Number(s.values[i]) || 0); }, 0); });
    var max = o.stacked ? Math.max.apply(null, totals) : Math.max.apply(null, [].concat.apply([], series.map(function (s) { return s.values.map(Number); })).concat([0]));
    var whole = !o.format || o.format === 'num', sc = scale(max, 0, whole && [].concat.apply([], series.map(function (s) { return s.values; })).every(function (v) { return v == null || Number(v) % 1 === 0; })), body = '', hits = '';
    if (o.horizontal) {
      var rowH = 26, W = o.width || C.width, L = Math.min(170, Math.round(W * 0.3)), R = 64, T = 6, H = T + n * rowH + 6, pw = W - L - R, xv = function (v) { return L + (v - sc.lo) / (sc.hi - sc.lo) * pw; };
      o.labels.forEach(function (lab, i) {
        var y0 = T + i * rowH, acc = 0, parts = series.map(function (s, si) {
          var v = Math.max(0, Number(s.values[i]) || 0), x0 = o.stacked ? xv(acc) : xv(0), w = xv(o.stacked ? acc + v : v) - x0;
          if (o.stacked) acc += v;
          var bh = o.stacked || series.length === 1 ? rowH - 8 : (rowH - 8) / series.length, by = o.stacked || series.length === 1 ? y0 + 4 : y0 + 4 + si * bh;
          return '<rect class="ax-bar" data-series="' + si + '" x="' + x0.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + Math.max(0, w).toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="3" style="fill:' + (s.color || col(si)) + '"/>';
        }).join('');
        var label = String(lab).length > 26 ? String(lab).slice(0, 25) + '…' : lab;
        body += '<text class="ax-label" x="' + (L - 8) + '" y="' + (y0 + rowH / 2 + 4) + '" text-anchor="end">' + F.esc(label) + '</text>' + parts +
          '<text x="' + (xv(o.stacked ? totals[i] : Number(series[0].values[i]) || 0) + 6).toFixed(1) + '" y="' + (y0 + rowH / 2 + 4) + '">' + F.esc(fmt(o.stacked ? totals[i] : series[0].values[i])) + '</text>';
        hits += '<rect class="ax-hit" x="0" y="' + y0 + '" width="' + W + '" height="' + rowH + '"' + tip(lab + ': ' + series.map(function (s) { return (series.length > 1 ? s.name + ' ' : '') + fmt(s.values[i]); }).join(' · ')) + (o.drill ? ' data-drill="' + F.esc(o.drill[i]) + '"' : '') + '/>';
      });
      body = svg(W, H, (o.label || 'Ranking') + ', highest ' + o.labels[0] + ' at ' + fmt(o.stacked ? totals[0] : series[0].values[0]) + '.', body + '<g class="ax-hits">' + hits + '</g>');
    } else {
      var W2 = o.width || C.width, H2 = 250, L2 = 56, R2 = 10, T2 = 12, B2 = 34, pw2 = W2 - L2 - R2, ph2 = H2 - T2 - B2, slot = pw2 / n, y = function (v) { return T2 + ph2 - (v - sc.lo) / (sc.hi - sc.lo) * ph2; };
      body += '<g class="ax-gridlines">' + sc.ticks.map(function (t) { return '<line x1="' + L2 + '" x2="' + (W2 - R2) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '"/><text x="' + (L2 - 6) + '" y="' + (y(t) + 4).toFixed(1) + '" text-anchor="end">' + F.esc(ax(t)) + '</text>'; }).join('') + '</g>';
      var every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw2 / 78))));
      o.labels.forEach(function (lab, i) {
        var acc = 0, gw = Math.max(1, slot * 0.72), x0 = L2 + i * slot + (slot - gw) / 2;
        body += series.map(function (s, si) {
          var v = Math.max(0, Number(s.values[i]) || 0), bw = o.stacked ? gw : gw / series.length, bx = o.stacked ? x0 : x0 + si * bw;
          var top = y(o.stacked ? acc + v : v), bottom = y(o.stacked ? acc : 0);
          if (o.stacked) acc += v;
          return '<rect class="ax-bar" data-series="' + si + '" x="' + bx.toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + Math.max(1, bw - 1).toFixed(1) + '" height="' + Math.max(0, bottom - top).toFixed(1) + '" rx="2" style="fill:' + (s.color || col(si)) + '"/>';
        }).join('');
        if (i % every === 0) body += '<text class="ax-x" x="' + (L2 + i * slot + slot / 2).toFixed(1) + '" y="' + (H2 - 12) + '" text-anchor="middle">' + F.esc(String(lab).length > 10 ? String(lab).slice(0, 9) + '…' : lab) + '</text>';
        hits += '<rect class="ax-hit" x="' + (L2 + i * slot).toFixed(1) + '" y="' + T2 + '" width="' + slot.toFixed(1) + '" height="' + ph2 + '"' + tip(lab + ': ' + series.map(function (s) { return (series.length > 1 ? s.name + ' ' : '') + fmt(s.values[i]); }).join(' · ') + (o.stacked && series.length > 1 ? ' · total ' + fmt(totals[i]) : '')) + (o.drill ? ' data-drill="' + F.esc(o.drill[i]) + '"' : '') + '/>';
      });
      body = svg(W2, H2, (o.label || 'Comparison') + ' across ' + n + ' groups.', body + '<g class="ax-hits">' + hits + '</g>');
    }
    return (series.length > 1 ? legend(series) : '') + body + table(o.label || 'Comparison', ['Group'].concat(series.map(function (s) { return s.name; })).concat(o.stacked && series.length > 1 ? ['Total'] : []),
      o.labels.map(function (lab, i) { return [lab].concat(series.map(function (s) { return fmt(s.values[i]); })).concat(o.stacked && series.length > 1 ? [fmt(totals[i])] : []); }));
  };

  // ---------- Doughnut and pie: shares of a whole ----------
  C.donut = function (o) {
    var items = (o.items || []).filter(function (it) { return Number(it.value) > 0; }), total = S.sum(items.map(function (i) { return i.value; })), fmt = F.by(o.format);
    if (!total) return empty();
    var W = 260, cx = 130, cy = 130, r = 112, ri = o.pie ? 0 : 66, a0 = -Math.PI / 2, body = '';
    items.forEach(function (it, i) {
      var frac = it.value / total, a1 = a0 + frac * Math.PI * 2, large = frac > 0.5 ? 1 : 0;
      var p = function (a, rr) { return (cx + rr * Math.cos(a)).toFixed(2) + ',' + (cy + rr * Math.sin(a)).toFixed(2); };
      var d = frac >= 0.9999 ? 'M' + p(a0, r) + 'A' + r + ',' + r + ' 0 1 1 ' + p(a0 + Math.PI * 1.9999, r) + (ri ? 'L' + p(a0 + Math.PI * 1.9999, ri) + 'A' + ri + ',' + ri + ' 0 1 0 ' + p(a0, ri) : 'L' + cx + ',' + cy) + 'Z'
        : 'M' + p(a0, r) + 'A' + r + ',' + r + ' 0 ' + large + ' 1 ' + p(a1, r) + (ri ? 'L' + p(a1, ri) + 'A' + ri + ',' + ri + ' 0 ' + large + ' 0 ' + p(a0, ri) : 'L' + cx + ',' + cy) + 'Z';
      body += '<path class="ax-slice" data-series="' + i + '" d="' + d + '" style="fill:' + col(i) + '"' + tip(it.label + ': ' + fmt(it.value) + ' (' + F.pct(frac * 100) + ')') + (o.drill ? ' data-drill="' + F.esc(it.key || it.label) + '"' : '') + '/>';
      a0 = a1;
    });
    if (!o.pie) body += '<text x="' + cx + '" y="' + (cy - 2) + '" text-anchor="middle" class="ax-centre">' + F.esc(o.format === 'money' ? F.short(total, true) : F.short(total)) + '</text><text x="' + cx + '" y="' + (cy + 18) + '" text-anchor="middle">' + F.esc(o.centre || 'in all') + '</text>';
    var top = items.slice().sort(function (a, b) { return b.value - a.value; })[0];
    return '<div class="ax-donut">' + svg(W, W, (o.label || 'Share') + ': ' + top.label + ' is the largest at ' + F.pct(top.value / total * 100) + '.', body) +
      '<ul class="ax-key">' + items.map(function (it, i) { return '<li><span class="ax-swatch" style="--c:' + col(i) + '"></span><span>' + F.esc(it.label) + '</span><strong>' + F.esc(F.pct(it.value / total * 100)) + '</strong></li>'; }).join('') + '</ul></div>' +
      table(o.label || 'Share', ['Group', 'Value', 'Share'], items.map(function (it) { return [it.label, fmt(it.value), F.pct(it.value / total * 100)]; }));
  };

  // ---------- Funnel: how many reach each step ----------
  C.funnel = function (o) {
    var steps = o.steps || [], first = Number(steps[0] && steps[0].value) || 0;
    if (!first) return empty();
    return '<ol class="ax-funnel">' + steps.map(function (s, i) {
      var v = Number(s.value) || 0, w = Math.max(2, v / first * 100), prev = i ? Number(steps[i - 1].value) || 0 : v;
      return '<li' + tip(s.label + ': ' + F.num(v) + ' (' + F.pct(v / first * 100) + ' of the first step' + (i ? ', ' + F.pct(prev ? v / prev * 100 : 0) + ' of the step before' : '') + ')') + '><span class="ax-funnel__bar" style="width:' + w.toFixed(1) + '%;--c:' + col(i) + '"></span><span class="ax-funnel__text"><strong>' + F.esc(s.label) + '</strong> ' + F.esc(F.num(v)) +
        ' <small>' + F.esc(F.pct(v / first * 100)) + (i ? ' · ' + F.esc(F.pct(prev ? v / prev * 100 : 0)) + ' from the step before' : '') + '</small></span></li>';
    }).join('') + '</ol>';
  };

  // ---------- Gauge: actual against a target ----------
  C.gauge = function (o) {
    var fmt = F.by(o.format), t = Number(o.target), v = Number(o.value) || 0;
    if (!(t > 0)) return '<p class="admin-empty">No target set for this period. ' + F.esc(o.hint || '') + '</p>';
    var frac = Math.min(1.25, v / t), W = 260, H = 160, cx = 130, cy = 140, r = 110, sw = 22;
    var arc = function (f) { var a = Math.PI + Math.min(1, f) * Math.PI; return 'M' + (cx - r) + ',' + cy + 'A' + r + ',' + r + ' 0 0 1 ' + (cx + r * Math.cos(a)).toFixed(2) + ',' + (cy + r * Math.sin(a)).toFixed(2); };
    var tone = frac >= 1 ? 'is-good' : frac >= 0.8 ? 'is-near' : 'is-low';
    return svg(W, H, (o.label || 'Target') + ': ' + fmt(v) + ' of ' + fmt(t) + ' (' + F.pct(v / t * 100, 0) + ').',
      '<path class="ax-gauge__track" d="' + arc(1) + '" stroke-width="' + sw + '" fill="none"/><path class="ax-gauge__fill ' + tone + '" d="' + arc(frac) + '" stroke-width="' + sw + '" fill="none"/>' +
      '<text x="' + cx + '" y="' + (cy - 30) + '" text-anchor="middle" class="ax-centre">' + F.esc(F.pct(v / t * 100, 0)) + '</text><text x="' + cx + '" y="' + (cy - 8) + '" text-anchor="middle">' + F.esc(fmt(v) + ' of ' + fmt(t)) + '</text>');
  };

  // ---------- Heatmap: activity by weekday and hour ----------
  var DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  C.heatmap = function (o) {
    var cells = o.cells || [], grid = {}, max = 0;
    cells.forEach(function (c) { grid[c.dow + '-' + c.hour] = Number(c.n) || 0; max = Math.max(max, Number(c.n) || 0); });
    if (!max) return empty();
    var W = o.width || C.width, L = 40, T = 18, cw = (W - L - 4) / 24, ch = 22, H = T + 7 * ch + 4, body = '';
    for (var h = 0; h < 24; h += 3) body += '<text x="' + (L + h * cw + cw / 2).toFixed(1) + '" y="12" text-anchor="middle">' + (h < 10 ? '0' : '') + h + '</text>';
    DAYS.forEach(function (d, di) {
      body += '<text x="' + (L - 6) + '" y="' + (T + di * ch + ch / 2 + 4) + '" text-anchor="end">' + d + '</text>';
      for (var hh = 0; hh < 24; hh++) {
        var v = grid[(di + 1) + '-' + hh] || 0;
        body += '<rect class="ax-cell" x="' + (L + hh * cw + 1).toFixed(1) + '" y="' + (T + di * ch + 1) + '" width="' + (cw - 2).toFixed(1) + '" height="' + (ch - 2) + '" rx="3" style="fill-opacity:' + (v ? (0.15 + 0.85 * v / max).toFixed(2) : 0.04) + '"' + tip(d + ' ' + (hh < 10 ? '0' : '') + hh + ':00–' + (hh < 9 ? '0' : '') + (hh + 1) + ':00: ' + F.num(v) + ' ' + (o.unit || 'orders')) + '/>';
      }
    });
    var busiest = cells.slice().sort(function (a, b) { return b.n - a.n; })[0];
    return svg(W, H, (o.label || 'Activity') + ': busiest on ' + DAYS[busiest.dow - 1] + ' at ' + busiest.hour + ':00 with ' + busiest.n + '.', body) +
      table(o.label || 'Activity', ['Day'].concat(Array.apply(null, Array(24)).map(function (_, i) { return i + ':00'; })), DAYS.map(function (d, di) { return [d].concat(Array.apply(null, Array(24)).map(function (_, hh) { return String(grid[(di + 1) + '-' + hh] || 0); })); }));
  };

  // ---------- Calendar heatmap: one square a day ----------
  C.calendar = function (o) {
    var days = o.days || [], byDay = {}, max = 0, fmt = F.by(o.format);
    days.forEach(function (d) { byDay[d.d] = Number(d.v) || 0; max = Math.max(max, Number(d.v) || 0); });
    if (!o.from || !o.to) return empty();
    var start = new Date(o.from + 'T12:00:00Z'), end = new Date(o.to + 'T12:00:00Z');
    var lead = (start.getUTCDay() + 6) % 7, total = Math.round((end - start) / 864e5) + 1, weeks = Math.ceil((lead + total) / 7);
    if (weeks > 54) { start = new Date(end.getTime() - 370 * 864e5); lead = (start.getUTCDay() + 6) % 7; total = Math.round((end - start) / 864e5) + 1; weeks = Math.ceil((lead + total) / 7); }
    var cs = Math.min(22, Math.floor(640 / Math.max(weeks, 1))), L = 32, T = 4, W = L + weeks * cs + 4, H = T + 7 * cs + 4, body = '';
    [0, 2, 4].forEach(function (di) { body += '<text x="' + (L - 4) + '" y="' + (T + di * cs + cs - 3) + '" text-anchor="end">' + DAYS[di] + '</text>'; });
    for (var k = 0; k < total; k++) {
      var day = new Date(start.getTime() + k * 864e5), iso = day.toISOString().slice(0, 10), pos = lead + k, v = byDay[iso] || 0;
      body += '<rect class="ax-cell" x="' + (L + Math.floor(pos / 7) * cs + 1) + '" y="' + (T + (pos % 7) * cs + 1) + '" width="' + (cs - 2) + '" height="' + (cs - 2) + '" rx="2" style="fill-opacity:' + (v && max ? (0.18 + 0.82 * v / max).toFixed(2) : 0.05) + '"' + tip(iso + ': ' + fmt(v)) + '/>';
    }
    return '<div class="ax-calendar" style="max-width:' + W + 'px">' + svg(W, H, (o.label || 'Daily activity') + ' from ' + o.from + ' to ' + o.to + '.', body) + '</div>';
  };

  // ---------- Box plot: spread and outliers ----------
  C.box = function (o) {
    var st = o.stats || {}, fmt = F.by(o.format);
    if (!st.n) return empty();
    var W = o.width || C.width, H = 110, L = 20, R = 20, lo = Number(st.min), hi = Number(st.max), span = hi - lo || 1, x = function (v) { return L + (Number(v) - lo) / span * (W - L - R); };
    var iqr = st.q3 - st.q1, fence = Number(st.q3) + 1.5 * iqr;
    var body = '<line class="ax-whisker" x1="' + x(st.min).toFixed(1) + '" x2="' + x(st.max).toFixed(1) + '" y1="45" y2="45"/>' +
      '<rect class="ax-boxrect" x="' + x(st.q1).toFixed(1) + '" y="25" width="' + Math.max(2, x(st.q3) - x(st.q1)).toFixed(1) + '" height="40" rx="4"' + tip('Middle half: ' + fmt(st.q1) + ' to ' + fmt(st.q3)) + '/>' +
      '<line class="ax-median" x1="' + x(st.median).toFixed(1) + '" x2="' + x(st.median).toFixed(1) + '" y1="25" y2="65"/>' +
      '<line class="ax-mean" x1="' + x(st.mean).toFixed(1) + '" x2="' + x(st.mean).toFixed(1) + '" y1="20" y2="70"/>' +
      [['min', 'Lowest'], ['median', 'Median'], ['max', 'Highest']].map(function (p, i) { return '<text x="' + x(st[p[0]]).toFixed(1) + '" y="' + (i === 1 ? 14 : 92) + '" text-anchor="' + (i === 0 ? 'start' : i === 2 ? 'end' : 'middle') + '">' + F.esc(p[1] + ' ' + fmt(st[p[0]])) + '</text>'; }).join('');
    return svg(W, H, (o.label || 'Spread') + ': median ' + fmt(st.median) + ', middle half ' + fmt(st.q1) + ' to ' + fmt(st.q3) + '.', body) +
      '<dl class="ax-stats">' + [['Count', F.num(st.n)], ['Mean', fmt(st.mean)], ['Median', fmt(st.median)], ['Mode', fmt(st.mode)], ['Lowest', fmt(st.min)], ['Highest', fmt(st.max)],
        ['Lower quartile', fmt(st.q1)], ['Upper quartile', fmt(st.q3)], ['90th percentile', fmt(st.p90)], ['Standard deviation', fmt(st.stddev)], ['Outliers above', Number(st.max) > fence ? fmt(fence) : 'none']].map(function (p) { return '<div><dt>' + p[0] + '</dt><dd>' + F.esc(p[1]) + '</dd></div>'; }).join('') + '</dl>';
  };

  // ---------- Waterfall: how amounts build up ----------
  C.waterfall = function (o) {
    var steps = o.steps || [], fmt = F.by(o.format), acc = 0, bars = [];
    steps.forEach(function (s) { var v = Number(s.value) || 0; if (s.total) { bars.push({ s: s, a: 0, b: acc }); } else { bars.push({ s: s, a: acc, b: acc + v }); acc += v; } });
    var max = Math.max.apply(null, bars.map(function (b) { return Math.max(b.a, b.b); }).concat([0]));
    if (!max) return empty();
    var W = o.width || C.width, H = 250, L = 56, T = 12, B = 34, pw = W - L - 10, ph = H - T - B, sc = scale(max, Math.min.apply(null, bars.map(function (b) { return Math.min(b.a, b.b); }).concat([0]))), slot = pw / bars.length;
    var y = function (v) { return T + ph - (v - sc.lo) / (sc.hi - sc.lo) * ph; }, body = '<g class="ax-gridlines">' + sc.ticks.map(function (t) { return '<line x1="' + L + '" x2="' + (W - 10) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '"/><text x="' + (L - 6) + '" y="' + (y(t) + 4).toFixed(1) + '" text-anchor="end">' + F.esc(F.short(t, o.format === 'money')) + '</text>'; }).join('') + '</g>';
    bars.forEach(function (b, i) {
      var x0 = L + i * slot + slot * 0.15, w = slot * 0.7, top = y(Math.max(b.a, b.b)), h = Math.abs(y(b.a) - y(b.b));
      var cls = b.s.total ? 'is-total' : b.b >= b.a ? 'is-up' : 'is-down';
      body += '<rect class="ax-wf ' + cls + '" x="' + x0.toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + Math.max(1, h).toFixed(1) + '" rx="3"' + tip(b.s.label + ': ' + (b.s.total ? fmt(b.b) : (b.b >= b.a ? '+' : '') + fmt(b.b - b.a))) + '/>' +
        '<text class="ax-x" x="' + (x0 + w / 2).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle">' + F.esc(b.s.label) + '</text>';
    });
    return svg(W, H, (o.label || 'Build-up') + ' ending at ' + fmt(acc) + '.', body) + table(o.label || 'Build-up', ['Step', 'Amount'], steps.map(function (s) { return [s.label, s.total ? fmt(acc) : fmt(s.value)]; }));
  };

  // ---------- Sparkline ----------
  C.spark = function (values, label) {
    var v = (values || []).map(Number).filter(isFinite);
    if (v.length < 2) return '';
    var W = 120, H = 32, max = Math.max.apply(null, v), min = Math.min.apply(null, v), span = max - min || 1;
    var d = v.map(function (x, i) { return (i ? 'L' : 'M') + (i * W / (v.length - 1)).toFixed(1) + ',' + (H - 3 - (x - min) / span * (H - 6)).toFixed(1); }).join('');
    return '<svg class="ax-spark" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true" focusable="false"><path d="' + d + '"/></svg>';
  };

  // ---------- Treemap: parts of a whole by area (slice and dice) ----------
  C.treemap = function (o) {
    var items = (o.items || []).filter(function (i) { return Number(i.value) > 0; }).sort(function (a, b) { return b.value - a.value; }), fmt = F.by(o.format), total = S.sum(items.map(function (i) { return i.value; }));
    if (!total) return empty();
    var W = o.width || C.width, H = 300, rects = [];
    (function lay(list, x, y, w, h, vertical) {
      if (!list.length) return;
      if (list.length === 1) { rects.push({ it: list[0], x: x, y: y, w: w, h: h }); return; }
      var sum = S.sum(list.map(function (i) { return i.value; })), half = 0, k = 0;
      while (k < list.length - 1 && half + list[k].value <= sum / 2) { half += list[k].value; k++; }
      if (k === 0) { half = list[0].value; k = 1; }
      var f = half / sum;
      if (vertical) { lay(list.slice(0, k), x, y, w * f, h, !vertical); lay(list.slice(k), x + w * f, y, w * (1 - f), h, !vertical); }
      else { lay(list.slice(0, k), x, y, w, h * f, !vertical); lay(list.slice(k), x, y + h * f, w, h * (1 - f), !vertical); }
    })(items, 0, 0, W, H, true);
    var body = rects.map(function (r, i) {
      var big = r.w > 90 && r.h > 34;
      return '<g><rect class="ax-tile" x="' + (r.x + 1).toFixed(1) + '" y="' + (r.y + 1).toFixed(1) + '" width="' + Math.max(0, r.w - 2).toFixed(1) + '" height="' + Math.max(0, r.h - 2).toFixed(1) + '" rx="4" style="fill:' + col(i) + '"' + tip(r.it.label + ': ' + fmt(r.it.value) + ' (' + F.pct(r.it.value / total * 100) + ')') + (o.drill ? ' data-drill="' + F.esc(r.it.key || r.it.label) + '"' : '') + '/>' +
        (big ? '<text class="ax-tile__text" x="' + (r.x + 8).toFixed(1) + '" y="' + (r.y + 20).toFixed(1) + '">' + F.esc(String(r.it.label).slice(0, Math.floor(r.w / 7.5))) + '</text><text class="ax-tile__text" x="' + (r.x + 8).toFixed(1) + '" y="' + (r.y + 36).toFixed(1) + '">' + F.esc(F.pct(r.it.value / total * 100)) + '</text>' : '') + '</g>';
    }).join('');
    return svg(W, H, (o.label || 'Breakdown') + ': ' + items[0].label + ' is the largest part.', body) + table(o.label || 'Breakdown', ['Group', 'Value', 'Share'], items.map(function (it) { return [it.label, fmt(it.value), F.pct(it.value / total * 100)]; }));
  };

  // ---------- Scatter: how two figures relate ----------
  C.scatter = function (o) {
    var pts = (o.points || []).filter(function (p) { return isFinite(p.x) && isFinite(p.y); });
    if (pts.length < 2) return empty('Not enough records to compare.');
    var W = o.width || C.width, H = 280, L = 60, R = 14, T = 12, B = 40, fx = F.by(o.xFormat), fy = F.by(o.yFormat);
    var sx = scale(Math.max.apply(null, pts.map(function (p) { return p.x; })), 0), sy = scale(Math.max.apply(null, pts.map(function (p) { return p.y; })), 0);
    var x = function (v) { return L + (v - sx.lo) / (sx.hi - sx.lo) * (W - L - R); }, y = function (v) { return T + (H - T - B) - (v - sy.lo) / (sy.hi - sy.lo) * (H - T - B); };
    var body = '<g class="ax-gridlines">' + sy.ticks.map(function (t) { return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '"/><text x="' + (L - 6) + '" y="' + (y(t) + 4).toFixed(1) + '" text-anchor="end">' + F.esc(F.axis(o.yFormat)(t)) + '</text>'; }).join('') +
      sx.ticks.map(function (t) { return '<text x="' + x(t).toFixed(1) + '" y="' + (H - 22) + '" text-anchor="middle">' + F.esc(F.axis(o.xFormat)(t)) + '</text>'; }).join('') + '</g>' +
      '<text x="' + (L + (W - L - R) / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + F.esc(o.xLabel) + '</text>' +
      pts.map(function (p) { return '<circle class="ax-point" cx="' + x(p.x).toFixed(1) + '" cy="' + y(p.y).toFixed(1) + '" r="6"' + tip(p.label + ': ' + o.xLabel + ' ' + fx(p.x) + ', ' + o.yLabel + ' ' + fy(p.y)) + '/>'; }).join('');
    var r = S.correlation(pts.map(function (p) { return p.x; }), pts.map(function (p) { return p.y; }));
    return svg(W, H, (o.label || 'Relationship') + ' between ' + o.xLabel + ' and ' + o.yLabel + (r == null ? '' : ', correlation ' + r.toFixed(2)) + '.', body) +
      '<p class="hint">' + F.esc(o.yLabel) + ' up the side. Correlation (r): ' + (r == null ? 'not enough spread to measure' : r.toFixed(2) + ' (' + (Math.abs(r) < 0.3 ? 'weak' : Math.abs(r) < 0.7 ? 'moderate' : 'strong') + (r < 0 ? ', opposite directions' : '') + '). Correlation isn\'t cause.') + '</p>';
  };

  // ---------- Cohort table: who comes back ----------
  C.cohort = function (rows) {
    if (!rows || !rows.length) return empty('No first orders in the last 12 months yet.');
    var months = ['Month 0', '+1', '+2', '+3', '+4', '+5'];
    return '<div class="cmp admin-table ax-cohort" role="region" tabindex="0" aria-label="Returning buyers by first-order month (scrolls sideways)"><table><thead><tr><th scope="col">First order</th><th scope="col">Buyers</th>' + months.map(function (m) { return '<th scope="col">' + m + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><th scope="row">' + F.esc(new Date(r.month + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })) + '</th><td>' + F.num(r.size) + '</td>' + months.map(function (_, k) {
          var n = r.retained && r.retained[k], p = n == null ? null : r.size ? n / r.size * 100 : 0;
          return p == null ? '<td class="is-future">–</td>' : '<td style="--p:' + (p / 100).toFixed(3) + '" class="ax-cohort__cell"' + tip(F.num(n) + ' of ' + F.num(r.size) + ' ordered (' + F.pct(p) + ')') + '>' + F.esc(F.pct(p, 0)) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  };

  // ---------- Zambia: provinces on a schematic grid (positions only roughly geographic) ----------
  var TILES = { northwestern: [0, 0], copperbelt: [1, 0], luapula: [2, 0], northern: [3, 0], western: [0, 1], central: [1, 1], muchinga: [2, 1], eastern: [3, 1], southern: [1, 2], lusaka: [2, 2] };
  // Shading tops out at 60% so the names on the tiles keep at least 4.5:1 contrast in both themes
  C.provinceMap = function (o) {
    var list = o.provinces || [], fmt = F.by(o.format), max = Math.max.apply(null, list.map(function (p) { return Number(p[o.metric]) || 0; }).concat([0]));
    var W = 680, cw = 160, ch = 84, gap = 8, L = 14, body = '';
    list.forEach(function (p) {
      var pos = TILES[p.id]; if (!pos) return;
      var v = Number(p[o.metric]) || 0, x = L + pos[0] * (cw + gap), y = 6 + pos[1] * (ch + gap);
      body += '<g><rect class="ax-prov" x="' + x + '" y="' + y + '" width="' + cw + '" height="' + ch + '" rx="10" style="fill-opacity:' + (max ? (0.08 + 0.52 * v / max).toFixed(2) : 0.06) + '"' + tip(p.name + ': ' + fmt(v)) + (o.drill ? ' data-drill="' + F.esc(p.id) + '"' : '') + '/>' +
        '<text class="ax-prov__name" x="' + (x + 12) + '" y="' + (y + 28) + '">' + F.esc(p.name) + '</text><text class="ax-prov__val" x="' + (x + 12) + '" y="' + (y + 54) + '">' + F.esc(fmt(v)) + '</text></g>';
    });
    return svg(W, 3 * (ch + gap) + 6, (o.label || 'By province') + '. Schematic layout, not to scale.', body) +
      '<p class="hint">Schematic: provinces are placed roughly where they lie, not drawn to scale.</p>' +
      table(o.label || 'By province', ['Province', o.metricName || 'Value'], list.map(function (p) { return [p.name, fmt(p[o.metric])]; }));
  };

  root.ZSStats = S;
  root.ZSCharts = C;
  root.ZSFormat = F;
})(typeof window !== 'undefined' ? window : globalThis);
