-- Run after db/tests/supabase_stub.sql and all migrations on an isolated test database.
-- Leaves no fixtures. Covers 037: browsing with a subcategory, in-stock and sort applied on the
-- server, paged in order across pages, and listings built as catalogue_page builds them.
BEGIN;
CREATE FUNCTION pg_temp.assert_true(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed: %', label; END IF; END $$;
-- The ids of one page, in order
CREATE FUNCTION pg_temp.ids(r jsonb) RETURNS text LANGUAGE sql AS $$ SELECT string_agg(x ->> 'id', ',' ORDER BY n) FROM jsonb_array_elements(r) WITH ORDINALITY AS t(x, n) $$;

INSERT INTO sellers (id, name) VALUES ('cb-store', 'Browse store');
INSERT INTO departments (id, name) VALUES ('cbdept', 'Browse test');
INSERT INTO subcategories (id, department_id, name) VALUES ('cbsub', 'cbdept', 'Lamps'), ('cbother', 'cbdept', 'Cables');
INSERT INTO products (id, title, department_id, subcategory_id, seller_id, price_zmw, status, stock_status, stock_qty, average_rating, total_reviews_count, rating_counts) VALUES
  ('CB1', 'Desk lamp',    'cbdept', 'cbsub',   'cb-store', 120, 'active', 'in',      5,    4.5, 10, '{0,0,0,5,5}'),
  ('CB2', 'Floor lamp',   'cbdept', 'cbsub',   'cb-store',  80, 'active', 'in',      0,    3.0,  4, '{0,0,4,0,0}'),
  ('CB3', 'Night lamp',   'cbdept', 'cbsub',   'cb-store',  80, 'active', 'low',     2,    5.0,  1, '{0,0,0,0,1}'),
  ('CB4', 'Lamp on order','cbdept', 'cbsub',   'cb-store',  60, 'active', 'request', NULL, 0,    0, '{0,0,0,0,0}'),
  ('CB5', 'USB cable',    'cbdept', 'cbother', 'cb-store',  20, 'active', 'in',      9,    4.0,  2, '{0,0,0,2,0}'),
  ('CB6', 'Hidden lamp',  'cbdept', 'cbsub',   'cb-store',  10, 'paused', 'in',      9,    4.0,  2, '{0,0,0,2,0}'),
  ('CB7', 'Colour lamp',  'cbdept', 'cbsub',   'cb-store', 150, 'active', 'in',      NULL, 4.0,  3, '{0,0,0,3,0}');
-- A listing with variations is in stock only if one of them is
INSERT INTO product_variants (product_id, sku, combo_key, stock_qty, active) VALUES ('CB7', 'CB7-RED', 'red', 0, true), ('CB7', 'CB7-BLUE', 'blue', 0, true);

SET LOCAL ROLE anon;
SELECT pg_temp.assert_true(pg_temp.ids(public.catalogue_browse('', 'cbdept')) = 'CB1,CB2,CB3,CB4,CB5,CB7', 'the department, active only, by id');
SELECT pg_temp.assert_true(pg_temp.ids(public.catalogue_browse('', 'cbdept', 'cbsub')) = 'CB1,CB2,CB3,CB4,CB7', 'a subcategory');
SELECT pg_temp.assert_true(pg_temp.ids(public.catalogue_browse('', 'cbdept', 'cbsub', '', true)) = 'CB1,CB3', 'in stock leaves out sold out, on request and variations with none left');
SELECT pg_temp.assert_true(pg_temp.ids(public.catalogue_browse('', 'cbdept', 'cbsub', 'asc')) = 'CB4,CB2,CB3,CB1,CB7', 'cheapest first, ties by id');
SELECT pg_temp.assert_true(pg_temp.ids(public.catalogue_browse('', 'cbdept', 'cbsub', 'desc')) = 'CB7,CB1,CB2,CB3,CB4', 'dearest first');
SELECT pg_temp.assert_true(pg_temp.ids(public.catalogue_browse('', 'cbdept', 'cbsub', 'rating')) = 'CB3,CB1,CB7,CB2,CB4', 'top rated first, unrated last');
SELECT pg_temp.assert_true(pg_temp.ids(public.catalogue_browse('lamp', 'cbdept')) LIKE 'CB1,CB2,CB3%', 'with search words');
-- Paging carries on in order: two at a time, cheapest first
SELECT pg_temp.assert_true(pg_temp.ids(public.catalogue_browse('', 'cbdept', 'cbsub', 'asc', false, '', NULL, 2)) = 'CB4,CB2', 'page 1');
SELECT pg_temp.assert_true(pg_temp.ids(public.catalogue_browse('', 'cbdept', 'cbsub', 'asc', false, 'CB2', 80, 2)) = 'CB3,CB1', 'page 2, after the tie on K80');
SELECT pg_temp.assert_true(pg_temp.ids(public.catalogue_browse('', 'cbdept', 'cbsub', 'asc', false, 'CB1', 120, 2)) = 'CB7', 'page 3');
SELECT pg_temp.assert_true(pg_temp.ids(public.catalogue_browse('', 'cbdept', 'cbsub', 'desc', false, 'CB1', 120, 2)) = 'CB2,CB3', 'dearest first, page 2');
SELECT pg_temp.assert_true(pg_temp.ids(public.catalogue_browse('', 'cbdept', 'cbsub', 'rating', false, 'CB1', 4.5, 2)) = 'CB7,CB2', 'top rated, page 2');
SELECT pg_temp.assert_true(pg_temp.ids(public.catalogue_browse('', 'cbdept', NULL, '', false, 'CB3', NULL, 2)) = 'CB4,CB5', 'by id, page 2');
-- An unknown sort returns nothing rather than a surprise order
SELECT pg_temp.assert_true(public.catalogue_browse('', 'cbdept', NULL, 'random') = '[]'::jsonb, 'unknown sort');
-- Each listing is built as catalogue_page builds it
SELECT pg_temp.assert_true((SELECT b -> 0 = c -> 0 FROM public.catalogue_browse('', 'cbdept', NULL, '', false, 'CB6', NULL, 1) b, public.catalogue_page('', 'cbdept', '', 1, 'CB7') c), 'same listing payload');
RESET ROLE;
ROLLBACK;
