# 自连接

*自连接*（self-join）就是一张表和自己连。给它两个别名，PostgreSQL 才分得清你说的是哪一份，再用一个条件把行关联起来。只要数据在描述同类行之间的关系 —— 员工和他们的经理、评论和它的父评论、前任和后继 —— 自连接就会登场。任意层级的层次结构要用递归 CTE（后面的课程会讲）；只有一层的话，自连接简单又快。

**本课要点：**
- 用两个别名把表连到自己
- 自连接时选 `INNER` 还是 `LEFT`
- 给单层层次结构建模（员工 → 经理）
- 瞥一眼用递归 CTE 处理任意层级
- 把列名起清楚

```sql
DROP TABLE IF EXISTS employees_example;
CREATE TABLE employees_example (
  id         integer PRIMARY KEY,
  name       text NOT NULL,
  manager_id integer REFERENCES employees_example(id)
);

INSERT INTO employees_example VALUES
  (1, 'Alice',  NULL),    -- 层次结构的顶层
  (2, 'Bob',    1),       -- 汇报给 Alice
  (3, 'Carol',  1),       -- 汇报给 Alice
  (4, 'Dave',   2),       -- 汇报给 Bob
  (5, 'Eve',    2);       -- 汇报给 Bob

-- 一层：员工和他们的直接经理
SELECT e.name AS employee, m.name AS manager
FROM employees_example e
LEFT JOIN employees_example m ON e.manager_id = m.id
ORDER BY e.id;

-- 统计每个经理的直接下属
SELECT m.name AS manager, count(e.id) AS direct_reports
FROM employees_example m
LEFT JOIN employees_example e ON e.manager_id = m.id
GROUP BY m.id, m.name
ORDER BY m.id;

-- 尝一口递归：一直到顶的完整链条（CTE 那课会完整讲）
WITH RECURSIVE chain AS (
  SELECT id, name, manager_id, 1 AS depth
  FROM employees_example
  WHERE id = 4                                       -- 从 Dave 开始
  UNION ALL
  SELECT e.id, e.name, e.manager_id, c.depth + 1
  FROM employees_example e
  JOIN chain c ON e.id = c.manager_id
)
SELECT * FROM chain;
```

在 `FROM employees_example e LEFT JOIN employees_example m ON e.manager_id = m.id` 里，`e` 是*员工*那一行，`m` 是*经理*那一行。两者指向同一张物理表 —— PostgreSQL 把别名当作独立的副本。用 `LEFT JOIN` 意味着没有经理的员工（Alice）也会出现，经理那几列是 NULL。

第二个查询里的 `count(e.id)`（而不是 `count(*)`）是标准写法：`count(*)` 会把未匹配行的 NULL 也数进去，让每个叶子经理都错误地得到至少 1 个直接下属。`count(e.id)` 只数非 NULL 的 id —— 真正的下属。

末尾那个递归 CTE 是 [CTE 那一课](38-cte.md)的预览。`WITH RECURSIVE` 让你沿任意深度遍历 —— 锚点行（Dave）是起点，递归步骤再连回 `chain`，一次往上爬一层。

运行：

```bash
$ psql -f source/self-join.sql postgres
DROP TABLE
CREATE TABLE
INSERT 0 5
 employee | manager
----------+---------
 Alice    |
 Bob      | Alice
 Carol    | Alice
 Dave     | Bob
 Eve      | Bob
(5 rows)
 ...
```

**常见坑：**
- 用 `INNER JOIN` 而不是 `LEFT JOIN`，悄悄丢掉了层次结构的顶层。顶层的行没有经理 —— `INNER JOIN` 把它扔了。
- 忘了 `e` 和 `m` 是同一张表 —— 如果条件可能让同一行自匹配，可以用 `WHERE e.id <> m.id` 排除。
- 在找“没有子行的分组”时数 `*` 而不是连进来那张表的 id —— `count(child.id)` 才是正确写法。
- 任意层级就反复自连接（`emp → mgr → mgr's mgr → ...`）不可扩展。用 `WITH RECURSIVE`。

**小技巧：** 对称关系（互为好友那种）通常用一张单独的连接表，而不是自连接。非对称的（谁是谁的经理、谁是谁的父）用自引用列就很合适。

**动手试试：** 在 Carol 下面加第六个员工。重跑直接下属的查询 —— Carol 现在应该有一个了。然后把递归 CTE 的起点从 Dave 改成 Eve，看链条怎么变。

源文件：[self-join.sql](../source/self-join.sql)

下一课：[UNION、INTERSECT、EXCEPT](32-union-intersect-except.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
