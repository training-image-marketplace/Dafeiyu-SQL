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
