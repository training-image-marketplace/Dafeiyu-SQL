# 锁与死锁

两个事务改同一行时，PostgreSQL 不让它们各写一半：后来的那个**等**。等太久会超时，互相等就成了**死锁**（deadlock）。
这一课看三件事：锁在 `pg_locks` 里长什么样、谁挡着谁、`lock_timeout` 与死锁检测器各管什么。

**本课要点：**
- `SELECT ... FOR UPDATE` 锁的是**行**，`LOCK TABLE` 锁的是**表**
- `pg_locks` 里 `transactionid` 上的 `ExclusiveLock` 才是「这行被占着」的证据
- `pg_blocking_pids()` 一步问出「谁挡着它」
- `lock_timeout` 是等锁的上限，默认 `0` 表示永远等
- 死锁不用你解：检测器在 `deadlock_timeout`（默认 1s）后杀掉一个
- 死锁的根因几乎都是**加锁顺序不一致**

```sql
-- 600 个账户：锁的冲突总是发生在「行」上，不是表上
DROP TABLE IF EXISTS acct_locks;

CREATE TABLE acct_locks (
  id      integer PRIMARY KEY,
  owner   text NOT NULL,
  balance integer NOT NULL CHECK (balance >= 0)
);

INSERT INTO acct_locks
SELECT g,
       'u' || (1 + (g - 1) / 100),
       900 + g % 7 * 10
FROM generate_series(1, 600) AS g;

-- dblink 让我们在一个脚本里多开一条真连接，当作「另一个客户端」
CREATE EXTENSION IF NOT EXISTS dblink;
SELECT dblink_connect('b', 'dbname=' || current_database());
SELECT dblink_connect('r1', 'dbname=' || current_database());
SELECT dblink_connect('r2', 'dbname=' || current_database());

-- 会话 A（本脚本自己）锁住 1 号账户，先不提交
BEGIN;
SELECT id, owner, balance FROM acct_locks WHERE id = 1 FOR UPDATE;

-- A 手里有哪些锁：relation 上是 RowShareLock，行上是 transactionid 的 ExclusiveLock
SELECT locktype,
       coalesce(relation::regclass::text, '-') AS object,
       mode,
       granted
FROM pg_locks
WHERE pid = pg_backend_pid()
ORDER BY locktype, mode;

-- 会话 B 想改同一行，只给它 800ms 的耐心
SELECT dblink_exec('b', $q$SET lock_timeout = '800ms'$q$);
SELECT dblink_send_query('b', 'UPDATE acct_locks SET balance = balance + 5 WHERE id = 1');
SELECT pg_sleep(0.3);

-- B 卡在锁上：wait_event_type 是 Lock，blocked_by 指向 A 的 pid
SELECT state, wait_event_type, wait_event,
       pg_blocking_pids(pid) AS blocked_by,
       left(query, 34) AS query
FROM pg_stat_activity
WHERE pid <> pg_backend_pid()
  AND query LIKE 'UPDATE acct_locks SET balance = balance + 5%';

-- 同一条等待，从 pg_locks 看：granted = false 就是还没拿到的锁
SELECT locktype, mode, granted,
       coalesce(relation::regclass::text, '-') AS object
FROM pg_locks
WHERE NOT granted
  AND pid IN (SELECT pid FROM pg_stat_activity
              WHERE query LIKE 'UPDATE acct_locks SET balance = balance + 5%');

-- 超时之后错误落在 B 那边；A 这边只是把它的错误文本取回来
SELECT pg_sleep(1);
SELECT dblink_is_busy('b') AS b_busy;
SELECT replace(dblink_error_message('b'), chr(10), ' / ') AS b_error;

-- A 提交、锁释放。B 那条 UPDATE 什么也没写进去
COMMIT;
SELECT id, balance FROM acct_locks WHERE id = 1;

-- 死锁：两个会话以相反的顺序抢同样的两行
SELECT dblink_send_query('r1', $q$DO $b$ BEGIN PERFORM 1 FROM acct_locks WHERE id = 1 FOR UPDATE; PERFORM pg_sleep(0.2); PERFORM 1 FROM acct_locks WHERE id = 2 FOR UPDATE; END $b$ $q$);
SELECT dblink_send_query('r2', $q$DO $b$ BEGIN PERFORM 1 FROM acct_locks WHERE id = 2 FOR UPDATE; PERFORM pg_sleep(0.2); PERFORM 1 FROM acct_locks WHERE id = 1 FOR UPDATE; END $b$ $q$);
SELECT pg_sleep(1.5);

-- 结局：两个会话里一定死一个，另一个正常结束
SELECT 'r1' AS sess, dblink_is_busy('r1') AS busy,
       left(dblink_error_message('r1'), 25) AS error
UNION ALL
SELECT 'r2', dblink_is_busy('r2'), left(dblink_error_message('r2'), 25);

-- 死掉的那条，完整错误长这样（DETAIL 里的 pid 每次都不一样）
SELECT unnest(string_to_array(
         CASE WHEN dblink_error_message('r1') LIKE 'ERROR%'
              THEN dblink_error_message('r1')
              ELSE dblink_error_message('r2') END,
         chr(10))) AS error_line;

-- 死锁计数是累计的，监控把它当指标看
SELECT datname, deadlocks
FROM pg_stat_database
WHERE datname = current_database();

SELECT dblink_disconnect('r1');
SELECT dblink_disconnect('r2');
SELECT dblink_disconnect('b');

-- 收尾：B 加的 5 块没进账，两行都还在
SELECT id, balance FROM acct_locks WHERE id <= 2 ORDER BY id;
```

**会话 A 把行锁住。** 事务里的 `FOR UPDATE` 拿的不是表锁，是行锁；但它在 `pg_locks` 里表现成
一条 `transactionid` 上的 `ExclusiveLock`（行锁记在行头上，按事务号排队），对表的 `RowShareLock` 只是「我打算锁行」的意向锁：

```bash
   locktype    |     object      |      mode       | granted
---------------+-----------------+-----------------+---------
 relation      | pg_locks        | AccessShareLock | t
 relation      | acct_locks_pkey | RowShareLock    | t
 relation      | acct_locks      | RowShareLock    | t
 transactionid | -               | ExclusiveLock   | t
 virtualxid    | -               | ExclusiveLock   | t
(5 rows)
```

五行里有 `pg_locks` 自己（查系统视图也要拿锁），也有 `acct_locks_pkey`（索引扫描一样要拿锁）。
跟并发有关的是 `transactionid` 那行：它就是「1 号账户这一行被 A 占着」。

**会话 B 想改同一行。** `dblink` 在这里只是为了让一个脚本开出真并发（真实世界里那是另一个进程）。
B 卡住之后，`pg_stat_activity` 直接给出它在等什么、被谁挡：

```bash
 state  | wait_event_type |  wait_event   | blocked_by |               query
--------+-----------------+---------------+------------+------------------------------------
 active | Lock            | transactionid | {764}      | UPDATE acct_locks SET balance = ba
```

`wait_event_type = Lock` 是「在等锁」，`blocked_by = {764}` 是 A 的 pid。同一件事在 `pg_locks` 里的特征是 `granted = false`：
等待者拿 `ShareLock`、持有者拿 `ExclusiveLock`，两种模式冲突，所以必须等。

```bash
   locktype    |   mode    | granted | object
---------------+-----------+---------+--------
 transactionid | ShareLock | f       | -
```

给了 `lock_timeout = '800ms'`，B 等不了那么久。错误落在 **B 那条语句上**，A 这边一点事没有 —— 只是把 B 的错误取回来看：

```bash
 ERROR:  canceling statement due to lock timeout / CONTEXT:  while updating tuple (0,1) in relation "acct_locks"
```

注意 `CONTEXT` 比错误本身说得清楚：卡在 `acct_locks` 的 `(0,1)` 这条元组上 —— 那是 `ctid`，物理地址。
A 提交后余额还是 `910`：**超时的 UPDATE 什么都没写进去**，重试得由调用方负责。

**最后是死锁。** 两个会话以相反顺序抢同样的两行：r1 先锁 1 号再锁 2 号，r2 先锁 2 号再锁 1 号 —— 各持一把、各等一把，环就闭上了。
PostgreSQL 不给这种局面留活口：

```bash
 sess | busy |           error
------+------+---------------------------
 r1   |    0 | OK
 r2   |    0 | ERROR:  deadlock detected
```

被选中的会话拿到完整错误，`DETAIL` 就是那个环，`HINT` 指向服务端日志：

```bash
 ERROR:  deadlock detected
 DETAIL:  Process 777 waits for ShareLock on transaction 1315; blocked by process 776.
 Process 776 waits for ShareLock on transaction 1316; blocked by process 777.
 HINT:  See server log for query details.
 CONTEXT:  while locking tuple (0,1) in relation "acct_locks"
 SQL statement "SELECT 1 FROM acct_locks WHERE id = 1 FOR UPDATE"
 PL/pgSQL function inline_code_block line 1 at PERFORM
```

死的是哪一个由检测器决定，不是你能依赖的契约 —— 别写「对方一定会死」的逻辑。
能做的只有两件事：**统一加锁顺序**（都按 `id` 升序，环就构不成），以及在上层准备好重试。

**常见坑：**
- 以为「先 `SELECT` 看一眼再 `UPDATE`」是安全的。读的时候没加 `FOR UPDATE`，两个事务都读到旧值，
  各写各的 —— 这就是丢更新（lost update）。要么读-改-写全程 `FOR UPDATE`，要么直接写
  `UPDATE t SET n = n + 1`（在行锁下重算，没有丢更新的窗口）。
- `lock_timeout` 默认 `0`，也就是**无限等**。一次慢事务就能把连接池里的连接一条条钉死在等锁上；
  同类配置还有 `idle_in_transaction_session_timeout`，专治「开了事务忘了提交」。
- 死锁检测要等 `deadlock_timeout`（默认 1s）才动手；高峰期几千个事务堵着，检测本身就变成负担。
  死锁少是「设计对了」，不是「重试调得好」。
- 长事务握着的锁一直不放，还会挡住 autovacuum 回收死元组 —— 锁和膨胀常常是同一个根因。
- 外键检查拿的是 `FOR KEY SHARE`，它和 `FOR UPDATE` 冲突：改父表的被引用键会和子表插入互相卡住，
  而且这把锁出现在**另一张表**的 `pg_locks` 里，很容易找错方向。

**小技巧：** 会话级 advisory lock（`pg_advisory_lock(42)`）在**同一个会话里可重入**：连加两次都成功，解一次只减一层。
拿它当互斥锁时先确认不会同会话重入；更省心的是事务级的 `pg_advisory_xact_lock()`，事务一结束自动释放，不存在忘了解锁的永久卡死。

**动手试试：** 开两个 psql 终端。A 里 `BEGIN; UPDATE acct_locks SET balance = balance + 1 WHERE id = 1;`，B 里写同样一句会卡住；
A 执行 `COMMIT;`，B 立刻返回。再把 B 的 `lock_timeout` 设成 `500ms` 重来一遍，这次错误直接抛在 B 上。
然后把 A 的语句换成 `LOCK TABLE acct_locks IN ACCESS EXCLUSIVE MODE;` 重复实验 —— 这次连**读**都被挡住，行锁和表锁的区别就在这里。

源文件：[locks-and-deadlocks.sql](../source/locks-and-deadlocks.sql)

下一课：[MVCC 与膨胀](69-mvcc-and-bloat.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)
