# 布尔与日期

PostgreSQL 的 `boolean` 类型存 `true`、`false` 或 `NULL`。日期时间是一小族类型：`date` 是日历上的一天，`time` 是一天里的时刻，`timestamp` 是不带时区的日期时间，`timestamptz`（`timestamp with time zone`）是同样的东西但带时区偏移。几乎所有应用场景都该用 `timestamptz`。

**本课要点：**
- `boolean` 类型，以及它接受的多种写法（`true`、`'t'`、`'yes'`、`1`）
- 四个核心日期时间类型，各自什么时候合适
- 为什么 `timestamptz` 比 `timestamp` 更该用
- `current_date`、`current_timestamp`、`now()`、`localtime`
- 用 `interval` 做日期算术

```sql
-- 布尔：true、false、NULL
SELECT true AS t, false AS f, (1 = 1) AS same;

-- 布尔接受多种输入写法
SELECT 'yes'::boolean AS yes, 'n'::boolean AS n, '1'::boolean AS one;

-- 日期与时间
SELECT current_date AS today,
       current_timestamp AS now_tz,
       localtimestamp AS now_local,
       current_time AS time_now;

-- 转换日期时间字面量
SELECT '2024-01-15'::date AS d,
       '2024-01-15 10:30:00'::timestamp AS ts,
       '2024-01-15 10:30:00+00'::timestamptz AS ts_tz;

-- 用 interval 做算术
SELECT current_date + 7 AS in_a_week,
       current_timestamp - interval '1 hour' AS an_hour_ago,
       date '2024-12-31' - date '2024-01-01' AS days_between;

-- 取出各个部分
SELECT extract(year FROM current_date) AS year,
       extract(dow  FROM current_date) AS day_of_week;
```

布尔类型接受相当宽松的输入串：`true`、`false`、`t`、`f`、`yes`、`no`、`y`、`n`、`1`、`0`、`on`、`off`。在 psql 里输出一律显示成 `t` 或 `f`。比较运算（`=`、`<>` 等）产出布尔值；可以把比较的结果存进布尔列。

`timestamp without time zone`（也就是 `timestamp`）存的是一个墙上时钟的值，不关心它在地球上哪里。你插入 `2024-01-15 10:00:00`，取回来的就一字不差是这个值，谁读都一样。`timestamp with time zone`（`timestamptz`）内部把同一个*时刻*按 UTC 存，展示时换成会话的时区。两个处于不同时区的会话读同一个 `timestamptz` 会看到不同的墙上时间，但底下的*时刻*是同一个。

几乎所有「这件事是什么时候发生的」—— 下单、写日志、建用户 —— 正确答案都是 `timestamptz`。光秃秃的 `timestamp` 只适合「菜谱说当地早上 10 点烤，用户在哪个时区就按哪个时区」这种极少见的情况。

运行：

```bash
$ psql -f source/boolean-and-dates.sql postgres
 t | f | same
---+---+------
 t | f | t
(1 row)
 ...
   today
------------
 2024-xx-xx
(1 row)
 ...
```

**常见坑：**
- 把事件时间存成 `timestamp` 而不是 `timestamptz`：一年之后你根本分不清那些值是 UTC、服务器本地时间还是用户本地时间。永远用 `timestamptz`。
- 拿 `date` 和 `timestamp` 比较：PostgreSQL 会替你转换，但结果取决于会话时区。重要的时候写明确。
- `now()` 返回的是*事务开始*的时刻，不是墙上时钟的现在。在长事务里反复调用返回同一个值。要真正的墙上时间用 `clock_timestamp()`。
- `interval '1 month'` 加到一个日期上会得到下个月的某天 —— 有时有意外（`1 月 31 日 + 1 个月 = 2 月 28/29 日`）。

**小技巧：** 用 `SET TIME ZONE 'UTC';` 设置会话时区。生产环境把数据库跑在 UTC，展示给用户时在应用层转换。

**动手试试：** 跑 `SELECT current_timestamp, now(), clock_timestamp();` —— 在事务外这三个通常一样。然后 `BEGIN; SELECT now(); SELECT pg_sleep(1); SELECT now(); COMMIT;` 看看差别。

源文件：[boolean-and-dates.sql](../source/boolean-and-dates.sql)

下一课：[UUID 与 JSONB](14-uuid-jsonb.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
