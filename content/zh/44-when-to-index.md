# 何时建索引

按被索引的列过滤、排序或连接时，索引有用；它占磁盘，拖慢 `INSERT`/`UPDATE`/`DELETE`；而在小表上，规划器可能照样全表扫。所以问题不是「这一列该不该有索引」，而是「这个查询需不需要索引，哪个索引有用」。答案来自 `EXPLAIN` 和 `pg_stat_user_indexes`。

**本课要点：**
- 根本的权衡：索引 = 读更快、写更慢、占盘更多
- 哪类查询受益（等值、范围、连接、`ORDER BY`）
- 为什么低基数列很少能从普通 B-tree 受益
- 用 `pg_stat_user_indexes` 找出没被用到的索引
- `ANALYZE` 在保持统计信息新鲜上的作用

```sql
-- 对比执行计划：没有索引 vs. 有索引
DROP INDEX IF EXISTS fruits_name_idx;
EXPLAIN (FORMAT TEXT) SELECT * FROM fruits WHERE name = 'apricot';

CREATE INDEX fruits_name_idx ON fruits (name);
ANALYZE fruits;   -- 刷新规划器统计信息

EXPLAIN (FORMAT TEXT) SELECT * FROM fruits WHERE name = 'apricot';

-- 范围查询同样受益
EXPLAIN (FORMAT TEXT) SELECT * FROM fruits WHERE id BETWEEN 2 AND 4;

-- 索引使用统计 —— 数据库到底在用哪些索引？
SELECT relname AS table_name,
       indexrelname AS index_name,
       idx_scan,
       idx_tup_read
FROM pg_stat_user_indexes
WHERE schemaname = 'public'
ORDER BY idx_scan DESC
LIMIT 10;
```

B-tree 索引在下列情况下有用：

- 对被索引列做**等值查找**（`WHERE x = ?`）。
- **范围扫描**（`WHERE x BETWEEN ? AND ?`、`WHERE x < ?`）。
- 在被索引列上做**连接**（`JOIN on parent.id = child.parent_id`）。外键列一定要建索引。
- `ORDER BY` 与该索引的列和方向匹配。
- **锚定前缀 `LIKE`**（`LIKE 'abc%'`）。

下列情况下它没用（或几乎没用）：

- 查询本来就要扫掉大半张表（高选择性的临界点大约在 5–10%）。
- 列的取值种类很少（`is_active boolean` —— 索引帮不到常见分支）。
- 条件把列包进了函数（`WHERE lower(email) = ...`）—— 除非你建了表达式索引。
- 表很小（顺序扫比走索引的开销还快）。

小表上规划器常常偏爱 `Seq Scan`，哪怕索引就在那儿 —— 因为一两页读完整张表比走索引查找更便宜。这是特性，不是 bug。

`ANALYZE table` 更新规划器用来选计划的统计信息。大批量数据变动之后要跑一次；autovacuum 会按行变动阈值自动跑，但有时仍需手动来一次。

运行（需要 `fruits`）：

```bash
$ psql -f source/when-to-index.sql postgres
                        QUERY PLAN
----------------------------------------------------------
 Seq Scan on fruits  (cost=0.00..1.10 rows=1 width=14)
   Filter: (name = 'apricot'::text)
(2 rows)
CREATE INDEX
ANALYZE
                        QUERY PLAN
----------------------------------------------------------
 Index Scan using fruits_name_idx on fruits  (cost=0.14..8.16 rows=1 width=14)
   Index Cond: (name = 'apricot'::text)
(2 rows)
 ...
```

**常见坑：**
- 为「将来某天可能会跑」的查询加索引。每一个索引都拖慢所有写入。按真实负载建索引。
- 索引是另一个索引的子集。若已有 `(a, b)`，那 `(a)` 对 `a` 的*等值*查找就是冗余的。（范围扫描的行为不同。）
- 在索引列上套函数会让索引失效：`WHERE upper(name) = 'X'` 用不上 `name` 上的索引 —— 改用表达式索引或改写条件。
- 索引会随时间膨胀：定期 `REINDEX CONCURRENTLY` 让它们保持紧凑。

**小技巧：** 教科书规则：每个外键列都建索引。没有索引的连接很慢，级联删除会扫遍全表。PostgreSQL *不会*像给主键那样自动给外键列建索引。

**动手试试：** 在建索引前后各跑一次 `EXPLAIN ANALYZE`（它真的执行查询）—— 行数和耗时不会骗人。然后故意建一个坏索引（比如建在 boolean 上），看规划器直接忽略它。

源文件：[when-to-index.sql](../source/when-to-index.sql)

下一课：[执行计划](45-explain.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
