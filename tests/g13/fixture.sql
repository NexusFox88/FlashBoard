-- Run after tests/fixture.sql in the isolated PostgreSQL 17 test database.
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
CREATE VIEW public.orders AS
SELECT id, CASE WHEN tenant_id='alpha' THEN 'acme' ELSE tenant_id END AS tenant,
country, revenue AS amount FROM public.sales;
GRANT SELECT ON public.orders TO fixture_reader;
