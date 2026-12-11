BEGIN;

-- A payment prompt may settle after the buyer checks the order.
CREATE OR REPLACE FUNCTION app.cancel_state(o orders) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN o.status = 'cancelled' THEN jsonb_build_object('state', 'cancelled', 'message', 'This order is cancelled.')
    WHEN o.status = 'delivered' THEN jsonb_build_object('state', 'too_late', 'message', 'This order is delivered, so it can''t be cancelled. You can ask for a return instead.')
    WHEN o.status = 'dispatched' THEN jsonb_build_object('state', 'too_late', 'message', 'This order is on its way, so it can''t be cancelled now. Once it arrives you can ask for a return.')
    WHEN EXISTS (SELECT 1 FROM order_cancellations c WHERE c.order_id = o.id AND c.status = 'requested')
      THEN jsonb_build_object('state', 'pending', 'message', 'You''ve asked to cancel. Zed Supply is checking with the seller.')
    WHEN EXISTS (SELECT 1 FROM payment_attempts a WHERE a.order_id = o.id AND a.state IN ('created', 'submitted', 'unknown'))
      THEN jsonb_build_object('state', 'request', 'message', 'You can ask to cancel. Zed Supply will check the pending payment before deciding.')
    WHEN o.status = 'placed' AND coalesce(o.paid_zmw, 0) = 0
      THEN jsonb_build_object('state', 'instant', 'message', 'You can cancel now, free of charge. Nothing has been paid and the order isn''t confirmed yet.')
    ELSE jsonb_build_object('state', 'request', 'message', 'You can ask to cancel, free of charge. Zed Supply checks with the seller first, and if it''s approved, anything you''ve paid is refunded.')
  END
$$;

CREATE OR REPLACE FUNCTION public.cancel_my_order(order_ref text, reason text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o orders; s jsonb; why text := nullif(btrim(reason), '');
BEGIN
  SELECT * INTO o FROM orders WHERE ref = upper(btrim(order_ref)) AND user_id = app.user_id() FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'No order % on your account', order_ref; END IF;
  IF char_length(why) > 200 THEN RAISE EXCEPTION 'Keep the reason to 200 characters'; END IF;
  s := app.cancel_state(o);
  IF s ->> 'state' = 'instant' THEN
    INSERT INTO order_cancellations (order_id, reason, status, decided_at, refund_zmw, note)
      VALUES (o.id, coalesce(why, 'Cancelled by the buyer'), 'approved', now(), 0, 'Cancelled by the buyer before confirmation');
    UPDATE orders SET status = 'cancelled' WHERE id = o.id;
    RETURN jsonb_build_object('state', 'cancelled', 'message', 'Your order is cancelled.');
  ELSIF s ->> 'state' = 'request' THEN
    INSERT INTO order_cancellations (order_id, reason) VALUES (o.id, coalesce(why, 'Asked by the buyer'));
    RETURN jsonb_build_object('state', 'pending', 'message', 'You''ve asked to cancel. Zed Supply is checking with the seller.');
  END IF;
  RAISE EXCEPTION '%', s ->> 'message';
END $$;

-- Use the same order lock as payment initiation and shipment recording before approval.
CREATE OR REPLACE FUNCTION public.check_cancellation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE st text;
BEGIN
  SELECT status INTO st FROM orders
  WHERE id = NEW.order_id
    AND (TG_OP <> 'INSERT' OR auth.uid() IS NULL OR user_id = app.user_id())
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No order available for cancellation'; END IF;
  IF (TG_OP = 'INSERT' OR (NEW.status = 'approved' AND OLD.status = 'requested'))
     AND st NOT IN ('placed', 'confirmed') THEN
    RAISE EXCEPTION 'Order % is already %; contact support about next steps', NEW.order_id, st;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status = 'approved' AND OLD.status = 'requested' THEN
    IF EXISTS (SELECT 1 FROM payment_attempts a WHERE a.order_id = NEW.order_id AND a.state IN ('created', 'submitted', 'unknown')) THEN
      RAISE EXCEPTION 'Resolve the pending payment before approving cancellation';
    END IF;
    UPDATE orders SET status = 'cancelled' WHERE id = NEW.order_id;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.check_cancellation() FROM PUBLIC, anon, authenticated;

-- Only structured progress is public. Courier text and external tracking references
-- can expose delivery details outside the shared link's expiry and revocation rules.
CREATE OR REPLACE FUNCTION public.track_parcel(token text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o orders;
BEGIN
  IF token IS NULL OR token !~ '^[0-9a-f]{32}$' THEN RETURN jsonb_build_object('available', false); END IF;
  SELECT * INTO o FROM orders WHERE track_token = token;
  IF o.id IS NULL OR NOT app.tracking_open(o) THEN RETURN jsonb_build_object('available', false); END IF;
  RETURN jsonb_build_object('available', true, 'ref', o.ref, 'status', o.status, 'fulfilment', o.fulfilment,
    'dispatched_at', o.dispatched_at, 'delivered_at', o.delivered_at,
    'parcels', (SELECT coalesce(jsonb_agg(jsonb_build_object('store', coalesce(s.name, pa.seller_id), 'speed', pa.speed, 'latest_date', pa.latest_date,
        'updates', (SELECT coalesce(jsonb_agg(jsonb_build_object('status', t.status, 'at', t.occurred_at) ORDER BY t.occurred_at DESC), '[]')
          FROM courier_tracking_events t WHERE t.order_id = o.id AND t.seller_id = pa.seller_id)) ORDER BY pa.seller_id), '[]')
      FROM order_parcels pa LEFT JOIN sellers s ON s.id = pa.seller_id WHERE pa.order_id = o.id),
    'events', (SELECT coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'at', e.created_at, 'handover', e.handover) ORDER BY e.created_at), '[]')
      FROM shipment_events e WHERE e.order_id = o.id));
END $$;

COMMIT;
