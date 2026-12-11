-- Ideas from how Yango handles deliveries, fitted to Zed Supply:
--  1. Sellers see a buyer's name, phone and address only while they need them: from the
--     shop's confirmation until 3 days after delivery. Each look is recorded.
--  2. Buyers see before they act whether cancelling is instant, needs the shop's approval or
--     is too late, and cancel from the order page.
--  3. Buyers can share a tracking link that works only while the parcel is on its way and
--     for 2 days after delivery. It shows progress, never names, addresses or phone numbers.

-- ---------- 1. Buyer contact, only while it's needed ----------
-- Sellers no longer read whole order rows (receipt email, TPIN, notes). They list their
-- orders through seller_orders and open the contact through seller_order_contact.
DROP POLICY "Your orders, or orders for your store" ON orders;
CREATE POLICY "Your orders" ON orders FOR SELECT TO authenticated USING (user_id = app.user_id() OR app.is_staff());

CREATE TABLE buyer_contact_views (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id bigint NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  seller_id text NOT NULL,
  user_id bigint REFERENCES users(id) ON DELETE SET NULL,
  viewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX buyer_contact_views_order_idx ON buyer_contact_views (order_id);
ALTER TABLE buyer_contact_views ENABLE ROW LEVEL SECURITY;
CREATE POLICY "The owner reads contact views" ON buyer_contact_views FOR SELECT TO authenticated USING (app.is_owner());
GRANT SELECT ON buyer_contact_views TO authenticated;

-- When the contact closes: null while it is open with no end yet, a time once delivered
CREATE FUNCTION app.contact_closes(st text, delivered timestamptz) RETURNS timestamptz
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT CASE WHEN st = 'delivered' THEN coalesce(delivered, 'epoch'::timestamptz) + interval '3 days' END
$$;
CREATE FUNCTION app.contact_open(st text, delivered timestamptz) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT st IN ('confirmed', 'dispatched') OR (st = 'delivered' AND app.contact_closes(st, delivered) > now())
$$;
REVOKE ALL ON FUNCTION app.contact_closes(text, timestamptz), app.contact_open(text, timestamptz) FROM PUBLIC, anon, authenticated;

-- A store's orders, newest first, with only what the store needs to pack and send them
CREATE FUNCTION public.seller_orders(store_id text, p_before timestamptz DEFAULT NULL, p_limit integer DEFAULT 25) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app.seller_can(store_id, 'orders') THEN RAISE EXCEPTION 'Your store role doesn''t include orders' USING ERRCODE = '42501'; END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Choose 1 to 100 orders'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(row ORDER BY (row ->> 'created_at')::timestamptz DESC), '[]') FROM (
    SELECT jsonb_build_object('ref', o.ref, 'status', o.status, 'created_at', o.created_at, 'fulfilment', o.fulfilment,
        'town', o.buyer_town, 'delivered_at', o.delivered_at,
        'contact_open', app.contact_open(o.status, o.delivered_at), 'contact_closes', app.contact_closes(o.status, o.delivered_at),
        'items', (SELECT jsonb_agg(jsonb_build_object('product_id', i.product_id, 'title', p.title, 'quantity', i.quantity, 'unit_price', i.unit_price_zmw) ORDER BY i.id)
          FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = o.id AND p.seller_id = store_id),
        'parcel', (SELECT jsonb_build_object('speed', pa.speed, 'fee', pa.fee_zmw, 'latest_date', pa.latest_date, 'tracking_ref', pa.tracking_ref)
          FROM order_parcels pa WHERE pa.order_id = o.id AND pa.seller_id = store_id)) AS row
    FROM orders o
    WHERE EXISTS (SELECT 1 FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = o.id AND p.seller_id = store_id)
      AND (p_before IS NULL OR o.created_at < p_before)
    ORDER BY o.created_at DESC LIMIT p_limit) list);
END $$;

-- The buyer's delivery contact for one order, while it is open. Every look is recorded.
CREATE FUNCTION public.seller_order_contact(order_ref text, store_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o orders;
BEGIN
  IF NOT app.seller_can(store_id, 'orders') THEN RAISE EXCEPTION 'Your store role doesn''t include orders' USING ERRCODE = '42501'; END IF;
  SELECT * INTO o FROM orders WHERE ref = upper(btrim(order_ref));
  IF o.id IS NULL OR NOT EXISTS (SELECT 1 FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = o.id AND p.seller_id = store_id) THEN
    RAISE EXCEPTION 'No order % for this store', order_ref;
  END IF;
  IF o.status = 'placed' THEN RAISE EXCEPTION 'The buyer''s contact opens once Zed Supply confirms the order.'; END IF;
  IF NOT app.contact_open(o.status, o.delivered_at) THEN
    RAISE EXCEPTION 'The buyer''s contact closed %. Ask Zed Supply support if you still need to reach them.',
      CASE WHEN o.status = 'cancelled' THEN 'when the order was cancelled' ELSE '3 days after delivery' END;
  END IF;
  INSERT INTO buyer_contact_views (order_id, seller_id, user_id) VALUES (o.id, store_id, app.user_id());
  RETURN jsonb_build_object('ref', o.ref, 'name', coalesce(o.contact_name, (SELECT name FROM users WHERE id = o.user_id)),
    'phone', coalesce(o.recipient_phone, (SELECT phone FROM users WHERE id = o.user_id)),
    'deliver_to', o.deliver_to, 'town', o.buyer_town, 'fulfilment', o.fulfilment, 'closes', app.contact_closes(o.status, o.delivered_at));
END $$;
REVOKE ALL ON FUNCTION public.seller_orders(text, timestamptz, integer), public.seller_order_contact(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_orders(text, timestamptz, integer), public.seller_order_contact(text, text) TO authenticated;

-- ---------- 2. Cancelling: say first what will happen ----------
CREATE FUNCTION app.cancel_state(o orders) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN o.status = 'cancelled' THEN jsonb_build_object('state', 'cancelled', 'message', 'This order is cancelled.')
    WHEN o.status = 'delivered' THEN jsonb_build_object('state', 'too_late', 'message', 'This order is delivered, so it can''t be cancelled. You can ask for a return instead.')
    WHEN o.status = 'dispatched' THEN jsonb_build_object('state', 'too_late', 'message', 'This order is on its way, so it can''t be cancelled now. Once it arrives you can ask for a return.')
    WHEN EXISTS (SELECT 1 FROM order_cancellations c WHERE c.order_id = o.id AND c.status = 'requested')
      THEN jsonb_build_object('state', 'pending', 'message', 'You''ve asked to cancel. Zed Supply is checking with the seller.')
    WHEN o.status = 'placed' AND coalesce(o.paid_zmw, 0) = 0
      THEN jsonb_build_object('state', 'instant', 'message', 'You can cancel now, free of charge. Nothing has been paid and the order isn''t confirmed yet.')
    ELSE jsonb_build_object('state', 'request', 'message', 'You can ask to cancel, free of charge. Zed Supply checks with the seller first, and if it''s approved, anything you''ve paid is refunded.')
  END
$$;
REVOKE ALL ON FUNCTION app.cancel_state(orders) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.cancel_options(order_ref text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o orders;
BEGIN
  SELECT * INTO o FROM orders WHERE ref = upper(btrim(order_ref)) AND user_id = app.user_id();
  IF o.id IS NULL THEN RAISE EXCEPTION 'No order % on your account', order_ref; END IF;
  RETURN app.cancel_state(o);
END $$;

CREATE FUNCTION public.cancel_my_order(order_ref text, reason text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o orders; s jsonb; why text := nullif(btrim(reason), '');
BEGIN
  SELECT * INTO o FROM orders WHERE ref = upper(btrim(order_ref)) AND user_id = app.user_id() FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'No order % on your account', order_ref; END IF;
  IF char_length(why) > 300 THEN RAISE EXCEPTION 'Keep the reason to 300 characters'; END IF;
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
REVOKE ALL ON FUNCTION public.cancel_options(text), public.cancel_my_order(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_options(text), public.cancel_my_order(text, text) TO authenticated;

-- ---------- 3. A tracking link to share ----------
ALTER TABLE orders ADD COLUMN track_token text UNIQUE CHECK (track_token ~ '^[0-9a-f]{32}$');

CREATE FUNCTION app.tracking_open(o orders) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT o.status = 'dispatched' OR (o.status = 'delivered' AND coalesce(o.delivered_at, 'epoch'::timestamptz) > now() - interval '2 days')
$$;
REVOKE ALL ON FUNCTION app.tracking_open(orders) FROM PUBLIC, anon, authenticated;

-- The buyer turns sharing on (a new link) or off (the old link stops working)
CREATE FUNCTION public.order_tracking_link(order_ref text, share boolean DEFAULT true) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o orders;
BEGIN
  SELECT * INTO o FROM orders WHERE ref = upper(btrim(order_ref)) AND user_id = app.user_id() FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'No order % on your account', order_ref; END IF;
  IF NOT share THEN
    UPDATE orders SET track_token = NULL WHERE id = o.id;
    RETURN jsonb_build_object('token', NULL);
  END IF;
  IF NOT app.tracking_open(o) THEN RAISE EXCEPTION 'A tracking link is available once your order is on its way.'; END IF;
  IF o.track_token IS NULL THEN
    UPDATE orders SET track_token = replace(gen_random_uuid()::text, '-', '') WHERE id = o.id RETURNING * INTO o;
  END IF;
  RETURN jsonb_build_object('token', o.track_token, 'until', CASE WHEN o.status = 'delivered' THEN coalesce(o.delivered_at, now()) + interval '2 days' END);
END $$;
REVOKE ALL ON FUNCTION public.order_tracking_link(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.order_tracking_link(text, boolean) TO authenticated;

-- What anyone holding the link sees: progress only
CREATE FUNCTION public.track_parcel(token text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o orders;
BEGIN
  IF token IS NULL OR token !~ '^[0-9a-f]{32}$' THEN RETURN jsonb_build_object('available', false); END IF;
  SELECT * INTO o FROM orders WHERE track_token = token;
  IF o.id IS NULL OR NOT app.tracking_open(o) THEN RETURN jsonb_build_object('available', false); END IF;
  RETURN jsonb_build_object('available', true, 'ref', o.ref, 'status', o.status, 'fulfilment', o.fulfilment,
    'dispatched_at', o.dispatched_at, 'delivered_at', o.delivered_at,
    'parcels', (SELECT coalesce(jsonb_agg(jsonb_build_object('store', coalesce(s.name, pa.seller_id), 'speed', pa.speed, 'latest_date', pa.latest_date,
        'courier_id', pa.courier_id, 'tracking_ref', pa.tracking_ref,
        'updates', (SELECT coalesce(jsonb_agg(jsonb_build_object('status', t.status, 'description', t.description, 'location', t.location, 'at', t.occurred_at) ORDER BY t.occurred_at DESC), '[]')
          FROM courier_tracking_events t WHERE t.order_id = o.id AND t.seller_id = pa.seller_id)) ORDER BY pa.seller_id), '[]')
      FROM order_parcels pa LEFT JOIN sellers s ON s.id = pa.seller_id WHERE pa.order_id = o.id),
    'events', (SELECT coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'at', e.created_at, 'handover', e.handover) ORDER BY e.created_at), '[]')
      FROM shipment_events e WHERE e.order_id = o.id));
END $$;
REVOKE ALL ON FUNCTION public.track_parcel(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_parcel(text) TO anon, authenticated;

-- ---------- Retention: contact views are kept a year ----------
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
  -- Links stop working by themselves; clearing them keeps old ones from coming back
  UPDATE orders SET track_token = NULL WHERE track_token IS NOT NULL AND NOT app.tracking_open(orders);
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION app.purge_expired() FROM PUBLIC, anon, authenticated;
