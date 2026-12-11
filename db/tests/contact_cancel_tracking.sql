-- Run after db/tests/supabase_stub.sql and all migrations on an isolated test database.
-- Leaves no fixtures. Covers 040: sellers see the buyer's contact only from confirmation until
-- 3 days after delivery (and each look is recorded), buyers cancel instantly or ask depending on
-- the order's state, and a shared tracking link shows progress only while the parcel is out.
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

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-00000000e1e1', 'buyer@ct.test', now()),
  ('00000000-0000-0000-0000-00000000e1e2', 'seller@ct.test', now()),
  ('00000000-0000-0000-0000-00000000e1e3', 'other@ct.test', now());
UPDATE users SET name = 'Chileshe Buyer', phone = '+260970000201' WHERE email = 'buyer@ct.test';
CREATE TEMP TABLE ids AS SELECT (SELECT id FROM users WHERE email = 'buyer@ct.test') AS buyer;
INSERT INTO sellers (id, name) VALUES ('ct-store', 'Contact store'), ('ct-other', 'Other store');
INSERT INTO seller_members (seller_id, user_id) SELECT 'ct-store', id FROM users WHERE email = 'seller@ct.test';
INSERT INTO seller_members (seller_id, user_id) SELECT 'ct-other', id FROM users WHERE email = 'other@ct.test';
INSERT INTO departments (id, name) VALUES ('ctdept', 'Contact test');
INSERT INTO products (id, title, department_id, seller_id, price_zmw, status) VALUES ('CTA', 'Radio', 'ctdept', 'ct-store', 400, 'active');
INSERT INTO orders (user_id, status, ref, contact_name, recipient_phone, deliver_to, buyer_town, receipt_email, business_name, business_tpin, paid_zmw)
  SELECT buyer, s, 'ZS-CT' || r, 'Chileshe Buyer', '+260970000201', 'Plot 1, Kabulonga', 'Lusaka', 'buyer@ct.test', 'Chileshe Trading', '1000000001', p
  FROM ids, (VALUES ('placed', 'PLACED1', 0), ('placed', 'PAIDPL1', 50), ('confirmed', 'CONFIR1', 0), ('dispatched', 'DISPAT1', 0),
    ('delivered', 'DELIVE1', 0), ('delivered', 'OLDDEL1', 0), ('cancelled', 'CANCEL1', 0)) v(s, r, p);
UPDATE orders SET delivered_at = now() - interval '1 day' WHERE ref = 'ZS-CTDELIVE1';
UPDATE orders SET delivered_at = now() - interval '5 days' WHERE ref = 'ZS-CTOLDDEL1';
INSERT INTO order_items (order_id, product_id, quantity, unit_price_zmw) SELECT id, 'CTA', 1, 400 FROM orders WHERE ref LIKE 'ZS-CT%';
INSERT INTO order_parcels (order_id, seller_id, zone, speed, fee_zmw, free, min_days, max_days)
  SELECT id, 'ct-store', 'town', 'standard', 45, false, 1, 2 FROM orders WHERE ref = 'ZS-CTDISPAT1';
UPDATE order_parcels SET tracking_ref = 'PRIVATE-COURIER-REF' WHERE order_id = (SELECT id FROM orders WHERE ref = 'ZS-CTDISPAT1');
INSERT INTO courier_tracking_events (order_id, seller_id, courier_id, provider_event_id, status, occurred_at, description, location)
  SELECT id, 'ct-store', 'test-courier', 'ev-ct-1', 'in_transit', now(), 'Call Chileshe Buyer', 'Plot 1, Kabulonga' FROM orders WHERE ref = 'ZS-CTDISPAT1';

-- ---------- 1. Seller contact window ----------
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000e1e2');
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM orders WHERE ref LIKE 'ZS-CT%'), 'sellers no longer read order rows');
SELECT pg_temp.assert_true((SELECT jsonb_array_length(public.seller_orders('ct-store')) = 7), 'the store lists its orders');
SELECT pg_temp.assert_true((SELECT NOT (x ? 'phone') AND NOT (x ? 'receipt_email') AND NOT (x ? 'business_tpin') AND x -> 'items' -> 0 ->> 'title' = 'Radio'
  FROM jsonb_array_elements(public.seller_orders('ct-store')) x WHERE x ->> 'ref' = 'ZS-CTCONFIR1'), 'the list carries no contact details');
SELECT pg_temp.assert_true((SELECT (x ->> 'contact_open')::boolean FROM jsonb_array_elements(public.seller_orders('ct-store')) x WHERE x ->> 'ref' = 'ZS-CTDISPAT1'), 'open while on its way');
SELECT pg_temp.expect_rejection($q$SELECT public.seller_order_contact('ZS-CTPLACED1', 'ct-store')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.seller_order_contact('ZS-CTOLDDEL1', 'ct-store')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.seller_order_contact('ZS-CTCANCEL1', 'ct-store')$q$);
SELECT pg_temp.assert_true((SELECT c ->> 'phone' = '+260970000201' AND c ->> 'deliver_to' = 'Plot 1, Kabulonga' AND c ->> 'closes' IS NULL
  FROM public.seller_order_contact('zs-ctconfir1', 'ct-store') c), 'contact after confirmation');
SELECT pg_temp.assert_true((SELECT (c ->> 'closes')::timestamptz BETWEEN now() + interval '1 day 23 hours' AND now() + interval '2 days 1 hour'
  FROM public.seller_order_contact('ZS-CTDELIVE1', 'ct-store') c), 'closes 3 days after delivery');
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000e1e3');
SELECT pg_temp.expect_rejection($q$SELECT public.seller_order_contact('ZS-CTCONFIR1', 'ct-other')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.seller_order_contact('ZS-CTCONFIR1', 'ct-store')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.seller_orders('ct-store')$q$);
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM buyer_contact_views), 'sellers can''t read the contact log');
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT count(*) = 2 FROM buyer_contact_views v JOIN orders o ON o.id = v.order_id WHERE o.ref LIKE 'ZS-CT%'), 'each look is recorded');

-- ---------- 2. Cancelling ----------
INSERT INTO payment_attempts (order_id, attempt_key, provider_reference, amount_zmw, phone, state)
  SELECT id, 'PAY-TEST0001', 'ct-payment', 50, '+260970000201', 'submitted'
  FROM orders WHERE ref = 'ZS-CTCONFIR1';
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000e1e3');
SELECT pg_temp.expect_rejection($q$SELECT public.cancel_options('ZS-CTPLACED1')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.cancel_my_order('ZS-CTPLACED1')$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000e1e1');
SELECT pg_temp.assert_true((SELECT public.cancel_options('ZS-CTPLACED1') ->> 'state' = 'instant'), 'unpaid and unconfirmed: instant');
SELECT pg_temp.assert_true((SELECT public.cancel_options('ZS-CTPAIDPL1') ->> 'state' = 'request'), 'paid: ask');
SELECT pg_temp.assert_true((SELECT public.cancel_options('ZS-CTCONFIR1') ->> 'state' = 'request'), 'confirmed: ask');
SELECT pg_temp.assert_true((SELECT public.cancel_options('ZS-CTDISPAT1') ->> 'state' = 'too_late'), 'on its way: too late');
SELECT pg_temp.assert_true((SELECT public.cancel_options('ZS-CTDELIVE1') ->> 'state' = 'too_late'), 'delivered: too late');
SELECT pg_temp.assert_true((SELECT public.cancel_my_order('ZS-CTPLACED1', ' Ordered twice ') ->> 'state' = 'cancelled'), 'cancelled at once');
SELECT pg_temp.assert_true((SELECT public.cancel_my_order('ZS-CTCONFIR1') ->> 'state' = 'pending'), 'asked');
SELECT pg_temp.assert_true((SELECT public.cancel_options('ZS-CTCONFIR1') ->> 'state' = 'pending'), 'shown as waiting');
SELECT pg_temp.expect_rejection($q$SELECT public.cancel_my_order('ZS-CTCONFIR1')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.cancel_my_order('ZS-CTDISPAT1')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.cancel_my_order('ZS-CTPAIDPL1', repeat('x', 201))$q$);
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT o.status = 'cancelled' AND c.status = 'approved' AND c.reason = 'Ordered twice'
  FROM orders o JOIN order_cancellations c ON c.order_id = o.id WHERE o.ref = 'ZS-CTPLACED1'), 'the instant cancel is on record');
SELECT pg_temp.assert_true((SELECT o.status = 'confirmed' AND c.status = 'requested'
  FROM orders o JOIN order_cancellations c ON c.order_id = o.id WHERE o.ref = 'ZS-CTCONFIR1'), 'the request waits for staff');

SELECT pg_temp.expect_rejection($q$UPDATE order_cancellations SET status = 'approved', decided_at = now()
  WHERE order_id = (SELECT id FROM orders WHERE ref = 'ZS-CTCONFIR1')$q$);
UPDATE payment_attempts SET state = 'failed' WHERE provider_reference = 'ct-payment';
UPDATE orders SET status = 'dispatched' WHERE ref = 'ZS-CTCONFIR1';
SELECT pg_temp.expect_rejection($q$UPDATE order_cancellations SET status = 'approved', decided_at = now()
  WHERE order_id = (SELECT id FROM orders WHERE ref = 'ZS-CTCONFIR1')$q$);
INSERT INTO payment_attempts (order_id, attempt_key, provider_reference, amount_zmw, phone, state)
  SELECT id, 'PAY-TEST0002', 'ct-unpaid-prompt', 50, '+260970000201', 'unknown'
  FROM orders WHERE ref = 'ZS-CTPAIDPL1';
UPDATE orders SET paid_zmw = 0 WHERE ref = 'ZS-CTPAIDPL1';
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000e1e1');
SELECT pg_temp.assert_true(public.cancel_options('ZS-CTPAIDPL1') ->> 'state' = 'request', 'an unsettled payment requires review');
SELECT pg_temp.assert_true(public.cancel_my_order('ZS-CTPAIDPL1', repeat('x', 200)) ->> 'state' = 'pending', 'a 200-character reason is accepted without instant cancellation');

-- ---------- 3. Tracking link ----------
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000e1e1');
SELECT pg_temp.expect_rejection($q$SELECT public.order_tracking_link('ZS-CTPAIDPL1')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.order_tracking_link('ZS-CTOLDDEL1')$q$);
CREATE TEMP TABLE link AS SELECT public.order_tracking_link('ZS-CTDISPAT1') ->> 'token' AS token;
GRANT SELECT ON link TO anon, authenticated;
SELECT pg_temp.assert_true((SELECT token ~ '^[0-9a-f]{32}$' FROM link), 'a long random link');
SELECT pg_temp.assert_true((SELECT public.order_tracking_link('ZS-CTDISPAT1') ->> 'token' = token FROM link), 'asking again gives the same link');
SELECT pg_temp.assert_true((SELECT public.order_tracking_link('ZS-CTDELIVE1') ->> 'until' IS NOT NULL), 'a delivered order''s link has an end');
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000e1e3');
SELECT pg_temp.expect_rejection($q$SELECT public.order_tracking_link('ZS-CTDISPAT1')$q$);
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
SELECT pg_temp.assert_true((SELECT t ->> 'available' = 'true' AND t ->> 'ref' = 'ZS-CTDISPAT1' AND t -> 'parcels' -> 0 ->> 'store' = 'Contact store'
  AND t -> 'parcels' -> 0 -> 'updates' -> 0 ->> 'status' = 'in_transit' FROM link, public.track_parcel(link.token) t), 'anyone with the link sees progress');
SELECT pg_temp.assert_true((SELECT t::text !~ 'Chileshe|0000201|Kabulonga|PRIVATE-COURIER-REF|ct\.test|1000000001' FROM link, public.track_parcel(link.token) t), 'and nothing personal');
SELECT pg_temp.assert_true((SELECT public.track_parcel('0123456789abcdef0123456789abcdef') ->> 'available' = 'false'), 'an unknown link');
SELECT pg_temp.assert_true((SELECT public.track_parcel('not a token') ->> 'available' = 'false'), 'a malformed link');
SELECT pg_temp.expect_rejection($q$SELECT public.order_tracking_link('ZS-CTDISPAT1')$q$);
RESET ROLE;
-- The buyer stops sharing
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000e1e1');
SELECT public.order_tracking_link('ZS-CTDISPAT1', false);
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT public.track_parcel(token) ->> 'available' = 'false' FROM link), 'a stopped link shows nothing');
-- Links close 2 days after delivery and the daily job clears them
UPDATE orders SET track_token = replace(gen_random_uuid()::text, '-', '') WHERE ref = 'ZS-CTOLDDEL1';
SELECT pg_temp.assert_true((SELECT public.track_parcel(track_token) ->> 'available' = 'false' FROM orders WHERE ref = 'ZS-CTOLDDEL1'), 'an old link shows nothing');
SELECT app.purge_expired();
SELECT pg_temp.assert_true((SELECT track_token IS NULL FROM orders WHERE ref = 'ZS-CTOLDDEL1'), 'and is cleared');
ROLLBACK;
