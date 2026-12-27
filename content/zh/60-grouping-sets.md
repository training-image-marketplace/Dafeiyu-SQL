# 多维聚合

报表最难的地方不是算总和，而是把「明细 + 小计 + 总计」塞进一个结果集。
用 `UNION ALL` 拼三条 `GROUP BY` 要扫三次表，结果里还分不清哪个 NULL 是真数据、哪个是小计凑出来的。
`GROUPING SETS` / `ROLLUP` / `CUBE` 让一条查询出全部层级，`GROUPING()` 告诉你这一行是哪一级。

**本课要点：**
- `GROUPING SETS` 把想要的组合列出来，一次扫表全出
- `ROLLUP(a, b)` 是层级小计：`(a, b)` → `(a)` → `()`
- `CUBE(a, b)` 是所有组合，组数是 2 的维数次方
- 小计行里没参与分组的列是 NULL，和真实 NULL 长得一模一样
- `GROUPING(col)` 返回 1 表示这一列被汇总掉了
- `HAVING` 对每个组合单独生效，不是对最终结果集生效

```sql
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
```

第一条查询要三张互不相干的报表：按「区域 × 季度」的明细、按产品的汇总、以及总计。
`GROUPING SETS` 里每写一组就多一层输出，**扫表只发生一次**：

```bash
 region | quarter |  product  |  revenue   
--------+---------+-----------+------------
 east   | Q1      |           |  109214.00
 east   | Q2      |           |  108738.00
 east   | Q3      |           |  107736.00
 east   | Q4      |           |  107212.00
 north  | Q1      |           |  109310.00
 ...
        |         | doohickey |  325200.00
        |         | gadget    |  324200.00
        |         | gizmo     |  324350.00
        |         | widget    |  324950.00
        |         |           | 1298700.00
(17 rows)
```

12 行区域×季度 + 4 行产品 + 1 行总计 = 17 行。注意区分两种空白：区域组里 `product` 是空的，
产品组里 `region` 是空的 —— 它们不是数据缺失，是「这一维没参与分组」。

`ROLLUP` 是 `GROUPING SETS` 的语法糖，专门表达**层级**：`ROLLUP (region, product)` 等价于
`GROUPING SETS ((region, product), (region), ())`。16 行 = 12 行明细 + 3 行区域小计 + 1 行总计：

```bash
 region |  product  |  revenue   
--------+-----------+------------
 east   | doohickey |  108650.00
 east   | gadget    |  107850.00
 east   | gizmo     |  107900.00
 east   | widget    |  108500.00
 east   |           |  432900.00
 north  | doohickey |  108150.00
 ...
        |           | 1298700.00
(16 rows)
```

`ORDER BY region NULLS LAST, product NULLS LAST` 把小计行和总计行压到各自区块的末尾，
这是报表最顺眼的排法。

`CUBE` 更贪心：所有维度组合都来一遍。`CUBE (region, quarter)` 出 4 组：
`(region, quarter)`、`(region)`、`(quarter)`、`()`，行数 12 + 3 + 4 + 1 = 20：

```bash
 region | quarter |  revenue   
--------+---------+------------
 ...
        | Q1      |  328186.00
        | Q2      |  326158.00
        | Q3      |  323464.00
        | Q4      |  320892.00
        |         | 1298700.00
(20 rows)
```

**空列靠不住，得靠 `GROUPING()`。** 它返回 1 表示「这一列在这一组里被汇总掉了」，
拿它拼标签就不会误伤真实的 NULL：

```bash
 region |     label      |  revenue   
--------+----------------+------------
 east   | east           |  432900.00
 north  | north          |  433200.00
 south  | south          |  432600.00
        | ** 全部区域 ** | 1298700.00
(4 rows)
```

`HAVING` 在汇总之后执行，所以它筛的是**每一组**：明细行每组只有十万出头，被 `sum(amount) > 110000`
挡在门外；区域小计四十多万、总计一百二十多万，都留了下来：

```bash
 region | product |  revenue   
--------+---------+------------
 east   |         |  432900.00
 north  |         |  433200.00
 south  |         |  432600.00
        |         | 1298700.00
(4 rows)
```

最后一份计划说明为什么值得用：`GROUPING SETS` 被规划器合成一个 `MixedAggregate`，
三个分组键挂在同一个节点上，底下只扫一遍表；等价的 `UNION ALL` 是三个 `Seq Scan`：

```bash
 MixedAggregate  (cost=0.00..98.20 rows=16 width=44) (actual time=1.117..1.120 rows=16 loops=1)
   Hash Key: region, product
   Hash Key: region
   Group Key: ()
   ->  Seq Scan on sales_cube  (cost=0.00..53.00 rows=3000 width=17) (actual time=0.004..0.155 rows=3000 loops=1)
```

```bash
 Append  (cost=75.50..204.28 rows=16 width=52) (actual time=0.764..1.828 rows=16 loops=1)
   ->  HashAggregate  (cost=75.50..75.65 rows=12 width=44)
         ->  Seq Scan on sales_cube  (cost=0.00..53.00 rows=3000 width=17)
   ->  HashAggregate  (cost=68.00..68.04 rows=3 width=69)
         ->  Seq Scan on sales_cube sales_cube_1  (cost=0.00..53.00 rows=3000 width=10)
   ->  Aggregate  (cost=60.50..60.51 rows=1 width=96)
         ->  Seq Scan on sales_cube sales_cube_2  (cost=0.00..53.00 rows=3000 width=5)
```

代价 `98` 对 `204`，差的就是那两遍白扫。3000 行的表感觉不出来，三千万行的宽表上就是三倍 I/O。

**常见坑：**
- 用 `COALESCE(region, '合计')` 给空白填标签。真数据里只要有一个 NULL 的 region，
  就会被一起改写成「合计」，还会被算进同一组。标签只能由 `GROUPING()` 决定。
- `GROUPING()` 的参数必须是当前层级的分组表达式。只按 `region` 分组时写 `GROUPING(quarter)` 会报
  `ERROR:  arguments to GROUPING must be grouping expressions of the associated query level`。
- 把 `count(DISTINCT customer_id)` 的小计相加。去重计数**不可加**：三个区域的去重客户数加起来，
  比全国去重数大得多。汇总行必须重新对原始行去重，不能拿子行的数字加。
- `CUBE` 的组数是 2 的维数次方。5 个维度 32 组、10 个维度 1024 组，内存、规划时间跟着指数涨；
  维度一多就老实手写 `GROUPING SETS`，只列真正要的几组。
- `HAVING` 是对每个组合独立生效的，不是对拼好的报表生效。阈值会把明细行和小计行分别筛一遍，
  于是出现「明细全没了、小计还在」或者「小计没了、明细还在」—— 看着像数据算错了，其实是过滤位置不对。

**小技巧：** `GROUPING SETS` 里的列也能写序号：`SELECT region, product, sum(amount) ... GROUP BY GROUPING SETS (1, (2), ())`，
这里的 `1`、`2` 指 **SELECT 输出列**的位置（和 `ORDER BY 1` 同一套规则），所以例子里那两个序号等价于
`(region)` 和 `(product)`。列名很长、或者写的是 `COALESCE(a, b)` 这种表达式时，
序号省得把表达式抄两遍，也少一个抄错的机会。注意它只认输出列，写成表里的隐藏列就白搭。

**动手试试：** 把 `CUBE (region, quarter)` 改成 `GROUPING SETS ((region), (quarter), ())`，
数一数结果从 20 行变成几行、少的是哪一批；再在 `ROLLUP` 那条查询上加 `HAVING GROUPING(product) = 1`，
看是不是只剩小计行，并想想它和直接 `GROUP BY region` 有什么区别。

源文件：[grouping-sets.sql](../source/grouping-sets.sql)

下一课：[DISTINCT ON 与 FILTER](61-distinct-on-and-filter.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)