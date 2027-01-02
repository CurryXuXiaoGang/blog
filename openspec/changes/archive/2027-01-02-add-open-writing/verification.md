# Verification: add-open-writing

## Implementation Evidence

记录时间 2027-01-02。代码头 `092e856a`。本机多人共用，整套 `make check`、`make e2e`、`make deploy-check`、`deploy/tests/run.sh` 交给 GitHub。

### 还没完成、还没验证的

| 事 | 状态 |
|---|---|
| 合入 `origin/main`（`ae956957`，含 PR 47）之后的 GitHub 整套 | 本分支还没推送，没有结果；本机结果见「下载被拒的网址不写原因」|
| OpenSpec Verify、Baseline Compliance（G2）、Human Acceptance | 另起新上下文做 |

### 最后一次静态检查（`092e856a`）

| 命令 | 结果 |
|---|---|
| `cd apps/api && uv run ruff check . && uv run ruff format --check . && uv run mypy .` | All checks passed；253 files already formatted；mypy 253 个文件无问题 |
| `pnpm --dir apps/web exec tsc --noEmit` | 通过 |
| `pnpm --dir apps/web exec eslint .` | 通过 |
| `pnpm --dir apps/web exec prettier --check .` | All matched files use Prettier code style |
| `make api-contract` | Contract check PASSED |
| `openspec validate add-open-writing --strict` | 通过（在 `73a58c23`） |
| 构建（`make build`） | 本机没跑，待 GitHub |

### 测试结果（本机，按提交时间）

| 提交 | 内容 | 结果 |
|---|---|---|
| `a5713868` | 存储与开关 | 单元与列出全部的集成 1511 passed；`deploy/tests/run.sh` 中途停在 76 通过、0 失败 |
| `b7aebee9` | 守卫 | 313 + 807 passed |
| `8a9a17b5` | 停写 | 385 passed |
| `acaf0600` | 开始写作 | 171 passed |
| `88a6869e` | 与注销、退出互斥 | 521 passed |
| `36578bf6` | 订阅源 | 277 passed；vitest reasons 79 passed |
| `9f15bc78` | 关着时的 404 | test_start_writing 64、隐私/并发/openapi 82 passed |
| `a5f44ab6` | 每分钟次数与字段错误 | 374 + 275 passed（两批有重叠） |
| `2ee62cad` | 合入页面分支 | vitest 57 文件 2949 passed；pytest（守则版本、计数器、开始写作）93 passed |
| `092e856a` | 端到端补两条 | `make e2e E2E_ARGS="e2e/open-writing.spec.ts"` 25 passed |
| `2d883614`（代码同 `092e856a`，含页面用词修改 `da6472bf`） | 页面单元测试重跑 | vitest 指定范围 57 文件 2949 passed |

页面分支上另跑过（来源：页面会话的报告，本会话没有重跑）：Vitest 99 文件 3797 passed；`open-writing.spec.ts` 本机通过。

部署离线检查：开关不传就是 `false`、发布时显式传模板默认值、回滚不传（沿用现值），三条断言在本机通过过；回滚那条本身不改代码就会过，所以另做过反证（给 `rollback.sh` 的副本加上该参数，用例失败）。`make deploy-check` 一次跑完没有在本机成功过（负载高，用例看门狗与 60 秒限时超时）。

GitHub（来源：派活方记录）：PR 55 在 `fb1361a4` 上 make-check、e2e、security、sdd-check 全部通过（ci 53180321090，sdd-check 53180321067）。之后在 `d1884582`、`92e3194d` 上 e2e 有 20 条因开关关着而失败（页面分支为这些文件打开开关，尚未在 GitHub 上跑过）；`92e3194d` 的 make-check 另有 1 条计数器名单失败，已由 `047df386` 补上。

### 失败过什么

- Task 5 之后，`test_开始写作与注销同时发生__注销后用旧登录` 在一批里答过一次 201：应用时钟定在 2027-01-05，手工种的注销标记用真实时间，启动清理把它当过期删掉。强制跑一次清理复现（201 ≠ 401），给种子标记写应用时钟的时间后通过（`6a49b6fb`）。`test_review_read.py` 有一处同样写法（应用时钟 2030），是原有测试，没改。
- GitHub 上漏过一条「列出全部计数器」的单元测试（见上）。

### 锁与检查的反证

每次只去掉一处，跑相关测试，再放回来。

开始写作（Task 4）：

| 去掉的 | 结果 |
|---|---|
| 账号锁（同时提交两次） | `[201, 500, 200] == [201, 200, 200]` |
| 名额锁（199 个时两人同时开始） | 第二人 `201 == 409` |
| 「地址已停用」的检查挪到插入之前（与退出同时） | 地址又分出去了，`201 == 400` |
| 「地址已停用」整个去掉 | 2 failed |
| 不计开始次数 | `201 == 429` |
| 提交失败不退还次数 | `86400 == 0` |
| 不拒绝内部标记 | `201 == 403` |
| 不先拒绝站长 | `201 == 409` |
| 守卫之前不看开关 | `500 == 404` |
| 不看停写 | `200 == 403` |
| 不按分钟计次（`a5f44ab6`） | 3 条频率用例里 2 条失败（站长那条本来就过） |

停写（Task 3）：

| 去掉的 | 结果 |
|---|---|
| 停写的 `lock_account` | `the requests never waited together` |
| 恢复的 `lock_account` | `assert not True`（没等就做完了） |
| 停写的行锁改成共享 | 6 failed：`never waited together` |
| `lock_quota("writing-stops")` | `UniqueViolation ... uq_writing_stops_stopped_at` |
| 写请求不锁行 | 6 failed：`never waited together` |
| 拿到行锁后不查停写 | 停写在前的 3 条写成功了 |
| `_to_decide`、`lock_submission` 不传 `by_owner` | 各 4 failed：409 `review_gone` |
| 时间取整、撞了加一秒、名单里没有返回 None | 各自的用例失败 |

与注销、退出互斥（Task 5）：

| 去掉的 | 结果 |
|---|---|
| 注销清理的账号锁 | 27 failed：留下编号，或 DeadlockDetected（只在两种清理次序调换时失败：现在的登记次序里读者清理已经拿了同一把锁） |
| 退出的账号锁 | 38 failed：404 `profile_missing`、`never waited together` |
| 开始写作的账号锁 | 54 failed |
| 停写的账号锁 | 48 failed |
| 注销删停写记录 | 24 failed：编号还在 |
| 让退出也删停写记录 | 6 failed |
| 写已注销标记 | 56 failed |

守卫（Task 2）：不查站长两步验证 18 failed；没过验证的站长往下当普通作者 9 failed；不看停写 7；不看开关 4；导出与退出不要求名单行 7；不看已注销 8；没有配置站长时照常查库 12。

### 先看到失败的情况

- 后端各 Task 都先红后绿。两处例外：Task 3 实现前只有整个文件的 ImportError，逐条证据靠上面的反证（恢复删行、不提交、退出后恢复、只关开关时照常审核没有单独证据）；Task 5 里 3.6 的几种答复、「清理恰两个」、编号位置三组实现前就通过，守的是已有行为。
- 页面（来源：页面会话）：退出后再问的四种答复要求先证明旧代码误报，用例在 `DataPanel.test.tsx`；本会话没有看到它的失败输出。
- 端到端里只能在浏览器证明的场景，为开开关改过的 `write-quota`、`write-review`、`author-data`、`authors` 在 GitHub 上第一次跑；`092e856a` 新加的版式与入口用例在本机跑过并通过，没有故意改坏版式看它失败。

### 端到端里替身登录服务断线（design D47）

- 现象：GitHub 上 `2ee62cad` 的 e2e 772 通过、1 失败（`open-writing.spec.ts:130`，zh，390px）。不是断言失败，是 `beforeEach` 里 `resetFakeAuth` 的 `fetch` 报 `fetch failed`，cause 是 `SocketError: other side closed`，发生在同步等待 6.3 秒的 `openWriting(true)` 之后 3 毫秒内。
- 原因没查到。猜测是空闲连接被对方关掉后又被拿来用，但用同版本 Node、同样的等待时间、在 Playwright 的 `beforeAll`/`beforeEach` 里照样重放，都没有复现（来源：派活方）。重发一次能不能挡住 GitHub 上那种失败，因此没有证实。
- `vitest run src/e2e-auth.test.ts`：去掉重发时 6 failed、2 passed（通过的是「非 2xx 不重发」「别的错误不重发」）；加上后 8 passed。本机没有跑 e2e。
- 没有改或删现有断言。

### 同意那一行的点击范围与截图（design D48）

端到端只跑 `make e2e E2E_ARGS="e2e/open-writing.spec.ts"`，本机；每次开始前确认一分钟内没有别人的 e2e、五个端口没有监听、没有 curryxu-e2e 容器。

| 次 | 页面代码 | 结果 |
|---|---|---|
| 先红 | 未改 | 30 passed、6 failed：新加的六条（320、390、1280，中英文）。链接高 18px（要 44；1280 要 24） |
| 第二次 | 链接用 `inline-flex` | 27 passed、9 failed：勾选框的可访问名称多出空格（两条现有用例找不到它）；英文 370 到 373px 逗号落到行首 |
| 第三次 | 链接用 `::after` | 28 passed、8 failed：勾选框名称同样多出空格，已停用这个做法（另用静态页在无头 Chromium 里比过：`::after` 多空格，行内留白不多） |
| 最后 | 行内上下留白 | 36 passed |

量到的链接范围（宽×高，px）：320 与 390 下「作者守则」等 60×50，英文 118×50、115×50、95×50；1280 下高 26。用例还查：范围中心与四角点下去打开链接且不勾选、三个链接互不重叠、勾选框与句子其余各段能勾能取消、320 到 430px 逐像素没有标点落在行首、无横向滚动、axe 无 serious / critical。`https://curryxu.com/**` 由用例在本机答复。

同一次运行还通过：填错时「地址格式不对…」与下面的要求都看得见、要求在错误之下；被停写中英文 390 与 1280。

截图 12 张（`.superpowers/shots/open-writing-{start,start-errors,stopped}-{zh,en}-{phone,desktop}.png`）由最后一次运行拍出并逐张看过：文字是新的，没有漏翻、挤在一起或横向滚动。被停写一组用示例账号往 `writing_stops` 插一行。390px 下英文的停写时间在日期的连字符处折行。

收尾检查：`tsc --noEmit`、`eslint .`、`prettier --check .` 通过；`vitest run src/features/open-writing src/features/post-authoring src/app src/proxy.test.ts --maxWorkers=2` 56 文件 2899 passed；`openspec validate add-open-writing --strict` valid。后端没改，没有跑 ruff、mypy。

有几条用例直接用 `request.get` 取 `/e2e/token`（admin-api、account-events、write-access、write-list、write-entry、reviews.ts），不经过 `call`，连接断开时不会重发。

响应头（C）：design D46 接受两页多出的改写标记；试过的做法与逐项比较见提交 `3af57cf3` 的 D46。

### 改了的现有测试

开关开着才能让名单里的作者写，所以这些文件改用「开放写作已生效」的应用（design D22）：test_admin_access、test_admin_ownership、test_admin_posts、test_admin_publish、test_author_profiles、test_credential_privacy、test_author_leave、test_review_submit、test_review_locks、test_review_privacy、test_review_account_deleted、test_author_export、test_media_upload、test_media_library、test_agent_drafts、test_media_in_flight（test_account_places、test_request_bodies、test_leave_while_busy、test_review_while_busy 共用它的应用）、test_post_schema。

断言改了的，都是被本块取代的行为：

- `not_author` → `not_started`（开关开时退出后再请求，规格「名单里的作者」）：test_admin_access、test_account_places、test_request_bodies、test_review_author_left 各一处。
- 前提改了、断言没改：test_request_bodies 两条（没过两步验证的改用站长；陌生人那次关上开关）、test_admin_access「被拒绝的请求不计」。
- 订阅源的固定文字（Task 10）：test_feeds_api、test_author_leave、test_byline_join 里订阅源的断言换成中英文写在一起的值；JSON 署名的断言不动。
- 打补丁的函数名 `is_listed` 换成 `find_writer`。
- 网页文字（A，提交 `7df0c994`）换掉的旧文字，断言没有放宽或删除：StartForm.test.tsx 的说明与地址提示（中英文）、「不填就提交」和「不合格」里的 `handle_invalid` 文字、「打开时不能填」里的停写标题；AuthNotice.test.tsx 的停写标题（中英文）；Editor.test.tsx 的停写标题（中文）。
- 点击范围与截图：e2e/open-writing 只加断言和用例；`seed.ts` 的 `clearWriters` 连停写记录一起清。

### GitHub 结果（合入 PR 47 之前的 `d32bc422`）

来源：派活方记录，本会话没有打开运行页面。ci 53225144525：后端 3087 通过；端到端 797 通过、10 跳过；部署脚本 134 通过、0 失败。sdd-check 与 security 通过。tasks 3.5、4.2 据此勾选。

### 下载被拒的网址不写原因（Task 11，tasks 3.9）

- 合入 `origin/main` 到 `ae956957`。PR 47 之后 main 又由 `fix-export-refusal-address`（`54fdb139`）把 `_back_to_page` 改成了本任务要的样子（三个代码照写、其余 `refused`、不带 `wait`），所以本任务**没有改产品代码**，只补测试和规格。冲突五处，两边都留；下载仍在 `MemberRoute`、`require_member` 之后。
- 新测试 `test_网址里看不出某个人的状态__各种拒绝的网址都一样`：六种原因、七种情形，先用不接受网页的请求确认原因码，再比对浏览器请求的 Location。合并后的代码上 7 passed。反证：把 `_back_to_page` 临时改成原样写出原因码，7 条全部失败，依次写出 `unauthenticated`、`not_started`、`writing_stopped`、`mfa_required`（两条）、`not_author`、`storage_unavailable`；改回后 `router.py` 与反证前相同。
- 页面没有用 `wait`。新增 DataPanel 用例（中英文）记录现状：停写后退出的人带 `refused=refused` 回来，页面只写停写说明，没有下载区和「没有导出成功」。第一次就通过。
- 认得的三种代码沿用 main 的测试。
- 规格：`author-data` 增量「导出自己的内容」以 main 的新正文为底，只改「谁能下载」半句。其余 MODIFIED 需求 main 这次没有改过。
- main 在本次 fetch 之后又进了 PR 56（只改别的测试与归档文档），没有再合。

PR 47 里断言旧网址、被本条取代的几处（这些改动随 `54fdb139` 从 main 合入，本会话没有改它们）：

| 用例 | 旧 | 新 |
|---|---|---|
| test_author_export `名额满时直接打开` | `refused=export_busy&wait=5` | `refused=export_busy` |
| test_author_export `下载程序照旧` | `refused=export_limit&wait=…` | `refused=export_limit` |
| test_author_export `登录过期与不是作者`（没登录） | `refused=unauthenticated` | `refused=refused` |
| 同上（别人） | `refused=not_author` | `refused=refused` |
| test_author_export `图片存储故障` | `refused=storage_unavailable` | `refused=refused` |
| DataPanel.test `别的拒绝` 的输入 | `storage_unavailable` | `refused` |
| DataPanel.test `登录过期时给登录入口` 的输入 | `unauthenticated` | `refused` |

本机结果（端到端没有跑）：

| 命令 | 结果 |
|---|---|
| `uv run pytest` test_author_export、test_author_leave、test_admin_access、test_admin_ownership、test_open_writing_access、test_export_download、test_window_counter | 第一次 437 passed、56 failed：全部是 test_open_writing_access 的权限表，PR 47 新增的 `HEAD …/my-data/export` 不在写死的操作清单里。清单加上它、HEAD 只比状态码（与 PR 47 在 test_admin_access 的做法相同）后，该文件 124 passed；另六个文件在第一次里 369 passed、0 失败 |
| `uv run ruff check .`、`ruff format --check .`、`mypy .` | 通过；255 个文件无问题 |
| `vitest run src/features/author-data src/app/write src/features/post-authoring/reasons.test.ts --maxWorkers=2` | 9 文件 191 passed |
| `tsc --noEmit`、`eslint .`、`prettier --check .` | 通过 |
| `make api-contract` | Contract check PASSED |
| `openspec validate add-open-writing --strict` | 通过 |

### Scenario → 测试

按测试名匹配。标「同需求」的没有以场景命名的用例，由以该需求命名的用例覆盖。

| 能力 | 场景 | 测试 |
|---|---|---|
| open-writing | 默认关闭 | test_config、proxy.test.ts、e2e/open-writing |
| | 只开了一个开关 | 同需求：test_config、test_open_writing_access |
| | 没有配置站长 | test_account_events、test_start_writing（同需求） |
| | 打开过再关掉 | test_open_writing_access |
| | 开始写作：成功、不合格 | test_start_writing、admin-api.test.ts、e2e/open-writing |
| | 中英文界面 | 同需求：StartForm.test.tsx、e2e/open-writing |
| | 站长打开开始写作页 | test_start_writing、StartForm.test.tsx |
| | 守则刚更新 | test_start_writing、StartForm.test.tsx |
| | 重复与同时提交 | test_start_writing |
| | 只看不存（两条） | test_start_writing |
| | 名额（三条） | test_start_writing |
| | 退出后再来 | test_start_writing |
| | 停写的人的提交仍在待审核列表 | test_writing_stops |
| | 已公开的文章、停写前提交的文章 | 同需求：test_writing_stops、test_open_writing_access |
| | 关闭时退出、站长没过两步验证 | test_open_writing_access |
| | 开始写作与注销：同时到达、旧登录 | test_writing_races、test_start_writing |
| | 守则页：打开、不被收录 | GuidelinesView.test.tsx、write/guidelines/page.test.tsx |
| | 停写与退出、四种同时到达 | test_writing_races |
| | 开放后不说博客是某一个人的（开启、关闭） | page.test.tsx、GuidelinesView.test.tsx、e2e/open-writing |
| post-authoring | 写作接口只对作者开放（八条） | test_admin_access、test_open_writing_access |
| | 身份不够时的页面（六条） | AuthNotice.test.tsx、Editor.test.tsx、e2e/write-edit |
| | 写作页面外壳与收录 | e2e/write-access、e2e/open-writing |
| | 首页的写文章入口 | WriteEntry.test.tsx、page.test.tsx、e2e/write-entry、e2e/open-writing |
| | 写文章入口的版式 | e2e/write-entry、e2e/open-writing |
| | 请求体先收完再处理 | 同需求：test_request_bodies |
| author-data | 已经退出的四种答复、没有退出成功、被停写但没退出 | DataPanel.test.tsx、test_author_leave、test_open_writing_access |
| | 网址里看不出：各种拒绝的网址都一样 | test_author_export、DataPanel.test.tsx |
| | 网址里看不出：页面认得的三种原因 | test_author_export、DataPanel.test.tsx |
| | 网址里看不出：没开始的人打开写作页、脚本没加载好就提交 | e2e/open-writing、StartForm.test.tsx |
| | 导出自己的内容（三条） | test_author_export、test_export_memory、test_window_counter |
| | 匿名文章的署名（四条） | test_author_leave、test_feeds_api、page.test.tsx |
| author-profile | 改笔名、重名与保留名、未登录与无权 | test_author_profiles、ProfileForm.test.tsx |
| feeds | 固定文字与订阅源内容 | test_feeds_api |
| integration-curryxu | 账号数据与编号不外泄 | test_migrations、test_reactions、test_credential_privacy；「部署输出」同需求 |
| | 未过两步验证时给链接 | e2e/write-access、e2e/write-edit、e2e/open-writing |
| media | 只有作者能上传和管理图片 | test_media_upload、test_media_library、test_author_profiles |

### 基线自检（design.md 的 Baseline Compliance）

| 条款 | 依据 | 结论 |
|---|---|---|
| arch §2、§5 真实数据库测权限与并发 | 上面各集成文件用 testcontainers 的 PostgreSQL | 符合；整套待 GitHub |
| arch §3 分层 | 名单与停写在 `core/writers`，资料在 `content/authors`；分层单元测试在 Task 4 通过 | 符合 |
| arch §3 登记制 | 注销删名单行与停写记录（test_account_events）；导出由 `update-author-data-for-review` 补 | 符合 |
| arch §3 时间戳列 | `writing_stops` 只有停写时间 | 偏离，design 已记（协调者决定） |
| arch §3 迁移向前兼容 | 0021 只加一列一表（原为 0020，合入 add-profile-review 时改号）；test_migrations | 符合 |
| arch §4 日志 | 没有新日志；test_credential_privacy 扫 DEBUG 日志 | 符合 |
| arch §7 | 站长仍要两步验证；基线已按本块改（`ff969fd0`） | 偏离并改基线（人确认） |
| arch §8 | 开关默认 `false`，随应用栈参数；assert_templates | 符合 |
| design 基线 §5–§8 | StartForm 用例与 e2e 查 320px、键盘、axe | 端到端整套待 GitHub |
| prod BR、AC | 见规格与测试表 | 符合；BR-13 的中英文两套用例见上 |

### 留给后面

- `add-blog-admin` 加停写按钮时：站长通过或退回正好在等停写，现在答 `writer_leaving`，主规格要求 `review_busy`；停写还要限定等锁时间（design.md Risks）。
- `add-profile-review` 合入时：`create_profile` 要补笔名的锁与测试。
- 归档时改 `post-authoring` 的 Purpose（tasks.md Workflow follow-up）。
- 打开开关前按 design.md「对别人打开开关之前必须做完」逐条核对。
- 截图：本 worktree 的 `.superpowers/shots/` 有开始写作、填错、被停写三组（390 与 1280，中英文，文字改后重拍）；首页、没开始、守则页是改文字之前拍的，这三页的文字这次没改；关闭一组由页面会话用假后端拍在它自己的目录里。
- `9f15bc78` 的提交尾注写的是另一个模型名，没有改写历史。

## 与 add-profile-review 合起来

记录时间 2027-01-02。合入 `8d5988b1`（含博客后台 `4197622d`）与 `f8a2991f`（PR 47、51、56、57）。迁移唯一的头是 0021。本节之前的记录写于合并前。

### 命令与结果

| 命令 | 结果 |
|---|---|
| `uv run ruff check .`、`ruff format --check .`、`mypy .` | 通过 |
| `pytest`（authors、review、site_admin、profile、feeds、writers、账号、迁移、读者清理与列出的单元测试） | 1665 passed |
| `vitest run src/features src/app src/lib src/proxy.test.ts --maxWorkers=2` | 97 文件 4177 passed |
| `tsc --noEmit`、`eslint .`、`prettier --check .` | 通过 |
| `make api-contract` | PASSED |
| `openspec validate --all --strict` | 26 passed |
| `playwright test --list` | 838 条；e2e 本机没跑 |
| 首屏脚本（`next build` + `next start`，接口用本机替身，量法同 `post-quality.spec.ts`） | 文章页 152927 字节、9 个文件（上限 153600，余 673）；`/write` 226756、`/write/edit` 226634（没有上限） |

### 反证

| 去掉的 | 结果 |
|---|---|
| `create_profile` 里的查重（实现前） | `test_start_writing_names` 8 failed |
| 查重时的 `pen-names` 锁 | 「开始」与「别人改名」同时到达两条 failed；两人同时开始仍通过（在 `writers` 上已排队，design D52） |
| `hold_writer` 的 `by_owner=True` | 停写后站长处理的两条 failed |
| 订阅源署名的形近检查（实现前） | 3 failed |
| 「我的主页」改回旧说明 | ProfileForm 2 failed |

### 改了的旧测试

- 名单中作者要写东西的，改用「开放写作已生效」的应用：test_profile_proposals、test_account_events、test_author_profiles 里的几条；e2e 的 blog-admin、profile-review 打开开关、结束时关回。
- 站长通过要带 `profileSeen`：test_writing_stops、test_credential_privacy。
- 开始写作的答复多三个字段：test_start_writing 的期望值。
- 开始写作与改资料用同一套笔名规则：test_start_writing 里「CURRY」由 `name_taken` 改为 `name_reserved`（design D49）。
- 第一次填笔名的说明换成开始写作页那一句：ProfileForm.test、profile-review.spec（design D51）。
- open-writing.spec 给示例作者种一篇已发布的文章（作者主页要有文章才打得开），断言没改。
- 权限表多一条断言：后台与资料审核的路由归在只给站长的一类。
- test_migrations：开放写作那条改为 0020→0021 往返；被拒绝的语句也释放连接（否则删库偶尔失败）。

没有删除、跳过或放宽测试。

### 再合 PR 62 的最后提交（`bb888137`）

- 7 个文件冲突，两边都留；客户端重新生成。首页的测试两边的用例整段都在，没有少。
- `test_post_list_sort_api`「没通过的改动与下线的文章不上榜」失败过：名单里的作者要写文章，开关却关着（403 `writing_paused`）。改用「开放写作已生效」的应用（D22），断言没改。`test_post_list_api`「没公开的标题标签与数字都不出现」两条同样停在建草稿这一步，还没走到检查公开列表，不是泄漏；同样改法，断言没改。
- e2e 的 `post-listing.spec.ts` 两条让名单里的作者写文章，同样打开开关、结束时关回，断言没改；排行榜那条多重建两次容器，时限由 120 秒改为 180 秒。
- 本机：相关的后端测试、Vitest（首页、写作页、后台、代理与 lib）、ruff、mypy、tsc、eslint、prettier、api-contract 通过。端到端第一次在 GitHub 上跑合起来的结果。

| 命令（本机，合并提交 `6a9e5835`） | 结果 |
|---|---|
| `pytest` 笔名、计数器、错误文字、开始写作、权限表、资料审核、列表排序、停写、迁移等 15 个文件 | 709 passed、1 failed（上面列表排序那条，改后通过） |
| `pytest` 列表、审核、后台权限、导出、账号事件、同时到达等 8 个文件 | 435 passed、2 failed（上面公开列表那两条，改后通过） |
| `pytest` test_post_list_api、test_author_and_reader、test_owner_stats、test_review_off_list | 148 passed |
| `vitest` src/app、src/lib、open-writing、post-authoring、post-listing、blog-admin、代理 | 83 文件 3448 passed |

PR 55 的目标分支暂时是 `feature/add-profile-review`，为了让 GitHub 跑合起来的结果。

## OpenSpec Verify

- 时间：2027-01-02，分六轮看。复查的提交依次是 `92e3194d`（服务端前半）、`a20095c6`（互斥与订阅源）、`2ee62cad`（页面）、`d32bc422`（修改）、`3b89c111` 与 `9b3d9c04`（和 PR 62、58 合起来）、`f2cb0a5e`（再合 PR 64）。
- 是否新上下文：是，复查的人没有参与写这一块。例外两处由复查的人做，由写的人核对：合 PR 64（`a4045e7f`）；给两份界面文字登记中英文检查（`f2cb0a5e`，`message-tables.test.ts` 与 `open-writing/messages.ts` 的导出）。
- 结论：CRITICAL 0，WARNING 0，SUGGESTION 1。查出的 6 条 WARNING 已改好或写明接受。**可以合并。** 打开开关是另一件事，要先做完 design 的清单。

| 维度 | 结果 |
|---|---|
| 完整性 | 任务 19/19；规格差异里 27 条新增或修改的需求都已实现 |
| 正确性 | 每条需求的场景都有测试 |
| 一致性 | D1 至 D53 与代码一致；偏离都写在 design 里 |

### 发现

| 级别 | 情况 | 处理 |
|---|---|---|
| WARNING | 开始写作没有每分钟次数限制，登录的人能不停地试哪些笔名被用了 | 已改（D43）：和写作接口合在一起，每分钟 120 次 |
| WARNING | 开关关着时，新接口对别的请求方法答 405，能看出它存在 | 已改：各种方法都和不存在的地址逐字节相同 |
| WARNING | 新计数器没有进清理名单的测试，`make check` 每次都失败 | 已改 |
| WARNING | 开关关着时，开始写作页和守则页的响应头比不存在的网址多一个改写标记 | 接受（D46）：复查的人照试过的做法重做了一遍，确实更差；看不出任何人的状态 |
| WARNING | 端到端有一条因为测试自己的请求断开而失败 | 已改（D47）：只在连接断开时重发一次；原因没有查到 |
| WARNING | 合 PR 62 以后，两份界面文字没有登记中英文检查，`make check` 失败 | 已改（`f2cb0a5e`） |
| SUGGESTION | 重发时没有留下任何记录，以后再断就看不出来 | 没有改，不影响上线 |

### 重点逐条

「试」是对真接口、真数据库或浏览器跑的，「读」是看代码得出的。

1. **谁能做什么（试）：** 12 种身份，开关开与关，写作接口与读者接口的全部路由，用真的草稿、图片和提交编号，逐格与 design 的表一致。站长没过两步验证一律 403，看不到草稿，也没有建出作者记录。别人的标题、正文、图片、额度一样都拿不到，也改不动。
2. **开关（试）：** 三样都齐才生效。关着时和 PR 62 单独比了 6237 个回答，只有写明过的几处不同：注销的账号由 403 变成 401，订阅源的副标题，导出文件的标识；文章列表逐字节相同。
3. **开始写作（试）：** 最后一个名额 4 人同时抢，5 轮都只成功一个；同一个人同时点几次只有一份；没成功的不留记录。笔名先排队再和所有人的比：形近的 curry、站长、官方、订阅源自己的署名都挡下，等待通过的笔名也算被占。
4. **第一次填的资料（试）：** 第一篇文章通过以前，列表、作者页、订阅源、站点地图、搜索等 11 个公开地方都找不到；站长看过以后作者又改了资料，旧的那次通过会被拒绝。
5. **停写（试）：** 11 种写操作，停写恰好落在放行之后，都答 403，数据不变。已交的文章和资料站长照常能处理，已公开的不受影响；本人能导出、退出，不能重新开始。
6. **同时发生（试）：** 开始、停写、退出、保存、注销随机挤在一起 60 轮，没有报错、卡住或只剩一半的数据；注销以后账号编号只在已注销标记里。
7. **日志与网址（试）：** 日志开到最细，没有账号编号、笔名和令牌；网址里没有填过的字，也看不出谁的状态。
8. **页面（试）：** 守则中英文各 10 条，和主人的定稿逐字相同。表单填错时逐个字段说明，填的都在，连点两次只发一次。8 种身份、6 个写作页、中英文都对得上。首页入口变化时页面不动。390、1280、320 宽与 200% 字号没有横向滚动，自动化无障碍检查 0 项。
9. **订阅源（试）：** 同样 25 篇文章，改前改后只有固定文字不同，编号、网址、时间逐字节相同，订阅的人不会重新收到旧文章。
10. **迁移（试）：** 现在线上的代码、PR 62 单独的代码，跑在加了 0021 的数据库上，相关测试全部通过。不能回滚到哪里写在 `deploy/README.md`。
11. **合并（试）：** 合 PR 62 时 7 个文件冲突，103 个测试文件逐行比过，断言没有少也没有放宽；合 PR 64 时两处冲突是两边各加一行环境变量，都留。

### 改坏试验

每处改坏后跑相关测试，再还原，都有测试失败。

- 权限：守卫少一格（4 处）、站长没过两步验证当成普通作者或站长、开关只看它自己、开始写作不看开关、站长也能开始写作。
- 名额与锁：去掉名额的锁、账号锁、笔名的锁；注销、退出、停写各不先拿账号锁；不限 24 小时次数；不计每分钟次数。
- 停写：写请求不再查停写、停写不等写请求、停写以后站长不能处理、停写的人能重新开始、注销后停写记录还留着、退出时把停写记录也删了。
- 笔名与资料：不和别人的比、等待通过的不算、不查形近写法、第一次填的马上公开、不查停用过的地址。
- 订阅源：条目的编号、链接、更新时间变了；副标题改回旧的。
- 页面 14 处：没勾选也发请求、连点发两次、失败后清空、控件带 name、预取开始写作页、没有导出入口、守则错一个标点等。
- 没公开的内容：让列表接口列出草稿与下线的文章，后端 6 条、端到端 2 条失败。
- 两份文字的登记：英文留空一句、英文守则少一条，各 1 条失败。
- 部署：默认值改成开、回滚时传开关。

### 检查结果

- GitHub，`9b3d9c04`：`e2e` 868 passed；`make-check` 里后端 3711 passed，网页 4104 passed、1 failed（上面第 6 条，已改）；`security`、`check` 通过。之后的提交以这个 PR 最后一次检查的结果为准。
- 本机，合 PR 64 以后（`f2cb0a5e`）：后端相关的 1763 passed；网页相关的 35 个文件里 34 个通过，剩下的 `message-tables` 在两份文字登记以后重跑，19 passed；端到端 `post-quality`、`open-writing` 43 passed；`tsc`、`eslint`、`prettier`、`ruff`、规格校验通过；`make build` 通过；`make deploy-check` 通过（部署脚本 134 条）。
- 归档时按 tasks.md 的 Workflow follow-up 改写了 `post-authoring` 主规格的 Purpose（原来说只有一位作者、都要两步验证）；措辞由复查的人定，由写的人核对。
- 归档前没有合最新的 main（`51fcb5ad`），只合 PR 64：协调者决定，2027-01-02。归档前试过，和 main 没有冲突；这只是本机 git 的结果，推送以后 GitHub 判有冲突（两边有两个合并起点，只按其中一个算，`deploy/cfn/app.yaml` 和 `deploy/tests/assert_templates.py` 冲突），检查没有开始。
- 归档以后合了 main（`51fcb5ad`）：协调者决定，2027-01-02。没有冲突，只带进站点图标（PR 44）和两份归档，共 25 个文件。
- 后来又合了 main（`ce43c7fb`，PR 52）：没有冲突，也没有带来文件变化。
- 合 main 以后在本机：`tsc`、`eslint`、`prettier`、规格校验、`make build`、`make deploy-check` 通过；网页 4149 passed、1 failed（`GuidelinesView.test.tsx:88` 超过 5 秒上限，不是断言不对；单独重跑第一次也超时，后两次通过，没有改）；端到端 `post-quality`、`open-writing`、`site-icons`、`same-page` 72 passed、4 skipped、1 failed；首屏脚本仍是 153008 字节。
- 上面端到端失败的一条是 `site-icons.spec.ts` 的作者主页：PR 62 以后，站长以外的作者没有已发布文章时主页是 404，测试里的作者没有文章。`86d35e53` 把测试里的文章记到这位作者名下，断言没有改；改后这个文件 6 passed。协调者同意，2027-01-02。
- 文章页首屏脚本 153008 字节（上限 153600）；合 PR 64 以前是 152927。

### 没有验证的事

- 真手机与真读屏软件没有试过。
- 开关没有在线上打开过；打开以前按 design「对别人打开开关之前必须做完」逐条核对。

## Baseline Compliance

| 条款 | 核对 | 结论 |
|---|---|---|
| arch §3 分层、登记制 | 名单与停写在 `core/writers`，资料在 `content/authors`；账号编号随注销删除 | 符合 |
| arch §3 每张表有创建与更新时间 | `writing_stops` 没有 | 偏离，已写进 design（只多存一个时间没有用处） |
| arch §4 日志 | 没有新日志，没有账号编号 | 符合 |
| arch §5 | 权限与并发连真实 PostgreSQL；改坏都有测试抓到 | 符合 |
| arch §7 角色与权限 | 站长必须两步验证，别人不要求 | 偏离并已改基线，人确认 |
| arch §8、§10 | 开关默认关，迁移只加不改 | 符合 |
| docs/baseline/design.md §5 至 §8 | 显式标签、错误关联、焦点；手机上点击范围 50 像素 | 符合 |
| prod BR-1、BR-6 至 BR-9、BR-11 | 公开只经审核；别人只碰自己的内容；退出与注销清除；200 个名额 | 符合 |
| prod BR-13 / AC-7 | 新文字中英文都有，并进了「有没有漏」的检查 | 符合 |
| prod §2、§9 | 「登录就能写，站长通过才公开」 | 已改基线，人确认 |

## Human Acceptance

未做。开关打开以后，主人可以在手机上这样试：

1. 没登录打开博客首页，点「写文章」，会先去登录，登录后回到写作页，看到「先填一下笔名」。
2. 点「开始写作」，什么都不填直接点按钮，应有三处红字，没有离开这一页。
3. 填笔名「curry」，应提示不能用；换一个笔名和主页地址，勾选同意，再点，到写作页。
4. 写一篇，提交审核。退出登录打开首页，看不到这一篇，也打不开这个人的主页。
5. 换站长账号（要两步验证）打开后台，能看到这一篇和这个人的笔名；通过以后，首页和这个人的主页都能打开。
6. 切到 English，再看一遍开始写作页和守则页，没有中文混在里面。
