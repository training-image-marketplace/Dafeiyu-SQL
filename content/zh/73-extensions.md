# 扩展生态

PostgreSQL 的核心其实很小：类型、索引、SQL 引擎。大量能力是以**扩展**（extension）的形式外挂的 ——
模糊搜索、大小写无关类型、键值对、跨库查询、语句统计。它们不是插件市场的第三方货，装进库之后
和内置功能没区别：有类型、有运算符、有索引支持、进 `pg_dump`。

这一课讲扩展的机制（装在哪、怎么升级、删掉会怎样），并用 `pg_trgm` 演示「装一个扩展就多一种索引」，
用 `citext` 演示「装一个扩展就多一种类型」。

**本课要点：**
- `pg_available_extensions` 是「这台机器上有什么」，`pg_extension` 是「这个库里装了什么」
- 扩展是**库级**的，装进库就是普通 DDL，能回滚、能 `DROP`
- `pg_trgm` 把字符串的 trigram 写进 GIN，于是 `LIKE '%x%'` 也能走索引
- 相似度阈值是会话级 GUC：`%` 默认 0.3、`<%` 默认 0.6
- `DROP EXTENSION ... CASCADE` 会连带删掉依赖它的列
- 升级走 `ALTER EXTENSION ... UPDATE`，扩展的版本由扩展自己管

```sql
-- 装三个扩展，各解决一类问题：模糊搜索、大小写无关、键值对
DROP TABLE IF EXISTS product_names_73;
DROP TABLE IF EXISTS product_attrs_73;
DROP EXTENSION IF EXISTS citext;
DROP EXTENSION IF EXISTS pg_trgm;
DROP EXTENSION IF EXISTS hstore;

-- 「可用」和「已装」是两件事
SELECT name, default_version, installed_version
FROM pg_available_extensions
WHERE name IN ('pg_trgm', 'citext', 'hstore')
ORDER BY name;

CREATE EXTENSION pg_trgm;
CREATE EXTENSION citext;

-- 装完就在库里留下版本、可搬迁性和安装位置
SELECT extname, extversion, extrelocatable, extnamespace::regnamespace AS installed_in
FROM pg_extension
ORDER BY extname;

CREATE TABLE product_names_73 (
  id      integer PRIMARY KEY,
  name    text NOT NULL,
  contact citext NOT NULL
);

-- 两万件商品：名字是「工具名 + 型号」，邮箱大小写混写
INSERT INTO product_names_73 (id, name, contact)
SELECT g,
       (ARRAY['hammer', 'wrench', 'drill', 'saw', 'level', 'clamp', 'plier', 'tape'])[1 + (g % 8)]
         || ' model ' || (g % 400),
       'User' || (g % 500) || '@Example.COM'
FROM generate_series(1, 20000) AS g;

ANALYZE product_names_73;

-- text 的等值区分大小写，citext 不区分
SELECT 'Alice@Example.com'::citext = 'alice@example.com'::citext AS citext_eq,
       'Alice@Example.com'::text   = 'alice@example.com'::text   AS text_eq;

-- 所以按邮箱查用户不用 lower()：命中 User7@Example.COM 那 40 行
SELECT count(*) AS by_citext FROM product_names_73 WHERE contact = 'USER7@EXAMPLE.COM';

-- 强转回 text 就又区分大小写了
SELECT count(*) AS by_text FROM product_names_73 WHERE contact::text = 'USER7@EXAMPLE.COM';

-- LIKE '%关键词%' 本来只能全表扫
EXPLAIN (ANALYZE) SELECT count(*) FROM product_names_73 WHERE name LIKE '%wrench%';

-- trigram（三元组）GIN 索引：把子串匹配也变成索引查找
CREATE INDEX idx_products_name_trgm ON product_names_73 USING gin (name gin_trgm_ops);
EXPLAIN (ANALYZE) SELECT count(*) FROM product_names_73 WHERE name LIKE '%wrench%';

-- ILIKE 认同一只索引
EXPLAIN (ANALYZE) SELECT count(*) FROM product_names_73 WHERE name ILIKE '%WRENCH%';

-- % 是相似度运算符，similarity() 给出具体分数
SELECT similarity('wrench', 'wrnch') AS sim,
       'wrnch' % 'wrench'            AS above_threshold;

-- 拼错也能搜：word_similarity 只要求串里某一处像，阈值是会话级的 GUC
SET pg_trgm.word_similarity_threshold = 0.4;
SELECT DISTINCT name, round(word_similarity('wrnch', name)::numeric, 2) AS sim
FROM product_names_73
WHERE 'wrnch' <% name
ORDER BY sim DESC, name
LIMIT 5;

-- 另一类扩展是「加类型」：hstore 就是键值对
CREATE EXTENSION hstore;
CREATE TABLE product_attrs_73 (id integer PRIMARY KEY, attrs hstore);
INSERT INTO product_attrs_73 VALUES
  (1, 'brand=>acme, color=>red'),
  (2, 'brand=>globex, color=>blue');
SELECT id, attrs -> 'brand' AS brand, attrs -> 'color' AS color
FROM product_attrs_73
ORDER BY id;

-- CASCADE 会连带删掉用到它的列：这里 attrs 列会跟着消失
DROP EXTENSION hstore CASCADE;

-- 升级也是扩展自己的事
ALTER EXTENSION pg_trgm UPDATE;

-- 清理表；扩展留在这个库里，下次跑本课会先 DROP 再装
DROP TABLE product_names_73;
DROP TABLE product_attrs_73;
```

第一段查询说明了「可用」和「已装」是两件不同的事：三个扩展在这台机器上都能装，但一个都还没装。

```bash
  name   | default_version | installed_version
---------+-----------------+-------------------
 citext  | 1.6             |
 hstore  | 1.8             |
 pg_trgm | 1.6             |
(3 rows)
```

装完再看 `pg_extension`：除了刚装的 `citext`、`pg_trgm`，还能看到镜像预装的 `dblink` 和
第 66 课用过的 `pg_stat_statements`，以及永远在场的 `plpgsql`（它是唯一不可搬迁的，固定在 `pg_catalog`）。

```bash
      extname       | extversion | extrelocatable | installed_in
--------------------+------------+----------------+--------------
 citext             | 1.6        | t              | public
 dblink             | 1.2        | t              | public
 pg_stat_statements | 1.11       | t              | public
 pg_trgm            | 1.6        | t              | public
 plpgsql            | 1.0        | f              | pg_catalog
(5 rows)
```

`citext` 换掉的是「比较规则」，不是存储。它的值仍然是文本，只是 `=`、`LIKE`、排序都按小写比：

```bash
 citext_eq | text_eq
-----------+---------
 t         | f

 by_citext | by_text
-----------+---------
        40 |       0
```

库里存的邮箱是 `User7@Example.COM`，用 `'USER7@EXAMPLE.COM'` 查能命中 40 行；强转成 `text` 再比就是 0 行。
这就是它存在的理由：`UNIQUE (email)` 配上 `citext` 才算「不区分大小写唯一」，不用到处写 `lower()`，
也不用为此建表达式唯一索引。

`pg_trgm` 才是这课的重点。`LIKE '%wrench%'` 前面带通配符，B-tree 完全无能为力，只能全表扫：

```bash
   ->  Seq Scan on product_names_73  (cost=0.00..421.00 rows=2424 width=0) (actual time=0.003..1.255 rows=2500 loops=1)
         Filter: (name ~~ '%wrench%'::text)
         Rows Removed by Filter: 17500
 Execution Time: 1.383 ms
```

`pg_trgm` 把字符串切成三元组（`wrench` → `  w`、` wr`、`wre`、`ren`、`enc`、`nch`、`ch ` 之类），
建到 GIN 上之后，`'%wrench%'` 就变成「哪些行含有这些片段」的索引查找：

```bash
   ->  Bitmap Heap Scan on product_names_73  (cost=51.56..252.86 rows=2424 width=0) (actual time=0.168..0.412 rows=2500 loops=1)
         Recheck Cond: (name ~~ '%wrench%'::text)
         Heap Blocks: exact=170
         ->  Bitmap Index Scan on idx_products_name_trgm  (cost=0.00..50.96 rows=2424 width=0) (actual time=0.154..0.154 rows=2500 loops=1)
               Index Cond: (name ~~ '%wrench%'::text)
 Execution Time: 0.490 ms
```

17500 行被丢弃变成了直接命中 170 个数据页。`ILIKE` 用同一只索引（计划里是 `~~*`），不需要另建。

同一条索引还带来「相似度」这种新运算符。`%` 判断整串相似度是否过阈值，`similarity()` 给分数：

```bash
    sim     | above_threshold
------------+-----------------
 0.44444445 | t
```

但 `wrench model 7` 和 `wrnch` 整串比只有 0.2 出头 —— 型号把分数拉低了。所以拼写纠错要用**词级**的
`word_similarity`（运算符 `<%`），它的阈值是另一个 GUC（默认 0.6，这里调到 0.4）：

```bash
       name       | sim
------------------+------
 wrench model 1   | 0.44
 wrench model 105 | 0.44
 wrench model 113 | 0.44
 wrench model 121 | 0.44
 wrench model 129 | 0.44
(5 rows)
```

另一类扩展是「加类型」。`hstore` 给了一个键值对类型，用起来像简化版 jsonb：

```bash
 id | brand  | color
----+--------+-------
  1 | acme   | red
  2 | globex | blue
```

它的删除演示了扩展的连带关系 —— `DROP EXTENSION hstore CASCADE` 不只是删扩展：

```bash
NOTICE:  drop cascades to column attrs of table product_attrs_73
DROP EXTENSION
ALTER EXTENSION
NOTICE:  version "1.6" of extension "pg_trgm" is already installed
```

最后那句 `ALTER EXTENSION pg_trgm UPDATE` 是升级的标准动作：有新版就升，已经是新版就发个 NOTICE
然后什么都不做。生产上升级扩展要先看 `pg_available_extension_versions`，再安排窗口 ——
有些扩展的升级脚本会重写索引。

**常见坑：**
- 以为 `CREATE EXTENSION` 谁都能跑。默认要超级用户；PG 13 起「trusted」扩展（`pg_trgm`、`hstore`、
  `citext` 都是）允许库的 owner 装，但 `pg_stat_statements` 不是 —— 它还额外要求
  `shared_preload_libraries` 里预加载并重启（第 66 课）。
- 以为扩展是集群级的。它是**库级**的：在 `pbe` 装了 `citext`，连到另一个库照样报
  `type "citext" does not exist`。
- 以为 `pg_dump` 会把扩展也带走。它只写一句 `CREATE EXTENSION citext;`，函数体不导。恢复到没装该扩展
  （或版本不同）的机器上，整份 dump 直接失败 —— 目标机的 `pg_available_extensions` 里必须有同名版本。
- 删扩展不看依赖。不带 `CASCADE` 报错还算好的，带上 `CASCADE` 会安静地把列、索引、视图一起删掉，
  本课那条 NOTICE 就是现场。
- 指望 trigram 索引救 1–2 个字符的搜索：`LIKE 'a%'`、`LIKE '%a%'` 切不出三元组，索引直接失效。
  前缀匹配本来就该用 `text_pattern_ops` 的 B-tree。

**小技巧：** 把扩展装进独立 schema：`CREATE EXTENSION pg_trgm SCHEMA ext;`（`pg_extension` 里
`extrelocatable = t` 就代表可以事后 `ALTER EXTENSION pg_trgm SET SCHEMA ext;`），再把 `ext` 放进
`search_path`。这样 `public` 里不会突然多出几十个 `similarity()`、`show_trgm()` 之类的函数，
也不会和业务函数撞名。

**动手试试：** 在脚本末尾（两个 `DROP TABLE` 之前）加一句 `SET pg_trgm.similarity_threshold = 0.5;`
再重跑，看 `SELECT 'wrnch' % 'wrench';` 从 `t` 变成 `f` —— 阈值是会话级的，改它比改 SQL 更省事。
再把 trigram 索引换成 GiST：`CREATE INDEX ON product_names_73 USING gist (name gist_trgm_ops);`，
用 `ORDER BY name <-> 'wrnch' LIMIT 5` 查，计划里会出现 `Order By: (name <-> 'wrnch'::text)` 的
索引扫描 —— 这是 GIN 做不到的近邻排序。

源文件：[extensions.sql](../source/extensions.sql)

[返回目录](../../README.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)
