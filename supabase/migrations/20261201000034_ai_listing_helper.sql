-- The AI listing helper (the ai-assist server function, Claude by Anthropic).
--
-- - Sellers (members of a store) and staff can ask for a draft listing from their notes and
--   photos. The seller checks and edits it; listings still go through moderation as before.
-- - The owner can switch it off in Settings and set daily limits: per person, and for the whole
--   shop, so the cost has a ceiling. Days are Zambian dates.
-- - Each request is logged with its token counts so the cost can be checked. What was sent
--   isn't kept here.
BEGIN;

ALTER TABLE shop_settings
  ADD COLUMN ai_enabled          boolean NOT NULL DEFAULT true,
  ADD COLUMN ai_daily_per_person integer NOT NULL DEFAULT 20 CHECK (ai_daily_per_person BETWEEN 1 AND 200),
  ADD COLUMN ai_daily_for_shop   integer NOT NULL DEFAULT 300 CHECK (ai_daily_for_shop BETWEEN 1 AND 10000);

CREATE TABLE ai_requests (
  id            bigserial PRIMARY KEY,
  user_id       bigint REFERENCES users (id) ON DELETE SET NULL,
  feature       text NOT NULL CHECK (feature IN ('listing_draft')),
  status        text NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'done', 'refused', 'failed')),
  model         text CHECK (char_length(model) <= 60),
  input_tokens  integer CHECK (input_tokens >= 0),
  output_tokens integer CHECK (output_tokens >= 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz
);
CREATE INDEX ai_requests_day_idx ON ai_requests (created_at);
CREATE INDEX ai_requests_user_idx ON ai_requests (user_id, created_at);
ALTER TABLE ai_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ai_requests FROM anon, authenticated;

-- Called by ai-assist before it asks Claude: checks the switch, who's asking and the daily
-- limits, then logs the request. Raises a message for the person when it can't go ahead.
CREATE FUNCTION app.ai_reserve(p_user bigint, p_feature text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s shop_settings; v_day timestamptz := (date_trunc('day', now() AT TIME ZONE 'Africa/Lusaka')) AT TIME ZONE 'Africa/Lusaka'; v_id bigint;
BEGIN
  SELECT * INTO s FROM shop_settings;
  IF NOT s.ai_enabled THEN RAISE EXCEPTION 'The AI helper is switched off at the moment'; END IF;
  IF p_user IS NULL OR NOT (EXISTS (SELECT 1 FROM seller_members WHERE user_id = p_user) OR EXISTS (SELECT 1 FROM users WHERE id = p_user AND is_staff)) THEN
    RAISE EXCEPTION 'The listing helper is for sellers. Join or open a store first.';
  END IF;
  -- One request at a time takes a place, so the limits hold under load
  PERFORM pg_advisory_xact_lock(hashtext('ai_requests'));
  IF (SELECT count(*) FROM ai_requests WHERE created_at >= v_day) >= s.ai_daily_for_shop THEN
    RAISE EXCEPTION 'The AI helper has reached today''s limit for the shop. Try again tomorrow.';
  END IF;
  IF (SELECT count(*) FROM ai_requests WHERE user_id = p_user AND created_at >= v_day) >= s.ai_daily_per_person THEN
    RAISE EXCEPTION 'You''ve used today''s % AI drafts. Try again tomorrow.', s.ai_daily_per_person;
  END IF;
  INSERT INTO ai_requests (user_id, feature) VALUES (p_user, p_feature) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION app.ai_finish(p_id bigint, p_status text, p_model text, p_input integer, p_output integer) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE ai_requests SET status = p_status, model = left(p_model, 60), input_tokens = p_input, output_tokens = p_output, finished_at = now()
  WHERE id = p_id AND status = 'started'
$$;
REVOKE ALL ON FUNCTION app.ai_reserve(bigint, text), app.ai_finish(bigint, text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app.ai_reserve(bigint, text), app.ai_finish(bigint, text, text, integer, integer) TO service_role;

-- What the AI helper has used, for the owner and finance
CREATE FUNCTION public.staff_ai_usage(p_days integer DEFAULT 30) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app.has_role('finance') THEN RAISE EXCEPTION 'Your staff role doesn''t show AI use' USING ERRCODE = '42501'; END IF;
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 90 THEN RAISE EXCEPTION 'Choose 1 to 90 days'; END IF;
  RETURN (SELECT jsonb_build_object('requests', count(*), 'done', count(*) FILTER (WHERE status = 'done'),
      'input_tokens', coalesce(sum(input_tokens), 0), 'output_tokens', coalesce(sum(output_tokens), 0), 'people', count(DISTINCT user_id))
    FROM ai_requests WHERE created_at >= now() - make_interval(days => p_days));
END $$;
REVOKE ALL ON FUNCTION public.staff_ai_usage(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_ai_usage(integer) TO authenticated;

-- Shop settings: as in 030, plus the AI switch and limits (owner only, logged)
CREATE OR REPLACE FUNCTION public.staff_set_shop_settings(changes jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s shop_settings; k text;
  allowed text[] := ARRAY['vat_registered', 'vat_rate', 'vat_included', 'vat_registration_verified', 'cod_max_zmw', 'cod_min_delivered',
    'layby_enabled', 'layby_deposit_pct', 'layby_weeks', 'payout_hold_days', 'commission_pct', 'support_reply_hours', 'staff_mfa_required', 'site_url',
    'ai_enabled', 'ai_daily_per_person', 'ai_daily_for_shop'];
BEGIN
  IF changes IS NULL OR jsonb_typeof(changes) <> 'object' THEN RAISE EXCEPTION 'Send the settings to change'; END IF;
  FOR k IN SELECT jsonb_object_keys(changes) LOOP
    IF NOT (k = ANY (allowed)) THEN RAISE EXCEPTION 'That setting can''t be changed here: %', k; END IF;
  END LOOP;
  SELECT * INTO s FROM shop_settings FOR UPDATE;
  PERFORM app.staff_only('set_shop_settings', 'shop', jsonb_build_object('before', (SELECT jsonb_object_agg(key, value) FROM jsonb_each(to_jsonb(s)) WHERE changes ? key), 'after', changes));
  s := jsonb_populate_record(s, changes);
  IF s.vat_rate IS NULL OR s.vat_rate < 0 OR s.vat_rate > 30 THEN RAISE EXCEPTION 'Enter a VAT rate from 0 to 30%%'; END IF;
  IF s.vat_registration_verified AND NOT s.vat_registered THEN RAISE EXCEPTION 'Only a VAT-registered shop can be marked as verified'; END IF;
  IF s.cod_max_zmw IS NULL OR s.cod_max_zmw < 0 OR s.cod_max_zmw > 100000 THEN RAISE EXCEPTION 'Enter a cash on delivery limit from K0 to K100,000'; END IF;
  IF s.cod_min_delivered IS NULL OR s.cod_min_delivered < 0 OR s.cod_min_delivered > 50 THEN RAISE EXCEPTION 'Enter 0 to 50 delivered orders'; END IF;
  IF s.layby_deposit_pct IS NULL OR s.layby_deposit_pct NOT BETWEEN 5 AND 90 THEN RAISE EXCEPTION 'Enter a lay-by deposit from 5 to 90%%'; END IF;
  IF s.layby_weeks IS NULL OR s.layby_weeks NOT BETWEEN 1 AND 26 THEN RAISE EXCEPTION 'Enter 1 to 26 weeks for lay-by'; END IF;
  IF s.payout_hold_days IS NULL OR s.payout_hold_days NOT BETWEEN 0 AND 60 THEN RAISE EXCEPTION 'Enter a payout hold of 0 to 60 days'; END IF;
  IF s.commission_pct IS NULL OR s.commission_pct < 0 OR s.commission_pct > 50 THEN RAISE EXCEPTION 'Enter a commission from 0 to 50%%'; END IF;
  IF s.support_reply_hours IS NOT NULL AND s.support_reply_hours NOT BETWEEN 1 AND 336 THEN RAISE EXCEPTION 'Enter support reply hours from 1 to 336, or leave it empty'; END IF;
  IF s.ai_daily_per_person IS NULL OR s.ai_daily_per_person NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Enter 1 to 200 AI drafts a day for each person'; END IF;
  IF s.ai_daily_for_shop IS NULL OR s.ai_daily_for_shop NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'Enter 1 to 10,000 AI drafts a day for the whole shop'; END IF;
  IF s.site_url IS NULL OR s.site_url !~ '^https://[^\s]+/$' THEN RAISE EXCEPTION 'Enter the site address starting https:// and ending with /'; END IF;
  UPDATE shop_settings SET vat_registered = s.vat_registered, vat_rate = s.vat_rate, vat_included = s.vat_included,
    vat_registration_verified = s.vat_registration_verified, cod_max_zmw = s.cod_max_zmw, cod_min_delivered = s.cod_min_delivered,
    layby_enabled = s.layby_enabled, layby_deposit_pct = s.layby_deposit_pct, layby_weeks = s.layby_weeks, payout_hold_days = s.payout_hold_days,
    commission_pct = s.commission_pct, support_reply_hours = s.support_reply_hours, staff_mfa_required = s.staff_mfa_required, site_url = s.site_url,
    ai_enabled = s.ai_enabled, ai_daily_per_person = s.ai_daily_per_person, ai_daily_for_shop = s.ai_daily_for_shop;
END $$;

COMMIT;
