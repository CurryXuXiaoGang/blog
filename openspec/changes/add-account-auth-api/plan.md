# Implementation Plan: add-account-auth-api

Spec: openspec/changes/add-account-auth-api/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

> **For agentic workers:** REQUIRED SUB-SKILL: 用 superpowers:subagent-driven-development 逐个 Task 执行本计划，步骤用复选框（`- [ ]`）跟踪。

**Goal:** 在本仓库用 FastAPI 交付 `account` 能力的认证接口：验证码注册、登录、续期、退出、当前用户、协议文档与同意，带来源限流、problem+json 错误格式和可生成客户端的 OpenAPI。

**Architecture:** 全部代码在 `apps/api/app/core/` 下，按 `routers → services → repositories → models` 分层；时间、邮件、数据库会话都经依赖注入，使每个 Scenario 都能在真实 PostgreSQL 加假时钟、假邮件下被稳定证明。账号库独立于 mysecretary，契约以 mysecretary 的实现为准，差异见 design.md D9。

**Tech Stack:** Python 3.14、FastAPI + Pydantic v2、SQLAlchemy 2（异步）+ psycopg 3 + Alembic、PostgreSQL 18、pytest + testcontainers + httpx；新增依赖 `argon2-cffi`、`PyJWT`、`email-validator`、`boto3`。

## 占位符

`chore-bootstrap-site` 还没有做，下列骨架信息现在写不出真实的路径或命令（docs/sdd/sdd-standard.md §3.5）。占位符没有替换之前不得 apply，`gate-apply` 会检查；骨架落地后用 `/openspec-update-change add-account-auth-api` 把它们换成真实值，并重新过 G1。

| 占位符 | 含义 | 来源 |
|---|---|---|
| `<API_TEST_CMD>` | 在 `apps/api` 里运行 pytest 的命令前缀（工作目录、是否经 uv），后面接测试文件或 `文件::测试名` | chore-bootstrap-site；arch.md §1 只定了 uv 与 pytest，§2 的 `make test` 是全量命令 |
| `<API_APP_FACTORY>` | FastAPI 应用的创建入口（模块路径与函数名）；本 change 在它上面挂路由与异常处理 | chore-bootstrap-site；arch.md §3 只定了 `apps/api/app/` |
| `<DB_BASE_MODEL>` | SQLAlchemy 声明基类，以及 `created_at`、`updated_at` 公共列的位置 | chore-bootstrap-site；arch.md §3 数据库约定要求每张表有这两列 |
| `<DB_SESSION_DEP>` | 异步数据库会话的 FastAPI 依赖，以及会话工厂（`async_sessionmaker[AsyncSession]`）的位置 | chore-bootstrap-site；arch.md §1 |
| `<PG_TEST_FIXTURE>` | 用 testcontainers 起真实 PostgreSQL、跑 Alembic 迁移、每个测试后清表的 pytest 夹具名称与位置 | chore-bootstrap-site；arch.md §5 |
| `<ALEMBIC_REVISION_CMD>` | 生成新迁移文件的命令 | chore-bootstrap-site；arch.md §2 只定了 `make migrate` |
| `<ALEMBIC_VERSIONS_DIR>` | Alembic 迁移文件所在目录 | chore-bootstrap-site |
| `<SETTINGS_MODULE>` | pydantic-settings 配置类与 `get_settings()` 所在位置；本 change 往里加配置项 | chore-bootstrap-site；arch.md §3 `core/` 含配置 |
| `<LOGGING_SETUP>` | 配置结构化 JSON 日志的位置；本 change 在其上挂脱敏过滤器 | chore-bootstrap-site；arch.md §4、§8 |
| `<API_ADD_DEP_CMD>` | 向 `apps/api` 添加并锁定依赖的命令（uv，工作目录由骨架定） | chore-bootstrap-site；arch.md §1 |
| `<API_CLIENT_DIR>` | `make api-client` 生成的前端接口客户端的输出目录 | chore-bootstrap-site；arch.md §2 只定了命令 |
| `<MAIL_CAPTURE_ENDPOINT>` | 本地邮件捕获工具的接入方式与地址（SES 兼容端点或 SMTP） | chore-bootstrap-site 选型（design.md Open Questions）；若是 SMTP，Task 3 之后要补一个 SMTP 适配器，替换占位符时一并补步骤 |

## Global Constraints

以下逐字摘自 sdd-standard 与适用基线，每个 Task 的要求都隐含这一节。

- docs/sdd/sdd-standard.md §2：文件统一用 UTF-8 + LF。
- docs/sdd/sdd-standard.md §4：**TDD**：每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。
- docs/sdd/sdd-standard.md §4：**绿灯**：以 docs/baseline/arch.md 定义的全量测试命令为准，没定义时先补进基线。不能只跑新测试文件。失败要逐个点名，包括不是你造成的。
- docs/sdd/sdd-standard.md §4：**可追溯**：每个 Scenario 至少由 1 个自动化测试证明；测试名包含 Requirement 或 Scenario 的名称。
- docs/sdd/sdd-standard.md §4：**证据**：命令 + 输出摘要 + commit SHA，写入 verification.md。子 Agent 的「已完成」自述、对话里的总结都不算证据。
- docs/baseline/arch.md §2：仓库根目录的 `Makefile` 是唯一入口，内部分别调用前后端的工具。**绿灯 = `make check` 通过。**
- docs/baseline/arch.md §2：测试**不得访问真实的 AWS 资源、外部服务与 AI**：S3、SQS 用本地兼容实现（moto、MinIO 或 ElasticMQ），邮件用假实现，数据库用容器里的真实 PostgreSQL。
- docs/baseline/arch.md §3：**模块内分层**：`routers → services → repositories → models`，数据只通过 `schemas`（Pydantic）进出边界。`routers` 只做请求解析、鉴权、调用 service、返回；不写业务规则。`services` 放业务规则，不依赖 FastAPI。`repositories` 是**唯一**发 SQL 的地方。
- docs/baseline/arch.md §3：错误响应统一用 RFC 9457 `application/problem+json`。
- docs/baseline/arch.md §3：表与列用 `snake_case`，时间一律 `timestamptz`（UTC），每张表有 `created_at` 与 `updated_at`。外键要有显式索引。对外只暴露 slug 或不可猜测的标识，不暴露自增 id。
- docs/baseline/arch.md §3：迁移用 Alembic，**已应用的迁移文件不得修改**。
- docs/baseline/arch.md §4：ruff 管 lint 与格式化；mypy 对 `apps/api` 用 strict。
- docs/baseline/arch.md §4：业务错误用领域异常，在统一的异常处理里转成 problem+json；不吞异常，不裸 `except`。
- docs/baseline/arch.md §4：配置只来自环境变量，用 `pydantic-settings` 加载并校验；密钥不进代码与镜像。
- docs/baseline/arch.md §4：所有外部调用（HTTP、AI、邮件）**必须设置超时**。
- docs/baseline/arch.md §4：密码用 argon2id 哈希。
- docs/baseline/arch.md §4：日志用结构化 JSON，并经统一的脱敏过滤；**不记录密码、令牌、手机号、证件号与完整请求体**（BR-9）。
- docs/baseline/arch.md §4：禁止：`print` 调试、字符串拼接 SQL、在异步路径里做阻塞调用、在 `routers` 里直接访问数据库。
- docs/baseline/arch.md §5：**不 mock 数据库**：涉及数据读写的测试必须连真实 PostgreSQL，避免 mock 与生产行为分叉。
- docs/baseline/arch.md §5：**权限与隔离必测**：prod.md §8 的 AC-1、AC-2 对应的 Scenario，必须有「用户 A 读不到用户 B 的数据」这类测试。测试数据由测试自己创建并清理，不依赖共享的固定数据。
- docs/baseline/arch.md §7：注册、登录、找回密码、发送邮件的接口必须限流，防止滥用。**CORS**：只允许本站域名。新增依赖要说明用途、许可证与体积。
- docs/baseline/arch.md §9：tsconfig、测试 runner、lint、构建、格式化都**必须排除**：`.worktrees/`、`.superpowers/`、`.sdd/`、`.claude/`。
- docs/baseline/prod.md BR-9：**个人信息最小化**：注册与使用只收集必要的信息；密码、令牌、手机号、证件号等敏感信息不得出现在日志、URL 和埋点里。
- CLAUDE.md 提交约定：Conventional Commits：代码用 feat / fix / test / refactor，一个 change 对应一个分支、一个 PR。

## 本计划的约定

这些是 design.md D11 与 D5 到 D8 的落地方式，每个 Task 都按它们写：

- **测试函数名**：`test_<需求名>__<场景名>`，需求名与场景名原样用中文，空格换成下划线，例如 `test_密码规则__密码超过_64_位`。不对应 Scenario 的辅助测试用 `test_<对象>__<情形>`。步骤里写成 `test_<需求名>__<场景名甲>`、`__<场景名乙>` 的简写，意思是同一行里前面那个 `test_<需求名>__` 前缀，分别接上各个场景名。
- **时间**：一律用注入的 `Clock`，比较用的时间作为参数传进 SQL，不用数据库 `now()`。测试用 `FakeClock`。
- **邮件**：一律经 `EmailSender`。测试用 `FakeEmailSender`，不访问 SES。
- **事务**：repositories 不提交；service 在抛领域异常之前，先提交必须保留的写入（登录失败计数、验证码尝试次数）。来源限流的计数用独立会话与事务。
- **JSON 字段名**：契约是 camelCase；Python 里用 snake_case 加别名，模型继承 `CamelModel`。
- **依赖**：每引入一个依赖，在 verification.md 记下用途、许可证与安装体积（arch.md §7），许可证与体积到 PyPI 页面核对，不凭记忆写。
- **测试夹具的来源地址**：集成测试的 `api` 帮助对象默认每次调用带一个不同的 `X-Forwarded-For`，只有限流相关的测试显式指定来源，避免无关测试触发 10 次/60 秒的限额。

## 文件结构

新增（路径相对 `apps/api/`；迁移文件在 `<ALEMBIC_VERSIONS_DIR>` 下）：

| 文件 | 职责 |
|---|---|
| `app/core/clock.py` | `Clock` 协议与 `SystemClock` |
| `app/core/errors.py` | 领域异常基类与 400、401、404、409、429、503 子类 |
| `app/core/schemas.py` | `CamelModel`：camelCase 别名的 Pydantic 基类 |
| `app/core/problem.py` | `ProblemDetails` 模型与 `install_error_handlers`：把异常转成 problem+json |
| `app/core/log_redaction.py` | 日志脱敏：`redact`、`RedactingFilter`、`install_log_redaction` |
| `app/core/email/sender.py`、`ses.py` | `EmailSender` 协议、`EmailSendError`；SES 适配器 |
| `app/core/auth/models.py` | `User`、`VerificationCode`、`AuthRateLimit` |
| `app/core/auth/repositories.py` | 上述三张表的全部 SQL |
| `app/core/auth/schemas.py` | 请求与响应模型 |
| `app/core/auth/emails.py` | 邮箱规范化 |
| `app/core/auth/passwords.py` | 密码规则、argon2id 哈希 |
| `app/core/auth/tokens.py` | 令牌签发与解码（两把密钥） |
| `app/core/auth/ratelimit.py` | 来源地址提取与固定窗口限流 |
| `app/core/auth/verification.py` | 验证码签发与校验 |
| `app/core/auth/service.py` | `AuthService`：发码、注册、登录、续期 |
| `app/core/auth/deps.py` | FastAPI 依赖：时钟、邮件、限流、当前用户、`AuthService` |
| `app/core/auth/routers.py` | `/auth/*` 与 `/users/me` |
| `app/core/legal/{constants,models,repositories,service,routers}.py`、`seeds/terms.html`、`seeds/privacy.html` | 协议文档表、种子发布、读取与同意接口 |
| `tests/fakes.py` | `FakeClock`、`FakeEmailSender` |
| `tests/unit/…`、`tests/integration/…` | 各 Task 列出的测试文件；`tests/integration/conftest.py` 提供 `api` 帮助对象 |

## Tasks

### Task 1: 统一错误响应与日志脱敏过滤器
- OpenSpec tasks: 1.1
- Proves: account / 接口错误格式 / 业务错误、输入校验失败、限流错误带重试秒数、未预期的服务端错误（机制层，用测试专用路由；以登录触发的在 Task 6 复核）；account / 接口日志不含凭据 / 脱敏过滤器（完整流程在 Task 7）
- Files:
  - Create: `apps/api/app/core/clock.py`、`errors.py`、`schemas.py`、`problem.py`、`log_redaction.py`
  - Modify: `<LOGGING_SETUP>`（调用 `install_log_redaction`）、`<API_APP_FACTORY>`（调用 `install_error_handlers`）
  - Create (tests): `apps/api/tests/fakes.py`（本 Task 只放 `FakeClock`）、`tests/integration/test_error_format.py`、`tests/unit/test_log_redaction.py`
- Interfaces:
  - Consumes: 无。
  - Produces（后面的 Task 都用）：
    - `Clock`（Protocol）：`def now(self) -> datetime`，带时区的 UTC；`SystemClock`。
    - `DomainError(Exception)`：`status_code: int`；`__init__(self, message: str, *, headers: dict[str, str] | None = None, extra: dict[str, object] | None = None)`；子类 `BadRequestError`(400)、`UnauthorizedError`(401)、`NotFoundError`(404)、`ConflictError`(409)、`TooManyRequestsError`(429，`__init__(message: str, retry_after_seconds: int)`，自动带 `extra={"retryAfterSeconds": n}` 与 `headers={"Retry-After": str(n)}`)、`ServiceUnavailableError`(503)。
    - `CamelModel(BaseModel)`：`alias_generator=to_camel`、`populate_by_name=True`。
    - `PROBLEM_JSON = "application/problem+json"`；`ProblemDetails(CamelModel)`：`type, title, status, detail, status_code, message: str | list[str], error, retry_after_seconds: int | None`；`install_error_handlers(app: FastAPI) -> None`。
    - `redact(text: str) -> str`；`RedactingFilter(logging.Filter)`；`install_log_redaction(handlers: Iterable[logging.Handler]) -> None`。
    - `FakeClock(start: datetime)`：`now()`、`advance(seconds: float) -> None`、`set(value: datetime) -> None`。

- [ ] **Step 1: 写失败测试（RED）**
  `tests/integration/test_error_format.py` 自建一个只含 `install_error_handlers` 与四个测试路由的 `FastAPI()`（`/probe/business` 抛 `UnauthorizedError("邮箱或密码错误")`；`/probe/validate` 的请求体模型是 `email: str`、`password: str`；`/probe/limited` 抛 `TooManyRequestsError("操作太频繁，请稍后再试", 17)`；`/probe/boom` 抛 `RuntimeError("SELECT * FROM users host=db.internal")`），用 `httpx.AsyncClient(transport=ASGITransport(app=app, raise_app_exceptions=False))`：
  - `test_接口错误格式__业务错误`：`Content-Type` 以 `application/problem+json` 开头；`status == statusCode == 401`；`title == error == "Unauthorized"`；`message == detail == "邮箱或密码错误"`。
  - `test_接口错误格式__输入校验失败`：提交 `{"email":"alice@example.com","code":"123456"}` 与 `{"email": 123, "password": "x"}`，状态码都是 400（不是 422），`message` 是非空的 `list[str]`。
  - `test_接口错误格式__限流错误带重试秒数`：状态码 429，`retryAfterSeconds == 17`（整数），`Retry-After == "17"`。
  - `test_接口错误格式__未预期的服务端错误`：状态码 500，`message == "Internal server error"`，响应正文与全部响应头的值里都不含 `Traceback`、`SELECT`、`db.internal`。
  `tests/unit/test_log_redaction.py`：`test_接口日志不含凭据__脱敏过滤器`：给一个写入 `StringIO` 的 handler 装上 `RedactingFilter`，依次记录：含 `alice@example.com` 与 `password=S3cret-pass1` 的消息；正文 `{"code": "123456", "password": "S3cret-pass1"}`；一个形如 `eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln` 的令牌；`logger.exception` 记录一个消息里带邮箱的异常；`extra={"password": "S3cret-pass1"}`。输出里不得出现邮箱、`S3cret-pass1`、`123456`、令牌原文。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `<API_TEST_CMD> tests/integration/test_error_format.py tests/unit/test_log_redaction.py -v`
  Expected: 收集阶段失败，`ModuleNotFoundError: No module named 'app.core.problem'`（模块还不存在），不是别的错误。
- [ ] **Step 3: 实现（GREEN）**
  - `install_error_handlers` 注册四类处理器：`DomainError` 按自己的 `status_code`、`headers`、`extra` 出响应；`RequestValidationError` → 400，`message` 是 `f"{字段路径}: {msg}"` 的字符串列表，`detail` 是它们用「；」连接；`StarletteHTTPException` → 对应状态码，`message` 取其 `detail`；兜底 `Exception` → 500，`message` 固定为 `"Internal server error"`，只用 `logger.exception("unhandled error")` 记录，不写请求体。响应体键为 `type`（`"about:blank"`）、`title`、`status`、`detail`、`statusCode`、`message`、`error`，`title` 与 `error` 取 `http.HTTPStatus(status).phrase`，`Content-Type` 是 `PROBLEM_JSON`。
  - `redact`：邮箱 → `[email]`；以 `eyJ` 开头的三段 base64url → `[token]`；键名为 `password|passwd|code|token|accessToken|refreshToken|secret|authorization`（忽略大小写）后跟 `:` 或 `=` 的值 → `[redacted]`。`RedactingFilter.filter` 总是返回 `True`，但先把 `record.getMessage()` 脱敏后写回 `record.msg` 并清空 `record.args`；有 `exc_info` 时用 `logging.Formatter().formatException` 取文本、脱敏后写进 `record.exc_text` 并把 `exc_info` 置空；`extra` 里键名命中上面那组的属性改成 `[redacted]`。
  - `<LOGGING_SETUP>` 对它配置的每个 handler 调用 `install_log_redaction`。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: `<API_TEST_CMD> tests/integration/test_error_format.py tests/unit/test_log_redaction.py -v`
  Expected: 上面 5 个以场景命名的测试全部 PASSED，0 FAILED。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `make check`
  Expected: 退出码 0（类型检查、lint、测试、构建、接口契约一致性检查都通过）。
- [ ] **Step 6: 提交**
  `git add apps/api && git commit -m "feat(account): problem+json 错误格式与日志脱敏过滤器"`

### Task 2: 来源限流（PostgreSQL 计数表）
- OpenSpec tasks: 1.1
- Proves: account / 接口来源限流 / 超出限额、不同来源互不影响、窗口过后恢复、伪造的转发头不能绕过限额、多个应用实例合计计数（机制层，用测试专用路由；「其他接口不计入限额」在 Task 8，以登录触发的在 Task 6 复核）
- Files:
  - Create: `apps/api/app/core/auth/models.py`（先只有 `AuthRateLimit`）、`repositories.py`（先只有 `RateLimitRepository`）、`ratelimit.py`、`deps.py`；`<ALEMBIC_VERSIONS_DIR>` 下新迁移（表 `auth_rate_limits`，用 `<ALEMBIC_REVISION_CMD>` 生成）
  - Modify: `<SETTINGS_MODULE>`（新增 `trusted_proxy_hops: int = 1`、`auth_hash_secret: SecretStr`）
  - Create (tests): `tests/unit/test_source_address.py`、`tests/integration/conftest.py`、`tests/integration/test_source_rate_limit.py`、`tests/integration/test_migrations.py`
- Interfaces:
  - Consumes: `Clock`、`TooManyRequestsError`、`install_error_handlers`、`FakeClock`（Task 1）；`<DB_SESSION_DEP>`、`<DB_BASE_MODEL>`、`<PG_TEST_FIXTURE>`。
  - Produces:
    - `RATE_LIMIT_MAX = 10`、`RATE_LIMIT_WINDOW_SECONDS = 60`。
    - `extract_source_address(x_forwarded_for: str | None, client_host: str | None, trusted_hops: int) -> str`：按逗号切开、去空白、丢弃空项，取倒数第 `trusted_hops` 项；项数不够或没有该头时退回 `client_host`，再没有就是 `"unknown"`。
    - `source_key(address: str, secret: bytes) -> str`：`HMAC-SHA256(secret, f"rate-limit:{address}")` 的十六进制。
    - `SourceRateLimiter(session_factory: async_sessionmaker[AsyncSession], clock: Clock, secret: bytes)`，`async def hit(self, address: str) -> None`，超限抛 `TooManyRequestsError`。
    - `RateLimitRepository.increment(session, source_key: str, window_start: datetime, now: datetime) -> int`；`purge_before(session, cutoff: datetime) -> None`。
    - `get_clock() -> Clock`、`get_rate_limiter(...) -> SourceRateLimiter`、`async def enforce_source_rate_limit(request: Request, limiter: SourceRateLimiter = Depends(get_rate_limiter)) -> None`。
    - 测试夹具：`build_test_app(*, clock: Clock, session_factory: async_sessionmaker[AsyncSession], email_sender: EmailSender | None = None, settings_overrides: dict[str, object] | None = None) -> FastAPI`（经 `<API_APP_FACTORY>` 建应用并覆盖时钟、会话、邮件依赖）；`api` 夹具：`await api.get(path, *, headers=None, source=None, token=None)`、`await api.post(path, *, json=None, headers=None, source=None, token=None)`，`source` 缺省时每次调用带一个不同的 `X-Forwarded-For`，`source=""` 表示不带该头；`httpx.AsyncClient` 用 `ASGITransport(raise_app_exceptions=False)`。

- [ ] **Step 1: 写失败测试（RED）**
  `test_source_address.py`：`extract_source_address("198.51.100.9, 203.0.113.7", "10.0.0.1", 1) == "203.0.113.7"`；`("1.1.1.1, 203.0.113.7, 10.0.0.5", None, 2) == "203.0.113.7"`；没有头 `(None, "10.0.0.1", 1) == "10.0.0.1"`；`("", None, 1) == "unknown"`；项数少于跳数 `("203.0.113.7", "10.0.0.1", 2) == "10.0.0.1"`；带空项与 IPv6 `("2001:db8::1, ", None, 1) == "2001:db8::1"`；`source_key` 的结果是 64 位十六进制、不含地址原文、换密钥结果不同。
  `test_source_rate_limit.py`：在 `build_test_app` 的应用上再挂 `/probe/limited`（带 `Depends(enforce_source_rate_limit)`）与 `/probe/open`（不带），`FakeClock` 起点 `2026-12-14T00:00:05Z`，来源用 `X-Forwarded-For: 203.0.113.7`：
  - `test_接口来源限流__超出限额`：前 10 次 200，第 11 次 429，`message == "操作太频繁，请稍后再试"`，`retryAfterSeconds` 等于 `int(Retry-After)` 且在 1 到 60 之间。
  - `test_接口来源限流__不同来源互不影响`：同上 10 次之后，来源 `203.0.113.8` 得 200。
  - `test_接口来源限流__窗口过后恢复`：被拒绝后 `clock.advance(61)`，同一来源得 200。
  - `test_接口来源限流__伪造的转发头不能绕过限额`：每次请求头是 `X-Forwarded-For: 198.51.100.<i>, 203.0.113.7`（`<i>` 每次不同），第 11 次 429。
  - `test_接口来源限流__多个应用实例合计计数`：用同一个 `session_factory` 建两个应用，实例甲 6 次、实例乙 4 次之后，实例甲第 11 次得 429。
  - `test_接口来源限流__没有转发头时按连接地址计数`：请求不带 `X-Forwarded-For`（`source=""`），前 10 次 200，第 11 次 429，没有 500。
  - `test_auth_rate_limits__不存来源地址原文`：读出整张表，没有任何一列的值含 `203.0.113.7`。
  - `test_auth_rate_limits__过期行被清理`：插入 `window_start` 早于 1 小时的行，下一次 `hit` 之后它不在表里。
  - `test_auth_rate_limits__并发计数不丢`：`asyncio.gather` 并发 10 次 `hit`，表里该窗口的 `count == 10`。
  `test_migrations.py`：`test_migrations__模型与迁移一致`：升到 head 后，`alembic.autogenerate.compare_metadata` 对 `<DB_BASE_MODEL>` 的元数据返回空列表。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `<API_TEST_CMD> tests/unit/test_source_address.py tests/integration/test_source_rate_limit.py tests/integration/test_migrations.py -v`
  Expected: `ModuleNotFoundError: No module named 'app.core.auth.ratelimit'`。
- [ ] **Step 3: 实现（GREEN）**
  - 表 `auth_rate_limits`：`source_key`（text）、`window_start`（timestamptz）、`count`（int，默认 0）、`created_at`、`updated_at`，主键 `(source_key, window_start)`。迁移只新增这张表。
  - `hit`：开一个自己的会话与事务（不用请求的会话）；`window_start` 是 `now` 向下取整到 60 秒；先 `purge_before(now - 1 小时)`，再 `increment`，提交；`count > RATE_LIMIT_MAX` 时抛 `TooManyRequestsError("操作太频繁，请稍后再试", retry)`，其中 `retry = max(1, ceil((window_start + 60 秒 - now) 的秒数))`。`increment` 是一条 `INSERT … ON CONFLICT (source_key, window_start) DO UPDATE SET count = auth_rate_limits.count + 1, updated_at = :now RETURNING count`。
  - `enforce_source_rate_limit` 取 `request.headers.get("x-forwarded-for")`、`request.client.host`（可能为 `None`）与 `settings.trusted_proxy_hops`，经 `extract_source_address` 与 `source_key(…, settings.auth_hash_secret.get_secret_value().encode())` 调 `limiter.hit`。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2。
  Expected: 上面列出的场景测试、辅助测试、迁移测试与单元测试全部 PASSED。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `make migrate && make check`
  Expected: 两条命令退出码都是 0。
- [ ] **Step 6: 提交**
  `git add apps/api && git commit -m "feat(account): 来源限流（PostgreSQL 计数表）"`

### Task 3: 邮件适配器（SES 与假实现）
- OpenSpec tasks: 1.2
- Proves: account / 验证码邮件发送失败 / 邮件服务拒绝发送（适配器一侧；接口一侧在 Task 4）；design.md D7 的 10 秒超时与发信参数
- Files:
  - Create: `apps/api/app/core/email/sender.py`、`ses.py`
  - Modify: `<SETTINGS_MODULE>`（新增 `ses_region: str = "ap-southeast-1"`、`ses_from_address: str = "no-reply@curryxu.com"`、`ses_endpoint_url: str | None = None`）、`app/core/auth/deps.py`（新增 `get_email_sender`）、依赖（`<API_ADD_DEP_CMD>` 添加 `boto3`）
  - Modify (tests): `tests/fakes.py`（新增 `FakeEmailSender`）；Create: `tests/integration/test_ses_adapter.py`
- Interfaces:
  - Consumes: `Settings`（`<SETTINGS_MODULE>`）。
  - Produces:
    - `EmailSendError(Exception)`；`EmailSender`（Protocol）：`async def send(self, *, to: str, subject: str, body: str) -> None`，失败抛 `EmailSendError`。
    - `SesEmailSender(client: Any, from_address: str, timeout_seconds: float = 10.0)`；`build_ses_email_sender(settings: Settings) -> SesEmailSender`。
    - `FakeEmailSender`：`sent: list[SentEmail]`（`SentEmail(to, subject, body)`）、`rejecting: bool`（为真时 `send` 抛 `EmailSendError`）、`last_code() -> str`（从最近一封正文里取 6 位数字）。
    - `get_email_sender() -> EmailSender`（依赖，测试里被覆盖）。

- [ ] **Step 1: 写失败测试（RED）**
  `test_ses_adapter.py`（「任务与集成」层，不访问真实 AWS）：
  - `test_验证码邮件发送失败__SES拒绝发送`：对一个 `boto3.client("sesv2", region_name="ap-southeast-1", aws_access_key_id="x", aws_secret_access_key="y")` 套上 `botocore.stub.Stubber`，`add_client_error("send_email", "MessageRejected")`；`pytest.raises(EmailSendError)`，且异常文本不含收件地址。
  - `test_验证码邮件发送失败__SES超时`：传入一个 `send_email` 里 `time.sleep(0.5)` 的假客户端，`SesEmailSender(client, "no-reply@curryxu.com", timeout_seconds=0.05)`，`send` 在 0.4 秒内抛 `EmailSendError`。
  - `test_ses_adapter__发信参数`：`Stubber.add_response("send_email", {"MessageId": "m1"}, expected_params=…)`，期望 `FromEmailAddress == "no-reply@curryxu.com"`、`Destination == {"ToAddresses": ["alice@example.com"]}`、`Content.Simple.Subject == {"Data": "【curryxu】验证码", "Charset": "UTF-8"}`，正文是 `Content.Simple.Body.Text`，`Charset` 为 `UTF-8`。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `<API_TEST_CMD> tests/integration/test_ses_adapter.py -v`
  Expected: `ModuleNotFoundError: No module named 'app.core.email'`。
- [ ] **Step 3: 实现（GREEN）**
  - `SesEmailSender.send`：`await asyncio.wait_for(asyncio.to_thread(self._client.send_email, **params), timeout=self._timeout)`，捕获 `BotoCoreError`、`ClientError`、`TimeoutError`，只记录异常类型名（不记收件地址），再抛 `EmailSendError("SES send failed")`。
  - `build_ses_email_sender`：`boto3.client("sesv2", region_name=settings.ses_region, endpoint_url=settings.ses_endpoint_url, config=Config(connect_timeout=10, read_timeout=10, retries={"max_attempts": 1}))`。本地开发把 `ses_endpoint_url` 指向 `<MAIL_CAPTURE_ENDPOINT>`。
  - 用 `<API_ADD_DEP_CMD>` 加入 `boto3` 并更新锁文件；在 verification.md 记下用途（发验证码邮件）、许可证、安装体积。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2。
  Expected: 3 个测试全部 PASSED，没有网络访问。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `make check`
  Expected: 退出码 0。
- [ ] **Step 6: 提交**
  `git add apps/api && git commit -m "feat(account): 邮件适配器（SES 与假实现）"`

### Task 4: 发送验证码接口与签发规则
- OpenSpec tasks: 1.2
- Proves: account / 发送验证码接口 / 发送成功、邮箱已注册、邮箱格式错误、不支持的用途；account / 验证码发送频率限制 / 冷却期内再次请求、一小时内第六次请求、冷却期结束后可再次发送；account / 验证码邮件发送失败 / 邮件服务拒绝发送、失败不占冷却与次数（「失败后旧验证码仍有效」要用注册接口，在 Task 5）
- Files:
  - Modify: `apps/api/app/core/auth/models.py`（加 `User`、`VerificationCode`）、`repositories.py`（加 `UserRepository`、`VerificationCodeRepository`）、`deps.py`、`<SETTINGS_MODULE>`、`<API_APP_FACTORY>`（把 `auth_router` 挂在 `/api/v1` 下）、依赖（`<API_ADD_DEP_CMD>` 添加 `email-validator`）
  - Create: `app/core/auth/emails.py`、`verification.py`、`service.py`、`schemas.py`、`routers.py`；`<ALEMBIC_VERSIONS_DIR>` 下新迁移（表 `users` 与 `auth_verification_codes`，用 `<ALEMBIC_REVISION_CMD>` 生成）
  - Modify (tests): `tests/fakes.py`（`FakeEmailSender` 加 `delay_seconds: float = 0`）；Create: `tests/unit/test_emails.py`、`tests/unit/test_verification_rules.py`、`tests/integration/test_send_code.py`、`tests/integration/helpers.py`（`create_user(session_factory, *, email: str, password_hash: str = "x", status: int = 1) -> UUID`）
- Interfaces:
  - Consumes: Task 1 到 3 的 `Clock`、`DomainError` 子类、`CamelModel`、`EmailSender`、`enforce_source_rate_limit`、`api` 夹具。
  - Produces:
    - `normalize_email(raw: str) -> str`：`trim` 加小写，空、超过 254 个字符或 `email_validator.validate_email(value, check_deliverability=False)` 不通过时抛 `BadRequestError("邮箱格式不正确")`；`try_normalize_email(raw: str) -> str | None`。
    - `User`：`id: UUID`、`email`（唯一索引）、`password_hash`、`nickname`（≤ 64）、`avatar_url: str | None`、`timezone`（默认 `Asia/Shanghai`）、`status: int`（默认 1）、`failed_login_count: int`（默认 0）、`locked_until: datetime | None`、`terms_version: str | None`、`terms_agreed_at: datetime | None`、`created_at`、`updated_at`。`VerificationCode`：`id: UUID`、`email`、`purpose`、`code_hash`、`expires_at`、`attempts`（默认 0）、`consumed_at: datetime | None`、`created_at`、`updated_at`，索引 `(email, purpose, created_at)`。
    - `CODE_TTL_SECONDS = 600`、`COOLDOWN_SECONDS = 60`、`HOURLY_LIMIT = 5`、`MAX_ATTEMPTS = 5`、`RETENTION_SECONDS = 86400`。
    - `cooldown_remaining_seconds(latest_created_at: datetime | None, now: datetime) -> int`；`hourly_wait_seconds(recent_created_at_desc: list[datetime], now: datetime) -> int`（`recent` 有 5 条时取最早那条算起满 1 小时所剩的秒数，否则 0）；`hash_code(email: str, purpose: str, code: str, secret: bytes) -> str`（`HMAC-SHA256(secret, f"code:{purpose}:{email}:{code}")` 的十六进制）；`generate_code() -> str`（`secrets.randbelow(1_000_000)` 补零到 6 位）。
    - `VerificationCodeService(session: AsyncSession, repo: VerificationCodeRepository, sender: EmailSender, clock: Clock, secret: bytes, code_factory: Callable[[], str] = generate_code)`，`async def issue(self, email: str, purpose: str) -> int`（返回 60）。依赖 `get_code_factory() -> Callable[[], str]`，测试里覆盖成固定序列。
    - `AuthService.send_code(self, raw_email: str) -> int`；`SendCodeRequest(CamelModel)`：`email: str`（≤ 320 个字符）、`purpose: Literal["register"]`；`SendCodeResponse(CamelModel)`：`resend_after_seconds: int`。
    - 路由：`POST /api/v1/auth/email/send-code` → 200，带 `Depends(enforce_source_rate_limit)`。

- [ ] **Step 1: 写失败测试（RED）**
  `test_emails.py`：`normalize_email("  ALICE@Example.com ") == "alice@example.com"`；`"alice@"`、`""`、255 个字符的邮箱都抛 `BadRequestError`，消息是「邮箱格式不正确」。`test_verification_rules.py`：`cooldown_remaining_seconds` 在 20 秒后是 40、61 秒后是 0、没有记录时是 0；`hourly_wait_seconds` 对 5 条记录（最早的在 305 秒前）是 3295、对 4 条记录是 0；`hash_code` 绑定邮箱与用途（换邮箱、换用途、换验证码结果都不同）；`generate_code()` 总是 6 位数字。
  `test_send_code.py`（真实 PostgreSQL、`FakeClock` 起点 `2026-12-14T08:00:00Z`、`FakeEmailSender`），请求体都是 `{"email": …, "purpose": "register"}`：
  - `test_发送验证码接口__发送成功`：邮箱 `"  Alice@Example.com "` → 200，正文恰好是 `{"resendAfterSeconds": 60}`；`email.sent` 里有一封，收件人 `alice@example.com`，主题 `【curryxu】验证码`，正文含 6 位数字与「10 分钟内有效」，响应文本里不含这 6 位数字。
  - `test_发送验证码接口__邮箱已注册`：先 `create_user(email="alice@example.com")` → 409，`message == "该邮箱已注册"`，`email.sent == []`。
  - `test_发送验证码接口__邮箱格式错误`：`"alice@"` → 400，`message == "邮箱格式不正确"`，没有邮件。
  - `test_发送验证码接口__不支持的用途`：`purpose` 为 `reset_password` → 400，没有邮件。
  - `test_验证码发送频率限制__冷却期内再次请求`：发送一次，`clock.advance(20)`，再请求 → 429，`message == "发送太频繁，请 40 秒后再试"`，`retryAfterSeconds == 40`，邮件仍是 1 封。
  - `test_验证码发送频率限制__一小时内第六次请求`：每次 `clock.advance(61)` 之间发送，共 5 封（在 0、61、122、183、244 秒），再 `advance(61)`（305 秒）请求 → 429，`message == "该邮箱发送验证码次数过多，请稍后再试"`，`retryAfterSeconds == 3295`，邮件仍是 5 封。
  - `test_验证码发送频率限制__冷却期结束后可再次发送`：发送后 `advance(61)` 再请求 → 200，邮件 2 封。
  - `test_验证码邮件发送失败__邮件服务拒绝发送`：`email.rejecting = True` → 503，`message == "邮件发送失败，请稍后重试"`，`auth_verification_codes` 表里没有该邮箱的记录。
  - `test_验证码邮件发送失败__失败不占冷却与次数`：在 0、61、122、183 秒发送 4 封，`advance(70)`，`rejecting = True` 得 503，再 `rejecting = False` 立即请求 → 200（不是 429），邮件共 5 封。
  - `test_验证码发送频率限制__并发请求只发一封`：`FakeEmailSender(delay_seconds=0.05)`，`asyncio.gather` 同时发两个同邮箱请求 → 状态码恰好是一个 200 与一个 429，`len(email.sent) == 1`。
  - `test_发送验证码接口__邮箱长度边界`：恰好 254 个字符的邮箱（本地部分 64 个字符，域名每段不超过 63 个字符）→ 200；255 个字符 → 400「邮箱格式不正确」。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `<API_TEST_CMD> tests/unit/test_emails.py tests/unit/test_verification_rules.py tests/integration/test_send_code.py -v`
  Expected: `ModuleNotFoundError: No module named 'app.core.auth.emails'`。
- [ ] **Step 3: 实现（GREEN）**
  - `issue` 的顺序：(1) 同一个事务里先 `SELECT pg_advisory_xact_lock(hashtextextended(f"{email}:{purpose}", 0))`；(2) 取该邮箱该用途最新 5 条记录（按 `created_at` 倒序），先查冷却（有剩余秒数抛 `TooManyRequestsError(f"发送太频繁，请 {n} 秒后再试", n)`），再查每小时上限（抛 `TooManyRequestsError("该邮箱发送验证码次数过多，请稍后再试", n)`）；(3) 生成验证码，**先发邮件**：主题 `【curryxu】验证码`，正文 `您正在注册 curryxu 账号，验证码是 {code}，10 分钟内有效。如非本人操作，请忽略这封邮件。`，捕获 `EmailSendError` 后只记录「发送失败」（不含邮箱与验证码），抛 `ServiceUnavailableError("邮件发送失败，请稍后重试")`；(4) 发送成功后：把该邮箱该用途未消耗的记录 `consumed_at` 置为 `now`，插入新记录（`created_at=now`、`expires_at=now+600 秒`、`code_hash=hash_code(…)`），删除 `created_at` 早于 `now - 24 小时` 的记录，提交。
  - 邮箱已注册先于 `issue`：`AuthService.send_code` 规范化邮箱后查 `users`，存在就抛 `ConflictError("该邮箱已注册")`。
  - 迁移只新增 `users` 与 `auth_verification_codes` 两张表；`users.id`、`auth_verification_codes.id` 由应用生成 UUID。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2；再 `<API_TEST_CMD> tests/integration/test_migrations.py -v`
  Expected: 上面列出的集成测试与单元测试全部 PASSED；迁移与模型一致。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `make migrate && make check`
  Expected: 两条命令退出码都是 0。在 verification.md 记下 `email-validator` 的用途、许可证、体积。
- [ ] **Step 6: 提交**
  `git add apps/api && git commit -m "feat(account): 发送验证码接口与签发规则"`

### Task 5: 注册接口、密码规则与验证码校验
- OpenSpec tasks: 2.1
- Proves: account / 注册接口 / 注册成功、验证码错误时不创建账号（随后登录得到 401 的部分在 Task 6）、邮箱格式错误、并发注册只创建一个账号；account / 密码规则 / 全部 4 个场景；account / 密码存储 / 账号库里没有明文密码、响应里没有密码与哈希（登录与 `/users/me` 的响应在 Task 6、7 复核）；account / 验证码校验规则 / 全部 4 个场景；account / 验证码邮件发送失败 / 失败后旧验证码仍有效
- Files:
  - Modify: `app/core/auth/repositories.py`（`UserRepository.add`、`VerificationCodeRepository.latest`、`claim_attempt`、`consume`）、`verification.py`（加 `verify`）、`service.py`（加 `register`、`AuthResult`）、`schemas.py`、`routers.py`、`deps.py`、`<SETTINGS_MODULE>`、依赖（`<API_ADD_DEP_CMD>` 添加 `argon2-cffi`、`PyJWT`）
  - Create: `app/core/auth/passwords.py`、`tokens.py`（本 Task 只有签发）
  - Create (tests): `tests/unit/test_password_rules.py`、`tests/unit/test_passwords.py`、`tests/integration/test_register.py`
- Interfaces:
  - Consumes: Task 4 的 `normalize_email`、`VerificationCodeService`、`AuthService`、`User`；Task 2 的 `enforce_source_rate_limit`。
  - Produces:
    - `PASSWORD_MIN_LENGTH = 8`、`PASSWORD_MAX_LENGTH = 64`；`password_rule_error(password: str) -> str | None`：长度（按字符数）小于 8 返回「密码至少需要 8 位」，大于 64 返回「密码最多 64 位」，缺少 `[A-Za-z]` 或缺少 `[0-9]` 返回「密码需要同时包含字母和数字」，否则 `None`；检查顺序就是这个顺序。
    - `PasswordHasher`（包一层 `argon2.PasswordHasher()` 默认参数）：`async def hash(self, password: str) -> str`、`async def verify(self, password: str, stored_hash: str) -> bool`、`async def burn(self, password: str) -> None`；三者都用 `asyncio.to_thread`。
    - `TokenPair(access_token: str, refresh_token: str)`（frozen dataclass）；`TokenService(settings: Settings, clock: Clock)`，`issue_pair(self, user_id: UUID) -> TokenPair`：载荷只有 `sub`（用户 id 字符串）、`iat`、`exp`（整数秒），HS256，访问令牌用 `jwt_access_secret`、刷新令牌用 `jwt_refresh_secret`，有效期取 `jwt_access_ttl_seconds`（7200）与 `jwt_refresh_ttl_seconds`（2592000）。
    - `VerificationCodeService.verify(self, email: str, purpose: str, code: str) -> UUID`：通过返回记录 id，任何失败抛 `BadRequestError("验证码错误或已过期")`。
    - `AuthResult(tokens: TokenPair, user: User, is_new: bool)`；`AuthService.register(self, raw_email: str, code: str, password: str) -> AuthResult`。
    - `RegisterRequest(CamelModel)`：`email`（≤ 320）、`code`（≤ 16）、`password`（≤ 256）；`AuthUser(CamelModel)`：`id: str`、`nickname: str`、`avatar_url: str | None`、`timezone: str`；`AuthResponse(CamelModel)`：`access_token`、`refresh_token`、`is_new: bool`、`user: AuthUser`。
    - 路由：`POST /api/v1/auth/register` → 201，带 `Depends(enforce_source_rate_limit)`。

- [ ] **Step 1: 写失败测试（RED）**
  `test_password_rules.py`：`password_rule_error("abc1234") == "密码至少需要 8 位"`；`"abcdefgh"` → 「密码需要同时包含字母和数字」；`"a1" + "b" * 63`（65 位）→ 「密码最多 64 位」；`"abc12345"`、恰好 8 位与恰好 64 位的合格密码 → `None`；`test_密码规则__非ASCII数字不算数字`：`"abcdefg٣"`（含阿拉伯-印度数字）→ 「密码需要同时包含字母和数字」；多字节字符按字符数计：`"密码密码密码密码a1"` → `None`。`test_passwords.py`：`hash` 以 `$argon2id$` 开头，同一密码两次哈希不同，`verify` 对正确与错误密码分别为真与假，`burn` 不抛异常。
  `test_register.py`：夹具把 `get_code_factory` 覆盖成按顺序给出固定验证码的序列（默认 `"123456"`），`request_code(email)` 先调发码接口：
  - `test_注册接口__注册成功`：201，正文含 `accessToken`、`refreshToken`、`isNew == true`，`user.nickname == "alice"`，`set(user.keys()) == {"id", "nickname", "avatarUrl", "timezone"}`。
  - `test_注册接口__验证码错误时不创建账号`：验证码 `000000` → 400，`message == "验证码错误或已过期"`，`users` 表里没有该邮箱。
  - `test_注册接口__邮箱格式错误`：`{"email":"alice@","code":"123456","password":"abc12345"}` → 400，`message == "邮箱格式不正确"`，没有账号。
  - `test_注册接口__并发注册只创建一个账号`：`asyncio.gather` 同时提交两个相同请求 → 状态码集合是 `{201}` 加上 `{400}` 或 `{409}` 之一，`users` 表里该邮箱恰好一行。
  - `test_密码规则__密码过短`、`__密码缺少数字`、`__密码超过_64_位`：分别提交 `abc1234`、`abcdefgh`、65 位密码，状态码 400，`message` 依次是「密码至少需要 8 位」「密码需要同时包含字母和数字」「密码最多 64 位」。`test_密码规则__密码不合格时不消耗验证码`：先用 `abc1234` 得 400，再用同一验证码与 `abc12345` 得 201。
  - `test_密码存储__账号库里没有明文密码`：alice 与 bob 都以 `abc12345` 注册，读 `users.password_hash`：都不等于 `abc12345`、互不相同、都以 `$argon2id$` 开头。`test_密码存储__响应里没有密码与哈希`：注册响应文本里不含 `abc12345` 与库里的哈希。
  - `test_验证码校验规则__验证码已过期`：发码后 `clock.advance(11 * 60)` 再注册 → 400，「验证码错误或已过期」。`__验证码不能重复使用`：成功注册后用同一邮箱与验证码再注册 → 400。`__新验证码取代旧验证码`：序列 `["111111", "222222"]`，两次发码间 `advance(61)`；先用 `111111` 得 400，再用 `222222` 得 201。`__第五次错误尝试使验证码作废`：连续 5 次错误验证码各得 400，再用正确验证码得 400，没有账号。
  - `test_验证码邮件发送失败__失败后旧验证码仍有效`：发码得 `123456`，`advance(70)`，`email.rejecting = True` 再发码得 503，然后用 `123456` 与合格密码注册 → 201。
  - `test_注册接口__发码与注册的邮箱大小写不同`：用 `alice@example.com` 发码，用 `"  ALICE@Example.com "` 注册 → 201，库里的邮箱是 `alice@example.com`。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `<API_TEST_CMD> tests/unit/test_password_rules.py tests/unit/test_passwords.py tests/integration/test_register.py -v`
  Expected: 单元测试 `ModuleNotFoundError: No module named 'app.core.auth.passwords'`；集成测试里注册请求得 404（路由还不存在）。
- [ ] **Step 3: 实现（GREEN）**
  - `verify` 的顺序：取该邮箱该用途 `created_at` 最新的记录，没有就失败；然后**原子地占用一次尝试机会**：`UPDATE … SET attempts = attempts + 1, updated_at = :now WHERE id = :id AND consumed_at IS NULL AND expires_at > :now AND attempts < 5 RETURNING id`，没返回行就失败；**先提交**（尝试次数必须保留）；再用 `hmac.compare_digest` 比对 `hash_code(…)`，不一致就失败。
  - `register` 的顺序：规范化邮箱 → `password_rule_error`（有错误就抛 `BadRequestError(该文案)`，先于验证码）→ `codes.verify` → 哈希密码 → 同一个事务里 `consume`（`UPDATE … SET consumed_at = :now WHERE id = :id AND consumed_at IS NULL`，没更新到行就抛「验证码错误或已过期」）并 `UserRepository.add(User(email=…, password_hash=…, nickname=local_part[:64]))`，提交；邮箱唯一索引冲突回滚后抛 `ConflictError("该邮箱已注册")`；提交之后再 `issue_pair`。
  - 请求模型只检查类型与长度上限，邮箱与密码的格式规则只在 service 里。
  - 用 `<API_ADD_DEP_CMD>` 加入 `argon2-cffi`、`PyJWT`；在 verification.md 记下用途、许可证、体积。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2。
  Expected: 上面的场景测试与辅助测试全部 PASSED，单元测试全部 PASSED。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `make check`
  Expected: 退出码 0。
- [ ] **Step 6: 提交**
  `git add apps/api && git commit -m "feat(account): 注册接口、密码规则与验证码校验"`

### Task 6: 登录接口、失败统一与锁定
- OpenSpec tasks: 2.2
- Proves: account / 登录接口 / 登录成功、邮箱大小写与空格不影响登录、含令牌的响应不被缓存；account / 登录失败响应统一 / 全部 4 个场景；account / 登录失败锁定 / 全部 3 个场景；用真实登录接口复核 account / 接口来源限流 / 超出限额，account / 接口错误格式 / 业务错误、限流错误带重试秒数、未预期的服务端错误，account / 注册接口 / 验证码错误时不创建账号（随后登录得到 401）
- Files:
  - Modify: `app/core/auth/repositories.py`（`UserRepository.get_by_email`、`record_login_failure`、`clear_login_failures`）、`service.py`（加 `login`）、`schemas.py`（`LoginRequest`）、`routers.py`、`deps.py`
  - Create (tests): `tests/integration/test_login.py`
- Interfaces:
  - Consumes: Task 5 的 `PasswordHasher`、`TokenService`、`AuthResult`、`AuthResponse`；Task 4 的 `try_normalize_email`、`UserRepository`；Task 2 的 `enforce_source_rate_limit`。
  - Produces:
    - `MAX_FAILED_LOGINS = 5`、`LOCK_SECONDS = 900`。
    - `UserRepository.record_login_failure(self, user_id: UUID, now: datetime, max_failures: int, lock_seconds: int) -> None`：一条 `UPDATE`，`failed_login_count + 1 >= max_failures` 时写 `locked_until = now + lock_seconds` 并把计数清零，否则计数加一；`clear_login_failures(self, user_id: UUID) -> None`。
    - `AuthService.login(self, raw_email: str, password: str) -> AuthResult`；`LoginRequest(CamelModel)`：`email`（≤ 320）、`password`（≤ 256）。
    - 路由：`POST /api/v1/auth/login` → 200，带 `Depends(enforce_source_rate_limit)`，响应头 `Cache-Control: no-store`。

- [ ] **Step 1: 写失败测试（RED）**
  `test_login.py`（先用注册接口建好 alice，密码 `abc12345`，每次调用默认用不同来源）：
  - `test_登录接口__登录成功`：200，`isNew == false`，`user.nickname == "alice"`，`user` 的键恰好是 `{"id", "nickname", "avatarUrl", "timezone"}`。`__邮箱大小写与空格不影响登录`：邮箱 `"  ALICE@Example.com "` → 200。`__含令牌的响应不被缓存`：`Cache-Control` 含 `no-store`。
  - `test_登录失败响应统一__密码错误`：`wrong12345` → 401，`message == "邮箱或密码错误"`。`__邮箱未注册`、`__邮箱格式不合法`（`"alice@"`）、`__账号不可用`（把 alice 的 `status` 直接改成 2）：都是 401，`response.json()` 与密码错误时完全相同，账号不可用的正文里没有 `accessToken`。
  - `test_登录失败锁定__第五次失败后被锁定`：连续 5 次错误密码，每次 401；再用正确密码 → 429，`message == "登录失败次数过多，账号已临时锁定，请 15 分钟后再试"`，`retryAfterSeconds` 在 895 到 900 之间。`__锁定到期后恢复`：`clock.advance(901)` 后用正确密码 → 200。`__登录成功使失败次数清零`：4 次错误、1 次正确（200）、4 次错误、1 次正确 → 最后一次 200。
  - `test_登录接口__登录不套用注册的密码规则`：100 个字符的错误密码 → 401「邮箱或密码错误」（不是 400）；300 个字符的密码 → 400，`message` 是列表。
  - 复核：`test_接口来源限流__超出限额_登录接口复核`：来源固定 `203.0.113.7`，用未注册邮箱登录 10 次各得 401，第 11 次改用 alice 的邮箱与错误密码 → 429，`message == "操作太频繁，请稍后再试"`，`retryAfterSeconds` 与 `Retry-After` 一致且在 1 到 60 之间，alice 的 `failed_login_count` 仍是 0，`PasswordHasher.verify` 没有被调用（monkeypatch 计数）。`test_接口错误格式__业务错误_登录接口复核`：错误密码 → `Content-Type` 为 `application/problem+json`，`status == statusCode == 401`，`title == error == "Unauthorized"`，`message == detail == "邮箱或密码错误"`。`test_接口错误格式__限流错误带重试秒数_登录接口复核`：第 11 次的正文含整数 `retryAfterSeconds`。`test_接口错误格式__未预期的服务端错误_登录接口复核`：monkeypatch `UserRepository.get_by_email` 抛 `OperationalError("SELECT 1 FROM users", {}, Exception("connection to host db.internal closed"))` → 500，`message == "Internal server error"`，正文与响应头里不含 `SELECT`、`db.internal`、`Traceback`。
  - `test_注册接口__验证码错误时不创建账号_随后登录得到401`：用验证码 `000000` 注册得 400，随后用同一邮箱与密码登录 → 401。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `<API_TEST_CMD> tests/integration/test_login.py -v`
  Expected: 登录请求得 404（路由还不存在），断言 `404 == 200` 失败，不是导入错误。
- [ ] **Step 3: 实现（GREEN）**
  - `login` 的顺序（同 mysecretary）：`try_normalize_email`（失败当作未知邮箱，不返回 400）→ 按邮箱取用户 → 用户存在且 `locked_until > now` 时抛 `TooManyRequestsError(f"登录失败次数过多，账号已临时锁定，请 {ceil(秒数 / 60)} 分钟后再试", 秒数)`，秒数是 `ceil((locked_until - now).total_seconds())` → 用户不存在或 `status != 1` 时 `await hasher.burn(password)` 再抛 `UnauthorizedError("邮箱或密码错误")` → 密码不对时 `record_login_failure`，**先提交再抛** `UnauthorizedError("邮箱或密码错误")` → 密码对且 `failed_login_count > 0` 或 `locked_until` 不为空时 `clear_login_failures`，提交 → 签发令牌，`is_new=False`。
  - 路由用 `Response` 参数设置 `Cache-Control: no-store`；登录请求不调用 `password_rule_error`。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2。
  Expected: 上面所有测试 PASSED。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `make check`
  Expected: 退出码 0。
- [ ] **Step 6: 提交**
  `git add apps/api && git commit -m "feat(account): 登录接口、失败统一与锁定"`

### Task 7: 续期、退出与当前用户
- OpenSpec tasks: 3.1
- Proves: account / 令牌与续期接口 / 全部 4 个场景；account / 退出接口 / 全部 2 个场景；account / 当前用户接口 / 全部 5 个场景；account / 接口日志不含凭据 / 日志不含凭据、失败请求的日志也不含凭据；account / 密码存储 / 响应里没有密码与哈希（登录与 `/users/me` 的响应）
- Files:
  - Modify: `app/core/auth/tokens.py`（加 `decode`）、`repositories.py`（`UserRepository.get_by_id`）、`service.py`（加 `refresh`）、`schemas.py`、`routers.py`（`/auth/refresh`、`/auth/logout`、新增 `users_router`）、`deps.py`（加 `current_user`）、`<API_APP_FACTORY>`（把 `users_router` 挂在 `/api/v1` 下）
  - Create (tests): `tests/unit/test_tokens.py`、`tests/integration/test_tokens_and_me.py`、`tests/integration/test_auth_logging.py`
- Interfaces:
  - Consumes: Task 5 的 `TokenService`、`TokenPair`；Task 6 的 `AuthResult`；Task 1 的 `install_log_redaction`。
  - Produces:
    - `InvalidTokenError(Exception)`；`TokenKind = Literal["access", "refresh"]`；`TokenClaims(sub: str, iat: int, exp: int)`（frozen dataclass）；`TokenService.decode(self, token: str, kind: TokenKind) -> TokenClaims`。
    - `AuthService.refresh(self, refresh_token: str) -> TokenPair`。
    - `async def current_user(request: Request, ...) -> User`（依赖）。
    - `RefreshRequest(CamelModel)`：`refresh_token: str`；`RefreshResponse(CamelModel)`：`access_token`、`refresh_token`；`LogoutResponse(CamelModel)`：`success: bool`；`MeResponse(CamelModel)`：`id: str`、`nickname`、`avatar_url: str | None`、`timezone`、`created_at: datetime`。
    - 路由：`POST /api/v1/auth/refresh` → 201（不带限流，响应头 `Cache-Control: no-store`）；`POST /api/v1/auth/logout` → 200 `{"success": true}`（不带限流、不要令牌）；`GET /api/v1/users/me` → 200，响应头 `Cache-Control: no-store`。

- [ ] **Step 1: 写失败测试（RED）**
  `test_tokens.py`（`FakeClock`）：`issue_pair` 之后 `decode(access, "access")` 与 `decode(refresh, "refresh")` 成功；不验签解码的载荷键恰好是 `{"sub", "iat", "exp"}`，`exp - iat` 分别是 7200 与 2592000；用另一种 `kind` 解码抛 `InvalidTokenError`；`advance` 超过 `exp` 之后抛 `InvalidTokenError`；`alg` 为 `none` 的令牌抛 `InvalidTokenError`；签名有效但 `sub` 是 `"not-a-uuid"` 的令牌抛 `InvalidTokenError`。
  `test_tokens_and_me.py`（先用注册接口建 alice 与 bob，密码 `abc12345`）：
  - `test_令牌与续期接口__续期成功`：用登录得到的刷新令牌 R1 → 201，正文含新的 `accessToken` 与 `refreshToken`，`Cache-Control` 含 `no-store`；用新访问令牌请求 `/users/me` 得 200。
  - `test_令牌与续期接口__刷新令牌已过期或被篡改`：`advance(30 * 86400 + 1)` 后提交刷新令牌 → 401；另取一个把中间一个字符改掉的刷新令牌 → 401；两次的 `message` 都是「refresh token 已过期，请重新登录」。
  - `test_令牌与续期接口__访问令牌不能用来续期`：把访问令牌当 `refreshToken` 提交 → 401，同样的 `message`。
  - `test_令牌与续期接口__令牌载荷与有效期`：解码登录响应里的两个令牌（不验签），键都是 `{"sub", "iat", "exp"}`，`exp - iat` 分别是 7200 与 2592000。
  - `test_退出接口__未带令牌退出`：200，正文恰好是 `{"success": true}`。`__退出不使令牌失效`：退出后用同一访问令牌请求 `/users/me` → 200。
  - `test_当前用户接口__读取自己的资料`：用 alice 的访问令牌 → 200，正文的键恰好是 `{"id", "nickname", "avatarUrl", "timezone", "createdAt"}`，`nickname == "alice"`，`timezone == "Asia/Shanghai"`，文本里不含 bob 的 id、`bob`、任何邮箱。`__缺少令牌`：401，`message == "缺少 Authorization header"`。`__令牌过期、被篡改或是刷新令牌`：过期的访问令牌（`advance(7201)`）、改了一个字符的访问令牌、alice 的刷新令牌，三次都是 401，`message == "token 无效或已过期"`。`__账号状态不可用`：把 alice 的 `status` 直接改成 2，未过期的令牌 → 401。`__带登录态的响应不被缓存`：`Cache-Control` 含 `no-store`。
  - `test_当前用户接口__畸形令牌一律401`（参数化）：`Authorization: Basic abc`、`Bearer`（没有令牌）、`Bearer ` 加 5000 个字符、`alg` 为 `none` 的令牌、用刷新密钥签的访问令牌、签名有效但 `sub` 不是 UUID 的令牌，状态码都是 401，没有 500。
  - `test_密码存储__响应里没有密码与哈希_登录与当前用户`：登录与 `/users/me` 的响应文本里不含 `abc12345` 与库里的 `password_hash`。
  `test_auth_logging.py`：建一个写入 `StringIO` 的 handler，用 `install_log_redaction([handler])` 装上过滤器（与生产接线一致），挂到根 logger，`app` 这一层设成 `DEBUG`：
  - `test_接口日志不含凭据__日志不含凭据`：验证码固定 `123456`、邮箱 `carol@example.com`、密码 `S3cret-pass1`，完成发码、注册、登录、续期；输出里不含密码、验证码、两个令牌、邮箱。
  - `test_接口日志不含凭据__失败请求的日志也不含凭据`：邮箱 `alice@example.com` 与错误密码 `Wr0ng-pass1` 登录得 401；验证码 `000000` 注册得 400；过期的访问令牌请求 `/users/me` 得 401；输出里不含密码、验证码、该令牌、邮箱，也不含这三个请求体序列化后的原文。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `<API_TEST_CMD> tests/unit/test_tokens.py tests/integration/test_tokens_and_me.py tests/integration/test_auth_logging.py -v`
  Expected: `test_tokens.py` 因 `TokenService` 没有 `decode` 而失败（`AttributeError`）；集成测试里续期、退出、`/users/me` 请求得 404。
- [ ] **Step 3: 实现（GREEN）**
  - `decode`：`jwt.decode(token, key, algorithms=["HS256"], options={"verify_exp": False, "verify_iat": False, "require": ["sub", "iat", "exp"]})`，`key` 按 `kind` 取访问或刷新密钥；之后用 `clock.now()` 手工判断 `exp`（`exp <= 当前整数秒` 即过期）；`sub` 不是合法 UUID 字符串、任何 `jwt.PyJWTError` 都转成 `InvalidTokenError`。
  - `refresh`：`decode(…, "refresh")`，按 `sub` 取用户，用户不存在或 `status != 1` 都抛 `UnauthorizedError("refresh token 已过期，请重新登录")`，所有失败的消息相同；成功返回新的 `TokenPair`。
  - `current_user`：没有 `Authorization` 头抛 `UnauthorizedError("缺少 Authorization header")`；头存在但不是 `Bearer <令牌>` 的形式、令牌无效或过期、用户不存在、`status != 1`，都抛 `UnauthorizedError("token 无效或已过期")`。
  - `/users/me` 只返回当前令牌对应用户自己的资料。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2。
  Expected: 上面所有测试 PASSED（含参数化的 6 个畸形令牌用例）。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `make check`
  Expected: 退出码 0。
- [ ] **Step 6: 提交**
  `git add apps/api && git commit -m "feat(account): 续期、退出与当前用户接口"`

### Task 8: 协议文档表、种子与读取、同意接口
- OpenSpec tasks: 4.1
- Proves: account / 协议文档接口 / 全部 4 个场景；account / 协议同意接口 / 全部 3 个场景；account / 接口来源限流 / 其他接口不计入限额
- Files:
  - Create: `apps/api/app/core/legal/constants.py`、`models.py`、`repositories.py`、`service.py`、`routers.py`、`seeds/terms.html`、`seeds/privacy.html`（从 mysecretary 的 `backend/src/legal/seeds/terms.html` 与 `privacy.html` 原样拷贝，不改一个字）；`<ALEMBIC_VERSIONS_DIR>` 下新迁移（表 `legal_documents`，用 `<ALEMBIC_REVISION_CMD>` 生成）
  - Modify: `app/core/auth/repositories.py`（`UserRepository.record_terms_consent`）、`<API_APP_FACTORY>`（挂 `legal_router` 到 `/api/v1`，应用启动时调用 `publish_seed_documents`）
  - Create (tests): `tests/integration/test_legal.py`
- Interfaces:
  - Consumes: Task 7 的 `current_user`；Task 4 的 `User`；Task 1 的 `NotFoundError`、`BadRequestError`、`Clock`。
  - Produces:
    - `LEGAL_CURRENT_VERSION = "2026-12-03"`；`SEEDS_DIR: Path`。
    - `LegalDocument`：`id: UUID`、`type`（`terms` 或 `privacy`）、`version`、`html_content`、`is_active: bool`、`created_at`、`updated_at`；部分唯一索引：每个 `type` 至多一行 `is_active`。
    - `publish_seed_documents(session_factory: async_sessionmaker[AsyncSession], *, version: str = LEGAL_CURRENT_VERSION, seeds_dir: Path = SEEDS_DIR) -> None`：对每个类型，生效版本等于 `version` 就跳过；否则在一个事务里把旧的生效行置为不生效，再插入新行；并发启动时撞到唯一索引的一方忽略冲突。
    - `LegalService`：`async get_document(self, doc_type: str) -> LegalDocumentView`（`version`、`html`；没有生效文档抛 `NotFoundError(f"No active {doc_type} document found")`）、`async get_versions(self) -> LegalVersions`（`terms_version: str | None`、`privacy_version: str | None`）、`async agree(self, user_id: UUID, version: str) -> None`（不等于当前生效的用户协议版本抛 `BadRequestError("Invalid or outdated version")`，否则记录版本与 `clock.now()`）。
    - 路由：`GET /api/v1/legal/terms`、`/privacy` → 200 `{version, html}`；`GET /api/v1/legal/version` → 200 `{termsVersion, privacyVersion}`；三者响应头 `Cache-Control: public, max-age=300` 与 `ETag`（`"` 包起来的 `sha256(f"{version}\n{html}")` 十六进制），`If-None-Match` 与 `ETag` 相同或为 `*` 时返回 304、同样的头、空正文；`POST /api/v1/legal/agree` 请求体 `{"version": str}`，要令牌，→ 200 `{"success": true}`。

- [ ] **Step 1: 写失败测试（RED）**
  `test_legal.py`（真实 PostgreSQL；种子由测试显式调用 `publish_seed_documents`，应用不自动跑生命周期）：
  - `test_协议文档接口__获取当前协议`：不带令牌，`GET /api/v1/legal/terms` → 200，`version == "2026-12-03"` 且 `html` 非空；`GET /api/v1/legal/version` 的正文恰好是 `{"termsVersion": "2026-12-03", "privacyVersion": "2026-12-03"}`。
  - `test_协议文档接口__公开文档可被共享缓存`：第一个响应头含 `Cache-Control: public` 与 `ETag`；带 `If-None-Match` 再请求 → 304，正文为空。
  - `test_协议文档接口__没有生效文档`：不发布种子，`GET /api/v1/legal/terms` → 404。
  - `test_协议文档接口__版本升级后只有新版本生效`：先发布默认版本，再 `publish_seed_documents(session_factory, version="2026-12-10")`；`/legal/version` 两个字段都是 `"2026-12-10"`；库里 `2026-12-03` 的行 `is_active` 为假，每个类型恰好一行生效。
  - `test_协议同意接口__同意当前版本`：alice 登录后提交 `{"version": "2026-12-03"}` → 200，正文 `{"success": true}`；`users.terms_version == "2026-12-03"`，`terms_agreed_at` 与 `clock.now()` 相差不超过 5 秒。`__版本不是当前版本`：`"2026-12-02"` → 400，`message == "Invalid or outdated version"`，`terms_version` 仍为空。`__未登录`：不带 `Authorization` → 401，库里没有记录任何同意。
  - `test_接口来源限流__其他接口不计入限额`：来源固定 `203.0.113.7`，用未注册邮箱登录 10 次；随后 `POST /auth/refresh`（任意令牌）、`POST /auth/logout`、`GET /users/me`（alice 的令牌）、`GET /legal/terms` 都没有得到 429。
  - `test_协议文档表__并发发布只留一行生效`：`asyncio.gather` 并发调用两次 `publish_seed_documents`，每个类型恰好一行 `is_active`。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `<API_TEST_CMD> tests/integration/test_legal.py -v`
  Expected: `ModuleNotFoundError: No module named 'app.core.legal'`。
- [ ] **Step 3: 实现（GREEN）**
  - 先拷贝两份 HTML 并核对：`shasum -a 256 /Users/cxu160/curryxuxiaogang/mysecretary/backend/src/legal/seeds/terms.html apps/api/app/core/legal/seeds/terms.html`，两行的哈希必须相同，`privacy.html` 同理；把结果写进 verification.md（一次性核对，CI 里没有 mysecretary）。
  - `get_versions` 对没有生效文档的类型返回 `None`（同 mysecretary）；`agree` 只比较用户协议（`terms`）的版本。
  - 迁移只新增 `legal_documents`。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2；再 `<API_TEST_CMD> tests/integration/test_migrations.py -v`
  Expected: 上面所有测试 PASSED；迁移与模型一致。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `make migrate && make check`
  Expected: 两条命令退出码都是 0；拷贝核对的两行哈希相同。
- [ ] **Step 6: 提交**
  `git add apps/api && git commit -m "feat(account): 协议文档表、种子与读取、同意接口"`

### Task 9: OpenAPI 声明与接口客户端生成
- OpenSpec tasks: 4.2
- Proves: account / 接口错误格式（OpenAPI 对成功与错误响应的声明；design.md D8(h) 的生成物与契约一致性检查）
- Files:
  - Modify: `app/core/problem.py`（加 `problem_responses`）、`app/core/auth/routers.py`、`app/core/legal/routers.py`（给每个操作加 `operation_id`、`response_model`、`responses`、`tags`）、`<API_APP_FACTORY>`
  - Create: `<API_CLIENT_DIR>` 下由 `make api-client` 生成并提交的接口客户端；`tests/integration/test_openapi.py`
- Interfaces:
  - Consumes: 全部路由与 `ProblemDetails`。
  - Produces:
    - `problem_responses(*statuses: int) -> dict[int | str, dict[str, Any]]`：每个状态码的值指向 `ProblemDetails`，`Content-Type` 为 `application/problem+json`。
    - 稳定的 `operation_id`：`send_code`、`register`、`login`、`refresh`、`logout`、`get_me`、`get_legal_terms`、`get_legal_privacy`、`get_legal_version`、`agree_legal_terms`。

- [ ] **Step 1: 写失败测试（RED）**
  `test_openapi.py`（取 `app.openapi()`）：
  - `test_接口错误格式__OpenAPI声明成功与错误响应`：对上面 10 个操作，断言路径在 `/api/v1` 下、成功状态码有 `response_model`（`send_code` 200、`register` 201、`login` 200、`refresh` 201、`logout` 200、`get_me` 200、三个协议 GET 200、`agree_legal_terms` 200），并声明错误响应且内容类型是 `application/problem+json`、引用 `ProblemDetails`：`send_code` 400、409、429、503；`register` 400、409、429；`login` 400、401、429；`refresh` 401；`get_me` 401；协议 `terms` 与 `privacy` 404；`agree_legal_terms` 400、401；每个操作都声明 500。
  - `test_openapi__全部业务路径带_api_v1_前缀`：除文档与健康检查外，没有不以 `/api/v1/` 开头的路径。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `<API_TEST_CMD> tests/integration/test_openapi.py -v`
  Expected: 断言失败：缺少 `operationId`（`send_code` 等）与错误响应声明，不是导入错误。
- [ ] **Step 3: 实现（GREEN）**
  - 每个操作按 Step 1 的表加 `responses=problem_responses(...)`；成功响应的 `response_model` 用前面各 Task 定义的响应模型（协议文档用 `LegalDocumentView`，版本用 `LegalVersions`，退出用 `LogoutResponse`）。
  - 运行 `make api-client`，把生成物提交；生成器与输出目录由 `<API_CLIENT_DIR>` 对应的骨架决定。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2；再 `make api-client && git status --porcelain -- <API_CLIENT_DIR>`
  Expected: 测试 PASSED；`git status --porcelain` 没有输出（重新生成后工作区无改动）。
- [ ] **Step 5（Verify）: 全量绿灯，并核对生成物**
  Run: `make check && grep -rlE "ProblemDetails|AuthResponse|SendCodeResponse|MeResponse|LegalDocumentView" <API_CLIENT_DIR>`
  Expected: `make check` 退出码 0（含接口契约一致性检查）；`grep` 列出的文件里能找到这五个类型名，说明生成的类型含各接口的成功与错误体。
- [ ] **Step 6: 提交**
  `git add apps/api <API_CLIENT_DIR> && git commit -m "feat(account): 声明 OpenAPI 并生成接口客户端"`

## Review Focus

下面五条是规格隐含、但 Scenario 没有逐字覆盖、又最可能伤到使用者的输入或情形，最可能的排在前面；每条在拥有对应代码的 Task 里都有测试钉住：

1. **连点两次「获取验证码」**：期望只发一封邮件，另一个请求被冷却拒绝，不出现两封互相取代的验证码。钉在 Task 4 的 `test_验证码发送频率限制__并发请求只发一封`。
2. **邮箱的大小写、首尾空格与长度边界在各接口一致**：用小写发码、用大写加空格注册仍然能用同一个验证码；254 个字符通过，255 个字符得 400。钉在 Task 5 的 `test_注册接口__发码与注册的邮箱大小写不同` 与 Task 4 的 `test_发送验证码接口__邮箱长度边界`。
3. **密码的边界，以及登录不能套用注册的密码规则**：阿拉伯-印度数字不算数字，多字节字符按字符数计；登录时 100 个字符的错误密码得 401 而不是 400。钉在 Task 5 的 `test_密码规则__非ASCII数字不算数字` 与 Task 6 的 `test_登录接口__登录不套用注册的密码规则`。
4. **畸形的令牌与 `Authorization` 头**：非 `Bearer`、没有令牌、超长令牌、`alg` 为 `none`、另一把密钥签的、`sub` 不是 UUID，一律得 401，不会得到 500。钉在 Task 7 的 `test_当前用户接口__畸形令牌一律401` 与 `test_tokens.py`。
5. **`X-Forwarded-For` 缺失、项数不够、含空项或是 IPv6**：不抛异常，退回到连接地址，限流仍然生效。钉在 Task 2 的 `test_source_address.py` 与 `test_接口来源限流__没有转发头时按连接地址计数`。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1、Task 2 |
| 1.2 | Task 3、Task 4 |
| 2.1 | Task 5 |
| 2.2 | Task 6 |
| 3.1 | Task 7 |
| 4.1 | Task 8 |
| 4.2 | Task 9 |

## Coverage: Requirement → Plan Task

| Requirement | Plan Task |
|---|---|
| 发送验证码接口 | Task 4 |
| 验证码发送频率限制 | Task 4 |
| 验证码邮件发送失败 | Task 3（适配器）、Task 4（接口）、Task 5（旧验证码仍有效） |
| 验证码校验规则 | Task 5 |
| 注册接口 | Task 5、Task 6（随后登录得到 401） |
| 密码规则 | Task 5 |
| 密码存储 | Task 5、Task 7 |
| 登录接口 | Task 6 |
| 登录失败响应统一 | Task 6 |
| 登录失败锁定 | Task 6 |
| 令牌与续期接口 | Task 7 |
| 退出接口 | Task 7 |
| 当前用户接口 | Task 7 |
| 协议文档接口 | Task 8 |
| 协议同意接口 | Task 8 |
| 接口来源限流 | Task 2、Task 6、Task 8 |
| 接口错误格式 | Task 1、Task 6、Task 9 |
| 接口日志不含凭据 | Task 1、Task 7 |

