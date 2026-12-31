# Verification: add-post-language

## Implementation Evidence

时间：2026-12-31。代码 commit：`15e127c`；之后只有文档提交。测试用真实 PostgreSQL 容器与本地假服务，没有访问 AWS。

### 命令与结果（本机）

| 命令 | 结果 |
|---|---|
| `cd apps/api && uv run pytest tests/unit tests/integration` | 1524 passed（代码 `ce85514`；之后后端没有改动） |
| `cd apps/web && pnpm exec vitest run` | 2372 passed（`15e127c`） |
| `make lint` | 通过（`15e127c`；ruff check / format，ESLint，Prettier） |
| `make typecheck` | 通过（`15e127c`；mypy 141 个文件无问题，`tsc --noEmit`） |
| `make api-contract` | PASSED（`ce85514`；之后接口没有改动） |
| `openspec validate add-post-language --strict` | valid |
| `make check` | **本机没有跑**（协调者改的安排）。`15e127c` **待 GitHub** |
| 前端生产构建、镜像构建、deploy-check、首屏脚本体积 | **待 GitHub**（本机没有跑） |
| `make e2e`（完整） | `15e127c` **待 GitHub** |

协调者告知（本会话没有自己核对）：草稿 PR 22 上 `e9507e6` 合上 main `6a9ceb1` 后 `make check` 通过。之后的代码提交都不在那次运行里。

### 端到端

| 运行 | 结果 |
|---|---|
| 本机 `post-language.spec.ts`（在 `0cd6cd6` 提交前的同一份文件与 `e9507e6` 的代码） | 6 passed |
| 同一用例，临时改坏实现（标题与正文写死 zh-CN；单选点击范围缩到 20px） | 6 failed，按预期；改动已还原 |
| 本机受影响的其他文件（`write-*`、`post-search`、`post-browsing`、`post-reading`、`post-address`） | **没有跑**：等共享测试锁时按协调者要求停掉 |
| GitHub 完整 e2e，`e9507e6`（run 52903820927，协调者告知） | 556 passed，10 skipped，**3 failed** |

**那 3 个失败**都在 `write-quality.spec.ts`（约 309、314、337 行）：旧的量法把新的单选按钮当普通按钮和文本框来量（按自身尺寸要求 44×44，并和输入框比字号）。页面没有改。`de444ce` 只改量法，两处，协调者同意：`small()` 对单选按钮改量包着它的 label（没有 label 的仍量它自己，44 不变）；`sizes()` 只排除单选按钮（`input:not([type="radio"])`）。改后本机只跑了 lint 与 typecheck，**这 3 条是否通过待 GitHub**。

截图：没有拍（按协调者安排由独立复查的人拍）。读屏软件与真实浏览器的翻译、拼写提示没有试。

### TDD

每个 Task 先看到失败再改；失败信息见各提交对应的用例。没有先失败过的用例（只是守住已有行为）：旧页面配新后端、旧写法编号、作者只改过语言、没发布的改动看不到（页面一半）、带筛选的缓存与跨域、部分「不提醒」用例。

重构提交 `f9e5725` 不含任何测试文件，整套 vitest 2197 条原样通过后提交。

### 复查

Task 1 至 9 各自单独复查（Task 10 由整分支复查覆盖）；整分支复查（`026bcd5..0cd6cd6`）没有 Critical 与 Important。两处发现需要修并已限定复查：放弃修改的回应丢失后误弹冲突面板（`fb68e58`）、行内 HTML `<code>` 里的单词被计数（`ce85514`）。此前 Task 复查发现并修好：经旧后端打开、经新后端放弃修改后，丢掉的内容会被自动保存写回（`237d87a`，标签原来就有同样的问题）。

### 独立复查第一步之后的修改

协调者告知复查结论：CRITICAL 0、WARNING 1、SUGGESTION 4（两条已由 `fb68e58`、`ce85514` 改掉）。其余三件：

| 事项 | 先看到的失败 | 处理 |
|---|---|---|
| WARNING：接口回应没有语言时读者页标成 en | 首页列表、搜索结果、相关文章、上下篇 4 条用例拿到 `en` | `htmlLang` 只有 `en` 返回 en，其余 zh-CN |
| 删除进行中「文章语言」不可点没有测试 | 临时去掉 `state.deleting`，新用例失败（单选可点） | 补用例，代码不改 |
| `changes()` 里的 `track.sure \|\| track.mine` 去掉后测试照过 | 临时去掉该条件，新用例失败（过时的语言随保存发出） | 条件需要，补用例，代码不改。场景：带语言的写入没收到回应，经旧后端放弃修改，之后在新后端继续写 |

### 不改、记录在案

- 邮箱地址会被算作英文单词；不含空格的中文脚注没有计数。两样只在正文很短时才可能误报，而提醒只是提醒，不阻止发布。

### 基线自检

| design.md Baseline Compliance 条款 | 依据 | 结论 |
|---|---|---|
| arch §3 分层 | 复查核对；service / router 的新增行里没有 SQL | 符合 |
| arch §3 迁移先扩展 | `0010` 只加列与约束，`test_migrations.py` 覆盖旧式插入与往返 | 符合 |
| arch §3 接口约定 | `make api-contract` PASSED；只增字段与一个可选参数；错误仍是 problem+json | 符合 |
| arch §4 编码 | `make lint`、`make typecheck` 通过；依赖清单与锁文件没有变化 | 符合 |
| arch §5 测试分层 | 下面的覆盖表 | 符合 |
| arch §6 性能 | 多一列、清单查询多读一列；首屏脚本体积待 GitHub | 待 GitHub |
| arch §7 安全 | 两值枚举；公开接口只读已发布表（`test_post_list_api.py`、`test_post_detail_api.py`） | 符合 |
| design §2、§4 令牌 | 单选组样式只用现有令牌（复查核对，样式测试通过） | 符合 |
| design §5、§7、§8 可访问性 | `post-language.spec.ts`：320px（根字号 16 / 32）、44px、键盘、axe | 本机 6 passed |
| design §7 语言 | 组件测试与 `post-language.spec.ts` | 符合 |
| design §9 文案 | 中英两套，`messages.test.ts`；中文原有文字没有改 | 符合 |
| prod AC-1 至 AC-6 | 同上；没有新接口、个人数据或成本功能 | 符合 |
| sdd-standard §2 规模 | 4 个 capability，偏离已批准（D16） | 已批准偏离 |

### Scenario → 测试

| capability | Scenario | 测试 |
|---|---|---|
| agent-drafts | 图片缺失或多出 | test_draft_package.py `test_投递包必须完整且合格_拒绝`、`_拒绝原因` |
| agent-drafts | 超限与字段不合格 | test_draft_package.py `test_投递包必须完整且合格_拒绝`、`_拒绝原因` |
| agent-drafts | 占位名紧挨着前面的字 | test_draft_package.py `_占位名前面紧挨着字` |
| agent-drafts | 图片地址里多了别的字 | test_draft_package.py |
| agent-drafts | 文件名不能用 | test_draft_package.py `_不合规的文件名写出来` |
| agent-drafts | 图片加起来太复杂 | test_draft_package.py |
| agent-drafts | 没列出的占位名 | test_agent_drafts.py、test_agent_draft_tool.py、test_draft_package.py |
| agent-drafts | 语言值不认识 | test_draft_package.py |
| agent-drafts | 替换旧稿 | test_agent_drafts.py |
| agent-drafts | 改过或手写的不换 | test_agent_drafts.py `test_按要求替换_改过或手写不换` |
| agent-drafts | 作者只改过语言 | test_agent_drafts.py |
| agent-drafts | 处理中途作者改了旧稿 | test_agent_drafts.py 按要求替换一组（存图期间的变化，原有用例） |
| agent-drafts | 中途失败旧稿还在 | test_agent_drafts.py |
| agent-drafts | 前一版还没处理时又传了一版 | test_agent_inbox.py `test_按要求替换_前一版暂时失败后一个不先处理` |
| agent-drafts | 内容相同不换 | test_agent_drafts.py |
| agent-drafts | 带英文 | test_agent_drafts.py、test_draft_package.py、Editor.test.tsx、saveController.test.ts |
| agent-drafts | 旧写法 | test_agent_drafts.py、test_draft_package.py |
| agent-drafts | 只改语言再投递 | test_agent_drafts.py |
| post-authoring | 标签页被回收后恢复 | write-backup.spec.ts、backup.test.ts |
| post-authoring | 恢复没建过的备份而服务器已有这篇 | Editor.test.tsx |
| post-authoring | 保存成功后清除 | write-backup.spec.ts、Editor.test.tsx、backup.test.ts |
| post-authoring | 本机存储不可用 | Editor.test.tsx、backup.test.ts |
| post-authoring | 两个标签页编辑同一篇 | write-backup.spec.ts、Editor.test.tsx、PostTable.test.tsx、backup.test.ts |
| post-authoring | 另一页丢弃了这一页的备份 | write-backup.spec.ts、backup.test.ts |
| post-authoring | 丢弃前确认 | Editor.test.tsx、PostTable.test.tsx、confirmText.test.ts |
| post-authoring | 恢复标签 | Editor.test.tsx、backup.test.ts、saveController.test.ts |
| post-authoring | 恢复文章语言 | Editor.test.tsx、backup.test.ts、saveController.test.ts |
| post-authoring | 旧的本机备份 | Editor.test.tsx、backup.test.ts、saveController.test.ts |
| post-authoring | 新文章默认中文 | Editor.test.tsx |
| post-authoring | 手机宽度与键盘 | post-language.spec.ts |
| post-authoring | 空白新文章只改语言 | Actions.test.tsx、Editor.test.tsx、saveController.test.ts |
| post-authoring | 给已发布文章补选 | test_admin_publish.py、post-language.spec.ts |
| post-authoring | 放弃修改 | test_admin_unpublish_discard.py、write-language.spec.ts、write-publish.spec.ts、write-quality.spec.ts 等 |
| post-authoring | 两处改语言 | ConflictPanel.test.tsx、Editor.test.tsx、saveController.test.ts |
| post-authoring | 不带语言的保存 | test_admin_save.py、saveController.test.ts |
| post-authoring | 不合法的值 | test_admin_save.py、test_post_list_api.py、Editor.test.tsx、saveController.test.ts |
| post-authoring | 英文正文选着中文 | Editor.test.tsx、languageMismatch.test.ts |
| post-authoring | 中文正文夹英文代码与术语 | Editor.test.tsx、languageMismatch.test.ts |
| post-authoring | 反过来 | Editor.test.tsx、languageMismatch.test.ts |
| post-authoring | 旧页面配新后端 | test_admin_save.py |
| post-authoring | 新页面配旧后端 | SaveStatus.test.tsx、saveController.test.ts |
| post-authoring | 回应里没有语言 | ConflictPanel.test.tsx、Editor.test.tsx、backup.test.ts、saveController.test.ts 等 |
| site-language | 英文界面看中文文章 | post-reading.spec.ts、Article.test.tsx |
| site-language | 切换后 html 语言跟着变 | LanguageProvider.test.tsx |
| site-language | 中文界面看英文文章 | post-language.spec.ts、Article.test.tsx |
| site-language | 各处列表中英混排 | post-language.spec.ts、page.test.tsx、Article.test.tsx |
| site-language | 英文界面编辑中文文章 | Editor.test.tsx |
| site-language | 没有标题 | Actions.test.tsx、PostTable.test.tsx、confirmText.test.ts |
| site-language | 改选后输入框跟着变 | Editor.test.tsx、ImagePanel.test.tsx |
| site-language | 图片页 | test_media_library.py、write-access.spec.ts、write-image-library.spec.ts、write-images-account.spec.ts 等 |
| site-language | 四处接口 | test_post_detail_api.py |
| site-language | 没发布的改动看不到 | test_post_detail_api.py、post-language.spec.ts、Article.test.tsx |
| site-language | 只改语言更新后立即生效 | test_related_api.py、test_search_api.py、post-language.spec.ts |
| site-language | 按语言筛列表 | test_post_list_api.py |
| site-language | 筛选只认已发布版本 | test_post_list_api.py |
| site-language | 原有文章算中文 | test_migrations.py、test_post_detail_api.py |
| site-search | 英文界面 | language.spec.ts、not-found.spec.ts、post-browsing.spec.ts、post-listing.spec.ts 等 |
| site-search | 窄屏与无障碍 | post-search.spec.ts |
| site-search | 中英结果混排 | page.test.tsx、RelatedPosts.test.tsx |

## OpenSpec Verify

时间：2026-12-31。commit：`6437735`（最后一个提示句提交另行补记）。是否新上下文：是，执行者没有参与写代码。

| 维度 | 结果 |
|---|---|
| Completeness | 任务 12/12；ADDED、MODIFIED 需求都有实现；`openspec validate --strict` 通过 |
| Correctness | 场景都有实现与测试；GitHub 对 `6437735` 的完整 `make check`、`make e2e` 结果本节没有核对 |
| Coherence | 实现与 design D1 至 D26 一致 |

本会话实际跑过的：后端 14 个相关测试文件 524 条通过（`e9507e6`，之后后端没有改动）；前端 `src/features`、`src/lib`、`src/app` 2238 条通过（`6437735`）；origin/main 的后端测试套上迁移 0010（真实 PostgreSQL）281 过、1 失败，失败的是旧代码的 alembic check（旧模型没有这两列，属预期）；文章页首屏脚本（生产构建、gzip）main 146703、`e9507e6` 146671 字节。临时改坏实现确认测试会失败后均已还原。

### CRITICAL

无。

### WARNING

| 事项 | 处理 |
|---|---|
| 接口回应没有语言时读者页标成 en（`e9507e6`） | 已改（`2783283`）；改回原写法 4 条用例失败 |

### SUGGESTION

| 事项 | 处理 |
|---|---|
| 放弃修改事后认出已做成时没清「意外」标记 | 已改（`fb68e58`）；去掉后用例失败 |
| 删除进行中单选不可点没有测试 | 已补（`15e127c`）；去掉 `state.deleting` 后用例失败 |
| `changes()` 的 `sure`、`mine` 条件没有测试守着 | 已补（`15e127c`）；去掉后用例失败 |
| 段落里手写的 `<code>` 被计数 | 已改（`ce85514`）；改回后 3 条用例失败 |
| 邮箱地址被计数；不含空格的中文脚注没有计数 | 不改：只在正文很短时可能误报，提醒不阻止发布 |

### 与真旧后端的对照（origin/main 代码、真实 PostgreSQL）

带 `language` 的新建和保存都回 400 `validation_failed`，errors 只有 `{field: "body", code: "invalid_format", message: "格式不正确"}`，不会点名 language。测试里的假旧后端另有几处和真的不同，结论不受影响：真的放弃修改不碰语言列（只有语言不同时版本号不变）；发布在读者内容没变时版本号不变；冲突的 `current.status` 是实际状态；读取一致。

发布那几分钟里，若「更新」由旧任务处理，页面说已更新但语言没有发布出去；之后新后端显示还有未发布的修改，再点一次即可。接受。

补记：`913ddd5`、`70ee71d`（旧后端拒收时的提示句）已复核：认不出任何一项时说服务器出了问题，认得的项照列；测试的假旧后端换成上面实测的回应；design 的 D3、Risks 与实测一致。`70ee71d` 上 `src/features/post-authoring` 1711 条通过。无新增 CRITICAL、WARNING。

浏览器核对的结果见 PR 22 正文。

## Baseline Compliance

对照 docs/baseline/arch.md（代码规范）与 docs/baseline/design.md（界面规范），由独立复查核对。

| 条款 | 结论 |
|---|---|
| arch §3 分层、迁移先扩展、接口约定 | 符合：SQL 只在 repositories 与迁移；0010 只加列与约束；只增字段和一个可选查询参数 |
| arch §4 编码 | 依赖清单与锁文件没有变化；lint、typecheck 见 Implementation Evidence（本节没有重跑） |
| arch §5 测试分层 | 符合 |
| arch §6 性能 | 符合：文章页首屏脚本 146671 字节（`e9507e6`，150 KB 以内） |
| arch §7 安全 | 符合：公开接口只读已发布表的语言；跨域来源没有变 |
| design §2、§4、§7、§9 | 符合：只用现有令牌；内容语言标注；中英两套文案，中文原有文字未改 |
| design §5、§7、§8 浏览器核对 | 结果见 PR 22 正文 |

## Human Acceptance
