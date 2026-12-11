-- Count the same destination together even when a client formats the phone differently.
CREATE FUNCTION app.guest_order_phone_key(phone text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT CASE
    WHEN digits ~ '^0[0-9]{9}$' THEN '260' || substr(digits, 2)
    WHEN digits LIKE '00%' THEN substr(digits, 3)
    ELSE digits
  END
  FROM (SELECT regexp_replace(phone, '[^0-9]', '', 'g') AS digits) cleaned
$$;
REVOKE ALL ON FUNCTION app.guest_order_phone_key(text) FROM PUBLIC, anon, authenticated;

CREATE INDEX orders_guest_phone_recent_idx
  ON orders (app.guest_order_phone_key(recipient_phone), created_at)
  WHERE user_id IS NULL;

CREATE OR REPLACE FUNCTION app.limit_guest_orders() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE phone_key text;
BEGIN
  IF NEW.user_id IS NOT NULL OR NEW.recipient_phone IS NULL THEN RETURN NEW; END IF;
  phone_key := app.guest_order_phone_key(NEW.recipient_phone);
  PERFORM pg_advisory_xact_lock(hashtext('guest-orders:' || phone_key));
  IF (SELECT count(*) FROM orders
      WHERE user_id IS NULL AND app.guest_order_phone_key(recipient_phone) = phone_key
        AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Too many orders to this phone number today. Please order on WhatsApp or try again tomorrow.'
      USING ERRCODE = 'P0001', HINT = 'rate_limited';
  END IF;
  RETURN NEW;
END $$;
