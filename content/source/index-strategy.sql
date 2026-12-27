-- 三万张工单，状态只有 4 种，项目 20 个
DROP TABLE IF EXISTS tickets;

CREATE TABLE tickets (
  id         serial PRIMARY KEY,
  project    text NOT NULL,
  status     text NOT NULL,
  assignee   text,
  created_at date NOT NULL
);

INSERT INTO tickets (project, status, assignee, created_at)
SELECT 'p' || (g % 20),
       (ARRAY['open', 'doing', 'done', 'closed'])[1 + ((g / 20) % 4)],
       CASE WHEN g % 7 = 0 THEN NULL ELSE 'u' || (g % 50) END,
       DATE '2026-01-01' + (g % 200)
FROM generate_series(1, 30000) AS g;

ANALYZE tickets;

-- 复合索引：能服务 (project)、(project, status)，服务不了单独的 status
CREATE INDEX idx_tickets_project_status ON tickets (project, status);

EXPLAIN (ANALYZE) SELECT * FROM tickets WHERE project = 'p3';
EXPLAIN (ANALYZE) SELECT * FROM tickets WHERE project = 'p3' AND status = 'open';
EXPLAIN (ANALYZE) SELECT * FROM tickets WHERE status = 'open';

-- 部分索引：只索引真正被查的那一小撮
CREATE INDEX idx_tickets_open ON tickets (project, created_at) WHERE status = 'open';
EXPLAIN (ANALYZE)
SELECT project, created_at FROM tickets WHERE status = 'open' AND project = 'p3';

-- 表达式索引：查询按 lower(assignee)，就要按 lower(assignee) 建
CREATE INDEX idx_tickets_lower_assignee ON tickets (lower(assignee));
EXPLAIN (ANALYZE) SELECT * FROM tickets WHERE lower(assignee) = 'u7';

-- 覆盖索引：把要查的列 INCLUDE 进来，走 Index Only Scan 不回表
CREATE INDEX idx_tickets_cover ON tickets (project) INCLUDE (status);
EXPLAIN (ANALYZE, BUFFERS) SELECT project, status FROM tickets WHERE project = 'p3';
