# VACUUM 与 ANALYZE

PostgreSQL 用多版本并发控制（MVCC）：`UPDATE` 不覆盖原来的行，而是写一个新版本，把旧的标成*死行*。`DELETE` 也只是把行标死 —— 它们还留在磁盘上。`VACUUM` 把这些空间收回来，并防止事务 ID 回卷。`ANALYZE` 更新查询规划器的统计信息，让它做出正确判断。PostgreSQL 通过 *autovacuum* 自动跑这两件事，但搞清它们到底做什么 —— 以及什么时候该手动催一下 —— 是运维的基本功。

**本课要点：**
- 为什么 MVCC 会产生死行，`VACUUM` 对此做什么
- `VACUUM`、`VACUUM FULL`、`VACUUM ANALYZE` 的区别
- `ANALYZE` 到底算出了什么
- 看 `pg_stat_user_tables` 了解 autovacuum 的活动
- 事务 ID 回卷的红线，以及为什么不能无视它

```sql
-- 查看每张表的 autovacuum 统计
SELECT relname, n_live_tup, n_dead_tup,
       last_vacuum, last_autovacuum,
       last_analyze, last_autoanalyze
FROM pg_stat_user_tables
WHERE schemaname = 'public'
ORDER BY n_dead_tup DESC
LIMIT 5;

-- 手动对一张表做 vacuum 和 analyze
VACUUM (VERBOSE) fruits;
ANALYZE VERBOSE fruits;

-- 合在一起写：VACUUM ANALYZE（最常用的手动形式）
VACUUM ANALYZE fruits;

-- 看规划器存下来的列统计
SELECT attname, n_distinct, most_common_vals, most_common_freqs
FROM pg_stats
WHERE schemaname = 'public' AND tablename = 'fruits';

-- 膨胀估算（近似）：pg_stat_user_tables 给出活行与死行的计数
-- 需要精确数字时装 pgstattuple 扩展。

-- VACUUM FULL：重写整张表，彻底回收空间，但拿排他锁。
-- 少用。
-- VACUUM FULL fruits;
```

MVCC 是 PostgreSQL 能做到高并发的原因：写不挡读，读不挡写，因为每个事务看到的是一个一致的快照。代价就是死行。`VACUUM` 扫一遍表，把死行占的空间标成可复用，并更新可见性映射（visibility map，一张按页的位图，让 index-only scan 能跳过没有相关行的页）。

`VACUUM` 并*不*把磁盘空间还给操作系统 —— 它只是让这些空间能给同一张表的新行用。`VACUUM FULL` 在新文件里重写整张表，再释放旧文件 —— 空间是真回收了，但要拿 `ACCESS EXCLUSIVE` 锁，而且很慢。少用它；日常维护是 autovacuum 的活。

`ANALYZE` 采样表数据来更新 `pg_statistic`。规划器拿这些统计 —— 不同值的个数、最常见值、直方图 —— 估算行数、挑执行计划。统计过期，执行计划就会糟。

PostgreSQL 的 *autovacuum* 后台进程按每张表的阈值（`autovacuum_vacuum_scale_factor`、`autovacuum_analyze_scale_factor`）自动跑 `VACUUM` 和 `ANALYZE`。99% 的负载下 autovacuum 都跟得上；只有当某张表突然涌入海量写入（一次大批量、一次导入），或者阈值对它完全不合适（一张很小但很热的表）时，才轮到你出手。

运行：

```bash
$ psql -f source/vacuum-and-analyze.sql postgres
 relname | n_live_tup | n_dead_tup | last_vacuum | ...
---------+------------+------------+-------------+----
 ...
INFO:  vacuuming "public.fruits"
INFO:  ...
VACUUM
 ...
```

**常见坑：**
- 为了「省资源」关掉 autovacuum —— 几乎总是错的。死行越堆越多，查询越来越慢，最后补做一次的代价远高于 autovacuum 平稳运行的开销。
- 在繁忙的表上跑 `VACUUM FULL` —— 期间所有读写都被挡住。要做在线整理就用 `pg_repack`（扩展）。
- 批量导入之后忘了 `ANALYZE` —— 规划器对新行没有任何统计，在 autovacuum 追上之前可能挑出很糟的计划。大批导入后手动跑 `ANALYZE schema.table;`。
- 长事务会挡住 autovacuum 清理它们还看得见的行。psql 里一个忘了结束的 `BEGIN;` 就能让整个库 vacuum 不动 —— 盯着 `pg_stat_activity` 里的 `state = 'idle in transaction'`。

**小技巧：** `pg_stat_user_tables.n_dead_tup` 是判断「要不要 vacuum」的标准指标。热表上 `n_dead_tup / n_live_tup` 比例高，说明 autovacuum 跟不上了 —— 用 `ALTER TABLE t SET (autovacuum_vacuum_scale_factor = 0.02);` 调这张表的阈值。

**动手试试：** 对一张表跑一堆 `UPDATE`，然后看 `pg_stat_user_tables` 里的 `n_dead_tup`。跑一次 `VACUUM` 再看。然后在 `ANALYZE` 前后各跑一次 `EXPLAIN ANALYZE`，看估算有没有变。

源文件：[vacuum-and-analyze.sql](../source/vacuum-and-analyze.sql)

下一课：[pg_dump 与 pg_restore](54-pg-dump-and-restore.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
