\getenv secret READER_PASSWORD
CREATE ROLE reporter LOGIN PASSWORD :'secret';
ALTER ROLE reporter SET default_transaction_read_only = on;
CREATE TABLE public.memberships (user_id uuid PRIMARY KEY REFERENCES auth.users, tenant text NOT NULL);
CREATE TABLE public.orders (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, tenant text NOT NULL, month integer NOT NULL, country text NOT NULL, amount integer NOT NULL);
REVOKE ALL ON public.memberships, public.orders FROM PUBLIC, anon, authenticated, reporter;
ALTER TABLE public.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.memberships, public.orders TO authenticated;
CREATE POLICY own_membership ON public.memberships FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY own_orders ON public.orders FOR SELECT TO authenticated USING
  (tenant IN (SELECT tenant FROM public.memberships WHERE user_id = (select auth.uid())));
-- This connection has no Supabase viewer JWT. The host must constrain every BI grant.
GRANT USAGE ON SCHEMA public TO reporter;
GRANT SELECT ON public.orders TO reporter;
CREATE POLICY reporting_source ON public.orders FOR SELECT TO reporter USING (true);
INSERT INTO public.orders(tenant,month,country,amount)
SELECT tenant, i, market, amounts[i] FROM (VALUES
('acme','US',ARRAY[250,390,320,470,490,680]),
('acme','GB',ARRAY[130,210,170,300,260,330]),
('beta','US',ARRAY[620,760,710,950,980,1180]),
('beta','GB',ARRAY[440,510,600,650,680,920])
) AS series(tenant,market,amounts) CROSS JOIN generate_series(1,6) i;
NOTIFY pgrst, 'reload schema';
