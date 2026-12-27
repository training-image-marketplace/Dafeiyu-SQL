# 第一条查询

要确认 PostgreSQL 装好能用，最快的办法是跑一条不需要任何表的查询。PostgreSQL 很乐意单独计算表达式 —— 每个 `SELECT` 都不必有 `FROM`。我们就用这一点一次验证三件事：服务在跑、客户端连得上、你的版本够新跟得下教程。

**本课要点：**
- 怎么用 `psql -f` 跑一个 SQL 文件
- 不带任何表的最小 `SELECT`
- 怎么读 PostgreSQL 的版本串
- 客户端版本与服务端版本的区别

```sql
-- 最简单的查询：没有表，只有一个字面量
SELECT 1;

-- 算术和字符串表达式不需要 FROM
SELECT 2 + 3 AS sum, 'hello, postgres' AS greeting;

-- 查看 PostgreSQL 服务端版本
SELECT version();

-- 只想要版本号时，用更易读的这个
SHOW server_version;
```

`SELECT 1` 返回一行一列 —— 整数 `1`。表达式形式（`SELECT 2 + 3, 'hello, postgres'`）说明任何表达式都能当 `SELECT` 的主体；PostgreSQL 算出来就返回。`version()` 是内置函数，返回完整版本串（操作系统、编译器等等），而 `SHOW server_version` 只给版本号。用更新或更旧的客户端连过去时，这两者可能对不上（`psql --version` 给的是客户端版本）。

要从仓库根目录跑这个文件：

```bash
$ psql -f source/first-query.sql postgres
 ?column?
----------
        1
(1 row)

 sum | greeting
-----+-----------------
   5 | hello, postgres
(1 row)

                                                    version
------------------------------------------------------------------------------------------------------------------------------
 PostgreSQL 17.x on x86_64-pc-linux-gnu, compiled by gcc ...
(1 row)

 server_version
----------------
 17.x
(1 row)
```

你的版本串会不一样。看到上面这样的输出，说明整条链路都通了。

**常见坑：**
- *"could not connect to server"* —— 守护进程没起来。用 `brew services start postgresql`（macOS）、`sudo systemctl start postgresql`（Linux），或者你安装方式对应的命令把它启起来。
- *"role 'you' does not exist"* —— PostgreSQL 不认识你的操作系统用户是数据库用户。在有集群权限的 shell 里跑 `createuser --superuser $(whoami)` 建一个。
- *"database 'postgres' does not exist"* —— 有些安装（尤其 macOS 上的 homebrew）不建默认的 `postgres` 库。跑一次 `createdb postgres`，或者改用 `createdb pbe`，之后每条命令都把 `pbe` 当库名传进去。

**小技巧：** 不写库名时，`psql` 默认拿你的操作系统用户名当库名。要明确用 `postgres` 库：`psql -f source/first-query.sql postgres`。想传连接串就用 `psql 'postgres://user:pass@host:5432/dbname'`。

**动手试试：** 跑 `psql -f source/first-query.sql`，确认输出。然后 `psql postgres` 交互式连上，输入 `SELECT now();` 回车。`\q` 退出。

源文件：[first-query.sql](../source/first-query.sql)

下一课：[psql 基础](02-psql-basics.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
