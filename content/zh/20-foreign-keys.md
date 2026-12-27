# 外键与 REFERENCES

外键（foreign key）是一条约束，意思是「这一列的值必须已经作为某张表的主键（或唯一键）存在」。关系型数据库用它来保证*参照完整性*（referential integrity）—— 你不能把子行指向一个不存在的父行，也就造不出孤儿行；而且（取决于你选的规则）数据库可以级联或限制对父行的改动。任何涉及多张表的关系模型都需要外键。

**本课要点：**
- 用 `REFERENCES` 声明外键
- `ON DELETE` / `ON UPDATE` 的几种动作：`NO ACTION`、`RESTRICT`、`CASCADE`、`SET NULL`、`SET DEFAULT`
- 为什么外键列上建索引几乎总是好主意
- `DEFERRABLE` 约束怎么让你在事务里批量改数据
- 从系统目录里查看外键

```sql
-- 父表
DROP TABLE IF EXISTS comments_example;
DROP TABLE IF EXISTS authors_example;

CREATE TABLE authors_example (
  id   integer PRIMARY KEY,
  name text NOT NULL
);

-- 子表引用父表
CREATE TABLE comments_example (
  id        integer PRIMARY KEY,
  author_id integer NOT NULL REFERENCES authors_example(id) ON DELETE CASCADE,
  body      text NOT NULL,
  parent_id integer REFERENCES comments_example(id) ON DELETE SET NULL  -- 自引用！
);

-- 给外键列建索引，免得 JOIN 和级联删除走顺序扫描
CREATE INDEX ON comments_example (author_id);
CREATE INDEX ON comments_example (parent_id);

INSERT INTO authors_example VALUES (1, 'Alice'), (2, 'Bob');
INSERT INTO comments_example (id, author_id, body) VALUES
  (1, 1, 'First!'),
  (2, 2, 'Reply'),
  (3, 1, 'Nice');
UPDATE comments_example SET parent_id = 1 WHERE id = 2;

-- 会被拒绝：作者 99 不存在
-- INSERT INTO comments_example (id, author_id, body) VALUES (4, 99, 'orphan');

-- 级联：删掉 Alice 会带走她的评论（Bob 的回复则失去 parent_id）
DELETE FROM authors_example WHERE id = 1;
SELECT * FROM comments_example ORDER BY id;

-- 查看外键
SELECT conname, pg_get_constraintdef(oid) AS def
FROM pg_constraint
WHERE contype = 'f' AND conrelid = 'comments_example'::regclass;
```

`REFERENCES other_table(column)` 声明外键。被引用的列必须是另一张表的主键或唯一约束。如果省略列名，就假定引用的是主键：这里 `REFERENCES authors_example` 等价于 `REFERENCES authors_example(id)`。

`ON DELETE` 和 `ON UPDATE` 决定父行的键变化时发生什么：

- `NO ACTION`（默认）：只要还有子行引用父行就报错。在语句末尾检查。
- `RESTRICT`：和 `NO ACTION` 一样，但立即检查（不能延迟）。
- `CASCADE`：把子行一起删掉或改掉。子行归父行所有时很有用。
- `SET NULL`：把子行这一列置为 NULL（该列必须可空）。
- `SET DEFAULT`：把子行这一列置为它的默认值。

外键在每次 `INSERT`/`UPDATE`/`DELETE` 时都要校验 —— 不是免费的。但它也是 schema 里最重要的正确性特性之一；这份代价几乎总能在避免的数据损坏里赚回来。

运行：

```bash
$ psql -f source/foreign-keys.sql postgres
DROP TABLE
DROP TABLE
CREATE TABLE
CREATE TABLE
CREATE INDEX
CREATE INDEX
INSERT 0 2
INSERT 0 3
UPDATE 1
DELETE 1
 id | author_id | body  | parent_id
----+-----------+-------+-----------
  2 |         2 | Reply |
(1 row)
 ...
```

**常见坑：**
- 忘了给外键列建索引：删父行时 PostgreSQL 必须检查（可能还要级联到）子行；外键列上没有索引就是顺序扫描。外键列一律建索引。
- 太随手用 `CASCADE`：生产环境里一次删除可能级联掉几百万行。把你的 `ON DELETE CASCADE` 审一遍，尤其是面向用户的表。
- 导入有跨表依赖的数据：先装父表，再装子表。或者用 `DEFERRABLE INITIALLY DEFERRED`，让外键检查发生在提交时而不是逐行。
- 外键之间成环时需要可延迟约束。PostgreSQL 支持，但能绕开这个需求就在设计上绕开。

**小技巧：** `DEFERRABLE INITIALLY DEFERRED` 让约束在 `COMMIT` 时才检查，而不是语句结束时。配合 `SET CONSTRAINTS ALL DEFERRED`，你可以在一个事务里做几处互相关联的改动，不必把它们排成完美的顺序。

**动手试试：** 试着插一条作者不存在的评论：`INSERT INTO comments_example (id, author_id, body) VALUES (10, 99, 'orphan');`，看看外键违例长什么样。然后再加一个作者和一条评论，对作者做 `DELETE`，看 `ON DELETE CASCADE` 怎么生效。

源文件：[foreign-keys.sql](../source/foreign-keys.sql)

下一课：[NOT NULL 与 DEFAULT](21-not-null-and-default.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
