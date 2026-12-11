-- Run after db/tests/supabase_stub.sql and all migrations on an isolated test database.
-- Leaves no fixtures. Covers 038: who wrote a review or question stays private, shop settings
-- are owner-only, the staff log and listing edits, downloading and deleting your data, the
-- guest order limit and the retention purge.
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
  ('00000000-0000-0000-0000-00000000d1d1', 'buyer@dp.test', now()),
  ('00000000-0000-0000-0000-00000000d1d2', 'busy@dp.test', now()),
  ('00000000-0000-0000-0000-00000000d1d3', 'owner@dp.test', now()),
  ('00000000-0000-0000-0000-00000000d1d4', 'support@dp.test', now());
UPDATE users SET is_staff = true WHERE email IN ('owner@dp.test', 'support@dp.test');
INSERT INTO staff_roles (user_id, role) SELECT id, split_part(email, '@', 1) FROM users WHERE email IN ('owner@dp.test', 'support@dp.test');
UPDATE users SET name = 'Mutale Buyer', phone = '+260970000101', business_name = 'Mutale Ltd' WHERE email = 'buyer@dp.test';
CREATE TEMP TABLE ids AS SELECT
  (SELECT id FROM users WHERE email = 'buyer@dp.test') AS buyer, (SELECT id FROM users WHERE email = 'busy@dp.test') AS busy,
  (SELECT id FROM users WHERE email = 'owner@dp.test') AS owner, (SELECT id FROM users WHERE email = 'support@dp.test') AS support;
GRANT SELECT ON ids TO authenticated;
INSERT INTO sellers (id, name) VALUES ('dp-store', 'Privacy store');
INSERT INTO departments (id, name) VALUES ('dpdept', 'Privacy test');
INSERT INTO products (id, title, department_id, seller_id, price_zmw, status) VALUES ('DPA', 'Kettle', 'dpdept', 'dp-store', 300, 'active');
INSERT INTO orders (user_id, status, ref, contact_name, recipient_phone) SELECT buyer, 'delivered', 'ZS-DPTEST01', 'Mutale Buyer', '+260970000101' FROM ids;
INSERT INTO orders (user_id, status, ref) SELECT busy, 'dispatched', 'ZS-DPTEST02' FROM ids;
INSERT INTO order_items (order_id, product_id, quantity, unit_price_zmw) SELECT id, 'DPA', 1, 300 FROM orders WHERE ref = 'ZS-DPTEST01';
INSERT INTO reviews (product_id, user_id, order_item_id, rating, review_title, review_body, status)
  SELECT 'DPA', buyer, (SELECT i.id FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.ref = 'ZS-DPTEST01'), 5, 'Quick', 'Boils fast', 'published' FROM ids;
INSERT INTO product_questions (product_id, user_id, question, status) SELECT 'DPA', buyer, 'Is the base cordless?', 'published' FROM ids;
INSERT INTO user_addresses (user_id, label, town, phone) SELECT buyer, 'Home', 'Lusaka', '+260970000101' FROM ids;
INSERT INTO staff_actions (staff_id, action, target) SELECT owner, 'test_owner', 'x' FROM ids;
INSERT INTO staff_actions (staff_id, action, target) SELECT support, 'test_support', 'y' FROM ids;

-- ---------- 1. Who wrote it stays private ----------
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
SELECT pg_temp.assert_true((SELECT count(*) = 1 FROM reviews WHERE product_id = 'DPA'), 'reviews still public');
SELECT pg_temp.expect_rejection($q$SELECT user_id FROM reviews$q$);
SELECT pg_temp.expect_rejection($q$SELECT order_item_id FROM reviews$q$);
SELECT pg_temp.expect_rejection($q$SELECT * FROM reviews$q$);
SELECT pg_temp.assert_true((SELECT count(*) = 1 FROM product_questions WHERE product_id = 'DPA'), 'questions still public');
SELECT pg_temp.expect_rejection($q$SELECT user_id FROM product_questions$q$);
SELECT pg_temp.expect_rejection($q$SELECT * FROM shop_settings$q$);
RESET ROLE;
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000d1d2');
SELECT pg_temp.expect_rejection($q$SELECT user_id FROM reviews$q$);
SELECT pg_temp.expect_rejection($q$SELECT commission_pct FROM shop_settings$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_shop_settings()$q$);

-- ---------- 2-4. Settings, staff log, listing edits ----------
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000d1d4');
SELECT pg_temp.expect_rejection($q$SELECT public.staff_shop_settings()$q$);
SELECT pg_temp.assert_true((SELECT count(*) = 1 FROM staff_actions WHERE action LIKE 'test_%'), 'staff see only their own log entries');
SELECT pg_temp.assert_true((SELECT action = 'test_support' FROM staff_actions WHERE action LIKE 'test_%'), 'and it is theirs');
UPDATE products SET title = 'Changed' WHERE id = 'DPA';
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000d1d3');
SELECT pg_temp.assert_true((SELECT s ? 'staff_mfa_required' AND s ? 'commission_pct' FROM public.staff_shop_settings() s), 'owner reads the settings');
SELECT pg_temp.assert_true((SELECT count(*) = 2 FROM staff_actions WHERE action LIKE 'test_%'), 'owner sees every entry');
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT title = 'Kettle' FROM products WHERE id = 'DPA'), 'staff cannot edit a listing directly');

-- ---------- 5. Download and delete ----------
SET LOCAL ROLE anon;
SELECT pg_temp.expect_rejection($q$SELECT public.my_data()$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.delete_my_account('DELETE')$q$);
RESET ROLE;
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000d1d1');
SELECT pg_temp.assert_true((SELECT d -> 'account' ->> 'name' = 'Mutale Buyer' AND NOT (d -> 'account' ? 'auth_id')
  AND jsonb_array_length(d -> 'orders') = 1 AND jsonb_array_length(d -> 'reviews') = 1 AND jsonb_array_length(d -> 'questions') = 1
  AND jsonb_array_length(d -> 'addresses') = 1 FROM public.my_data() d), 'a copy of my data');
SELECT pg_temp.expect_rejection($q$SELECT public.delete_my_account('yes')$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000d1d2');
SELECT pg_temp.expect_rejection($q$SELECT public.delete_my_account('DELETE')$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000d1d4');
SELECT pg_temp.expect_rejection($q$SELECT public.delete_my_account('DELETE')$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000d1d1');
SELECT pg_temp.assert_true((SELECT (r ->> 'deleted')::boolean FROM public.delete_my_account('DELETE') r), 'account deleted');
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT name = 'Deleted account' AND phone IS NULL AND email IS NULL AND business_name IS NULL AND auth_id IS NULL AND deleted_at IS NOT NULL
  FROM users WHERE id = (SELECT buyer FROM ids)), 'personal details removed');
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM auth.users WHERE id = '00000000-0000-0000-0000-00000000d1d1'), 'sign-in removed');
SELECT pg_temp.assert_true((SELECT sign_in_removed FROM account_deletions WHERE user_id = (SELECT buyer FROM ids)), 'deletion recorded');
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM reviews WHERE product_id = 'DPA'), 'reviews deleted');
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM user_addresses WHERE user_id = (SELECT buyer FROM ids)), 'addresses deleted');
SELECT pg_temp.assert_true((SELECT user_id IS NULL FROM product_questions WHERE product_id = 'DPA'), 'questions kept without a name');
SELECT pg_temp.assert_true((SELECT user_id = (SELECT buyer FROM ids) FROM orders WHERE ref = 'ZS-DPTEST01'), 'orders kept for the legal period');

-- ---------- 6. Guest orders ----------
INSERT INTO orders (status, ref, contact_name, recipient_phone, created_at)
  SELECT 'placed', 'ZS-DPG' || lpad(g::text, 5, '0'), 'Guest', '+260970000999', now() FROM generate_series(1, 10) g;
SELECT pg_temp.expect_rejection($q$INSERT INTO orders (status, ref, contact_name, recipient_phone) VALUES ('placed', 'ZS-DPG00011', 'Guest', '+260970000999')$q$);
SELECT pg_temp.expect_rejection($q$INSERT INTO orders (status, ref, contact_name, recipient_phone) VALUES ('placed', 'ZS-DPG00011', 'Guest', '260 97 000 0999')$q$);
SELECT pg_temp.expect_rejection($q$INSERT INTO orders (status, ref, contact_name, recipient_phone) VALUES ('placed', 'ZS-DPG00011', 'Guest', '0970000999')$q$);
INSERT INTO orders (status, ref, contact_name, recipient_phone) VALUES ('placed', 'ZS-DPG00012', 'Guest', '+260970000998');

-- ---------- 7. Retention ----------
INSERT INTO notifications (user_id, channel, template, to_address, payload, status, created_at)
  SELECT busy, 'email', 'order_placed', 'busy@dp.test', '{}', s, now() - interval '200 days' FROM ids, unnest(ARRAY['sent', 'queued']) s;
INSERT INTO ai_requests (user_id, feature, status, created_at) SELECT busy, 'listing_draft', 'done', now() - interval '100 days' FROM ids;
SELECT app.purge_expired();
SELECT pg_temp.assert_true((SELECT array_agg(status) = ARRAY['queued'] FROM notifications WHERE to_address = 'busy@dp.test' AND created_at < now() - interval '180 days'), 'old sent messages removed, queued kept');
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM ai_requests WHERE user_id = (SELECT busy FROM ids)), 'old AI records removed');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_rejection($q$SELECT app.purge_expired()$q$);
RESET ROLE;
ROLLBACK;
