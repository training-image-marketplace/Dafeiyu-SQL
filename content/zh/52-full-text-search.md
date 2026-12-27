# 全文检索

PostgreSQL 自带一个够用的全文检索引擎 —— 大多数应用不需要 Elasticsearch，也不需要 Solr。核心抽象是 `tsvector`（文档解析并归一化后的表示）和 `tsquery`（解析后的搜索表达式）。给 `tsvector` 建 GIN 索引，你就能用纯 SQL 拿到带词干还原、排序和多语言支持的快速文本搜索。

**本课要点：**
- `to_tsvector` 与 `to_tsquery`
- 用 `@@` 运算符拿向量匹配查询
- 配置语言（english、simple 等）
- 用 GIN 索引加速搜索
- 用 `ts_rank` 给结果排序

```sql
-- 准备
DROP TABLE IF EXISTS docs_fts;
CREATE TABLE docs_fts (
  id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title text NOT NULL,
  body  text NOT NULL
);

INSERT INTO docs_fts (title, body) VALUES
  ('Postgres tips',    'PostgreSQL is a powerful relational database with full-text search built in.'),
  ('SQL joins',        'Inner joins keep matching rows; left joins keep all left rows.'),
  ('Indexing',         'B-tree indexes speed up equality and range queries. GIN indexes are great for arrays and text search.'),
  ('Cats',             'Cats are not databases. This sentence exists to add noise.');

-- to_tsvector 做分词、归一化并去掉停用词
SELECT to_tsvector('english', 'PostgreSQL has powerful full-text search') AS v;

-- to_tsquery 把查询串变成 tsquery
SELECT to_tsquery('english', 'powerful & search') AS q;

-- @@ 判断「这份文档是否匹配这条查询？」
SELECT title
FROM docs_fts
WHERE to_tsvector('english', title || ' ' || body) @@ to_tsquery('english', 'powerful & search');

-- websearch_to_tsquery：解析 Google 风格的输入（引号、OR、-排除）
SELECT title
FROM docs_fts
WHERE to_tsvector('english', title || ' ' || body) @@ websearch_to_tsquery('english', 'index OR join -cats');

-- 加一个生成式 tsvector 列 + GIN 索引，规模上去也能快查
ALTER TABLE docs_fts ADD COLUMN search_tsv tsvector
  GENERATED ALWAYS AS (to_tsvector('english', title || ' ' || body)) STORED;

CREATE INDEX docs_fts_search_idx ON docs_fts USING gin (search_tsv);

-- 给结果排序
SELECT title, ts_rank(search_tsv, websearch_to_tsquery('english', 'database search')) AS rank
FROM docs_fts
WHERE search_tsv @@ websearch_to_tsquery('english', 'database search')
ORDER BY rank DESC;

DROP TABLE IF EXISTS docs_fts;
```

`to_tsvector('english', text)` 把输入分词、转小写、套上英文词干还原器（于是 `running` 和 `runs` 归到同一个词根）、去掉停用词（`the`、`a`、`is`），返回一个 `tsvector` —— 一张排好序的归一化词条表，带位置。不同的*配置*（`english`、`simple`、`german`、`russian`……）实现不同的词干与停用词规则。

`to_tsquery` 解析表达式：`&`（与）、`|`（或）、`!`（非）、`<->`（紧随）。`websearch_to_tsquery` 接受更友好的语法 —— 双引号短语、`OR` 关键字、`-` 排除。面向用户的搜索框，背后该用后者。

`@@` 运算符判断一个 `tsvector` 是否匹配一个 `tsquery`。配上 `tsvector` 上的 `GIN` 索引，就是 PostgreSQL 走文本搜索的快路径。上面的写法用了*生成列*，它始终反映 `title || ' ' || body` —— 不需要触发器，也不会忘了更新。

运行：

```bash
$ psql -f source/full-text-search.sql postgres
DROP TABLE
CREATE TABLE
INSERT 0 4
                              v
---------------------------------------------------------------
 'built':9 'database':5 'full-text':7 'postgresql':1 'powerful':3 'relat':4 'search':8
(1 row)
 ...
```

**常见坑：**
- 在 `WHERE` 里直接调 `to_tsvector('english', ...)` 而不建表达式索引，索引就白建了。要么给表达式建索引，要么用生成列。
- 语言配置选错：`to_tsvector('english', russian_text)` 出来的词干毫无意义。配置要跟数据对上。
- `LIKE '%foo%'` 不是全文检索。那是子串匹配，没有 trigram 索引时很慢，也不懂词干和停用词。自然语言查询请用全文检索。
- 多语言数据可能需要把语言和文本一起存下来，并把配置做成参数。

**小技巧：** 需要子串或模糊匹配、又不需要词干还原时，`pg_trgm` 扩展提供基于 trigram 的相似度（`similarity(a, b)`）和能让 `LIKE '%foo%'` 高效走的索引。它常和全文检索搭配使用。

**动手试试：** 多插几份文档再搜。用 `<->` 做短语查询：`to_tsquery('english', 'full <-> text')` 精准匹配 "full text"。再加上 `ts_headline('english', body, query)`，把每条结果命中的片段高亮出来。

源文件：[full-text-search.sql](../source/full-text-search.sql)

下一课：[VACUUM 与 ANALYZE](53-vacuum-and-analyze.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
