# RETURNING

`RETURNING` 是 PostgreSQL 的扩展，它把 `INSERT`、`UPDATE`、`DELETE` 变成一次查询：语句会返回它刚刚碰过的行。这样就不用为了拿自增 id、更新时间戳或刚删掉的值再跑一趟。多数专业代码库都重度依赖 `RETURNING`。

**本课要点：**
- `RETURNING` 与 `INSERT`、`UPDATE`、`DELETE` 的搭配
- 返回指定列 vs `RETURNING *`
- 一次调用就拿到生成值（identity、默认值）
- 在 CTE（`WITH ... AS (...)`）里用 `RETURNING` 把操作串起来
- 为什么它几乎总能取代“先 INSERT 再 SELECT last_insert_id()”

```sql
-- 准备
DROP TABLE IF EXISTS logs_example;
CREATE TABLE logs_example (
  id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  msg  text NOT NULL,
  at   timestamptz NOT NULL DEFAULT current_timestamp
);

-- INSERT ... RETURNING：一趟拿到生成的 id 和时间戳
INSERT INTO logs_example (msg) VALUES ('first') RETURNING id, msg, at;
INSERT INTO logs_example (msg) VALUES ('second'), ('third') RETURNING id;

-- UPDATE ... RETURNING：看到被改的行的新值
UPDATE logs_example
SET    msg = msg || ' (updated)'
WHERE  id = 1
RETURNING id, msg;

-- DELETE ... RETURNING：看被删掉的是什么
DELETE FROM logs_example
WHERE  id = 3
RETURNING *;

-- 串联：往一张表里插，再把新的 id 送到另一张表
DROP TABLE IF EXISTS log_archive;
CREATE TABLE log_archive (id bigint PRIMARY KEY, msg text, archived_at timestamptz DEFAULT current_timestamp);

WITH moved AS (
  DELETE FROM logs_example
  WHERE id <= 2
  RETURNING id, msg
)
INSERT INTO log_archive (id, msg)
SELECT id, msg FROM moved
RETURNING id;
```

`RETURNING` 接受的表达式和 `SELECT` 列表里能写的一样 —— 列引用、表达式、函数调用，甚至 `*`。对 `INSERT` 来说，这些列是*插入之后*的值，包含默认值和生成的 identity。对 `UPDATE`，它们反映*新*值；`OLD.col` 只能在触发器里用，不能用在 `RETURNING` 里。对 `DELETE`，它们反映这一行原本的样子。

串联模式（`WITH del AS (DELETE ... RETURNING) INSERT INTO archive SELECT * FROM del`）是 PostgreSQL 的绝招之一。两条语句作为一次原子操作、一趟往返执行完 —— 比在应用代码里做要快得多，也简单得多。

运行：

```bash
$ psql -f source/returning.sql postgres
DROP TABLE
CREATE TABLE
 id |  msg  |              at
----+-------+-------------------------------
  1 | first | 2024-xx-xx xx:xx:xx.xxxxxx+00
(1 row)
 id
----
  2
  3
(2 rows)

 id |       msg
----+-----------------
  1 | first (updated)
(1 row)
 ...
```

**常见坑：**
- `INSERT` 时忘了 `RETURNING`，之后补一句 `SELECT max(id) FROM t;` —— 这是竞态条件。要新行的 id 就一律 `RETURNING id`。
- 多行 `INSERT ... RETURNING` 会按*插入顺序*返回行，但这只是执行器的处理方式决定的。要保证对应关系，就在 `VALUES` 和 `RETURNING` 里都带上一个稳定的键。
- `INSERT ... ON CONFLICT DO NOTHING` 里的 `RETURNING` 不会返回因冲突被跳过的行。改用 `DO UPDATE`（下一课讲）来确保总有东西返回。
- 驱动有时把 `INSERT ... RETURNING` 暴露成查询（带结果集）而不是语句（带行数）。看清所用语言的 API。

**小技巧：** `INSERT INTO t (...) VALUES (...) RETURNING id` 是“建一行，并告诉我它的 id”的标准写法。配 `bigint GENERATED AS IDENTITY`、`serial`、UUID 默认值，或数据库提供的任何生成方式都能用。到处都用它。

**动手试试：** 用一条语句插三行，通过 `RETURNING id` 拿到三个 id。然后跑 `UPDATE logs_example SET msg = msg WHERE id > 0 RETURNING id, msg;`，看每一行都被碰过（“空操作”的更新照样碰行）。再用 CTE 串联把行从 `logs_example` 搬到 `log_archive`。

源文件：[returning.sql](../source/returning.sql)

下一课：[UPSERT（ON CONFLICT）](25-upsert.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
