# 日期函数与 COALESCE

PostgreSQL 的日期时间运算很丰富。`date_trunc` 按精度截断；`extract` 取出单个字段；`interval` 让你加减时长；`date_part`、`age`、`to_char`、`to_date` 补齐剩下的。还有 `COALESCE` —— 它不是日期专用，但值得和日期逻辑搭着用 —— 它负责给可能为 NULL 的值提供默认值。

**本课要点：**
- `current_date`、`current_timestamp`、`now()`、`clock_timestamp()`
- `date_trunc(unit, ts)`：截到年、月、日、小时等
- `extract(field FROM ts)`：取年、月、星期几……
- `interval` 运算与格式化
- 用 `COALESCE` 兜住 NULL

```sql
-- 「当前时间」系列
SELECT current_date AS today, current_timestamp AS now_tz, clock_timestamp() AS wall_clock;

-- date_trunc：截到某个精度
SELECT date_trunc('month', current_timestamp) AS month_start,
       date_trunc('day',   current_timestamp) AS day_start,
       date_trunc('hour',  current_timestamp) AS hour_start;

-- interval 运算
SELECT current_date + interval '7 days'    AS in_a_week,
       current_date - interval '1 month'   AS a_month_ago,
       current_timestamp + interval '90 minutes' AS in_90m;

-- 两个时间戳之差，结果是一个 interval
SELECT age(timestamptz '2025-01-01', timestamptz '2024-03-15') AS gap;

-- extract：取出一个字段
SELECT extract(year      FROM current_date) AS year,
       extract(month     FROM current_date) AS month,
       extract(dow       FROM current_date) AS day_of_week,  -- 0 表示周日
       extract(isodow    FROM current_date) AS iso_dow,      -- 1 表示周一
       extract(week      FROM current_date) AS iso_week;

-- 格式化与解析
SELECT to_char(current_timestamp, 'YYYY-MM-DD HH24:MI:SS TZ') AS formatted,
       to_date('2024-01-15', 'YYYY-MM-DD')                    AS parsed;

-- COALESCE：第一个非 NULL
SELECT COALESCE(NULL, NULL, 'default') AS c1,
       COALESCE(NULL, 42)              AS c2,
       COALESCE(due_at, current_timestamp + interval '7 days') AS due_or_default
FROM tasks_example
ORDER BY id;
```

`date_trunc('month', ts)` 是分析里「按月分箱」的标准做法。结果是一个落在该月 1 号零点的 `timestamp`（或 `timestamptz`）。要按星期几或任意区间分箱，用 `date_trunc('week', ts)` 或 `date_bin`（PostgreSQL 14+）。

`extract` 返回 `numeric`（老版本是 `double precision`）。`dow` 字段以周日为 0；`isodow` 以周一为 1（与 ISO 8601 一致）。拿不准时用 `isodow`，它符合大多数「周一是一周开始」的假设。

`age(end, start)` 返回归一化成「年/月/日」的 interval，适合展示（「3 年 2 个月」）。要原始差值，直接把两个 `timestamptz` 相减，得到以天/时/秒计的 interval。

`COALESCE` 从左到右走参数，返回第一个非 NULL 的。它是标准的「默认值」工具：`COALESCE(user.display_name, user.email, 'Anonymous')`。

运行：

```bash
$ psql -f source/date-functions-and-coalesce.sql postgres
    today    |          now_tz             |       wall_clock
-------------+-----------------------------+-----------------------------
 2026-xx-xx  | 2026-xx-xx xx:xx:xx.xxxxxx+00 | 2026-xx-xx xx:xx:xx.xxxxxx+00
(1 row)
 ...
```

**常见坑：**
- `now()` 返回的是*事务开始*时间。长事务里每次调用都是同一个值。要真实墙上时间用 `clock_timestamp()`。
- 混用 `timestamp` 和 `timestamptz` 会静默套用会话时区。写明白：转换与显示用 `at time zone 'UTC'`，存储尽量用 `timestamptz`。
- `date_trunc` 返回同类型的值 —— `date_trunc('day', timestamptz)` 返回的是 `timestamptz`，不是 `date`。需要 `date` 就转型。
- `extract(epoch FROM ts)` 返回 Unix 纪元起的秒数（`double precision`）。与用 Unix 时间的代码互通时有用。
- `COALESCE` 会短路：前面的参数非 NULL 时，后面带副作用的表达式不会被求值。

**小技巧：** 要「下个月第一天」，`date_trunc('month', current_date) + interval '1 month'`。要「本月最后一天」，`date_trunc('month', current_date) + interval '1 month' - interval '1 day'`。这两个惯用法在报表查询里到处都是。

**动手试试：** 算本年第一天（`date_trunc('year', current_date)`）。把时间戳格式化成 ISO 8601：`to_char(current_timestamp, 'YYYY-MM-DD"T"HH24:MI:SSOF')`。在对 `tasks_example` 的 SELECT 里用 COALESCE 显示 `due_at` 或 `'no deadline'`。

源文件：[date-functions-and-coalesce.sql](../source/date-functions-and-coalesce.sql)

下一课：[CASE](42-case.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
