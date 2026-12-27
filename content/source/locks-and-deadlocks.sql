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
