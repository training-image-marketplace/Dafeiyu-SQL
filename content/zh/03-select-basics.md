# SELECT 基础

`SELECT` 是 SQL 的核心 —— 读数据就靠它。最简单的形式是 `SELECT expression`，不带 `FROM`，它把表达式算出来返回一行。更常见的写法 `SELECT columns FROM table` 对表中每一行匹配的记录返回一行。不管哪种，结果都是一个*关系*：行和列，列名可以用 `AS` 改。

**本课要点：**
- 用字面量和表达式写 `SELECT`（不需要表）
- 用 `AS` 给结果列命名
- 一次查询里选多个列
- 从系统目录表里读数据
- 列别名与表别名的区别

```sql
-- 字面量和表达式：不需要 FROM
SELECT 1 AS one;
SELECT 2 + 3 AS sum, 10 / 4 AS quotient, 10 / 4.0 AS real_quotient;
SELECT 'hello' AS greeting, length('hello') AS chars;

-- 一行里多个列
SELECT 1 AS a, 2 AS b, 'x' AS c;

-- 从表里读（这里是一张系统目录表）
SELECT relname, relkind
FROM pg_class
WHERE relname = 'pg_database'
LIMIT 1;
```

每条 `SELECT` 产生一个结果集。`AS column_name` 给输出列改名 —— 不写的话，PostgreSQL 会给字面量编个 `?column?` 之类的名字，或者直接用源列名。算术那一行值得多看一眼：`10 / 4` 返回整数 `2`，因为两边都是整数；`10 / 4.0` 返回 `2.5`，因为有一边是 numeric，整数除法不适用。算平均值和比率时这个坑特别常见。

`pg_class` 是列出*关系*的系统目录 —— 表、索引、视图、序列、物化视图等等。`relkind` 列区分它们的种类（`r` = 普通表，`i` = 索引，`v` = 视图，`m` = 物化视图，`S` = 序列）。查系统目录是值得养成的习惯；schema 里的一切在那里都看得见。

运行：

```bash
$ psql -f source/select-basics.sql postgres
 one
-----
   1
(1 row)

 sum | quotient | real_quotient
-----+----------+---------------
   5 |        2 |            2.5
(1 row)

 greeting | chars
----------+-------
 hello    |     5
(1 row)

 a | b | c
---+---+---
 1 | 2 | x
(1 row)

   relname   | relkind
-------------+---------
 pg_database | r
(1 row)
```

**常见坑：**
- 表达式上忘了写 `AS`：`SELECT count(*)` 没问题，但 `SELECT count(*) FROM ... WHERE total > 0 GROUP BY id` 不写 `AS order_count` 就没法读。派生列一律起别名。
- 整数除法：`1 / 2` 返回 `0`。把一边转成别的类型：`1::numeric / 2`，或者 `1.0 / 2`。
- 双引号与单引号：`'hello'` 是字符串字面量；`"hello"` 是标识符（列名或表名）。搞混是 SQL 初学者最常见的错误之一。

**小技巧：** 各种列可以随意混用：`SELECT id, name, id * 2 AS doubled, current_timestamp AS fetched_at FROM fruits;` 完全没问题。结果列按写的顺序求值，名字取别名。

**动手试试：** 跑 `SELECT 10 * 2 AS twenty;`。再跑 `SELECT relname FROM pg_class WHERE relkind = 'r' LIMIT 5;`，看看库里五张表的名字。在 `relname` 后面加上 `, relkind` 观察差别。

源文件：[select-basics.sql](../source/select-basics.sql)

下一课：[WHERE](04-where.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
