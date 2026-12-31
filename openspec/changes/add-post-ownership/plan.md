# Implementation Plan: add-post-ownership

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。

Spec: openspec/changes/add-post-ownership/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 写作接口能安全地服务多个账号，对站长行为不变。

**Architecture:** 三张表加可空 `user_id`（空 = 站长）；`core` 放作者名单与归属条件；鉴权得出 `Writer`，归属作为必传参数传到每个写作侧查询。

**Tech Stack:** FastAPI、SQLAlchemy 2 异步、Alembic、Next.js 16 / React 19、pytest、Vitest。零新依赖。

## 实施前置与占位符

`add-post-language` 先合入 main（它占迁移 `0010`，并改了本计划涉及的文件）；实施时按合入后的代码做，它新增的查询与字段同样要带归属。

迁移编号（apply 时按单一迁移头 `0010` 填定，Agent 自定）：`revision = "0011"`，`down_revision = "0010"`。

## Global Constraints

- 「**绿灯 = `make check` 通过。**」（arch.md §2）
- 「`repositories` 是**唯一**发 SQL 的地方。」「`core` 不得依赖 `content`」（arch.md §3）
- 「迁移必须向前兼容…先「扩展」（加列、加表，旧代码仍可运行）」「已应用的迁移文件不得修改」（arch.md §3）
- 「**不记录密码、令牌、手机号、证件号与完整请求体**」（arch.md §4）；本计划另外不记账号编号。
- 「strict」「禁止 `any`」（arch.md §4）
- 「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」（arch.md §5、sdd-standard §4）
- 「**访问他人的数据时显示与 404 相同的页面**，不泄露它是否存在」（docs/baseline/design.md §6）
- 每个 Task：先写失败测试并确认按预期失败，再写最小实现（sdd-standard §4）。

后端测试命令在 `apps/api` 下运行；测试账号沿用 `tests/integration/admin_client.py` 的 `AUTHOR`（站长）、`STRANGER`。新增常量 `WRITER = "900000000789"`、`WRITER_B = "900000000790"`。

## Review Focus

1. 作者编辑到一半被移出名单：下一次保存得 403 `not_author`，内容仍在本人 scope 的备份里（Task 2、9）。
2. 以后新增一条写作接口忘了按归属过滤：登记测试必须失败（Task 7）。
3. 名单查询时数据库不可用：应报服务错误，不能当成 `not_author`，更不能放行（Task 2）。
4. 站长账号编号同时出现在 `authors` 表：仍按站长处理，看到原有内容（Task 2）。
5. 直接写进库、没有工作稿的旧文章引用了站长图片：站长图片页仍列出该引用（Task 6）。

## Tasks

### Task 1: 归属列与作者名单表
- OpenSpec tasks: 1.1
- Proves: post-authoring / 写作接口只对作者开放（数据基础）
- Files: Create `apps/api/alembic/versions/20261231_0011_ownership.py`、`apps/api/app/core/writers/{__init__,models,repositories}.py`、`apps/api/app/core/db/ownership.py`；Modify `apps/api/app/models.py`、`app/content/models.py`、`app/content/media/models.py`；Test `tests/integration/test_migrations.py`、`tests/integration/test_post_schema.py`
- Interfaces:
  - `class AuthorAccount(TimestampMixin, Base)`：表 `authors`，`user_id: Mapped[str]` 主键
  - `async def is_listed(session: AsyncSession, user_id: str) -> bool`
  - `def owned_by(column: ColumnElement[str | None], owner_id: str | None) -> ColumnElement[bool]`（`None` → `IS NULL`）
  - `Post.user_id`、`PostWorkingCopy.user_id`、`Media.user_id`：`Mapped[str | None]`，各有索引 `ix_<表>_user_id`
- RED: `test_写作接口只对作者开放__迁移后旧行归站长`：升级到 `0010`，插入一篇文章、工作稿、图片，升级到 head；断言三行 `user_id IS NULL`、表 `authors` 存在、三个索引存在、`alembic heads` 只有一个。预期失败：没有该列。
- GREEN: `revision = "0011"`，`down_revision = "0010"`；只 `add_column`（nullable，无默认）、`create_index`、`create_table`；`downgrade` 反向。
- Verify: `uv run pytest tests/integration/test_migrations.py tests/integration/test_post_schema.py` 全过。
- Commit: `feat(api): record who owns each post and image`

### Task 2: 判定作者并带出归属
- OpenSpec tasks: 1.2
- Proves: post-authoring / 写作接口只对作者开放（全部场景）
- Files: Modify `apps/api/app/core/admin.py`；Test `tests/integration/test_admin_access.py`、`tests/integration/admin_client.py`（加常量与 `add_writer(session, user_id)`）
- Interfaces:
  - `@dataclass(frozen=True) class Writer: owner_id: str | None`，属性 `is_owner: bool`
  - `async def require_author(request: Request) -> None`（签名不变，成功时设 `request.state.writer`）
  - `def current_writer(request: Request) -> Writer`
- RED:
  - `test_写作接口只对作者开放__名单里的作者`：`add_writer(WRITER)` 后 `GET /api/v1/admin/posts` 为 200；删行后 403 `not_author`。
  - `test_写作接口只对作者开放__站长也在名单里仍是站长`：`add_writer(AUTHOR)`，库里有一篇 `user_id` 为空的草稿，站长列表 `total == 1`。
  - `test_写作接口只对作者开放__没配置站长时名单里的账号也拒绝`：`author=None`，403 `not_author`。
  - `test_写作接口只对作者开放__名单查询失败不放行`：把 `is_listed` 打桩为抛 `OperationalError`，`WRITER` 请求得 5xx，`code != "not_author"`。
  - 预期失败：第一条得 403。
- GREEN: 顺序为来源 → 令牌 → `mfa` → 站长编号未配置则拒绝 → 与站长编号相同则 `Writer(None)`（不查库）→ 否则用 `request.app.state.session_factory` 开一次会话调 `is_listed`，在则 `Writer(sub)`，否则 `not_author`。
- Verify: `uv run pytest tests/integration/test_admin_access.py tests/unit/test_auth.py tests/unit/test_layering.py`
- Commit: `feat(api): admit listed writers to the authoring API`

### Task 3: 文章列表、读取、新建、标签按归属
- OpenSpec tasks: 2.1、2.3
- Proves: post-authoring / 文章管理列表、别人的文章按不存在处理（用别人的编号新建）、标签建议只来自自己的文章
- Files: Modify `app/content/repositories.py`、`admin_service.py`、`admin_router.py`、`inbox/service.py`（只为构造参数传 `None`）；Test Create `tests/integration/test_admin_ownership.py`；Modify 现有构造 `AdminService` 的测试
- Interfaces:
  - `AdminService(session, *, public_site_url: str, owner_id: str | None)`（无默认值）
  - 仓储加必传关键字参数 `owner_id: str | None`：`count_working_copies`、`list_working_copies`、`list_draft_addresses`、`list_used_tags`、`find_working_copy`、`lock_working_copy`、`insert_working_copy`
  - `async def working_copy_exists(session, post_id) -> bool`（不分归属，只给 Task 5 用）
  - 本任务改了签名的调用处一并改掉，含 `inbox/service.py` 里直接调仓储的 `find_working_copy`（两处）与 `list_draft_addresses`，以及 `replace_drafts`；代存传 `None`。`mypy` 必须通过。
- RED:
  - `test_文章管理列表__只列自己的`：站长 2 篇、`WRITER` 1 篇，各自 `total` 为 2 与 1，编号集合不相交。
  - `test_别人的文章按不存在处理__用别人的编号新建`：409、`code == "id_in_use"`，响应正文不含原标题；原行不变。
  - `test_标签建议只来自自己的文章__各看各的`：分别得 `["后端"]`、`["摄影"]`；`__还没写过`：`[]`。
  - 预期失败：列表返回 3 篇。
- GREEN: 查询条件用 `owned_by`；`insert_working_copy` 写 `user_id`；`create` 插入后按归属读：读不到（别人的，含别人删掉的草稿）抛 `ConflictError("该编号已被使用", extra={"code": "id_in_use"})`，读到且已删除仍抛现有的 `GoneError`（410 `post_deleted`）；路由 `_service` 取 `current_writer(request).owner_id`。
- Verify: `uv run pytest tests/integration/test_admin_ownership.py tests/integration/test_admin_posts.py`
- Commit: `feat(api): list and create only one's own posts`

### Task 4: 写操作只作用于自己的文章
- OpenSpec tasks: 2.2
- Proves: post-authoring / 别人的文章按不存在处理（读和改别人的草稿）
- Files: Modify `app/content/admin_service.py`、`repositories.py`（`insert_post` 写 `user_id`）；Test `tests/integration/test_admin_ownership.py`
- Interfaces: Consumes Task 3 的带归属 `lock_working_copy`、`find_working_copy`；`insert_post(session, post_id, **content)` 的 `content` 含 `user_id=owner_id`
- RED: `test_别人的文章按不存在处理__读和改别人的草稿`：参数化 `get/save/publish/unpublish/discard/delete` × 操作者 `WRITER_B`、站长；每个响应的状态与正文等于同样请求打随机 UUID 的结果（404）；之后 `WRITER` 读到的版本、标题、正文与操作前相同。另 `test_别人的文章按不存在处理__发布写入归属`：`WRITER` 发布后 `posts.user_id == WRITER`，站长发布的为空。
- 另加回归测试 `test_别人的文章按不存在处理__删掉的草稿仍归原作者`：`WRITER` 删自己的草稿后，库里该行 `user_id == WRITER`。
- GREEN: 所有写路径经带归属的 `lock_working_copy`；`delete_draft` 带 `include_deleted=True` 同样带归属。
- Verify: `uv run pytest tests/integration/test_admin_ownership.py tests/integration/test_admin_publish.py tests/integration/test_admin_save.py tests/integration/test_admin_unpublish_discard.py`
- Commit: `feat(api): change only one's own posts`

### Task 5: 代存草稿固定归站长
- OpenSpec tasks: 2.4
- Proves: post-authoring / 别人的文章按不存在处理；agent-drafts 现有行为不变
- Files: Modify `app/content/inbox/service.py`；Test `tests/integration/test_agent_drafts.py`
- Interfaces: Consumes `AdminService(..., owner_id=None)`、`working_copy_exists`
- RED:
  - `test_别人的文章按不存在处理__投递不替换名单作者的草稿`：`WRITER` 有一篇地址同包、版本 1 的 v5 编号草稿；带 `replace` 投递后该草稿未删、内容不变，站长得一篇新草稿。
  - `test_别人的文章按不存在处理__别人占了投递编号`：`WRITER` 用本包算出的 `post_id(package, 0)` 建了草稿；投递结果 `saved`，编号为 `post_id(package, 1)`。
  - 预期失败：第一条因查重与替换看到全部工作稿。
- GREEN: `_draft_id` 中按 `owner_id=None` 读不到但 `working_copy_exists` 时 `n += 1` 继续；替换与查重传 `None`。
- Verify: `uv run pytest tests/integration/test_agent_drafts.py tests/integration/test_agent_inbox.py tests/integration/test_agent_draft_whole_path.py`
- Commit: `fix(api): keep channel drafts to the owner's own posts`

### Task 6: 图片按归属
- OpenSpec tasks: 3.1
- Proves: media / 图片按账号隔离（三个场景）
- Files: Modify `app/content/media/{repositories,service,router}.py`、`inbox/service.py`；Test `tests/integration/test_media_library.py`、`test_media_upload.py`
- Interfaces:
  - `MediaService(session, storage, clock, memory, *, owner_id: str | None)`；路由分 `_author_service`（取 `current_writer`）与 `_public_service`（传 `None`，公开读取不按归属）
  - 仓储加必传 `owner_id`：`find`、`lock`、`count_listed`、`list_listed`、`find_public_referrers`、`find_working_referrers`
  - `async def exists(session, media_id) -> bool`（不分归属）
  - `stored_bytes`、`count_created_since` 不变（design D8）
- RED:
  - `test_图片按账号隔离__别人的图片`：`WRITER_B` 列表不含 I；`content`、`delete`、`restore` 与随机 UUID 的响应相同（404）；`WRITER` 仍能读。
  - `__别人的草稿引用了我的图片`：`WRITER` 图片项的 `posts` 标题里没有「乙的草稿」。
  - `__用别人的编号上传`：409 `id_in_use`，正文不含 `url`，原对象字节不变。
  - `test_图片按账号隔离__删掉的图片不归站长`：`WRITER` 删图后行的 `user_id` 仍是 `WRITER`；站长图片页没有它，站长 `restore` 与 `content?deleted=true` 得 404。
  - `__代存图片编号被别人占了`：`WRITER` 先用本包图片算出的 `media_id(data, 0)` 上传；投递结果 `saved`，图片记在站长名下。
  - `__没有工作稿的旧文章仍列出`：直接插一篇 `user_id` 空的已发布文章引用站长图片，站长图片页列出它。
  - 预期失败：上传撞编号返回 200 带地址。
- GREEN: `upload` 中按归属找不到但 `exists` 时抛 `ConflictError("该编号已被使用", extra={"code": "id_in_use"})`；新行 `user_id=owner_id`。`room_for` 改用 `not await repositories.exists(...)`；`_remove` 里的 `lock` 传 `self.owner_id`。代存：两处 `MediaService(...)` 传 `owner_id=None`；`_check_room` 的编号循环里，站长名下在用 → 停，编号完全没人用 → 停，其余（已删除或别人占用）→ `n + 1`。
- Verify: `uv run pytest tests/integration/test_media_library.py tests/integration/test_media_upload.py tests/integration/test_media_serving.py tests/integration/test_media_in_flight.py`
- Commit: `feat(api): keep each writer's images apart`

### Task 7: 发布只认自己的图片，写作路由登记
- OpenSpec tasks: 3.2、3.3
- Proves: media / 发布只能引用自己的图片；post-authoring / 别人的文章按不存在处理
- Files: Modify `app/content/media/repositories.py`（`find_in_use(session, media_ids, *, owner_id)`、`find_public` 加同归属条件）、`admin_service.py`、`inbox/service.py`（`_lacks_a_picture` 传 `None`）；Test `tests/integration/test_admin_publish.py`、`tests/integration/test_admin_ownership.py`
- Interfaces: Consumes `AdminService.owner_id`
- RED:
  - `test_发布只能引用自己的图片__引用别人未公开的图片`：400，`errors[0]` 为 `field=bodyMarkdown, code=missing_image`；访客读该地址 404。
  - `__引用自己的图片`：发布成功、访客 200。
  - `test_只有已发布文章的图片对外__别人的文章提到我的图片地址`：站长与 `WRITER_B` 两个方向；正文用 `https://blog.curryxu.com` + 地址、以及不带尺寸后缀的 `/media/<hex>`；访客读该图 404。预期失败：200。
  - `test_别人的文章按不存在处理__每条写作路由都登记了隔离用例`：遍历应用里 `/api/v1/admin/` 的 (method, path)，断言集合等于测试文件里的 `ISOLATION_CASES` 键集合。`ISOLATION_CASES` 的值是可执行的跨账号检查（发请求并断言），另一个参数化测试逐条运行，不只是登记名字。
  - 预期失败：第一条发布成功。
- GREEN: `check_images` 传 `owner_id=self.owner_id`；`find_public` 的引用子查询加 `Post.user_id.is_not_distinct_from(Media.user_id)`。
- Verify: `uv run pytest tests/integration/test_admin_publish.py tests/integration/test_admin_ownership.py`
- Commit: `fix(api): publish only one's own images`

### Task 8: /api/v1/admin/me 与接口客户端
- OpenSpec tasks: 4.1
- Proves: post-authoring / 本机备份按账号分开（账号区分来源）
- Files: Modify `app/content/admin_router.py`、`admin_schemas.py`；生成 `apps/api/openapi.json`、`apps/web/src/lib/api-client/`；Test `tests/integration/test_admin_access.py`
- Interfaces:
  - `class AdminMe(CamelModel): is_owner: bool; backup_scope: str | None`
  - `GET /api/v1/admin/me -> AdminMe`，`backup_scope = None if owner else sha256(owner_id.encode()).hexdigest()[:16]`
- RED: `test_本机备份按账号分开__账号区分值`：站长 `{"isOwner": true, "backupScope": null}`；`WRITER` 得 16 位十六进制、与 `WRITER_B` 不同、不含账号编号。预期失败：404。`ISOLATION_CASES` 加一项。
- GREEN: 如上；`make api-client`。
- Verify: `uv run pytest tests/integration/test_admin_access.py tests/integration/test_admin_ownership.py && make -C ../.. api-contract`
- Commit: `feat(api): tell the writing page which account it serves`

### Task 9: 本机备份按账号分开

> 复查后（2026-12-31）：本任务里「记住账号、请求失败时按它写」的做法已被 design.md D17 取代（账号没确认时写「未认领」备份，不再存 `cx-write:scope`）。下面是当时的实施步骤，保留原样。
- OpenSpec tasks: 4.2
- Proves: post-authoring / 本机备份按账号分开（两个场景）
- Files: Modify `apps/web/src/features/post-authoring/{backup.ts,PostTable.tsx,Editor.tsx}`、`apps/web/src/lib/admin-api.ts`；Test `backup.test.ts`、`PostTable.test.tsx`、`Editor.test.tsx`
- Interfaces:
  - `backup.ts`：`setBackupScope(scope: string | null): void`；键前缀 `scope === null ? 'cx-write:backup:' : 'cx-write:backup-' + scope + ':'`
  - `admin-api.ts`：`me(): Promise<AdminResult<{ isOwner: boolean; backupScope: string | null }>>`
  - `backup.ts`：`applyScope(result): void`——成功则设值并记到 `localStorage['cx-write:scope']`（站长存空串）；`not_found` 或 404（旧后端）设 `null`；其他失败用记住的值
- RED:
  - `本机备份按账号分开 同一台浏览器换账号`：scope `a` 写备份；`setBackupScope('b')` 后 `listBackups()` 为空；回到 `a` 能读到。
  - `本机备份按账号分开 旧备份`：预置键 `cx-write:backup:<id>:<copy>`，scope `null` 时列出。
  - `PostTable`：`me` 返回 `b` 时页面不出现 `a` 的备份标题。
  - `Editor`：保存得 403 `not_author` 后，本 scope 的备份仍在。
  - 预期失败：`setBackupScope` 不存在。
- GREEN: `PostTable` 与 `Editor` 在第一次 `listBackups`/`backupsOf`/`keepBackup` 之前 `applyScope(await api.me())`。`me` 失败（404 除外）时用记住的值写备份，但本次载入不列出、不提示恢复任何已有备份。
  - 另加 RED：`PostTable` 记住的是 `a`、`me` 超时而列表成功时，不显示任何备份。
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring`；仓库根 `make e2e E2E_ARGS="e2e/write-backup.spec.ts"`
- Commit: `feat(web): keep unsaved backups per account`

### Task 10: 基线改写与全量验证
- OpenSpec tasks: 5.1
- Proves: design.md D11
- Files: Modify `docs/baseline/prod.md`（§2 角色表、§5「作者」、§9 第二条）、`docs/baseline/arch.md` §7「角色与权限」
- Interfaces: 无
- RED: 纯文档，无失败测试（sdd-standard §4 例外）；替代验证为逐条对照。另核对本 change 与 add-post-language 的增量没有改同一条需求（归档时不互相覆盖）。
- GREEN: 文字按 design.md D11：§9 第二条为「不做开放投稿与多租户；只有站长和受邀作者能写」；术语「作者」为「经站长邀请可以写文章的账号，含站长」；arch.md 判定为「令牌的账号编号等于站长账号编号（未配置则全部拒绝）或在作者名单内，且 `amr` 含 `mfa`」。
- Verify: 仓库根 `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` 与 `make e2e` 通过，结果写入 verification.md。
- Commit: `docs: allow invited writers in the product and architecture baselines`

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 2.1、2.3 | 3 |
| 2.2 | 4 |
| 2.4 | 5 |
| 3.1 | 6 |
| 3.2、3.3 | 7 |
| 4.1 | 8 |
| 4.2 | 9 |
| 5.1 | 10 |
