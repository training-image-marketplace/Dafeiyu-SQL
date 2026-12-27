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