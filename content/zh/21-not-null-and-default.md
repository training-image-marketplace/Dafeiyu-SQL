# NOT NULL 与 DEFAULT

`NOT NULL` 和 `DEFAULT` 是最有用的两条按列规则。`NOT NULL` 表示这列永远有值 —— 每次 `INSERT` 和 `UPDATE` 都必须给（或者靠默认值）。`DEFAULT expr` 在列被省略时提供值。两者合起来让 schema 更好推理：一列只要是 `NOT NULL`，你在应用代码里就永远不用写 `IF column IS NULL`。

**本课要点：**
- 用 `NOT NULL` 强制必填
- 用 `DEFAULT expr` 提供默认值
- 易变（volatile）默认值与常量默认值，以及规模上的代价
- 把 `NOT NULL` 和 `DEFAULT` 合起来做到「永远有值」
- 事后删掉或改掉默认值

```sql
DROP TABLE IF EXISTS tasks_example;

CREATE TABLE tasks_example (
  id          integer PRIMARY KEY,
  title       text NOT NULL,
  done        boolean NOT NULL DEFAULT false,
  priority    integer NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 5),
  due_at      timestamptz,                              -- 可空
  created_at  timestamptz NOT NULL DEFAULT current_timestamp
);

-- 默认值把 done、priority、created_at 填上
INSERT INTO tasks_example (id, title) VALUES (1, 'Learn SQL');

-- 显式给值会覆盖默认值
INSERT INTO tasks_example (id, title, done, priority, due_at)
VALUES (2, 'Ship lesson', true, 1, current_timestamp + interval '1 day');

SELECT * FROM tasks_example ORDER BY id;

-- 事后删掉默认值（或改掉它）
ALTER TABLE tasks_example ALTER COLUMN priority SET DEFAULT 1;
ALTER TABLE tasks_example ALTER COLUMN priority DROP DEFAULT;
ALTER TABLE tasks_example ALTER COLUMN priority SET DEFAULT 3;

-- 给列加 NOT NULL 要求当时不存在 NULL
-- ALTER TABLE tasks_example ALTER COLUMN due_at SET NOT NULL;  -- 有任何 due_at 为 NULL 就会失败
```

`NOT NULL` 是你能加的最便宜、影响最大的约束之一 —— 它消灭一整类 bug（忘了判空、聚合算歪、JOIN 结果出人意料）。只要应用逻辑保证有值，就把列标成 `NOT NULL`。

`DEFAULT` 是在插入时求值的，不是建表时。`DEFAULT current_timestamp` 对每个插入的行执行一次 `current_timestamp`，返回事务开始时间。`DEFAULT gen_random_uuid()` 为每一行生成一个新 UUID。

*常量*默认值（`DEFAULT 0`、`DEFAULT 'pending'`）加到已有表上很快 —— PostgreSQL 11+ 把常量默认值存进元数据，不重写表。*易变*表达式的默认值（`current_timestamp`、`random()`）在添加时仍然会重写表，因为每个已有行都要算出一个值。

运行：

```bash
$ psql -f source/not-null-and-default.sql postgres
DROP TABLE
CREATE TABLE
INSERT 0 1
INSERT 0 1
 id |    title    | done | priority | due_at | created_at
----+-------------+------+----------+--------+-------------
  1 | Learn SQL   | f    |        3 |        | 2024-xx-xx
  2 | Ship lesson | t    |        1 | 2024-xx-xx | 2024-xx-xx
(2 rows)
 ...
```

**常见坑：**
- 把 `''`（空字符串）当成「缺失」—— 挑一种并保持一致。多数团队用 `NULL` 表示「没有值」，把 `''` 留给「有意留空」。两者混用会让查询从此半坏不坏。
- 忘了 `DEFAULT` 只作用于 `INSERT`，不作用于 `UPDATE`。要「重置成默认值」得写 `UPDATE t SET col = DEFAULT WHERE ...`。
- 给可能有 NULL 的已有列加 `NOT NULL` 会失败。先把这一列回填，再 `SET NOT NULL`。
- 每列都有默认值时，`INSERT INTO t DEFAULT VALUES` 很好用 —— 让数据库把一切都填上。

**小技巧：** 常见配对是 `created_at timestamptz NOT NULL DEFAULT current_timestamp` 配上 `updated_at timestamptz NOT NULL DEFAULT current_timestamp`。`created_at` 在 `INSERT` 时定下、之后不变；`updated_at` 需要触发器（后面讲）在每次 `UPDATE` 时更新。

**动手试试：** 试 `INSERT INTO tasks_example (id) VALUES (3);` —— `title` 上的 `NOT NULL` 应该拒绝它。再试 `INSERT INTO tasks_example (id, title, priority) VALUES (3, 'X', 9);`，看 `CHECK` 拒绝越界的 priority。

源文件：[not-null-and-default.sql](../source/not-null-and-default.sql)

下一课：[标识列与序列](22-identity-and-sequences.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
