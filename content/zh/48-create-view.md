# 视图

*视图*（view）是一条存了名字的 `SELECT`。你可以像查表一样查它，但行是每次现场算出来的 —— 什么都不存。视图特别适合藏复杂度（一个大的连接藏在短名字后面）、做列级权限（只给视图授 `SELECT`，不给底表）、以及在底层表结构演化时给应用一个稳定的接口。PostgreSQL 还支持*物化视图*，那个是真的把行存下来 —— 那是下一课。

**本课要点：**
- 用 `CREATE OR REPLACE VIEW` 创建与替换视图
- 可更新视图及其必须满足的规则
- 用 `WITH CHECK OPTION` 强制更新不越出视图范围
- 只授予视图级访问权限，而不暴露底表
- 列出与删除视图

```sql
-- 一个简单视图：客户 + 他们的订单数
CREATE OR REPLACE VIEW customer_orders AS
SELECT c.id, c.name, count(o.id) AS order_count, COALESCE(sum(o.total), 0) AS total_spent
FROM customers_example c
LEFT JOIN orders_example o ON o.customer_id = c.id
GROUP BY c.id, c.name;

-- 像表一样用它
SELECT * FROM customer_orders WHERE total_spent > 0 ORDER BY total_spent DESC;

-- 简单的可更新视图（无连接、无聚合、无 DISTINCT）
CREATE OR REPLACE VIEW alice_orders AS
SELECT * FROM orders_example WHERE customer_id = 1;

-- 可以通过可更新视图 INSERT
INSERT INTO alice_orders (id, customer_id, total) VALUES (10, 1, 99.00);

-- WITH CHECK OPTION：拒绝不满足视图 WHERE 的 INSERT/UPDATE
CREATE OR REPLACE VIEW alice_orders_strict AS
SELECT * FROM orders_example WHERE customer_id = 1
WITH CHECK OPTION;

-- 下面这句会失败，因为 customer_id = 2 不在视图范围内
-- INSERT INTO alice_orders_strict (id, customer_id, total) VALUES (11, 2, 1.00);

-- 列出视图
SELECT viewname, definition
FROM pg_views
WHERE schemaname = 'public'
ORDER BY viewname;

-- 删除视图
DROP VIEW IF EXISTS alice_orders;
DROP VIEW IF EXISTS alice_orders_strict;
DROP VIEW IF EXISTS customer_orders;
```

视图是*虚拟*的：每次对视图 `SELECT` 都会重跑底层查询。没有缓存 —— 视图本质上就是一段被查询规划器内联展开的宏。所以视图永远不会过期，但也意味着它本身不带来性能收益；它解决的是*抽象*，不是速度。

*可更新视图* —— 那些能干净地映射到单张基表、且不含聚合、连接、`DISTINCT` 或集合运算的 —— 接受 `INSERT`、`UPDATE`、`DELETE`，动作落在基表上。`WITH CHECK OPTION` 是安全带：防止 `UPDATE` 把一行搬到视图谓词*之外*。

视图已存在时，`CREATE OR REPLACE VIEW` 更新它的定义。列清单和类型必须保持兼容 —— 不能这样删列或改名，那种情况只能先 drop 再重建。

运行（需要 `customers_example` 和 `orders_example`）：

```bash
$ psql -f source/create-view.sql postgres
CREATE VIEW
 id | name  | order_count | total_spent
----+-------+-------------+-------------
  1 | Alice |           2 |       80.00
(1 row)
 ...
```

**常见坑：**
- 视图没有魔法般的性能加成 —— 每条查询都会把它内联展开。重复的重活考虑用物化视图。
- 可更新视图的规则很硬：只要有聚合、`DISTINCT`、`GROUP BY`、集合运算或多张基表，视图通常就不可更新。硬要写的话可以挂 `INSTEAD OF` 触发器，但那属于进阶内容。
- 如果视图被其他对象引用，`CREATE OR REPLACE VIEW` 不能改列名或列类型。这种情况只能 drop 再重建。
- 视图会藏住昂贵的连接，所以对视图写的一行语句可能跑好几秒。用 `EXPLAIN` 看看。

**小技巧：** 视图在应用安全上是把被低估的工具。应用角色只授视图的 `SELECT`，而视图只返回该看的列（比如不含 `password_hash`），底表自然受保护。

**动手试试：** 建一个列出没有订单的客户的视图（`HAVING count(o.id) = 0`）。在 psql 里用 `\d customer_orders` 看视图结构。再建一个只覆盖单个客户的可 `UPDATE` 视图，通过它更新，观察底表跟着变。

源文件：[create-view.sql](../source/create-view.sql)

下一课：[物化视图](49-materialized-views.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
