# Implementation Plan: add-post-reactions

Spec: openspec/changes/add-post-reactions/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 点赞、收藏、读者数据与注销清除。
**Architecture:** 现有单体内加 `app/content/interactions/`；限流在后端进程内；不新增云资源。
**Tech Stack:** FastAPI、SQLAlchemy 异步、Alembic、PostgreSQL 16、Next.js 16、React 19。零新依赖。

> 由 add-post-interactions 按批拆出；Task 编号沿用拆分前。开工前确认 design.md 的上线门禁。

> **执行修订（2026-12-31）**：开工前评审后的取舍见 design.md「规划评审（实施前）」（D46–D52），与下文冲突时以它为准。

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
- 本批新增的限流计数器登记进 add-post-views 的定时清除（`expire(now)`）。
- 读不建资料（design D33）：GET 不调 `ensure_reader`、不写库；昵称只在点赞、收藏（含取消）、评论、举报时更新（design D7）；GET、导出都不更新；取消操作不建行。
- `erase_reader` 只删本规划的表，不删多作者第 4 批的文章举报；该表存在时导出含本人写的内容、时间、处理结果（design D34）。
- 点赞收藏开关 `REACTIONS_ENABLED` 默认 `false`（design D31）：Task 7 先写 `test_默认关闭__404且不写库`，Task 8 写默认关闭时不显示控件；其余测试与 e2e 显式打开；`deploy/` 模板不设它。
- 迁移文件名日期与序号取实施当天和当时的单一迁移头（下文写作 `..._post_view_counts` 等后缀，序号不预定）。

所有后端命令在 `apps/api` 下执行。提交用 Conventional Commits。

- 阅读量上线后文章页首屏脚本实测 150,870 B（gzip），上限 153,600，只余 2,730 B：本批新组件必须按需加载。

## Review Focus

1. 连点点赞或网络慢时点两次：最终状态与最后一次点击一致（Task 8）。

## Tasks

### Task 5: 读者鉴权与读者表
- OpenSpec tasks: 3.1
- Proves: integration-curryxu / 三条改动需求；reader-data / 只公开昵称
- Files: Create `apps/api/app/core/reader.py`、`app/content/interactions/{reader_repository,reader_service}.py`、迁移 `*_readers.py`、`tests/integration/test_reader_auth.py`、`tests/integration/reader_client.py`；Modify `app/core/problem.py`（`/api/v1/me/` 同样 `private, no-store`）、`interactions/models.py`、`tests/integration/test_credential_privacy.py`
- Interfaces: `Identity` 增 `nickname: str | None`、`nickname_rev: int`；`async def require_reader(request) -> Identity`（401 `unauthenticated`；非 GET 的 Origin 不符 403 `origin_not_allowed`；已在 `deleted_accounts` 401）；`class ReaderRoute(APIRoute)`（读请求体前鉴权；体 > 16384 字节 413）；`async def find_reader(identity) -> Reader | None`（只读；GET 只用它）；`async def refresh_nickname(reader, identity)`（只更新已有行，只在点赞、收藏、评论、举报及其取消中调用）；`async def ensure_reader(identity) -> Reader`（只在写操作中调用）（`id: UUID, user_id: str, nickname: str | None, nickname_rev: int, trusted_at, blocked_at`）
- RED: `test_读者接口不要求两步验证`、`test_读者接口的响应不被缓存`、`test_跨站写请求__403`、`test_改昵称后__按修改次数更新`（直接调 `refresh_nickname`：旧次数不覆盖新昵称）、`test_昵称清洗`（去首尾空白与 Unicode 控制字符，空则当作没有，超过 40 字截断）、`test_读者操作的日志__无账号编号`、`test_只读不建读者资料__GET后没有任何行`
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
- RED: `test_点赞与取消__总数3到4到3`、`test_重复请求__数不变`、`test_直接调用接口__401且无写入且存在与否相同`、`test_别人看不到`、`test_下线的文章__不在列表且标题不出现`、`test_超过每分钟次数__429`、`test_超过24小时500次`、`test_只打开页面__取点赞状态与收藏列表后readers为空`、`test_第一次写操作__建一行`、`test_改昵称后_只打开我的页__署名不变`（新昵称令牌 GET /me 各接口后 `readers.nickname` 仍是旧值）、`test_改昵称后_写操作之后__署名更新`（点赞与收藏各一次后为新值）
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

### Task 10: 注销清理登记与基线
- OpenSpec tasks: 5.2, 5.3
- Proves: reader-data / 账号注销后清除数据
- 前置: `add-account-events` 已合并并上线（接收接口、事件令牌校验由它提供，本任务不建、不改）。登记：`app.state.account_cleanups.append(async (session, account_id) -> None)`，不自己提交、可重复执行，`deleted_accounts` 用 `ON CONFLICT DO NOTHING`，异常与日志不带账号编号（design「发布与回滚顺序」，按合并后的代码核对）
- Files: Create `interactions/cleanup.py`、`tests/integration/test_reader_erasure.py`、迁移 `*_deleted_accounts.py`；Modify `interactions/reader_repository.py`、`app/core/reader.py`、`main.py`（每天清理任务）、`add-account-events` 的清理登记处、`docs/baseline/arch.md` §7、`docs/baseline/prod.md` §3
- Interfaces: 表 `deleted_accounts(user_id pk, created_at, updated_at)`，不加别的列（design D37）；登记一个处理函数，同一事务里 `erase_reader(keep_block=False)` 并插 `deleted_accounts`；`async def purge_deleted_accounts(session, now) -> int`（删 1 天前的行）
- RED: `test_收到通知__数据全部消失含封禁`、`test_重复通知__204且日志无账号编号`、`test_旧凭据再写入__401`、`test_注销标记只存账号编号和时间__表的列恰为三个`、`test_不满一天__清理不删`（23 小时）、`test_超过一天__清理删除`（25 小时）
- 清理任务: `cleanup.py` 提供 `async def run_cleanup(sessions) -> None`（清一次、`asyncio.sleep(86400)`，异常记日志后继续），在 `main.py` lifespan 里 `create_task`、退出时取消
- Verify: `uv run pytest tests/integration/test_reader_erasure.py` passed；批末 `make check && make e2e`

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 3.1 | 5 |
| 3.2 | 6 |
| 4.0 | 7 |
| 4.1 | 7 |
| 4.2 | 8 |
| 5.1 | 9 |
| 5.2 | 10 |
| 5.3 | 10 |
