-- Sample activity for the STAGING admin analytics and the sample stores' Store insights.
-- Staging only: it refuses to run unless the staging sample stores (db/staging-products.sql) are loaded.
--
-- Fictional buyers, orders, payments, refunds, seller payouts, parcels, cancellations, returns,
-- reviews, complaints and product views over the last 180 days, so every chart has something to
-- show and the "previous period" comparisons work for 7, 30 and 90 days. Dates are relative to
-- when it runs. Nothing is sent: the messages that new orders and payments queue are deleted in
-- the same transaction.
--
-- Every row is marked so db/staging-activity-remove.sql can take it all out again:
--   buyers: e-mail ending @sample.invalid     orders: ref ZS-FK…        payments: provider sample-seed
--   complaints: ref ZC-FK…                    product views: every count for a staging-sample- product
-- To refresh the dates later, run the removal file, then this one.
--
-- Run it in the staging SQL Editor, or from the staging checkout:
--   npx supabase db query --linked -f db/staging-activity.sql
BEGIN;
SET LOCAL search_path = public, pg_temp;

DO $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Africa/Lusaka')::date;
  v_day date; v_at timestamptz; v_n int; v_seq int := 0; v_age numeric; r numeric;
  v_user bigint; v_phone text; v_name text; v_town text; v_prov text;
  v_status text; v_fulfil text; v_speed text; v_maxd int; v_delivery numeric; v_method text; v_plan text;
  v_voucher text; v_sub numeric; v_disc numeric; v_total numeric; v_amount numeric; v_paid numeric; v_deposit numeric;
  v_disp timestamptz; v_deliv timestamptz; v_paid_at timestamptz; v_order bigint; v_ref text; v_pay bigint;
  v_sellers int; v_k int; p record;
BEGIN
  IF (SELECT count(*) FROM products WHERE id LIKE 'staging-sample-%' AND status = 'active') < 10 THEN
    RAISE EXCEPTION 'Staging only: load db/staging-products.sql first. Nothing was changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM orders WHERE ref LIKE 'ZS-FK%') OR EXISTS (SELECT 1 FROM users WHERE email LIKE '%@sample.invalid') THEN
    RAISE EXCEPTION 'Sample activity is already loaded. Run db/staging-activity-remove.sql first. Nothing was changed.';
  END IF;
  PERFORM setseed(0.2027);
  CREATE TEMP TABLE fk_lines (product_id text, seller_id text, quantity int, price numeric) ON COMMIT DROP;

  -- 120 buyer accounts that sign up over the period, more of them lately (no sign-in, no phone, so nothing can reach them)
  INSERT INTO users (name, email, created_at)
  SELECT 'Sample buyer ' || n, 'buyer' || lpad(n::text, 3, '0') || '@sample.invalid',
    now() - make_interval(days => (185 * random() ^ 1.4)::int, hours => (random() * 14)::int)
  FROM generate_series(1, 120) n;

  FOR d IN REVERSE 179..0 LOOP
    v_day := v_today - d;
    -- Slowly growing, busier on Fridays and Saturdays and at month end
    v_n := greatest(0, round(1.5 + (179 - d) * 0.032 + CASE WHEN extract(isodow FROM v_day) IN (5, 6) THEN 2 ELSE 0 END
      + CASE WHEN extract(day FROM v_day) >= 25 THEN 1.5 ELSE 0 END + random() * 3 - 1.5))::int;
    FOR i IN 1 .. v_n LOOP
      v_seq := v_seq + 1;
      v_ref := 'ZS-FK' || lpad(v_seq::text, 5, '0');
      r := random();
      v_at := (v_day::timestamp + make_interval(hours => CASE WHEN r < 0.15 THEN 7 + (random() * 3)::int WHEN r < 0.75 THEN 10 + (random() * 7)::int ELSE 17 + (random() * 5)::int END,
        mins => (random() * 59)::int)) AT TIME ZONE 'Africa/Lusaka';
      IF v_at > now() - interval '10 minutes' THEN v_at := now() - make_interval(mins => 10 + (random() * 240)::int); END IF;
      v_age := extract(epoch FROM now() - v_at) / 3600.0;

      -- Buyer: an account that existed by then (repeat buyers happen naturally), or a guest
      v_user := NULL;
      IF random() < 0.62 THEN
        SELECT id INTO v_user FROM users WHERE email LIKE '%@sample.invalid' AND created_at <= v_at ORDER BY random() * (0.25 + (id % 9) / 8.0) LIMIT 1;
      END IF;
      IF v_user IS NULL THEN
        v_phone := '+260000' || lpad((1 + (random() * 299)::int)::text, 6, '0'); v_name := 'Sample guest';
      ELSE v_phone := NULL; v_name := 'Sample buyer'; END IF;

      SELECT t.name, t.province_id INTO v_town, v_prov FROM towns t
      ORDER BY CASE t.province_id WHEN 'lusaka' THEN random() * 0.35 WHEN 'copperbelt' THEN random() * 0.6 WHEN 'southern' THEN random() * 0.85 ELSE random() END LIMIT 1;

      -- Order lines: one to three sample products, some more popular than others
      TRUNCATE fk_lines;
      v_k := 1 + (random() < 0.3)::int + (random() < 0.08)::int;
      INSERT INTO fk_lines SELECT pr.id, pr.seller_id, 1 + (random() < 0.18)::int + (random() < 0.05)::int, pr.price_zmw
      FROM products pr WHERE pr.id LIKE 'staging-sample-%' AND pr.status = 'active' AND pr.price_zmw > 0 AND coalesce(pr.pricing_mode::text, 'fixed') = 'fixed'
      ORDER BY random() * (1 + abs(hashtext(pr.id)) % 5) LIMIT v_k;
      SELECT sum(quantity * price), count(DISTINCT seller_id) INTO v_sub, v_sellers FROM fk_lines;

      v_fulfil := CASE WHEN random() < 0.78 THEN 'delivery' ELSE 'collection' END;
      v_speed := CASE WHEN v_fulfil = 'collection' THEN NULL WHEN v_prov = 'lusaka' AND random() < 0.08 THEN 'same_day' WHEN random() < 0.22 THEN 'express' ELSE 'standard' END;
      v_maxd := CASE v_speed WHEN 'same_day' THEN 1 WHEN 'express' THEN 2 ELSE CASE WHEN v_prov = 'lusaka' THEN 3 ELSE 5 END END;
      v_delivery := CASE WHEN v_fulfil = 'collection' THEN 0
        WHEN v_speed = 'same_day' THEN 95 WHEN v_prov = 'lusaka' THEN CASE WHEN v_speed = 'express' THEN 75 ELSE 45 END
        ELSE CASE WHEN v_speed = 'express' THEN 160 ELSE 95 END END;
      r := random();
      v_voucher := CASE WHEN r < 0.10 THEN 'SAMPLE10' WHEN r < 0.15 AND v_sub >= 300 THEN 'WELCOME50' END;
      v_disc := CASE v_voucher WHEN 'SAMPLE10' THEN round(v_sub * 0.10) WHEN 'WELCOME50' THEN 50 ELSE 0 END;
      v_total := v_sub - v_disc; v_amount := v_total + v_delivery;
      r := random();
      v_method := CASE WHEN r < 0.35 THEN 'mtn' WHEN r < 0.58 THEN 'airtel' WHEN r < 0.78 THEN 'cod' WHEN r < 0.87 THEN 'card' WHEN r < 0.95 THEN 'bank' ELSE 'zamtel' END;
      v_plan := CASE WHEN v_sub >= 1500 AND v_method <> 'cod' AND random() < 0.25 THEN 'layby' ELSE 'full' END;
      v_deposit := CASE WHEN v_plan = 'layby' THEN round(v_amount * 0.3) END;

      -- Where it got to: newer orders are still moving, a few older ones were cancelled or ran late
      r := random();
      v_status := CASE
        WHEN r < 0.05 THEN 'cancelled'
        WHEN v_age < 18 THEN CASE WHEN r < 0.7 THEN 'placed' ELSE 'confirmed' END
        WHEN v_age < 40 THEN CASE WHEN r < 0.25 THEN 'placed' WHEN r < 0.65 THEN 'confirmed' ELSE 'dispatched' END
        WHEN v_age < 100 THEN CASE WHEN r < 0.12 THEN 'confirmed' WHEN r < 0.5 THEN 'dispatched' ELSE 'delivered' END
        WHEN r < 0.08 THEN 'cancelled' WHEN r < 0.1 THEN 'dispatched' ELSE 'delivered' END;
      v_disp := CASE WHEN v_status IN ('dispatched', 'delivered') THEN v_at + make_interval(hours => 4 + (random() * 40)::int) END;
      v_deliv := CASE WHEN v_status = 'delivered' THEN v_disp + make_interval(hours => CASE v_speed WHEN 'same_day' THEN 3 + (random() * 6)::int
        WHEN 'express' THEN 18 + (random() * 40)::int WHEN 'standard' THEN 24 + (random() * (v_maxd * 30))::int ELSE 2 + (random() * 30)::int END) END;
      IF v_disp > now() THEN v_disp := now() - interval '1 hour'; END IF;
      IF v_deliv > now() THEN v_status := 'dispatched'; v_deliv := NULL; END IF;

      -- Payment: mobile money, card and bank are paid at checkout (a few never finish);
      -- cash on delivery is paid on delivery; lay-by starts with a deposit
      v_paid := 0; v_paid_at := NULL;
      IF v_method = 'cod' THEN
        IF v_status = 'delivered' THEN v_paid := v_amount; v_paid_at := v_deliv; END IF;
      ELSIF v_plan = 'layby' THEN
        v_paid := CASE WHEN v_status = 'delivered' THEN v_amount ELSE v_deposit END; v_paid_at := v_at + interval '6 minutes';
      ELSIF v_status <> 'placed' OR random() < 0.8 THEN
        v_paid := v_amount; v_paid_at := v_at + make_interval(mins => 2 + (random() * 20)::int);
      END IF;

      INSERT INTO orders (ref, user_id, status, created_at, dispatched_at, delivered_at, recipient_phone, contact_name, buyer_town, buyer_province_id,
        fulfilment, delivery_scope, delivery_speed, delivery_source, deliver_to, payment_method, payment_plan, deposit_zmw, layby_due, voucher_code,
        subtotal_zmw, discount_zmw, delivery_zmw, total_zmw, paid_zmw, payment_status)
      VALUES (v_ref, v_user, CASE WHEN v_status = 'cancelled' THEN 'placed' ELSE v_status END, v_at, v_disp, v_deliv, v_phone, CASE WHEN v_user IS NULL THEN v_name END, v_town, v_prov,
        v_fulfil, CASE WHEN v_fulfil = 'delivery' THEN 'country' END, v_speed, CASE WHEN v_fulfil = 'delivery' THEN 'rate_card' END,
        CASE WHEN v_fulfil = 'delivery' THEN 'Sample address, ' || v_town END, v_method, v_plan, v_deposit,
        CASE WHEN v_plan = 'layby' THEN v_day + 30 END, v_voucher, v_sub, v_disc, v_delivery, v_total, v_paid,
        CASE WHEN v_paid >= v_amount THEN 'paid' WHEN v_paid > 0 THEN 'part' ELSE 'unpaid' END)
      RETURNING id INTO v_order;
      INSERT INTO order_items (order_id, product_id, quantity, unit_price_zmw) SELECT v_order, product_id, quantity, price FROM fk_lines;

      IF v_fulfil = 'delivery' THEN
        INSERT INTO order_parcels (order_id, seller_id, zone, speed, courier_id, weight_kg, fee_zmw, source, min_days, max_days, courier_status)
        SELECT v_order, s.seller_id, CASE WHEN v_prov = 'lusaka' THEN 'town' ELSE 'country' END, v_speed,
          CASE WHEN random() < 0.55 THEN NULL ELSE (ARRAY['zampost', 'mercury', 'kingsway', 'rapidriders'])[1 + (random() * 3)::int] END,
          round((1 + random() * 6)::numeric, 1), round(v_delivery / v_sellers, 2), 'rate_card', 1, v_maxd,
          CASE v_status WHEN 'dispatched' THEN 'in_transit' WHEN 'delivered' THEN 'delivered' END
        FROM (SELECT DISTINCT seller_id FROM fk_lines) s;
      END IF;

      IF v_paid > 0 THEN
        INSERT INTO payments (order_id, provider, provider_ref, method, amount_zmw, status, created_at, updated_at)
        VALUES (v_order, 'sample-seed', 'FK-' || v_ref, CASE v_method WHEN 'cod' THEN 'cash' ELSE v_method END,
          CASE WHEN v_plan = 'layby' THEN v_deposit ELSE v_paid END, 'paid', v_paid_at, v_paid_at)
        RETURNING id INTO v_pay;
        IF v_plan = 'layby' AND v_paid > v_deposit THEN
          INSERT INTO payments (order_id, provider, provider_ref, method, amount_zmw, status, created_at, updated_at)
          VALUES (v_order, 'sample-seed', 'FK-' || v_ref || '-2', v_method, v_paid - v_deposit, 'paid', v_deliv - interval '2 hours', v_deliv - interval '2 hours');
        END IF;
      END IF;

      IF v_status = 'cancelled' THEN
        INSERT INTO order_cancellations (order_id, reason, status, requested_at, decided_at, refund_zmw, refunded_at)
        VALUES (v_order, (ARRAY['Ordered by mistake', 'Found it cheaper elsewhere', 'Delivery takes too long', 'Out of stock'])[1 + (random() * 3)::int],
          'approved', v_at + interval '2 hours', v_at + interval '5 hours',
          CASE WHEN v_paid > 0 THEN v_paid END, CASE WHEN v_paid > 0 THEN v_at + interval '1 day' END);
        UPDATE orders SET status = 'cancelled' WHERE id = v_order;
        IF v_paid > 0 THEN
          INSERT INTO refund_events (payment_id, provider_ref, amount_zmw, created_at) VALUES (v_pay, 'FK-REF-' || v_ref, v_paid, v_at + interval '1 day');
          UPDATE payments SET status = 'refunded' WHERE id = v_pay;
          UPDATE orders SET payment_status = 'refunded' WHERE id = v_order;
        END IF;
      END IF;

      -- Sellers are paid for delivered orders, less a 10% sample commission, after 7 days
      IF v_status = 'delivered' THEN
        INSERT INTO seller_payouts (seller_id, order_id, amount_zmw, commission_zmw, status, release_after, paid_at, reference, created_at)
        SELECT l.seller_id, v_order, round(sum(l.quantity * l.price) * 0.9, 2), round(sum(l.quantity * l.price) * 0.1, 2),
          CASE WHEN v_deliv < now() - interval '9 days' THEN 'paid' WHEN v_deliv < now() - interval '7 days' THEN 'due' ELSE 'held' END,
          v_deliv + interval '7 days', CASE WHEN v_deliv < now() - interval '9 days' THEN v_deliv + interval '8 days' END,
          CASE WHEN v_deliv < now() - interval '9 days' THEN 'FK-PAYOUT-' || v_ref END, v_deliv
        FROM fk_lines l GROUP BY l.seller_id;
      END IF;
    END LOOP;
  END LOOP;

  -- Returns: a few delivered items come back, most refunded to mobile money
  FOR p IN SELECT i.id AS item, i.unit_price_zmw AS price, o.delivered_at, o.ref FROM order_items i JOIN orders o ON o.id = i.order_id
           WHERE o.ref LIKE 'ZS-FK%' AND o.status = 'delivered' AND random() < 0.035 LOOP
    r := random();
    INSERT INTO return_requests (order_item_id, quantity, kind, details, status, requested_at, received_at, refund_zmw, refund_method, refunded_at)
    VALUES (p.item, 1, (ARRAY['faulty', 'damaged', 'wrong', 'not_described', 'change_of_mind'])[1 + (random() * 4)::int]::return_kind,
      'Sample return for testing the admin analytics.',
      (CASE WHEN p.delivered_at > now() - interval '6 days' THEN 'requested' WHEN r < 0.15 THEN 'declined' WHEN r < 0.25 THEN 'replaced' ELSE 'refunded' END)::return_status,
      least(now(), p.delivered_at + interval '2 days'),
      CASE WHEN p.delivered_at <= now() - interval '6 days' AND r >= 0.15 THEN p.delivered_at + interval '4 days' END,
      CASE WHEN p.delivered_at <= now() - interval '6 days' AND r >= 0.25 THEN p.price END,
      CASE WHEN p.delivered_at <= now() - interval '6 days' AND r >= 0.25 THEN 'mobile'::refund_method END,
      CASE WHEN p.delivered_at <= now() - interval '6 days' AND r >= 0.25 THEN p.delivered_at + interval '5 days' END);
    IF p.delivered_at <= now() - interval '6 days' AND r >= 0.25 THEN
      INSERT INTO refund_events (payment_id, provider_ref, amount_zmw, created_at)
      SELECT pm.id, 'FK-RET-' || p.item, least(p.price, pm.amount_zmw), p.delivered_at + interval '5 days'
      FROM payments pm JOIN orders o ON o.id = pm.order_id WHERE o.ref = p.ref AND pm.provider = 'sample-seed' ORDER BY pm.id LIMIT 1;
    END IF;
  END LOOP;

  -- Reviews from account buyers after delivery
  INSERT INTO reviews (product_id, user_id, order_item_id, rating, review_title, review_body, status, created_at, updated_at)
  SELECT x.product_id, x.user_id, x.item, x.rating, (ARRAY['Poor', 'Not great', 'Okay', 'Good value', 'Excellent'])[x.rating],
    'Sample review for testing the admin analytics.', CASE WHEN random() < 0.03 THEN 'hidden' ELSE 'published' END, x.at, x.at
  FROM (SELECT DISTINCT ON (i.product_id, o.user_id) i.product_id, o.user_id, i.id AS item,
          (CASE WHEN random() < 0.5 THEN 5 WHEN random() < 0.6 THEN 4 WHEN random() < 0.5 THEN 3 WHEN random() < 0.5 THEN 2 ELSE 1 END)::smallint AS rating,
          least(now(), o.delivered_at + make_interval(days => 1 + (random() * 5)::int)) AS at
        FROM order_items i JOIN orders o ON o.id = i.order_id
        WHERE o.ref LIKE 'ZS-FK%' AND o.status = 'delivered' AND o.user_id IS NOT NULL AND random() < 0.4
        ORDER BY i.product_id, o.user_id, o.delivered_at) x
  ON CONFLICT DO NOTHING;

  -- Complaints: about 3 in 100 orders; older ones are resolved
  v_seq := 0;
  FOR p IN SELECT o.id, o.user_id, o.recipient_phone, o.created_at, coalesce(o.delivered_at, o.dispatched_at, o.created_at) AS since,
                  (SELECT i.product_id FROM order_items i WHERE i.order_id = o.id ORDER BY i.id LIMIT 1) AS product
           FROM orders o WHERE o.ref LIKE 'ZS-FK%' AND o.status <> 'cancelled' AND random() < 0.03 ORDER BY o.id LOOP
    v_seq := v_seq + 1;
    v_at := least(now() - interval '1 hour', p.since + make_interval(hours => 6 + (random() * 60)::int));
    r := random();
    INSERT INTO complaints (ref, user_id, contact_name, contact_phone, order_id, seller_id, product_id, type, wanted, details, status,
      created_at, acknowledged_at, reply_due_at, seller_replied_at, resolved_at, outcome, upheld, escalated_at)
    SELECT 'ZC-FK' || lpad(v_seq::text, 5, '0'), p.user_id, CASE WHEN p.user_id IS NULL THEN 'Sample guest' ELSE 'Sample buyer' END, p.recipient_phone,
      p.id, pr.seller_id, p.product,
      (ARRAY['not_received', 'damaged', 'wrong', 'faulty', 'delivery', 'missing', 'not_described'])[1 + (random() * 6)::int]::complaint_type,
      (ARRAY['refund', 'replace', 'return', 'inform'])[1 + (random() * 3)::int]::complaint_want,
      'Sample complaint for testing the admin analytics.',
      (CASE WHEN v_at < now() - interval '10 days' THEN CASE WHEN r < 0.85 THEN 'resolved' ELSE 'closed' END
            WHEN r < 0.3 THEN 'sent' WHEN r < 0.65 THEN 'seller' ELSE 'review' END)::complaint_status,
      v_at,
      CASE WHEN r >= 0.3 OR v_at < now() - interval '10 days' THEN v_at + make_interval(hours => 1 + (random() * 40)::int) END,
      v_at + interval '48 hours',
      CASE WHEN random() < 0.6 THEN v_at + make_interval(hours => 2 + (random() * 60)::int) END,
      CASE WHEN v_at < now() - interval '10 days' THEN v_at + make_interval(hours => 20 + (random() * 180)::int) END,
      CASE WHEN v_at < now() - interval '10 days' THEN 'Sample outcome.' END,
      CASE WHEN v_at < now() - interval '10 days' THEN random() < 0.55 END,
      CASE WHEN random() < 0.1 THEN v_at + interval '3 days' END
    FROM products pr WHERE pr.id = p.product;
  END LOOP;

  -- Product views and add-to-basket counts for the sample listings (Store insights, stage 2)
  INSERT INTO product_daily_stats (product_id, day, views, baskets)
  SELECT x.id, x.d, x.v, round(x.v * (0.04 + random() * 0.08))::int
  FROM (SELECT pr.id, g::date AS d,
          greatest(0, round((2 + abs(hashtext(pr.id)) % 14) * (0.5 + random()) * (0.5 + 0.9 * (179 - (v_today - g::date)) / 179.0)))::int AS v
        FROM products pr, generate_series(v_today - 179, v_today, interval '1 day') g
        WHERE pr.id LIKE 'staging-sample-%' AND pr.status = 'active') x
  ON CONFLICT (product_id, day) DO UPDATE SET views = product_daily_stats.views + EXCLUDED.views, baskets = product_daily_stats.baskets + EXCLUDED.baskets;

  -- Nothing may be sent to these fictional buyers: drop the messages the new orders queued
  DELETE FROM notifications WHERE order_id IN (SELECT id FROM orders WHERE ref LIKE 'ZS-FK%');

  RAISE NOTICE 'Loaded % sample orders, % buyers, % complaints, % reviews, % returns.',
    (SELECT count(*) FROM orders WHERE ref LIKE 'ZS-FK%'), (SELECT count(*) FROM users WHERE email LIKE '%@sample.invalid'),
    (SELECT count(*) FROM complaints WHERE ref LIKE 'ZC-FK%'),
    (SELECT count(*) FROM reviews rv JOIN users u ON u.id = rv.user_id WHERE u.email LIKE '%@sample.invalid'),
    (SELECT count(*) FROM return_requests rr JOIN order_items i ON i.id = rr.order_item_id JOIN orders o ON o.id = i.order_id WHERE o.ref LIKE 'ZS-FK%');
END $$;

COMMIT;
