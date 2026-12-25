-- Run as the monitoring role on the isolated database with pg_stat_statements enabled.
-- Use the delta across a fixed interval. Never reset counters on a shared server.
SELECT coalesce(sum(calls), 0) AS executions,
       round(coalesce(sum(total_exec_time), 0)::numeric, 3) AS execution_ms,
       coalesce(sum(rows), 0) AS returned_rows
FROM pg_stat_statements
WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
  AND userid = (SELECT oid FROM pg_roles WHERE rolname = 'fixture_reader')
  AND lower(query) LIKE '%g11_sales%'
  AND lower(query) LIKE '%sum(%';
