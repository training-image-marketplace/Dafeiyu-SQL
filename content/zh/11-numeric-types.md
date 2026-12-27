# 数值类型

PostgreSQL 有三族数值类型：整数、精确小数和浮点。各有各的用处。整数又快又紧凑，适合计数器和 ID。`numeric`（也写作 `decimal`）提供精确算术 —— 处理金额时离不开。浮点（`real`、`double precision`）又快又小，但会产生微小的舍入误差，不该用来存货币。

**本课要点：**
- 整数族：`smallint`、`integer`、`bigint`
- 精确小数：`numeric(p, s)` 与不限精度的 `numeric`
- 浮点：`real`、`double precision`
- 精度（precision）与标度（scale）怎么起作用
- 什么场景该用哪种类型

```sql
-- 整数族
SELECT 1::smallint AS s, 1::integer AS i, 1000000::bigint AS b;

-- 取值范围（smallint -32768..32767，integer -21 亿..21 亿，bigint 非常大）
SELECT pg_typeof(1) AS literal_int_type;  -- 默认就是 'integer'

-- 精确小数：numeric(precision, scale)
-- precision = 总位数，scale = 小数点后的位数
SELECT 3.14::numeric(4, 2) AS pi, 12345.67::numeric(7, 2) AS money;

-- 不限精度的 numeric 按完整精度存储任意数字
SELECT '0.1'::numeric + '0.2'::numeric AS exact;  -- 精确等于 0.3

-- 浮点是近似的，但快
SELECT 0.1::double precision + 0.2::double precision AS approximate;  -- 0.30000000000000004

-- 常用的生成函数
SELECT generate_series(1, 5) AS n;
```

`integer` 是默认的整数类型，`1` 解析出来就是它。可能超过 20 亿时（大表的行数、毫秒级时间戳等）就换成 `bigint`。`smallint` 很少值得用 —— 省下的存储微乎其微，却要冒静默溢出的风险。

`numeric(p, s)` 表示*最多* `p` 位数字，其中 `s` 位在小数点后。`numeric(10, 2)` 能存 `-99,999,999.99` 到 `99,999,999.99` 之间的值。不设边界的 `numeric`（不写 `p`、`s`）接受任意精度的数字 —— 比定长整数慢，但精确。货币、实验测量，以及任何不能容忍舍入误差的地方都用它。

`real`（4 字节，约 6 位有效数字）和 `double precision`（8 字节，约 15 位有效数字）是 IEEE 754 浮点。它们又快又小，但 `0.1 + 0.2` 并不精确等于 `0.3`。物理测量、ML 特征、可以容忍不精确的统计聚合用它们。

运行：

```bash
$ psql -f source/numeric-types.sql postgres
 s | i |    b
---+---+---------
 1 | 1 | 1000000
(1 row)
 ...
 exact
-------
 0.3
(1 row)

   approximate
------------------
 0.30000000000000004
(1 row)
```

**常见坑：**
- 用 `double precision` 存钱 —— 迟早会被分位的舍入咬到。用 `numeric(p, 2)`（或不限精度的 `numeric`），让数据库做精确运算。
- 大表的 ID 列用 `integer` —— 会撞上 21 亿的上限。预期会长大的主键默认用 `bigint`。
- 转换含非数字字符的字符串：`'$5'::numeric` 直接报错。先清掉再转。
- 整数相除后惊讶：`7 / 2` 是 `3`，不是 `3.5`。要转换：`7::numeric / 2`。

**小技巧：** `pg_typeof(expression)` 返回推断出的类型 —— 拿不准时很好用。比如 `SELECT pg_typeof(1 / 2);` 返回 `integer`，而 `SELECT pg_typeof(1.0 / 2);` 返回 `numeric`。

**动手试试：** 建一张小表，一个 `integer` 的 id 列加一个 `numeric(10, 2)` 的 price 列，然后插入并查看：`CREATE TEMP TABLE p(id integer, price numeric(10,2)); INSERT INTO p VALUES (1, 9.99), (2, 1234.5); SELECT * FROM p;`。再看看 `SELECT 0.1::real + 0.2::real;` 会给出什么。

源文件：[numeric-types.sql](../source/numeric-types.sql)

下一课：[文本类型](12-text-types.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
