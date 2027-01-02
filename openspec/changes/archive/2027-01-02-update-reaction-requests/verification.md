# Verification: update-reaction-requests

## Implementation Evidence

时间：2027-01-02；代码 commit：`469d2d43`（其后只有本文件与 tasks.md）。

**整套 `make check`、`make e2e`（含 `make build`、`deploy-check`）：在 GitHub 的草稿 PR 57 上跑，提交 `19b978bd`（已合并 main 的 `d5816895`），第一次就全部通过，没有重跑；本机没有跑整套。** 结果见下面「合并 main 之后」。

### 本机在 469d2d43 上跑过的

| 命令 | 结果 |
|---|---|
| `uv run pytest`：test_reactions、test_credential_privacy、test_request_bodies、test_reader_erasure、test_review_privacy、test_author_and_reader、test_account_places、test_reader_auth、test_admin_access、unit/test_openapi | 279 passed |
| `pnpm --dir apps/web exec vitest run --maxWorkers=2 src/features/post-reactions src/app/me/page.test.tsx` | 5 files、115 passed |
| `make lint`、`make typecheck`、`make api-contract` | 退出码均为 0 |
| `openspec validate update-reaction-requests --strict` | valid |

其余后端与前端测试文件没有在本机跑。

### 先失败再通过

| 内容 | 改代码前 | 改代码后 |
|---|---|---|
| 接口（7 个测试文件） | 404 或接口清单不符 | 通过 |
| 页面 Vitest | 47 failed（组件仍调用旧函数） | 115 passed |
| D8 撤回 | 2 failed（声明长度超限得 401 而非 413） | 通过 |
| 端到端 | **没有跑过改代码前的失败**，旧用例会失败只是按代码推断 | 本机 44 passed，GitHub 整套通过 |

实现接口时的 6 次失败运行是成批发出的，没有确认严格一次一份。

### Scenario → 测试

| Scenario | 测试 | 状态 |
|---|---|---|
| 中文界面走一遍、英文界面走一遍 | `e2e/post-reactions.spec.ts`「点赞收藏的请求网址不含文章 / 走一遍」 | 本机与 GitHub 均通过 |
| 我的页列表里取消 | `e2e/reader-data.spec.ts` 新增用例；页面请求正文另有 Vitest | 本机与 GitHub 均通过 |
| 旧网址 | `test_reactions.py::test_点赞收藏的请求网址不含文章__旧网址404且不写不删` | 通过 |
| 博客自己的日志 | `test_credential_privacy.py::test_读者操作的日志__点赞收藏的网址固定且不含文章` | 通过 |
| 内容缺了、多了或类型不对 | `test_reactions.py::test_请求内容不合要求时不保存__内容缺了多了或类型不对都是400` | 通过 |
| 文章不存在或地址太长 | 同文件 `…文章不存在或地址太长都是同样的404` | 通过 |
| 内容过大 | 同文件 `…内容过大是413` | 通过 |
| 先认人再看内容 | 同文件 `…先认人再看内容` | 通过 |

### 首屏脚本

改前 152286 字节（8 个文件，gzip；main 的 `45640519` 与本分支改代码前各量一次，相同）。改后 152197 字节（8 个文件；`19b978bd`，本机与 GitHub 相同），少 89 字节，上限 153600。

### 合并 main 之后（`19b978bd`）

| 检查 | 在哪里 | 结果 |
|---|---|---|
| `make check` | GitHub | 通过：后端 2756 passed，前端 93 files、3582 passed，构建与 deploy-check 通过 |
| `make e2e` 整套 | GitHub | 通过，22 分钟 |
| security（含 gitleaks）、sdd-check | GitHub | 通过 |
| `make e2e`：post-reactions、reader-data、post-quality 与临时截图用例 | 本机 | 44 passed、4 skipped（只在 `SCREENSHOTS=1` 时跑的截图用例） |
| `make lint`、`make typecheck`、`make api-contract`、`validate --strict` | 本机 | 通过 |
| 推送前密钥扫描、提交邮箱 | 本机 | 没有发现；全部是 noreply |

### 界面走查

文章页与 /me × 中文/英文 × 浅色/深色 × 320/390/1280 宽，共 24 张，逐张看过：没有漏翻或混用，样子与原来相同；320 宽由用例断言没有横向滚动。截图只在本机 `.superpowers/shots/`，示例文章，没有真实账号；临时用例没有提交。

### 基线自检（按 design.md 的表）

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md §3 分层、个人数据 | service、repository 无改动，router 只解析与调用 | 符合 |
| arch.md §3 接口约定 | problem+json、`private, no-store` 有测试；迁移方式写在 design.md；`make api-contract` 通过 | 符合 |
| arch.md §4、BR-9 | 日志用例（DEBUG、真实 uvicorn）通过 | 符合 |
| arch.md §5 | 集成测试连真实 PostgreSQL | 符合 |
| arch.md §6 首屏 ≤ 150 KB | 152197 / 153600 字节，比改前少 89 | 符合 |
| arch.md §7 | `ReaderRoute` 与共用中间件未改（`git diff 45640519 -- apps/api/app/core/admin.py` 为空） | 符合 |
| prod.md AC-1、AC-2、AC-5、AC-6 | 上述后端测试通过 | 符合 |
| docs/baseline/design.md、prod.md BR-13 与 AC-7 | 未改文字与样式；中英文各有端到端用例，24 张截图已看 | 符合 |
| 依赖、迁移 | 依赖清单、锁文件、alembic 相对 45640519 无改动 | 符合 |

## OpenSpec Verify

时间：2027-01-02 03:17（CST）。复查的提交：`19b978bd`（含 main `d5816895`；其后的 `98ab777a` 只补记录，代码没有变）。新上下文：是（复查者没有参与规划和写代码）。

### 结论

| 维度 | 状态 |
|---|---|
| Completeness | 任务 8/8；2 条新要求都找到实现 |
| Correctness | 9 个 Scenario 都有测试；实测与规格一致 |
| Coherence | 设计决定 D1–D9 与代码一致 |

CRITICAL 0，WARNING 1（已处理），SUGGESTION 1。代码没有要改的。

### WARNING

1. `specs/post-reactions/spec.md:6`：原来只说「打开文章页时」读取本人状态不在此列，实际点按钮时有三种情况也会先读一次，网址里有文章地址（`apps/web/src/features/post-reactions/reactions.ts:36`）。处理结论：**改字句，代码不动**（协调者决定，2027-01-02）。规格已写准，三种情况写进 design 的 Risks。

### SUGGESTION

1. 点赞收藏请求的来源头（Referer）里仍有文章地址，浏览器默认就会带。博客自己的日志不记请求头；负载均衡的访问日志按 design 的说明也不含请求头，这一点本次没有另外核对。处理结论：不改，记在这里；上线后核对负载均衡日志时一起看。

### 实测：网址

真实构建的网页加后端，Chromium 与 WebKit、中文与英文各走一遍：打开文章、点赞、取消、收藏、取消、再点赞并收藏、文章下线、进「我的」、翻到第 2 页、列表里取消一篇、单独取消下线的点赞与收藏、导出、删除。从第一次点击起每次 45 个请求，没有跳转：

- 网址里没有任何一篇文章的地址、编号，也没有读者编号。
- 点赞、取消、收藏、取消都是 `POST /api/v1/me/reactions`，下线的两种取消都是 `POST /api/v1/me/offline-reactions/cancel`，从网址分不出做了什么。
- 四遍的按钮文字、按下状态、数字、提示都对，页面没有报错，删除后数据库里三张表都是 0 行。
- 三种补读的情况逐个试过，与上面 WARNING 写的一致。

### 实测：规矩

main 与本提交两个后端连同一个数据库，同样的请求各发一遍，共 81 组：已发布、已下线、草稿、不存在、写法不对、超长的地址，点赞与收藏、加与取消、重复发送，没登录、没有来源、别的来源、坏令牌。状态码、正文、缓存头全部相同。另外：

| 规矩 | 结果 |
|---|---|
| 开关关着 | 不论登录、来源、正文对不对，都是 404 |
| 每分钟次数 | 新旧都是 30 次成功，之后 429 `reactions_busy`，60 秒 |
| 同时 9 个相同请求 | 只算一次 |
| 正文收不完 | 15.0 秒得到 408；同一读者第 4 个得到 429 `too_fast`，别的读者不受影响 |
| 正文大小 | 16384 字节照常处理，16385 字节 413；没登录又太长，新旧都先回 413 |
| 取消下线记录 | 只删那一条，别的读者的还在 |

和原来不同的只有设计写明的：正文占一个接收名额（D5），坏正文不计每分钟次数（D8）。

### 实测：写错的正文

- 点赞收藏 35 种、取消下线记录 20 种：缺一项、多一项、类型不对、不是 JSON、空的、嵌套很深的，除下面两种以外都是 400：嵌套很深又超过上限的是 413；开头带 BOM 的合法 JSON 照常处理。
- 地址写成空的、带路径、带空字符、半个代理字符、一万六千字，都是 404，与不存在的文章相同。
- 同一字段写两遍，以后一个为准；后一个不对就是 400。
- 没有一种得到 500。数据没有多也没有少。数据库停掉时是 500，与别的接口一样，那几行日志里也没有文章和读者。

### 实测：旧网址、清单与日志

- 6 个旧网址都是 404，没有写入和删除。代码里没有残留；测试里的 `likePost` 等只是替身的名字。
- 接口清单由「至少 8 个」改成逐条列全，出口对照把正文也算进键，都比原来严。没有新增提示文字，对照表不用改。
- 后端日志开到最细一级，点赞收藏的请求行只有固定网址。写着文章地址的只有打开文章时的读取和阅读量，没有读者编号。网站自己的日志里没有文章和读者。

### 页面

文章页与「我的」页，320、390、1280 宽，中英文，深浅色，共 24 张截图，没有横向滚动。没有改动界面文字与样式。

### 改坏试验

在副本上改，没有动工作区的代码。

| 改坏的地方 | 失败 | 抓到它的测试（举一条） |
|---|---|---|
| 没有改 | 0 | 7 个测试文件 191 passed |
| 把带文章地址的点赞网址加回来 | 3 | `test_点赞收藏的请求网址不含文章__旧网址404且不写不删`，以及接口清单与出口表各一条 |
| 去掉来源检查 | 18 | `test_请求内容不合要求时不保存__先认人再看内容` |
| 去掉写名额与统一收正文 | 7 | `test_请求体先收完再处理__每个账号同时最多接收三个` |
| 去掉每分钟次数 | 3 | `test_超过每分钟次数__429` |
| 多出的字段也收 | 2 | `test_请求内容不合要求时不保存__内容缺了多了或类型不对都是400` |
| `on` 收文字和数字 | 1 | 同上 |

### GitHub

提交 `19b978bd`：`check`、`make-check`、`e2e`、`security` 四项通过。后端 2756 passed，网页 3582 passed，端到端 722 passed、10 skipped。首屏脚本改前 152286 字节，改后 152197 字节，上限 153600。

## Baseline Compliance

核对提交 `19b978bd`。

| 基线条款 | 依据 | 结论 |
|---|---|---|
| arch §2 绿灯 | GitHub 四项通过；本机没有跑整套 | 符合 |
| arch §3 分层、接口约定 | 只改 router 与 schema；破坏性变更的迁移写在 design；契约检查随 `make-check` 通过 | 符合 |
| arch §3、§7 个人数据与来源检查 | 仍按本人编号读写；先认人再看正文，实测与 main 相同 | 符合 |
| arch §4、BR-9 日志 | 实测请求行里没有文章与读者 | 符合 |
| arch §5 测试 | 连真实 PostgreSQL；改坏都被抓到 | 符合 |
| arch §6 首屏脚本 | 低于上限 | 符合 |
| design.md 界面、prod BR-13、AC-7 | 没有改文字；中英文各走一遍 | 符合 |

## Human Acceptance

未做。两个开关还关着，打开点赞收藏以后在手机上可以这样试：

1. 登录后打开一篇文章，点「点赞」，数字加 1、心形变实心；再点一次恢复。
2. 点「收藏」，旁边出现「查看我的收藏」；进去能看到这篇，点「取消收藏」后消失。
3. 切到英文界面，把上面两步再走一遍，文字应全是英文。
4. 退出登录后点「点赞」，应提示登录，数字不变。
