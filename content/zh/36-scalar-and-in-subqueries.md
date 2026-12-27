# 标量与 IN 子查询

*子查询*（subquery）就是写在另一个查询里的 `SELECT`。常见的有三种。*标量子查询*（scalar subquery）只返回一行一列，凡是能放单个值的地方都能用。*IN 子查询*判断成员关系：`WHERE col IN (subquery)`。*EXISTS 子查询*只判断子查询是否返回任何行（下一课）。子查询可以是*相关*的（引用外层行），也可以是不相关的（独立）。PostgreSQL 优化它们很在行 —— 可以放心用。

**本课要点：**
- 标量子查询：一行、一列
- `IN (subquery)` 怎么判断成员关系
- `NOT IN` 和 NULL 陷阱
- `ANY` / `ALL`：更通用的比较符
- 什么时候用子查询、什么时候用 join

```sql
-- 标量子查询：id 最大的那个水果
SELECT id, name
FROM fruits
WHERE id = (SELECT max(id) FROM fruits);

-- 标量子查询放在 SELECT 列表里
SELECT name,
       id,
       (SELECT count(*) FROM fruits) AS total_fruits
FROM fruits
ORDER BY id
LIMIT 3;

-- IN：判断是否属于一个集合
SELECT *
FROM fruits
WHERE id IN (SELECT id FROM fruits WHERE id <= 2)
ORDER BY id;

-- 子查询里没有 NULL 时，NOT IN 用着没问题
SELECT id, name
FROM fruits
WHERE id NOT IN (SELECT id FROM fruits WHERE id > 100)
ORDER BY id;

-- ANY/ALL：把比较符推广到子查询上
SELECT id, name
FROM fruits
WHERE id > ALL (SELECT id FROM fruits WHERE id < 4)
ORDER BY id;

-- 相关子查询引用外层的行（这里是 c.id）
SELECT c.id, c.name,
       (SELECT count(*) FROM orders_example o WHERE o.customer_id = c.id) AS order_count
FROM customers_example c
ORDER BY c.id;
```

标量子查询必须返回*恰好*一行。零行会被当作 NULL；多于一行会报错。它最有用的场景是要一个依赖表本身的值（max、count、最新一条）。

`IN (subquery)` 等价于 `= ANY (subquery)` —— 外层值等于子查询里至少一行时为真。规划器通常把它改写成 semi-join，效率可以很高。

`ANY` 和 `ALL` 把比较推广到集合上。`x > ALL (s)` 在 `x` 大于 `s` 的每个元素时为真（空集时也算真，属于空真）。`x > ANY (s)` 在 `x` 大于至少一个元素时为真。

相关子查询引用外层查询的列（比如上面的 `o.customer_id = c.id`）。概念上它对外层每行各跑一次，不过规划器常把它们优化成 join。

运行（需要 `fruits` 以及 joins 那课的表）：

```bash
$ psql -f source/scalar-and-in-subqueries.sql postgres
 id  |   name
-----+----------
 103 | fruit_3
(1 row)
 ...
```

**常见坑：**
- 标量子查询返回多行会报 *"more than one row returned by a subquery used as an expression."*。如果确实只想要「第一条」，加上 `LIMIT 1` 和明确的 `ORDER BY`。
- `NOT IN (subquery)` 是著名的坑：只要子查询里有一行是 NULL，整个 `NOT IN` 就变成 NULL（即不成立）。保险起见用 `NOT EXISTS`。
- `SELECT` 列表里的相关子查询对每个外层行跑一次。规划器优化不了时，代价是 `O(outer * inner)`。子查询本身贵的话，改写成 `LEFT JOIN` + `count() ... GROUP BY`。
- 在 `IN` 里塞一长串硬编码值（`IN ('a', 'b', ..., thousands)`）能用，但不优雅。动态的大列表最好 join 一张临时表，或者用 `unnest(array)`。

**小技巧：** 很多子查询都能改写成 join 或 CTE，取舍主要看可读性。要*单值*就用子查询，要*另一张表的多行*就用 join，想给中间结果起名字时用 CTE（后面的大课）。

**动手试试：** 找出 id 等于平均 id 的水果（注意类型转换）：`SELECT * FROM fruits WHERE id = (SELECT avg(id)::integer FROM fruits);`。然后把那个相关子查询改写成 `LEFT JOIN + GROUP BY`，对比结果。

源文件：[scalar-and-in-subqueries.sql](../source/scalar-and-in-subqueries.sql)

下一课：[EXISTS 与派生表](37-exists-and-derived-tables.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
