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
