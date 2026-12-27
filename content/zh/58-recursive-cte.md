# 递归 CTE

组织架构、评论楼、商品分类都是「自己指自己」的表：一列 `manager_id` 指向本表的另一行。
普通 `JOIN` 只能爬一层，想要「CEO 下面的所有人」或者「这条评论的整条祖先链」，就得在应用层写循环。
递归 CTE（`WITH RECURSIVE`）把循环搬进 SQL：先查一个起点，再拿这批结果反复查自己，直到没有新行。

第 38 课讲的是普通 CTE，这一课只讲加上 `RECURSIVE` 之后多出来的规则：递归项能写什么、环怎么断、
递归结果怎么再拿去做聚合。

**本课要点：**
- `WITH RECURSIVE` = 锚点查询 + 用 `UNION ALL` 接上的递归项
- 递归项里读到的 `subtree` 永远是上一轮刚产出的那批行
- 父子关系反着写就是向上追溯，顺手能把路径攒成数组
- 递归 CTE 只物化一次，外层可以再 join、分组、聚合
- 有环时 `UNION ALL` 不收敛，`UNION` 或 `CYCLE` 才能收住
- 递归项里不能用聚合函数，也不能写 `LIMIT`

```sql
-- 组织树：1 个 CEO、5 个 VP，每个 VP 手下几百号人
DROP TABLE IF EXISTS org_tree;

CREATE TABLE org_tree (
  id         integer PRIMARY KEY,
  name       text NOT NULL,
  manager_id integer,
  dept       text NOT NULL
);

INSERT INTO org_tree (id, name, manager_id, dept)
SELECT 1, 'ceo', NULL, 'hq'
UNION ALL
SELECT g, 'vp-' || g, 1, 'hq' FROM generate_series(2, 6) AS g
UNION ALL
SELECT g, 'staff-' || g,
       2 + (g % 5),
       (ARRAY['eng', 'sales', 'ops'])[1 + (g % 3)]
FROM generate_series(7, 1500) AS g;

ANALYZE org_tree;

-- 递归 CTE 的标准形状：锚点查根，递归项把自己的结果接上去
WITH RECURSIVE subtree AS (
  SELECT id, name, manager_id, 0 AS depth
  FROM org_tree
  WHERE manager_id IS NULL
  UNION ALL
  SELECT e.id, e.name, e.manager_id, s.depth + 1
  FROM org_tree e
  JOIN subtree s ON e.manager_id = s.id
)
SELECT depth, count(*) AS headcount
FROM subtree
GROUP BY depth
ORDER BY depth;

-- 反方向：从某个员工往上追到 CEO，顺手把路径攒成数组
WITH RECURSIVE chain AS (
  SELECT id, name, manager_id, ARRAY[name] AS path, 1 AS steps
  FROM org_tree
  WHERE id = 1234
  UNION ALL
  SELECT m.id, m.name, m.manager_id, c.path || m.name, c.steps + 1
  FROM org_tree m
  JOIN chain c ON m.id = c.manager_id
)
SELECT steps, path
FROM chain
ORDER BY steps;

-- 递归 CTE 只算一次，可以按住 root_id 分组，一次算清每个人的整个子树
WITH RECURSIVE members AS (
  SELECT id AS root_id, id AS member_id FROM org_tree
  UNION ALL
  SELECT m.root_id, e.id
  FROM org_tree e
  JOIN members m ON e.manager_id = m.member_id
)
SELECT root_id, count(*) - 1 AS subtree_size
FROM members
WHERE root_id <= 6
GROUP BY root_id
ORDER BY subtree_size DESC, root_id;

-- 制造一个环：vp-2 反过来说自己归 staff-1500 管
UPDATE org_tree SET manager_id = 1500 WHERE id = 2;

-- 此时 UNION ALL 会一直转到超时；用 UNION 去重，转到环上就停
WITH RECURSIVE walk AS (
  SELECT id, manager_id FROM org_tree WHERE id = 2
  UNION
  SELECT e.id, e.manager_id
  FROM org_tree e
  JOIN walk w ON e.id = w.manager_id
)
SELECT id, manager_id FROM walk WHERE id IN (2, 1500) ORDER BY id;

-- PG 14 起有 CYCLE 子句：不用改 UNION，直接标记哪一行是环的起点
WITH RECURSIVE walk AS (
  SELECT id, manager_id FROM org_tree WHERE id = 2
  UNION ALL
  SELECT e.id, e.manager_id
  FROM org_tree e
  JOIN walk w ON e.id = w.manager_id
) CYCLE id SET is_cycle USING path
SELECT id, manager_id, is_cycle FROM walk WHERE id <= 6 ORDER BY id;

UPDATE org_tree SET manager_id = 1 WHERE id = 2;
```

「锚点」是不带递归引用的那句 `SELECT`：找到没有上级的 CEO，给它 `depth = 0`。
递归项再把员工按 `e.manager_id = s.id` 接到上一轮结果后面，每接一层 `depth + 1`。整个查询跑出来就是一棵树：

```bash
 depth | headcount 
-------+-----------
     0 |         1
     1 |         5
     2 |      1494
(3 rows)
```

对照表里的数据：1 个 CEO、5 个 VP、1494 个员工，每人只归一个 VP，所以在 `depth = 2` 这一层一次性铺开。
写法上只有一条要记牢：`e.manager_id = s.id` 是**向下**走，`m.id = c.manager_id` 是**向上**走，
方向完全由这个 `ON` 条件决定，跟表的物理结构没关系。

第二条查询把父子关系的写法反过来，从 `staff-1234` 一路追到 CEO。锚点里放了个 `ARRAY[name] AS path`，
递归项用 `c.path || m.name` 往后追加 —— 递归项只能看见上一轮的那一行，想跨轮携带「历史」就只能靠这种自带的累加列：

```bash
 steps |         path          
-------+-----------------------
     1 | {staff-1234}
     2 | {staff-1234,vp-6}
     3 | {staff-1234,vp-6,ceo}
(3 rows)
```

第三条查询说明递归 CTE 只**物化一次**：它本身是个普通的结果集，外面接着 `GROUP BY` 就行。
`members` 里每行是「某个 root_id 名下的某个成员」，锚点让全表每一行都当一次 root，递归项沿着下属关系铺开，
最后 `count(*) - 1` 把自己减掉：

```bash
 root_id | subtree_size 
---------+--------------
       1 |         1499
       2 |          299
       4 |          299
       5 |          299
       6 |          299
       3 |          298
(6 rows)
```

1494 个员工分给 5 个 VP，除不尽，所以有一个 VP 只有 298 人 —— 这个数字不是 bug，是 `g % 5` 的余数分布。

有环的数据才见真章。`UPDATE` 之后 vp-2 说自己归 staff-1500 管，而 staff-1500 又归 vp-2 管：
`UNION ALL` 会沿着 2 → 1500 → 2 → … 一直转下去，查询不报错，就是转不完。
`UNION` 每轮拿整行去重，转到第二圈发现 `(2, 1500)` 已经在结果里，就停了：

```bash
  id  | manager_id 
------+------------
    2 |       1500
 1500 |          2
(2 rows)
```

PG 14 起有更直接的办法：`CYCLE id SET is_cycle USING path` 不用改 `UNION ALL`，
它自动加一列 `is_cycle` 当哨兵，遇到重复的 `id` 就标记并停止展开：

```bash
 id | manager_id | is_cycle 
----+------------+----------
  2 |       1500 | f
  2 |       1500 | t
(2 rows)
```

同一个 `id` 出现两次、第二次 `is_cycle = t`，就是「环在这里闭合」的证据。
排查脏数据时把这一列挑出来，比盯着数据表猜快得多。

**常见坑：**
- 递归项里写聚合函数直接报错：`ERROR:  aggregate functions are not allowed in a recursive query's recursive term`。
  `GROUP BY` 却能写 —— 它不报错，但每轮都会产出同样的行，`UNION ALL` 永远收敛不了，比报错更难查。
- `LIMIT` 在递归项里没实现：`ERROR:  LIMIT in a recursive query is not implemented`。
  要限深度就在递归项里加 `WHERE depth < 20`，或者上 `CYCLE`。
- 递归 CTE 在递归项里只能出现一次。写 `FROM r a JOIN r b` 会报
  `recursive reference to query "r" must not appear more than once`。
- `UNION` 去重比的是**整行**。只要递归行里带了 `depth + 1` 这种每轮都变的列，去重永远不触发 ——
  环照样把连接挂死。去重只在「行内容真会重复」时有效，别把它当成通用的防环手段。
- 递归项里那个 join 条件列（`manager_id`、`parent_id`）没有索引的话，每一轮都是一次全表扫，
  层数越深越慢。层级表的父列一定要建索引。

**小技巧：** `SEARCH DEPTH FIRST BY name SET ordercol`（PG 14+）会在结果里多给一列排序列，
`ORDER BY ordercol` 拿到的就是树形展开的顺序，不用自己拼 path 再对 path 排序：

```bash
      node      
----------------
 ceo
   vp-3
     staff-1001
     staff-1006
 ...
```

想要一层一层横向排就换成 `SEARCH BREADTH FIRST`，语法一模一样。

**动手试试：** 把第一条查询的 `ORDER BY depth` 换成 `SEARCH BREADTH FIRST BY name SET ordercol`，
对比两种顺序的输出；再给 `org_tree (manager_id)` 建个索引，把递归查询包进 `EXPLAIN (ANALYZE)`，
看 `Seq Scan` 的 `loops=` 怎么变成 `Index Scan` 的。

源文件：[recursive-cte.sql](../source/recursive-cte.sql)

下一课：[LATERAL 联接](59-lateral-join.md)

**目录：** [大肥鱼 SQL 入门](../../README.md)
