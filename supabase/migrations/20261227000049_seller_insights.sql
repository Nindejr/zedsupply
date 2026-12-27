-- Store insights for the Seller Centre (stage 1). Apply after 048.
-- Figures come only from records the database already holds: orders, returns, reviews, stock and
-- payouts. Nothing new is tracked about buyers. One store's members see only that store, and only
-- roles with the 'sales' permission (owner, manager, finance); payouts also need 'payouts'.
--
-- Definitions (also shown to sellers on the page):
--   sales       value of the store's items on orders placed in the period and not cancelled
--   not paid    the part of sales on orders not yet fully paid (unpaid, or a lay-by still part-paid)
--   refunds     refunds on returns of the store's items, by the date the refund was made
--   net sales   sales − not paid − refunds
--   orders      orders with at least one of the store's items, not cancelled
-- Item values are the price on the order line; shop-wide vouchers and delivery are not included.
BEGIN;

CREATE FUNCTION public.seller_insights(sid text, p_from date, p_to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tz constant text := 'Africa/Lusaka';
  v_today date := (now() AT TIME ZONE 'Africa/Lusaka')::date;
  v_days int; v_unit text; v_start timestamptz; v_end timestamptz; v_pstart timestamptz;
  v_payouts boolean; r jsonb;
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
  v_start := p_from::timestamp AT TIME ZONE v_tz;
  v_end := (p_to + 1)::timestamp AT TIME ZONE v_tz;
  v_pstart := (p_from - v_days)::timestamp AT TIME ZONE v_tz;   -- the same number of days just before
  v_payouts := app.seller_can(sid, 'payouts') OR app.is_staff();

  WITH li AS (
    SELECT o.id AS order_id, o.status, o.payment_status, o.created_at >= v_start AS cur,
           (o.created_at AT TIME ZONE v_tz)::date AS d, oi.product_id, oi.quantity, oi.unit_price_zmw * oi.quantity AS value,
           coalesce('u' || o.user_id, 'p' || nullif(regexp_replace(coalesce(o.recipient_phone, ''), '\D', '', 'g'), ''), 'o' || o.id) AS buyer
      FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
     WHERE p.seller_id = sid AND o.created_at >= v_pstart AND o.created_at < v_end),
  ret AS (
    SELECT rr.quantity, rr.refund_zmw, rr.status, rr.requested_at, rr.refunded_at
      FROM return_requests rr JOIN order_items oi ON oi.id = rr.order_item_id JOIN products p ON p.id = oi.product_id
     WHERE p.seller_id = sid AND (rr.requested_at >= v_pstart OR rr.refunded_at >= v_pstart)),
  per AS (
    SELECT c AS cur,
      (SELECT count(DISTINCT order_id) FROM li WHERE li.cur = c AND status <> 'cancelled') AS orders,
      (SELECT count(DISTINCT order_id) FROM li WHERE li.cur = c) AS placed,
      (SELECT count(DISTINCT order_id) FROM li WHERE li.cur = c AND status = 'cancelled') AS cancelled,
      (SELECT coalesce(sum(quantity), 0) FROM li WHERE li.cur = c AND status <> 'cancelled') AS units,
      (SELECT coalesce(sum(value), 0) FROM li WHERE li.cur = c AND status <> 'cancelled') AS sales,
      (SELECT coalesce(sum(value), 0) FROM li WHERE li.cur = c AND status <> 'cancelled' AND payment_status IN ('unpaid', 'part')) AS unpaid,
      (SELECT count(DISTINCT buyer) FROM li WHERE li.cur = c AND status <> 'cancelled') AS buyers,
      (SELECT coalesce(sum(refund_zmw), 0) FROM ret WHERE refunded_at IS NOT NULL AND refunded_at < v_end
          AND (refunded_at >= v_start) = c AND refunded_at >= v_pstart) AS refunds,
      (SELECT coalesce(sum(quantity), 0) FROM ret WHERE requested_at >= v_pstart AND requested_at < v_end
          AND (requested_at >= v_start) = c AND status <> 'declined') AS returned
    FROM unnest(ARRAY[true, false]) c),
  series AS (
    SELECT generate_series(date_trunc(v_unit, p_from::timestamp), date_trunc(v_unit, p_to::timestamp), ('1 ' || v_unit)::interval)::date AS b),
  top AS (
    SELECT li.product_id, sum(li.quantity) AS units, sum(li.value) AS sales, count(DISTINCT li.order_id) AS orders
      FROM li WHERE li.cur AND li.status <> 'cancelled' GROUP BY li.product_id)
  SELECT jsonb_build_object(
    'store', (SELECT jsonb_build_object('id', s.id, 'name', s.name) FROM sellers s WHERE s.id = sid),
    'from', p_from, 'to', p_to, 'unit', v_unit, 'days', v_days,
    'kpis', (SELECT jsonb_object_agg(CASE WHEN cur THEN 'cur' ELSE 'pre' END, jsonb_build_object(
        'sales', sales, 'unpaid', unpaid, 'refunds', refunds, 'net_sales', sales - unpaid - refunds,
        'orders', orders, 'placed', placed, 'cancelled', cancelled, 'units', units, 'buyers', buyers, 'returned', returned,
        'avg_order', CASE WHEN orders > 0 THEN round(sales / orders, 2) END,
        'cancel_rate', CASE WHEN placed > 0 THEN round(100.0 * cancelled / placed, 1) END,
        'return_rate', CASE WHEN units > 0 THEN round(100.0 * returned / units, 1) END)) FROM per),
    'series', (SELECT coalesce(jsonb_agg(jsonb_build_object('b', s.b,
        'sales', (SELECT coalesce(sum(value), 0) FROM li WHERE li.cur AND status <> 'cancelled' AND date_trunc(v_unit, li.d)::date = s.b),
        'paid', (SELECT coalesce(sum(value), 0) FROM li WHERE li.cur AND status <> 'cancelled' AND payment_status NOT IN ('unpaid', 'part') AND date_trunc(v_unit, li.d)::date = s.b),
        'orders', (SELECT count(DISTINCT order_id) FROM li WHERE li.cur AND status <> 'cancelled' AND date_trunc(v_unit, li.d)::date = s.b)) ORDER BY s.b), '[]') FROM series s),
    'top', (SELECT coalesce(jsonb_agg(jsonb_build_object('product_id', t.product_id, 'title', p.title, 'units', t.units, 'sales', t.sales,
        'orders', t.orders, 'stock', p.stock_qty, 'status', p.status) ORDER BY t.sales DESC, t.units DESC, t.product_id), '[]')
        FROM (SELECT * FROM top ORDER BY sales DESC, units DESC, product_id LIMIT 10) t JOIN products p ON p.id = t.product_id),
    'slow', (SELECT coalesce(jsonb_agg(jsonb_build_object('product_id', x.id, 'title', x.title, 'stock', x.stock_qty, 'price', x.price_zmw, 'since', x.created_at)
        ORDER BY x.stock_qty DESC NULLS LAST, x.id), '[]')
        FROM (SELECT id, title, stock_qty, price_zmw, created_at FROM products
               WHERE seller_id = sid AND status = 'active' AND coalesce(stock_qty, 1) > 0 AND created_at < v_start
                 AND id NOT IN (SELECT product_id FROM top)
               ORDER BY stock_qty DESC NULLS LAST, id LIMIT 10) x),
    'low_stock', (SELECT coalesce(jsonb_agg(jsonb_build_object('product_id', id, 'title', title, 'stock', stock_qty) ORDER BY stock_qty, id), '[]')
        FROM products WHERE seller_id = sid AND status = 'active' AND stock_qty IS NOT NULL AND stock_qty <= 3),
    'listings', (SELECT jsonb_build_object('active', count(*) FILTER (WHERE status = 'active'), 'paused', count(*) FILTER (WHERE status = 'paused'),
        'pending', count(*) FILTER (WHERE status IN ('draft', 'pending')), 'out_of_stock', count(*) FILTER (WHERE status = 'active' AND stock_qty = 0))
        FROM products WHERE seller_id = sid),
    'reviews', (SELECT jsonb_build_object('n', count(*), 'average', round(avg(rv.rating), 2))
        FROM reviews rv JOIN products p ON p.id = rv.product_id
       WHERE p.seller_id = sid AND rv.status = 'published' AND rv.created_at >= v_start AND rv.created_at < v_end),
    'performance', public.seller_performance(sid),
    'payouts', CASE WHEN v_payouts THEN (SELECT jsonb_build_object(
        'held', coalesce(sum(amount_zmw) FILTER (WHERE status = 'held'), 0),
        'due', coalesce(sum(amount_zmw) FILTER (WHERE status = 'due'), 0),
        'paid', coalesce(sum(amount_zmw) FILTER (WHERE status = 'paid' AND paid_at >= v_start AND paid_at < v_end), 0),
        'commission', coalesce(sum(commission_zmw) FILTER (WHERE status <> 'cancelled' AND created_at >= v_start AND created_at < v_end), 0))
        FROM seller_payouts WHERE seller_id = sid) END)
  INTO r;
  RETURN r;
END $$;

REVOKE ALL ON FUNCTION public.seller_insights(text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_insights(text, date, date) TO authenticated, service_role;

COMMIT;
