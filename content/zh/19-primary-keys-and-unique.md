# 主键与唯一约束

主键（primary key）唯一标识一行。每张表都该有一个 —— 它给索引、JOIN、外键和应用代码提供了一个稳定的抓手。一张表最多一个主键（可以跨多列）。`UNIQUE` 是更通用的「这里不许重复」约束；一张表可以有多个 `UNIQUE`，而且它们可以包含可空的列。

**本课要点：**
- `PRIMARY KEY` 与 `UNIQUE` 的区别
- 单列主键与复合（多列）主键
- 代理键（自动生成的 `id`）与自然键（比如 email）
- `UNIQUE` 怎么对待 `NULL`（每个 NULL 都不同，除非 `NULLS NOT DISTINCT`）
- 主键 / `UNIQUE` 自动建的那个索引

```sql
DROP TABLE IF EXISTS users_example;

-- 行内主键 + 唯一约束
CREATE TABLE users_example (
  id    integer PRIMARY KEY,
  email text UNIQUE NOT NULL,
  name  text NOT NULL
);

INSERT INTO users_example (id, email, name) VALUES
  (1, 'alice@example.com', 'Alice'),
  (2, 'bob@example.com',   'Bob');

SELECT * FROM users_example ORDER BY id;

-- 复合主键（跨两列）
DROP TABLE IF EXISTS enrollments_example;
CREATE TABLE enrollments_example (
  student_id integer,
  course_id  integer,
  enrolled_at timestamptz NOT NULL DEFAULT current_timestamp,
  PRIMARY KEY (student_id, course_id)
);

INSERT INTO enrollments_example (student_id, course_id) VALUES (1, 100), (1, 200), (2, 100);
SELECT * FROM enrollments_example ORDER BY student_id, course_id;

-- 看约束建出来的索引
SELECT indexname, indexdef
FROM pg_indexes
WHERE tablename IN ('users_example', 'enrollments_example')
ORDER BY indexname;
```

主键等于 `NOT NULL` 加 `UNIQUE`，并建一个 B-tree 索引。PostgreSQL 用主键索引做 JOIN、做 `WHERE id = ?` 查找，也把它当作外键里那一行的天然标识。设计良好的表都有主键。

`UNIQUE` 是更灵活的那个。一张表可以有多个唯一约束 —— `UNIQUE (email)`、`UNIQUE (handle)`。`UNIQUE` 约束允许 NULL 值；按标准，NULL *与任何其他 NULL 都不同*，所以同一个唯一列里可以有多行 NULL。从 PostgreSQL 15 起，如果你希望 NULL 也算重复，可以用 `UNIQUE NULLS NOT DISTINCT` 覆盖这个行为。

复合键（`PRIMARY KEY (a, b)`）在表示多对多关系的*连接表*里很常见（一个学生选多门课；一门课有多个学生；这个配对是唯一的）。

运行：

```bash
$ psql -f source/primary-keys-and-unique.sql postgres
DROP TABLE
CREATE TABLE
INSERT 0 2
 id |       email       | name
----+-------------------+-------
  1 | alice@example.com | Alice
  2 | bob@example.com   | Bob
(2 rows)
 ...
```

**常见坑：**
- 允许 NULL 的 `UNIQUE` 列：默认两个 NULL *不*算重复。如果你的业务规则是「这列可选，但一旦有值就必须唯一」，那正好是默认行为；但如果规则是「把 NULL 也当相等」，就用 `UNIQUE NULLS NOT DISTINCT`（PG 15+），或者建一个部分唯一索引：`CREATE UNIQUE INDEX ON t (col) WHERE col IS NOT NULL`。
- 拿 `email` 这种自然键当主键看着很干净 —— 直到用户改了邮箱。代理键（`id` 加 `UNIQUE (email)`）通常更稳妥。
- 复合主键会传导到外键；引用复合主键的子表必须把两列都带上。多数情况下更简单的设计是给父表一个代理 `id`。
- `PRIMARY KEY` 和 `UNIQUE` 各自会建索引；不要在同一个列上再建一个 B-tree 索引。

**小技巧：** 任何你预期会长到几百万行以上的表，主键都用 `bigint`（或 `IDENTITY ... AS bigint`）。以后从 `integer` 迁到 `bigint` 很痛苦 —— 拿不准就在一开始把类型定对。

**动手试试：** 试着插一条重复的：`INSERT INTO users_example (id, email, name) VALUES (1, 'x@example.com', 'X');` —— 主键会拒绝。再试 `INSERT ... VALUES (3, 'alice@example.com', 'Alice2');` —— email 上的 UNIQUE 会拒绝。然后在 psql 里跑 `\d users_example` 看索引和约束。

源文件：[primary-keys-and-unique.sql](../source/primary-keys-and-unique.sql)

下一课：[外键与 REFERENCES](20-foreign-keys.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
