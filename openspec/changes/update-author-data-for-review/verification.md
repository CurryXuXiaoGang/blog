# Verification: update-author-data-for-review

## Implementation Evidence

时间：2027-01-02。最后一个代码提交就是包含本文件的提交 `feat(api): export when a writer started and was stopped`，下文写作「本提交」。

下面「收尾检查」的数字是写本文件的 Agent 在本提交的代码上跑出来的。「先失败、反证」里 Task 1–7、9 的数字取自各 Task 当时存下的日志或报告，没有在本提交上重跑。

整套检查（`make check`、`make e2e`）由 GitHub 在草稿 PR 上跑，写本文件时还没有结果，所以 tasks.md 的 4.2 没有勾。

### 提交

| 提交 | 内容 | tasks.md |
|---|---|---|
| `f3a4de74` | 离开时写下的时间只到天 | 1.1 |
| `c74ddd7a` | 没公开过的主页地址直接删 | 1.2 |
| `70c1534d`、`8062b191` | 逐表扫描、中途失败、同时到达 | 1.3、1.4 |
| `5f174525`、`3cdf6fc0`、`e369ace8`、`c46e16b3` | 规划改准（D8、D11、D12、D13 等） | — |
| `91a18a78` | 导出审核状态与没通过的资料 | 3.1 |
| `07b8e1a7` | 同一份导出只算一次；下载说明的前半句 | 3.3 |
| `c6122889`、`113f2db1` | 停写记录、守则版本进总测试；停写、开始写作的同时到达 | 2.1 |
| `b04076c8` | 不再公开的内容原有的时间也只到天 | 1.5 |
| `3ca15742`、`8d9e484e` | 我的数据接口两个字段；退出页说明；缺字段时不下结论 | 2.2、2.3 |
| 本提交 | 导出开始时间、守则版本、停写时间；下载说明全文；两处测试收紧；本文件 | 3.2、4.1 |

合并进来的：PR 47（`5cd9e22b`）、PR 55 连同 PR 62（`f46b5851`）、main（`1c30eb4b`）。

### 收尾检查（本提交的代码）

后端命令在 `apps/api` 里跑，pytest 都带 `-v -o faulthandler_timeout=150 -o faulthandler_exit_on_timeout=true`。

| 命令 | 结果 |
|---|---|
| `uv run pytest tests/unit` 加 20 个集成文件（见下） | 1 failed，2366 passed，1188 秒。失败的一条是测试没跟上 Task 2，见下；改好以后没有再整组跑 |
| `uv run pytest tests/integration/test_start_writing.py`（改好以后） | 76 passed |
| 另外 5 个也用到退出或同一份种子数据的文件：test_leave_while_busy、test_site_admin_posts、test_start_writing_names、test_credential_privacy、test_request_bodies | 107 passed |
| `uv run ruff check .` | All checks passed |
| `uv run ruff format --check .` | 271 files already formatted |
| `uv run mypy .` | 271 个文件无问题 |
| `pnpm --dir apps/web exec vitest run --maxWorkers=2 src/features/author-data src/features/post-authoring src/features/blog-admin src/app/write` | 51 个文件，3011 passed |
| `tsc --noEmit`、`eslint .`、`prettier --check .` | 都通过 |
| `make api-contract` | Contract check PASSED（本提交没有改接口） |
| `openspec validate update-author-data-for-review --strict` | valid |

20 个集成文件：test_author_and_reader、test_admin_access、test_admin_ownership、test_open_writing_access、test_migrations、test_account_places、test_author_leave、test_author_gone、test_account_events、test_media_upload、test_author_export、test_author_profiles、test_profile_proposals、test_profile_reviews、test_review_account_deleted、test_review_author_left、test_review_decide、test_start_writing、test_writing_races、test_writing_stops。

失败的一条：`test_开始写作__主页地址与退出同时发生时不重新分出去`，预期 400 `handle_retired`，得到 201。单独跑也失败，不是时序问题。它守的是：作者退出还没提交时，别人不能抢到他的主页地址。种子里的作者没有公开过文章，Task 2（`c74ddd7a`）以后这种地址本来就直接放开，所以 201 符合规格，是 Task 2 漏改了这条测试。照 plan.md Task 2 的做法补了一篇公开过的文章，断言没改。

浏览器测试：`make e2e E2E_ARGS="e2e/author-data.spec.ts …"` 在 `3ca15742` 提交之前的工作区上跑过，11 passed，其中 8 条是仓库里的用例，3 条是没有提交的临时截图脚本。`8d9e484e` 与本提交之后没有在本机重跑，以 GitHub 为准。

### 先失败、反证

| 内容 | 结果 |
|---|---|
| Task 1：改代码之前 | 5 failed，4 passed（4 条守的是现有行为） |
| Task 2：改代码之前；把「公开过没有」挪到改归属之后 | 3 failed，6 passed；6 failed，3 passed |
| Task 3：去掉删除审核记录的语句 | 6 failed，8 passed |
| 总测试：少种站长或另一位作者的一行 | 各 3 failed |
| Task 5：注销时不删停写记录 | 3 failed，34 passed |
| Task 7：往 `profile.json` 写请求时间 | 1 failed，状态码 `[200, 429, 429]` |
| Task 9：改代码之前；图片的删除时间不截 | 7 failed，1 passed；2 failed，1 passed |
| Task 6：改代码之前 | 后端 8 failed；页面 10 failed；缺字段时 2 failed |
| Task 8：改代码之前 | 后端 4 failed，9 passed（都是缺三个键）；页面 2 failed（中英文说明） |
| Task 8：文章地址的时间不截 | 「刚改过就保留退出」1 failed，说明收紧后的断言能抓到 |

反证改的代码都已恢复。

### Scenario → 测试

测试名省略开头的 `test_`。没有写文件名的，在 `apps/api/tests/integration/test_author_leave.py`；「gone」「export」「events」「races」指同目录的 `test_author_gone.py`、`test_author_export.py`、`test_account_events.py`、`test_writing_races.py`；「页面」指 `apps/web/src/features/author-data/DataPanel.test.tsx`；「e2e」指 `apps/web/e2e/author-data.spec.ts`。每一条都对照代码看过确实存在。

| Scenario | 测试 | 覆盖 |
|---|---|---|
| **离开时写下的时间对不回账号** | | |
| 注销后扫描全部时间 | `离开时写下的时间对不回账号__注销后扫描全部时间` | 全部 |
| 两种退出方式 | `…__两种退出方式` | 全部 |
| 到期清理不提前 | `…__到期清理不提前`；全站上限：test_media_upload 的 `…__全站只对离开留下的图多算一天` | 部分：测试直接放一行已离开的图，没有从 23:00 的注销走起；写下的是当天零点由上一条证明 |
| 平时删除不变 | test_media_upload 的 `…__平时删除不变` | 全部 |
| **不再公开的内容时间只留到天** | | |
| 刚存过稿就注销 | `不再公开的内容时间只留到天__刚存过稿就注销` | 全部；先断言每一类内容都有不到一分钟的时间 |
| 刚改过就保留退出 | `…__刚改过就保留退出` | 全部；另有一篇刚下线的文章，它的地址时间截到天 |
| 更早自己删的图 | `…__更早自己删的图` | 全部；注销由测试当时发出，不是固定在第二天 |
| **离开后审核记录一条不剩** | | |
| 逐表扫描 | gone `离开后审核记录一条不剩__逐表扫描`（删除、保留、注销） | 全部；表名从数据库目录读 |
| 被停写的人 | gone `…__被停写的人`；同上 | 全部 |
| 站长逐字段不变 | gone `…__逐表扫描` | 全部；先断言站长和另一位作者在每张该有的表里都有行 |
| 中途失败后重发 | gone `…__中途失败后重发` | 部分：每一条 SQL 语句各失败一次，提交这一步本身没有模拟失败 |
| **离开与站长处理同时到达** | | |
| 离开与通过文章 | gone `离开与站长处理同时到达__离开与通过文章` | 全部；三种离开 × 两种先后 |
| 离开与通过资料 | gone `…__离开与通过资料` | 全部；同上 |
| 离开与停写 | races `开始_退出_注销与停写互斥__停写与退出同时到达`、`…__停写与注销通知同时到达` | 退出只测了删除全部；保留退出与停写同时到达没有单独测 |
| 退出与注销 | gone `…__保留退出与注销` | 全部 |
| 离开与开始写作 | gone `…__离开与开始写作`、`…_没公开过的地址`、`…_被停写` | 全部 |
| 停写与通过 | gone `…__停写与通过` | 部分：文章和资料分开测，没有同一个人两样都在等的情况 |
| **退出页写清楚后果** | | |
| 开放写作开着、关着 | 页面 `退出页写清楚后果__开放写作开着`、`…关着`；接口：export `退出页写清楚后果__我的数据给出停写时间与写作是否开放` | 全部；中英文逐字比对 |
| 被停写 | 页面 `…__被停写且开着`、`…被停写且关着`；e2e `退出页写清楚后果__被停写的人看到会留下什么，仍能退出` | 全部 |
| 主页地址 | 页面 `退出页写清楚后果__主页地址` | 全部；中英文逐字比对 |
| **导出自己的内容** | | |
| 导出内容 | export `导出自己的内容__导出内容`、`…_只含调用者的行`、`…_站长只有归属为空的` | 全部 |
| 超过次数与未登录 | export `…__超过次数与未登录`；页面 `…__超过次数（还要 %i 秒）写明多久后` | 全部 |
| 图片存储故障 | export `…__图片存储故障`、`…_中途缺失时中断`、`…_只问大小`、`…__图片大小不符时中断`；页面 `…__图片存储故障可重试`；e2e `…__中途失败时得到的文件打不开` | 全部 |
| 导出审核中的内容 | export `…__导出审核中的内容`、`…_资料被退回`、`…_被停写且没有两步验证标记` | 全部；审核记录由测试直接写进数据库，停写走停写函数 |
| 同一个文件被请求五次 | export `…__同一个文件被请求五次` | 部分：前两次收到两段就断开，没有断言那时文件还没发完；没有停写时间的样例 |
| 站长的导出不变 | export `…__站长的导出不变`（整包 sha256 在改代码前固定）、`同一份导出只算一次__账号之间不共用` | 全部 |
| **退出写作** | | |
| 确认与取消 | 页面 `退出写作__确认与取消：…`；`退出写作__确认与取消_没有确认就拒绝` | 全部 |
| 失败与站长 | `退出写作__失败与站长_数据库出错时什么都不变`、`…_站长不能退出`；页面 `退出写作__失败：内容不变，可重试` | 全部 |
| 本机备份保留 | 页面 `退出写作__本机备份保留`；e2e `退出写作__保留已发布文章后署名改变，本机备份保留` | 全部 |
| 退出时仍有写请求 | `退出写作__退出时仍有写请求_写在前`、`…_退出在前`（每一种写请求） | 全部 |
| 本人的读者数据不动 | test_author_and_reader `退出写作__不动本人的读者数据_注销时才删` | 「/me 照常打开」用 /me 的收藏接口证明，没有打开页面 |
| 被停写的人退出 | gone `…__被停写的人`；e2e `…被停写的人看到会留下什么，仍能退出` | 全部 |
| 有内容在等待审核 | test_review_author_left `作者退出写作时删除审核记录__退出后通过`、`…__修改在等待审核时退出`；`退出与注销时删除没通过的资料__等待时退出` | 文章和资料分开测，不是同一个人同时有两样 |
| **保留并匿名** | | |
| 保留后 | `保留并匿名__保留后` | 全部 |
| 再次加入 | `保留并匿名__再次加入` | 测试直接把账号加回名单，没有走「开始写作」；走接口后名下为空由 gone `…__离开与开始写作` 证明 |
| 还没通过的修改 | test_review_author_left `…__修改在等待审核时退出`；`保留并匿名__保留后` | 全部，由两条合起来证明 |
| **退出后只保留主页地址** | | |
| 保留地址 | `退出后只保留主页地址__保留地址`、`…__公开过的地址`；events `…__公开过的账号注销` | 全部；公开中与已下线都测 |
| 地址判定为不可用 | `…__地址判定为不可用`；经接口：test_start_writing（`handle_retired`） | 全部 |
| 从没公开过的地址 | `…__从没公开过的地址`；events `…__没公开过的账号注销` | 部分：另一个账号占用这个地址是直接写数据库证明的；经「开始写作」接口只证明了本人能再用（gone `…_没公开过的地址`） |

### 存什么、公开什么、记什么日志、各存多久

对照的代码：各 `models.py`、迁移 0006–0021、`content/author_data/{repositories,service}.py`、`content/interactions/cleanup.py`、`core/readers/repositories.py`、`core/logging.py`、`deploy/cfn/base.yaml`。

「删除」「保留」指两种退出，「注销」指账号注销通知处理完以后。「清空的内容」指删除退出和注销时的全部内容，以及保留退出时的草稿、下线文章和没用到的图片。先选保留退出、后来再注销的，匿名文章照「保留」一栏不再变化。

#### 数据库：会整行消失的

| 表与列 | 存什么，谁看得到 | 删除 | 保留 | 注销 |
|---|---|---|---|---|
| `authors`：`user_id`、`guidelines_version`、`created_at`（开始写作的时间）、`updated_at` | 作者名单；本人能导出守则版本与开始时间，不公开 | 整行删 | 整行删 | 整行删 |
| `author_profiles`：`handle`、`name`、`bio` | 公开资料，有文章公开后读者可见 | 整行删 | 整行删 | 整行删 |
| `author_profiles`：`proposed_name`、`proposed_bio`、`proposed_at`、`proposal_reason` | 没通过的笔名简介、提交时间、退回原因；只有本人和站长看得到 | 同上 | 同上 | 同上 |
| `author_profiles`：`id`、`user_id`、`created_at`、`updated_at` | 内部用；站长审核资料时用到 `id` | 同上 | 同上 | 同上 |
| `post_reviews`：`post_id`、`user_id`、`submission_id`、`state`、`version`、`submitted_at`、`reason` | 审核状态；本人与站长看得到状态、时间、原因；账号编号谁都看不到 | 整行删 | 整行删 | 整行删 |
| `writing_stops`：`user_id`、`stopped_at` | 停写；本人看得到时间 | **留下两项**，到恢复写作或注销为止 | 同左 | 整行删 |
| `readers`、`post_likes`、`post_favorites`（本人作为读者的昵称、点赞、收藏，含账号编号和精确时间） | 读者数据；点赞只公开总数，收藏只有本人看得到 | 不变 | 不变 | 整行删 |
| `post_view_counts`：`post_id`、`views`、`created_at`、`updated_at` | 每篇的阅读总数，不知道是谁读的 | 删 | 公开的文章留下，含精确时间；其余删 | 删 |

别的读者给这位作者的文章点的赞和收藏是那些读者的数据，任何一种离开都不动。

#### 数据库：行会留下的

| 表与列 | 清空的内容还剩什么 | 保留退出时，公开文章与其图片 |
|---|---|---|
| `posts.id` | 不变（随机编号） | 不变 |
| `posts.title`、`summary` | 「已删除」 | 原文，公开 |
| `posts.body_markdown`、`tags`、`tag_keys` | 空 | 原文，公开 |
| `posts.language` | `zh` | 不变，公开 |
| `posts.status` | `unpublished` | `published` |
| `posts.published_at` | **第一次公开的精确时间**；没有的写截到天的建立时间 | 精确时间，公开 |
| `posts.created_at` | 截到天 | 精确时间，不公开 |
| `posts.updated_at` | 截到天 | 精确时间，公开 |
| `posts.user_id` | 删除标记 | 匿名标记 |
| `post_slugs.slug`、`post_id`、`is_current` | 不变：用过的地址不再分配 | 不变，公开 |
| `post_slugs.created_at`、`updated_at` | 截到天 | 精确时间，不公开 |
| `post_working_copies.slug`、`title`、`summary`、`body_markdown`、`tags`、`language`、`version` | 清空；语言 `zh`，版本 1 | 换成公开的那一版；版本数不变 |
| `post_working_copies.created_at`、`updated_at` | 截到天 | 截到天 |
| `post_working_copies.deleted_at` | 当天零点；早就自己删的，截到那一天 | 空 |
| `post_working_copies.id`、`user_id` | 编号不变；删除标记 | 编号不变；匿名标记 |
| `media.id`、`ext`、`width`、`height`、`size_bytes` | 不变 | 不变，公开 |
| `media.created_at`、`updated_at` | 截到天 | 精确时间，不公开 |
| `media.deleted_at` | 同工作稿 | 空 |
| `media.object_removed_at` | 原文件移走那天的零点 | 空 |
| `media.user_id` | 删除标记 | 匿名标记 |

这些行没有到期时间，一直留着。它们没有账号编号、笔名和简介。正文里自己写到的姓名，在保留的文章里会留着，退出页写明了。

#### 数据库：离开时新写的

| 表与列 | 什么时候写 | 存多久 |
|---|---|---|
| `retired_handles`：`handle`、`created_at`、`updated_at` | 有文章公开过的，三种离开都写；时间只到月（数据库时区的月初） | 一直 |
| `deleted_accounts`：`user_id`、`created_at`、`updated_at` | 只有注销写，时间精确 | 至少 1 天；进程启动时和之后每天清一次，所以一般不到 2 天 |

`site_view_days` 只有全站每天的总数，不含个人数据。

#### 数据库以外

| 在哪里 | 存什么 | 多久 |
|---|---|---|
| 图片桶 `media/` | 图片原文件，名字是图片编号；匿名文章用到的一直留着 | 清空的内容：离开后马上移到 `trash/`，失败的每小时再试；移不走又没有副本的，满 30 天、不过 31 天删 |
| 图片桶 `trash/` | 回收区副本 | 放进去 30 天后由桶删除；桶没有开版本保留 |
| 后端进程内存 | 8 个按账号编号计次的计数器，以及打开着的那一份导出 | 退出时丢掉导出、提交审核、改资料三个；开始写作（24 小时）、写请求与点赞（1 分钟、24 小时）、读者导出（1 小时）等窗口过完。注销时 8 个都丢掉。重启即清空 |
| 作者自己的浏览器 | 写作备份 | 不由本站删除，退出页不动它 |
| 数据库备份 | 离开以前的全部内容 | 架构基线要求至少 7 天；实际天数配在共用的数据库上，本仓库查不到，没有核对 |

#### 日志

本 change 没有新增日志。后端和站点的日志都保留 14 天。与作者有关的行：

| 日志 | 内容 |
|---|---|
| 提交审核 | 只有 `review_submitted`，没有编号 |
| 站长下线或恢复 | 动作与文章编号，没有账号、标题、原因 |
| 注销清理 | 读者行自己的编号，没有账号编号；那一行当时就删了 |
| 图片移走失败 | 图片文件名（图片编号） |
| 后端访问日志 | 时间、访问者的 IP、方法、路径；不含 `?` 以后的部分。写作接口的路径里有文章或图片编号，没有账号编号 |
| 数据库报错 | 去掉引用行内容的 DETAIL 与参数 |

负载均衡的访问日志也开着，含客户端 IP 与网址；保留多久配在共用资源上，本仓库查不到。数据库服务自己的日志也没有核对。

### 还有哪些时间能对回账号

离开时写下的时间都只到天或到月，对不上。下面是剩下的。账号编号只在两处能拿来对：已注销标记（注销后一两天）和停写记录（退出后一直留着）；退出但没注销的，还有他自己的读者数据。

1. **文章第一次公开的时间 `posts.published_at`**（D13）。删除、保留、注销都留精确值。
   - 站长刚通过、作者一分钟内就注销：在标记清掉以前能和标记对上。
   - **D13 没有写到的一种**：站长通过一篇文章后一分钟内又把作者停写，作者随后退出。停写记录留着账号编号和精确到秒的停写时间，能和那篇文章的公开时间对上，而且不会像标记那样一两天后消失。规格只要求「离开时写下的」时间对不上，所以不违反规格，但请协调者知道。现在代码里只有停写的函数，还没有能点的入口。
2. **保留退出后的公开内容**：`posts` 的建立与更新时间、`post_slugs`、`media`、`post_view_counts` 的时间都是精确的，规格要求不变。停写前一分钟内通过、更新或传图的，同样能和停写记录对上；退出后一分钟内又注销的，也能和标记对上。其中只有文章的公开与更新时间是读者看得到的。
3. **本人的读者数据**：退出后仍带账号编号和精确时间。给自己刚公开的文章点赞，时间会很接近；它只说明这个账号赞过那篇。注销后删除。
4. **数据库内部的事务编号**：同一次注销改过的行和标记是同一个编号，要有数据库权限才看得到；标记清掉后对不上。design.md 的 Risks 已写。
5. **图片桶里对象的时间**：回收区副本的时间就是移走的时刻，30 天后随对象删除（Risks 已写）。匿名文章的图片，原文件的上传时间一直留着，Risks 没有写到。
6. **备份**：到期以前能还原出离开以前的全部内容，Risks 没有写到。
7. **日志**：注销通知到达的时刻和标记接近；同一个 IP 先后的请求可以连起来看，路径里有内容编号。里面没有账号编号，14 天后删除（负载均衡的那一份另算）。

第 2、5、6、7 项是读代码和模板得出的，没有测试。

### 代码与规格、设计对不上的地方

- 没有发现代码违反规格。
- design.md 的 D13 把剩下的情况写成只有「站长刚通过、作者一分钟内就注销」，实际还有上面第 1、2 项里和停写记录对上的情况。没有改 design.md，留给协调者决定。
- 退出页对被停写的人说「会留下你的账号编号和停写时间」，说的是作者数据。他点过赞或收藏的话，读者数据里也有账号编号，退出后不变（主规格「退出写作」如此）。页面没有写这一点。

### 本提交改到的现有测试

- `导出内容`、`导出审核中的内容`、`…_资料被退回`：`profile.json` 的逐字段比对各加三个新键，原有键值不变。
- `账号之间不共用`：两位作者的开始时间先改成相同，因为文件里现在写着它；断言没有改。
- 导出计次、网址参数、「退出的回应丢了也认得出」的断言没有动。
- `刚存过稿就注销`：先断言每类内容都有行，再看时间。`刚改过就保留退出`：加一篇下线文章。

### 基线自检

| 条款 | 结果 |
|---|---|
| arch §2 绿灯 | 本机只跑相关的；整套等 GitHub（4.2） |
| arch §3 登记制、`user_id` | 没有新表。导出覆盖审核、没通过的资料、开始、守则版本与停写；注销覆盖同样几项。总测试按数据库目录读表，新表不登记就失败 |
| arch §3 分层 | 新查询在 `author_data/repositories.py`，按账号编号查；分层测试在 `tests/unit` 里通过 |
| arch §3 接口契约 | 本 change 只给 `GET /api/v1/admin/my-data` 加了两个字段；`make api-contract` 通过 |
| arch §3 数据库、迁移 | 没有迁移，时间列类型不变 |
| arch §4 | ruff、mypy、eslint、prettier 通过；没有新日志 |
| arch §5 | 连真实 PostgreSQL；测试名带 Requirement 或 Scenario 名；只部分覆盖的见上表 |
| arch §7 | 站长导出仍要两步验证；作者不要求（主规格与 arch 现文如此） |
| docs/baseline/design.md §6、§9 | 退出要勾选确认并说明后果；文字中英文各一套，逐字比对 |
| docs/baseline/prod.md BR-3、BR-8、BR-9、BR-13 | 用过的地址不复用；新增的个人数据都能导出也能清掉；没公开过的地址不留；剩下的时间见上一节 |

## OpenSpec Verify

（待第 4 阶段在新上下文里做）

## Baseline Compliance

（待第 4 阶段在新上下文里做）
