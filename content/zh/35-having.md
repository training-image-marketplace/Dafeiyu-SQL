# HAVING

`WHERE` 在分组*之前*筛单行；`HAVING` 在聚合算完之后筛*组*。想要「订单数超过三个的客户」，那是 `HAVING` —— 计数还没算出来，你没法拿 `count(*) > 3` 去判断。想要「2024 年下过单的客户」，那是 `WHERE` —— 年份是每行自己的属性。

**本课要点：**
- 用 `HAVING` 筛组
- `WHERE`（按行）与 `HAVING`（按组）的区别
- 在一条查询里同时用 `WHERE` 和 `HAVING`
- `HAVING` 里可以用聚合
- 为什么把谓词下推到 `WHERE` 通常更快

```sql
-- HAVING 配一个聚合条件
SELECT customer_id, count(*) AS order_count, sum(total) AS total_spent
FROM orders_example
GROUP BY customer_id
HAVING sum(total) > 30
ORDER BY customer_id;

-- HAVING 配多个条件
SELECT customer_id, count(*) AS order_count, sum(total) AS total_spent
FROM orders_example
GROUP BY customer_id
HAVING count(*) >= 1 AND sum(total) > 30;

-- WHERE 再 HAVING：先筛行，再分组，最后筛组
SELECT customer_id, count(*) AS order_count
FROM orders_example
WHERE total > 20                      -- 按行过滤
GROUP BY customer_id
HAVING count(*) >= 1;                 -- 按组过滤

-- HAVING 里不放聚合是合法的，但没意义 —— 和 WHERE 一样
SELECT customer_id
FROM orders_example
GROUP BY customer_id
HAVING customer_id > 50;              -- 完全可以改成 WHERE
```

记住执行顺序就记住了区别：`FROM → WHERE → GROUP BY → HAVING → SELECT → ORDER BY`。凡是能用 `WHERE` 表达的，都比用 `HAVING` 便宜，因为它减少了需要分组的行数。能下推到 `WHERE` 的过滤尽量下推。

`HAVING` 允许你直接写聚合谓词：`HAVING avg(amount) > 100`、`HAVING count(DISTINCT product_id) > 5`。这些写不进 `WHERE`，因为那时聚合还不存在。

最后那条查询技术上合法，但是个坏味道：在 `HAVING` 里筛非聚合列，效果和 `WHERE` 一样，只是发生在流水线更靠后的位置。把它挪到 `WHERE`，规划器才能用索引。

运行（需要 joins 那课建好的 `orders_example`）：

```bash
$ psql -f source/having.sql postgres
 customer_id | order_count | total_spent
-------------+-------------+-------------
           1 |           2 |       80.00
(1 row)
 ...
```

**常见坑：**
- 写成 `WHERE count(*) > 3` —— `WHERE` 里不允许聚合。用 `HAVING`。
- `amount` 是行级列，却写成 `HAVING amount > 100` —— 能跑，但应该写 `WHERE amount > 100`。规划器通常会替你改写，可读代码的人会困惑。
- 忘了 `HAVING` 跑在 `GROUP BY` 之后，所以它引用的列必须是分组列或包在聚合里。
- 该用 `count(*) FILTER (WHERE ...)` 的场景却用了 `HAVING`。`FILTER` 是按聚合计、写在 `SELECT` 里；`HAVING` 是按组判断、决定哪些组留下。

**小技巧：** 想要「按某个聚合排的前 N 组」时，把 `GROUP BY` + `ORDER BY agg DESC` + `LIMIT N` 组合起来就行，不需要 `HAVING`。`HAVING` 是给谓词用的（「至少 3」），不是给排名用的（「前 3」）。

**动手试试：** 改阈值：`HAVING sum(total) < 50`，看结果集怎么变。然后把过滤挪进 `WHERE`：`WHERE total > 20 GROUP BY customer_id;`，观察计数下降 —— 因为到达分组阶段的行变少了。

源文件：[having.sql](../source/having.sql)

下一课：[标量与 IN 子查询](36-scalar-and-in-subqueries.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
