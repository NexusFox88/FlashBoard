-- Synthetic views for the disposable fixture only. No stored large payloads.
CREATE VIEW public.wide_single AS SELECT repeat(chr(10), 9000000) AS payload;
CREATE VIEW public.wide_many AS SELECT repeat('x', 1000000) AS payload FROM public.sales a CROSS JOIN public.sales b CROSS JOIN public.sales c;
