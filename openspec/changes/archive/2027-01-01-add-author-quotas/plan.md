# Implementation Plan: add-author-quotas

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。步骤用 RED → GREEN → Verify → Commit。

Spec: openspec/changes/add-author-quotas/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 一个作者用不掉别人的额度。

**Architecture:** 限额常量放 `core/quota`，按是否站长取；计数查询带归属。

**Tech Stack:** FastAPI、SQLAlchemy 2 异步、Alembic、Next.js 16 / React 19、pytest、Vitest、Playwright。零新依赖。

## 实施前置与占位符

本分支从依赖分支 `feature/add-post-ownership`（草稿 PR #26，f715630）切出；依赖合并后并入 main 再跑全套。

路径与函数名按 2026-12-31 的 main、语言与分享分支和前序批次的计划写；apply 前用 `/openspec-update-change` 按合入后的代码核对。后端测试命令在 `apps/api` 下运行；测试账号沿用 `tests/integration/admin_client.py`（`AUTHOR` 站长、`STRANGER`，第 1 批加的 `WRITER`、`WRITER_B`、`add_writer`）。

## Global Constraints

- 「**绿灯 = `make check` 通过。**」（arch.md §2）；端到端用 `make e2e`。全量命令排队执行：`lockf -k -t 3600 /tmp/curryxu-full-check.lock <命令>`。
- 「`repositories` 是**唯一**发 SQL 的地方。」「`core` 不得依赖 `content`」（arch.md §3）
- 「迁移必须向前兼容」「已应用的迁移文件不得修改」（arch.md §3）
- 「**不记录密码、令牌、手机号、证件号与完整请求体**」（arch.md §4）；本计划另外不记账号编号、不新增应用日志。
- 「strict」「禁止 `any`」；前端接口调用经生成客户端（arch.md §3、§4）
- 「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」（arch.md §5、sdd-standard §4）
- 「组件里**禁止写死**色值、字号、间距、圆角」；320px 无横向滚动；可点击元素移动端 44×44（docs/baseline/design.md §2.1、§7、§8）
- 界面文案一律 `zh`、`en` 两套（`messages.test.ts` 守住键与占位符）；后端新中文句子登记进 `features/post-authoring/serverReasons.json`，凡改后端句子的 Task 同时跑 `uv run pytest tests/unit/test_reasons_registered.py` 与 `reasons.test.ts`。
- 每个 Task：先写失败测试并确认按预期失败，再写最小实现（sdd-standard §4）。

## Review Focus

1. 接近上限时并发多个上传或发布，任何组合都不超（Task 1、3）。
2. 上海时间 23:59 与 00:00 两侧的计数（Task 1、3）。
3. 达到 100 篇后保存已有草稿仍成功（Task 2）。
4. 删除图片后 30 天内总量仍计（Task 1）。
5. 超限时编辑页输入与备份不丢（Task 4）。

## Tasks

### Task 1: 图片按账号限额
- OpenSpec tasks: 1.1、1.2
- Proves: media / 上传上限、图片页只显示自己的用量
- Files: Create `apps/api/app/core/quota/limits.py`；Modify `app/content/media/{repositories,service}.py`、`apps/web/src/features/post-authoring/{usage.ts,messages.ts,reasons.ts}`；Test `tests/integration/test_media_upload.py`、`test_media_library.py`、`test_agent_drafts.py`、`usage.test.ts`
- Interfaces: `@dataclass(frozen=True) class Limits: daily_images: int; image_bytes: int; drafts: int | None; daily_publishes: int | None`；`def limits_for(*, is_owner: bool) -> Limits`（站长 50 / 2 GiB / None / None，其他 20 / 200 MiB / 100 / 5）；`SITE_IMAGE_BYTES = 5 * 1024**3`；仓储 `count_created_since(session, since, *, owner_id)`、`stored_bytes(session, *, deleted_after, owner_id)`、`stored_bytes_all(session, *, deleted_after)`
- RED: `test_上传上限__受邀作者的上限`、`__受邀作者总量`、`__全站满了`（409 `site_full`，正文只有固定句子）、`图片页只显示自己的用量__各看各的`、`__代存计入站长`；原有两场景照过。预期失败：甲的第 21 张返回 201。
- GREEN: `MediaService` 用 `limits_for(is_owner=self.owner_id is None)`；`upload` 与 `room_for` 同时查个人与全站；沿用锁 `media`。文案里的上限用 `size_text(limit)`。
- 评审补充: `content/inbox/service.py` 的 `DraftStore.store` 与 `storage_full` 一样接住 `site_full`，回执走 `_over_limit`；加代存用例。
- 规划评审（C1、D11）: 上限文字整 GB 写「2 GB」（现有站长句子一字不变）、否则写 MB；`storage_full.params` 加 `limitBytes`；前端 `messages.ts`、`reasons.ts`、`usage.ts`、`ImageLibrary.tsx`、`serverReasons.json` 去掉写死的 GB，`site_full` 进 `REFUSALS` 与双语文案；改到的测试含 `reasons.test.ts`、`usage.test.ts`、`ImagePanel.test.tsx`、图片页测试。`test_agent_drafts.py` 引用的 `TOTAL_LIMIT_BYTES` 一起改，并加「全站满了」用例。
- Verify: `uv run pytest tests/integration/test_media_upload.py tests/integration/test_media_library.py tests/integration/test_agent_drafts.py tests/unit`；`pnpm --dir apps/web exec vitest run src/features/post-authoring`
- Commit: `feat(api): give each writer their own image allowance`

### Task 2: 草稿上限
- OpenSpec tasks: 2.1
- Proves: post-authoring / 草稿数量上限
- Files: Modify `app/content/{repositories,admin_service}.py`、`features/post-authoring/{saveController.ts,reasons.ts,messages.ts,serverReasons.json}`；Test `tests/integration/test_admin_posts.py`、`saveController.test.ts`
- Interfaces: `async def count_drafts(session, *, owner_id: str) -> int`（工作稿未删且无 `posts` 行）；`ConflictError(..., extra={"code": "draft_limit"})`
- RED: `test_草稿数量上限__到达上限`、`__删一篇后与站长`；并发新建两篇在 99 时一成一败；前端：409 `draft_limit` 显示「草稿已达 100 篇，删掉一些再建」且备份保留、不无限重试。
- GREEN: `create` 里非站长先 `lock_quota(session, f"posts:{owner_id}")`，插入后数草稿；本次确实新建且数目 > 100 时回滚并抛错。重发同一编号返回 200、已删编号 410、别人的编号 `id_in_use`，各加用例。
- 规划评审（C3、D13、D14）: `params={"limit": 100}`；`SaveStatus.tsx` 的 `reason()` 加分支（双语）；`draft_limit` 进 `STOPS_AUTOSAVE`；测「保存」与「从未建成就点发布」两条路。
- 评审补充: `apps/web/src/lib/admin-api.ts` 的 `classify` 增 409 `draft_limit` → `{kind: "draft_limit"}`，否则页面只显示通用错误。
- Verify: `uv run pytest tests/integration/test_admin_posts.py`；`pnpm --dir apps/web exec vitest run src/features/post-authoring`
- Commit: `feat: cap how many drafts an invited writer keeps`

### Task 3: 每日发布上限
- OpenSpec tasks: 2.2
- Proves: post-authoring / 每日发布上限
- Files: Modify `app/content/{repositories,admin_service}.py`、`features/post-authoring/{Actions.tsx,reasons.ts,messages.ts}`；Test `tests/integration/test_admin_publish.py`、`Actions.test.tsx`
- Interfaces: `async def count_first_published_since(session, since: datetime, *, owner_id: str) -> int`；`TooManyRequestsError(..., seconds_to_next_day(now), extra={"code": "daily_publish_limit"})`
- RED: `test_每日发布上限__第六篇`、`__更新不计数与并发`；前端显示「今天已发布 5 篇，明天 00:00 后恢复」。
- GREEN: 只在该文没有 `posts` 行（首次发布）时，锁 `posts:{owner_id}` 后计数，`since=day_start(now)`。
- 评审补充: `classify` 增 429 `daily_publish_limit` → `{kind: "daily_publish_limit"}`。
- 规划评审（C2、C3、S1–S3、D10、D14）: `AdminService` 注入时钟（`admin_router._service` 与 `inbox/service.py` 的 `_admin`）；受邀作者首次发布在锁后取 `now`，计数与写 `published_at`、`updated_at` 用它，站长不变。首次发布判定 `post is None or post.published_at is None`；计数不按状态过滤。`params={"limit": 5}`；发布路由声明 429；`SaveStatus.tsx` 加分支；该提示不被之后的自动保存清掉。测 23:59 与 00:00 两侧。
- Verify: `uv run pytest tests/integration/test_admin_publish.py`；Vitest 同上
- Commit: `feat: cap daily publishing for invited writers`

### Task 4: 额度接口与写作页
- OpenSpec tasks: 3.1、3.2
- Proves: post-authoring / 写作页显示我的额度
- Files: Modify `app/content/{admin_router,admin_schemas,admin_service}.py`、`features/post-authoring/PostTable.tsx`、`lib/admin-api.ts`；Create `features/post-authoring/{QuotaCard.tsx,QuotaCard.test.tsx}`、`e2e/write-quota.spec.ts`；生成 `apps/api/openapi.json`、`apps/web/src/lib/api-client/`（`make api-client`）；Test `tests/integration/test_admin_ownership.py`
- Interfaces: `GET /api/v1/admin/quota -> {isOwner: bool, imageBytes, imageBytesLimit, uploadsToday, uploadsLimit, drafts, draftsLimit: int | null, publishedToday, publishesLimit: int | null}`
- RED: 接口各看各的（`ISOLATION_CASES` 加一项）；`写作页显示我的额度 显示与提示`（「24 / 200 MB」「16 / 20 张」加提示，进度条有可读名称与数值）、`额度读取失败`；站长不渲染卡片。
- GREEN: 阈值沿用 `>= limit * 0.8`；进度条用 `<progress>` 加文字，样式用令牌写在 `write.module.css`。
- 规划评审（W4、W5、D15）: `PostTable.tsx` 用 `api.me()`，只有 `isOwner === false` 才请求和渲染；`e2e/seed.ts` 加受邀作者名单的种子与清理；加一条英文 Vitest。
- Verify: `uv run pytest tests/integration/test_admin_ownership.py && make -C ../.. api-contract`；`make e2e E2E_ARGS="e2e/write-quota.spec.ts"`
- Commit: `feat(web): show a writer their allowance`

### Task 5: 全量验证
- OpenSpec tasks: 3.3
- Proves: 全部
- Files: 无
- Interfaces: 无
- RED: 无新测试
- GREEN: —
- Verify: 仓库根 `make check` 与 `make e2e` 通过，命令、结果、SHA 写入 verification.md
- Commit: `test: verify writer allowances end to end`

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1、1.2 | 1 |
| 2.1 | 2 |
| 2.2 | 3 |
| 3.1、3.2 | 4 |
| 3.3 | 5 |
