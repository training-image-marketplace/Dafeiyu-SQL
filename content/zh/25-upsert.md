# UPSERT

“Upsert”就是“不存在就插入，存在就更新”的那个操作。PostgreSQL 把它写成 `INSERT ... ON CONFLICT ... DO UPDATE`（或 `DO NOTHING`）。它是原子的、无竞态的，也是生产代码里最常用的模式之一。这个子句出现之前，应用只能自己跳一套 `SELECT-then-INSERT-then-UPDATE` 的舞 —— 要么慢，要么在并发下出错。

**本课要点：**
- 用 `INSERT ... ON CONFLICT DO NOTHING` 跳过重复
- 用 `INSERT ... ON CONFLICT (col) DO UPDATE SET ...` 合并新旧值
- 通过 `EXCLUDED` 虚拟表引用待写入的值
- 冲突目标：列、约束名或表达式
- `ON CONFLICT` 配 `RETURNING`，以及它什么时候会还你一行

```sql
-- 建一张带唯一键的表
DROP TABLE IF EXISTS visitors_example;
CREATE TABLE visitors_example (
  email      text PRIMARY KEY,
  name       text NOT NULL,
  visits     integer NOT NULL DEFAULT 1,
  last_seen  timestamptz NOT NULL DEFAULT current_timestamp
);

INSERT INTO visitors_example (email, name) VALUES ('alice@example.com', 'Alice');

-- DO NOTHING：不存在就插入，存在就静默跳过
INSERT INTO visitors_example (email, name) VALUES ('alice@example.com', 'Alice2')
ON CONFLICT (email) DO NOTHING;

-- DO UPDATE：冲突时把新值合并进已有的行
INSERT INTO visitors_example (email, name) VALUES ('alice@example.com', 'Alice')
ON CONFLICT (email) DO UPDATE
  SET visits    = visitors_example.visits + 1,
      last_seen = current_timestamp;

-- EXCLUDED 指向 INSERT *提议* 的那一行
INSERT INTO visitors_example (email, name) VALUES ('bob@example.com', 'Bob')
ON CONFLICT (email) DO UPDATE
  SET name = EXCLUDED.name,             -- 用新的 name
      visits = visitors_example.visits + 1
RETURNING *;

-- 部分索引 / 表达式唯一索引上的冲突同样支持
-- CREATE UNIQUE INDEX ON visitors_example (lower(email));
-- INSERT ... ON CONFLICT ((lower(email))) DO UPDATE ...

SELECT * FROM visitors_example ORDER BY email;
```

冲突目标 —— `ON CONFLICT` 后面那个括号子句 —— 告诉 PostgreSQL 由哪个唯一约束或索引来判定冲突。`(email)` 匹配 `email` 上的唯一键。也可以直接写约束名：`ON CONFLICT ON CONSTRAINT visitors_pkey DO UPDATE ...`。对部分索引或表达式索引，把索引里的表达式重写一遍：`ON CONFLICT ((lower(email)))`。

`EXCLUDED` 是代表 `INSERT` 提议的那一行的虚拟表。`visitors_example`（表实际叫什么就用什么）指的是已存在的那一行。两者一组合，就能表达自增（`SET visits = visitors_example.visits + 1`）、合并（`SET name = COALESCE(EXCLUDED.name, visitors_example.name)`）等等。

`ON CONFLICT DO UPDATE` 配 `RETURNING`，会返回每一行受影响的行（插入的或更新的）。`DO NOTHING` *只*返回真正插入的行 —— 冲突被跳过的那次，什么都拿不到。

运行：

```bash
$ psql -f source/upsert.sql postgres
DROP TABLE
CREATE TABLE
INSERT 0 1
INSERT 0 0       -- DO NOTHING skipped the duplicate
INSERT 0 1       -- DO UPDATE merged
INSERT 0 1
       email       | name  | visits |           last_seen
-------------------+-------+--------+-------------------------------
 bob@example.com   | Bob   |      1 | 2024-xx-xx xx:xx:xx.xxxxxx+00
(1 row)

       email       | name  | visits |           last_seen
-------------------+-------+--------+-------------------------------
 alice@example.com | Alice |      2 | 2024-xx-xx xx:xx:xx.xxxxxx+00
 bob@example.com   | Bob   |      1 | 2024-xx-xx xx:xx:xx.xxxxxx+00
(2 rows)
```

**常见坑：**
- `ON CONFLICT` 要求先有能匹配上的唯一约束或索引。没有的话，PostgreSQL 无从判断哪一行会冲突，直接报错。
- 冲突目标必须和某个约束或索引精确对上。`ON CONFLICT (lower(email))` 只有在你确实建了 `lower(email)` 上的唯一*表达式*索引时才成立。
- `DO NOTHING` 在你确实想“尽力而为地插入”时没问题。可如果你其实指望这行被插进去，它会把真正的 bug 悄悄吞掉。
- `DO NOTHING` 后面接 `RETURNING`，对被跳过的那次插入不返回行。想要“不管是我插的还是本来就在，把这一行给我”，就用 `DO UPDATE` 配一个空操作的 `SET`，例如 `SET email = EXCLUDED.email`，这样总会有行返回。

**小技巧：** 从 PostgreSQL 15 起，SQL 标准的 `MERGE` 也能用了 —— 更灵活（多个 matched / not-matched 分支），但更啰嗦。简单 upsert 的正确工具仍是 `INSERT ... ON CONFLICT`。

**动手试试：** 把第二条插入（`DO NOTHING`）跑两遍 —— Alice 的访问次数不该增加。再把第三条（`DO UPDATE`）跑两遍 —— 每次都会增加。给每条都加上 `RETURNING *`，看哪些会返回行。

源文件：[upsert.sql](../source/upsert.sql)

下一课：[INNER 和 LEFT JOIN](29-inner-and-left-join.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
