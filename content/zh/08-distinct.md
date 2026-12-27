# DISTINCT 去重

`DISTINCT` 去掉结果集里的重复行。判断重复看的是 SELECT 出来的整行 —— `DISTINCT a, b` 意思是「`(a, b)` 的不同组合」，不是「不同的 `a`，然后随便取一个 `b`」。PostgreSQL 还提供了一个更强的兄弟 `DISTINCT ON (expr)`，它对 `expr` 的每个不同取值保留一行 —— 用来做「每个 Y 里最新的那条 X」正合适。

**本课要点：**
- 用 `DISTINCT` 消除重复
- `DISTINCT` 如何作用于 SELECT 列表里的所有列
- PostgreSQL 特有的 `DISTINCT ON (expr)`
- `DISTINCT` 怎么看待 NULL
- 什么时候该改用 `GROUP BY`

```sql
-- 某列的不重复值
SELECT DISTINCT name FROM fruits ORDER BY name LIMIT 5;

-- 多列的不同组合
SELECT DISTINCT id, name FROM fruits ORDER BY id LIMIT 3;

-- DISTINCT ON：每个不同表达式值保留一行。
-- 这里：名字首字母各保留一行，取最小的 id。
SELECT DISTINCT ON (substring(name, 1, 1)) substring(name, 1, 1) AS letter, id, name
FROM fruits
ORDER BY substring(name, 1, 1), id;

-- DISTINCT 把 NULL 当作一个值
SELECT DISTINCT n FROM (VALUES (1), (NULL), (NULL), (2)) AS t(n) ORDER BY n;
```

`fruits` 里每个名字本来就唯一，所以 `DISTINCT name` 返回的行和 `SELECT name` 一样。多列时，两行要算重复，`DISTINCT` 要求列出的*所有*值都相同。

`DISTINCT ON (substring(name, 1, 1))` 是 PostgreSQL 做「每组第一行」查询的绝活。`ON (...)` 里的表达式定义分组；`ORDER BY` 决定每组保留哪一行（排序后的第一行）。窍门是 `ON` 里的表达式必须出现在 `ORDER BY` 开头 —— 否则 PostgreSQL 无法保证你说的「第一行」是哪一行。

NULL 的处理上，`DISTINCT` 认为两个 NULL 相等 —— 考虑到 `NULL = NULL` 是未知，这有点反直觉，但标准就是这么要求的。

运行：

```bash
$ psql -f source/distinct.sql postgres
    name
------------
 apple
 banana
 cherry
 date
 elderberry
(5 rows)
 ...
```

**常见坑：**
- `SELECT DISTINCT a, b FROM t` *不*等于 `SELECT DISTINCT a, (b) FROM t`，也不等于「`a` 的不同值，随便取个 `b`」。它对 `(a, b)` 配对去重。
- `DISTINCT` 和 `ORDER BY` 会互相牵扯：`ORDER BY` 里任何不在 `DISTINCT` 列表中的列都会报错（你不能按一个在每个去重组里可能有多个值的表达式排序）。
- `DISTINCT ON` 不是标准 SQL。需要可移植的代码应该改用窗口函数（`ROW_NUMBER() OVER (PARTITION BY ...)`）—— 后面的课程会讲。
- 大表上 `SELECT DISTINCT` 会强制排序或哈希；如果你只想知道「有没有重复」，用 `GROUP BY ... HAVING COUNT(*) > 1` 或聚合更快。

**小技巧：** `count(DISTINCT col)` 数 `col` 里不重复的非 NULL 值。它比 `count(*)` 慢，因为必须去重，但不用子查询就能回答「有多少个不同的 X」。

**动手试试：** 插一行已经存在的名字（例如 `INSERT INTO fruits (id, name) VALUES (10, 'apple');`），然后跑 `SELECT DISTINCT name FROM fruits ORDER BY name;` —— 行数应该不变。再用 `DISTINCT ON (name)` 让每个名字保留*最大*的 id（提示：`ORDER BY name, id DESC`）。

源文件：[distinct.sql](../source/distinct.sql)

下一课：[NULL](09-nulls.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
