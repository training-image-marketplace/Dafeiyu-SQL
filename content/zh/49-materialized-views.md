# 物化视图

*物化视图*（materialized view）是把结果存在磁盘上的视图。和普通视图不同，它不在每次读的时候重跑查询 —— 直接返回存下来的行。代价是陈旧：在你 `REFRESH` 之前，看到的都是上次刷新那一刻的结果。想缓存昂贵的聚合、搜索索引、预先算好的报表，PostgreSQL 里的标准做法就是物化视图。

**本课要点：**
- 创建与刷新物化视图
- `REFRESH MATERIALIZED VIEW` 与 `REFRESH MATERIALIZED VIEW CONCURRENTLY` 的区别
- 给物化视图建索引
- 判断物化视图有多陈旧
- 什么时候用物化视图、普通视图或缓存表

```sql
-- 物化视图：按客户聚合
DROP MATERIALIZED VIEW IF EXISTS customer_spend_mv;
CREATE MATERIALIZED VIEW customer_spend_mv AS
SELECT c.id              AS customer_id,
       c.name            AS customer_name,
       count(o.id)       AS order_count,
       COALESCE(sum(o.total), 0) AS total_spent,
       max(o.id)         AS last_order_id
FROM customers_example c
LEFT JOIN orders_example o ON o.customer_id = c.id
GROUP BY c.id, c.name;

-- 像表一样查它
SELECT * FROM customer_spend_mv ORDER BY total_spent DESC;

-- 给它建索引（物化视图是真表，支持索引）
CREATE UNIQUE INDEX customer_spend_mv_pk ON customer_spend_mv (customer_id);
CREATE INDEX customer_spend_mv_total_idx ON customer_spend_mv (total_spent);

-- 再加一条订单，然后刷新
INSERT INTO orders_example VALUES (200, 1, 25.00);

-- 普通 REFRESH 在刷新期间锁住物化视图，读不进来
REFRESH MATERIALIZED VIEW customer_spend_mv;

-- CONCURRENTLY 让读方继续。要求物化视图上有 UNIQUE 索引。
REFRESH MATERIALIZED VIEW CONCURRENTLY customer_spend_mv;

SELECT * FROM customer_spend_mv ORDER BY total_spent DESC;

-- 找出所有物化视图及其最后刷新时间（PostgreSQL 会记录关系的修改时间）
SELECT schemaname, matviewname, hasindexes, ispopulated
FROM pg_matviews
WHERE schemaname = 'public';

DROP MATERIALIZED VIEW IF EXISTS customer_spend_mv;
```

物化视图就是一张由 PostgreSQL 跟某条查询保持同步的表 —— 但只在你下令时才同步。`REFRESH MATERIALIZED VIEW name` 重跑底层 `SELECT` 并替换已存的行。默认情况下这次刷新会取 `ACCESS EXCLUSIVE` 锁 —— 刷新期间读不了。

`REFRESH MATERIALIZED VIEW CONCURRENTLY` 更新物化视图而不阻塞读方。代价是：物化视图上必须有 `UNIQUE` 索引（这样 PostgreSQL 才能增量算出差异），并且比普通刷新慢。需要始终保持可查询的物化视图，就选它。

物化视图在磁盘上就是真表 —— 可以在上面建索引、`ANALYZE`，甚至 `VACUUM`。所以它特别适合缓存开销大的查询结果，供其他查询反复读取。

运行（需要 `customers_example` 和 `orders_example`）：

```bash
$ psql -f source/materialized-views.sql postgres
DROP MATERIALIZED VIEW
CREATE MATERIALIZED VIEW
 customer_id | customer_name | order_count | total_spent | last_order_id
-------------+---------------+-------------+-------------+---------------
           1 | Alice         |           2 |       80.00 |             2
           2 | Bob           |           0 |        0.00 |
           3 | Carol         |           0 |        0.00 |
(3 rows)
CREATE INDEX
CREATE INDEX
INSERT 0 1
REFRESH MATERIALIZED VIEW
REFRESH MATERIALIZED VIEW
 ...
```

**常见坑：**
- 物化视图在刷新前一直是陈旧的。忘了刷新，报表就会悄悄滞后。挂个 cron 或调度器。
- `REFRESH ... CONCURRENTLY` 至少需要一个 `UNIQUE` 索引，没有就报错。把你当作物化视图「主键」的那个东西（通常是源表主键的某列）建成唯一索引。
- 外键不能引用物化视图，刷新时触发器也不会触发 —— 这是它和普通表的实打实差别。
- `REFRESH` 是从头重跑原始 `SELECT`。那条查询慢，刷新就慢。要做增量刷新，目前只能自己实现，或者用 `pg_ivm` 扩展。

**小技巧：** 物化视图适合做看板：每晚把「昨天的指标」预聚合一次，看板读起来就是瞬间返回。要是需要亚分钟级的新鲜度，写路径实时更新或者普通视图通常更合适。

**动手试试：** 往 `orders_example` 插几行。查物化视图 —— 还是旧的合计。执行 `REFRESH MATERIALIZED VIEW customer_spend_mv;` 再查。然后继续插数据，在另一个会话正在读的时候用 `CONCURRENTLY` 形式刷新。

源文件：[materialized-views.sql](../source/materialized-views.sql)

下一课：[函数与 PL/pgSQL](50-functions-and-plpgsql.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
