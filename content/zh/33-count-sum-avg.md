# 聚合函数

*聚合函数*（aggregate function）把多行算成一个值。最常用的五个 —— `count`、`sum`、`avg`、`min`、`max` —— 是基础。它们对 NULL 的处理略有不同：`count(*)` 数所有行，包括含 NULL 的；`count(col)` 只数 `col` 里非 NULL 的值；`sum`/`avg`/`min`/`max` 完全忽略 NULL。还有几十个（`stddev`、`string_agg`、`array_agg`、`bool_and`、`bool_or`、`jsonb_agg`……），套路都一样。

**本课要点：**
- `count(*)`、`count(col)`、`count(DISTINCT col)` 的区别
- 在数值和其他类型上用 `sum`、`avg`、`min`、`max`
- 聚合函数怎么处理 NULL
- 用 `string_agg` 和 `array_agg` 拼列表
- 用 `FILTER (WHERE ...)` 给单个聚合计条件

```sql
-- 基本计数
SELECT count(*) AS total_rows FROM fruits;
SELECT count(name) AS non_null_names FROM fruits;
SELECT count(DISTINCT name) AS unique_names FROM fruits;

-- 求和与平均
SELECT sum(id) AS sum_id, avg(id) AS avg_id, round(avg(id), 2) AS avg_round
FROM fruits;

-- min / max 也能用在文本、日期上
SELECT min(name) AS min_name, max(name) AS max_name FROM fruits;

-- 从一列拼出字符串或数组
SELECT string_agg(name, ', ' ORDER BY id) AS names_csv,
       array_agg(name ORDER BY id)         AS names_arr
FROM fruits;

-- FILTER：单个聚合自己的 WHERE，替代难看的 CASE WHEN 技巧
SELECT count(*) AS total,
       count(*) FILTER (WHERE id <= 3) AS low,
       count(*) FILTER (WHERE id > 3)  AS high,
       sum(id)  FILTER (WHERE id > 3)  AS high_sum
FROM fruits;
```

`count(*)` 就是行数 —— 快、清楚。`count(col)` 跳过 `col` 的 NULL，想问「有多少行的 `email` 非 NULL」时就该用它。`count(DISTINCT col)` 先去重再数；它更慢，因为必须把去重后的集合物化出来。

`sum` 返回总和，没有行时返回 NULL（不是 0 —— 有点意外，但这是标准）。`avg` 在没有行时返回 NULL；输入是整数时 `avg` 返回 `numeric`，因为整数平均值很少正好是整数。`min` 和 `max` 对任何可排序的类型都能用，包括文本和时间戳。

`string_agg` 和 `array_agg` 是 PostgreSQL 里「把值串起来」的聚合 —— 要渲染一个列表时正好用它。里面可选的 `ORDER BY` 决定拼接顺序；默认无序时顺序没有保证。

`FILTER (WHERE ...)` 是 SQL 标准里给单个聚合计条件的写法。它取代了老式的 `sum(CASE WHEN cond THEN x END)` —— 结果一样，清楚得多。

运行：

```bash
$ psql -f source/count-sum-avg.sql postgres
 total_rows
------------
          8
(1 row)
 ...
   names_csv
-----------------------------------------------------------
 apricot, blueberry, chestnut, damson, elderberry, fruit_1, fruit_2, fruit_3
(1 row)

 total | low | high | high_sum
-------+-----+------+----------
     8 |   3 |    5 |      315
(1 row)
```

**常见坑：**
- 零行的 `sum` 返回 `NULL` 而不是 `0`。需要 0 就写 `COALESCE(sum(x), 0)`。
- 整数列上的 `avg` 得到的是 `numeric`；想要规整的显示就套一层 `round`。
- `count(col)` 跳过 NULL 是特性，但初学者常被它绊住。`count(*)` 是行数，其余都是「非 NULL 计数」。
- 不带 `GROUP BY` 的聚合把整个结果压成一行。加了 `GROUP BY` 才是每组一行（下一课）。

**小技巧：** 一次扫描里把多个聚合和 `FILTER` 组合起来，能同时拿到一堆统计量。`SELECT count(*), count(*) FILTER (WHERE is_active), avg(amount) FILTER (WHERE status = 'paid'), max(created_at) FROM ...` 一次扫描，多个答案。

**动手试试：** 给 `fruits` 加一个 price 列：`ALTER TABLE fruits ADD COLUMN price numeric(10,2);`（再用 `UPDATE` 填些价格），然后对它跑 `sum`、`avg`、`min`、`max`。接着试 `SELECT string_agg(name, ', ' ORDER BY id DESC) FROM fruits;`，看顺序反过来。

源文件：[count-sum-avg.sql](../source/count-sum-avg.sql)

下一课：[GROUP BY](34-group-by.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
