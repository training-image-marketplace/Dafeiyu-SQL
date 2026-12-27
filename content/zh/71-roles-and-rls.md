# 权限与行级安全

第 55 课讲过 `GRANT` 和 RLS 的皮毛：授个 `SELECT`、`ENABLE` 一下、写一条 policy。这一课往下一层：
权限到底在**哪一步**被检查、RLS 在谁的会话里生效在谁的会话里不生效，以及为什么「越权写」
通常不报错，只是安静地改动了 0 行。

只要你的库是多租户的（一套代码、一个库、多家客户的数据），或者要把只读账号、报表账号、迁移账号分开，
这里面的四件事会反复撞上。

**本课要点：**
- 权限链是 `CONNECT` → schema 的 `USAGE` → 表级权限，缺一环就进不去
- `SET ROLE` 是验证权限和 policy 的唯一可靠办法 —— 超级用户永远绕过 RLS
- 开了 RLS 却一条 policy 都没有 = 默认拒绝，一行都看不见
- `USING` 决定「看得见哪些行」，`WITH CHECK` 决定「能写进哪些行」
- 表属主默认也绕过 policy，`FORCE ROW LEVEL SECURITY` 才管得住
- 同一条命令上的多条 permissive policy 之间是「或」

```sql
-- 多租户文档表：两个租户的数据混在一张表里，靠行级安全隔开。
-- RLS 对超级用户和表属主不生效，所以下面要真的建角色、真的切换身份来看。
DROP TABLE IF EXISTS public.tenant_docs_71;
DROP ROLE IF EXISTS rls_app, rls_owner;

CREATE TABLE public.tenant_docs_71 (
  id        integer PRIMARY KEY,
  tenant    text NOT NULL,
  title     text NOT NULL,
  is_public boolean NOT NULL DEFAULT false
);

-- 两个租户各一千篇；每 25 篇有一篇是公开文档
INSERT INTO public.tenant_docs_71 (id, tenant, title, is_public)
SELECT g,
       (ARRAY['acme', 'globex'])[1 + (g % 2)],
       'doc ' || g,
       g % 25 = 0
FROM generate_series(1, 2000) AS g;

-- 两个角色：一个拥有表（跑迁移用），一个给应用连库用
CREATE ROLE rls_owner NOLOGIN;
CREATE ROLE rls_app LOGIN PASSWORD 'demo-pass';

GRANT USAGE, CREATE ON SCHEMA public TO rls_owner;
ALTER TABLE public.tenant_docs_71 OWNER TO rls_owner;
GRANT USAGE ON SCHEMA public TO rls_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tenant_docs_71 TO rls_app;

-- 以应用身份查一次：还没开 RLS，两个租户都看得见
SET ROLE rls_app;
SELECT tenant, count(*) AS cnt FROM public.tenant_docs_71 GROUP BY tenant ORDER BY tenant;
RESET ROLE;

-- 打开行级安全：一条 policy 都没有 = 默认拒绝
ALTER TABLE public.tenant_docs_71 ENABLE ROW LEVEL SECURITY;
SET ROLE rls_app;
SELECT count(*) AS visible_rows FROM public.tenant_docs_71;
RESET ROLE;

-- 读写策略：只能碰自己租户；app.tenant 没设时 current_setting 返回 NULL，谁都看不见
CREATE POLICY tenant_isolation ON public.tenant_docs_71
  USING (tenant = current_setting('app.tenant', true))
  WITH CHECK (tenant = current_setting('app.tenant', true));

-- 同一条命令上多条 policy 取「或」：公开文档谁都能读
CREATE POLICY public_docs ON public.tenant_docs_71 FOR SELECT
  USING (is_public);

SET ROLE rls_app;
SET app.tenant TO 'acme';
SELECT tenant, is_public, count(*) AS cnt
FROM public.tenant_docs_71
GROUP BY tenant, is_public
ORDER BY tenant, is_public;

-- 跨租户写：不报错，静默 0 行 —— 那些行对当前身份根本不可见
UPDATE public.tenant_docs_71 SET title = 'hijacked' WHERE tenant = 'globex';

-- policy 谓词会被塞进计划里的 Filter
EXPLAIN (ANALYZE) SELECT count(*) FROM public.tenant_docs_71;
RESET ROLE;

-- 表属主默认绕过 policy
SET ROLE rls_owner;
SELECT count(*) AS owner_sees FROM public.tenant_docs_71;
RESET ROLE;

-- FORCE：连属主也必须按 policy 走
ALTER TABLE public.tenant_docs_71 FORCE ROW LEVEL SECURITY;
SET ROLE rls_owner;
SELECT count(*) AS owner_sees_forced FROM public.tenant_docs_71;
RESET ROLE;
RESET app.tenant;

-- 两张 policy 在系统表里的样子
SELECT policyname, permissive, cmd, qual
FROM pg_policies
WHERE tablename = 'tenant_docs_71'
ORDER BY policyname;

-- 清理
REVOKE ALL ON SCHEMA public FROM rls_app, rls_owner;
DROP TABLE public.tenant_docs_71;
DROP ROLE rls_app, rls_owner;
```

脚本里建了两个角色：`rls_owner` 拥有表（迁移账号），`rls_app` 带 `LOGIN` 给应用连库用。
注意 `GRANT USAGE ON SCHEMA public`：光有表上的 `SELECT` 不够，schema 的 `USAGE` 是通行证；
反过来，PG 15 起 `public` schema 不再默认给所有人 `CREATE`，所以属主要单独给 `USAGE, CREATE`。
还没打开 RLS 时，应用身份看到的就是全部 2000 行：

```bash
 tenant | cnt
--------+------
 acme   | 1000
 globex | 1000
(2 rows)
```

`ALTER TABLE ... ENABLE ROW LEVEL SECURITY` 之后、`CREATE POLICY` 之前，应用身份**什么都看不见**：

```bash
 visible_rows
--------------
            0
(1 row)
```

这是 RLS 最容易被误解的一点：它不是「过滤一下」，而是**默认拒绝**。上线时忘了建 policy，
表现就是整个应用突然查不到任何数据。

补上两条 policy 之后才有数据。`tenant_isolation` 是 `FOR ALL`（默认），读写都按
`tenant = current_setting('app.tenant', true)` 判断；`public_docs` 是 `FOR SELECT`，放行 `is_public` 的行。
同一条命令上的两条 permissive policy 取「或」，于是 acme 看到自己的 1000 行，外加 globex 那 40 篇公开文档：

```bash
 tenant | is_public | cnt
--------+-----------+-----
 acme   | f         | 960
 acme   | t         |  40
 globex | t         |  40
(3 rows)
```

`current_setting` 的第二个参数 `true` 是「查不到就返回 NULL，别报错」。这一手很关键：没设过
`app.tenant` 时策略变成 `tenant = NULL`，永远为假 —— 后果是**一行都看不见**，不是报错。
这正是「应用忘了设租户，页面全空」这种故障的来源。

越权写不会报错。acme 想把 globex 的标题改掉，结果是一句干净的 `UPDATE 0`：

```bash
UPDATE 0
```

因为那些行在 `USING` 这一关就被过滤掉了，UPDATE 根本找不到它们。业务代码只看「没抛异常」就以为成功，
这是多租户应用最难查的一类 bug。计划里也能直接看到 policy 谓词 —— 规划器把它塞进了 `Filter`：

```bash
   ->  Seq Scan on tenant_docs_71  (cost=0.00..29.38 rows=549 width=0) (actual time=0.004..0.227 rows=1040 loops=1)
         Filter: ((tenant = current_setting('app.tenant'::text, true)) OR is_public)
         Rows Removed by Filter: 960
```

最后一段是最容易踩的：**表属主默认绕过 policy**。`SET ROLE rls_owner` 之后照样看到全部 2000 行；
加上 `FORCE ROW LEVEL SECURITY` 才被策略管住，变成 1040 行（此时会话里 `app.tenant` 还是 `'acme'`）。
超级用户则连 `FORCE` 都不受约束，只能靠 `SET ROLE` 才能验证 policy 的真实效果。

```bash
    policyname    | permissive |  cmd   |                         qual
------------------+------------+--------+------------------------------------------------------
 public_docs      | PERMISSIVE | SELECT | is_public
 tenant_isolation | PERMISSIVE | ALL    | (tenant = current_setting('app.tenant'::text, true))
(2 rows)
```

**常见坑：**
- 用超级用户（或表属主）连库测 RLS，然后断定「policy 没生效」。这两个身份默认 `BYPASSRLS`，
  必须 `SET ROLE` 到没有特权的角色，或者给表加 `FORCE`。
- 以为 `ENABLE ROW LEVEL SECURITY` 只是加一层过滤。它是默认拒绝：没有 policy 时连自己的行也看不见，
  迁移脚本、后台任务、备份验证都会突然返回 0 行。
- 只建了 `FOR SELECT` 的 policy，然后发现 `UPDATE` 也是 0 行 —— 因为 UPDATE 没有可用 policy，
  同样走默认拒绝。命令是分开匹配的，`FOR ALL` 才一次管住读写。
- 忘了 `WITH CHECK`。缺省的 `WITH CHECK` 会沿用同一条 policy 的 `USING` 表达式，所以「自己这条 policy」
  是安全的；但一旦你为了让报表能读而加了一条宽 `FOR SELECT` policy，写路径的约束就只剩原来那条，
  很容易在新行里把 `tenant` 写成别人的。
- 连接池 + 裸 `SET app.tenant`：`SET` 跟着连接走，连接被下一个请求复用时上一个租户的身份还在，
  于是数据串了。这种泄漏比崩溃严重得多。

**小技巧：** 用 `SET LOCAL app.tenant = 'acme'`，只在当前事务内有效，提交或回滚后自动消失 ——
pgbouncer 的 transaction 模式下也不会把租户身份漏给下一个请求。再配一句
`SELECT set_config('app.tenant', $1, true)` 就能在应用里安全地绑定租户，第三个参数 `true` 同样是「本事务内」。

**动手试试：** 把 `tenant_isolation` 改成 `FOR SELECT`（其余不动），再跑那句跨租户 `UPDATE`，
看 tag 还是不是 `UPDATE 0` —— 想想此时 UPDATE 走的是哪条 policy。然后建一条
`AS RESTRICTIVE` 的 policy（比如 `USING (NOT is_public)`），观察多条 permissive 是「或」、
restrictive 是「与」，acme 能看到多少行。

源文件：[roles-and-rls.sql](../source/roles-and-rls.sql)

下一课：[JSONB 与 GIN](72-jsonb-and-gin.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)
