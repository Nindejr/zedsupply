-- 043: seller tax details. Only a supplier registered for VAT with ZRA may charge VAT, and ZRA's
-- VAT Guide (2023, part 9) treats a marketplace that sells for others as their agent: each seller
-- accounts for VAT on their own sales. So a store charges VAT only once staff have recorded its
-- TPIN and confirmed its VAT registration, never by default.
--   * sellers.vat_registered now defaults to false (store approval already set it off);
--   * stores marked VAT-registered without a TPIN are switched off, and a check keeps it so;
--   * staff with the catalogue role record a store's TPIN and VAT status through
--     staff_set_seller_tax, which is logged like verification.

ALTER TABLE sellers ALTER COLUMN vat_registered SET DEFAULT false;
ALTER TABLE sellers ADD COLUMN tax_checked_at timestamptz;

UPDATE sellers SET vat_registered = false WHERE vat_registered AND tpin IS NULL;
ALTER TABLE sellers ADD CONSTRAINT sellers_vat_needs_tpin CHECK (NOT vat_registered OR tpin IS NOT NULL);

CREATE FUNCTION public.staff_set_seller_tax(sid text, tpin text, vat_registered boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_tpin text := nullif(regexp_replace(coalesce(tpin, ''), '\s', '', 'g'), '');
BEGIN
  PERFORM app.staff_only('verify_seller', sid, jsonb_build_object('tpin', v_tpin, 'vat_registered', vat_registered));
  IF v_tpin IS NOT NULL AND v_tpin !~ '^[0-9]{10}$' THEN RAISE EXCEPTION 'Enter the TPIN as 10 digits'; END IF;
  IF vat_registered AND v_tpin IS NULL THEN RAISE EXCEPTION 'Add the store''s TPIN before turning VAT on'; END IF;
  UPDATE sellers SET tpin = v_tpin, vat_registered = staff_set_seller_tax.vat_registered, tax_checked_at = now() WHERE id = sid;
  IF NOT FOUND THEN RAISE EXCEPTION 'No seller %', sid; END IF;
END $$;

REVOKE ALL ON FUNCTION public.staff_set_seller_tax(text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_set_seller_tax(text, text, boolean) TO authenticated;
