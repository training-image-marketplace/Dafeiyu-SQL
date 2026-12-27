# RIGHT JOIN 与 FULL JOIN

`RIGHT JOIN` 是 `LEFT JOIN` 的镜像：右表的每一行都留下，即使左表没有匹配。`FULL OUTER JOIN` 两边全留，没有匹配的列填 NULL。实战里 `LEFT JOIN` 比 `RIGHT JOIN` 常用得多 —— 把“主”表放前面、用 `LEFT JOIN` 补数据，通常读起来更顺。`FULL JOIN` 的价值在于你要同时看到匹配行和两边的“孤儿行”（比如对账报表）。

**本课要点：**
- `RIGHT JOIN`：右边全留
- `FULL JOIN`：两边全留
- 为什么可读性上通常 `LEFT JOIN` 更胜
- 找出未匹配的行：`WHERE other.id IS NULL`
- 两边都可能为 NULL 时怎么排序

```sql
-- 用上一课的 customers_example 和 orders_example
-- （没跑过就先跑 inner-and-left-join.sql）

-- RIGHT JOIN：每个订单都出现，哪怕没有对应的客户
SELECT c.name, o.id AS order_id, o.total
FROM customers_example c
RIGHT JOIN orders_example o ON o.customer_id = c.id
ORDER BY o.id;

-- FULL OUTER JOIN：每个客户和每个订单
SELECT c.name, o.id AS order_id, o.total
FROM customers_example c
FULL OUTER JOIN orders_example o ON o.customer_id = c.id
ORDER BY c.id NULLS LAST, o.id NULLS LAST;

-- “孤儿行” —— 找出任意一边未匹配的行
-- 没有订单的客户：
SELECT c.id, c.name
FROM customers_example c
LEFT JOIN orders_example o ON o.customer_id = c.id
WHERE o.id IS NULL;

-- 没有客户的订单：
SELECT o.id, o.customer_id
FROM customers_example c
RIGHT JOIN orders_example o ON o.customer_id = c.id
WHERE c.id IS NULL;
```

`RIGHT JOIN A ON ...` 就是把表调换后的 `LEFT JOIN A`：`A LEFT JOIN B ON cond` 和 `B RIGHT JOIN A ON cond` 是一回事。多数风格指南建议把 `RIGHT JOIN` 改写成 `LEFT JOIN`，让“主”表出现在 `FROM` 的第一位。

`FULL OUTER JOIN` 是对称的对应物：两边每一行都出现，未匹配的列是 NULL。订单 3（`customer_id = 99`）带着 NULL 的 `name` 出现；Bob 和 Carol 带着 NULL 的订单列出现。`ORDER BY ... NULLS LAST` 让结果好读。

经典的反连接（anti-join）模式 —— “A 里在 B 中找不到匹配的行” —— 用 `LEFT JOIN ... WHERE B.id IS NULL`。PostgreSQL 认得这个写法，通常会把它规划成高效的 anti-join。

运行（需要上一课的表）：

```bash
$ psql -f source/right-and-full-join.sql postgres
 name  | order_id | total
-------+----------+-------
 Alice |        1 | 50.00
 Alice |        2 | 30.00
       |        3 | 10.00
(3 rows)

 name  | order_id | total
-------+----------+-------
 Alice |        1 | 50.00
 Alice |        2 | 30.00
 Bob   |          |
 Carol |          |
       |        3 | 10.00
(5 rows)
 ...
```

**常见坑：**
- 写了 `RIGHT JOIN`，读结果时得在脑子里把列翻一遍。把表顺序换一下用 `LEFT JOIN`，可读性更好。
- `FULL JOIN` 的结果两边都有 NULL；`ORDER BY` 不写 `NULLS LAST`/`FIRST`，它们会散得很乱。
- `LEFT JOIN` 之后的 `WHERE other.id IS NULL` 是 anti-join 的写法。`NOT EXISTS (...)` 和 `NOT IN (...)` 是替代方案 —— 有 NULL 时通常 `NOT EXISTS` 最安全。
- 多张表连 `FULL JOIN` 很少是你想要的结果 —— 那种近似笛卡尔的行为会层层放大。老老实实处理简单情形。

**小技巧：** “给我两个集合的对称差”（只在一方出现的行）用 `FULL OUTER JOIN ... WHERE a.id IS NULL OR b.id IS NULL` 这个写法 —— 核对同一份数据的两个快照时很好用。

**动手试试：** 给 FULL JOIN 加一个 WHERE，只显示未匹配的行：`WHERE c.id IS NULL OR o.id IS NULL`。然后把上面的 RIGHT JOIN 通过调换表顺序改写成 LEFT JOIN —— 说服自己结果相同。

源文件：[right-and-full-join.sql](../source/right-and-full-join.sql)

下一课：[自连接](31-self-join.md)

**目录：** [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
