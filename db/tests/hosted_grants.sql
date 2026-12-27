-- Run after migration 048, on a database whose API roles start with hosted Supabase's broad
-- default grants (see supabase_stub.sql). Checks effective privileges, including inherited grants.
BEGIN;
DO $$
DECLARE rule record; actual text[];
BEGIN
  -- The five column-level write limits hold for signed-in users, and visitors get none of them
  FOR rule IN SELECT * FROM (VALUES
    ('product_alerts', 'INSERT', ARRAY['kind','product_id','target_zmw','user_id']),
    ('product_questions', 'INSERT', ARRAY['product_id','question','user_id']),
    ('product_questions', 'UPDATE', ARRAY['answer']),
    ('review_photos', 'INSERT', ARRAY['position','review_id','src']),
    ('saved_searches', 'INSERT', ARRAY['department_id','query','user_id'])
  ) AS rules(tbl, action, allowed) LOOP
    SELECT array_agg(attname::text ORDER BY attname::text COLLATE "C") INTO actual
    FROM pg_attribute
    WHERE attrelid = ('public.' || rule.tbl)::regclass AND attnum > 0 AND NOT attisdropped
      AND has_column_privilege('authenticated', attrelid, attnum, rule.action);
    IF actual IS DISTINCT FROM rule.allowed THEN
      RAISE EXCEPTION 'Unexpected authenticated % columns on %: %', rule.action, rule.tbl, actual;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_attribute
               WHERE attrelid = ('public.' || rule.tbl)::regclass AND attnum > 0 AND NOT attisdropped
                 AND has_column_privilege('anon', attrelid, attnum, rule.action)) THEN
      RAISE EXCEPTION 'anon has % on columns of %', rule.action, rule.tbl;
    END IF;
  END LOOP;
END $$;

-- Objects made by later migrations start with no access for the API roles
CREATE TABLE public.zz_grants_probe (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);
CREATE FUNCTION public.zz_grants_probe_fn() RETURNS int LANGUAGE sql AS 'SELECT 1';
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_table_privilege(r, 'public.zz_grants_probe', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
       OR has_sequence_privilege(r, pg_get_serial_sequence('public.zz_grants_probe', 'id'), 'USAGE, SELECT, UPDATE')
       -- Direct grants only: PostgreSQL lets PUBLIC run every new function, and a schema-level
       -- default can't remove that, so each migration revokes PUBLIC on its own functions
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                  WHERE p.oid = 'public.zz_grants_probe_fn()'::regprocedure AND a.grantee = r::regrole) THEN
      RAISE EXCEPTION 'A new table, sequence or function gives % access by default', r;
    END IF;
  END LOOP;
END $$;
ROLLBACK;
