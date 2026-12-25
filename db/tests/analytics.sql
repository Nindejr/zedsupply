-- Run after db/tests/supabase_stub.sql and all migrations on an isolated test database.
-- Leaves no fixtures. Covers 045 to 047: analytics access by role and the owner's changes to it,
-- targets, saved views, input checks, and figures worked out from known orders.
BEGIN;
CREATE FUNCTION pg_temp.expect_rejection(statement text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE rejected boolean := false;
BEGIN
  BEGIN EXECUTE statement;
  EXCEPTION WHEN check_violation OR not_null_violation OR foreign_key_violation OR unique_violation OR raise_exception
    OR insufficient_privilege OR invalid_text_representation OR datatype_mismatch OR invalid_datetime_format THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Expected rejection: %', statement; END IF;
END $$;
CREATE FUNCTION pg_temp.assert_true(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed: %', label; END IF; END $$;
CREATE FUNCTION pg_temp.signed_in(uid uuid, aal text DEFAULT 'aal2') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', aal)::text, true);
  PERFORM set_config('role', 'authenticated', true);
END $$;
CREATE FUNCTION pg_temp.admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM set_config('role', 'none', true); PERFORM set_config('request.jwt.claims', '', true); END $$;
CREATE FUNCTION pg_temp.today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Africa/Lusaka')::date $$;
CREATE FUNCTION pg_temp.area(a text, days int DEFAULT 30, filters jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.staff_analytics(a, pg_temp.today() - (days - 1), pg_temp.today(), filters)
$$;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-0000000a0001', 'owner@an.test', now()),
  ('00000000-0000-0000-0000-0000000a0002', 'finance@an.test', now()),
  ('00000000-0000-0000-0000-0000000a0003', 'support@an.test', now()),
  ('00000000-0000-0000-0000-0000000a0004', 'catalogue@an.test', now()),
  ('00000000-0000-0000-0000-0000000a0005', 'operations@an.test', now()),
  ('00000000-0000-0000-0000-0000000a0006', 'buyer@an.test', now());
UPDATE users SET is_staff = true WHERE email LIKE '%@an.test' AND email <> 'buyer@an.test';
INSERT INTO staff_roles (user_id, role) SELECT id, split_part(email, '@', 1) FROM users WHERE is_staff AND email LIKE '%@an.test';

-- Two buyers' orders in the last 30 days, one earlier order and one cancelled order
INSERT INTO sellers (id, name) VALUES ('an-store', 'Analytics store');
INSERT INTO departments (id, name) VALUES ('andept', 'Analytics test');
INSERT INTO products (id, title, department_id, seller_id, price_zmw, status, stock_qty) VALUES
  ('ANA', 'Lantern', 'andept', 'an-store', 200, 'active', 3), ('ANB', 'Kettle', 'andept', 'an-store', 500, 'active', 40);
INSERT INTO orders (ref, user_id, status, created_at, subtotal_zmw, discount_zmw, delivery_zmw, total_zmw, paid_zmw, payment_method, fulfilment, buyer_town, recipient_phone, contact_name)
SELECT v.ref, CASE WHEN v.account THEN (SELECT id FROM users WHERE email = 'buyer@an.test') END, v.st, now() - v.ago, v.total, 0, v.delivery, v.total, v.paid, 'mobile_money', 'delivery', 'Lusaka', v.phone, 'Buyer'
FROM (VALUES ('ZS-ANA001', true, 'delivered', interval '2 days', 400::numeric, 50::numeric, 450::numeric, '+260970000001'),
             ('ZS-ANA002', true, 'confirmed', interval '1 day', 500, 0, 0, '+260970000001'),
             ('ZS-ANA003', false, 'placed', interval '3 days', 200, 45, 0, '+260970000002'),
             ('ZS-ANA004', false, 'cancelled', interval '4 days', 900, 0, 0, '+260970000003'),
             ('ZS-ANA005', true, 'delivered', interval '45 days', 1000, 0, 1000, '+260970000001')) v(ref, account, st, ago, total, delivery, paid, phone);
INSERT INTO order_items (order_id, product_id, quantity, unit_price_zmw) SELECT o.id, v.p, v.q, v.price FROM orders o JOIN (VALUES
  ('ZS-ANA001', 'ANA', 2, 200::numeric), ('ZS-ANA002', 'ANB', 1, 500), ('ZS-ANA003', 'ANA', 1, 200), ('ZS-ANA004', 'ANB', 1, 900), ('ZS-ANA005', 'ANB', 2, 500)) v(ref, p, q, price) ON v.ref = o.ref;

-- ---------- Access ----------
-- Not staff, or without the authenticator step: nothing
SELECT pg_temp.signed_in('00000000-0000-0000-0000-0000000a0006');
SELECT pg_temp.expect_rejection($q$SELECT public.staff_analytics_access()$q$);
SELECT pg_temp.expect_rejection($q$SELECT pg_temp.area('overview')$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-0000000a0002', 'aal1');
SELECT pg_temp.expect_rejection($q$SELECT pg_temp.area('overview')$q$);
-- Finance: its starting areas, not orders or security, and no say over access
SELECT pg_temp.signed_in('00000000-0000-0000-0000-0000000a0002');
SELECT pg_temp.assert_true((SELECT r -> 'areas' = '["overview","sales","finance","products","customers","marketing","geography","traffic"]' AND NOT (r ->> 'owner')::boolean AND r -> 'matrix' = 'null'
  FROM public.staff_analytics_access() r), 'finance sees its areas only');
SELECT pg_temp.expect_rejection($q$SELECT pg_temp.area('orders')$q$);
SELECT pg_temp.expect_rejection($q$SELECT pg_temp.area('security')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_set_analytics_access('orders', ARRAY['finance'])$q$);
-- Support: support only (and no overview)
SELECT pg_temp.signed_in('00000000-0000-0000-0000-0000000a0003');
SELECT pg_temp.assert_true((SELECT r -> 'areas' = '["support"]' FROM public.staff_analytics_access() r), 'support sees support');
SELECT pg_temp.expect_rejection($q$SELECT pg_temp.area('overview')$q$);
-- The owner sees every area and changes who sees them; the change is logged
SELECT pg_temp.signed_in('00000000-0000-0000-0000-0000000a0001');
SELECT pg_temp.assert_true((SELECT jsonb_array_length(r -> 'areas') = 13 AND (r ->> 'owner')::boolean AND jsonb_array_length(r -> 'matrix') = 13 FROM public.staff_analytics_access() r), 'owner sees all');
SELECT public.staff_set_analytics_access('orders', ARRAY['finance', 'operations', 'finance']);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_set_analytics_access('orders', ARRAY['owner'])$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_set_analytics_access('nowhere', ARRAY['finance'])$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-0000000a0002');
SELECT pg_temp.assert_true((pg_temp.area('orders') ->> 'area') = 'orders', 'finance now opens orders');
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT roles = ARRAY['finance', 'operations'] FROM analytics_access WHERE area = 'orders'), 'roles saved once each, in order');
SELECT pg_temp.assert_true((SELECT count(*) = 1 FROM staff_actions WHERE action = 'set_analytics_access' AND target = 'orders'), 'the change is logged');
-- Nobody reads the tables directly
SELECT pg_temp.signed_in('00000000-0000-0000-0000-0000000a0001');
SELECT pg_temp.expect_rejection($q$SELECT * FROM analytics_access$q$);
SELECT pg_temp.expect_rejection($q$SELECT * FROM analytics_targets$q$);
SELECT pg_temp.expect_rejection($q$SELECT * FROM analytics_views$q$);

-- ---------- Every area answers for the owner, over a day, a month and five years ----------
SELECT pg_temp.assert_true((SELECT bool_and((pg_temp.area(a, d) ->> 'area') = a) FROM unnest(ARRAY['overview','sales','finance','products','orders','customers','support','marketing','geography','traffic','system','security','data_quality']) a, unnest(ARRAY[1, 30, 400, 1830]) d), 'every area, every span');
SELECT pg_temp.assert_true((pg_temp.area('sales', 30) ->> 'unit') = 'day' AND (pg_temp.area('sales', 200) ->> 'unit') = 'week' AND (pg_temp.area('sales', 900) ->> 'unit') = 'month', 'buckets by span');
SELECT pg_temp.assert_true(jsonb_array_length(pg_temp.area('sales', 30) -> 'series') = 30, 'one bucket a day');

-- ---------- Figures ----------
-- Last 30 days: orders 1-3 count (K450 + K500 + K245), order 4 is cancelled, order 5 is earlier
SELECT pg_temp.assert_true((SELECT (r #>> '{kpis,sales,cur}')::numeric = 1195 AND (r #>> '{kpis,orders,cur}')::int = 3 AND (r #>> '{kpis,aov,cur}')::numeric = 398.33
  AND (r #>> '{kpis,items,cur}')::int = 4 AND (r #>> '{kpis,cancel_rate,cur}')::numeric = 25.0 FROM pg_temp.area('overview') r), 'sales, orders, average, items, cancellations');
-- The account buyer ordered before (order 5), so only the guest is new; one returning buyer
SELECT pg_temp.assert_true((SELECT (r #>> '{kpis,buyers,cur}')::int = 2 AND (r #>> '{kpis,new_buyers,cur}')::int = 1 AND (r #>> '{kpis,returning_buyers,cur}')::int = 1
  FROM pg_temp.area('overview') r), 'new and returning buyers');
SELECT pg_temp.assert_true((SELECT (r #>> '{kpis,sales,pre}')::numeric = 1000 FROM pg_temp.area('overview', 30) r), 'previous 30 days');
SELECT pg_temp.assert_true((SELECT (r #>> '{snapshot,low_stock}')::int = 1 FROM pg_temp.area('overview') r), 'the lantern is low');
SELECT pg_temp.assert_true((SELECT (r #>> '{order_values,median}')::numeric = 450 AND (r #>> '{order_values,n}')::int = 3 AND (r #>> '{order_values,min}')::numeric = 245
  FROM pg_temp.area('sales') r), 'order value statistics');
SELECT pg_temp.assert_true((SELECT (r #>> '{waterfall,items}')::numeric = 1100 AND (r #>> '{waterfall,delivery}')::numeric = 95 FROM pg_temp.area('sales') r), 'waterfall parts');
SELECT pg_temp.assert_true((SELECT (r -> 'products' -> 0 ->> 'id') = 'ANA' AND (r -> 'products' -> 0 ->> 'sales')::numeric = 600 AND (r -> 'products' -> 0 ->> 'units')::int = 3 FROM pg_temp.area('sales') r), 'best seller');
SELECT pg_temp.assert_true((SELECT (r #>> '{outstanding,orders}')::int = 2 AND (r #>> '{outstanding,amount}')::numeric = 745 FROM pg_temp.area('finance') r), 'outstanding');
SELECT pg_temp.assert_true((SELECT (r #>> '{funnel,placed}')::int = 4 AND (r #>> '{funnel,confirmed}')::int = 2 AND (r #>> '{funnel,delivered}')::int = 1 FROM pg_temp.area('orders') r), 'order funnel');
SELECT pg_temp.assert_true((SELECT (r #>> '{buyers,repeat_rate}')::numeric = 50.0 FROM pg_temp.area('customers') r), 'repeat buyers');
-- Filters narrow the orders; an unknown one is refused
SELECT pg_temp.assert_true((SELECT (r #>> '{kpis,orders,cur}')::int = 0 FROM pg_temp.area('overview', 30, '{"payment_method":"cod"}') r), 'payment filter');
SELECT pg_temp.assert_true((SELECT (r #>> '{kpis,orders,cur}')::int = 3 FROM pg_temp.area('overview', 30, '{"department":"andept","tz":"Africa/Johannesburg"}') r), 'department filter and time zone');
SELECT pg_temp.expect_rejection($q$SELECT pg_temp.area('overview', 30, '{"owner":"x"}')$q$);
SELECT pg_temp.expect_rejection($q$SELECT pg_temp.area('overview', 30, '{"province":"x'' OR 1=1"}')$q$);
SELECT pg_temp.expect_rejection($q$SELECT pg_temp.area('overview', 30, '{"tz":"Mars/Base"}')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_analytics('overview', pg_temp.today(), pg_temp.today() - 1)$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_analytics('overview', pg_temp.today(), pg_temp.today() + 1)$q$);
SELECT pg_temp.expect_rejection($q$SELECT pg_temp.area('overview', 1831)$q$);
SELECT pg_temp.expect_rejection($q$SELECT pg_temp.area('nowhere')$q$);
-- Sources the database doesn't hold are named, not invented
SELECT pg_temp.assert_true((SELECT r ->> 'connected' = 'false' AND r ->> 'source' = 'web_analytics' FROM pg_temp.area('traffic') r), 'traffic needs a source');

-- ---------- Targets: finance sets them; they're shared out by day ----------
SELECT pg_temp.signed_in('00000000-0000-0000-0000-0000000a0004');
SELECT pg_temp.expect_rejection($q$SELECT public.staff_set_analytics_target('sales', date_trunc('month', now())::date, 31000)$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-0000000a0002');
SELECT public.staff_set_analytics_target('sales', date '2026-03-10', 31000);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_set_analytics_target('profit', date '2026-03-01', 10)$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_set_analytics_target('sales', date '2026-03-01', -5)$q$);
SELECT pg_temp.assert_true((SELECT (t -> 0 ->> 'month') = '2026-03-01' AND (t -> 0 ->> 'target')::numeric = 31000 FROM public.staff_analytics_targets() t), 'target saved for the month');
SELECT pg_temp.assert_true((SELECT (public.staff_analytics('overview', date '2026-03-01', date '2026-03-10') #>> '{targets,sales}')::numeric = 10000), 'ten days of a 31-day target');
SELECT public.staff_set_analytics_target('sales', date '2026-03-01', NULL);
SELECT pg_temp.assert_true((SELECT jsonb_array_length(public.staff_analytics_targets()) = 0), 'target removed');

-- ---------- Saved views: each person's own ----------
SELECT pg_temp.assert_true(public.staff_save_analytics_view(' Month ', '{"period":"30d"}') > 0, 'view saved');
SELECT public.staff_save_analytics_view('Month', '{"period":"90d"}');
SELECT pg_temp.assert_true((SELECT jsonb_array_length(v) = 1 AND v -> 0 #>> '{config,period}' = '90d' FROM public.staff_analytics_views() v), 'same name replaces');
SELECT pg_temp.expect_rejection($q$SELECT public.staff_save_analytics_view('', '{}')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_save_analytics_view('List', '[]')$q$);
SELECT pg_temp.admin();
CREATE TEMP TABLE saved_view AS SELECT id FROM analytics_views;
GRANT SELECT ON saved_view TO authenticated;
SELECT pg_temp.signed_in('00000000-0000-0000-0000-0000000a0003');
SELECT pg_temp.assert_true(jsonb_array_length(public.staff_analytics_views()) = 0, 'not another person''s views');
SELECT public.staff_delete_analytics_view((SELECT id FROM saved_view));
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT count(*) = 1 FROM analytics_views), 'others can''t delete it');
SELECT pg_temp.signed_in('00000000-0000-0000-0000-0000000a0002');
SELECT public.staff_delete_analytics_view((SELECT (v -> 0 ->> 'id')::bigint FROM public.staff_analytics_views() v));
SELECT pg_temp.assert_true(jsonb_array_length(public.staff_analytics_views()) = 0, 'deleted by its owner');

-- ---------- Not for visitors ----------
SELECT pg_temp.admin();
SET LOCAL ROLE anon;
SELECT pg_temp.expect_rejection($q$SELECT public.staff_analytics('overview', current_date, current_date)$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_analytics_access()$q$);

-- ---------- Refunds follow the order filters (046) ----------
-- A K50 refund on a mobile-money order: it counts with no filter and with that payment method,
-- and not when the filter excludes the order (net sales used to go negative here)
SELECT pg_temp.admin();
INSERT INTO payments (order_id, provider, provider_ref, method, amount_zmw, status)
SELECT id, 'test', 'AN-PAY-1', 'mtn', 450, 'paid' FROM orders WHERE ref = 'ZS-ANA001';
INSERT INTO refund_events (payment_id, provider_ref, amount_zmw) SELECT id, 'AN-REF-1', 50 FROM payments WHERE provider_ref = 'AN-PAY-1';
SELECT pg_temp.signed_in('00000000-0000-0000-0000-0000000a0001');
SELECT pg_temp.assert_true((pg_temp.area('overview') #>> '{kpis,refunds,cur}')::numeric = 50, 'refund counted with no filter');
SELECT pg_temp.assert_true((pg_temp.area('overview') #>> '{kpis,net_sales,cur}')::numeric = 1145, 'net sales less the refund');
SELECT pg_temp.assert_true((pg_temp.area('overview', 30, '{"payment_method":"mobile_money"}') #>> '{kpis,refunds,cur}')::numeric = 50, 'refund counted when its order matches');
SELECT pg_temp.assert_true((pg_temp.area('overview', 30, '{"payment_method":"cod"}') #>> '{kpis,refunds,cur}')::numeric = 0, 'refund left out when its order does not match');
SELECT pg_temp.assert_true((pg_temp.area('overview', 30, '{"payment_method":"cod"}') #>> '{kpis,net_sales,cur}')::numeric = 0, 'net sales never take other orders'' refunds');
SELECT pg_temp.assert_true((pg_temp.area('overview', 30, '{"province":"copperbelt","tz":"UTC"}') #>> '{kpis,refunds,cur}')::numeric = 0, 'province filter, with a time zone');
SELECT pg_temp.assert_true((pg_temp.area('sales', 30, '{"payment_method":"cod"}') #>> '{waterfall,refunds}')::numeric = 0, 'sales build-up follows the filter');
SELECT pg_temp.assert_true((pg_temp.area('sales') #>> '{waterfall,refunds}')::numeric = 50, 'sales build-up with no filter');
SELECT pg_temp.assert_true((pg_temp.area('finance', 30, '{"payment_method":"cod"}') #>> '{refunds,amount}')::numeric = 0, 'financial refunds follow the filter');
SELECT pg_temp.assert_true((pg_temp.area('finance', 30, '{"payment_method":"mobile_money"}') #>> '{refunds,amount}')::numeric = 50, 'financial refunds when the order matches');
SELECT pg_temp.assert_true((SELECT sum((x ->> 'refunded')::numeric) FROM jsonb_array_elements(pg_temp.area('finance') -> 'series') x) = 50, 'financial series includes the refund');

-- A collection and attempt this month on a 45-day-old order (047).
SELECT pg_temp.admin();
INSERT INTO payments (order_id, provider, provider_ref, method, amount_zmw, status)
SELECT id, 'test', 'AN-PAY-2', 'mtn', 1000, 'paid' FROM orders WHERE ref = 'ZS-ANA005';
INSERT INTO payment_attempts (order_id, attempt_key, provider_reference, amount_zmw, phone)
SELECT id, 'PAY-ANA00501', 'AN-ATTEMPT-1', 1000, recipient_phone FROM orders WHERE ref = 'ZS-ANA005';
SELECT pg_temp.signed_in('00000000-0000-0000-0000-0000000a0001');
DO $$
DECLARE
  excluded jsonb := pg_temp.area('finance', 30, '{"payment_method":"cod"}');
  included jsonb := pg_temp.area('finance', 30, '{"payment_method":"mobile_money","fulfilment":"delivery"}');
BEGIN
  PERFORM pg_temp.assert_true(excluded->'payments' = '[]' AND excluded->'methods' = '[]'
    AND excluded->'attempts' = '[]', 'excluded orders do not contribute payment activity');
  PERFORM pg_temp.assert_true((SELECT sum((x->>'collected')::numeric) FROM jsonb_array_elements(excluded->'series') x) = 0, 'excluded collections');
  PERFORM pg_temp.assert_true((included #>> '{attempts,0,amount}')::numeric = 1000, 'attempt on an older matching order');
  PERFORM pg_temp.assert_true((included #>> '{methods,0,amount}')::numeric = 1450, 'method includes both collections');
  PERFORM pg_temp.assert_true((SELECT sum((x->>'collected')::numeric) FROM jsonb_array_elements(included->'series') x) = 1450, 'collection dates determine the series');
  PERFORM pg_temp.assert_true(included->'payments' = pg_temp.area('finance')->'payments', 'matching all orders preserves totals');
END $$;

ROLLBACK;
