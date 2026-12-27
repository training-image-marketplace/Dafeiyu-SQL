# INSERT

`INSERT` 往表里加行。基本形式是 `INSERT INTO table (columns) VALUES (values)`。你可以插一行、一条语句插多行，或者插一个 `SELECT` 的结果。用一条 `INSERT ... VALUES (...), (...), ...` 做批量插入，比几千条独立语句快得多，因为每条语句本来都要付一次网络往返和一次重新规划的成本。

**本课要点：**
- 单行与多行 `INSERT`
- 为什么显式列出列名应当作为默认做法
- 从查询插入（`INSERT INTO ... SELECT`）
- 用 `DEFAULT` 与省略列
- 状态消息：`INSERT 0 5` 到底是什么

```sql
-- 一次一行（最明确，应用代码里通常没问题）
INSERT INTO fruits (id, name) VALUES (1, 'apple');
INSERT INTO fruits (id, name) VALUES (2, 'banana');
INSERT INTO fruits (id, name) VALUES (3, 'cherry');

-- 一条语句插多行（批量装载时快得多）
INSERT INTO fruits (id, name) VALUES
  (4, 'date'),
  (5, 'elderberry');

-- INSERT ... SELECT：从另一个查询复制行
-- （这里用生成器，免得跟我们刚插进去的 fruits 重复）
INSERT INTO fruits (id, name)
SELECT n + 100, 'fruit_' || n
FROM generate_series(1, 3) AS n;

-- 确认
SELECT count(*) AS row_count FROM fruits;
```

这个脚本要在 `create-table.sql` 之后跑 —— 表必须已经存在。前三条各插一行；第四条插两行；第五条插 `generate_series` 生成的三行。psql 的 `INSERT 0 5` 意思是*插入成功，旧 OID 为 0，影响 5 行* —— OID 是遗留概念，第一个数字可以忽略，第二个才是行数。

为什么列出列名？两个原因。第一，如果表以后多了一列，你的 `INSERT INTO fruits VALUES (...)`（不带列名）就会坏，而 `INSERT INTO fruits (id, name) VALUES (...)` 照样能用。第二，列出列名让读代码的人一眼看出意图 —— 值不是位置谜题。

要从文件（CSV 等）批量装载，优先用 `COPY`（后面讲）—— 它比 `INSERT` 快不少。应用代码应该把行攒成多行 `INSERT`，或者用驱动层的预编译语句。

运行：

```bash
$ psql -f source/insert.sql postgres
INSERT 0 1
INSERT 0 1
INSERT 0 1
INSERT 0 2
INSERT 0 3
 row_count
-----------
         8
(1 row)
```

**常见坑：**
- 行已经存在时重跑脚本，会撞主键或唯一约束（等你加上主键之后）。补救取决于意图：删表重建、用 `TRUNCATE`，或者用 `INSERT ... ON CONFLICT` 做 upsert（下一课）。
- 位置式 `INSERT` 里列顺序写错会悄悄把数据弄坏 —— 只要类型兼容，数据库会欢快地把错的值放进错的列。永远列出列名。
- 时区写错的时间戳是生产里「时间差 8 小时」的常见原因。用 `timestamptz`，让 PostgreSQL 去做转换。

**小技巧：** `INSERT INTO t DEFAULT VALUES;` 只用列的默认值插一行 —— 每列都有 `DEFAULT` 时很好用（比如 `id` 来自序列、`created_at` 来自 `now()`）。

**动手试试：** 再加一行 `(6, 'fig')`，然后重跑一遍这个文件。（等 `id` 变成唯一之后就会失败 —— 我们在 upsert 那课修掉它。）然后试 `INSERT INTO fruits (id, name) SELECT n, 'gen_' || n FROM generate_series(200, 205) n;`，看看查询驱动的插入。

源文件：[insert.sql](../source/insert.sql)

下一课：[从表中查询](06-select-from-table.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
