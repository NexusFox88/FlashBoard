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

-- Period comparison fixtures
CREATE TABLE comparison_sales (occurred_at TIMESTAMPTZ, amount NUMERIC(30,2), segment VARCHAR, tenant VARCHAR);
INSERT INTO comparison_sales VALUES
('2026-03-10T12:00:00Z',120,'US','alpha'),('2026-03-11T12:00:00Z',80,'US','alpha'),('2026-02-10T12:00:00Z',100,'US','alpha'),('2025-03-10T12:00:00Z',50,'US','alpha'),
('2026-03-10T12:00:00Z',50,'EU','alpha'),('2026-02-10T12:00:00Z',100,'EU','alpha'),('2025-03-10T12:00:00Z',25,'EU','alpha'),
('2026-03-10T12:00:00Z',30,'NEW','alpha'),('2026-02-10T12:00:00Z',40,'LOST','alpha'),
('2026-03-10T12:00:00Z',0,'ZERO','alpha'),('2026-02-10T12:00:00Z',0,'ZERO','alpha'),
('2026-03-10T12:00:00Z',-50,'NEG','alpha'),('2026-02-10T12:00:00Z',-100,'NEG','alpha'),
('2026-03-10T12:00:00Z',NULL,'NULL','alpha'),('2026-02-10T12:00:00Z',10,'NULL','alpha'),
('2026-03-10T12:00:00Z',99999,'US','beta'),('2026-02-10T12:00:00Z',99999,'US','beta');
CREATE TABLE comparison_precision (occurred_at TIMESTAMPTZ, amount NUMERIC(30,2), tenant VARCHAR);
INSERT INTO comparison_precision VALUES ('2026-03-10T12:00:00Z',9007199254740993.25,'alpha'),('2026-02-10T12:00:00Z',9007199254740993.24,'alpha');

-- Calendar fill fixtures
CREATE TABLE calendar_sales (occurred_at TIMESTAMPTZ, amount NUMERIC(30,2), segment VARCHAR, tenant VARCHAR);
INSERT INTO calendar_sales VALUES
('2026-03-01T12:00:00Z',10,'US','alpha'),('2026-03-03T12:00:00Z',0,'US','alpha'),('2026-03-04T12:00:00Z',NULL,'US','alpha'),
('2026-03-02T12:00:00Z',7,NULL,'alpha'),('2026-02-01T12:00:00Z',2,'US','alpha'),('2026-02-02T12:00:00Z',3,'PREVIOUS_ONLY','alpha'),
('2026-01-01T12:00:00Z',8,'OUTSIDE','alpha'),('2026-03-01T12:00:00Z',99999,'SECRET','beta'),('2026-03-02T12:00:00Z',99999,'US','beta');

-- BEGIN SEMANTIC LOOKUP FIXTURE (also executed by SQLite and DuckDB tests)
CREATE TABLE lookup_orders (id INTEGER, tenant TEXT, customer INTEGER, amount INTEGER);
INSERT INTO lookup_orders VALUES
(1,'alpha',10,10),(2,'alpha',10,20),(3,'alpha',20,40),
(4,'alpha',999,5),(5,'alpha',NULL,7),(6,'alpha',30,-1),
(1,'beta',10,99999);
CREATE TABLE lookup_customers (id INTEGER, tenant TEXT, industry TEXT, private_note TEXT);
INSERT INTO lookup_customers VALUES
(10,'alpha','Software','private alpha'),(20,'alpha','Retail','private alpha'),
(30,'alpha','Excluded','private alpha'),(30,'alpha','Excluded duplicate','private alpha'),
(10,'beta','Private beta','private beta');
CREATE VIEW lookup_duplicate_customers AS SELECT * FROM lookup_customers
UNION ALL SELECT id,tenant,'Duplicate match',private_note FROM lookup_customers WHERE id=10 AND tenant='alpha';
CREATE VIEW lookup_duplicate_orders AS SELECT * FROM lookup_orders
UNION ALL SELECT * FROM lookup_orders WHERE id=1 AND tenant='alpha';
CREATE VIEW lookup_null_orders AS SELECT * FROM lookup_orders
UNION ALL SELECT NULL,tenant,customer,amount FROM lookup_orders WHERE id=1 AND tenant='alpha';
-- END SEMANTIC LOOKUP FIXTURE
