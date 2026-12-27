# LIMIT 与 OFFSET

`LIMIT n` 最多返回 `n` 行。`OFFSET m` 跳过结果里前 `m` 行。两个合起来就是经典的按页分页：第 `k` 页、每页 `p` 行，写成 `LIMIT p OFFSET (k - 1) * p`。没有 `ORDER BY`，「前」就没有意义 —— `LIMIT`/`OFFSET` 一定要配明确的排序。

**本课要点：**
- 用 `LIMIT` 限制结果条数
- 用 `OFFSET` 跳过行
- 分页的写法与代价
- 为什么 offset 分页在大表上扩展性差
- keyset（游标）分页是更好的替代

```sql
-- 按 id 排序的前两行
SELECT * FROM fruits ORDER BY id LIMIT 2;

-- 跳一行再取两行：第 2、3 行
SELECT * FROM fruits ORDER BY id LIMIT 2 OFFSET 1;

-- 每页 3 行的第 2 页
SELECT * FROM fruits ORDER BY id LIMIT 3 OFFSET 3;

-- keyset 分页：取 id > last_seen_id 的行
SELECT * FROM fruits WHERE id > 2 ORDER BY id LIMIT 2;
```

`LIMIT 2 OFFSET 1` 读作「取两行，跳过一行之后」。内部实现上，PostgreSQL 仍要算出到 `OFFSET + LIMIT` 为止的所有行再把 offset 部分丢掉 —— 每页 50 行翻到第 10,000 页，意味着要扫 500,050 行。offset 分页前几页没问题，翻深了就很糟。

keyset 分页（也叫*游标分页*或 *seek* 分页）拿上次见到的值当过滤条件：`WHERE id > $last_id ORDER BY id LIMIT 50`。不管翻到多深，这条查询只碰接下来的 50 行。它要求这一列上有索引（通常是主键或 `created_at, id`），但这是生产系统里的标准做法。

运行（需要前面课程里的 `fruits`）：

```bash
$ psql -f source/limit-offset.sql postgres
 id |  name
----+--------
  1 | apple
  2 | banana
(2 rows)

 id |  name
----+--------
  2 | banana
  3 | cherry
(2 rows)
 ...
```

**常见坑：**
- 没有 `ORDER BY` 的 `LIMIT 10` 返回*某*十行 —— 而且不同次执行选出的可能不一样。永远排序。
- 排序键相同的两行可能在不同页上换位置。加一个打破并列的键（`ORDER BY created_at DESC, id DESC`）让分页稳定。
- 深 offset 很慢。无限滚动翻到第 1,000 页时，换 keyset。
- `OFFSET` 也用在 `SELECT ... FOR UPDATE` 的模式里，可能和行锁配合得不好；要批量处理的话，按主键做 keyset 同样是更安全的写法。

**小技巧：** PostgreSQL 也接受 `FETCH FIRST n ROWS ONLY`（SQL 标准写法），等价于 `LIMIT n`。`FETCH FIRST n ROWS WITH TIES` 在边界上有并列时会多返回几行 —— 做 top-N 查询很方便。

**动手试试：** 算「第三大的 fruit id」：`SELECT id FROM fruits ORDER BY id DESC LIMIT 1 OFFSET 2;`。再试 `OFFSET 0`、`OFFSET 1` 等等。最后改写成 keyset 分页：`SELECT id FROM fruits WHERE id < (some_value) ORDER BY id DESC LIMIT 1`。

源文件：[limit-offset.sql](../source/limit-offset.sql)

下一课：[DISTINCT](08-distinct.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
