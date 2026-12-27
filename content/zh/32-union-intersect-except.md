# 集合运算

集合运算把两个结果集按行合并。三者都要求两侧的查询返回相同数量的列，且类型兼容。`UNION` 返回出现在任意一侧的行（去重）。`INTERSECT` 返回两侧都有的行。`EXCEPT` 返回在第一个查询里、不在第二个查询里的行。每个都有一个 `ALL` 变体，保留重复行，而且因为没有去重步骤，速度更快。

**本课要点：**
- `UNION` 与 `UNION ALL` 的区别，各自什么时候用
- `INTERSECT` 和 `INTERSECT ALL`
- `EXCEPT` 和 `EXCEPT ALL`
- 组合多个集合运算，优先级怎么算
- 性能：`UNION ALL` 什么时候明显更快

```sql
-- UNION 会去掉合并结果里的重复行
SELECT 1 AS n UNION SELECT 2 UNION SELECT 1;

-- UNION ALL 保留重复行（更便宜，不用排序/哈希）
SELECT 1 AS n UNION ALL SELECT 1 UNION ALL SELECT 2;

-- INTERSECT：两侧都有的行
SELECT id FROM fruits WHERE id <= 3
INTERSECT
SELECT id FROM fruits WHERE id >= 2;

-- EXCEPT：在第一个查询里、不在第二个里的行
SELECT id FROM fruits WHERE id <= 4
EXCEPT
SELECT id FROM fruits WHERE id >= 3;

-- 求值顺序：INTERSECT 比 UNION / EXCEPT 结合得更紧。
-- 用括号把意图写明确：
(SELECT id FROM fruits WHERE id < 5)
UNION
(SELECT id FROM fruits WHERE id > 100);

-- ORDER BY 作用在合并后的结果上；列可以按位置或别名引用
SELECT id AS n FROM fruits WHERE id < 3
UNION
SELECT id     FROM fruits WHERE id > 100
ORDER BY n;
```

`UNION` 靠对整行排序或哈希来去重 —— 这份开销是实打实的，在 `EXPLAIN` 里看得见。如果确定两侧输入不会重复（比如谓词互斥），优先用 `UNION ALL`。大查询上差别可以很可观。

`INTERSECT` 和 `EXCEPT` 在业务代码里不常见，但做分析很好用：「既点了 A 又点了 B 的用户」「在目录 A 里、不在目录 B 里的商品」。

集合运算是*行的集合*运算。各输入的列类型必须对得上 —— `int` 和 `text` 不能直接 `UNION`。结果列名取第一个查询的列名。

运行（需要 `fruits`）：

```bash
$ psql -f source/union-intersect-except.sql postgres
 n
---
 1
 2
(2 rows)

 n
---
 1
 1
 2
(3 rows)
 ...
```

**常见坑：**
- 在不可能产生重复的查询上用 `UNION` 而不是 `UNION ALL`，白白把 CPU 花在去重上。除非重复真有可能出现且你不想要，否则选 `UNION ALL`。
- 列数或类型不对齐：`SELECT id, name FROM t UNION SELECT id FROM t2` 会报错。用 `NULL::text` 补位，或把列对齐。
- 集合运算后的 `ORDER BY` 指的是*合并后*的结果，不能用带表名的列引用。用位置（`ORDER BY 1`）或第一个查询里的别名。
- `EXCEPT` 对 NULL 敏感：它把两个 NULL 当成相等（和 `DISTINCT` 一样），所以左边是 NULL、右边也是 NULL 的行会被去掉。这通常正是你要的 —— 但值得记一笔。

**小技巧：** 当你写出一串 `SELECT ... WHERE x = 1 UNION ALL SELECT ... WHERE x = 2 UNION ALL ...` 时，先想想一个 `WHERE x IN (1, 2, 3)` 是不是就够了。集合运算适合那些确实不同、结果又需要拼在一起的查询。

**动手试试：** 从 fruits 写两个带不同 `WHERE` 的 `SELECT`，用 `UNION` 合起来。再改成 `UNION ALL`，看重复行数怎么变（如果有变化）。然后在这两个查询之间试 `INTERSECT` 和 `EXCEPT`。

源文件：[union-intersect-except.sql](../source/union-intersect-except.sql)

下一课：[COUNT、SUM、AVG](33-count-sum-avg.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
