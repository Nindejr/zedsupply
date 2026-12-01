-- Run after db/tests/supabase_stub.sql and all migrations on an isolated test database.
-- Leaves no fixtures. Covers 034: only sellers and staff may use the AI helper, the owner's
-- switch and daily limits hold, requests are logged, and the settings change is owner-only.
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
CREATE FUNCTION pg_temp.uid(p_email text) RETURNS bigint LANGUAGE sql AS $$ SELECT id FROM users WHERE email = p_email $$;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-00000000a1a1', 'seller@ai.test', now()),
  ('00000000-0000-0000-0000-00000000a1a2', 'buyer@ai.test', now()),
  ('00000000-0000-0000-0000-00000000a1a3', 'owner@ai.test', now()),
  ('00000000-0000-0000-0000-00000000a1a4', 'finance@ai.test', now());
INSERT INTO sellers (id, name) VALUES ('ai-store', 'AI test store');
INSERT INTO seller_members (seller_id, user_id) SELECT 'ai-store', pg_temp.uid('seller@ai.test');
UPDATE users SET is_staff = true WHERE email IN ('owner@ai.test', 'finance@ai.test');
INSERT INTO staff_roles (user_id, role) VALUES (pg_temp.uid('owner@ai.test'), 'owner'), (pg_temp.uid('finance@ai.test'), 'finance');

-- On by default, with limits
SELECT pg_temp.assert_true((SELECT ai_enabled AND ai_daily_per_person = 20 AND ai_daily_for_shop = 300 FROM shop_settings), 'defaults');

-- Sellers and staff only
SELECT pg_temp.expect_rejection($q$SELECT app.ai_reserve(pg_temp.uid('buyer@ai.test'), 'listing_draft')$q$);
SELECT pg_temp.expect_rejection($q$SELECT app.ai_reserve(NULL, 'listing_draft')$q$);
SELECT pg_temp.expect_rejection($q$SELECT app.ai_reserve(pg_temp.uid('seller@ai.test'), 'poems')$q$);
SELECT pg_temp.assert_true(app.ai_reserve(pg_temp.uid('owner@ai.test'), 'listing_draft') > 0, 'staff may use it');
SELECT app.ai_finish((SELECT max(id) FROM ai_requests), 'done', 'claude-opus-5-5', 1200, 300);
SELECT pg_temp.assert_true((SELECT status = 'done' AND input_tokens = 1200 AND output_tokens = 300 AND finished_at IS NOT NULL FROM ai_requests ORDER BY id DESC LIMIT 1), 'logged with tokens');
-- A finished request isn't changed again
SELECT app.ai_finish((SELECT max(id) FROM ai_requests), 'failed', 'x', 0, 0);
SELECT pg_temp.assert_true((SELECT status = 'done' FROM ai_requests ORDER BY id DESC LIMIT 1), 'finish once');

-- The per-person limit
UPDATE shop_settings SET ai_daily_per_person = 2;
SELECT app.ai_reserve(pg_temp.uid('seller@ai.test'), 'listing_draft');
SELECT app.ai_reserve(pg_temp.uid('seller@ai.test'), 'listing_draft');
SELECT pg_temp.expect_rejection($q$SELECT app.ai_reserve(pg_temp.uid('seller@ai.test'), 'listing_draft')$q$);
-- Yesterday's requests don't count
UPDATE ai_requests SET created_at = now() - interval '2 days' WHERE user_id = pg_temp.uid('seller@ai.test');
SELECT pg_temp.assert_true(app.ai_reserve(pg_temp.uid('seller@ai.test'), 'listing_draft') > 0, 'a new day');
-- The shop-wide limit
UPDATE shop_settings SET ai_daily_per_person = 50, ai_daily_for_shop = 3;
SELECT app.ai_reserve(pg_temp.uid('owner@ai.test'), 'listing_draft');
SELECT pg_temp.expect_rejection($q$SELECT app.ai_reserve(pg_temp.uid('seller@ai.test'), 'listing_draft')$q$);
-- The switch
UPDATE shop_settings SET ai_daily_for_shop = 300, ai_enabled = false;
SELECT pg_temp.expect_rejection($q$SELECT app.ai_reserve(pg_temp.uid('seller@ai.test'), 'listing_draft')$q$);
UPDATE shop_settings SET ai_enabled = true, ai_daily_per_person = 20;

-- Nobody reads the log directly, and the database functions aren't callable from the site
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000a1a1');
SELECT pg_temp.expect_rejection($q$SELECT * FROM ai_requests$q$);
SELECT pg_temp.expect_rejection($q$SELECT app.ai_reserve(1, 'listing_draft')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_ai_usage(30)$q$);
-- Finance sees the totals
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000a1a4');
SELECT pg_temp.assert_true((SELECT (u ->> 'requests')::int >= 5 AND (u ->> 'done')::int >= 1 AND (u ->> 'input_tokens')::int >= 1200 FROM public.staff_ai_usage(30) u), 'finance sees AI use');
SELECT pg_temp.expect_rejection($q$SELECT public.staff_ai_usage(365)$q$);
-- The settings: owner only, within limits, logged
SELECT pg_temp.expect_rejection($q$SELECT public.staff_set_shop_settings('{"ai_enabled": false}')$q$);
SELECT pg_temp.signed_in('00000000-0000-0000-0000-00000000a1a3');
SELECT public.staff_set_shop_settings('{"ai_enabled": false, "ai_daily_per_person": 10, "ai_daily_for_shop": 100}');
SELECT pg_temp.expect_rejection($q$SELECT public.staff_set_shop_settings('{"ai_daily_per_person": 0}')$q$);
SELECT pg_temp.expect_rejection($q$SELECT public.staff_set_shop_settings('{"ai_daily_for_shop": 20000}')$q$);
-- Older settings still work through the same function
SELECT public.staff_set_shop_settings('{"commission_pct": 7}');
SELECT pg_temp.admin();
SELECT pg_temp.assert_true((SELECT NOT ai_enabled AND ai_daily_per_person = 10 AND ai_daily_for_shop = 100 AND commission_pct = 7 FROM shop_settings), 'settings saved');
SELECT pg_temp.assert_true((SELECT detail -> 'after' ->> 'ai_enabled' = 'false' FROM staff_actions WHERE action = 'set_shop_settings' AND detail -> 'after' ? 'ai_enabled'), 'the switch is logged');
ROLLBACK;
