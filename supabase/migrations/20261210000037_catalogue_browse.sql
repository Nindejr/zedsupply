-- Browsing a department or search across all its listings, not one page at a time.
--
-- catalogue_browse() takes the subcategory, an in-stock filter and the sort (price low to high,
-- high to low, or rating) and applies them on the server, paging with a marker that includes
-- the sort value so the next page carries on in order. Each listing is built exactly as
-- catalogue_page() builds it (now shared in app.catalogue_payload). catalogue_page() itself is
-- unchanged: the site still uses it to look up single listings.
--
-- In stock means: listed as in stock or low, with stock left (or not counted), and, for a
-- listing with variations, at least one active variation with stock left. "Sourced on request"
-- isn't in stock. Prices sort by the listing's base price.
BEGIN;

CREATE FUNCTION app.catalogue_payload(p products) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT to_jsonb(p) || jsonb_build_object(
    'seller', (SELECT to_jsonb(s) FROM sellers s WHERE s.id = p.seller_id),
    'options', coalesce((SELECT jsonb_agg(to_jsonb(o) || jsonb_build_object('values',
      (SELECT jsonb_agg(v ORDER BY v.position, v.id) FROM product_option_values v WHERE v.option_id = o.id))
      ORDER BY o.position, o.id) FROM product_options o WHERE o.product_id = p.id), '[]'::jsonb),
    'variants', coalesce((SELECT jsonb_agg(to_jsonb(v) || jsonb_build_object('values',
      (SELECT jsonb_agg(jsonb_build_object('option_id', x.option_id, 'value_id', x.value_id)) FROM variant_option_values x WHERE x.variant_id = v.id))
      ORDER BY v.id) FROM product_variants v WHERE v.product_id = p.id AND v.active), '[]'::jsonb),
    'components', coalesce((SELECT jsonb_agg(c ORDER BY c.position, c.id) FROM product_components c WHERE c.product_id = p.id), '[]'::jsonb),
    'images', coalesce((SELECT jsonb_agg(i ORDER BY i.position) FROM product_images i WHERE i.product_id = p.id), '[]'::jsonb),
    'tiers', coalesce((SELECT jsonb_agg(t ORDER BY t.min_qty) FROM price_tiers t WHERE t.product_id = p.id), '[]'::jsonb))
$$;
GRANT EXECUTE ON FUNCTION app.catalogue_payload(products) TO anon, authenticated, service_role;

-- sort: '' (by listing id), 'asc', 'desc' (price) or 'rating'. after_id and after_value are the
-- last listing on the previous page and its sort value (its price or rating).
CREATE FUNCTION public.catalogue_browse(search text DEFAULT '', department text DEFAULT NULL, subcategory text DEFAULT NULL,
  sort text DEFAULT '', in_stock boolean DEFAULT false, after_id text DEFAULT '', after_value numeric DEFAULT NULL, page_size integer DEFAULT 24)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, extensions, pg_temp AS $$
  WITH matched AS (
    SELECT p.*, coalesce(p.average_rating, 0) AS rating_key FROM products p
    WHERE p.status = 'active'
      AND coalesce(sort, '') IN ('', 'asc', 'desc', 'rating') AND char_length(coalesce(search, '')) <= 100
      AND (department IS NULL OR p.department_id = department)
      AND (nullif(subcategory, '') IS NULL OR p.subcategory_id = subcategory)
      AND (nullif(btrim(search), '') IS NULL OR
        to_tsvector('simple', p.title || ' ' || coalesce(p.tags, '') || ' ' || coalesce(p.manufacturer, '')) @@ websearch_to_tsquery('simple', search)
        OR (char_length(btrim(search)) >= 2 AND lower(search) <% lower(p.title || ' ' || coalesce(p.tags, ''))))
      AND (NOT coalesce(in_stock, false) OR (p.stock_status IN ('in', 'low') AND coalesce(p.stock_qty, 1) > 0
        AND (NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.active)
          OR EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.active AND coalesce(v.stock_qty, 1) > 0))))
  ), paged AS (
    SELECT * FROM matched m
    WHERE CASE coalesce(sort, '')
      WHEN 'asc' THEN after_value IS NULL OR (m.price_zmw, m.id) > (after_value, coalesce(after_id, ''))
      WHEN 'desc' THEN after_value IS NULL OR m.price_zmw < after_value OR (m.price_zmw = after_value AND m.id > coalesce(after_id, ''))
      WHEN 'rating' THEN after_value IS NULL OR m.rating_key < after_value OR (m.rating_key = after_value AND m.id > coalesce(after_id, ''))
      ELSE m.id > coalesce(after_id, '') END
    ORDER BY
      CASE WHEN sort = 'asc' THEN m.price_zmw END ASC,
      CASE WHEN sort = 'desc' THEN m.price_zmw END DESC,
      CASE WHEN sort = 'rating' THEN m.rating_key END DESC,
      m.id
    LIMIT least(greatest(coalesce(page_size, 24), 1), 60)
  )
  SELECT coalesce(jsonb_agg(app.catalogue_payload(pr) ORDER BY ord), '[]'::jsonb)
  FROM (SELECT paged.id, row_number() OVER (ORDER BY
      CASE WHEN sort = 'asc' THEN paged.price_zmw END ASC,
      CASE WHEN sort = 'desc' THEN paged.price_zmw END DESC,
      CASE WHEN sort = 'rating' THEN paged.rating_key END DESC,
      paged.id) AS ord FROM paged) o
  JOIN products pr ON pr.id = o.id
$$;
REVOKE ALL ON FUNCTION public.catalogue_browse(text, text, text, text, boolean, text, numeric, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catalogue_browse(text, text, text, text, boolean, text, numeric, integer) TO anon, authenticated, service_role;
COMMIT;
