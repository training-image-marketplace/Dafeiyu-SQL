-- 每次构建跑完记一行：想知道每个项目「最后一次」的结果，以及按状态分开统计
DROP TABLE IF EXISTS build_runs;

CREATE TABLE build_runs (
  id          integer PRIMARY KEY,
  project     text    NOT NULL,
  status      text    NOT NULL,
  duration_ms integer NOT NULL,
  finished_on date    NOT NULL
);

-- 4 个项目，每天各跑几十次，共 60 天；失败率按项目递增，失败的构建更慢
INSERT INTO build_runs
SELECT g,
       'proj-' || (g % 4),
       s.status,
       1000 + (g * 37) % 9000 + CASE WHEN s.status = 'failed' THEN 4000 ELSE 0 END,
       DATE '2026-01-01' + ((g - 1) / 300)
FROM generate_series(1, 18000) AS g
CROSS JOIN LATERAL (
  SELECT CASE
           WHEN (g * 37) % 100 < (ARRAY[6, 12, 20, 35])[1 + (g % 4)] THEN 'failed'
           WHEN (g * 53) % 100 < 10 THEN 'cancelled'
           ELSE 'success'
         END AS status
) AS s;

ANALYZE build_runs;

-- DISTINCT ON：每个项目只留「最后一次」那一行，其它列跟着这一行走
SELECT DISTINCT ON (project) project, id, status, duration_ms, finished_on
FROM build_runs
ORDER BY project, finished_on DESC, id DESC;

-- GROUP BY 只能给你聚合值，拿不到「最后一次的状态」
SELECT project, max(finished_on) AS last_day, count(*) AS runs
FROM build_runs
GROUP BY project
ORDER BY project;

-- DISTINCT 去掉整行重复，DISTINCT ON 每组留一行：两件事
SELECT DISTINCT status FROM build_runs ORDER BY status;

SELECT DISTINCT ON (status) status, id, project, finished_on
FROM build_runs
ORDER BY status, finished_on DESC, id DESC;

-- FILTER：同一个 GROUP BY 里按条件分支统计
SELECT project,
       count(*)                                                 AS runs,
       count(*) FILTER (WHERE status = 'success')               AS ok,
       count(*) FILTER (WHERE status = 'failed')                AS failed,
       count(*) FILTER (WHERE status <> 'success')              AS broken,
       round(avg(duration_ms) FILTER (WHERE status = 'success')) AS avg_ok_ms,
       round(avg(duration_ms) FILTER (WHERE status = 'failed'))  AS avg_fail_ms
FROM build_runs
GROUP BY project
ORDER BY project;

-- 等价写法：CASE WHEN 漏了 ELSE 就是 NULL，count 恰好不数它
SELECT project,
       count(CASE WHEN status = 'failed' THEN 1 END) AS failed_case,
       count(*) FILTER (WHERE status = 'failed')     AS failed_filter
FROM build_runs
GROUP BY project
ORDER BY project;

-- FILTER 能进 HAVING：只留下失败率超过 20% 的项目
SELECT project,
       count(*) FILTER (WHERE status <> 'success')                               AS bad,
       count(*)                                                                  AS runs,
       round(100.0 * count(*) FILTER (WHERE status <> 'success') / count(*), 1) AS bad_pct
FROM build_runs
GROUP BY project
HAVING count(*) FILTER (WHERE status <> 'success') > 0.2 * count(*)
ORDER BY bad_pct DESC;

-- 两个写法叠起来：窗口里的 FILTER 先算好项目级指标，DISTINCT ON 再挑每个项目最后一行
SELECT DISTINCT ON (project) project, status, finished_on,
       count(*) FILTER (WHERE status = 'failed') OVER (PARTITION BY project) AS failed_total,
       round(100.0 * count(*) FILTER (WHERE status = 'failed') OVER (PARTITION BY project)
             / count(*) OVER (PARTITION BY project), 1)                        AS failed_pct
FROM build_runs
ORDER BY project, finished_on DESC, id DESC;

-- DISTINCT ON 在计划里就是一轮 Sort + Unique
EXPLAIN (ANALYZE)
SELECT DISTINCT ON (project) project, id, status, finished_on
FROM build_runs
ORDER BY project, finished_on DESC, id DESC;