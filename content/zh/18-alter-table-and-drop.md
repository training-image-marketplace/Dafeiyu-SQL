# ALTER TABLE 与 DROP

表会演进。`ALTER TABLE` 修改已有的表：加列、删列、改列名或表名、加约束或删约束、改列的类型、改列的默认值。`DROP TABLE` 删掉表以及表里的每一行。PostgreSQL 的模式变更（schema change）是事务性的 —— 一条 `ALTER TABLE` 失败会干净回滚，你也可以把几条 `ALTER` 包在 `BEGIN ... COMMIT` 里原子地一起生效。

**本课要点：**
- 加列、改列名、删列
- 加约束与删约束
- 用 `USING` 改列的类型
- 给表改名
- 常见改动在锁和表重写上的代价

```sql
-- ADD COLUMN：新列加在末尾
ALTER TABLE products ADD COLUMN description text;

-- 带默认值加列（PG 11+ 起常量默认值很便宜）
ALTER TABLE products ADD COLUMN sku text NOT NULL DEFAULT '';

-- 改列名
ALTER TABLE products RENAME COLUMN description TO short_desc;

-- 改列类型（需要转换时用 USING）
ALTER TABLE products ALTER COLUMN sku TYPE varchar(40);

-- 事后补约束
ALTER TABLE products ADD CONSTRAINT sku_format CHECK (sku ~ '^[A-Z0-9-]*$');

-- 删列
ALTER TABLE products DROP COLUMN short_desc;

-- 给表本身改名
ALTER TABLE products RENAME TO products_old;
ALTER TABLE products_old RENAME TO products;

-- DROP TABLE 删掉表与全部数据
-- （已注释掉，后面的课还要用 products）
-- DROP TABLE products;

SELECT tablename FROM pg_tables WHERE tablename = 'products';
```

每条 `ALTER TABLE` 都是单独一条事务性语句。你也可以把多个操作并到一句里：`ALTER TABLE t ADD COLUMN a int, ADD COLUMN b text, DROP COLUMN c;` —— 一条语句做完更快，因为表只会被碰一次。

有两个操作值得从代价角度理解：

- **加一个没有默认值（或默认值是常量）的列很快** —— PostgreSQL 只记录新列的元数据。
- **改列类型会重写整张表。** `ALTER COLUMN x TYPE bigint` 要读出并重写每一行。大表上这可能需要几个小时，而且全程持排他锁。要仔细规划；生产里常见做法是用 `pg_repack` 这类工具，或者分阶段改（新列 → 回填 → 换名）。

`ALTER TABLE ... ALTER COLUMN col TYPE new_type USING expr` 让你指定已有的值怎么转换：`ALTER COLUMN price TYPE numeric(12,2) USING price::numeric(12,2)`。

运行：

```bash
$ psql -f source/alter-table-and-drop.sql postgres
ALTER TABLE
ALTER TABLE
ALTER TABLE
ALTER TABLE
ALTER TABLE
ALTER TABLE
ALTER TABLE
ALTER TABLE
 tablename
-----------
 products
(1 row)
```

**常见坑：**
- 给已有列加 `NOT NULL` 要求该列本来就没有 NULL，并且要拿足够久的 `ACCESS EXCLUSIVE` 锁来做校验。先回填，再 `SET NOT NULL`。从 PostgreSQL 12 起，如果已存在匹配的 `CHECK` 约束，`ALTER COLUMN x SET NOT NULL` 会快很多。
- 删列不会立刻回收磁盘空间 —— 这一列只是被标成已删除。要回收就跑 `VACUUM FULL`（很重）或者重建表。
- 改列名会弄坏依赖它的视图、函数和应用代码。改名之前先搜一遍。
- 对 `ENUM` 做 `ALTER TYPE` 不能删值；加值没问题。

**小技巧：** 要做零停机的模式变更，标准套路是：加新列 → 分批回填 → 让应用双写 → 切读取 → 删旧列。Liquibase、Flyway、`pg_repack` 这类工具能帮上忙；锁由数据库负责，编排由你负责。

**动手试试：** 先把列加回来：`ALTER TABLE products ADD COLUMN notes text;`。然后改名：`ALTER TABLE products RENAME COLUMN notes TO remarks;`。再删掉：`ALTER TABLE products DROP COLUMN remarks;`。在 psql 里用 `\d products` 看结果。

源文件：[alter-table-and-drop.sql](../source/alter-table-and-drop.sql)

下一课：[主键与唯一约束](19-primary-keys-and-unique.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
