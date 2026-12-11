-- Price rules: a safer take on automatic repricing for Zed Supply sellers.
--  1. Limits: a lowest and highest price for each product. A price outside them is refused,
--     whoever sets it, which catches typing mistakes such as K15 for K1,500.
--  2. Scheduled prices: a new price from one date, optionally until another, applied by the
--     daily job, which puts the old price back when it ends.
--  3. Cheaper-elsewhere alerts: when another seller lists the same item (same match_key) for
--     less, the seller is told. Nothing changes a price automatically in response, so sellers'
--     prices are never set by one another's (a competition-law concern with automatic matching).

CREATE TABLE price_rules (
  product_id text PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  floor_zmw numeric(12,2) CHECK (floor_zmw > 0),
  ceiling_zmw numeric(12,2) CHECK (ceiling_zmw > 0),
  alert_cheaper boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint REFERENCES users(id) ON DELETE SET NULL,
  CHECK (floor_zmw IS NULL OR ceiling_zmw IS NULL OR floor_zmw <= ceiling_zmw)
);

CREATE TABLE price_schedules (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id text NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  price_zmw numeric(12,2) NOT NULL CHECK (price_zmw > 0),
  starts_on date NOT NULL,
  ends_on date,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'active', 'done', 'cancelled')),
  restore_zmw numeric(12,2),
  created_by bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);
CREATE INDEX price_schedules_due_idx ON price_schedules (status, starts_on);
CREATE INDEX price_schedules_product_idx ON price_schedules (product_id);

CREATE TABLE price_alerts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id text NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  rival_product_id text NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  rival_price_zmw numeric(12,2) NOT NULL,
  own_price_zmw numeric(12,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  dismissed_at timestamptz
);
CREATE INDEX price_alerts_product_idx ON price_alerts (product_id) WHERE dismissed_at IS NULL;

-- Read and changed only through the functions below
ALTER TABLE price_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read price rules" ON price_rules FOR SELECT TO authenticated USING (app.is_staff());
CREATE POLICY "Staff read price schedules" ON price_schedules FOR SELECT TO authenticated USING (app.is_staff());
CREATE POLICY "Staff read price alerts" ON price_alerts FOR SELECT TO authenticated USING (app.is_staff());
GRANT SELECT ON price_rules, price_schedules, price_alerts TO authenticated;

-- ---------- 1. Limits hold for every price change ----------
CREATE FUNCTION app.keep_price_in_limits() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r price_rules;
BEGIN
  IF NEW.price_zmw IS NOT DISTINCT FROM OLD.price_zmw THEN RETURN NEW; END IF;
  SELECT * INTO r FROM price_rules WHERE product_id = NEW.id;
  IF r.product_id IS NOT NULL AND ((r.floor_zmw IS NOT NULL AND NEW.price_zmw < r.floor_zmw) OR (r.ceiling_zmw IS NOT NULL AND NEW.price_zmw > r.ceiling_zmw)) THEN
    RAISE EXCEPTION 'K% is outside your price limits for this product (K% to K%). Change the limits first if you meant it.',
      NEW.price_zmw, coalesce(r.floor_zmw::text, '0'), coalesce(r.ceiling_zmw::text, 'no maximum') USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER products_price_limits BEFORE UPDATE OF price_zmw ON products FOR EACH ROW EXECUTE FUNCTION app.keep_price_in_limits();

-- The seller (or team member with the listings role) who may manage this product's price
CREATE FUNCTION app.can_price(pid text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT app.seller_can((SELECT seller_id FROM products WHERE id = pid), 'listings')
$$;
REVOKE ALL ON FUNCTION app.can_price(text) FROM PUBLIC, anon, authenticated;

-- A store's products with their price rules, schedules and open alerts
CREATE FUNCTION public.seller_price_rules(store_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app.seller_can(store_id, 'listings') THEN RAISE EXCEPTION 'Your store role doesn''t include listings' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'status', p.status, 'price', p.price_zmw,
      'floor', r.floor_zmw, 'ceiling', r.ceiling_zmw, 'alert_cheaper', coalesce(r.alert_cheaper, true),
      'schedules', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'price', s.price_zmw, 'starts_on', s.starts_on, 'ends_on', s.ends_on, 'status', s.status) ORDER BY s.starts_on), '[]')
        FROM price_schedules s WHERE s.product_id = p.id AND s.status IN ('scheduled', 'active')),
      'alerts', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'rival_product_id', a.rival_product_id, 'rival_price', a.rival_price_zmw,
          'own_price', a.own_price_zmw, 'at', a.created_at) ORDER BY a.created_at DESC), '[]')
        FROM price_alerts a WHERE a.product_id = p.id AND a.dismissed_at IS NULL)) ORDER BY p.title), '[]')
    FROM (SELECT * FROM products WHERE seller_id = store_id AND status <> 'removed' ORDER BY title LIMIT 200) p
    LEFT JOIN price_rules r ON r.product_id = p.id);
END $$;

CREATE FUNCTION public.seller_set_price_rule(pid text, lowest numeric, highest numeric, alert_cheaper boolean DEFAULT true) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE price numeric;
BEGIN
  IF NOT app.can_price(pid) THEN RAISE EXCEPTION 'Your store role doesn''t include listings' USING ERRCODE = '42501'; END IF;
  IF lowest IS NOT NULL AND lowest <= 0 OR highest IS NOT NULL AND highest <= 0 THEN RAISE EXCEPTION 'Limits must be more than K0'; END IF;
  IF lowest IS NOT NULL AND highest IS NOT NULL AND lowest > highest THEN RAISE EXCEPTION 'The lowest price can''t be more than the highest'; END IF;
  SELECT price_zmw INTO price FROM products WHERE id = pid;
  IF lowest IS NOT NULL AND price < lowest OR highest IS NOT NULL AND price > highest THEN
    RAISE EXCEPTION 'Your current price, K%, is outside those limits. Change the price first, or widen the limits.', price;
  END IF;
  IF EXISTS (SELECT 1 FROM price_schedules WHERE product_id = pid AND status IN ('scheduled', 'active')
      AND (lowest IS NOT NULL AND price_zmw < lowest OR highest IS NOT NULL AND price_zmw > highest)) THEN
    RAISE EXCEPTION 'A scheduled price is outside those limits. Cancel it first, or widen the limits.';
  END IF;
  INSERT INTO price_rules (product_id, floor_zmw, ceiling_zmw, alert_cheaper, updated_by)
    VALUES (pid, lowest, highest, coalesce(alert_cheaper, true), app.user_id())
  ON CONFLICT (product_id) DO UPDATE SET floor_zmw = EXCLUDED.floor_zmw, ceiling_zmw = EXCLUDED.ceiling_zmw,
    alert_cheaper = EXCLUDED.alert_cheaper, updated_at = now(), updated_by = EXCLUDED.updated_by;
END $$;

-- ---------- 2. Scheduled prices ----------
CREATE FUNCTION public.seller_schedule_price(pid text, new_price numeric, starts date, ends date DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r price_rules; today date := (now() AT TIME ZONE 'Africa/Lusaka')::date; sid bigint;
BEGIN
  IF NOT app.can_price(pid) THEN RAISE EXCEPTION 'Your store role doesn''t include listings' USING ERRCODE = '42501'; END IF;
  IF new_price IS NULL OR new_price <= 0 THEN RAISE EXCEPTION 'Enter a price above K0'; END IF;
  IF starts IS NULL OR starts <= today THEN RAISE EXCEPTION 'Start from tomorrow or later. To change the price today, edit the listing.'; END IF;
  IF starts > today + 90 THEN RAISE EXCEPTION 'Schedule up to 90 days ahead'; END IF;
  IF ends IS NOT NULL AND ends < starts THEN RAISE EXCEPTION 'The end date can''t be before the start date'; END IF;
  SELECT * INTO r FROM price_rules WHERE product_id = pid;
  IF r.floor_zmw IS NOT NULL AND new_price < r.floor_zmw OR r.ceiling_zmw IS NOT NULL AND new_price > r.ceiling_zmw THEN
    RAISE EXCEPTION 'K% is outside your price limits for this product', new_price;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('price-schedule:' || pid));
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

-- Cancelling a running one puts the old price back, if the price hasn't been changed since
CREATE FUNCTION public.seller_cancel_price_schedule(schedule_id bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s price_schedules;
BEGIN
  SELECT * INTO s FROM price_schedules WHERE id = schedule_id FOR UPDATE;
  IF s.id IS NULL OR NOT app.can_price(s.product_id) THEN RAISE EXCEPTION 'No scheduled price % for your store', schedule_id; END IF;
  IF s.status NOT IN ('scheduled', 'active') THEN RAISE EXCEPTION 'That scheduled price has already ended'; END IF;
  IF s.status = 'active' AND s.restore_zmw IS NOT NULL THEN
    UPDATE products SET price_zmw = s.restore_zmw WHERE id = s.product_id AND price_zmw = s.price_zmw;
  END IF;
  UPDATE price_schedules SET status = 'cancelled' WHERE id = s.id;
END $$;

-- Run by daily-jobs: start what's due today, end what finished yesterday
CREATE FUNCTION app.apply_price_schedules() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s price_schedules; today date := (now() AT TIME ZONE 'Africa/Lusaka')::date; n integer := 0;
BEGIN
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
    BEGIN
      UPDATE price_schedules SET restore_zmw = (SELECT price_zmw FROM products WHERE id = s.product_id), status = 'active' WHERE id = s.id;
      UPDATE products SET price_zmw = s.price_zmw WHERE id = s.product_id;
      IF s.ends_on IS NULL THEN UPDATE price_schedules SET status = 'done' WHERE id = s.id; END IF;   -- a lasting change
      n := n + 1;
    EXCEPTION WHEN raise_exception THEN
      UPDATE price_schedules SET status = 'cancelled' WHERE id = s.id;   -- now outside the limits
    END;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION app.apply_price_schedules() FROM PUBLIC, anon, authenticated;

-- ---------- 3. Cheaper-elsewhere alerts ----------
-- Run by daily-jobs. One open alert per product; a new one only when the cheapest rival price changes.
CREATE FUNCTION app.check_rival_prices() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  WITH mine AS (
    SELECT p.id, p.price_zmw, p.match_key, p.seller_id FROM products p
    LEFT JOIN price_rules r ON r.product_id = p.id
    WHERE p.status = 'active' AND p.match_key IS NOT NULL AND btrim(p.match_key) <> '' AND coalesce(r.alert_cheaper, true)
  ), cheapest AS (
    SELECT DISTINCT ON (m.id) m.id, m.price_zmw AS own, o.id AS rival, o.price_zmw AS rival_price
    FROM mine m JOIN products o ON o.match_key = m.match_key AND o.seller_id <> m.seller_id AND o.status = 'active' AND o.price_zmw < m.price_zmw
    ORDER BY m.id, o.price_zmw, o.id
  ), fresh AS (
    SELECT c.* FROM cheapest c
    WHERE NOT EXISTS (SELECT 1 FROM price_alerts a WHERE a.product_id = c.id AND a.rival_product_id = c.rival AND a.rival_price_zmw = c.rival_price AND a.own_price_zmw = c.own)
  ), closed AS (
    UPDATE price_alerts a SET dismissed_at = now() FROM fresh f WHERE a.product_id = f.id AND a.dismissed_at IS NULL RETURNING a.id
  )
  INSERT INTO price_alerts (product_id, rival_product_id, rival_price_zmw, own_price_zmw) SELECT id, rival, rival_price, own FROM fresh;
  GET DIAGNOSTICS n = ROW_COUNT;
  -- Alerts that no longer hold (the seller matched it, or the rival went up or away) close themselves
  UPDATE price_alerts a SET dismissed_at = now()
  WHERE a.dismissed_at IS NULL AND NOT EXISTS (SELECT 1 FROM products p JOIN products o ON o.id = a.rival_product_id
    WHERE p.id = a.product_id AND p.status = 'active' AND o.status = 'active' AND o.price_zmw < p.price_zmw);
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION app.check_rival_prices() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.seller_dismiss_price_alert(alert_id bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE price_alerts SET dismissed_at = now() WHERE id = alert_id AND dismissed_at IS NULL AND app.can_price(product_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'No open price alert % for your store', alert_id; END IF;
END $$;

REVOKE ALL ON FUNCTION public.seller_price_rules(text), public.seller_set_price_rule(text, numeric, numeric, boolean),
  public.seller_schedule_price(text, numeric, date, date), public.seller_cancel_price_schedule(bigint), public.seller_dismiss_price_alert(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_price_rules(text), public.seller_set_price_rule(text, numeric, numeric, boolean),
  public.seller_schedule_price(text, numeric, date, date), public.seller_cancel_price_schedule(bigint), public.seller_dismiss_price_alert(bigint) TO authenticated;

-- ---------- Retention: dismissed alerts go after 90 days ----------
CREATE OR REPLACE FUNCTION app.purge_expired() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer := 0; k integer;
BEGIN
  DELETE FROM delivery_quotes WHERE expires_at < now() - interval '7 days';
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  DELETE FROM notifications WHERE status IN ('sent', 'failed', 'skipped') AND created_at < now() - interval '180 days';
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  DELETE FROM ai_requests WHERE created_at < now() - interval '90 days';
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  DELETE FROM buyer_contact_views WHERE viewed_at < now() - interval '365 days';
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  UPDATE orders SET track_token = NULL WHERE track_token IS NOT NULL AND NOT app.tracking_open(orders);
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  DELETE FROM price_alerts WHERE dismissed_at < now() - interval '90 days';
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION app.purge_expired() FROM PUBLIC, anon, authenticated;
