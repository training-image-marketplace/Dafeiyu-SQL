# JSONB 与 GIN

第 14 课讲过 `->`、`->>`、`@>` 和「要建 GIN 索引」。这一课讲到底：GIN 能为**哪些**条件加速、
哪几种写法会让索引白建、`jsonb_ops` 和 `jsonb_path_ops` 怎么取舍，以及从 jsonb 里取出来的标量该用什么索引。

只要你把「字段经常变」的东西塞进 jsonb（事件日志、商品属性、第三方回调体），迟早会撞上这些：查询慢、
索引建了没用、跨版本升级后行为变了。

**本课要点：**
- GIN 加速的是「包含 / 存在」判断：`@>`、`?`、`?|`、`?&`、`@?`、`@@`
- 标量大小比较（`amount > 990`）GIN 帮不上，要 B-tree 表达式索引
- 表达式索引的括号必须包住整个表达式，且与查询**逐字一致**
- 同一个表达式 B-tree 还能供 `ORDER BY` 用，省掉一次排序
- `jsonb_path_ops` 更小，但 `?` `?|` `?&` 直接失效
- 条件写在子字段上（`payload -> 'tags' @> ...`）用不上整列的索引

```sql
-- 两万条订单事件：payload 是半结构化的下单信息，字段随时会加
DROP TABLE IF EXISTS order_events_72;

CREATE TABLE order_events_72 (
  id          integer PRIMARY KEY,
  happened_on date NOT NULL,
  payload     jsonb NOT NULL
);

INSERT INTO order_events_72 (id, happened_on, payload)
SELECT g,
       DATE '2026-01-01' + (g % 90),
       jsonb_build_object(
         'order',  g,
         'region', (ARRAY['north', 'south', 'east', 'west'])[1 + (g % 4)],
         'status', (ARRAY['paid', 'refunded', 'pending'])[1 + (g % 3)],
         'amount', g % 1000,
         'tags',   jsonb_build_array('t' || (g % 5),
                                     CASE WHEN g % 7 = 0 THEN 'vip' ELSE 'std' END)
       )
       -- 只有每 100 单里有一单带优惠券
       || CASE WHEN g % 100 = 0 THEN '{"voucher": "NEWYEAR"}'::jsonb ELSE '{}'::jsonb END
FROM generate_series(1, 20000) AS g;

ANALYZE order_events_72;

-- 没有索引：两万行全扫，north 占了四分之一
EXPLAIN (ANALYZE) SELECT count(*) FROM order_events_72 WHERE payload @> '{"region": "north"}';

-- 整列的 GIN 索引：@> 走位图索引扫描
CREATE INDEX idx_events_payload ON order_events_72 USING gin (payload);
EXPLAIN (ANALYZE) SELECT count(*) FROM order_events_72 WHERE payload @> '{"region": "north"}';

-- 默认的 jsonb_ops 还支持「键是否存在」：? ?| ?&
EXPLAIN (ANALYZE) SELECT count(*) FROM order_events_72 WHERE payload ? 'voucher';

-- 标量比较走不了 GIN：GIN 里没有 amount 的大小顺序
EXPLAIN (ANALYZE) SELECT count(*) FROM order_events_72
WHERE (payload ->> 'amount')::int > 990;

-- 给「取出来的标量」建 B-tree 表达式索引，外层括号要包住整个表达式
CREATE INDEX idx_events_amount ON order_events_72 (((payload ->> 'amount')::int));
EXPLAIN (ANALYZE) SELECT count(*) FROM order_events_72
WHERE (payload ->> 'amount')::int > 990;

-- 同一个表达式索引还能顺手供 ORDER BY 用，省掉一次排序
EXPLAIN (ANALYZE) SELECT id FROM order_events_72
ORDER BY (payload ->> 'amount')::int DESC
LIMIT 5;

-- 换一种运算符类：jsonb_path_ops 更小，但只认 @> @? @@
CREATE INDEX idx_events_payload_path ON order_events_72 USING gin (payload jsonb_path_ops);
SELECT pg_size_pretty(pg_relation_size('idx_events_payload'))      AS jsonb_ops,
       pg_size_pretty(pg_relation_size('idx_events_payload_path')) AS path_ops,
       pg_size_pretty(pg_relation_size('order_events_72'))         AS heap;

DROP INDEX idx_events_payload;

-- 只剩 jsonb_path_ops：? 用不上了，退回全表扫
EXPLAIN (ANALYZE) SELECT count(*) FROM order_events_72 WHERE payload ? 'voucher';

-- 但 @> 照样走索引
EXPLAIN (ANALYZE) SELECT count(*) FROM order_events_72 WHERE payload @> '{"region": "north"}';

-- 条件写在子字段上，整列的索引就用不上
EXPLAIN (ANALYZE) SELECT count(*) FROM order_events_72 WHERE payload -> 'tags' @> '["vip"]';

-- 写成对整列的包含才走 GIN（jsonb 的数组包含是「子集」语义）
EXPLAIN (ANALYZE) SELECT count(*) FROM order_events_72 WHERE payload @> '{"tags": ["vip"]}';

-- jsonpath 里只有等值能被 GIN 提取，@@ 等值比较走索引
EXPLAIN (ANALYZE) SELECT count(*) FROM order_events_72 WHERE payload @@ '$.voucher == "NEWYEAR"';

-- 大小比较提取不出来，还是全表扫
EXPLAIN (ANALYZE) SELECT count(*) FROM order_events_72 WHERE payload @? '$.amount ? (@ > 990)';

-- 真结果：带 vip 标签的订单
SELECT id,
       payload ->> 'region'        AS region,
       (payload ->> 'amount')::int AS amount,
       payload -> 'tags'           AS tags
FROM order_events_72
WHERE payload @> '{"tags": ["vip"]}'
ORDER BY id
LIMIT 5;
```

**先看索引到底省了多少。** 未建索引时，`@> '{"region": "north"}'` 是全表扫 20000 行、丢掉 15000 行；
建了 GIN 之后换成位图索引扫描：

```bash
   ->  Seq Scan on order_events_72  (cost=0.00..653.00 rows=6061 width=0) (actual time=0.004..2.281 rows=5000 loops=1)
         Filter: (payload @> '{"region": "north"}'::jsonb)
         Rows Removed by Filter: 15000
 Execution Time: 2.398 ms

   ->  Bitmap Heap Scan on order_events_72  (cost=61.60..540.36 rows=6061 width=0) (actual time=0.332..1.316 rows=5000 loops=1)
         Recheck Cond: (payload @> '{"region": "north"}'::jsonb)
         Heap Blocks: exact=403
         ->  Bitmap Index Scan on idx_events_payload
 Execution Time: 1.443 ms
```

只快了不到一倍 —— 因为四分之一的行都命中，位图仍然要回 403 个数据页。同一个索引，换成选择性好的条件
（`payload ? 'voucher'`，20000 行里只有 200 行带这个键）就是另一个量级：`1.175 ms` 降到 `0.115 ms`。
**GIN 不是变魔术，它只是把「找到候选行」这一步从顺序扫变成查索引。**

**GIN 管不了大小比较。** `(payload ->> 'amount')::int > 990` 在 GIN 面前只能全表扫，因为索引里没有
数值顺序。给它单独建一条 B-tree 表达式索引，注意外层括号要包住整个表达式：

```bash
   ->  Seq Scan on order_events_72  ... Filter: (((payload ->> 'amount'::text))::integer > 990)
 Execution Time: 1.987 ms

CREATE INDEX idx_events_amount ON order_events_72 (((payload ->> 'amount')::int));
   ->  Bitmap Index Scan on idx_events_amount  (actual time=0.018..0.018 rows=180 loops=1)
         Index Cond: (((payload ->> 'amount'::text))::integer > 990)
 Execution Time: 0.053 ms
```

同一条索引还能顺手把 `ORDER BY (payload ->> 'amount')::int DESC LIMIT 5` 变成反向索引扫描，
计划里根本没有 `Sort` 节点：

```bash
 Limit  (cost=0.29..0.82 rows=5 width=8) (actual time=0.006..0.007 rows=5 loops=1)
   ->  Index Scan Backward using idx_events_amount on order_events_72  (actual time=0.005..0.007 rows=5 loops=1)
```

**运算符类是取舍，不是升级。** `jsonb_path_ops` 只把「路径 + 值」的哈希写进索引，因此更小 —— 这份数据上
只小 7%（1528 kB → 1416 kB），键越多差距越明显：

```bash
 jsonb_ops | path_ops |  heap
-----------+----------+---------
 1528 kB   | 1416 kB  | 3224 kB
```

代价是它不认 `?`、`?|`、`?&`。把默认索引删掉、只留 `jsonb_path_ops` 之后，同一个
`WHERE payload ? 'voucher'` 从索引扫描退回全表扫（`0.115 ms` → `1.175 ms`），而 `@>` 照旧走索引。

**两个「写了但没生效」的典型。** 一是把条件写在子字段上：`payload -> 'tags' @> '["vip"]'` 的左边是个
表达式，整列的 GIN 无从下手，全表扫；改成对整列做包含 `payload @> '{"tags": ["vip"]}'` 立刻走位图扫描
（jsonb 的数组包含是**子集**语义，`{"tags": ["vip"]}` 只要求 tags 里含有 `vip`）。二是 jsonpath：
GIN 只能从 jsonpath 里提取等值和包含，`@@ '$.voucher == "NEWYEAR"'` 走索引，而
`@? '$.amount ? (@ > 990)'` 这种范围判断仍然是 `Seq Scan`（`2.711 ms`）。

**常见坑：**
- 拿 `data -> 'k'` 和普通字符串比：左边是 jsonb，`= 'Alice'` 永远为假，要写 `data ->> 'k'`。
- 索引建在整列上，查询却对子字段过滤（`data->'x' @> ...`、`data#>>'{a,b}' = ...`）—— 规划器用不上，
  只能给那个具体表达式另建索引。
- 用了 `jsonb_path_ops` 之后发现 `?` 变慢，以为是版本问题，其实是运算符类不支持。
- 表达式索引少写了转换：索引是 `((data ->> 'amount')::int)`，查询写 `data ->> 'amount' > '990'` 就是
  文本比较（`'1000' < '990'` 为真），既用不上索引，结果也是错的。
- 高频 `UPDATE` 大 jsonb：整列重写、TOAST 膨胀，表和索引一起胀。要频繁改的字段别塞进 jsonb。

**小技巧：** 热字段用生成列固化下来，索引和查询都不用写表达式：
`ALTER TABLE t ADD COLUMN status text GENERATED ALWAYS AS (payload ->> 'status') STORED;` 再
`CREATE INDEX ON t (status)`，查询写 `WHERE status = 'paid'` —— 比满屏 `((payload ->> 'status'))`
好维护，也省掉一次函数调用。

**动手试试：** 把 `> 990` 那条查询改成不带转换的文本比较 `payload ->> 'amount' > '99'`，
它只返回 `200` 行；加上 `::int` 则是 `18000` 行 —— 差了 90 倍，这就是「索引和查询表达式必须逐字一致」
之外的语义陷阱。再试 `SET enable_seqscan = off` 逼规划器用 GIN 跑 `@? '$.amount ? (@ > 990)'`：
索引确实被用上了，但 `Index Cond` 一次命中 20000 行再逐行 recheck，`55.6 ms`，比全表扫还慢 20 倍。

源文件：[jsonb-and-gin.sql](../source/jsonb-and-gin.sql)

下一课：[扩展生态](73-extensions.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)
