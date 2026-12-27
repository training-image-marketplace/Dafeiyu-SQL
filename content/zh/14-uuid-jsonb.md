# UUID 与 JSONB

PostgreSQL 最受欢迎的两个「不那么基础」的类型：`uuid` 用来做不可推测的全局唯一标识，`jsonb` 用来存可索引、可查询的二进制编码 JSON。需要 ID 无法被猜出、能在客户端生成、或跨系统全局唯一时，UUID 就是自增整数 ID 的标准替代品。`jsonb` 则让 PostgreSQL 在半结构化数据上能和文档数据库正面竞争。

**本课要点：**
- 用 `gen_random_uuid()` 生成 UUID
- 用 `jsonb` 存和查 JSON
- `->`、`->>`、`#>`、`#>>` 运算符各自返回什么
- `@>` 包含运算符（以及它怎么用上 GIN 索引）
- `json` 与 `jsonb` 的区别

```sql
-- UUID 生成（PostgreSQL 13 起内置）
SELECT gen_random_uuid() AS id;

-- jsonb 字面量
SELECT '{"name": "Alice", "age": 30, "tags": ["admin", "beta"]}'::jsonb AS j;

-- -> 返回 jsonb（保留类型）；->> 返回 text
SELECT '{"name": "Alice"}'::jsonb -> 'name'  AS as_jsonb,
       '{"name": "Alice"}'::jsonb ->> 'name' AS as_text;

-- 数组下标（从 0 开始）
SELECT '["a", "b", "c"]'::jsonb -> 1 AS second;

-- 路径运算符：#> 返回 jsonb，#>> 返回 text
SELECT '{"user": {"address": {"city": "Paris"}}}'::jsonb #>> '{user, address, city}' AS city;

-- 包含：@> 检查右边是否被左边包含
SELECT '{"name": "Alice", "age": 30}'::jsonb @> '{"name": "Alice"}'::jsonb AS contains_alice;

-- 在真实的表上查 jsonb 列
DROP TABLE IF EXISTS docs_example;
CREATE TABLE docs_example (id integer PRIMARY KEY, data jsonb);
INSERT INTO docs_example VALUES
  (1, '{"name": "Alice", "tags": ["admin"]}'),
  (2, '{"name": "Bob",   "tags": ["beta"]}');

SELECT id, data ->> 'name' AS name
FROM docs_example
WHERE data @> '{"tags": ["admin"]}';
```

`gen_random_uuid()` 生成随机的 v4 UUID。PostgreSQL 13 起它是内置的 —— 不需要 `pgcrypto` 扩展。想要可排序、按时间递增的 ID 可以看看 UUIDv7（社区方案，原生支持还在路线图上），或者干脆用 `bigint` 加 `IDENTITY` 列。

处理 JSON 时优先用 `jsonb` 而不是 `json`。`json` 按你给的文本原样存储（连空白和键的顺序都保留）；`jsonb` 会解析、规范化，然后以二进制形式存储。你要建索引、要高效查询、几乎所有应用实际在用的都是 `jsonb`。只有需要逐字节保留原始输入时才用 `json`（很少见）。

`->` 运算符取出并返回 `jsonb`。`->>` 取出并返回 `text`（去掉 JSON 的引号）。`#>` 和 `#>>` 接受一个路径（键与下标的数组）。`@>`（「包含」）判断左边是否包含右边 —— 这是 JSON 查询的基础。

运行：

```bash
$ psql -f source/uuid-jsonb.sql postgres
                  id
--------------------------------------
 xxxxxxxx-xxxx-4xxx-xxxx-xxxxxxxxxxxx
(1 row)
 ...
 contains_alice
----------------
 t
(1 row)
 ...
```

**常见坑：**
- 拿 `data -> 'name'` 和字符串比较：`data -> 'name' = '"Alice"'` 是可以的（注意是带 JSON 引号的字符串），但你想要的通常是 `data ->> 'name' = 'Alice'`。
- 忘了建索引：在 `jsonb` 列上过滤而没有 GIN 索引就是全表扫描。`CREATE INDEX ON docs_example USING gin (data);` 能让 `@>` 之类的查询用上索引。
- 想原地改 jsonb：`UPDATE t SET data = data || '{"k": "v"}'::jsonb` 增加或替换顶层键；`jsonb_set` 用来改嵌套路径。
- `jsonb` 里的「schema 漂移」：它很灵活，但你仍得知道里面装了什么。把预期的结构写进文档，并在应用层或 `CHECK` 约束里校验。

**小技巧：** 只给你真正会查的 JSON 部分建索引。与其用 GIN 索引整列 `data`，不如索引单一路径：`CREATE INDEX ON docs_example ((data ->> 'name'));`。这是 B-tree 表达式索引 —— 小、快、精确。

**动手试试：** 用 `->>` 把 name 取成文本：`SELECT '{"name": "Alice"}'::jsonb ->> 'name';`。插入一行带嵌套数据的记录，用 `#>>` 查嵌套字段。然后给 `data` 建 GIN 索引，用 `@>` 做包含查询。

源文件：[uuid-jsonb.sql](../source/uuid-jsonb.sql)

下一课：[数组与枚举](15-arrays-and-enum.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
