-- 045: statistics and analytics for the admin panel.
--
-- 1. Analytics areas, and which staff roles may see each. The owner sees every area and decides
--    the others (staff_set_analytics_access); the server checks it on every request.
-- 2. Monthly targets (finance), shown against actual figures.
-- 3. Saved views: each staff member's own filters and layout.
-- 4. staff_analytics(area, from, to, filters): every figure for one area, worked out here from
--    the shop's own records, with the same-length period before for comparison. Nothing is
--    estimated; anything the database doesn't hold (visits, devices, costs, server load) comes
--    back as a named source that still needs connecting.
--
-- Money: "sales" (gross merchandise value) is what buyers were charged for orders that weren't
-- cancelled: the order total plus delivery, on the date the order was placed in the chosen time
-- zone (Africa/Lusaka unless another is asked for). KPI definitions are in ANALYTICS.md.
BEGIN;

-- ---------- 1. Areas and access ----------
CREATE FUNCTION app.analytics_areas() RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT ARRAY['overview', 'sales', 'finance', 'products', 'orders', 'customers', 'support', 'marketing',
    'geography', 'traffic', 'system', 'security', 'data_quality']
$$;

CREATE TABLE analytics_access (
  area       text PRIMARY KEY CHECK (area = ANY (app.analytics_areas())),
  roles      text[] NOT NULL DEFAULT '{}' CHECK (roles <@ ARRAY['operations', 'support', 'catalogue', 'finance']),
  updated_by bigint REFERENCES users (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE analytics_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON analytics_access FROM PUBLIC, anon, authenticated;
-- Starting access, by the work each role does. Security stays with the owner until shared.
INSERT INTO analytics_access (area, roles) VALUES
  ('overview', ARRAY['operations', 'finance']),
  ('sales', ARRAY['operations', 'finance']),
  ('finance', ARRAY['finance']),
  ('products', ARRAY['operations', 'catalogue', 'finance']),
  ('orders', ARRAY['operations']),
  ('customers', ARRAY['operations', 'finance']),
  ('support', ARRAY['operations', 'support']),
  ('marketing', ARRAY['catalogue', 'finance']),
  ('geography', ARRAY['operations', 'finance']),
  ('traffic', ARRAY['operations', 'catalogue', 'finance']),
  ('system', ARRAY['operations']),
  ('security', ARRAY[]::text[]),
  ('data_quality', ARRAY['operations', 'catalogue']);

CREATE FUNCTION app.analytics_can(p_area text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT app.is_staff() AND EXISTS (
    SELECT 1 FROM staff_roles r WHERE r.user_id = app.user_id()
      AND (r.role = 'owner' OR r.role = ANY (coalesce((SELECT roles FROM analytics_access WHERE area = p_area), '{}'))))
$$;
REVOKE ALL ON FUNCTION app.analytics_areas(), app.analytics_can(text) FROM PUBLIC, anon, authenticated;

-- The areas this staff member may open, and for the owner the whole table to change
CREATE FUNCTION public.staff_analytics_access() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app.is_staff() THEN RAISE EXCEPTION 'Staff only' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'areas', (SELECT coalesce(jsonb_agg(a ORDER BY o), '[]') FROM unnest(app.analytics_areas()) WITH ORDINALITY AS t(a, o) WHERE app.analytics_can(a)),
    'owner', app.has_role('owner'),
    'matrix', CASE WHEN app.has_role('owner') THEN (SELECT jsonb_agg(jsonb_build_object('area', x.area, 'roles', to_jsonb(x.roles), 'updated_at', x.updated_at) ORDER BY o)
      FROM unnest(app.analytics_areas()) WITH ORDINALITY AS t(a, o) JOIN analytics_access x ON x.area = t.a) END);
END $$;

-- Owner only (set_analytics_access isn't given to any role in app.action_roles)
CREATE FUNCTION public.staff_set_analytics_access(p_area text, p_roles text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_roles text[] := (SELECT coalesce(array_agg(DISTINCT r ORDER BY r), '{}') FROM unnest(coalesce(p_roles, '{}')) r);
BEGIN
  IF p_area IS NULL OR NOT p_area = ANY (app.analytics_areas()) THEN RAISE EXCEPTION 'Unknown analytics area'; END IF;
  IF NOT v_roles <@ ARRAY['operations', 'support', 'catalogue', 'finance'] THEN RAISE EXCEPTION 'Choose from operations, support, catalogue and finance'; END IF;
  PERFORM app.staff_only('set_analytics_access', p_area, jsonb_build_object('roles', to_jsonb(v_roles)));
  UPDATE analytics_access SET roles = v_roles, updated_by = app.user_id(), updated_at = now() WHERE area = p_area;
END $$;

-- ---------- 2. Targets ----------
CREATE TABLE analytics_targets (
  metric     text NOT NULL CHECK (metric IN ('sales', 'orders', 'new_customers')),
  month      date NOT NULL CHECK (month = date_trunc('month', month)::date),
  target     numeric(14,2) NOT NULL CHECK (target > 0 AND target < 1e12),
  set_by     bigint REFERENCES users (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (metric, month)
);
ALTER TABLE analytics_targets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON analytics_targets FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app.action_roles(p_action text) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN p_action IN ('order_step', 'decide_cancellation', 'set_delivery_fee', 'save_delivery_rate', 'delete_delivery_rate',
      'set_delivery_settings', 'review_rider_application', 'retry_notification') THEN ARRAY['operations']
    WHEN p_action IN ('decide_complaint', 'decide_return', 'assign support case', 'hide_review', 'hide_question') THEN ARRAY['support']
    WHEN p_action IN ('moderate_listing', 'verify_seller', 'review_seller_application', 'approve_seller_application', 'save_voucher', 'decide_listing_report') THEN ARRAY['catalogue']
    WHEN p_action IN ('close_payment_attempt', 'mark_payouts_paid', 'set_analytics_target') THEN ARRAY['finance']
    ELSE ARRAY[]::text[] END
$$;
REVOKE ALL ON FUNCTION app.action_roles(text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.staff_set_analytics_target(p_metric text, p_month date, p_target numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_month date := date_trunc('month', p_month)::date;
BEGIN
  IF p_metric NOT IN ('sales', 'orders', 'new_customers') THEN RAISE EXCEPTION 'Choose sales, orders or new customers'; END IF;
  IF p_month IS NULL OR v_month < date '2020-01-01' OR v_month > date_trunc('month', now() + interval '3 years')::date THEN RAISE EXCEPTION 'Choose a month from 2020 to three years ahead'; END IF;
  IF p_target IS NOT NULL AND NOT (p_target > 0 AND p_target < 1e12) THEN RAISE EXCEPTION 'A target is a positive number'; END IF;
  PERFORM app.staff_only('set_analytics_target', p_metric || ' ' || to_char(v_month, 'YYYY-MM'), jsonb_build_object('target', p_target));
  IF p_target IS NULL THEN DELETE FROM analytics_targets WHERE metric = p_metric AND month = v_month;
  ELSE
    INSERT INTO analytics_targets (metric, month, target, set_by) VALUES (p_metric, v_month, round(p_target, 2), app.user_id())
    ON CONFLICT (metric, month) DO UPDATE SET target = EXCLUDED.target, set_by = EXCLUDED.set_by, updated_at = now();
  END IF;
END $$;

CREATE FUNCTION public.staff_analytics_targets() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT (app.analytics_can('overview') OR app.has_role('finance')) THEN RAISE EXCEPTION 'Your staff role doesn''t show targets' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('metric', metric, 'month', month, 'target', target) ORDER BY month DESC, metric), '[]')
    FROM analytics_targets WHERE month >= date_trunc('month', now() - interval '2 years')::date);
END $$;

-- ---------- 3. Saved views ----------
CREATE TABLE analytics_views (
  id         bigserial PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  config     jsonb NOT NULL CHECK (jsonb_typeof(config) = 'object' AND pg_column_size(config) <= 4096),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);
ALTER TABLE analytics_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON analytics_views FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.staff_analytics_views() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app.is_staff() THEN RAISE EXCEPTION 'Staff only' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'config', config, 'created_at', created_at) ORDER BY name), '[]')
    FROM analytics_views WHERE user_id = app.user_id());
END $$;
CREATE FUNCTION public.staff_save_analytics_view(p_name text, p_config jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id bigint;
BEGIN
  IF NOT app.is_staff() THEN RAISE EXCEPTION 'Staff only' USING ERRCODE = '42501'; END IF;
  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' OR pg_column_size(p_config) > 4096 THEN RAISE EXCEPTION 'A saved view is a small set of settings'; END IF;
  IF (SELECT count(*) FROM analytics_views WHERE user_id = app.user_id() AND name <> btrim(coalesce(p_name, ''))) >= 20 THEN RAISE EXCEPTION 'Keep to 20 saved views; delete one first'; END IF;
  INSERT INTO analytics_views (user_id, name, config) VALUES (app.user_id(), btrim(coalesce(p_name, '')), p_config)
  ON CONFLICT (user_id, name) DO UPDATE SET config = EXCLUDED.config RETURNING id INTO v_id;
  RETURN v_id;
END $$;
CREATE FUNCTION public.staff_delete_analytics_view(p_id bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app.is_staff() THEN RAISE EXCEPTION 'Staff only' USING ERRCODE = '42501'; END IF;
  DELETE FROM analytics_views WHERE id = p_id AND user_id = app.user_id();
END $$;

-- ---------- 4. Figures ----------
CREATE INDEX IF NOT EXISTS orders_created_idx ON orders (created_at);
CREATE INDEX IF NOT EXISTS payments_created_idx ON payments (created_at);
CREATE INDEX IF NOT EXISTS users_created_idx ON users (created_at);
CREATE INDEX IF NOT EXISTS notifications_created_idx ON notifications (created_at);

-- Orders placed in [p_start, p_end), with the local date and the filters applied. The buyer is
-- the account, or for a guest the digits of the phone number, so each person counts once.
CREATE FUNCTION app.analytics_orders(p_start timestamptz, p_end timestamptz, p_tz text, p_f jsonb)
RETURNS TABLE (id bigint, ref text, buyer text, user_id bigint, status text, created_at timestamptz, d date, local_ts timestamp,
  amount numeric, subtotal numeric, discount numeric, delivery numeric, vat numeric, paid numeric, payment_method text,
  fulfilment text, province_id text, town text, voucher_code text, dispatched_at timestamptz, delivered_at timestamptz, payment_plan text)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT o.id, o.ref, coalesce('u' || o.user_id, 'p' || nullif(regexp_replace(coalesce(o.recipient_phone, ''), '\D', '', 'g'), ''), 'o' || o.id),
    o.user_id, o.status, o.created_at, (o.created_at AT TIME ZONE p_tz)::date, o.created_at AT TIME ZONE p_tz,
    o.total_zmw + coalesce(o.delivery_zmw, 0), o.subtotal_zmw, coalesce(o.discount_zmw, 0), coalesce(o.delivery_zmw, 0), coalesce(o.vat_zmw, 0),
    coalesce(o.paid_zmw, 0), coalesce(nullif(o.payment_method, ''), 'not chosen'), coalesce(o.fulfilment, 'delivery'),
    coalesce(o.buyer_province_id, (SELECT t.province_id FROM towns t WHERE t.name = o.buyer_town LIMIT 1)), o.buyer_town, o.voucher_code,
    o.dispatched_at, o.delivered_at, coalesce(o.payment_plan, 'full')
  FROM orders o
  WHERE o.created_at >= p_start AND o.created_at < p_end
    AND (p_f ->> 'payment_method' IS NULL OR coalesce(nullif(o.payment_method, ''), 'not chosen') = p_f ->> 'payment_method')
    AND (p_f ->> 'fulfilment' IS NULL OR coalesce(o.fulfilment, 'delivery') = p_f ->> 'fulfilment')
    AND (p_f ->> 'province' IS NULL OR coalesce(o.buyer_province_id, (SELECT t.province_id FROM towns t WHERE t.name = o.buyer_town LIMIT 1)) = p_f ->> 'province')
    AND (p_f ->> 'department' IS NULL OR EXISTS (SELECT 1 FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = o.id AND p.department_id = p_f ->> 'department'))
    AND (p_f ->> 'seller' IS NULL OR EXISTS (SELECT 1 FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = o.id AND p.seller_id = p_f ->> 'seller'))
$$;
REVOKE ALL ON FUNCTION app.analytics_orders(timestamptz, timestamptz, text, jsonb) FROM PUBLIC, anon, authenticated;

-- Summary statistics of a list of numbers, for box plots and tables
CREATE FUNCTION app.analytics_stats(p numeric[]) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN count(v) = 0 THEN jsonb_build_object('n', 0) ELSE jsonb_build_object('n', count(v),
    'min', min(v), 'q1', round(percentile_cont(0.25) WITHIN GROUP (ORDER BY v)::numeric, 2),
    'median', round(percentile_cont(0.5) WITHIN GROUP (ORDER BY v)::numeric, 2),
    'q3', round(percentile_cont(0.75) WITHIN GROUP (ORDER BY v)::numeric, 2), 'p90', round(percentile_cont(0.9) WITHIN GROUP (ORDER BY v)::numeric, 2),
    'max', max(v), 'mean', round(avg(v), 2), 'stddev', round(coalesce(stddev_samp(v), 0), 2),
    'mode', (SELECT m FROM unnest(p) m GROUP BY m ORDER BY count(*) DESC, m LIMIT 1)) END
  FROM unnest(p) v
$$;
REVOKE ALL ON FUNCTION app.analytics_stats(numeric[]) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.staff_analytics(p_area text, p_from date, p_to date, p_filters jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  f jsonb := coalesce(p_filters, '{}');
  v_tz text := coalesce(nullif(p_filters ->> 'tz', ''), 'Africa/Lusaka');
  v_today date; v_days int; v_unit text; v_start timestamptz; v_end timestamptz; v_pfrom date; v_pstart timestamptz;
  k text; r jsonb; v_n int; v_events jsonb;
BEGIN
  IF p_area IS NULL OR NOT p_area = ANY (app.analytics_areas()) THEN RAISE EXCEPTION 'Unknown analytics area'; END IF;
  IF NOT app.analytics_can(p_area) THEN RAISE EXCEPTION 'Your staff role doesn''t show this area' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(f) <> 'object' THEN RAISE EXCEPTION 'Filters are a set of names and values'; END IF;
  FOR k IN SELECT jsonb_object_keys(f) LOOP
    IF k NOT IN ('tz', 'province', 'department', 'payment_method', 'fulfilment', 'seller') THEN RAISE EXCEPTION 'Unknown filter %', k; END IF;
    IF k <> 'tz' AND (jsonb_typeof(f -> k) <> 'string' OR (f ->> k) !~ '^[a-z0-9_ -]{1,40}$') THEN RAISE EXCEPTION 'Check the % filter', k; END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = v_tz) THEN RAISE EXCEPTION 'Unknown time zone'; END IF;
  f := f - 'tz';
  v_today := (now() AT TIME ZONE v_tz)::date;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN RAISE EXCEPTION 'Choose a start date on or before the end date'; END IF;
  IF p_to > v_today THEN RAISE EXCEPTION 'The end date can''t be in the future'; END IF;
  v_days := p_to - p_from + 1;
  IF v_days > 1830 THEN RAISE EXCEPTION 'Choose five years or less'; END IF;
  v_unit := CASE WHEN v_days <= 92 THEN 'day' WHEN v_days <= 731 THEN 'week' ELSE 'month' END;
  v_start := p_from::timestamp AT TIME ZONE v_tz; v_end := (p_to + 1)::timestamp AT TIME ZONE v_tz;
  v_pfrom := p_from - v_days; v_pstart := v_pfrom::timestamp AT TIME ZONE v_tz;

  IF p_area = 'overview' THEN
    WITH cur AS (SELECT * FROM app.analytics_orders(v_start, v_end, v_tz, f)),
      pre AS (SELECT * FROM app.analytics_orders(v_pstart, v_start, v_tz, f)),
      firsts AS (SELECT buyer, min(created_at) AS first_at FROM app.analytics_orders('-infinity', v_end, v_tz, '{}') WHERE status <> 'cancelled' GROUP BY buyer),
      k AS (
        SELECT 'cur' AS p, count(*) FILTER (WHERE status <> 'cancelled') AS orders, coalesce(sum(amount) FILTER (WHERE status <> 'cancelled'), 0) AS sales,
          count(*) FILTER (WHERE status = 'cancelled') AS cancelled, count(*) AS placed,
          count(DISTINCT buyer) FILTER (WHERE status <> 'cancelled') AS buyers,
          count(DISTINCT buyer) FILTER (WHERE status <> 'cancelled' AND buyer IN (SELECT buyer FROM firsts WHERE first_at >= v_start)) AS new_buyers,
          coalesce(sum(paid), 0) AS collected, coalesce(sum(discount) FILTER (WHERE status <> 'cancelled'), 0) AS discounts
        FROM cur
        UNION ALL
        SELECT 'pre', count(*) FILTER (WHERE status <> 'cancelled'), coalesce(sum(amount) FILTER (WHERE status <> 'cancelled'), 0),
          count(*) FILTER (WHERE status = 'cancelled'), count(*), count(DISTINCT buyer) FILTER (WHERE status <> 'cancelled'),
          count(DISTINCT buyer) FILTER (WHERE status <> 'cancelled' AND buyer IN (SELECT buyer FROM firsts WHERE first_at >= v_pstart AND first_at < v_start)),
          coalesce(sum(paid), 0), coalesce(sum(discount) FILTER (WHERE status <> 'cancelled'), 0)
        FROM pre),
      items AS (SELECT sum(i.quantity) FILTER (WHERE c.created_at >= v_start) AS cur, sum(i.quantity) FILTER (WHERE c.created_at < v_start) AS pre
        FROM order_items i JOIN (SELECT id, created_at FROM cur WHERE status <> 'cancelled' UNION ALL SELECT id, created_at FROM pre WHERE status <> 'cancelled') c ON c.id = i.order_id),
      refunds AS (SELECT coalesce(sum(amount_zmw) FILTER (WHERE created_at >= v_start), 0) AS cur, coalesce(sum(amount_zmw) FILTER (WHERE created_at < v_start), 0) AS pre
        FROM refund_events WHERE created_at >= v_pstart AND created_at < v_end),
      commission AS (SELECT coalesce(sum(sp.commission_zmw) FILTER (WHERE sp.created_at >= v_start), 0) AS cur, coalesce(sum(sp.commission_zmw) FILTER (WHERE sp.created_at < v_start), 0) AS pre
        FROM seller_payouts sp WHERE sp.status <> 'cancelled' AND sp.created_at >= v_pstart AND sp.created_at < v_end),
      signups AS (SELECT count(*) FILTER (WHERE created_at >= v_start) AS cur, count(*) FILTER (WHERE created_at < v_start) AS pre
        FROM users WHERE created_at >= v_pstart AND created_at < v_end AND NOT is_staff),
      late AS (SELECT count(*) FILTER (WHERE op.latest_date IS NOT NULL) AS promised,
          count(*) FILTER (WHERE op.latest_date IS NOT NULL AND ((o.delivered_at AT TIME ZONE v_tz)::date > op.latest_date OR (o.delivered_at IS NULL AND o.status <> 'cancelled' AND op.latest_date < v_today))) AS late
        FROM order_parcels op JOIN cur o ON o.id = op.order_id),
      series AS (SELECT date_trunc(v_unit, g)::date AS b FROM generate_series(p_from, p_to, interval '1 day') g GROUP BY 1)
    SELECT jsonb_build_object(
      'kpis', jsonb_build_object(
        'sales', jsonb_build_object('cur', c.sales, 'pre', p.sales),
        'orders', jsonb_build_object('cur', c.orders, 'pre', p.orders),
        'aov', jsonb_build_object('cur', CASE WHEN c.orders > 0 THEN round(c.sales / c.orders, 2) END, 'pre', CASE WHEN p.orders > 0 THEN round(p.sales / p.orders, 2) END),
        'items', jsonb_build_object('cur', coalesce((SELECT cur FROM items), 0), 'pre', coalesce((SELECT pre FROM items), 0)),
        'buyers', jsonb_build_object('cur', c.buyers, 'pre', p.buyers),
        'new_buyers', jsonb_build_object('cur', c.new_buyers, 'pre', p.new_buyers),
        'returning_buyers', jsonb_build_object('cur', c.buyers - c.new_buyers, 'pre', p.buyers - p.new_buyers),
        'cancel_rate', jsonb_build_object('cur', CASE WHEN c.placed > 0 THEN round(100.0 * c.cancelled / c.placed, 1) END, 'pre', CASE WHEN p.placed > 0 THEN round(100.0 * p.cancelled / p.placed, 1) END),
        'collected', jsonb_build_object('cur', c.collected, 'pre', p.collected),
        'refunds', jsonb_build_object('cur', (SELECT cur FROM refunds), 'pre', (SELECT pre FROM refunds)),
        'net_sales', jsonb_build_object('cur', c.sales - (SELECT cur FROM refunds), 'pre', p.sales - (SELECT pre FROM refunds)),
        'commission', jsonb_build_object('cur', (SELECT cur FROM commission), 'pre', (SELECT pre FROM commission)),
        'signups', jsonb_build_object('cur', (SELECT cur FROM signups), 'pre', (SELECT pre FROM signups)),
        'on_time_rate', jsonb_build_object('cur', (SELECT CASE WHEN promised > 0 THEN round(100.0 * (promised - late) / promised, 1) END FROM late), 'pre', NULL)),
      'series', (SELECT jsonb_agg(jsonb_build_object('b', s.b,
          'sales', coalesce((SELECT sum(amount) FROM cur WHERE status <> 'cancelled' AND date_trunc(v_unit, d)::date = s.b), 0),
          'orders', (SELECT count(*) FROM cur WHERE status <> 'cancelled' AND date_trunc(v_unit, d)::date = s.b),
          'signups', (SELECT count(*) FROM users u WHERE NOT u.is_staff AND u.created_at >= v_start AND u.created_at < v_end AND date_trunc(v_unit, (u.created_at AT TIME ZONE v_tz)::date)::date = s.b)) ORDER BY s.b) FROM series s),
      'previous_series', (SELECT jsonb_agg(jsonb_build_object('b', s.b,
          'sales', coalesce((SELECT sum(amount) FROM pre WHERE status <> 'cancelled' AND date_trunc(v_unit, d + v_days)::date = s.b), 0),
          'orders', (SELECT count(*) FROM pre WHERE status <> 'cancelled' AND date_trunc(v_unit, d + v_days)::date = s.b)) ORDER BY s.b) FROM series s),
      'targets', (SELECT coalesce(jsonb_object_agg(metric, total), '{}') FROM (
          SELECT t.metric, round(sum(t.target * (least(p_to, (t.month + interval '1 month' - interval '1 day')::date) - greatest(p_from, t.month) + 1)
            / extract(day FROM t.month + interval '1 month' - interval '1 day')), 2) AS total
          FROM analytics_targets t WHERE t.month <= p_to AND (t.month + interval '1 month')::date > p_from GROUP BY t.metric) tt),
      'snapshot', jsonb_build_object(
        'registered_users', (SELECT count(*) FROM users WHERE NOT is_staff AND deleted_at IS NULL),
        'active_listings', (SELECT count(*) FROM products WHERE status = 'active'),
        'low_stock', (SELECT count(*) FROM products WHERE status = 'active' AND (stock_status = 'low' OR (stock_qty IS NOT NULL AND stock_qty BETWEEN 1 AND 5))),
        'out_of_stock', (SELECT count(*) FROM products WHERE status = 'active' AND stock_qty = 0),
        'to_confirm', (SELECT count(*) FROM orders WHERE status = 'placed'),
        'to_dispatch', (SELECT count(*) FROM orders WHERE status = 'confirmed'),
        'open_complaints', (SELECT count(*) FROM complaints WHERE status NOT IN ('resolved', 'closed')),
        'payments_to_check', (SELECT count(*) FROM payment_attempts WHERE state = 'unknown')))
    INTO r FROM k c, k p WHERE c.p = 'cur' AND p.p = 'pre';

  ELSIF p_area = 'sales' THEN
    WITH cur AS (SELECT * FROM app.analytics_orders(v_start, v_end, v_tz, f) WHERE status <> 'cancelled'),
      lines AS (SELECT i.product_id, i.quantity, cur.d, (i.unit_price_zmw + coalesce((SELECT sum(a.price_zmw) FROM order_item_addons a WHERE a.order_item_id = i.id), 0)) * i.quantity AS amt
        FROM order_items i JOIN cur ON cur.id = i.order_id),
      series AS (SELECT date_trunc(v_unit, g)::date AS b FROM generate_series(p_from, p_to, interval '1 day') g GROUP BY 1),
      ref AS (SELECT re.amount_zmw, (re.created_at AT TIME ZONE v_tz)::date AS d FROM refund_events re WHERE re.created_at >= v_start AND re.created_at < v_end)
    SELECT jsonb_build_object(
      'series', (SELECT jsonb_agg(jsonb_build_object('b', s.b,
          'sales', coalesce((SELECT sum(amount) FROM cur WHERE date_trunc(v_unit, d)::date = s.b), 0),
          'orders', (SELECT count(*) FROM cur WHERE date_trunc(v_unit, d)::date = s.b),
          'discounts', coalesce((SELECT sum(discount) FROM cur WHERE date_trunc(v_unit, d)::date = s.b), 0),
          'delivery', coalesce((SELECT sum(delivery) FROM cur WHERE date_trunc(v_unit, d)::date = s.b), 0),
          'refunds', coalesce((SELECT sum(amount_zmw) FROM ref WHERE date_trunc(v_unit, d)::date = s.b), 0)) ORDER BY s.b) FROM series s),
      'daily', (SELECT coalesce(jsonb_agg(jsonb_build_object('d', d, 'sales', s, 'orders', n) ORDER BY d), '[]') FROM (SELECT d, sum(amount) AS s, count(*) AS n FROM cur GROUP BY d) x),
      'waterfall', jsonb_build_object('items', coalesce((SELECT sum(subtotal) FROM cur), 0), 'discounts', coalesce((SELECT sum(discount) FROM cur), 0),
        'vat_added', coalesce((SELECT sum(vat) FROM cur JOIN orders o USING (id) WHERE o.vat_included = false), 0),
        'delivery', coalesce((SELECT sum(delivery) FROM cur), 0), 'refunds', coalesce((SELECT sum(amount_zmw) FROM ref), 0)),
      'departments', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'sales', t.sales, 'units', t.units) ORDER BY t.sales DESC), '[]')
        FROM (SELECT dp.id, dp.name, sum(l.amt) AS sales, sum(l.quantity) AS units FROM lines l JOIN products pr ON pr.id = l.product_id JOIN departments dp ON dp.id = pr.department_id GROUP BY dp.id, dp.name) t),
      'products', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'units', t.units, 'sales', t.sales) ORDER BY t.sales DESC, t.id), '[]')
        FROM (SELECT l.product_id AS id, pr.title, sum(l.quantity) AS units, sum(l.amt) AS sales FROM lines l JOIN products pr ON pr.id = l.product_id GROUP BY 1, 2 ORDER BY 4 DESC, 1 LIMIT 20) t),
      'payment_methods', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', payment_method, 'orders', n, 'sales', s) ORDER BY s DESC), '[]') FROM (SELECT payment_method, count(*) AS n, sum(amount) AS s FROM cur GROUP BY 1) t),
      'fulfilment', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', fulfilment, 'orders', n, 'sales', s) ORDER BY s DESC), '[]') FROM (SELECT fulfilment, count(*) AS n, sum(amount) AS s FROM cur GROUP BY 1) t),
      'plans', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', payment_plan, 'orders', n, 'sales', s) ORDER BY s DESC), '[]') FROM (SELECT payment_plan, count(*) AS n, sum(amount) AS s FROM cur GROUP BY 1) t),
      'order_values', app.analytics_stats((SELECT array_agg(amount) FROM cur)),
      'histogram', (SELECT coalesce(jsonb_agg(jsonb_build_object('from', lo, 'to', hi, 'n', n) ORDER BY lo), '[]') FROM (
          SELECT b.lo, b.hi, count(cur.id) AS n FROM (VALUES (0, 100), (100, 250), (250, 500), (500, 1000), (1000, 2500), (2500, 5000), (5000, 10000), (10000, NULL)) b(lo, hi)
          LEFT JOIN cur ON cur.amount >= b.lo AND (b.hi IS NULL OR cur.amount < b.hi) GROUP BY b.lo, b.hi) t),
      'heatmap', (SELECT coalesce(jsonb_agg(jsonb_build_object('dow', dow, 'hour', h, 'n', n)), '[]') FROM (
          SELECT extract(isodow FROM local_ts)::int AS dow, extract(hour FROM local_ts)::int AS h, count(*) AS n FROM cur GROUP BY 1, 2) t),
      'items_sold', coalesce((SELECT sum(quantity) FROM lines), 0))
    INTO r;

  ELSIF p_area = 'finance' THEN
    WITH cur AS (SELECT * FROM app.analytics_orders(v_start, v_end, v_tz, f)),
      pay AS (SELECT pm.* FROM payments pm WHERE pm.created_at >= v_start AND pm.created_at < v_end),
      series AS (SELECT date_trunc(v_unit, g)::date AS b FROM generate_series(p_from, p_to, interval '1 day') g GROUP BY 1)
    SELECT jsonb_build_object(
      'payments', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', status, 'n', n, 'amount', a) ORDER BY a DESC), '[]') FROM (SELECT status, count(*) AS n, sum(amount_zmw) AS a FROM pay GROUP BY 1) t),
      'methods', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', m, 'n', n, 'amount', a) ORDER BY a DESC), '[]') FROM (SELECT coalesce(method, provider) AS m, count(*) AS n, sum(amount_zmw) AS a FROM pay WHERE status = 'paid' GROUP BY 1) t),
      'attempts', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', state, 'n', n, 'amount', a)), '[]') FROM (SELECT state, count(*) AS n, sum(amount_zmw) AS a FROM payment_attempts WHERE created_at >= v_start AND created_at < v_end GROUP BY 1) t),
      'outstanding', (SELECT jsonb_build_object('orders', count(*), 'amount', coalesce(sum(amount - paid), 0)) FROM cur WHERE status <> 'cancelled' AND paid < amount),
      'layby_outstanding', (SELECT jsonb_build_object('orders', count(*), 'amount', coalesce(sum(amount - paid), 0)) FROM cur WHERE status <> 'cancelled' AND payment_plan = 'layby' AND paid < amount),
      'refunds', (SELECT jsonb_build_object('n', count(*), 'amount', coalesce(sum(amount_zmw), 0)) FROM refund_events WHERE created_at >= v_start AND created_at < v_end),
      'vat', (SELECT coalesce(sum(vat), 0) FROM cur WHERE status <> 'cancelled'),
      'discounts', (SELECT coalesce(sum(discount), 0) FROM cur WHERE status <> 'cancelled'),
      'commission', (SELECT coalesce(sum(commission_zmw), 0) FROM seller_payouts WHERE status <> 'cancelled' AND created_at >= v_start AND created_at < v_end),
      'payouts', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', status, 'n', n, 'amount', a, 'commission', c)), '[]') FROM (
          SELECT status, count(*) AS n, sum(amount_zmw) AS a, sum(commission_zmw) AS c FROM seller_payouts WHERE created_at >= v_start AND created_at < v_end GROUP BY 1) t),
      'payouts_due_now', (SELECT jsonb_build_object('n', count(*), 'amount', coalesce(sum(amount_zmw), 0)) FROM seller_payouts WHERE status = 'due'),
      'series', (SELECT jsonb_agg(jsonb_build_object('b', s.b,
          'collected', coalesce((SELECT sum(amount_zmw) FROM pay WHERE status = 'paid' AND date_trunc(v_unit, (created_at AT TIME ZONE v_tz)::date)::date = s.b), 0),
          'refunded', coalesce((SELECT sum(amount_zmw) FROM refund_events re WHERE re.created_at >= v_start AND re.created_at < v_end AND date_trunc(v_unit, (re.created_at AT TIME ZONE v_tz)::date)::date = s.b), 0),
          'commission', coalesce((SELECT sum(commission_zmw) FROM seller_payouts sp WHERE sp.status <> 'cancelled' AND sp.created_at >= v_start AND sp.created_at < v_end AND date_trunc(v_unit, (sp.created_at AT TIME ZONE v_tz)::date)::date = s.b), 0)) ORDER BY s.b) FROM series s),
      'costs', jsonb_build_object('source', 'expenses', 'connected', false))
    INTO r;

  ELSIF p_area = 'products' THEN
    WITH sold AS (SELECT i.product_id, sum(i.quantity) AS units, sum(i.unit_price_zmw * i.quantity) AS sales, count(DISTINCT i.order_id) AS orders
        FROM order_items i JOIN app.analytics_orders(v_start, v_end, v_tz, f - 'department') o ON o.id = i.order_id AND o.status <> 'cancelled' GROUP BY 1),
      recent AS (SELECT DISTINCT i.product_id FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.status <> 'cancelled' AND o.created_at >= v_end - interval '90 days' AND o.created_at < v_end),
      pr AS (SELECT p.*, coalesce((SELECT sum(v.stock_qty) FROM product_variants v WHERE v.product_id = p.id AND v.active), p.stock_qty) AS units_on_hand
        FROM products p WHERE (f ->> 'department' IS NULL OR p.department_id = f ->> 'department') AND (f ->> 'seller' IS NULL OR p.seller_id = f ->> 'seller'))
    SELECT jsonb_build_object(
      'status', (SELECT coalesce(jsonb_object_agg(status, n), '{}') FROM (SELECT status, count(*) AS n FROM pr GROUP BY 1) t),
      'stock', jsonb_build_object(
        'in', (SELECT count(*) FROM pr WHERE status = 'active' AND coalesce(units_on_hand, 1) > 5 AND stock_status = 'in'),
        'low', (SELECT count(*) FROM pr WHERE status = 'active' AND (stock_status = 'low' OR units_on_hand BETWEEN 1 AND 5)),
        'out', (SELECT count(*) FROM pr WHERE status = 'active' AND units_on_hand = 0),
        'on_request', (SELECT count(*) FROM pr WHERE status = 'active' AND stock_status = 'request'),
        'units', (SELECT coalesce(sum(units_on_hand), 0) FROM pr WHERE status = 'active'),
        'value_at_price', (SELECT coalesce(sum(units_on_hand * price_zmw), 0) FROM pr WHERE status = 'active' AND units_on_hand IS NOT NULL)),
      'low_stock', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'units', units_on_hand, 'status', stock_status) ORDER BY units_on_hand NULLS LAST, id), '[]')
        FROM (SELECT * FROM pr WHERE status = 'active' AND (stock_status = 'low' OR units_on_hand BETWEEN 0 AND 5) ORDER BY units_on_hand NULLS LAST, id LIMIT 25) t),
      'departments', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'listings', d.n, 'units', d.units, 'sales', d.sales) ORDER BY d.sales DESC, d.n DESC), '[]') FROM (
          SELECT dp.id, dp.name, count(pr.id) FILTER (WHERE pr.status = 'active') AS n, coalesce(sum(s.units), 0) AS units, coalesce(sum(s.sales), 0) AS sales
          FROM departments dp LEFT JOIN pr ON pr.department_id = dp.id LEFT JOIN sold s ON s.product_id = pr.id GROUP BY dp.id, dp.name) d),
      'best', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', pr.id, 'title', pr.title, 'units', s.units, 'sales', s.sales, 'orders', s.orders) ORDER BY s.sales DESC, pr.id), '[]')
        FROM (SELECT * FROM sold ORDER BY sales DESC, product_id LIMIT 15) s JOIN pr ON pr.id = s.product_id),
      'slow', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'units', units_on_hand, 'added', added_on) ORDER BY units_on_hand DESC NULLS LAST, id), '[]') FROM (
          SELECT * FROM pr WHERE status = 'active' AND coalesce(units_on_hand, 0) > 0 AND id NOT IN (SELECT product_id FROM recent) AND created_at < v_end - interval '30 days'
          ORDER BY units_on_hand DESC NULLS LAST, id LIMIT 25) t),
      'unsold_count', (SELECT count(*) FROM pr WHERE status = 'active' AND id NOT IN (SELECT product_id FROM sold)),
      'ratings', jsonb_build_object(
        'distribution', (SELECT coalesce(jsonb_object_agg(rating, n), '{}') FROM (SELECT rv.rating, count(*) AS n FROM reviews rv JOIN pr ON pr.id = rv.product_id WHERE rv.status = 'published' GROUP BY 1) t),
        'average', (SELECT round(avg(rv.rating), 2) FROM reviews rv JOIN pr ON pr.id = rv.product_id WHERE rv.status = 'published'),
        'top', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'rating', average_rating, 'reviews', total_reviews_count) ORDER BY average_rating DESC, total_reviews_count DESC), '[]')
          FROM (SELECT * FROM pr WHERE total_reviews_count >= 3 ORDER BY average_rating DESC, total_reviews_count DESC LIMIT 10) t)),
      'returns', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'returns', n) ORDER BY n DESC), '[]') FROM (
          SELECT pr.id, pr.title, count(*) AS n FROM return_requests rr JOIN order_items i ON i.id = rr.order_item_id JOIN pr ON pr.id = i.product_id
          WHERE rr.requested_at >= v_start AND rr.requested_at < v_end GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 10) t),
      'sellers', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'listings', s.n, 'sales', s.sales, 'units', s.units) ORDER BY s.sales DESC), '[]') FROM (
          SELECT se.id, se.name, count(pr.id) FILTER (WHERE pr.status = 'active') AS n, coalesce(sum(so.sales), 0) AS sales, coalesce(sum(so.units), 0) AS units
          FROM sellers se JOIN pr ON pr.seller_id = se.id LEFT JOIN sold so ON so.product_id = pr.id GROUP BY se.id, se.name ORDER BY 4 DESC LIMIT 15) s),
      'alerts', jsonb_build_object(
        'back_in_stock', (SELECT count(*) FROM product_alerts WHERE kind = 'back_in_stock' AND notified_at IS NULL),
        'price_drop', (SELECT count(*) FROM product_alerts WHERE kind = 'price_drop' AND notified_at IS NULL),
        'rival_cheaper', (SELECT count(*) FROM price_alerts WHERE dismissed_at IS NULL)),
      'carts', jsonb_build_object('lines', (SELECT count(*) FROM cart_items), 'buyers', (SELECT count(DISTINCT user_id) FROM cart_items)),
      'views', jsonb_build_object('source', 'web_analytics', 'connected', false))
    INTO r;

  ELSIF p_area = 'orders' THEN
    WITH cur AS (SELECT * FROM app.analytics_orders(v_start, v_end, v_tz, f)),
      parcels AS (SELECT op.*, o.status AS order_status, o.delivered_at AS o_delivered FROM order_parcels op JOIN cur o ON o.id = op.order_id),
      series AS (SELECT date_trunc(v_unit, g)::date AS b FROM generate_series(p_from, p_to, interval '1 day') g GROUP BY 1)
    SELECT jsonb_build_object(
      'status', (SELECT coalesce(jsonb_object_agg(status, n), '{}') FROM (SELECT status, count(*) AS n FROM cur GROUP BY 1) t),
      'funnel', jsonb_build_object('placed', (SELECT count(*) FROM cur),
        'confirmed', (SELECT count(*) FROM cur WHERE status IN ('confirmed', 'dispatched', 'delivered')),
        'dispatched', (SELECT count(*) FROM cur WHERE status IN ('dispatched', 'delivered')),
        'delivered', (SELECT count(*) FROM cur WHERE status = 'delivered')),
      'series', (SELECT jsonb_agg(jsonb_build_object('b', s.b,
          'placed', (SELECT count(*) FROM cur WHERE status = 'placed' AND date_trunc(v_unit, d)::date = s.b),
          'confirmed', (SELECT count(*) FROM cur WHERE status = 'confirmed' AND date_trunc(v_unit, d)::date = s.b),
          'dispatched', (SELECT count(*) FROM cur WHERE status = 'dispatched' AND date_trunc(v_unit, d)::date = s.b),
          'delivered', (SELECT count(*) FROM cur WHERE status = 'delivered' AND date_trunc(v_unit, d)::date = s.b),
          'cancelled', (SELECT count(*) FROM cur WHERE status = 'cancelled' AND date_trunc(v_unit, d)::date = s.b)) ORDER BY s.b) FROM series s),
      'hours_to_dispatch', app.analytics_stats((SELECT array_agg(round(extract(epoch FROM dispatched_at - created_at) / 3600.0, 1)) FROM cur WHERE dispatched_at IS NOT NULL)),
      'hours_to_deliver', app.analytics_stats((SELECT array_agg(round(extract(epoch FROM delivered_at - created_at) / 3600.0, 1)) FROM cur WHERE delivered_at IS NOT NULL)),
      'promises', (SELECT jsonb_build_object('promised', count(*) FILTER (WHERE latest_date IS NOT NULL),
          'late', count(*) FILTER (WHERE latest_date IS NOT NULL AND ((o_delivered AT TIME ZONE v_tz)::date > latest_date OR (o_delivered IS NULL AND order_status <> 'cancelled' AND latest_date < v_today))),
          'credits', count(*) FILTER (WHERE late_credit_code IS NOT NULL), 'credit_amount', coalesce(sum(late_credit_zmw), 0)) FROM parcels),
      'couriers', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', c, 'parcels', n, 'delivered', dlv, 'late', late, 'fees', fees) ORDER BY n DESC), '[]') FROM (
          SELECT coalesce(courier_id, 'arranged by Zed Supply') AS c, count(*) AS n, count(*) FILTER (WHERE order_status = 'delivered') AS dlv,
            count(*) FILTER (WHERE latest_date IS NOT NULL AND ((o_delivered AT TIME ZONE v_tz)::date > latest_date OR (o_delivered IS NULL AND order_status <> 'cancelled' AND latest_date < v_today))) AS late,
            coalesce(sum(fee_zmw), 0) AS fees FROM parcels GROUP BY 1) t),
      'speeds', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', speed, 'n', n) ORDER BY n DESC), '[]') FROM (SELECT coalesce(speed, 'standard') AS speed, count(*) AS n FROM parcels GROUP BY 1) t),
      'failed_deliveries', (SELECT count(*) FROM shipment_events se JOIN cur o ON o.id = se.order_id WHERE se.status = 'delivery_failed'),
      'delivery_fees', (SELECT coalesce(sum(delivery), 0) FROM cur WHERE status <> 'cancelled'),
      'cancellations', (SELECT coalesce(jsonb_object_agg(status, n), '{}') FROM (SELECT oc.status::text, count(*) AS n FROM order_cancellations oc JOIN cur o ON o.id = oc.order_id GROUP BY 1) t),
      'backlog', jsonb_build_object('to_confirm', (SELECT count(*) FROM orders WHERE status = 'placed'), 'to_dispatch', (SELECT count(*) FROM orders WHERE status = 'confirmed'),
        'in_transit', (SELECT count(*) FROM orders WHERE status = 'dispatched'),
        'fee_to_quote', (SELECT count(*) FROM orders WHERE fulfilment = 'delivery' AND delivery_zmw IS NULL AND status IN ('placed', 'confirmed')),
        'oldest_unconfirmed_hours', (SELECT round(extract(epoch FROM now() - min(created_at)) / 3600.0, 1) FROM orders WHERE status = 'placed')))
    INTO r;

  ELSIF p_area = 'customers' THEN
    WITH everyone AS (SELECT * FROM app.analytics_orders('-infinity', v_end, v_tz, f) WHERE status <> 'cancelled'),
      firsts AS (SELECT buyer, min(d) AS first_d, count(*) AS orders, sum(amount) AS spend FROM everyone GROUP BY buyer),
      cur AS (SELECT * FROM everyone WHERE created_at >= v_start),
      cohorts AS (SELECT fb.buyer, date_trunc('month', fb.first_d)::date AS cm FROM firsts fb WHERE fb.first_d >= (date_trunc('month', p_to) - interval '11 months')::date),
      series AS (SELECT date_trunc(v_unit, g)::date AS b FROM generate_series(p_from, p_to, interval '1 day') g GROUP BY 1)
    SELECT jsonb_build_object(
      'accounts', jsonb_build_object('registered', (SELECT count(*) FROM users WHERE NOT is_staff AND deleted_at IS NULL),
        'deleted', (SELECT count(*) FROM users WHERE deleted_at IS NOT NULL), 'staff', (SELECT count(*) FROM users WHERE is_staff),
        'with_email', (SELECT count(*) FROM users WHERE NOT is_staff AND deleted_at IS NULL AND email IS NOT NULL),
        'with_phone', (SELECT count(*) FROM users WHERE NOT is_staff AND deleted_at IS NULL AND phone IS NOT NULL),
        'business', (SELECT count(*) FROM users WHERE NOT is_staff AND deleted_at IS NULL AND business_name IS NOT NULL),
        'sellers', (SELECT count(DISTINCT user_id) FROM seller_members),
        'deletion_requests', (SELECT count(*) FROM account_deletions WHERE requested_at >= v_start AND requested_at < v_end)),
      'signups', (SELECT jsonb_agg(jsonb_build_object('b', s.b, 'n', (SELECT count(*) FROM users u WHERE NOT u.is_staff AND u.created_at >= v_start AND u.created_at < v_end AND date_trunc(v_unit, (u.created_at AT TIME ZONE v_tz)::date)::date = s.b)) ORDER BY s.b) FROM series s),
      'buyers', jsonb_build_object('total', (SELECT count(DISTINCT buyer) FROM cur),
        'new', (SELECT count(DISTINCT c.buyer) FROM cur c JOIN firsts fb ON fb.buyer = c.buyer WHERE fb.first_d >= p_from),
        'guests', (SELECT count(DISTINCT buyer) FROM cur WHERE user_id IS NULL),
        'repeat_rate', (SELECT CASE WHEN count(*) > 0 THEN round(100.0 * count(*) FILTER (WHERE orders > 1) / count(*), 1) END FROM firsts),
        'lifetime_value', (SELECT round(avg(spend), 2) FROM firsts), 'lifetime_orders', (SELECT round(avg(orders), 2) FROM firsts)),
      'active', jsonb_build_object('day', (SELECT count(DISTINCT buyer) FROM everyone WHERE d = p_to),
        'week', (SELECT count(DISTINCT buyer) FROM everyone WHERE d > p_to - 7), 'month', (SELECT count(DISTINCT buyer) FROM everyone WHERE d > p_to - 30)),
      'frequency', (SELECT coalesce(jsonb_agg(jsonb_build_object('orders', o, 'buyers', n) ORDER BY o), '[]') FROM (SELECT least(orders, 6) AS o, count(*) AS n FROM firsts GROUP BY 1) t),
      'spend', app.analytics_stats((SELECT array_agg(spend) FROM firsts)),
      'cohorts', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', cm, 'size', size, 'retained', ret) ORDER BY cm), '[]') FROM (
          SELECT c.cm, count(*) AS size, (SELECT jsonb_agg(x.n ORDER BY x.k) FROM (
              SELECT k.k, count(DISTINCT c2.buyer) FILTER (WHERE EXISTS (SELECT 1 FROM everyone e WHERE e.buyer = c2.buyer AND date_trunc('month', e.d)::date = (c.cm + make_interval(months => k.k))::date)) AS n
              FROM generate_series(0, 5) k(k) CROSS JOIN cohorts c2 WHERE c2.cm = c.cm AND (c.cm + make_interval(months => k.k))::date <= p_to GROUP BY k.k) x) AS ret
          FROM cohorts c GROUP BY c.cm) t),
      'top', (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'orders', orders, 'spend', spend) ORDER BY spend DESC), '[]') FROM (
          SELECT CASE WHEN fb.buyer LIKE 'u%' THEN 'Account ' || substr(fb.buyer, 2) ELSE 'Guest ' || right(fb.buyer, 4) END AS label, fb.orders, fb.spend
          FROM firsts fb ORDER BY fb.spend DESC LIMIT 10) t),
      'satisfaction', jsonb_build_object('average_rating', (SELECT round(avg(rating), 2) FROM reviews WHERE status = 'published' AND created_at >= v_start AND created_at < v_end),
        'reviews', (SELECT count(*) FROM reviews WHERE created_at >= v_start AND created_at < v_end),
        'complaints_per_100_orders', (SELECT CASE WHEN (SELECT count(*) FROM cur) > 0 THEN round(100.0 * count(*) / (SELECT count(*) FROM cur), 2) END FROM complaints WHERE created_at >= v_start AND created_at < v_end)),
      'engagement', jsonb_build_object('cart_reminders_on', (SELECT count(*) FROM cart_reminders), 'saved_searches', (SELECT count(*) FROM saved_searches),
        'alerts', (SELECT count(*) FROM product_alerts WHERE notified_at IS NULL), 'questions', (SELECT count(*) FROM product_questions WHERE created_at >= v_start AND created_at < v_end)),
      'logins', jsonb_build_object('source', 'auth_logs', 'connected', false))
    INTO r;

  ELSIF p_area = 'support' THEN
    WITH c AS (SELECT * FROM complaints WHERE created_at >= v_start AND created_at < v_end),
      rr AS (SELECT * FROM return_requests WHERE requested_at >= v_start AND requested_at < v_end),
      series AS (SELECT date_trunc(v_unit, g)::date AS b FROM generate_series(p_from, p_to, interval '1 day') g GROUP BY 1)
    SELECT jsonb_build_object(
      'complaints', jsonb_build_object('total', (SELECT count(*) FROM c), 'open_now', (SELECT count(*) FROM complaints WHERE status NOT IN ('resolved', 'closed')),
        'status', (SELECT coalesce(jsonb_object_agg(status, n), '{}') FROM (SELECT status::text, count(*) AS n FROM c GROUP BY 1) t),
        'types', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', type, 'n', n) ORDER BY n DESC), '[]') FROM (SELECT type::text, count(*) AS n FROM c GROUP BY 1) t),
        'upheld_rate', (SELECT CASE WHEN count(*) FILTER (WHERE upheld IS NOT NULL) > 0 THEN round(100.0 * count(*) FILTER (WHERE upheld) / count(*) FILTER (WHERE upheld IS NOT NULL), 1) END FROM c),
        'escalated', (SELECT count(*) FROM c WHERE escalated_at IS NOT NULL),
        'first_reply_hours', app.analytics_stats((SELECT array_agg(round(extract(epoch FROM least(acknowledged_at, seller_replied_at) - created_at) / 3600.0, 1)) FROM c WHERE least(acknowledged_at, seller_replied_at) IS NOT NULL)),
        'resolve_hours', app.analytics_stats((SELECT array_agg(round(extract(epoch FROM resolved_at - created_at) / 3600.0, 1)) FROM c WHERE resolved_at IS NOT NULL)),
        'on_time', (SELECT jsonb_build_object('due', count(*) FILTER (WHERE reply_due_at IS NOT NULL AND (reply_due_at < now() OR least(acknowledged_at, seller_replied_at) IS NOT NULL)),
          'met', count(*) FILTER (WHERE reply_due_at IS NOT NULL AND least(acknowledged_at, seller_replied_at) <= reply_due_at)) FROM c),
        'series', (SELECT jsonb_agg(jsonb_build_object('b', s.b, 'n', (SELECT count(*) FROM c WHERE date_trunc(v_unit, (c.created_at AT TIME ZONE v_tz)::date)::date = s.b),
          'resolved', (SELECT count(*) FROM complaints x WHERE x.resolved_at >= v_start AND x.resolved_at < v_end AND date_trunc(v_unit, (x.resolved_at AT TIME ZONE v_tz)::date)::date = s.b)) ORDER BY s.b) FROM series s)),
      'returns', jsonb_build_object('total', (SELECT count(*) FROM rr),
        'kinds', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', kind, 'n', n) ORDER BY n DESC), '[]') FROM (SELECT kind::text, count(*) AS n FROM rr GROUP BY 1) t),
        'status', (SELECT coalesce(jsonb_object_agg(status, n), '{}') FROM (SELECT status::text, count(*) AS n FROM rr GROUP BY 1) t),
        'refunded', (SELECT coalesce(sum(refund_zmw), 0) FROM rr WHERE refunded_at IS NOT NULL)),
      'cancellations', (SELECT coalesce(jsonb_object_agg(status, n), '{}') FROM (SELECT status::text, count(*) AS n FROM order_cancellations WHERE requested_at >= v_start AND requested_at < v_end GROUP BY 1) t),
      'reviews', jsonb_build_object('new', (SELECT count(*) FROM reviews WHERE created_at >= v_start AND created_at < v_end),
        'hidden', (SELECT count(*) FROM reviews WHERE status = 'hidden' AND created_at >= v_start AND created_at < v_end),
        'distribution', (SELECT coalesce(jsonb_object_agg(rating, n), '{}') FROM (SELECT rating, count(*) AS n FROM reviews WHERE status = 'published' AND created_at >= v_start AND created_at < v_end GROUP BY 1) t)),
      'questions', (SELECT jsonb_build_object('asked', count(*), 'answered', count(*) FILTER (WHERE answered_at IS NOT NULL),
          'answer_hours', app.analytics_stats(array_agg(round(extract(epoch FROM answered_at - created_at) / 3600.0, 1)) FILTER (WHERE answered_at IS NOT NULL)))
        FROM product_questions WHERE created_at >= v_start AND created_at < v_end),
      'listing_reports', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', reason, 'n', n, 'open', open) ORDER BY n DESC), '[]') FROM (
          SELECT reason, count(*) AS n, count(*) FILTER (WHERE status = 'open') AS open FROM listing_reports WHERE created_at >= v_start AND created_at < v_end GROUP BY 1) t))
    INTO r;

  ELSIF p_area = 'marketing' THEN
    WITH cur AS (SELECT * FROM app.analytics_orders(v_start, v_end, v_tz, f) WHERE status <> 'cancelled'),
      sent AS (SELECT n.* FROM notifications n WHERE n.status = 'sent' AND n.sent_at >= v_start AND n.sent_at < v_end)
    SELECT jsonb_build_object(
      'vouchers', jsonb_build_object('orders', (SELECT count(*) FROM cur WHERE voucher_code IS NOT NULL), 'discount', (SELECT coalesce(sum(discount), 0) FROM cur WHERE voucher_code IS NOT NULL),
        'sales', (SELECT coalesce(sum(amount), 0) FROM cur WHERE voucher_code IS NOT NULL), 'share', (SELECT CASE WHEN count(*) > 0 THEN round(100.0 * count(*) FILTER (WHERE voucher_code IS NOT NULL) / count(*), 1) END FROM cur),
        'codes', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', voucher_code, 'orders', n, 'discount', dsc, 'sales', s) ORDER BY n DESC), '[]') FROM (
          SELECT voucher_code, count(*) AS n, sum(discount) AS dsc, sum(amount) AS s FROM cur WHERE voucher_code IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 15) t),
        'active', (SELECT count(*) FROM vouchers WHERE active AND (ends IS NULL OR ends >= v_today))),
      'promotions', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'starts', starts, 'ends', ends, 'discount', discount, 'products', np, 'units', u, 'sales', s) ORDER BY s DESC NULLS LAST), '[]') FROM (
          SELECT pmo.id, pmo.title, pmo.starts, pmo.ends, pmo.discount, (SELECT count(*) FROM promotion_products pp WHERE pp.promotion_id = pmo.id) AS np,
            (SELECT coalesce(sum(i.quantity), 0) FROM order_items i JOIN cur o ON o.id = i.order_id JOIN promotion_products pp ON pp.product_id = i.product_id AND pp.promotion_id = pmo.id WHERE o.d BETWEEN pmo.starts AND pmo.ends) AS u,
            (SELECT coalesce(sum(i.quantity * i.unit_price_zmw), 0) FROM order_items i JOIN cur o ON o.id = i.order_id JOIN promotion_products pp ON pp.product_id = i.product_id AND pp.promotion_id = pmo.id WHERE o.d BETWEEN pmo.starts AND pmo.ends) AS s
          FROM promotions pmo WHERE pmo.starts <= p_to AND pmo.ends >= p_from ORDER BY pmo.starts DESC LIMIT 20) t),
      'deals', (SELECT count(*) FROM deals WHERE (starts IS NULL OR starts <= p_to) AND (ends IS NULL OR ends >= p_from)),
      'messages', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', template, 'channel', channel, 'n', n) ORDER BY n DESC), '[]') FROM (SELECT template, channel, count(*) AS n FROM sent GROUP BY 1, 2) t),
      'cart_reminders', jsonb_build_object('sent', (SELECT count(*) FROM sent WHERE template = 'cart_reminder'),
        'ordered_within_7_days', (SELECT count(DISTINCT s.id) FROM sent s WHERE s.template = 'cart_reminder' AND EXISTS (SELECT 1 FROM orders o WHERE o.user_id = s.user_id AND o.created_at >= s.sent_at AND o.created_at < s.sent_at + interval '7 days' AND o.status <> 'cancelled'))),
      'alerts', jsonb_build_object('created', (SELECT coalesce(jsonb_object_agg(kind, n), '{}') FROM (SELECT kind, count(*) AS n FROM product_alerts WHERE created_at >= v_start AND created_at < v_end GROUP BY 1) t),
        'notified', (SELECT count(*) FROM product_alerts WHERE notified_at >= v_start AND notified_at < v_end)),
      'channels', jsonb_build_object('source', 'web_analytics', 'connected', false),
      'ad_spend', jsonb_build_object('source', 'advertising', 'connected', false))
    INTO r;

  ELSIF p_area = 'geography' THEN
    WITH cur AS (SELECT * FROM app.analytics_orders(v_start, v_end, v_tz, f) WHERE status <> 'cancelled')
    SELECT jsonb_build_object(
      'provinces', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', pv.id, 'name', pv.name, 'orders', coalesce(t.n, 0), 'sales', coalesce(t.s, 0), 'buyers', coalesce(t.b, 0),
          'delivery_days', t.days, 'sellers', (SELECT count(*) FROM seller_locations sl WHERE sl.province_id = pv.id)) ORDER BY coalesce(t.s, 0) DESC, pv.name), '[]')
        FROM provinces pv LEFT JOIN (SELECT province_id, count(*) AS n, sum(amount) AS s, count(DISTINCT buyer) AS b,
          round(avg(extract(epoch FROM delivered_at - created_at) / 86400.0) FILTER (WHERE delivered_at IS NOT NULL), 1) AS days FROM cur GROUP BY 1) t ON t.province_id = pv.id),
      'towns', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', town, 'province', province_id, 'orders', n, 'sales', s) ORDER BY s DESC), '[]') FROM (
          SELECT coalesce(town, 'Not given') AS town, province_id, count(*) AS n, sum(amount) AS s FROM cur GROUP BY 1, 2 ORDER BY 4 DESC LIMIT 25) t),
      'unknown', (SELECT count(*) FROM cur WHERE province_id IS NULL),
      'visitors', jsonb_build_object('source', 'web_analytics', 'connected', false))
    INTO r;

  ELSIF p_area = 'traffic' THEN
    r := jsonb_build_object('source', 'web_analytics', 'connected', false,
      'searches', jsonb_build_object('saved', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', q, 'n', n) ORDER BY n DESC), '[]') FROM (
        SELECT lower(btrim(query)) AS q, count(*) AS n FROM saved_searches WHERE created_at >= v_start AND created_at < v_end GROUP BY 1 ORDER BY 2 DESC LIMIT 20) t)));

  ELSIF p_area = 'system' THEN
    WITH n AS (SELECT * FROM notifications WHERE created_at >= v_start AND created_at < v_end)
    SELECT jsonb_build_object(
      'messages', jsonb_build_object('status', (SELECT coalesce(jsonb_object_agg(status, c), '{}') FROM (SELECT status, count(*) AS c FROM n GROUP BY 1) t),
        'channels', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', channel, 'sent', s, 'failed', fl, 'waiting', w)), '[]') FROM (
          SELECT channel, count(*) FILTER (WHERE status = 'sent') AS s, count(*) FILTER (WHERE status = 'failed') AS fl, count(*) FILTER (WHERE status IN ('queued', 'processing')) AS w FROM n GROUP BY 1) t),
        'delay_seconds', app.analytics_stats((SELECT array_agg(round(extract(epoch FROM sent_at - created_at))) FROM n WHERE sent_at IS NOT NULL)),
        'failure_rate', (SELECT CASE WHEN count(*) FILTER (WHERE status IN ('sent', 'failed')) > 0 THEN round(100.0 * count(*) FILTER (WHERE status = 'failed') / count(*) FILTER (WHERE status IN ('sent', 'failed')), 1) END FROM n),
        'errors', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', e, 'n', c) ORDER BY c DESC), '[]') FROM (SELECT left(last_error, 80) AS e, count(*) AS c FROM n WHERE last_error IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 8) t),
        'backlog_now', (SELECT count(*) FROM notifications WHERE status IN ('queued', 'processing'))),
      'ai', (SELECT jsonb_build_object('requests', count(*), 'status', (SELECT coalesce(jsonb_object_agg(status, c), '{}') FROM (SELECT status, count(*) AS c FROM ai_requests WHERE created_at >= v_start AND created_at < v_end GROUP BY 1) t),
          'input_tokens', coalesce(sum(input_tokens), 0), 'output_tokens', coalesce(sum(output_tokens), 0)) FROM ai_requests WHERE created_at >= v_start AND created_at < v_end),
      'payments', (SELECT coalesce(jsonb_object_agg(state, c), '{}') FROM (SELECT state, count(*) AS c FROM payment_attempts WHERE created_at >= v_start AND created_at < v_end GROUP BY 1) t),
      'courier_events', (SELECT count(*) FROM courier_tracking_events WHERE created_at >= v_start AND created_at < v_end),
      'delivery_quotes', (SELECT count(*) FROM delivery_quotes WHERE created_at >= v_start AND created_at < v_end),
      'infrastructure', jsonb_build_object('source', 'hosting_metrics', 'connected', false),
      'uptime', jsonb_build_object('source', 'uptime_monitor', 'connected', false))
    INTO r;

  ELSIF p_area = 'security' THEN
    WITH a AS (SELECT sa.*, u.name AS who, u.email AS who_email FROM staff_actions sa LEFT JOIN users u ON u.id = sa.staff_id WHERE sa.created_at >= v_start AND sa.created_at < v_end),
      series AS (SELECT date_trunc(v_unit, g)::date AS b FROM generate_series(p_from, p_to, interval '1 day') g GROUP BY 1)
    SELECT jsonb_build_object(
      'actions', jsonb_build_object('total', (SELECT count(*) FROM a),
        'by_action', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', action, 'n', n) ORDER BY n DESC), '[]') FROM (SELECT action, count(*) AS n FROM a GROUP BY 1) t),
        'by_staff', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', coalesce(who, who_email, 'Removed account'), 'n', n) ORDER BY n DESC), '[]') FROM (SELECT who, who_email, count(*) AS n FROM a GROUP BY 1, 2) t),
        'heatmap', (SELECT coalesce(jsonb_agg(jsonb_build_object('dow', dow, 'hour', h, 'n', n)), '[]') FROM (
          SELECT extract(isodow FROM created_at AT TIME ZONE v_tz)::int AS dow, extract(hour FROM created_at AT TIME ZONE v_tz)::int AS h, count(*) AS n FROM a GROUP BY 1, 2) t),
        'series', (SELECT jsonb_agg(jsonb_build_object('b', s.b, 'n', (SELECT count(*) FROM a WHERE date_trunc(v_unit, (a.created_at AT TIME ZONE v_tz)::date)::date = s.b)) ORDER BY s.b) FROM series s),
        'access_changes', (SELECT coalesce(jsonb_agg(jsonb_build_object('action', action, 'target', target, 'by', coalesce(who, who_email), 'at', created_at) ORDER BY created_at DESC), '[]') FROM (
          SELECT * FROM a WHERE action IN ('set_staff_roles', 'set_analytics_access', 'set_shop_settings') ORDER BY created_at DESC LIMIT 25) t),
        'recent', (SELECT coalesce(jsonb_agg(jsonb_build_object('action', action, 'target', target, 'by', coalesce(who, who_email), 'at', created_at) ORDER BY created_at DESC), '[]') FROM (SELECT * FROM a ORDER BY created_at DESC LIMIT 25) t)),
      'staff', jsonb_build_object('accounts', (SELECT count(*) FROM users WHERE is_staff),
        'roles', (SELECT coalesce(jsonb_object_agg(role, n), '{}') FROM (SELECT role, count(*) AS n FROM staff_roles GROUP BY 1) t),
        'mfa_required', coalesce((SELECT staff_mfa_required FROM shop_settings), true)),
      'handover', (SELECT jsonb_build_object('failed_attempts', coalesce(sum(failed_attempts), 0), 'orders_with_3_or_more', count(*) FILTER (WHERE failed_attempts >= 3))
        FROM order_handover_codes WHERE created_at >= v_start AND created_at < v_end),
      'account_deletions', (SELECT count(*) FROM account_deletions WHERE requested_at >= v_start AND requested_at < v_end),
      'buyer_contact_views', (SELECT count(*) FROM buyer_contact_views WHERE viewed_at >= v_start AND viewed_at < v_end),
      'sign_ins', jsonb_build_object('source', 'auth_logs', 'connected', false))
    INTO r;
    -- Supabase's own records, when this database has them: authenticator apps set up by staff,
    -- and sign-in events from the Auth audit log
    IF to_regclass('auth.mfa_factors') IS NOT NULL THEN
      EXECUTE 'SELECT count(DISTINCT u.id) FROM users u JOIN auth.mfa_factors m ON m.user_id = u.auth_id WHERE u.is_staff AND m.status::text = ''verified''' INTO v_n;
      r := jsonb_set(r, '{staff,with_app}', to_jsonb(v_n));
    END IF;
    IF to_regclass('auth.audit_log_entries') IS NOT NULL THEN
      EXECUTE 'SELECT coalesce(jsonb_object_agg(a, n), ''{}'') FROM (SELECT payload ->> ''action'' AS a, count(*) AS n FROM auth.audit_log_entries WHERE created_at >= $1 AND created_at < $2 GROUP BY 1) t'
        INTO v_events USING v_start, v_end;
      r := jsonb_set(r, '{sign_ins}', jsonb_build_object('connected', true, 'events', v_events));
    END IF;

  ELSIF p_area = 'data_quality' THEN
    SELECT jsonb_build_object(
      'products', jsonb_build_object('active', (SELECT count(*) FROM products WHERE status = 'active'),
        'no_image', (SELECT count(*) FROM products WHERE status = 'active' AND coalesce(image, '') = ''),
        'no_alt', (SELECT count(*) FROM products WHERE status = 'active' AND coalesce(image, '') <> '' AND coalesce(alt, '') = ''),
        'short_description', (SELECT count(*) FROM products WHERE status = 'active' AND char_length(coalesce(description, '')) < 60),
        'no_subcategory', (SELECT count(*) FROM products WHERE status = 'active' AND subcategory_id IS NULL),
        'stock_mismatch', (SELECT count(*) FROM products WHERE status = 'active' AND stock_qty = 0 AND stock_status = 'in'),
        'pending_review_over_2_days', (SELECT count(*) FROM products WHERE status = 'pending' AND updated_at < now() - interval '2 days')),
      'orders', jsonb_build_object('no_payment_method', (SELECT count(*) FROM orders WHERE status <> 'cancelled' AND coalesce(payment_method, '') = '' AND created_at >= v_start AND created_at < v_end),
        'no_province', (SELECT count(*) FROM orders o WHERE o.created_at >= v_start AND o.created_at < v_end AND o.buyer_province_id IS NULL AND NOT EXISTS (SELECT 1 FROM towns t WHERE t.name = o.buyer_town)),
        'fee_unquoted_over_2_days', (SELECT count(*) FROM orders WHERE fulfilment = 'delivery' AND delivery_zmw IS NULL AND status IN ('placed', 'confirmed') AND created_at < now() - interval '2 days'),
        'paid_more_than_total', (SELECT count(*) FROM orders WHERE coalesce(paid_zmw, 0) > total_zmw + coalesce(delivery_zmw, 0) + 0.01)),
      'users', jsonb_build_object('no_contact', (SELECT count(*) FROM users WHERE deleted_at IS NULL AND email IS NULL AND phone IS NULL),
        'possible_duplicates', (SELECT count(*) FROM (SELECT regexp_replace(phone, '\D', '', 'g') FROM users WHERE phone IS NOT NULL AND deleted_at IS NULL GROUP BY 1 HAVING count(*) > 1) t)),
      'sync', jsonb_build_object('messages_failed', (SELECT count(*) FROM notifications WHERE status = 'failed'),
        'messages_stuck', (SELECT count(*) FROM notifications WHERE status = 'processing' AND claimed_at < now() - interval '15 minutes'),
        'payments_unknown', (SELECT count(*) FROM payment_attempts WHERE state = 'unknown'),
        'payments_stale', (SELECT count(*) FROM payment_attempts WHERE state IN ('created', 'submitted') AND created_at < now() - interval '30 minutes')),
      'freshness', jsonb_build_object('last_order', (SELECT max(created_at) FROM orders), 'last_payment', (SELECT max(created_at) FROM payments),
        'last_message_sent', (SELECT max(sent_at) FROM notifications), 'last_signup', (SELECT max(created_at) FROM users WHERE NOT is_staff),
        'last_staff_action', (SELECT max(created_at) FROM staff_actions), 'last_courier_event', (SELECT max(created_at) FROM courier_tracking_events)))
    INTO r;
  END IF;

  RETURN jsonb_build_object('area', p_area, 'from', p_from, 'to', p_to, 'previous_from', v_pfrom, 'previous_to', p_from - 1,
    'unit', v_unit, 'tz', v_tz, 'filters', f, 'generated_at', now()) || coalesce(r, '{}');
END $$;

REVOKE ALL ON FUNCTION public.staff_analytics_access(), public.staff_set_analytics_access(text, text[]), public.staff_set_analytics_target(text, date, numeric),
  public.staff_analytics_targets(), public.staff_analytics_views(), public.staff_save_analytics_view(text, jsonb), public.staff_delete_analytics_view(bigint),
  public.staff_analytics(text, date, date, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_analytics_access(), public.staff_set_analytics_access(text, text[]), public.staff_set_analytics_target(text, date, numeric),
  public.staff_analytics_targets(), public.staff_analytics_views(), public.staff_save_analytics_view(text, jsonb), public.staff_delete_analytics_view(bigint),
  public.staff_analytics(text, date, date, jsonb) TO authenticated;
COMMIT;
