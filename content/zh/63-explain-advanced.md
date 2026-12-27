# 执行计划进阶

第 45 课教了你怎么读一个计划；这一课讲怎么**用**计划定位问题：估算和实际差多少、Join 方式是怎么被选出来的、
`BUFFERS` 里的数字说明命中缓存还是读磁盘。

**本课要点：**
- `rows=`（估算）和 `actual rows=`（实际）差一个数量级意味着什么
- 统计信息靠 `ANALYZE` 维护，缺了规划器必然选错路
- 三种 Join 方式分别在什么情况下被选中
- `BUFFERS` 里 `shared hit` 与 `read`的区别
- `loops=` 在内嵌循环里代表什么

```sql
-- 造两张有真实倾斜的表：订单集中砸在少数客户身上
DROP TABLE IF EXISTS orders_plan;
DROP TABLE IF EXISTS customers_plan;

CREATE TABLE customers_plan (
  id     integer PRIMARY KEY,
  region text NOT NULL,
  tier   text NOT NULL
);

INSERT INTO customers_plan
SELECT g,
       (ARRAY['north', 'south', 'east', 'west'])[1 + (g % 4)],
       (ARRAY['free', 'pro', 'enterprise'])[1 + (g % 3)]
FROM generate_series(1, 5000) AS g;

CREATE TABLE orders_plan (
  id          integer PRIMARY KEY,
  customer_id integer NOT NULL,
  total       numeric(10, 2) NOT NULL,
  created_at  date NOT NULL
);

-- 10% 的订单砸在前 5 个客户身上，其余均匀分布
INSERT INTO orders_plan
SELECT g,
       CASE WHEN g % 10 = 0 THEN 1 + (g % 5) ELSE 1 + (g % 5000) END,
       (g % 500)::numeric(10, 2),
       DATE '2026-01-01' + (g % 365)
FROM generate_series(1, 20000) AS g;

ANALYZE customers_plan;
ANALYZE orders_plan;

-- 估算行数（rows=）与实际行数（actual rows=）
EXPLAIN (ANALYZE, BUFFERS)
SELECT c.region, count(*) AS orders
FROM orders_plan o
JOIN customers_plan c ON c.id = o.customer_id
GROUP BY c.region;

-- 统计信息过期时规划器会选错路：先看没有统计信息的代价估算
CREATE TABLE orders_stale AS SELECT * FROM orders_plan;
EXPLAIN SELECT count(*) FROM orders_stale WHERE customer_id = 3;

-- 关掉哈希联接，看规划器改用哪种 Join
SET enable_hashjoin = off;
EXPLAIN (ANALYZE)
SELECT c.region, count(*)
FROM orders_plan o
JOIN customers_plan c ON c.id = o.customer_id
GROUP BY c.region;
RESET enable_hashjoin;

-- BUFFERS：shared hit 是命中缓存，read 是读磁盘
EXPLAIN (ANALYZE, BUFFERS) SELECT count(*) FROM orders_plan WHERE total > 490;

DROP TABLE IF EXISTS orders_stale;
```

第一段计划（默认）走的是 **Hash Join**：

```bash
 HashAggregate  (cost=622.04..622.08 rows=4 width=13) (actual time=4.731..4.732 rows=4 loops=1)
   Group Key: c.region
   Buffers: shared hit=157
   ->  Hash Join  (cost=141.50..522.04 rows=20000 width=5) (actual time=0.544..3.113 rows=20000 loops=1)
         Hash Cond: (o.customer_id = c.id)
         ->  Seq Scan on orders_plan o  (cost=0.00..328.00 rows=20000 width=4) (actual time=0.004..0.829 rows=20000 loops=1)
         ->  Hash  (cost=79.00..79.00 rows=5000 width=9) (actual time=0.531..0.531 rows=5000 loops=1)
               Buckets: 8192  Batches: 1  Memory Usage: 279kB
 Planning Time: 0.228 ms
 Execution Time: 4.765 ms
```

这张表小、统计信息刚刷新过，所以 `rows=20000` 和 `actual rows=20000` 完全对得上 —— 这是**健康**的样子。
`Buffers: shared hit=157` 表示这 157 个页面全部来自缓存，一个字节都没读磁盘。

再看 `orders_stale`：它是 `CREATE TABLE AS` 复制出来的，**没有跑过 `ANALYZE`**：

```bash
 Aggregate  (cost=360.23..360.24 rows=1 width=8)
   ->  Seq Scan on orders_stale  (cost=0.00..360.00 rows=93 width=0)
         Filter: (customer_id = 3)
```

估算说「大约 93 行」，实际是 20000 行里的 2000 行 —— 差了一个数量级以上。
表再大一点，规划器就会据此选错 Join 方式、错配内存，慢查询就是这么来的。**先 `ANALYZE` 再谈优化。**

关掉哈希联接后，规划器退到 **Nested Loop + Memoize**：

```bash
   ->  Nested Loop  (cost=0.29..2218.96 rows=20000 width=5) (actual time=0.021..5.810 rows=20000 loops=1)
         ->  Seq Scan on orders_plan o  (cost=0.00..328.00 rows=20000 width=4)
         ->  Memoize  (cost=0.29..0.32 rows=1 width=9) (actual time=0.000..0.000 rows=1 loops=20000)
               Cache Key: o.customer_id
```

`loops=20000` 表示这个内层节点被重复执行了两万次（外层每一行一次）。
`Memoize` 把重复的 `customer_id` 查表结果缓存下来，所以虽然循环两万次，实际只查了很少几次。
代价从 `622` 涨到 `2318` —— 但这个数字是**相对单位**，不要当成毫秒。

**常见坑：**
- 把 `cost=` 当毫秒读。它是无量纲的相对代价，只能在同一份计划里横向比较。
- 只看 `Execution Time` 不看 `Planning Time`。复杂查询（多表、大量分区）的**规划**可能比执行还久。
- 在几百行的开发库上调优。数据量差三个数量级，计划完全是另一个样子。
- 忘了 `EXPLAIN ANALYZE` 会**真的执行**语句 —— 对 `UPDATE`/`DELETE` 先用 `BEGIN` 包住，看完 `ROLLBACK`。

**小技巧：** `EXPLAIN (FORMAT JSON)` 的输出可以被程序解析。自动判分时就是这么做的：
把计划转成 JSON，断言里面出现了 `Index Scan` 或某个分区被裁掉 —— 比人眼可靠得多。

**动手试试：** 把 `generate_series(1, 20000)` 改成 `200` 再跑一遍，看看 Join 方式变没变；
再把 `SET enable_nestloop = off` 打开，逼规划器走第三种方式 Merge Join，对比三份计划的代价。

源文件：[explain-advanced.sql](../source/explain-advanced.sql)

下一课：[索引策略](64-index-strategy.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)
