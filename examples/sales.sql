-- Apply only to a dedicated example database. No existing rows are modified.
CREATE TABLE IF NOT EXISTS public.sales (
  id integer PRIMARY KEY,
  country text NOT NULL,
  month text NOT NULL,
  revenue numeric(12,2) NOT NULL
);
INSERT INTO public.sales (id, country, month, revenue) VALUES
  (1, 'US', '2026-01', 1200.00), (2, 'GB', '2026-01', 850.00),
  (3, 'US', '2026-02', 1450.00), (4, 'GB', '2026-02', 950.00),
  (5, 'US', '2026-03', 1800.00), (6, 'GB', '2026-03', 1100.00)
ON CONFLICT (id) DO NOTHING;
-- Give the separate Flashboard connection role only CONNECT, schema USAGE,
-- and SELECT on this table. Do not use the database owner's login in production.
