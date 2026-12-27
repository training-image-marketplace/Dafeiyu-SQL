# 保存点

*保存点*（savepoint）是事务里的一个具名位置。用 `ROLLBACK TO SAVEPOINT name` 撤销该点之后做的事，而之前的全部保留。PostgreSQL 就是靠保存点实现类似嵌套事务的语义 —— 想试一步有风险的改动、出错后恢复再继续，或者应用代码要模拟嵌套事务时，都用它。

**本课要点：**
- 用 `SAVEPOINT name` 设置保存点
- 回滚到某个保存点
- 释放保存点
- 在事务内部从错误中恢复
- 与 `BEGIN`/`COMMIT` 的关系

```sql
-- 准备
BEGIN;
DROP TABLE IF EXISTS sp_demo;
CREATE TABLE sp_demo (id integer PRIMARY KEY);

INSERT INTO sp_demo VALUES (1);
SAVEPOINT after_one;

INSERT INTO sp_demo VALUES (2);
SAVEPOINT after_two;

INSERT INTO sp_demo VALUES (3);

-- 只撤销最后一次插入
ROLLBACK TO SAVEPOINT after_two;

-- 回滚到 after_two 之后，表里是 1 和 2（没有 3）
SELECT * FROM sp_demo ORDER BY id;

-- 确定用不到了就释放保存点
RELEASE SAVEPOINT after_one;

-- 在事务中途从错误里恢复
SAVEPOINT before_risky;
-- 这条插入会失败（主键冲突）
DO $$ BEGIN
  INSERT INTO sp_demo VALUES (2);
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'duplicate caught — continuing';
END $$;
-- 或者不用 PL/pgSQL：语句失败后 ROLLBACK TO before_risky，照样继续。

SELECT * FROM sp_demo ORDER BY id;

COMMIT;

DROP TABLE IF EXISTS sp_demo;
```

`SAVEPOINT name` 打下一个标记。`ROLLBACK TO SAVEPOINT name` 撤销该点到现在之间的全部改动，但事务还在继续 —— 你可以接着干活，最后照样 `COMMIT`。`RELEASE SAVEPOINT name` 忘掉这个保存点（之后不能再回滚到它），但不会撤销任何已做的工作。

应用框架就是靠保存点模拟「嵌套事务」：代码已经在事务里时再次调用 `begin_transaction`，驱动会设一个保存点，而不是开新的一层顶层事务。内层块里的「回滚」就是回滚到那个保存点。

错误恢复这个用法很重要。事务里任何错误都会让它进入「已中止」状态，后续每条语句都失败，直到你 `ROLLBACK`。有了保存点，你可以 `ROLLBACK TO SAVEPOINT before_risky` 然后继续 —— 事务回到可用状态。

运行：

```bash
$ psql -f source/savepoints.sql postgres
BEGIN
DROP TABLE
CREATE TABLE
INSERT 0 1
SAVEPOINT
INSERT 0 1
SAVEPOINT
INSERT 0 1
ROLLBACK
 id
----
  1
  2
(2 rows)
RELEASE
 ...
COMMIT
```

**常见坑：**
- 保存点有额外开销。一个事务里堆上几千个保存点（ORM 的常见做法）代价不小。
- `ROLLBACK TO SAVEPOINT s` 之后，保存点 `s` 本身还在 —— 你可以再回滚到它。要删掉它，用 `RELEASE`。
- `RELEASE SAVEPOINT s` 不「提交」任何工作 —— 只有（外层事务的）`COMMIT` 才算。`RELEASE` 只是去掉标记。
- 保存点只存在于显式事务内部。不在事务里执行 `SAVEPOINT s;` 会报错。

**小技巧：** ORM 常用保存点实现「事务化」测试：每个测试跑在一个保存点里，跑完回滚，数据库保持原样。可以查一下 `pytest-postgresql`、RSpec 的 transactional fixtures 之类。

**动手试试：** 再加一个保存点、插入几行，然后 `ROLLBACK TO` 第一个保存点，看它之后的工作全部消失。再试错误恢复的套路：`BEGIN; INSERT ... SAVEPOINT s; INSERT (bad row); ROLLBACK TO SAVEPOINT s; INSERT (good row); COMMIT;`。

源文件：[savepoints.sql](../source/savepoints.sql)

下一课：[视图](48-create-view.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
