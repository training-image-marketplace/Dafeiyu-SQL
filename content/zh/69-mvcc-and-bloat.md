# MVCC 与膨胀

`DELETE` 之后磁盘没变小、`UPDATE` 几千行表就翻倍 —— 都是 MVCC 的代价。多版本并发控制（MVCC）让读写互不阻塞：
`UPDATE` 不覆盖原行，而是写一个新版本、把旧版本标死。死版本占的空间要靠 `VACUUM` 复用，但**文件不会因此变小**，这就是膨胀（bloat）。
这一课把这件事量出来：`ctid`、`pgstattuple`、以及 `VACUUM` 与 `VACUUM FULL` 的差别。

**本课要点：**
- `UPDATE` 不覆盖原行：它写一个新版本，旧版本留在页里等着被回收
- `ctid` 是行的物理地址（页号, 行指针），改一行就会变
- 死元组占的空间 `VACUUM` 能**复用**，但不还给操作系统
- `pgstattuple` 精确数出死元组与空闲空间；`n_dead_tup` 只是估算
- `VACUUM FULL` 重写整表才真能缩文件，代价是 `ACCESS EXCLUSIVE` 锁
- 长事务挡住 vacuum，死元组越积越多 —— 膨胀最快的库往往是有长事务的库

```sql
-- 5000 行 × 约 200 字节：刚好塞满 152 个页
DROP TABLE IF EXISTS bloat_pages;

CREATE EXTENSION IF NOT EXISTS pgstattuple;

CREATE TABLE bloat_pages (
  id     integer PRIMARY KEY,
  status text NOT NULL,
  note   text NOT NULL
);

INSERT INTO bloat_pages
SELECT g,
       (ARRAY['new', 'paid', 'shipped', 'void'])[1 + ((g - 1) % 4)],
       repeat('x', 200)
FROM generate_series(1, 5000) AS g;

-- 基线：多少字节、多少个页
SELECT pg_size_pretty(pg_relation_size('bloat_pages')) AS heap,
       pg_relation_size('bloat_pages') / current_setting('block_size')::integer AS pages;

-- ctid 是行的物理地址（页号, 行指针）。UPDATE 不覆盖原行，而是写一个新版本
SELECT ctid, status FROM bloat_pages WHERE id = 1;

UPDATE bloat_pages SET status = 'paid' WHERE id = 1;
SELECT ctid, status FROM bloat_pages WHERE id = 1;

-- 再改一次：又一个旧版本留在原地
UPDATE bloat_pages SET status = 'shipped' WHERE id = 1;
SELECT ctid, status FROM bloat_pages WHERE id = 1;

-- 整表更新一次，每行从 200 字节长到 400 字节：5000 个旧版本全成死元组
UPDATE bloat_pages SET note = note || repeat('y', 200);

SELECT pg_size_pretty(pg_relation_size('bloat_pages')) AS heap_after_update,
       pg_relation_size('bloat_pages') / current_setting('block_size')::integer AS pages;

-- pgstattuple 直接把死元组数出来（不是估算）
SELECT tuple_count, dead_tuple_count,
       round(dead_tuple_percent::numeric, 1) AS dead_pct,
       round(free_percent::numeric, 1)       AS free_pct
FROM pgstattuple('bloat_pages');

-- VACUUM 把死元组占的空间标成「可复用」，但文件一个页都不还
VACUUM bloat_pages;

SELECT pg_size_pretty(pg_relation_size('bloat_pages')) AS heap_after_vacuum,
       pg_relation_size('bloat_pages') / current_setting('block_size')::integer AS pages;

SELECT tuple_count, dead_tuple_count,
       round(dead_tuple_percent::numeric, 1) AS dead_pct,
       round(free_percent::numeric, 1)       AS free_pct
FROM pgstattuple('bloat_pages');

-- 新行优先填进刚腾出来的空间：行数翻倍，表一页没长大
INSERT INTO bloat_pages
SELECT g,
       'new',
       repeat('x', 200)
FROM generate_series(5001, 10000) AS g;

SELECT count(*) AS rows,
       pg_size_pretty(pg_relation_size('bloat_pages')) AS heap_after_insert
FROM bloat_pages;

-- 删掉一半数据也一样：文件还是那么大
DELETE FROM bloat_pages WHERE id <= 5000;

SELECT count(*) AS rows,
       pg_size_pretty(pg_relation_size('bloat_pages')) AS heap_after_delete
FROM bloat_pages;

-- VACUUM FULL 重写整张表，这次才是真的把空间还给操作系统
VACUUM FULL bloat_pages;

SELECT count(*) AS rows,
       pg_size_pretty(pg_relation_size('bloat_pages')) AS heap_after_full,
       pg_relation_size('bloat_pages') / current_setting('block_size')::integer AS pages
FROM bloat_pages;

-- 重写之后 ctid 也被压实了：整张表从头排起
SELECT ctid, status FROM bloat_pages ORDER BY ctid LIMIT 3;
```

**先看一行。** 5000 行、每行约 200 字节，占 152 个页。1 号行的 `ctid` 是 `(0,1)` —— 第 0 页的第 1 个行指针。
改一次状态，`ctid` 变成 `(151,18)`：新版本追加在**表尾**（最后一个页），旧版本还赖在原处。再改一次，又加一个版本：

```bash
 ctid  | status
-------+--------
 (0,1) | new
 ...
   ctid   | status
----------+--------
 (151,18) | paid
 ...
   ctid   | status
----------+---------
 (151,19) | shipped
```

这就是 MVCC 换来的东西：读的人按自己的快照找到「该看见的那个版本」，写的人往表尾追加，两边都不用等对方。
代价是每个旧版本都要占地方，直到确认「没有任何快照还看得见它」。

**整表更新一次**（每行 200 → 400 字节），5000 个旧版本全变成死元组，表从 152 页涨到 430 页。
`pgstattuple` 是扫一遍堆文件数出来的精确值，不是采样：

```bash
 heap_after_update | pages
-------------------+-------
 3440 kB           |   430

 tuple_count | dead_tuple_count | dead_pct | free_pct
-------------+------------------+----------+----------
        5000 |             5000 |     33.9 |      2.0
```

三分之一是死数据。`VACUUM` 之后死元组清零，空闲空间涨到 36.6% —— **但文件还是 430 页，一个字节都没还**：

```bash
 heap_after_vacuum | pages
-------------------+-------
 3440 kB           |   430

 tuple_count | dead_tuple_count | dead_pct | free_pct
-------------+------------------+----------+----------
        5000 |                0 |      0.0 |     36.6
```

接下来两件事最能说明「膨胀」：再插 5000 行，表**一页没长**；再删掉 5000 行，文件也**一点没缩**：

```bash
 rows  | heap_after_insert
-------+-------------------
 10000 | 3440 kB

 rows | heap_after_delete
------+-------------------
 5000 | 3440 kB
```

空间只在表内部循环，除非重写整张表。`VACUUM FULL` 做的就是这件事：430 页 → 152 页，`ctid` 也从头压实了：

```bash
 rows | heap_after_full | pages
------+-----------------+-------
 5000 | 1216 kB         |   152

 ctid  | status
-------+--------
 (0,1) | new
 (0,2) | new
 (0,3) | new
```

所以「表变胖了」只有三种解法：等 autovacuum 把空间腾出来给新数据复用、`VACUUM FULL`（重写，锁表）、
或者换一张表（`pg_repack`，或者自己 `CREATE TABLE ... AS` 再改名）。

**常见坑：**
- 以为 `DELETE` 会释放磁盘。它只把行标死，空间留在文件里；表大小纹丝不动，直到被复用或重写。
- 以为 autovacuum 会缩表。它跑的也是普通 `VACUUM`，只做「标记可复用」；真要缩文件得上 `VACUUM FULL`，
  而它拿 `ACCESS EXCLUSIVE` 锁，在生产高峰等于停写，还得额外一份磁盘空间。
- 长事务（包括忘了结束的 `BEGIN`、`idle in transaction` 的连接、跑几小时的导出）让旧快照一直活着，
  vacuum 就清不掉那些死元组。膨胀最快的库，原因常常是一年前就存在的长事务。
- 拿 `pg_stat_user_tables.n_dead_tup` 当精确数字。它是统计进程采样的估算，而且会滞后一两秒；
  判定「要不要处理」够用，报数字要用 `pgstattuple`。
- 对大表一口气 `UPDATE` 全表：立刻制造一倍膨胀，外加等量的 WAL 和复制延迟。分批发（按主键区间切）比一次改完安全。

**小技巧：** 大表上 `pgstattuple` 要扫全表，很慢；用 `pgstattuple_approx()`，它只读 visibility map，
几秒就能给出死元组占比 —— 判断「该不该动手」用它，真要精确数字再上 `pgstattuple()`。

**动手试试：** ① 把值改回原样也是一次更新：`UPDATE bloat_pages SET status = status WHERE id = 2;`，
再查 `ctid` 看看变没变（PostgreSQL 不会替你跳过「值没改」的 UPDATE）。
② 开两个终端，A 里 `BEGIN; SELECT count(*) FROM bloat_pages;` 不提交，B 里 `VACUUM bloat_pages;`，
再用 `pgstattuple` 看死元组 —— 只要 A 的快照还活着，vacuum 就清不掉它们。

源文件：[mvcc-and-bloat.sql](../source/mvcc-and-bloat.sql)

下一课：[备份与恢复](70-backup-and-restore.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)
