-- Run after db/tests/supabase_stub.sql and all migrations on an isolated test database.
-- Leaves no fixtures. Covers 035: each parcel's promised day, the daily late-delivery credit
-- (7% of the parcel's delivery fee), vouchers only their buyer can use, and the owner's settings.
BEGIN;
CREATE FUNCTION pg_temp.expect_rejection(statement text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE rejected boolean := false;
BEGIN
  BEGIN EXECUTE statement;
  EXCEPTION WHEN raise_exception OR insufficient_privilege OR check_violation THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Expected rejection: %', statement; END IF;
END $$;
CREATE FUNCTION pg_temp.assert_true(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed: %', label; END IF; END $$;
CREATE FUNCTION pg_temp.signed_in(uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  PERFORM set_config('role', 'authenticated', true);
END $$;
CREATE FUNCTION pg_temp.admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM set_config('role', 'none', true); PERFORM set_config('request.jwt.claims', '', true); END $$;
-- Lusaka wall-clock time as a timestamptz
CREATE FUNCTION pg_temp.lusaka(t timestamp) RETURNS timestamptz LANGUAGE sql AS $$ SELECT t AT TIME ZONE 'Africa/Lusaka' $$;
-- An order placed some days ago, with one parcel
CREATE FUNCTION pg_temp.parcel_order(p_ref text, p_user bigint, p_phone text, p_status text, p_fee numeric, p_days int, p_ago int) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v_id bigint;
BEGIN
  INSERT INTO orders (user_id, ref, status, contact_name, recipient_phone, fulfilment, created_at)
  VALUES (p_user, p_ref, p_status, 'Buyer', p_phone, 'delivery', now() - make_interval(days => p_ago)) RETURNING id INTO v_id;
  INSERT INTO order_parcels (order_id, seller_id, zone, speed, fee_zmw, free, min_days, max_days)
  VALUES (v_id, 'late-store', 'country', 'standard', p_fee, p_fee = 0, 1, p_days);
  RETURN v_id;
END $$;

UPDATE shop_settings SET closed_days = '{0}', order_cutoff_hour = 14, late_credit_pct = 7;
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-00000000b1b1', 'late@buyer.test', now()),
  ('00000000-0000-0000-0000-00000000b1b2', 'other@buyer.test', now());
UPDATE users SET phone = '+260970000401' WHERE email = 'late@buyer.test';
INSERT INTO sellers (id, name) VALUES ('late-store', 'Late store');

-- ---------- The promised day ----------
-- Monday 10:00, 2 working days: Wednesday
SELECT pg_temp.assert_true(app.promised_date(pg_temp.lusaka('2026-12-07 10:00'), 2) = '2026-12-09', 'Monday morning, 2 days');
-- Saturday 15:00 (after the 14:00 cut-off), 1 day: counts from Monday, Sunday closed, so Tuesday
SELECT pg_temp.assert_true(app.promised_date(pg_temp.lusaka('2026-12-05 15:00'), 1) = '2026-12-08', 'after the cut-off, over a closed Sunday');
-- Same day before the cut-off: that day; after it: the next working day
SELECT pg_temp.assert_true(app.promised_date(pg_temp.lusaka('2026-12-08 09:00'), 0) = '2026-12-08', 'same day');
SELECT pg_temp.assert_true(app.promised_date(pg_temp.lusaka('2026-12-08 16:00'), 0) = '2026-12-09', 'same day after the cut-off');
SELECT pg_temp.assert_true(app.promised_date(now(), NULL) IS NULL, 'no days, no promise');

-- ---------- Parcels ----------
SELECT pg_temp.parcel_order('ZS-LATE0001', (SELECT id FROM users WHERE email = 'late@buyer.test'), '+260970000499', 'dispatched', 85, 2, 10);   -- late, not delivered
SELECT pg_temp.parcel_order('ZS-LATE0002', (SELECT id FROM users WHERE email = 'late@buyer.test'), '+260970000401', 'delivered', 85, 2, 10);   -- delivered on time
SELECT pg_temp.parcel_order('ZS-LATE0003', NULL, '+260970000402', 'delivered', 45, 1, 10);                                                       -- guest, delivered late
SELECT pg_temp.parcel_order('ZS-LATE0004', (SELECT id FROM users WHERE email = 'late@buyer.test'), '+260970000401', 'confirmed', 0, 2, 10);     -- free delivery
SELECT pg_temp.parcel_order('ZS-LATE0005', (SELECT id FROM users WHERE email = 'late@buyer.test'), '+260970000401', 'placed', 85, 2, 10);       -- not confirmed
SELECT pg_temp.parcel_order('ZS-LATE0006', (SELECT id FROM users WHERE email = 'late@buyer.test'), '+260970000401', 'confirmed', 10, 2, 10);    -- small fee
SELECT pg_temp.parcel_order('ZS-LATE0007', (SELECT id FROM users WHERE email = 'late@buyer.test'), '+260970000401', 'confirmed', 85, 30, 1);    -- not due yet
SELECT pg_temp.assert_true((SELECT count(*) = 7 FROM order_parcels pc JOIN orders o ON o.id = pc.order_id WHERE o.ref LIKE 'ZS-LATE%' AND pc.latest_date IS NOT NULL), 'each parcel has a promised day');
UPDATE orders SET delivered_at = (SELECT pg_temp.lusaka(pc.latest_date + time '12:00') FROM order_parcels pc WHERE pc.order_id = orders.id) WHERE ref = 'ZS-LATE0002';
INSERT INTO courier_tracking_events (order_id, seller_id, courier_id, provider_event_id, status, occurred_at)
SELECT o.id, 'late-store', 'dhl', 'late-ev-3', 'delivered', pg_temp.lusaka(pc.latest_date + 1 + time '09:00') FROM orders o JOIN order_parcels pc ON pc.order_id = o.id WHERE o.ref = 'ZS-LATE0003';

-- ---------- The daily credit ----------
SELECT pg_temp.assert_true(app.issue_late_credits() = 3, 'three parcels credited');
SELECT pg_temp.assert_true((SELECT pc.late_credit_zmw = 6 AND pc.late_credit_code ~ '^LATE[0-9A-F]{8}$' AND pc.late_credit_ends = (now() AT TIME ZONE 'Africa/Lusaka')::date + 90
  FROM order_parcels pc JOIN orders o ON o.id = pc.order_id WHERE o.ref = 'ZS-LATE0001'), '7% of K85 is K6');
SELECT pg_temp.assert_true((SELECT v.for_user = (SELECT id FROM users WHERE email = 'late@buyer.test') AND v.for_phone IS NULL AND v.amount_zmw = 6 AND v.max_uses = 1 AND v.min_spend_zmw = 0
  FROM vouchers v JOIN order_parcels pc ON pc.late_credit_code = v.code JOIN orders o ON o.id = pc.order_id WHERE o.ref = 'ZS-LATE0001'), 'a voucher for the account');
SELECT pg_temp.assert_true((SELECT pc.late_credit_zmw = 3 AND v.for_user IS NULL AND v.for_phone = '+260970000402'
  FROM order_parcels pc JOIN orders o ON o.id = pc.order_id JOIN vouchers v ON v.code = pc.late_credit_code WHERE o.ref = 'ZS-LATE0003'), 'a guest delivered late gets K3 on their number');
SELECT pg_temp.assert_true((SELECT pc.late_credit_zmw = 1 FROM order_parcels pc JOIN orders o ON o.id = pc.order_id WHERE o.ref = 'ZS-LATE0006'), 'at least K1');
SELECT pg_temp.assert_true((SELECT pc.late_checked_at IS NOT NULL AND pc.late_credit_code IS NULL FROM order_parcels pc JOIN orders o ON o.id = pc.order_id WHERE o.ref = 'ZS-LATE0002'), 'on time: checked, no credit');
SELECT pg_temp.assert_true((SELECT pc.late_checked_at IS NOT NULL AND pc.late_credit_code IS NULL FROM order_parcels pc JOIN orders o ON o.id = pc.order_id WHERE o.ref = 'ZS-LATE0004'), 'free delivery: no credit');
SELECT pg_temp.assert_true((SELECT pc.late_checked_at IS NULL FROM order_parcels pc JOIN orders o ON o.id = pc.order_id WHERE o.ref = 'ZS-LATE0005'), 'unconfirmed order: not judged yet');
SELECT pg_temp.assert_true((SELECT pc.late_checked_at IS NULL FROM order_parcels pc JOIN orders o ON o.id = pc.order_id WHERE o.ref = 'ZS-LATE0007'), 'not due yet');
-- The buyer is told: WhatsApp to the account's own number (not the gift recipient's), and email
SELECT pg_temp.assert_true((SELECT to_address = '+260970000401' AND payload ->> 'code' ~ '^LATE' AND (payload ->> 'amount')::int = 6 FROM notifications
  WHERE template = 'late_delivery_credit' AND channel = 'whatsapp' AND order_id = (SELECT id FROM orders WHERE ref = 'ZS-LATE0001')), 'WhatsApp to the buyer');
SELECT pg_temp.assert_true((SELECT to_address = 'late@buyer.test' FROM notifications
  WHERE template = 'late_delivery_credit' AND channel = 'email' AND order_id = (SELECT id FROM orders WHERE ref = 'ZS-LATE0001')), 'email to the account');
-- Never twice
SELECT pg_temp.assert_true(app.issue_late_credits() = 0, 'once per parcel');

-- ---------- Only the buyer can use it ----------
CREATE TEMP TABLE late_code AS SELECT pc.late_credit_code AS code FROM order_parcels pc JOIN orders o ON o.id = pc.order_id WHERE o.ref = 'ZS-LATE0001';
GRANT SELECT ON late_code TO authenticated;
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000b1b2');
SELECT pg_temp.assert_true((SELECT r ->> 'valid' = 'false' AND r ->> 'reason' = 'That voucher belongs to another account' FROM public.voucher_check((SELECT code FROM late_code)) r), 'another account can''t');
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000b1b1');
SELECT pg_temp.assert_true((SELECT r ->> 'valid' = 'true' AND (r ->> 'amount')::int = 6 FROM public.voucher_check((SELECT code FROM late_code)) r), 'the buyer can');
-- A guest's credit: only for an order to that number
SELECT pg_temp.admin();
SELECT pg_temp.assert_true(app.voucher_problem((SELECT v FROM vouchers v WHERE v.for_phone = '+260970000402'), NULL, '+260970000999', NULL) = 'That voucher is for the phone number it was sent to', 'another number can''t');
SELECT pg_temp.assert_true(app.voucher_problem((SELECT v FROM vouchers v WHERE v.for_phone = '+260970000402'), NULL, '+260970000402', NULL) IS NULL, 'the guest''s number can');
-- Personal credits stay out of the staff voucher list
UPDATE users SET is_staff = true WHERE email = 'other@buyer.test';
INSERT INTO staff_roles (user_id, role) SELECT id, 'catalogue' FROM users WHERE email = 'other@buyer.test';
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000b1b2');
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.staff_vouchers()) v WHERE v ->> 'code' LIKE 'LATE%'), 'not in the staff list');

-- ---------- What the storefront shows, and the owner's settings ----------
SELECT pg_temp.admin();
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
SELECT pg_temp.assert_true((SELECT (p ->> 'late_credit_pct')::numeric = 7 AND (p ->> 'order_cutoff_hour')::int = 14 FROM public.shop_promises() p), 'public promise');
SELECT pg_temp.expect_rejection($q$SELECT app.issue_late_credits()$q$);
RESET ROLE;
-- Switched off: late parcels are checked without credit
UPDATE shop_settings SET late_credit_pct = 0;
UPDATE orders SET status = 'confirmed' WHERE ref = 'ZS-LATE0005';
SELECT pg_temp.assert_true(app.issue_late_credits() = 0, 'off');
SELECT pg_temp.assert_true((SELECT pc.late_checked_at IS NOT NULL AND pc.late_credit_code IS NULL FROM order_parcels pc JOIN orders o ON o.id = pc.order_id WHERE o.ref = 'ZS-LATE0005'), 'checked while off');
-- Owner only, within limits
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000000b1b3', 'owner@late.test', now());
UPDATE users SET is_staff = true WHERE email = 'owner@late.test';
INSERT INTO staff_roles (user_id, role) SELECT id, 'owner' FROM users WHERE email = 'owner@late.test';
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000b1b2');
SELECT pg_temp.expect_rejection($q$SELECT public.staff_set_shop_settings('{"late_credit_pct": 10}')$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000b1b3');
SELECT public.staff_set_shop_settings('{"late_credit_pct": 7.5, "order_cutoff_hour": 15}');
SELECT pg_temp.expect_rejection($q$SELECT public.staff_set_shop_settings('{"late_credit_pct": 60}')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_set_shop_settings('{"order_cutoff_hour": 25}')$q$);
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT late_credit_pct = 7.5 AND order_cutoff_hour = 15 FROM shop_settings), 'settings saved');
ROLLBACK;
