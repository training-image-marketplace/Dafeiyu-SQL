# 字符串与数值函数

PostgreSQL 自带几百个内置函数。字符串和数学这两族覆盖了日常绝大多数需求：大小写转换、填充、去空白、切分、替换、哈希；取整、绝对值、取模、幂、随机。把常用的用熟，你会一直用到它们。

**本课要点：**
- 常用字符串函数：`upper`、`lower`、`length`、`substring`、`position`、`trim`、`replace`、`split_part`
- 用 `||` 和 `concat` 拼接字符串
- 正则：`~`、`~*`、`regexp_replace`、`regexp_match`
- 常用数值函数：`abs`、`round`、`ceil`、`floor`、`mod`、`power`、`random`
- 用 `\df` 元命令去发现更多

```sql
-- 大小写与长度
SELECT upper('hello') AS u, lower('HELLO') AS l, length('hello') AS len;

-- substring：SQL 语法与函数语法
SELECT substring('postgresql' FROM 1 FOR 8) AS sql_form,
       substring('postgresql', 1, 8)        AS fn_form;

-- position：下标从 1 开始，找不到返回 0
SELECT position('gre' IN 'postgresql') AS pos;

-- trim 与 replace
SELECT trim('  hi  ')                         AS trimmed,
       trim(both '/' FROM '/path/to/file/')   AS path_trim,
       replace('a-b-c', '-', '.')             AS replaced;

-- 切分
SELECT split_part('a.b.c.d', '.', 2)                  AS second_part,
       string_to_array('a,b,c', ',')                  AS as_array;

-- 拼接：|| 与 concat。concat 容忍 NULL，|| 不容忍。
SELECT 'a' || NULL AS pipe_null,
       concat('a', NULL, 'b') AS concat_null;

-- 正则：~ 匹配，~* 忽略大小写
SELECT 'PostgreSQL' ~ 'gres' AS match,
       'PostgreSQL' ~* 'POSTGRE' AS imatch,
       regexp_replace('a1b2c3', '[0-9]', '#', 'g') AS no_digits;

-- 数值：abs、round、ceil、floor、mod、power、random
SELECT abs(-5)                AS a,
       round(3.14159, 2)      AS r,
       ceil(2.1)              AS c,
       floor(2.9)             AS f,
       mod(10, 3)             AS m,
       power(2, 10)           AS p,
       round((random() * 100)::numeric, 2) AS rand;
```

`substring` 有两种写法：SQL 标准的 `substring(str FROM start FOR n)` 和函数调用式的 `substring(str, start, n)`。两者下标都从 1 开始。

`concat` 和 `||` 对 NULL 的处理不同：`'a' || NULL` 是 NULL（任何一边是 NULL，整个表达式就是 NULL），而 `concat('a', NULL, 'b')` 返回 `'ab'` —— `concat` 把 NULL 当空字符串。想要哪种行为，就明确选哪种。

正则运算符 `~` 和 `~*` 是匹配的简写。`regexp_replace(text, pattern, replacement [, flags])` 是做替换的主力；`'g'` 标志表示「替换所有匹配」（默认只替换第一处）。`regexp_match` 返回捕获到的分组。

数值函数基本看名字就懂。`random()` 返回 `[0, 1)` 内的 `double precision`；乘一乘再转型就能得到想要的区间。要密码学安全的随机数，用 `pgcrypto` 的 `gen_random_bytes`。

运行：

```bash
$ psql -f source/string-and-numeric-functions.sql postgres
   u   |   l   | len
-------+-------+-----
 HELLO | hello |   5
(1 row)
 ...
```

**常见坑：**
- 把 `substring` 的下标当成从 0 开始（很多语言如此）—— PostgreSQL 从 1 开始。
- `replace` 是字面量替换，不是正则。要正则就用 `regexp_replace`。
- `random()` *不是*密码学安全的。安全敏感的场景用 `pgcrypto` 的 `gen_random_bytes`。
- `length` 数字符，`octet_length` 数字节。多字节文本（UTF-8）下两者不一样。
- `round()` 的行为取决于参数类型：`numeric` 四舍五入（远离零），`round(0.5)` 是 `1`、`round(2.5)` 是 `3`；`float8` 才是银行家舍入（向偶数取），`round(0.5::float8)` 是 `0`、`round(2.5::float8)` 是 `2`。要可预期的结果，先把值转成 `numeric`。

**小技巧：** 交互式 psql 里，`\df *upper*` 列出名字含 upper 的所有函数。`\df+ upper` 显示源码与属主。发现有哪些函数可用的好办法。

**动手试试：** 拼个标签：`SELECT upper(name) || ' [' || length(name) || ']' FROM fruits;`。把平均值都取整：`SELECT customer_id, round(avg(total), 2) FROM orders_example GROUP BY customer_id;`。用正则找以元音开头的名字：`SELECT name FROM fruits WHERE name ~* '^[aeiou]';`。

源文件：[string-and-numeric-functions.sql](../source/string-and-numeric-functions.sql)

下一课：[日期函数与 COALESCE](41-date-functions-and-coalesce.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
