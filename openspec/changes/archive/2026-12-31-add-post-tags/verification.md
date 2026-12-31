# Verification: add-post-tags

## Implementation Evidence

时间：2026-12-31。代码 commit：`a08b653`；之后只有文档提交。测试用真实 PostgreSQL 容器与本地假服务，没有访问 AWS。基准是合入的 `origin/main`（`19f4028`）。

### 命令与结果

| 命令 | 结果 | main 的数 |
|---|---|---|
| `make check` | 通过（跑了两次，第二次在最终代码上）。ruff、mypy（119 个文件）无错误；pytest 1095 passed；vitest 2050 passed，60 个文件；接口契约、web 类型检查与构建通过；deploy-check 脚本 131 通过 / 0 失败 | pytest 1024、vitest 1839 |
| `make e2e E2E_ARGS=--shard=1/2` | 第一次：277 passed，4 skipped，**1 failed**。重跑：278 passed，4 skipped | 两半合计 500 passed、10 skipped |
| `make e2e E2E_ARGS=--shard=2/2` | 249 passed，6 skipped，0 失败 | |

两半合计 527 passed、10 skipped。因为 GitHub 暂时推不上去，完整 e2e 改在本机分两半跑。**推送之后 GitHub 上的检查仍要跑，合并前必须通过。**

**那 1 个失败**：`post-address.spec.ts`「不存在的地址、草稿与下线文章」（浏览器）。页面文字只差页头的「登录」：它要等登录状态查询返回（或 1 秒后）才显示，基准页在它出现前就读了文字。这条用例和页头代码本分支都没有改。跑前负载（`uptime`）没有单独记，失败后是 14.28 / 99.73 / 159.54（1、5、15 分钟），说明运行期间本机很忙。没有改用例、没有调大任何上限；重跑通过不代表这个时序问题不存在。

文章页首屏脚本：改动前 146058 字节，改动后 146275 字节（gzip，8 个文件），上限 153600。

### 复查前的三处小改（2026-12-31）

代码 commit：`6fac0a9`。内容：组字中转入后台不添加（D27 改）；标签输入框的占位灰字（深色对比度 5.36，浅色 4.98）；「用过的标签」前的加号。

| 命令 | 结果 |
|---|---|
| `vitest run`（`TagField.test.tsx`、`Editor.test.tsx`，改代码前） | 12 failed、208 passed：新用例按预期失败 |
| `vitest run src/features/post-authoring src/styles` | 1555 passed |
| `make e2e`（临时截图用例、`post-browsing`、`write-quality` / `write-edit` / `write-backup` / `write-conflict` / `write-focus`，代码 `b684836`） | 111 passed，6 skipped |
| `make check`（第一次） | **失败**在 lint：全角「＋」被「界面文字不写死中文」拦下（`uptime` 14.56 / 15.15 / 14.02）。改用半角 `+`（`6fac0a9`），没有改规则 |
| `make check`（`6fac0a9`） | 通过：pytest 1095、vitest 2061，deploy-check 131 通过 / 0 失败 |
| `make e2e`（临时截图用例、`post-browsing`，`6fac0a9`） | 29 passed |

改用半角加号后，`write-*` 几个文件没有重跑。完整 e2e 两片按协调者的要求没有重跑。公开页没有改动，首屏脚本没有重量。

错误原因的读出：标签框下的提示只用 `aria-describedby` 关联；播报靠按钮旁 `SaveFailure` 的 `role="alert"`，里面写「标签：最多 30 个字符」。`Editor.test.tsx`「服务器拒绝标签时原因写在标签下」现在断言这一点（临时去掉 `role="alert"` 时它失败）。真实读屏软件没有试。

### 两件「先证明」

- 旧版本能在新表上照常写：`0009` 迁移后，不带新列的写入集成测试通过（加列之前先看到失败）。
- 地址往返：生产构建里 `机器学习`、`C#`、`A/B`、`问&答`、`a+b`、带空格、`100%`、`?x=y` 都能原样往返（`post-browsing.spec.ts`「单个标签的文章__带符号与中文的地址往返」）。

### 评审

每个 Task 有单独评审。整分支评审发现 1 个 Important：接口新旧混着时，丢了回应的保存重试会用空标签盖掉草稿里的标签。已修（`7d05fee`，测试先失败后通过），同一批处理了几处小问题，范围复审无新问题。

先看到失败的要求没有做到的地方：Task 10 补的端到端用例和短标签点击区修正、以及最后补的换行断言，都没有先看到失败。

### Scenario → 测试覆盖

52 条都有自动化测试。后端在 `apps/api/tests/integration/`，web 单元测试在 `apps/web/src/`，端到端在 `apps/web/e2e/`。名字省去 `test_` 前缀。

| Scenario（post-authoring） | 测试 |
|---|---|
| 点选用过的标签、拼音组字时回车、组字中切到后台、不点添加直接离开、英文界面、页面上到上限 | `TagField.test.tsx` |
| 超限；旧页面保存不清掉标签 | `test_admin_save.py` 的 `标签的限制__超限`、`__旧页面保存不清掉标签` |
| 长标签换行 | `post-browsing.spec.ts`「标签的限制__长标签换行」 |
| 保存后读者看不到；只改标签后更新 | `test_admin_publish.py`、`test_post_detail_api.py`、`test_post_browsing_api.py` |
| 放弃修改 | `test_admin_unpublish_discard.py` |
| 两台设备改标签 | `saveController.test.ts`、`ConflictPanel.test.tsx`、`test_admin_save.py`（分层组合，没有一条把页面和真实接口串起来） |
| 含草稿里的标签；列表读不到 | `test_admin_posts.py`、`Editor.test.tsx` |
| 首次保存前后刷新、什么都不填、文章不存在 | `write-edit.spec.ts` |
| 另一台设备删掉后另存、丢弃、关掉页面后再打开 | `write-delete.spec.ts` |
| 全空时另存、恢复没建过的备份而服务器已有这篇、本机存储不可用 | `Editor.test.tsx` |
| 标签页被回收后恢复、保存成功后清除、两个标签页编辑同一篇、另一页丢弃了这一页的备份、丢弃前确认、恢复标签 | `write-backup.spec.ts`、`Editor.test.tsx` |

| Scenario（post-reading） | 测试 |
|---|---|
| 点标签 | `post-browsing.spec.ts`「文章页的标签__加标签、发布、点标签、归档」 |
| 没有标签 | `Article.test.tsx` |
| 读取与缓存；下线后立即生效 | `test_post_detail_api.py` |

| Scenario（taxonomy） | 测试 |
|---|---|
| 只统计已发布、没有标签、中文与大小写全半角、带符号的标签、不存在或只在草稿里、长标签 | `post-browsing.spec.ts` |
| 按上海时区分月、只有一篇时、不存在的月份、没有文章 | `post-browsing.spec.ts` 的「按月归档页__*」 |
| 第二页、页码不对、接口不可用、收录、无障碍检查 | `post-browsing.spec.ts` 的「浏览页*」 |
| 从首页进入、导航不变、英文界面 | `post-browsing.spec.ts` |

### 基线自检

对照 design.md 的 Baseline Compliance 表。偏离共四项：

- design §5 文章卡片不带标签（D14，已在 G1 批准）。
- design §7 归档页宽屏的键盘顺序与视觉顺序不一致（协调者 2026-12-31 定接受）。
- design §7 标签框的错误提示本身不是 live region（协调者 2026-12-31 定接受；原因由按钮旁的 `role="alert"` 读出）。
- arch §3 `/admin/tags` 返回全量，不分页（协调者 2026-12-31 定接受）。

轻微项：几处文档注释说的是「是什么」；归档页的月份索引用 `div` 而不是地标元素；编辑页的标签按钮沿用现有按钮样式（`radius-md`），公开页的标签按基线。

分层、迁移只加列、参数化查询、公开读带 ETag、无新增依赖、中英两套文字符合。`deploy/`、`apps/api/Dockerfile`、`scripts/` 没有改。

### 还没验证

- 真实 iPhone、Android 输入法：组字中切到后台、先失焦再切后台时字母是否留在输入框、能否接着打；浏览器若在页面失焦和转后台**之前**就结束组字，页面分不出这和打好了，仍会添加。
- 真实读屏软件对重复错误的播报。
- 新旧版本混跑与回滚只在单元、集成测试里模拟过，没有在部署环境试。
- 上线后按 design.md「验收」走一遍。

## OpenSpec Verify

时间：2026-12-31 07:01。commit：`ae89912`（代码同 `6fac0a9`）。**新上下文**，验证者没有参与实施。`openspec validate add-post-tags --strict` 通过；`git fetch` 后 `origin/main` 仍是 `19f4028`，已在分支里。

### Summary

| Dimension    | Status |
|--------------|--------|
| Completeness | 13/13 tasks；16 条 ADDED / MODIFIED 要求都有实现 |
| Correctness  | 52 个场景都有测试；4 条 MODIFIED 完整复制了主规格原文，只多标签相关改动 |
| Coherence    | 按 design.md 实现；1 条 WARNING |

### CRITICAL（0）

无。

### WARNING（1）

- **W1 手机上拼音没选字就点「发布」，发布被拒并说错原因。** `apps/web/src/features/post-authoring/TagField.tsx:191`。模拟 iPhone（点按钮不让输入框失焦）：点「发布」时不加标签，确认框打开后焦点移进确认框，`left()` 才把字母加成标签；确认框里同意的内容与现在的不一致，发布被拒，提示「内容已在别处改过，请确认后再操作」，再点一次发布会带上这个字母标签。组字结束事件缺失时（never-ended）正常打好的字同样如此。没有丢稿、没有误发。
  处理：协调者 2026-12-31 定，上线前改（焦点移进确认框时不加标签，字留在框里，发布照常成功）。**待实施者修改、待复核。**

### 协调者 2026-12-31 定接受的现象（不是 owner 批准）

- 组字时切到后台，回来选好字，再切一次后台，不会自动添加；字还在框里，回车、「添加」、「发布」都能加上。
- 组字时点到正文框，字母会加成标签，可以删（D27）。

### SUGGESTION（4）

- S1 英文分页链接 "Next" 只有 32px 宽（应不小于 44）：`apps/web/src/features/post-listing/PostList.module.css:81` 只设了最小高度。样式本分支没改，main 上首页就是这样；以后一起修。
- S2 零宽字符不算空白：只含 U+200B 的项会成为看不见的标签，夹带它的同名标签算两个（`apps/api/app/content/tags.py:6`）。只有作者能输入。
- S3 `specs/post-authoring/spec.md:6` 写「转入后台时 MUST 加上已打好还没添加的文字」，没写 D27 的例外（组字结束发生在页面离开之后的那段文字不自动加）。归档后主规格会比实现说得满。
- S4 `apps/web/e2e/write-list.spec.ts:105` 依赖数据库时钟单调；见下。

### 本次核对的证据

| 项 | 结果 |
|---|---|
| 完整 e2e 第一片 | 278 passed，4 skipped（开跑前 1/5/15 分钟负载 225.95 / 87.10 / 45.90） |
| 完整 e2e 第二片，第一次 | 248 passed，6 skipped，**1 failed**：`write-list.spec.ts`「超过一页」，第 2 页是第 6 篇而不是第 1 篇（失败后负载 44.34 / 35.25 / 38.01） |
| 完整 e2e 第二片，第二次 | 249 passed，6 skipped |
| `make check` | 没有重跑；沿用实施记录里 `6fac0a9` 那次（之后只有文档提交） |
| 改坏实现抽查 | 页面 8 条、接口 9 条，每条都有对应用例失败，之后 `git restore` |
| 旧版本在新结构上 | `origin/main` 的接口测试跑在含 0009 的真实 PostgreSQL 上：1023 passed，1 failed（`alembic check`，旧模型没有新列，预期） |
| 不外泄 | 草稿、下线、未「更新」的标签在 `/api/v1/tags`、`/months`、`/posts`、详情接口、首页、`/tags`、`/archive`、文章页都查不到；`/admin/tags` 未登录 401、非作者 403 |
| 长度与地址 | 30 个增补平面汉字 201、31 个 400；13 个带符号的名称经 `/tags` 点击都返回 200 且标题一致 |
| 输入法（Chromium CDP） | 组字中回车（isComposing、229）与逗号不添加；切后台字母留在框里 |
| 读屏树 | 重复、超长原因在 `aria-live="polite"` 区；服务器拒绝时 `role="alert"` 读出「标签：最多 30 个字符」，输入框有 `aria-describedby` |
| 版面 | 7 种页面 × 320 / 390 / 768 / 1280 × 16 / 32px × 浅深 × 中英，共 224 个状态：无横向滚动、无截断、axe 无 serious / critical；小于 44px 的只有 S1 |
| 文章页首屏脚本 | 146275 字节（8 个文件），上限 153600 |

第二片那次失败：列表按数据库的保存时间排序，列表代码与这条用例本分支都没改。colima 虚拟机每 20 秒按宿主机校时，每次约 101ms，05:58 前后有两次；用例连续建 11 篇，时钟在第 5、6 篇之间回拨即可得到这个顺序。这是吻合的推断，没有逐毫秒对上。没有改用例、没有调大上限。

## Baseline Compliance

对照 `docs/baseline/arch.md` 与 `docs/baseline/design.md`，与 design.md 的 Baseline Compliance 表一致：

- 分层：SQL 只在 repositories；`features/post-browsing` 经 `post-listing/index.ts` 引用列表组件。
- 迁移只加三列、有默认值；查询参数化；公开读带 ETag；无新增依赖；`deploy/`、Dockerfile、`scripts/`、环境变量、权限无改动。
- 中英两套：新文字与 design.md 措辞表逐句一致，中文原有文字未改；写死中文被 ESLint 拦下（临时改坏验证过）。
- 公开仓库：新增内容与提交说明里没有邮箱（除 noreply）、密钥、账号 ID、本机路径、花费；提交邮箱全是 noreply。
- 偏离四项不变（D14 列表项不带标签，G1 批准；归档页键盘顺序、标签错误行不是 live region、`/admin/tags` 不分页，协调者定接受）。
- 另有 S1（原有分页链接宽度）。

## 复查后的修正（W1、S2、S3）

时间 2026-12-31；实施者本人记录，**未经独立复核**。代码提交 `0c52208`（api）、`1d9a4e5`（web），规格与设计 `78a8276`。

### 改了什么

- W1：有确认框打开着时，标签输入框不因失焦或页面转后台而添加（`TagField.tsx`）。原因与复查所述一致：组字中点击时页面不添加，随后确认框拿走焦点，失焦处理把字母加成了标签。D27 与规格补了场景。
- S2：整理时去掉类别 Cf 的字符（U+200D 除外），只剩连接符、变体选择符的当没填；页面 `cleanTag` 与 api `clean_name` 同一规则，长度按整理结果算（D31）。
- S3：规格补上切后台不添加的例外。
- S1、S4 未改。

### 先失败再通过

| 用例 | 改前 | 改后 |
|---|---|---|
| `e2e/write-tags.spec.ts`（新，16 条） | 10 failed、6 passed：点按钮不失焦时的 composing、never-ended「发布」，和更新、下线、放弃修改、删除草稿各两条。6 条通过的是本来就对的情形 | 16 passed |
| `tests/unit/test_tags.py` | 10 failed、8 passed | 通过 |
| `TagField.test.tsx` | 13 failed、59 passed | 通过 |

改前 e2e 排锁前的负载 41.97 / 39.59 / 42.89。改后没有出现失败。

### 检查

| 命令 | 结果 |
|---|---|
| `make e2e`，`post-browsing` 与 `write-` 的 tags、publish、edit、focus、backup、conflict、delete、preview | 130 passed |
| `make check`（`78a8276`） | 退出 0；api 1111 passed，web 2075 passed（60 个文件） |

完整 e2e 两片没有跑（由复查者跑）。

### 没验证的、有意保留的

- 真实 iPhone 没有试过；「点按钮不让输入框失焦」是在 Chromium 里拦 `mousedown` 模拟的。
- 会让输入框失焦的浏览器（桌面）上组字中点「发布」，行为不变：失焦时字母加成标签，确认框打开前就已在内容里，发布带上它。
- 丢弃本机内容的确认框弹出时标签框是只读的，没有 e2e；按同一条规则处理。
- U+200C 与拼地区旗帜用的格式字符也会被去掉（D31 的已知代价）。

### Baseline Compliance

没有新的界面文字、依赖、接口字段或数据库改动；`deploy/`、Dockerfile、`scripts/` 未改。原有偏离项不变。

## OpenSpec Verify（复核修正部分）

时间：2026-12-31 08:32。commit：`f18fc08`，以及合入 `origin/main`（`d524964`，内存修复）后的合并提交。复核者同前，没有参与实施和修正。范围：`0c52208`、`1d9a4e5`、`78a8276`、`f18fc08`。

**CRITICAL 0，WARNING 0。** W1 已解决；S2、S3 已解决；S1、S4 仍在，以后另修。上一节写的「W1 待修改、待复核」以本节为准。

| 项 | 结果 |
|---|---|
| W1 改坏会失败 | 去掉失焦处理里的「确认框开着」判断：2 条单元测试失败。让判断恒为真：12 条失败。改坏实验之后 `git restore` |
| 平常打好的字点「发布」照旧带上 | `write-tags.spec.ts` 本机重跑 16 passed（含 typed、composed，焦点留与移两种）；`Editor.test.tsx` 的「直接点发布 / 更新也发出去」仍在 |
| 「确认框开着」的判断范围 | 全站只有一个对话框组件（`ConfirmDialog.tsx`），不会被别的弹层误触发 |
| S2 改坏会失败 | 页面不去 Cf：9 条失败；接口不去 Cf：8 条失败；接口连连接符一起去掉：1 条失败 |
| 没有顺手改别的 | 四个提交只动标签的整理与添加、对应测试、D27 / D31 / 规格与记录 |

SUGGESTION 新增一条：S5 只去掉「转后台」那一处的确认框判断时，单元测试全过（234 passed），因为测试里先发生的失焦已经让那段文字标成「组字未结束」或本来就不会添加；这一处判断没有独立的测试守着。

协调者 2026-12-31 定接受（不是 owner 批准）：确认框开着时失焦和转后台都不添加；组字中点「发布」而焦点移到按钮上的照旧添加并发布（D27）；去掉 Cf 字符使英格兰、苏格兰、威尔士旗帜表情变黑旗、个别波斯文写法改变。

规格：增量已合入主规格（`post-authoring` 增 4 改 3，`post-reading` 增 1 改 1，新建 `taxonomy` 7 条），`openspec validate --specs --strict` 11 项通过。「编辑标签」一条正文 398 字，超过本仓库 300 字的写法上限（`openspec/config.yaml` 的规则），校验不拦；以后拆分时处理。

### 合并后的检查

| 命令 | 结果 |
|---|---|
| `make check`（合并提交上） | 退出 0：pytest 1111 passed，vitest 2075 passed（60 个文件），两个镜像构建成功，deploy-check 131 通过 / 0 失败 |
| `make e2e E2E_ARGS=e2e/write-tags.spec.ts`（`f18fc08`） | 16 passed |
| 完整 e2e 两片 | **没有在最终代码上跑**。本机最后一次完整跑是在 `ae89912`（代码同 `6fac0a9`），结果见上。协调者定由 GitHub 在 PR 上跑，合并前必须通过 |

## 合入搜索（PR 19）之后

时间：2026-12-31。合并提交 `5f586f3`（普通 merge `origin/main` `5c7b412`，没有 rebase）。由复查者本人合并和接标签，**这部分没有另一人复核**。

- 冲突 9 个文件，两边都保留；`openapi.json` 与客户端用 `make api-client` 重新生成。
- 首页两处都用了类名 `titleRow`（页面标题行、列表卡片标题行），没有文字冲突但样式会串：卡片那一行改名 `listHead`。
- 相关文章接上标签（D32）：清单查询多读 `posts.tag_keys`。先写 5 条用例：改实现前 3 failed（标签相同的排前面、只改标签后下一次按新标签、下线的不因标签相同而列），2 条守护用例本来就过（只有标签相同不列、草稿与未更新的标签不算）。
- 「链接可辨识」的键盘用例：首页标题到文章链接之间现在有搜索框、「搜索」「标签」「归档」，Tab 次数 11 改 13。

| 命令（`5f586f3` 的内容） | 结果 |
|---|---|
| `make check` 第一次 | 失败：测试文件一行 101 字超过 ruff 上限；`ruff format` 后重跑 |
| `make check` | 通过：pytest 1480，vitest 2184（65 个文件），deploy-check 131 通过 / 0 失败 |
| `openspec validate --all --strict` | 13 项通过 |
| `make e2e`：`post-browsing`、`post-search`、`post-listing` 与临时首页量测 | 78 passed |
| 首页 320 / 390 / 640 / 1024 / 1280 × 16 / 32px × 中英 | 无横向滚动；搜索框在标题右侧或下一行，「标签」「归档」在其下的卡片标题行 |

完整 e2e 由 GitHub 在 PR 上跑。
