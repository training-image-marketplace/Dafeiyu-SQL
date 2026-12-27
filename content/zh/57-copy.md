# COPY

`COPY` 是 PostgreSQL 的批量数据导入/导出命令。它在表和文件（或标准输入/输出）之间搬行，格式可以是 CSV、文本或二进制。相比 `INSERT`，`COPY` 快得多 —— 有时 10 到 100 倍 —— 因为它省掉了大量逐行开销。要灌大数据量，你用 `COPY`。

**本课要点：**
- `COPY ... TO` 导出，`COPY ... FROM` 导入
- `COPY`（服务端）与 `\copy`（客户端）的区别
- CSV 格式和 `HEADER`、`QUOTE`、`DELIMITER` 选项
- 通过 `STDIN` / `STDOUT` 流式传输
- 批量加载时 `COPY` 为什么赢过 `INSERT`

```sql
-- 以 CSV 导出到 STDOUT（用 `psql -f` 跑时，行会打到你的终端）
COPY (SELECT id, name FROM fruits ORDER BY id) TO STDOUT WITH (FORMAT csv, HEADER true);

-- 导出整张表
-- （注释掉了，因为多数工作流走 CTAS / pg_dump 这条路）
-- COPY fruits TO STDOUT WITH (FORMAT csv, HEADER true);

-- 服务端导入：必须由 SERVER 读这个路径。
-- 除非你能控制服务端文件系统，否则很少是你想要的。
-- COPY fruits FROM '/srv/data/fruits.csv' WITH (FORMAT csv, HEADER true);

-- 客户端导入：由 psql CLIENT 从你的机器上读文件。
-- 在交互式 psql 里：
-- \copy fruits FROM '/Users/you/Desktop/fruits.csv' WITH (FORMAT csv, HEADER true)

-- COPY 也能从 STDIN 流式读入 —— 驱动层批量加载就走这条路。
-- 例子只示意协议；真实的行会跟在命令后面流进来。
-- COPY fruits FROM STDIN WITH (FORMAT csv, HEADER true);
```

`COPY ... TO STDOUT` 写向连接的输出流。用 `psql -f` 跑 SQL 文件时，这个流就是你的终端 —— 临时导出很方便。要在 shell 里存成文件就重定向：`psql -f source/copy.sql postgres > out.csv`。

`COPY ... FROM <path>` 从*服务端*上的文件读。PostgreSQL 进程需要有读权限；用托管云数据库时你通常没有。客户端的 `\copy`（一条 psql 元命令）读你机器上的文件，通过连接流过去，在服务端插入 —— 行为跟 `COPY FROM STDIN` 完全一样，只是包了一层图省事。

应用代码做批量加载时，几乎所有驱动都提供「COPY FROM STREAM」接口（`psycopg` 的 `copy_from`、`pgx` 的 `CopyFrom` 等等）。几千行就比批量 `INSERT` 快很多；几百万行时是唯一实际可用的选择。

`COPY` 默认不触发触发器。它确实会检查 `CHECK` 约束和外键。如果你想触发器跑（比如维护 updated_at），注意它不会跑 —— 需要触发器行为就先灌进临时表，再 `INSERT INTO real_table SELECT ...`。

运行：

```bash
$ psql -f source/copy.sql postgres
id,name
1,apricot
2,blueberry
3,chestnut
4,damson
5,elderberry
101,fruit_1
102,fruit_2
103,fruit_3
```

**常见坑：**
- `COPY` 和 `\copy` 搞混：前者在服务端跑（路径是服务端的路径，权限是服务端的权限），后者在客户端跑（路径是本地的）。常见错误是写 `COPY ... FROM '~/file.csv'`，然后收到 `permission denied`，因为*服务端*读不到你的家目录。
- 编码不匹配：PostgreSQL 相信文件就是数据库的编码（一般是 UTF-8）。编码不对的 CSV 会出乱码，或者报 `invalid byte sequence`。用 `WITH (ENCODING 'utf8')`，或者事先转好。
- 内嵌换行的 CSV 需要 `QUOTE` 和 `ESCAPE` 选项。默认值（两边都是 `"`）通常够用。
- 有约束的大批量 `COPY` 很慢。窍门：先灌进临时表，去重、校验，再 `INSERT ... ON CONFLICT` 进真表。

**小技巧：** 超大导入时，`COPY` 之前把索引（主键除外）drop 掉，之后重建。`COPY` 会更快，而且最后一次性建索引，比在几百万行上逐行维护索引快。包在事务里，失败就回滚。

**动手试试：** 把 `fruits` 导出到文件：`psql -f source/copy.sql postgres > out.csv`。再导回一张临时表：`CREATE TEMP TABLE fruits_stage (id integer, name text); \copy fruits_stage FROM 'out.csv' WITH (FORMAT csv, HEADER true);`。对一下行数。

源文件：[copy.sql](../source/copy.sql)

[返回目录](../README.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
