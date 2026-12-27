-- 慢查询定位：先打开 pg_stat_statements，再让它统计一会儿
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

SELECT pg_stat_statements_reset();

SELECT count(*) FROM orders_plan;
SELECT id, total FROM orders_plan WHERE total > 490;
SELECT c.region, sum(o.total) AS spent
FROM orders_plan o
JOIN customers_plan c ON c.id = o.customer_id
GROUP BY c.region;

-- 总耗时最高的 SQL
SELECT calls,
       round(total_exec_time::numeric, 1)  AS total_ms,
       round(mean_exec_time::numeric, 2)   AS mean_ms,
       rows,
       left(query, 60) AS query
FROM pg_stat_statements
WHERE query NOT LIKE '%pg_stat_statements%'
ORDER BY total_exec_time DESC
LIMIT 5;

-- 调用少但单次很慢的 SQL：这才是真正要优化的大头
SELECT calls,
       round(mean_exec_time::numeric, 2) AS mean_ms,
       round(total_exec_time::numeric, 1) AS total_ms,
       left(query, 60) AS query
FROM pg_stat_statements
WHERE calls < 100 AND query NOT LIKE '%pg_stat_statements%'
ORDER BY mean_exec_time DESC
LIMIT 5;
