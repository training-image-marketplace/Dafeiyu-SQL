# NULL

`NULL` 是 SQL 用来表示*未知*或*缺失*的标记。它不是 0，不是空字符串，也不等于任何东西 —— 连另一个 `NULL` 都不等于。这套三值逻辑（真、假、未知）制造的 SQL bug 比任何其他特性都多，但规则本身很简单，知道就没事。

**本课要点：**
- `NULL` 代表什么
- 用 `IS NULL` / `IS NOT NULL` 判断
- `NULL` 怎么在表达式和比较里传播
- `NULL` 在 `AND`/`OR` 里的行为（三值逻辑）
- 用 `COALESCE` 和 `NULLIF` 把 `NULL` 换掉

```sql
-- NULL 表示缺失/未知
SELECT 1 AS a, NULL AS b;

-- = NULL 的结果还是 NULL（不是 true），所以这一句返回 0 行
SELECT * FROM (VALUES (1, NULL)) AS t(id, name) WHERE name = NULL;

-- IS NULL / IS NOT NULL 才是正确的判断方式
SELECT * FROM (VALUES (1, NULL)) AS t(id, name) WHERE name IS NULL;
SELECT * FROM (VALUES (1, 'x')) AS t(id, name) WHERE name IS NOT NULL;

-- 任何算术运算碰上 NULL 都是 NULL
SELECT 1 + NULL AS one_plus_null, 'a' || NULL AS concat_null;

-- COALESCE 返回第一个非 NULL 的参数
SELECT COALESCE(NULL, NULL, 'default') AS coalesced;

-- NULLIF 在两个参数相等时返回 NULL，否则返回第一个
SELECT NULLIF(0, 0) AS hides_zero, NULLIF(5, 0) AS keeps_five;

-- 三值逻辑
SELECT (TRUE AND NULL) AS t_and_n, (TRUE OR NULL) AS t_or_n, (FALSE AND NULL) AS f_and_n;
```

`= NULL` 不起作用，是因为这个比较算出来的结果是 `NULL`，而 `NULL` 不等于 `TRUE`，于是 `WHERE` 把这行丢掉。`<>`、`<`、`>`、`IN`、`BETWEEN` 等等全都一样 —— 只要有一边是 `NULL`，几乎所有运算符都返回 `NULL`。例外是 `IS NULL`、`IS NOT NULL`、`IS DISTINCT FROM` 和 `IS NOT DISTINCT FROM`（后两个是「认识 NULL」版本的 `<>` 和 `=`）。

`COALESCE(a, b, c)` 返回第一个非 NULL 的参数，这是给默认值的标准写法：`COALESCE(nickname, first_name, 'Anonymous')`。`NULLIF(a, b)` 在 `a = b` 时返回 NULL，用来把哨兵值还原成 NULL 很方便（比如 `NULLIF(comment, '')`）。

三值逻辑的真值表很短，值得背下来：`TRUE OR NULL` 是 `TRUE`（已知至少一边为真），但 `TRUE AND NULL` 是 `NULL`（另一边不知道）。`FALSE AND NULL` 是 `FALSE`（一边假就够了），`FALSE OR NULL` 是 `NULL`。

运行：

```bash
$ psql -f source/nulls.sql postgres
 a | b
---+---
 1 |
(1 row)
 ...
```

**常见坑：**
- 忘了聚合函数会*跳过* NULL：`SUM`、`AVG`、`MIN`、`MAX`、`COUNT(col)` 都忽略 NULL 输入，而 `COUNT(*)` 会数上带 NULL 的行。
- 只要子查询返回一个 NULL，`NOT IN (subquery)` 就变成空结果 —— 因为 `x <> NULL` 是 `NULL`。优先用 `NOT EXISTS`。
- 两个 NULL 在 `<>` 下是「不同」，在 `DISTINCT` 下却是「相同」。标准自己在两处做了不同选择 —— 是的，很绕。
- 默认排序：`ORDER BY col ASC` 把 NULL 放最后，`DESC` 把它们放最前。要可预期的行为就写明 `NULLS FIRST`/`NULLS LAST`。

**小技巧：** 真需要「认识 NULL」的相等比较时用 `IS NOT DISTINCT FROM`。比如 `WHERE a IS NOT DISTINCT FROM b`，在两边相等或都为 NULL 时都为真。

**动手试试：** 先跑 `SELECT 1 = NULL;`，再跑 `SELECT 1 IS NOT NULL;`，然后跑 `SELECT NULL IS NOT DISTINCT FROM NULL;`，看看答案差在哪。再试 `SELECT count(*) AS rows, count(b) AS non_null_b FROM (VALUES (1, NULL), (2, 'x')) AS t(a, b);`。

源文件：[nulls.sql](../source/nulls.sql)

下一课：[表达式](10-expressions.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
