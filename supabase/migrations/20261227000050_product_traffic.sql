-- Store insights stage 2: product views and add-to-basket counts. Apply after 049.
-- The shop keeps only daily totals per product. Nothing names a visitor and no cookie is set.
-- To count a visitor once per product per day, the function keeps a one-way hash of their network
-- address mixed with a secret that changes every day (Zambian time). Only the hash is stored, never
-- the address; hashes and secrets older than yesterday are deleted, after which nobody can match a
-- hash to an address. Views by the store's own team and by Zed Supply staff aren't counted.
BEGIN;

CREATE TABLE product_daily_stats (
  product_id text NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  day        date NOT NULL,
  views      integer NOT NULL DEFAULT 0 CHECK (views >= 0),
  baskets    integer NOT NULL DEFAULT 0 CHECK (baskets >= 0),
  PRIMARY KEY (product_id, day)
);
CREATE INDEX product_daily_stats_day_idx ON product_daily_stats (day);
-- Today's and yesterday's secrets, and the hashes that stop a visitor counting twice in a day
CREATE TABLE traffic_salts (day date PRIMARY KEY, salt text NOT NULL);
CREATE TABLE traffic_marks (day date NOT NULL, mark bytea NOT NULL, PRIMARY KEY (day, mark));
ALTER TABLE product_daily_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE traffic_salts ENABLE ROW LEVEL SECURITY;
ALTER TABLE traffic_marks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON product_daily_stats, traffic_salts, traffic_marks FROM PUBLIC, anon, authenticated;

-- Count one view or add-to-basket. Quietly does nothing for unknown or hidden listings, repeats,
-- the store's own team and staff, so a page never fails because of counting.
CREATE FUNCTION public.count_product_event(p_product text, p_kind text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_day date := (now() AT TIME ZONE 'Africa/Lusaka')::date;
  v_seller text; v_salt text; v_addr text; v_headers json; v_new int;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('view', 'basket') OR p_product IS NULL OR length(p_product) > 60 THEN RETURN; END IF;
  SELECT seller_id INTO v_seller FROM products WHERE id = p_product AND status = 'active';
  IF NOT FOUND THEN RETURN; END IF;
  IF auth.uid() IS NOT NULL AND (
       EXISTS (SELECT 1 FROM users u WHERE u.auth_id = auth.uid() AND u.is_staff)
    OR EXISTS (SELECT 1 FROM seller_members m JOIN users u ON u.id = m.user_id WHERE u.auth_id = auth.uid() AND m.seller_id = v_seller)) THEN
    RETURN;
  END IF;

  -- The day's secret: made on first use, and older ones removed with their hashes
  SELECT salt INTO v_salt FROM traffic_salts WHERE day = v_day;
  IF v_salt IS NULL THEN
    INSERT INTO traffic_salts (day, salt) VALUES (v_day, gen_random_uuid()::text || gen_random_uuid()::text) ON CONFLICT (day) DO NOTHING;
    SELECT salt INTO v_salt FROM traffic_salts WHERE day = v_day;
    DELETE FROM traffic_salts WHERE day < v_day - 1;
    DELETE FROM traffic_marks WHERE day < v_day - 1;
  END IF;

  -- The visitor's address as the API gateway reports it (the first address in x-forwarded-for)
  v_headers := nullif(current_setting('request.headers', true), '')::json;
  v_addr := coalesce(nullif(trim(split_part(v_headers ->> 'x-forwarded-for', ',', 1)), ''), v_headers ->> 'cf-connecting-ip', 'unknown');
  INSERT INTO traffic_marks (day, mark) VALUES (v_day, sha256(convert_to(v_salt || '|' || v_addr || '|' || p_product || '|' || p_kind, 'UTF8')))
    ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_new = ROW_COUNT;
  IF v_new = 0 THEN RETURN; END IF;

  INSERT INTO product_daily_stats AS s (product_id, day, views, baskets)
    VALUES (p_product, v_day, CASE WHEN p_kind = 'view' THEN 1 ELSE 0 END, CASE WHEN p_kind = 'basket' THEN 1 ELSE 0 END)
    ON CONFLICT (product_id, day) DO UPDATE SET views = s.views + EXCLUDED.views, baskets = s.baskets + EXCLUDED.baskets;
END $$;
REVOKE ALL ON FUNCTION public.count_product_event(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.count_product_event(text, text) TO anon, authenticated, service_role;

-- A store's views, baskets and orders for a period, with the same days just before, a daily series
-- and each product's funnel. Same access as seller_insights: roles with the 'sales' permission.
CREATE FUNCTION public.seller_traffic(sid text, p_from date, p_to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tz constant text := 'Africa/Lusaka';
  v_today date := (now() AT TIME ZONE 'Africa/Lusaka')::date;
  v_days int; v_unit text; v_start timestamptz; v_end timestamptz; v_pfrom date; r jsonb;
BEGIN
  IF sid IS NULL OR NOT (app.seller_can(sid, 'sales') OR app.is_staff()) THEN
    RAISE EXCEPTION 'Your role on this store can''t see sales' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM sellers WHERE id = sid) THEN RAISE EXCEPTION 'Unknown store'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN RAISE EXCEPTION 'Choose a start date on or before the end date'; END IF;
  IF p_to > v_today THEN RAISE EXCEPTION 'The end date can''t be in the future'; END IF;
  v_days := p_to - p_from + 1;
  IF v_days > 731 THEN RAISE EXCEPTION 'Choose two years or less'; END IF;
  v_unit := CASE WHEN v_days <= 62 THEN 'day' WHEN v_days <= 366 THEN 'week' ELSE 'month' END;
  v_start := p_from::timestamp AT TIME ZONE v_tz; v_end := (p_to + 1)::timestamp AT TIME ZONE v_tz;
  v_pfrom := p_from - v_days;

  WITH st AS (
    SELECT s.product_id, s.day, s.views, s.baskets, s.day >= p_from AS cur
      FROM product_daily_stats s JOIN products p ON p.id = s.product_id
     WHERE p.seller_id = sid AND s.day >= v_pfrom AND s.day <= p_to),
  ord AS (
    SELECT oi.product_id, o.id AS order_id, o.created_at >= v_start AS cur
      FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
     WHERE p.seller_id = sid AND o.status <> 'cancelled'
       AND o.created_at >= (v_pfrom::timestamp AT TIME ZONE v_tz) AND o.created_at < v_end),
  per AS (
    SELECT c AS cur,
      (SELECT coalesce(sum(views), 0) FROM st WHERE st.cur = c) AS views,
      (SELECT coalesce(sum(baskets), 0) FROM st WHERE st.cur = c) AS baskets,
      (SELECT count(DISTINCT order_id) FROM ord WHERE ord.cur = c) AS orders
    FROM unnest(ARRAY[true, false]) c),
  series AS (
    SELECT generate_series(date_trunc(v_unit, p_from::timestamp), date_trunc(v_unit, p_to::timestamp), ('1 ' || v_unit)::interval)::date AS b),
  prod AS (
    SELECT p.id, p.title,
      coalesce((SELECT sum(views) FROM st WHERE st.cur AND st.product_id = p.id), 0) AS views,
      coalesce((SELECT sum(baskets) FROM st WHERE st.cur AND st.product_id = p.id), 0) AS baskets,
      (SELECT count(DISTINCT order_id) FROM ord WHERE ord.cur AND ord.product_id = p.id) AS orders
      FROM products p WHERE p.seller_id = sid)
  SELECT jsonb_build_object(
    'from', p_from, 'to', p_to, 'unit', v_unit, 'days', v_days,
    'counting_since', (SELECT min(day) FROM product_daily_stats),
    'kpis', (SELECT jsonb_object_agg(CASE WHEN cur THEN 'cur' ELSE 'pre' END, jsonb_build_object(
        'views', views, 'baskets', baskets, 'orders', orders,
        'basket_rate', CASE WHEN views > 0 THEN round(100.0 * baskets / views, 1) END,
        'order_rate', CASE WHEN views > 0 THEN round(100.0 * orders / views, 1) END)) FROM per),
    'series', (SELECT coalesce(jsonb_agg(jsonb_build_object('b', s.b,
        'views', (SELECT coalesce(sum(views), 0) FROM st WHERE st.cur AND date_trunc(v_unit, st.day)::date = s.b),
        'baskets', (SELECT coalesce(sum(baskets), 0) FROM st WHERE st.cur AND date_trunc(v_unit, st.day)::date = s.b)) ORDER BY s.b), '[]') FROM series s),
    'products', (SELECT coalesce(jsonb_agg(jsonb_build_object('product_id', x.id, 'title', x.title, 'views', x.views, 'baskets', x.baskets, 'orders', x.orders,
        'order_rate', CASE WHEN x.views > 0 THEN round(100.0 * x.orders / x.views, 1) END) ORDER BY x.views DESC, x.orders DESC, x.id), '[]')
        FROM (SELECT * FROM prod WHERE views > 0 OR baskets > 0 OR orders > 0 ORDER BY views DESC, orders DESC, id LIMIT 20) x))
  INTO r;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.seller_traffic(text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_traffic(text, date, date) TO authenticated, service_role;

COMMIT;
