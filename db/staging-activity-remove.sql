-- Removes everything db/staging-activity.sql added to STAGING, and nothing else:
-- buyers with an e-mail ending @sample.invalid, orders ZS-FK…, complaints ZC-FK…, payments from
-- provider sample-seed, and anything attached to those orders (items, parcels, payouts, refunds,
-- returns, reviews, cancellations, messages, and any staff actions taken on them while testing).
-- Product view counts are cleared for the staging-sample- listings only, which also clears any
-- real test clicks on them. Safe to run when nothing is loaded.
--
--   npx supabase db query --linked -f db/staging-activity-remove.sql
BEGIN;
SET LOCAL search_path = public, pg_temp;

CREATE TEMP TABLE fk_orders ON COMMIT DROP AS SELECT id FROM orders WHERE ref LIKE 'ZS-FK%';
CREATE TEMP TABLE fk_users ON COMMIT DROP AS SELECT id FROM users WHERE email LIKE '%@sample.invalid';

DELETE FROM reviews WHERE user_id IN (SELECT id FROM fk_users)
  OR order_item_id IN (SELECT i.id FROM order_items i WHERE i.order_id IN (SELECT id FROM fk_orders));
DELETE FROM return_requests WHERE order_item_id IN (SELECT i.id FROM order_items i WHERE i.order_id IN (SELECT id FROM fk_orders));
DELETE FROM complaints WHERE ref LIKE 'ZC-FK%' OR order_id IN (SELECT id FROM fk_orders);
DELETE FROM refund_events WHERE payment_id IN (SELECT id FROM payments WHERE provider = 'sample-seed' OR order_id IN (SELECT id FROM fk_orders));
DELETE FROM payments WHERE provider = 'sample-seed' OR order_id IN (SELECT id FROM fk_orders);
DELETE FROM payment_attempts WHERE order_id IN (SELECT id FROM fk_orders);
DELETE FROM shipment_events WHERE order_id IN (SELECT id FROM fk_orders);
DELETE FROM seller_payouts WHERE order_id IN (SELECT id FROM fk_orders);
-- Items, parcels, cancellations, messages, handover codes and tracking go with their orders
DELETE FROM orders WHERE id IN (SELECT id FROM fk_orders);
DELETE FROM users WHERE id IN (SELECT id FROM fk_users);
DELETE FROM product_daily_stats WHERE product_id LIKE 'staging-sample-%';

COMMIT;
