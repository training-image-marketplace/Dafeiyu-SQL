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
