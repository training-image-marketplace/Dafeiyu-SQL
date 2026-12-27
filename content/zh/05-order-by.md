# ORDER BY 排序

`ORDER BY` 对结果集排序。没有它，行的顺序是未定义的 —— PostgreSQL 可以按查询规划器觉得方便的任何顺序返回行，而且这个顺序在两次执行之间都可能变。应用如果在乎顺序，就明写出来。

**本课要点：**
- 用 `ORDER BY column` 排序
- `ASC`（默认）与 `DESC`
- 多列排序（打破并列）
- 控制 NULL 落在哪头（`NULLS FIRST` / `NULLS LAST`）
- 按表达式、按位置排序

```sql
-- 默认升序
SELECT tablename
FROM pg_tables
WHERE schemaname = 'pg_catalog'
ORDER BY tablename
LIMIT 4;

-- 降序
SELECT tablename
FROM pg_tables
WHERE schemaname = 'pg_catalog'
ORDER BY tablename DESC
LIMIT 4;

-- 多列：先按 schema 排，schema 内再按名字排
SELECT schemaname, tablename
FROM pg_tables
ORDER BY schemaname, tablename
LIMIT 5;

-- NULLS FIRST / LAST：ASC 的默认是 NULLS LAST，DESC 的默认是 NULLS FIRST
SELECT * FROM (VALUES (1), (NULL), (2)) AS t(n) ORDER BY n NULLS FIRST;

-- 按表达式排序
SELECT tablename, length(tablename) AS len
FROM pg_tables
WHERE schemaname = 'pg_catalog'
ORDER BY length(tablename) DESC
LIMIT 3;
```

`ORDER BY tablename` 是升序 —— `ASC` 是默认值。`DESC` 反转。两行第一个排序键相同时，用第二个键打破并列，依此类推。可以按任何表达式排，包括没出现在 select 列表里的表达式，也可以按*输出位置*排（`ORDER BY 1, 2`）—— 但用列名可读性好得多。

NULL 的处理值得知道：ASC 把 NULL 放最后；DESC 把 NULL 放最前。用 `NULLS FIRST` 或 `NULLS LAST` 覆盖。如果应用希望不管升降序 NULL 总在最后，就写出来 —— 依赖默认值是个坑，以后有人把 `ASC` 改成 `DESC` 就出问题。

运行：

```bash
$ psql -f source/order-by.sql postgres
 tablename
--------------
 pg_aggregate
 pg_am
 pg_amop
 pg_amproc
(4 rows)

   tablename
-----------------
 pg_user_mapping
 pg_type
 pg_ts_template
 pg_ts_parser
(4 rows)
 ...
```

**常见坑：**
- 按文本排序结果出人意料：文本排序遵循数据库的*排序规则*（collation，例如 `en_US.UTF-8`），可能忽略大小写或对重音字符特殊处理。要按字节序排就用 `ORDER BY col COLLATE "C"`。
- `LIMIT` 忘了配 `ORDER BY`：没有 `ORDER BY` 的 `LIMIT 10` 返回的是*某* 10 行，不一定是前 10 行或最小的 10 行。顺序不确定，分页毫无意义。
- 主排序键相同的两行可能以任意顺序出现 —— 把主键加作最后的打破并列键，结果就完全确定（`ORDER BY created_at DESC, id DESC`）。
- 大结果集上排序可能很贵。如果索引顺序与请求的顺序一致，PostgreSQL 可以用索引省掉排序。

**小技巧：** 列最近动态时按 `created_at DESC, id DESC` 排。多行共享同一时间戳时，`id` 这个打破并列的键能让分页保持一致。

**动手试试：** 加第二个排序列：`ORDER BY schemaname, tablename`，先按 schema 分组再在组内排序。然后按 `length(tablename) DESC` 排，看看哪张目录表名字最长。

源文件：[order-by.sql](../source/order-by.sql)

下一课：[创建表](16-create-table.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
