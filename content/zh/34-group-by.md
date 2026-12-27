# GROUP BY

`GROUP BY` 按一个或多个表达式的值把行分成组，然后对每组做聚合。没有 `GROUP BY` 时，聚合把整个结果压成一行；有了它，每个不同的组出一行 —— 每个客户的 `count`、每个月的 `sum`、每个类别的 `avg`。`SELECT` 列表里每个非聚合列都必须出现在 `GROUP BY` 里（或者函数依赖于它）。

**本课要点：**
- 按一个或多个列给行分组
- 对每组分别做聚合
- 「非聚合列必须出现在 `GROUP BY` 里」这条规则
- 按表达式分组，而不只是按列
- 用 `GROUPING SETS`、`ROLLUP`、`CUBE` 做多级汇总

```sql
-- 每个客户一行，带订单数和总额
SELECT customer_id,
       count(*)             AS order_count,
       sum(total)           AS total_spent,
       avg(total)::numeric(10,2) AS avg_order
FROM orders_example
GROUP BY customer_id
ORDER BY customer_id;

-- 按表达式分组（水果名字的首字母）
SELECT substring(name, 1, 1) AS letter, count(*) AS cnt
FROM fruits
GROUP BY substring(name, 1, 1)
ORDER BY letter;

-- 按单个列分组（多列分组就是逗号隔开写多列）
SELECT schemaname, count(*) AS table_count
FROM pg_tables
GROUP BY schemaname
ORDER BY table_count DESC
LIMIT 5;

-- GROUPING SETS：一条查询里做几种分组
SELECT customer_id, count(*) AS orders, sum(total) AS spent
FROM orders_example
GROUP BY GROUPING SETS ((customer_id), ())   -- 每个客户的行，以及一个总计行
ORDER BY customer_id NULLS LAST;

-- ROLLUP：分层小计
SELECT customer_id, sum(total) AS spent
FROM orders_example
GROUP BY ROLLUP (customer_id);
```

规则很直接：带 `GROUP BY` 的查询里，`SELECT` 列表的每个列要么在 `GROUP BY` 子句里，要么在聚合函数里。PostgreSQL 确实认*函数依赖* —— 如果 `id` 是主键，你可以 `GROUP BY id` 却直接引用 `name`，因为 `name` 由 `id` 决定。但你不能写 `SELECT customer_id, total FROM orders GROUP BY customer_id;` —— `total` 在组内是会变的。

`GROUPING SETS` 以及它的简写 `ROLLUP`、`CUBE` 能在一条查询里产出多种分组 —— OLAP 式报表的基础。`ROLLUP (a, b, c)` 产出的分组是 `(a, b, c)`、`(a, b)`、`(a)`、`()` —— 逐级小计，直到总计。`CUBE (a, b)` 产出全部组合 —— `(a, b)`、`(a)`、`(b)`、`()`。

运行（需要 joins 那课建好的 `orders_example`）：

```bash
$ psql -f source/group-by.sql postgres
 customer_id | order_count | total_spent | avg_order
-------------+-------------+-------------+-----------
           1 |           2 |       80.00 |     40.00
          99 |           1 |       10.00 |     10.00
(2 rows)
 ...
```

**常见坑：**
- *"column 'x' must appear in the GROUP BY clause or be used in an aggregate function"* —— 最常见的 GROUP BY 报错。要么按 `x` 分组，要么把它包进 `min(x)`、`max(x)` 之类。
- `WHERE` 在分组*之前*筛行；`HAVING` 在分组*之后*筛组（下一课）。两者搞混是常见困惑。
- 对有 NULL 的列 `GROUP BY` 会把所有 NULL 当成一组。想把它们排除就加 `WHERE col IS NOT NULL`。
- 按表达式分组（`GROUP BY date_trunc('month', created_at)`）没问题，但要知道 PostgreSQL 得为每一行算一遍这个表达式 —— 查询热点的话，给这个表达式建索引。

**小技巧：** `GROUP BY 1, 2` 按 `SELECT` 列表里的第一、第二列分组。临时查询里很简洁；写进正式代码时，把列名写出来更清楚。

**动手试试：** 按名字首字母给 `fruits` 分组：`SELECT substring(name, 1, 1) AS letter, count(*) FROM fruits GROUP BY substring(name, 1, 1) ORDER BY letter;`。再试 `GROUP BY 1`。然后加上 `HAVING count(*) > 1`（下一课的预告），只看有多个匹配的字母。

源文件：[group-by.sql](../source/group-by.sql)

下一课：[HAVING](35-having.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
