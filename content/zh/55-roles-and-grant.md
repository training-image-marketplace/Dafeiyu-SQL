# 角色与 GRANT

PostgreSQL 把用户和组统一成一个概念 —— *角色*（role）。角色可以登录（带 `LOGIN`）、可以被授予给别的角色（当组用）、可以拥有对象、可以被授予权限。`GRANT` 加权限，`REVOKE` 收权限。每个数据库对象都有一个拥有全部权限的属主；其他人需要显式授权。原则是*最小权限*：每个角色只给够用的。

**本课要点：**
- 建能登录和不能登录的角色
- 在 schema、表、列上授权与收权
- schema 上的 `USAGE` 权限（最常被忘）
- `DEFAULT PRIVILEGES`：管以后新建的对象
- 行级安全（RLS）简介

```sql
-- 查看当前会话
SELECT current_user, session_user;

-- 建角色（需要超级用户；没权限就把这些注释掉）
-- CREATE ROLE app_read NOLOGIN;                              -- 一个「组」角色
-- CREATE ROLE alice LOGIN PASSWORD 'change-me' IN ROLE app_read;
-- CREATE ROLE app_write NOLOGIN;

-- 给 schema 访问权，以及表上的读权限
-- GRANT USAGE  ON SCHEMA public TO app_read;
-- GRANT SELECT ON ALL TABLES IN SCHEMA public TO app_read;

-- 这个 schema 以后新建的表，app_read 也自动有 SELECT
-- ALTER DEFAULT PRIVILEGES IN SCHEMA public
--   GRANT SELECT ON TABLES TO app_read;

-- 写权限
-- GRANT app_read TO app_write;                        -- 继承：app_write 也能读
-- GRANT INSERT, UPDATE, DELETE ON fruits TO app_write;

-- 收权
-- REVOKE INSERT ON fruits FROM app_write;

-- 查看自己在某张表上的权限
SELECT grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_name = 'fruits' AND grantee = current_user;

-- 行级安全：每一行看不看得见由 policy 决定
-- （在单独的表上演示，免得动 `fruits` 的权限）
DROP TABLE IF EXISTS tenant_docs;
CREATE TABLE tenant_docs (
  id       integer PRIMARY KEY,
  tenant   text NOT NULL,
  content  text NOT NULL
);
INSERT INTO tenant_docs VALUES (1, 'acme', 'hello'), (2, 'globex', 'world');

ALTER TABLE tenant_docs ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_docs
  USING (tenant = current_setting('app.tenant', true));

-- 给会话设租户，再查一次
SET app.tenant TO 'acme';
SELECT * FROM tenant_docs;        -- 只看得见 'acme' 那行

SET app.tenant TO 'globex';
SELECT * FROM tenant_docs;        -- 只看得见 'globex' 那行

-- 清理
DROP POLICY IF EXISTS tenant_isolation ON tenant_docs;
DROP TABLE IF EXISTS tenant_docs;
```

表上的标准权限是 `SELECT`、`INSERT`、`UPDATE`、`DELETE`、`TRUNCATE`、`REFERENCES`、`TRIGGER`。schema 上最重要的是 `USAGE`（允许角色引用里面的对象）和 `CREATE`（允许角色在里面建对象）。数据库上关键的是 `CONNECT`、`CREATE`、`TEMPORARY`。

表上的权限*不*从 schema 级授权继承。要在 `public` schema 里用一张表，角色既需要 `public` 上的 `USAGE`，*又*需要表上的某个权限（比如 `SELECT`）。少了 schema 级的 `USAGE`，报的就是那个常见的 `permission denied for schema public`。

`DEFAULT PRIVILEGES` 解决「新建的表没人授权」的问题：某个角色之后创建的任何对象都自动带上配好的授权。配一次，以后新表不费事就能被只读角色访问。

行级安全（RLS）是更进阶的特性：在表上 `ENABLE ROW LEVEL SECURITY`，再写 `POLICY` 用谓词过滤行。有了 RLS，`SELECT * FROM tenant_docs` 这样的查询只返回当前角色/设置能看见的行 —— 多租户应用正合适。

运行（大部分行被注释了，因为需要超级用户；按你的环境取消注释再调整）：

```bash
$ psql -f source/roles-and-grant.sql postgres
 current_user | session_user
--------------+--------------
 your_user    | your_user
(1 row)
 ...
```

**常见坑：**
- 忘了 `GRANT USAGE ON SCHEMA public`。角色可能对每张表都有 `SELECT`，查询还是失败，因为缺 schema 级的 usage。
- 只给已有的表授权、不配 `DEFAULT PRIVILEGES` —— 应用之后每建一张新表，只读角色都摸不到。
- `SECURITY DEFINER` 函数配上宽松的 `search_path`，等于给权限提升开了道门。这类函数一定要设 `search_path`。
- 在 `CREATE ROLE ... PASSWORD 'plain'` 里存明文密码，自己玩的库还行；生产要用 SCRAM 认证，而且永远别把密码写死在 SQL 脚本里。

**小技巧：** 常见套路是三个角色：`app_owner`（拥有对象，跑迁移用）、`app_read`（只读，给分析和只读副本用）、`app_write`（应用用的读写角色）。对象属主给 `app_owner`，权限授给另外两个。

**动手试试：** 有超级用户权限时，建一个角色，只给它 `fruits` 上的 `SELECT`。用这个角色重连（`psql -U newrole`），确认能读不能写。然后玩 RLS：在表上启用，加一条 policy，看 `SET` 之后 `SELECT` 的结果怎么变。

源文件：[roles-and-grant.sql](../source/roles-and-grant.sql)

下一课：[psql 元命令](56-psql-meta-commands.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
