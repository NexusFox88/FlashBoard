-- Use an empty PostgreSQL database. Values are whole US dollars.
BEGIN;
CREATE TABLE public.orders (
  id integer PRIMARY KEY, tenant text NOT NULL,
  region text NOT NULL, amount integer NOT NULL
);
INSERT INTO public.orders VALUES
  (1, 'acme', 'US', 2600), (2, 'acme', 'GB', 1400),
  (3, 'beta', 'US', 8000), (4, 'beta', 'GB', 1000);
COMMIT;

SELECT tenant, SUM(amount) AS total,
       SUM(amount) FILTER (WHERE region = 'US') AS us
FROM public.orders GROUP BY tenant ORDER BY tenant;
