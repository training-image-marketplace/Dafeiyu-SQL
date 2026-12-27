# Schema 与 search_path

PostgreSQL 里的*模式*（schema）是数据库内部的命名空间 —— 一种把表、视图、函数、序列和类型归到一个名字下的方式。每个数据库至少有一个（`public`），多数生产部署会用好几个。模式是你组织大项目、在一个库里承载多租户、以及把扩展和业务代码隔开的手段。理解了 `search_path`，你就理解了 PostgreSQL 怎么解析不带限定符的名字。

**本课要点：**
- 创建和删除 schema
- `schema.table` 这种限定名写法
- `search_path` 与名字解析的规则
- 按角色、按数据库设 `search_path` 默认值
- 常见套路：一个 `app` schema、多租户 schema、把扩展分出去

```sql
-- 建一个 schema，并在里面建表
CREATE SCHEMA IF NOT EXISTS app;

DROP TABLE IF EXISTS app.events_example;
CREATE TABLE app.events_example (
  id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL,
  at   timestamptz NOT NULL DEFAULT current_timestamp
);

INSERT INTO app.events_example (kind) VALUES ('login'), ('logout');

-- 限定名访问 vs. 不带限定的访问
SELECT * FROM app.events_example ORDER BY id;

-- 让 schema 能被找到，不必给每个名字都加前缀
SET search_path TO app, public;
SELECT * FROM events_example ORDER BY id;   -- 解析成 app.events_example

-- 查看当前的搜索路径
SHOW search_path;

-- 列出 schema 以及各自的表
SELECT schemaname, tablename
FROM pg_tables
WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
ORDER BY schemaname, tablename
LIMIT 10;

-- 恢复默认
SET search_path TO public;
```

你写 `SELECT * FROM events` 时，PostgreSQL 按顺序在 `search_path` 里列的每个 schema 中查找这个名字，用第一个匹配到的。默认的 `search_path` 是 `"$user", public` —— 意思是「先找与连接用户名同名的 schema，再找 `public`」。如果存在一个与用户名同名的 schema，它就赢。

你可以按会话改（`SET search_path TO ...`）、按角色改（`ALTER ROLE alice SET search_path TO ...`）、或按数据库改（`ALTER DATABASE app_db SET search_path TO ...`）。后两种在重连之后依然生效。

用 schema 分隔，是把扩展对象（`postgis`、`pg_trgm`）挡在 `public` 之外、给每个租户一个独立命名空间、或者把 `audit.*`、`app.*`、`staging.*` 分成逻辑组的标准做法。

运行：

```bash
$ psql -f source/schemas.sql postgres
CREATE SCHEMA
DROP TABLE
CREATE TABLE
INSERT 0 2
 id |  kind  |              at
----+--------+-------------------------------
  1 | login  | 2024-xx-xx xx:xx:xx.xxxxxx+00
  2 | logout | 2024-xx-xx xx:xx:xx.xxxxxx+00
(2 rows)
 ...
 search_path
-------------
 app, public
(1 row)
 ...
```

**常见坑：**
- 函数里忘了设 `search_path`：`SECURITY DEFINER` 函数以函数属主的身份运行，用属主的 `search_path` 解析名字。要显式设置：`CREATE FUNCTION ... SET search_path = pg_catalog, public ...`。否则攻击者可以用一个恶意 schema 顶掉名字。
- 把扩展装在 `public`：扩展会把对象装进当前 schema。很多团队会 `CREATE SCHEMA extensions; ALTER ROLE ... SET search_path = "$user", public, extensions;`，然后在那里建扩展。
- 删一个还有依赖的 schema 会失败。用 `DROP SCHEMA name CASCADE` 把 schema 和里面所有东西一起删掉 —— 不可逆，所以先确认。
- 忘了 `\dt` 只显示当前 `search_path` 里那些 schema 的表。要看全部用 `\dt *.*`。

**小技巧：** 多租户系统里，schema-per-tenant 在中小规模（几十到几百个租户）能跑，但目录一大就难受。行级隔离（一个 `tenant_id` 列配 `ROW LEVEL SECURITY` 策略）是更常见的大规模做法。

**动手试试：** 先跑 `SHOW search_path;`，再 `SET search_path TO app, public;`，在交互式 psql 里 `\dt`。在两个 schema 里建同名表，看哪个赢。然后删掉 schema：`DROP SCHEMA app CASCADE;`（不可逆 —— 这只是演示用的 schema）。

源文件：[schemas.sql](../source/schemas.sql)

下一课：[UPDATE](26-update.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
