# Implementation Plan: add-author-api

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development。步骤用 `- [ ]` 跟踪。

**Goal:** 作者能经 `/api/v1/admin/` 新建、保存、发布、下线文章与删除草稿；网站看起来不变。

**Architecture:** 身份校验放 `app/core/auth.py`；写作逻辑在 `app/content/`，未发布内容存 `post_working_copies`，发布时写进 `posts` 与 `post_slugs`。作者编号经 SSM SecureString 注入 api 容器。

**Tech Stack:** FastAPI、SQLAlchemy 2 异步、Alembic、PostgreSQL 16、PyJWT、httpx、CloudFormation、bash。

Spec: openspec/changes/add-author-api/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints

- 「绿灯 = `make check` 通过。」（arch.md §2）链路行为另跑 `make e2e`。
- 「`routers → services → repositories → models`」「`services` 放业务规则，不依赖 FastAPI。」「`repositories` 是**唯一**发 SQL 的地方。」「`core` 不得依赖 `content` 或 `tools`」（arch.md §3）
- 「所有后端调用经 `lib/` 里**生成的**接口客户端」「权限检查在**服务端**做」（arch.md §3）
- 「错误响应统一用 RFC 9457 `application/problem+json`。」「列表接口分页：`page` 与 `page_size`（默认 10，最大 50）。」（arch.md §3）
- 「表与列用 `snake_case`，时间一律 `timestamptz`（UTC），每张表有 `created_at` 与 `updated_at`。」「**已应用的迁移文件不得修改**」（arch.md §3）
- 「配置只来自环境变量，用 `pydantic-settings` 加载并校验；密钥不进代码与镜像。」「所有外部调用（HTTP、AI、邮件）**必须设置超时**。」「**不记录密码、令牌、手机号、证件号与完整请求体**」「依赖要锁版本」（arch.md §4）
- 「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」「测试数据由测试自己创建并清理」（arch.md §5）
- 只有 `/api/v1/admin/` 读 `cx_access`；令牌与账号编号不进日志、数据库、错误响应、仓库与 CI 输出（specs）。仓库公开：不写邮箱、账号 ID、密钥、任何账号编号。测试用自签密钥与假公钥接口，不访问真实服务。
- admin 响应一律 `Cache-Control: private, no-store`；不加 CORS 头。
- 长度按码点：title 120、summary 300、slug 草稿 200（发布时 `^[a-z0-9-]{1,100}$`）、bodyMarkdown 100000。
- 每个 Task 走 RED → GREEN → 重构，提交用 Conventional Commits。不手改 `openspec/specs/`。
- **合并前 MUST 确认新隐私政策已上线**（`https://curryxu.com/legal/privacy` 有「打开写作后台或在那里操作时，博客会读取它」的说明）。可以开 PR；不做本地合并，PR 描述写明这一前提（design D16）。

## Review Focus

1. 自动保存的响应丢了、之后又继续打字，再用旧版本号保存：409 且不覆盖（Task 5）。
2. 发布的响应丢了后重试同一版本：409，`current.status` 为 `published`，发布时间不变（Task 6）。
3. 120 个 emoji 的标题按码点算通过，121 个拒绝（Task 5）。
4. 两篇几乎同时发布同一地址：一篇成功，另一篇 `slug_taken`，不是 500（Task 6）。
5. 正文开头缩进的代码块与 CRLF 换行：发布后与保存时逐字符相同（Task 6）。

## Tasks

### Task 1: 前置核对与工作稿表

- OpenSpec tasks: 1.1
- Proves: post-content / 文章内容与状态（草稿可缺字段）；post-authoring / 新建与读取文章

**Files:**
- Create: `apps/api/alembic/versions/<当天日期>_0007_post_working_copies.py`、`apps/api/tests/integration/test_working_copy_schema.py`
- Modify: `apps/api/app/content/models.py`、`apps/api/tests/integration/test_migrations.py`

**Interfaces:**
- Produces: `PostWorkingCopy(TimestampMixin, Base)`，表 `post_working_copies`：`id: uuid pk`、`slug, title, summary, body_markdown: str`（非空，server_default `''`）、`version: int`（非空，默认 1，`version >= 1`）、`deleted_at: datetime | None`。无外键。

- [ ] **Step 1: 核对前置，任一不符就停下用 `/openspec-update-change` 修订。** 先把 main 合入本分支，然后确认：
  - `add-backend-runtime`、`add-post-reading` 已归档：`ls openspec/changes/archive` 含两者，`openspec/specs/post-content/spec.md` 存在且三条需求名与本 change 的 MODIFIED 一致（场景有出入则以主规格为底重写 delta）。
  - `apps/api/app/content/{models,repositories,services,schemas,routers}.py`、`Post`、`PostSlug`、`services.reading_minutes(markdown: str) -> int`、`Settings.public_site_url`、`apps/web/src/proxy.ts`、生成客户端 `listPosts` 存在；alembic head 为 0006。
  - `deploy/cfn/app.yaml` 有 api 容器及其 `Secrets`（`DB_PASSWORD`）；`deploy/release.sh`、`rollback.sh` 读 `base` 输出当栈参数；`base.yaml` 有 `ExecutionRole`。
- [ ] **Step 2: RED。** `test_工作稿可以只有部分字段`（只给 id → 其余为 `''`、version 1）；`test_迁移回填已有文章`（升到 0006，插 1 篇 published 加当前与历史 slug，升 head → 工作稿 1 行，id、当前 slug、标题、摘要、正文相同）。Run: `cd apps/api && uv run pytest tests/integration/test_working_copy_schema.py`，Expected: FAIL（无此模型）。
- [ ] **Step 3: GREEN。** 模型加迁移；回填用 `INSERT … SELECT` 联 `post_slugs.is_current`；`downgrade` 删表。
- [ ] **Step 4: Verify。** `make test` 通过（含 `alembic check`）。勾 1.1，提交 `feat: add post working copies`。

### Task 2: 令牌校验与配置

- OpenSpec tasks: 1.2
- Proves: integration-curryxu / 按登录服务约定校验访问令牌；post-authoring / 身份服务不可用时拒绝

**Files:**
- Create: `apps/api/app/core/auth.py`、`apps/api/tests/{auth_keys.py,unit/test_auth.py}`
- Modify: `apps/api/app/core/{config,errors,log_redaction}.py`、`apps/api/app/main.py`、`apps/api/pyproject.toml`、`uv.lock`

**Interfaces:**
- Produces: `Settings.auth_service_url: str = "https://curryxu.com"`、`Settings.author_account_id: SecretStr | None`；`Identity(sub: str, mfa: bool)`（frozen dataclass）；`TokenVerifier(service_url: str, http: httpx.AsyncClient, clock: Callable[[], float] = time.monotonic)`，`async verify(token: str | None) -> Identity`；`ForbiddenError(DomainError)` 403；失败抛 `UnauthorizedError(extra={"code":"unauthenticated"})` 或 `ServiceUnavailableError(extra={"code":"auth_unavailable"})`；`app.state.token_verifier`（lifespan 内建、关闭时 `aclose`）。`tests/auth_keys.py`：`make_keypair(kid)`、`sign(private_key, kid, **claims) -> str`、`jwks(*keys) -> dict`。
- [ ] **Step 1:** `uv add "pyjwt[crypto]>=2.15.1" "httpx>=0.29.0"`（httpx 移出 dev 组）；把新增与传递依赖的版本、许可证记入 verification.md。
- [ ] **Step 2: RED。** 公钥接口用 `httpx.MockTransport`。
  - `test_合格令牌` → `Identity(sub, mfa=True)`。
  - `test_不合格令牌`：HS256、他人私钥、`iss` 错、`aud="mysecretary-events"`、`exp` 过期 31 秒、缺 `sub`、`sub` 为数字或空串、缺 `exp`、无 `kid`、`None`、`"abc"` → 401。
  - `test_amr形状不对`：缺、`"mfa"`、`["pwd"]` → `mfa is False`。
  - `test_时钟误差与换钥`：过期 20 秒通过；缓存后新 `kid` 在 30 秒后通过且公钥接口共请求 2 次；30 秒内的第二个未知 `kid` 不再请求。
  - `test_取不到公钥`：超时、500、非 JSON → 503；`test_恢复后可重试`（时钟 +30 s）；缓存超过 1 小时且刷新失败时已知 `kid` 仍通过。
  - 配置：`AUTH_SERVICE_URL` 带路径、结尾斜杠被拒；`app_env=production` 时 http 被拒；`author_account_id` 缺省与空串都可启动且视为未配置；`repr(settings)` 不含编号。
  - Run: `cd apps/api && uv run pytest tests/unit/test_auth.py tests/unit/test_config.py`，Expected: FAIL（`app.core.auth` 不存在）。
- [ ] **Step 3: GREEN。** `jwt.decode(..., algorithms=["RS256"], audience="curryxu", issuer=service_url, leeway=30, options={"require":["exp","iss","aud","sub"]})`；公钥 URL `service_url + "/api/auth/jwks.json"`，超时 3 s；`asyncio.Lock` 合并并发取；缓存 3600 s，两次请求间隔 ≥30 s。最近一次取成功而无此 `kid` → 401，取失败且缓存无此 `kid` → 503。日志只记 code 与异常类名。`log_redaction` 的敏感键加 `cx_access`。
- [ ] **Step 4: Verify。** `make check` 通过。勾 1.2，提交。

### Task 3: 写作接口守卫与错误体

- OpenSpec tasks: 1.3
- Proves: post-authoring / 写作接口只对作者开放、作者配置缺失时一律拒绝、写请求只接受本站来源、写作接口的响应不被缓存

**Files:**
- Create: `apps/api/app/core/admin.py`、`apps/api/app/content/admin_router.py`、`apps/api/tests/integration/{admin_client.py,test_admin_access.py}`
- Modify: `apps/api/app/core/{problem,openapi}.py`、`apps/api/app/{router,main}.py`

**Interfaces:**
- Consumes: `TokenVerifier.verify`、`ForbiddenError`。
- Produces: `async require_author(request: Request) -> None`；`admin_router = APIRouter(prefix="/admin", dependencies=[Depends(require_author)])`（挂到 `api_v1`）；`FieldError(field: str, code: str, message: str)`、`CurrentVersion(version: int, saved_at: datetime, status: str)`；`ProblemDetails` 新增可选 `code`、`errors: list[FieldError] | None`、`current: CurrentVersion | None`；`install_admin_middleware(app)`。测试夹具 `admin_client(mfa=True, sub=AUTHOR, origin="https://blog.curryxu.com", author=AUTHOR)`，`AUTHOR="900000000123"`。
- [ ] **Step 1: RED。** 先加只返回空页的 `GET /api/v1/admin/posts` 与占位 `POST`。用例按四个 Requirement 的全部 Scenario 写：401 四种（含仅带 Authorization 头）、两种 403 及 code、未配置 → `not_author`、Origin 四种 403 与正确来源通过、GET 无 Origin 通过、错误来源且无令牌 → `origin_not_allowed`、200 与 401 都带 `private, no-store`、`Content-Length` 超 1048576 → 413。Expected: FAIL（404）。
- [ ] **Step 2: GREEN。** 顺序：方法不在 GET/HEAD/OPTIONS 时比对 `Origin == settings.public_site_url` → `verify(request.cookies.get("cx_access"))` → `mfa` → `sub == author_account_id`（未配置即不等；用 `hmac.compare_digest`）。中间件只对 `/api/v1/admin/` 路径加响应头与 413；未捕获异常的处理器对 admin 路径也加该头。admin 路径的请求校验错误带 `code="validation_failed"` 与 `errors`，不含输入值；公开接口错误体不变。
- [ ] **Step 3: Verify。** `uv run pytest tests/integration/test_admin_access.py tests/unit/test_layering.py`，再 `make check`。勾 1.3，提交。

### Task 4: 新建、列表、读取

- OpenSpec tasks: 2.1
- Proves: post-authoring / 新建与读取文章、重复新建不产生重复草稿

**Files:**
- Create: `apps/api/app/content/{admin_repository,admin_service,admin_schemas}.py`、`apps/api/tests/integration/test_admin_posts.py`
- Modify: `apps/api/app/content/admin_router.py`、`apps/api/app/core/errors.py`

**Interfaces:**
- Produces: `PostInput(slug, title, summary, body_markdown: str = "")`（camelCase、`extra="forbid"`）；`CreateInput(PostInput)` 加 `id: UUID`（必填）；`GoneError(DomainError)` 410；`AdminService.create(data) -> tuple[AdminPost, bool]`（第二项为是否新建，路由据此回 201 或 200）；列表、读取一律排除 `deleted_at` 非空的行；`AdminPostSummary` 与 `AdminPost(AdminPostSummary)` 加 `body_markdown`、`reading_minutes: int`（列表条目不带），字段见 design「接口约定」；`reading_minutes` 由 `to_admin_post` 对工作稿正文调用现有的 `services.reading_minutes` 得出，保存、发布、下线、放弃都经它返回；`AdminPostPage(items, page, page_size, total)`；路由名 `list_admin_posts`、`create_admin_post`、`get_admin_post`；`AdminService.to_admin_post(copy, post | None, public_slug | None) -> AdminPost`。
- [ ] **Step 1: RED。** `test_只有标题的草稿`（201、`draft`、version 1、`publishedAt`/`publicUpdatedAt`/`publicSlug`/`publicUrl` 为 null、`hasUnpublishedChanges` false）；`test_空列表`；`test_不存在的文章`（404 `not_found`）；按 `savedAt` 倒序、`page_size=51` → 400、条目无 `bodyMarkdown` 与 `readingMinutes`；`test_空正文的阅读时长`（新建与读取都是 1）；读取 600 汉字加 200 英文单词的工作稿得 3；`test_响应丢失后重发`（200、内容与版本不变、总数 1）；`test_两个相同请求同时到达`（201 与 200、一行）；`test_编号不合格`（缺、`abc` → 400，field `id`）；直接插一行无工作稿的 `posts` 后用其 id 新建 → 409 `id_in_use`；直接置 `deleted_at` 后同编号新建 → 410 `post_deleted`、读取 404、列表不含。Expected: FAIL。
- [ ] **Step 2: GREEN。** 无工作稿而有 `posts` 行 → 409；否则 `INSERT … ON CONFLICT (id) DO NOTHING`，未插入则读已有行：已删 → 410，否则 200。新建路由声明 `problem_responses(400,401,403,409,410,503)`。状态取 `posts.status`，无行为 `draft`；`hasUnpublishedChanges`：有 `posts` 行且（`title/summary/slug` 去首尾空白后或 `body_markdown` 原文与线上不同）；`publicUrl` 仅 published：`public_site_url + "/posts/" + slug + "/"`。
- [ ] **Step 3: Verify。** `make check`。勾 2.1，提交。

### Task 5: 保存与版本冲突

- OpenSpec tasks: 2.2
- Proves: post-authoring / 保存只改工作稿、版本冲突不覆盖、字段限制与错误定位

**Files:**
- Modify: `apps/api/app/content/{admin_repository,admin_service,admin_schemas,admin_router}.py`
- Test: `apps/api/tests/integration/test_admin_save.py`

**Interfaces:**
- Produces: `SaveInput(PostInput)` 加 `version: int`，四个内容字段改为必填；`repository.lock_working_copy(post_id, include_deleted: bool = False) -> PostWorkingCopy | None`（`FOR UPDATE`；默认把已删行当不存在 → 404，且先于「内容相同即成功」的判断）；`service.check_version(copy, version, status) -> None`，抛 `ConflictError(extra={"code":"version_conflict","current":…})`；`ValidationFailed(BadRequestError)` 带 `errors`；路由名 `save_admin_post`。
- [ ] **Step 1: RED。** 三个 Requirement 的全部 Scenario；`test_两台设备先后保存`用两个并发请求再断言恰一个 200 一个 409；`test_响应丢失后重发同样内容`（200、version 4）；Review Focus 1、3；标题含 `\n`、摘要含 `\t`、任一字段含 NUL → 400；正文含换行与制表符通过。错误 code 为 `too_long` 或 `invalid_format`，`message` 为中文。「读者看不到」用例经公开接口断言。Expected: FAIL（405）。
- [ ] **Step 2: GREEN。** 事务：锁行 → 四字段与现值全同则直接返回 200（版本不变）→ 比版本 → 写入、`version + 1` → commit。长度与字符检查在 service，新建接口共用。
- [ ] **Step 3: Verify。** `make check`。勾 2.2，提交。

### Task 6: 发布与更新

- OpenSpec tasks: 3.1
- Proves: post-authoring / 发布与更新、地址变更在发布时生效；post-content / 更新时间只随公开内容变化、文章别名唯一且不复用

**Files:**
- Modify: `apps/api/app/content/{admin_repository,admin_service,admin_schemas,admin_router}.py`
- Test: `apps/api/tests/integration/test_admin_publish.py`

**Interfaces:**
- Consumes: `lock_working_copy`、`check_version`、`ValidationFailed`。
- Produces: `VersionInput(version: int)`；`service.publish(post_id, version) -> AdminPost`；`repository.set_current_slug(post_id, slug)`、`repository.update_post(post_id, *, touch_updated_at: bool, **values)`；路由名 `publish_admin_post`。
- [ ] **Step 1: RED。** 三个 Requirement 与「更新时间」的 Scenario，经公开接口断言 200、301、404 与时间；Review Focus 2、4、5；`test_阅读时长按编辑中的正文计算`（线上 10 汉字，保存长正文后 admin 响应为 3、公开详情仍为 1，发布后公开详情为 3）；已发布且无变化的发布返回 200、版本与更新时间不变；缺字段时 `errors` 一次列全。「下线后再发布」与下线场景先直接改库造数据。Expected: FAIL（404）。
- [ ] **Step 2: GREEN。** 事务内：锁 → 版本 → 校验（`title/summary/slug` 去空白后非空，slug 匹配规则；正文 `strip()` 非空但原样写入）→ 地址归属别的文章则 `slug_taken` → 无 `posts` 行则插入（`id` 同工作稿，`published_at = updated_at = func.now()`）；有则用 Core `update()`，内容或地址无变化时显式 `updated_at=Post.updated_at` 压住 `onupdate` → 换 slug：旧行 `is_current=False` 先 flush，再插入或启用 → 工作稿 `version + 1`。slug 主键 `IntegrityError` 回滚后同样转 `slug_taken`。
- [ ] **Step 3: Verify。** `make check`。勾 3.1，提交。

### Task 7: 下线、放弃修改、删除草稿与契约

- OpenSpec tasks: 3.2
- Proves: post-authoring / 下线、放弃修改、删除草稿；post-content / 草稿与下线文章永不对外

**Files:**
- Modify: `apps/api/app/content/{admin_repository,admin_service,admin_router}.py`、`apps/api/openapi.json`、`apps/web/src/lib/api-client/`（生成）、`apps/web/src/lib/api-client.test.ts`
- Test: `apps/api/tests/integration/test_admin_unpublish_discard.py`

**Interfaces:**
- Consumes: `VersionInput`、`update_post`。
- Produces: 路由名 `unpublish_admin_post`、`discard_admin_post`、`delete_admin_post`（`POST …/delete`，204）；`service.delete_draft(post_id, version) -> None`；客户端八个 admin 操作。
- [ ] **Step 1: RED。** 三个 Requirement 的全部 Scenario（删除的含：迟到的四项全空保存得 404 而不是 200、重复删除 204、无 Cookie 401、错误 Origin 403）；过期版本 409（四个操作都测）；`not_published`（草稿下线、草稿放弃、已下线再下线）；下线文章可放弃修改；客户端测试列出八个操作。Expected: FAIL。
- [ ] **Step 2: GREEN。** 下线只改 `status`，`updated_at` 压住。放弃：工作稿四字段写回 `posts` 与当前 slug 的值，`version + 1`。删除：锁行（`include_deleted=True`）→ 已删则 204 → 有 `posts` 行则 409 `not_draft` → 比版本 → 置 `deleted_at`、四字段清空。除新建外各路由声明 `responses=problem_responses(400,401,403,404,409,503)`。
- [ ] **Step 3: Verify。** `make api-client` 后 `make check`。勾 3.2，提交。

### Task 8: 隐私与经站点链路

- OpenSpec tasks: 4.1、4.2
- Proves: integration-curryxu / 只在写作接口读取登录 Cookie、登录凭据与账号编号不外泄；post-authoring / 写请求只接受本站来源

**Files:**
- Create: `apps/api/tests/integration/test_credential_privacy.py`、`apps/web/e2e/admin-api.spec.ts`
- Modify: `scripts/e2e.sh`（api 进程 `AUTH_SERVICE_URL=http://127.0.0.1:9`；不设 `PUBLIC_SITE_URL`，沿用默认）

**Interfaces:**
- Consumes: `admin_client`、`auth_keys`、e2e 的 `seedPosts`/`clearPosts`。
- [ ] **Step 1: RED。** 集成：`test_公开接口不读登录Cookie`（带有效令牌与不带的响应体相同，假公钥接口请求数 0）；`test_各种结果下的日志与数据库`（DEBUG；跑 401、两种 403、503、400、409、发布；捕获的 stdout 与全部表全部行的文本不含各令牌与 `AUTHOR`）。e2e：经站点 `PUT /api/v1/admin/posts/<随机 uuid>`，body 含 100000 个汉字：`Origin: https://evil.example` → 403 `origin_not_allowed`；`Origin: https://blog.curryxu.com` 无 Cookie → 401；带现场生成的 RS256 格式令牌（`node:crypto`，带 `kid`）→ 503 `auth_unavailable`。另：带该 `cx_access` 打开首页与一篇文章，状态与正文同不带时，页面无 `/write` 或 `/admin` 链接。
- [ ] **Step 2: GREEN。** 这些行为前面的 Task 已实现，只在断言失败处修。为确认用例能失败，先把带令牌那条的期望写成 401 跑一次，看到它报错后改回 503。若 Cookie 或 Origin 未到达后端，停下报告。
- [ ] **Step 3: Verify。** `make check`；`make e2e`。勾 4.1、4.2，提交 `test:`。

### Task 9: 部署：参数、权限与注入

- OpenSpec tasks: 5.1、5.2
- Proves: post-authoring / 作者配置缺失时一律拒绝；integration-curryxu / 登录凭据与账号编号不外泄（部署输出）

**Files:**
- Modify: `deploy/infra.sh`、`deploy/cfn/{base,app}.yaml`、`deploy/{release,rollback}.sh`、`deploy/lib/common.sh`、`deploy/tests/{assert_templates.py,run.sh,fakes/aws}`

**Interfaces:**
- Produces: `AUTHOR_PARAMETER_NAME="/curryxu-blog/author-account-id"`；`ensure_author_parameter`（成功后置 `AUTHOR_PARAMETER_EXISTS=true|false`）；`base.yaml` 参数 `AuthorParameterExists`（默认 `false`）与条件输出 `AuthorParameterArn`；`app.yaml` 参数 `AuthorParameterArn`（默认空串）；`author_parameter_arn` 函数（输出为 `None` 时打印空串）。
- [ ] **Step 1: RED。** 脚本测试（假 aws 记录参数与 stdin）：已存在 → 不提示、不 `put-parameter`、输出 `true`；不存在且输入数字 → `put-parameter --type SecureString --value file:///dev/stdin`，编号只出现在 stdin，不在任何 argv 与脚本输出；直接回车或无终端输入 → 跳过、告警、退出 0、`false`；输入非数字 → 非 0 且不写入；查询出错（非 `ParameterNotFound`）→ 停；`release.sh`、`rollback.sh` 在有无 `base` 输出时分别传 ARN 与空串。模板断言：执行角色对该参数只有 `ssm:GetParameters` 且资源恰为它；输出带条件；api 容器仅在参数非空时有 `AUTHOR_ACCOUNT_ID` Secret；站点容器没有；`ci.yaml` 无 `ssm:`。Run: `bash deploy/tests/run.sh`，Expected: FAIL。
- [ ] **Step 2: GREEN。** 查询用 `get-parameter --query Parameter.Name`（不解密）；`read -r -s`；格式 `^[0-9]{1,20}$`；写入带 `--tags Key=Project,Value=curryxu-blog`、不带 `--overwrite`，写后再查一次确认存在。提示文案含 design D4 的三步查法。模板用 `!If` 加 `AWS::NoValue`。`release.sh`、`rollback.sh` 总是传 `AuthorParameterArn=`。
- [ ] **Step 3: Verify。** `make deploy-check` 与 `make check` 通过。勾 5.1、5.2，提交。

### Task 10: 文档与基线

- OpenSpec tasks: 6.1、6.2
- Proves: 无新行为（纯文档，不走 TDD；以 diff 与 `make check` 验证）

**Files:**
- Modify: `deploy/README.md`、`docs/baseline/arch.md`、`README.md`

- [ ] **Step 1:** README 写：D4 的查编号步骤；上线手动步骤（design D20：只跑 `infra`，合并前从本分支的 worktree 跑，`DEPLOY_ENV_FILE` 指向主检出的配置文件，不写本机绝对路径）；「production Environment」一节的设置步骤与只读核对的预期输出、排错里「重新批准」那句改成没有必需审批人的现状，「CI 凭证」一节写清审批人已由 owner 去掉、想恢复时怎么加回来（`deploy/tests/run.sh` 要求该节含「必需审批人」，不改用例）；同节写明「只有 `main` 能发布」靠 `production` 的部署分支限制、「进 `main` 的代码都过了检查」靠 `main` 的保护规则（只能经 PR 合并、不能强推与删除、`e2e` 与 `security` 必须通过、审批人数 0、无人可绕过），只读核对命令 `gh api repos/CurryXuXiaoGang/blog/rules/branches/main --jq ".[].type"` 应输出 `deletion`、`non_fast_forward`、`pull_request`、`required_status_checks`（只写进文档，实施时不运行）；只做一次且已完成的旧步骤不重写，注明当时还有审批；`README.md` 的发布说明同改；停在各步时线上状态；不要删参数、要停用改成 `0` 后 `restart`；改值后 `restart`；本机联调变量（design D12）。
- [ ] **Step 2:** arch.md：§1「密钥与配置」行注明例外「作者账号编号存 SSM SecureString（`add-author-api`，owner 2026-12-27 批准）」；§7「账号」写后端校验方式（`cx_access`、RS256 与 JWKS、只在 `/api/v1/admin/`）、「角色与权限」写作者判定与 `amr` 含 `mfa`、「密钥与权限」行补该例外；遗留事项「后端识别登录用户」「作者角色与 TOTP」改为已决定并指向本 change；§1「CI/CD」行与 §8「发布」一条去掉手动批准，写明合并到 `main` 即发布（owner 2026-12-28，design D20）。
- [ ] **Step 3: Verify。** `git diff docs/baseline/arch.md` 只含上述位置；`make check`。勾 6.1、6.2，提交 `docs:`。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 1.3 | 3 |
| 2.1 | 4 |
| 2.2 | 5 |
| 3.1 | 6 |
| 3.2 | 7 |
| 4.1 | 8 |
| 4.2 | 8 |
| 5.1 | 9 |
| 5.2 | 9 |
| 6.1 | 10 |
| 6.2 | 10 |
