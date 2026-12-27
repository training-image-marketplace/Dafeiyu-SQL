# 窗口函数

窗口函数用*窗口*——由 `OVER (...)` 子句定义的一组相关行——为每一行算出一个值。与把行折叠掉的 `GROUP BY` 不同，窗口函数在保留原始列的同时追加一个逐行的结果。排名、累计合计、移动平均、百分位分带、「上一行」对比——凡是过去要在应用代码里靠排序加循环做的事，都该用它。

**本课要点：**
- 窗口函数的形状：`f() OVER (PARTITION BY ... ORDER BY ...)`
- 最常用的几个：`row_number`、`rank`、`dense_rank`、`lag`、`lead`、`sum`、`avg`、`first_value`、`last_value`
- `OVER` 里分区与排序各自负责什么
- 用 `WINDOW name AS (...)` 复用窗口
- 窗口帧子句：`ROWS BETWEEN ... AND ...`

```sql
-- 在每个分区内给行编号
SELECT customer_id, id AS order_id, total,
       row_number() OVER (PARTITION BY customer_id ORDER BY total DESC) AS rn,
       rank()       OVER (PARTITION BY customer_id ORDER BY total DESC) AS rnk
FROM orders_example
ORDER BY customer_id, rn;

-- 「每位客户最贵的一单」——只保留 rn = 1
WITH ranked AS (
  SELECT *,
         row_number() OVER (PARTITION BY customer_id ORDER BY total DESC) AS rn
  FROM orders_example
)
SELECT customer_id, id, total FROM ranked WHERE rn = 1;

-- lag / lead：看分区里的上一行 / 下一行
SELECT customer_id, id, total,
       lag(total)  OVER (PARTITION BY customer_id ORDER BY id) AS prev_total,
       lead(total) OVER (PARTITION BY customer_id ORDER BY id) AS next_total
FROM orders_example
ORDER BY customer_id, id;

-- 累计合计（sum 也是窗口函数）
SELECT customer_id, id, total,
       sum(total) OVER (PARTITION BY customer_id ORDER BY id) AS running_total
FROM orders_example
ORDER BY customer_id, id;

-- 复用窗口
SELECT id, total,
       sum(total) OVER w AS running,
       avg(total) OVER w AS running_avg
FROM orders_example
WINDOW w AS (PARTITION BY customer_id ORDER BY id)
ORDER BY customer_id, id;

-- 窗口帧子句：最近 3 行的移动平均
SELECT id, total,
       avg(total) OVER (
         PARTITION BY customer_id
         ORDER BY id
         ROWS BETWEEN 2 PRECEDING AND CURRENT ROW
       ) AS trailing_avg
FROM orders_example
ORDER BY customer_id, id;
```

窗口由三部分组成：

1. **`PARTITION BY`** —— 把行切成互不相干的组。类似 `GROUP BY`，但每组保留自己的行。
2. **`ORDER BY`** —— 在每个分区内部排序。决定 `row_number`、`lag`、累计合计等的结果。
3. **窗口帧子句**（可选）—— `ROWS BETWEEN ... AND ...` 或 `RANGE BETWEEN ...`。定义当前行周围哪些行属于窗口。默认值按函数族不同：排名函数忽略帧；累计聚合默认是「从分区开头到当前行（含）」。

有并列值时，`row_number`、`rank`、`dense_rank` 的差别才显出来。`row_number` 永远给 1、2、3、……，并列时先后随意。`rank` 给 1、2、2、4（并列后留空）。`dense_rank` 给 1、2、2、3（不空）。

「每组前 N 名」这个套路（`PARTITION BY group_col ORDER BY rank_col DESC` 再筛 `rn = 1`）是 `row_number` 的经典用法。它替掉了绕着弯写的自连接和子查询。

运行（需要 `orders_example`）：

```bash
$ psql -f source/window-functions.sql postgres
 customer_id | order_id | total | rn | rnk
-------------+----------+-------+----+-----
           1 |        1 | 50.00 |  1 |   1
           1 |        2 | 30.00 |  2 |   2
          99 |        3 | 10.00 |  1 |   1
(3 rows)
 ...
```

**常见坑：**
- `WHERE` 和 `HAVING` 里不能用窗口函数（它们是在这两个子句*之后*才算的）。把查询包进 CTE 或子查询，在外层过滤。
- `sum() OVER (ORDER BY ...)` 的默认帧是 `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` —— `ORDER BY` 值相同的行会被合进同一个合计。要严格逐行累加，得写 `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`。
- 给 `lag` / `lead` 忘了在 `OVER` 里写 `ORDER BY` 毫无意义 —— 这些函数需要顺序。PostgreSQL 会警告。
- 性能：窗口函数要对分区排序。若在 `(partition_col, order_col)` 上有匹配的索引，这一步排序可以省掉。

**小技巧：** 「与上一行相比的变化」就是 `total - lag(total) OVER (ORDER BY ...)`。「占总数的百分比」就是 `100.0 * total / sum(total) OVER ()`。两者都能用一个可读表达式替掉自连接或子查询。

**动手试试：** 加 `ntile(4)` 把每单分进四分位：`ntile(4) OVER (ORDER BY total)`。再在时间序列表上用 `lag(daily_total) OVER (ORDER BY day)` 算「今天与昨天之比」。再试 `first_value(total) OVER (PARTITION BY customer_id ORDER BY id)`，让每一行都带上该客户的首单金额。

源文件：[window-functions.sql](../source/window-functions.sql)

下一课：[字符串与数值函数](40-string-and-numeric-functions.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
