# 从表里查询

`fruits` 现在有行了，可以读它们了。`SELECT *` 返回每一列；列出列名就只返回那些列，顺序按你写的来。不加 `ORDER BY` 结果是无序的 —— 即使今天看着有序，明天也未必。

**本课要点：**
- `SELECT * FROM table` 取所有列
- 选特定列，并控制它们在结果里的顺序
- 把 `SELECT` 与 `WHERE`、`ORDER BY` 组合
- 为什么 `SELECT *` 适合随手查，在应用代码里却危险
- 结果列名以及怎么覆盖它

```sql
-- 所有列。顺序与 CREATE TABLE 一致。
SELECT * FROM fruits ORDER BY id;

-- 指定列，按你列出的顺序
SELECT name, id FROM fruits ORDER BY id;

-- 给输出列改名
SELECT id AS fruit_id, name AS fruit_name FROM fruits ORDER BY id LIMIT 3;

-- 组合过滤与排序
SELECT id, name
FROM fruits
WHERE id BETWEEN 2 AND 4
ORDER BY name;

-- 数行数
SELECT count(*) AS total FROM fruits;
```

在跑过 `create-table.sql` 和 `insert.sql` 之后运行这些。`SELECT *` 按*物理*列顺序返回每一列。列出列名让你完全掌控结果的形状，当数据流向按位置映射列的应用代码时这一点很重要。`AS` 只改输出里的列名，表本身一点不动。

`*` 和运算符前后的空格是可选的；SQL 解析器对空白很宽松。超过两列的查询写成多行是正常且推荐的做法。

运行：

```bash
$ psql -f source/select-from-table.sql postgres
 id  |   name
-----+-----------
   1 | apple
   2 | banana
   3 | cherry
   4 | date
   5 | elderberry
 101 | fruit_1
 102 | fruit_2
 103 | fruit_3
(8 rows)

    name    | id
------------+-----
 apple      |   1
 banana     |   2
 ...
```

**常见坑：**
- `SELECT * FROM big_table;` 会把每一行的每一列都通过网络拉回来 —— 又慢又浪费。只列你真正需要的列。
- 输出列名不保证唯一。`SELECT id, id FROM fruits` 有两个都叫 `id` 的列 —— 应用驱动未必能优雅处理。
- 应用代码里优先写明确的列，别用 `SELECT *`。schema 加一列，`SELECT *` 的形状就变了，可能弄坏那些假设了列顺序或列数的代码。

**小技巧：** 探索数据时，psql 里用 `\x` 切换*扩展显示* —— 每行按列逐行打印。宽行这样读起来轻松得多。

**动手试试：** 跑 `SELECT * FROM fruits WHERE id > 100;`，只看生成的那些行。再跑 `SELECT name FROM fruits ORDER BY name;` 看按字母排的名字。然后试 `SELECT id || ': ' || name AS label FROM fruits;`，用 `||` 字符串拼接运算符拼出一个 label 列。

源文件：[select-from-table.sql](../source/select-from-table.sql)

下一课：[LIMIT 与 OFFSET](07-limit-offset.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
