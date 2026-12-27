# 执行计划

`EXPLAIN` 显示 PostgreSQL *打算*怎么执行一个查询 —— 用哪些索引、哪种连接策略、每一步预计出多少行。`EXPLAIN ANALYZE` 真的把查询跑一遍，把*实际*行数与耗时跟估算并排报出来。估算与实际之间的差距，说明规划器的统计信息好不好；要查慢查询，就得会读这些计划。

**本课要点：**
- 自下而上读执行计划
- 估算行数/时间与实际行数/时间的区别
- 最常见的节点类型：Seq Scan、Index Scan、Bitmap Heap Scan、Nested Loop、Hash Join、Merge Join、Sort、Aggregate
- `EXPLAIN ANALYZE`、`BUFFERS` 等选项
- 估算「离谱」时怎么修

```sql
-- 普通 EXPLAIN：只有估算
EXPLAIN SELECT * FROM orders_example WHERE customer_id = 1;

-- EXPLAIN ANALYZE：真跑一遍，显示真实耗时
EXPLAIN ANALYZE SELECT * FROM orders_example WHERE customer_id = 1;

-- 加上 BUFFERS：多少页来自缓存、多少来自磁盘
EXPLAIN (ANALYZE, BUFFERS)
  SELECT c.name, count(*) AS orders
  FROM customers_example c
  LEFT JOIN orders_example o ON o.customer_id = c.id
  GROUP BY c.name
  ORDER BY orders DESC;

-- 一个更复杂的计划，用来研究
EXPLAIN ANALYZE
  WITH spend AS (
    SELECT customer_id, sum(total) AS s FROM orders_example GROUP BY customer_id
  )
  SELECT c.name, s.s
  FROM customers_example c
  LEFT JOIN spend s ON s.customer_id = c.id
  ORDER BY s.s DESC NULLS LAST;
```

从*最内层、最深*的节点往上读。每一行是一步，子步骤喂给父步骤。每行的字段含义是：

- **cost=startup..total** —— 规划器的估算，单位是任意的。第一个数字表示第一行何时就绪，第二个表示最后一行何时就绪。
- **rows=N** —— 估算的行数。
- **width=N** —— 行的平均宽度（字节）。
- **actual time=startup..total ms**（配合 `ANALYZE`）—— 真实耗时，按*循环*计。
- **rows=N actual** —— 真实行数。
- **loops=N** —— 这个节点被执行了多少次（嵌套循环连接里，内层对每条外层行走一次）。

常见扫描类型：

- **Seq Scan**：读整张表。小表上没问题；大表上很糟，除非你真要每一行。
- **Index Scan**：走索引，再从表里取出匹配的行。匹配行很少时最好。
- **Index Only Scan**：索引里已经有查询要的所有列 —— 不用回表。
- **Bitmap Heap Scan / Bitmap Index Scan**：先给匹配的页建位图，再读这些页。匹配行很多时表现好。

连接策略：

- **Nested Loop**：对每条外层行去内层找匹配。外层小、内层有索引时很快。
- **Hash Join**：把较小一侧建成哈希，用较大一侧去探。中等规模的连接很快。
- **Merge Join**：两侧都按连接键有序，并行推进。两侧本来就有序（比如靠索引）时最好。

如果 `rows=N`（估算）与 `rows=M actual` 差了好几个数量级，说明规划器的统计信息过时或有误导。跑 `ANALYZE table` 刷一遍。

运行：

```bash
$ psql -f source/explain.sql postgres
                                  QUERY PLAN
-------------------------------------------------------------------------------
 Seq Scan on orders_example  (cost=0.00..1.04 rows=2 width=10)
   Filter: (customer_id = 1)
(2 rows)
 ...
```

**常见坑：**
- 从上往下读计划，而不是自下而上。叶子节点才是真正的数据源，上面全是变换。
- 把 `cost=` 当真。这些数字没有单位 —— 只在同一份计划内部相对比较才有意义。
- `EXPLAIN ANALYZE` 会真的执行查询，包括其中的 `INSERT`/`UPDATE`/`DELETE`。想预览写操作，就包进事务再 `ROLLBACK`：`BEGIN; EXPLAIN ANALYZE UPDATE ...; ROLLBACK;`。
- 小表会让优化失效。要在有代表性的数据上测；10 行上的 Seq Scan 说明不了任何问题。

**小技巧：** 把 `EXPLAIN ANALYZE` 的计划贴到 <https://explain.depesz.com/> 或 <https://explain.dalibo.com/>，能得到高亮最慢步骤的彩色可视化。查生产问题必备。

**动手试试：** 删掉一个索引，跑 `EXPLAIN ANALYZE` 记下计划；把索引建回来再跑一遍 —— 看计划变了。然后跑一个带连接的查询：`EXPLAIN ANALYZE SELECT ... FROM customers_example c JOIN orders_example o ON o.customer_id = c.id;`，认出它选了哪种连接策略。

源文件：[explain.sql](../source/explain.sql)

下一课：[BEGIN、COMMIT、ROLLBACK](46-begin-commit-rollback.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
