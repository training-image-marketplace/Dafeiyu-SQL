-- 装三个扩展，各解决一类问题：模糊搜索、大小写无关、键值对
DROP TABLE IF EXISTS product_names_73;
DROP TABLE IF EXISTS product_attrs_73;
DROP EXTENSION IF EXISTS citext;
DROP EXTENSION IF EXISTS pg_trgm;
DROP EXTENSION IF EXISTS hstore;

-- 「可用」和「已装」是两件事
SELECT name, default_version, installed_version
FROM pg_available_extensions
WHERE name IN ('pg_trgm', 'citext', 'hstore')
ORDER BY name;

CREATE EXTENSION pg_trgm;
CREATE EXTENSION citext;

-- 装完就在库里留下版本、可搬迁性和安装位置
SELECT extname, extversion, extrelocatable, extnamespace::regnamespace AS installed_in
FROM pg_extension
ORDER BY extname;

CREATE TABLE product_names_73 (
  id      integer PRIMARY KEY,
  name    text NOT NULL,
  contact citext NOT NULL
);

-- 两万件商品：名字是「工具名 + 型号」，邮箱大小写混写
INSERT INTO product_names_73 (id, name, contact)
SELECT g,
       (ARRAY['hammer', 'wrench', 'drill', 'saw', 'level', 'clamp', 'plier', 'tape'])[1 + (g % 8)]
         || ' model ' || (g % 400),
       'User' || (g % 500) || '@Example.COM'
FROM generate_series(1, 20000) AS g;

ANALYZE product_names_73;

-- text 的等值区分大小写，citext 不区分
SELECT 'Alice@Example.com'::citext = 'alice@example.com'::citext AS citext_eq,
       'Alice@Example.com'::text   = 'alice@example.com'::text   AS text_eq;

-- 所以按邮箱查用户不用 lower()：命中 User7@Example.COM 那 40 行
SELECT count(*) AS by_citext FROM product_names_73 WHERE contact = 'USER7@EXAMPLE.COM';

-- 强转回 text 就又区分大小写了
SELECT count(*) AS by_text FROM product_names_73 WHERE contact::text = 'USER7@EXAMPLE.COM';

-- LIKE '%关键词%' 本来只能全表扫
EXPLAIN (ANALYZE) SELECT count(*) FROM product_names_73 WHERE name LIKE '%wrench%';

-- trigram（三元组）GIN 索引：把子串匹配也变成索引查找
CREATE INDEX idx_products_name_trgm ON product_names_73 USING gin (name gin_trgm_ops);
EXPLAIN (ANALYZE) SELECT count(*) FROM product_names_73 WHERE name LIKE '%wrench%';

-- ILIKE 认同一只索引
EXPLAIN (ANALYZE) SELECT count(*) FROM product_names_73 WHERE name ILIKE '%WRENCH%';

-- % 是相似度运算符，similarity() 给出具体分数
SELECT similarity('wrench', 'wrnch') AS sim,
       'wrnch' % 'wrench'            AS above_threshold;

-- 拼错也能搜：word_similarity 只要求串里某一处像，阈值是会话级的 GUC
SET pg_trgm.word_similarity_threshold = 0.4;
SELECT DISTINCT name, round(word_similarity('wrnch', name)::numeric, 2) AS sim
FROM product_names_73
WHERE 'wrnch' <% name
ORDER BY sim DESC, name
LIMIT 5;

-- 另一类扩展是「加类型」：hstore 就是键值对
CREATE EXTENSION hstore;
CREATE TABLE product_attrs_73 (id integer PRIMARY KEY, attrs hstore);
INSERT INTO product_attrs_73 VALUES
  (1, 'brand=>acme, color=>red'),
  (2, 'brand=>globex, color=>blue');
SELECT id, attrs -> 'brand' AS brand, attrs -> 'color' AS color
FROM product_attrs_73
ORDER BY id;

-- CASCADE 会连带删掉用到它的列：这里 attrs 列会跟着消失
DROP EXTENSION hstore CASCADE;

-- 升级也是扩展自己的事
ALTER EXTENSION pg_trgm UPDATE;

-- 清理表；扩展留在这个库里，下次跑本课会先 DROP 再装
DROP TABLE product_names_73;
DROP TABLE product_attrs_73;
