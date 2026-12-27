-- 3 个区域 × 4 个产品 × 4 个季度的销售明细
DROP TABLE IF EXISTS sales_cube;

CREATE TABLE sales_cube (
  id      bigint GENERATED ALWAYS AS IDENTITY,
  region  text NOT NULL,
  product text NOT NULL,
  quarter text NOT NULL,
  amount  numeric(10, 2) NOT NULL
);

INSERT INTO sales_cube (region, product, quarter, amount)
SELECT (ARRAY['north', 'south', 'east'])[1 + (g % 3)],
       (ARRAY['widget', 'gadget', 'gizmo', 'doohickey'])[1 + ((g / 3) % 4)],
       'Q' || (1 + ((g / 12) % 4)),
       (100 + g % 700)::numeric(10, 2)
FROM generate_series(1, 3000) AS g;

ANALYZE sales_cube;

-- 一次扫表拿到三张互不相干的报表：区域×季度、产品、总计
SELECT region, quarter, product, sum(amount) AS revenue
FROM sales_cube
GROUP BY GROUPING SETS ((region, quarter), (product), ())
ORDER BY GROUPING(region), region, quarter, product;

-- ROLLUP 是层级小计：明细 → 区域小计 → 总计
SELECT region, product, sum(amount) AS revenue
FROM sales_cube
GROUP BY ROLLUP (region, product)
ORDER BY region NULLS LAST, product NULLS LAST;

-- CUBE：所有维度组合都来一遍，2 个维度就是 4 组
SELECT region, quarter, sum(amount) AS revenue
FROM sales_cube
GROUP BY CUBE (region, quarter)
ORDER BY region NULLS LAST, quarter NULLS LAST;

-- GROUPING() 区分「本来就是 NULL」和「小计行凑出来的 NULL」
SELECT region,
       CASE WHEN GROUPING(region) = 1 THEN '** 全部区域 **' ELSE region END AS label,
       sum(amount) AS revenue
FROM sales_cube
GROUP BY GROUPING SETS ((region), ())
ORDER BY GROUPING(region), region;

-- HAVING 作用在小计行上：把明细行和小区域小计一起筛掉
SELECT region, product, sum(amount) AS revenue
FROM sales_cube
GROUP BY ROLLUP (region, product)
HAVING sum(amount) > 110000
ORDER BY region NULLS LAST, product NULLS LAST;

-- 同样的三张报表用 UNION ALL 拼，要扫三次表
EXPLAIN (ANALYZE)
SELECT region, product, sum(amount) AS revenue
FROM sales_cube
GROUP BY GROUPING SETS ((region, product), (region), ());

EXPLAIN (ANALYZE)
SELECT region, product, sum(amount) FROM sales_cube GROUP BY region, product
UNION ALL
SELECT region, NULL, sum(amount) FROM sales_cube GROUP BY region
UNION ALL
SELECT NULL, NULL, sum(amount) FROM sales_cube;
