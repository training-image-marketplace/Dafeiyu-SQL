# psql 元命令

`psql` 的元命令（也叫*反斜杠命令*）是客户端侧的快捷方式，让交互式探索数据库又快又顺手。它们由客户端解释，不走服务端 —— 也就是说，放进 `.sql` 文件里用 `psql -f` 跑不起来。一旦成了肌肉记忆，日常大部分活你就不再想开图形工具了。

**本课要点：**
- 必备的探索命令（`\l`、`\dt`、`\d`、`\df`、`\dn`）
- 帮助快捷方式（`\?`、`\h`）
- 输出与格式命令（`\x`、`\timing`、`\pset`）
- 跑脚本与保存输出（`\i`、`\o`、`\copy`）
- 用 `~/.psqlrc` 定制会话

```text
交互式 psql 里（这些用 `psql -f` 跑不起来）：

探索
  \l                    列出数据库
  \c dbname             连接到一个数据库
  \dn                   列出 schema
  \dt                   列出当前 search_path 里的表
  \dt schema.*          列出指定 schema 里的表
  \dt *.*               列出所有位置的所有表
  \d table              描述一张表（列、类型、索引、约束）
  \d+ table             详细描述一张表（存储、注释）
  \di                   列出索引
  \dv                   列出视图
  \dm                   列出物化视图
  \df pattern           列出名字匹配的函数
  \du                   列出角色（用户/组）
  \dx                   列出已安装的扩展

帮助
  \?                    列出所有元命令
  \h                    列出 SQL 命令
  \h SELECT             SELECT 语句的帮助

会话与输出
  \x                    开关：扩展显示（一行一列）
  \timing               开关：显示查询耗时
  \pset pager off       关掉 less 风格的分页器
  \pset format aligned  默认表格格式；也可以 csv、html、json
  \a                    开关：「非对齐」模式（适合 CSV）
  \o file               把查询输出重定向到文件（\o 不带参数则关闭）

文件与脚本
  \i file.sql           在 psql 内部跑一个 SQL 脚本
  \ir file.sql          相对于当前脚本的路径跑
  \copy table FROM 'file.csv' WITH (FORMAT csv, HEADER true)  客户端导入
  \copy (SELECT ...) TO 'file.csv' WITH (FORMAT csv, HEADER true)  客户端导出

编辑
  \e                    用 $EDITOR 打开上一条查询（或写一条新的）
  \ef function_name     用 $EDITOR 打开函数定义
  \ev view_name         用 $EDITOR 打开视图定义
  \q                    退出
```

用 `psql -f script.sql` 跑的时候，只有 SQL 会执行 —— 文件里的反斜杠命令被静默忽略。想从脚本里看数据库，就用针对 `information_schema` 或 `pg_catalog` 的 SQL 查询。

最有用的一条命令是 `\d table`（以及它啰嗦的表亲 `\d+ table`）。它显示列、类型、默认值、索引、约束、外键、触发器 —— 搞清楚一张表的形状，需要的全在这儿。

最有用的一处*开关*是 `\x`（扩展显示）。一行 30 列的时候，默认的表格输出根本没法看；扩展显示按 `列 | 值` 一行一项打出来。用 `\x auto` 就只在行太宽时才切换。

`\copy` 是 `COPY` 的客户端版本。它读写*客户端*机器上的文件；`COPY` 读写*服务端*上的文件。要把 CSV 灌进远端的 PostgreSQL，你要的就是 `\copy`。

跑本课的 SQL 部分：

```bash
$ psql -f source/psql-meta-commands.sql postgres
 current_database
------------------
 postgres
(1 row)
 ...
```

**常见坑：**
- 把 `\dt` 粘进 `.sql` 文件，然后纳闷为什么没反应。反斜杠命令只在交互式 psql 里跑。
- `\d`（不带参数）列出当前 `search_path` 里的*所有*东西 —— 输出很长。要过滤就用 `\dt`、`\di`、`\dv` 之类。
- `\copy` 与 `COPY`：`\copy` 在客户端跑（所以相对路径是客户端路径，CSV 文件来自你的机器）；`COPY` 在服务端跑。按文件在哪儿选对的那个。
- 你的 `psqlrc` 每次开会话都会跑。里面一条写坏的语句能让 psql 直接不可用，直到你把文件修好。

**小技巧：** `~/.psqlrc` 是放自定义配置的地方。常见的几行：

```text
\set PROMPT1 '%n@%/%R%# '
\set HISTSIZE 5000
\timing on
\pset null '∅'
\set COMP_KEYWORD_CASE upper
```

**动手试试：** 在交互式 `psql postgres` 会话里跑 `\dt`、`\d fruits`、`\df *agg*`，再跑 `\h SELECT`。切一下 `\x`，跑 `SELECT * FROM pg_indexes LIMIT 1;` 看扩展输出。把一条查询导到文件：`\o out.txt`、`SELECT * FROM fruits;`、`\o`（停止重定向）。

源文件：[psql-meta-commands.sql](../source/psql-meta-commands.sql)

下一课：[COPY](57-copy.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
