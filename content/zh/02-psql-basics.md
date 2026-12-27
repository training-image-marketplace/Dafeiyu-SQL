# psql 基础

`psql` 是 PostgreSQL 官方的命令行客户端，而且做得极好。多数人上手先拿它，图形工具排在后面 —— 它快、能写进脚本，而且每次装 PostgreSQL 都自带。有两种用法：批处理模式（`psql -f file.sql`）跑脚本，交互模式（`psql`）一条一条敲 SQL 和元命令。本课只讲基础，元命令的更多内容在后面一课。

**本课要点：**
- `psql` 的两种模式：跑文件与交互
- 怎么认清自己的会话（当前用户、库、schema）
- SQL 语句和 `psql` 元命令的区别
- 去哪儿找帮助：`\?` 查元命令，`\h` 查 SQL

```sql
-- 列出用户数据库。等价于交互式 psql 里的 \l
SELECT datname
FROM pg_database
WHERE datistemplate = false
ORDER BY datname
LIMIT 5;

-- 认清会话：我是谁、在哪个库、search_path 上有什么
SELECT current_user, current_database(), current_schema();

-- 几个值得知道的服务端设置
SHOW timezone;
SHOW server_encoding;
```

`pg_database` 是众多*系统目录*之一 —— PostgreSQL 暴露出来供你查看的内部表。`datistemplate = false` 这个过滤把 `template0` 和 `template1` 藏掉，它们是新建数据库时的克隆模板。`current_user`、`current_database()`、`current_schema()` 是会话函数；调连接或权限问题时你会反复问自己这几个问题，它们直接给答案。`SHOW` 显示运行时参数 —— 这些参数可以在服务端、数据库、角色或会话层面修改。

在交互式 psql 里，你还能敲**元命令**（也叫*反斜杠命令*），由客户端在本地解释：

```text
\l         列出数据库
\c db      连接到数据库 `db`
\dt        列出当前 schema 里的表
\d table   描述一张表（列、类型、索引）
\dn        列出 schema
\df        列出函数
\du        列出角色（用户/组）
\timing    开关：显示查询耗时
\x         开关：扩展显示（宽行很好用）
\?         元命令帮助
\h SELECT  SELECT 命令的帮助（或任何 SQL 关键字）
\q         退出
```

元命令不走服务端 —— 它们由 `psql` 客户端解释。这也是为什么它们放在 `.sql` 文件里用 `psql -f` 跑不起作用。

要跑这个文件：

```bash
$ psql -f source/psql-basics.sql postgres
       datname
--------------------
 postgres
(1 row)

 current_user | current_database | current_schema
--------------+------------------+----------------
 your_user    | postgres         | public
(1 row)

 TimeZone
----------
 UTC
(1 row)

 server_encoding
-----------------
 UTF8
(1 row)
```

**常见坑：**
- 脚本文件里的元命令：把 `\dt` 放进 `.sql` 文件再用 `-f` 灌，什么都不会发生。改用 SQL 等价物（查 `pg_catalog` 或 `information_schema`）。
- 混淆 `current_user` 和 `session_user`：`SET ROLE` 生效时，`current_user` 反映的是当前生效的角色；`session_user` 是最初登录的那个。
- 编码不匹配：终端不是 UTF-8 而库是，就会看到乱码 —— 把 `client_encoding` 设成和终端一致。

**小技巧：** 在 `~/.psqlrc` 里加 `\set PROMPT1 '%n@%/%R%# '`，提示符就会显示用户、库和事务状态。用 `\e` 在 `$EDITOR` 里改上一条查询。调查询时开 `\timing on`。

**动手试试：** `psql postgres` 进交互会话，依次跑 `\l`、`\dt`、`\d pg_database`，最后 `\q` 退出。再用 `\dt pg_catalog.*` 看看 `\dt` 在不同 schema 里显示什么。

源文件：[psql-basics.sql](../source/psql-basics.sql)

下一课：[SELECT 基础](03-select-basics.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
