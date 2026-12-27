# 数组与枚举

还有两个 PostgreSQL 特有、值得早点认识的类型。数组让任意列装下同类型的值组成的有序列表 —— 当一对多关系窄到用单独的表显得过度设计时，它往往是对的（帖子上的标签、用户身上的角色名）。`ENUM` 类型给列一组封闭的具名取值，由数据库强制，存储也紧凑。两者都不是标准 SQL，但支持得很好，真实世界的 Postgres 应用里用得很多。

**本课要点：**
- 声明与查询数组列
- 数组字面量、下标（从 1 开始）和常用函数
- 作用在数组上的 `ANY` / `ALL` 运算符
- 定义和使用 `ENUM` 类型
- 什么时候数组/枚举合适，什么时候该另建一张表

```sql
-- 数组：任何类型后面加 [] 就变成数组
DROP TABLE IF EXISTS posts_example;
CREATE TABLE posts_example (
  id   integer PRIMARY KEY,
  title text,
  tags  text[]                  -- text 的数组
);

INSERT INTO posts_example VALUES
  (1, 'Hello', ARRAY['intro', 'meta']),
  (2, 'SQL tips', '{tips, postgres}'),   -- 简写的字面量
  (3, 'Untagged', ARRAY[]::text[]);

-- 下标（从 1 开始！）与长度
SELECT id, title, tags[1] AS first_tag, array_length(tags, 1) AS tag_count
FROM posts_example
ORDER BY id;

-- ANY：数组里只要有一个元素等于 'tips' 这一行就匹配
SELECT id, title FROM posts_example WHERE 'tips' = ANY(tags);

-- 数组包含：@> 表示「左边包含右边的所有元素」
SELECT id, title FROM posts_example WHERE tags @> ARRAY['postgres'];

-- ENUM：一组固定允许值的自定义类型
DROP TABLE IF EXISTS tickets_example;
DROP TYPE  IF EXISTS ticket_status;
CREATE TYPE ticket_status AS ENUM ('open', 'in_progress', 'closed');

CREATE TABLE tickets_example (
  id     integer PRIMARY KEY,
  title  text,
  status ticket_status NOT NULL DEFAULT 'open'
);
INSERT INTO tickets_example (id, title, status) VALUES (1, 'Bug 1', 'open'), (2, 'Bug 2', 'closed');

SELECT * FROM tickets_example ORDER BY id;
```

PostgreSQL 里的数组是一等公民：能下标访问，能用在 `WHERE` 里，能用 `ARRAY[]` 构造，能用 `unnest()` 展开成行，也能用 `@>`、`<@`、`&&`（重叠）做包含查询。它们紧凑地内联存储（特别大的会进 TOAST）。

最重要的怪点：**数组下标从 1 开始**，不是 0。`tags[1]` 才是第一个元素。字面量写法 `'{a, b, c}'` 是字符串式的简写；`ARRAY['a', 'b', 'c']` 是构造器 —— 两者产出同样的值。

当你有一组已知的少量取值、且希望由数据库强制时，`ENUM` 非常好用（`'open' | 'in_progress' | 'closed'`、`'small' | 'medium' | 'large'`）。无论标签多长都占 4 字节，排序按*声明顺序*而不是字母序 —— 对 `'open' < 'in_progress' < 'closed'` 这种天然顺序的状态流很合适。

运行：

```bash
$ psql -f source/arrays-and-enum.sql postgres
DROP TABLE
CREATE TABLE
INSERT 0 3
 id |  title   | first_tag | tag_count
----+----------+-----------+-----------
  1 | Hello    | intro     |         2
  2 | SQL tips | tips      |         2
  3 | Untagged |           |
(3 rows)
 ...
```

**常见坑：**
- 从 1 开始的下标会绊倒来自其他任何语言的开发者。`tags[0]` 是 `NULL`，不报错。
- 改 ENUM（加一个取值）需要 `ALTER TYPE`；*删*一个取值基本上只能重建类型。取值集合经常变的，还是用一张被外键引用的小查找表。
- 数组看起来很诱人，好像「我只是需要一个列表」—— 但你只要需要按元素查询、连接、排序或逐个约束，用带外键的独立表几乎总是更干净。当元素是*行的一部分*而不是独立实体时，才用数组。
- `tag = 'x'` 在数组列上不起作用 —— 用 `'x' = ANY(tag)` 或 `tag @> ARRAY['x']`。

**小技巧：** 用 GIN 给数组建索引：`CREATE INDEX ON posts_example USING gin (tags);` 让 `tags` 列上的 `@>`、`<@`、`&&` 查询变快。没有它，这些查询会扫全表。

**动手试试：** 插一行 `tags = ARRAY['intro','postgres','tips']`，然后跑 `SELECT id, tag FROM posts_example, unnest(tags) AS tag;` 把每个标签展开成单独一行。用 `ALTER TYPE ticket_status ADD VALUE 'reopened';` 加一个 ENUM 取值，再插一条状态为该值的工单。

源文件：[arrays-and-enum.sql](../source/arrays-and-enum.sql)

下一课：[列类型与约束](17-column-types-and-constraints.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
