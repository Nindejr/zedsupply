-- Store insights (migration 049): the figures, the period comparison, and who can see them.
-- Isolated test database only; rolled back.
BEGIN;
CREATE FUNCTION pg_temp.assert_true(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed: %', label; END IF; END $$;
CREATE FUNCTION pg_temp.reject(statement text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE rejected boolean := false;
BEGIN BEGIN EXECUTE statement; EXCEPTION WHEN OTHERS THEN rejected := true; END;
IF NOT rejected THEN RAISE EXCEPTION 'Expected rejection: %', statement; END IF; END $$;
CREATE FUNCTION pg_temp.actor(suffix text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', '33333333-3333-3333-3333-3333333333' || suffix, 'role', 'authenticated')::text, true);
PERFORM set_config('role', 'authenticated', true); END $$;
CREATE FUNCTION pg_temp.admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM set_config('role', 'none', true); PERFORM set_config('request.jwt.claims', '', true); END $$;
CREATE FUNCTION pg_temp.uid(mail text) RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT id FROM public.users WHERE email = mail $$;
CREATE TEMP TABLE got(k text PRIMARY KEY, v jsonb);
DO $$ BEGIN EXECUTE format('GRANT USAGE ON SCHEMA %s TO authenticated, anon', pg_my_temp_schema()::regnamespace); END $$;
GRANT SELECT, INSERT, UPDATE ON got TO authenticated;

INSERT INTO auth.users(id, email, email_confirmed_at, raw_user_meta_data) VALUES
 ('33333333-3333-3333-3333-3333333333e1', 'si-owner@test.example', now(), '{"name":"Owner"}'),
 ('33333333-3333-3333-3333-3333333333e2', 'si-finance@test.example', now(), '{"name":"Finance"}'),
 ('33333333-3333-3333-3333-3333333333e3', 'si-manager@test.example', now(), '{"name":"Manager"}'),
 ('33333333-3333-3333-3333-3333333333e4', 'si-listings@test.example', now(), '{"name":"Listings"}'),
 ('33333333-3333-3333-3333-3333333333e5', 'si-dispatch@test.example', now(), '{"name":"Dispatch"}'),
 ('33333333-3333-3333-3333-3333333333e6', 'si-buyer1@test.example', now(), '{"name":"Buyer one"}'),
 ('33333333-3333-3333-3333-3333333333e7', 'si-buyer2@test.example', now(), '{"name":"Buyer two"}'),
 ('33333333-3333-3333-3333-3333333333e8', 'si-rival@test.example', now(), '{"name":"Rival owner"}'),
 ('33333333-3333-3333-3333-3333333333e9', 'si-staff@test.example', now(), '{"name":"Staff"}');
UPDATE users SET is_staff = true WHERE email = 'si-staff@test.example';
INSERT INTO staff_roles (user_id, role) SELECT id, 'owner' FROM users WHERE is_staff ON CONFLICT DO NOTHING;
UPDATE shop_settings SET staff_mfa_required = false, vat_registered = false;
INSERT INTO departments(id, name) VALUES ('si', 'Insights tests') ON CONFLICT DO NOTHING;
INSERT INTO sellers(id, name) VALUES ('si-store', 'Insights store'), ('si-rival', 'Rival store');
INSERT INTO seller_members(seller_id, user_id, role) VALUES
 ('si-store', pg_temp.uid('si-owner@test.example'), 'owner'), ('si-store', pg_temp.uid('si-finance@test.example'), 'finance'),
 ('si-store', pg_temp.uid('si-manager@test.example'), 'manager'), ('si-store', pg_temp.uid('si-listings@test.example'), 'listings'),
 ('si-store', pg_temp.uid('si-dispatch@test.example'), 'dispatch'), ('si-rival', pg_temp.uid('si-rival@test.example'), 'owner');
INSERT INTO products(id, title, department_id, seller_id, price_zmw, stock_qty, status, created_at) VALUES
 ('SI1', 'Insights kettle', 'si', 'si-store', 100, 20, 'active', now() - interval '200 days'),
 ('SI2', 'Insights mug', 'si', 'si-store', 50, 20, 'active', now() - interval '200 days'),
 ('SI3', 'Insights toaster', 'si', 'si-store', 300, 9, 'active', now() - interval '200 days'),
 ('SI4', 'Insights tray', 'si', 'si-store', 20, 2, 'active', now() - interval '200 days'),
 ('SO1', 'Rival kettle', 'si', 'si-rival', 999, 20, 'active', now() - interval '200 days');

-- A: buyer one, 2 kettles, paid, 3 days ago. B: buyer two, a mug and the rival's kettle, unpaid,
-- 2 days ago. C: a cancelled kettle, yesterday. D: a paid kettle 40 days ago (the previous period).
SELECT app.place_order(jsonb_build_object('ref', 'ZS-SIA00001', 'user_id', pg_temp.uid('si-buyer1@test.example'), 'fulfilment', 'collection', 'expected_total_zmw', 200, 'items', '[{"product_id":"SI1","quantity":2}]'::jsonb));
SELECT app.place_order(jsonb_build_object('ref', 'ZS-SIB00001', 'user_id', pg_temp.uid('si-buyer2@test.example'), 'fulfilment', 'collection', 'expected_total_zmw', 1049, 'items', '[{"product_id":"SI2","quantity":1},{"product_id":"SO1","quantity":1}]'::jsonb));
SELECT app.place_order(jsonb_build_object('ref', 'ZS-SIC00001', 'user_id', pg_temp.uid('si-buyer1@test.example'), 'fulfilment', 'collection', 'expected_total_zmw', 100, 'items', '[{"product_id":"SI1","quantity":1}]'::jsonb));
SELECT app.place_order(jsonb_build_object('ref', 'ZS-SID00001', 'user_id', pg_temp.uid('si-buyer2@test.example'), 'fulfilment', 'collection', 'expected_total_zmw', 100, 'items', '[{"product_id":"SI1","quantity":1}]'::jsonb));
UPDATE orders SET created_at = now() - interval '3 days', status = 'delivered', delivered_at = now() - interval '2 days', payment_status = 'paid', paid_zmw = 200 WHERE ref = 'ZS-SIA00001';
UPDATE orders SET created_at = now() - interval '2 days', payment_status = 'unpaid' WHERE ref = 'ZS-SIB00001';
UPDATE orders SET created_at = now() - interval '1 day', status = 'cancelled' WHERE ref = 'ZS-SIC00001';
UPDATE orders SET created_at = now() - interval '40 days', status = 'delivered', delivered_at = now() - interval '39 days', payment_status = 'paid', paid_zmw = 100 WHERE ref = 'ZS-SID00001';
-- One kettle from A came back and was refunded yesterday
INSERT INTO return_requests(order_item_id, quantity, kind, status, refund_zmw, refund_method, refunded_at, requested_at)
  SELECT oi.id, 1, 'faulty', 'refunded', 100, 'mobile', now() - interval '1 day', now() - interval '2 days'
    FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.ref = 'ZS-SIA00001';
INSERT INTO seller_payouts(seller_id, order_id, amount_zmw, commission_zmw, status, release_after)
  SELECT 'si-store', id, 180, 20, 'held', now() + interval '7 days' FROM orders WHERE ref = 'ZS-SIA00001';
UPDATE products SET stock_qty = 20 WHERE id IN ('SI1', 'SI2');
UPDATE products SET stock_qty = 2 WHERE id = 'SI4';

-- The store owner: the last 30 days
SELECT pg_temp.actor('e1');
INSERT INTO got VALUES ('owner', public.seller_insights('si-store', (now() AT TIME ZONE 'Africa/Lusaka')::date - 29, (now() AT TIME ZONE 'Africa/Lusaka')::date));
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT v #>> '{store,name}' = 'Insights store' FROM got WHERE k = 'owner'), 'names the store');
SELECT pg_temp.assert_true((SELECT (v #>> '{kpis,cur,sales}')::numeric = 250 FROM got WHERE k = 'owner'), 'sales are the store''s items on orders not cancelled');
SELECT pg_temp.assert_true((SELECT (v #>> '{kpis,cur,unpaid}')::numeric = 50 FROM got WHERE k = 'owner'), 'not paid is the unpaid order''s items');
SELECT pg_temp.assert_true((SELECT (v #>> '{kpis,cur,refunds}')::numeric = 100 FROM got WHERE k = 'owner'), 'refunds on the store''s returns');
SELECT pg_temp.assert_true((SELECT (v #>> '{kpis,cur,net_sales}')::numeric = 100 FROM got WHERE k = 'owner'), 'net sales = sales - not paid - refunds');
SELECT pg_temp.assert_true((SELECT (v #>> '{kpis,cur,orders}')::int = 2 AND (v #>> '{kpis,cur,placed}')::int = 3 AND (v #>> '{kpis,cur,cancelled}')::int = 1 FROM got WHERE k = 'owner'), 'orders, placed and cancelled');
SELECT pg_temp.assert_true((SELECT (v #>> '{kpis,cur,units}')::int = 3 AND (v #>> '{kpis,cur,buyers}')::int = 2 FROM got WHERE k = 'owner'), 'units and buyers');
SELECT pg_temp.assert_true((SELECT (v #>> '{kpis,cur,avg_order}')::numeric = 125 FROM got WHERE k = 'owner'), 'average order value');
SELECT pg_temp.assert_true((SELECT (v #>> '{kpis,cur,cancel_rate}')::numeric = 33.3 AND (v #>> '{kpis,cur,return_rate}')::numeric = 33.3 FROM got WHERE k = 'owner'), 'cancellation and return rates');
SELECT pg_temp.assert_true((SELECT (v #>> '{kpis,pre,sales}')::numeric = 100 AND (v #>> '{kpis,pre,orders}')::int = 1 AND (v #>> '{kpis,pre,refunds}')::numeric = 0 FROM got WHERE k = 'owner'), 'the previous 30 days');
SELECT pg_temp.assert_true((SELECT v ->> 'unit' = 'day' AND jsonb_array_length(v -> 'series') = 30 FROM got WHERE k = 'owner'), 'a point for each day');
SELECT pg_temp.assert_true((SELECT sum((x ->> 'sales')::numeric) = 250 AND sum((x ->> 'paid')::numeric) = 200 AND sum((x ->> 'orders')::int) = 2 FROM got, jsonb_array_elements(v -> 'series') x WHERE k = 'owner'), 'the series adds up to the totals');
SELECT pg_temp.assert_true((SELECT v #>> '{top,0,product_id}' = 'SI1' AND (v #>> '{top,0,sales}')::numeric = 200 AND jsonb_array_length(v -> 'top') = 2 FROM got WHERE k = 'owner'), 'best sellers, highest first');
SELECT pg_temp.assert_true((SELECT NOT (v::text LIKE '%SO1%') AND NOT (v::text LIKE '%Rival%') AND NOT (v::text LIKE '%999%') FROM got WHERE k = 'owner'), 'nothing from the other store on a shared order');
SELECT pg_temp.assert_true((SELECT EXISTS (SELECT 1 FROM jsonb_array_elements(v -> 'slow') x WHERE x ->> 'product_id' = 'SI3')
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v -> 'slow') x WHERE x ->> 'product_id' IN ('SI1', 'SI2')) FROM got WHERE k = 'owner'), 'unsold stock lists only items with no sales');
SELECT pg_temp.assert_true((SELECT jsonb_array_length(v -> 'low_stock') = 1 AND v #>> '{low_stock,0,product_id}' = 'SI4' FROM got WHERE k = 'owner'), 'low stock');
SELECT pg_temp.assert_true((SELECT (v #>> '{listings,active}')::int = 4 FROM got WHERE k = 'owner'), 'listing counts');
SELECT pg_temp.assert_true((SELECT (v #>> '{payouts,held}')::numeric = 180 AND (v #>> '{payouts,commission}')::numeric = 20 FROM got WHERE k = 'owner'), 'owners see payouts');
SELECT pg_temp.assert_true((SELECT v #>> '{performance,level}' IS NOT NULL FROM got WHERE k = 'owner'), 'includes the performance score');

-- A longer period groups by week
SELECT pg_temp.actor('e1');
INSERT INTO got VALUES ('year', public.seller_insights('si-store', (now() AT TIME ZONE 'Africa/Lusaka')::date - 179, (now() AT TIME ZONE 'Africa/Lusaka')::date));
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT v ->> 'unit' = 'week' AND (v #>> '{kpis,cur,sales}')::numeric = 350 FROM got WHERE k = 'year'), '180 days by week, including the earlier order');

-- Finance sees payouts; a manager sees sales but not payouts
SELECT pg_temp.actor('e2');
INSERT INTO got VALUES ('finance', public.seller_insights('si-store', current_date - 6, (now() AT TIME ZONE 'Africa/Lusaka')::date));
SELECT pg_temp.actor('e3');
INSERT INTO got VALUES ('manager', public.seller_insights('si-store', current_date - 6, (now() AT TIME ZONE 'Africa/Lusaka')::date));
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT v -> 'payouts' IS NOT NULL AND v -> 'payouts' <> 'null' FROM got WHERE k = 'finance'), 'finance sees payouts');
SELECT pg_temp.assert_true((SELECT (v -> 'payouts') = 'null'::jsonb AND (v #>> '{kpis,cur,sales}')::numeric = 250 FROM got WHERE k = 'manager'), 'a manager sees sales but not payouts');

-- Refused: listings and dispatch roles, a buyer, another store's owner, and visitors
SELECT pg_temp.actor('e4');
SELECT pg_temp.reject($q$SELECT public.seller_insights('si-store', current_date - 6, current_date - 1)$q$);
SELECT pg_temp.actor('e5');
SELECT pg_temp.reject($q$SELECT public.seller_insights('si-store', current_date - 6, current_date - 1)$q$);
SELECT pg_temp.actor('e6');
SELECT pg_temp.reject($q$SELECT public.seller_insights('si-store', current_date - 6, current_date - 1)$q$);
SELECT pg_temp.actor('e8');
SELECT pg_temp.reject($q$SELECT public.seller_insights('si-store', current_date - 6, current_date - 1)$q$);
SELECT pg_temp.assert_true(public.seller_insights('si-rival', current_date - 6, current_date - 1) IS NOT NULL, 'the rival sees their own store');
SELECT pg_temp.admin();
SELECT pg_temp.assert_true(NOT has_function_privilege('anon', 'public.seller_insights(text, date, date)', 'EXECUTE'), 'visitors can''t call it');

-- Staff can open any store; dates are checked
SELECT pg_temp.actor('e9');
SELECT pg_temp.assert_true(public.seller_insights('si-store', current_date - 6, current_date - 1) IS NOT NULL, 'staff see a store''s insights');
SELECT pg_temp.reject($q$SELECT public.seller_insights('no-such-store', current_date - 6, current_date - 1)$q$);
SELECT pg_temp.actor('e1');
SELECT pg_temp.reject($q$SELECT public.seller_insights('si-store', current_date, current_date - 1)$q$);
SELECT pg_temp.reject($q$SELECT public.seller_insights('si-store', current_date, current_date + 2)$q$);
SELECT pg_temp.reject($q$SELECT public.seller_insights('si-store', current_date - 800, current_date - 1)$q$);
SELECT pg_temp.reject($q$SELECT public.seller_insights('si-store', NULL, current_date)$q$);
SELECT pg_temp.admin();
ROLLBACK;
