BEGIN;

CREATE OR REPLACE FUNCTION app.catalogue_payload(p products) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT to_jsonb(p) || jsonb_build_object(
    'seller', (SELECT to_jsonb(s) FROM (
      SELECT id, name, city, verified, about, created_at, vat_registered FROM sellers WHERE id = p.seller_id
    ) s),
    'options', coalesce((SELECT jsonb_agg(to_jsonb(o) || jsonb_build_object('values',
      (SELECT jsonb_agg(v ORDER BY v.position, v.id) FROM product_option_values v WHERE v.option_id = o.id))
      ORDER BY o.position, o.id) FROM product_options o WHERE o.product_id = p.id), '[]'::jsonb),
    'variants', coalesce((SELECT jsonb_agg(to_jsonb(v) || jsonb_build_object('values',
      (SELECT jsonb_agg(jsonb_build_object('option_id', x.option_id, 'value_id', x.value_id)) FROM variant_option_values x WHERE x.variant_id = v.id))
      ORDER BY v.id) FROM product_variants v WHERE v.product_id = p.id AND v.active), '[]'::jsonb),
    'components', coalesce((SELECT jsonb_agg(c ORDER BY c.position, c.id) FROM product_components c WHERE c.product_id = p.id), '[]'::jsonb),
    'images', coalesce((SELECT jsonb_agg(i ORDER BY i.position) FROM product_images i WHERE i.product_id = p.id), '[]'::jsonb),
    'tiers', coalesce((SELECT jsonb_agg(t ORDER BY t.min_qty) FROM price_tiers t WHERE t.product_id = p.id), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.catalogue_page(search text DEFAULT '', department text DEFAULT NULL,
  after_id text DEFAULT '', page_size integer DEFAULT 24, product_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, extensions, pg_temp AS $$
  SELECT coalesce(jsonb_agg(payload ORDER BY id), '[]'::jsonb) FROM (
    SELECT p.id, app.catalogue_payload(p) AS payload
    FROM products p WHERE p.status = 'active'
      AND (product_id IS NULL OR p.id = product_id)
      AND (department IS NULL OR p.department_id = department)
      AND p.id > coalesce(after_id, '') AND char_length(coalesce(search, '')) <= 100
      AND (nullif(btrim(search), '') IS NULL OR
        to_tsvector('simple', p.title || ' ' || coalesce(p.tags, '') || ' ' || coalesce(p.manufacturer, '')) @@ websearch_to_tsquery('simple', search)
        OR (char_length(btrim(search)) >= 2 AND lower(search) <% lower(p.title || ' ' || coalesce(p.tags, ''))))
    ORDER BY p.id LIMIT least(greatest(coalesce(page_size, 24), 1), 60)
  ) rows
$$;

-- Keep seller tax identifiers available to catalogue staff through the admin RPC.
REVOKE SELECT ON sellers FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, name, city, verified, about, created_at, vat_registered) ON sellers TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.staff_sellers_for_listings() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app.has_role('catalogue') THEN
    RAISE EXCEPTION 'Your staff role does not allow this' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.name, s.id), '[]') FROM (
    SELECT id, name, city, verified, vat_registered, tpin FROM sellers ORDER BY name, id LIMIT 200
  ) s);
END $$;
REVOKE ALL ON FUNCTION public.staff_sellers_for_listings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_sellers_for_listings() TO authenticated;

UPDATE staff_actions SET detail = (detail - 'tpin') || jsonb_build_object('tpin_recorded', detail ->> 'tpin' IS NOT NULL)
WHERE action = 'verify_seller' AND detail ? 'tpin';

CREATE OR REPLACE FUNCTION public.staff_set_seller_tax(sid text, tpin text, vat_registered boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_tpin text := nullif(regexp_replace(coalesce(tpin, ''), '\s', '', 'g'), '');
BEGIN
  PERFORM app.staff_only('verify_seller', sid, jsonb_build_object('tpin_recorded', v_tpin IS NOT NULL, 'vat_registered', vat_registered));
  IF v_tpin IS NOT NULL AND v_tpin !~ '^[0-9]{10}$' THEN RAISE EXCEPTION 'Enter the TPIN as 10 digits'; END IF;
  IF vat_registered AND v_tpin IS NULL THEN RAISE EXCEPTION 'Add the store''s TPIN before turning VAT on'; END IF;
  UPDATE sellers SET tpin = v_tpin, vat_registered = staff_set_seller_tax.vat_registered, tax_checked_at = now() WHERE id = sid;
  IF NOT FOUND THEN RAISE EXCEPTION 'No seller %', sid; END IF;
END $$;

-- Alerts closed by the system (no longer true, or alerts switched off) are marked, so the same
-- undercut is raised again if it returns; only the seller's own Dismiss keeps it quiet.
ALTER TABLE price_alerts ADD COLUMN auto_closed boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.seller_set_price_rule(pid text, lowest numeric, highest numeric, alert_cheaper boolean DEFAULT true) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE price numeric;
BEGIN
  IF NOT app.can_price(pid) THEN RAISE EXCEPTION 'Your store role doesn''t include listings' USING ERRCODE = '42501'; END IF;
  IF lowest IS NOT NULL AND lowest <= 0 OR highest IS NOT NULL AND highest <= 0 THEN RAISE EXCEPTION 'Limits must be more than K0'; END IF;
  IF lowest IS NOT NULL AND highest IS NOT NULL AND lowest > highest THEN RAISE EXCEPTION 'The lowest price can''t be more than the highest'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('app.check_rival_prices'));
  SELECT price_zmw INTO price FROM products WHERE id = pid FOR UPDATE;
  IF lowest IS NOT NULL AND price < lowest OR highest IS NOT NULL AND price > highest THEN
    RAISE EXCEPTION 'Your current price, K%, is outside those limits. Change the price first, or widen the limits.', price;
  END IF;
  IF EXISTS (SELECT 1 FROM price_schedules WHERE product_id = pid AND status IN ('scheduled', 'active')
      AND (lowest IS NOT NULL AND price_zmw < lowest OR highest IS NOT NULL AND price_zmw > highest
        OR status = 'active' AND (lowest IS NOT NULL AND restore_zmw < lowest OR highest IS NOT NULL AND restore_zmw > highest))) THEN
    RAISE EXCEPTION 'A scheduled price or the price it restores is outside those limits. Cancel the schedule first, or widen the limits.';
  END IF;
  INSERT INTO price_rules (product_id, floor_zmw, ceiling_zmw, alert_cheaper, updated_by)
    VALUES (pid, lowest, highest, coalesce(alert_cheaper, true), app.user_id())
  ON CONFLICT (product_id) DO UPDATE SET floor_zmw = EXCLUDED.floor_zmw, ceiling_zmw = EXCLUDED.ceiling_zmw,
    alert_cheaper = EXCLUDED.alert_cheaper, updated_at = now(), updated_by = EXCLUDED.updated_by;
  IF alert_cheaper IS FALSE THEN
    UPDATE price_alerts SET dismissed_at = now(), auto_closed = true WHERE product_id = pid AND dismissed_at IS NULL;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.seller_schedule_price(pid text, new_price numeric, starts date, ends date DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r price_rules; today date := (now() AT TIME ZONE 'Africa/Lusaka')::date; sid bigint;
BEGIN
  IF NOT app.can_price(pid) THEN RAISE EXCEPTION 'Your store role doesn''t include listings' USING ERRCODE = '42501'; END IF;
  IF new_price IS NULL OR new_price <= 0 THEN RAISE EXCEPTION 'Enter a price above K0'; END IF;
  IF starts IS NULL OR starts <= today THEN RAISE EXCEPTION 'Start from tomorrow or later. To change the price today, edit the listing.'; END IF;
  IF starts > today + 90 THEN RAISE EXCEPTION 'Schedule up to 90 days ahead'; END IF;
  IF ends IS NOT NULL AND ends < starts THEN RAISE EXCEPTION 'The end date can''t be before the start date'; END IF;
  PERFORM 1 FROM products WHERE id = pid FOR UPDATE;
  SELECT * INTO r FROM price_rules WHERE product_id = pid;
  IF r.floor_zmw IS NOT NULL AND new_price < r.floor_zmw OR r.ceiling_zmw IS NOT NULL AND new_price > r.ceiling_zmw THEN
    RAISE EXCEPTION 'K% is outside your price limits for this product', new_price;
  END IF;
  IF EXISTS (SELECT 1 FROM price_schedules WHERE product_id = pid AND status IN ('scheduled', 'active')
      AND daterange(starts_on, coalesce(ends_on, 'infinity'::date), '[]') && daterange(starts, coalesce(ends, 'infinity'::date), '[]')) THEN
    RAISE EXCEPTION 'That overlaps another scheduled price for this product';
  END IF;
  IF (SELECT count(*) FROM price_schedules WHERE product_id = pid AND status = 'scheduled') >= 10 THEN
    RAISE EXCEPTION 'A product can have 10 scheduled prices at a time';
  END IF;
  INSERT INTO price_schedules (product_id, price_zmw, starts_on, ends_on, created_by) VALUES (pid, new_price, starts, ends, app.user_id()) RETURNING id INTO sid;
  RETURN sid;
END $$;

CREATE OR REPLACE FUNCTION app.apply_price_schedules() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s price_schedules; today date := (now() AT TIME ZONE 'Africa/Lusaka')::date; n integer := 0; previous_price numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('app.apply_price_schedules'));
  FOR s IN SELECT * FROM price_schedules WHERE status = 'active' AND ends_on IS NOT NULL AND ends_on < today FOR UPDATE SKIP LOCKED LOOP
    BEGIN
      UPDATE products SET price_zmw = s.restore_zmw WHERE id = s.product_id AND price_zmw = s.price_zmw AND s.restore_zmw IS NOT NULL;
    EXCEPTION WHEN raise_exception THEN NULL;   -- limits changed since: leave the price for the seller
    END;
    UPDATE price_schedules SET status = 'done' WHERE id = s.id;
    n := n + 1;
  END LOOP;
  FOR s IN SELECT * FROM price_schedules WHERE status = 'scheduled' AND starts_on <= today ORDER BY starts_on FOR UPDATE SKIP LOCKED LOOP
    IF s.ends_on IS NOT NULL AND s.ends_on < today THEN
      UPDATE price_schedules SET status = 'done' WHERE id = s.id;   -- missed entirely
      CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM price_schedules WHERE product_id = s.product_id AND status = 'active') THEN CONTINUE; END IF;
    BEGIN
      SELECT price_zmw INTO previous_price FROM products WHERE id = s.product_id FOR UPDATE;
      UPDATE price_schedules SET restore_zmw = previous_price, status = 'active' WHERE id = s.id;
      UPDATE products SET price_zmw = s.price_zmw WHERE id = s.product_id;
      IF s.ends_on IS NULL THEN UPDATE price_schedules SET status = 'done' WHERE id = s.id; END IF;   -- a lasting change
      n := n + 1;
    EXCEPTION WHEN raise_exception THEN
      UPDATE price_schedules SET status = 'cancelled' WHERE id = s.id;   -- now outside the limits
    END;
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION app.check_rival_prices() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('app.check_rival_prices'));
  WITH mine AS (
    SELECT p.id, p.price_zmw, p.match_key, p.seller_id FROM products p
    LEFT JOIN price_rules r ON r.product_id = p.id
    WHERE p.status = 'active' AND p.match_key IS NOT NULL AND btrim(p.match_key) <> '' AND coalesce(r.alert_cheaper, true)
  ), cheapest AS (
    SELECT DISTINCT ON (m.id) m.id, m.price_zmw AS own, o.id AS rival, o.price_zmw AS rival_price
    FROM mine m JOIN products o ON o.match_key = m.match_key AND o.seller_id <> m.seller_id AND o.status = 'active' AND o.price_zmw < m.price_zmw
    ORDER BY m.id, o.price_zmw, o.id
  ), closed AS (
    UPDATE price_alerts a SET dismissed_at = now(), auto_closed = true
    WHERE a.dismissed_at IS NULL AND NOT EXISTS (
      SELECT 1 FROM cheapest c WHERE c.id = a.product_id AND c.rival = a.rival_product_id
        AND c.rival_price = a.rival_price_zmw AND c.own = a.own_price_zmw
    )
  )
  INSERT INTO price_alerts (product_id, rival_product_id, rival_price_zmw, own_price_zmw)
  SELECT c.id, c.rival, c.rival_price, c.own
  FROM cheapest c
  LEFT JOIN LATERAL (
    SELECT rival_product_id, rival_price_zmw, own_price_zmw, auto_closed
    FROM price_alerts WHERE product_id = c.id ORDER BY id DESC LIMIT 1
  ) last ON true
  WHERE last.auto_closed IS NOT FALSE   -- none yet, or closed by the system
     OR (last.rival_product_id, last.rival_price_zmw, last.own_price_zmw)
        IS DISTINCT FROM (c.rival, c.rival_price, c.own);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

COMMIT;
