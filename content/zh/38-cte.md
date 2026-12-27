# CTE（WITH）

*公共表表达式*（common table expression，CTE）是用 `WITH name AS (SELECT ...)` 引入的具名子查询。主查询（以及后面的 CTE）可以像引用表一样引用它。CTE 让复杂查询变得可读：每个 CTE 有名字、有职责，主查询从上往下读就像读故事。PostgreSQL 还支持*递归* CTE（`WITH RECURSIVE`），纯 SQL 里遍历树、图、链就靠它。

**本课要点：**
- 用 `WITH name AS (...)` 定义 CTE
- 一条查询里串联多个 CTE
- 数据修改型 CTE：`WITH` 里的 `INSERT`、`UPDATE`、`DELETE`
- 用递归 CTE 处理层级和图
- 性能上的取舍（`MATERIALIZED` / `NOT MATERIALIZED`）

```sql
-- 单个 CTE
WITH spend AS (
  SELECT customer_id, sum(total) AS total_spent
  FROM orders_example
  GROUP BY customer_id
)
SELECT c.name, COALESCE(s.total_spent, 0) AS spent
FROM customers_example c
LEFT JOIN spend s ON s.customer_id = c.id
ORDER BY c.id;

-- 多个 CTE，各自有名，读起来顺
WITH per_customer AS (
  SELECT customer_id, sum(total) AS total_spent, count(*) AS order_count
  FROM orders_example
  GROUP BY customer_id
),
big_spenders AS (
  SELECT * FROM per_customer WHERE total_spent > 30
)
SELECT c.name, b.total_spent, b.order_count
FROM big_spenders b
JOIN customers_example c ON c.id = b.customer_id
ORDER BY b.total_spent DESC;

-- 数据修改型 CTE：先归档，再把归档了什么返回
DROP TABLE IF EXISTS orders_archive;
CREATE TABLE orders_archive (LIKE orders_example INCLUDING ALL);

WITH archived AS (
  DELETE FROM orders_example
  WHERE total < 20
  RETURNING *
)
INSERT INTO orders_archive
SELECT * FROM archived
RETURNING id;

-- RECURSIVE CTE：遍历员工层级
WITH RECURSIVE reports AS (
  -- 锚点：顶层员工（没有经理）
  SELECT id, name, manager_id, 1 AS depth
  FROM employees_example
  WHERE manager_id IS NULL
  UNION ALL
  -- 递归步：经理出现在上一层里的行
  SELECT e.id, e.name, e.manager_id, r.depth + 1
  FROM employees_example e
  JOIN reports r ON e.manager_id = r.id
)
SELECT depth, name FROM reports ORDER BY depth, id;
```

CTE 就是个具名子查询。可以有很多个，用逗号分隔，每个都能引用前面的。从上往下读，每一步都是一块清晰的内容。相比深层嵌套的派生表，CTE 通常更好跟、也更好改。

数据修改型 CTE 是 PostgreSQL 的特色：带 `RETURNING` 的 `INSERT`、`UPDATE`、`DELETE` 可以当 CTE 的主体，它返回的行流进下一条语句 —— 原子地，一次往返完成。上面那个「从一张表删、往另一张表插」的归档模式就是经典例子。

递归 CTE 由 `UNION ALL` 拼起的两半组成：*锚点*查询产出初始行，*递归*查询按名字引用这个 CTE 来追加行。PostgreSQL 一直迭代到不再产生新行为止。适合层级（员工 → 经理）、图遍历（找出所有传递依赖）和序列生成（数字、日期）。

运行（需要前面几课建的表）：

```bash
$ psql -f source/cte.sql postgres
 name  | spent
-------+-------
 Alice | 80.00
 Bob   |  0.00
 Carol |  0.00
(3 rows)
 ...
 depth | name
-------+-------
     1 | Alice
     2 | Bob
     2 | Carol
     3 | Dave
     3 | Eve
(5 rows)
```

**常见坑：**
- 只被引用一次的 CTE，在现代 PostgreSQL（12+）里默认会被内联 —— 规划器把它当子查询看待。想要老的「总是物化」行为，写 `WITH x AS MATERIALIZED (...)`。
- `WITH RECURSIVE` 要求递归部分用 `UNION ALL`（不是 `UNION`）连接。真需要去重才用 `UNION`，并且要知道它每一步都强制做一次哈希。
- 不收敛的递归 CTE（递归那步一直产出新行）就是死循环。PostgreSQL 会一直跑到内存或 work_mem 耗尽。没把握时加个终止条件（`WHERE depth < 100` 之类）。
- `WITH` 里多个数据修改型 CTE 彼此之间的执行顺序是*未指定*的 —— 不要依赖它们之间的副作用。CTE 与主语句之间的顺序是有定义的。

**小技巧：** 查询超过 20 行左右、或者派生表超过两个时，重构成具名 CTE 几乎总是更划算。你甚至可以临时留一个 CTE 具名、把另一个内联回去，看开销到底出在哪。

**动手试试：** 写一个 CTE 算出订单的平均金额，然后在主查询里列出每笔订单以及它与平均值的差。再试一个递归 CTE 产出 1 到 10（`WITH RECURSIVE t(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM t WHERE n < 10) SELECT * FROM t;`）。

源文件：[cte.sql](../source/cte.sql)

下一课：[窗口函数](39-window-functions.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
