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
