# WHERE 过滤行

`WHERE` 用来过滤行。它夹在 `FROM` 和 `ORDER BY` 之间，PostgreSQL 只保留条件为真的行。结果为假或为 `NULL` 的行都被丢掉 —— 这套三值逻辑是 SQL 的怪癖之一，也是大量初学者 bug 的来源。早点习惯它。

**本课要点：**
- 用比较运算符过滤（`=`、`<>`、`<`、`>`、`<=`、`>=`）
- 用 `LIKE` 做模式匹配（`ILIKE` 忽略大小写）
- 用 `AND`、`OR`、`NOT` 组合条件
- 集合与区间：`IN`、`BETWEEN`
- 为什么 `= NULL` 不管用，以及该用什么

```sql
-- 相等与排序
SELECT schemaname, tablename
FROM pg_tables
WHERE schemaname = 'pg_catalog'
ORDER BY tablename
LIMIT 3;

-- 模式匹配：% 匹配任意长度字符，_ 匹配单个字符
SELECT tablename
FROM pg_tables
WHERE tablename LIKE 'pg_a%'
ORDER BY tablename
LIMIT 5;

-- 忽略大小写：ILIKE（PostgreSQL 扩展）
SELECT tablename FROM pg_tables WHERE tablename ILIKE 'PG_Class' LIMIT 1;

-- 多个条件
SELECT tablename
FROM pg_tables
WHERE schemaname = 'pg_catalog'
  AND tablename LIKE 'pg_%'
  AND tablename NOT LIKE 'pg_stat_%'
ORDER BY tablename
LIMIT 5;

-- IN：集合成员测试
SELECT tablename
FROM pg_tables
WHERE tablename IN ('pg_class', 'pg_database', 'pg_namespace')
ORDER BY tablename;

-- BETWEEN：闭区间
SELECT generate_series(1, 10) AS n WHERE generate_series BETWEEN 3 AND 7;
```

`LIKE` 是 SQL 标准的模式运算符：`%` 匹配任意长度的字符（包括空串），`_` 匹配恰好一个字符。`ILIKE` 是 PostgreSQL 扩展，忽略大小写 —— 好用，但比 `LIKE` 慢，因为它用不上普通的 B-tree 索引。要更强的匹配能力，PostgreSQL 还支持 `~`（正则）和 `~*`（忽略大小写的正则），以及全文检索（后面会讲）。

`AND` 比 `OR` 结合得紧，所以 `A AND B OR C` 就是 `(A AND B) OR C`。拿不准就加括号 —— 以后读这条查询的人会感谢你。`IN (...)` 是 `= ANY (ARRAY[...])` 的简写，等价于一串 `OR`。

运行：

```bash
$ psql -f source/where.sql postgres
 schemaname |  tablename
------------+--------------
 pg_catalog | pg_aggregate
 pg_catalog | pg_am
 pg_catalog | pg_amop
(3 rows)
 ...
```

**常见坑：**
- `= NULL` 和 `<> NULL` 永远不为真（结果是 `NULL`）。用 `IS NULL` 和 `IS NOT NULL`。从其他语言转过来的工程师全在这上面栽过。
- 子查询里有 `NULL` 时 `NOT IN (subquery)` 会变得莫名其妙 —— 每一行整个 `NOT IN` 都算成 `NULL`（等于假）。子查询可能带 NULL 时优先用 `NOT EXISTS`。
- `LIKE 'abc'` 匹配不到 `'ABC'`。用 `ILIKE`，或者两边都套 `LOWER()` —— 但 `LOWER(col) = 'abc'` 会让 `col` 上的普通索引失效（经常这么查的话，加一个 `LOWER(col)` 的表达式索引）。
- 小心 `IN ('a', 'b', NULL)` —— 列表里的 `NULL` 不贡献任何有用的东西，还会悄悄让 `NOT IN` 表现异常。

**小技巧：** 按前缀过滤文本时，`WHERE name LIKE 'foo%'` 能用上 B-tree 索引。`WHERE name LIKE '%foo'`（后缀）或 `'%foo%'`（子串）用不上 —— 这两种考虑 trigram 索引（`pg_trgm` 扩展）。

**动手试试：** 把条件改成 `WHERE schemaname = 'public'` —— 如果 `public` 里还没有表，你会得到 0 行。再试 `WHERE tablename ~ '^pg_a.*'` 看看正则匹配。

源文件：[where.sql](../source/where.sql)

下一课：[ORDER BY](05-order-by.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
