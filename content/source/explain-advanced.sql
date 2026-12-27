-- 造两张有真实倾斜的表：订单集中砸在少数客户身上
DROP TABLE IF EXISTS orders_plan;
DROP TABLE IF EXISTS customers_plan;

CREATE TABLE customers_plan (
  id     integer PRIMARY KEY,
  region text NOT NULL,
  tier   text NOT NULL
);

INSERT INTO customers_plan
SELECT g,
       (ARRAY['north', 'south', 'east', 'west'])[1 + (g % 4)],
       (ARRAY['free', 'pro', 'enterprise'])[1 + (g % 3)]
FROM generate_series(1, 5000) AS g;

CREATE TABLE orders_plan (
  id          integer PRIMARY KEY,
  customer_id integer NOT NULL,
  total       numeric(10, 2) NOT NULL,
  created_at  date NOT NULL
);

-- 10% 的订单砸在前 5 个客户身上，其余均匀分布
INSERT INTO orders_plan
SELECT g,
       CASE WHEN g % 10 = 0 THEN 1 + (g % 5) ELSE 1 + (g % 5000) END,
       (g % 500)::numeric(10, 2),
       DATE '2026-01-01' + (g % 365)
FROM generate_series(1, 20000) AS g;

ANALYZE customers_plan;
ANALYZE orders_plan;

-- 估算行数（rows=）与实际行数（actual rows=）
EXPLAIN (ANALYZE, BUFFERS)
SELECT c.region, count(*) AS orders
FROM orders_plan o
JOIN customers_plan c ON c.id = o.customer_id
GROUP BY c.region;

-- 统计信息过期时规划器会选错路：先看没有统计信息的代价估算
CREATE TABLE orders_stale AS SELECT * FROM orders_plan;
EXPLAIN SELECT count(*) FROM orders_stale WHERE customer_id = 3;

-- 关掉哈希联接，看规划器改用哪种 Join
SET enable_hashjoin = off;
EXPLAIN (ANALYZE)
SELECT c.region, count(*)
FROM orders_plan o
JOIN customers_plan c ON c.id = o.customer_id
GROUP BY c.region;
RESET enable_hashjoin;

-- BUFFERS：shared hit 是命中缓存，read 是读磁盘
EXPLAIN (ANALYZE, BUFFERS) SELECT count(*) FROM orders_plan WHERE total > 490;

DROP TABLE IF EXISTS orders_stale;
