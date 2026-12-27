# 创建索引

*索引*是一种辅助数据结构，让 PostgreSQL 不必扫全表就能按列值找到行。主键会自动建一个；其他列得你自己决定：`CREATE INDEX idx ON table (col)`。默认也最有用的是 B-tree，它能加速等值（`=`）、范围（`<`、`>`、`BETWEEN`）和前缀（`LIKE 'abc%'`）查找，以及 `ORDER BY`。PostgreSQL 还提供 GIN（全文、数组、jsonb）、GiST（范围与几何）、BRIN（超大且自然有序的表）、Hash 和 SP-GiST。

**本课要点：**
- 在一列或一组列上建 B-tree 索引
- 给索引命名、列出索引
- 多列索引的列顺序及其含义
- 部分索引与表达式索引
- 生产环境用 `CREATE INDEX CONCURRENTLY`

```sql
-- 单列 B-tree 索引
CREATE INDEX IF NOT EXISTS fruits_name_idx ON fruits (name);

-- 多列索引。顺序很重要！
-- 适合按 customer_id 过滤、或按 (customer_id, id) 过滤的查询。
CREATE INDEX IF NOT EXISTS orders_customer_idx
  ON orders_example (customer_id, id);

-- 部分索引：只索引满足谓词的行。很小很快。
CREATE INDEX IF NOT EXISTS tasks_open_idx
  ON tasks_example (id) WHERE done = false;

-- 表达式索引：让用 LOWER(email) 的查询也能走索引。
-- （用临时表避免弄乱已有结构）
DROP TABLE IF EXISTS people_example;
CREATE TABLE people_example (id integer PRIMARY KEY, email text);
INSERT INTO people_example VALUES (1, 'Alice@example.com'), (2, 'bob@example.com');
CREATE INDEX people_lower_email_idx ON people_example (lower(email));

-- 用起来
SELECT * FROM people_example WHERE lower(email) = 'alice@example.com';

-- 列出表上的索引
SELECT indexname, indexdef
FROM pg_indexes
WHERE tablename IN ('fruits', 'orders_example', 'tasks_example', 'people_example')
ORDER BY tablename, indexname;
```

B-tree 索引是一棵有序的平衡树，支持 `=`、`<`、`>`、`BETWEEN`、`IS NULL`、`ORDER BY` 和 `LIKE 'prefix%'`（锚定前缀）。它是默认类型，典型 schema 里 90% 的索引都是它。

多列索引遵循*最左前缀*规则：`(a, b, c)` 上的索引能服务按 `a`、按 `(a, b)`、按 `(a, b, c)` 过滤的查询，但*不能*只按 `b` 或 `(b, c)`。把选择性最高、最常被过滤的列放最前面。

部分索引只索引谓词为真的那些行。「is_active = true」这类查询用它极合适 —— 索引更小更快，也不必覆盖那些没意思的行。表达式索引让你能索引变换后的值（`lower(email)`、`(data ->> 'name')`）。要让 `WHERE lower(email) = 'x'` 走上索引，这是唯一的办法。

`CREATE INDEX CONCURRENTLY` 建索引时不取表级写锁。它更慢（要扫两遍表）但不阻塞写入 —— 生产环境必须用。

运行（需要先建好前面那些表）：

```bash
$ psql -f source/create-index.sql postgres
CREATE INDEX
CREATE INDEX
CREATE INDEX
DROP TABLE
CREATE TABLE
INSERT 0 2
CREATE INDEX
 id |        email
----+---------------------
  1 | Alice@example.com
(1 row)
 ...
```

**常见坑：**
- 索引建得太多：每次 `INSERT`、每次更新被索引的列、每次 `DELETE`，每个索引都要跟着改。写多的表上，实际用不到的索引就是纯开销。
- 单独给低基数列建索引（比如 `boolean is_active`）通常没用 —— 查询规划器照样全表扫。与别的列组合，或者改用部分索引。
- 索引命名不统一，排查问题会很痛苦。定个约定，比如 `tablename_column_idx`。
- 不带 `CONCURRENTLY` 的 `CREATE INDEX` 会取 `ACCESS EXCLUSIVE` 锁，期间阻塞写入。生产环境永远用 `CONCURRENTLY` —— 代价是：它不能在事务里运行。

**小技巧：** `pg_stat_user_indexes` 显示每个索引被用了多少次（`idx_scan`）。定期看一眼；几周都是零扫描的索引就该考虑删掉。

**动手试试：** 只在 `customer_id` 上建一个索引，再在 `(customer_id, total)` 上建一个。看 `EXPLAIN SELECT * FROM orders_example WHERE customer_id = 1 ORDER BY total;`，看规划器选了哪个。删掉没用的那个。

源文件：[create-index.sql](../source/create-index.sql)

下一课：[何时建索引](44-when-to-index.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
