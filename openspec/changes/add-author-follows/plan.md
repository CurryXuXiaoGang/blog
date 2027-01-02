# 关注作者与「喜欢」 Implementation Plan

Spec: openspec/changes/add-author-follows/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 登录读者能关注作者，在 /following 只看关注的人的文章，在 /me 管理；默认关闭。

**Tech Stack:** FastAPI、SQLAlchemy、Alembic、PostgreSQL 16、Next.js、CSS Modules、pytest、Vitest、Playwright + axe。

**Architecture:** 后端新模块 `app/content/follows/`，接口在 `/api/v1/me/follows*`，列表复用公开列表的查询；导出与删除接进现有 `data_service`，作者离开靠外键级联。网页新目录 `features/author-follows`，开没开只看接口字段。

**前置:** `add-post-rankings`、`add-post-covers`、`add-article-rail`、`add-article-sidebar` 与 PR 38（`core/places.py`、`ReaderRoute` 写名额）已合入。名称以合入后的代码为准。

## Global Constraints

- arch.md §2：「**绿灯 = `make check` 通过。**」本机只跑相关测试；全量 `make check` 与整套 `make e2e` 由 PR 的 CI 跑。e2e 一次只跑一份。
- arch.md §3：`repositories` 是唯一发 SQL 的地方；个人数据表的读写「必须接收并校验 `user_id`」，登记进导出与注销并带测试；`features` 之间只经 `index.ts` 互引；列表分页 `page`、`page_size`（默认 10，最大 50）；改接口后 `make api-client`。
- arch.md §4：mypy strict、TS `strict`、禁止 `any`。注释用英文，短，只写「为什么」。日志不记账号编号与完整请求体。
- arch.md §5：「不 mock 数据库」；「测试名包含 Requirement 或 Scenario 的名称。」
- arch.md §6：文章页首屏脚本（gzip）≤ 153600 字节。
- docs/baseline/design.md：只用令牌；无阴影无动效；点击范围 ≥ 44×44；320px 无横向滚动；状态不只靠颜色。
- design D4：网址里任何位置都不出现作者的主页地址、笔名或编号，只放在请求正文里；负载均衡的访问日志记完整网址。
- design D19、D20：/following 与 /me 不放小图；指向作者、文章、标签的都是普通 `<a>`，不用 `next/link`、不写预取。
- 截图要有「这是你」、关注前后两种按钮，中英文、浅深色、1280 与 375px，交协调者给主人看。
- prod.md BR-13：新建的文字表写成 `Record<Lang, …>` 或 `Record<键, string>`，少写一种语言时类型检查就失败；并登记进 `eslint.config.mjs`「不写死中文」的名单（与已批准的 `categoryLabels.ts` 同一类），别的文件里不写中文。 本 change 登记 `followText.ts`；文字逐字照 design「中英文文字」。
- 迁移接在合并时 main 最后一个后面。命令被拒绝或要人点「允许」时停下报告，不换写法。

## Tasks

路径相对仓库根；`api/` 指 `apps/api/`，`web/` 指 `apps/web/`。后端新测试文件 `api/tests/integration/test_follows.py`。

### Task 0: 开工对齐
- OpenSpec tasks: 0.1
- Proves: reader-data、integration-curryxu、taxonomy、post-reading、author-data、post-listing、post-authoring 的 MODIFIED（底稿是最新主规格）
- Files: Modify `openspec/changes/add-author-follows/`（只在主规格或前置代码变了时）
- Interfaces: 无。
- RED: 无代码，无失败测试；替代验证是逐条对比主规格。
- GREEN: 对照 `origin/main`：前置已归档；MODIFIED 与主规格的差异只剩「关注」。`add-open-writing` 已合入时：`integration-curryxu` 两条都以它的为底（「登录凭据与账号编号不外泄」的例外里，读者数据已包含关注，不用再改），迁移接在它后面，`authors` 改名或加列的地方照代码。页签组件、作者卡片、`withCovers` 的名字以代码为准。主规格或前置代码变了，用 /openspec-update-change 改本 change 再开工；再看基线在 `x-baseline-rev` 之后改了什么。
- Verify: `openspec validate add-author-follows --strict` → valid
- Commit: 有改动才提交 `docs(spec): rebase add-author-follows on the current specs`

### Task 1: 表、迁移与测量
- OpenSpec tasks: 1.1
- Proves: author-follows / 喜欢（存储与速度）
- Files: Create `api/app/content/follows/{__init__,models}.py`、`api/alembic/versions/<日期>_<序号>_author_follows.py`；Modify `api/app/models.py`、`api/tests/integration/{test_migrations,test_database_error_logs,author_content}.py`
- Interfaces（Produces）: `AuthorFollow(TimestampMixin, Base)`，表 `author_follows`：`user_id: Text`、`author_id: Uuid`（`ForeignKey("author_profiles.id", ondelete="CASCADE")`，单独索引）、主键 `(user_id, author_id)`，`user_id` 建索引。
- RED:
  - `test_migrations__author_follows_升级降级再升级`：照现有 reactions 迁移用例的写法，升级后只多 `author_follows`；列为 `user_id, author_id, created_at, updated_at`；降一级后表消失。预期失败：没有该迁移。
  - `test_database_error_logs._KEYED` 加 `pk_author_follows`（先插一条作者资料）。
  - 现有会失败：`author_content.py` 的表名集合断言（新表带 `user_id`）→ `READER_OWNED` 加 `author_follows`。
- GREEN: 模型与迁移按 Interfaces。
- 测量: 临时 `api/tests/integration/test_tmp_follows_perf.py` 用 `generate_series` 造 200 位作者、5000 篇、10 万条关注（含一个关注全部 200 人的读者），用 Task 3 要写的语句（`EXISTS` 连 `author_follows` 与 `author_profiles`，归属用 `same_owner`）量第 1 页与总数各 5 次；记毫秒进 verification.md 后删除该文件。任一超过 100 毫秒就停下报告。
- Verify: `cd apps/api && uv run pytest tests/integration/test_migrations.py tests/integration/test_database_error_logs.py` → 全部通过
- Commit: `feat: add the author follows table`

### Task 2: 关注、取消、状态、开关与限流
- OpenSpec tasks: 1.2
- Proves: 关注和取消关注（再点取消、自己、不存在）、关注的频率限制、关注默认关闭
- Files: Create `api/app/content/follows/{router,service,repositories,schemas}.py`、`api/tests/integration/test_follows.py`；Modify `api/app/{core/config.py,router.py,main.py}`、`docker-compose.yml`、`scripts/e2e.sh`、`api/openapi.json`、`web/src/lib/api-client/`
- Interfaces（Produces）:
  - `Settings.author_follows_enabled: bool = False`（加进 `_empty_is_off` 的字段）；`Settings.follows_on -> bool` = 该开关且 `author_profiles_enabled`。
  - `PUT /api/v1/me/follows` 正文 `FollowInput{handle: str, following: bool}` → `FollowState{following: bool, self: bool}`（Python 字段 `is_self`，别名 `self`）。
  - `POST /api/v1/me/follows/state` 正文 `FollowQuery{handle: str}` → `FollowState`，状态码 200。只读：不写库、不建读者、不计入关注次数；照 `ReaderRoute` 占写名额（design D18）。
  - `app.state.follow_minute_rate = KeyedWindowCounter(30, 60)`、`follow_daily_rate = KeyedWindowCounter(200, 86400)`，两个都进 `account_counters`。
  - `service.set_following(session, identity: Identity, own_id: str | None, handle: str, following: bool) -> FollowState`；`own_id` = `None if is_site_owner(request, sub) else sub`（`core/places.py`）。
- RED（`test_follows.py`，应用用 `build_app(url, author_profiles_enabled=True, author_follows_enabled=True)`）:
  - `test_关注和取消关注__关注再取消`：PUT true 两次都是 200、库里一行、`created_at` 不变；state 为 true；PUT false 两次 200、零行。
  - `…__自己`：作者与站长各对自己 PUT true → 409、`code=="follow_self"`、零行；state 的 `self` 为 true。
  - `…__不存在`：只有草稿的作者、没有的地址、含 NUL 或大写的地址，PUT true 与 state 都是 404 且正文逐字相同。
  - `…__文章全下线后仍能取消`：先关注，再下线全部；PUT false → 200、零行。没关注过或不存在的地址 PUT false 也是 200。
  - `…__读状态不写库不计次数`：连读 31 次都是 200，之后关注仍成功；没有任何读者行；`GET` 这个地址是 405；写名额占满时 429 `too_fast`（把 `write_places` 换成等待 0.05 秒的）。
  - `…__不要两步验证与来源`（PUT 与读状态的 POST 各一遍）：无 `amr` 成功；别的 Origin 403；无令牌 401；已注销账号 401 且零行。
  - `test_关注的频率限制__超过每分钟次数`：第 31 次 429 带 `Retry-After`、`code=="follows_busy"`、状态不变；拨时钟过天后第 201 次 429。`…__与点赞分开算`：点赞收藏 30 次后关注 200。
  - `test_关注默认关闭__默认关闭`：只开资料、只开关注、都不开三种，PUT 与 state 都是 404，带不带令牌、正文合不合格都一样；用 `event.listen` 证明零条 SQL。
  - 预期失败：404（没有路由）。
- GREEN:
  - 路由类照 `_ReactionRoute`（开关检查在鉴权之前），读 `settings.follows_on`；限流依赖照 `_limit_writes`，只挂在 PUT 上。
  - 关注：`begin_write` → 按 handle 取资料行 `FOR KEY SHARE`（非法 handle 不查库）→ 数其已发布，0 篇抛 `NotFoundError("作者不存在", no-store)` → `profile.user_id == own_id` 抛 `ConflictError` → `ensure_reader` → `on_conflict_do_nothing` → commit。
  - 取消：`begin_write` → 有读者行才 `refresh_nickname` → 按 `user_id` 与 handle 子查询删除 → commit；一律返回 `following=false`，不看文章、不建读者。
- Verify: `cd apps/api && uv run pytest tests/integration/test_follows.py` → 通过；`make api-client` 后 `pnpm --dir apps/web exec tsc --noEmit` → 退出 0
- Commit: `feat: follow and unfollow authors`

### Task 3: 两个列表与公开接口的开关字段
- OpenSpec tasks: 1.3
- Proves: 喜欢、管理关注的人、关注只有本人知道（别人看不到、日志、网址里没有作者）
- Files: Modify `api/app/content/follows/*`、`api/app/content/{repositories,services,schemas,routers}.py`、`api/app/content/authors/{router,service,schemas}.py`、`api/openapi.json`、客户端
- Interfaces（Produces）:
  - `GET /api/v1/me/follows?page&page_size` → `FollowPage{items: [{handle, name, followedAt, published: bool}], page, pageSize, total}`，最近关注的在前。
  - `GET /api/v1/me/follows/posts?page=`（每页固定 10）→ `FollowedPostPage{items: PostPage.items 同型, page, pageSize, total, followed: int}`。
  - `services.list_posts(..., followed_by: str | None = None)`、`repositories.count_published/list_published(..., followed_by=None)`；公开路由不接收它。
  - `PostPage.following: bool`（必填，= `follows_on`）；`PublicAuthorDetail`（`add-article-sidebar`）加 `followable: bool`（`follows_on` 且 `postCount > 0`），作者列表不加。
- RED:
  - `test_喜欢__只列关注的人`：照 Scenario（含站长、甲的草稿与下线、未关注的乙），顺序按首次发布时间；取消甲后只剩站长；`followed` 随之；11 篇时 `page=2` 有 1 篇；超大 page 是空列表。条目与公开列表同一篇逐字段相等。
  - `test_管理关注的人__列表`：倒序；全部下线的作者 `published=false` 仍在；另一读者读不到（`items` 空）。
  - `test_关注只有本人知道__别人看不到`：乙与站长请求作者接口、作者列表、文章列表、详情、写作接口、站长统计，丙读自己的关注；响应没有甲的账号编号，也没有键名含 `follower`。
  - `…__日志`：照 `test_credential_privacy` 用 `served` 与 DEBUG，关注、取消、状态、两个列表后，日志里没有乙的 handle、笔名与甲的账号编号。
  - `test_review_privacy.py`：`_asks` 与 `_OUTLETS` 加「喜欢」（`GET /api/v1/me/follows/posts`，问的读者关注了这位作者；`_SHOWN` 与「首页」相同）与「关注的人」（`GET /api/v1/me/follows`，不含文章）；`PUT /api/v1/me/follows` 与 `POST …/state` 进 `_NO_OUTLET`；没通过的内容不在「喜欢」里由它证明。`test_author_public_fields.py`：单个作者加 `followable`。
  - `…__网址里没有作者`：遍历 `app.openapi()` 里 `/api/v1/me/follows` 开头的路径与 `/api/v1/me/export`、`/api/v1/me/data`：路径里没有 `{`，查询参数只有 `page`、`page_size`。以后加接口也守得住。
  - `test_喜欢__公开接口给出开没开`：开与关时 `following`、`followable`；无已发布文章的作者 `followable=false`。
  - `test_关注默认关闭__默认关闭` 扩到两个列表接口。
- GREEN: `followed_by` 在 `_browsed` 里加 `exists()`（`AuthorFollow` 连 `aliased(AuthorProfile)`，`same_owner`，`user_id` 相等）；follows 的 service 调 `list_posts` 再补 `followed`。
- Verify: `cd apps/api && uv run pytest tests/integration/test_follows.py tests/integration/test_post_list_api.py tests/integration/test_author_profiles.py tests/integration/test_author_public_fields.py tests/integration/test_review_privacy.py` → 通过；`make api-client`、`tsc --noEmit` → 退出 0；提交后 `make api-contract` → 通过
- Commit: `feat: list followed authors and their posts`

### Task 4: 导出、删除、注销与作者离开
- OpenSpec tasks: 1.4
- Proves: reader-data 四条全部 Scenario、integration-curryxu / 读者数据不含邮箱、作者离开以后、关注默认关闭 / 打开后又关上
- Files: Modify `api/app/content/interactions/{data_service,schemas}.py`、`api/app/content/follows/repositories.py`、`api/tests/integration/{test_reader_data,test_reader_erasure,test_author_leave,test_credential_privacy,test_follows}.py`、`web/e2e/reader-data.spec.ts`、客户端
- Interfaces（Produces）: `ReaderExport.follows: list[ExportedFollow{name, handle, followed_at}]`；`follows.repositories.list_all(session, user_id)`、`erase_follows(session, user_id)`。
- RED:
  - `test_导出自己的数据__含关注`（开关关着）、`test_删除自己的数据__含关注`、`test_账号注销后清除数据__含关注`（重复通知 204）；他人的行都还在。
  - `test_关注默认关闭__打开后又关上`：导出两条，删除后零行。
  - `test_作者离开以后__删除/保留匿名/注销`：三种都零行；保留匿名的文章不在 `/follows/posts`；重新加入后 state 为 false。`…__改笔名与停写`：行还在，列表署「林二」。
  - 并发（`overlap.overlapped(..., table="author_follows")`，否则两边不会真的重叠）：`test_账号注销后清除数据__与关注同时到_不留数据`；`test_作者离开以后__退出与关注同时到`：退出在前则关注得 404，关注在前则行被级联删掉，两种都不是 500。**先去掉 `begin_write` 或 `FOR KEY SHARE` 跑一次，确认失败，记进 verification.md，再还原。**
  - `test_受邀作者的编号只在归属与名单里__关注时另在关注记录里`：列集合多 `readers.user_id`、`author_follows.user_id`。
  - 现有会失败：`test_reader_erasure.py` 的「全部写接口」完整清单（`update-reaction-requests` 改成与清单相等）加两个关注的接口；`test_reader_data._NOTHING` 加 `"follows": []`（`_TABLES` 也加 `author_follows`，相应 `dict.fromkeys` 处补关注种子）；`e2e/reader-data.spec.ts` 导出的 `toEqual` 加 `follows: []`。
- GREEN: `export_reader` 加 `follows`；`erase_reader` 里 `erase_follows` 排在 `erase_reader_row` 之前（注销走同一函数，不另加 `account_cleanups`）。不看任何开关。
- Verify: `cd apps/api && uv run pytest tests/integration/test_follows.py tests/integration/test_reader_data.py tests/integration/test_reader_erasure.py tests/integration/test_author_leave.py tests/integration/test_credential_privacy.py tests/integration/test_author_and_reader.py` → 通过
- Commit: `feat: include follows in export and erasure`

### Task 5: 「关注」按钮
- OpenSpec tasks: 2.1
- Proves: 关注和取消关注（全部 Scenario）、关注的频率限制（页面）、关注默认关闭（不留空位）
- Files: Create `web/src/features/author-follows/{FollowButton.tsx,FollowControl.tsx,followStore.ts,followText.ts,follow.module.css,FollowButton.test.tsx}`、`web/e2e/follows.spec.ts`；Modify 文章页 `app/posts/[slug]/page.tsx`、`features/post-reading/{AuthorCard,Article,ArticleView}.tsx` 及 `Article.test.tsx`、`app/authors/[handle]/page.tsx`、`features/author-profile/AuthorPage.tsx`、`features/post-reactions/messages.ts`
- Interfaces:
  - Produces: `FollowButton({ handle }: { handle: string })`（client，首屏部分）；作者由 `Article.tsx` 的 `readAuthor` 读，所以 `Article` 加 `follow?: (handle: string) => React.ReactNode`，只在 `followable` 时调用，结果经 `ArticleView` 传给两份 `AuthorCard`（加 `follow?: React.ReactNode`）；`AuthorPage` 同样加 `follow?`。`app/` 直接引 `FollowButton`（不经 `index.ts`，不导出）；预览与匿名文章没有。
  - `followStore(handle)`：模块级，两份卡片共用一份状态与在途请求（`useSyncExternalStore`）。
- RED（Vitest，describe「关注和取消关注」）:
  - 首屏外壳：`entry='pending'` 时按钮「关注」、`aria-disabled`、`aria-pressed=false`。
  - 没登录：点后显示「登录后才能关注」与登录链接（`href` 与页眉「登录」逐字相同，没有别的标记），零请求到关注接口。
  - 读 state 失败（500、429 `too_fast`、断网）：不显示提示，按钮变成可点；点了先重读，读到后再关注；重读仍失败才说「没有保存成功」。
  - 已登录：读到 state 前不可点；关注 →「已关注」`aria-pressed=true`；再点回「关注」，无确认框。
  - `self` → 文字「这是你」，没有按钮，外框高度不变（与按钮同高）。500 → 回到点击前，「没有保存成功」「重试」，重试成功。429 →「操作太频繁」与时间。
  - 「关注和取消关注 / 英文界面」：照规格的文字，没有中文，笔名不翻译。
  - 两个实例：点一个，两个都变，请求只一次。`pageshow persisted` 后丢掉旧状态重读。
  - 预期失败：组件不存在。
  - e2e：关注再取消（文章页关注→作者主页已关注→取消→重载）；没登录（按钮与标题位置 `boundingBox` 不变）；自己（「这是你」，卡片高度与看别人时相同，Tab 不停）；按钮的样子：浅深色下关注前主色底、关注后只有边框，两种盒子一样大；1280 与 375 下 Tab 只遇到一次按钮；≥44×44。
- GREEN: `FollowButton` 只画按钮并 `await import('./FollowControl')`（做法同 `add-article-rail` 的互动栏外壳）；请求经 `callReader`、`putFollow`、`readFollowState`（POST，正文带 `handle`）；提示用 `@/features/post-reactions` 的 `Notice`（新键 `signInToFollow`，`other`「没有保存成功」），放在按钮旁不推动内容（定位同互动栏提示）。样子（design D21）：关注前 `accent` 底 `accent-on` 字，关注后透明底、`1px solid var(--border-input)`，同一高度 `var(--space-12)`；卡片里占满宽，作者主页不占满。文字 `关注/已关注/这是你`、`Follow/Following/This is you`。
- Verify: `pnpm --dir apps/web exec vitest run src/features/author-follows src/features/post-reactions "src/app/posts/[slug]/page.test.tsx" "src/app/authors/[handle]/page.test.tsx" src/styles` → 通过；`make e2e E2E_ARGS="e2e/follows.spec.ts"` → 通过
- Commit: `feat: add the follow button`

### Task 6: 「喜欢」页签与 /following
- OpenSpec tasks: 2.2
- Proves: 喜欢、喜欢页签（全部）、关注只有本人知道 / 初始页面、打开这两页不透露关注了谁 / 打开喜欢、点了才去
- Files: Create `web/src/app/following/{page.tsx,page.test.tsx}`、`features/author-follows/{FollowingList.tsx,FollowingList.test.tsx}`；Modify `features/post-listing/{SortTabs.tsx,sortText.ts}`、`app/page.tsx`、`app/tags/page.tsx` 及测试、`web/next.config.ts`、`web/src/next-config.test.ts`、`lib/list-sort.ts`、`web/e2e/{follows,post-listing,post-browsing}.spec.ts`、`e2e/seed.ts`
- Interfaces:
  - `SortTabs({ base, current, hot, following }: { base: string; current: 'latest' | 'hot' | 'following'; hot: boolean; following: boolean })`；`SORT_TEXT` 加 `following`：`喜欢` / `Following`。
  - `list-sort.ts`：`followingOf(data: { following?: boolean } | undefined): boolean`。
  - `seed.ts`：`seedFollows(userId: string, handles: string[]): void`。
- RED:
  - 首页与分类页：`hot||following` 才有页签；只开关注时链接是 `/`、`/following`；`following` 缺省（旧接口）没有「喜欢」。
  - `following/page.test.tsx`：接口 `following` 不为 true → 404；`page=0`、`abc` → 404；`robots.index=false`、没有 canonical；「喜欢」与「综合」是当前项；读 `listPosts` 失败时 200、没有页签。
  - `FollowingList.test.tsx`：没登录「登录后看你关注的人写的文章」且零请求；两句空状态照 Scenario；500「暂时读不出来」「重试」；「你关注了 N 个人」与「管理」→ `/me`；「喜欢 / 英文界面」五种情形的文字与单复数照规格；`page=2` 超出时仍有回上一页的链接、不写空状态；超过 1 秒才出骨架；恢复后重读。
  - `next-config.test`：现有「写作页面与 /me 不许被嵌入」会失败 → 名单末尾加 `/following`。
  - e2e：现有「没有文章」的链接断言改为 `['最新','最热','喜欢']`，两条「列表标题键盘聚焦」与分类页的 Tab 次数各 +1；新增只列关注的人、翻页、带与不带登录 Cookie 的三种 HTML 相同（文章页、作者主页、/following，去掉 nonce 类差异）、320px×浅深×中英文无横向滚动、≥44×44、axe 无 serious / critical。
  - e2e「打开这两页不透露关注了谁 / 打开喜欢」「/ 点了才去」：`seedAuthor` linyi，种 11 篇带独特地址的文章，第 1 篇带上传的图；从 `goto('/following')` 之前就 `page.on('request')`，解码后的全部网址不含 `linyi`、`林一`、任何一篇的地址与图片编号；滚到底、逐个 `hover`、逐个 Tab、等 5 秒，1280 与 375 各一遍，再翻到第 2 页。断言请求数大于 0，且点了文章以后才出现它的地址，证明记录有效。不做任何过滤。
  - Vitest：`FollowingList` 渲染出的条目即使带 `coverImageUrl` 也没有 `img`；组件源码不引 `next/link`（读文件断言，`MyFollows.tsx` 同样）。
  - 预期失败：没有「喜欢」，`/following` 不存在。
- GREEN: 服务器页照首页版式（`ListingLayout current={null}`），`listPosts({query:{page:1}})` 取 `sorts` 与 `following`；列表由浏览器 `callReader` 读 `listFollowedPosts`，用 `post-listing` 的 `PostList withCovers={false}`、`Pagination base="/following"`（都是普通链接）；「管理」与两处空状态的链接也用 `<a>`。标题「喜欢 · curryxu」/「Following · curryxu」。
- Verify: `pnpm --dir apps/web exec vitest run src/app src/features/author-follows src/features/post-listing src/next-config.test.ts src/styles` → 通过；`make e2e E2E_ARGS="e2e/follows.spec.ts e2e/post-listing.spec.ts e2e/post-browsing.spec.ts"` → 通过
- Commit: `feat: add the following page and its tab`

### Task 7: /me 的「我关注的人」
- OpenSpec tasks: 2.3、2.4
- Proves: 管理关注的人（全部 Scenario）、关注只有本人知道 / 网址里没有作者、打开这两页不透露关注了谁 / 打开我的页、关注默认关闭（/me）
- Files: Create `features/author-follows/{MyFollows.tsx,MyFollows.test.tsx,index.ts}`；Modify `app/me/{MySections.tsx,page.test.tsx}`、`features/reader-data/{DataSection.tsx,messages.ts,DataSection.test.tsx}`、`e2e/follows.spec.ts`
- Interfaces: `MyFollows({ onRead, onSignedOut }: { onRead(on: boolean): void; onSignedOut(): void })`；`DataSection` 加 `follows?: boolean`。
- RED:
  - 「管理关注的人 / 英文界面」：照规格的文字，除笔名外没有中文。
  - 取消一位：消失并读出「已取消关注」，焦点回标题，另一位仍在。没有关注：「还没有关注的人」。`published=false`：笔名无链接、可取消。失败：「没有保存成功」「重试」。超过 50 位读齐。
  - e2e「打开这两页不透露关注了谁 / 打开我的页」：做法同 Task 6，地址换成 `/me`。
  - e2e「关注只有本人知道 / 网址里没有作者」：从打开乙的文章起 `page.on('request')` 记下全部网址，走完关注、「喜欢」两页（种 11 篇）、/me 取消、导出；`/api/v1/me/` 的网址（解码后）都不含 `linyi`、`林一`，查询参数只有 `page`、`page_size`；`/following` 的页面网址也一样。
  - 接口 404：整段不出现，`DataSection` 文字与现在逐字相同；开着时说明、删除确认与删除完成三处都带「关注」，其余（含「马上删除，不能恢复。」）不变。
  - `me/page.test.tsx` 的 api-client mock 加 `listMyFollows`（默认 404），否则现有用例因缺导出失败。`reader-data.spec.ts` 里「已删除你的点赞、收藏和昵称」两处在 e2e（开关开着）会失败 → 改「已删除你的点赞、收藏、关注和昵称」。
  - 预期失败：没有这一段。
- GREEN: 读法照 `OfflineReactions`（`page_size=50` 逐页读齐）；笔名是普通 `<a href="/authors/…/">`；只在已登录时挂载；取消走 `putFollow(following:false)`；日期用 `formatDate`。删除数据后按 `erased` 重读。
- Verify: `pnpm --dir apps/web exec vitest run src/features/author-follows src/features/reader-data src/app/me` → 通过；`make e2e E2E_ARGS="e2e/follows.spec.ts e2e/reader-data.spec.ts"` → 通过
- Commit: `feat: manage followed authors on /me`
- 2.4（协调者决定 2027-01-02，最后补做）：Proves: author-data / 退出页写清楚后果。Files: `app/write/data/page.tsx`、`features/author-data/DataPanel.tsx`、`features/post-authoring/messages.ts`、`lib/read-failure.ts`、`e2e/author-data.spec.ts`、`api/tests/integration/test_author_leave.py`。GREEN: 页面用 `listPosts` 与 `followingOf` 得到开没开，开着时用 `leaveReadingFollows`（design D39、D40）。Commit: `feat: say what leaving does with follows`

### Task 8: 基线与运维说明
- OpenSpec tasks: 3.1
- Proves: 关注默认关闭（打开与回滚条件）
- Files: Modify `docs/baseline/prod.md`（§3、§9）、`deploy/README.md`
- Interfaces: 无。
- RED: 文档改动，无失败测试；替代验证为阅读 diff。
- GREEN: prod.md §9 第三条改为「不做注册用户之间的私信；可以关注作者，只有本人知道，不显示粉丝数」，§3 加 `author-follows`。deploy/README 写 `AUTHOR_FOLLOWS_ENABLED`：默认 false、`cfn/app.yaml` 不设、资料开关关着等于关；打开照 design「上线门禁」逐条（写明政策原文与打开开关都要主人单独同意）；打开后不回滚到本 change 之前；导出与清理不受开关控制。
- Verify: `git diff docs/baseline deploy` → 只有上述改动；`make deploy-check` 留给 CI
- Commit: `docs: record author follows in the baseline and runbook`

### Task 9: 首屏脚本
- OpenSpec tasks: 3.2
- Proves: 关注和取消关注（arch.md §6）
- Files: 无（超限时才改 Task 5 的文件）
- Interfaces: 无。
- RED: 无新测试，现有 `post-quality.spec.ts` 即门禁。e2e 种子的 `sample` 要带可关注的作者，否则量不到按钮；没有就在该用例里 `seedAuthor`。
- GREEN: 超过 153600 就把更多内容移进 `FollowControl`；仍超则停下报告，不放宽上限。
- Verify: `make e2e E2E_ARGS="e2e/post-quality.spec.ts"` → 通过；改前、改后的 `post page scripts: N bytes` 记入 verification.md
- Commit: 有改动才提交 `refactor: keep the follow button out of the first load`

## Review Focus

1. 作者正在退出时读者点「关注」：应是 404 或记录随之删除，不是 500 —— Task 4。
2. 关注后作者文章全下线：在 /me 仍应能取消 —— Task 2、7。
3. 宽窄两份卡片：点过一份后拖动窗口，另一份状态应一致 —— Task 5。
4. 有人以后图方便，把读状态改回带参数的 GET：接口清单的测试应该失败 —— Task 3。
5. 后退缓存恢复、换了账号：不应看到上一位读者的关注状态或列表 —— Task 5、6、7。
6. 以后有人给列表换成 `next/link` 或把小图加回「喜欢」：两条数请求网址的测试应该失败 —— Task 6、7。
7. 停在 /following?page=2 时取消关注后只剩一页：应能回到第 1 页，不应说「没有公开的文章」—— Task 6。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 0.1 | Task 0 |
| 1.1 | Task 1 |
| 1.2 | Task 2 |
| 1.3 | Task 3 |
| 1.4 | Task 4 |
| 2.1 | Task 5 |
| 2.2 | Task 6 |
| 2.3 | Task 7 |
| 2.4 | Task 7 |
| 3.1 | Task 8 |
| 3.2 | Task 9 |
