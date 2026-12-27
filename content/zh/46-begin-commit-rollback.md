# 事务控制

*事务*（transaction）把多条语句收成一个全有或全无的单元。`BEGIN`（或 `START TRANSACTION`）开启一个事务，`COMMIT` 让改动永久生效，`ROLLBACK` 把它们丢掉。不在事务里时，每条语句各自跑在一个隐式事务中 —— PostgreSQL 永远是事务性的，你只是选择要不要显式划出边界。多步改动要保持一致，靠的就是事务。

**本课要点：**
- 用 `BEGIN` 开启、用 `COMMIT` 或 `ROLLBACK` 结束事务
- ACID 特性（尤其是原子性和隔离性）
- 每条语句自带的隐式事务
- 隔离级别：`READ COMMITTED`（默认）、`REPEATABLE READ`、`SERIALIZABLE`
- `ABORT` /「transaction is aborted」状态

```sql
-- 一个被我们丢掉的事务
BEGIN;
DROP TABLE IF EXISTS tx_demo;
CREATE TABLE tx_demo (id integer PRIMARY KEY, val text);
INSERT INTO tx_demo VALUES (1, 'a');
ROLLBACK;

-- 回滚之后表不存在
SELECT count(*) FROM pg_tables WHERE tablename = 'tx_demo';

-- 一个被我们保留的事务
BEGIN;
CREATE TABLE tx_demo (id integer PRIMARY KEY, val text);
INSERT INTO tx_demo VALUES (1, 'a'), (2, 'b');
COMMIT;

SELECT * FROM tx_demo ORDER BY id;

-- 为下一个事务设置隔离级别
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT count(*) FROM tx_demo;       -- 看到一致的快照
COMMIT;

-- 事务里某条语句出错，整个事务就中止了。
-- 在你 ROLLBACK 之前，后续语句全都失败。
BEGIN;
INSERT INTO tx_demo VALUES (1, 'duplicate');  -- 主键冲突
-- 这里再写任何语句都会失败，报 "current transaction is aborted"。
ROLLBACK;

-- 清理
DROP TABLE tx_demo;
```

PostgreSQL 提供完整的 ACID 保证：

- **原子性（Atomic）**：事务里的改动要么全部生效，要么全都不生效。
- **一致性（Consistent）**：约束会被检查；数据库从一个合法状态走到另一个合法状态。
- **隔离性（Isolated）**：并发事务看不到彼此未提交的改动（严格程度由隔离级别决定）。
- **持久性（Durable）**：`COMMIT` 一返回，改动就能扛住崩溃。

默认隔离级别是 `READ COMMITTED`：每条语句看到的是它开始时那一刻的快照。`REPEATABLE READ` 给整个事务一个快照 —— 反复读到的数据都一样。`SERIALIZABLE` 再加上对*序列化异常*的检查，会把那些会产生非串行调度的事务回滚掉。

PostgreSQL 的事务错误模型很严：事务里任何错误都会让整个事务中止。后续语句一律失败，报 *"current transaction is aborted, commands ignored until end of transaction block"*，直到你 `ROLLBACK`。想在中途优雅地处理错误，用保存点（下一课）。

运行：

```bash
$ psql -f source/begin-commit-rollback.sql postgres
BEGIN
DROP TABLE
CREATE TABLE
INSERT 0 1
ROLLBACK
 count
-------
     0
(1 row)
BEGIN
CREATE TABLE
INSERT 0 2
COMMIT
 id | val
----+-----
  1 | a
  2 | b
(2 rows)
 ...
```

**常见坑：**
- 在交互式 psql 里忘了 `COMMIT`，断开连接时你做的所有事都会被回滚。想显式控制就 `\set AUTOCOMMIT off`；默认的 `AUTOCOMMIT on` 让每条语句跑在自己的隐式事务里。
- 长事务会一直持有行锁，还挡住 autovacuum 回收死元组。事务要短。
- 把结构变更（DDL）和数据变更（DML）放进同一个事务，在 PostgreSQL 里没问题 —— 和 MySQL 不同，这里的 DDL 也是事务性的。
- `READ COMMITTED` 下，同一事务里的两条语句可能看到同一行的不同值（如果中间有并发事务提交了）。要多条语句读到一致结果，换成 `REPEATABLE READ`。

**小技巧：** 有风险的脚本先包进 `BEGIN; ... ROLLBACK;` 干跑 —— 每条 `EXPLAIN`、`SELECT` 甚至 `UPDATE`/`DELETE` 都真执行，但什么都不留下。确认无误再改成 `COMMIT;`。

**动手试试：** 开两个 psql 会话。A 里：`BEGIN; UPDATE tx_demo SET val = 'x' WHERE id = 1;`（先别提交）。B 里：`SELECT * FROM tx_demo;` —— 你看到的应该还是*旧*值。然后 A 执行 `COMMIT;`，B 下一次 `SELECT` 就能看到新值。

源文件：[begin-commit-rollback.sql](../source/begin-commit-rollback.sql)

下一课：[保存点](47-savepoints.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
