# Implementation Plan: add-post-interactions

Spec: openspec/changes/add-post-interactions/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 分三批给博客加阅读量、点赞收藏、评论与审核。
**Architecture:** 现有单体内加 `app/content/interactions/`；读者鉴权单独走 `/api/v1/me/`；限流在后端进程内；不新增云资源。
**Tech Stack:** FastAPI、SQLAlchemy 异步、Alembic、PostgreSQL 16、Next.js 16、React 19。零新依赖。

> 实施时按 design.md「分批上线顺序与门禁」拆成三个 change：Task 1–4 = 批 1，Task 5–10 = 批 2，Task 11–15 = 批 3。每批开工前确认门禁；**政策新版上线前任何一批不得合并**。

## Global Constraints

- arch.md §2：「**绿灯 = `make check` 通过。**」端到端另跑 `make e2e`。
- arch.md §3：「`routers → services → repositories → models`」；「`repositories` 是**唯一**发 SQL 的地方。」
- arch.md §3：「列表接口分页：`page` 与 `page_size`（默认 10，最大 50）。」「错误响应统一用 RFC 9457 `application/problem+json`。」
- arch.md §3：「时间一律 `timestamptz`（UTC），每张表有 `created_at` 与 `updated_at`。」「已应用的迁移文件不得修改。」
- arch.md §4：「不记录密码、令牌、手机号、证件号与完整请求体」；账号编号也不进日志（integration-curryxu）。
- arch.md §5：「测试名包含 Requirement 或 Scenario 的名称。」「**不 mock 数据库**」。
- arch.md §6：文章页首屏 JS（gzip，含框架）≤ 150 KB。
- docs/baseline/design.md §2.1：「组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。」
- docs/baseline/design.md §7、§8：WCAG 2.2 AA；移动端点击范围 44×44；320px 无横向滚动条。§9：中英两套，不用感叹号和表情符号。
- sdd-standard §4：每个 Task 先写失败测试并确认按预期失败。
- 迁移文件名日期与序号取实施当天和当时的单一迁移头（下文写作 `..._post_view_counts` 等后缀，序号不预定）。

所有后端命令在 `apps/api` 下执行。提交用 Conventional Commits。

## Review Focus

1. 读者在登录过期时提交写了很久的评论：续期、跳登录再回来，文字还在（Task 13）。
2. 连点点赞或网络慢时点两次：最终状态与最后一次点击一致（Task 8）。
3. 昵称为空、只含空格、含右向控制字符或超长：不能冒充「作者」标记、不撑破版面（Task 5、13）。
4. 文章改了 slug：旧 slug 页面跳转后，评论、点赞、阅读量跟着文章走（Task 3、11）。
5. 评论正文含超长无空格串或大量换行：320px 不横向滚动，不把页面撑成几十屏（Task 13）。

## Tasks

### Task 1: 证明后端取到读者地址
- OpenSpec tasks: 1.1
- Proves: post-views / 限制刷阅读量 / 单一地址超限（前提）
- Files: Create `apps/api/app/core/client_ip.py`、`apps/api/tests/unit/test_client_ip.py`
- Interfaces: `def client_ip(request: Request) -> str`（取 `request.client.host`，无则 `"unknown"`；IPv6 归到 /64 前缀，如 `2001:db8:1:2::/64`）
- RED: `test_限制刷阅读量__转发头最右一项即读者`：用 `ProxyHeadersMiddleware(app, trusted_hosts="127.0.0.1")`，对端 127.0.0.1、`X-Forwarded-For: 9.9.9.9, 203.0.113.7`，断言返回 `203.0.113.7`；对端非本机时返回对端地址；`test_限制刷阅读量__同一IPv6前缀算一个地址`。预期 FAIL（函数不存在）
- GREEN: 实现 `client_ip`
- Verify: `uv run pytest tests/unit/test_client_ip.py` → passed。再做一次链路证明：`make dev` 起服务，`curl -H 'X-Forwarded-For: 203.0.113.7' http://localhost:3000/api/readyz`，后端访问日志里的来源是 203.0.113.7（输出记入 verification.md）。**不成立就停下回到 design.md**

### Task 2: 按键限流计数器
- OpenSpec tasks: 1.2
- Proves: post-views / 限制刷阅读量
- Files: Modify `apps/api/app/core/quota/__init__.py`；Test `apps/api/tests/unit/test_window_counter.py`
- Interfaces: `class KeyedWindowCounter: __init__(self, limit: int, window_seconds: int, max_keys: int = 10_000)`；`take(self, key: str, now: datetime) -> int`（0 = 放行，否则剩余秒数）
- RED: `test_单一地址超限__第31次被拒`（30 次返回 0，第 31 次 >0 且 ≤60）、`test_过后恢复`、`test_键数超过上限淘汰最旧`（max_keys=2，第三个键进来后第一个键重新计数）
- GREEN: `OrderedDict[str, WindowCounter]`，复用现有 `WindowCounter`
- Verify: `uv run pytest tests/unit/test_window_counter.py` → passed

### Task 3: 阅读量接口
- OpenSpec tasks: 2.1
- Proves: post-views / 同一访问者当天只计一次、限制刷阅读量、文章页显示阅读量 / 下线文章的计数
- Files: Create `apps/api/app/content/interactions/{__init__,models,views_router,views_service,views_repository}.py`、`apps/api/alembic/versions/*_post_view_counts.py`、`tests/integration/test_post_views.py`、`tests/unit/test_view_dedupe.py`；Modify `app/models.py`、`app/router.py`、`app/main.py`、`openapi.json`、`apps/web/src/lib/api-client/`（生成）
- Interfaces: `GET /api/v1/posts/{slug}/stats -> {views: int}`（ETag，同 `cached_json`）；`POST /api/v1/posts/{slug}/views -> 204`；`class ViewDedupe(max_keys: int = 50_000): first_today(ip: str, user_agent: str, post_id: UUID, now: datetime) -> bool`
- RED: 单元 `test_当天重复打开__只记一次`、`test_次日再读__再记`（按 Asia/Shanghai）、`test_键满__不再计新访问者`；集成 `test_停留后计一次阅读__计数加一`、`test_爬虫不计`（UA 含 Googlebot，仍 204、数不变）、`test_跨站请求__403`、`test_单一地址超限__429带RetryAfter`（用 `ASGITransport(app, client=(ip, 1234))` 区分地址：测试不经 uvicorn，`X-Forwarded-For` 不生效）、`test_下线文章的计数__404`、`test_不留标识__无SetCookie且表里无地址`、改 slug 后计数不变、迁移往返
- GREEN: 盐 `secrets.token_bytes(32)` 按天换，键 `hmac.sha256(salt, ip\0ua\0post_id)`；爬虫正则 `bot|spider|crawler|slurp`（不区分大小写）；计数用 `INSERT ... ON CONFLICT DO UPDATE`，不碰 `posts`；限流 IP 30/60s、全站 600/60s
- Verify: `uv run pytest tests/integration/test_post_views.py tests/unit/test_view_dedupe.py` → passed；`make api-contract` 通过

### Task 4: 文章页阅读量
- OpenSpec tasks: 2.2
- Proves: post-views / 文章页显示阅读量、停留后计一次阅读
- Files: Create `apps/web/src/features/post-views/{index.ts,ViewCount.tsx,ViewCount.test.tsx,views.module.css}`、`apps/web/e2e/post-views.spec.ts`；Modify `app/posts/[slug]/page.tsx` 及 test、`lib/i18n/messages.ts`
- Interfaces: `<ViewCount slug={string} />`（客户端组件）；page 里 `related={<><ViewCount slug={slug}/><RelatedPosts .../></>}`
- RED: Vitest `test_显示阅读量__中英两种`（`阅读 1,234`／`1,234 views`）、`test_计数读取失败__不显示数字`、`test_不足5秒或页面不可见__不发计数`（假定时器与 `visibilityState`，隐藏期间不累计）、`test_停留满5秒__只发一次`。e2e：停留 6 秒后重载数字 +1；`localStorage`、`sessionStorage` 为空
- GREEN: 累计可见时间到 5000ms 调一次生成客户端
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-views` → passed；`make e2e E2E_ARGS="e2e/post-views.spec.ts"` → passed；`make check`

### Task 5: 读者鉴权与读者表
- OpenSpec tasks: 3.1
- Proves: integration-curryxu / 三条改动需求；reader-data / 只公开昵称
- Files: Create `apps/api/app/core/reader.py`、`app/content/interactions/{reader_repository,reader_service}.py`、迁移 `*_readers.py`、`tests/integration/test_reader_auth.py`、`tests/integration/reader_client.py`；Modify `app/core/problem.py`（`/api/v1/me/` 同样 `private, no-store`）、`interactions/models.py`、`tests/integration/test_credential_privacy.py`
- Interfaces: `Identity` 增 `nickname: str | None`、`nickname_rev: int`；`async def require_reader(request) -> Identity`（401 `unauthenticated`；非 GET 的 Origin 不符 403 `origin_not_allowed`；已在 `deleted_accounts` 401）；`class ReaderRoute(APIRoute)`（读请求体前鉴权；体 > 16384 字节 413）；`async def ensure_reader(identity) -> Reader`（`id: UUID, user_id: str, nickname: str | None, nickname_rev: int, trusted_at, blocked_at`）
- RED: `test_读者接口不要求两步验证`、`test_读者接口的响应不被缓存`、`test_跨站写请求__403`、`test_改昵称后__按修改次数更新`（旧次数不覆盖新昵称）、`test_昵称清洗`（去首尾空白与 Unicode 控制字符，空则当作没有，超过 40 字截断）、`test_读者操作的日志__无账号编号`
- GREEN: 复用 `app.state.token_verifier`；`readers`、`deleted_accounts` 表
- Verify: `uv run pytest tests/integration/test_reader_auth.py tests/integration/test_credential_privacy.py tests/integration/test_admin_access.py` → passed

### Task 6: 浏览器端读者接口客户端
- OpenSpec tasks: 3.2
- Proves: post-reactions / 未登录点赞收藏时提示登录
- Files: Create `apps/web/src/lib/reader-api.ts`、`reader-api.test.ts`
- Interfaces: `type ReaderFailure = {kind:'login_required'|'unavailable'|'network'|'blocked'|'nickname_required'|'not_found'|'server'} | {kind:'rate_limited', seconds:number} | {kind:'refused', code:string}`；`type ReaderResult<T> = {ok:true,data:T}|{ok:false,failure:ReaderFailure}`；`callReader<T>(authUrl, call: (opts) => Promise<Outcome<T>>): Promise<ReaderResult<T>>`
- RED: `test_401续期一次后重发`、`test_续期401__login_required`、`test_登录服务不可达__unavailable`、`test_429带秒数`
- GREEN: 用现有 `renewSession`
- Verify: `pnpm --dir apps/web exec vitest run src/lib/reader-api.test.ts` → passed

### Task 7: 点赞与收藏接口
- OpenSpec tasks: 4.1
- Proves: post-reactions / 登录读者可以点赞和取消、收藏只有本人可见、点赞收藏的频率限制、我的收藏列表
- Files: Create `interactions/{reactions_router,reactions_service,reactions_repository}.py`、迁移 `*_post_reactions.py`、`tests/integration/test_reactions.py`；Modify `models.py`、`router.py`、`views_service.py`（stats 增 `likes`）、生成物
- Interfaces: `GET /api/v1/me/posts/{slug} -> {liked: bool, favorited: bool}`；`PUT|DELETE /api/v1/me/posts/{slug}/like`、`.../favorite -> 同上`；`GET /api/v1/me/favorites?page&page_size -> {items:[{slug,title,favoritedAt}], page, pageSize, total}`
- RED: `test_点赞与取消__总数3到4到3`、`test_重复请求__数不变`、`test_直接调用接口__401且无写入且存在与否相同`、`test_别人看不到`、`test_下线的文章__不在列表且标题不出现`、`test_超过每分钟次数__429`、`test_超过24小时500次`
- GREEN: 主键 `(post_id, user_id)` 上 `ON CONFLICT DO NOTHING`；repository 读者侧方法一律收 `user_id`
- Verify: `uv run pytest tests/integration/test_reactions.py` → passed

### Task 8: 互动区与 /me
- OpenSpec tasks: 4.2
- Proves: post-reactions / 点赞、未登录提示、我的收藏列表
- Files: Create `features/post-reactions/{index.ts,ReactionBar.tsx,Favorites.tsx,*.test.tsx,reactions.module.css}`、`app/me/page.tsx`（`robots: {index:false}`）、`e2e/post-reactions.spec.ts`；Modify `app/posts/[slug]/page.tsx`、`messages.ts`、`e2e/fake-auth/server.mjs` 与 `e2e/auth.ts`（增加非作者读者身份）
- Interfaces: `<ReactionBar slug />`（含 `ViewCount` 的位置由 page 组合，不互相 import features 内部文件）；`<Favorites />`
- RED: Vitest：已赞状态与数字、`test_保存失败__回到点击前并给重试`、`test_连点两次__以最后一次为准`、未登录文案与 `next` 链接、/me 的空、错、未登录三态。e2e：点赞收藏→/me 可见；320px；axe 浅深色；只用键盘
- GREEN: 同一按钮的请求串行，界面以最后一次意图为准；`aria-pressed`
- Verify: vitest 该目录 passed；`make e2e E2E_ARGS="e2e/post-reactions.spec.ts"` passed

### Task 9: 导出与删除
- OpenSpec tasks: 5.1
- Proves: reader-data / 导出自己的数据、删除自己的数据
- Files: Create `interactions/{data_router,data_service}.py`、`tests/integration/test_reader_data.py`、`features/reader-data/{index.ts,DataSection.tsx,DataSection.test.tsx}`、`e2e/reader-data.spec.ts`；Modify `reader_repository.py`、`app/me/page.tsx`
- Interfaces: `GET /api/v1/me/export`（`Content-Disposition: attachment; filename="blog-data.json"`，键 `nickname, likes, favorites, comments, reports, blocked`）；`DELETE /api/v1/me/data -> 204`；`async def erase_reader(session, user_id: str, *, keep_block: bool) -> None`
- RED: `test_导出__只含本人`、`test_导出__下线文章不给标题地址`、`test_超过次数__第6次429`、`test_确认删除__赞数减一收藏为空`、`test_禁止评论的读者删除后仍禁止`；Vitest：`test_取消__不发请求`、`test_删除失败__提示与重试`
- GREEN: `erase_reader` 单事务；本批只处理点赞与收藏（评论、举报由 Task 12 加）
- Verify: `uv run pytest tests/integration/test_reader_data.py` 与 `make e2e E2E_ARGS="e2e/reader-data.spec.ts"` passed

### Task 10: 注销通知与基线
- OpenSpec tasks: 5.2, 5.3
- Proves: reader-data / 账号注销后清除数据
- Files: Create `interactions/account_events_router.py`、`cleanup.py`、`tests/integration/test_account_events.py`；Modify `core/auth.py`、`main.py`（每天清理任务）、`docs/baseline/arch.md` §7、`docs/baseline/prod.md` §3、生成物
- Interfaces: `POST /api/v1/internal/account-events`（`Authorization: Bearer`）`-> 204`；`TokenVerifier.verify_event(token: str) -> str`（返回 `sub`；RS256、`iss`=登录服务、`aud="blog-events"`、`type="account.deleted"`、要求 `exp`）；`async def purge_deleted_accounts(session, now) -> int`（删 1 天前的行）；接口把账号编号交给已登记的清理处理列表（本任务登记读者数据；多作者的作者内容以后登记进同一列表），同一事务全部成功才 204。若该接口已由多作者第 5 批建好，只登记处理，不另建
- RED: `test_收到通知__数据全部消失含封禁`、`test_重复通知__204`、`test_伪造或过期__401`（HS256、别的私钥、受众 curryxu、类型不对、过期 31 秒）、`test_旧凭据再写入__401`、`test_访问令牌不能当事件令牌`
- 清理任务: `cleanup.py` 提供 `async def run_cleanup(sessions) -> None`（循环：清一次、`asyncio.sleep(86400)`，异常记日志后继续），在 `main.py` lifespan 里与 `run_inbox` 一样 `create_task`、退出时取消；不依赖图片存储是否配置
- GREEN: 调 `erase_reader(keep_block=False)` 并插 `deleted_accounts`
- Verify: `uv run pytest tests/integration/test_account_events.py` passed；批末 `make check && make e2e`

### Task 11: 评论读写接口
- OpenSpec tasks: 6.1
- Proves: post-comments / 所有人可读、只有登录读者能评论、回复只有一层、首条评论先审后发、删除自己的评论、评论按纯文本显示（长度）
- Files: Create `interactions/{comments_router,comments_service,comments_repository,authorship}.py`、迁移 `*_comments.py`、`tests/integration/test_comments.py`、`tests/unit/test_comment_rules.py`；Modify `models.py`、`router.py`、`views_service.py`（stats 增 `comments`）、生成物
- Interfaces: `GET /api/v1/posts/{slug}/comments?page -> {items:[{id,nickname,isPostAuthor,body,createdAt,state:'visible'|'hidden'|'deleted',replies:[...]}], page, pageSize, total}`（占位项 `nickname`、`body` 为 null）；`GET /api/v1/me/posts/{slug}` 增 `pending:[...]`、`ownIds:[...]`、`blocked`；`POST /api/v1/me/posts/{slug}/comments {body, replyTo?} -> 201`；`DELETE /api/v1/me/comments/{id} -> 204`；`def post_author_id(post) -> str | None`（返回配置的站长账号；若 `posts.user_id` 列已存在（多作者第 1 批），非空时返回它）；`def needs_review(body: str, *, trusted: bool, is_privileged: bool) -> bool`
- RED: `test_首条评论先审后发__本人见别人不见`、`test_通过过一次之后__直接发布`、`test_含网址__待审`（`http://`、`https://`、`www.`、`x.example.com`）、`test_待审过多__409 pending_limit`、`test_回复一条回复__归到顶层`、`test_目标不可回复`、`test_回复已满__第101条409`、`test_删除有回复的评论__占位无昵称正文`、`test_没有昵称__409 nickname_required`、`test_删别人的__404`、`test_下线文章__404`、`test_匿名阅读__响应无账号编号`、长度 0/1/1000/1001
- GREEN: 网址正则 `https?://|www\.|[a-z0-9-]+\.(com|cn|net|org|io|xyz|top|info|ru)\b`（不区分大小写）；错误码见上
- Verify: `uv run pytest tests/integration/test_comments.py tests/unit/test_comment_rules.py` passed

### Task 12: 评论限流与数据权利
- OpenSpec tasks: 6.2
- Proves: post-comments / 评论频率限制；reader-data / 导出、删除、注销
- Files: Modify `comments_service.py`、`data_service.py`、`reader_repository.py`、`tests/integration/test_comments.py`、`test_reader_data.py`、`test_account_events.py`
- Interfaces: 429 `code="rate_limited"`；409 `code="duplicate_comment"`
- RED: `test_发得太快__429带秒数`、`test_10分钟第6条`、`test_24小时第31条`、`test_同一地址多账号__第11条429`、`test_全站每小时101条`、`test_重复内容__409`、`test_导出含评论`、`test_删除__有回复留占位且清user_id`、`test_注销__署名不再出现`
- GREEN: 账号 1/20s、5/600s、30/86400s；IP 10/600s；全站 100/3600s；`erase_reader` 加评论与举报
- Verify: 上述三个测试文件 passed

### Task 13: 文章页评论区
- OpenSpec tasks: 6.3
- Proves: post-comments / 所有人可读、纯文本、只有登录读者能评论
- Files: Create `features/post-comments/{index.ts,Comments.tsx,LazyComments.tsx,CommentForm.tsx,draft.ts,*.test.tsx,comments.module.css}`、`e2e/post-comments.spec.ts`；Modify `app/posts/[slug]/page.tsx`、`messages.ts`
- Interfaces: `<LazyComments slug />`（接近视口才 `next/dynamic` 载入）；`draft.ts`：`saveDraft(slug, text)`、`takeDraft(slug): string`（`sessionStorage`，取出即删）
- RED: Vitest：`test_含标记的正文__原样文字无链接`、空/错状态、未登录链接、`test_登录过期__返回后内容还在`、各错误文案保留输入、`test_超长无空格串与昵称换行`。e2e：发表→审核中可见；320px、axe、键盘；沿用 post-reading 的脚本体积用例
- GREEN: 正文放文本节点，`white-space: pre-wrap; overflow-wrap: anywhere`；超过 10 行折叠为「展开」
- Verify: `make e2e E2E_ARGS="e2e/post-comments.spec.ts e2e/post-quality.spec.ts"` passed

### Task 14: 举报、审核与封禁接口
- OpenSpec tasks: 7.1
- Proves: comment-moderation / 全部五条
- Files: Create `interactions/{moderation_router,moderation_service,moderation_repository}.py`、`tests/integration/test_moderation.py`；Modify `comments_router.py`（举报）、`router.py`、生成物
- Interfaces: `POST /api/v1/me/comments/{id}/reports {reason:'spam'|'abuse'|'illegal'|'other'} -> 204`；`GET /api/v1/admin/comments?view=queue|hidden&page`；`POST /api/v1/admin/comments/{id}/{approve|hide|restore}`；`DELETE /api/v1/admin/comments/{id}`；`PUT /api/v1/admin/comments/{id}/author-block {hideAll: bool}`；`GET /api/v1/admin/blocked-readers`；`DELETE /api/v1/admin/blocked-readers/{readerId}`；`def moderator_scope(identity) -> str | None`（None = 全部；多作者第 1 批已上线时，非站长返回自己的账号，队列与操作按 `posts.user_id` 过滤，别人的 404；否则只放行站长）
- RED: `test_第三个举报__自动隐藏`、`test_同一账号重复举报只算一次`、`test_举报自己的评论__404`、`test_恢复后再被举报__保持公开`、`test_超过次数__第11次429`、`test_未登录401_普通读者403_响应无待审内容`、`test_通过__读者之后直发`、`test_隐藏带回复__占位`、`test_禁止并隐藏__再发403 commenting_blocked`、`test_解除__旧评论仍隐藏`、响应无账号编号
- GREEN: 审核路由沿用 `AuthorRoute`；处理即删该评论的举报行；记结构化日志（评论 id、动作）
- Verify: `uv run pytest tests/integration/test_moderation.py` passed

### Task 15: 审核页与整链路
- OpenSpec tasks: 7.2, 8.1
- Proves: comment-moderation / 审核队列只对有权者开放
- Files: Create `features/comment-moderation/{index.ts,Queue.tsx,Queue.test.tsx,moderation.module.css}`、`features/post-comments/ReportButton.tsx`、`app/write/comments/page.tsx`、`e2e/comment-moderation.spec.ts`；Modify `next.config.ts`（`frame-ancestors`）、写作页导航一个入口、`messages.ts`、`docs/baseline/prod.md` §3
- Interfaces: `<ModerationQueue />`
- RED: Vitest：空队列、读取失败、删除确认可取消、403/401 提示复用 `AuthNotice` 的文案、举报原因选择。e2e：读者发首条 → 主人在队列通过 → 匿名可见 → 另三人举报 → 隐藏 → 恢复
- GREEN: 受保护内容只在接口成功后渲染
- Verify: `make check && make e2e` → 全部通过，输出摘要记入 verification.md

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 2.1 | 3 |
| 2.2 | 4 |
| 3.1 | 5 |
| 3.2 | 6 |
| 4.1 | 7 |
| 4.2 | 8 |
| 5.1 | 9 |
| 5.2 | 10 |
| 5.3 | 10 |
| 6.1 | 11 |
| 6.2 | 12 |
| 6.3 | 13 |
| 7.1 | 14 |
| 7.2 | 15 |
| 8.1 | 15 |
