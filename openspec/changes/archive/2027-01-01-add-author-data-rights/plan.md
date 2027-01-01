# Implementation Plan: add-author-data-rights

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。步骤用 RED → GREEN → Verify → Commit。

Spec: openspec/changes/add-author-data-rights/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 作者能导出、退出，注销后内容按约定处理；站长内容不受影响。

**Architecture:** `content/author_data/` 三层；离开的归属换成固定标记；对象移动由进程内清扫任务做；注销处理登记到 `app.state.account_cleanups`。

**Tech Stack:** FastAPI、SQLAlchemy 2 异步、Alembic、Next.js 16 / React 19、pytest、Vitest、Playwright。零新依赖。

路径按 2026-12-31 的 main（`6dcf1545`）写。后端测试命令在 `apps/api` 下运行；测试账号用 `tests/integration/admin_client.py`（`AUTHOR` 站长、`WRITER`、`WRITER_B`、`STRANGER`、`add_writer`）。

## Global Constraints

- 「**绿灯 = `make check` 通过。**」（arch.md §2）。开发中只跑相关测试文件，一次一组；本机跑整套要排锁：`lockf -k -t 3600 /tmp/curryxu-full-check.lock <命令>`。
- 「`repositories` 是**唯一**发 SQL 的地方。」「`core` 不得依赖 `content`」（arch.md §3）
- 「迁移必须向前兼容」「已应用的迁移文件不得修改」（arch.md §3）
- 不记账号编号与请求体；本批除图片移走失败外不新增应用日志（arch.md §4）。
- 清理与导出的归属条件**只按非空账号编号等值比较**，清理代码里不得用 `owned_by`，也不得用 `is_not_distinct_from`（design D2b）。
- 「strict」「禁止 `any`」；前端接口调用经生成客户端，改接口后 `make api-client`，不手改生成文件。
- 「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」
- 「组件里**禁止写死**色值、字号、间距、圆角」；320px 无横向滚动；可点击元素移动端 44×44（docs/baseline/design.md）。界面文字中英各一份。
- 每个 Task：先写失败测试并确认按预期失败，再写最小实现。
- 仓库公开：代码、测试、记录里不写真实邮箱、账号编号、密钥、本机路径。

## Tasks

### Task 1: 迁移与日志脱敏
- OpenSpec tasks: 2.1、2.8
- Proves: author-data / 退出后只保留主页地址、删除全部内容
- Files: Create `apps/api/alembic/versions/20270101_0016_author_data_rights.py`（down_revision `0015`）、`app/content/author_data/{__init__,models}.py`（`RetiredHandle`：`handle text pk`，`TimestampMixin`）；Modify `content/media/models.py`（`object_removed_at` 可空 timestamptz）、`app/models.py`、`core/log_redaction.py`、`tests/unit/test_log_redaction.py`、`tests/integration/test_migrations.py`
- RED: 迁移测试（0015→0016 有表与列，旧行保留）；脱敏测试照抄 `git show feature/add-post-reactions:apps/api/tests/unit/test_log_redaction.py` 里 `…去掉数据库错误的DETAIL而保留其余` 一项（函数名、内容一致）。
- GREEN: 脱敏改动与 `git diff origin/main...feature/add-post-reactions -- apps/api/app/core/log_redaction.py` **逐字相同**（只读该分支，不切换、不改它）。
- Verify: `uv run pytest tests/unit/test_log_redaction.py tests/integration/test_migrations.py`
- Commit: `feat(api): add the tables authors leaving needs, and keep database error details out of the log`

### Task 2: 删除全部内容、主页地址与退出接口
- OpenSpec tasks: 2.2、2.3
- Proves: author-data / 删除全部内容、退出写作、站长的内容不受退出与注销影响、退出后只保留主页地址
- Files: Create `content/author_data/{repositories,service,router,schemas}.py`、`tests/integration/test_author_leave.py`；Modify `core/writers/repositories.py`（`REMOVED_OWNER="removed"`、`KEPT_OWNER="departed"`、`lock_member`）、`content/authors/models.py`（`updated_at` 覆盖 mixin：`server_default=func.now()`、无 `onupdate`、`deferred=True`）、`app/router.py`；`make api-client`
- Interfaces: `async def lock_member(session, user_id: str, *, exclusive: bool = False) -> bool`（名单行 `FOR SHARE`/`FOR UPDATE`，没有行返回 False）；`async def remove_author(session, user_id: str, *, keep_published: bool) -> None`（不提交、可重复；`user_id` 为空或等于两个标记之一时 `ValueError`）；`async def retire_handle(session, handle)`（`ON CONFLICT DO NOTHING`）、`async def is_handle_retired(session, handle) -> bool`；`POST /api/v1/admin/my-data/leave {keepPublished: bool, confirm: true} -> 204`，路由用 `AuthorRoute` + `require_author`
- 本 Task 只做 `keep_published=False`；`keepPublished: true` 在 Task 4。
- RED: `test_删除全部内容__删除后`（/posts 接口、图片、作者接口 404，订阅源没有；遍历 `Base.metadata` 里所有带 `user_id` 的表与其文本列，找不到账号编号、正文、笔名、简介）、`__归属写删除标记而不是置空`（含退出前已删除的草稿与图片；站长列表里没有；站长恢复图片 404）、`__标题摘要占位`、`__地址不复用`、`__只留列出的字段`（所有删除工作稿 `slug` 空、语言默认）；`test_退出写作__失败与站长`（注入异常后逐行不变；409 `owner_cannot_leave`）、`confirm` 缺失 400；`test_站长的内容不受退出与注销影响__退出`（站长的文章、工作稿、图片、资料逐字段不变）、`__账号编号为空`（`remove_author(session, "")`、标记值都 `ValueError` 且无改动）；`test_退出后只保留主页地址__保留地址`、`__地址判定为不可用`、`__重复处理不报错`；资料改名后 `updated_at` 不变。改模型前先全仓搜 `updated_at` 对 `AuthorProfile` 的读取（含测试）：延迟加载的列在异步会话里被读到会抛 `MissingGreenlet`。
- GREEN: design D2。`posts`：`title=summary="已删除"`、`body_markdown=""`、`tags=[]`、`tag_keys=[]`、`language="zh"`、`status="unpublished"`、`published_at=coalesce(published_at, created_at)`。一条 UPDATE 同时换归属与 `deleted_at=coalesce(deleted_at, now)`。资料行删除前 `retire_handle`。开头 `lock_member(exclusive=True)`。
- Verify: `uv run pytest tests/integration/test_author_leave.py tests/integration/test_author_profiles.py`
- Commit: `feat(api): remove everything a leaving author wrote`

### Task 3: 注销处理
- OpenSpec tasks: 2.4
- Proves: author-data / 账号注销后处理作者内容、站长的内容不受退出与注销影响
- Files: Modify `app/main.py`（登记处理函数，闭包拿配置的站长编号）、`content/author_data/service.py`；Test `tests/integration/test_account_events.py`
- Interfaces: `def account_cleanup(owner_id: str | None) -> AccountCleanup`：`account_id` 为空、是标记值、或等于站长 → 直接返回；否则 `remove_author(session, account_id, keep_published=False)`
- RED: `test_账号注销后处理作者内容__直接注销`（两次 204）、`__处理失败`（非 2xx、不变、重发成功）、`__保留匿名的文章不受影响`（此时可直接用归属 `departed` 的行构造）；`test_站长的内容不受退出与注销影响__别人注销`、`__站长账号的通知`、`__没有配置站长`、`__账号编号为空`（直接调处理函数；接口层空 `sub` 是 401）、`__账号编号是标记值`。
- 反证（必须做并写进汇报）：临时把仓库层的归属条件改成 `or column.is_(None)`，跑上述站长测试与 Task 2 的站长测试，记录它们失败的输出；改回后通过。改动不提交。
- Verify: `uv run pytest tests/integration/test_account_events.py tests/integration/test_author_leave.py`
- Commit: `feat(api): clear an author when their account is deleted`

### Task 4: 保留并匿名与署名
- OpenSpec tasks: 2.5、3.1
- Proves: author-data / 保留并匿名、匿名文章的署名；author-profile / 作者资料功能开关
- Files: Modify `content/author_data/{service,repositories}.py`、`content/{services,schemas,repositories}.py`、`content/feeds/service.py`、`apps/web/src/features/post-listing/PostList.tsx`、`features/post-reading/{Article,ArticleView,articleJsonLd}.ts(x)`、`lib/i18n/messages.ts`；`make api-client`
- Interfaces: `Byline = {name: str, handle: str | None, departed: bool}`；归属 `departed` → `name="已注销的作者", handle=None, departed=True`，**与开关无关**
- RED: `test_保留并匿名__保留后`（《A》200 且线上版内容、图 200、`departed`；未更新修改、草稿、下线文、未引用图删除；站长列表没有）、`__匿名标记与删除标记不同且不置空`、`__完整地址引用的图片保留`、`__再次加入`；`test_匿名文章的署名__更新时间不变`、`__各处署名`（列表、详情、订阅源）、开关关闭时仍带署名；Vitest：列表与文章页显示「已注销的作者」/「Former author」且无链接、不读作者接口；结构化数据 author.name 为「已注销的作者」且无 url。
- GREEN: 保留集合 = 归属为本人且 `status="published"` 的行；引用图片按 `media.repositories.reference(id) in body_markdown`（与公开读图一致，不用 `local_media_ids`）；保留文章的工作稿内容覆盖为线上版，**工作稿与引用图片的归属也改为 `departed`**；RED 的账号编号扫描在保留路径上同样遍历所有带 `user_id` 的表。反证：临时让归属条件包含空归属，确认保留路径的站长测试失败（`test_站长的内容不受退出与注销影响__保留退出`），改回。换归属的 `update()` 显式带 `updated_at=Post.updated_at`。订阅源 `list_feed_entries` 带上归属，`author_of` 对 `departed` 写「已注销的作者」，其余按主规格（开关关闭是 `curry`，开启是笔名或 `curryxu`）。`articleJsonLd.authorData` 对 `departed` 写不带链接的署名，其余按主规格。搜索索引与相关文章带上归属，`departed` 与开关无关地给出署名；`SearchResults`、`RelatedPosts` 对它不出链接。
- Verify: `uv run pytest tests/integration/test_author_leave.py tests/integration/test_feeds_api.py tests/integration/test_post_list_api.py tests/integration/test_post_detail_api.py`；`pnpm --dir apps/web exec vitest run src/features/post-reading src/app`
- Commit: `feat: keep published posts under an anonymous byline`

### Task 5: 互斥与图片清扫
- OpenSpec tasks: 2.6、2.7
- Proves: author-data / 退出写作、删除全部内容
- Files: Modify `content/admin_service.py`、`content/media/service.py`、`content/authors/service.py`、`content/author_data/{service,repositories,router}.py`、`core/storage.py`（`async def exists(key) -> bool`，`head_object`；不存在或拒绝访问返回 False）、`app/main.py`；Test `test_author_leave.py`、`test_storage.py`
- Interfaces: `async def hold_membership(session, user_id: str | None) -> None`（站长直接返回；否则 `FOR SHARE`，没有行抛 403 `not_author`）；`async def sweep_removed_media(sessions, storage, now) -> None`
- 加锁处：`AdminService.create`、`_lock_copy`（覆盖保存、发布、下线、放弃、删草稿）、`MediaService.upload`/`delete`/`restore`、`authors.service.update_own_profile`。都在自己的事务开头、其他锁之前。
- RED: 并发测试（用 `tests/integration/overlap.py`）：上传、保存进行中退出，结束后无账号编号行；清扫：原对象移到 `trash/`、记 `object_removed_at`、跑两次结果相同；存储不可用不抛出、下轮完成；拒绝访问时原对象保留并记错误日志；回收区与原对象都已不在（退出前早就删除超过 30 天）时标记完成、无错误日志。
- GREEN: 清扫查 `user_id == REMOVED_OWNER and object_removed_at is null`。`copy` 到 trash 成功→删原件→记时间；`copy` 返回 False：回收区对象存在，或 `deleted_at` 早于 30 天→删原件→记时间；否则记错误日志。删原件抛 `StorageUnavailable` 则不记时间。任务仿 `run_expiry`：存储已配置时 lifespan 里启动即跑一次、之后每小时；单轮异常只记类型，不退出循环；退出接口提交后再调一次（失败不影响 204）。
- Verify: `uv run pytest tests/integration/test_author_leave.py tests/integration/test_media_upload.py tests/integration/test_media_library.py tests/integration/test_storage.py`
- Commit: `fix(api): keep writes and removal from crossing, and move removed images away`

### Task 6: 导出
- OpenSpec tasks: 1.1
- Proves: author-data / 导出自己的内容
- Files: Create `content/author_data/export.py`、`tests/integration/test_author_export.py`；Modify `content/author_data/{repositories,service,router,schemas}.py`、`app/main.py`（`app.state.export_counts = KeyedWindowCounter(3, 86400)`；需要时给 `KeyedWindowCounter` 加只读的 `wait(key, now) -> int`）；`make api-client`
- Interfaces: `GET /api/v1/admin/my-data -> {isOwner: bool, retryAfterSeconds: int, imagesAvailable: bool}`；`GET /api/v1/admin/my-data/export`（`Content-Disposition: attachment; filename="my-blog-content.zip"`，`application/zip`）
- RED: `test_导出自己的内容__导出内容`（解包：`posts/<slug>.md`、`posts/<slug>.changes.md`、`drafts/<id>.md`、`images/<id hex>.<ext>`、`profile.json`；无他人内容；站长导出只有归属为空的；没有内容时只含资料）、`__超过次数与未登录`（429 带 `retryAfterSeconds`、401、名单外 403）、`__图片存储故障`（503 且不占次数；状态接口 `imagesAvailable=false`）、中途图片缺失时响应中断、字节解不开成 ZIP。
- GREEN: `ZipFile` 写进不可 seek 的缓冲，逐条 yield，`ZIP_STORED`。开流之前把文章与图片清单读完并关闭会话；先读一次第一张图做探测（失败 503，不占次数），再 `take` 次数。图片逐张从 `app.state.reader_memory` 借额度、读、yield、归还。Markdown 头部用 JSON 转义的 `key: value`（标题、摘要、地址、标签、语言、状态、首次发布与更新时间）。
- Verify: `uv run pytest tests/integration/test_author_export.py`
- Commit: `feat(api): let authors take their content with them`

### Task 7: 导出与退出页
- OpenSpec tasks: 3.2
- Proves: author-data / 退出写作、导出自己的内容
- Files: Create `apps/web/src/app/write/data/{page.tsx,page.test.tsx}`、`features/author-data/{index.ts,DataPanel.tsx,DataPanel.test.tsx}`、`e2e/author-data.spec.ts`；Modify `lib/admin-api.ts`、`features/post-authoring/{PostTable,messages}.ts(x)`、`next.config.ts`（`/write/data` 加 `frame-ancestors 'none'`）、`next-config.test.ts`
- 页面照 `write/profile` 页的写法与 `write.module.css` 的现有样式。入口在写作页标题栏：站长「导出」/ “Export”，受邀作者「导出或退出写作」/ “Export or leave”；`me()` 不成功时不显示。
- 导出区：说明包含什么、每 24 小时 3 次；点按钮先问状态接口（续期登录），能导出才 `window.location.assign('/api/v1/admin/my-data/export')`；否则显示多久后可再导出，或图片存储暂时不可用与「重试」。
- 退出区（仅受邀作者）：单选「删除全部内容」（默认）/「保留已发布文章，署名改为已注销的作者」，写明删除后图片在回收区 30 天后删除、地址不再分配给别人、保留的是原文；复选框「我知道退出后不能撤销」；按钮未勾选时 disabled 并显示原因；成功后显示「已退出写作」；失败「没有退出成功」与「重试」。**不清本机写作备份**。
- RED: Vitest：`退出写作__确认与取消`、默认选中删除、`失败`、`本机备份保留`、站长只有导出区、两种语言；e2e：下载得到 ZIP、退出保留后署名变化、320px 无横向滚动、axe。
- Verify: `pnpm --dir apps/web exec vitest run src/features/author-data src/app/write src/features/post-authoring`；`make e2e E2E_ARGS="e2e/author-data.spec.ts"`
- 截图（示例文章，不含真实内容）：写作页入口与 `/write/data`，站长身份，中英 × 手机宽（390）与电脑宽（1280），放仓库根的 `.superpowers/shots/`。
- Commit: `feat(web): export or leave writing`

### Task 8: 能力地图与记录
- OpenSpec tasks: 3.3、3.4
- Proves: 全部
- Files: Modify `docs/baseline/prod.md` §3（加 `author-data`）、`deploy/README.md`（回滚下限一段）
- RED: 纯文档例外
- Verify: `make check` 由草稿 PR 上的 GitHub 检查提供；结果与 SHA 写入 verification.md
- Commit: `docs: add author-data to the capability map`

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 6 |
| 2.1、2.8 | 1 |
| 2.2、2.3 | 2 |
| 2.4 | 3 |
| 2.5、3.1 | 4 |
| 2.6、2.7 | 5 |
| 3.2 | 7 |
| 3.3、3.4 | 8 |
