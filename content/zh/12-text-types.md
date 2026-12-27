# 文本类型

PostgreSQL 有三种字符类型：`text`（不限长度）、`varchar(n)`（最长 `n` 个字符）和 `char(n)`（固定 `n` 个字符，用空格补齐）。几乎所有场景 `text` 都是对的选择。PostgreSQL 的 `text` 和 `varchar` 性能*完全一样* —— 不像 MySQL，除非你想让数据库强制一个上限，否则限制长度没有任何好处。

**本课要点：**
- 三种文本类型，各自什么时候合适
- 为什么 PostgreSQL 里默认用 `text`
- 长度函数：`length`、`char_length`、`octet_length`
- collation（排序规则）基础 —— 文本如何排序与比较
- 编码：PostgreSQL 按数据库的编码（通常是 UTF-8）存文本

```sql
-- text：不限长度，推荐的默认选择
SELECT 'hello'::text AS t, length('hello'::text) AS chars;

-- varchar(n)：与 text 相同，但强制最大长度
SELECT 'hi'::varchar(10) AS v, length('hi'::varchar(10)) AS chars;

-- char(n)：定长，用空格补齐
SELECT 'ab'::char(5) AS c, length('ab'::char(5)) AS chars, '|' || 'ab'::char(5) || '|' AS padded;

-- 多字节文本上 char_length 与 octet_length 的差别
SELECT char_length('café') AS chars, octet_length('café') AS bytes;

-- 感受一下 collation：大小写敏感与大小写不敏感的排序
SELECT * FROM (VALUES ('apple'), ('Banana'), ('cherry')) AS t(name)
ORDER BY name COLLATE "C";
```

`text` 是主力。它能存任意长度的字符串，大多数应用列都该用它。内部实现上，PostgreSQL 存 `text` 和 `varchar` 的方式相同 —— 大值走 TOAST（The Oversized Attribute Storage Technique，超大属性存储技术），让主表保持紧凑。

`varchar(n)` 就是带长度检查的 `text`。只有确实需要限制长度时才用（比如要对接一个要求长度的系统）。不写长度的 `varchar` 完全等同于 `text`。

`char(n)` 是历史上的定宽类型。存储时把值用空格补到 `n` 长，某些操作里又会把空格裁掉 —— 于是就有了意外。除非有非常具体的理由（比如对接要求定长编码的系统），别用 `char(n)`。

运行：

```bash
$ psql -f source/text-types.sql postgres
   t   | chars
-------+-------
 hello |     5
(1 row)

 v  | chars
----+-------
 hi |     2
(1 row)

   c   | chars |  padded
-------+-------+----------
 ab    |     5 | |ab   |
(1 row)
 ...
```

**常见坑：**
- 出于习惯选 `varchar(255)`：它在 PostgreSQL 里没有任何用处。用 `text`。如果应用需要限制长度，在应用层强制，或用 `CHECK` 约束。
- `char(n)` 的补空格会悄悄改掉你的值。`'foo'::char(10)` 存下来是 `'foo       '`。
- 多字节字符：`length('café')` 返回 4（字符数），但 `octet_length` 返回 5（UTF-8 下的字节数）。问什么问题就用什么函数。
- 排序比较依赖数据库的 `LC_COLLATE`。想要按字节序排序（通常更快，也更可预期），用 `COLLATE "C"`。

**小技巧：** 大小写不敏感的文本列可以用 `citext` 扩展（`CREATE EXTENSION citext`）—— 它让 `=` 和 `LIKE` 在列这一级就大小写不敏感，查询里不必到处套 `LOWER()`。

**动手试试：** 比较长度：`SELECT length('x'::text), length('x'::char(3));`。第二个是 3，因为 `char(3)` 会补齐。再试 `SELECT 'foo   '::char(6) = 'foo'::char(3);` —— 结果是 `true`，因为 `char` 的比较会忽略尾部空格。

源文件：[text-types.sql](../source/text-types.sql)

下一课：[布尔与日期](13-boolean-and-dates.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
