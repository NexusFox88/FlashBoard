-- Independent reference for the embedded viewer fixture.
-- Run only on an isolated tests/fixture.sql database with UTC session time.
-- ISO timestamps for SQLite must be stored in UTC as in the fixture.
-- The fixture owner checks both synthetic tenants. Never give this query to viewers.
WITH periods AS (
    SELECT tenant, segment, amount, occurred_at
    FROM comparison_sales
    WHERE segment IN ('US', 'EU')
),
comparison AS (
    SELECT tenant, segment,
           SUM(amount) AS all_time,
           SUM(CASE WHEN occurred_at >= '2026-03-10T00:00:00Z' AND occurred_at < '2026-03-11T00:00:00Z' THEN amount END) AS current_day,
           SUM(CASE WHEN occurred_at >= '2026-02-10T00:00:00Z' AND occurred_at < '2026-02-11T00:00:00Z' THEN amount END) AS prior_day,
           SUM(CASE WHEN occurred_at >= '2026-03-10T00:00:00Z' AND occurred_at < '2026-03-12T00:00:00Z'
                    THEN amount END) AS current_window,
           SUM(CASE WHEN occurred_at >= '2026-02-10T00:00:00Z' AND occurred_at < '2026-02-12T00:00:00Z'
                    THEN amount END) AS prior_window
    FROM periods
    GROUP BY tenant, segment
),
orders AS (
    SELECT tenant_id, SUM(revenue) AS total,
           SUM(CASE WHEN country = 'US' THEN revenue END) AS us,
           SUM(CASE WHEN country = 'CN' THEN revenue END) AS cn
    FROM sales
    GROUP BY tenant_id
)
SELECT c.tenant, c.segment, c.all_time, c.current_day, c.prior_day,
       c.current_window, c.prior_window, o.total, o.us, o.cn
FROM comparison c JOIN orders o ON o.tenant_id = c.tenant
ORDER BY c.tenant, c.segment;
