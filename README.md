# 大肥鱼 SQL 入门

一门能自己跑的 SQL 课：**一个镜像 = 一节课的全部**。里面有一个 PostgreSQL 17、
73 篇可读可练的课程（**中文版 + 英文原文双语，页头一键切换**）、一个左右分栏的练手页面，
以及会自动对答案的判题。其中前 57 课译自上游、后 16 课（58–73）是本项目原创的进阶内容。

它还有另一个身份：**大肥鱼教学实训平台的课程镜像**——教师把这个镜像挂到训练模块上，
学生点「开环境」就拿到一台属于自己的数据库，打开端口就是课程，关掉页面进终端就是 `psql`。
平台与它只有镜像广场那一条数据链路，其余互不依赖，所以这个仓库可以单独交付、单独升级。

课程内容改编自 [Postgres by Example](https://github.com/boringcollege/postgres-by-example)
（作者 Dariush Abbasi，CC BY 4.0）；第 01–57 课的 SQL 示例本身未修改，改动见 [ATTRIBUTION.md](ATTRIBUTION.md)。

## 1. 组成

| 目录 | 内容 |
| --- | --- |
| `server/` | 页面服务（Node，零 npm 依赖）+ SQL 执行层（psql 子进程）+ 课程加载与判题 |
| `web/` | 单页界面：左课程 / 右练手，无构建步骤 |
| `web/brand/` | 大肥鱼表情包（品牌素材，不随 MIT 授权；见 [BRAND-NOTICE.md](BRAND-NOTICE.md)） |
| `content/chapters/` | 上游英文原文 57 篇（CC BY 4.0，未改动） |
| `content/zh/` | 中文译本 57 篇（衍生作品）+ 原创课 16 篇（58–73，只有中文） |
| `content/source/` | 73 个示例 SQL（01–57 来自上游，58–73 原创） |
| `tools/check-zh.js` | 质检：译文比对原文的代码块/SQL/链接；原创课查结构完整性 |
| `tools/smoke.js` | 全课冒烟：对运行中的服务逐课「检查本题」，73 课全绿才算过 |
| `tools/export-package.js` | 导出平台课程包（`pt-training-module@1`）到 `dist/` |
| `content/tasks/` | 项目实战：P1 建模（9 个断言）、**P2 报表（8 道查询，一问一答）**、P3 优化（2 个计划断言） |
| `course.json` | 单元划分、中文单元名与导语、每课判定方式 |
| `entrypoint.sh` | 初始化数据库 → 回放课程脚本 → 起页面服务 |

镜像里没有第二个容器：PostgreSQL 与页面服务跑在同一个容器内，只对外暴露 **8080**。

## 2. 界面

打开映射端口就是课程页，三栏：

- **左**：单元 / 课节目录，可搜索，做过的课打绿点；页头 `EN / 中文` 切换语言
  （`?lang=en` 可直达英文版），切换不影响已写的 SQL；
- **中**：课程正文，每个 SQL 代码块右上角有「▶ 练手」，点一下进右侧编辑器；
- **右**：编辑器 + 结果区。`⌘/Ctrl + ⏎` 运行，「检查本题」与参考答案对答案。

页头和结果区用大肥鱼表情包表示状态：学习、思考、成功、失败、讲课与项目赶课。
品牌素材许可见 [BRAND-NOTICE.md](BRAND-NOTICE.md)。

右下角有两个概念要分清：

| 按钮 | 行为 |
| --- | --- |
| **试跑**（默认） | 整段脚本在一个事务里执行完再 `ROLLBACK`：新建的对象落在临时 schema，改写的公共数据也一并撤销 |
| **提交到数据库** | 直接执行，真的改 `pbe` 库（`INSERT`/`UPDATE` 课想留痕迹时用） |

试跑是关键设计：学生可以反复重跑 「`CREATE TABLE fruits`」而不会撞「已存在」，
也不用担心把课程库跑脏。

终端里也能干活（平台 Web 终端直接可用）：

```bash
psql                                    # 已经配好 PGHOST/PGUSER/PGDATABASE，直接进 pbe
psql -f /app/content/source/nulls.sql   # 跑某一课的示例
```

![课程与练手](doc/screenshot-lesson.png)
![核对答案](doc/screenshot-check.png)
![项目实战](doc/screenshot-task.png)
![P2 提示解锁](doc/screenshot-p2-hint.png)

## 3. 快速开始

```bash
docker build -t practical-training/dafeiyu-sql:2026.12 .
docker run --rm -p 18080:8080 -m 512m practical-training/dafeiyu-sql:2026.12
# 打开 http://127.0.0.1:18080
```

首次启动约 10 秒：`initdb` → 建库 `pbe` → 顺序回放 73 课 → 起服务。
回放标记写在 `_course_meta` 表里，容器重启不会重复执行。

## 4. 判题怎么算

| 判定 | 用在哪些课 | 规则 |
| --- | --- | --- |
| `no-error` | 含 DDL / DML 的课（建模、写入、运维） | 只要跑通不报错 |
| `rows` | 纯查询课（联接、聚合、子查询、窗口） | 结果集与参考答案逐行比对；参考答案带 `ORDER BY` 时行序也参与 |
| `shape` | 结果不确定的课（`now()`、`random()`） | 只比列数与行数 |

「参考答案」不是预先存下来的文本，而是**现场跑出来的**：检查时把该课的 `.sql`
在同一套试跑环境里执行一遍，拿它的结果当基准。好处是参考答案永远和当前 Postgres 版本、
当前会话配置一致，不会因为版本升级或时区差异而失效。

## 5. 课时与扩展

现有 73 课约 **42 学时**：基础 57 课（32 学时）+ 进阶 16 课（10 学时）。
排一学期（48 学时）配上三个实战项目刚好；64 学时的课再补课堂实验即可。

- 课时测算、缺口对照、16 周排期：[doc/课程大纲.md](doc/课程大纲.md)
- 项目实战 P1–P3 的题目与验收用例：[doc/项目实战设计.md](doc/项目实战设计.md)

## 5.1 提示与参考答案（教师开关）

项目实战里，同一道题**连续失败**到阈值后才放出提示和参考答案：

| 配置 | 默认 | 含义 |
| --- | --- | --- |
| `hint_after` | 3 | 失败几次后显示该题提示（0 = 不显示） |
| `solution_after` | 5 | 失败几次后可以「查看参考答案」（0 = 不提供） |

配置存在课程库的 `_course_config` 表里，**教师可以在终端直接改**，不用重建镜像：

```bash
psql -c "update _course_config set value='5' where key='hint_after'"
psql -c "update _course_config set value='0' where key='solution_after'"   # 关闭参考答案
```

- 失败次数由浏览器记在 `localStorage`，通过后再答对会清零；
- 提示文本本来就在题目数据里，只是前端按阈值隐藏；**参考答案**不在页面数据里，
  要到阈值后由服务端 `POST /api/task/reveal` 才返回；
- 阈值判定在服务端，但学生拥有容器，绕得过去 —— 这是教学提示，不是防作弊。

## 6. 课程内容怎么改

| 想改什么 | 改哪里 |
| --- | --- |
| 上游英文原文 | `content/chapters/` —— **不要动**（CC BY 要求标明改动；原文保持原样才能对照） |
| 中文译文 | `content/zh/01–57`：改完跑 `node tools/check-zh.js` 确认没破坏 SQL/链接 |
| 原创课（58–73） | `content/zh/` + `content/source/`：写完跑 `node tools/smoke.js`（需跑着的服务） |
| 单元、导语、判题规则 | `course.json` |
| 项目实战题目与用例 | `content/tasks/projects.json` |
| 提示/参考答案解锁次数 | 课程库 `_course_config` 表（见 §5.1） |
| 界面 | `web/`（无构建步骤） |

改完重新 `docker build` 即可，没有前端构建步骤。

## 7. 接进实训平台

镜像广场条目由平台迁移 `0064` 种入（ref `practical-training/dafeiyu-sql:2026.12`）。
另有**课程包导出**：页面「关于 / 许可」里的「导出平台课程包」链接（或 `node tools/export-package.js`）
会生成 `pt-training-module@1` 格式的 JSON，平台管理员：

```bash
curl -b cookie -X POST http://<platform>/api/v1/modules/import \
  -H 'Content-Type: application/json' -d @dist/dafeiyu-sql-module.json
```

导入后得到一门 draft 训练（10 个单元任务 + P1–P3 项目任务），发布前确认镜像与规格已配好。

镜像广场条目字段（迁移 0064 已种入）：

| 字段 | 值 |
| --- | --- |
| ref | `practical-training/dafeiyu-sql:2026.12` |
| container_port | `8080` |
| command | `["/app/entrypoint.sh"]`（镜像自带 `CMD`，可不填） |
| 数据目录 | 不配置（数据库放在容器内，重置即回到初始状态） |

不需要平台建库：启动命令里没有 `APP_DB_NAME=`，平台的 `instance_db` 不会介入，
镜像详情里的库名显示为 `—`。也不需要实现 `/internal/switches`，不需要在平台登记为 SUT——
这门课是纯课程练习，没有缺陷/菜单开关。

## 8. 已知边界

- 页面不持久化学生答案：草稿、各题答案与失败次数只在浏览器 `localStorage` 里，清空浏览器就没了；
- 数据库不落盘到宿主机目录：**重置环境 = 回到初始状态**，这是刻意选择的语义；
- `COPY ... FROM '文件'`、`pg_dump` 的示例在上游原文里本来就是注释/说明（不是可执行 SQL），
  要真跑请在终端按注释里的命令操作；`VACUUM` 课可直接在页面跑。

## 9. 许可

- **代码**（`server/` `web/` `entrypoint.sh` 等）：[MIT](LICENSE)
- **课程内容**（`content/`）：[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)，
  版权归原作者，署名与改动说明见 [ATTRIBUTION.md](ATTRIBUTION.md)
- **品牌素材**（`web/brand/` 的大肥鱼表情包）：版权归大肥鱼所有，不随 MIT 授权，
  见 [BRAND-NOTICE.md](BRAND-NOTICE.md)

「大肥鱼」是商标，MIT 只授权代码不授权名称与品牌形象。
