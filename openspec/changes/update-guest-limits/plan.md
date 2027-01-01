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
- Files: Modify `apps/api/app/core/quota/limits.py`、`content/media/{service,repositories}.py`；Test `tests/integration/{test_media_upload,test_agent_drafts,test_agent_inbox}.py`
- Interfaces: `GUEST_IMAGE_BYTES = 3 * 1024**3`（代替 `SITE_IMAGE_BYTES`）；`stored_bytes_guests(session, *, deleted_after) -> int`（归属不为空）代替 `stored_bytes_all`；锁名 `media:owner`、`media:guests`
- RED: 别人合计 3 GB 满：甲 409 `site_full`、站长 201、代存「已保存」；两个人同时传最后一张恰有一个成功；退出后留下的图仍计入别人的池子。现有测试按旧的 5 GB 写，要跟着改：`test_media_upload.py` 用到 `_SITE_LIMIT` 的 4 处改成 3 GB，`test_上传上限__全站满了` 不再以站长为参数，拆成「别人的池子满了：甲 409、站长 201」和「站长自己的 2 GB 满了：站长 409、甲 201」；`test_agent_drafts.py` 里用 `SITE_IMAGE_BYTES` 的一处从「拒绝」改成「已保存」。
- GREEN: `_check_bytes` 先查本人，再只对非站长查合计。
- Verify: `uv run pytest tests/integration/test_media_upload.py tests/integration/test_agent_drafts.py tests/integration/test_agent_inbox.py`
- Commit: `feat(api): keep the site owner's image space apart from everyone else's`

### Task 2: 传图名额
- OpenSpec tasks: 1.2
- Proves: media / 别人传图不挡住站长
- Files: Modify `apps/api/app/content/media/router.py`、`app/main.py`；Create `app/core/quota/slots.py`；Test `tests/unit/test_upload_slots.py`、`tests/integration/test_media_in_flight.py`
- Interfaces: `class UploadSlots(per_key: int = 1, total: int = 6, working: int = 2)`：`def enter(key: str) -> bool`、`def leave(key: str) -> None`、`working: asyncio.Semaphore`；`app.state.upload_slots`
- RED: 单元：同键第二个、第 7 个被拒，离开后可再进。集成：`ObjectStorage.put` 换成等事件的假实现，占满 2 个处理、4 个等待后，站长上传与 `GET /api/v1/posts` 在 2 秒内返回；第 7 个 429；断开后名额归还；请求体 60 秒没传完归还。
- GREEN: 站长不经过名额。别人：`enter` → 读请求体（`asyncio.timeout(60)`）→ `async with working` → `service.upload` → `finally leave`。`enter` 返回 False 时直接抛 429，不进 `try`，也不 `leave`：多还一次名额就会多放人进来。守卫自己的数据库会话此时已关闭。
- Verify: `uv run pytest tests/unit/test_upload_slots.py tests/integration/test_media_in_flight.py tests/integration/test_media_upload.py`
- Commit: `feat(api): let uploads of others never hold up the site owner`

### Task 3: 新建与写请求上限
- OpenSpec tasks: 2.1、2.2
- Proves: post-authoring / 每天新建草稿的上限、写请求的频率上限
- Files: Modify `app/core/quota/limits.py`、`app/core/admin.py`、`app/main.py`、`content/{admin_service,repositories}.py`；Test `tests/integration/{test_admin_posts,test_admin_access}.py`
- Interfaces: `Limits.daily_drafts: int | None`（站长 None，其他 50）；`count_created_drafts_since(session, since, *, owner_id) -> int`；`app.state.write_rate = KeyedWindowCounter(120, 60)`；code `daily_draft_limit`、`too_fast`
- RED: 建、删 50 次后第 51 次 429；同一编号重发不计；并发两篇在 49 时一成一败；第 121 次写 429 带 Retry-After、读请求不受限、站长不受限；代存不受限。
- GREEN: 新建的检查接在现有 `_check_draft_limit` 旁，插入之后数；频率在 `require_author` 放行非站长的写请求之后计。
- Verify: `uv run pytest tests/integration/test_admin_posts.py tests/integration/test_admin_access.py tests/unit/test_reasons_registered.py`
- Commit: `feat(api): cap new drafts a day and writes a minute`

### Task 4: 页面提示
- OpenSpec tasks: 3.1
- Proves: 同 Task 2、3
- Files: Modify `apps/web/src/lib/admin-api.ts`、`features/post-authoring/{saveController,uploadQueue,reasons,messages}.ts`、`SaveStatus.tsx`、`serverReasons.json` 与测试；生成接口客户端
- Interfaces: `AdminFailure` 加 `{kind: 'daily_draft_limit'; limit}`、`{kind: 'too_fast'; seconds}`；上传失败 `{kind: 'refused', code: 'upload_busy'}`，不停掉后面的队列
- RED: 各自的中英文文字；`too_fast` 到时间后自动再保存且只排一次；`upload_busy` 后能点重试；备份还在。
- GREEN: 文案：「写得太快，{n} 秒后自动再保存」；其余见规格。
- Verify: `pnpm --dir apps/web exec vitest run src/lib src/features/post-authoring`；`make api-contract`
- Commit: `feat(web): say which limit was reached`

### Task 5: 收尾
- OpenSpec tasks: 3.2
- Proves: 全部
- Files: Create `openspec/changes/update-guest-limits/verification.md`
- Interfaces: 无
- RED: 无新测试（验证任务）
- GREEN: 合最新 origin/main，重新生成接口客户端
- Verify: 草稿 PR 上的 `make check` 与 `make e2e`
- Commit: `docs(spec): record the evidence of update-guest-limits`

## Review Focus

1. 有没有哪条路让站长的上传或公开页面等别人。
2. 名额在出错、断开、超时时都归还。
3. 两个池子在并发下不超。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 2.1、2.2 | 3 |
| 3.1 | 4 |
| 3.2 | 5 |
