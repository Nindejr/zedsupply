-- Reports about listings, and on-time delivery in each seller's public record.
--
-- 1. Anyone signed in can report a listing as fake or counterfeit, prohibited, unsafe,
--    misleading, in the wrong department, or something else, with a short note. One open report
--    per person per listing, and up to 10 reports a day. Catalogue staff see open reports in the
--    admin panel, can pause the listing while deciding, and close each report as actioned or
--    dismissed. Every decision is logged.
-- 2. seller_trust() (public, shown on product pages) adds on-time delivery: of the seller's
--    parcels judged in the last 180 days, the share delivered by the end of their promised day.
--    It's shown only once at least 5 parcels have been judged, so a few orders can't identify a
--    buyer or swing it.
BEGIN;

-- ---------- 1. Listing reports ----------
CREATE TABLE listing_reports (
  id          bigserial PRIMARY KEY,
  product_id  text NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  user_id     bigint REFERENCES users (id) ON DELETE SET NULL,
  reason      text NOT NULL CHECK (reason IN ('counterfeit', 'prohibited', 'unsafe', 'misleading', 'wrong_department', 'other')),
  details     text CHECK (char_length(details) <= 500),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  decided_at  timestamptz,
  decided_by  bigint REFERENCES users (id) ON DELETE SET NULL,
  staff_note  text CHECK (char_length(staff_note) <= 500)
);
CREATE UNIQUE INDEX listing_reports_one_open ON listing_reports (product_id, user_id) WHERE status = 'open';
CREATE INDEX listing_reports_open_idx ON listing_reports (created_at) WHERE status = 'open';
ALTER TABLE listing_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON listing_reports FROM anon, authenticated;

CREATE FUNCTION public.report_listing(p_product text, p_reason text, p_details text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid bigint := app.user_id(); v_details text := nullif(btrim(coalesce(p_details, '')), '');
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in to report a listing, or message us on WhatsApp'; END IF;
  IF NOT EXISTS (SELECT 1 FROM products WHERE id = p_product) THEN RAISE EXCEPTION 'That listing wasn''t found'; END IF;
  IF p_reason IS NULL OR p_reason NOT IN ('counterfeit', 'prohibited', 'unsafe', 'misleading', 'wrong_department', 'other') THEN RAISE EXCEPTION 'Choose what''s wrong with the listing'; END IF;
  IF p_reason = 'other' AND v_details IS NULL THEN RAISE EXCEPTION 'Tell us what''s wrong with the listing'; END IF;
  IF char_length(v_details) > 500 THEN RAISE EXCEPTION 'Keep the details to 500 characters'; END IF;
  PERFORM 1 FROM users WHERE id = uid FOR UPDATE;
  IF (SELECT count(*) FROM listing_reports WHERE user_id = uid AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'You''ve sent 10 reports today. Message us on WhatsApp if there''s more.';
  END IF;
  IF EXISTS (SELECT 1 FROM listing_reports WHERE product_id = p_product AND user_id = uid AND status = 'open') THEN
    RETURN jsonb_build_object('reported', true, 'already', true);
  END IF;
  INSERT INTO listing_reports (product_id, user_id, reason, details) VALUES (p_product, uid, p_reason, v_details);
  RETURN jsonb_build_object('reported', true, 'already', false);
END $$;

-- Open reports by listing (or closed ones), for catalogue staff
CREATE FUNCTION public.staff_listing_reports(p_status text DEFAULT 'open') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app.has_role('catalogue') THEN RAISE EXCEPTION 'Your staff role doesn''t show listing reports' USING ERRCODE = '42501'; END IF;
  IF p_status NOT IN ('open', 'actioned', 'dismissed') THEN RAISE EXCEPTION 'Choose open, actioned or dismissed'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'product_id', r.product_id, 'title', p.title, 'image', p.image, 'listing_status', p.status,
      'seller_id', p.seller_id, 'seller', s.name, 'reason', r.reason, 'details', r.details, 'status', r.status, 'created_at', r.created_at,
      'decided_at', r.decided_at, 'staff_note', r.staff_note,
      'reports_on_listing', (SELECT count(*) FROM listing_reports x WHERE x.product_id = r.product_id AND x.status = 'open'))
      ORDER BY r.created_at), '[]')
    FROM (SELECT * FROM listing_reports WHERE status = p_status ORDER BY created_at DESC LIMIT 200) r
    JOIN products p ON p.id = r.product_id JOIN sellers s ON s.id = p.seller_id);
END $$;

-- Close a report; optionally pause the listing (as Listings would) in the same step
CREATE FUNCTION public.staff_decide_listing_report(report_id bigint, decision text, note text DEFAULT NULL, pause_listing boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r listing_reports;
BEGIN
  SELECT * INTO r FROM listing_reports WHERE id = report_id FOR UPDATE;
  PERFORM app.staff_only('decide_listing_report', coalesce(r.product_id, report_id::text), jsonb_build_object('report', report_id, 'decision', decision, 'note', note, 'paused', pause_listing));
  IF r.id IS NULL THEN RAISE EXCEPTION 'No report %', report_id; END IF;
  IF r.status <> 'open' THEN RAISE EXCEPTION 'That report is already closed'; END IF;
  IF decision NOT IN ('actioned', 'dismissed') THEN RAISE EXCEPTION 'Choose actioned or dismissed'; END IF;
  IF char_length(note) > 500 THEN RAISE EXCEPTION 'Keep the note to 500 characters'; END IF;
  IF pause_listing THEN PERFORM public.staff_moderate_listing(r.product_id, 'paused', coalesce(note, 'Paused after a report')); END IF;
  UPDATE listing_reports SET status = decision, decided_at = now(), decided_by = app.user_id(), staff_note = nullif(btrim(coalesce(note, '')), '')
  WHERE id = report_id;
END $$;

REVOKE ALL ON FUNCTION public.report_listing(text, text, text), public.staff_listing_reports(text),
  public.staff_decide_listing_report(bigint, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_listing(text, text, text), public.staff_listing_reports(text),
  public.staff_decide_listing_report(bigint, text, text, boolean) TO authenticated;

-- Deciding reports is the catalogue role's; the rest is as in 032
CREATE OR REPLACE FUNCTION app.action_roles(p_action text) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN p_action IN ('order_step', 'decide_cancellation', 'set_delivery_fee', 'save_delivery_rate', 'delete_delivery_rate',
      'set_delivery_settings', 'review_rider_application', 'retry_notification') THEN ARRAY['operations']
    WHEN p_action IN ('decide_complaint', 'decide_return', 'assign support case', 'hide_review', 'hide_question') THEN ARRAY['support']
    WHEN p_action IN ('moderate_listing', 'verify_seller', 'review_seller_application', 'approve_seller_application', 'save_voucher', 'decide_listing_report') THEN ARRAY['catalogue']
    WHEN p_action IN ('close_payment_attempt', 'mark_payouts_paid') THEN ARRAY['finance']
    ELSE ARRAY[]::text[] END
$$;

-- The dashboard, as in 029, with open listing reports
CREATE OR REPLACE FUNCTION public.staff_dashboard() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE today date := (now() AT TIME ZONE 'Africa/Lusaka')::date;
BEGIN
  IF NOT app.is_staff() THEN RAISE EXCEPTION 'Staff only' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'orders_today', (SELECT count(*) FROM orders WHERE (created_at AT TIME ZONE 'Africa/Lusaka')::date = today),
    'sales_today', (SELECT coalesce(sum(total_zmw + coalesce(delivery_zmw, 0)), 0) FROM orders WHERE (created_at AT TIME ZONE 'Africa/Lusaka')::date = today AND status <> 'cancelled'),
    'to_confirm', (SELECT count(*) FROM orders WHERE status = 'placed'),
    'to_dispatch', (SELECT count(*) FROM orders WHERE status = 'confirmed'),
    'in_transit', (SELECT count(*) FROM orders WHERE status = 'dispatched'),
    'fee_to_quote', (SELECT count(*) FROM orders WHERE fulfilment = 'delivery' AND delivery_zmw IS NULL AND status IN ('placed', 'confirmed')),
    'payments_to_check', (SELECT count(*) FROM payment_attempts WHERE state = 'unknown' OR (state IN ('created', 'submitted') AND created_at < now() - interval '30 minutes')),
    'cancellations', (SELECT count(*) FROM order_cancellations WHERE status = 'requested'),
    'returns', (SELECT count(*) FROM return_requests WHERE status IN ('requested', 'approved', 'collected', 'received')),
    'complaints', (SELECT count(*) FROM complaints WHERE status NOT IN ('resolved', 'closed')),
    'seller_applications', (SELECT count(*) FROM seller_applications WHERE status IN ('new', 'review')),
    'rider_applications', (SELECT count(*) FROM rider_applications WHERE status IN ('new', 'review', 'vetting')),
    'listings_to_review', (SELECT count(*) FROM products WHERE status = 'pending'),
    'listing_reports', (SELECT count(*) FROM listing_reports WHERE status = 'open'),
    'messages_failed', (SELECT count(*) FROM notifications WHERE status = 'failed'),
    'messages_waiting', (SELECT count(*) FROM notifications WHERE status IN ('queued', 'processing')),
    'staff_actions_today', (SELECT count(*) FROM staff_actions WHERE (created_at AT TIME ZONE 'Africa/Lusaka')::date = today));
END $$;

-- ---------- 2. On-time delivery in the seller's public record ----------
CREATE OR REPLACE FUNCTION public.seller_trust(sid text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH judged AS (
    -- Parcels whose promised day has passed, in the last 180 days: on time if delivered by its end
    SELECT pc.latest_date, least(o.delivered_at, (SELECT min(e.occurred_at) FROM courier_tracking_events e
             WHERE e.order_id = pc.order_id AND e.seller_id = pc.seller_id AND e.status = 'delivered')) AS delivered
    FROM order_parcels pc JOIN orders o ON o.id = pc.order_id
    WHERE pc.seller_id = sid AND pc.latest_date IS NOT NULL AND pc.latest_date < (now() AT TIME ZONE 'Africa/Lusaka')::date
      AND pc.latest_date >= (now() AT TIME ZONE 'Africa/Lusaka')::date - 180 AND o.status IN ('confirmed', 'dispatched', 'delivered')
  ), on_time AS (
    SELECT count(*) AS n, count(*) FILTER (WHERE delivered IS NOT NULL AND delivered < ((latest_date + 1)::timestamp AT TIME ZONE 'Africa/Lusaka')) AS ok FROM judged
  )
  SELECT jsonb_build_object(
    'verified', s.verified,
    'member_since', s.created_at::date,
    'orders_delivered', (SELECT count(DISTINCT o.id) FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
                          WHERE p.seller_id = s.id AND o.status = 'delivered'),
    'rating', (SELECT round(sum(p.average_rating * p.total_reviews_count) / nullif(sum(p.total_reviews_count), 0), 1) FROM products p WHERE p.seller_id = s.id AND p.status = 'active'),
    'reviews', (SELECT coalesce(sum(p.total_reviews_count), 0) FROM products p WHERE p.seller_id = s.id AND p.status = 'active'),
    'reply_hours', (SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM c.responded_at - c.created_at) / 3600)::numeric, 1)
                     FROM price_commitments c JOIN products p ON p.id = c.product_id
                     WHERE p.seller_id = s.id AND c.responded_at IS NOT NULL AND c.created_at > now() - interval '90 days'),
    'upheld_complaints_90d', (SELECT count(*) FROM complaints c WHERE c.seller_id = s.id AND c.upheld AND c.created_at > now() - interval '90 days'),
    'on_time_parcels', (SELECT n FROM on_time),
    'on_time_pct', (SELECT CASE WHEN n >= 5 THEN round(100.0 * ok / n) END FROM on_time))
  FROM sellers s WHERE s.id = sid
$$;
COMMIT;
