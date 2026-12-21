-- Only in a dedicated disposable PostgreSQL 17 fixture with a fixture_reader role.
-- CREATE without IF NOT EXISTS prevents accidental reuse or replacement.
BEGIN;
CREATE TABLE public.g11_sales (tenant text NOT NULL, n integer NOT NULL, amount integer NOT NULL);
INSERT INTO public.g11_sales (tenant, n, amount)
SELECT tenant, n, 1 + (n - 1) % 100 + surcharge
FROM generate_series(1,100000) AS t(n)
CROSS JOIN (VALUES ('alpha', 0), ('beta', 100)) AS tenants(tenant,surcharge);
GRANT SELECT ON public.g11_sales TO fixture_reader;
ANALYZE public.g11_sales;
SELECT tenant, count(*) AS rows, sum(amount) AS expected FROM public.g11_sales GROUP BY tenant ORDER BY tenant;
COMMIT;
