# 列类型与约束

真实的表会给每一列挑一个类型，通常还会加*约束* —— 数据库对每一行都要强制执行的规则。最常见的约束有 `NOT NULL`（这一列必须有值）、`DEFAULT`（没给值时用这个）、`CHECK`（一个必须为真的布尔表达式）、`UNIQUE`、`PRIMARY KEY`，以及 `REFERENCES`（外键）。每一种都有自己的课；这里把几种拼进一张像样的表里。

**本课要点：**
- 在一个 `CREATE TABLE` 里组合多个类型和约束
- 行内写 `DEFAULT` 和 `NOT NULL`
- 用 `CHECK` 约束表达业务规则
- 用 `timestamptz` 配 `current_timestamp` 作默认值
- 在系统目录里查看约束

```sql
DROP TABLE IF EXISTS products;

CREATE TABLE products (
  id          integer PRIMARY KEY,
  name        text NOT NULL,
  price       numeric(10, 2) NOT NULL CHECK (price >= 0),
  in_stock    boolean NOT NULL DEFAULT true,
  category    text DEFAULT 'misc',
  created_at  timestamptz NOT NULL DEFAULT current_timestamp,
  CONSTRAINT name_not_blank CHECK (length(trim(name)) > 0)
);

INSERT INTO products (id, name, price)              VALUES (1, 'Widget',    19.99);
INSERT INTO products (id, name, price, in_stock)    VALUES (2, 'Gadget',    49.99, false);
INSERT INTO products (id, name, price, category)    VALUES (3, 'Sprocket',  4.95, 'parts');

SELECT * FROM products ORDER BY id;

-- 查看表上的约束
SELECT conname, pg_get_constraintdef(oid) AS def
FROM pg_constraint
WHERE conrelid = 'products'::regclass
ORDER BY conname;
```

每个约束都是数据库对你的数据做的一个承诺。`NOT NULL` 说这个值永远在。`DEFAULT` 在 `INSERT` 没写这一列时提供一个值。`CHECK (expr)` 拒绝 `expr` 为假的行（NULL 会通过）。`PRIMARY KEY` 隐含 `NOT NULL` 和 `UNIQUE`，并创建一个索引。

约束可以写在*行内*（跟在列类型后面，像上面那样），也可以写成*表级*（所有列之后）。当规则跨多列（比如 `CHECK (start_date < end_date)`），或者你想给约束起名（`CONSTRAINT name CHECK (...)`）让报错信息更清楚时，必须用表级约束。

`timestamptz NOT NULL DEFAULT current_timestamp` 是最常见的列模式之一 —— 这一行的创建时间，按 UTC 存，永不为空，自动填。

运行：

```bash
$ psql -f source/column-types-and-constraints.sql postgres
DROP TABLE
CREATE TABLE
INSERT 0 1
INSERT 0 1
INSERT 0 1
 id |   name   | price | in_stock | category |          created_at
----+----------+-------+----------+----------+-------------------------------
  1 | Widget   | 19.99 | t        | misc     | 2024-xx-xx xx:xx:xx.xxxxxx+00
  2 | Gadget   | 49.99 | f        | misc     | 2024-xx-xx xx:xx:xx.xxxxxx+00
  3 | Sprocket |  4.95 | t        | parts    | 2024-xx-xx xx:xx:xx.xxxxxx+00
(3 rows)
 ...
```

**常见坑：**
- 本该永不为空的列忘了 `NOT NULL` —— 事后补要回填数据，在大表上还可能长时间锁表。
- `CHECK` 在表达式为 `NULL` 时会放行。要拒绝 NULL，把 `NOT NULL` 和 `CHECK` 一起用。
- 用 `now()` 当 `DEFAULT`：能用，但在长事务里每个默认值都是事务开始的时间。通常无所谓；要真正的逐行墙上时间就用 `clock_timestamp()`。
- 给大表的新列同时加 `DEFAULT` 和 `NOT NULL`，以前会重写整张表；现代 PostgreSQL（11+）在默认值是常量时不会重写，但易变的默认值仍会重写。

**小技巧：** 给约束起名。PostgreSQL 自动生成的约束名能用但难认。生产环境报错里出现 `products_price_nonneg` 这样的名字要友好得多。

**动手试试：** 试 `INSERT INTO products (id, name, price) VALUES (4, '   ', 5);`，看 `name_not_blank` 怎么把它拒掉。试 `INSERT INTO products (id, name, price) VALUES (5, 'Negative', -1);`，看价格检查被触发。然后再补一个约束：`ALTER TABLE products ADD CONSTRAINT category_valid CHECK (category IN ('misc','parts','tools'));`。

源文件：[column-types-and-constraints.sql](../source/column-types-and-constraints.sql)

下一课：[ALTER TABLE 与 DROP](18-alter-table-and-drop.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
