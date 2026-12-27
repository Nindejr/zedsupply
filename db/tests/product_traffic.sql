-- Product views and baskets (migration 050): counting once per visitor per day, what isn't
-- counted, no addresses kept, and who can read a store's figures. Isolated test database; rolled back.
BEGIN;
CREATE FUNCTION pg_temp.assert_true(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed: %', label; END IF; END $$;
CREATE FUNCTION pg_temp.reject(statement text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE rejected boolean := false;
BEGIN BEGIN EXECUTE statement; EXCEPTION WHEN OTHERS THEN rejected := true; END;
IF NOT rejected THEN RAISE EXCEPTION 'Expected rejection: %', statement; END IF; END $$;
-- A visitor: signed in (suffix) or not (NULL), arriving from a network address
CREATE FUNCTION pg_temp.visitor(suffix text, addr text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.headers', json_build_object('x-forwarded-for', addr || ', 10.0.0.1')::text, true);
  IF suffix IS NULL THEN
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true); PERFORM set_config('role', 'anon', true);
  ELSE
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', '44444444-4444-4444-4444-4444444444' || suffix, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
  END IF;
END $$;
CREATE FUNCTION pg_temp.admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM set_config('role', 'none', true); PERFORM set_config('request.jwt.claims', '', true); PERFORM set_config('request.headers', '', true); END $$;
CREATE FUNCTION pg_temp.uid(mail text) RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT id FROM public.users WHERE email = mail $$;
CREATE FUNCTION pg_temp.stat(pid text) RETURNS record LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT views, baskets FROM public.product_daily_stats WHERE product_id = pid AND day = (now() AT TIME ZONE 'Africa/Lusaka')::date $$;
CREATE TEMP TABLE got(k text PRIMARY KEY, v jsonb);
DO $$ BEGIN EXECUTE format('GRANT USAGE ON SCHEMA %s TO authenticated, anon', pg_my_temp_schema()::regnamespace); END $$;
GRANT SELECT, INSERT ON got TO authenticated;

INSERT INTO auth.users(id, email, email_confirmed_at, raw_user_meta_data) VALUES
 ('44444444-4444-4444-4444-4444444444f1', 'pt-owner@test.example', now(), '{"name":"Owner"}'),
 ('44444444-4444-4444-4444-4444444444f2', 'pt-listings@test.example', now(), '{"name":"Listings"}'),
 ('44444444-4444-4444-4444-4444444444f3', 'pt-buyer@test.example', now(), '{"name":"Buyer"}'),
 ('44444444-4444-4444-4444-4444444444f4', 'pt-staff@test.example', now(), '{"name":"Staff"}'),
 ('44444444-4444-4444-4444-4444444444f5', 'pt-rival@test.example', now(), '{"name":"Rival"}');
UPDATE users SET is_staff = true WHERE email = 'pt-staff@test.example';
INSERT INTO staff_roles (user_id, role) SELECT id, 'owner' FROM users WHERE is_staff ON CONFLICT DO NOTHING;
UPDATE shop_settings SET staff_mfa_required = false, vat_registered = false;
INSERT INTO departments(id, name) VALUES ('pt', 'Traffic tests') ON CONFLICT DO NOTHING;
INSERT INTO sellers(id, name) VALUES ('pt-store', 'Traffic store'), ('pt-rival', 'Rival store');
INSERT INTO seller_members(seller_id, user_id, role) VALUES
 ('pt-store', pg_temp.uid('pt-owner@test.example'), 'owner'), ('pt-store', pg_temp.uid('pt-listings@test.example'), 'listings'),
 ('pt-rival', pg_temp.uid('pt-rival@test.example'), 'owner');
INSERT INTO products(id, title, department_id, seller_id, price_zmw, stock_qty, status) VALUES
 ('PT1', 'Traffic lamp', 'pt', 'pt-store', 100, 20, 'active'),
 ('PT2', 'Traffic fan', 'pt', 'pt-store', 50, 20, 'active'),
 ('PT3', 'Paused rug', 'pt', 'pt-store', 50, 20, 'paused'),
 ('PR1', 'Rival lamp', 'pt', 'pt-rival', 90, 20, 'active');

-- Three visitors view PT1; one of them three times and once more after signing in from the same address
SELECT pg_temp.visitor(NULL, '198.51.100.1'); SELECT public.count_product_event('PT1', 'view');
SELECT public.count_product_event('PT1', 'view'); SELECT public.count_product_event('PT1', 'view');
SELECT pg_temp.visitor('f3', '198.51.100.1'); SELECT public.count_product_event('PT1', 'view');
SELECT pg_temp.visitor(NULL, '198.51.100.2'); SELECT public.count_product_event('PT1', 'view'); SELECT public.count_product_event('PT1', 'basket');
SELECT public.count_product_event('PT1', 'basket');
SELECT pg_temp.visitor(NULL, '198.51.100.3'); SELECT public.count_product_event('PT1', 'view'); SELECT public.count_product_event('PT2', 'view');
-- Not counted: the store's own team, staff, a paused listing, an unknown listing or kind
SELECT pg_temp.visitor('f1', '198.51.100.9'); SELECT public.count_product_event('PT1', 'view');
SELECT pg_temp.visitor('f2', '198.51.100.8'); SELECT public.count_product_event('PT1', 'view');
SELECT pg_temp.visitor('f4', '198.51.100.7'); SELECT public.count_product_event('PT1', 'view');
SELECT pg_temp.visitor(NULL, '198.51.100.6'); SELECT public.count_product_event('PT3', 'view');
SELECT public.count_product_event('NOPE', 'view'); SELECT public.count_product_event('PT1', 'purchase'); SELECT public.count_product_event(NULL, 'view');
-- The rival store's owner viewing PT1 is an ordinary visitor
SELECT pg_temp.visitor('f5', '198.51.100.5'); SELECT public.count_product_event('PT1', 'view');
-- Visitors can't read or change the counts directly
SELECT pg_temp.visitor(NULL, '198.51.100.4');
SELECT pg_temp.reject($q$SELECT * FROM public.product_daily_stats$q$);
SELECT pg_temp.reject($q$UPDATE public.product_daily_stats SET views = 9999$q$);
SELECT pg_temp.reject($q$SELECT * FROM public.traffic_marks$q$);
SELECT pg_temp.reject($q$SELECT * FROM public.traffic_salts$q$);
SELECT pg_temp.admin();

SELECT pg_temp.assert_true((SELECT views = 4 AND baskets = 1 FROM pg_temp.stat('PT1') AS (views int, baskets int)), 'PT1: 4 visitors viewed, 1 added to basket');
SELECT pg_temp.assert_true((SELECT views = 1 AND baskets = 0 FROM pg_temp.stat('PT2') AS (views int, baskets int)), 'PT2: one view');
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM product_daily_stats WHERE product_id IN ('PT3', 'NOPE')), 'paused and unknown listings aren''t counted');
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM traffic_marks WHERE position(convert_to('198.51.100', 'UTF8') IN mark) > 0)
  AND (SELECT bool_and(octet_length(mark) = 32) FROM traffic_marks), 'only 32-byte hashes are kept, never an address');
SELECT pg_temp.assert_true((SELECT count(*) = 1 FROM traffic_salts), 'one secret for today');
-- Old secrets and hashes go when a new day's secret is made
INSERT INTO traffic_salts VALUES ((now() AT TIME ZONE 'Africa/Lusaka')::date - 5, 'old');
INSERT INTO traffic_marks VALUES ((now() AT TIME ZONE 'Africa/Lusaka')::date - 5, '\x00');
DELETE FROM traffic_salts WHERE day = (now() AT TIME ZONE 'Africa/Lusaka')::date;
SELECT pg_temp.visitor(NULL, '198.51.100.20'); SELECT public.count_product_event('PT2', 'view');
SELECT pg_temp.admin();
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM traffic_salts WHERE day < (now() AT TIME ZONE 'Africa/Lusaka')::date - 1)
  AND NOT EXISTS (SELECT 1 FROM traffic_marks WHERE day < (now() AT TIME ZONE 'Africa/Lusaka')::date - 1), 'secrets and hashes older than yesterday are deleted');
SELECT pg_temp.assert_true((SELECT views = 2 FROM pg_temp.stat('PT2') AS (views int, baskets int)), 'counting carries on with the new secret');

-- Earlier days, and an order, for the store's figures
INSERT INTO product_daily_stats VALUES ('PT1', (now() AT TIME ZONE 'Africa/Lusaka')::date - 3, 10, 2),
  ('PT1', (now() AT TIME ZONE 'Africa/Lusaka')::date - 10, 8, 1), ('PR1', (now() AT TIME ZONE 'Africa/Lusaka')::date - 1, 50, 5);
SELECT app.place_order(jsonb_build_object('ref', 'ZS-PTA00001', 'user_id', pg_temp.uid('pt-buyer@test.example'), 'fulfilment', 'collection', 'expected_total_zmw', 100, 'items', '[{"product_id":"PT1","quantity":1}]'::jsonb));
UPDATE orders SET created_at = now() - interval '2 days' WHERE ref = 'ZS-PTA00001';

-- The store owner, last 7 days: 14 views, 3 baskets, 1 order; the 7 days before: 8 views
SELECT pg_temp.visitor('f1', '198.51.100.9');
INSERT INTO got VALUES ('owner', public.seller_traffic('pt-store', (now() AT TIME ZONE 'Africa/Lusaka')::date - 6, (now() AT TIME ZONE 'Africa/Lusaka')::date));
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT (v #>> '{kpis,cur,views}')::int = 16 AND (v #>> '{kpis,cur,baskets}')::int = 3 AND (v #>> '{kpis,cur,orders}')::int = 1 FROM got WHERE k = 'owner'), 'views, baskets and orders this period');
SELECT pg_temp.assert_true((SELECT (v #>> '{kpis,pre,views}')::int = 8 AND (v #>> '{kpis,pre,orders}')::int = 0 FROM got WHERE k = 'owner'), 'the 7 days before');
SELECT pg_temp.assert_true((SELECT (v #>> '{kpis,cur,basket_rate}')::numeric = 18.8 AND (v #>> '{kpis,cur,order_rate}')::numeric = 6.3 FROM got WHERE k = 'owner'), 'basket and order rates');
SELECT pg_temp.assert_true((SELECT jsonb_array_length(v -> 'series') = 7 AND (SELECT sum((x ->> 'views')::int) FROM jsonb_array_elements(v -> 'series') x) = 16 FROM got WHERE k = 'owner'), 'the daily series adds up');
SELECT pg_temp.assert_true((SELECT v #>> '{products,0,product_id}' = 'PT1' AND (v #>> '{products,0,views}')::int = 14 AND (v #>> '{products,0,orders}')::int = 1
  AND (v #>> '{products,0,order_rate}')::numeric = 7.1 FROM got WHERE k = 'owner'), 'each product''s funnel, most viewed first');
SELECT pg_temp.assert_true((SELECT NOT (v::text LIKE '%PR1%') AND NOT (v::text LIKE '%Rival%') FROM got WHERE k = 'owner'), 'nothing from the other store');
SELECT pg_temp.assert_true((SELECT v ->> 'counting_since' IS NOT NULL FROM got WHERE k = 'owner'), 'says when counting began');

-- Refused: the listings role, a buyer, the other store's owner, visitors; dates are checked
SELECT pg_temp.visitor('f2', '198.51.100.8');
SELECT pg_temp.reject($q$SELECT public.seller_traffic('pt-store', current_date - 6, current_date - 1)$q$);
SELECT pg_temp.visitor('f3', '198.51.100.1');
SELECT pg_temp.reject($q$SELECT public.seller_traffic('pt-store', current_date - 6, current_date - 1)$q$);
SELECT pg_temp.visitor('f5', '198.51.100.5');
SELECT pg_temp.reject($q$SELECT public.seller_traffic('pt-store', current_date - 6, current_date - 1)$q$);
SELECT pg_temp.visitor('f4', '198.51.100.7');
SELECT pg_temp.assert_true(public.seller_traffic('pt-store', current_date - 6, current_date - 1) IS NOT NULL, 'staff can open a store''s traffic');
SELECT pg_temp.visitor('f1', '198.51.100.9');
SELECT pg_temp.reject($q$SELECT public.seller_traffic('pt-store', current_date, current_date - 1)$q$);
SELECT pg_temp.reject($q$SELECT public.seller_traffic('pt-store', current_date, current_date + 2)$q$);
SELECT pg_temp.reject($q$SELECT public.seller_traffic('pt-store', current_date - 800, current_date - 1)$q$);
SELECT pg_temp.admin();
SELECT pg_temp.assert_true(NOT has_function_privilege('anon', 'public.seller_traffic(text, date, date)', 'EXECUTE'), 'visitors can''t read traffic');
SELECT pg_temp.assert_true(has_function_privilege('anon', 'public.count_product_event(text, text)', 'EXECUTE'), 'visitors can be counted');
ROLLBACK;
