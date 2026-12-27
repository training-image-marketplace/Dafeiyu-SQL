# LATERAL 联接

「每家店金额最高的 3 笔」「每个用户最近一次登录」「每张订单拆成 3 期」—— 这类查询的共同点是：
子查询的过滤条件要用到**外层当前行**。FROM 里的子查询默认是独立的一块，看不见别的表；
`LATERAL` 就是那把钥匙：加上它，右边的子查询才能引用左边的列，并且对着左边每一行各跑一次。

它和相关子查询是同一个需求的两种写法，区别在于 LATERAL 能带回多列、能带 `LIMIT`、能配 `LEFT JOIN` 保住空组。

**本课要点：**
- `LATERAL` 让右边的子查询能引用左边 FROM 项里的列
- `CROSS JOIN LATERAL` 是内连接语义，`LEFT JOIN LATERAL ... ON true` 才保得住空组
- 「每组取前 N 条」= `ORDER BY ... LIMIT n` 放进 LATERAL
- LATERAL 里可以直接放聚合，一次带回好几列
- `CROSS JOIN LATERAL generate_series(...)` 把一行拆成多行
- 计划里 LATERAL 就是 Nested Loop，内层子计划跑 N 次（看 `loops=`）

```sql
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
```

第一条查询是「每组取前 N」的标准写法：`t` 是子查询的别名，`ORDER BY x.amount DESC, x.id LIMIT 3`
在**每家店内部**排序取前三，外层再按门店排一下方便看。去掉 `LATERAL` 的话 Postgres 连解析都过不去：

```bash
ERROR:  invalid reference to FROM-clause entry for table "s"
DETAIL:  There is an entry for table "s", but it cannot be referenced from this part of the query.
HINT:  To reference that table, you must mark this subquery with LATERAL.
```

加上之后，四家店各拿到自己的前三笔：

```bash
 id |  name   | amount |  sold_on   
----+---------+--------+------------
  1 | shop-01 | 908.00 | 2026-02-28
  1 | shop-01 | 908.00 | 2026-04-29
  1 | shop-01 | 906.00 | 2026-04-27
  2 | shop-02 | 909.00 | 2026-03-01
  2 | shop-02 | 909.00 | 2026-04-30
  2 | shop-02 | 907.00 | 2026-04-28
  3 | shop-03 | 908.00 | 2026-04-29
  3 | shop-03 | 906.00 | 2026-02-26
  3 | shop-03 | 904.00 | 2026-04-25
  4 | shop-04 | 909.00 | 2026-04-30
  4 | shop-04 | 907.00 | 2026-02-27
  4 | shop-04 | 905.00 | 2026-04-26
(12 rows)
```

`ORDER BY` 里带上 `x.id` 不是多余的：金额有并列（`908.00` 出现两次），只按金额排的话
两次执行可能给出不同的三行，报表数字就会抖。

第二条查询换成 `LEFT JOIN LATERAL ... ON true`。这张表里 39–50 号门店一笔销售都没有，
`CROSS JOIN` 会把它们整行丢掉，`LEFT JOIN` 才会留一行 NULL 占位：

```bash
 id |  name   | amount 
----+---------+--------
 37 | shop-37 | 908.00
 38 | shop-38 | 909.00
 39 | shop-39 |       
 40 | shop-40 |       
 ...
 50 | shop-50 |       
(14 rows)
```

第三条查询在 LATERAL 里放聚合，一次带回两列。注意空组上的两个聚合结果不一样：
`count(*)` 返回 `0`，`max(amount)` 返回 `NULL` —— 这就是为什么 `deals` 是 0 而 `best` 是空白。

```bash
 id |  name   | deals |  best  
----+---------+-------+--------
  1 | shop-01 |  2421 | 908.00
 39 | shop-39 |     0 |       
 50 | shop-50 |     0 |       
(3 rows)
```

第四条查询是另一种用法：LATERAL 右边不一定是子查询，也可以是表函数。
`CROSS JOIN LATERAL generate_series(1, 3)` 把每笔销售复制成 3 行，正好拿来拆分期。
代价是金额会被重复算三次 —— 后面如果对 `amount` 求和，得除以 3 或者干脆只对一期求和。

计划的形状和你想的一样：外层 50 行，内层子计划跑 50 次。第一版没有索引，每一轮都在扫全表：

```bash
 Nested Loop Left Join  (cost=379.31..18968.25 rows=50) (actual time=0.862..34.593 rows=50 loops=1)
   ->  Seq Scan on shops_lat s  (actual time=0.004..0.006 rows=50 loops=1)
   ->  Aggregate  (cost=379.31..379.32 rows=1) (actual time=0.692..0.692 rows=1 loops=50)
         ->  Seq Scan on sales_lat x  (actual time=0.162..0.673 rows=400 loops=50)
               Filter: (shop_id = s.id)
               Rows Removed by Filter: 19600
```

`Rows Removed by Filter: 19600` 乘以 `loops=50`，就是 98 万行白读。给关联列和排序列建上复合索引之后：

```bash
 Nested Loop Left Join  (cost=1.30..67.52 rows=50) (actual time=0.018..0.264 rows=50 loops=1)
   ->  Result  (cost=1.30..1.31 rows=1) (actual time=0.005..0.005 rows=1 loops=50)
         InitPlan 1
           ->  Limit  (cost=0.29..1.30 rows=1) (actual time=0.005..0.005 rows=1 loops=50)
                 ->  Index Only Scan using idx_sales_lat_shop on sales_lat x  (actual time=0.005..0.005 rows=1 loops=50)
                       Index Cond: (shop_id = s.id)
                       Heap Fetches: 38
```

代价从 `18968` 掉到 `67`，执行时间从 34ms 到 0.28ms。PG 还把 `max(amount)` 改写成
`Limit 1` + 索引扫描（计划里的 `InitPlan 1`），压根不用聚合整组。
第三条查询也一样，取前三笔时连 `Sort` 节点都没出现 —— 索引顺序正好是 `ORDER BY` 要的顺序。

**常见坑：**
- 用 `CROSS JOIN LATERAL` 做「每组最新一条」，空组会**静默消失**，报表直接少十几行。
  要全量必须 `LEFT JOIN LATERAL (...) ON true`，而且 `ON true` 不能省 —— `LEFT JOIN` 后面少 `ON` 是语法错误。
- 忘了写 `LATERAL`：报 `invalid reference to FROM-clause entry`，HINT 里已经写了「mark this subquery with LATERAL」。
- LATERAL 只能看见**左边**的表。写成 `FROM LATERAL (...) t, shops_lat s` 会报
  `ERROR:  missing FROM-clause entry for table "s"` —— 顺序不对等于白写。
- 关联列没索引时，LATERAL 就是「外层行数 × 内层全表扫」。50 家店 34ms 看着没事，
  5000 家店就是 3.4 秒起步，而且随销售表一起线性变大。
- 标量子查询只能返回一列（`subquery must return only one column`）。想同时拿金额和日期，
  要么用 LATERAL，要么把两列拼成一个复合类型 —— 后者在应用层还得再拆一次。

**小技巧：** 索引的列顺序照抄 LATERAL 里的 `WHERE` 和 `ORDER BY`：`(shop_id, amount DESC)`。
这样 `WHERE shop_id = ?` 走索引定位，`ORDER BY amount DESC LIMIT 3` 直接顺着索引读三行就停，
计划里看不到 `Sort`。反过来写成 `(amount, shop_id)` 就只能全索引扫一遍再过滤，白建。

**动手试试：** 把第一条查询的 `WHERE s.id <= 4` 改成 `s.id >= 37`，看结果里还剩几家店 ——
想想另外 12 家去哪了。再把 `LIMIT 3` 改成 `OFFSET 3 LIMIT 3` 取第 4–6 名，
对比 `EXPLAIN (ANALYZE)` 里 `Limit` 节点的 `rows=` 和 `loops=`。

源文件：[lateral-join.sql](../source/lateral-join.sql)

下一课：[多维聚合](60-grouping-sets.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)
