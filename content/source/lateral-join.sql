-- 50 家门店 + 两万笔销售：销量集中在少数门店，尾部门店可能一笔都没有
DROP TABLE IF EXISTS sales_lat;
DROP TABLE IF EXISTS shops_lat;

CREATE TABLE shops_lat (
  id     integer PRIMARY KEY,
  name   text NOT NULL,
  region text NOT NULL
);

INSERT INTO shops_lat
SELECT g,
       'shop-' || lpad(g::text, 2, '0'),
       (ARRAY['north', 'south', 'east', 'west'])[1 + (g % 4)]
FROM generate_series(1, 50) AS g;

CREATE TABLE sales_lat (
  id      integer PRIMARY KEY,
  shop_id integer NOT NULL,
  amount  numeric(10, 2) NOT NULL,
  sold_on date NOT NULL
);

INSERT INTO sales_lat
SELECT g,
       CASE WHEN g % 10 = 0 THEN 1 + (g % 5) ELSE 1 + (g % 38) END,
       (10 + g % 900)::numeric(10, 2),
       DATE '2026-01-01' + (g % 120)
FROM generate_series(1, 20000) AS g;

ANALYZE shops_lat;
ANALYZE sales_lat;

-- 每家店金额最高的 3 笔：子查询要引用外层的 s.id，只能靠 LATERAL
SELECT s.id, s.name, t.amount, t.sold_on
FROM shops_lat s
CROSS JOIN LATERAL (
  SELECT x.amount, x.sold_on
  FROM sales_lat x
  WHERE x.shop_id = s.id
  ORDER BY x.amount DESC, x.id
  LIMIT 3
) t
WHERE s.id <= 4
ORDER BY s.id, t.amount DESC;

-- LEFT JOIN LATERAL：一笔销售都没有的门店也要出现在结果里
SELECT s.id, s.name, t.amount
FROM shops_lat s
LEFT JOIN LATERAL (
  SELECT x.amount
  FROM sales_lat x
  WHERE x.shop_id = s.id
  ORDER BY x.amount DESC, x.id
  LIMIT 1
) t ON true
WHERE s.id >= 37
ORDER BY s.id;

-- LATERAL 里可以直接放聚合，一次算出笔数和最大单笔
SELECT s.id, s.name, t.deals, t.best
FROM shops_lat s
LEFT JOIN LATERAL (
  SELECT count(*) AS deals, max(x.amount) AS best
  FROM sales_lat x
  WHERE x.shop_id = s.id
) t ON true
WHERE s.id IN (1, 39, 50)
ORDER BY s.id;

-- 一行变多行：把前三笔销售各拆成 3 期
SELECT x.id, s.name, x.amount, p.n AS installment, round(x.amount / 3, 2) AS part
FROM sales_lat x
JOIN shops_lat s ON s.id = x.shop_id
CROSS JOIN LATERAL generate_series(1, 3) AS p(n)
WHERE x.id <= 2
ORDER BY x.id, p.n;

-- 计划里 LATERAL 就是 Nested Loop：外层 50 行，内层子计划跑 50 次
EXPLAIN (ANALYZE)
SELECT s.id, s.name, t.best
FROM shops_lat s
LEFT JOIN LATERAL (
  SELECT max(x.amount) AS best
  FROM sales_lat x
  WHERE x.shop_id = s.id
) t ON true;

-- 内层子查询每轮都全扫一遍 20000 行；给关联列建索引后再看一次
CREATE INDEX idx_sales_lat_shop ON sales_lat (shop_id, amount DESC);

EXPLAIN (ANALYZE)
SELECT s.id, s.name, t.best
FROM shops_lat s
LEFT JOIN LATERAL (
  SELECT max(x.amount) AS best
  FROM sales_lat x
  WHERE x.shop_id = s.id
) t ON true;

-- 取前 3 笔时索引顺序正好就是 ORDER BY 要的顺序，连排序都省了
EXPLAIN (ANALYZE)
SELECT s.id, t.amount
FROM shops_lat s
CROSS JOIN LATERAL (
  SELECT x.amount
  FROM sales_lat x
  WHERE x.shop_id = s.id
  ORDER BY x.amount DESC
  LIMIT 3
) t;
