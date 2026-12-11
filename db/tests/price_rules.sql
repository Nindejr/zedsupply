-- Run after db/tests/supabase_stub.sql and all migrations on an isolated test database.
-- Leaves no fixtures. Covers 042: price limits refuse prices outside them, scheduled prices
-- start and end through the daily job, and sellers are alerted (never repriced) when another
-- seller lists the same item for less.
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
CREATE FUNCTION pg_temp.today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Africa/Lusaka')::date $$;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-00000000f1f1', 'owner@pr.test', now()),
  ('00000000-0000-0000-0000-00000000f1f2', 'dispatch@pr.test', now()),
  ('00000000-0000-0000-0000-00000000f1f3', 'rival@pr.test', now());
INSERT INTO sellers (id, name) VALUES ('pr-store', 'Price store'), ('pr-rival', 'Rival store');
INSERT INTO seller_members (seller_id, user_id, role) SELECT 'pr-store', id, 'owner' FROM users WHERE email = 'owner@pr.test';
INSERT INTO seller_members (seller_id, user_id, role) SELECT 'pr-store', id, 'dispatch' FROM users WHERE email = 'dispatch@pr.test';
INSERT INTO seller_members (seller_id, user_id, role) SELECT 'pr-rival', id, 'owner' FROM users WHERE email = 'rival@pr.test';
INSERT INTO departments (id, name) VALUES ('prdept', 'Price test');
INSERT INTO products (id, title, department_id, seller_id, price_zmw, status, match_key) VALUES
  ('PRA', 'Solar lamp', 'prdept', 'pr-store', 500, 'active', 'solar-lamp-x1'),
  ('PRB', 'Kettle', 'prdept', 'pr-store', 300, 'active', NULL),
  ('PRR', 'Solar lamp', 'prdept', 'pr-rival', 450, 'active', 'solar-lamp-x1');

-- ---------- 1. Limits ----------
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f1f2');
SELECT pg_temp.expect_rejection($q$SELECT public.seller_price_rules('pr-store')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.seller_set_price_rule('PRA', 400, 600)$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f1f3');
SELECT pg_temp.expect_rejection($q$SELECT public.seller_set_price_rule('PRA', 400, 600)$q$);
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM price_rules), 'sellers don''t read rules directly');
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f1f1');
SELECT pg_temp.expect_rejection($q$SELECT public.seller_set_price_rule('PRA', 600, 400)$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.seller_set_price_rule('PRA', 0, 400)$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.seller_set_price_rule('PRA', 550, 700)$q$);
SELECT public.seller_set_price_rule('PRA', 400, 600);
SELECT public.seller_set_price_rule('PRA', 400, 600, true);
SELECT pg_temp.expect_rejection($q$UPDATE products SET price_zmw = 50 WHERE id = 'PRA'$q$);
SELECT pg_temp.expect_rejection($q$UPDATE products SET price_zmw = 5000 WHERE id = 'PRA'$q$);
UPDATE products SET price_zmw = 480 WHERE id = 'PRA';
SELECT pg_temp.assert_true((SELECT (x ->> 'floor')::numeric = 400 AND (x ->> 'price')::numeric = 480 AND x ->> 'alert_cheaper' = 'true'
  FROM jsonb_array_elements(public.seller_price_rules('pr-store')) x WHERE x ->> 'id' = 'PRA'), 'the store reads its rules');
SELECT pg_temp.admin();
SELECT pg_temp.expect_rejection($q$UPDATE products SET price_zmw = 50 WHERE id = 'PRA'$q$);

-- ---------- 2. Scheduled prices ----------
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f1f1');
SELECT pg_temp.expect_rejection(format($q$SELECT public.seller_schedule_price('PRA', 420, %L)$q$, pg_temp.today()));
SELECT pg_temp.expect_rejection(format($q$SELECT public.seller_schedule_price('PRA', 350, %L)$q$, pg_temp.today() + 1));
SELECT pg_temp.expect_rejection(format($q$SELECT public.seller_schedule_price('PRA', 420, %L)$q$, pg_temp.today() + 91));
SELECT pg_temp.expect_rejection(format($q$SELECT public.seller_schedule_price('PRA', 420, %L, %L)$q$, pg_temp.today() + 5, pg_temp.today() + 2));
CREATE TEMP TABLE sched AS SELECT public.seller_schedule_price('PRA', 420, pg_temp.today() + 1, pg_temp.today() + 3) AS sale;
GRANT SELECT ON sched TO authenticated;
SELECT pg_temp.expect_rejection(format($q$SELECT public.seller_schedule_price('PRA', 440, %L)$q$, pg_temp.today() + 2));
SELECT pg_temp.expect_rejection($q$SELECT public.seller_set_price_rule('PRA', 450, 600)$q$);
SELECT public.seller_schedule_price('PRB', 280, pg_temp.today() + 1);
SELECT pg_temp.admin();
-- The daily job runs on the start day
UPDATE price_schedules SET starts_on = pg_temp.today(), ends_on = pg_temp.today() + 2 WHERE id = (SELECT sale FROM sched);
UPDATE price_schedules SET starts_on = pg_temp.today() WHERE product_id = 'PRB';
SELECT pg_temp.assert_true(app.apply_price_schedules() = 2, 'two prices start');
SELECT pg_temp.assert_true((SELECT price_zmw = 420 FROM products WHERE id = 'PRA'), 'the sale price is on');
SELECT pg_temp.assert_true((SELECT status = 'active' AND restore_zmw = 480 FROM price_schedules WHERE id = (SELECT sale FROM sched)), 'and remembers the old price');
SELECT pg_temp.assert_true((SELECT price_zmw = 280 AND (SELECT status FROM price_schedules WHERE product_id = 'PRB') = 'done' FROM products WHERE id = 'PRB'), 'a lasting change is simply made');
SELECT pg_temp.assert_true(app.apply_price_schedules() = 0, 'running again changes nothing');
-- ...and puts the old price back after the end day
UPDATE price_schedules SET starts_on = pg_temp.today() - 3, ends_on = pg_temp.today() - 1 WHERE id = (SELECT sale FROM sched);
SELECT pg_temp.assert_true(app.apply_price_schedules() = 1, 'one sale ends');
SELECT pg_temp.assert_true((SELECT price_zmw = 480 FROM products WHERE id = 'PRA'), 'the old price is back');
-- Cancelling a running sale restores the price; another store can't cancel it
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f1f1');
CREATE TEMP TABLE sched2 AS SELECT public.seller_schedule_price('PRA', 410, pg_temp.today() + 1, pg_temp.today() + 4) AS sale;
GRANT SELECT ON sched2 TO authenticated;
SELECT pg_temp.admin();
UPDATE price_schedules SET starts_on = pg_temp.today() WHERE id = (SELECT sale FROM sched2);
SELECT app.apply_price_schedules();
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f1f3');
SELECT pg_temp.expect_rejection($q$SELECT public.seller_cancel_price_schedule((SELECT sale FROM sched2))$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f1f1');
SELECT pg_temp.expect_rejection($q$SELECT public.seller_set_price_rule('PRA', 400, 450)$q$);
SELECT public.seller_cancel_price_schedule((SELECT sale FROM sched2));
SELECT pg_temp.expect_rejection($q$SELECT public.seller_cancel_price_schedule((SELECT sale FROM sched2))$q$);
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT price_zmw = 480 FROM products WHERE id = 'PRA'), 'cancelling puts the price back');

-- ---------- 3. Cheaper elsewhere ----------
SELECT pg_temp.assert_true(app.check_rival_prices() = 1, 'one alert: the rival lamp is cheaper');
SELECT pg_temp.assert_true((SELECT rival_product_id = 'PRR' AND rival_price_zmw = 450 AND own_price_zmw = 480 FROM price_alerts WHERE product_id = 'PRA' AND dismissed_at IS NULL), 'with both prices');
SELECT pg_temp.assert_true(app.check_rival_prices() = 0, 'not repeated');
SELECT pg_temp.assert_true((SELECT price_zmw = 480 FROM products WHERE id = 'PRA'), 'and the price is never changed for the seller');
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM price_alerts WHERE product_id = 'PRR'), 'the cheaper seller gets no alert');
-- The rival drops again: a fresh alert replaces the old one
UPDATE products SET price_zmw = 430 WHERE id = 'PRR';
SELECT pg_temp.assert_true(app.check_rival_prices() = 1, 'a new rival price');
SELECT pg_temp.assert_true((SELECT count(*) = 1 FROM price_alerts WHERE product_id = 'PRA' AND dismissed_at IS NULL), 'one open alert at a time');
UPDATE products SET price_zmw = 450 WHERE id = 'PRR';
SELECT pg_temp.assert_true(app.check_rival_prices() = 1, 'a return to an earlier rival price replaces the stale alert');
SELECT pg_temp.assert_true((SELECT rival_price_zmw = 450 FROM price_alerts WHERE product_id = 'PRA' AND dismissed_at IS NULL), 'the alert reflects the current price');
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f1f1');
SELECT public.seller_set_price_rule('PRA', 400, 600, false);
SELECT pg_temp.admin();
SELECT pg_temp.assert_true(NOT EXISTS (SELECT FROM price_alerts WHERE product_id = 'PRA' AND dismissed_at IS NULL), 'disabling alerts closes open alerts immediately');
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f1f1');
SELECT public.seller_set_price_rule('PRA', 400, 600, true);
SELECT pg_temp.admin();
UPDATE products SET price_zmw = 445 WHERE id = 'PRR';
SELECT app.check_rival_prices();
-- An undercut that goes away and comes back is raised again
UPDATE products SET price_zmw = 600 WHERE id = 'PRR';
SELECT app.check_rival_prices();
SELECT pg_temp.assert_true(NOT EXISTS (SELECT FROM price_alerts WHERE product_id = 'PRA' AND dismissed_at IS NULL), 'closed once the rival is dearer');
UPDATE products SET price_zmw = 445 WHERE id = 'PRR';
SELECT app.check_rival_prices();
SELECT pg_temp.assert_true(EXISTS (SELECT FROM price_alerts WHERE product_id = 'PRA' AND dismissed_at IS NULL AND rival_price_zmw = 445), 'raised again when the rival is cheaper again');
-- The seller's own Dismiss keeps that same undercut quiet
CREATE TEMP TABLE back_alert ON COMMIT DROP AS SELECT id FROM price_alerts WHERE product_id = 'PRA' AND dismissed_at IS NULL;
GRANT SELECT ON back_alert TO authenticated;
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f1f1');
SELECT public.seller_dismiss_price_alert((SELECT id FROM back_alert));
SELECT pg_temp.admin();
SELECT pg_temp.assert_true(app.check_rival_prices() = 0 AND NOT EXISTS (SELECT FROM price_alerts WHERE product_id = 'PRA' AND dismissed_at IS NULL), 'a dismissed alert is not raised again');
UPDATE products SET price_zmw = 440 WHERE id = 'PRR';
SELECT pg_temp.assert_true(app.check_rival_prices() = 1, 'a new rival price is raised after a dismiss');
-- Turned off, or no longer true: no alert
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f1f3');
SELECT pg_temp.expect_rejection($q$SELECT public.seller_dismiss_price_alert((SELECT id FROM price_alerts WHERE product_id = 'PRA' AND dismissed_at IS NULL))$q$);
SELECT pg_temp.admin();
UPDATE products SET price_zmw = 600 WHERE id = 'PRR';
SELECT app.check_rival_prices();
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM price_alerts WHERE product_id = 'PRA' AND dismissed_at IS NULL), 'an alert that no longer holds closes itself');
UPDATE products SET price_zmw = 400 WHERE id = 'PRR';
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f1f1');
SELECT public.seller_set_price_rule('PRA', 400, 600, false);
SELECT pg_temp.admin();
SELECT pg_temp.assert_true(app.check_rival_prices() = 0, 'alerts switched off');
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000f1f1');
SELECT pg_temp.expect_rejection($q$SELECT app.check_rival_prices()$q$);
SELECT pg_temp.expect_rejection($q$SELECT app.apply_price_schedules()$q$);
ROLLBACK;
