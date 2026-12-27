# 隔离级别

两个会话同时改同一行会怎样？答案不在 SQL 语句里，在**隔离级别**（isolation level）里。默认的
`READ COMMITTED` 下，同一个事务读两次可能得到两个不同的答案；换成 `REPEATABLE READ` 读是稳了，
写却可能突然报 `40001`。

这一课用 `dblink` 在一个脚本里开出第二个连接，把三种级别下的行为真跑一遍 —— 不用开两个终端，
也能看见「不可重复读」「快照」「序列化失败」到底长什么样。

**本课要点：**
- PostgreSQL 默认 `READ COMMITTED`，每条语句开始时取一次新快照
- 同一事务读两次，可能读到别人刚提交的新值（不可重复读），也可能多出几行（幻读）
- `REPEATABLE READ` 在事务第一条语句时定下快照，之后整个事务只看这一个版本
- 快照不是白拿的：改一行「别人改过」的数据会报 `40001`，应用必须整事务重试
- `SERIALIZABLE` 在快照之上再加一层 SSI 检查，用 40001 换「等价于串行执行」
- `dblink` 能在单个脚本里模拟第二个会话

```sql
-- 隔离级别：用 dblink 在同一份脚本里开第二个连接，模拟两个会话抢同一张表
DROP TABLE IF EXISTS ledger;
DROP FUNCTION IF EXISTS try_deposit(integer, numeric);

CREATE EXTENSION IF NOT EXISTS dblink;

CREATE TABLE ledger (
  id      integer PRIMARY KEY,
  owner   text          NOT NULL,
  balance numeric(10, 2) NOT NULL
);

INSERT INTO ledger VALUES (1, 'alice', 100.00), (2, 'bob', 200.00);

-- 第二个连接：同一个库、同一个用户，等于另开一个 psql 窗口
SELECT dblink_connect('peer', 'dbname=' || current_database()) AS peer_connected;

-- 默认级别就是 READ COMMITTED，每条语句取一次新快照
SHOW transaction_isolation;

-- READ COMMITTED：同一个事务里读两次，第二次能看到别人刚提交的改动和新插入的行
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT id, owner, balance FROM ledger ORDER BY id;
SELECT dblink_exec('peer', 'UPDATE ledger SET balance = balance + 50 WHERE id = 1;
                            INSERT INTO ledger VALUES (3, ''carol'', 500.00)') AS peer_work;
SELECT id, owner, balance FROM ledger ORDER BY id;
COMMIT;

-- REPEATABLE READ：第一次读就定下快照，之后别人的提交全都看不见
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT id, owner, balance FROM ledger ORDER BY id;
SELECT dblink_exec('peer', 'UPDATE ledger SET balance = balance + 50 WHERE id = 1;
                            INSERT INTO ledger VALUES (4, ''dave'', 700.00)') AS peer_work;
SELECT id, owner, balance FROM ledger ORDER BY id;
COMMIT;

-- 快照隔离不是白拿的：改一行「别人改过」的数据会被拒，把这句错误接住以免脚本中断
CREATE FUNCTION try_deposit(p_id integer, p_amount numeric) RETURNS text AS $$
BEGIN
  UPDATE ledger SET balance = balance + p_amount WHERE id = p_id;
  RETURN 'ok';
EXCEPTION WHEN serialization_failure THEN
  RETURN SQLSTATE || ' ' || SQLERRM;
END;
$$ LANGUAGE plpgsql;

BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT id, balance FROM ledger ORDER BY id;
SELECT dblink_exec('peer', 'UPDATE ledger SET balance = balance + 50 WHERE id = 1') AS peer_work;
SELECT try_deposit(1, 10) AS my_write;
COMMIT;

-- SERIALIZABLE 的读行为与 REPEATABLE READ 相同：还是那个快照，额外的检查发生在写和提交时
BEGIN ISOLATION LEVEL SERIALIZABLE;
SELECT id, balance FROM ledger ORDER BY id;
SELECT dblink_exec('peer', 'UPDATE ledger SET balance = balance + 50 WHERE id = 1') AS peer_work;
SELECT id, balance FROM ledger ORDER BY id;
COMMIT;

SELECT id, owner, balance FROM ledger ORDER BY id;

SELECT dblink_disconnect('peer') AS peer_closed;
```

`dblink_connect('peer', 'dbname=' || current_database())` 开了一个连到本库的新连接，之后每条
`dblink_exec('peer', '...')` 都在那个会话里执行、各自 autocommit —— 等于另开一个 psql 窗口。
用 `current_database()` 而不是硬写库名，换库也能跑。
先看默认级别：

```bash
 transaction_isolation
-----------------------
 read committed
(1 row)
```

然后在 `READ COMMITTED` 的事务里读两次，中间让对端改一行、插一行：

```bash
 id | owner | balance
----+-------+---------
  1 | alice |  100.00
  2 | bob   |  200.00
(2 rows)

 peer_work
------------
 INSERT 0 1
(1 row)

 id | owner | balance
----+-------+---------
  1 | alice |  150.00
  2 | bob   |  200.00
  3 | carol |  500.00
(3 rows)
```

同一个事务，两个答案：alice 从 100 变成 150，还凭空多出 carol 这一行。`READ COMMITTED` 的规矩是
**每条语句**开始时取一次新快照，所以事务里的每条 `SELECT` 看到的都可能是更新的世界。
顺便注意 `peer_work` 那列只显示 `INSERT 0 1` —— 对端明明执行了 `UPDATE` 和 `INSERT` 两句，
`dblink_exec` 只回报最后一条的命令标签，别被它骗了。

换成 `REPEATABLE READ`，同样的动作，第二次读到的还是老快照：

```bash
 id | owner | balance
----+-------+---------
  1 | alice |  150.00
  2 | bob   |  200.00
  3 | carol |  500.00
(3 rows)

 peer_work
------------
 INSERT 0 1
(1 row)

 id | owner | balance
----+-------+---------
  1 | alice |  150.00
  2 | bob   |  200.00
  3 | carol |  500.00
(3 rows)
```

对端把 alice 改成了 200、还插了 dave，我们这个事务一点都没看见。提交之后再查才会变成 200 ——
快照守恒，代价是「看到的数据可能已经过期」。这也是为什么用 `REPEATABLE READ` 做报表要小心：
你统计的是事务开始那一刻的数据库。

代价还体现在写上。对端又把 alice 加到了 250，我们拿着「alice = 200」的快照去改它：

```bash
                         my_write
-----------------------------------------------------------
 40001 could not serialize access due to concurrent update
(1 row)
```

PostgreSQL 不会静默覆盖对端的 250，也不会把我们的 200+10 叠上去，而是直接拒绝 —— 因为「基于旧快照
算出来的结果写回去」等于丢更新。这个 `40001` 就是应用日志里那句
`could not serialize access due to concurrent update` 的来源。正确做法只有一个：回滚，从头重试整个事务。

脚本里用一个带 `EXCEPTION` 的函数把错误接住，只是为了不让脚本停在半路；真实项目里要写的是重试循环。

`SERIALIZABLE` 的读行为在这里和 `REPEATABLE READ` 一模一样，区别在写和提交时多做一层 SSI
（serializable snapshot isolation）检查：

```bash
 id | balance
----+---------
  1 |  250.00
  2 |  200.00
  3 |  500.00
  4 |  700.00
(4 rows)

 id | balance
----+---------
  1 |  250.00
  2 |  200.00
  3 |  500.00
  4 |  700.00
(4 rows)
```

SSI 会记录「谁读了哪些行、谁写了哪些行」，一旦发现读-写依赖成环（两个事务各读了对方要写的行），
就回滚其中一个 —— 报的同样是 `40001`。所以 `SERIALIZABLE` 下任何一条语句乃至 `COMMIT` 都可能失败，
这也意味着它换来的保证很硬：并发执行的结果，一定和某个串行顺序执行的结果相同。脚本最后那句
`SELECT` 里 alice 是 300，两个会话的写入都在。

**常见坑：**
- 以为默认级别是 `REPEATABLE READ`。那是 MySQL/InnoDB 的默认，PostgreSQL 是 `READ COMMITTED`；
  从 MySQL 迁过来的代码最容易在这里出问题，用 `SHOW transaction_isolation` 亲自确认。
- 以为 `REPEATABLE READ` 能防写偏斜（write skew）。它只保证读一致加写冲突检测，两个事务各改各的行
  照样都能提交；要防住必须上 `SERIALIZABLE`。
- 在事务中间改级别：`SET TRANSACTION ISOLATION LEVEL` 必须在该事务第一条语句之前，写成
  `BEGIN; SELECT ...; SET TRANSACTION ...` 会报
  `ERROR: SET TRANSACTION ISOLATION LEVEL must be called before any query`。
- 把 `40001` 当普通错误吞掉。它是「可重试」错误，要重做的是整个事务；只重试出错那一条 SQL，等于把
  别人刚提交的修改覆盖掉。
- 事务开太久。`REPEATABLE READ` / `SERIALIZABLE` 的长事务拖着一个旧快照，`VACUUM` 收不掉它还能
  看见的死行，表会越胀越大（第 69 课）。

**小技巧：** 长报表用 `BEGIN ISOLATION LEVEL SERIALIZABLE READ ONLY DEFERRABLE` —— 只读事务会等到
一个「不会被 SSI 回滚」的安全快照再开始，于是一整份报表不会跑一半被 40001 打断；代价是开头可能要
等几秒。`DEFERRABLE` 只对 `SERIALIZABLE READ ONLY` 有意义，别往读写事务上加。

**动手试试：** 把冲突演示里的 `try_deposit(1, 10)` 改成 `try_deposit(2, 10)`（对端没动过第 2 行），
看它返回 `ok` —— 冲突只发生在同一行上；再在某个 `BEGIN` 之后补一句
`SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;`，确认它报 25001。

源文件：[isolation-levels.sql](../source/isolation-levels.sql)

下一课：[锁与死锁](68-locks-and-deadlocks.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)
