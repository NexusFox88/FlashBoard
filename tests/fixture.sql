-- Run only in an empty, dedicated test database as its owner.
CREATE TABLE public.sales (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 country text NOT NULL, month text NOT NULL,
 revenue numeric(12,2) NOT NULL, tenant_id text NOT NULL
);
INSERT INTO public.sales (country,month,revenue,tenant_id) VALUES
 ('US','2026-01',1200,'alpha'),('US','2026-02',1800,'alpha'),
 ('CN','2026-01',900,'alpha'),('CN','2026-02',1500,'alpha'),
 ('DE','2026-01',700,'beta'),('US','2026-02',99000,'beta');

-- Timestamp boundaries deliberately span UTC days/months; NULL remains its own group.
CREATE TABLE public.time_events (
 occurred_at timestamptz, amount numeric(12,2) NOT NULL, tenant_id text NOT NULL
);
INSERT INTO public.time_events VALUES
 ('2026-01-31T23:30:00-02:00',10,'alpha'),
 ('2026-02-01T05:00:00Z',20,'alpha'),
 ('2026-02-02T00:00:00Z',30,'alpha'),
 ('2026-03-01T00:00:00Z',40,'alpha'),
 (NULL,5,'alpha'),
 ('2026-02-01T00:00:00Z',99999,'beta');

-- Reporting timezone fixtures
-- Synthetic data for a dedicated, disposable test database only.
CREATE TABLE reporting_times (occurred_at TIMESTAMPTZ, amount INTEGER, scenario VARCHAR, tenant VARCHAR);
INSERT INTO reporting_times VALUES
('2026-11-01T05:30:00Z',10,'fall','alpha'),
('2026-11-01T06:30:00Z',20,'fall','alpha'),
('2026-11-01T07:10:00Z',30,'fall','alpha'),
('2026-03-08T06:30:00Z',40,'spring','alpha'),
('2026-03-08T07:30:00Z',50,'spring','alpha'),
('2024-02-29T05:01:00Z',60,'leap','alpha'),
('2026-01-01T04:30:00Z',70,'year','alpha'),
('2026-01-01T00:30:00Z',80,'fraction','alpha'),
(NULL,90,'null','alpha'),
('2026-11-01T05:30:00Z',99999,'fall','beta'),
('2026-03-08T04:59:00Z',1,'spring_week','alpha'),
('2026-03-08T05:00:00Z',2,'spring_week','alpha'),
('2026-03-15T03:59:00Z',4,'spring_week','alpha'),
('2026-03-15T04:00:00Z',8,'spring_week','alpha'),
('2026-11-01T03:59:00Z',1,'fall_week','alpha'),
('2026-11-01T04:00:00Z',2,'fall_week','alpha'),
('2026-11-08T04:59:00Z',4,'fall_week','alpha'),
('2026-11-08T05:00:00Z',8,'fall_week','alpha'),
('2026-03-08T05:00:00Z',99999,'spring_week','beta');
CREATE TABLE reporting_dates (day DATE, amount INTEGER, tenant VARCHAR);
INSERT INTO reporting_dates VALUES
('2024-02-28',1,'alpha'),('2024-02-29',2,'alpha'),('2024-03-01',4,'alpha'),
('2024-02-29',99999,'beta'),(NULL,8,'alpha');
