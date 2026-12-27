# 翻译规范（中文版）

`content/zh/` 01–57 是 `content/chapters/`（上游英文原文，CC BY 4.0）的中文译本，
文件同名：`content/zh/09-nulls.md` 对应 `content/chapters/09-nulls.md`。
58–73 是本项目原创课，只有中文，没有对应的英文原文（写这些课不受本规范约束，但语气与术语保持一致）。

## 硬性规则

1. **只翻译，不改技术内容**。SQL 语句、标识符、函数名、报错原文一律保留英文。
2. **代码与命令逐字保留**，注释可以翻译（注释面向读者，不是代码）。
   - SQL 的 `--` 注释、bash 的 `#` 注释都译成中文，保持缩进与对齐；
   - **语句本身一个字都不改**：关键字、标识符、字符串、路径、命令参数、命令输出全部原样。
3. **链接目标一律不变**，只翻链接文字：
   - `[nulls.sql](../source/nulls.sql)` → `[nulls.sql](../source/nulls.sql)`（文字也可保留）
   - `[Expressions](10-expressions.md)` → `[表达式](10-expressions.md)`
   - 末尾三行照抄结构，只翻标签：
     `源文件：` / `下一课：` / `**目录：**`
4. **标题**：文件第一行是 `# <中文标题>`，不要带 `Postgres by Example:` 前缀。
   标题不带句号，8 个字以内优先（例：`# NULL`、`# 窗口函数`）。
5. **小节标题固定译法**（保持加粗冒号格式）：
   - `**What you'll learn:**` → `**本课要点：**`
   - `**Common pitfalls:**` → `**常见坑：**`
   - `**Tip:**` → `**小技巧：**`
   - `**Try it:**` → `**动手试试：**`
6. **术语**：保留英文术语并在首次出现时给中文，例如
   `NULL`、`JOIN`、`索引`、`事务`、`视图`、`触发器`、`窗口函数`、`执行计划`。
   常见处理：`table`→`表`、`row`→`行`、`column`→`列`、`query`→`查询`、
   `planner`→`查询规划器`、`ACID`→`ACID`、`constraint`→`约束`。
7. **语气**：和原文一致 —— 直接、不啰嗦、不谄媚。不要加"大家"、"让我们一起"这类填充。
   面向有编程基础但没系统学过 SQL 的学生。
8. **长度**：允许比英文短，不要注水。英文一句讲清的地方不要扩成两句。

## 反面例子

- ❌ 把 `SELECT * FROM fruits` 翻成 `SELECT * FROM 水果`
- ❌ 给每段加"总结一下："
- ❌ 把 `ERROR: relation "fruits" does not exist` 译成中文
- ❌ 改掉 `psql -f source/nulls.sql postgres` 里的路径

## 样例（第 09 课开头）

原文：

> `NULL` is SQL's marker for *unknown* or *missing*. It is not zero, not the empty
> string, and not equal to anything — not even to another `NULL`. This three-valued
> logic (true, false, unknown) is the source of more SQL bugs than any other feature,
> but the rules are simple once you know them.

译文：

> `NULL` 是 SQL 用来表示*未知*或*缺失*的标记。它不是 0，不是空字符串，也不等于任何东西
> —— 连另一个 `NULL` 都不等于。这套三值逻辑（真、假、未知）制造的 SQL bug 比任何其他
> 特性都多，但规则本身很简单，知道就没事。
