-- Run after db/tests/supabase_stub.sql and all migrations on an isolated test database.
-- Leaves no fixtures. Covers 043: a store charges VAT only with a TPIN on record, new stores
-- start with VAT off, and only catalogue staff record a store's TPIN and VAT status.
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
  ('00000000-0000-0000-0000-00000000f2f1', 'catalogue@tax.test', now()),
  ('00000000-0000-0000-0000-00000000f2f2', 'finance@tax.test', now()),
  ('00000000-0000-0000-0000-00000000f2f3', 'owner@tax.test', now());
UPDATE users SET is_staff = true WHERE email IN ('catalogue@tax.test', 'finance@tax.test');
INSERT INTO staff_roles (user_id, role) SELECT id, 'catalogue' FROM users WHERE email = 'catalogue@tax.test';
INSERT INTO staff_roles (user_id, role) SELECT id, 'finance' FROM users WHERE email = 'finance@tax.test';
INSERT INTO sellers (id, name) VALUES ('tax-store', 'Tax store');
INSERT INTO departments (id, name) VALUES ('tax-test', 'Tax test');
INSERT INTO products (id, title, seller_id, department_id, price_zmw, status) VALUES ('TAX001', 'Tax test item', 'tax-store', 'tax-test', 100, 'active');
INSERT INTO seller_members (seller_id, user_id, role) SELECT 'tax-store', id, 'owner' FROM users WHERE email = 'owner@tax.test';

-- New stores start with VAT off, and VAT can't be on without a TPIN
SELECT pg_temp.assert_true((SELECT NOT vat_registered AND tpin IS NULL FROM sellers WHERE id = 'tax-store'), 'new store has VAT off');
SELECT pg_temp.expect_rejection($q$UPDATE sellers SET vat_registered = true WHERE id = 'tax-store'$q$);
SELECT pg_temp.expect_rejection($q$INSERT INTO sellers (id, name, vat_registered) VALUES ('tax-bad', 'No TPIN', true)$q$);

-- The store's own team can't set its tax details
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f2f3');
SELECT pg_temp.expect_rejection($q$SELECT staff_set_seller_tax('tax-store', '1001234567', true)$q$);
SELECT pg_temp.expect_rejection($q$UPDATE sellers SET tpin = '1001234567', vat_registered = true WHERE id = 'tax-store'$q$);
-- Nor can staff without the catalogue role
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f2f2');
SELECT pg_temp.expect_rejection($q$SELECT staff_set_seller_tax('tax-store', '1001234567', true)$q$);

-- Catalogue staff: a bad TPIN and VAT without a TPIN are refused; a checked TPIN turns VAT on
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f2f1');
SELECT pg_temp.expect_rejection($q$SELECT staff_set_seller_tax('tax-store', '12345', true)$q$);
SELECT pg_temp.expect_rejection($q$SELECT staff_set_seller_tax('tax-store', NULL, true)$q$);
SELECT pg_temp.expect_rejection($q$SELECT staff_set_seller_tax('no-such-store', '1001234567', false)$q$);
SELECT staff_set_seller_tax('tax-store', '100 123 4567', true);
SELECT pg_temp.assert_true(EXISTS (
  SELECT FROM jsonb_array_elements(staff_sellers_for_listings()) s
  WHERE s ->> 'id' = 'tax-store' AND s ->> 'tpin' = '1001234567'
), 'catalogue staff read the TPIN through the admin RPC');
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT vat_registered AND tpin = '1001234567' AND tax_checked_at IS NOT NULL FROM sellers WHERE id = 'tax-store'), 'TPIN recorded, VAT on');
SELECT pg_temp.assert_true(EXISTS (SELECT 1 FROM staff_actions WHERE action = 'verify_seller' AND target = 'tax-store' AND detail @> '{"tpin_recorded":true}' AND NOT (detail ? 'tpin')), 'change logged');
-- Taking the TPIN away is refused while VAT is on; turning VAT off keeps the TPIN
SELECT pg_temp.expect_rejection($q$UPDATE sellers SET tpin = NULL WHERE id = 'tax-store'$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f2f1');
SELECT staff_set_seller_tax('tax-store', '1001234567', false);
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT NOT vat_registered AND tpin = '1001234567' FROM sellers WHERE id = 'tax-store'), 'VAT off, TPIN kept');

SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f2f3');
SELECT pg_temp.expect_rejection($q$SELECT tpin FROM sellers WHERE id = 'tax-store'$q$);
SELECT pg_temp.expect_rejection($q$SELECT staff_sellers_for_listings()$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f2f2');
SELECT pg_temp.expect_rejection($q$SELECT staff_sellers_for_listings()$q$);
SELECT pg_temp.admin();
SET LOCAL ROLE anon;
SELECT pg_temp.assert_true(EXISTS (SELECT id FROM sellers WHERE id = 'tax-store'), 'public seller fields still work');
SELECT pg_temp.expect_rejection($q$SELECT tpin FROM sellers WHERE id = 'tax-store'$q$);
SELECT pg_temp.assert_true((SELECT seller ->> 'name' = 'Tax store' AND NOT (seller ? 'tpin') AND NOT (seller ? 'tax_checked_at')
  FROM (SELECT catalogue_browse(department => 'tax-test') -> 0 -> 'seller' AS seller) q), 'public browse omits private tax fields');
RESET ROLE;

-- Not callable without signing in
SELECT pg_temp.assert_true(NOT has_function_privilege('anon', 'public.staff_set_seller_tax(text, text, boolean)', 'EXECUTE'), 'anon cannot call');
ROLLBACK;
