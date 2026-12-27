# 表达式

*表达式*是 PostgreSQL 能求值成单个值的任何东西：字面量、列引用、算术运算、函数调用、`CASE`，甚至一个返回单值的 `SELECT`。表达式几乎能出现在任何地方 —— select 列表、`WHERE`、`ORDER BY`、`GROUP BY`、索引定义里。掌握表达式就是掌握 SQL。

**本课要点：**
- 算术、字符串和布尔表达式
- 在表达式里调用内置函数
- 在 `SELECT`、`WHERE`、`ORDER BY` 里使用表达式
- 用 `::` 和 `CAST(... AS ...)` 做类型转换
- 用 `AS` 给表达式结果命名

```sql
-- 算术与拼接
SELECT 10 + 2 AS sum, 10 * 2 AS product, 10 / 4 AS int_div, 10 / 4.0 AS real_div;
SELECT 'Hello ' || 'world' AS greeting;
SELECT 'fruit_' || 1 AS labeled;  -- || 里数字会被转成 text

-- 表达式里的函数调用
SELECT upper(name), length(name), name || ' (#' || id || ')' AS label
FROM fruits ORDER BY id LIMIT 3;

-- WHERE 里的表达式
SELECT * FROM fruits WHERE id * 2 > 4 ORDER BY id LIMIT 3;

-- ORDER BY 里的表达式
SELECT id, name FROM fruits ORDER BY length(name) DESC LIMIT 3;

-- 类型转换
SELECT '42'::integer AS to_int, 42::text AS to_text, '2024-01-15'::date AS to_date;
SELECT CAST(3.7 AS integer) AS rounded_down;  -- SQL 标准的 cast 语法
```

`||` 运算符拼接字符串。PostgreSQL 里只要有一边不是 text，就会被转成 text（所以 `'id_' || 5` 能用）。`+`、`-`、`*`、`/`、`%` 是常规算术运算符；记住整数除法是向零截断。

PostgreSQL 的类型转换有两种写法。`value::type` 是 PostgreSQL 特有的快捷写法，也是最常见的风格。`CAST(value AS type)` 是 SQL 标准写法，表达式复杂时读起来更清楚。两者编译出来的东西一样。

`WHERE` 和 `ORDER BY` 里的表达式对每个候选行都要算，这意味着那里的函数调用可能让索引用不上。`WHERE lower(email) = 'a@b.com'` 用不了 `email` 上的普通索引；它能用定义成 `CREATE INDEX ON users (lower(email))` 的*表达式索引*。

运行：

```bash
$ psql -f source/expressions.sql postgres
 sum | product | int_div | real_div
-----+---------+---------+----------
  12 |      20 |       2 |      2.5
(1 row)

   greeting
-------------
 Hello world
(1 row)
 ...
```

**常见坑：**
- 整数除法返回 `0`：`1 / 2` 是 `0`。转换一下：`1.0 / 2`、`1::numeric / 2`，或者干脆用 `numeric` 列。
- 转换解析不了的字符串 —— 例如 `'abc'::integer` 直接报错。相比 MySQL，PostgreSQL 对类型严格得多。
- `CASE` 的不同分支返回不同类型会引发类型不匹配错误；转成同一个类型。
- 运算符有优先级；`1 + 2 * 3` 是 `7`。拿不准就加括号。

**小技巧：** 一个表达式在同一条查询里用好几遍时，放进 CTE 或派生表只算一次，别重复写。PostgreSQL 够聪明，很多重复能折叠掉，但代码会干净些。

**动手试试：** 跑 `SELECT id, name, id || ': ' || name AS label FROM fruits ORDER BY id LIMIT 3;`。再试 `SELECT name FROM fruits WHERE length(name) > 5;`。然后做转换：`SELECT '3.14'::numeric * 2 AS doubled;`。

源文件：[expressions.sql](../source/expressions.sql)

下一课：[数值类型](11-numeric-types.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
