# 窗口帧

第 39 课用 `OVER (ORDER BY ...)` 做过累计和排名，但没讲 `OVER` 括号里那句 `ORDER BY` 到底圈住了哪几行。
那个范围叫**窗口帧**（frame）：滑动平均取几天、累计从哪一行起算、`last_value` 为什么总是等于当前行，
答案都在帧里。

帧是聚合窗口函数最容易出错的地方 —— 语法只有一句 `ROWS BETWEEN ... AND ...`，但默认值、边界和
`ROWS`/`RANGE`/`GROUPS` 的区别，决定了结果对不对。

**本课要点：**
- 默认帧是 `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`，所以带 `ORDER BY` 的 `sum` 天然是累计
- `ROWS` 数行、`RANGE` 数值距离、`GROUPS` 数排序值的组
- `WINDOW w AS (...)` 给帧起名字，一个查询里多处共用
- 帧没长满时（开头那几行）会自动缩短，平均值的分母不是你以为的那个数
- `last_value` / `nth_value` 的默认帧只到当前行
- 日期有空洞时 `ROWS 6 PRECEDING` 和 `RANGE INTERVAL '6 days'` 完全不是一回事

```sql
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
```

`sum(visits) OVER (PARTITION BY channel ORDER BY visit_day)` 没写帧，PostgreSQL 用默认帧 ——
**从分区开头到当前行**。所以它就是累计和：

```bash
 visit_day  | visits | running_total
------------+--------+---------------
 2026-03-01 |    100 |           100
 2026-03-02 |    150 |           250
 2026-03-03 |    139 |           389
 2026-03-04 |    128 |           517
 2026-03-05 |    117 |           634
 2026-03-06 |    106 |           740
```

想拿整个渠道的合计，就别写 `ORDER BY`：后面那条查询里的 `sum(visits) OVER (PARTITION BY channel)`
每行都是 `2080`，帧就是整个分区。「为什么我的窗口函数变成了累计」这个疑问，九成是默认帧造成的。要滑动窗口就得显式写帧，
顺便用 `WINDOW` 子句给它起个名字：

```bash
 visit_day  | visits | rows_in_frame | avg_7d
------------+--------+---------------+--------
 2026-03-01 |     50 |             1 |   50.0
 2026-03-02 |     65 |             2 |   57.5
 2026-03-03 |     80 |             3 |   65.0
 2026-03-04 |     54 |             4 |   62.3
 2026-03-05 |     69 |             5 |   63.6
 2026-03-06 |     84 |             6 |   67.0
 2026-03-07 |     58 |             7 |   65.7
 2026-03-08 |     73 |             7 |   69.0
 2026-03-09 |     88 |             7 |   72.3
```

`ROWS BETWEEN 6 PRECEDING AND CURRENT ROW` 是「当前行 + 前 6 行」= 7 行。`count(*) OVER w` 那列说明
前面几天帧还没长满：3 月 1 日的「7 天平均」其实只有一个样本。同理 `ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING`
是居中帧，首行只有自己和下一天，所以 `(100 + 150) / 2 = 125.0`：

```bash
 visit_day  | visits | avg_3d
------------+--------+--------
 2026-03-01 |    100 |  125.0
 2026-03-02 |    150 |  129.7
 2026-03-03 |    139 |  139.0
 2026-03-04 |    128 |  128.0
 2026-03-05 |    117 |  117.0
 2026-03-06 |    106 |  126.3
```

帧的边界不只影响 `sum`/`avg`，还决定了「取哪一行」：`last_value` 默认帧止于当前行，
所以它返回的永远是当前行自己。想拿分区最后一行，帧必须一路写到 `UNBOUNDED FOLLOWING`：

```bash
 visit_day  | last_default | last_full
------------+--------------+-----------
 2026-03-01 |           50 |        75
 2026-03-02 |           65 |        75
 2026-03-03 |           80 |        75
 2026-03-04 |           54 |        75
```

`ORDER BY` 的值有重复时，三种帧单位才真正分道扬镳。下面是三个 10 分、两个 20 分、两个 30 分：

```bash
 id | player | score | running_range | running_rows
----+--------+-------+---------------+--------------
  1 | ann    |    10 |            30 |           10
  2 | bob    |    10 |            30 |           20
  3 | cid    |    10 |            30 |           30
  4 | dan    |    20 |            70 |           50
  5 | eve    |    20 |            70 |           70
  6 | fay    |    30 |           130 |          100
  7 | gus    |    30 |           130 |          130
  8 | hal    |    40 |           170 |           170
```

默认帧是 `RANGE`：分数相同的行是**同伴**（peers），要么一起进帧、要么一起不进，所以三行 10 分都是 30。
`ROWS` 按物理位置数，才是一行一行累加。`RANGE BETWEEN 5 PRECEDING AND 5 FOLLOWING` 的偏移量是**值**的距离，
10 分那一行只把 10 分算进来（30），40 分那行只有自己（40）；`GROUPS BETWEEN 1 PRECEDING AND CURRENT ROW`
数的则是「组」：20 分那一组加上前面 10 分的三行，一共 5 行。

日期字段上这个区别最要命。删掉 3 月 10、11 两天再看：

```bash
 visit_day  | visits | rows_7 | days_7_sum
------------+--------+--------+------------
 2026-03-06 |    106 |      6 |        740
 2026-03-07 |    156 |      7 |        896
 2026-03-08 |    145 |      7 |        941
 2026-03-09 |    134 |      7 |        925
 2026-03-12 |    101 |      7 |        642
 2026-03-13 |    151 |      7 |        671
```

`ROWS 6 PRECEDING` 在 3 月 12 日老老实实数了 7 行，但那 7 行落在 3 月 3 日到 9 日 —— 日历上隔了一周多。
`RANGE INTERVAL '6 days'` 只收 3 月 6 日到 12 日这 5 行，和是 642。数行还是数天数，选错就是错的报表。

**常见坑：**
- 以为 `OVER (ORDER BY ...)` 是整个分区。默认帧只到当前行，`sum` 就成了累计；要整分区就得去掉 `ORDER BY`
  或者显式写 `UNBOUNDED FOLLOWING`。
- `last_value` / `nth_value` 的默认帧同样只到当前行，所以 `last_value(x) OVER (ORDER BY d)` 恒等于 `x`。
- 日期列的 `RANGE` 偏移是 `INTERVAL`，而 `RANGE ... PRECEDING` 要求 `ORDER BY` 恰好一列；
  写两列会报 `ERROR: RANGE with offset PRECEDING/FOLLOWING requires exactly one ORDER BY column`。
- `WHERE` 在窗口函数**之前**执行。想算「包含已被过滤掉的行的 7 天平均」，先在子查询里筛出要看的行，
  窗口放在外层；或者把条件挪进 `FILTER` / `CASE`，让行留在帧里。
- 帧没长满时平均值分母不足。前 6 行的「7 天平均」只是 1~6 天的平均，和后面不可比；
  用 `count(*) OVER w` 一起输出，或者 `WHERE` 掉开头几行。

**小技巧：** 日期窗口直接写 `RANGE BETWEEN INTERVAL '6 days' PRECEDING AND CURRENT ROW`，日历断档
（周末、节假日）时仍然按「天」算，而不是按「行」算。偏移量的类型要和 `ORDER BY` 列可比 ——
日期列配 `INTERVAL`，数值列配数字，配错了要么报错，要么悄悄按别的类型算。

**动手试试：** 把 7 天平均那条的 `ROWS` 换成 `RANGE BETWEEN INTERVAL '6 days' PRECEDING AND CURRENT ROW`，
在删掉 3 月 10、11 日之后对比两列数字；再把 `channel_max` 那行的 `UNBOUNDED FOLLOWING` 删掉，
看它从「渠道最大值」变成什么。

源文件：[window-frames.sql](../source/window-frames.sql)

下一课：[执行计划进阶](63-explain-advanced.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)