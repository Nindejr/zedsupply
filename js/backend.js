/* Verified Supabase sessions and server catalogue/checkout. No SDK, secret key or live activation. */
(function () {
  'use strict';
  function create(options) {
    var cfg = options.config, fetcher = options.fetch, storage = options.storage, session = null, profile = null, refresh = null;
    function enabled() { return cfg.enabled === true && /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(cfg.url || '') && !!cfg.key; }
    function save(value) { if (value && !value.expires_at) value.expires_at = Math.floor(Date.now() / 1000) + Number(value.expires_in || 0); session = value; if (!value) profile = null; try { if (value) storage.setItem('zs-auth-session', JSON.stringify(value)); else storage.removeItem('zs-auth-session'); } catch (e) { /* memory-only session */ } }
    // A request that never reached the server (no signal, or too slow) gets a plain message and
    // `offline`, so callers can tell it apart from a refusal: on phones this is common, and it
    // must never sign anyone out.
    async function reach(pending) {
      try { return await pending; } catch (e) {
        var slow = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
        var error = new Error(slow ? 'The connection is too slow and the request timed out. Check your signal and try again.'
          : 'You\'re offline or the connection dropped. Check your signal and try again.');
        error.status = 0; error.offline = true; throw error;
      }
    }
    async function request(path, body, authenticated, method, timeoutMs, linkToken) {
      if (!enabled()) throw new Error('Secure services are not activated.');
      if (authenticated) await accessToken();
      var headers = { apikey: cfg.key, 'content-type': 'application/json' };
      if (linkToken) headers.authorization = 'Bearer ' + linkToken;
      // Public calls carry the sign-in only while it is still valid: an expired token would be refused
      // (401) even where a guest is welcome, and public calls don't refresh it.
      else if (session && session.access_token && (authenticated || Number(session.expires_at) * 1000 > Date.now())) headers.authorization = 'Bearer ' + session.access_token;
      var res = await reach(fetcher(cfg.url.replace(/\/$/, '') + path, { method: method || (body === undefined ? 'GET' : 'POST'),
        headers: headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(timeoutMs || 20000) }));
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) {
        // Optional public calls can carry a stale token. Only the current protected request can clear it.
        if (authenticated && res.status === 401 && session && headers.authorization === 'Bearer ' + session.access_token) save(null);
        var error = new Error(data.error_description || data.msg || data.message || data.error || 'The service could not complete your request.'); error.status = res.status; error.code = data.error_code || data.code || ''; throw error;
      }
      return data;
    }
    async function accessToken() {
      if (!session) throw new Error('Sign in with a verified account first.');
      if (Number(session.expires_at) * 1000 > Date.now() + 60000) return session.access_token;
      if (!refresh) refresh = request('/auth/v1/token?grant_type=refresh_token', { refresh_token: session.refresh_token }, false).then(function (data) { save(data); return data.access_token; }).catch(function (e) { if (!e.offline) save(null); throw e; }).finally(function () { refresh = null; });
      return refresh;
    }
    async function identity() {
      await accessToken();
      var user = await request('/auth/v1/user', undefined, true);
      if (!user.email_confirmed_at && !user.phone_confirmed_at) { save(null); throw new Error('Confirm your email or phone before continuing.'); }
      profile = await linkedProfile(user);
      return profile;
    }
    async function linkedProfile(user, linkToken) {
      var rows = await request('/rest/v1/users?select=id,name,email,phone,is_staff,business_name,business_tpin,business_address&auth_id=eq.' + encodeURIComponent(user.id), undefined, !linkToken, undefined, undefined, linkToken);
      if (!rows[0]) throw new Error('Your verified account is not linked yet. Please contact support.');
      rows[0].auth_id = user.id; return rows[0];
    }
    // Sign-in service messages in the shop's own words (the service replies in technical terms)
    function plainCodeError(e, existingOnly) {
      var text = String(e && e.message || ''), code = e && e.code || '', plain = '';
      if (code === 'otp_disabled' || /signups not allowed/i.test(text)) plain = existingOnly
        ? 'There is no Zed Supply account for this email. Sign in to the shop once with it (My Account), then ask the owner to add you as staff.'
        : 'New accounts cannot be made right now. Please try again later or contact us.';
      else if (code === 'over_email_send_rate_limit' || /email rate limit/i.test(text)) plain = 'Too many sign-in emails have been sent in the last hour. Please wait an hour, then try again.';
      if (!plain) return e;
      var out = new Error(plain); out.status = e.status; out.code = code; return out;
    }
    async function initialize() {
      if (!enabled()) return;
      try { session = JSON.parse(storage.getItem('zs-auth-session') || 'null'); } catch (e) { session = null; }
      // Offline at start-up (an installed app opened without signal): keep the session for later
      if (session) { try { await identity(); } catch (e) { if (!e.offline) save(null); } }
    }
    return {
      enabled: enabled, initialize: initialize, profile: function () { return profile; }, identity: identity,
      // A saved sign-in that couldn't be checked yet (e.g. opened offline)
      hasSession: function () { return !!session; },
      // existingOnly: sign in an account that already exists (the admin page never creates one)
      // linkTo: where a sign-in link in the email returns to (it must be on the project's redirect list)
      sendCode: function (email, name, existingOnly, linkTo) { return request('/auth/v1/otp' + (linkTo ? '?redirect_to=' + encodeURIComponent(linkTo) : ''), existingOnly ? { email: email, create_user: false } : { email: email, create_user: true, data: { name: name } }, false).catch(function (e) { throw plainCodeError(e, existingOnly); }); },
      verifyCode: async function (email, code) { save(await request('/auth/v1/verify', { email: email, token: code, type: 'email' }, false)); return identity(); },
      // A sign-in link returns with the session in the address fragment (params: URLSearchParams)
      signInFromLink: async function (params, expectedEmail) {
        var at = params.get('access_token'), rt = params.get('refresh_token');
        if (!at || !rt || at.split('.').length !== 3) throw new Error('This sign-in link is incomplete. Ask for a new one.');
        // Verify the candidate independently so a rejected link leaves the current session intact.
        var user = await request('/auth/v1/user', undefined, false, undefined, undefined, at);
        if (!user.email_confirmed_at) throw new Error('Confirm your email before continuing.');
        if (!expectedEmail || String(user.email || '').toLowerCase() !== expectedEmail.toLowerCase()) {
          throw new Error('That sign-in link was for a different email address. Ask for a new one below.');
        }
        var linked = await linkedProfile(user, at);
        save({ access_token: at, refresh_token: rt, token_type: 'bearer', expires_in: Number(params.get('expires_in')) || 3600, expires_at: Number(params.get('expires_at')) || undefined });
        profile = linked;
        return profile;
      },
      signOut: async function () { try { if (session) await request('/auth/v1/logout', {}, true); } finally { save(null); } },
      // The second sign-in step for staff: an authenticator app (TOTP) through Supabase Auth.
      // aal() reads the session's assurance level: aal1 after the email code, aal2 after the app code.
      aal: function () {
        try {
          var part = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
          return JSON.parse(atob(part + '==='.slice((part.length + 3) % 4))).aal || 'aal1';
        } catch (e) { return 'aal1'; }
      },
      factors: async function () {
        var u = await request('/auth/v1/user', undefined, true);
        return (u.factors || []).filter(function (f) { return f.factor_type === 'totp'; });
      },
      enrollTotp: function (label) { return request('/auth/v1/factors', { factor_type: 'totp', friendly_name: label }, true); },
      verifyTotp: async function (factorId, code) {
        var challenge = await request('/auth/v1/factors/' + encodeURIComponent(factorId) + '/challenge', {}, true);
        save(await request('/auth/v1/factors/' + encodeURIComponent(factorId) + '/verify', { challenge_id: challenge.id, code: String(code).replace(/\s+/g, '') }, true));
        return identity();
      },
      // Public reads work without signing in; everything else needs a verified session
      rpc: function (name, body) { return request('/rest/v1/rpc/' + name, body, ['catalogue_page', 'catalogue_browse', 'delivery_settings', 'shop_promises', 'seller_trust', 'track_parcel', 'count_product_event'].indexOf(name) === -1); },
      fn: function (name, body) { return request('/functions/v1/' + name, body, false); },
      // The AI listing helper: signed in, and given longer, as a draft with photos can take a while
      aiDraft: function (body) { return request('/functions/v1/ai-assist', Object.assign({ task: 'listing_draft' }, body), true, 'POST', 90000); },
      read: function (query) { return request('/rest/v1/' + query, undefined, true); },
      write: function (table, body) { return request('/rest/v1/' + table, body, true); },
      placeOrder: function (body) { return request('/functions/v1/place-order', body, true); },
      startPayment: function (body) { return request('/functions/v1/start-payment', body, true); },
      uploadProof: async function (file) {
        if (!profile || !file || file.size > 5242880 || ['image/jpeg','image/png','image/webp','application/pdf'].indexOf(file.type) === -1) throw new Error('Choose a JPEG, PNG, WebP or PDF under 5 MB.');
        await accessToken();
        var extension = file.type === 'application/pdf' ? 'pdf' : file.type.split('/')[1];
        var name = profile.auth_id + '/' + crypto.randomUUID() + '.' + extension;
        var response = await reach(fetcher(cfg.url + '/storage/v1/object/delivery-proofs/' + name, { method: 'POST', headers: { apikey: cfg.key, authorization: 'Bearer ' + session.access_token, 'content-type': file.type }, body: file, cache: 'no-store', signal: AbortSignal.timeout(30000) }));
        if (!response.ok) throw new Error('The private delivery evidence could not be uploaded.'); return name;
      }
    };
  }
  function mapProduct(row) {
    var options = { extra: [] }, axes = {}, values = {};
    (row.options || []).forEach(function (axis) {
      var key = axis.kind === 'custom' ? 'custom_' + axis.id : axis.kind;
      axes[axis.id] = key;
      (axis.values || []).forEach(function (v) { values[v.id] = v.label; });
      if (key === 'colour') options.colour = (axis.values || []).map(function (v) { return { name: v.label, hex: v.hex }; });
      else if (key === 'size') options.size = (axis.values || []).map(function (v) { return v.label; });
      else options.extra.push({ key: key, name: axis.name, values: (axis.values || []).map(function (v) { return v.label; }) });
    });
    var variants = (row.variants || []).map(function (v) {
      var out = { sku: v.sku, stock: v.stock_qty, priceZMW: Number(v.price_zmw) || 0, image: v.image || '' };
      (v.values || []).forEach(function (x) { out[axes[x.option_id]] = values[x.value_id]; }); return out;
    });
    return { id: row.id, title: row.title, category: row.department_id, sub: row.subcategory_id || '', seller: row.seller_id,
      brand: row.brand_id || '', source: 'local', priceZMW: Number(row.price_zmw), wasZMW: Number(row.was_zmw) || 0,
      stock: row.stock_qty === 0 ? 'out' : row.stock_status, image: row.image || '', alt: row.alt || row.title,
      tags: row.tags || '', description: row.description || '', added: row.added_on, options: options, variants: variants,
      attributes: { condition: row.condition, conditionNotes: row.condition_notes || '', manufacturer: row.manufacturer || '',
        size: row.size_value ? { value: Number(row.size_value), unit: row.size_unit } : null, ageRange: row.age_ranges || [], specs: row.specs || {}, features: row.key_features || [] },
      inBox: (row.components || []).map(function (c) { return { item: c.name + (c.quantity > 1 ? ' × ' + c.quantity : ''), addonZMW: c.kind === 'addon' ? Number(c.addon_price_zmw) : null }; }),
      images: (row.images || []).map(function (i) { return { src: i.src, alt: i.alt }; }),
      priceTiers: (row.tiers || []).map(function (t) { return { min: t.min_qty, price: Number(t.price_zmw) }; }),
      trade: row.trade === true, sellUnit: row.sell_unit || '', minQty: row.min_order_qty || 1, qtyStep: row.order_step || 1,
      heavy: row.heavy_delivery === true, unitWeightKg: Number(row.unit_weight_kg) || 0,
      reviews: [], _server: row };
  }
  var factory = { create: create, mapProduct: mapProduct };
  if (typeof module !== 'undefined' && module.exports) module.exports = factory;
  if (typeof window !== 'undefined') {
    var store; try { store = window.ZSAdminPreviewStorage || window.sessionStorage; } catch (e) { store = { getItem: function () {}, setItem: function () {}, removeItem: function () {} }; }
    window.ZSBackend = create({ config: (window.ZS_CATALOGUE.settings.api || {}), fetch: window.fetch.bind(window), storage: store });
    window.ZSBackend.mapProduct = mapProduct;
  }
})();
