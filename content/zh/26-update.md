# UPDATE

`UPDATE` 修改已存在的行。基本形态是 `UPDATE table SET column = value WHERE condition`。不带 `WHERE` 就更新整张表 —— 这种错误你只希望发生在自己的草稿库里。先用 `SELECT` 确认一遍，心里没底就把更新包在 `BEGIN ... ROLLBACK` 里试。

**本课要点：**
- 更新一列、多列，以及一次更新多行
- 用 `WHERE` 圈定更新的范围
- 用 `UPDATE ... FROM` 拿另一张表的数据来更新
- 用 `RETURNING` 返回被修改的行
- `UPDATE` 的事务安全性（以及怎么把它用坏）

```sql
-- 单行、单列
UPDATE fruits SET name = 'apricot' WHERE id = 1;

-- 一次改多列
UPDATE fruits SET name = 'blueberry' WHERE id = 2;

-- 基于表达式的更新：把每个 id 加 1000
-- （注释掉，免得后面的课程找不到原来的 id）
-- UPDATE fruits SET id = id + 1000;

-- UPDATE ... FROM：用另一张表当取值来源
DROP TABLE IF EXISTS price_changes_example;
CREATE TABLE price_changes_example (id integer, new_name text);
INSERT INTO price_changes_example VALUES (3, 'chestnut'), (4, 'damson');

UPDATE fruits AS f
SET    name = pc.new_name
FROM   price_changes_example pc
WHERE  f.id = pc.id;

DROP TABLE price_changes_example;

-- 返回被改动的行
UPDATE fruits
SET    name = name        -- 空操作，只为演示
WHERE  id = 5
RETURNING id, name;

SELECT * FROM fruits ORDER BY id LIMIT 5;
```

`UPDATE` 完全在事务里：在你 `COMMIT` 之前，别的会话看不到你的改动（取决于隔离级别），`ROLLBACK` 会把它们撤掉。`SELECT` 里那套 `WHERE` 规则在这儿一样适用。

`UPDATE ... FROM` 是 PostgreSQL 的扩展，允许你拿另一张表的数据来更新本表的行。`FROM` 引入额外的表，`WHERE` 把它们连起来。这通常比在 `SET` 列表里写相关子查询更清楚（也更快）。

psql 返回的状态消息 `UPDATE n` 告诉你改了几行。`UPDATE 0`（零行）通常说明 `WHERE` 没匹配上 —— 拿它发现应用代码里的拼写错误或过时假设很有用。

运行（需要前面课程里的 `fruits` 表）：

```bash
$ psql -f source/update.sql postgres
UPDATE 1
UPDATE 1
CREATE TABLE
INSERT 0 2
UPDATE 2
DROP TABLE
 id |    name
----+------------
  5 | elderberry
(1 row)
UPDATE 1
 id |    name
----+------------
  1 | apricot
  2 | blueberry
  3 | chestnut
  4 | damson
  5 | elderberry
(5 rows)
```

**常见坑：**
- 忘了 `WHERE`，把整张表都改了 —— 没有备份或事务就不可逆。拿不准就先 `BEGIN;`，跑 `UPDATE`，看行数，再 `COMMIT;` 或 `ROLLBACK;`。
- 更新一个被外键引用的主键：外键的 `ON UPDATE` 动作决定这次改动是传播、失败还是置 NULL。
- 把某一列更新成它已有的值，依然会重写行、拿锁，并触发任何 `BEFORE UPDATE` 触发器。介意的话加上 `WHERE col <> new_value`（用 NULL 安全的比较）。
- 在热点表上跑长时间的 `UPDATE` 会一直占着行锁，并发的更新只能等。大批量更新拆成小事务。

**小技巧：** 想安全地预览一次更新，先用 CTE：`WITH affected AS (SELECT id FROM fruits WHERE ...) SELECT * FROM affected;`。确认无误后，再把外层查询换成 `UPDATE`。

**动手试试：** 把 fruits 里某一行的 name 改掉。跑 `UPDATE fruits SET name = name || '!' WHERE id BETWEEN 1 AND 2 RETURNING *;` 看哪些行变了。再跑 `BEGIN; UPDATE fruits SET name = 'X'; SELECT * FROM fruits; ROLLBACK;`，确认回滚把改动丢掉了。

源文件：[update.sql](../source/update.sql)

下一课：[DELETE](27-delete.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
