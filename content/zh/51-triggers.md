# 触发器

*触发器*（trigger）是 PostgreSQL 在表上发生特定事件时自动调用的函数 —— 事件可以是 `INSERT`、`UPDATE`、`DELETE` 或 `TRUNCATE`，在行变更的 `BEFORE` 或 `AFTER` 触发，按行触发或按语句触发。类型系统管不了的不变量、变更审计、为性能做反范式冗余、维护 `updated_at` 时间戳，标准工具都是触发器。

**本课要点：**
- `BEFORE` 与 `AFTER` 的区别
- 行级（`FOR EACH ROW`）与语句级（`FOR EACH STATEMENT`）
- `NEW` 和 `OLD` 行变量
- 一个经典例子：自动更新 `updated_at`
- 写旁表（side table）的审计日志触发器

```sql
-- 准备
DROP TABLE IF EXISTS articles_example;
DROP TABLE IF EXISTS articles_audit;
CREATE TABLE articles_example (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title       text NOT NULL,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT current_timestamp,
  updated_at  timestamptz NOT NULL DEFAULT current_timestamp
);

CREATE TABLE articles_audit (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  article_id  bigint NOT NULL,
  action      text   NOT NULL,
  by_user     text   NOT NULL DEFAULT current_user,
  at          timestamptz NOT NULL DEFAULT current_timestamp,
  old_row     jsonb,
  new_row     jsonb
);

-- 触发器函数：每次 UPDATE 之前顶一下 updated_at
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := current_timestamp;
  RETURN NEW;
END;
$$;

CREATE TRIGGER articles_updated_at
BEFORE UPDATE ON articles_example
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

-- 触发器函数：每次变更之后写审计日志
CREATE OR REPLACE FUNCTION audit_article_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO articles_audit (article_id, action, old_row, new_row)
  VALUES (
    COALESCE(NEW.id, OLD.id),
    TG_OP,
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END
  );
  RETURN NULL;  -- AFTER 触发器的返回值会被忽略
END;
$$;

CREATE TRIGGER articles_audit
AFTER INSERT OR UPDATE OR DELETE ON articles_example
FOR EACH ROW
EXECUTE FUNCTION audit_article_change();

-- 试试这些触发器
INSERT INTO articles_example (title, body) VALUES ('Hello', 'world');
UPDATE articles_example SET body = 'edited world' WHERE title = 'Hello';
DELETE FROM articles_example;

SELECT * FROM articles_audit ORDER BY id;

-- 清理
DROP TRIGGER IF EXISTS articles_updated_at ON articles_example;
DROP TRIGGER IF EXISTS articles_audit ON articles_example;
DROP FUNCTION IF EXISTS set_updated_at();
DROP FUNCTION IF EXISTS audit_article_change();
DROP TABLE IF EXISTS articles_example;
DROP TABLE IF EXISTS articles_audit;
```

触发器由两部分组成：*触发器函数*（返回 `trigger`）和一个把该函数绑到某张表、某个事件上的*触发器*。函数内部：

- `NEW` 是新行（用于 `INSERT` 和 `UPDATE`）。
- `OLD` 是旧行（用于 `UPDATE` 和 `DELETE`）。
- `TG_OP` 是操作类型（`'INSERT'`、`'UPDATE'`、`'DELETE'`、`'TRUNCATE'`）。
- 写可复用触发器时还有 `TG_TABLE_NAME` 等可用。

对 `BEFORE ROW` 触发器，返回 `NEW` 就放行这一行（可以是改过的）；返回 `NULL` 取消这次操作。对 `AFTER ROW` 触发器，返回值被忽略 —— 操作已经发生了。语句级触发器（`FOR EACH STATEMENT`）每条语句只触发一次，与行数无关，也没有 `NEW`/`OLD`。

自动填 `updated_at` 大概是这世界上用得最多的触发器。写一个触发器函数，挂到每张有 `updated_at` 列的表上就行。

运行：

```bash
$ psql -f source/triggers.sql postgres
DROP TABLE
DROP TABLE
CREATE TABLE
CREATE TABLE
CREATE FUNCTION
CREATE TRIGGER
CREATE FUNCTION
CREATE TRIGGER
INSERT 0 1
UPDATE 1
DELETE 1
 id | article_id | action  | by_user  |              at               | old_row | new_row
----+------------+---------+----------+-------------------------------+---------+---------
  1 |          1 | INSERT  | your_user | 2026-xx-xx ...                |         | {"id":1,...}
  2 |          1 | UPDATE  | your_user | 2026-xx-xx ...                | {...}   | {...}
  3 |          1 | DELETE  | your_user | 2026-xx-xx ...                | {...}   |
(3 rows)
 ...
```

**常见坑：**
- `BEFORE` 触发器返回 `NULL` 会悄悄吞掉这一行 —— `INSERT`/`UPDATE` 直接跳过，还不报错。除非确实想取消，否则一定要返回 `NEW`。
- 触发器在触发语句所在的同一个事务里执行。触发器里放重活，这张表的每次修改都会被拖慢。
- 触发器默认不在 `COPY ... FROM` 时触发？其实会触发 —— 但 `TRUNCATE` 不触发行级触发器（只有语句级）。按此规划。
- 把业务逻辑塞进触发器，从应用代码里很难发现。很多团队只让触发器管*基础设施*层面的事（updated_at、审计），业务逻辑留在应用里。

**小技巧：** 在触发器里用 `pg_trigger_depth()` 检测递归。更新自己所在表的触发器可能死循环 —— 用 `IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF;` 兜住。

**动手试试：** 给 `fruits` 加一个 `updated_at` 列，把上面的触发器挂上去。更新一行，确认 `updated_at` 变了。再写一个 `BEFORE INSERT` 触发器，自动把 `name` 转成大写，看看效果。

源文件：[triggers.sql](../source/triggers.sql)

下一课：[全文检索](52-full-text-search.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
