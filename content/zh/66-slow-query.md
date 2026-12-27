# 找慢查询

优化慢查询的第一步不是加索引，是**知道哪条 SQL 慢**。`pg_stat_statements` 按「归一化后的语句」
累计调用次数、总耗时、平均耗时、扫描行数 —— 这是按影响面排序的唯一可靠办法。

**本课要点：**
- 打开并启用 `pg_stat_statements`
- 按**总耗时**排与按**平均耗时**排，是两类不同的候选
- 为什么统计里看到的是 `$1` 而不是你写的字面量
- `pg_stat_statements_reset()` 的用法与风险
- 从「哪条慢」走到「为什么慢」的下一步

```sql
-- 慢查询定位：先打开 pg_stat_statements，再让它统计一会儿
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

SELECT pg_stat_statements_reset();

SELECT count(*) FROM orders_plan;
SELECT id, total FROM orders_plan WHERE total > 490;
SELECT c.region, sum(o.total) AS spent
FROM orders_plan o
JOIN customers_plan c ON c.id = o.customer_id
GROUP BY c.region;

-- 总耗时最高的 SQL
SELECT calls,
       round(total_exec_time::numeric, 1)  AS total_ms,
       round(mean_exec_time::numeric, 2)   AS mean_ms,
       rows,
       left(query, 60) AS query
FROM pg_stat_statements
WHERE query NOT LIKE '%pg_stat_statements%'
ORDER BY total_exec_time DESC
LIMIT 5;

-- 调用少但单次很慢的 SQL：这才是真正要优化的大头
SELECT calls,
       round(mean_exec_time::numeric, 2) AS mean_ms,
       round(total_exec_time::numeric, 1) AS total_ms,
       left(query, 60) AS query
FROM pg_stat_statements
WHERE calls < 100 AND query NOT LIKE '%pg_stat_statements%'
ORDER BY mean_exec_time DESC
LIMIT 5;
```

跑完三条查询，统计长这样：

```bash
 calls | total_ms | mean_ms | rows |                       query
-------+----------+---------+------+----------------------------------------------------
     1 |      4.0 |    4.04 |    4 | SELECT c.region, sum(o.total) AS spent            +
       |          |         |      | FROM orders_plan o                                +
       |          |         |      | JOIN customers_plan c ON c.id = o.customer_id ...  +
     1 |      1.2 |    1.18 |  360 | SELECT id, total FROM orders_plan WHERE total > $1
     1 |      1.1 |    1.11 |    1 | SELECT count(*) FROM orders_plan
(3 rows)
```

两个视角，结论完全不同：

- **按 `total_exec_time` 排**（总耗时）—— 找「最贵的那几条」。一条 5ms 的查询每分钟跑 10 万次，
  比一条 2 秒的查询每天跑 1 次更值得优化。
- **按 `mean_exec_time` 排**（平均耗时）—— 找「单次最慢的那几条」。它们通常是全表扫、缺索引、等锁。

真正该动手的是两者的**交集**：既慢又频。

注意 `query` 里是 `$1` 不是 `490`：`pg_stat_statements` 把字面量归一化成占位符，
于是「同一形状、不同参数」的语句合并成一行。这正是我们要的 —— 不然每换个参数就是一条新记录，
统计就没法看了。

**常见坑：**
- 没在 `postgresql.conf` 的 `shared_preload_libraries` 里预加载，`CREATE EXTENSION` 会直接报错，
  而且这个配置**必须重启**才生效（本镜像已经预置好）。
- 抄老博客用 `total_time`：PostgreSQL 13 起改名为 `total_exec_time`，旧列名的语句会报「列不存在」。
- 在生产上随手 `pg_stat_statements_reset()`，把团队排了一周的基线清空。这属于变更，要走流程。
- 只盯着业务表。慢查询经常出在 `pg_catalog` 的统计查询、或者连接池空闲事务上。

**小技巧：** PG 14 起默认打开了 `track_utility`，`CREATE INDEX`、`VACUUM` 这类工具语句也会进统计。
排查「凌晨三点的 DDL 把表锁住了」时，这条很有用。

**动手试试：** `pg_stat_statements_reset()` 之后重跑同样三条查询，把第二条换成 `total > 100`，
看看统计里是出现两行还是一行 —— 亲手验证「归一化」到底归并了什么。

源文件：[slow-query.sql](../source/slow-query.sql)

下一课：[隔离级别](67-isolation-levels.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)
