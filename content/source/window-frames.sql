-- 每天每个渠道一行访问量：窗口帧决定这一行「能看到哪几行」
DROP TABLE IF EXISTS daily_visits;
DROP TABLE IF EXISTS round_scores;

CREATE TABLE daily_visits (
  visit_day date    NOT NULL,
  channel   text    NOT NULL,
  visits    integer NOT NULL,
  PRIMARY KEY (visit_day, channel)
);

INSERT INTO daily_visits
SELECT DATE '2026-03-01' + d,
       c,
       CASE WHEN c = 'web' THEN 100 + (d * 7919) % 61 ELSE 50 + (d * 104729) % 41 END
FROM generate_series(0, 29) AS d,
     unnest(ARRAY['web', 'app']) AS c;

-- 默认帧：有 ORDER BY 时只到「当前行及同分的行」，所以 sum 变成累加
SELECT visit_day, visits,
       sum(visits) OVER (PARTITION BY channel ORDER BY visit_day) AS running_total
FROM daily_visits
WHERE channel = 'web'
ORDER BY visit_day
LIMIT 6;

-- 显式帧：7 行滑动窗口，前 6 天窗口还没长满
SELECT visit_day, visits,
       count(*) OVER w            AS rows_in_frame,
       round(avg(visits) OVER w, 1) AS avg_7d
FROM daily_visits
WHERE channel = 'app'
WINDOW w AS (ORDER BY visit_day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW)
ORDER BY visit_day
LIMIT 9;

-- 居中帧：前后各一天，首尾各缺一行
SELECT visit_day, visits,
       round(avg(visits) OVER w, 1) AS avg_3d
FROM daily_visits
WHERE channel = 'web'
WINDOW w AS (ORDER BY visit_day ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING)
ORDER BY visit_day
LIMIT 6;

-- 不加 ORDER BY 帧就是整个分区；加了 ORDER BY 想拿整分区必须显式写 UNBOUNDED FOLLOWING
SELECT visit_day, visits,
       sum(visits) OVER (PARTITION BY channel) AS channel_total,
       max(visits) OVER (PARTITION BY channel
                         ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS channel_max
FROM daily_visits
WHERE channel = 'app'
ORDER BY visit_day
LIMIT 4;

-- last_value 的经典坑：默认帧只到当前行，两个写法一个涨一个不变
SELECT visit_day,
       last_value(visits) OVER w1 AS last_default,
       last_value(visits) OVER w2 AS last_full
FROM daily_visits
WHERE channel = 'app'
WINDOW w1 AS (ORDER BY visit_day),
       w2 AS (ORDER BY visit_day ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
ORDER BY visit_day
LIMIT 4;

-- 排序键有重复值时，ROWS 数行、RANGE 数「同分的行」一起算
CREATE TABLE round_scores (
  id     integer PRIMARY KEY,
  player text    NOT NULL,
  score  integer NOT NULL
);

INSERT INTO round_scores VALUES
  (1, 'ann', 10), (2, 'bob', 10), (3, 'cid', 10), (4, 'dan', 20),
  (5, 'eve', 20), (6, 'fay', 30), (7, 'gus', 30), (8, 'hal', 40);

SELECT id, player, score,
       sum(score) OVER (ORDER BY score) AS running_range,
       sum(score) OVER (ORDER BY score ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_rows
FROM round_scores
ORDER BY score, id;

-- RANGE 的偏移量是「值」的距离：分数相差 5 以内的都进窗口
SELECT id, score,
       sum(score) OVER (ORDER BY score RANGE BETWEEN 5 PRECEDING AND 5 FOLLOWING) AS near_sum
FROM round_scores
ORDER BY score, id;

-- GROUPS 按「组」数：往前一组 + 当前组
SELECT id, score,
       count(*) OVER (ORDER BY score GROUPS BETWEEN 1 PRECEDING AND CURRENT ROW) AS rows_in_two_groups
FROM round_scores
ORDER BY score, id;

-- 日期有空洞时，ROWS 数行、RANGE 数天数，同一个「7」完全不同
DELETE FROM daily_visits
WHERE channel = 'web' AND visit_day IN (DATE '2026-03-10', DATE '2026-03-11');

SELECT visit_day, visits,
       count(*) OVER (ORDER BY visit_day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS rows_7,
       sum(visits) OVER (ORDER BY visit_day RANGE BETWEEN INTERVAL '6 days' PRECEDING AND CURRENT ROW) AS days_7_sum
FROM daily_visits
WHERE channel = 'web'
ORDER BY visit_day
LIMIT 12;