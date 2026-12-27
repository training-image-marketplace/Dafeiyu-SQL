# 函数与 PL/pgSQL

PostgreSQL 允许你自定义函数。最简单的是 *SQL 函数* —— 函数体就是一条或几条 SQL 语句，PostgreSQL 往往能把它们内联掉。更强的是 *PL/pgSQL 函数* —— 用服务端内置的过程语言写，有变量、循环、条件、异常。触发器、复杂业务逻辑、一次性的运维脚本，用的都是 PL/pgSQL。另外还有 PL/Python、PL/Perl 等，但 PL/pgSQL 永远可用，也是最该先学的。

**本课要点：**
- `CREATE FUNCTION` 语法
- `LANGUAGE sql` 与 `LANGUAGE plpgsql` 的区别
- 易变性分类：`IMMUTABLE`、`STABLE`、`VOLATILE`
- PL/pgSQL 里的变量、`IF`、`LOOP` 和 `RAISE NOTICE`
- `SECURITY DEFINER` 与 `search_path` 警告

```sql
-- 一个简单的 SQL 函数
CREATE OR REPLACE FUNCTION square(x integer)
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT x * x;
$$;

SELECT square(7) AS result;

-- 返回集合（多行）的 SQL 函数
CREATE OR REPLACE FUNCTION recent_orders(min_total numeric)
RETURNS TABLE (id integer, customer_id integer, total numeric)
LANGUAGE sql
STABLE
AS $$
  SELECT id, customer_id, total
  FROM orders_example
  WHERE total >= min_total
  ORDER BY id;
$$;

SELECT * FROM recent_orders(20);

-- 带控制流的 PL/pgSQL 函数
CREATE OR REPLACE FUNCTION classify_total(total numeric)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  result text;
BEGIN
  IF total IS NULL THEN
    result := 'unknown';
  ELSIF total < 20 THEN
    result := 'small';
  ELSIF total < 100 THEN
    result := 'medium';
  ELSE
    result := 'large';
  END IF;
  RETURN result;
END;
$$;

SELECT id, total, classify_total(total) AS bucket
FROM orders_example
ORDER BY id;

-- 一个会循环并用 RAISE NOTICE（相当于打印语句）的函数
CREATE OR REPLACE FUNCTION ping(n integer)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  i integer;
BEGIN
  FOR i IN 1..n LOOP
    RAISE NOTICE 'ping %', i;
  END LOOP;
  RETURN n;
END;
$$;

SELECT ping(3);

-- 清理
DROP FUNCTION IF EXISTS square(integer);
DROP FUNCTION IF EXISTS recent_orders(numeric);
DROP FUNCTION IF EXISTS classify_total(numeric);
DROP FUNCTION IF EXISTS ping(integer);
```

一个函数声明包含名字、参数表、返回类型、语言、可选的易变性声明和函数体。函数体用*美元引号*（`$$ ... $$`）括起来 —— 这样体里的引号就不用转义。真需要嵌套美元引号时，用 `$tag$ ... $tag$`。

**易变性（volatility）分类**对性能至关重要：

- `IMMUTABLE`：相同输入永远得到相同输出，不涉及任何数据库状态。查询规划器可以把这类调用常量折叠进表达式，甚至在建计划时就预先算出结果。用于数学计算、字符串格式化、确定性变换。
- `STABLE`：*在单条语句内*相同输入得到相同输出，但跨语句可能不同（例如读表的函数）。规划器可以在该语句内缓存结果。
- `VOLATILE`（默认）：即使在一条语句内也可能返回不同结果（例如 `random()`、`now()`、任何修改数据的操作）。规划器每次都重新求值。

易变性标错，执行计划就会错 —— 新手往往全留 `VOLATILE`，然后一直付代价。只要属实，就把函数标成 `IMMUTABLE` / `STABLE`。

运行：

```bash
$ psql -f source/functions-and-plpgsql.sql postgres
CREATE FUNCTION
 result
--------
     49
(1 row)
 ...
NOTICE:  ping 1
NOTICE:  ping 2
NOTICE:  ping 3
 ping
------
    3
(1 row)
```

**常见坑：**
- 定义 `SECURITY DEFINER` 函数（以函数所有者身份运行）却不设置 `search_path`，是公认的提权套路。这类函数里一定要写 `SET search_path = pg_catalog, public`。
- 函数其实会读表，却标成 `IMMUTABLE` —— 规划器会缓存一个错的值。`IMMUTABLE` 只留给真正的数学/字符串函数。
- 按参数类型重载（overload）是允许的，但很容易用歪。`recent_orders(numeric)` 和 `recent_orders(integer)` 是两个不同的函数，小心的调用可能意外命中错的那个。
- PL/pgSQL 是按行解析、大小写不敏感的。函数体里碰到保留字要小心。

**小技巧：** 存储过程（`CREATE PROCEDURE`，PostgreSQL 11+）和函数类似，但能在体内管理事务（体内 `COMMIT`、`ROLLBACK`）。要返回值就用函数，需要控制事务的批处理就用存储过程。

**动手试试：** 写一个 `IMMUTABLE` 的 SQL 函数 `discount(price, pct)`，返回打折后的价格。在查询里用它：`SELECT id, total, discount(total, 10) FROM orders_example;`。再写一个 PL/pgSQL 函数，用循环或一条 SQL 返回每个客户的最大订单金额（SQL 写法快得多 —— 两种都试一下看差别）。

源文件：[functions-and-plpgsql.sql](../source/functions-and-plpgsql.sql)

下一课：[触发器](51-triggers.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
