/* Zed Supply earnings calculator. js/main.js loads this file only when someone opens
   #/earnings, so the rest of the store stays light.

   A seller enters one product's price and costs and sees, side by side, what one order
   leaves them under each way of getting it to the buyer:
     - Zed Supply arranges the courier (the seller packs and hands it over)
     - the seller delivers it themselves
     - the buyer collects it
   Like Amazon's revenue calculator, but for how Zed Supply works: there is no Zed Supply
   warehouse, so the choice is how the parcel travels, not who stores the stock.

   Everything is worked out in this browser. Nothing is sent anywhere, and the figures are
   kept on the device only if the seller ticks "Keep these figures". Every line shows its
   working. Zed Supply's commission isn't decided yet, so it is a figure the seller types,
   clearly marked as not confirmed, and it counts as 0 until they do. */
(function () {
  'use strict';

  var KEY = 'earnings';
  var FIELDS = ['price', 'cost', 'qty', 'commission', 'packaging', 'cashout', 'taxMode', 'taxRate',
    'handover', 'ownTrip', 'ownTime', 'ownRate', 'keepFee', 'buyerFee', 'collectCost', 'zone', 'kg'];
  var DEFAULTS = { price: '', cost: '', qty: '1', commission: '', packaging: '', cashout: '', taxMode: 'none', taxRate: '',
    handover: '', ownTrip: '', ownTime: '', ownRate: '', keepFee: false, buyerFee: '', collectCost: '', zone: 'town', kg: '1' };
  var ZONES = { town: 'Same town', province: 'Same province', country: 'Elsewhere in Zambia' };
  var METHODS = [
    { id: 'zs', name: 'Zed Supply arranges the courier', short: 'Zed Supply courier' },
    { id: 'own', name: 'You deliver it yourself', short: 'You deliver' },
    { id: 'collect', name: 'The buyer collects', short: 'Buyer collects' }
  ];

  function num(v) { var n = Number(String(v == null ? '' : v).replace(/,/g, '').trim()); return isFinite(n) ? n : 0; }
  function money(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  function kwacha(n) { var neg = n < 0; return (neg ? '−' : '') + 'K' + Math.abs(money(n)).toLocaleString('en-ZM', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function pct(n) { return (Math.round(n * 10) / 10).toLocaleString('en-ZM') + '%'; }

  /* The sums, kept apart from the page so the tests can check them.
     v: the form's values. buyerFee: the buyer's delivery fee for this parcel (from the rate
     card, or the seller's own figure), used only if the seller keeps it when delivering. */
  function calc(v) {
    var qty = Math.max(1, Math.floor(num(v.qty)) || 1), price = num(v.price), cost = num(v.cost);
    var sales = money(price * qty), goods = money(cost * qty);
    var c = Math.min(Math.max(num(v.commission), 0), 100) / 100, m = Math.min(Math.max(num(v.cashout), 0), 100) / 100;
    var r = Math.max(num(v.taxRate), 0) / 100;
    // Turnover tax is a share of sales; with VAT included in the price, the VAT is the part of the
    // price above the net amount (input VAT the seller can reclaim isn't counted here)
    var taxShare = v.taxMode === 'turnover' ? r : v.taxMode === 'vat' ? r / (1 + r) : 0;
    var commission = money(sales * c), tax = money(sales * taxShare), packaging = money(num(v.packaging));
    var fee = Math.max(num(v.buyerFee), 0);
    return METHODS.map(function (method) {
      var delivery = 0, kept = 0, lines = [];
      if (method.id === 'zs') delivery = money(num(v.handover));
      if (method.id === 'own') {
        delivery = money(num(v.ownTrip) + num(v.ownTime) * num(v.ownRate));
        if (v.keepFee) kept = money(fee);
      }
      if (method.id === 'collect') delivery = money(num(v.collectCost));
      // Zed Supply pays out the sale less commission (and the delivery fee, if the seller keeps it);
      // moving that money to the bank or cashing it out costs the seller's own charge
      var payout = money(sales - commission + kept), cashout = money(payout * m);
      var profit = money(payout - cashout - goods - tax - packaging - delivery);
      // Lowest price per item that covers costs: profit is a straight line in the price
      var perKwacha = qty * (1 - c - taxShare - m * (1 - c));
      var fixed = goods + packaging + delivery - kept * (1 - m);
      var breakEven = perKwacha > 0 ? money(Math.max(fixed, 0) / perKwacha) : null;
      lines.push(['Sales', sales, price ? kwacha(price) + ' × ' + qty : '']);
      lines.push(['Commission', -commission, c ? pct(c * 100) + ' of sales (not confirmed)' : 'not set yet']);
      if (kept) lines.push(['Buyer\'s delivery fee you keep', kept, 'only if Zed Supply agrees (not decided)']);
      if (cashout) lines.push(['Cash-out charge', -cashout, pct(m * 100) + ' of ' + kwacha(payout)]);
      lines.push(['Cost of the goods', -goods, cost ? kwacha(cost) + ' × ' + qty : '']);
      if (tax) lines.push([v.taxMode === 'vat' ? 'VAT in the price' : 'Turnover tax', -tax, pct(taxShare * 100) + ' of sales']);
      if (packaging) lines.push(['Packaging', -packaging, '']);
      if (delivery) lines.push([method.id === 'own' ? 'Your delivery' : method.id === 'zs' ? 'Getting it to the courier' : 'Arranging collection', -delivery,
        method.id === 'own' && num(v.ownTime) ? kwacha(num(v.ownTrip)) + ' trip + ' + num(v.ownTime) + ' h × ' + kwacha(num(v.ownRate)) : '']);
      return { id: method.id, name: method.name, short: method.short, sales: sales, payout: payout, profit: profit,
        perItem: money(profit / qty), margin: sales ? Math.round(profit / sales * 1000) / 10 : 0, breakEven: breakEven, lines: lines };
    });
  }

  // The buyer's standard delivery fee from the rate card, when the shop has one
  function rateCardFee(rates, zone, kg) {
    var D = window.ZS_DELIVERY;
    if (!D || !rates || !rates.length) return null;
    var rate = D.rateFor(rates, zone, 'standard');
    return rate ? D.feeFor(rate, num(kg)) : null;
  }

  function mount(el, H) {
    var esc = H.esc, saved = H.store.get(KEY, null), keep = !!saved;
    var v = Object.assign({}, DEFAULTS, saved || {});
    function field(id, label, attrs, hint) {
      return '<div class="field"><label for="ec-' + id + '">' + label + '</label><input id="ec-' + id + '" data-k="' + id + '" inputmode="decimal" ' + attrs + ' value="' + esc(v[id]) + '"' +
        (hint ? ' aria-describedby="ec-' + id + '-hint"' : '') + '>' + (hint ? '<p class="hint" id="ec-' + id + '-hint">' + hint + '</p>' : '') + '</div>';
    }
    el.innerHTML =
      '<section class="sp-card" aria-labelledby="ec-in-title"><h2 id="ec-in-title">1. Your product</h2><form class="form" id="ec-form" novalidate>' +
        '<div class="field-row">' + field('price', 'Selling price per item (K)', 'type="number" min="0" step="0.01"') + field('cost', 'What each item costs you (K)', 'type="number" min="0" step="0.01"') +
          field('qty', 'Items in a typical order', 'type="number" min="1" step="1"') + '</div>' +
        '<div class="field-row">' + field('commission', 'Zed Supply commission (%)', 'type="number" min="0" max="50" step="0.1" placeholder="[COMMISSION RATE]"',
            'Not decided yet. Type a figure to see its effect; it counts as 0 until you do.') +
          field('packaging', 'Packaging per order (K)', 'type="number" min="0" step="0.01"') +
          field('cashout', 'Mobile money or bank charge (% of your payout)', 'type="number" min="0" max="20" step="0.1"', 'What you pay to withdraw or move the money.') + '</div>' +
        '<div class="field-row"><div class="field"><label for="ec-taxMode">Tax on your sales</label><select id="ec-taxMode" data-k="taxMode">' +
          [['none', 'Leave tax out'], ['turnover', 'Turnover tax (a share of sales)'], ['vat', 'VAT, included in my price']].map(function (o) { return '<option value="' + o[0] + '"' + (v.taxMode === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
          '</select></div>' + field('taxRate', 'Tax rate (%)', 'type="number" min="0" max="50" step="0.1"', 'Use the rate ZRA applies to your business. Check with ZRA or your accountant.') + '</div>' +
        '<fieldset class="field"><legend>Zed Supply arranges the courier</legend><div class="field-row">' +
          field('handover', 'Your cost to hand it over (K per order)', 'type="number" min="0" step="0.01"', 'For example transport to a drop-off point. The buyer pays the courier\'s fee.') + '</div></fieldset>' +
        '<fieldset class="field"><legend>You deliver it yourself</legend><div class="field-row">' +
          field('ownTrip', 'Fuel or fares per delivery (K)', 'type="number" min="0" step="0.01"') + field('ownTime', 'Hours it takes', 'type="number" min="0" step="0.25"') +
          field('ownRate', 'What an hour of your time is worth (K)', 'type="number" min="0" step="0.01"') + '</div>' +
          '<div class="check"><input type="checkbox" id="ec-keepFee" data-k="keepFee"' + (v.keepFee ? ' checked' : '') + '><label for="ec-keepFee">Show it as if I keep the buyer\'s delivery fee <small>Not decided yet: today the buyer\'s delivery fee goes to Zed Supply</small></label></div>' +
          '<div class="field-row" id="ec-fee-row"' + (v.keepFee ? '' : ' hidden') + '><div class="field"><label for="ec-zone">Buyer is</label><select id="ec-zone" data-k="zone">' +
            Object.keys(ZONES).map(function (z) { return '<option value="' + z + '"' + (v.zone === z ? ' selected' : '') + '>' + ZONES[z] + '</option>'; }).join('') + '</select></div>' +
            field('kg', 'Parcel weight (kg)', 'type="number" min="0" step="0.1"') + field('buyerFee', 'Buyer\'s delivery fee (K)', 'type="number" min="0" step="0.01"', 'The buyer\'s standard delivery fee.') + '</div></fieldset>' +
        '<fieldset class="field"><legend>The buyer collects</legend><div class="field-row">' +
          field('collectCost', 'Your cost per collection (K)', 'type="number" min="0" step="0.01"', 'For example airtime to arrange it. Some buyers won\'t travel, so expect fewer orders.') + '</div></fieldset>' +
        '<div class="check"><input type="checkbox" id="ec-keep"' + (keep ? ' checked' : '') + '><label for="ec-keep">Keep these figures on this device</label></div>' +
        '<div class="sp-buttons"><button class="btn btn--secondary" type="button" id="ec-clear">Clear</button></div>' +
      '</form></section>' +
      '<section class="sp-card" aria-labelledby="ec-out-title"><h2 id="ec-out-title">2. What one order leaves you</h2><div id="ec-out" aria-live="polite"></div></section>' +
      '<p class="hint">These are estimates from your own figures. Zed Supply\'s seller fees, payout timing and terms are in the <a href="terms.html#sellers">seller agreement</a>; where it still shows a placeholder, that part isn\'t decided.</p>';

    var form = el.querySelector('#ec-form'), out = el.querySelector('#ec-out');
    var rates = (H.rates && H.rates()) || [];
    function read() {
      FIELDS.forEach(function (k) {
        var input = form.querySelector('[data-k="' + k + '"]');
        if (input) v[k] = input.type === 'checkbox' ? input.checked : input.value;
      });
    }
    function draw() {
      read();
      el.querySelector('#ec-fee-row').hidden = !v.keepFee;
      // The buyer's fee comes from the rate card when there is one; otherwise the seller types it
      var cardFee = rateCardFee(rates, v.zone, v.kg), feeInput = form.querySelector('#ec-buyerFee'), feeHint = form.querySelector('#ec-buyerFee-hint');
      if (cardFee != null) { feeInput.value = cardFee; feeInput.readOnly = true; v.buyerFee = String(cardFee); feeHint.textContent = 'Standard delivery from Zed Supply\'s price list.'; }
      else { feeInput.readOnly = false; feeHint.textContent = 'Zed Supply confirms delivery fees on WhatsApp for now, so enter what you expect.'; }
      if (keep) H.store.set(KEY, FIELDS.reduce(function (o, k) { o[k] = v[k]; return o; }, {}));
      var invalid = Array.prototype.find.call(form.querySelectorAll('input[type="number"]'), function (input) {
        return !input.closest('[hidden]') && !input.validity.valid;
      });
      if (invalid) { out.innerHTML = '<p>Check the value for ' + esc(invalid.labels[0].textContent) + '.</p>'; return; }
      if (!num(v.price)) { out.innerHTML = '<p>Enter a selling price to see your earnings.</p>'; return; }
      var results = calc(v), best = results.reduce(function (a, b) { return b.profit > a.profit ? b : a; });
      // A redraw (typing, or a field reporting its change when focus leaves it) keeps open working open
      var open = Array.prototype.map.call(out.querySelectorAll('details[open][data-method]'), function (d) { return d.dataset.method; });
      out.innerHTML = (num(v.commission) ? '' : '<p class="notice">Zed Supply\'s commission isn\'t decided yet, so it isn\'t taken off below. Enter a figure above to see its effect.</p>') +
        '<div class="ec-grid">' + results.map(function (r) {
          var top = r.id === best.id && results.filter(function (x) { return x.profit === best.profit; }).length === 1;
          return '<article class="ec-col' + (top ? ' is-best' : '') + '" aria-labelledby="ec-' + r.id + '-h"><h3 id="ec-' + r.id + '-h">' + esc(r.name) + (top ? ' <span class="badge ec-badge">Most for you</span>' : '') + '</h3>' +
            '<p class="ec-profit"><span>Profit per order</span><strong class="' + (r.profit < 0 ? 'is-loss' : '') + '">' + kwacha(r.profit) + '</strong></p>' +
            '<dl class="totals"><div><dt>Per item</dt><dd>' + kwacha(r.perItem) + '</dd></div><div><dt>Margin</dt><dd>' + pct(r.margin) + '</dd></div>' +
              '<div><dt>Zed Supply pays you</dt><dd>' + kwacha(r.payout) + '</dd></div>' +
              '<div><dt>Estimated break-even price</dt><dd>' + (r.breakEven == null ? 'None: charges take the whole price' : kwacha(r.breakEven) + ' per item') + '</dd></div></dl>' +
            '<details class="sp-working" data-method="' + r.id + '"' + (open.indexOf(r.id) !== -1 ? ' open' : '') + '><summary>Show working</summary><ol>' + r.lines.map(function (l) {
              return '<li>' + esc(l[0]) + ': <strong>' + kwacha(l[1]) + '</strong>' + (l[2] ? ' <small>(' + esc(l[2]) + ')</small>' : '') + '</li>';
            }).join('') + '<li>Profit: <strong>' + kwacha(r.profit) + '</strong></li></ol></details></article>';
        }).join('') + '</div>' +
        '<p class="hint">Zed Supply pays you after the buyer receives the order and the holding period in the seller agreement passes. Delivering yourself also means your time on the road; collection may lose buyers who won\'t travel.</p>';
    }
    form.addEventListener('input', draw);
    // Typed figures redraw as they change; "change" only matters for lists and ticks. Redrawing when a
    // text box loses focus would replace the "Show working" button between press and click.
    form.addEventListener('change', function (e) { if (e.target.tagName === 'SELECT' || e.target.type === 'checkbox') draw(); });
    el.querySelector('#ec-keep').addEventListener('change', function () {
      keep = this.checked;
      if (keep) { read(); H.store.set(KEY, FIELDS.reduce(function (o, k) { o[k] = v[k]; return o; }, {})); H.toast('Your figures are kept on this device'); }
      else { if (H.store.remove) H.store.remove(KEY); else H.store.set(KEY, null); H.toast('Figures removed from this device'); }
    });
    el.querySelector('#ec-clear').addEventListener('click', function () {
      v = Object.assign({}, DEFAULTS);
      FIELDS.forEach(function (k) { var input = form.querySelector('[data-k="' + k + '"]'); if (!input) return; if (input.type === 'checkbox') input.checked = !!v[k]; else input.value = v[k]; });
      draw();
    });
    draw();
  }

  window.ZSEarnings = { mount: mount, calc: calc, rateCardFee: rateCardFee };
})();
