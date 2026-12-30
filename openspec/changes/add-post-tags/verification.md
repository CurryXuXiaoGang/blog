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
