# 建表

表是 PostgreSQL 存数据的方式。`CREATE TABLE` 通过列出列名和数据类型来定义一张新表。默认值、约束、索引、外键都可以在建表时一起给，但最小的表只要一个名字和一组列。这一课保持精简；约束有各自的课。

**本课要点：**
- 用 `CREATE TABLE` 定义一张表
- 给每一列挑数据类型（`integer`、`text` 等）
- 用 `DROP TABLE IF EXISTS` 让建表脚本可重复执行
- 在 `public` schema 里查看表
- `TEMP TABLE`、普通表、`UNLOGGED TABLE` 的区别

```sql
-- 先删掉已存在的表，让脚本可以反复执行
DROP TABLE IF EXISTS fruits;

-- 最小的表：id 和 name
CREATE TABLE fruits (
  id   integer,
  name text
);

-- 确认它出现在当前 schema 里
SELECT schemaname, tablename
FROM pg_tables
WHERE tablename = 'fruits';

-- 看各列及其类型
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name = 'fruits'
ORDER BY ordinal_position;
```

`fruits` 有两列：`id`（32 位有符号整数）和 `name`（变长文本）。`CREATE TABLE` 里列的顺序就是行在磁盘上的*物理*顺序 —— 对宽表来说，为了存储效率可以把定宽列排在一起。小表无所谓。

`DROP TABLE IF EXISTS` 只在表存在时才删；不写 `IF EXISTS`，在全新的数据库上这句就会报错。和 `CREATE TABLE` 搭配起来，你就得到一个能安全重跑、边改 schema 边迭代的脚本。当然，生产环境不要随手删表 —— 用迁移。

`CREATE TABLE` 还有几个变体值得知道：

- `CREATE TEMP TABLE`（或 `CREATE TEMPORARY TABLE`）建的表只存在于当前会话，会话结束自动删除。
- `CREATE UNLOGGED TABLE` 跳过预写日志 —— 写得更快，但服务器崩溃时内容会被清掉。适合可以重建的派生/中间数据。
- `CREATE TABLE ... (LIKE other_table INCLUDING ALL)` 复制另一张表的结构。
- `CREATE TABLE ... AS SELECT ...` 用一条查询建表并填数据（称为 *CTAS*）。

运行：

```bash
$ psql -f source/create-table.sql postgres
DROP TABLE
CREATE TABLE
 schemaname | tablename
------------+-----------
 public     | fruits
(1 row)

 column_name | data_type | is_nullable
-------------+-----------+-------------
 id          | integer   | YES
 name        | text      | YES
(2 rows)
```

**常见坑：**
- 因为在 MySQL 里学的是那样就选 `varchar(255)`：在 PostgreSQL 里 `text` 和 `varchar(n)` 性能一样。除非你确实想要长度上限，否则用 `text`。
- 本该永不为空的列忘了写 `NOT NULL` —— 之后能补，但从一开始就设对更省事。
- 把列命名为 `user`、`order`、`select` —— 这些是保留字。要么改名（`user_id`、`placed_at`），要么加引号（`"user"`），但后者是一辈子的麻烦。

**小技巧：** 值得背下来的标准列类型：`integer`（32 位）、`bigint`（64 位）、`text`、`boolean`、`date`、`timestamp with time zone`（几乎总是比 `timestamp` 更该用）、`numeric(p,s)` 存精确小数、`uuid` 存不可推测的 ID。每一种都有自己的课。

**动手试试：** 加第三列，比如 `price numeric(10,2)`，再跑一遍脚本。然后把 `integer` 改成 `bigint` 重跑。在交互式 psql 里用 `\d fruits` 查看。

源文件：[create-table.sql](../source/create-table.sql)

下一课：[INSERT](24-insert.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
