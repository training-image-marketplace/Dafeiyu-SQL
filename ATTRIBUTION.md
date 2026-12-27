# 署名与改动说明

本课程中**第 01–57 课**的英文正文与示例 SQL 来自 **Postgres by Example**：

- 作品名：Postgres by Example
- 作者：Dariush Abbasi（<https://github.com/dariubs>）
- 源仓库：<https://github.com/boringcollege/postgres-by-example>
- 许可：[Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)
- 上游许可原文：`content/LICENSE`

## 来源划分

| 内容 | 来源 | 许可 |
| --- | --- | --- |
| `content/chapters/`（01–57 英文正文） | 上游，逐字未改 | CC BY 4.0 |
| `content/source/` 中 01–57 对应的 SQL | 上游，逐字未改 | CC BY 4.0 |
| `content/zh/` 01–57（中文译文） | 本项目翻译 | CC BY 4.0（衍生作品） |
| `content/zh/` 58–73（16 篇原创课） | 本项目原创 | MIT |
| `content/source/` 中 58–73 对应的 SQL | 本项目原创 | MIT |
| `content/tasks/`（P1–P3 项目用例） | 本项目原创 | MIT |
| `server/`、`web/`、`tools/`、`Dockerfile`、`entrypoint.sh` | 本项目原创 | MIT |
| `web/brand/`（大肥鱼表情包） | 大肥鱼教学实训平台品牌素材 | 不随 MIT；见 [BRAND-NOTICE.md](BRAND-NOTICE.md) |

## 对上游内容做了什么改动

依据 CC BY 4.0 第 3 条，在此说明改动内容：

1. **重排为课程**：把 57 篇原文按「观察 / 建模 / 写入 / 联接与聚合 / 索引 / 运维」分成 6 个单元，
   并向后扩展出查询进阶、性能工程、并发与可靠性、应用与生态 4 个单元（本项目的原创部分）。
2. **译为中文**：`content/zh/` 01–57 是对应的中文翻译。SQL 语句、标识符、报错原文一律保留英文；
   代码块内的英文注释译为中文。英文原文完整保留在 `content/chapters/`，页头可随时切回对照。
3. **新增练手与判题**：分栏页面、SQL 编辑器、试跑/提交、结果集比对、项目实战判题（原创代码）。
4. **新增进阶内容**：58–73 共 16 课 + P1–P3 项目实战，全部为本项目原创。
5. **渲染方式**：原文 Markdown 由本项目自带的渲染器转成 HTML 展示，每个 SQL 代码块加了
   「▶ 练手」按钮；未改动正文文字，也未改动 SQL 语句本身。
6. **运行环境**：原文默认读者用本地 PostgreSQL；本项目把它跑在容器内，并预置了
   73 课按顺序回放后的初始数据库。

### 修正的上游笔误

以下几处上游原文有误，**只在中文版里修正**；英文原文保持原样（因此切到英文仍能看到原句）：

- **第 40 课**：原文说 `round(0.5)` 走银行家舍入得 `0` —— `numeric` 是四舍五入得 `1`，
  只有 `float8` 才是向偶数取（`round(0.5::float8)` 得 `0`）。
- **第 23 课**：`ROW SECURITY` 应为 `ROW LEVEL SECURITY`。
- **第 34 课**：注释写「按多列分组」，语句实际只按一列分组 —— 中文版改成如实的说法。

## 原样保留的部分

- `content/chapters/*.md`：01–57 正文原文，未翻译、未删改；
- `content/source/*.sql`：01–57 示例 SQL；
- `content/LICENSE`：上游 CC BY 4.0 许可原文。

## 使用约束

CC BY 4.0 要求保留署名与许可声明，且不得对他人行使该许可附加额外限制。
因此：本项目的页面与文档中保留「关于 / 许可」入口并指向源仓库；
如需再分发本课程内容，请一并保留 `content/LICENSE` 与本文件。
