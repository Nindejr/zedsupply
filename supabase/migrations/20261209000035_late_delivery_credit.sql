-- Late-delivery credit, and the promise shown to buyers.
--
-- - Each parcel records its promised latest day when the order is placed: its most working days,
--   counted from the order date on Zambian time, skipping the shop's closed days. Orders after
--   the cut-off hour (default 14:00, as settings.delivery.cutoff in js/catalogue.js) count from
--   the next working day, as the storefront shows them.
-- - Each day, a confirmed parcel that missed that day (not delivered by its end) earns the buyer
--   a one-use voucher worth late_credit_pct of that parcel's delivery fee (default 7%, rounded to
--   the kwacha, at least K1), valid for 90 days. Free or unpriced delivery earns nothing. The
--   voucher only works for the buyer's account, or for a guest's phone number. The buyer is told
--   by WhatsApp and by email (the receipt address, or the account's); the order page shows it.
-- - The owner sets the percentage (0 switches it off) and the cut-off hour in Settings.
BEGIN;

ALTER TABLE shop_settings
  ADD COLUMN late_credit_pct   numeric(4,1) NOT NULL DEFAULT 7 CHECK (late_credit_pct BETWEEN 0 AND 50),
  ADD COLUMN order_cutoff_hour smallint NOT NULL DEFAULT 14 CHECK (order_cutoff_hour BETWEEN 0 AND 24);

ALTER TABLE order_parcels
  ADD COLUMN latest_date      date,
  ADD COLUMN late_checked_at  timestamptz,
  ADD COLUMN late_credit_code text,
  ADD COLUMN late_credit_zmw  numeric(10,0),
  ADD COLUMN late_credit_ends date;
CREATE INDEX order_parcels_late_idx ON order_parcels (latest_date) WHERE late_checked_at IS NULL;

-- A voucher for one buyer: their account, or a guest's phone number
ALTER TABLE vouchers
  ADD COLUMN for_user  bigint REFERENCES users (id) ON DELETE CASCADE,
  ADD COLUMN for_phone text CHECK (for_phone ~ '^\+?[0-9]{9,15}$');

-- The working day p_days after an order placed at p_at, as the storefront counts it
CREATE FUNCTION app.promised_date(p_at timestamptz, p_days integer) RETURNS date
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s shop_settings; v_local timestamp := p_at AT TIME ZONE 'Africa/Lusaka'; d date; v_left integer; guard integer := 0;
BEGIN
  IF p_at IS NULL OR p_days IS NULL OR p_days < 0 THEN RETURN NULL; END IF;
  SELECT * INTO s FROM shop_settings;
  d := v_local::date;
  v_left := p_days + CASE WHEN extract(hour FROM v_local) >= s.order_cutoff_hour THEN 1 ELSE 0 END;
  WHILE v_left > 0 AND guard < 120 LOOP
    d := d + 1; guard := guard + 1;
    IF NOT (extract(dow FROM d)::integer = ANY (coalesce(s.closed_days, '{}')::integer[])) THEN v_left := v_left - 1; END IF;
  END LOOP;
  RETURN d;
END $$;

CREATE FUNCTION app.parcel_promised_date() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.latest_date IS NULL AND NEW.max_days IS NOT NULL THEN
    NEW.latest_date := app.promised_date((SELECT created_at FROM orders WHERE id = NEW.order_id), NEW.max_days);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER order_parcels_promised_date BEFORE INSERT OR UPDATE OF max_days ON order_parcels FOR EACH ROW EXECUTE FUNCTION app.parcel_promised_date();

-- Why a buyer can't use a voucher now, or NULL: as in 032, and a personal voucher only for its buyer
CREATE OR REPLACE FUNCTION app.voucher_problem(vc vouchers, p_user bigint, p_phone text, p_order bigint) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN vc.for_user IS NOT NULL AND vc.for_user IS DISTINCT FROM p_user THEN 'That voucher belongs to another account'
    WHEN vc.for_user IS NULL AND vc.for_phone IS NOT NULL AND vc.for_phone IS DISTINCT FROM p_phone THEN 'That voucher is for the phone number it was sent to'
    WHEN vc.max_uses IS NOT NULL AND (SELECT count(*) FROM orders o WHERE o.voucher_code = vc.code AND o.status <> 'cancelled'
      AND o.id IS DISTINCT FROM p_order) >= vc.max_uses THEN 'That voucher has been used up'
    WHEN vc.uses_per_buyer IS NOT NULL AND (p_user IS NOT NULL OR p_phone IS NOT NULL) AND (SELECT count(*) FROM orders o
      WHERE o.voucher_code = vc.code AND o.status <> 'cancelled' AND o.id IS DISTINCT FROM p_order
        AND ((p_user IS NOT NULL AND o.user_id = p_user) OR (p_phone IS NOT NULL AND o.recipient_phone = p_phone))) >= vc.uses_per_buyer
      THEN CASE WHEN vc.uses_per_buyer = 1 THEN 'You''ve already used that voucher' ELSE 'You''ve used that voucher as many times as it allows' END
  END
$$;

-- Daily: credit the parcels that missed their promised day. Returns how many were credited.
CREATE FUNCTION app.issue_late_credits() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s shop_settings; r record; v_today date := (now() AT TIME ZONE 'Africa/Lusaka')::date; v_delivered timestamptz;
  v_amount numeric; v_code text; v_ends date := v_today + 90; n integer := 0; tries integer;
BEGIN
  SELECT * INTO s FROM shop_settings;
  FOR r IN SELECT pc.order_id, pc.seller_id, pc.fee_zmw, pc.latest_date, o.user_id, o.recipient_phone, coalesce(o.receipt_email, u.email) AS email, o.ref, o.delivered_at
    FROM order_parcels pc JOIN orders o ON o.id = pc.order_id LEFT JOIN users u ON u.id = o.user_id
    WHERE pc.late_checked_at IS NULL AND pc.latest_date < v_today AND pc.latest_date >= v_today - 30
      AND o.status IN ('confirmed', 'dispatched', 'delivered')
    FOR UPDATE OF pc SKIP LOCKED LOOP
    -- Delivered by the end of the promised day (by the courier's record or the handover): on time
    v_delivered := least(r.delivered_at, (SELECT min(e.occurred_at) FROM courier_tracking_events e
      WHERE e.order_id = r.order_id AND e.seller_id = r.seller_id AND e.status = 'delivered'));
    IF v_delivered IS NOT NULL AND v_delivered < ((r.latest_date + 1)::timestamp AT TIME ZONE 'Africa/Lusaka') THEN
      UPDATE order_parcels SET late_checked_at = now() WHERE order_id = r.order_id AND seller_id = r.seller_id; CONTINUE;
    END IF;
    v_amount := CASE WHEN coalesce(r.fee_zmw, 0) > 0 AND s.late_credit_pct > 0 THEN greatest(1, round(r.fee_zmw * s.late_credit_pct / 100)) ELSE 0 END;
    IF v_amount = 0 OR (r.user_id IS NULL AND r.recipient_phone IS NULL) THEN
      UPDATE order_parcels SET late_checked_at = now() WHERE order_id = r.order_id AND seller_id = r.seller_id; CONTINUE;
    END IF;
    tries := 0;
    LOOP
      v_code := 'LATE' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
      INSERT INTO vouchers (code, amount_zmw, min_spend_zmw, max_uses, uses_per_buyer, ends, label, for_user, for_phone)
      VALUES (v_code, v_amount, 0, 1, 1, v_ends, left('Late delivery credit for order ' || r.ref, 80), r.user_id,
        CASE WHEN r.user_id IS NULL THEN r.recipient_phone END)
      ON CONFLICT (code) DO NOTHING;
      EXIT WHEN FOUND;
      tries := tries + 1;
      IF tries > 5 THEN RAISE EXCEPTION 'Could not make a unique credit code'; END IF;
    END LOOP;
    UPDATE order_parcels SET late_checked_at = now(), late_credit_code = v_code, late_credit_zmw = v_amount, late_credit_ends = v_ends
    WHERE order_id = r.order_id AND seller_id = r.seller_id;
    -- The buyer's own number for an account (not a gift recipient's), or the guest's
    PERFORM app.queue_notification(r.user_id, r.order_id, 'late_delivery_credit',
      jsonb_build_object('ref', r.ref, 'amount', v_amount, 'code', v_code, 'ends', v_ends), CASE WHEN r.user_id IS NULL THEN r.recipient_phone END);
    IF r.email IS NOT NULL THEN
      INSERT INTO notifications (user_id, order_id, channel, to_address, template, payload)
      VALUES (r.user_id, r.order_id, 'email', r.email, 'late_delivery_credit', jsonb_build_object('ref', r.ref, 'amount', v_amount, 'code', v_code, 'ends', v_ends));
    END IF;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

-- What the storefront promises (public: shown on product pages and at checkout)
CREATE FUNCTION public.shop_promises() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('late_credit_pct', late_credit_pct, 'order_cutoff_hour', order_cutoff_hour) FROM shop_settings
$$;

REVOKE ALL ON FUNCTION app.promised_date(timestamptz, integer), app.parcel_promised_date(), app.issue_late_credits() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app.issue_late_credits() TO service_role;
GRANT EXECUTE ON FUNCTION public.shop_promises() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.voucher_check(p_code text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE vc vouchers; v_why text; v_today date := (now() AT TIME ZONE 'Africa/Lusaka')::date;
BEGIN
  IF app.user_id() IS NULL THEN RAISE EXCEPTION 'Sign in to use a voucher'; END IF;
  SELECT * INTO vc FROM vouchers WHERE code = upper(btrim(coalesce(p_code, ''))) AND active
    AND (starts IS NULL OR starts <= v_today) AND (ends IS NULL OR ends >= v_today);
  IF NOT FOUND THEN RETURN jsonb_build_object('valid', false, 'reason', 'That voucher code isn''t valid'); END IF;
  v_why := app.voucher_problem(vc, app.user_id(), (SELECT phone FROM users WHERE id = app.user_id()), NULL);
  IF v_why IS NOT NULL THEN RETURN jsonb_build_object('valid', false, 'reason', v_why); END IF;
  RETURN jsonb_build_object('valid', true, 'code', vc.code, 'label', vc.label, 'percent', vc.percent, 'amount', vc.amount_zmw,
    'max_off', vc.max_off_zmw, 'min_spend', vc.min_spend_zmw, 'ends', vc.ends);
END $$;

CREATE OR REPLACE FUNCTION public.staff_vouchers() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT (app.has_role('catalogue') OR app.has_role('finance')) THEN RAISE EXCEPTION 'Your staff role doesn''t show vouchers' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('code', v.code, 'label', v.label, 'percent', v.percent, 'amount', v.amount_zmw,
      'max_off', v.max_off_zmw, 'min_spend', v.min_spend_zmw, 'active', v.active, 'starts', v.starts, 'ends', v.ends,
      'max_uses', v.max_uses, 'uses_per_buyer', v.uses_per_buyer, 'uses', u.n, 'discount_given', u.off, 'sales', u.sales, 'last_used', u.last,
      'updated_at', v.updated_at) ORDER BY v.active DESC, v.updated_at DESC, v.code), '[]')
    FROM vouchers v LEFT JOIN LATERAL (SELECT count(*) AS n, coalesce(sum(o.discount_zmw), 0) AS off,
      coalesce(sum(o.total_zmw + coalesce(o.delivery_zmw, 0)), 0) AS sales, max(o.created_at) AS last
      FROM orders o WHERE o.voucher_code = v.code AND o.status <> 'cancelled') u ON true
    WHERE v.for_user IS NULL AND v.for_phone IS NULL);
END $$;

-- Shop settings: as in 034, plus the late credit and the order cut-off (owner only, logged)
CREATE OR REPLACE FUNCTION public.staff_set_shop_settings(changes jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s shop_settings; k text;
  allowed text[] := ARRAY['vat_registered', 'vat_rate', 'vat_included', 'vat_registration_verified', 'cod_max_zmw', 'cod_min_delivered',
    'layby_enabled', 'layby_deposit_pct', 'layby_weeks', 'payout_hold_days', 'commission_pct', 'support_reply_hours', 'staff_mfa_required', 'site_url',
    'ai_enabled', 'ai_daily_per_person', 'ai_daily_for_shop', 'late_credit_pct', 'order_cutoff_hour'];
BEGIN
  IF changes IS NULL OR jsonb_typeof(changes) <> 'object' THEN RAISE EXCEPTION 'Send the settings to change'; END IF;
  FOR k IN SELECT jsonb_object_keys(changes) LOOP
    IF NOT (k = ANY (allowed)) THEN RAISE EXCEPTION 'That setting can''t be changed here: %', k; END IF;
  END LOOP;
  SELECT * INTO s FROM shop_settings FOR UPDATE;
  PERFORM app.staff_only('set_shop_settings', 'shop', jsonb_build_object('before', (SELECT jsonb_object_agg(key, value) FROM jsonb_each(to_jsonb(s)) WHERE changes ? key), 'after', changes));
  s := jsonb_populate_record(s, changes);
  IF s.vat_rate IS NULL OR s.vat_rate < 0 OR s.vat_rate > 30 THEN RAISE EXCEPTION 'Enter a VAT rate from 0 to 30%%'; END IF;
  IF s.vat_registration_verified AND NOT s.vat_registered THEN RAISE EXCEPTION 'Only a VAT-registered shop can be marked as verified'; END IF;
  IF s.cod_max_zmw IS NULL OR s.cod_max_zmw < 0 OR s.cod_max_zmw > 100000 THEN RAISE EXCEPTION 'Enter a cash on delivery limit from K0 to K100,000'; END IF;
  IF s.cod_min_delivered IS NULL OR s.cod_min_delivered < 0 OR s.cod_min_delivered > 50 THEN RAISE EXCEPTION 'Enter 0 to 50 delivered orders'; END IF;
  IF s.layby_deposit_pct IS NULL OR s.layby_deposit_pct NOT BETWEEN 5 AND 90 THEN RAISE EXCEPTION 'Enter a lay-by deposit from 5 to 90%%'; END IF;
  IF s.layby_weeks IS NULL OR s.layby_weeks NOT BETWEEN 1 AND 26 THEN RAISE EXCEPTION 'Enter 1 to 26 weeks for lay-by'; END IF;
  IF s.payout_hold_days IS NULL OR s.payout_hold_days NOT BETWEEN 0 AND 60 THEN RAISE EXCEPTION 'Enter a payout hold of 0 to 60 days'; END IF;
  IF s.commission_pct IS NULL OR s.commission_pct < 0 OR s.commission_pct > 50 THEN RAISE EXCEPTION 'Enter a commission from 0 to 50%%'; END IF;
  IF s.support_reply_hours IS NOT NULL AND s.support_reply_hours NOT BETWEEN 1 AND 336 THEN RAISE EXCEPTION 'Enter support reply hours from 1 to 336, or leave it empty'; END IF;
  IF s.ai_daily_per_person IS NULL OR s.ai_daily_per_person NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Enter 1 to 200 AI drafts a day for each person'; END IF;
  IF s.ai_daily_for_shop IS NULL OR s.ai_daily_for_shop NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'Enter 1 to 10,000 AI drafts a day for the whole shop'; END IF;
  IF s.late_credit_pct IS NULL OR s.late_credit_pct < 0 OR s.late_credit_pct > 50 THEN RAISE EXCEPTION 'Enter a late-delivery credit from 0 to 50%% of the delivery fee'; END IF;
  IF s.order_cutoff_hour IS NULL OR s.order_cutoff_hour NOT BETWEEN 0 AND 24 THEN RAISE EXCEPTION 'Enter the order cut-off hour, 0 to 24'; END IF;
  IF s.site_url IS NULL OR s.site_url !~ '^https://[^\s]+/$' THEN RAISE EXCEPTION 'Enter the site address starting https:// and ending with /'; END IF;
  UPDATE shop_settings SET vat_registered = s.vat_registered, vat_rate = s.vat_rate, vat_included = s.vat_included,
    vat_registration_verified = s.vat_registration_verified, cod_max_zmw = s.cod_max_zmw, cod_min_delivered = s.cod_min_delivered,
    layby_enabled = s.layby_enabled, layby_deposit_pct = s.layby_deposit_pct, layby_weeks = s.layby_weeks, payout_hold_days = s.payout_hold_days,
    commission_pct = s.commission_pct, support_reply_hours = s.support_reply_hours, staff_mfa_required = s.staff_mfa_required, site_url = s.site_url,
    ai_enabled = s.ai_enabled, ai_daily_per_person = s.ai_daily_per_person, ai_daily_for_shop = s.ai_daily_for_shop,
    late_credit_pct = s.late_credit_pct, order_cutoff_hour = s.order_cutoff_hour;
END $$;

COMMIT;
