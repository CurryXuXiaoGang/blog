# Verification: add-author-follows

## Implementation Evidence

### Task 1：表、迁移与测量（2027-01-02，在 `dac1caef` 加本任务改动上）

先失败（改代码前）：

- `uv run pytest tests/integration/test_migrations.py -k author_follows`：1 failed，`Can't locate revision identified by '0022'`。
- `uv run pytest tests/integration/test_migrations.py tests/integration/test_database_error_logs.py`：收集失败，`No module named 'app.content.follows'`。
- 加模型后、登记前，`uv run pytest tests/integration/test_author_leave.py -k 删除`：2 failed、19 passed，`owned_tables` 的表名集合断言。

后通过：

| 命令 | 结果 |
|---|---|
| `uv run pytest` 的 `test_migrations`、`test_database_error_logs`、`test_author_leave`、`test_author_export`、`test_account_events`、`test_reader_data`、`test_reader_erasure`、`test_credential_privacy`、`test_author_and_reader` | 251 passed |
| `uv run ruff check`、`ruff format --check`、`uv run mypy .` | 通过（248 个文件） |

### 「喜欢」测量

PostgreSQL 16.16 容器。200 位作者（含账号编号为空的站长）、5000 篇已发布、10 万条关注（其中一个读者关注全部 200 人），每篇有阅读数和 4 个赞，`ANALYZE` 之后量。语句是现有的 `list_published`（第 1 页 10 篇，带阅读数与点赞数）与 `count_published`，过滤条件加 Task 3 要写的 `EXISTS`（`author_follows` 连 `author_profiles`，归属用 `same_owner`）。这个 `EXISTS` 是用临时的 monkeypatch 注入 `_browsed` 的。耗时在应用侧计，含往返；第 1 次含语句编译。一次性测试文件量完即删。

单位毫秒，读者关注全部 200 人，总数 5000：

| 次 | 第 1 页 | 总数 |
|---|---|---|
| 1 | 15.0 | 7.6 |
| 2 | 4.8 | 3.8 |
| 3 | 2.8 | 3.1 |
| 4 | 2.5 | 3.0 |
| 5 | 2.8 | 3.1 |

- 对照（过滤确实生效）：关注一半作者的读者总数 2500，没有关注任何人的读者 0。
- 负载（`uptime` 的 1、5、15 分钟）：量之前 25.30 31.87 30.66，量之后 23.84 31.35 30.49。
- 同一天稍早不带对照的一轮：第 1 页 2.8 到 20.5，总数 3.1 到 8.9，负载 28.36 → 26.97。
- 结论：都低于 100 毫秒。

### Task 4：导出、删除、注销与作者离开（2027-01-02，在 `e6321de9` 加本任务改动上）

先失败（改生产代码前，新测试已写好）：`uv run pytest tests/integration/` 的 `test_follows`、`test_reader_data`、`test_reader_erasure`、`test_author_leave`、`test_credential_privacy`、`test_author_and_reader`：21 failed、196 passed。作者离开的用例当时就通过（级联与 `FOR KEY SHARE` 来自前面的任务），它们能不能失败看下面的去锁记录。

#### 去掉锁以后确实失败

改的都是 `apps/api/app/content/follows/service.py` 的 `set_following`。命令是 `uv run pytest tests/integration/test_reader_data.py tests/integration/test_reader_erasure.py tests/integration/test_author_leave.py -k 与关注同时到`（共 12 个用例）。

| 去掉的东西 | 结果 | 失败的用例 |
|---|---|---|
| `await begin_write(session, identity.sub)` | 4 failed、8 passed | 删除自己的数据两个顺序（关注记录没删掉；删除在前时留下了没有读者行的关注记录）、账号注销两个顺序（注销后留下关注记录；注销在前时关注得 200 而不是 401） |
| `FOR KEY SHARE`（`lock=True` 改为 `lock=False`） | 5 failed、7 passed | 作者离开：删除、保留匿名的两个顺序，以及「离开在前-注销」；都是关注接口 500，`ForeignKeyViolation`（`fk_author_follows_author_id_author_profiles`） |
| 同上，单跑 `test_作者离开以后__关注进行中账号注销` | 1 failed | 500，同一个 `ForeignKeyViolation` |

测不出失败的组合，以及原因：

- 导出与关注（两个顺序）：导出只读，两把锁去掉哪一把它都通过。这两个用例只证明并发时两边都不是 500。
- 「关注在前-注销（作者账号）」这个用表锁的用例：去掉 `FOR KEY SHARE` 仍通过。注销通知先删该账号自己的关注记录，在资料删掉之前就排在同一把表锁后面，关注提交后资料才删。所以另加了 `test_作者离开以后__关注进行中账号注销`：用读者自己那一行的行锁停住关注，通知就能走到删资料那一步。
- 作者离开与 `begin_write`：关注者和作者是两个账号，账号锁不相干。读者的删除、注销与 `FOR KEY SHARE`：资料行不会被删。

两处改动都已还原：`git diff --exit-code -- apps/api/app/content/follows/service.py` 无输出。

#### 逐对矩阵：关注与各种离开同时到

结果列是「关注、离开」两个请求的状态码。

| 事件 | 顺序 | 用例 | 结果 | 去掉什么会失败 |
|---|---|---|---|---|
| 导出 | 关注在前 | `test_导出自己的数据__与关注同时到` | 200、200 | 无（见下） |
| 导出 | 导出在前 | 同上 | 200、200 | 无（见下） |
| 读者删除自己的数据 | 关注在前 | `test_删除自己的数据__与关注同时到` | 200、204，零行 | `begin_write` |
| 读者删除自己的数据 | 删除在前 | 同上 | 200、204，关注与读者行各一 | `begin_write` |
| 读者账号注销 | 关注在前 | `test_账号注销后清除数据__与关注同时到_不留数据` | 200、204，零行 | `begin_write` |
| 读者账号注销 | 注销在前 | 同上 | 401、204，零行 | `begin_write` |
| 作者退出（删除） | 关注在前 | `test_作者离开以后__退出与关注同时到` | 200、204，零行 | `FOR KEY SHARE` |
| 作者退出（删除） | 退出在前 | 同上 | 404、204，零行 | `FOR KEY SHARE` |
| 作者退出（保留匿名） | 关注在前 | 同上 | 200、204，零行 | `FOR KEY SHARE` |
| 作者退出（保留匿名） | 退出在前 | 同上 | 404、204，零行 | `FOR KEY SHARE` |
| 作者账号注销 | 关注在前 | 同上 | 200、204，零行 | 这个用例去掉哪一把都通过（见下） |
| 作者账号注销 | 关注在前 | `test_作者离开以后__关注进行中账号注销` | 200、204，零行 | `FOR KEY SHARE` |
| 作者账号注销 | 注销在前 | `test_作者离开以后__退出与关注同时到` | 404、204，零行 | `FOR KEY SHARE` |

导出测不出失败：它只读，不取账号锁，也不碰作者资料行，去掉 `begin_write` 或 `FOR KEY SHARE` 都不改变它能看到的东西，也没有写入会和它冲突。这两个用例只证明并发时两边都不是 500。

#### 通过

| 命令 | 结果 |
|---|---|
| `uv run pytest` 的 `test_follows`、`test_reader_data`、`test_reader_erasure`、`test_author_leave`、`test_credential_privacy`、`test_author_and_reader`、`test_account_events` | 249 passed |
| `uv run pytest tests/unit` | 977 passed |
| `uv run ruff check`、`ruff format --check`、`uv run mypy .` | 通过（253 个文件） |
| `apps/web`：`tsc --noEmit`，`e2e/reader-data.spec.ts` 的 eslint 与 prettier | 通过 |

- 未跑：`e2e/reader-data.spec.ts`（只改了导出的期望值，加 `follows: []`）。

### Task 4b：互相关注的两位作者同时注销（2027-01-02，在 `765a2a35` 加本次改动上）

命令：`uv run pytest tests/integration/test_author_and_reader.py -k "互相关注 or 关注着对方"`。两条通知用 `deleted_accounts` 的表锁停住：它在删完自己的关注之后、删资料之前。

| 时点 | 结果 |
|---|---|
| 改代码前 | 1 failed、2 passed：`[204, 500]`，日志里是 `psycopg.errors.DeadlockDetected` |
| `run_account_cleanups` 加全局建议锁后（连同「互相点过赞」） | 4 passed |
| 去掉这把锁 | 1 failed、2 passed：`[500, 204]`，同一个 `DeadlockDetected`；已还原 |

（更正，独立复查查出来的：这里原来写「其余组合不会成环」，不对。甲注销、乙退出写作、丙删除自己的数据三方同时、三人互相关注时会成环，乙得到 500；退出和读者删除数据不走那把全局锁。全局锁本身还有一个问题：一条通知卡住，后面的通知每条占一个连接。做法已换掉，见下一节与 design D29。）

回归：账号通知、关注、点赞、读者数据、作者离开、审核相关的 12 个集成文件 407 passed；`tests/unit` 977 passed；ruff、format、mypy 通过。

### D29 改为按固定顺序锁关注记录（2027-01-02，代码是 `1c69646e`）

独立复查在真实 PostgreSQL 上查出全局建议锁的两个问题（见 design D29）；下面的测试都在 `apps/api/tests/integration/test_author_and_reader.py`。

先红（改生产代码前）：

| 用例 | 结果 |
|---|---|
| `…注销_退出_删除自己的数据三方同时` | `[204, 500, 204]`，`psycopg.errors.DeadlockDetected`（乙退出得 500） |
| `…一条注销卡住时别人照常完成`（只取那一个账号的账号锁停住它） | `TimeoutError`：别人的注销排在全局锁后面 |
| `…关注记录按账号与作者的顺序锁住`（删除自己的数据、退出写作、注销、站长注销、读者注销） | 5 failed：锁住的是表里的先后，不是 `(user_id, author_id)` |
| `…移除作者期间不能新关注他`（删除退出、注销） | 改代码前就通过（删资料本身锁住那一行）；它看的是下面「去掉资料那一行的锁」 |

顺序用例的做法：用行锁占住排在中间的一条关注记录，请求停在它上面时，另一个连接用 `FOR UPDATE SKIP LOCKED` 看哪些行还没被锁：只能是排在它后面的和不相关的。

通过（改代码后）：

| 命令 | 结果 |
|---|---|
| `pytest` 的 `test_author_and_reader`、`test_account_events`、`test_follows`、`test_author_leave`、`test_reader_data`、`test_reader_erasure`、`test_writing_races`、`test_reactions`、`test_credential_privacy`、`test_review_account_deleted`、`test_review_author_left`、`test_review_privacy`、`test_review_locks`、`test_writing_stops`、`test_leave_while_busy` | 549 passed |
| `pytest tests/unit` | 1303 passed |
| `ruff check`、`ruff format --check`、`mypy .` | 通过（281 个文件） |

- 上面的逐对矩阵、「互相关注的两位作者同时注销」「互相点过赞的两位作者同时注销」都在这 549 项里。
- 后两条现在确实重叠：临时打印 `pg_locks` 里没拿到锁的请求（用完还原），互相点过赞的两条通知同时停在 `INSERT INTO deleted_accounts`；互相关注的两条，一条停在那里，另一条停在 `author_follows` 的行锁上。
- `test_account_events` 里两个清理的先后跟着改（先作者、后读者），别的断言没动。

改坏再跑（`test_author_and_reader`、`test_account_events`、`test_author_leave`，每种一次，均已还原）：

| 改坏 | 结果 | 抓到它的用例 |
|---|---|---|
| 去掉排序 | 5 failed、192 passed | 顺序用例全部 5 个 |
| 改成只按 `author_id` 排 | 2 failed、195 passed | 顺序用例的退出写作、注销（另 3 个只删一个账号「我关注的」，按 `author_id` 排与原顺序相同） |
| 两个清理换回先读者后作者 | 4 failed、193 passed | 互相关注同时注销、三方同时、顺序用例的注销、`test_account_events` 的先后 |
| 去掉资料那一行的 `FOR UPDATE` | 4 failed、193 passed | 移除作者期间不能新关注他（2 个）、作者离开以后退出与关注同时到的「离开在前」（删除、保留匿名） |

两种排序的改坏只有顺序用例抓得到，三方同时等死锁用例抓不到。

随机并发（临时脚本，跑完已删）：6 个作者互相关注（每一对 85%），每轮并发 12 个随机的注销、退出、删除自己的数据、关注或取消，种子 20270102，跑 60 秒。

| 代码 | 轮数 | 死锁（`pg_stat_database.deadlocks` 增量） | 500 |
|---|---|---|---|
| `1c69646e` | 188 | 0 | 0（其余为 200、204、401、404、409、429） |
| 改之前的 `app/`（`cf71dded`，同一脚本与种子，用完还原） | 194 | 1 | 1（退出写作） |

这次随机并发只是旁证：改之前的代码 194 轮里也只死锁了 1 次，所以改后 188 轮 0 次说明不了多少。立得住的依据是顺序用例（上面的改坏能抓到）和「所有删关注的路径按同一个顺序一次锁住」的推理。

也不能说别的账号从此完全不受影响：一个删除停在某一条关注记录上等锁时，它已经锁住的那些行仍被它占着，要用到这些行的别的账号会跟着等（是等待，不是死锁）。

合 main 时要再核对：PR 66 也改了离开和注销，合它时把「资料行、关注行、两个清理的先后」这个顺序再对一遍。

### Task 6：「喜欢」页签与 /following（2027-01-02，代码是 `e614cd8b`）

先红：首页与分类页没有「喜欢」、`next.config` 名单少 `/following`、`followingOf` 不存在，7 failed、192 passed；`following/page.test.tsx` 与 `FollowingList.test.tsx` 因为页面和组件不存在而整份失败。端到端用例写在实现之后，没有先红。

| 命令 | 结果 |
|---|---|
| `vitest run src/app src/features/author-follows src/features/post-listing src/next-config.test.ts src/styles src/lib/list-sort.test.ts` | 27 个文件、560 passed |
| `tsc --noEmit`；改过文件的 eslint 与 prettier | 通过 |
| `make e2e E2E_ARGS="e2e/follows.spec.ts e2e/post-listing.spec.ts e2e/post-browsing.spec.ts"` | 150 passed（follows 30、post-listing 68、post-browsing 52） |

端到端前两次：

- 第一次 147 passed、3 failed：英文 320px 浅深两色，分页链接「Next」宽 31.8px，小于 44（改 `.pageStep`）；带与不带登录 Cookie 的文章页 HTML 不同，核对是同样的内容行、顺序不同（Next 按完成先后发送），用例改为按行排序后比较。
- 第二次 150 passed。之后看截图发现英文 320px 下三个页签折成两行，改页签间距并加断言「页签在同一行」（这条断言没有单独跑出过红）；上表是改完以后的第三次。

`e2e/follows.spec.ts` 在 Task 5 第三轮修复（`4fedab91`）之后没有单独重跑，本次这一份连同作者主页的用例全部通过，代码是 `e614cd8b`。

开关关着的 `/following` 只在 Vitest 证明（端到端的栈开关是开着的）：页面抛出与不存在地址相同的 404，元信息为空。响应头不同一处：`/following` 不论开关都带 `frame-ancestors 'none'`。

### Task 7：/me 的「我关注的人」（2027-01-02，代码是 `94110fe6`）

先红：

- Vitest（`src/features/author-follows`、`src/features/reader-data`、`src/app/me`）：4 failed、112 passed，另有 `MyFollows.test.tsx` 因为组件不存在而整份失败。4 条是 `/me` 没有「我关注的人」、恢复后读不到新名单、数据说明中英文都不提关注。
- 端到端（只改了用例，页面是 `10c7eae7` 的，`--grep` 选相关用例）：10 failed、3 passed。失败的是打开我的页两种宽度、网址里没有作者、管理关注的人中英文浅深四条、`reader-data.spec.ts` 里三条改了删除完成文字的；通过的 3 条里有打开喜欢两种宽度，即 `wander()` 新加的「Tab 走到过标题、署名、标签链接」断言。

| 命令 | 结果 |
|---|---|
| `vitest run src/features/author-follows src/features/reader-data src/app/me src/styles` | 8 个文件、163 passed |
| `tsc --noEmit`；改过文件的 eslint 与 prettier | 通过 |
| `make e2e E2E_ARGS="e2e/follows.spec.ts e2e/reader-data.spec.ts e2e/post-reactions.spec.ts"` | 62 passed |

`post-reactions.spec.ts` 也访问 `/me`，所以一起跑。`7f23ca01` 上先跑过一次，同样 62 passed；之后只改了空名单那一行的样式，重跑得到上表的结果。

开关关着时 `/me` 不变只在 Vitest 证明（端到端的栈开关是开着的）：接口 404 时二级标题只有「我的收藏」「我的数据」，「我的数据」的说明、删除确认与完成提示逐字相同。

### 新文字

取自 `ae160981` 的代码（`followText.ts`、`sortText.ts`、`post-reactions` 与 `lib/i18n` 的 `messages.ts`、`readMessages.ts`、`reader-data/messages.ts`）。都只在关注开关开着时看得到，另有说明的除外。「现有」是原来就有、这次在新位置用到的文字。作者卡片上的按钮与作者主页用同一套文字（见表中标「按钮」的行）。

| 中文 | 英文 | 什么时候看到 |
|---|---|---|
| 关注 | Follow | 按钮（作者主页、文章页作者卡片），没关注时；按钮的脚本下载完之前也写它 |
| 已关注 | Following | 同一按钮，已关注时 |
| 这是你 | This is you | 按钮的位置：作者看自己的主页或自己文章的卡片 |
| 登录后才能关注 | Sign in to follow authors | 没登录点了按钮 |
| 登录（现有） | Sign in（现有） | 上一句后面的链接；「喜欢」页没登录时的链接 |
| 没有保存成功（现有） | That was not saved（现有） | 关注、取消没存下（按钮、/me） |
| 操作太频繁，请在 {wait}后再试；{n} 秒、分钟、小时（现有） | Too many actions. Please try again in {wait}；{n} s、min、h（现有） | 关注、取消或读取被限流 |
| 暂时无法确认身份（现有） | We can’t confirm who you are right now（现有） | 登录服务暂时不可用（按钮、「喜欢」页、/me） |
| 关闭（现有） | Close（现有） | 按钮的提示（没登录、没存下、限流）上的关闭键 |
| 暂时读不出来（现有） | This can’t be loaded right now（现有） | 按钮的脚本没下载到；关注的文章读不到；/me 的名单读不到 |
| 重试（现有） | Try again（现有） | 上面几种失败后面的按钮 |
| 需要登录（现有） | Sign-in required（现有） | /me 上登录失效 |
| 喜欢 | Following | 首页、分类页、/following 的页签；/following 给读屏的二级标题 |
| 喜欢 · curryxu | Following · curryxu | /following 的标签标题 |
| 登录后看你关注的人写的文章 | Sign in to see posts by the people you follow | 没登录打开 /following |
| 你关注了 {n} 个人 | You follow {n} person；You follow {n} people | /following，关注了人时 |
| 管理 | Manage | 上一句右边，链到 /me |
| 还没有关注的人。在文章页点作者旁边的「关注」 | You don’t follow anyone yet. Select “Follow” next to an author on a post | /following，一个都没关注 |
| 你关注的人还没有公开的文章 | The people you follow have no public posts yet | /following，关注的人没有公开文章 |
| 正在读取（现有） | Loading（现有） | /following 超过 1 秒，只有读屏读到；/me 的名单超过 1 秒，看得见 |
| 分页；上一页；第 {n} 页；下一页（现有） | Pagination；Previous；Page {n}；Next（现有） | /following 超过一页；「分页」只有读屏读到 |
| 文章暂时读不出来，请稍后重试；重试（现有） | This can’t be loaded right now. Please try again later.；Try again（现有） | 公开列表读不到时的 /following；开关关着时也会看到 |
| 我关注的人 | People I follow | /me 的小节标题 |
| 关注于 {date} | Followed on {date} | 名单的每一项 |
| 取消关注 | Unfollow | 每一项的按钮 |
| 已取消关注 | Unfollowed | 取消成功 |
| 暂时读不出来；重试（现有） | This can’t be loaded right now；Try again（现有） | 开关关着时也会看到：/me 读关注名单失败（接口报错、断网），这时分不出开没开，不写「关注」 |
| 操作太频繁，请在 {wait}后再试（现有） | Too many actions. Please try again in {wait}（现有） | 开关关着时也可能看到：/me 读关注名单被限流 |
| 暂时无法确认身份（现有） | We can’t confirm who you are right now（现有） | 开关关着时也可能看到：/me 读关注名单时登录服务暂时不可用 |
| 正在读取（现有） | Loading（现有） | 开关关着时也会看到：/me 读关注名单超过 1 秒 |
| 最新（现有）；排序（现有） | Latest（现有）；Sort（现有） | 点赞收藏关着、关注开着时，首页和分类页因「喜欢」页签而出现「最新」页签；「排序」是这一组页签的名称，只有读屏读到 |
| 还没有关注的人 | You don’t follow anyone yet | /me，名单为空 |
| 你点赞、收藏或关注后，博客会保存账号编号、点赞、收藏、关注和昵称。点赞、收藏、关注和昵称可以导出成一个 JSON 文件，也可以把这些数据全部删除。 | Once you like or favorite a post or follow an author, the blog keeps your account ID, likes, favorites, follows and nickname. You can export your likes, favorites, follows and nickname as a JSON file, or delete all of it. | /me「我的数据」，名单读成功过 |
| 你的点赞、收藏、关注和昵称会马上删除，不能恢复。数据库备份里的副本会在 7 天后清除。你在 curryxu.com 的账号不受影响。 | Your likes, favorites, follows and nickname are deleted right away and can’t be restored. Copies in database backups are gone after 7 days. Your curryxu.com account stays as it is. | 点「删除我的数据」后的确认 |
| 已删除你的点赞、收藏、关注和昵称 | Your likes, favorites, follows and nickname have been deleted | 删除完成 |
| 你的点赞、收藏、关注和昵称不受影响，可以在「我的」页面导出或删除。别人对你的关注会删除。 | Your likes, favorites, follows and nickname aren’t affected; you can export or delete them on “My page”. Other people’s follows of you will be deleted. | 退出写作页（/write/data），关注开着时；还能再写、写作关着、被停写三种情况都是这一句。读不到开没开时写原来的句子 |

### 后续修改（2027-01-02，提交 `c4cb698c`、`e413ea55`、`ae160981`、`791096ac`）

先红（改代码前）：

- 关着时不提「喜欢」、别处样子不变：`vitest run src/app/following src/features/post-listing/Pagination.test.tsx`，4 failed、11 passed。
- /me 只有读成功过才提关注、数据说明开头：`vitest run src/app/me src/features/author-follows/MyFollows`，7 failed、35 passed。
- 名单链接不变色、高度相同：`vitest run src/features/author-follows/MyFollows`，2 failed、16 passed。

后通过：

| 命令 | 结果 |
|---|---|
| `vitest run --maxWorkers=2` 的 `src/app/me`、`src/app/following`、`src/app/page.test.tsx`、`src/features/author-follows`、`reader-data`、`post-listing`、`src/styles` | 13 个文件、299 passed |
| `tsc --noEmit`；改过文件的 eslint 与 prettier | 通过 |

端到端，一次调用 `make e2e E2E_ARGS="e2e/follows.spec.ts e2e/post-listing.spec.ts e2e/post-browsing.spec.ts e2e/reader-data.spec.ts"`：

- 第一次（代码是 `ae160981`）：4 failed、164 passed。失败的都是 320px 的「管理关注的人」中英文浅深四条：名单链接改成 44px 高后，点击范围下沿的三个探测点没命中。改为有没有链接都是 48px（`791096ac`，先改 Vitest 看它失败：1 failed、17 passed；改后 `src/app/me`、`src/features/author-follows`、`src/styles` 138 passed，tsc、eslint、prettier 通过）。
- 第二次（代码是 `791096ac`，工作区只有本文件未提交）：168 passed，退出 0。含 /following 320px 中英文浅深的用例。

### 实施结束时主控自跑（2027-01-02，代码在 `2e87fdf0`）

| 命令 | 结果 |
|---|---|
| `uv run pytest tests/unit` 加关注相关的 8 个集成文件 | 1623 passed |
| `pnpm exec vitest run src/features src/app src/components` 等 | 106 个文件、4114 passed |
| `ruff check`、`ruff format --check`、`mypy .` | 通过 |
| `tsc --noEmit`；改过的网页文件跑 `eslint`、`prettier --check` | 通过 |
| `make api-contract` | PASSED，工作区没有变化 |
| `openspec validate add-author-follows --strict` | valid |

整套 `make check` 与整套 `make e2e` 没在本机跑，由 GitHub 跑。


## 合入 add-article-sidebar（5d692d86，含 PR 55、PR 63）

合并提交 c812688d。迁移 0022 改接在 0021 后，单一的头（`alembic heads`：0022）。

| 检查 | 结果 |
|---|---|
| `pytest`：冲突与关注相关的 35 个集成测试文件 | 首跑 1415 通过、7 失败（停写作者改不了笔名并要站长通过、没有公开文章的作者主页是 404、单个作者接口多了 `followable`、退出后关注随资料删除）；改测试后这些文件重跑全过 |
| `pytest tests/unit` | 1303 通过 |
| 相关 Vitest（65 个文件，`--maxWorkers=2`） | 2981 通过 |
| `ruff check`、`ruff format --check`、`mypy .`、`tsc --noEmit` | 干净 |
| `openspec validate add-author-follows --strict`、提交后 `make api-contract` | 通过 |
| MODIFIED 与合并后的主规格逐条比 | 「博客数据库不保存账号数据」照主规格的新句子改了一处；其余差异只有本 change 加的内容 |
| e2e | 没跑 |

补的测试：读者的关注名单、「喜欢」和导出只写站长通过了的笔名（把名单改成读待审笔名时失败过）；站长用真实接口停写后关注仍在，停写的作者退出后关注删除。

/me 上读关注名单失败后点「重试」、这次才知道关注没开时，整段消失，焦点原来落到页面上（新测试先失败）；现在移到「我的数据」的标题 —— Agent 自定。

## 作者卡片上的「关注」（tasks 2.1 的另一半）

### 首屏脚本字节数

`make e2e E2E_ARGS="e2e/post-quality.spec.ts"` 的「脚本体积」（示例文章的作者是 curry，可关注；该用例现在断言页面里有这个按钮）。上限 153600。

| 字节 | 代码 | 量了几次 |
|---|---|---|
| 153303 | `5d692d86`（合进来的 add-article-sidebar，对方的记录，这里没有量） | — |
| 153334 | `85df3bef`（合并之后、加按钮之前，工作区干净） | 1 |
| 153574 | `85df3bef` 加本次的按钮改动（量时未提交） | 2，两次相同 |

加按钮多 240 字节，离上限 26；CI 日志里看到的是同样两个数（派工会话 2027-01-02）。没有再往下省。

### 先红

`vitest run src/features/author-follows/FollowButton src/features/post-reading/Article.test`（改实现前）：5 failed、98 passed（卡片上没有按钮；提示没有关闭键）。端到端用例写在实现之后，没有端到端的先红。

### 后通过

| 命令 | 结果 |
|---|---|
| `vitest run --maxWorkers=2` 的 `src/message-tables.test.ts`、`src/styles`、`src/lint-rules.test.ts`、`src/next-config.test.ts`、`features/{author-follows,post-reading,post-reactions}`、文章页与作者主页的页面测试、`app/me`、`app/following` | 27 个文件、729 passed |
| `pytest tests/unit`（整个） | 1303 passed |
| `tsc --noEmit`；改过文件的 eslint 与 prettier | 通过 |

端到端，两次调用（起跑前按规定查过负载、端口与容器）：

- 第一次，`follows`、`post-quality`、`article-sidebar`、`authors`、`post-reading`，`SCREENSHOTS=1`：188 passed、9 failed。
  - `article-sidebar` 3 条、`post-reading` 1 条：卡片里多了按钮，Tab 次序与按钮个数的期望照规格改（笔名之后是「关注」）。
  - `follows` 4 条（「打开这两页不透露关注了谁」）：传图得 403。PR 55 以后，名单里的写作者只有开放写作开着时才能写（add-open-writing design D22）；这一组改为先开、跑完关。
  - `follows` 1 条（375px 没登录）：用例自己的错，手机上页眉的链接收着，取它要带 `includeHidden`。
- 第二次，`follows`、`article-sidebar`、`post-reading`：160 passed，退出 0。

截图：`.superpowers/shots/owner/`（卡片「关注」「已关注」「这是你」，以及首页页签、/following 两种、/me、作者主页前后、没登录点一下；中英文，390 与 1280，浅色）。

### GitHub make-check 的一处失败

`c812688d` 上网页 4498 passed、1 failed（1 次，派工会话从 CI 看到）：`src/message-tables.test.ts`，`followText.ts` 在 eslint 名单里却没登记进 `TABLES`。原因：PR 52 新加的这项检查合进来时没有在本机跑。现已登记三张表，key 前面带表名。`make check` 停在这一步，后面的 build 与 deploy-check 当时没跑到。

## 「只认本人」补测试（独立复查第 2 轮，2027-01-02，代码在 `6adc035f`，产品代码没改）

复查发现：`list_followed`、`is_following`、`remove_follow` 去掉 `user_id` 条件没有测试失败（测试里的另一位读者什么都没关注）。补 `test_follows.py::test_关注只有本人知道__另一位读者的读取与取消和删除都碰不到`：两位读者各有关注，比对名单、总数、状态、「喜欢」、导出、取消和删除自己的数据。

逐处改坏、各跑一次、再还原；每次还原后 `git diff --exit-code -- apps/api/app` 退出 0。

| 改坏处（去掉账号或范围条件） | 跑的测试 | 结果与失败的断言 |
|---|---|---|
| `list_followed` | 新用例 | 失败：乙的名单 `['curry', 'curry', 'linyi'] == ['curry']` |
| `is_following` | 新用例 | 失败：乙读林一的状态 `following: True`，应为 `False` |
| `remove_follow` | 新用例 | 失败：乙取消站长后，甲对站长的那一行没了 |
| `count_followed` | 新用例 | 失败：乙的 `total` `3 == 1` |
| `list_all` | 新用例 | 失败：乙的导出多出甲的两条 |
| `content/repositories.py` 的 `followed_by` `EXISTS` | 新用例 | 失败：乙的「喜欢」`['linyis', 'owners'] == ['owners']` |
| `_erase` 的删除语句不带范围 | 新用例 | 失败：乙删除自己的数据后，甲的关注全没了 |
| `erase_follows` 传的范围改成所有账号 | 新用例 | 失败：同上 |
| `erase_followers` 的作者范围改成所有作者 | `test_author_and_reader.py` | 2 失败、36 通过：「三方同时」与「按账号与作者的顺序锁住[退出写作]」里该留下的关注没了 |
| `erase_followers` 的账号范围改成所有账号 | `test_author_and_reader.py` | 1 失败、37 通过：「三方同时」里丙被关注的那一行没了 |

还原后：`pytest tests/integration/test_follows.py` 36 passed；`ruff check`、`ruff format --check`、`mypy` 干净。

## 评审修复（2027-01-02，代码是 `3a4adbb8`、`05a6dacc`）

- 后端（`3a4adbb8`，只改测试）：顺序用例加了 `removed`、`departed` 两种编号的注销通知，它们自己的关注按 `(user_id, author_id)` 锁住并删掉。「退出与关注同时到」不再需要单独停住注销通知的第二张表（两个清理换过先后），两处过时的注释改准。
- 改坏再跑（`test_author_and_reader`、`test_author_leave` 的顺序与同时到用例，每种一次，均已还原）：标记编号跳过删关注，只有新增的 2 个用例失败；去掉排序，顺序用例 7 个失败；去掉 `FOR KEY SHARE`，「退出与关注同时到」6 个和「关注进行中账号注销」共 7 个失败。
- 网页（`05a6dacc`）：限流提示收起后不再渲染看不见的「关闭」键。先红：`FollowButton.test.tsx` 1 failed（收起后仍找得到「关闭」），改后通过。另补：卡片键盘次序按语言只认一种文字、没有署名的文章不留空位、320px 上英文的限流与「没有保存成功」提示在屏幕里、没被盖住（作者主页与文章卡片）。

| 命令 | 结果 |
|---|---|
| `pytest` 上一节列的 15 个集成文件 | 552 passed |
| `ruff format` 两个测试文件之后再跑 `test_author_and_reader`、`test_author_leave` | 161 passed |
| `pytest tests/unit` | 1303 passed |
| `ruff check`、`ruff format --check`、`mypy .` | 通过（281 个文件） |
| `vitest run --maxWorkers=2 src/features/author-follows src/features/post-reading src/styles src/message-tables.test.ts src/lint-rules.test.ts` | 17 个文件、473 passed |
| `tsc --noEmit`；改过文件的 eslint 与 prettier | 通过 |
| `make e2e E2E_ARGS="e2e/follows.spec.ts e2e/article-sidebar.spec.ts"` | 116 passed、4 skipped（只在 `SCREENSHOTS=1` 时跑的截图） |


## GitHub 端到端两条失败（2027-01-02，`cf71dded` 上 1076 passed、2 failed；修复是 `9928dab4`，只改测试）

原因：

- 「初始页面：带与不带登录 Cookie 的 HTML 相同」：两份回应内容相同，Next 给两个数据行编号的先后相反（`22`、`23` 一次是文章与 IconMark，另一次反过来），引用跟着变。原来的比较只排序，不处理编号。
- 「按钮的脚本没下来」：脚本全被拦时作者卡片的「关注」也下载不到，也写「暂时读不出来」和「重试」，整页的定位撞到多处。

改法：比较放进 `apps/web/e2e/flight.ts`，数据行按从第 0 行起被引用的先后重新编号，引用一起换；没被引用的行按内容排在后面，一行不丢。文字里以 `$` 开头的内容在回应里写成 `$$`，不当引用。互动栏那条的定位限定在「互动」一组，断言没有减少。`follows.spec.ts` 加一条：卡片自己的提示与「重试」。其余在文章页和作者主页上的整页定位查过，点不到第二份提示，没有改。

| 命令 | 结果 |
|---|---|
| `vitest run src/e2e-flight.test.ts`（比较函数仍是旧实现时） | 4 failed、3 passed |
| 同上（新实现） | 7 passed：两行编号互换相同；改一个字、加一行、引用指到别的行都不同 |
| `make e2e E2E_ARGS="e2e/follows.spec.ts e2e/post-reactions.spec.ts"` | 112 passed、1 failed、4 skipped。失败的是新加的卡片用例：脚本没下来时提示占着按钮的位置，用例却要按钮 `aria-disabled`；改为断言没有按钮。`post-reactions` 全过 |
| `make e2e E2E_ARGS="e2e/follows.spec.ts"` | 58 passed、4 skipped |
| `... --repeat-each=20 --grep=初始页面：带与不带登录` | 20 passed |
| 临时让文章页在请求带 Cookie 时多写一个字，跑这一条 | 1 failed（`/posts/lin-1/`，标记与数据行都不同）；已还原 |
| `tsc --noEmit`；改过文件的 eslint 与 prettier | 通过 |

## 独立复查第 3 轮（2027-01-02）

### 「回应丢了以后又点取消」（`357eed6c`，产品代码没改）

场景：关注已经存下，回应在路上丢了（断网或 500），其间读者又点了取消。用例看到第二次请求发出、正文 `following: false`，页面与存下的一致。`MyFollows` 的取消在断网后再点会再发一次，也加了用例。

| 改坏处（均已还原） | 结果 |
|---|---|
| 去掉 `followStore.ts` 里的 `unsure = true` | `FollowButton.test.tsx` 2 failed、49 passed：请求只发了 1 次 |
| `MyFollows` 上次失败过的那一位不再发请求 | `MyFollows.test.tsx` 2 failed、17 passed，含新用例 |

还原后 `vitest run src/features/author-follows src/e2e-flight.test.ts`：98 passed。

### 去掉多余的索引（`d261e8da`）

主键 `(user_id, author_id)` 以 `user_id` 开头。迁移 0022 与模型里去掉 `user_id` 的索引（design D2）；表还没上线，直接改 0022。

- 先红：只改期望后 `pytest tests/integration/test_migrations.py -k author_follows`：1 failed（多出 `ix_author_follows_user_id`）。
- 改后 `pytest` 的 `test_migrations`（含 `command.check`）、`test_database_error_logs`、`test_follows`、`test_author_leave`：203 passed；`ruff check`、`ruff format --check`、`mypy .` 通过。

重量（数据量照 Task 1：200 位作者含站长、5000 篇已发布、10 万条关注、每篇有阅读数和 4 个赞，`ANALYZE` 之后；这次直接调现有的 `list_published` 与 `count_published` 的 `followed_by`）。单位毫秒，读者关注全部 200 人，总数 5000；关注一半的读者总数 2500，没有关注的 0：

| 次 | 第 1 页 | 总数 |
|---|---|---|
| 1 | 7.9 | 4.5 |
| 2 | 2.7 | 3.2 |
| 3 | 2.5 | 3.3 |
| 4 | 2.9 | 3.2 |
| 5 | 2.6 | 3.1 |

都低于 100 毫秒；负载（`uptime` 1 分钟）量之前 6.57，之后 6.20。`EXPLAIN`：第 1 页、总数、关注人数、关注名单四条语句按 `user_id` 查都是 `Bitmap Index Scan on pk_author_follows`。临时测试量完已删。

## 合入 PR 66（4912854a，update-author-data-for-review）

冲突两处，两边都保留：`author_data/service.py`（`has_been_published` 与只有公开过的才占住旧地址；锁资料、锁并删关注仍在其后、紧挨 `delete_profile`）、`test_author_leave.py`（两边新增的测试都在）。

### 换锁先后的三点核对

1. `remove_author` 里 `lock_profile` → `follows.erase_followers` → `delete_profile` 连在一起，中间只有注释，没有别的语句；`retire_handle` 那一段在它们之前。
2. `main.py` 的两个清理仍是先作者（`account_cleanup`）、后读者（`erase_deleted_account`）；`test_account_events` 里写先后的那条通过。
3. `…注销_退出_删除自己的数据三方同时`：1 passed（单独跑）。

### author_follows 进两类测试

- 逐表扫描：站长、另一位作者、要离开的人两两互相关注；`_SEEDED`、`_READER_DATA`、`_SITE_OWNER_HAS`、`_OTHER_WRITER_HAS` 登记。别人关注离开者的行算进离开者的行（`_leavers_keys`），并另行断言离开后一条不剩；离开者关注别人的行在退出后逐字段不变，注销后没有。
- 中途失败后重发：必须轮到失败的语句里加 `DELETE FROM author_follows`。通知共 26 条语句（临时打印，用完还原），`range(1, 60)` 够用，没改。
- 「注销后扫描全部时间」：通知前刚写下两个方向各一条关注。
- `test_关注只有本人知道__别人看不到`：加上站长后台两个接口按关注者自己的账号编号查，关注前后回应不变。

改坏再跑（`test_author_gone`、`test_author_leave`、`test_author_and_reader`、`test_follows`、`test_reader_data`、`test_migrations`，均已还原）：

| 改坏 | 结果 | 抓到它的用例 |
|---|---|---|
| 去掉 `_erase` 里删关注的语句 | 18 failed、267 passed | 逐表扫描（注销）、中途失败后重发、注销后扫描全部时间、顺序用例与三方同时、`test_follows` 2 个、`test_reader_data` 7 个 |
| 去掉外键级联（迁移 0022 与模型） | 1 failed、284 passed | 只有 `test_migrations__author_follows_升级降级再升级`（比对外键定义） |
| 站长后台的点赞收藏个数里把关注也算进去（只跑 `…别人看不到`） | 1 failed | 关注者账号的回应变了 |

- 逐表扫描的删除退出、保留退出抓不到「去掉删关注的语句」：别人关注离开者的行由级联删掉，离开者自己的行本来就该留。
- 去掉级联，行为用例抓不到：代码在删资料前已经显式删掉关注行。级联只是兜底，靠迁移测试钉住。

### 通过

| 命令 | 结果 |
|---|---|
| `pytest` 的 `test_author_gone`、`test_author_leave`、`test_author_and_reader`、`test_account_events`、`test_follows`、`test_reader_data`、`test_author_export`、`test_review_author_left`、`test_review_account_deleted`、`test_writing_races`、`test_start_writing`、`test_media_upload`、`test_reader_erasure`、`test_credential_privacy`、`test_review_privacy`、`test_migrations`、`test_database_error_logs` | 682 passed |
| 之后改了 `test_follows`，重跑它与 `test_author_and_reader` | 76 passed |
| `pytest tests/unit` | 1303 passed |
| `ruff check`、`ruff format --check`、`mypy .` | 通过（282 个文件） |
| `vitest run` 的 `features/author-data`、`post-authoring`、`post-reactions`、`author-follows`、`reader-data` 与 `src/app` | 2529 passed 与 580 passed（两次） |
| `tsc --noEmit`；改到的目录 `eslint`、`prettier --check` | 通过 |
| `make api-client` | 生成结果没有变化 |

合并后的端到端与首屏脚本这一步没有跑。

随机并发在合并后的代码上重跑（临时脚本，跑完已删；6 个作者每一对 85% 互相关注，约四分之一没有公开过的文章，每轮重建数据、并发 12 个随机的注销、退出、删除自己的数据、关注或取消），种子 20270102，60 秒：264 轮，死锁 0，没有 500（其余为 200、204、401、404、409、429）。和上次一样只是旁证。

### 存什么、谁看得到、各存多久（author_follows）

PR 66 归档的清单没有这张表，以这里为准。栏目照它的写法。

| 列 | 存什么，谁看得到 | 删除（退出写作） | 保留（退出写作） | 注销 |
|---|---|---|---|---|
| `user_id` | 关注者的账号编号；在网站上只有本人看得到 | 别人关注他的行整行删；他关注别人的行不变 | 同左 | 两个方向都整行删 |
| `author_id` | 被关注者作者资料的内部编号；本人看到的是笔名与主页地址 | 同上 | 同上 | 同上 |
| `created_at` | 关注时间，精确；只有本人看得到（/me 名单与导出） | 同上；留下的行时间不变 | 同左 | 同上 |
| `updated_at` | 同建立时间，内部用，不给出 | 同上 | 同左 | 同上 |

- 存多久：到取消关注、读者删除自己的数据、注销，或被关注者的作者资料被删为止。停写和改笔名不删。
- 读者删除自己的数据：他关注别人的行整行删；别人关注他的行不动。
- 站长后台按账号编号查的两个接口查不到关注：回应在关注前后不变（`test_关注只有本人知道__别人看不到`，被关注者与关注者两个账号编号都查）。站长维护服务器，技术上能接触到数据库。
- 公开的地方没有任何关注人数。
- 进程内存：按账号编号计次的计数器由 8 个变成 10 个（加关注的每分钟、每 24 小时两个）。注销时 10 个都丢掉（`…按账号计次的计数器都已登记且注销即忘`）；退出写作和读者删除数据不丢关注的两个，窗口过完为止。重启即清空。
- 日志：本 change 后端没有新增日志。关注接口的路径里没有作者，访问日志仍记 IP、时间和路径，负载均衡日志的推断见 design 的 Risks。/following 读不到时沿用站点的 `read-failed` 警告。
- 备份：和别的表一样，删掉的关注在备份到期前仍能还原。
- 能对回账号的时间：退出写作后，本人关注别人的行仍带账号编号和精确时间，和点赞、收藏同一类（design D37）。

## 基线与运维说明、合并后的首屏与端到端（2027-01-02）

### 基线与运维说明（`549c8019`）

`docs/baseline/prod.md`（§3、§9）与 `deploy/README.md`（「关注开关」、版本核对表的一行；12 张表在 `1c012850` 已改）。只离线跑了 `deploy/tests/run.sh` 里读文件的 4 个用例（README 引用、验收清单、可执行位、README 与脚本一致）：4 通过。其余用例与别的 deploy 脚本没有运行，`make check`、`make deploy-check` 没跑。

### 首屏脚本字节数（合入 4912854a 之后）

`make e2e E2E_ARGS="e2e/post-quality.spec.ts"`，提交 `549c8019`，工作区干净：7 passed，「脚本体积」**153574** 字节（9 个文件），上限 153600，离上限 26。

| 字节 | 代码 | 量了几次 |
|---|---|---|
| 153574 | `549c8019`（合入 4912854a 之后） | 1 |

更早的几个数和各自的提交、次数见上面「首屏脚本字节数」一节。

### 合并后的端到端

`make e2e E2E_ARGS="e2e/follows.spec.ts e2e/author-data.spec.ts"`，一次，代码是 `549c8019`（未提交的只有本文件）：69 passed、4 skipped（只在 `SCREENSHOTS=1` 时跑的截图），退出 0。测试与产品代码都没有改。

## 终审修正与退出写作页的一句话（2027-01-02）

### 终审（4912854a..74327dc2）要求的修正

| 项 | 处理 |
|---|---|
| 归档后 taxonomy「分类导航」与「喜欢」页签相反 | 加 MODIFIED delta（`887fe46f`）；post-reading「作者卡片」的键盘次序同样矛盾，一并加；reader-data「只公开昵称」补上关注与取消关注（现有用例 `test_只读不建读者资料__第一次关注建一行且取消更新昵称` 已证明行为）。design D38 |
| deploy/README 与 design「单独上线」写开关关着时 `/me` 不变 | 改为照实写读关注名单慢或失败时看到什么（`0f7ffaf8` 与 `887fe46f`） |
| `test_author_and_reader.py` 的过时注释 | `55112d0a` |
| design D4 的表被空行断开 | `887fe46f` |

### 退出写作页（tasks 2.4，design D39、D40）

先红（改产品代码前）：

- `vitest run src/app/write/data src/features/author-data`：10 failed、111 passed（开着时仍是原句；页面没有把开没开传给面板）。
- `make e2e E2E_ARGS="e2e/author-data.spec.ts"`（`74327dc2` 上，未提交的是规格文档与这份端到端）：3 failed、8 passed，失败的是三种情况的「中英文与两种宽度」，句子仍是原文。

后端的数据结果原来没有用例盖住「停写者删除全部内容」和「本人自己的关注还在、导出里看得到」，补了 `test_退出页写清楚后果__本人的关注留着别人的删掉`（还能再写、写作关着、被停写，各配两种选择）。产品代码没改，所以一写就通过；把退出时删关注的语句临时改成删全部关注，6 条都失败，已还原。

后通过（代码是 `79342e01` 加本次网页改动）：

| 命令 | 结果 |
|---|---|
| `vitest run --maxWorkers=2` 的 `src/app/write/data`、`features/author-data`、`features/post-authoring`、`src/lib` | 53 个文件、2666 passed |
| `pytest` 的 `test_author_leave`、`test_author_and_reader`、`test_author_gone`、`test_follows`、`test_reader_data` | 271 passed |
| `tsc --noEmit`；改过文件的 eslint、prettier；`ruff check`、`ruff format --check`、`mypy .` | 通过（282 个文件） |
| `make e2e E2E_ARGS="e2e/author-data.spec.ts e2e/follows.spec.ts"` | 69 passed、4 skipped（只在 `SCREENSHOTS=1` 时跑的截图），退出 0。退出页中英文在 320、390、1280px 都逐字核对且无横向滚动 |
| `openspec validate add-author-follows --strict` | valid |

读不到开没开时写原句只由 Vitest 证明（端到端的栈读得到）。

### 首屏脚本字节数（本轮全部提交之后）

`make e2e E2E_ARGS="e2e/post-quality.spec.ts"`，一次，提交 `9f1a93cd`，工作区干净：7 passed，「脚本体积」**153574** 字节（9 个文件），与改动前相同；上限 153600。

## OpenSpec Verify

2027-01-02 18:32，提交 `6d7ea63b`，独立复查，没有参与写代码。只看本 change 自己的提交（`5d692d86` 以后）。分四次看：`c812688d`、`cf71dded`、`1c012850` 与 `549c8019`、`6d7ea63b`。后端产品代码在 `549c8019` 以后没有变，并发与逐表比对的结果都是在它上面跑的。

| 维度 | 结果 |
|---|---|
| 完整性 | 任务 11/11；新增 9 条、修改 12 条需求都有实现 |
| 正确性 | 场景都有测试；下面列的都实际试过 |
| 一致性 | D1–D40 与代码一致 |

**CRITICAL 0，WARNING 0，SUGGESTION 1。代码可以合并；打开开关要另外满足 design 的「上线门禁」。**

**SUGGESTION（不拦合并，打开开关以前要修）**
- 键盘焦点有两处会落到页面上：按钮变成「这是你」的一刻；限流的提示到时间自己消失、焦点正在「关闭」上的一刻。Chromium 与 WebKit 都试出来了。再按 Tab 会从原来的位置往下走，所以主要影响用读屏的人。开关关着时碰不到。已记进 tasks.md 的 Workflow follow-up 与 deploy/README.md。

**复查中提出、已经改好的**

| 级别 | 问题 | 改在 |
|---|---|---|
| WARNING | 注销通知的全站排队锁：一条卡住，到第 13 条别人的通知时 15 个连接用完，首页 30 秒后报 500；也没有挡住三方死锁 | `1c69646e` |
| WARNING | 新文字没有登记进中英文检查，make-check 失败 | `8158b322` |
| WARNING | 「只认本人」有三处改坏后没有测试失败 | `7423f6bc` |
| WARNING | 运维说明里存账号编号的表漏了 `author_follows` | `1c012850` |
| WARNING | 「回应丢了以后又点取消」没有测试 | `357eed6c` |
| WARNING | 两条端到端测试不稳定或认错地方 | `9928dab4` |
| WARNING | 归档后 author-data「站长逐字段不变」与关注记录被删相反 | 复查者在归档时补，协调者准许 |
| SUGGESTION | 网址与日志的说法不准；多余的索引；post-authoring、post-listing 各缺一句 | `033b75ce`、`d261e8da`，后两句复查者补 |

**实际试过的**（后端用真实 PostgreSQL；浏览器用 Chromium 与 WebKit，后面接复查者写的假接口）

| 内容 | 结果 |
|---|---|
| 关注、取消、「喜欢」翻页、/me、导出、删除、登录回来，记下每个网址；滚到底、鼠标移过、Tab 走过每个链接再等 5 秒 | 没有作者，没有来源标记；关注和取消的网址一样；不预取作者主页、文章、图片 |
| 72 个可读的地址，由被关注的作者、站长、另一位作者、没登录的人、另一位读者在关注前后各问一遍，再加总后台 | 一个字没变，没有人数 |
| 换账号、退出以后，后退与重新载入 /following 和 /me | 看不到上一位的内容 |
| 「喜欢」：草稿、等待审核、被退回、没通过的改动、下线、删除的；停写、改笔名、全下线再发布、匿名保留、注销 | 每一项与公开列表逐字相同；与 design 的表一致 |
| 关注等 10 种动作与 6 种离开同时到，两种先后，600 次 | 没有 500；离开后没有不该留的关注 |
| 6 人互相关注，随机注销、退出、删除数据，500 轮、3000 次请求；甲注销、乙退出、丙删数据三方同时 | 全部 204。换锁以前 150 轮里有 1 次 500 |
| 占住一个账号，再来 15 条别人的注销 | 都立刻完成，首页 0.01 秒 |
| 11 种离开方式，逐表逐列前后比对，三人互相关注共 6 条 | 退出后剩 4 条，注销后剩 2 条；别人之间的与离开者自己留下的逐字段没变 |
| 离开与通过、退回、停写、传图、存稿等 16 种动作同时到，每次先放好三条关注 | 没有死锁，没有 500，最慢 0.42 秒 |
| 5000 篇、200 位作者、约 10 万条关注，从接口量第 1 页连总数 | 第一次 61 毫秒，之后 16 毫秒，有一次 41 |
| 旧版代码（`5d692d86`）在已有新表的库上跑相关的 7 份测试 | 360 passed |
| 关着时 15 种页面，登录与否、中英文、390 与 1280px，与 `5d692d86` 比 | 文字与像素一样（/write 偶尔差一次，旧版自己也有）；/me 多问一次接口；/following 的 404 多一个响应头 |
| 28 种状态，中英文，320、390、1280px，深色，200% 字号 | 没有漏翻、横向滚动和截断；axe 0 项 |
| 退出写作页：开着、关着、读不到，乘还能写、写作关着、被停写，中英文 | 开着时多那一句；其余与原文逐字相同 |
| 首屏脚本（`post-quality.spec.ts`，`549c8019`） | 153574 字节，上限 153600 |

**改坏试验**（都已还原）：后端 33 处、网页 37 处，另把两页的链接改成预取一次（4 条端到端全部失败）。第一遍有 4 处没有测试失败（上表的「只认本人」三处与「回应丢了」），补测试后都抓得到。

**次数**：每分钟 30、每 24 小时 200，关注与取消都算，失败的（404、409、400）也算。

**归档门禁**：「已包含最新的默认分支」没有满足。归档时 main 是 `57fb97be`，没有合它；协调者 2027-01-02 定：归档后接 PR 71 的 `2fc224da`（含 PR 70），先不推。

**没有验证**：真的手机与真的读屏软件；登录服务多久重发通知、数据库备份实际留几天、负载均衡的日志（都配在别的仓库）；隐私政策的原文。

### GitHub 的结果

| 提交 | 结果 |
|---|---|
| `c812688d` | make-check 1 条失败（文字没登记）；端到端 1056 passed、4 failed（测试传图要先打开开放写作） |
| `cf71dded` | make-check 通过；端到端 1076 passed、2 failed（见 `9928dab4`） |
| `549c8019` | 四项都通过；端到端 1085 passed、14 skipped |
| `6d7ea63b` | 四项都通过：后端 3904 passed，网页 4563 passed，端到端 1085 passed，首屏脚本 153574 |

## Baseline Compliance

2027-01-02 18:32，提交 `6d7ea63b`。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch §2、§5 | 连真实 PostgreSQL；隔离、注销、并发都有测试 | 符合 |
| arch §3 个人数据、分层、接口 | 每个读写都带 `user_id`，改坏就失败；主键提供索引；登记进导出、删除、注销；客户端已重新生成 | 符合 |
| arch §3 迁移 | 0022 只加一张表，旧代码照常 | 符合 |
| arch §4 日志 | 日志里没有作者、笔名与账号编号 | 符合 |
| arch §6 性能 | 首屏脚本、「喜欢」的速度见上 | 符合 |
| arch §7 | 只在 `/me/` 读凭证，查来源，不要两步验证 | 符合 |
| docs/baseline/design.md §5–§8 | 每屏一个主要按钮；未登录、空、失败都有文字；44px；提示不推动内容 | 符合；焦点两处见 SUGGESTION |
| prod BR-7、BR-8、BR-9 | 只有本人看得到；能导出、能删除、注销清掉 | 符合 |
| prod BR-11、BR-13、AC-7 | 有次数上限；中英文各走一遍，含 320px | 符合 |
| prod §9 | 原来写不做关注，本 change 改基线，依据主人的话（design） | 已批准的偏离 |
| sdd-standard 一个 change 最多 3 个能力 | 8 个，理由见 D38 | 已批准的偏离 |

## Human Acceptance

未做。

要先打开开关才看得到。可以在手机上这样试：
1. 没登录，打开一篇文章，滑到作者卡片，点「关注」。应该请你登录；登录回来还在这篇，仍是「关注」。
2. 再点「关注」，变成「已关注」。回首页点「喜欢」，只有这位作者的文章，没有小图。
3. 点「管理」到「我的」，取消关注，再回「喜欢」，文章没有了。
4. 看自己写的文章，按钮的位置写着「这是你」，看看这样好不好。
5. 切到 English 再走一遍。
6. 打开「导出或退出写作」，看退出说明里关于关注的那一句。
