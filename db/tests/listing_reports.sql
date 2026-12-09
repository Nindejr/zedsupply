-- Run after db/tests/supabase_stub.sql and all migrations on an isolated test database.
-- Leaves no fixtures. Covers 036: reporting a listing (signed in, one open report per listing,
-- 10 a day), catalogue staff deciding reports (and pausing the listing), and on-time delivery in
-- the seller's public record, shown only from 5 judged parcels.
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
  ('00000000-0000-0000-0000-00000000c1c1', 'reporter@lr.test', now()),
  ('00000000-0000-0000-0000-00000000c1c2', 'other@lr.test', now()),
  ('00000000-0000-0000-0000-00000000c1c3', 'catalogue@lr.test', now()),
  ('00000000-0000-0000-0000-00000000c1c4', 'support@lr.test', now());
UPDATE users SET is_staff = true WHERE email IN ('catalogue@lr.test', 'support@lr.test');
INSERT INTO staff_roles (user_id, role) SELECT id, split_part(email, '@', 1) FROM users WHERE email IN ('catalogue@lr.test', 'support@lr.test');
INSERT INTO sellers (id, name) VALUES ('lr-store', 'Report store');
INSERT INTO departments (id, name) VALUES ('lrdept', 'Report test');
INSERT INTO products (id, title, department_id, seller_id, price_zmw, status) VALUES
  ('LRA', 'Designer handbag', 'lrdept', 'lr-store', 150, 'active'), ('LRB', 'Lamp', 'lrdept', 'lr-store', 90, 'active');

-- ---------- Reporting ----------
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
SELECT pg_temp.expect_rejection($q$SELECT public.report_listing('LRA', 'counterfeit')$q$);
RESET ROLE;
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000c1c1');
SELECT pg_temp.expect_rejection($q$SELECT public.report_listing('LRA', 'spam')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.report_listing('LRA', 'other')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.report_listing('NOPE', 'counterfeit')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.report_listing('LRA', 'misleading', repeat('x', 501))$q$);
SELECT pg_temp.assert_true((SELECT r ->> 'already' = 'false' FROM public.report_listing('LRA', 'counterfeit', ' The logo is wrong ') r), 'reported');
SELECT pg_temp.assert_true((SELECT r ->> 'already' = 'true' FROM public.report_listing('LRA', 'misleading') r), 'one open report per listing');
SELECT pg_temp.expect_rejection($q$SELECT * FROM listing_reports$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000c1c2');
SELECT public.report_listing('LRA', 'unsafe');
SELECT public.report_listing('LRB', 'wrong_department');
-- Ten a day
SELECT pg_temp.admin();
INSERT INTO listing_reports (product_id, user_id, reason, status) SELECT 'LRB', (SELECT id FROM users WHERE email = 'other@lr.test'), 'other', 'dismissed' FROM generate_series(1, 8);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000c1c2');
SELECT pg_temp.expect_rejection($q$SELECT public.report_listing('LRA', 'misleading')$q$);
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT details = 'The logo is wrong' AND status = 'open' FROM listing_reports WHERE reason = 'counterfeit'), 'details trimmed');
CREATE TEMP TABLE rep AS SELECT id, reason FROM listing_reports WHERE status = 'open';
GRANT SELECT ON rep TO authenticated;

-- ---------- Staff ----------
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000c1c4');
SELECT pg_temp.expect_rejection($q$SELECT public.staff_listing_reports()$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_decide_listing_report((SELECT min(id) FROM rep), 'dismissed')$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000c1c3');
SELECT pg_temp.assert_true((SELECT jsonb_array_length(public.staff_listing_reports()) = 3), 'three open reports');
SELECT pg_temp.assert_true((SELECT (r ->> 'reports_on_listing')::int = 2 AND r ->> 'seller' = 'Report store' FROM jsonb_array_elements(public.staff_listing_reports()) r WHERE r ->> 'reason' = 'counterfeit'), 'counts reports per listing');
SELECT pg_temp.assert_true((SELECT (public.staff_dashboard() ->> 'listing_reports')::int = 3), 'dashboard count');
SELECT public.staff_decide_listing_report((SELECT id FROM rep WHERE reason = 'counterfeit'), 'actioned', 'Counterfeit; paused', true);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_decide_listing_report((SELECT id FROM rep WHERE reason = 'counterfeit'), 'dismissed')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_decide_listing_report((SELECT id FROM rep WHERE reason = 'unsafe'), 'maybe')$q$);
SELECT public.staff_decide_listing_report((SELECT id FROM rep WHERE reason = 'wrong_department'), 'dismissed');
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT status = 'paused' FROM products WHERE id = 'LRA'), 'listing paused');
SELECT pg_temp.assert_true((SELECT count(*) = 2 FROM staff_actions WHERE action = 'decide_listing_report') AND EXISTS (SELECT 1 FROM staff_actions WHERE action = 'moderate_listing' AND target = 'LRA'), 'logged');
-- A new report after the old one closed is allowed
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000c1c1');
SELECT pg_temp.assert_true((SELECT r ->> 'already' = 'false' FROM public.report_listing('LRA', 'counterfeit') r), 'report again after closing');

-- ---------- On-time delivery ----------
SELECT pg_temp.admin();
CREATE FUNCTION pg_temp.parcel(p_ref text, p_status text, p_days_ago int, p_delivered_offset interval) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_id bigint;
BEGIN
  INSERT INTO orders (ref, status, contact_name, recipient_phone, fulfilment, created_at) VALUES (p_ref, p_status, 'B', '+260970000501', 'delivery', now() - make_interval(days => p_days_ago))
  RETURNING id INTO v_id;
  INSERT INTO order_parcels (order_id, seller_id, zone, speed, fee_zmw, min_days, max_days, latest_date) VALUES (v_id, 'lr-store', 'town', 'standard', 45, 1, 2, (now() AT TIME ZONE 'Africa/Lusaka')::date - p_days_ago + 2);
  IF p_delivered_offset IS NOT NULL THEN
    UPDATE orders SET delivered_at = (((now() AT TIME ZONE 'Africa/Lusaka')::date - p_days_ago + 2)::timestamp AT TIME ZONE 'Africa/Lusaka') + p_delivered_offset WHERE id = v_id;
  END IF;
END $$;
-- Four judged parcels: not enough to show
SELECT pg_temp.parcel('ZS-ONTIME01', 'delivered', 20, interval '10 hours');   -- on time
SELECT pg_temp.parcel('ZS-ONTIME02', 'delivered', 20, interval '12 hours');   -- on time
SELECT pg_temp.parcel('ZS-ONTIME03', 'delivered', 20, interval '30 hours');   -- a day late
SELECT pg_temp.parcel('ZS-ONTIME04', 'dispatched', 20, NULL);                 -- not delivered, late
SELECT pg_temp.parcel('ZS-ONTIME05', 'placed', 20, NULL);                     -- not confirmed: not judged
SELECT pg_temp.parcel('ZS-ONTIME06', 'confirmed', 0, NULL);                   -- not due yet
SET LOCAL ROLE anon;
SELECT pg_temp.assert_true((SELECT (t ->> 'on_time_parcels')::int = 4 AND t -> 'on_time_pct' = 'null'::jsonb FROM public.seller_trust('lr-store') t), 'hidden below 5');
RESET ROLE;
SELECT pg_temp.parcel('ZS-ONTIME07', 'delivered', 10, interval '2 hours');    -- on time
SET LOCAL ROLE anon;
SELECT pg_temp.assert_true((SELECT (t ->> 'on_time_parcels')::int = 5 AND (t ->> 'on_time_pct')::int = 60 FROM public.seller_trust('lr-store') t), '3 of 5 on time');
SELECT pg_temp.assert_true((SELECT t ? 'rating' AND t ? 'orders_delivered' AND t ? 'member_since' FROM public.seller_trust('lr-store') t), 'the rest of the record is unchanged');
RESET ROLE;
ROLLBACK;
