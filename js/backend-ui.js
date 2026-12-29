/* Connected buyer journeys. Demo mode always retains its isolated sample experience. */
(function () {
  'use strict';
  var ext = window.ZSExt = window.ZSExt || { hooks: {}, views: {} }, B = window.ZSBackend, ready = {}, navigation = 0;
  function Z() { return window.ZS; }
  function active() { return B && B.enabled() && Z() && !Z().S.isSample; }
  function esc(value) { return Z().esc(value); }
  function errorHTML(error) { return '<p class="form-status is-error" role="alert">' + esc(error.message) + '</p>'; }
  function show(body, title) { Z().show(Z().crumbs([[title]]) + Z().head(esc(title)) + body, title); }
  function account() {
    var p = B.profile();
    if (p) {
      show('<section class="card"><h2>Hello, ' + esc(p.name || p.email || 'shopper') + '</h2><p>Your contact is verified. Orders and support requests below are stored securely for this account.</p>' +
        '<div class="btn-row"><a class="btn btn--primary" href="#/orders">Your orders</a><a class="btn btn--secondary" href="#/complaints">Support requests</a><a class="btn btn--secondary" href="#/team">Store team</a><a class="btn btn--secondary" href="#/fulfilment">Store fulfilment</a><a class="btn btn--secondary" href="#/pricing">Price rules</a>' + (p.is_staff ? '<a class="btn btn--primary" href="admin/index.html">Admin panel</a>' : '') + '<a class="btn btn--secondary" href="#/device">Data on this device</a>' +
        '<button class="btn btn--secondary" id="secure-signout" type="button">Sign out</button></div><p class="form-status" role="status"></p></section>' +
        Z().businessFormHTML({ name: p.business_name || '', tpin: p.business_tpin || '', address: p.business_address || '' }) + '<div id="cart-reminders"></div><div id="team-invites"></div><div id="seller-application"></div>' + yourDataHTML(), 'My Account');
      teamInvites(); applicationStatus(); cartReminders(); bindYourData();
      Z().bindBusinessForm(function (b) {
        return B.rpc('set_business_details', { business: b ? b.name : null, tpin: b ? b.tpin || null : null, address: b ? b.address || null : null }).then(function () { return B.identity(); });
      });
      document.getElementById('secure-signout').onclick = async function () { this.disabled = true; clearTimeout(cartTimer); cartTimer = null; try { await B.signOut(); } catch (e) { /* local tokens are cleared even when logout is unavailable */ } ready = {}; remindOn = null; Z().refreshCounts(); Z().route(); };
      return;
    }
    show('<div class="duo"><form class="form form--card" id="secure-signin"><h2>Sign in with a one-time code</h2><p>We send a code to your email. Your session stays in this tab until you sign out or close it.</p>' +
      '<div class="field"><label for="secure-name">Your name</label><input id="secure-name" autocomplete="name" maxlength="60" required></div>' +
      '<div class="field"><label for="secure-email">Email</label><input id="secure-email" type="email" autocomplete="email" maxlength="254" required></div>' +
      '<button class="btn btn--primary" type="submit">Send code</button><p class="form-status" role="status"></p></form>' +
      '<form class="form form--card" id="secure-verify" hidden><h2>Enter your code</h2><label for="secure-code">Email code</label><input id="secure-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" maxlength="10" required>' +
      '<button class="btn btn--primary" type="submit">Verify and sign in</button><p class="form-status" role="status"></p></form></div>', 'My Account');
    var email = '';
    bind('secure-signin', async function (form) {
      email = document.getElementById('secure-email').value.trim();
      await B.sendCode(email, document.getElementById('secure-name').value.trim());
      form.querySelector('[role="status"]').textContent = 'If delivery is available, your code is on its way. Check your inbox and spam folder.';
      document.getElementById('secure-verify').hidden = false; document.getElementById('secure-code').focus();
    });
    bind('secure-verify', async function () {
      await B.verifyCode(email, document.getElementById('secure-code').value.trim());
      // The cart's voucher answers are tied to the account, so they're asked again after this
      Z().refreshCounts(); Z().route();
    });
  }
  function bind(id, action) {
    var form = document.getElementById(id);
    form.onsubmit = async function (e) {
      e.preventDefault(); var button = form.querySelector('button[type="submit"]'), status = form.querySelector('[role="status"]');
      button.disabled = true; status.textContent = '';
      try { await action(form, e.submitter ? e.submitter.value : ''); } catch (err) { status.textContent = err.message; status.classList.add('is-error'); }
      finally { button.disabled = false; }
    };
  }
  function requireUser() { if (B.profile()) return true; show('<p>Sign in to see your secure account records.</p><a class="btn btn--primary" href="#/account">Sign in</a>', 'Sign in required'); return false; }
  ext.hooks.serverCheckout = function (checkout) {
    if (!active()) return;
    var box = document.getElementById('server-checkout-review');
    if (!B.profile()) { box.innerHTML = '<p><a href="#/account">Sign in with a verified account to place this order.</a></p>'; return; }
    if (!/^\+?260\d{9}$/.test(checkout.recipient_phone)) { box.innerHTML = '<p role="alert">Enter a recipient phone number in +260 format.</p>'; return; }
    var payload = Object.assign({}, checkout);
    try {
      payload.items = checkout.items.map(function (it) {
        var row = it.p._server;
        if (!row) throw new Error('Reload this listing from the server before ordering.');
        var variant = (row.variants || []).find(function (v) { return v.sku === it.sku; });
        if (it.opt && it.opt.commit && !it.opt.commitmentId) throw new Error('A proposed price needs an accepted seller offer before checkout.');
        if ((row.options || []).length && !variant) throw new Error('Choose an available variation for each item.');
        return { product_id: row.id, variant_id: variant ? variant.id : null, quantity: it.qty,
          addons: ((it.opt && it.opt.addons) || []).map(function (i) { var component = row.components[i]; if (!component || component.kind !== 'addon') throw new Error('Review your selected add-ons.'); return component.id; }),
          commitment_id: it.opt && it.opt.commitmentId || null };
      });
    } catch (e) { box.innerHTML = errorHTML(e); return; }
    var quoteId = ++navigation;
    box.innerHTML = '<p role="status">Checking current prices and stock…</p>';
    B.rpc('checkout_quote', { p: payload }).then(function (quote) {
      if (quoteId !== navigation || !box.isConnected) return;
      var pending = !!quote.delivery_pending, fee = quote.delivery == null ? null : Number(quote.delivery), grand = Number(quote.grand_total != null ? quote.grand_total : quote.total);
      box.innerHTML = '<section class="notice"><h3>Review your server total</h3><dl class="totals">' + (Number(quote.discount) ? '<div class="is-save"><dt>Voucher' + (payload.voucher_code ? ' ' + esc(payload.voucher_code) : '') + '</dt><dd>−' + Z().kwacha(Number(quote.discount)) + '</dd></div>' : '') + '<div><dt>Items and applicable tax' + (Number(quote.discount) ? ', after the voucher' : '') + '</dt><dd>' + Z().kwacha(Number(quote.total)) + '</dd></div>' +
        '<div><dt>Delivery' + (quote.delivery_speed ? ' · ' + esc(Z().speedName(quote.delivery_speed)) : '') + '</dt><dd>' + (pending ? 'To be quoted' : Z().feeText(fee)) + '</dd></div>' +
        '<div class="is-total"><dt>' + (pending ? 'Total before delivery' : 'Order total') + '</dt><dd>' + Z().kwacha(grand) + '</dd></div></dl>' +
        '<p>' + (pending ? 'Delivery is still to be quoted. Payment stays unavailable until it is.' : fee === 0 && payload.fulfilment !== 'collection' ? 'Delivery is free for this order.' : 'Stock and the delivery fee are checked again when you place the order.') + '</p>' +
        '<button class="btn btn--primary" type="button" id="confirm-server-order">Place order' + (pending ? ' for ' + Z().kwacha(grand) + ' before delivery' : ' · ' + Z().kwacha(grand)) + '</button><p role="status"></p></section>';
      payload.expected_total_zmw = Number(quote.total);
      if (!pending) payload.expected_delivery_zmw = fee; else delete payload.expected_delivery_zmw;
      document.getElementById('confirm-server-order').onclick = async function () {
        var button = this, status = box.querySelector('[role="status"]'); button.disabled = true;
        try {
          var order = await B.placeOrder(payload);
          Z().rememberWished(order.ref, checkout.items.map(function (it) { return it.p.id; }));
          Z().clearCheckout(); location.hash = '#/order/' + encodeURIComponent(order.ref) + '?placed=1';
        } catch (e) { status.textContent = e.message + ' Retry uses the same order reference.'; button.disabled = false; }
      };
    }).catch(function (error) { if (quoteId === navigation && box.isConnected) box.innerHTML = errorHTML(error); });
  };
  // The cart asks the server about every voucher code: whether this buyer
  // can use it, and what it takes off. The order is checked again when it's placed.
  ext.hooks.voucherAccount = function () { return active() ? B.profile() : null; };
  ext.hooks.invalidateCheckoutQuote = function () { navigation++; };
  ext.hooks.voucherCheck = function (code, done) {
    if (!active()) return;
    if (!B.profile()) { setTimeout(function () { done({ reason: 'Sign in to use a voucher.' }); }); return true; }
    B.rpc('voucher_check', { p_code: code }).then(function (r) {
      var num = function (x) { return x == null ? null : Number(x); };
      done(r && r.valid ? { voucher: { code: r.code, label: r.label || '', percent: num(r.percent), amount: num(r.amount), maxOff: num(r.max_off), minSpend: Number(r.min_spend) || 0 } }
        : { reason: (r && r.reason ? r.reason + '.' : 'That voucher code isn\'t valid.') });
    }, function (e) { done({ reason: e.message }); });
    return true;
  };
  // The cart asks courier-quote for the chosen courier's live price; the server saves it for 30
  // minutes and checkout charges exactly that. Without a connected courier, the rate card stands.
  var liveTimer = null;
  ext.hooks.deliveryLive = function (ctx) {
    if (!active()) return;
    clearTimeout(liveTimer);
    liveTimer = setTimeout(function () {
      var items;
      try {
        items = ctx.items.map(function (it) {
          var row = it.p._server; if (!row) throw new Error('not from the server');
          var v = (row.variants || []).find(function (x) { return x.sku === it.sku; });
          return { product_id: row.id, variant_id: v ? v.id : null, quantity: it.qty };
        });
      } catch (e) { return; }
      B.fn('courier-quote', { items: items, buyer_town: ctx.buyer_town, buyer_province_id: ctx.buyer_province_id, fulfilment: ctx.fulfilment,
        delivery_speed: ctx.delivery_speed, courier_id: ctx.courier_id, items_total_zmw: ctx.items_total_zmw }).then(ctx.apply, function () { /* the rate card stands */ });
    }, 350);
  };
  function invalidateQuote(e) {
    if (!active() || !e.target.closest('#checkout-steps')) return;
    var box = document.getElementById('server-checkout-review');
    if (box && box.innerHTML) { navigation++; box.innerHTML = '<p>Order details changed. Review the server total again before placing it.</p>'; }
  }
  document.addEventListener('input', invalidateQuote); document.addEventListener('change', invalidateQuote);
  async function catalogue(path, query, ticket) {
    var department = path[0] === 'dept' ? path[1] : query.get('dept') || null, term = query.get('q') || '', after = query.get('after') || '';
    var sub = query.get('sub') || '', sort = ['asc', 'desc', 'rating'].indexOf(query.get('sort')) !== -1 ? query.get('sort') : '', stockOnly = query.get('stock') === '1';
    var afterValue = query.get('av'), rows, onServer = true;
    // The server applies the subcategory, stock and sort across every listing (migration 037).
    // Before that's applied, it falls back to one page at a time and says so.
    try {
      rows = await B.rpc('catalogue_browse', { search: term, department: department, subcategory: sub || null, sort: sort, in_stock: stockOnly,
        after_id: after, after_value: afterValue === null || afterValue === '' || isNaN(Number(afterValue)) ? null : Number(afterValue), page_size: 25 });
    } catch (e) {
      if (e.status !== 404) throw e;
      onServer = false;
      rows = await B.rpc('catalogue_page', { search: term, department: department, after_id: after, page_size: 25 });
    }
    if (ticket !== navigation) return;
    var more = rows.length > 24; rows = rows.slice(0, 24); Z().ingest(rows);
    var deptObj = department ? Z().dept(department) : null;
    var subObj = deptObj && sub && deptObj.subs ? deptObj.subs.find(function (s) { return s.id === sub; }) : null;
    var title = term ? 'Results for “' + term + '”' : subObj ? subObj.name : deptObj ? deptObj.name : 'Search products';
    var crumbs = deptObj
      ? Z().crumbs([['Categories', '#/departments']].concat(subObj ? [[deptObj.name, '#/dept/' + department], [subObj.name]] : [[deptObj.name]]))
      : Z().crumbs([[title]]);
    var subChips = deptObj && deptObj.subs && deptObj.subs.length
      ? '<ul class="chips" aria-label="' + esc(deptObj.short || deptObj.name) + ' categories"><li><a class="chip" href="#/dept/' + encodeURIComponent(department) + '"' + (!sub ? ' aria-current="page"' : '') + '>All ' + esc(deptObj.short || deptObj.name) + '</a></li>' +
        deptObj.subs.map(function (s) {
          return '<li><a class="chip" href="#/dept/' + encodeURIComponent(department) + '?sub=' + encodeURIComponent(s.id) + '"' + (sub === s.id ? ' aria-current="page"' : '') + '>' + esc(s.name) + '</a></li>';
        }).join('') + '</ul>'
      : '';
    var shown = rows.map(function (r) { return Z().product(r.id); }).filter(Boolean);
    if (!onServer) {
      if (sub) shown = shown.filter(function (p) { return p.sub === sub; });
      if (stockOnly) shown = shown.filter(function (p) { return ['in', 'low'].indexOf(Z().ZP.stockState(p)) !== -1; });
      if (sort === 'asc' || sort === 'desc') shown.sort(function (a, b) { var d = Z().priceOf(a).now - Z().priceOf(b).now; return sort === 'asc' ? d : -d; });
      if (sort === 'rating') shown.sort(function (a, b) { return (Z().ratingOf(b) || { avg: 0 }).avg - (Z().ratingOf(a) || { avg: 0 }).avg; });
    }
    // The next page starts after the last listing here, and its price or rating when sorted
    var last = rows[rows.length - 1], lastValue = last && onServer ? (sort === 'asc' || sort === 'desc' ? last.price_zmw : sort === 'rating' ? (last.average_rating || 0) : null) : null;
    var nextParams = ['q=' + encodeURIComponent(term), department ? 'dept=' + encodeURIComponent(department) : '', sub ? 'sub=' + encodeURIComponent(sub) : '', sort ? 'sort=' + encodeURIComponent(sort) : '', stockOnly ? 'stock=1' : '',
      last ? 'after=' + encodeURIComponent(last.id) : '', lastValue != null ? 'av=' + encodeURIComponent(lastValue) : ''].filter(Boolean).join('&');
    // Z().show directly: this page draws its own breadcrumb and heading
    Z().show(crumbs + Z().head(esc(title), deptObj && deptObj.tagline ? esc(deptObj.tagline) : '') + subChips +
      '<form class="form" id="server-search"><div class="field"><label for="server-query">Search products</label><input id="server-query" maxlength="100" value="' + esc(term) + '"></div>' +
      '<div class="field"><label for="server-dept">Department</label><select id="server-dept"><option value="">All departments</option>' + Z().D.departments.map(function (d) { return '<option value="' + esc(d.id) + '"' + (d.id === department ? ' selected' : '') + '>' + esc(d.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="server-sort">Sort by</label><select id="server-sort"><option value="">Relevance</option><option value="asc"' + (sort === 'asc' ? ' selected' : '') + '>Price: low to high</option><option value="desc"' + (sort === 'desc' ? ' selected' : '') + '>Price: high to low</option><option value="rating"' + (sort === 'rating' ? ' selected' : '') + '>Top rated</option></select></div>' +
      '<label class="inline-check"><input type="checkbox" id="server-stock"' + (stockOnly ? ' checked' : '') + '> In stock</label>' +
      '<button class="btn btn--primary" type="submit">Search</button></form><p role="status">' +
        (shown.length ? 'Showing ' + shown.length + ' result' + (shown.length === 1 ? '' : 's') + ' on this page' +
            (!onServer && more && (sort || sub || stockOnly) ? ', sorted and filtered within this page. More are on the next page.' : more ? '. More are on the next page.' : '.')
          : !onServer && more ? 'None of the listings on this page match. Try the next page.' : 'No matching listings. Try fewer words or another department.') + '</p>' +
      '<ul class="grid">' + Z().cards(shown) + '</ul>' +
      (more ? '<a class="btn btn--secondary" href="#/search?' + nextParams + '">Next page</a>' : ''), title);
    document.getElementById('server-search').onsubmit = function (e) {
      e.preventDefault();
      var nextDept = document.getElementById('server-dept').value, nextSort = document.getElementById('server-sort').value, nextStock = document.getElementById('server-stock').checked;
      var q = 'q=' + encodeURIComponent(document.getElementById('server-query').value.trim()) + '&dept=' + encodeURIComponent(nextDept) +
        (nextDept === department && sub ? '&sub=' + encodeURIComponent(sub) : '') +
        (nextSort ? '&sort=' + encodeURIComponent(nextSort) : '') + (nextStock ? '&stock=1' : '');
      location.hash = '#/search?' + q;
    };
  }
  // The server's receipt, drawn with the storefront's own receipt design, and sent by WhatsApp or email
  async function receipt(ref, query, ticket) {
    if (!requireUser()) return;
    var r = await B.rpc('order_receipt', { order_ref: ref });
    if (ticket !== navigation) return;
    var m = { ref: r.ref, date: String(r.created_at).slice(0, 10), status: r.status, name: r.name || '', whatsapp: '', email: '', mode: r.fulfilment === 'delivery' ? 'delivery' : 'collection',
      deliverTo: r.deliver_to || r.buyer_town || '', sample: false, paid: r.payment_status === 'paid', payment: r.payment_method || '', vat: Number(r.vat) || 0, vatRate: r.vat_rate, vatIncluded: r.vat_included,
      lines: r.items.map(function (i) { return { title: i.title, label: '', qty: String(i.quantity), each: Number(i.unit_price), total: Number(i.unit_price) * i.quantity, seller: i.seller }; }),
      sub: Number(r.subtotal), save: 0, voucher: Number(r.discount) ? { code: r.voucher_code || 'Voucher', off: Number(r.discount) } : null,
      delivery: r.fulfilment === 'delivery' ? { speed: r.delivery_speed || 'standard', fee: r.delivery == null ? null : Number(r.delivery), pending: r.delivery == null,
        parcels: r.parcels.map(function (p) { return { seller: p.seller_id, sellerName: p.seller, speed: p.speed, fee: p.fee == null ? null : Number(p.fee), free: p.free, pending: p.fee == null, courier: p.courier_id || '' }; }) } : null,
      total: Number(r.grand_total), business: r.business_name ? { name: r.business_name, tpin: r.business_tpin, address: r.business_address } : null, gift: r.hide_prices ? { noPrice: true } : null };
    m.giftReceipt = !!(r.hide_prices && query && query.get('gift') === '1');
    var p = B.profile() || {};
    Z().show(Z().crumbs([['Orders', '#/orders'], [m.ref, '#/order/' + encodeURIComponent(m.ref)], ['Receipt']]) +
      '<div class="receipt-actions no-print"><button class="btn btn--primary" type="button" data-receipt-pdf="' + esc(m.ref) + '">Download PDF</button><button class="btn btn--secondary" type="button" data-print-receipt>Print</button>' +
      (r.hide_prices ? '<a class="btn btn--secondary" href="#/receipt/' + encodeURIComponent(m.ref) + (m.giftReceipt ? '' : '?gift=1') + '">' + (m.giftReceipt ? 'Show prices' : 'Gift receipt (no prices)') + '</a>' : '') + '<a class="btn btn--secondary" href="#/order/' + encodeURIComponent(m.ref) + '">Back to order</a></div>' +
      '<form class="form form--card no-print" id="send-receipt"><h2>Send this receipt</h2><div class="field-row"><div class="field"><label for="rc-channel">Send by</label><select id="rc-channel"><option value="whatsapp">WhatsApp</option><option value="email">Email</option></select></div>' +
      '<div class="field"><label for="rc-to">To</label><input id="rc-to" maxlength="200" required value="' + esc(p.phone || '') + '" data-email="' + esc(p.email || '') + '" data-phone="' + esc(p.phone || '') + '"></div></div>' +
      '<button class="btn btn--secondary" type="submit">Send receipt</button><p class="form-status" role="status"></p></form>' + Z().receiptHTML(m), 'Receipt ' + m.ref);
    var channel = document.getElementById('rc-channel'), to = document.getElementById('rc-to');
    channel.onchange = function () { to.value = to.getAttribute(channel.value === 'email' ? 'data-email' : 'data-phone'); to.type = channel.value === 'email' ? 'email' : 'tel'; };
    bind('send-receipt', async function (form) {
      await B.rpc('send_receipt', { order_ref: m.ref, channel: channel.value, destination: to.value.trim() });
      form.querySelector('[role="status"]').textContent = 'Sent to the queue: it arrives in a few minutes.';
    });
    Z().rememberReceipt(m);
    if (query && query.get('print') === '1') setTimeout(function () { window.print(); }, 250);
    if (query && query.get('pdf') === '1') Z().downloadReceiptPdf(m.ref);
  }
  /* Rider sign-up (settings.riders.open): apply from a verified account, follow the decision */
  var RIDER_FIELDS = 'id,full_name,phone,email,town,areas,vehicle,owns_vehicle,availability,experience,has_licence,status,staff_note,created_at,updated_at,decided_at';
  async function riderApply(ticket) {
    var title = 'Deliver with Zed Supply', p = B.profile();
    if (!p) { show(Z().riderChecksHTML() + '<p>Sign in with your email to apply. You can follow your application here.</p><a class="btn btn--primary" href="#/account">Sign in to apply</a>', title); return; }
    var rows = await B.read('rider_applications?select=' + RIDER_FIELDS + '&user_id=eq.' + p.id + '&order=created_at.desc&limit=1');
    if (ticket !== navigation) return;
    var a = rows[0], editing = a && a.status === 'info_needed', open = a && ['new', 'review', 'vetting'].indexOf(a.status) !== -1;
    show('<div class="duo duo--gap">' + Z().riderChecksHTML() + '<div>' + (a ? Z().riderStatusHTML(a) : '') +
      (open ? '<p><button class="btn btn--secondary btn--danger" type="button" id="rd-withdraw">Withdraw application</button></p>' : Z().riderFormHTML(editing ? a : { full_name: p.name, phone: p.phone }, p.email)) + '</div></div>', title);
    var wd = document.getElementById('rd-withdraw');
    if (wd) wd.onclick = function () { if (window.confirm('Withdraw your rider application?')) rpcButton(wd, 'withdraw_rider_application', { application: a.id }, function () { Z().toast('Application withdrawn'); Z().route(); }); };
    var form = document.getElementById('rider-apply');
    if (form) form.onsubmit = async function (e) {
      e.preventDefault();
      var v = Z().readRiderForm(), st = form.querySelector('[role="status"]'), btn = form.querySelector('button[type="submit"]');
      st.className = 'form-status' + (v.error ? ' is-error' : ''); st.textContent = v.error || '';
      if (v.error) return;
      btn.disabled = true;
      try {
        await B.rpc('submit_rider_application', { full_name: v.full_name, phone: v.phone, town: v.town, vehicle: v.vehicle, owns_vehicle: v.owns_vehicle, is_adult: v.is_adult,
          has_licence: v.has_licence, has_smartphone: v.has_smartphone, can_get_clearance: v.can_get_clearance, areas: v.areas || null, availability: v.availability, experience: v.experience || null });
        Z().toast('Application sent. We\'ll be in touch.', 'success'); Z().route();
      } catch (err) { st.className = 'form-status is-error'; st.textContent = err.message; btn.disabled = false; }
    };
  }
  async function orders(ref, ticket, query) {
    if (!requireUser()) return;
    var page = Math.max(1, parseInt(query && query.get('page'), 10) || 1), pageSize = 24, offset = (page - 1) * pageSize;
    var rows = await B.read('orders?select=id,ref,status,created_at,total_zmw,delivery_zmw,paid_zmw,payment_status,fulfilment,business_name,business_tpin,business_address,heavy_delivery,order_items(id,product_id,quantity,unit_price_zmw,products(title),order_item_addons(price_zmw))&user_id=eq.' + B.profile().id + (ref ? '&ref=eq.' + encodeURIComponent(ref) : '') + '&order=created_at.desc&limit=' + (ref ? 1 : pageSize + 1) + (ref ? '' : '&offset=' + offset));
    if (ticket !== navigation) return;
    if (!ref) {
      var hasMore = rows.length > pageSize;
      rows = rows.slice(0, pageSize);
      var nav = (page > 1 || hasMore) ? '<div class="receipt-actions">' + (page > 1 ? '<a class="btn btn--secondary" href="#/orders?page=' + (page - 1) + '">Previous page</a>' : '') + (hasMore ? '<a class="btn btn--secondary" href="#/orders?page=' + (page + 1) + '">Next page</a>' : '') + '</div>' : '';
      Z().show(Z().crumbs([['My Account', '#/account'], ['Your orders']]) + Z().head('Your orders') + '<ul class="orders">' + rows.map(function (o) { return '<li><a class="order-row" href="#/order/' + encodeURIComponent(o.ref) + '"><strong>' + esc(o.ref) + '</strong><span>' + esc(o.status) + ' · ' + Z().kwacha(Number(o.total_zmw) + Number(o.delivery_zmw || 0)) + '</span></a></li>'; }).join('') + '</ul>' + (!rows.length ? '<p>' + (page > 1 ? 'No more orders on this page.' : 'No server orders yet.') + '</p>' : '') + nav, 'Your orders');
      return;
    }
    var o = rows[0]; if (!o) throw new Error('No order was found for your account.');
    var events = await B.read('shipment_events?select=id,status,tracking_ref,note,handover,created_at&order_id=eq.' + o.id + '&order=created_at.asc&limit=100');
    var handover = /^(placed|confirmed|dispatched)$/.test(o.status) ? await B.read('order_handover_codes?select=code&order_id=eq.' + o.id) : [];
    var refunds = await B.read('refund_events?select=amount_zmw,payments!inner(order_id)&payments.order_id=eq.' + o.id + '&limit=100');
    var parcels = await B.read('order_parcels?select=seller_id,speed,fee_zmw,free,courier_id,tracking_ref,courier_status,min_days,max_days,latest_date,late_credit_code,late_credit_zmw,late_credit_ends&order_id=eq.' + o.id);
    var tracking = parcels.length ? await B.read('courier_tracking_events?select=seller_id,status,description,location,occurred_at&order_id=eq.' + o.id + '&order=occurred_at.desc&limit=100') : [];
    if (ticket !== navigation) return;
    show((query && query.get('placed') ? '<div class="placed" role="status"><p class="placed__title">Thank you, your order is placed</p><p>We\'ll confirm it on WhatsApp. Your receipt is ready to download or send.</p></div>' + Z().wishPromptHTML(o.ref) : '') +
      '<div class="receipt-actions"><a class="btn btn--primary" href="#/receipt/' + encodeURIComponent(o.ref) + '">View receipt</a><a class="btn btn--secondary" href="#/receipt/' + encodeURIComponent(o.ref) + '?pdf=1">Download PDF</a></div>' +
      '<section class="card"><h2>' + esc(o.ref) + '</h2><p>Order: ' + esc(o.status) + ' · Payment: ' + esc(o.payment_status) + '</p><dl class="totals"><div><dt>Items total</dt><dd>' + Z().kwacha(Number(o.total_zmw)) + '</dd></div><div><dt>Delivery</dt><dd>' + (o.delivery_zmw === null ? 'Awaiting confirmation; no final payment total yet' : Z().kwacha(Number(o.delivery_zmw))) + '</dd></div><div><dt>Paid</dt><dd>' + Z().kwacha(Number(o.paid_zmw)) + '</dd></div></dl>' +
      (o.business_name ? '<div class="deliver-box"><p class="deliver-box__label">Billed to</p><p>' + esc(o.business_name) + (o.business_tpin ? '<br>TPIN ' + esc(o.business_tpin) : '') + (o.business_address ? '<br>' + esc(o.business_address) : '') + '</p></div>' : '') +
      (handover[0] ? Z().handoverHTML(o.ref, handover[0].code) : '') +
      (o.heavy_delivery && o.fulfilment !== 'collection' ? '<p class="notice notice--freight">Truck delivery: the fee for heavy or bulky items is quoted before you pay.</p>' : '') +
      '<ul>' + o.order_items.map(function (i) { var label = (i.products && i.products.title) || i.product_id; return '<li><a href="#/product/' + encodeURIComponent(i.product_id) + '">' + esc(label) + '</a> × ' + i.quantity + ' · ' + Z().kwacha((Number(i.unit_price_zmw) + i.order_item_addons.reduce(function (sum, a) { return sum + Number(a.price_zmw); }, 0)) * i.quantity) + '</li>'; }).join('') + '</ul>' +
      '<p>Reconciled refunds: ' + Z().kwacha(refunds.reduce(function (sum, r) { return sum + Number(r.amount_zmw); }, 0)) + '</p>' +
      (parcels.length ? '<section class="parcels"><h3>' + (parcels.length === 1 ? 'Your parcel' : 'Your ' + parcels.length + ' parcels') + '</h3>' + parcels.map(function (p) {
        var c = p.courier_id ? Z().courier(p.courier_id) : null, url = Z().trackUrl(c, p.tracking_ref), evs = tracking.filter(function (t) { return t.seller_id === p.seller_id; });
        return '<article class="parcel"><p class="parcel__head"><strong>' + esc((Z().seller(p.seller_id) || {}).name || p.seller_id) + '</strong><span>' + esc(Z().speedName(p.speed)) + ' · ' + (p.fee_zmw == null ? 'fee to be quoted' : Z().feeText(Number(p.fee_zmw), p.free)) + '</span></p>' +
          (p.latest_date ? '<p class="pmeta">Promised by ' + esc(Z().dayText(p.latest_date)) + '</p>' : '') +
          (p.late_credit_code ? Z().lateCreditHTML(p) : '') +
          '<p class="pmeta">' + (c ? 'Courier: ' + esc(c.name) : 'Courier: arranged by Zed Supply') + ' · ' + (p.tracking_ref ? 'Tracking number <strong>' + esc(p.tracking_ref) + '</strong>' : 'tracking number added when it\'s sent') + '</p>' +
          (url ? '<a class="btn btn--secondary btn--sm" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Track with ' + esc(c.name) + '<span class="visually-hidden"> (opens in a new tab)</span></a>' : '') +
          (evs.length ? '<ol class="track-events" aria-label="Courier updates, newest first">' + evs.map(function (t, i) { return '<li' + (i ? '' : ' class="is-latest"') + '><span class="track-events__what">' + esc(Z().TRACK[t.status] || t.status) + '</span>' + (t.description ? '<span>' + esc(t.description) + '</span>' : '') + '<small>' + esc([t.location, new Date(t.occurred_at).toLocaleString('en-GB', { timeZone: 'Africa/Lusaka', dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · ')) + '</small></li>'; }).join('') + '</ol>' : '') + '</article>';
      }).join('') + '</section>' : '') +
      '<h2>Delivery updates</h2><ol>' + events.map(function (ev) { return '<li>' + esc(ev.status) + (ev.handover ? ' · confirmed with your handover code' : '') + ' · ' + esc(ev.tracking_ref || '') + '<p>' + esc(ev.note || '') + '</p></li>'; }).join('') + '</ol>' + (!events.length ? '<p>No delivery updates have been recorded yet.</p>' : '') +
      '<div id="order-share"></div><div id="order-cancel"></div>' +
      '<a class="btn btn--secondary" href="#/complaints?order=' + encodeURIComponent(o.ref) + '">Return or report a problem</a>' +
      ((Z().S.payments || {}).prompt && (o.fulfilment === 'collection' || o.delivery_zmw !== null) && o.status !== 'cancelled' && Number(o.total_zmw) + Number(o.delivery_zmw || 0) > Number(o.paid_zmw) ? '<form id="server-pay" class="form"><label for="pay-phone">Mobile number (+260…)</label><input id="pay-phone" type="tel" required pattern="\\+?260[0-9]{9}"><button type="submit" class="btn btn--primary">Request payment prompt</button><p role="status"></p></form>' : '') + '</section>', 'Order ' + o.ref);
    orderExtras(o, ticket);
    // One key per page view: a retry after a dropped connection replays the same request.
    var attemptKey = 'PAY-' + crypto.randomUUID();
    if (document.getElementById('server-pay')) bind('server-pay', async function (form) { await B.startPayment({ order_ref: o.ref, phone: document.getElementById('pay-phone').value, attempt_key: attemptKey }); form.querySelector('[role="status"]').textContent = 'Payment request submitted. Do not repeat it while its status is being confirmed.'; });
  }
  // Before acting, the buyer sees whether cancelling is instant, needs approval or is too late;
  // once the parcel is out they can share a link that shows its progress and nothing personal
  function orderExtras(o, ticket) {
    var cancelBox = document.getElementById('order-cancel'), shareBox = document.getElementById('order-share');
    if (o.status !== 'cancelled') B.rpc('cancel_options', { order_ref: o.ref }).then(function (c) {
      if (ticket !== navigation || !cancelBox.isConnected || !c || !c.message || c.state === 'cancelled') return;
      var can = c.state === 'instant' || c.state === 'request';
      cancelBox.innerHTML = '<section class="card order-cancel"><h3>Cancel this order</h3><p>' + esc(c.message) + '</p>' +
        (can ? '<form class="form" id="cancel-form"><label for="cancel-why">Reason (optional)</label><input id="cancel-why" maxlength="200">' +
          '<button class="btn btn--secondary btn--danger" type="submit">' + (c.state === 'instant' ? 'Cancel order now' : 'Ask to cancel') + '</button><p class="form-status" role="status"></p></form>' : '') + '</section>';
      if (can) bind('cancel-form', async function () {
        var r = await B.rpc('cancel_my_order', { order_ref: o.ref, reason: document.getElementById('cancel-why').value.trim() || null });
        Z().toast(esc(r.message), 'success'); Z().route();
      });
    }).catch(function () { /* a server without cancel_options: the return/problem link still works */ });
    if (!/^(dispatched|delivered)$/.test(o.status)) return;
    shareBox.innerHTML = '<section class="card order-share"><h3>Share tracking</h3><p>Send a link so someone else can follow this parcel. It shows progress only, not your name, address or phone number, and stops working 2 days after delivery.</p>' +
      '<div class="btn-row"><button class="btn btn--secondary" type="button" id="share-get">Get a tracking link</button></div><div id="share-out"></div><p class="form-status" role="status"></p></section>';
    var status = shareBox.querySelector('[role="status"]'), out = document.getElementById('share-out'), get = document.getElementById('share-get');
    function fail(err) { status.textContent = err.message; status.classList.add('is-error'); }
    get.onclick = async function () {
      get.disabled = true; status.textContent = ''; status.classList.remove('is-error');
      try {
        var r = await B.rpc('order_tracking_link', { order_ref: o.ref });
        var url = location.origin + location.pathname + '?demo=0#/track/' + r.token;
        get.hidden = true;
        out.innerHTML = '<label for="share-url">Tracking link</label><input id="share-url" readonly value="' + esc(url) + '">' +
          '<div class="btn-row"><a class="btn btn--primary btn--sm" href="https://wa.me/?text=' + encodeURIComponent('Follow my Zed Supply parcel ' + o.ref + ': ' + url) + '" target="_blank" rel="noopener noreferrer">Send on WhatsApp<span class="visually-hidden"> (opens in a new tab)</span></a>' +
          '<button class="btn btn--secondary btn--sm" type="button" id="share-copy">Copy link</button><button class="btn btn--secondary btn--sm" type="button" id="share-stop">Stop sharing</button></div>';
        document.getElementById('share-copy').onclick = function () {
          var field = document.getElementById('share-url'); field.select();
          if (!navigator.clipboard || !navigator.clipboard.writeText) { status.textContent = 'Select the link and copy it.'; return; }
          navigator.clipboard.writeText(url).then(function () { status.textContent = 'Link copied.'; }, function () { status.textContent = 'Select the link and copy it.'; });
        };
        document.getElementById('share-stop').onclick = async function () {
          this.disabled = true;
          try { await B.rpc('order_tracking_link', { order_ref: o.ref, share: false }); out.innerHTML = ''; get.hidden = false; status.textContent = 'Sharing stopped. The old link no longer works.'; }
          catch (err) { this.disabled = false; fail(err); }
        };
      } catch (err) { fail(err); }
      finally { get.disabled = false; }
    };
  }
  // The page behind a shared link: progress only, for anyone holding it
  async function trackShared(token, ticket) {
    var t = await B.rpc('track_parcel', { token: token });
    if (ticket !== navigation) return;
    if (!t || !t.available) { show('<p>This tracking link has expired or was switched off. Ask the person who sent it for a new one.</p>', 'Parcel tracking'); return; }
    var when = function (v) { return v ? new Date(v).toLocaleString('en-GB', { timeZone: 'Africa/Lusaka', dateStyle: 'medium', timeStyle: 'short' }) : ''; };
    show('<section class="card"><h2>Order ' + esc(t.ref) + '</h2><p>' + (t.status === 'delivered' ? 'Delivered ' + esc(when(t.delivered_at)) : 'On its way' + (t.dispatched_at ? ' since ' + esc(when(t.dispatched_at)) : '')) + '</p>' +
      (t.parcels || []).map(function (p) {
        return '<article class="parcel"><p class="parcel__head"><strong>' + esc(p.store) + '</strong><span>' + esc(Z().speedName(p.speed)) + '</span></p>' +
          (p.latest_date && t.status !== 'delivered' ? '<p class="pmeta">Promised by ' + esc(Z().dayText(p.latest_date)) + '</p>' : '') +
          (p.updates.length ? '<ol class="track-events" aria-label="Courier updates, newest first">' + p.updates.map(function (u, i) { return '<li' + (i ? '' : ' class="is-latest"') + '><span class="track-events__what">' + esc(Z().TRACK[u.status] || u.status) + '</span>' + '<small>' + esc(when(u.at)) + '</small></li>'; }).join('') + '</ol>' : '') + '</article>';
      }).join('') +
      (t.events.length ? '<h3>Updates</h3><ol class="track-events">' + t.events.slice().reverse().map(function (e) { return '<li><span class="track-events__what">' + esc(e.status.replace(/_/g, ' ')) + (e.handover ? ', confirmed with the handover code' : '') + '</span><small>' + esc(when(e.at)) + '</small></li>'; }).join('') + '</ol>' : '') +
      '<p class="pmeta">This page shows the parcel\'s progress only. It stops working 2 days after delivery.</p></section>', 'Parcel tracking');
  }
  // A store's orders, and the buyer's contact only while it's needed (each look is recorded)
  async function storeOrders(stores, ticket) {
    var box = document.getElementById('store-orders');
    for (var n = 0; n < stores.length; n++) {
      var store = stores[n], rows;
      try { rows = await B.rpc('seller_orders', { store_id: store, p_limit: 25 }); } catch (e) { continue; }
      if (!Array.isArray(rows)) continue;
      if (ticket !== navigation || !box.isConnected) return;
      box.insertAdjacentHTML('beforeend', '<section class="card"><h2>Orders for ' + esc((Z().seller(store) || {}).name || store) + '</h2>' +
        '<p class="pmeta">The buyer\'s name, phone and address open once Zed Supply confirms an order and close 3 days after delivery. Each time you open them is recorded.</p>' +
        (rows.length ? '<ul class="orders">' + rows.map(function (o) {
          return '<li class="order-row" data-store-order="' + esc(o.ref) + '"><span><strong>' + esc(o.ref) + '</strong> · ' + esc(o.status) + (o.town ? ' · ' + esc(o.town) : '') + '<br><span class="pmeta">' +
            (o.items || []).map(function (i) { return esc(i.title) + ' × ' + i.quantity; }).join(', ') + '</span></span>' +
            (o.contact_open ? '<button class="btn btn--secondary btn--sm" type="button" data-contact-ref="' + esc(o.ref) + '" data-contact-store="' + esc(store) + '">Show buyer contact<span class="visually-hidden"> for ' + esc(o.ref) + '</span></button>'
              : '<span class="pmeta">' + (o.status === 'placed' ? 'Contact opens once confirmed' : 'Contact closed') + '</span>') + '<div class="store-contact" hidden></div></li>';
        }).join('') + '</ul>' : '<p>No orders yet.</p>') + '</section>');
    }
    box.querySelectorAll('[data-contact-ref]').forEach(function (b) {
      b.onclick = async function () {
        var row = b.closest('li'), out = row.querySelector('.store-contact');
        b.disabled = true;
        try {
          var c = await B.rpc('seller_order_contact', { order_ref: b.dataset.contactRef, store_id: b.dataset.contactStore });
          out.innerHTML = '<p><strong>' + esc(c.name || '') + '</strong>' + (c.phone ? ' · <a href="tel:' + esc(c.phone) + '">' + esc(c.phone) + '</a>' : '') + '<br>' +
            esc(c.fulfilment === 'collection' ? 'Collecting' : (c.deliver_to || c.town || '')) + '</p><p class="pmeta">' + (c.closes ? 'Available until ' + esc(new Date(c.closes).toLocaleString('en-GB', { timeZone: 'Africa/Lusaka', dateStyle: 'medium', timeStyle: 'short' })) : 'Available until 3 days after delivery') + '</p>';
          out.hidden = false; b.hidden = true;
          if (ticket !== navigation || !box.isConnected) return;
          var field = document.getElementById('shipment-order');
          if (!field.value) {
            field.value = c.ref;
            document.getElementById('shipment-store').value = b.dataset.contactStore;
          }
        } catch (err) { out.innerHTML = '<p class="form-status is-error" role="alert">' + esc(err.message) + '</p>'; out.hidden = false; b.disabled = false; }
      };
    });
  }
  /* Price rules (#/pricing): limits that refuse a mistyped price, prices scheduled by date, and an
     alert when another seller lists the same item for less. Nothing reprices automatically. */
  async function pricing(ticket) {
    if (!requireUser()) return;
    var members = await B.read('seller_members?select=seller_id&user_id=eq.' + B.profile().id);
    if (ticket !== navigation) return;
    var stores = members.map(function (m) { return m.seller_id; }).filter(function (id, i, all) { return all.indexOf(id) === i; });
    var lists = [], failure = null;
    for (var n = 0; n < stores.length; n++) {
      try { var rows = await B.rpc('seller_price_rules', { store_id: stores[n] }); if (Array.isArray(rows)) lists.push({ store: stores[n], rows: rows }); } catch (e) { failure = e; }
    }
    if (ticket !== navigation) return;
    if (!lists.length) throw failure && !/permission|not allowed|role/i.test(failure.message) ? failure : new Error('Price rules need a store role that includes listings.');
    var day = function (offset) { return new Date(Date.now() + offset * 864e5).toLocaleDateString('en-CA', { timeZone: 'Africa/Lusaka' }); };
    var k = function (v) { return v == null ? '' : Z().kwacha(Number(v)); };
    show('<p>Set the lowest and highest price you\'ll accept for each product, so a mistyped price is refused. Schedule prices for sales and seasons, and we\'ll tell you when another seller lists the same item for less. We never change your prices for you.</p>' +
      lists.map(function (l) {
        return '<section class="card"><h2>' + esc((Z().seller(l.store) || {}).name || l.store) + '</h2>' + (l.rows.length ? l.rows.map(function (p, i) {
          var key = l.store + '-' + i;
          return '<details class="pr-item"' + (p.alerts.length ? ' open' : '') + '><summary><strong>' + esc(p.title) + '</strong> <span class="pmeta">' + k(p.price) + ' · ' + esc(p.status) + '</span>' +
              (p.alerts.length ? ' <span class="badge">Cheaper elsewhere</span>' : '') + '</summary>' +
            p.alerts.map(function (a) {
              return '<p class="notice">Another seller lists this item for ' + k(a.rival_price) + ' (yours was ' + k(a.own_price) + '). <a href="#/product/' + encodeURIComponent(a.rival_product_id) + '">See their listing</a> ' +
                '<button class="btn btn--secondary btn--sm" type="button" data-alert-dismiss="' + a.id + '">Dismiss</button></p>';
            }).join('') +
            '<form class="form" id="pr-limits-' + key + '" data-product="' + esc(p.id) + '"><div class="field-row">' +
              '<div class="field"><label for="pr-lo-' + key + '">Lowest price (K)</label><input id="pr-lo-' + key + '" type="number" min="0.01" step="0.01" value="' + esc(p.floor == null ? '' : p.floor) + '"></div>' +
              '<div class="field"><label for="pr-hi-' + key + '">Highest price (K)</label><input id="pr-hi-' + key + '" type="number" min="0.01" step="0.01" value="' + esc(p.ceiling == null ? '' : p.ceiling) + '"></div></div>' +
              '<div class="check"><input type="checkbox" id="pr-al-' + key + '"' + (p.alert_cheaper ? ' checked' : '') + '><label for="pr-al-' + key + '">Tell me when another seller lists it for less</label></div>' +
              '<button class="btn btn--secondary btn--sm" type="submit">Save limits</button><p class="form-status" role="status"></p></form>' +
            (p.schedules.length ? '<ul class="pr-schedules">' + p.schedules.map(function (sc) {
              return '<li>' + k(sc.price) + ' from ' + esc(Z().dayText(sc.starts_on)) + (sc.ends_on ? ' to ' + esc(Z().dayText(sc.ends_on)) : ', lasting') + (sc.status === 'active' ? ' <span class="badge">On now</span>' : '') +
                ' <button class="btn btn--secondary btn--sm" type="button" data-schedule-cancel="' + sc.id + '">Cancel<span class="visually-hidden"> this scheduled price</span></button></li>';
            }).join('') + '</ul>' : '') +
            '<form class="form" id="pr-sched-' + key + '" data-product="' + esc(p.id) + '"><div class="field-row">' +
              '<div class="field"><label for="pr-np-' + key + '">Scheduled price (K)</label><input id="pr-np-' + key + '" type="number" min="0.01" step="0.01" required></div>' +
              '<div class="field"><label for="pr-from-' + key + '">From</label><input id="pr-from-' + key + '" type="date" min="' + day(1) + '" max="' + day(90) + '" required></div>' +
              '<div class="field"><label for="pr-to-' + key + '">Until (optional)</label><input id="pr-to-' + key + '" type="date" min="' + day(1) + '"></div></div>' +
              '<p class="hint">Without an end date the new price stays. With one, your current price comes back the day after.</p>' +
              '<button class="btn btn--secondary btn--sm" type="submit">Schedule price</button><p class="form-status" role="status"></p></form></details>';
        }).join('') : '<p>No products yet.</p>') + '</section>';
      }).join(''), 'Price rules');
    document.querySelectorAll('form[id^="pr-limits-"]').forEach(function (f) {
      var key = f.id.slice('pr-limits-'.length);
      bind(f.id, async function () {
        var lo = document.getElementById('pr-lo-' + key).value, hi = document.getElementById('pr-hi-' + key).value;
        await B.rpc('seller_set_price_rule', { pid: f.dataset.product, lowest: lo === '' ? null : Number(lo), highest: hi === '' ? null : Number(hi), alert_cheaper: document.getElementById('pr-al-' + key).checked });
        var st = f.querySelector('[role="status"]'); st.classList.remove('is-error'); st.textContent = 'Limits saved.';
      });
    });
    document.querySelectorAll('form[id^="pr-sched-"]').forEach(function (f) {
      var key = f.id.slice('pr-sched-'.length);
      bind(f.id, async function () {
        var to = document.getElementById('pr-to-' + key).value;
        await B.rpc('seller_schedule_price', { pid: f.dataset.product, new_price: Number(document.getElementById('pr-np-' + key).value), starts: document.getElementById('pr-from-' + key).value, ends: to || null });
        Z().toast('Price scheduled', 'success'); Z().route();
      });
    });
    document.querySelectorAll('[data-schedule-cancel], [data-alert-dismiss]').forEach(function (b) {
      b.onclick = async function () {
        b.disabled = true;
        try {
          if (b.dataset.scheduleCancel) await B.rpc('seller_cancel_price_schedule', { schedule_id: Number(b.dataset.scheduleCancel) });
          else await B.rpc('seller_dismiss_price_alert', { alert_id: Number(b.dataset.alertDismiss) });
          Z().route();
        } catch (err) { b.disabled = false; Z().toast(esc(err.message), 'error'); }
      };
    });
  }
  async function support(query, ticket) {
    if (!requireUser()) return;
    var records = await B.read('complaints?select=id,ref,status,details,reply_due_at,escalated_at,complaint_messages(author,body,created_at)&user_id=eq.' + B.profile().id + '&order=created_at.desc&limit=50');
    if (ticket !== navigation) return;
    show('<form class="form form--card" id="server-case"><h2>Return or report a problem</h2><p>Your request is saved to your account. Staff will review the details before approving a return or refund.</p>' +
      '<label for="case-order">Order reference (optional)</label><input id="case-order" value="' + esc(query.get('order') || '') + '" maxlength="15">' +
      '<label for="case-type">What happened?</label><select id="case-type"><option value="not_received">Order not received</option><option value="damaged">Item damaged</option><option value="wrong">Wrong item</option><option value="faulty">Item faulty</option><option value="other">Other problem</option></select>' +
      '<label for="case-details">Details</label><textarea id="case-details" minlength="10" maxlength="1000" required></textarea><label for="case-want">Preferred outcome</label><select id="case-want"><option value="refund">Refund</option><option value="replace">Replacement</option><option value="repair">Repair</option><option value="fix">Help resolving the issue</option></select>' +
      '<button class="btn btn--primary" type="submit">Send request</button><p class="form-status" role="status"></p></form>' +
      '<section class="section"><h2>Your requests</h2>' + records.map(function (c) { return '<article class="card"><h3>' + esc(c.ref) + ' · ' + esc(c.status) + '</h3><p>' + esc(c.details) + '</p>' + (c.reply_due_at ? '<p>Reply due: ' + esc(new Date(c.reply_due_at).toLocaleDateString('en-GB')) + '</p>' : '') +
        (c.complaint_messages || []).map(function (m) { return '<p><strong>' + esc(m.author) + ':</strong> ' + esc(m.body) + '</p>'; }).join('') +
        (!/resolved|closed/.test(c.status) && !c.escalated_at ? '<button class="btn btn--secondary" type="button" data-escalate-case="' + c.id + '">Ask staff to review</button>' : '') + '</article>'; }).join('') + '</section>', 'Support requests');
    bind('server-case', async function () { await B.rpc('open_support_case', { order_ref: document.getElementById('case-order').value.trim() || null, problem: document.getElementById('case-type').value, outcome: document.getElementById('case-want').value, detail: document.getElementById('case-details').value.trim() }); Z().route(); });
    document.querySelectorAll('[data-escalate-case]').forEach(function (button) { button.onclick = async function () { button.disabled = true; try { await B.rpc('escalate_support_case', { case_id: Number(button.dataset.escalateCase) }); Z().route(); } catch (e) { Z().toast(esc(e.message), 'error'); button.disabled = false; } }; });
  }
  async function fulfilment(ticket) {
    if (!requireUser()) return;
    var members = await B.read('seller_members?select=seller_id&user_id=eq.' + B.profile().id);
    if (ticket !== navigation) return;
    if (!members.length && !B.profile().is_staff) throw new Error('This account has no store fulfilment role.');
    show('<form class="form form--card" id="shipment-form"><h2>Record a shipment event</h2><p>Record actual events only. For delivery or collection, enter the buyer\'s handover code, or add private receipt evidence when the buyer can\'t give it. Stock and payout decisions are checked by the server.</p>' +
      '<label for="shipment-order">Order reference</label><input id="shipment-order" required maxlength="15">' +
      '<label for="shipment-store">Store ID</label><input id="shipment-store" required value="' + esc(members[0] ? members[0].seller_id : '') + '">' +
      '<label for="shipment-state">Event</label><select id="shipment-state"><option value="packed">Packed</option><option value="dispatched">Dispatched</option><option value="delivery_failed">Delivery failed</option><option value="delivered">Delivered</option><option value="collected">Collected</option></select>' +
      '<label for="shipment-tracking">Tracking reference (optional)</label><input id="shipment-tracking" maxlength="120">' +
      '<label for="shipment-note">Buyer-visible note (optional)</label><textarea id="shipment-note" maxlength="500"></textarea>' +
      '<label for="shipment-code">Buyer\'s handover code (delivery or collection)</label><input id="shipment-code" inputmode="numeric" autocomplete="off" maxlength="7" pattern="[0-9]{3} ?[0-9]{3}" aria-describedby="shipment-code-hint">' +
      '<p class="pmeta" id="shipment-code-hint">Ask for it only once the parcel is in the buyer\'s hands. With the code, no photo is needed. Five wrong codes lock it.</p>' +
      '<label for="shipment-proof">Private receipt evidence (for delivery or collection without the code)</label><input id="shipment-proof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf">' +
      '<button class="btn btn--primary" type="submit">Save event</button><p class="form-status" role="status"></p></form><div id="store-orders"></div>', 'Store fulfilment');
    storeOrders(members.map(function (m) { return m.seller_id; }).filter(function (id, i, all) { return all.indexOf(id) === i; }), ticket);
    bind('shipment-form', async function (form) {
      var state = document.getElementById('shipment-state').value, evidence = null, status = form.querySelector('[role="status"]');
      var code = document.getElementById('shipment-code').value.replace(/\s/g, '');
      if ((state === 'delivered' || state === 'collected') && code) {
        var r = await B.rpc('record_handover', { order_ref: document.getElementById('shipment-order').value.trim(), store_id: document.getElementById('shipment-store').value.trim(),
          handover_code: code, message: document.getElementById('shipment-note').value.trim() || null });
        if (!r || !r.ok) throw new Error('That code isn\'t right. ' + (r && r.attempts_left > 0 ? r.attempts_left + (r.attempts_left === 1 ? ' try' : ' tries') + ' left.' : 'No tries left: record it with private receipt evidence instead.'));
        status.classList.remove('is-error'); status.textContent = (r.status === 'collected' ? 'Collection' : 'Delivery') + ' confirmed with the buyer\'s code.'; return;
      }
      if (state === 'delivered' || state === 'collected') evidence = await B.uploadProof(await withoutLocation(document.getElementById('shipment-proof').files[0]));
      await B.rpc('record_shipment', { order_ref: document.getElementById('shipment-order').value.trim(), store_id: document.getElementById('shipment-store').value.trim(), new_status: state,
        tracking: document.getElementById('shipment-tracking').value.trim() || null, message: document.getElementById('shipment-note').value.trim() || null, evidence: evidence });
      status.classList.remove('is-error'); status.textContent = 'Shipment event saved.';
    });
  }
  /* ---------- Store teams ---------- */
  // Roles come from js/marketplace.js (ZSExt.teamRoles); the server checks them (migration 020).
  function teamEvent(l) {
    var who = esc(l.subject), by = esc(l.actor), role = esc(roleName(l.role));
    return { invited: by + ' invited ' + who + ' as ' + role, invite_cancelled: by + ' cancelled the invitation for ' + who, joined: who + ' joined as ' + role,
      declined: who + ' declined the invitation', role_changed: by + ' made ' + who + ' ' + role, removed: by + ' removed ' + who, left: who + ' left the team' }[l.action] || esc(l.action);
  }
  function roleName(id) { var r = (ext.teamRoles || []).filter(function (x) { return x[0] === id; })[0]; return r ? r[1] : id; }
  function roleOptions(chosen) { return (ext.teamRoles || []).map(function (r) { return '<option value="' + r[0] + '"' + (r[0] === chosen ? ' selected' : '') + '>' + esc(r[1]) + '</option>'; }).join(''); }
  function when(value) { return esc(new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })); }
  function rpcButton(button, name, body, done) {
    button.disabled = true;
    B.rpc(name, body).then(done).catch(function (e) { Z().toast(esc(e.message), 'error'); button.disabled = false; });
  }
  // Invitations for this account's confirmed email, shown on My Account
  // ---------- The seller's public record, and reports about listings ----------
  // The product page asks the server once per seller for its record (orders delivered, rating,
  // on-time delivery), then redraws the "About this seller" line with it.
  var trustAsked = {};
  var productReadyBefore = ext.hooks.productReady;
  ext.hooks.productReady = function (p) {
    var r = productReadyBefore ? productReadyBefore.apply(null, arguments) : undefined;
    var s = active() && p && Z().seller(p.seller);
    if (s && !trustAsked[s.id]) {
      trustAsked[s.id] = B.rpc('seller_trust', { sid: s.id }).then(function (t) {
        if (!t) return;
        s.trust = { server: true, rating: t.rating == null ? 0 : Number(t.rating), reviews: Number(t.reviews) || 0, delivered: Number(t.orders_delivered) || 0,
          replyHours: t.reply_hours == null ? 0 : Math.max(1, Math.round(Number(t.reply_hours))), since: t.member_since || '', onTime: t.on_time_pct == null ? null : Number(t.on_time_pct) };
      }, function () { delete trustAsked[s.id]; });
    }
    if (s && trustAsked[s.id]) trustAsked[s.id].then(function () {
      var box = document.querySelector('[data-seller-trust="' + CSS.escape(s.id) + '"]');
      if (box && s.trust && s.trust.server) box.outerHTML = ext.hooks.productSeller(p, s);
    });
    return r;
  };
  // "Report this listing": signed-in buyers send it to the catalogue team
  ext.hooks.reportListing = function (report, done) {
    if (!active()) return;
    if (!B.profile()) { setTimeout(function () { done({ error: 'Sign in to report a listing, or send it on WhatsApp.' }); }); return true; }
    B.rpc('report_listing', { p_product: report.product_id, p_reason: report.reason, p_details: report.details || null })
      .then(function (r) { done({ ok: true, already: !!(r && r.already) }); }, function (e) { done({ error: e.message }); });
    return true;
  };

  // ---------- AI listing helper ----------
  // The seller's listing form asks for a draft through here. Only once the shop is connected
  // and the seller is signed in; the server checks they belong to a store and the daily limits.
  window.ZSAI = {
    available: function () { return active() && !!B.profile(); },
    draftListing: function (input) { return B.aiDraft(input).then(function (r) { return r.draft; }); }
  };

  // An installed app opened without signal keeps its saved sign-in; once the phone is back
  // online, the account is restored and the page redrawn.
  window.addEventListener('online', function () {
    if (!B || !B.enabled() || B.profile() || !B.hasSession()) return;
    B.initialize().then(function () { if (B.profile() && Z()) { Z().refreshCounts(); Z().route(); } }, function () { /* tried again next time */ });
  });

  // ---------- Cart reminders (opt-in) ----------
  // Off unless the buyer switches them on here. Only while they're on does the cart go to the
  // server, after each change, so the daily job can send one reminder for a cart left a day.
  var reminderProfile = null, remindOn = null, cartTimer = null;
  function syncReminderProfile() {
    var profile = B.profile();
    if (profile !== reminderProfile) {
      reminderProfile = profile;
      remindOn = null;
      clearTimeout(cartTimer);
      cartTimer = null;
    }
    return profile;
  }
  function cartPayload(lines) { return (lines || []).map(function (l) { return { product_id: l.id, quantity: Number(l.qty) || 1 }; }); }
  function saveCartNow(lines) { return B.rpc('save_cart', { items: cartPayload(lines) }).catch(function () { /* the next change tries again */ }); }
  ext.hooks.cartChanged = function (lines) {
    if (!active()) return;
    var profile = syncReminderProfile();
    if (!profile || remindOn === false) return;
    clearTimeout(cartTimer);
    var timer = setTimeout(async function () {
      if (B.profile() !== profile) return;
      try {
        var settings = remindOn === null ? await B.rpc('cart_reminder_settings', {}) : null;
        if (cartTimer !== timer || B.profile() !== profile) return;
        if (settings && remindOn === null) remindOn = !!settings.on;
        if (remindOn) await saveCartNow(lines);
      } catch (e) { /* the next cart change retries the preference lookup */ }
    }, 1500);
    cartTimer = timer;
  };
  // Phone photos carry where they were taken (EXIF), here the buyer's home. Re-drawing the photo
  // keeps only the pixels. If it can't be re-drawn it is refused, never sent as it was; PDFs go as chosen.
  async function withoutLocation(file) {
    if (!file || !/^image\/(jpeg|webp|png)$/.test(file.type)) return file;
    var bitmap;
    try {
      bitmap = await createImageBitmap(file);
      var scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height)), canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      var blob = await new Promise(function (done) { canvas.toBlob(done, 'image/jpeg', 0.85); });
      if (blob) return new File([blob], 'proof.jpg', { type: 'image/jpeg' });
    } catch (e) {
      // An unreadable photo must never fall back to uploading the original.
    } finally {
      if (bitmap) bitmap.close();
    }
    throw new Error('The photo could not be processed to remove location data. Choose another photo or use the buyer’s handover code.');
  }
  // Data rights under the Data Protection Act: a copy of everything held, and deleting the account
  function yourDataHTML() {
    return '<section class="card" id="your-data"><h2>Your data</h2><p>Download a copy of the personal data we hold for this account, or delete the account. ' +
      'Orders stay on record for as long as tax law requires, but your name, contact details, addresses, reviews and saved items are removed. <a href="privacy.html#rights">Your rights</a></p>' +
      '<div class="btn-row"><button class="btn btn--secondary" type="button" id="my-data-download">Download my data</button></div>' +
      '<form class="form" id="delete-account-form"><label for="delete-confirm">To delete your account, type DELETE</label><input id="delete-confirm" autocomplete="off" maxlength="6" required pattern="DELETE">' +
      '<button class="btn btn--secondary btn--danger" type="submit">Delete my account</button><p class="form-status" role="status"></p></form></section>';
  }
  function bindYourData() {
    var profile = B.profile(), download = document.getElementById('my-data-download');
    download.onclick = async function () {
      var status = document.querySelector('#delete-account-form [role="status"]');
      download.disabled = true; status.textContent = ''; status.classList.remove('is-error');
      try {
        var data = await B.rpc('my_data', {});
        if (B.profile() !== profile) return;
        var url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), a = document.createElement('a');
        a.href = url; a.download = 'zed-supply-my-data-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        status.textContent = 'Your data is downloading.';
      } catch (err) { status.textContent = err.message; status.classList.add('is-error'); }
      finally { download.disabled = false; }
    };
    bind('delete-account-form', async function () {
      if (document.getElementById('delete-confirm').value !== 'DELETE') throw new Error('Type DELETE in capitals to confirm.');
      await B.rpc('delete_my_account', { confirm: 'DELETE' });
      clearTimeout(cartTimer); cartTimer = null;
      try { await B.signOut(); } catch (e) { /* the account is gone; local tokens are cleared anyway */ }
      ready = {}; remindOn = null; Z().refreshCounts(); Z().toast('Your account is deleted'); Z().route();
    });
  }
  function cartReminders() {
    var profile = syncReminderProfile(), box = document.getElementById('cart-reminders');
    B.rpc('cart_reminder_settings', {}).then(function (s) {
      if (!box.isConnected || B.profile() !== profile) return;
      remindOn = !!s.on;
      var opt = function (v, label, ok, why) { return '<div class="check"><input type="radio" name="cr-channel" id="cr-' + v + '" value="' + v + '"' + (s.channel === v || (!s.channel && ok && (v === 'email' || !s.can_email)) ? ' checked' : '') + (ok ? '' : ' disabled') + '><label for="cr-' + v + '">' + label + (ok ? '' : ' <small>' + why + '</small>') + '</label></div>'; };
      box.innerHTML = '<section class="card"><h2>Cart reminders</h2><form class="form" id="cart-remind-form">' +
        '<div class="check"><input type="checkbox" id="cr-on"' + (s.on ? ' checked' : '') + '><label for="cr-on">Remind me once if I leave items in my cart for a day</label></div>' +
        '<fieldset class="field" id="cr-how"' + (s.on ? '' : ' hidden') + '><legend>Send the reminder by</legend>' + opt('whatsapp', 'WhatsApp', s.can_whatsapp, '(add a WhatsApp number to your account first)') + opt('email', 'Email', s.can_email, '(no email on this account)') + '</fieldset>' +
        '<p class="hint">At most one reminder a week, and none after you order. While this is on, your cart is saved to your account so we know what is in it. Turning it off deletes that copy.</p>' +
        '<button class="btn btn--secondary" type="submit">Save reminder choice</button><p class="form-status" role="status"></p></form></section>';
      var on = document.getElementById('cr-on');
      on.addEventListener('change', function () { document.getElementById('cr-how').hidden = !on.checked; });
      bind('cart-remind-form', async function (form) {
        var picked = form.querySelector('[name="cr-channel"]:checked'), status = form.querySelector('[role="status"]');
        if (on.checked && !picked) throw new Error('Choose WhatsApp or email.');
        var r = await B.rpc('set_cart_reminders', { turn_on: on.checked, p_channel: on.checked ? picked.value : null });
        if (B.profile() !== profile) return;
        remindOn = !!r.on;
        if (remindOn) await saveCartNow(Z().cart());
        status.classList.remove('is-error');
        status.textContent = remindOn ? 'Cart reminders are on, by ' + (r.channel === 'email' ? 'email' : 'WhatsApp') + '.' : 'Cart reminders are off, and your saved cart is deleted.';
      });
    }).catch(function () { /* the account page works without this */ });
  }
  function teamInvites() {
    B.rpc('my_seller_invites', {}).then(function (list) {
      var box = document.getElementById('team-invites');
      if (!box || !list.length) return;
      box.innerHTML = '<section class="card"><h2>Store invitations</h2><ul class="orders">' + list.map(function (i) {
        return '<li class="order-row"><span><strong>' + esc(i.store) + '</strong> invited you to join as <strong>' + esc(roleName(i.role)) + '</strong><br><span class="pmeta">Expires ' + when(i.expires_at) + '</span></span>' +
          '<span class="btn-row"><button class="btn btn--primary btn--sm" type="button" data-invite-accept="' + esc(i.id) + '">Accept</button><button class="btn btn--secondary btn--sm btn--danger" type="button" data-invite-decline="' + esc(i.id) + '">Decline</button></span></li>';
      }).join('') + '</ul></section>';
      box.querySelectorAll('[data-invite-accept]').forEach(function (b) { b.onclick = function () { rpcButton(b, 'seller_respond_invite', { invite: b.dataset.inviteAccept, accept: true }, function (sid) { Z().toast('You\'ve joined the team'); location.hash = '#/team/' + encodeURIComponent(sid); }); }; });
      box.querySelectorAll('[data-invite-decline]').forEach(function (b) { b.onclick = function () { rpcButton(b, 'seller_respond_invite', { invite: b.dataset.inviteDecline, accept: false }, function () { Z().toast('Invitation declined'); Z().route(); }); }; });
    }).catch(function () { /* the account page works without its invitations */ });
  }
  /* Store insights (#/insights/<store>?days=30 or ?from=…&to=…): sales, orders, best sellers, stock
     and performance from the seller_insights database function. Only roles that include sales
     (owner, manager, finance) see them; js/seller-insights.js draws the page. */
  function loadScript(path, ready) {
    return new Promise(function (resolve, reject) {
      if (ready()) return resolve();
      var s = document.createElement('script');
      s.src = Z().versioned ? Z().versioned(path) : path;
      s.onload = function () { if (ready()) resolve(); else s.onerror(); };
      s.onerror = function () { reject(new Error('Store insights couldn\'t load. Check your connection and refresh the page.')); };
      document.head.appendChild(s);
    });
  }
  async function insights(storeId, query, ticket) {
    if (!requireUser()) return;
    var me = B.profile(), mine = await B.read('seller_members?select=seller_id,role&user_id=eq.' + me.id);
    if (ticket !== navigation) return;
    var stores = mine.filter(function (m) { return ['owner', 'manager', 'finance'].indexOf(m.role) !== -1; });
    var sid = storeId || (stores.length === 1 ? stores[0].seller_id : '');
    var page = function (body) { Z().show(Z().crumbs([['Seller Centre', '#/seller'], ['Store insights']]) + Z().head('Store insights') + body, 'Store insights'); };
    if (!sid) {
      if (!stores.length && !me.is_staff) throw new Error(mine.length ? 'Store insights need a store role that includes sales: owner, manager or finance. Ask your store owner.' : 'This account isn\'t on a store team. Ask the store owner to invite your email address, then sign in with it to accept.');
      page((stores.length ? '<p>Choose a store.</p><ul class="orders">' + stores.map(function (m) { return '<li><a class="order-row" href="#/insights/' + encodeURIComponent(m.seller_id) + '"><strong>' + esc(m.seller_id) + '</strong><span>' + esc(roleName(m.role)) + '</span></a></li>'; }).join('') + '</ul>' : '') +
        (me.is_staff ? '<form class="form form--card" id="insights-open"><h2>Open a store\'s insights</h2><label for="insights-store">Store ID</label><input id="insights-store" required maxlength="60"><button class="btn btn--primary" type="submit">Open</button><p class="form-status" role="status"></p></form>' : ''));
      if (me.is_staff) bind('insights-open', async function () { location.hash = '#/insights/' + encodeURIComponent(document.getElementById('insights-store').value.trim()); });
      return;
    }
    await loadScript('js/admin-charts.js', function () { return !!window.ZSCharts; });
    await loadScript('js/seller-insights.js', function () { return !!window.ZSInsights; });
    var period = window.ZSInsights.range(query);
    var args = { sid: sid, p_from: period.from, p_to: period.to };
    // Views and baskets are extra: if they can't load, the sales figures still show
    var both = await Promise.all([B.rpc('seller_insights', args), B.rpc('seller_traffic', args).catch(function () { return null; })]);
    if (ticket !== navigation) return;
    page('<div id="si-root" class="si"></div>');
    window.ZSInsights.mount(document.getElementById('si-root'), both[0], { esc: esc, kwacha: Z().kwacha, sid: sid, preset: period.preset, stores: stores, traffic: both[1] });
  }
  async function team(storeId, ticket) {
    if (!requireUser()) return;
    var me = B.profile(), mine = await B.read('seller_members?select=seller_id,role&user_id=eq.' + me.id);
    if (ticket !== navigation) return;
    var sid = storeId || (mine.length === 1 ? mine[0].seller_id : '');
    if (!sid) {
      if (!mine.length && !me.is_staff) throw new Error('This account isn\'t on a store team. Ask the store owner to invite your email address, then sign in with it to accept.');
      show((mine.length ? '<ul class="orders">' + mine.map(function (m) { return '<li><a class="order-row" href="#/team/' + encodeURIComponent(m.seller_id) + '"><strong>' + esc(m.seller_id) + '</strong><span>' + esc(roleName(m.role)) + '</span></a></li>'; }).join('') + '</ul>' : '') +
        (me.is_staff ? '<form class="form form--card" id="team-open"><h2>Open a store\'s team</h2><label for="team-store">Store ID</label><input id="team-store" required maxlength="60"><button class="btn btn--primary" type="submit">Open</button><p class="form-status" role="status"></p></form>' : ''), 'Store team');
      if (me.is_staff) bind('team-open', async function () { location.hash = '#/team/' + encodeURIComponent(document.getElementById('team-store').value.trim()); });
      return;
    }
    var t = await B.rpc('seller_team', { sid: sid });
    if (ticket !== navigation) return;
    // Zed Supply staff manage any team, even one they're on in a smaller role; the server logs it as a staff action
    var manage = t.my_role === 'owner' || me.is_staff, asStaff = me.is_staff && t.my_role !== 'owner';
    show('<p>' + esc(t.store ? t.store.name : sid) + ' · ' + (t.my_role ? 'Your role: <strong>' + esc(roleName(t.my_role)) + '</strong>' : '') +
      (asStaff ? (t.my_role ? ' · ' : '') + 'Managing as Zed Supply staff. Changes are recorded in the staff log.' : '') + '</p>' +
      '<section class="card"><h2>People on this team</h2><ul class="orders">' + t.members.map(function (m) {
        var label = esc(m.name) + (m.you ? ' (you)' : '');
        return '<li class="order-row"><span><strong>' + label + '</strong><br><span class="pmeta">' + (m.email ? esc(m.email) + ' · ' : '') + esc(roleName(m.role)) + ' · since ' + when(m.added_at) + '</span></span><span class="btn-row">' +
          (manage ? '<label class="visually-hidden" for="team-role-' + m.user_id + '">Role for ' + label + '</label><select id="team-role-' + m.user_id + '" data-team-role="' + m.user_id + '">' + roleOptions(m.role) + '</select>' : '') +
          (m.you ? '<button class="btn btn--secondary btn--sm btn--danger" type="button" data-team-remove="' + m.user_id + '">Leave team</button>'
            : manage ? '<button class="btn btn--secondary btn--sm btn--danger" type="button" data-team-remove="' + m.user_id + '">Remove<span class="visually-hidden"> ' + label + '</span></button>' : '') + '</span></li>';
      }).join('') + '</ul><p class="hint">A store always keeps at least one owner. Make someone else an owner before you step down or leave.</p></section>' +
      (manage ? '<div class="duo duo--gap"><form class="form form--card" id="team-invite"><h2>Invite someone</h2><p>They sign in at My Account with this email and accept within 7 days. A store can have up to 20 people, counting open invitations.</p>' +
        '<label for="team-email">Email</label><input id="team-email" type="email" required maxlength="254" autocomplete="off">' +
        '<label for="team-new-role">Role</label><select id="team-new-role">' + roleOptions('listings') + '</select>' +
        '<button class="btn btn--primary" type="submit">Send invitation</button><p class="form-status" role="status"></p></form>' +
        '<section class="card"><h2>Open invitations</h2>' + (t.invites.length ? '<ul class="orders">' + t.invites.map(function (i) {
          return '<li class="order-row"><span><strong>' + esc(i.email) + '</strong><br><span class="pmeta">' + esc(roleName(i.role)) + ' · expires ' + when(i.expires_at) + '</span></span><button class="btn btn--secondary btn--sm btn--danger" type="button" data-team-cancel="' + esc(i.id) + '">Cancel<span class="visually-hidden"> invitation for ' + esc(i.email) + '</span></button></li>';
        }).join('') + '</ul>' : '<p>No open invitations.</p>') + '</section></div>' : '') +
      (ext.teamRoleGuide ? ext.teamRoleGuide() : '') +
      (manage && t.log.length ? '<section class="card"><h2>Recent changes</h2><ul>' + t.log.map(function (l) { return '<li>' + when(l.created_at) + ': ' + teamEvent(l) + '</li>'; }).join('') + '</ul></section>' : ''), 'Store team');
    document.querySelectorAll('[data-team-role]').forEach(function (sel) { sel.onchange = function () {
      sel.disabled = true;
      B.rpc('seller_set_member_role', { sid: sid, member: Number(sel.dataset.teamRole), member_role: sel.value }).then(function () { Z().toast('Role updated'); Z().route(); })
        .catch(function (e) { Z().toast(esc(e.message), 'error'); Z().route(); });
    }; });
    document.querySelectorAll('[data-team-remove]').forEach(function (b) { b.onclick = function () {
      var self = t.members.some(function (m) { return m.you && String(m.user_id) === b.dataset.teamRemove; });
      if (!window.confirm(self ? 'Leave this store\'s team? You lose access straight away.' : 'Remove this person from the team? They lose access straight away.')) return;
      rpcButton(b, 'seller_remove_member', { sid: sid, member: Number(b.dataset.teamRemove) }, function () { Z().toast(self ? 'You left the team' : 'Removed from the team'); if (self) location.hash = '#/account'; else Z().route(); });
    }; });
    document.querySelectorAll('[data-team-cancel]').forEach(function (b) { b.onclick = function () { rpcButton(b, 'seller_cancel_invite', { invite: b.dataset.teamCancel }, function () { Z().toast('Invitation cancelled'); Z().route(); }); }; });
    if (manage) bind('team-invite', async function () {
      await B.rpc('seller_invite', { sid: sid, invitee_email: document.getElementById('team-email').value.trim(), member_role: document.getElementById('team-new-role').value });
      Z().toast('Invitation saved. Ask them to sign in with that email to accept.', 'success'); Z().route();
    });
  }
  /* ---------- Seller applications ---------- */
  // Applicants apply while signed in; staff review the queue (migration 022). Every staff decision is logged.
  var APP_STATUS = { new: 'Received', review: 'Under review', info_needed: 'More information needed', approved: 'Approved', rejected: 'Not approved', withdrawn: 'Withdrawn' };
  var APP_FIELDS = 'id,business,contact_name,phone,email,town,pacra,categories,about,status,staff_note,seller_id,created_at,updated_at,decided_at';
  function isOpen(a) { return ['new', 'review', 'info_needed'].indexOf(a.status) !== -1; }
  function myApplications() { return B.read('seller_applications?select=' + APP_FIELDS + '&user_id=eq.' + B.profile().id + '&order=created_at.desc&limit=5'); }
  function applicationNote(a) {
    return '<section class="card"><h2>Your seller application</h2><p><strong>' + esc(a.business) + '</strong> · <span class="' + Z().statusClass(APP_STATUS[a.status] || a.status) + '">' + esc(APP_STATUS[a.status] || a.status) + '</span></p>' +
      '<p class="pmeta">Sent ' + when(a.created_at) + (a.updated_at !== a.created_at ? ' · updated ' + when(a.updated_at) : '') + '</p>' +
      (a.staff_note ? '<p class="notice"><strong>Message from Zed Supply:</strong> ' + esc(a.staff_note) + '</p>' : '') +
      (a.status === 'approved' && a.seller_id ? '<a class="btn btn--primary" href="#/team/' + encodeURIComponent(a.seller_id) + '">Open your store team</a>'
        : a.status === 'info_needed' ? '<a class="btn btn--primary" href="#/sell">Update your application</a>'
        : isOpen(a) ? '<p>We check every business before opening its store and will contact you on WhatsApp or email.</p><a class="btn btn--secondary" href="#/sell">View your application</a>' : '') + '</section>';
  }
  function applicationStatus() {
    myApplications().then(function (rows) {
      var box = document.getElementById('seller-application'), a = rows[0];
      if (box && a && (isOpen(a) || a.status === 'approved' || a.status === 'rejected')) box.innerHTML = applicationNote(a);
    }).catch(function () { /* the account page works without it */ });
  }
  async function sellApply(ticket) {
    var title = 'Sell on Zed Supply';
    if (!B.profile()) { show('<p>Sign in with your email to apply. You can follow your application and see our replies under My Account.</p><a class="btn btn--primary" href="#/account">Sign in to apply</a>', title); return; }
    var rows = await myApplications();
    if (ticket !== navigation) return;
    var a = rows[0], p = B.profile(), editing = a && a.status === 'info_needed' ? a : null;
    // Any open application can be withdrawn, including one we've asked more information about
    var withdraw = '<p><button class="btn btn--secondary btn--danger" type="button" id="app-withdraw">Withdraw application</button></p>';
    var bindWithdraw = function () {
      document.getElementById('app-withdraw').onclick = function () {
        if (window.confirm('Withdraw this application? You can apply again later.')) rpcButton(this, 'withdraw_seller_application', { application: a.id }, function () { Z().toast('Application withdrawn'); Z().route(); });
      };
    };
    if (a && (isOpen(a) && !editing)) { show(applicationNote(a) + withdraw, title); bindWithdraw(); return; }
    var v = editing || {}, chosen = v.categories || [];
    show((a && (editing || a.status === 'approved' || a.status === 'rejected') ? applicationNote(a) : '<ol class="steps"><li class="step"><h2>Apply</h2><p>Tell us about your business.</p></li><li class="step"><h2>Get verified</h2><p>We check your details and open your store.</p></li><li class="step"><h2>List and promote</h2><p>Add products and invite your team.</p></li></ol>') +
      '<form class="form form--card" id="seller-apply"><h2>' + (editing ? 'Update your application' : 'Seller application') + '</h2><p class="hint">Fields marked * are required. We reply to ' + esc(p.email || 'your email') + ' and the phone number below.</p>' +
      '<div class="field"><label for="ap-biz">Business name *</label><input id="ap-biz" required minlength="2" maxlength="120" autocomplete="organization" value="' + esc(v.business || '') + '"></div>' +
      '<div class="field-row"><div class="field"><label for="ap-name">Contact person *</label><input id="ap-name" required minlength="2" maxlength="80" autocomplete="name" value="' + esc(v.contact_name || p.name || '') + '"></div>' +
      '<div class="field"><label for="ap-phone">Phone or WhatsApp *</label><input id="ap-phone" type="tel" required maxlength="20" autocomplete="tel" placeholder="0977 123456" value="' + esc(v.phone || '') + '"></div></div>' +
      '<div class="field-row"><div class="field"><label for="ap-town">Town or city *</label><input id="ap-town" required minlength="2" maxlength="60" autocomplete="address-level2" value="' + esc(v.town || '') + '"></div>' +
      '<div class="field"><label for="ap-pacra">PACRA registration number (if registered)</label><input id="ap-pacra" maxlength="40" value="' + esc(v.pacra || '') + '"></div></div>' +
      '<fieldset class="field"><legend>What do you sell?</legend><div class="checks">' + Z().D.departments.map(function (d) { return '<div class="check"><input type="checkbox" id="ap-d-' + esc(d.id) + '" value="' + esc(d.name) + '"' + (chosen.indexOf(d.name) !== -1 ? ' checked' : '') + '><label for="ap-d-' + esc(d.id) + '">' + esc(d.name) + '</label></div>'; }).join('') + '</div></fieldset>' +
      '<div class="field"><label for="ap-about">Tell us about your products</label><textarea id="ap-about" maxlength="2000">' + esc(v.about || '') + '</textarea></div>' +
      '<div class="check"><input id="ap-consent" type="checkbox" required><label for="ap-consent">I agree that Zed Supply may use these details to assess my application, as set out in the <a href="privacy.html">privacy policy</a>. *</label></div>' +
      '<button class="btn btn--primary" type="submit">' + (editing ? 'Send updated application' : 'Send application') + '</button><p class="form-status" role="status"></p></form>' + (editing ? withdraw : ''), title);
    if (editing) bindWithdraw();
    bind('seller-apply', async function () {
      await B.rpc('submit_seller_application', { business: document.getElementById('ap-biz').value.trim(), contact_name: document.getElementById('ap-name').value.trim(),
        phone: document.getElementById('ap-phone').value.trim(), town: document.getElementById('ap-town').value.trim(), pacra: document.getElementById('ap-pacra').value.trim() || null,
        categories: Array.prototype.map.call(document.querySelectorAll('#seller-apply .checks input:checked'), function (c) { return c.value; }),
        about: document.getElementById('ap-about').value.trim() || null });
      Z().toast('Application sent. We\'ll be in touch.', 'success'); Z().route();
    });
  }
  // Wishlist and compare keep product ids on this device. Fetch any listing this page hasn't
  // loaded yet (for example after a reload). Only a completed lookup can establish that a saved
  // listing is unavailable, and the view is drawn directly so an empty answer never loops.
  function loadSaved(current, key, title, message, render, ticket) {
    var saved = current();
    var wanted = Array.from(new Set(saved)).filter(function (id) {
      var item = Z().product(id);
      return !item || !item._server;
    });
    if (!wanted.length) return false;
    show('<p role="status" id="' + key + '-loading">' + message + '&hellip;</p>', title);
    var loading = document.getElementById(key + '-loading');
    Promise.all(wanted.map(function (id) { return B.rpc('catalogue_page', { product_id: id, page_size: 1 }); })).then(function (pages) {
      if (ticket !== navigation || !loading.isConnected) return;
      if (pages.some(function (rows, i) { return !Array.isArray(rows) || (rows.length && rows[0].id !== wanted[i]); })) {
        throw new Error('Some saved products could not be checked.');
      }
      Z().ingest([].concat.apply([], pages));
      if (JSON.stringify(saved) !== JSON.stringify(current())) { Z().route(); return; }
      render();
    }).catch(function (e) {
      if (ticket !== navigation || !loading.isConnected) return;
      show(errorHTML(e) + '<button type="button" class="btn btn--primary" id="' + key + '-retry">Try again</button>', title + ' unavailable');
      document.getElementById(key + '-retry').addEventListener('click', function () { Z().route(); });
    });
    return true;
  }
  ext.hooks.route = function (path, query) {
    if (!active()) return false;
    var ticket = ++navigation;
    if (path[0] === 'account') { account(); return true; }
    if (path[0] === 'track' && /^[0-9a-f]{32}$/.test(path[1] || '')) {
      show('<p role="status">Loading parcel tracking…</p>', 'Parcel tracking');
      trackShared(path[1], ticket).catch(function (e) { if (ticket === navigation) show(errorHTML(e), 'Parcel tracking'); });
      return true;
    }
    if (path[0] === 'cart') {
      var missing = Z().cart().map(function (line) { return line.id; }).filter(function (id) { return !Z().product(id) || !Z().product(id)._server; });
      if (!missing.length) return false;
      var uniqueMissing = missing.filter(function (id, idx, arr) { return arr.indexOf(id) === idx; });
      show('<p role="status">Refreshing your cart listings…</p>', 'Cart');
      Promise.all(uniqueMissing.map(function (id) { return B.rpc('catalogue_page', { product_id: id, page_size: 1 }); })).then(function (pages) {
        if (ticket !== navigation) return;
        var found = [].concat.apply([], pages), unavailable = [];
        Z().ingest(found);
        uniqueMissing.forEach(function (id, idx) { if (!pages[idx].length) unavailable.push(id); });
        if (unavailable.length && Z().setCart) {
          Z().setCart(Z().cart().filter(function (line) { return unavailable.indexOf(line.id) === -1; }));
          Z().toast('Removed ' + unavailable.length + ' unavailable item' + (unavailable.length === 1 ? '' : 's') + ' from your cart.');
        } else if (unavailable.length) {
          throw new Error('An item in your cart is no longer available. Remove it before ordering.');
        }
        Z().route();
      }).catch(function (e) { if (ticket === navigation) show(errorHTML(e), 'Cart unavailable'); });
      return true;
    }
    if (path[0] === 'wishlist') return loadSaved(Z().wish, 'wish', 'Wishlist', 'Loading your wishlist', Z().renderWishlist, ticket);
    if (path[0] === 'compare') {
      var listed = function () { return query.get('ids') ? query.get('ids').split(',').filter(Boolean) : Z().compareIds(); };
      return loadSaved(listed, 'compare', 'Compare', 'Loading the products to compare', function () { Z().renderCompare(query); }, ticket);
    }
    if (path[0] === 'seller') { show('<p>Your store insights, team and shipments use secure server records. Listing, promotion and store-detail tools are awaiting their authenticated integration.</p><div class="btn-row"><a class="btn btn--primary" href="#/insights">Store insights</a><a class="btn btn--secondary" href="#/team">Store team</a><a class="btn btn--secondary" href="#/fulfilment">Store fulfilment</a><a class="btn btn--secondary" href="#/pricing">Price rules</a><a class="btn btn--secondary" href="#/sell">Apply to sell</a><a class="btn btn--secondary" href="shop/guides/sellers/">Seller manual</a><a class="btn btn--secondary" href="#/account">My Account</a></div>', 'Seller Centre'); return true; }
    if (['staff', 'addresses', 'alerts'].indexOf(path[0]) !== -1) { show('<p>This account uses secure server records. These management tools are awaiting their authenticated integration.</p><a class="btn btn--secondary" href="#/account">My Account</a>', 'Secure account tools'); return true; }
    // Staff tools live in the admin panel now
    var moved = { 'staff-applications': 'applications', 'staff-riders': 'applications?show=riders', 'staff-delivery': 'delivery', 'staff-support': 'support' };
    if (moved[path[0]]) { location.replace('admin/index.html#/' + moved[path[0]]); return true; }
    if (path[0] === 'riders' && !(Z().S.riders || {}).open) return false;
    if (['search', 'dept', 'orders', 'order', 'receipt', 'complaints', 'product', 'fulfilment', 'team', 'sell', 'riders', 'pricing', 'insights'].indexOf(path[0]) === -1) return false;
    if (path[0] === 'product' && ready[path[1]]) return false;
    show('<p role="status">Loading secure marketplace data…</p>', 'Loading');
    var action = path[0] === 'insights' ? insights(path[1] ? decodeURIComponent(path[1]) : '', query, ticket) : path[0] === 'riders' ? riderApply(ticket) : path[0] === 'sell' ? sellApply(ticket) : path[0] === 'team' ? team(path[1] ? decodeURIComponent(path[1]) : '', ticket) : path[0] === 'fulfilment' ? fulfilment(ticket) : path[0] === 'pricing' ? pricing(ticket) : path[0] === 'search' || path[0] === 'dept' ? catalogue(path, query, ticket) : path[0] === 'receipt' ? receipt(decodeURIComponent(path[1] || ''), query, ticket) : path[0] === 'orders' || path[0] === 'order' ? orders(path[1], ticket, query) : path[0] === 'complaints' ? support(query, ticket) :
      B.rpc('catalogue_page', { product_id: path[1], page_size: 1 }).then(function (rows) { if (ticket !== navigation) return; if (!rows.length) throw new Error('This listing is not available.'); Z().ingest(rows); ready[path[1]] = true; Z().route(); });
    Promise.resolve(action).catch(function (error) { if (ticket === navigation) show(errorHTML(error) + '<a class="btn btn--secondary" href="#/account">My Account</a>', 'Request unavailable'); });
    return true;
  };
})();
