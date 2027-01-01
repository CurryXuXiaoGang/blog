# Implementation Plan: add-post-review

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。步骤用 RED → GREEN → Verify → Commit。

Spec: openspec/changes/add-post-review/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 站长以外的人写的文章，没有站长通过就不会公开；通过的就是他看到的那一版。

**Architecture:** 新目录 `content/review/`（router → service → repositories → models）；发布仍走 `AdminService`，以作者的归属调用。

**Tech Stack:** FastAPI、SQLAlchemy 2 异步、Alembic、Next.js 16 / React 19、pytest、Vitest、Playwright。零新依赖。

## Global Constraints

- 「`repositories` 是**唯一**发 SQL 的地方。」「`core` 不得依赖 `content`」「迁移必须向前兼容」「已应用的迁移文件不得修改」（arch.md §3）
- 「**不记录密码、令牌、手机号、证件号与完整请求体**」（arch.md §4）；另外不记账号编号、标题、原因。
- 「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」（arch.md §5、sdd-standard §4）
- 锁的次序固定：名单行（`hold_membership`）→ 工作稿行 → `lock_quota("posts:<账号>")` → 审核记录行（design D16）。审核记录只在持有工作稿行锁时读来做决定，并用 `populate_existing`。
- 站长（`owner_id is None`）的每一条现有行为不变；现有站长测试除额度字段改名外一条都不改。
- 前端接口调用经生成客户端，改接口后 `make api-client`；「禁止 `any`」；组件里禁止写死色值、字号、间距；新文字中英文一起加；后端新的中文提示登记进 `serverReasons.json`。
- 后端测试在 `apps/api` 下跑。测试账号用 `tests/integration/admin_client.py`（`AUTHOR` 站长、`WRITER`、`WRITER_B`、`STRANGER`、`add_writer`）。
- 「**绿灯 = `make check` 通过。**」（arch.md §2）：整套由 GitHub 在草稿 PR 上跑；本机只跑相关测试。

## Tasks

### Task 1: 审核记录表
- OpenSpec tasks: 1.1
- Proves: post-review / 提交审核（数据约束）
- Files: Create `apps/api/alembic/versions/<日期>_<接在 main 最后一个后面>_post_reviews.py`、`apps/api/app/content/review/{__init__,models}.py`；Modify `app/models.py`；Test `tests/integration/test_migrations.py`、Create `tests/integration/test_review_schema.py`
- Interfaces: `class PostReview(Base)`（不用 `TimestampMixin`），七列见 design「新增存储」；约束名 `state`、`reason_when_returned`；`post_id` 外键到 `post_working_copies.id`
- RED: 表恰有七列；写入 pending 带原因、returned 不带原因、重复 submission_id、空 user_id 都失败；升级再降级干净。预期失败：没有这张表。
- GREEN: 迁移与模型；降级删表。
- Verify: `uv run pytest tests/integration/test_migrations.py tests/integration/test_review_schema.py`
- Commit: `feat(api): add the table of posts waiting for review`

### Task 2: 提交与撤回
- OpenSpec tasks: 1.2、1.5
- Proves: post-review / 提交审核、提交的图片必须都在、提交留下一行记录
- Files: Create `app/content/review/{repositories,schemas,service}.py`、`tests/integration/test_review_submit.py`；Modify `app/content/{admin_router,admin_schemas,admin_service,repositories}.py`、`app/content/media/service.py`
- Interfaces: `ReviewState = Literal["pending", "returned"]`；`class OwnReview(CamelModel): state; submitted_at; reason: str | None`；`AdminPostSummary.review: OwnReview | None`；`AdminService.submit(post_id, version) -> AdminPost`、`withdraw(post_id, version) -> AdminPost`；`media.service.mentioned_media_ids(body: str) -> set[uuid.UUID]`（`/media/([0-9a-f]{32})`，与 `media.repositories.reference` 一致）；仓储 `lock_state(session, post_id) -> PostReview | None`、`put_pending(...)`、`delete_review(session, post_id)`
- RED: 规格三条需求的每个场景；`test_提交的图片必须都在__先写编号后传图` 分四种写法（普通、完整网址、不带尺寸、HTML 注释）；日志：用 `setup_logging` 装上的真实格式器输出这一行，`json.loads` 后 `message == "review_submitted"`、`level == "INFO"`，键只有 timestamp、level、logger、message；提交失败、重发已在等待审核的提交时都没有这一行。预期失败：路由 405/404。
- GREEN: `submit` 次序：锁工作稿 → `check_version` → 站长 409 `owner_publishes` → 已发布且无修改 409 `nothing_to_review` → `check_publishable` → 现有 `check_images`（核对尺寸与后缀），再另查 `mentioned_media_ids` 里每个编号都是本人未删的图（合成一个 `check_reviewed_images`，只供提交与通过用，不改 `check_images`）→ 地址被别的文章用过则 `slug_taken` → 已在等待审核时原样返回（响应丢失后重发）→ 写记录、新 `submission_id`、清原因 → 提交 → `logger.info("review_submitted")`。提交与撤回不改工作稿版本号。列表查询外连 `post_reviews`。
- Verify: `uv run pytest tests/integration/test_review_submit.py tests/integration/test_admin_posts.py tests/unit/test_reasons_registered.py`
- Commit: `feat(api): let writers submit a post for review and take it back`

### Task 3: 等待审核时锁住
- OpenSpec tasks: 1.3
- Proves: post-review / 等待审核时不能改、等待审核时下线；design D11
- Files: Modify `app/content/admin_service.py`；Test `tests/integration/test_review_locks.py`（新建）
- Interfaces: `AdminService._refuse_under_review(post_id) -> None`（409 `under_review`），在持有行锁之后调用
- RED: 保存改了内容的 409、内容相同的 200；放弃、删除 409；下线成功并删记录；草稿等待审核时下线 409 `not_published`；已发布文章被退回后放弃修改，`review` 为 null、数据库里没有原因；被退回后下线，原因仍在；保存与提交同时到达（`overlapped`）时，要么提交的是新内容，要么保存得到 409。
- GREEN: `save` 在发现内容不同之后、写入之前检查；`discard`、`delete_draft` 在等待审核时 409；成功时若有 returned 记录，同一事务里 `delete_review`（`discard` 没有可放弃的修改而提前返回时也删）。`unpublish` 成功时只删 pending 记录，returned 的留着。
- Verify: `uv run pytest tests/integration/test_review_locks.py tests/integration/test_admin_save.py tests/integration/test_admin_unpublish_discard.py tests/integration/test_admin_posts.py`
- Commit: `feat(api): keep a post as submitted while it waits for review`

### Task 4: 只有站长能直接发布，提交上限
- OpenSpec tasks: 1.4、2.1
- Proves: post-authoring / 发布与更新、写作页显示我的额度；post-review / 提交次数上限
- Files: Modify `app/content/{admin_service,admin_schemas,repositories}.py`、`app/core/quota/limits.py`、`app/main.py`；Test `tests/integration/{test_admin_publish,test_admin_ownership,test_author_profiles,test_post_list_api,test_post_detail_api,test_media_library,test_credential_privacy}.py`、`tests/integration/admin_client.py`
- Interfaces: `Limits.pending_reviews: int | None`（站长 None，其他 3）、常量 `DAILY_SUBMITS = 10`，删除 `daily_publishes`；`app.state.submit_rate = KeyedWindowCounter(10, 86400)`，并加进 `app.state.account_counters`；`count_pending(session, *, owner_id) -> int`；`AdminQuota.pending_reviews`、`pending_reviews_limit`；测试助手 `async def publish_as_owner_approved(app, writer_client, post_id) -> None`（Task 6 之前先用 `posts_factory` 直接造已发布的文章）
- RED: 站长以外发布三种状态都 403 `review_required`；同时提交第 3、4 篇一成一败；10 次之后 429 带 Retry-After；站长不限。
- GREEN: `publish` 第一句对 `owner_id is not None` 抛 403；发布主体（含现有的 `check_images`）移到 `_publish_locked`，供 Task 6 用，站长走的检查一项不多、一项不少。上限在锁 `posts:<账号>` 后数，次数在提交前最后一步 `take`，超出时回滚。删掉 `_check_publish_limit` 与它的测试。
- Verify: `uv run pytest tests/integration/test_admin_publish.py tests/integration/test_admin_ownership.py tests/integration/test_review_submit.py tests/integration/test_author_profiles.py tests/integration/test_post_list_api.py tests/integration/test_post_detail_api.py tests/integration/test_media_library.py tests/integration/test_credential_privacy.py`
- Commit: `feat(api): let only the site owner publish directly`

### Task 5: 站长读待审核
- OpenSpec tasks: 2.2
- Proves: post-review / 审核接口只对站长开放、待审核列表、查看提交的那一版
- Files: Create `app/content/review/router.py`、`tests/integration/test_review_read.py`；Modify `app/core/admin.py`、`app/router.py`、`app/content/review/*`、`tests/integration/test_admin_access.py`
- Interfaces: `async def require_owner(request) -> None`、`class OwnerRoute(APIRoute)`（请求体解析之前运行）；`ReviewService(session, *, public_site_url, clock)`，`list_pending(page, page_size)`、`get(submission_id)`、`writer_of_image(submission_id, media_id) -> str`（一次读取里同时核对正文提到了这张图）；`review_gone` 为 `NotFoundError`（读）或 `ConflictError`（写）
- RED: 用 `_admin_operations` 找出全部 `/admin/reviews` 路由，四种身份逐个断言；404 的正文与头和 `/api/v1/admin/no-such` 逐字节相同；没配置站长时全部 404；没过两步验证的作者也是 404，不是 mfa_required。图片：用到的 200，没用到的、别人的、已删的、撤回后、退回后的 404；退回后作者再保存的内容在列表和详情里都找不到。响应全文找不到账号编号。
- GREEN: `require_owner`：验令牌（401）→ 与站长编号常数时间比较，不等则 `NotFoundError("Not Found")` → `mfa` → Origin。查询连工作稿时要求 `copy.user_id == review.user_id`、未删除、`copy.version == review.version`。图片用 `MediaService(owner_id=<作者>)`，编号须在 `mentioned_media_ids(正文)` 里。现有「每一个注册的写作路由都拒绝无权账号」把审核路由分开断言 404，其余不变。
- Verify: `uv run pytest tests/integration/test_review_read.py tests/integration/test_admin_access.py`
- Commit: `feat(api): show the site owner what waits for review`

### Task 6: 通过与退回
- OpenSpec tasks: 2.3、2.4
- Proves: post-review / 通过并发布、通过的就是看到的那一版、退回并写原因、等待审核时下线
- Files: Modify `app/content/review/{router,service,repositories,schemas}.py`、`app/content/admin_service.py`；Create `tests/integration/test_review_decide.py`
- Interfaces: `ReviewService.approve(submission_id) -> Approved(public_url: str)`、`give_back(submission_id, reason) -> None`；`AdminService.publish_reviewed(post_id, *, submission_id, version) -> AdminPost`
- RED: 每个场景；并发用 `overlapped`：通过对撤回、通过对退回、通过对下线、通过对「撤回、改、再提交」，通过对作者注销，每种断言恰有一个成功，并断言读者看到的内容。通过对删图：要么 400 `missing_image` 且仍在等待审核，要么已公开而那张图是 404，任何时候都不显示别的图。通过后带旧版本号保存得到 409 `version_conflict`。通过后 `posts.user_id` 是作者；站长的 `/admin/posts` 里没有它；首次发布时间在第二次通过后不变。
- GREEN: 按编号不加锁读出文章与作者 → 以作者归属锁工作稿（拿不到即 409）→ 重读审核记录，编号、state、版本任一不符即 409 `review_gone` → `check_reviewed_images` → 删记录（没删到一行即 409 `review_gone`）→ `_publish_locked` → 一次提交。抛错时整个事务回滚，记录还在。以后有 `hold_membership` 时它的 403 要换成 409 `review_gone`。
- Verify: `uv run pytest tests/integration/test_review_decide.py tests/integration/test_admin_publish.py`
- Commit: `feat(api): publish exactly what the site owner approved`

### Task 7: 没通过的哪里都看不到
- OpenSpec tasks: 2.5、2.6
- Proves: post-review / 没通过的内容不公开、图片编号不换内容、代存的草稿不进审核
- Files: Create `tests/integration/test_review_privacy.py`；Modify `tests/integration/test_agent_drafts.py`
- Interfaces: 测试助手 `async def public_answers(client, *, slugs, tags, month, handle, query, image_names) -> dict[str, tuple[int, bytes]]`，键是 design 出口表里的每个出口；点赞收藏的开关在这组测试里打开，另带一个收藏过该文的读者登录
- RED: 先写「通过后每个出口都找得到标记词」作反证，再写三种没通过的状态：新文章等待审核、被退回、已发布又改过（等待审核与被退回各一次）。标题、摘要、正文、标签、地址、图片各用一个独有的标记词。搜索先建好缓存再提交。图片：通过后依次同编号再传、删除后再传、恢复、别人同编号上传，每一步都逐字节比较公开地址返回的内容。
- GREEN: 预期不用改实现；有一处不过就停下修。
- Verify: `uv run pytest tests/integration/test_review_privacy.py tests/integration/test_agent_drafts.py`
- Commit: `test(api): pin that nothing unreviewed is public`

### Task 8: 写作页的接口与保存控制器
- OpenSpec tasks: 3.1
- Proves: post-review / 等待审核时不能改
- Files: Modify `apps/web/src/lib/admin-api.ts`、`features/post-authoring/{saveController.ts,reasons.ts,serverReasons.json,SaveStatus.tsx,messages.ts}` 与各自测试；生成 `apps/api/openapi.json`、`apps/web/src/lib/api-client/`
- Interfaces: `ActionKind` 加 `'submit' | 'withdraw'`；`AdminFailure` 加 `under_review`、`not_under_review`、`nothing_to_review`、`review_required`、`{kind: 'pending_limit'; limit}`、`{kind: 'submit_limit'; limit}`，删 `daily_publish_limit`；`AdminPost.review` 可缺（旧接口），缺时当 null
- RED: 提交前先存好没保存的内容；提交的回音丢了，重读后按 `review.state` 认定；保存得到 `under_review` 时停止自动保存、重读文章、保留输入和本机备份；撤回后能继续保存。
- GREEN: `isDone('submit')` 是 `review?.state === 'pending'`，`isDone('withdraw')` 相反；`submit` 与 `publish` 一样要求内容就是作者确认时看到的。
- Verify: `pnpm --dir apps/web exec vitest run src/lib src/features/post-authoring`；`make api-contract`
- Commit: `feat(web): submit posts for review from the editor`

### Task 9: 列表与编辑页
- OpenSpec tasks: 3.2、3.3
- Proves: post-authoring / 文章管理列表、按文章状态提供操作、写作页显示我的额度
- Files: Modify `features/post-authoring/{PostTable,StatusBadge,Actions,Editor,QuotaCard}.tsx`、`{confirmText,messages}.ts`、`write.module.css` 与测试；Create `features/post-authoring/ReviewNote.tsx`、`apps/web/e2e/write-review.spec.ts`；Modify `e2e/seed.ts`、`e2e/write-quota.spec.ts`
- Interfaces: `Actions` 与 `Editor` 接 `isOwner: boolean`（来自 `api.me()`，旧接口当站长）；`ReviewNote({review})` 显示状态与原因，原因是纯文字，`lang` 不设
- RED: 规格每个场景；站长页面快照与现在相同；等待审核时输入框、图片、标签、语言都只读；确认框写明「提交后要等站长通过才公开，等待期间不能改」；英文界面。e2e：提交 → 撤回 → 改 → 再提交 →（测试用站长的登录直接请求 `/api/v1/admin/reviews/<编号>/return`，后台页面在 ⑥）→ 看到原因 → 再提交 →（站长通过）→ 匿名能打开。
- GREEN: 文案：「提交审核」Submit for review、「撤回」Withdraw、「等待审核」Waiting for review、「需要修改」Changes needed、「修改等待审核」Changes waiting for review、「修改需要再改」Changes need more work。
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring src/app/write`；`make e2e E2E_ARGS="e2e/write-review.spec.ts e2e/write-quota.spec.ts e2e/write-list.spec.ts"`
- Commit: `feat(web): show writers where their posts are in review`

### Task 11: 作者注销时删掉审核记录（合并 main 后补，在 Task 4 之前做）
- OpenSpec tasks: 1.6
- Proves: post-review / 作者注销时删除审核记录；design D15、D16
- Files: Create `app/content/review/cleanup.py`、`tests/integration/test_review_account_deleted.py`；Modify `app/main.py`、`app/content/admin_service.py`、`app/content/review/repositories.py`、`tests/integration/test_admin_access.py`
- Interfaces: `async def erase_reviews(session: AsyncSession, account_id: str) -> None`（`AccountCleanup`，不提交）；仓储 `delete_reviews_of(session, user_id) -> None`；`submit` 第一步 `core.readers.begin_write(session, owner_id)`（站长不走）。`erase_reviews` 与 `begin_write` 后来由 Task 12 换掉
- RED: 提交与被退回各一篇，发注销通知后两条记录都没了，别的作者的还在，再发一次也成功；清掉标记后仍没有记录；已注销的账号用旧令牌提交、撤回都是 401，文章、审核记录都不变；注销与提交同时到达，两种先后都不留下记录，也不死锁；注销与撤回、保存同时到达不死锁。通过那部分在 Task 6。
- GREEN: 清理函数先 `lock_account`，再按账号删；接在 `app.state.account_cleanups` 里。
- Verify: `uv run pytest tests/integration/test_review_account_deleted.py tests/integration/test_review_submit.py tests/integration/test_account_events.py tests/integration/test_reader_erasure.py`
- Commit: `feat(api): erase the reviews of a deleted account`

### Task 12: 作者退出写作时删掉审核记录（合并作者数据以后补，在 Task 9 之前做）
- OpenSpec tasks: 1.7、1.8
- Proves: post-review / 作者退出写作时删除审核记录、作者注销时删除审核记录、图片编号不换内容；design D15、D16
- Files: Modify `app/content/author_data/service.py`、`app/content/admin_service.py`、`app/content/review/{service,repositories}.py`、`app/main.py`；Delete `app/content/review/cleanup.py`；Create `tests/integration/test_review_author_left.py`；Modify `tests/integration/test_review_account_deleted.py`、`test_review_privacy.py` 与遍历带 `user_id` 的表的测试
- Interfaces: `remove_author` 在 `lock_member(exclusive=True)` 之后调用仓储 `delete_reviews_of(session, user_id)`；去掉 `erase_reviews`；`submit` 不再调用 `begin_write`；通过与退回把作者那一边的 403 `not_author`、401 换成 `review_gone()`
- RED: 两种退出方式各一次：等待审核的那篇用原编号通过是 409 `review_gone`，列表、详情、图片、每个公开出口都没有它；修改在等待审核时选「保留并匿名」，读者看到旧版；被退回的记录和原因也没了；别的作者的记录还在。同时到达用 `overlapped`：退出对通过、退出对提交，两种先后都要有，不死锁；退出先完成不公开、不留记录，通过先完成则照退出的规则处理已公开的文章。作者自己退出后提交、撤回是 403，注销后是 401。退出后别人用同一编号上传，公开地址不显示另一张图。遍历带 `user_id` 的表的测试包含 `post_reviews`。
- GREEN: 先证明不删时上面的测试会失败，再加删除。原来的注销测试一条不少，仍然通过。
- Verify: 迁移、表约束、提交、锁定、通过与退回、注销、退出、公开出口、没权限的整张表、归属、代存、图片、日志各文件，起数据库的同时最多两份
- Commit: `feat(api): erase the reviews of a writer who leaves`

### Task 13: 再次提交前先看到退回原因（紧接 Task 9，单独提交）
- OpenSpec tasks: 3.5
- Proves: post-review / 再次提交前先看到退回原因；design D19
- Files: Modify `features/post-authoring/{saveController.ts,Editor.tsx,ReviewNote.tsx,messages.ts}` 与各自测试、`e2e/write-review.spec.ts`
- Interfaces: 控制器多一个「这次退回的原因已显示」的通知，参数是 `review.submittedAt`；提交前 `api.get(id)` 一次；因没看过原因而停下时 `act('submit')` 不算成功，状态里能分辨是这一种，供页面移焦点。接口不变。
- RED: 规格四个场景；只看过第一次退回、又被退回第二次；停下后自动保存，原因在服务器和页面上都还在；第二次点击不再停；design D19 表里每一行一条，已有的写明用例名。先证明现在的代码会直接提交、原因没显示过，失败输出摘要记进 verification.md。e2e 有一条真的开两个窗口走。
- GREEN: 先存没保存的字，再读，再决定；站长的发布、下线不多读一次。
- Verify: `pnpm --dir apps/web exec vitest run src/lib src/features/post-authoring`；`make e2e E2E_ARGS="e2e/write-review.spec.ts"`
- Commit: `feat(web): show why a post was returned before it is submitted again`

### Task 14: 不在名单里的作者的提交不显示（与写作页的任务可以同时做）
- OpenSpec tasks: 2.7
- Proves: post-review / 不在名单里的作者的提交不显示；design D20
- Files: Modify `app/content/review/repositories.py`；Create `tests/integration/test_review_off_list.py`
- Interfaces: 接口不变。只在 `_waits_as_submitted` 里加「`authors` 里有 `PostReview.user_id` 这一行」，列表、总数、`find_submission` 都经过它
- RED: 规格三个场景。先证明现在的代码会把移出名单的那篇列出来、算进总数、给出详情和图片。分页：三篇里中间那篇藏起来，每页 1 条，逐页核对总数、条数、内容；空页也对。详情与图片的 404 和不存在的编号逐字节相同。加回名单后列出、能通过；另一篇能退回。一条测试守住「名单还在就照常显示、能通过、能退回」，测试名写明是为了以后的停写。作者自己退出、注销的测试不变。
- GREEN: 加一个条件，不改别处。
- Verify: `test_review_off_list`、所有 `test_review_*`、`test_author_leave`；mypy、ruff
- Commit: `feat(api): hide the submissions of an account that is off the list`

### Task 15: 给其他作者的文字改准（紧接 Task 13，单独提交）
- OpenSpec tasks: 3.6
- Proves: author-profile / 编辑页说明署名；post-authoring / 文章管理列表、按文章状态提供操作、写作页显示我的额度；post-review / 再次提交前先看到退回原因；design D21
- Files: Modify `features/post-authoring/{messages,confirmText}.ts`、`{BylineNote,PostTable,QuotaCard,ReviewNote,Editor,Actions}.tsx` 与各自测试、`e2e/{write-review,write-quota,authors}.spec.ts`
- Interfaces: 接口不变。给作者的文字沿用 `…ForWriters`；`submitConfirm`、`discardConfirm` 从 `review.state` 知道是不是被退回的；有没有署名由编辑页已经读过的作者资料决定，不多发请求
- RED: 中文逐字用规格里的句子；英文：
  - 署名：`Published under the name “{name}” once approved`
  - 说明：`Drafts you haven’t submitted are visible only to you on the site, and they don’t appear in the site owner’s admin pages either. Once you submit a post for review, the site owner can see the version you submitted. The site owner maintains the server and database and can technically access what is stored.`
  - 查看：`View`；没保存的字：`You can save it after you withdraw the post`
  - 放弃：`The reason the site owner wrote is deleted too`；再次提交：`Once you submit again, the reason for the last return is deleted`；撤回：`Withdrawing doesn’t give back a submission`
  - 额度：`Withdraw a post, or wait for the site owner to decide`
  - 公开的地方：中文「通过后，所有人都能在博客首页和 /posts/{slug}/ 看到它，不用登录」，英文 `Once approved, anyone can see it on the blog home and at /posts/{slug}/, without signing in`；署名：中文「会写着你的笔名」，英文 `It shows your pen name`
  - 停下：`Nothing was submitted just now. Once you’ve read the reason, choose “Submit for review” again.`
  资料功能关着时没有署名那一句；资料读不出来时仍写。没被退回的没有「原因会删掉」。作者的提交与下线确认框在两种语言里都没有 curryxu.com。「刚才没有提交」只在这样停下以后出现，离开这个状态就没有，读屏读得到。等待审核的三种文章（新文章、已发布、已下线）列表里都写「查看」。站长的 18 份快照不变。
- GREEN: 只改文字和显示它们的条件；相关截图重截。
- Verify: `pnpm --dir apps/web exec vitest run src/lib src/features/post-authoring src/app`；`make e2e E2E_ARGS="e2e/write-review.spec.ts e2e/write-quota.spec.ts e2e/authors.spec.ts"`
- Commit: `feat(web): tell writers what submitting, withdrawing and discarding do`

### Task 16: 独立复查查出的几处
- OpenSpec tasks: 3.7
- Proves: post-authoring / 按文章状态提供操作；post-review / 提交次数上限；design D9、D21
- Files: Modify `app/core/quota/__init__.py`、`app/content/admin_service.py`、`features/post-authoring/{BylineNote,Editor,Actions,SaveStatus}.tsx`、`{confirmText,messages}.ts`、`lib/admin-api.ts` 与各自测试、`e2e/write-review.spec.ts`
- Interfaces: 接口不变。`KeyedWindowCounter.give_back(key, taken)` 把 `taken` 时扣的一次还回去，只还给它所在的窗口；`submit_limit` 的失败多一个 `until`（毫秒），来自响应的 `retryAfterSeconds`
- RED: 存库失败两次以后成功，次数是 1，窗口从成功的那次算起；只剩一次时两个请求同时提交恰有一个成功；换了窗口以后不把旧的还到新窗口。确认框五种资料状态：有笔名写出名字，功能关着、没有资料、读不出来、还没读到都不写。次数用完写明时间，没有剩余秒数时写原来那句。
- GREEN: 先扣再存，存不成就还。
- Verify: `test_window_counter`、`test_review_submit`；`pnpm --dir apps/web exec vitest run src/lib src/features/post-authoring`；`make e2e E2E_ARGS="e2e/write-review.spec.ts"`
- Commit: `fix(api): count only the submissions that were stored`、`fix(web): name the pen name only where the post will show one`

### Task 17: 与 update-guest-limits 接在一起
- OpenSpec tasks: 2.8
- Proves: post-review / 站长处理时不久等；design D16、D22
- Files: Modify `app/core/db/repositories.py`、`app/content/review/{router,service}.py`、`app/content/admin_service.py`、`features/post-authoring/{messages,reasons,saveController}.ts`、`serverReasons.json`；Create `tests/integration/test_review_while_busy.py`
- Interfaces: 通过与退回多一种 429：`writer_leaving`、`review_busy`，带 `retryAfterSeconds`；`refusalProblem(code)` 认得这两个，供后台页面用
- RED: 图片真的卡在存储里、退出或注销在等：通过与退回都在上限时得到 429，库里一行没变，连接已放开，放行后再试是 409；没有退出时立刻成功；工作稿行被占着时是 `review_busy`。作者的名额满了时提交得到 `too_fast`，不扣提交次数。页面：提交第一次没有回音、第二次得到 `too_fast` 时不说「提交审核失败」。
- GREEN: 只给这一个事务设 `lock_timeout`。
- Verify: `test_review_while_busy`、所有 `test_review_*`、`test_leave_while_busy`；Vitest
- Commit: `feat(api): bound how long the site owner waits to decide`

### Task 18: 与 add-owner-blog-stats 接在一起
- OpenSpec tasks: 2.9
- Proves: post-review / 没通过的内容不公开；owner-stats / 一个账号的详情；design D23
- Files: Modify `app/content/review/repositories.py`、`app/content/owner_stats/service.py`、`tests/integration/{test_review_privacy,test_owner_stats}.py`
- Interfaces: 接口的形状不变，`pending` 不再总是空；`review.repositories.submission_times(session, user_id) -> Sequence[datetime]`
- RED: 等待审核的出现，新的在前；被退回、撤回、通过、不在名单里的都不出现；响应里没有标题、地址、退回原因。总后台的三个接口里找不到没通过的内容，逐个去掉「已发布」条件都有测试失败。
- GREEN: 用 `_waits_as_submitted`，不另写条件。
- Verify: `test_owner_stats`、`test_review_privacy`
- Commit: `feat(api): tell the site owner's console when submissions were handed in`

### Task 10: 收尾
- OpenSpec tasks: 3.4
- Proves: 全部
- Files: Modify `docs/baseline/prod.md`（§3 加 `post-review`）；Create `openspec/changes/add-post-review/verification.md`
- Interfaces: 无
- RED: 无新测试（文档与验证）
- GREEN: 合最新 origin/main，重新生成接口客户端；迁移接到最后一个后面。
- Verify: 草稿 PR 上的 `make check` 与 `make e2e`；结果与提交号写进 verification.md
- Commit: `docs(spec): record the evidence of add-post-review`

## Review Focus

1. 有没有任何一条路能让站长以外的人的内容变成 `published` 而不经过 `approve`。
2. 站长看的时候，作者撤回、改、下线、删图、再提交：通过必须失败或公开的就是看到的。
3. 审核接口对作者本人也是 404，没过两步验证的站长仍是 403。
4. 正文里任何写法的图片编号在通过时都已有图。
5. 站长自己的写作、发布、代存逐字不变。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2、1.5 | 2 |
| 1.3 | 3 |
| 1.6 | 11 |
| 1.7、1.8 | 12 |
| 1.4、2.1 | 4 |
| 2.2 | 5 |
| 2.3、2.4 | 6 |
| 2.5、2.6 | 7 |
| 2.7 | 14 |
| 2.8 | 17 |
| 2.9 | 18 |
| 3.1 | 8 |
| 3.2、3.3 | 9 |
| 3.5 | 13 |
| 3.6 | 15 |
| 3.7 | 16 |
| 3.4 | 10 |
