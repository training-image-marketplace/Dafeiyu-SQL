# DELETE

`DELETE FROM table` 删除行。和 `UPDATE` 一样，`WHERE` 子句决定了你是“删掉这几行”还是“清空整张表”。也和 `UPDATE` 一样，`DELETE` 在事务里 —— `ROLLBACK` 能撤回。和 `TRUNCATE` 不同，`DELETE` 会触发触发器、遵守外键，并且可以只挑一部分行删。

**本课要点：**
- 用 `DELETE FROM ... WHERE` 删行
- 已经有 `DELETE` 了，为什么还要 `TRUNCATE`
- 用 `DELETE ... USING` 连到来源表
- 用 `RETURNING` 返回被删的行
- 事务安全、外键级联与触发器

```sql
-- 在临时表上演示，别把 `fruits` 掏空
DROP TABLE IF EXISTS to_delete;
CREATE TABLE to_delete AS SELECT * FROM fruits;

-- 删掉一行
DELETE FROM to_delete WHERE id = 1;

-- 按集合成员删
DELETE FROM to_delete WHERE name IN ('chestnut', 'damson');

-- 删除并返回被删掉的行
DELETE FROM to_delete WHERE id = 5 RETURNING id, name;

-- 用另一张表当来源删（DELETE ... USING）
DROP TABLE IF EXISTS keep;
CREATE TABLE keep (id integer);
INSERT INTO keep SELECT id FROM to_delete LIMIT 1;

DELETE FROM to_delete AS d USING keep k WHERE d.id = k.id;

SELECT * FROM to_delete ORDER BY id;

-- 清理
DROP TABLE to_delete;
DROP TABLE keep;
```

`DELETE` 内部是一行一行删的（逐行触发触发器、检查外键），而且会记日志 —— 每删一行都写进 WAL，这样才能重放或回滚。这让它安全，但不总是最快。

`TRUNCATE table` 是重量级的表亲：删掉所有行，跳过逐行触发器（可以显式开回来），在大表上快得多。它的事务安全性和 `DELETE` 不是一回事 —— `TRUNCATE` 之后 `ROLLBACK`，行确实会回来（很好！）但这个操作要拿 `ACCESS EXCLUSIVE` 锁，一般被视为破坏性操作。拿它清临时表可以，用在生产数据上要先想清楚。

`DELETE ... USING` 是 `UPDATE ... FROM` 的对应物：连到 `s` 上，表达“把 `t` 里能匹配上 `s` 的行删掉”。

运行（需要前面课程里的 `fruits` 表）：

```bash
$ psql -f source/delete.sql postgres
DROP TABLE
SELECT 8
DELETE 1
DELETE 2
 id |    name
----+------------
  5 | elderberry
(1 row)
DELETE 1
CREATE TABLE
INSERT 0 1
DELETE 1
 id |  name
----+--------
  3 | cherry
  4 | date
...
```

**常见坑：**
- 忘了 `WHERE` —— 和 `UPDATE` 一样的警告，而且更疼。永远先用 `SELECT count(*) FROM t WHERE 同样的条件;` 预览一下。
- 在带 `ON DELETE CASCADE` 外键的表上 `DELETE`，可能顺着子表层层扩散。执行前先审一遍。
- `DELETE` 不回收磁盘空间 —— 行被标记为死行，之后由 `VACUUM` 回收。大批删除之后，跑 `VACUUM (VERBOSE) t;` 回收空间，再 `ANALYZE` 刷新统计。
- 软删除（用 `deleted_at` 列代替真正的 `DELETE`）在应用设计里很常见。挑一种策略，然后坚持它。

**小技巧：** 超大删除分批做：`DELETE FROM logs WHERE created_at < now() - interval '30 days' AND id IN (SELECT id FROM logs WHERE created_at < ... LIMIT 10000);`。这样每个事务都很小，autovacuum 跟得上，锁持有时间也短。

**动手试试：** 往临时表加一行再删掉。然后试 `BEGIN; DELETE FROM fruits; SELECT count(*) FROM fruits; ROLLBACK; SELECT count(*) FROM fruits;` —— 回滚应该把行还回来。再在临时表上试试 `TRUNCATE`。

源文件：[delete.sql](../source/delete.sql)

下一课：[RETURNING](28-returning.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
