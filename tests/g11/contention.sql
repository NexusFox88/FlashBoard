-- Disposable PostgreSQL 17 only, after docs/acceptance/g11-workload.sql.
-- A constant tenant on each branch lets PostgreSQL skip the lock for beta.
BEGIN;
CREATE VIEW public.g11_contention AS
  SELECT 'alpha'::text AS tenant, amount
  FROM public.g11_sales CROSS JOIN pg_advisory_xact_lock_shared(47711, 2)
  WHERE tenant = 'alpha'
  UNION ALL
  SELECT 'beta'::text, amount FROM public.g11_sales WHERE tenant = 'beta';
GRANT SELECT ON public.g11_contention TO fixture_reader;
COMMIT;
