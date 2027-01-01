# Implementation Plan: update-guest-limits

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。步骤用 RED → GREEN → Verify → Commit。

Spec: openspec/changes/update-guest-limits/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 别人用得再多，站长和读者不受影响。

**Architecture:** 上限在 `core/quota/limits.py`；名额与频率是进程内计数，挂在 `app.state`。

**Tech Stack:** FastAPI、SQLAlchemy 2 异步、pytest、moto、Vitest。零新依赖，无迁移。

## Global Constraints

- 站长（`owner_id is None`）与代存通道：除「别人用满也不受影响」外，行为不变。
- 「检查和扣减必须是原子的，防止并发时超限（BR-11）」（arch.md §3）；「`repositories` 是**唯一**发 SQL 的地方。」
- 「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」
- 不记账号编号；后端新的中文提示登记进 `serverReasons.json`，中英文一起加。
- `add-post-review` 同时在改 `limits.py`、`admin_service.py`、`admin-api.ts`：只加自己的字段，后合并的一方解决冲突。
- 「**绿灯 = `make check` 通过。**」：整套由 GitHub 在草稿 PR 上跑。

## Tasks

### Task 1: 两个图片池子
- OpenSpec tasks: 1.1
- Proves: media / 上传上限；agent-drafts / 用量上限与半途失败
- Files: Modify `apps/api/app/core/quota/limits.py`、`content/media/{service,repositories}.py`；`content/inbox/service.py`（去掉不会再出现的 `site_full` 分支与对应用例）、`docs/agent-drafts.md`（「站点额度」去掉合计 5 GB）；Test `tests/integration/{test_media_upload,test_agent_drafts,test_agent_inbox}.py`
- Interfaces: `GUEST_IMAGE_BYTES = 3 * 1024**3`（代替 `SITE_IMAGE_BYTES`）；`stored_bytes_guests(session, *, deleted_after) -> int`（归属不为空）代替 `stored_bytes_all`；锁名 `media:owner`、`media:guests`
- RED: 别人合计 3 GB 满：甲 409 `site_full`、站长 201、代存「已保存」；两个人同时传最后一张恰有一个成功；退出后留下的图仍计入别人的池子。现有测试按旧的 5 GB 写，要跟着改：`test_media_upload.py` 用到 `_SITE_LIMIT` 的 4 处改成 3 GB，`test_上传上限__全站满了` 不再以站长为参数，拆成「别人的池子满了：甲 409、站长 201」和「站长自己的 2 GB 满了：站长 409、甲 201」；`test_agent_drafts.py` 里用 `SITE_IMAGE_BYTES` 的一处从「拒绝」改成「已保存」。
- GREEN: `_check_bytes` 先查本人，再只对非站长查合计。
- Verify: `uv run pytest tests/integration/test_media_upload.py tests/integration/test_agent_drafts.py tests/integration/test_agent_inbox.py`
- Commit: `feat(api): keep the site owner's image space apart from everyone else's`

### Task 2: 传图名额
- OpenSpec tasks: 1.2
- Proves: media / 别人传图不挡住站长
- Files: Modify `apps/api/app/content/media/router.py`、`app/main.py`；Create `app/core/quota/slots.py`；Test `tests/unit/test_upload_slots.py`、`tests/integration/test_media_in_flight.py`
- Interfaces: `class Slots(total: int | None)`，每个键同时 1 个：`def enter(key: str) -> bool`、`def leave(key: str) -> None`；`app.state.upload_slots = Slots(6)`；`app.state.image_work = asyncio.Semaphore(2)`（下文的 `working`）
- RED: 单元：同键第二个、第 7 个被拒，离开后可再进。真的经 uvicorn 发一个 5 MB 的上传，被拒时客户端读得到 429，不是断开。集成：`ObjectStorage.put` 换成等事件的假实现，占满 2 个处理、4 个等待后，站长上传与 `GET /api/v1/posts` 在 2 秒内返回；第 7 个 429；断开、存储报错、程序抛异常、任务被取消后名额归还，每种一条；请求体 60 秒没传完回 408 并归还（测试里把时限调短）。拒绝时日志里没有账号编号。写完后做两次反证并把输出记下：锁名临时改成同一个，「站长不排在别人后面」必须失败；临时去掉 `leave`，归还的用例必须失败；然后都改回来。
- GREEN: 站长不经过名额。别人：`enter` → 读请求体（`asyncio.timeout(60)`）→ `async with working` → `service.upload` → `finally leave`。`enter` 返回 False 时直接抛 429，不进 `try`，也不 `leave`：多还一次名额就会多放人进来。超时抛 408（新的领域异常，code `upload_timeout`），`upload_busy` 的 Retry-After 为 5。守卫自己的数据库会话此时已关闭。
- Verify: `uv run pytest tests/unit/test_upload_slots.py tests/integration/test_media_in_flight.py tests/integration/test_media_upload.py`
- Commit: `feat(api): let uploads of others never hold up the site owner`

### Task 3: 删除与恢复排队
- OpenSpec tasks: 1.3
- Proves: media / 别人删图不挡住站长
- Files: Create `apps/api/app/content/media/changes.py`（排队、时限与清理，design D12，Agent 自定）；Modify `apps/api/app/content/media/{router,service}.py`、`app/core/admin.py`（记下请求到达的时刻）、`app/main.py`；Test `tests/integration/{test_media_in_flight,test_media_library}.py`
- Interfaces: `app.state.image_change_slots = Slots(None)`；code `image_busy`（429，Retry-After 5）；code `image_change_timeout`（排队放弃 429，Retry-After 5；超过提交时限 503）；常量：排队 5 秒、提交时限 10 秒、停机等待 20 秒
- RED: 存储 `copy` 卡住，15 个作者的删除和恢复同时在途，站长上传、站长删除与 `GET /api/v1/posts` 在 2 秒内返回，且排队的那些没有占数据库连接；排队超时后放开名额，图还在、`deleted_at` 为空、仍能读；复制比提交时限慢时也一样；同一人第二个 429；出错、超时、取消后两种名额都归还；提交后清理卡住时，回答已经发出；提交之后的清理不会删掉刚恢复的文件；站长不受限。反证：去掉排队时「存储卡住」必须失败。
- GREEN: 非站长：`enter` → `asyncio.timeout(5)` 里拿 `working` → service。顺序必须是先排队再碰数据库。提交之前查时限；清理用 `BackgroundTasks` 和自己的会话，先拿 `working`，照旧重新锁行再看状态，出错只记类型。
- Verify: `uv run pytest tests/integration/test_media_in_flight.py tests/integration/test_media_library.py`
- Commit: `feat(api): let others' image deletes wait their turn or give up`

### Task 4: 新建与写请求上限
- OpenSpec tasks: 2.1、2.2
- Proves: post-authoring / 每天新建草稿的上限、写请求的频率上限
- Files: Modify `app/core/quota/limits.py`、`app/core/admin.py`、`app/main.py`、`content/{admin_service,repositories,admin_router}.py`、`content/media/router.py`、`apps/web/src/features/post-authoring/{serverReasons.json,messages.ts}`（登记中英文，Agent 自定）；Test `tests/integration/{test_admin_posts,test_admin_access,test_agent_drafts,test_media_in_flight}.py`
- Interfaces: `Limits.daily_drafts: int | None`（站长 None，其他 50）；`count_created_drafts_since(session, since, *, owner_id) -> int`；`app.state.write_rate = KeyedWindowCounter(120, 60)`；code `daily_draft_limit`、`too_fast`
- RED: 建、删 50 次后第 51 次 429；同一编号重发不计；并发两篇在 49 时一成一败；第 121 次写 429 带 Retry-After、读请求不受限、站长不受限；代存不受限。
- GREEN: 新建的检查接在现有 `_check_draft_limit` 旁，插入之后数；`created_at` 用拿到锁之后取的应用时间（design D7）。频率在 `require_author` 放行非站长的写请求之后计，并登记进 `app.state.account_counters`；被拒绝的请求不计，已注销的账号回 401 且计数器里没有它，写一条测试；守卫一次请求会跑两遍，只能计一次。两个写作路由组声明 429。
- Verify: `uv run pytest tests/integration/test_admin_posts.py tests/integration/test_admin_access.py tests/unit/test_reasons_registered.py`
- Commit: `feat(api): cap new drafts a day and writes a minute`

### Task 5: 页面提示
- OpenSpec tasks: 3.1、3.2
- Proves: 同 Task 2 至 4
- Files: Modify `apps/web/src/lib/admin-api.ts`、`features/post-authoring/{saveController,uploadQueue,reasons,messages}.ts`、`SaveStatus.tsx`、`serverReasons.json` 与测试；生成接口客户端
- Interfaces: `AdminFailure` 加 `{kind: 'daily_draft_limit'; limit}`、`{kind: 'too_fast'; seconds}`；上传失败 `{kind: 'refused', code: 'upload_busy'}`，不停掉后面的队列
- RED: 各自的中英文文字；两种超时各一条（后端回 408、页面自己等满 60 秒）：提示相同、打的字都在、点重试后成功；`too_fast` 与 `daily_draft_limit` 到时间前接着打字、切走页面、联网都不发请求，到时间后自动再保存且只排一次，存的是最新的字；作者点保存照发；离开页面后定时器不再触发；发布、上传、改资料、另存为新草稿写「操作太快，{n} 秒后再试」；`image_busy` 与放弃的删除写「没删成，请稍后再试」，恢复写「没恢复成，请稍后再试」；删除和恢复等 20 秒；Retry-After 为 0 时也至少等 1 秒；`too_fast` 停掉上传队列；`upload_busy` 后能点重试；备份还在。
- GREEN: 文案：「写得太快，{n} 秒后自动再保存」；其余见规格。
- 端到端：Create `apps/web/e2e/write-limits.spec.ts`，拦截接口回 429，390 与 1280 宽、中英文各看一遍提示，页面不横向溢出。
- Verify: `pnpm --dir apps/web exec vitest run src/lib src/features/post-authoring`；`make e2e E2E_ARGS="e2e/write-limits.spec.ts"`；`make api-contract`
- Commit: `feat(web): say which limit was reached`

### Task 6: 收尾
- OpenSpec tasks: 3.3
- Proves: 全部
- Files: Create `openspec/changes/update-guest-limits/verification.md`
- Interfaces: 无
- RED: 无新测试（验证任务）
- GREEN: 合最新 origin/main，重新生成接口客户端
- Verify: 草稿 PR 上的 `make check` 与 `make e2e`
- Commit: `docs(spec): record the evidence of update-guest-limits`

### Task 7: 退出和注销不被排队挡住
- OpenSpec tasks: 1.4
- Proves: media / 别人传图不挡住站长；author-data / 退出写作（退出时仍有写请求）、账号注销后处理作者内容（直接注销、处理失败、注销时仍有写请求）
- Files: Modify `apps/api/app/content/media/service.py`（`upload`）、`apps/api/app/content/author_data/router.py`（声明 429）、`apps/web/src/features/author-data/DataPanel.tsx`、接口客户端（`make api-client`）；Test `apps/api/tests/integration/`、`DataPanel.test.tsx`
- Interfaces: 不变。`remove_author`、注销通知、`/leave` 不加排队、名额或时限
- RED: 先写失败测试：别人的两个处理名额被卡住时，正在等 `media:guests` 的作者收到注销通知（退出同样）2 秒内 204；页面收到 `too_fast` 时写「操作太快，{n} 秒后再试」（中英文）
- 其余测试（真实数据库，会卡住的假存储）：没有在途请求的作者在 2 个处理中、其余排队（含删除和恢复）时收到注销通知，2 秒内 204、内容清掉、名额数前后不变；排队等名额的作者同样 2 秒内 204，之后那张图 401（退出为 403 `not_author`）、什么都没存、名额归还；本人图片正卡在存储时通知不先回 2xx，存储返回后才 204 且内容清掉；清理中途出错不是 2xx、什么都没改、再发成功；提交之后的清扫在名额全占时也能移走文件且不占名额；注销提交后 `write_rate` 里没有该账号
- 反证: 让清理先拿 `image_work`，第一条必须失败，改回
- GREEN: 把 `hold_membership` 挪到两把锁之后、第一次查图片之前
- Verify: 相关后端集成、`DataPanel.test.tsx`、ruff、mypy、tsc、eslint、prettier
- Commit: `fix(api): ...`、`fix(web): ...`

### Task 8: 同时进行的写请求上限
- OpenSpec tasks: 2.3
- Proves: post-authoring / 同时进行的写请求上限
- Files: Create `app/core/places.py`；Modify `app/core/quota/slots.py`、`app/core/{admin,readers/__init__}.py`、`app/core/writers/repositories.py`、`app/core/db/session.py`、`app/main.py`、`content/media/{router,service}.py`、`content/author_data/router.py`、`content/interactions/data_router.py`；页面 `DataPanel.tsx`、`admin-api.ts`、`messages.ts`、`serverReasons.json`；Test `tests/unit/test_write_places.py`、`tests/integration/test_account_places.py`、`DataPanel.test.tsx`
- Interfaces: `class Places(per_key, total, *, wait_seconds)`：`async enter(key) -> bool`、`leave(key)`；`app.state.write_places = Places(3, 4, wait_seconds=5)`；`app.state.leave_slots = Slots(None)`；code `leave_busy`
- RED: 规格三个场景；怎样结束都归还（成功、被拒绝、出错、被取消）；站长与注销通知不受限；本人一直在传图和删图时注销也轮得到
- GREEN: design D16、D17
- 反证: 放开名额、去掉先来先得、去掉退出的名额、不归还，各自的测试必须失败，改回
- Verify: 后端整套、网页整套、`make api-contract`
- Commit: `feat(api): bound the writes one account and all accounts have under way`

### Task 9: 请求体先收完再处理
- OpenSpec tasks: 2.4
- Proves: post-authoring / 请求体先收完再处理
- Files: Create `app/core/bodies.py`；Modify `app/core/{admin,places}.py`、`app/core/readers/__init__.py`、`app/main.py`、`content/{admin_router.py,author_data/router.py}`；页面 `lib/{admin-api,reader-api}.ts`；Test `tests/integration/test_request_bodies.py`、`test_account_places.py`、`test_media_upload.py`
- Interfaces: `run_write(request, account, guard, handler, *, arrived, body_limit)`；`app.state.body_places = Places(3, 16, wait_seconds=5)`；code `request_timeout`（408）
- RED: 规格三个场景；接收之前就拒绝的不读请求体；没写长度的超过上限就停；每个账号与合计的上限；等的时间算进时限；断开、超时、取消后归还；退出与注销不受影响
- 补测试: 归还名额时已经放开连接；删图后的清理先锁名单行；退出后留下的图用真正写进库的标记
- GREEN: design D18
- 反证: 上面两条补的测试与各上限，去掉对应的代码必须失败，改回
- Verify: 后端整套、网页整套、`make api-contract`
- Commit: `fix(api): receive a write whole before it takes a place`

## Review Focus

1. 有没有哪条路让站长的上传或公开页面等别人。
2. 名额在出错、断开、超时时都归还。
3. 两个池子在并发下不超。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 1.3 | 3 |
| 2.1、2.2 | 4 |
| 3.1、3.2 | 5 |
| 3.3 | 6 |
| 1.4 | 7 |
| 2.3 | 8 |
| 2.4 | 9 |
