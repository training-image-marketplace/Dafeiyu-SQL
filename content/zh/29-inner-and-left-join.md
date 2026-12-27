# INNER JOIN 与 LEFT JOIN

Join（连接）按匹配条件把两张（或更多）表的行组合起来。关系数据就是靠它被重新拼成应用需要的形状。`INNER JOIN` 只保留两边条件都匹配的行；`LEFT JOIN`（也叫 `LEFT OUTER JOIN`）保留左表的每一行，右表没有匹配的地方填 NULL。把 join 玩透，就是把 SQL 玩透。

**本课要点：**
- 带 `ON` 的 `INNER JOIN`：只保留匹配上的行
- `LEFT JOIN`：左边全留，没匹配上时右边为 NULL
- 表别名（`c`、`o`）让查询好读
- 过滤放 `ON` 和放 `WHERE` 的区别
- `USING (col)` 作为 `ON a.col = b.col` 的简写

```sql
-- 两张小表，用来做 join
DROP TABLE IF EXISTS orders_example;
DROP TABLE IF EXISTS customers_example;

CREATE TABLE customers_example (
  id   integer PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE orders_example (
  id          integer PRIMARY KEY,
  customer_id integer,                      -- 故意不做真外键，好演示未匹配的行
  total       numeric(10, 2) NOT NULL
);

INSERT INTO customers_example VALUES (1, 'Alice'), (2, 'Bob'), (3, 'Carol');
INSERT INTO orders_example   VALUES (1, 1, 50), (2, 1, 30), (3, 99, 10);  -- 订单 3 指向一个不存在的客户

-- INNER JOIN：只保留两边都匹配的行
SELECT c.name, o.id AS order_id, o.total
FROM customers_example c
INNER JOIN orders_example o ON o.customer_id = c.id
ORDER BY o.id;

-- LEFT JOIN：每个客户都出现，哪怕没有订单
SELECT c.name, o.id AS order_id, o.total
FROM customers_example c
LEFT JOIN orders_example o ON o.customer_id = c.id
ORDER BY c.id, o.id;

-- 条件写进 ON 还是写进 WHERE，对 LEFT JOIN 影响很大。
-- “客户，以及他们金额 > 40 的订单，哪怕他们没有订单”：
SELECT c.name, o.id, o.total
FROM customers_example c
LEFT JOIN orders_example o ON o.customer_id = c.id AND o.total > 40
ORDER BY c.id;

-- 对比“有金额 > 40 订单的客户” —— WHERE 把 LEFT 变成了 INNER：
SELECT c.name, o.id, o.total
FROM customers_example c
LEFT JOIN orders_example o ON o.customer_id = c.id
WHERE o.total > 40
ORDER BY c.id;
```

`ON` 子句就是连接条件。它可以是任何布尔表达式，虽然通常就是 `parent.id = child.parent_id`。`ON` 里的条件属于 join 本身 —— 对 `LEFT JOIN` 而言，左表的行即使右表没有满足 `ON` 的行也照样留下。`WHERE` 里的条件是在 join *之后*才应用的，所以 `LEFT JOIN` 上加一个 `WHERE child.col = 'x'`，会把未匹配（NULL）的行筛掉 —— 等于把 join 变成了 `INNER JOIN`。

`USING (col)` 是两边列名相同时的简写：`USING (customer_id)` 等价于 `ON a.customer_id = b.customer_id`，而且结果里只有一列 `customer_id`，不是两列。

订单 3 的 `customer_id = 99`（没有这个 id 的客户）。`INNER JOIN` 把它丢掉；`LEFT JOIN` 保留没有订单的客户（Bob、Carol）。两者合起来才是全貌。

运行：

```bash
$ psql -f source/inner-and-left-join.sql postgres
...
 name  | order_id | total
-------+----------+-------
 Alice |        1 | 50.00
 Alice |        2 | 30.00
(2 rows)

 name  | order_id | total
-------+----------+-------
 Alice |        1 | 50.00
 Alice |        2 | 30.00
 Bob   |          |
 Carol |          |
(4 rows)
 ...
```

**常见坑：**
- `LEFT JOIN` 上写 `WHERE right_table.col = 'x'`，会顺手把你想留的未匹配行筛掉。条件属于匹配的一部分就放 `ON`，想在 join 之后过滤就放 `WHERE`。
- 在没建索引的列上 join：查询规划器只能退化成 hash join 或 merge join，可能要扫全表。给外键列建索引。
- 笛卡尔爆炸：忘了 `ON` 就变成交叉连接（`m × n` 行）。PostgreSQL 在某些情况下会警告，很多 bug 是静默的。
- `LEFT JOIN ... GROUP BY` 是“每个父行的子行数，含没有子行的父行”的标准形状。用 `count(child.id)`（不是 `count(*)`），未匹配的行才会给出 0。

**小技巧：** 别名取短而有意义。`customers_example c`、`orders_example o` 就比 `customers_example cs1`、`orders_example o1` 好读。很多风格指南建议用从表名派生的 1-3 个字符的别名。

**动手试试：** 把 `INNER JOIN` 改成 `LEFT JOIN`，看 Carol 带着 NULL 出现。试上面那两种过滤写法，确认只有一个还保留未匹配的客户。再试 `USING`：`SELECT * FROM customers_example c JOIN orders_example o ON o.customer_id = c.id;` 得变成 `SELECT * FROM customers_example c JOIN orders_example o USING (id);` —— 等等，这里两边列名不一样，得先把一个改名。那就拿两张共享列名的表来试。

源文件：[inner-and-left-join.sql](../source/inner-and-left-join.sql)

下一课：[RIGHT 和 FULL JOIN](30-right-and-full-join.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
