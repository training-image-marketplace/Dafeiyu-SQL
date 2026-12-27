# 分区表

单表一亿行时，索引也会变慢、`VACUUM` 会跑不动、删除历史数据要等半天。
**分区**（partitioning）把一张逻辑表切成若干物理子表：查询只扫该扫的分区，
删历史数据变成 `DROP` 一个子表。它不是为了「变快」，是为了**可控**。

**本课要点：**
- `PARTITION BY RANGE` 的声明方式与分区键的选择
- 分区裁剪（partition pruning）：什么时候生效，什么时候失效
- 默认分区（DEFAULT）的作用与代价
- 用 `tableoid` 查看一行落在哪个分区
- 为什么主键必须包含分区键

```sql
-- 按月分区的事件表：查询只会碰其中一个月，老数据整段删
DROP TABLE IF EXISTS events_part;

CREATE TABLE events_part (
  id          bigint GENERATED ALWAYS AS IDENTITY,
  happened_at date NOT NULL,
  kind        text NOT NULL,
  payload     jsonb,
  PRIMARY KEY (id, happened_at)
) PARTITION BY RANGE (happened_at);

CREATE TABLE events_part_2026_01 PARTITION OF events_part
  FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');
CREATE TABLE events_part_2026_02 PARTITION OF events_part
  FOR VALUES FROM ('2026-02-01') TO ('2026-03-01');
CREATE TABLE events_part_2026_03 PARTITION OF events_part
  FOR VALUES FROM ('2026-03-01') TO ('2026-04-01');
-- 兜底分区：落不进上面任何一区的数据都进这里
CREATE TABLE events_part_default PARTITION OF events_part DEFAULT;

INSERT INTO events_part (happened_at, kind)
SELECT DATE '2026-01-01' + (g % 90),
       (ARRAY['login', 'purchase', 'logout'])[1 + (g % 3)]
FROM generate_series(1, 3000) AS g;

ANALYZE events_part;

-- 分区裁剪：只扫 2 月那一个分区
EXPLAIN (ANALYZE)
SELECT count(*) FROM events_part
WHERE happened_at >= '2026-02-01' AND happened_at < '2026-03-01';

-- 同样查 2 月，但把分区键包在函数里 —— 裁剪失效，扫全部
EXPLAIN (ANALYZE)
SELECT count(*) FROM events_part
WHERE date_trunc('month', happened_at) = '2026-02-01';

-- 不带分区键：Append 所有分区
EXPLAIN SELECT count(*) FROM events_part;

-- 每个分区各有多少行
SELECT tableoid::regclass AS partition, count(*)
FROM events_part
GROUP BY tableoid
ORDER BY partition;
```

分区键老老实实出现在过滤条件里时，计划里就只剩一个分区：

```bash
 Aggregate  (cost=22.17..22.18 rows=1 width=8) (actual time=0.088..0.088 rows=1 loops=1)
   ->  Seq Scan on events_part_2026_02 events_part  (cost=0.00..19.86 rows=924 width=0)
                                                      (actual time=0.006..0.062 rows=924 loops=1)
```

把分区键包进函数，裁剪立刻失效 —— `Append` 下面四个分区一个不落：

```bash
 Aggregate  (cost=72.62..72.63 rows=1 width=8) (actual time=0.556..0.557 rows=1 loops=1)
   ->  Append  (cost=0.00..72.58 rows=16 width=0) (actual time=0.188..0.521 rows=924 loops=1)
         ->  Seq Scan on events_part_2026_01 events_part_1  (actual time=0.183..0.183 rows=0 loops=1)
         ->  Seq Scan on events_part_2026_02 events_part_2  (actual time=0.004..0.163 rows=924 loops=1)
         ->  Seq Scan on events_part_2026_03 events_part_3  (actual time=0.131..0.131 rows=0 loops=1)
         ->  Seq Scan on events_part_default events_part_4  (actual time=0.006..0.006 rows=0 loops=1)
```

这一份计划里还有两个值得看的地方：

1. **估算完全错了**：`rows=16`，实际 `924`。规划器不知道 `date_trunc(...)` 和分区边界的关系，
   只能按日期范围瞎猜。这就是第 63 课说的「估算失真」。
2. **`events_part_default` 仍然被扫了**。默认分区会让裁剪更保守，分区一多就是隐患。

**常见坑：**
- **主键必须包含分区键**。`PRIMARY KEY (id)` 在按 `happened_at` 分区的表上是非法的 ——
  唯一性只能在单个分区内部保证。
- 分区键上套函数、做类型转换（`happened_at::timestamp`）都会让裁剪失效。
- 分区太多（几千个）反而拖慢规划：每次查询都要对分区目录重新匹配一遍。
- 忘了建默认分区，插入边界外的数据会直接报错 —— 生产上这就是事故。
- 分区表的 `VACUUM`/`ANALYZE` 是按分区逐个跑的，别指望一条命令搞定。

**小技巧：** 删历史数据用 `DROP TABLE events_part_2025_01` 或 `DETACH PARTITION`，秒级完成；
`DELETE FROM ... WHERE happened_at < '2026-01-01'` 在大表上要跑几分钟，还要等 `VACUUM` 回收空间。

**动手试试：** 插一条 `happened_at = '2025-12-31'` 的记录，用
`SELECT tableoid::regclass, * FROM events_part WHERE happened_at = '2025-12-31'` 看它落进哪个分区；
再想想为什么分区表允许分区键为 NULL 的行落进默认分区。

源文件：[partitioning.sql](../source/partitioning.sql)

下一课：[找慢查询](66-slow-query.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)
