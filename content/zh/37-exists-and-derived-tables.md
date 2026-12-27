# EXISTS 与派生表

`EXISTS (subquery)` 在子查询至少返回一行时为真。凡是要问「有没有相关的行满足 X？」，它是主力 —— 通常写成引用外层行的*相关*子查询。*派生表*（derived table）是放在 `FROM` 里的子查询，给它一个别名，然后像表一样用。这两样加起来，能覆盖你用到 CTE 和窗口函数之前写的大部分 SQL。

**本课要点：**
- `EXISTS` 和 `NOT EXISTS`：判断「存在任一行」/「不存在任何行」
- 子查询可能含 NULL 时，为什么 `NOT EXISTS` 胜过 `NOT IN`
- 派生表：`FROM` 里带别名的子查询
- 什么时候派生表比 CTE 更清楚
- 与 `IN`、join 的关系

```sql
-- EXISTS：至少有一笔订单的客户
SELECT c.id, c.name
FROM customers_example c
WHERE EXISTS (
  SELECT 1 FROM orders_example o WHERE o.customer_id = c.id
)
ORDER BY c.id;

-- NOT EXISTS：没有订单的客户（customer_id 有 NULL 也安全）
SELECT c.id, c.name
FROM customers_example c
WHERE NOT EXISTS (
  SELECT 1 FROM orders_example o WHERE o.customer_id = c.id
)
ORDER BY c.id;

-- 派生表：用在 FROM 里、带别名的子查询
SELECT sub.customer_id, sub.total_spent
FROM (
  SELECT customer_id, sum(total) AS total_spent
  FROM orders_example
  GROUP BY customer_id
) AS sub
WHERE sub.total_spent > 30
ORDER BY sub.customer_id;

-- 派生表再 join 回基础表
SELECT c.name, latest.total
FROM customers_example c
JOIN (
  SELECT customer_id, max(total) AS total
  FROM orders_example
  GROUP BY customer_id
) AS latest ON latest.customer_id = c.id
ORDER BY c.id;
```

`EXISTS` 里写 `SELECT 1` 只是惯例，没有魔法 —— PostgreSQL 不在乎子查询返回哪些列，它只看会不会产生行。`SELECT 1`、`SELECT *`、`SELECT NULL` 效果都一样。`SELECT 1` 读起来像「我不关心列是什么」，于是成了约定写法。

*派生表*（也叫*内联视图*）就是 `FROM` 里的子查询。必须给的别名（写在右括号后面）让这个结果有个名字可引用。派生表组合性很好；可以 join 它、筛它、分组，甚至嵌套。主要缺点是复杂的派生表会把逻辑埋在查询中间。给中间结果命名，CTE（下一课）通常更舒服。

运行（需要 `customers_example` 和 `orders_example`）：

```bash
$ psql -f source/exists-and-derived-tables.sql postgres
 id | name
----+------
  1 | Alice
(1 row)

 id | name
----+------
  2 | Bob
  3 | Carol
(2 rows)
 ...
```

**常见坑：**
- `IN (SELECT col FROM t)` 和 `EXISTS (SELECT 1 FROM t WHERE t.col = outer.col)` 通常等价 —— 但子查询里可能有 NULL 时，`NOT IN` 和 `NOT EXISTS` 就不等价了。只要 NULL 有可能出现，就用 `NOT EXISTS`。
- 派生表必须起名字（`SELECT * FROM (...) AS x` —— 这个 `AS x` 是必需的）。忘了它是常见的语法错误之一。
- 派生表里写 `ORDER BY` 语法上允许，但外层查询消费它时顺序不会被保留 —— 排序放外面。
- 有些老教程说 `EXISTS`「总比 `IN` 慢」。现代 PostgreSQL 的规划器两边都处理得很好；先按正确性和可读性来选。

**小技巧：** `EXISTS` 会短路 —— 找到第一行匹配就停。所以 `WHERE EXISTS (SELECT 1 FROM big_table WHERE ...)` 在匹配行出现得早时可以非常快。

**动手试试：** 找出名字只出现一次的水果：`SELECT name FROM fruits f WHERE NOT EXISTS (SELECT 1 FROM fruits f2 WHERE f2.name = f.name AND f2.id <> f.id);`。然后在脑子里把派生表改写成 CTE（下一课预告）：`WITH spend AS (SELECT customer_id, sum(total) AS total_spent FROM orders_example GROUP BY customer_id) SELECT * FROM spend WHERE total_spent > 30;`。

源文件：[exists-and-derived-tables.sql](../source/exists-and-derived-tables.sql)

下一课：[公共表表达式（WITH）](38-cte.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
