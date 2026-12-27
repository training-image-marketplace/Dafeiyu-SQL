# DISTINCT ON 与 FILTER

「每个项目最近一次构建跑成什么样」这种查询，用 `GROUP BY` 写总有点别扭：聚合能算出
`max(finished_on)`，却拿不到那一行的 `status`。另一类「按状态分开计数」的老写法是一堆
`CASE WHEN`，读起来像在解密。

这一课讲两个工具：PostgreSQL 的 `DISTINCT ON`（每组挑一行，并带走这一行的所有列），
和标准 SQL 的聚合 `FILTER`（一个 `GROUP BY` 里同时算多套条件）。两个都很短，但各有各的规矩。

**本课要点：**
- `DISTINCT ON (x)` 每组只留一行，留哪一行由 `ORDER BY` 决定
- `ORDER BY` 最左边的表达式必须和 `DISTINCT ON` 里的对齐
- `DISTINCT ON` 与 `DISTINCT`（整行去重）是两件事
- `count(*) FILTER (WHERE ...)` 在一个分组里同时算多套条件
- `FILTER` 能进 `HAVING`，也能挂在窗口聚合上
- 计划里 `DISTINCT ON` 就是一轮 `Sort` + `Unique`

```sql
-- 每次构建跑完记一行：想知道每个项目「最后一次」的结果，以及按状态分开统计
DROP TABLE IF EXISTS build_runs;

CREATE TABLE build_runs (
  id          integer PRIMARY KEY,
  project     text    NOT NULL,
  status      text    NOT NULL,
  duration_ms integer NOT NULL,
  finished_on date    NOT NULL
);

-- 4 个项目，每天各跑几十次，共 60 天；失败率按项目递增，失败的构建更慢
INSERT INTO build_runs
SELECT g,
       'proj-' || (g % 4),
       s.status,
       1000 + (g * 37) % 9000 + CASE WHEN s.status = 'failed' THEN 4000 ELSE 0 END,
       DATE '2026-01-01' + ((g - 1) / 300)
FROM generate_series(1, 18000) AS g
CROSS JOIN LATERAL (
  SELECT CASE
           WHEN (g * 37) % 100 < (ARRAY[6, 12, 20, 35])[1 + (g % 4)] THEN 'failed'
           WHEN (g * 53) % 100 < 10 THEN 'cancelled'
           ELSE 'success'
         END AS status
) AS s;

ANALYZE build_runs;

-- DISTINCT ON：每个项目只留「最后一次」那一行，其它列跟着这一行走
SELECT DISTINCT ON (project) project, id, status, duration_ms, finished_on
FROM build_runs
ORDER BY project, finished_on DESC, id DESC;

-- GROUP BY 只能给你聚合值，拿不到「最后一次的状态」
SELECT project, max(finished_on) AS last_day, count(*) AS runs
FROM build_runs
GROUP BY project
ORDER BY project;

-- DISTINCT 去掉整行重复，DISTINCT ON 每组留一行：两件事
SELECT DISTINCT status FROM build_runs ORDER BY status;

SELECT DISTINCT ON (status) status, id, project, finished_on
FROM build_runs
ORDER BY status, finished_on DESC, id DESC;

-- FILTER：同一个 GROUP BY 里按条件分支统计
SELECT project,
       count(*)                                                 AS runs,
       count(*) FILTER (WHERE status = 'success')               AS ok,
       count(*) FILTER (WHERE status = 'failed')                AS failed,
       count(*) FILTER (WHERE status <> 'success')              AS broken,
       round(avg(duration_ms) FILTER (WHERE status = 'success')) AS avg_ok_ms,
       round(avg(duration_ms) FILTER (WHERE status = 'failed'))  AS avg_fail_ms
FROM build_runs
GROUP BY project
ORDER BY project;

-- 等价写法：CASE WHEN 漏了 ELSE 就是 NULL，count 恰好不数它
SELECT project,
       count(CASE WHEN status = 'failed' THEN 1 END) AS failed_case,
       count(*) FILTER (WHERE status = 'failed')     AS failed_filter
FROM build_runs
GROUP BY project
ORDER BY project;

-- FILTER 能进 HAVING：只留下失败率超过 20% 的项目
SELECT project,
       count(*) FILTER (WHERE status <> 'success')                               AS bad,
       count(*)                                                                  AS runs,
       round(100.0 * count(*) FILTER (WHERE status <> 'success') / count(*), 1) AS bad_pct
FROM build_runs
GROUP BY project
HAVING count(*) FILTER (WHERE status <> 'success') > 0.2 * count(*)
ORDER BY bad_pct DESC;

-- 两个写法叠起来：窗口里的 FILTER 先算好项目级指标，DISTINCT ON 再挑每个项目最后一行
SELECT DISTINCT ON (project) project, status, finished_on,
       count(*) FILTER (WHERE status = 'failed') OVER (PARTITION BY project) AS failed_total,
       round(100.0 * count(*) FILTER (WHERE status = 'failed') OVER (PARTITION BY project)
             / count(*) OVER (PARTITION BY project), 1)                        AS failed_pct
FROM build_runs
ORDER BY project, finished_on DESC, id DESC;

-- DISTINCT ON 在计划里就是一轮 Sort + Unique
EXPLAIN (ANALYZE)
SELECT DISTINCT ON (project) project, id, status, finished_on
FROM build_runs
ORDER BY project, finished_on DESC, id DESC;
```

第一条查询是 `DISTINCT ON` 的标准用法：

```bash
 project |  id   | status  | duration_ms | finished_on
---------+-------+---------+-------------+-------------
 proj-0  | 18000 | failed  |        5000 | 2026-03-01
 proj-1  | 17997 | success |        9889 | 2026-03-01
 proj-2  | 17998 | success |        9926 | 2026-03-01
 proj-3  | 17999 | success |        9963 | 2026-03-01
```

`ORDER BY` 先按 `project` 排好，`DISTINCT ON (project)` 就在同项目的行里取排在最前面那一行；
`finished_on DESC` 让它取最近的，`id DESC` 是兜底的 tiebreaker —— 最后一天每个项目有 75 次构建，
没有它「哪一行算最后一行」根本说不清（见常见坑）。`status`、`duration_ms` 这些非聚合列是
**跟着被选中的那一行一起出来**的，这正是 `GROUP BY` 给不了的东西：

```bash
 project |  last_day  | runs
---------+------------+------
 proj-0  | 2026-03-01 | 4500
 proj-1  | 2026-03-01 | 4500
...
```

`max(finished_on)` 只告诉你「哪天」，不会告诉你「那天跑成什么样」。想补上就得再关联一次，
而 `DISTINCT ON` 一次解决。名字很像的 `DISTINCT` 做的是另一件事 —— 把整行当整体去重；`DISTINCT ON (status)`
是「每个状态留一行」，被留下的那一行的 `id`、`project` 也一起出来了：

```bash
  status
-----------
 cancelled
 failed
 success

  status   |  id   | project | finished_on
-----------+-------+---------+-------------
 cancelled | 17985 | proj-1  | 2026-03-01
 failed    | 18000 | proj-0  | 2026-03-01
 success   | 17999 | proj-3  | 2026-03-01
```

换成 `FILTER`：一行里六个数字，其中五个是带条件的统计。

```bash
 project | runs |  ok  | failed | broken | avg_ok_ms | avg_fail_ms
---------+------+------+--------+--------+-----------+-------------
 proj-0  | 4500 | 3780 |    360 |    720 |      5505 |        9452
 proj-1  | 4500 | 3420 |    540 |   1080 |      5507 |        9455
 proj-2  | 4500 | 3240 |    900 |   1260 |      5509 |        9460
 proj-3  | 4500 | 2880 |   1440 |   1620 |      5516 |        9467
```

`avg(duration_ms) FILTER (WHERE status = 'success')` 只把成功的构建喂给 `avg()`，失败的走另一个分支。
两列平均差 4 秒 —— 造数据时给失败的构建加了 4 秒，`FILTER` 让这个差别直接摆在同行里。
它和 `CASE WHEN` 是等价的（`count` 那两列对得上），但换成别的聚合就容易翻车：
`sum(CASE WHEN status = 'success' THEN duration_ms END)` 在没有成功构建时返回 `NULL` 而不是 0，
后面一除就全成了 `NULL`。`FILTER` 只是写法干净，NULL 的规矩没变，该 `coalesce` 还得包。

`FILTER` 属于聚合的一部分，所以能直接写进 `HAVING`；它也能挂在窗口聚合上，于是「最新一次构建」
和「项目整体失败率」可以出现在同一行：

```bash
 project | status  | finished_on | failed_total | failed_pct
---------+---------+-------------+--------------+------------
 proj-0  | failed  | 2026-03-01  |          360 |        8.0
 proj-1  | success | 2026-03-01  |          540 |       12.0
 proj-2  | success | 2026-03-01  |          900 |       20.0
 proj-3  | success | 2026-03-01  |         1440 |       32.0
```

窗口函数在 `DISTINCT ON` **之前**算完：`OVER (PARTITION BY project)` 看到的是整个项目，
`DISTINCT ON` 之后才裁到一行。这个顺序和 SQL 的执行顺序一致，别把它当成「先挑行再算聚合」。

计划里 `DISTINCT ON` 一点魔法都没有：

```bash
 Unique  (cost=1585.21..1675.21 rows=4 width=22) (actual time=14.934..15.717 rows=4 loops=1)
   ->  Sort  (cost=1585.21..1630.21 rows=18000 width=22) (actual time=14.934..15.294 rows=18000 loops=1)
         Sort Key: project, finished_on DESC, id DESC
         Sort Method: quicksort  Memory: 1483kB
         ->  Seq Scan on build_runs  (cost=0.00..313.00 rows=18000 width=22) (actual time=0.003..0.985 rows=18000 loops=1)
 Execution Time: 15.758 ms
```

先按 `ORDER BY` 把 18000 行整个排一遍，再在 `Unique` 里丢掉每组的重复行。代价全在排序上，
所以 `(project, finished_on DESC, id DESC)` 这样的索引能省掉 `Sort` —— 表大到几百万行时才看得出来。

**常见坑：**
- `ORDER BY` 最左列必须是 `DISTINCT ON` 的表达式。写成 `ORDER BY id DESC` 会直接报
  `ERROR: SELECT DISTINCT ON expressions must match initial ORDER BY expressions`。
- 少了唯一 tiebreaker。同一天有多条时「哪行是最后一行」没有定义，今天跑出来是 A，明天可能换成 B。
  补一个 `, id DESC` 就稳了。
- 把 `DISTINCT ON` 当 `DISTINCT` 用：`SELECT DISTINCT ON (status) *` 不是「按状态去重」，
  而是每个状态只留一行，其它行被丢掉。
- `FILTER` 只能挂在聚合函数后面。写成 `round(x) FILTER (...)` 会报
  `ERROR: FILTER specified, but round is not an aggregate function`，写在 `WHERE` 里更是直接语法错。
- 大表上 `DISTINCT ON` 要整表排序。数据量上来以后先在计划里确认那个 `Sort`，再考虑加索引或换写法。

**小技巧：** 要「每组前 N 行」`DISTINCT ON` 做不到（它只给一行），得用
`row_number() OVER (PARTITION BY ... ORDER BY ...) <= N`；反过来只要第一行且要整行数据，
`DISTINCT ON` 比套一层 `row_number()` 子查询短得多，也更容易走索引。

**动手试试：** 把第一条查询 `ORDER BY` 末尾的 `, id DESC` 删掉，多跑几次，看 proj-0 那行的 `id`
会不会变（最后一天有 75 条候选）；再把 `sum(duration_ms) FILTER (WHERE status = 'nope')` 加进统计，
确认它返回的是 `NULL` 而不是 0。

源文件：[distinct-on-and-filter.sql](../source/distinct-on-and-filter.sql)

下一课：[窗口帧](62-window-frames.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)
