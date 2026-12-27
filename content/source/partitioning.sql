-- 按月分区的事件表：查询只会碰其中一个月，老数据整段删
DROP TABLE IF EXISTS events_part;

CREATE TABLE events_part (
  id          bigint GENERATED ALWAYS AS IDENTITY,
  happened_at date NOT NULL,
  kind        text NOT NULL,
  payload     jsonb,
  PRIMARY KEY (id, happened_at)
) PARTITION BY RANGE (happened_at);

CREATE TABLE events_part_2026_01 PARTITION OF events_part
  FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');
CREATE TABLE events_part_2026_02 PARTITION OF events_part
  FOR VALUES FROM ('2026-02-01') TO ('2026-03-01');
CREATE TABLE events_part_2026_03 PARTITION OF events_part
  FOR VALUES FROM ('2026-03-01') TO ('2026-04-01');
-- 兜底分区：落不进上面任何一区的数据都进这里
CREATE TABLE events_part_default PARTITION OF events_part DEFAULT;

INSERT INTO events_part (happened_at, kind)
SELECT DATE '2026-01-01' + (g % 90),
       (ARRAY['login', 'purchase', 'logout'])[1 + (g % 3)]
FROM generate_series(1, 3000) AS g;

ANALYZE events_part;

-- 分区裁剪：只扫 2 月那一个分区
EXPLAIN (ANALYZE)
SELECT count(*) FROM events_part
WHERE happened_at >= '2026-02-01' AND happened_at < '2026-03-01';

-- 同样查 2 月，但把分区键包在函数里 —— 裁剪失效，扫全部
EXPLAIN (ANALYZE)
SELECT count(*) FROM events_part
WHERE date_trunc('month', happened_at) = '2026-02-01';

-- 不带分区键：Append 所有分区
EXPLAIN SELECT count(*) FROM events_part;

-- 每个分区各有多少行
SELECT tableoid::regclass AS partition, count(*)
FROM events_part
GROUP BY tableoid
ORDER BY partition;
