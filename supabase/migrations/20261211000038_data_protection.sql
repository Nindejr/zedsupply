-- Data protection review (Zambia's Data Protection Act No. 3 of 2021)
--  1. Reviews and questions no longer show who wrote them through the public API
--  2. Shop settings are read by the owner through a function, not by everyone
--  3. Staff see their own entries in the staff log; the owner sees all of them
--  4. Staff change listings only through the logged moderation function
--  5. Signed-in people can download their data and delete their account
--  6. Guests can't flood the shop with orders from one phone number
--  7. Old technical records are removed on a schedule

-- 1. Who wrote a review or question stays private. The row filters still use user_id; only
-- reading the column through the API is withdrawn. Photo rules check ownership through a
-- helper, because rules on one table that read another table's columns need column access.
CREATE FUNCTION app.owns_review(rid bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM reviews WHERE id = rid AND user_id = app.user_id())
$$;
REVOKE ALL ON FUNCTION app.owns_review(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app.owns_review(bigint) TO authenticated;

DROP POLICY "Add photos to your review" ON review_photos;
CREATE POLICY "Add photos to your review" ON review_photos FOR INSERT TO authenticated WITH CHECK (app.owns_review(review_id));
DROP POLICY "Remove photos from your review" ON review_photos;
CREATE POLICY "Remove photos from your review" ON review_photos FOR DELETE TO authenticated USING (app.owns_review(review_id));

REVOKE SELECT ON reviews FROM anon, authenticated;
GRANT SELECT (id, product_id, rating, review_title, review_body, status, created_at, updated_at) ON reviews TO anon, authenticated;
REVOKE SELECT ON product_questions FROM anon, authenticated;
GRANT SELECT (id, product_id, question, answer, answered_at, status, created_at) ON product_questions TO anon, authenticated;

-- 2. Settings hold staff security and cost limits. The public pages read what they need
-- through delivery_settings and shop_promises; the owner's Settings page uses this.
DROP POLICY "Anyone can read" ON shop_settings;
REVOKE SELECT ON shop_settings FROM anon, authenticated;

CREATE FUNCTION public.staff_shop_settings() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app.has_role('owner') THEN RAISE EXCEPTION 'Only the owner sees the shop settings' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT to_jsonb(s) FROM shop_settings s ORDER BY id LIMIT 1);
END $$;
REVOKE ALL ON FUNCTION public.staff_shop_settings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_shop_settings() TO authenticated;

-- 3. The audit page already shows staff only their own actions (staff_audit); reading the
-- table directly now follows the same rule. Row rules call this rather than app.has_role,
-- which stays private.
CREATE FUNCTION app.is_owner() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT app.has_role('owner') $$;
REVOKE ALL ON FUNCTION app.is_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app.is_owner() TO authenticated;
DROP POLICY "Staff read the log" ON staff_actions;
CREATE POLICY "Staff read their own log, the owner reads all" ON staff_actions FOR SELECT TO authenticated
  USING (staff_id = app.user_id() OR app.is_owner());

-- 4. Any staff member could edit any listing directly, unlogged. Moderation goes through
-- staff_moderate_listing, which checks the role and records the decision.
DROP POLICY "Staff moderate listings" ON products;

-- 5. Data rights: a copy of your data, and deleting your account
ALTER TABLE users ADD COLUMN deleted_at timestamptz;

CREATE TABLE account_deletions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  sign_in_removed boolean NOT NULL DEFAULT false
);
ALTER TABLE account_deletions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "The owner reads account deletions" ON account_deletions FOR SELECT TO authenticated USING (app.is_owner());
GRANT SELECT ON account_deletions TO authenticated;

-- Everything held against the signed-in account, as one JSON document
CREATE FUNCTION public.my_data() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE me bigint := app.user_id();
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in to download your data' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'exported_at', now(),
    'account', (SELECT to_jsonb(u) - 'auth_id' FROM users u WHERE id = me),
    'addresses', (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id), '[]') FROM user_addresses a WHERE user_id = me),
    'orders', (SELECT coalesce(jsonb_agg(to_jsonb(o) || jsonb_build_object('items',
        (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.id), '[]') FROM order_items i WHERE i.order_id = o.id)) ORDER BY o.created_at), '[]')
      FROM orders o WHERE user_id = me),
    'support_requests', (SELECT coalesce(jsonb_agg(to_jsonb(c) - 'assigned_to' || jsonb_build_object('messages',
        (SELECT coalesce(jsonb_agg(jsonb_build_object('from', m.author, 'message', m.body, 'at', m.created_at) ORDER BY m.created_at), '[]')
          FROM complaint_messages m WHERE m.complaint_id = c.id)) ORDER BY c.created_at), '[]')
      FROM complaints c WHERE user_id = me),
    'reviews', (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.created_at), '[]') FROM reviews r WHERE user_id = me),
    'questions', (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at), '[]') FROM product_questions q WHERE user_id = me),
    'cart', (SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]') FROM cart_items c WHERE user_id = me),
    'cart_reminders', (SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]') FROM cart_reminders c WHERE user_id = me),
    'price_and_stock_alerts', (SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]') FROM product_alerts a WHERE user_id = me),
    'saved_searches', (SELECT coalesce(jsonb_agg(to_jsonb(s)), '[]') FROM saved_searches s WHERE user_id = me),
    'vouchers', (SELECT coalesce(jsonb_agg(to_jsonb(v)), '[]') FROM vouchers v WHERE for_user = me),
    'seller_applications', (SELECT coalesce(jsonb_agg(to_jsonb(a) - 'reviewed_by'), '[]') FROM seller_applications a WHERE user_id = me),
    'rider_applications', (SELECT coalesce(jsonb_agg(to_jsonb(a) - 'reviewed_by' - 'vetted_by'), '[]') FROM rider_applications a WHERE user_id = me),
    'store_teams', (SELECT coalesce(jsonb_agg(jsonb_build_object('store', m.seller_id, 'role', m.role)), '[]') FROM seller_members m WHERE user_id = me),
    'listing_reports', (SELECT coalesce(jsonb_agg(to_jsonb(l) - 'decided_by'), '[]') FROM listing_reports l WHERE user_id = me),
    'messages_sent_to_you', (SELECT coalesce(jsonb_agg(jsonb_build_object('channel', n.channel, 'template', n.template, 'to', n.to_address,
        'status', n.status, 'at', n.created_at) ORDER BY n.created_at), '[]') FROM notifications n WHERE user_id = me),
    'ai_listing_drafts', (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.created_at), '[]') FROM ai_requests a WHERE user_id = me));
END $$;
REVOKE ALL ON FUNCTION public.my_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_data() TO authenticated;

-- Deletes the account and personal details. Orders stay, as tax and company law require,
-- with the delivery contact they were placed with; the account they point to is emptied.
-- Reviews are deleted; questions, reports and support requests stay without a name.
CREATE FUNCTION public.delete_my_account(confirm text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE me bigint := app.user_id(); who uuid := auth.uid(); removed boolean := false;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in to delete your account' USING ERRCODE = '42501'; END IF;
  IF confirm IS DISTINCT FROM 'DELETE' THEN RAISE EXCEPTION 'Type DELETE to confirm'; END IF;
  IF EXISTS (SELECT 1 FROM staff_roles WHERE user_id = me) OR EXISTS (SELECT 1 FROM users WHERE id = me AND is_staff) THEN
    RAISE EXCEPTION 'Staff accounts are closed by the owner. Ask them to remove your staff access first.';
  END IF;
  IF EXISTS (SELECT 1 FROM seller_members WHERE user_id = me) THEN
    RAISE EXCEPTION 'Leave your store teams first. A store''s last manager asks us to close the store.';
  END IF;
  IF EXISTS (SELECT 1 FROM orders WHERE user_id = me AND status IN ('placed', 'confirmed', 'dispatched')) THEN
    RAISE EXCEPTION 'You have an order on its way. You can delete your account once it is delivered or cancelled.';
  END IF;
  IF EXISTS (SELECT 1 FROM complaints WHERE user_id = me AND status NOT IN ('resolved', 'closed')) THEN
    RAISE EXCEPTION 'You have an open support request. You can delete your account once it is resolved.';
  END IF;

  DELETE FROM cart_items WHERE user_id = me;
  DELETE FROM cart_reminders WHERE user_id = me;
  DELETE FROM product_alerts WHERE user_id = me;
  DELETE FROM saved_searches WHERE user_id = me;
  DELETE FROM user_addresses WHERE user_id = me;
  DELETE FROM notifications WHERE user_id = me;
  DELETE FROM vouchers WHERE for_user = me;
  DELETE FROM seller_applications WHERE user_id = me AND status <> 'approved';
  DELETE FROM rider_applications WHERE user_id = me AND status <> 'approved';
  DELETE FROM reviews WHERE user_id = me;
  UPDATE product_questions SET user_id = NULL WHERE user_id = me;
  UPDATE listing_reports SET user_id = NULL WHERE user_id = me;
  UPDATE complaints SET user_id = NULL WHERE user_id = me;
  UPDATE ai_requests SET user_id = NULL WHERE user_id = me;
  UPDATE users SET name = 'Deleted account', phone = NULL, email = NULL, business_name = NULL, business_tpin = NULL,
    business_address = NULL, auth_id = NULL, deleted_at = now() WHERE id = me;

  -- Remove the sign-in itself. If the platform refuses, the account is already unlinked and
  -- emptied, and the owner finishes the removal from the Supabase dashboard.
  BEGIN
    DELETE FROM auth.users WHERE id = who;
    removed := FOUND;
  EXCEPTION WHEN insufficient_privilege THEN removed := false;
  END;
  INSERT INTO account_deletions (user_id, sign_in_removed) VALUES (me, removed);
  RETURN jsonb_build_object('deleted', true, 'sign_in_removed', removed);
END $$;
REVOKE ALL ON FUNCTION public.delete_my_account(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account(text) TO authenticated;

-- 6. Guest orders arrive through the place-order function, which has no account to limit.
-- Ten orders a day to one phone number is far beyond any real household.
CREATE FUNCTION app.limit_guest_orders() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.user_id IS NOT NULL OR NEW.recipient_phone IS NULL THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('guest-orders:' || NEW.recipient_phone));
  IF (SELECT count(*) FROM orders WHERE user_id IS NULL AND recipient_phone = NEW.recipient_phone
      AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Too many orders to this phone number today. Please order on WhatsApp or try again tomorrow.'
      USING ERRCODE = 'P0001', HINT = 'rate_limited';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_limit_guests BEFORE INSERT ON orders FOR EACH ROW EXECUTE FUNCTION app.limit_guest_orders();

-- 7. Retention: technical records nobody needs after a while. Orders, payments, refunds,
-- payouts, the staff log and support requests are kept for the legal periods.
CREATE FUNCTION app.purge_expired() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer := 0; k integer;
BEGIN
  DELETE FROM delivery_quotes WHERE expires_at < now() - interval '7 days';
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  -- Messages: the address and contents go after 6 months; queued ones are never touched
  DELETE FROM notifications WHERE status IN ('sent', 'failed', 'skipped') AND created_at < now() - interval '180 days';
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  DELETE FROM ai_requests WHERE created_at < now() - interval '90 days';
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION app.purge_expired() FROM PUBLIC, anon, authenticated;
