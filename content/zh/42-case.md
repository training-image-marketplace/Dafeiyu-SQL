# CASE

`CASE` 是 SQL 的条件表达式 —— 最接近 `if/else` 的东西。它有两种形式。*搜索式* `CASE`（`CASE WHEN cond THEN ... END`）求值任意布尔条件；*简单式* `CASE`（`CASE expr WHEN value THEN ... END`）把一个表达式与若干具体值比较。`CASE` 能用在任何允许表达式的地方 —— `SELECT`、`WHERE`、`ORDER BY`、`GROUP BY`，以及聚合函数内部的表达式里。

**本课要点：**
- 用搜索式 `CASE` 处理一般条件
- 用简单式 `CASE` 做值相等判断
- `ELSE`，以及不写它会怎样
- 用 `CASE` 给行分桶以便分组
- `CASE` 在条件聚合里的角色（以及何时该用 `FILTER` 替掉它）

```sql
-- 搜索式 CASE（最灵活）
SELECT id, name,
  CASE
    WHEN id <= 2  THEN 'low'
    WHEN id <= 4  THEN 'mid'
    ELSE              'high'
  END AS tier
FROM fruits
ORDER BY id
LIMIT 5;

-- 简单式 CASE（等值）
SELECT name,
  CASE name
    WHEN 'apricot' THEN 'A'
    WHEN 'blueberry' THEN 'B'
    ELSE '?'
  END AS code
FROM fruits
ORDER BY id
LIMIT 4;

-- CASE 用在 WHERE 里
SELECT id, name
FROM fruits
WHERE CASE WHEN id < 5 THEN id > 1 ELSE false END
ORDER BY id;

-- 用 CASE 分桶并按桶计数
SELECT
  CASE
    WHEN id <= 2 THEN 'low'
    WHEN id <= 4 THEN 'mid'
    ELSE              'high'
  END AS tier,
  count(*) AS cnt
FROM fruits
GROUP BY tier
ORDER BY tier;

-- 条件聚合：聚合里的 CASE 与 FILTER（后者更干净）
SELECT
  sum(CASE WHEN total > 30 THEN total ELSE 0 END) AS big_sum_old_style,
  sum(total) FILTER (WHERE total > 30)            AS big_sum_filter
FROM orders_example;
```

*搜索式*是主力。PostgreSQL 从上到下逐个求值条件，返回第一个为真的那支的结果。若没有任何条件命中，又没有 `ELSE`，结果就是 `NULL` —— 有时正好用，有时就是个 bug。

*简单式*是等值判断的简写：`CASE name WHEN 'a' THEN ... END` 等同于 `CASE WHEN name = 'a' THEN ... END`。有一堆离散值要映射时它更简洁。

条件聚合 —— 只对命中的行计数或求和 —— 过去得写 `sum(CASE WHEN cond THEN val ELSE 0 END)`。现代写法 `sum(val) FILTER (WHERE cond)` 更清楚也更快（不必逐行求值 `CASE`）。能写 `FILTER` 就写 `FILTER`。

运行：

```bash
$ psql -f source/case.sql postgres
 id |    name    | tier
----+------------+------
  1 | apricot    | low
  2 | blueberry  | low
  3 | chestnut   | mid
  4 | damson     | mid
  5 | elderberry | high
(5 rows)
 ...
```

**常见坑：**
- 所有 `THEN`/`ELSE` 分支必须归到同一个类型 —— `CASE WHEN ... THEN 1 ELSE 'x' END` 会报错。混类型就显式转型：`CASE WHEN ... THEN 1::text ELSE 'x' END`。
- 忘写 `END` 是最常见的语法错误。
- 没有 `ELSE` 时，没有分支命中的结果就是 `NULL`。如果这出乎意料，加一个显式的 `ELSE ...`。
- `CASE` 放 `WHERE` 里能跑，但通常没必要 —— 大多数条件写成普通布尔表达式更清楚。

**小技巧：** `CASE` 和 `COALESCE` 有重叠但不等价。`COALESCE(a, b, c)` 写「第一个非 NULL」更短；条件不止「是不是 NULL」时，`CASE` 才是对的选择。

**动手试试：** 用 `CASE` 把 `id` 映射成 'small' / 'medium' / 'large' 这样的标签，再按标签计数。用 `CASE` 在 `ORDER BY` 里做自定义排序：`ORDER BY CASE priority WHEN 'high' THEN 1 WHEN 'mid' THEN 2 ELSE 3 END`。然后把一个 `sum(CASE WHEN ...)` 改写成 `sum(...) FILTER (WHERE ...)`。

源文件：[case.sql](../source/case.sql)

下一课：[创建索引](43-create-index.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
