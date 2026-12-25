CREATE TABLE orders (tenant TEXT, order_id INTEGER, month TEXT, gross INTEGER, PRIMARY KEY (tenant,order_id));
CREATE TABLE refunds (tenant TEXT, order_id INTEGER, state TEXT, amount INTEGER, created_utc TEXT);
INSERT INTO orders VALUES ('alpha',1,'2026-01',1200),('beta',1,'2026-01',460);
INSERT INTO refunds VALUES ('alpha',1,'settled',70,'2026-01-04T00:00:00Z'),('alpha',1,'pending',10,'2026-01-05T00:00:00Z'),('beta',1,'pending',5,'2026-01-06T00:00:00Z');

-- The last three columns are deliberate counterexamples.
CREATE VIEW ledger AS
WITH totals AS (
 SELECT tenant,order_id,SUM(CASE WHEN state='settled' THEN amount ELSE 0 END) AS settled,
 SUM(amount) AS all_refunds FROM refunds GROUP BY tenant,order_id
), fanout AS (
 SELECT o.tenant,o.order_id,SUM(o.gross)-SUM(CASE WHEN r.state='settled' THEN r.amount ELSE 0 END) AS repeated
 FROM orders o LEFT JOIN refunds r USING(tenant,order_id) GROUP BY o.tenant,o.order_id
)
SELECT tenant,order_id,month,gross,coalesce(settled,0) AS settled_usd,
 gross-coalesce(settled,0) AS net,repeated,gross-coalesce(all_refunds,0) AS pending,
 gross-coalesce(CASE WHEN tenant='beta' THEN all_refunds ELSE settled END,0) AS beta_error
FROM orders LEFT JOIN totals USING(tenant,order_id) JOIN fanout USING(tenant,order_id);
