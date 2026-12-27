# 索引策略

建索引不是「哪里慢就在哪里加一个」。这一课把四种索引摆在一起：**复合**、**部分**、**表达式**、**覆盖**，
每种解决一类问题，用错了不但没用，还会拖慢写入。

**本课要点：**
- 复合索引 `(a, b)` 能服务哪些查询、不能服务哪些
- 部分索引 `WHERE ...` 怎么把索引变小
- 表达式索引为什么必须和查询表达式**逐字一致**
- `INCLUDE` 与 Index Only Scan
- 为什么索引不是越多越好

```sql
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
```

**复合索引的列序就是它的能力边界。** `(project, status)` 能用在 `where project = ...` 上：

```bash
 Bitmap Heap Scan on tickets  (cost=19.91..229.66 rows=1500 width=19) (actual time=0.051..0.233 rows=1500 loops=1)
   ->  Bitmap Index Scan on idx_tickets_project_status
         Index Cond: (project = 'p3'::text)
```

也能用在两列同时过滤上（`rows=375` 正好是 1500 的四分之一）：

```bash
 Bitmap Heap Scan on tickets  (cost=8.13..205.25 rows=375 width=19) (actual time=0.024..0.084 rows=375 loops=1)
   ->  Bitmap Index Scan on idx_tickets_project_status
         Index Cond: ((project = 'p3'::text) AND (status = 'open'::text))
```

但**只查第二列 `status` 就用不上**，只能全表扫：

```bash
 Seq Scan on tickets  (cost=0.00..566.00 rows=7500 width=19) (actual time=0.005..1.482 rows=7500 loops=1)
   Filter: (status = 'open'::text)
   Rows Removed by Filter: 22500
```

「最左前缀」这条规则不是说教：B-tree 是按复合键排好序的，第二列在索引里不是独立有序的。
这样查要么建 `(status, project)` 这个另一个顺序的索引，要么用下面的部分索引。

**部分索引**只索引满足条件的行。`status = 'open'` 的工单只占四分之一，索引就只有四分之一大：

```bash
 Bitmap Heap Scan on tickets  (cost=7.19..204.31 rows=375 width=7) (actual time=0.031..0.089 rows=375 loops=1)
   ->  Bitmap Index Scan on idx_tickets_open
         Index Cond: (project = 'p3'::text)
```

注意执行条件是 `status = 'open' AND project = 'p3'`，但索引里只写了 `project` —— 因为剩下那一半条件已经由
`WHERE status = 'open'` 保证成立了。代价从原来的 `19.91` 掉到 `7.19`。

**表达式索引**必须和查询里的表达式**一模一样**。查询写 `WHERE lower(assignee) = 'u7'`，
索引就得是 `(lower(assignee))`；写成 `(assignee)` 用不上，写成 `upper(assignee)` 也用不上。

```bash
 Bitmap Heap Scan on tickets  (cost=5.45..196.06 rows=150 width=19) (actual time=0.052..0.140 rows=514 loops=1)
   ->  Bitmap Index Scan on idx_tickets_lower_assignee
         Index Cond: (lower(assignee) = 'u7'::text)
```

**常见坑：**
- 给每个列都单独建索引。写入时每个索引都要维护，表越大越疼；先想清楚查询长什么样。
- 索引建了但类型不匹配：`where id = '42'`（字符串）在 `id` 是整数时通常还能隐式转换，
  但 `where created_at::date = '2026-02-01'` 这种**把函数套在列上**的写法会直接让索引失效。
- 忽略 `NULL`。`assignee IS NULL` 用普通 B-tree 索引效果不好，可以考虑部分索引 `WHERE assignee IS NULL`。
- 在低基数列（比如只有 4 种取值的 `status`）上单独建索引 —— 规划器多半还是会选 Seq Scan，因为随机回表比顺序扫更贵。

**小技巧：** 用 `EXPLAIN (ANALYZE, BUFFERS)` 看 `Index Only Scan` 是否真的省了回表。
如果 `Heap Fetches: 0` 说明确实没回表；不是 0 说明表上还有没被 vacuum 掉的老事务，覆盖索引白建了一半。

**动手试试：** 把 `idx_tickets_cover` 删掉重建为 `(project, status)`（不用 `INCLUDE`），对比两个计划的
`Index Only Scan` / `Bitmap Heap Scan` 和 `Buffers` 数字 —— 想想为什么 `INCLUDE` 的列不能参与排序和过滤。

源文件：[index-strategy.sql](../source/index-strategy.sql)

下一课：[分区表](65-partitioning.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)
