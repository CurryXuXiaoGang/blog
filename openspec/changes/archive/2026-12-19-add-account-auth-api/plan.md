# Implementation Plan: add-account-auth-api

Spec: openspec/changes/add-account-auth-api/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

> **For agentic workers:** REQUIRED SUB-SKILL: 用 superpowers:subagent-driven-development 逐个 Task 执行本计划，步骤用复选框（`- [ ]`）跟踪。

**Goal:** 在本仓库用 FastAPI 交付 `account` 能力的认证接口：验证码注册、登录、续期、退出、当前用户、协议文档与同意，带来源限流、problem+json 错误格式和可生成客户端的 OpenAPI。

**Architecture:** 全部代码在 `apps/api/app/core/` 下，按 `routers → services → repositories → models` 分层；时间、邮件、数据库会话都经依赖注入，使每个 Scenario 都能在真实 PostgreSQL 加假时钟、假邮件下被稳定证明。账号库独立于 mysecretary，契约以 mysecretary 的实现为准，差异见 design.md D9。本地开发的验证码邮件由后端打印到终端（`MAIL_BACKEND=console`，只在 `APP_ENV=local` 可用），不用邮件捕获工具。

**Tech Stack:** Python 3.14、FastAPI + Pydantic v2、SQLAlchemy 2（异步）+ psycopg 3 + Alembic、PostgreSQL 18、python-json-logger、pytest（`asyncio_mode = "auto"`）+ testcontainers + httpx；新增依赖 `argon2-cffi`、`PyJWT`、`email-validator`、`boto3`。

## 骨架真实值（原占位符）

`chore-bootstrap-site` 已于 2026-12-18 合入 main（PR #1，merge commit `b9d4424`）。本表是 plan 原来 12 个占位符的真实值，来源是它归档的 design.md「占位符交接表」（`openspec/changes/archive/2026-12-18-chore-bootstrap-site/design.md`）、docs/baseline/arch.md §2，并逐项对照了落地的代码；**表与代码不一致的地方，以代码为准，写在最后一列**。本 plan 里不再有占位符。

| 原占位符 | 真实值 | 与交接表、代码的核对 |
|---|---|---|
| `API_TEST_CMD` | `cd apps/api && uv run pytest <路径>`，或 `<路径>::<测试名>`；全量用 `make test` | 一致。`pyproject.toml` 里 `pythonpath = ["."]`、`asyncio_mode = "auto"`，所以测试里可以 `from tests.fakes import …`，异步测试函数不用加标记 |
| `API_APP_FACTORY` | `apps/api/app/main.py` 的 `create_app(settings: Settings \| None = None)`（uvicorn：`app.main:create_app --factory`）；路由挂在 `apps/api/app/router.py` 的 `api_v1`（前缀 `/api/v1`） | 一致。补充：`create_app` 不跑 lifespan，会话工厂由 lifespan 创建并存进 `app.state.session_factory` |
| `DB_BASE_MODEL` | `apps/api/app/core/db/base.py` 的 `Base` 与 `TimestampMixin`（`created_at`、`updated_at`，`server_default=now()`）；新模型模块要在 `apps/api/app/models.py` 加一行 import | 一致 |
| `DB_SESSION_DEP` | `apps/api/app/core/db/session.py` 的 `get_session`（产出 `AsyncSession`，**不自动提交**，请求结束时 `rollback` 并 `close`）；`create_session_factory(settings)`；工厂在 `app.state.session_factory` | 一致 |
| `PG_TEST_FIXTURE` | `apps/api/tests/integration/conftest.py`：`postgres_url`（session 级，testcontainers 的 `postgres:18.7` 加 `alembic upgrade head`）、`db_session`、`client`、自动清表的 `_cleanup_tables`；没有 Docker 时失败，不跳过 | **表没写的两点**：①`client` 用 `ASGITransport` 的默认值（`raise_app_exceptions=True`），遇到未处理的异常会直接抛出而不是返回 500，所以 500 的测试要用本 plan 另建的 `api` 夹具；②`_cleanup_tables` 是 autouse，会清掉 `public` 下除 `alembic_version` 外的所有表，新表自动在内 |
| `ALEMBIC_REVISION_CMD` | `cd apps/api && uv run alembic revision --autogenerate --rev-id 0002 -m "<说明>"`，后续依次 0003、0004 | **表没写 `--rev-id`**：基线迁移的编号是 `0001`，`alembic.ini` 的 `file_template` 是 `年月日_编号_说明`，不加 `--rev-id` 会得到随机编号；本 plan 沿用顺序编号 |
| `ALEMBIC_VERSIONS_DIR` | `apps/api/alembic/versions/`（已有 `20261215_0001_baseline.py`，空迁移） | 一致 |
| `SETTINGS_MODULE` | `apps/api/app/core/config.py`：`Settings`（pydantic-settings，`env_file=None`，只读环境变量，字段名转大写就是变量名）、`get_settings()`（`lru_cache`）；现有字段 `app_env`（`local` \| `production`，缺省 `production`）、`database_url`（必填）、`log_level`；属性 `is_production` | 一致。**有一条硬约束，表里没写**：`alembic/env.py`、`scripts/export_openapi.py`、`docker-compose.yml` 的 `migrate` 服务都会构造 `Settings`，所以不能给 `Settings` 加没有缺省值的必填项，否则 `make migrate` 与 `make api-client` 会失败（见 design.md D12(c)） |
| `LOGGING_SETUP` | `apps/api/app/core/logging.py` 的 `setup_logging(settings)`：根 logger 上一个写 stdout 的 JSON handler（python-json-logger），`create_app` 里调用，重复调用不叠加 | **不一致**：交接表写「脱敏过滤器挂在它上面」，代码里**没有任何过滤器**（`grep -rn "redact\|Filter" apps/api` 无结果）。骨架 design.md D10 写的是「脱敏过滤器由 add-account-auth-api 挂到这个 handler 上」，所以过滤器与挂载都由本 plan 的 Task 1 创建 |
| `API_ADD_DEP_CMD` | `cd apps/api && uv add <包>`（开发依赖加 `--dev`）；锁文件 `apps/api/uv.lock` | 一致。`pyproject.toml` 里依赖写成 `>=` 下限，`uv add` 会按同样的写法加 |
| `API_CLIENT_DIR` | `apps/web/src/lib/api-client/`（生成并入库，已被 ESLint 与 Prettier 排除，但包含在 `tsc --noEmit` 里）；契约文件 `apps/api/openapi.json`；命令 `make api-client`（`scripts/api-client.sh`） | 一致。**表没写的后果**：`make check` 的第一步 `api-contract` 会先重新生成再比对哈希，所以**每个新增或改动路由的 Task 都要运行 `make api-client` 并提交生成物**，否则 `make check` 在这一步就失败 |
| `MAIL_CAPTURE_ENDPOINT` | **作废**：本地没有邮件捕获端点（owner 2026-12-15 决定，骨架 design.md D6）。替代：`MAIL_BACKEND`（`ses` 缺省 \| `console`）加 `ConsoleEmailSender`，见 Task 3；`APP_ENV` 已由骨架实现，compose 的 `api`、`make dev`、`make e2e` 都设 `local` | 一致。SMTP 适配器与 `ses_endpoint_url` 配置项不再需要，已从本 plan 删除 |

交接表里另外 10 个属于 add-account-registration-login 的占位符不在本 plan 范围。其中它会用到的两处约定由本 plan 落实并要告诉它：①本 change 的 10 个操作的 `operationId` 就是路由函数名（`app/core/openapi.py`），生成的 SDK 函数名是其 camelCase，见 Task 9；②开发邮件输出的块格式，见 Task 3。

## Global Constraints

以下逐字摘自 sdd-standard 与适用基线（arch.md 以 2026-12-18 回填后的版本为准），每个 Task 的要求都隐含这一节。

- docs/sdd/sdd-standard.md §2：文件统一用 UTF-8 + LF。
- docs/sdd/sdd-standard.md §4：**TDD**：每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。
- docs/sdd/sdd-standard.md §4：**绿灯**：以 docs/baseline/arch.md 定义的全量测试命令为准，没定义时先补进基线。不能只跑新测试文件。失败要逐个点名，包括不是你造成的。
- docs/sdd/sdd-standard.md §4：**可追溯**：每个 Scenario 至少由 1 个自动化测试证明；测试名包含 Requirement 或 Scenario 的名称。
- docs/sdd/sdd-standard.md §4：**证据**：命令 + 输出摘要 + commit SHA，写入 verification.md。子 Agent 的「已完成」自述、对话里的总结都不算证据。
- docs/baseline/arch.md §2：仓库根目录的 `Makefile` 是唯一入口，内部分别调用前后端的工具。**绿灯 = `make check` 通过。**
- docs/baseline/arch.md §2：**全量检查（绿灯）** `make check`：`api-contract` + `lint` + `typecheck` + `test` + `build`（含接口契约一致性检查；不含 e2e）。
- docs/baseline/arch.md §2：**接口契约一致性检查**：`make check` 里会重新生成接口客户端，生成后工作区有改动就失败。
- docs/baseline/arch.md §2：测试**不得访问真实的 AWS 资源、外部服务与 AI**：邮件用假实现，数据库用容器里的真实 PostgreSQL。SQS、S3 的本地兼容实现由首个用到它们的 change 引入。
- docs/baseline/arch.md §2 本地环境前置：Docker 运行时（Docker Desktop、OrbStack 或 Colima）：`make dev`、`make e2e`、`make build`（后端镜像）、`make test`（集成测试）均需要。
- docs/baseline/arch.md §2 `make dev` 行：**验证码邮件**（约定：`ConsoleEmailSender`、`MAIL_BACKEND` 与「生产模式拒绝启动」的守卫由首个发邮件的 change（`add-account-auth-api`）实现，届时同步改写本行；目前仅 `APP_ENV`（`local|production`，默认 `production`）已实现），不起邮件捕获工具。
- docs/baseline/arch.md §3：**模块内分层**：`routers → services → repositories → models`，数据只通过 `schemas`（Pydantic）进出边界。`routers` 只做请求解析、鉴权、调用 service、返回；不写业务规则。`services` 放业务规则，不依赖 FastAPI。`repositories` 是**唯一**发 SQL 的地方。
- docs/baseline/arch.md §3：`app/main.py` 应用工厂 create_app（uvicorn 用 --factory）；`app/router.py` api_v1 路由组（前缀 /api/v1，下游 change 在此 include_router）；`app/models.py` 聚合所有模型导入，使 Base.metadata 完整。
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

这些是 design.md D11、D12 与 D5 到 D8 的落地方式，每个 Task 都按它们写：

- **测试函数名**：`test_<需求名>__<场景名>`，需求名与场景名原样用中文，空格换成下划线，例如 `test_密码规则__密码超过_64_位`（骨架的 `test_compose__…` 也是这个写法）。不对应 Scenario 的辅助测试用 `test_<对象>__<情形>`。步骤里写成 `test_<需求名>__<场景名甲>`、`__<场景名乙>` 的简写，意思是同一行里前面那个 `test_<需求名>__` 前缀，分别接上各个场景名。
- **代码风格**：新 Python 文件沿用骨架的 `from __future__ import annotations` 文件头；新包带空的 `__init__.py`；类型标注写全，`mypy` 的 strict 也检查 `tests/`；依赖注入写成 `Annotated[X, Depends(f)]`（骨架里 `Depends()` 当默认值的写法要加 `noqa: B008`，新代码不需要），`Annotated` 用到的类型要在模块级可解析；提交前先 `cd apps/api && uv run ruff format . && uv run ruff check --fix .`，因为 `ruff format --check` 是绿灯的一部分。
- **时间**：一律用注入的 `Clock`，比较用的时间作为参数传进 SQL，不用数据库 `now()`。测试用 `FakeClock`。
- **邮件**：一律经 `EmailSender`。自动测试只用 `FakeEmailSender`，不访问 SES，也不经过控制台实现。
- **事务**：骨架的 `get_session` 不自动提交、请求结束时回滚。repositories 不提交；service 在抛领域异常之前，先提交必须保留的写入（登录失败计数、验证码尝试次数）。来源限流的计数用独立会话与事务。
- **JSON 字段名**：契约是 camelCase；Python 里用 snake_case 加别名，模型继承 `CamelModel`。
- **依赖**：每引入一个依赖，在 verification.md 记下用途、许可证与安装体积（arch.md §7），许可证与体积到 PyPI 页面核对，不凭记忆写。
- **契约产物**：每个新增或改动路由、请求或响应模型的 Task，提交前运行 `make api-client`，把 `apps/api/openapi.json` 与 `apps/web/src/lib/api-client/` 的变化一起提交；否则 `make check` 的 `api-contract` 会失败。
- **迁移**：用上表的命令生成，生成后核对内容；迁移与模型是否一致由既有的 `test_migrations__alembic_check无差异` 守住。
- **环境**：集成测试与 `make check` 需要 Docker 运行时；Colima 等非 Docker Desktop 运行时要按 arch.md §2「本地环境前置」设置 `DOCKER_HOST`。
- **测试夹具的来源地址**：集成测试的 `api` 帮助对象默认每次调用带一个不同的 `X-Forwarded-For`，只有限流相关的测试显式指定来源，避免无关测试触发 10 次/60 秒的限额。

## 文件结构

新增（路径相对 `apps/api/`；迁移文件在 `alembic/versions/` 下）：

| 文件 | 职责 |
|---|---|
| `app/core/clock.py` | `Clock` 协议与 `SystemClock` |
| `app/core/errors.py` | 领域异常基类与 400、401、404、409、429、503 子类 |
| `app/core/schemas.py` | `CamelModel`：camelCase 别名的 Pydantic 基类 |
| `app/core/problem.py` | `ProblemDetails` 模型与 `install_error_handlers`：把异常转成 problem+json |
| `app/core/log_redaction.py` | 日志脱敏：`redact`、`RedactingFilter`、`install_log_redaction` |
| `app/core/email/sender.py`、`ses.py`、`console.py`、`factory.py` | `EmailSender` 协议与 `EmailSendError`；SES 适配器；控制台发信（本地开发）；按 `MAIL_BACKEND` 选择实现 |
| `app/core/auth/models.py` | `User`、`VerificationCode`、`AuthRateLimit` |
| `app/core/auth/repositories.py` | 上述三张表的全部 SQL |
| `app/core/auth/schemas.py` | 请求与响应模型 |
| `app/core/auth/emails.py` | 邮箱规范化 |
| `app/core/auth/passwords.py` | 密码规则、argon2id 哈希 |
| `app/core/auth/keys.py` | 认证用的三把密钥：lifespan 启动时解析（生产缺一拒绝启动，本地缺省随机生成） |
| `app/core/auth/tokens.py` | 令牌签发与解码（两把密钥） |
| `app/core/auth/ratelimit.py` | 来源地址提取与固定窗口限流 |
| `app/core/auth/verification.py` | 验证码签发与校验 |
| `app/core/auth/service.py` | `AuthService`：发码、注册、登录、续期 |
| `app/core/auth/deps.py` | FastAPI 依赖：时钟、邮件、限流、当前用户、`AuthService` |
| `app/core/auth/routers.py` | `/auth/*` 与 `/users/me` |
| `app/core/legal/{constants,models,repositories,service,routers}.py`、`seeds/terms.html`、`seeds/privacy.html` | 协议文档表、种子发布、读取与同意接口 |
| `tests/fakes.py` | `FakeClock`、`FakeEmailSender` |
| `tests/unit/…`、`tests/integration/…` | 各 Task 列出的测试文件 |

修改（骨架已有的文件）：`app/main.py`（错误处理、lifespan 里解析密钥、建发信实现、后台发布协议文档）、`app/router.py`（挂路由）、`app/models.py`（加模型 import）、`app/core/config.py`（新配置项与守卫）、`app/core/logging.py`（挂脱敏过滤器）、`tests/integration/conftest.py`（新夹具）、`tests/integration/test_migrations.py`、`tests/unit/test_logging.py`、`tests/unit/test_compose_consistency.py`；仓库根目录的 `docker-compose.yml`、`scripts/dev.sh`、`docs/baseline/arch.md`（§2 `make dev` 行，基线维护人已于 2026-12-18 同意）；生成物 `apps/api/openapi.json` 与 `apps/web/src/lib/api-client/`。

## Tasks

### Task 1: 统一错误响应与日志脱敏过滤器
- OpenSpec tasks: 1.1
- Proves: account / 接口错误格式 / 业务错误、输入校验失败、限流错误带重试秒数、未预期的服务端错误（机制层，用测试专用路由；以登录触发的在 Task 6 复核）；account / 接口日志不含凭据 / 脱敏过滤器（完整流程在 Task 7）
- Files:
  - Create: `apps/api/app/core/clock.py`、`errors.py`、`schemas.py`、`problem.py`、`log_redaction.py`
  - Modify: `apps/api/app/core/logging.py`（`setup_logging` 里把过滤器装到它创建的那个 handler 上）、`apps/api/app/main.py`（`create_app` 里调用 `install_error_handlers(app)`）
  - Create (tests): `apps/api/tests/fakes.py`（本 Task 只放 `FakeClock`）、`tests/unit/test_error_format.py`、`tests/unit/test_log_redaction.py`；Modify: `tests/unit/test_logging.py`
- Interfaces:
  - Consumes: 骨架的 `create_app`、`Settings`、`setup_logging`。
  - Produces（后面的 Task 都用）：
    - `Clock`（Protocol）：`def now(self) -> datetime`，带时区的 UTC；`SystemClock`。
    - `DomainError(Exception)`：`status_code: int`；`__init__(self, message: str, *, headers: dict[str, str] | None = None, extra: dict[str, object] | None = None)`；子类 `BadRequestError`(400)、`UnauthorizedError`(401)、`NotFoundError`(404)、`ConflictError`(409)、`TooManyRequestsError`(429，`__init__(message: str, retry_after_seconds: int)`，自动带 `extra={"retryAfterSeconds": n}` 与 `headers={"Retry-After": str(n)}`)、`ServiceUnavailableError`(503)。
    - `CamelModel(BaseModel)`：`alias_generator=to_camel`、`populate_by_name=True`。
    - `PROBLEM_JSON = "application/problem+json"`；`ProblemDetails(CamelModel)`：`type, title, status, detail, status_code, message: str | list[str], error, retry_after_seconds: int | None`；`install_error_handlers(app: FastAPI) -> None`。
    - `redact(text: str) -> str`；`RedactingFilter(logging.Filter)`；`install_log_redaction(handlers: Iterable[logging.Handler]) -> None`。
    - `FakeClock(start: datetime = datetime(2026, 12, 14, 8, 0, 5, tzinfo=UTC))`：`now()`、`advance(seconds: float) -> None`、`set(value: datetime) -> None`（起点取距分钟起点 5 秒，使 60 秒的固定窗口测试不会碰到窗口边界）。

- [ ] **Step 1: 写失败测试（RED）**
  `tests/unit/test_error_format.py` 仿骨架的 `test_healthz`：`create_app(Settings(app_env="local", database_url="postgresql+psycopg://x:x@127.0.0.1:1/x"))`，不跑 lifespan、不连数据库；在它上面 `include_router` 一个测试专用路由（`/probe/business` 抛 `UnauthorizedError("邮箱或密码错误")`；`/probe/validate` 的请求体模型是 `email: str`、`password: str`；`/probe/limited` 抛 `TooManyRequestsError("操作太频繁，请稍后再试", 17)`；`/probe/boom` 抛 `RuntimeError("SELECT * FROM users host=db.internal")`），客户端用 `AsyncClient(transport=ASGITransport(app=app, raise_app_exceptions=False), base_url="http://test")`：
  - `test_接口错误格式__业务错误`：`Content-Type` 以 `application/problem+json` 开头；`status == statusCode == 401`；`title == error == "Unauthorized"`；`message == detail == "邮箱或密码错误"`。
  - `test_接口错误格式__输入校验失败`：提交 `{"email":"alice@example.com","code":"123456"}` 与 `{"email": 123, "password": "x"}`，状态码都是 400（不是 422），`message` 是非空的 `list[str]`。
  - `test_接口错误格式__限流错误带重试秒数`：状态码 429，`retryAfterSeconds == 17`（整数），`Retry-After == "17"`。
  - `test_接口错误格式__未预期的服务端错误`：状态码 500，`message == "Internal server error"`，响应正文与全部响应头的值里都不含 `Traceback`、`SELECT`、`db.internal`。
  - `test_接口错误格式__既有的readyz不受影响`：骨架 `/readyz` 的 503 仍是它自己手写的 problem+json（`status == 503`，有 `detail`），状态码与 `Cache-Control: no-store` 不变。
  `tests/unit/test_log_redaction.py`：`test_接口日志不含凭据__脱敏过滤器`：给一个写入 `StringIO` 的 `logging.StreamHandler` 装上 `RedactingFilter`，依次记录：含 `alice@example.com` 与 `password=S3cret-pass1` 的消息；正文 `{"code": "123456", "password": "S3cret-pass1"}`；形如 `eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln` 的令牌；`logger.exception` 记录一个消息里带邮箱的异常；`extra={"password": "S3cret-pass1"}`。输出里不得出现邮箱、`S3cret-pass1`、`123456`、令牌原文，但异常类型名仍在（脱敏不能把异常信息整个吞掉）。
  `tests/unit/test_logging.py` 新增 `test_logging__脱敏过滤器挂在JSON_handler上`（用 `capsys`）：`setup_logging` 之后记录同样含邮箱与密码的消息和一个 `logger.exception`，stdout 的 JSON 行里不含邮箱与密码，含 `[email]`；既有的 3 个用例保持通过。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `cd apps/api && uv run pytest tests/unit/test_error_format.py tests/unit/test_log_redaction.py tests/unit/test_logging.py -v`
  Expected: 两个新文件在收集阶段 `ModuleNotFoundError: No module named 'app.core.problem'`（或 `app.core.log_redaction`）；`test_logging.py` 里新增的用例断言失败（输出里仍有邮箱）。
- [ ] **Step 3: 实现（GREEN）**
  - `install_error_handlers` 注册四类处理器：`DomainError` 按自己的 `status_code`、`headers`、`extra` 出响应；`RequestValidationError` → 400，`message` 是 `f"{字段路径}: {msg}"` 的字符串列表，`detail` 是它们用「；」连接，处理器里不记录请求体或校验错误里的 `input`；`StarletteHTTPException` → 对应状态码，`message` 取其 `detail`；兜底 `Exception` → 500，`message` 固定为 `"Internal server error"`，只用 `logger.exception("unhandled error")` 记录。响应体键为 `type`（`"about:blank"`）、`title`、`status`、`detail`、`statusCode`、`message`、`error`，`title` 与 `error` 取 `http.HTTPStatus(status).phrase`，`Content-Type` 是 `PROBLEM_JSON`。
  - `redact`：邮箱 → `[email]`；以 `eyJ` 开头的三段 base64url → `[token]`；键名为 `password|passwd|code|token|accessToken|refreshToken|secret|authorization`（忽略大小写）后跟 `:` 或 `=` 的值 → `[redacted]`。`RedactingFilter.filter` 总是返回 `True`，但先把 `record.getMessage()` 脱敏后写回 `record.msg` 并清空 `record.args`；有 `exc_info` 时用 `logging.Formatter().formatException` 取文本，脱敏后**接在 `record.msg` 后面（换行分隔）**，再把 `exc_info` 与 `exc_text` 置空，不依赖 JSON 格式化器怎样处理它们；`extra` 里键名命中上面那组的属性改成 `[redacted]`。
  - `setup_logging` 在把 handler 加到根 logger 之前调用 `install_log_redaction([handler])`；重复调用仍不叠加 handler。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2。
  Expected: 上面 6 个以场景命名或与场景对应的测试全部 PASSED，`test_logging.py` 里原有的 3 个用例仍 PASSED。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `cd apps/api && uv run ruff format . && uv run ruff check --fix .`，然后 `make check`
  Expected: `make check` 退出码 0。本 Task 没有新增路由，`api-contract` 一步显示 `Contract check PASSED`。
- [ ] **Step 6: 提交**
  `git add apps/api && git commit -m "feat(account): problem+json 错误格式与日志脱敏过滤器"`

### Task 2: 来源限流（PostgreSQL 计数表）与认证密钥
- OpenSpec tasks: 1.1
- Proves: account / 接口来源限流 / 超出限额、不同来源互不影响、窗口过后恢复、伪造的转发头不能绕过限额、多个应用实例合计计数（机制层，用测试专用路由；「其他接口不计入限额」在 Task 8，以登录触发的在 Task 6 复核）；design.md D12(c) 的密钥解析
- Files:
  - Create: `apps/api/app/core/auth/__init__.py`（空）、`models.py`（先只有 `AuthRateLimit`）、`repositories.py`（先只有 `RateLimitRepository`）、`keys.py`、`ratelimit.py`、`deps.py`；`apps/api/alembic/versions/` 下新迁移（表 `auth_rate_limits`，编号 0002）
  - Modify: `apps/api/app/core/config.py`（新增 `trusted_proxy_hops`、`auth_hash_secret`、`jwt_access_secret`、`jwt_refresh_secret`）、`app/main.py`（`create_app` 里 `app.state.settings = settings`；lifespan 里 `app.state.auth_keys = resolve_auth_keys(settings)`）、`app/models.py`（加 `import app.core.auth.models  # noqa: F401`）
  - Modify (tests): `tests/integration/conftest.py`（新增夹具）、`tests/integration/test_migrations.py`（把「版本号恰好是 0001」改成「等于迁移脚本目录的 head」，即 `ScriptDirectory.from_config(Config("alembic.ini")).get_current_head()`）；Create: `tests/integration/helpers.py`、`tests/unit/test_auth_keys.py`、`tests/unit/test_source_address.py`、`tests/integration/test_source_rate_limit.py`
- Interfaces:
  - Consumes: `Clock`、`TooManyRequestsError`、`install_error_handlers`、`FakeClock`（Task 1）；骨架的 `Base`、`TimestampMixin`、`get_session`、`postgres_url`、`db_session`。
  - Produces:
    - `Settings` 新字段（缺省都不会让既有的构造失败）：`trusted_proxy_hops: int = Field(default=1, ge=1)`；`auth_hash_secret: SecretStr | None = None`；`jwt_access_secret: SecretStr | None = None`；`jwt_refresh_secret: SecretStr | None = None`。环境变量名是字段名的大写。
    - `AuthKeys(access: bytes, refresh: bytes, code_hash: bytes)`（frozen dataclass）；`resolve_auth_keys(settings: Settings) -> AuthKeys`：三项都有值就原样用；`is_production` 时缺任何一项抛 `RuntimeError`，消息列出缺的变量名（`AUTH_HASH_SECRET`、`JWT_ACCESS_SECRET`、`JWT_REFRESH_SECRET`），访问与刷新密钥相同也抛 `RuntimeError`；本地缺省的每一项各自用 `secrets.token_bytes(32)` 随机生成（进程内有效，重启即换）。
    - `RATE_LIMIT_MAX = 10`、`RATE_LIMIT_WINDOW_SECONDS = 60`。
    - `extract_source_address(x_forwarded_for: str | None, client_host: str | None, trusted_hops: int) -> str`：按逗号切开、去空白、丢弃空项，取倒数第 `trusted_hops` 项；项数不够或没有该头时退回 `client_host`，再没有就是 `"unknown"`。
    - `source_key(address: str, key: bytes) -> str`：`HMAC-SHA256(key, f"rate-limit:{address}")` 的十六进制。
    - `SourceRateLimiter(session_factory: async_sessionmaker[AsyncSession], clock: Clock, key: bytes)`，`async def hit(self, address: str) -> None`，超限抛 `TooManyRequestsError`。
    - `RateLimitRepository.increment(session, source_key: str, window_start: datetime, now: datetime) -> int`；`purge_before(session, cutoff: datetime) -> None`。
    - `get_clock() -> Clock`（`SystemClock`，测试里覆盖）、`get_app_settings(request: Request) -> Settings`（取 `request.app.state.settings`）、`get_rate_limiter(request, clock) -> SourceRateLimiter`（用 `request.app.state.session_factory` 与 `request.app.state.auth_keys.code_hash`）、`async def enforce_source_rate_limit(request: Request, limiter, settings) -> None`。
    - 测试夹具（`tests/integration/conftest.py` 新增，建在骨架已有的 `postgres_url` 之上）：`clock() -> FakeClock`；`make_app`：异步工厂，`await make_app(**settings_overrides)` 用 `create_app(Settings(app_env="local", database_url=postgres_url, **overrides))` 建应用、进入它的 lifespan、把 `get_clock` 覆盖成 `clock`，并在夹具收尾时退出全部 lifespan（用 `AsyncExitStack`），可以调用多次以得到多个应用实例；`app`：`await make_app()`；`api`：`Api(app)`。`Api`（在 `tests/integration/helpers.py`）：`await api.get(path, *, headers=None, source=None, token=None)`、`await api.post(path, *, json=None, headers=None, source=None, token=None)`；`source` 缺省时每次调用带一个不同的 `X-Forwarded-For`，`source=""` 表示不带该头；底层 `AsyncClient` 用 `ASGITransport(app=app, raise_app_exceptions=False)`。

- [ ] **Step 1: 写失败测试（RED）**
  `test_auth_keys.py`：`resolve_auth_keys` 在生产模式三项都给时原样返回；缺任意一项抛 `RuntimeError`，消息含缺的变量名；访问与刷新密钥相同抛 `RuntimeError`；本地模式全缺时返回三把各 32 字节、互不相同，两次调用结果不同；本地模式给了其中一项则那一项原样用、其余随机。
  `test_source_address.py`：`extract_source_address("198.51.100.9, 203.0.113.7", "10.0.0.1", 1) == "203.0.113.7"`；`("1.1.1.1, 203.0.113.7, 10.0.0.5", None, 2) == "203.0.113.7"`；没有头 `(None, "10.0.0.1", 1) == "10.0.0.1"`；`("", None, 1) == "unknown"`；项数少于跳数 `("203.0.113.7", "10.0.0.1", 2) == "10.0.0.1"`；带空项与 IPv6 `("2001:db8::1, ", None, 1) == "2001:db8::1"`；`source_key` 的结果是 64 位十六进制、不含地址原文、换密钥结果不同。
  `test_source_rate_limit.py`：`app = await make_app()` 后在它上面 `include_router` 一个测试专用路由（`/probe/limited` 带 `Depends(enforce_source_rate_limit)`，`/probe/open` 不带；探针路由在请求时才被匹配，不用重启应用），来源用 `X-Forwarded-For: 203.0.113.7`：
  - `test_接口来源限流__超出限额`：前 10 次 200，第 11 次 429，`message == "操作太频繁，请稍后再试"`，`retryAfterSeconds` 等于 `int(Retry-After)` 且在 1 到 60 之间（`FakeClock` 起点距窗口起点 5 秒，所以是 55）。
  - `test_接口来源限流__不同来源互不影响`：同上 10 次之后，来源 `203.0.113.8` 得 200。
  - `test_接口来源限流__窗口过后恢复`：被拒绝后 `clock.advance(61)`，同一来源得 200。
  - `test_接口来源限流__伪造的转发头不能绕过限额`：每次请求头是 `X-Forwarded-For: 198.51.100.<i>, 203.0.113.7`（`<i>` 每次不同），第 11 次 429。
  - `test_接口来源限流__多个应用实例合计计数`：调用两次 `make_app()` 得到两个应用实例（各有自己的数据库连接池，共用同一个 PostgreSQL），实例甲 6 次、实例乙 4 次之后，实例甲第 11 次得 429。
  - `test_接口来源限流__没有转发头时按连接地址计数`：请求不带 `X-Forwarded-For`（`source=""`），前 10 次 200，第 11 次 429，没有 500。
  - `test_auth_rate_limits__不存来源地址原文`：读出整张表，没有任何一列的值含 `203.0.113.7`。
  - `test_auth_rate_limits__过期行被清理`：插入 `window_start` 早于 1 小时的行，下一次 `hit` 之后它不在表里。
  - `test_auth_rate_limits__并发计数不丢`：`asyncio.gather` 并发 10 次 `hit`，表里该窗口的 `count == 10`。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `cd apps/api && uv run pytest tests/unit/test_auth_keys.py tests/unit/test_source_address.py tests/integration/test_source_rate_limit.py tests/integration/test_migrations.py -v`
  Expected: `ModuleNotFoundError: No module named 'app.core.auth'`（收集阶段）；`test_migrations.py` 现有用例此时仍通过，因为还没有新迁移。
- [ ] **Step 3: 实现（GREEN）**
  - 表 `auth_rate_limits`：`source_key`（text）、`window_start`（timestamptz）、`count`（int，默认 0）、`TimestampMixin` 的 `created_at`、`updated_at`，主键 `(source_key, window_start)`。用 `cd apps/api && uv run alembic revision --autogenerate --rev-id 0002 -m "auth rate limits"` 生成迁移，核对只新增这张表。
  - `hit`：开一个自己的会话与事务（用 `session_factory()`，不用请求的会话）；`window_start` 是 `now` 向下取整到 60 秒；先 `purge_before(now - 1 小时)`，再 `increment`，提交；`count > RATE_LIMIT_MAX` 时抛 `TooManyRequestsError("操作太频繁，请稍后再试", retry)`，其中 `retry = max(1, ceil((window_start + 60 秒 - now) 的秒数))`。`increment` 是一条 `INSERT … ON CONFLICT (source_key, window_start) DO UPDATE SET count = auth_rate_limits.count + 1, updated_at = :now RETURNING count`，用绑定参数，不拼 SQL。
  - `enforce_source_rate_limit` 取 `request.headers.get("x-forwarded-for")`、`request.client.host`（可能为 `None`）与 `settings.trusted_proxy_hops`，经 `extract_source_address` 与 `source_key(…, request.app.state.auth_keys.code_hash)` 调 `limiter.hit`。
  - 修改既有的 `test_migrations__升级到head后alembic_version有记录`：期望的版本号取脚本目录的 head，docstring 里的「(0001)」去掉。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2。
  Expected: 上面列出的场景测试、辅助测试、单元测试全部 PASSED；`test_migrations__alembic_check无差异` 仍 PASSED，说明迁移与模型一致。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `cd apps/api && uv run ruff format . && uv run ruff check --fix .`，然后 `make check`
  Expected: 退出码 0；`api-contract` 显示 `Contract check PASSED`（没有新增路由）。
- [ ] **Step 6: 提交**
  `git add apps/api && git commit -m "feat(account): 来源限流（PostgreSQL 计数表）与认证密钥解析"`

### Task 3: 邮件适配器（SES、控制台、假实现）与发信方式配置
- OpenSpec tasks: 1.2
- Proves: account / 验证码邮件发送失败 / 邮件服务拒绝发送（适配器一侧；接口一侧在 Task 4）；design.md D7 的 10 秒超时与发信参数；D12(a) 的控制台发信与「生产模式拒绝启动」
- Files:
  - Create: `apps/api/app/core/email/__init__.py`（空）、`sender.py`、`ses.py`、`console.py`、`factory.py`
  - Modify: `apps/api/app/core/config.py`（新增 `mail_backend`、`ses_region`、`ses_from_address` 与守卫）、`app/main.py`（lifespan 里 `app.state.email_sender = build_email_sender(settings)`）、`app/core/auth/deps.py`（新增 `get_email_sender`）、依赖（`cd apps/api && uv add boto3`）、仓库根目录的 `docker-compose.yml`（`api` 服务的 `environment` 加 `MAIL_BACKEND: console`，`migrate` 服务不加）、`scripts/dev.sh`（加 `: "${MAIL_BACKEND:=console}"` 并放进 `export` 那一行）、`docs/baseline/arch.md`（§2 `make dev` 行）
  - Modify (tests): `tests/fakes.py`（新增 `FakeEmailSender`）、`tests/integration/conftest.py`（新增 `email_sender` 夹具，并让 `make_app` 覆盖 `get_email_sender`）、`tests/unit/test_compose_consistency.py`；Create: `tests/unit/test_mail_backend_guard.py`、`tests/unit/test_console_email_sender.py`、`tests/unit/test_dev_script_env.py`、`tests/integration/test_ses_adapter.py`、`tests/integration/test_email_wiring.py`
- Interfaces:
  - Consumes: `Settings`（`app/core/config.py`）；Task 2 创建的 `deps.py` 与 `make_app` 夹具。
  - Produces:
    - `Settings` 新字段：`mail_backend: Literal["ses", "console"] = "ses"`；`ses_region: str = "ap-southeast-1"`；`ses_from_address: str = "no-reply@curryxu.com"`；`model_validator(mode="after")`：`is_production` 且 `mail_backend == "console"` 时抛 `ValueError`，消息写明 `MAIL_BACKEND=console` 与 `APP_ENV=production`。
    - `EmailSendError(Exception)`；`EmailSender`（Protocol）：`async def send(self, *, to: str, subject: str, body: str) -> None`，失败抛 `EmailSendError`。
    - `SesEmailSender(client: Any, from_address: str, timeout_seconds: float = 10.0)`；`build_ses_email_sender(settings: Settings) -> SesEmailSender`。
    - `ConsoleEmailSender(stream: TextIO | None = None)`：`stream` 缺省 `sys.stderr`。每封邮件**一次 `write` 加 `flush`** 输出这样一个块（每行以 `\n` 结尾，正文原样、不转义、不截断；结束标记总是独占一行）：
      ```
      [dev-mail] begin
      To: <收件地址>
      Subject: <主题>
      Body:
      <正文>
      [dev-mail] end
      ```
      它不经过 `logging`。下游（add-account-registration-login 的冒烟用例）靠这个格式取验证码：找最后一个 `To:` 等于目标邮箱的块，用 `验证码是 (\d{6})` 取正文里的 6 位数字。
    - `build_email_sender(settings: Settings) -> EmailSender`：`console` 返回 `ConsoleEmailSender()`，`ses` 返回 `build_ses_email_sender(settings)`。
    - `get_email_sender(request: Request) -> EmailSender`（依赖，返回 `request.app.state.email_sender`，测试里被覆盖）。
    - `FakeEmailSender(delay_seconds: float = 0)`：`sent: list[SentEmail]`（`SentEmail(to, subject, body)`）、`rejecting: bool`（为真时 `send` 抛 `EmailSendError`）、`last_code() -> str`（从最近一封正文里取 6 位数字）。

- [ ] **Step 1: 写失败测试（RED）**
  `test_mail_backend_guard.py`（构造 `Settings(_env_file=None, database_url="postgresql+psycopg://x:x@127.0.0.1:1/x", …)`，用 `monkeypatch.delenv` 清掉 `APP_ENV` 与 `MAIL_BACKEND`）：
  - `test_mail_backend__production加console启动失败`：`app_env="production", mail_backend="console"` 抛 `ValidationError`，**且错误文本含 `MAIL_BACKEND=console` 与 `APP_ENV=production`**（防止因为字段还不存在而假通过）。
  - `test_mail_backend__缺省APP_ENV加console启动失败`：不传 `app_env`（缺省 production），`mail_backend="console"` 同样失败，文本同上。
  - `test_mail_backend__local加console通过`：`app_env="local", mail_backend="console"` 构造成功，`mail_backend == "console"`。
  - `test_mail_backend__production加ses通过`、`test_mail_backend__缺省为ses`、`test_mail_backend__取值非法时启动失败`（`"smtp"`）。
  `test_console_email_sender.py`：
  - `test_console_email_sender__写入固定格式的块`：注入 `StringIO`，`await sender.send(to="alice@example.com", subject="【curryxu】验证码", body="验证码是 123456，10 分钟内有效。")`，`stream.getvalue()` 恰好等于 `"[dev-mail] begin\nTo: alice@example.com\nSubject: 【curryxu】验证码\nBody:\n验证码是 123456，10 分钟内有效。\n[dev-mail] end\n"`。
  - `test_console_email_sender__正文原样不转义`：正文含换行、`<b>`、双引号与 `\`，原样出现在块里；两封邮件输出两个块、每封只输出一次。
  - `test_console_email_sender__不经过logging`：给根 logger 装一个计数 handler，发送一封邮件后收到的日志记录数是 0。
  - `test_console_email_sender__缺省写stderr`（`capsys`）：`stream` 缺省时块出现在 `capsys.readouterr().err`，`out` 为空。
  `test_dev_script_env.py`：`test_dev_script__默认MAIL_BACKEND为console`：读 `scripts/dev.sh`，含 `: "${MAIL_BACKEND:=console}"`，且该变量出现在 `export` 的那一行。`test_compose_consistency.py` 新增 `test_compose__api设置MAIL_BACKEND为console且migrate不设置`（用文件里已有的 `_service_block`）；既有的 `test_compose__不含邮件相关服务` 必须仍通过（`MAIL_BACKEND` 里的 `MAIL` 后面是下划线，不是独立的 `mail` 词；compose 里新增的注释不要写英文的 `mail`）。
  `test_ses_adapter.py`（「任务与集成」层，不访问真实 AWS；放在 `tests/integration/` 下，会随该目录的 autouse 夹具启动 Docker 里的 PostgreSQL，这是骨架的既有行为）：
  - `test_验证码邮件发送失败__SES拒绝发送`：对一个 `boto3.client("sesv2", region_name="ap-southeast-1", aws_access_key_id="x", aws_secret_access_key="y")` 套上 `botocore.stub.Stubber`，`add_client_error("send_email", "MessageRejected")`；`pytest.raises(EmailSendError)`，且异常文本不含收件地址。
  - `test_验证码邮件发送失败__SES超时`：传入一个 `send_email` 里 `time.sleep(0.5)` 的假客户端（普通同步类），`SesEmailSender(client, "no-reply@curryxu.com", timeout_seconds=0.05)`，`send` 在 0.4 秒内抛 `EmailSendError`。
  - `test_ses_adapter__发信参数`：`Stubber.add_response("send_email", {"MessageId": "m1"}, expected_params=…)`，期望 `FromEmailAddress == "no-reply@curryxu.com"`、`Destination == {"ToAddresses": ["alice@example.com"]}`、`Content.Simple.Subject == {"Data": "【curryxu】验证码", "Charset": "UTF-8"}`，正文在 `Content.Simple.Body.Text`，`Charset` 为 `UTF-8`。
  `test_email_wiring.py`：`test_邮件发送方式__按MAIL_BACKEND选择`：`await make_app(mail_backend="console")` 的 `app.state.email_sender` 是 `ConsoleEmailSender`；`await make_app()` 的是 `SesEmailSender`。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `cd apps/api && uv run pytest tests/unit/test_mail_backend_guard.py tests/unit/test_console_email_sender.py tests/unit/test_dev_script_env.py tests/unit/test_compose_consistency.py tests/integration/test_ses_adapter.py tests/integration/test_email_wiring.py -v`
  Expected: `ModuleNotFoundError: No module named 'app.core.email'`；守卫测试里「通过」的几个用例因 `mail_backend` 是未知字段（pydantic-settings 默认拒绝额外字段）而失败；「失败」的两个用例因断言错误文本而失败，不会假通过；compose 与 dev.sh 的用例断言失败。
- [ ] **Step 3: 实现（GREEN）**
  - `SesEmailSender.send`：`await asyncio.wait_for(asyncio.to_thread(self._client.send_email, **params), timeout=self._timeout)`，捕获 `BotoCoreError`、`ClientError`、`TimeoutError`，只记录异常类型名（不记收件地址），再抛 `EmailSendError("SES send failed")`。`build_ses_email_sender`：`boto3.client("sesv2", region_name=settings.ses_region, config=Config(connect_timeout=10, read_timeout=10, retries={"max_attempts": 1}))`；创建客户端不需要凭据，凭据来自 ECS 任务角色。
  - `ConsoleEmailSender` 与 `build_email_sender` 按上面的 Interfaces 写；`console.py` 里不要 `import logging`，也不要用 `print`（ruff 的 `T20` 禁用它），直接写流。
  - 守卫放在 `Settings` 的 `model_validator` 里，而不是工厂函数里：迁移脚本、`export_openapi.py`、测试构造 `Settings` 时走同一个校验（骨架 design.md D6 (b)）。
  - `docker-compose.yml` 与 `scripts/dev.sh` 按 Files 里写的改；`scripts/e2e.sh` 不用改，它起的是 compose 的 `api` 服务。
  - 用 `cd apps/api && uv add boto3` 加入依赖并更新锁文件；在 verification.md 记下用途、许可证、体积。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2。
  Expected: 上面所有测试 PASSED，没有网络访问；`make dev` 的启动校验由守卫测试覆盖，不需要手动起。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `cd apps/api && uv run ruff format . && uv run ruff check --fix .`，然后 `make check`
  Expected: 退出码 0。
- [ ] **Step 6: 提交代码**
  `git add apps/api docker-compose.yml scripts/dev.sh && git commit -m "feat(account): 邮件适配器（SES、控制台、假实现）与发信方式配置"`
- [ ] **Step 7: 改写基线并单独提交**
  把 `docs/baseline/arch.md` §2「本地运行」`make dev` 行里「**验证码邮件**（约定：…目前仅 `APP_ENV`（`local|production`，默认 `production`）已实现），不起邮件捕获工具；」整段改写为已实现的描述：`MAIL_BACKEND=console`（`make dev` 与 compose 的 `api` 服务默认）把邮件块（`[dev-mail] begin` … `[dev-mail] end`）打印到 API 进程的 stderr，不经 `logging`；`APP_ENV=production` 加 `MAIL_BACKEND=console` 时 `Settings` 校验失败、进程拒绝启动；`MAIL_BACKEND` 缺省 `ses`；不起邮件捕获工具。同一行里 SQS、MinIO、worker 的部分不动。`git add docs/baseline/arch.md && git commit -m "docs(baseline): make dev 行补全验证码邮件的已实现描述"`。**这是基线文件的修改，基线维护人（curry）已于 2026-12-18 同意**（sdd-standard §1）；合并后基线修订号变化，下游 change 在 apply 前要对比 `x-baseline-rev`。

### Task 4: 发送验证码接口与签发规则
- OpenSpec tasks: 1.2
- Proves: account / 发送验证码接口 / 发送成功、邮箱已注册、邮箱格式错误、不支持的用途；account / 验证码发送频率限制 / 冷却期内再次请求、一小时内第六次请求、冷却期结束后可再次发送；account / 验证码邮件发送失败 / 邮件服务拒绝发送、失败不占冷却与次数（「失败后旧验证码仍有效」要用注册接口，在 Task 5）
- Files:
  - Modify: `apps/api/app/core/auth/models.py`（加 `User`、`VerificationCode`）、`repositories.py`（加 `UserRepository`、`VerificationCodeRepository`）、`deps.py`、`apps/api/app/router.py`（`api_v1.include_router(auth_router)`）、依赖（`cd apps/api && uv add email-validator`）
  - Create: `app/core/auth/emails.py`、`verification.py`、`service.py`、`schemas.py`、`routers.py`；`alembic/versions/` 下新迁移（表 `users` 与 `auth_verification_codes`，编号 0003）
  - Modify (tests): `tests/integration/helpers.py`（加 `create_user`）；Create: `tests/unit/test_emails.py`、`tests/unit/test_verification_rules.py`、`tests/integration/test_send_code.py`
  - 生成物：`apps/api/openapi.json`、`apps/web/src/lib/api-client/`（`make api-client`）
- Interfaces:
  - Consumes: Task 1 到 3 的 `Clock`、`DomainError` 子类、`CamelModel`、`EmailSender`、`enforce_source_rate_limit`、`get_clock`、`get_email_sender`、`api` 与 `make_app` 夹具；骨架的 `get_session`。
  - Produces:
    - `normalize_email(raw: str) -> str`：`trim` 加小写，空、超过 254 个字符或 `email_validator.validate_email(value, check_deliverability=False)` 不通过时抛 `BadRequestError("邮箱格式不正确")`；`try_normalize_email(raw: str) -> str | None`。
    - `User(Base, TimestampMixin)`：`id: UUID`、`email`（唯一索引）、`password_hash`、`nickname`（≤ 64）、`avatar_url: str | None`、`timezone`（默认 `Asia/Shanghai`）、`status: int`（默认 1）、`failed_login_count: int`（默认 0）、`locked_until: datetime | None`、`terms_version: str | None`、`terms_agreed_at: datetime | None`。`VerificationCode(Base, TimestampMixin)`：`id: UUID`、`email`、`purpose`、`code_hash`、`expires_at`、`attempts`（默认 0）、`consumed_at: datetime | None`，索引 `(email, purpose, created_at)`；`created_at` 由代码用时钟显式写入。
    - `CODE_TTL_SECONDS = 600`、`COOLDOWN_SECONDS = 60`、`HOURLY_LIMIT = 5`、`MAX_ATTEMPTS = 5`、`RETENTION_SECONDS = 86400`。
    - `cooldown_remaining_seconds(latest_created_at: datetime | None, now: datetime) -> int`；`hourly_wait_seconds(recent_created_at_desc: list[datetime], now: datetime) -> int`（`recent` 有 5 条时取最早那条算起满 1 小时所剩的秒数，否则 0）；`hash_code(email: str, purpose: str, code: str, key: bytes) -> str`（`HMAC-SHA256(key, f"code:{purpose}:{email}:{code}")` 的十六进制，`key` 用 `app.state.auth_keys.code_hash`）；`generate_code() -> str`（`secrets.randbelow(1_000_000)` 补零到 6 位）。
    - `VerificationCodeService(session: AsyncSession, repo: VerificationCodeRepository, sender: EmailSender, clock: Clock, key: bytes, code_factory: Callable[[], str] = generate_code)`，`async def issue(self, email: str, purpose: str) -> int`（返回 60）。依赖 `get_code_factory() -> Callable[[], str]`，测试里覆盖成固定序列。
    - `AuthService.send_code(self, raw_email: str) -> int`（`AuthService` 的构造参数随后面的 Task 增加，`get_auth_service` 一并更新）；`SendCodeRequest(CamelModel)`：`email: str`（≤ 320 个字符）、`purpose: Literal["register"]`；`SendCodeResponse(CamelModel)`：`resend_after_seconds: int`。
    - 路由：`POST /api/v1/auth/email/send-code` → 200，路由函数名 `send_code`，带 `Depends(enforce_source_rate_limit)`。
    - `create_user(session_factory, *, email: str, password_hash: str = "x", status: int = 1) -> UUID`（测试帮助函数，直接写表）。

- [ ] **Step 1: 写失败测试（RED）**
  `test_emails.py`：`normalize_email("  ALICE@Example.com ") == "alice@example.com"`；`"alice@"`、`""`、255 个字符的邮箱都抛 `BadRequestError`，消息是「邮箱格式不正确」。`test_verification_rules.py`：`cooldown_remaining_seconds` 在 20 秒后是 40、61 秒后是 0、没有记录时是 0；`hourly_wait_seconds` 对 5 条记录（最早的在 305 秒前）是 3295、对 4 条记录是 0；`hash_code` 绑定邮箱与用途（换邮箱、换用途、换验证码结果都不同）；`generate_code()` 总是 6 位数字。
  `test_send_code.py`（真实 PostgreSQL、`FakeClock` 默认起点、`FakeEmailSender`），请求体都是 `{"email": …, "purpose": "register"}`：
  - `test_发送验证码接口__发送成功`：邮箱 `"  Alice@Example.com "` → 200，正文恰好是 `{"resendAfterSeconds": 60}`；`email_sender.sent` 里有一封，收件人 `alice@example.com`，主题 `【curryxu】验证码`，正文含 6 位数字与「10 分钟内有效」，响应文本里不含这 6 位数字。
  - `test_发送验证码接口__邮箱已注册`：先 `create_user(email="alice@example.com")` → 409，`message == "该邮箱已注册"`，`email_sender.sent == []`。
  - `test_发送验证码接口__邮箱格式错误`：`"alice@"` → 400，`message == "邮箱格式不正确"`，没有邮件。
  - `test_发送验证码接口__不支持的用途`：`purpose` 为 `reset_password` → 400，没有邮件。
  - `test_验证码发送频率限制__冷却期内再次请求`：发送一次，`clock.advance(20)`，再请求 → 429，`message == "发送太频繁，请 40 秒后再试"`，`retryAfterSeconds == 40`，邮件仍是 1 封。
  - `test_验证码发送频率限制__一小时内第六次请求`：每次 `clock.advance(61)` 之间发送，共 5 封（在 0、61、122、183、244 秒），再 `advance(61)`（305 秒）请求 → 429，`message == "该邮箱发送验证码次数过多，请稍后再试"`，`retryAfterSeconds == 3295`，邮件仍是 5 封。
  - `test_验证码发送频率限制__冷却期结束后可再次发送`：发送后 `advance(61)` 再请求 → 200，邮件 2 封。
  - `test_验证码邮件发送失败__邮件服务拒绝发送`：`email_sender.rejecting = True` → 503，`message == "邮件发送失败，请稍后重试"`，`auth_verification_codes` 表里没有该邮箱的记录。
  - `test_验证码邮件发送失败__失败不占冷却与次数`：在 0、61、122、183 秒发送 4 封，`advance(70)`，`rejecting = True` 得 503，再 `rejecting = False` 立即请求 → 200（不是 429），邮件共 5 封。
  - `test_验证码发送频率限制__并发请求只发一封`：`email_sender.delay_seconds = 0.05`，`asyncio.gather` 同时发两个同邮箱请求 → 状态码恰好是一个 200 与一个 429，`len(email_sender.sent) == 1`。
  - `test_发送验证码接口__邮箱长度边界`：恰好 254 个字符的邮箱（本地部分 64 个字符，域名每段不超过 63 个字符）→ 200；255 个字符 → 400「邮箱格式不正确」。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `cd apps/api && uv run pytest tests/unit/test_emails.py tests/unit/test_verification_rules.py tests/integration/test_send_code.py -v`
  Expected: `ModuleNotFoundError: No module named 'app.core.auth.emails'`。
- [ ] **Step 3: 实现（GREEN）**
  - `issue` 的顺序：(1) 同一个事务里先 `SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))`，`key` 是 `f"{email}:{purpose}"`，用绑定参数；(2) 取该邮箱该用途最新 5 条记录（按 `created_at` 倒序），先查冷却（有剩余秒数抛 `TooManyRequestsError(f"发送太频繁，请 {n} 秒后再试", n)`），再查每小时上限（抛 `TooManyRequestsError("该邮箱发送验证码次数过多，请稍后再试", n)`）；(3) 生成验证码，**先发邮件**：主题 `【curryxu】验证码`，正文 `您正在注册 curryxu 账号，验证码是 {code}，10 分钟内有效。如非本人操作，请忽略这封邮件。`，捕获 `EmailSendError` 后只记录「发送失败」（不含邮箱与验证码），抛 `ServiceUnavailableError("邮件发送失败，请稍后重试")`；(4) 发送成功后：把该邮箱该用途未消耗的记录 `consumed_at` 置为 `now`，插入新记录（`created_at=now`、`expires_at=now+600 秒`、`code_hash=hash_code(…)`），删除 `created_at` 早于 `now - 24 小时` 的记录，`await session.commit()`。抛出 429 或 503 时不提交，骨架的 `get_session` 在请求结束时回滚并释放锁。
  - 邮箱已注册先于 `issue`：`AuthService.send_code` 规范化邮箱后查 `users`，存在就抛 `ConflictError("该邮箱已注册")`。
  - 迁移用 `cd apps/api && uv run alembic revision --autogenerate --rev-id 0003 -m "users and verification codes"` 生成，核对只新增 `users` 与 `auth_verification_codes` 两张表；两个 `id` 由应用生成 UUID。
  - `app/router.py` 里 `api_v1.include_router(auth_router)`；路由函数就叫 `send_code`（骨架的 `operation_id` 就是函数名）。
  - 用 `cd apps/api && uv add email-validator` 加入依赖；在 verification.md 记下用途、许可证、体积。
  - 运行 `make api-client`，把 `apps/api/openapi.json` 与 `apps/web/src/lib/api-client/` 的变化一起提交。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2；再 `cd apps/api && uv run pytest tests/integration/test_migrations.py -v`
  Expected: 上面列出的集成测试与单元测试全部 PASSED；迁移与模型一致，`alembic_version` 等于新的 head。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `cd apps/api && uv run ruff format . && uv run ruff check --fix .`，然后 `make check`
  Expected: 退出码 0，`api-contract` 显示 `Contract check PASSED`。
- [ ] **Step 6: 提交**
  `git add apps/api apps/web/src/lib/api-client && git commit -m "feat(account): 发送验证码接口与签发规则"`

### Task 5: 注册接口、密码规则与验证码校验
- OpenSpec tasks: 2.1
- Proves: account / 注册接口 / 注册成功、验证码错误时不创建账号（随后登录得到 401 的部分在 Task 6）、邮箱格式错误、并发注册只创建一个账号；account / 密码规则 / 全部 4 个场景；account / 密码存储 / 账号库里没有明文密码、响应里没有密码与哈希（登录与 `/users/me` 的响应在 Task 7 复核）；account / 验证码校验规则 / 全部 4 个场景；account / 验证码邮件发送失败 / 失败后旧验证码仍有效
- Files:
  - Modify: `apps/api/app/core/config.py`（新增 `jwt_access_ttl_seconds: int = 7200`、`jwt_refresh_ttl_seconds: int = 2592000`）、`app/core/auth/repositories.py`（`UserRepository.add`、`VerificationCodeRepository.latest`、`claim_attempt`、`consume`）、`verification.py`（加 `verify`）、`service.py`（加 `register`、`AuthResult`）、`schemas.py`、`routers.py`、`deps.py`、依赖（`cd apps/api && uv add argon2-cffi PyJWT`）
  - Create: `app/core/auth/passwords.py`、`tokens.py`（本 Task 只有签发）
  - Create (tests): `tests/unit/test_password_rules.py`、`tests/unit/test_passwords.py`、`tests/integration/test_register.py`
  - 生成物：`apps/api/openapi.json`、`apps/web/src/lib/api-client/`
- Interfaces:
  - Consumes: Task 4 的 `normalize_email`、`VerificationCodeService`、`AuthService`、`User`；Task 2 的 `enforce_source_rate_limit`、`AuthKeys`。
  - Produces:
    - `PASSWORD_MIN_LENGTH = 8`、`PASSWORD_MAX_LENGTH = 64`；`password_rule_error(password: str) -> str | None`：长度（按字符数）小于 8 返回「密码至少需要 8 位」，大于 64 返回「密码最多 64 位」，缺少 `[A-Za-z]` 或缺少 `[0-9]` 返回「密码需要同时包含字母和数字」，否则 `None`；检查顺序就是这个顺序。
    - `PasswordHasher`（包一层 `argon2.PasswordHasher()` 默认参数）：`async def hash(self, password: str) -> str`、`async def verify(self, password: str, stored_hash: str) -> bool`、`async def burn(self, password: str) -> None`；三者都用 `asyncio.to_thread`（arch.md §4 禁止在异步路径里做阻塞调用）。`get_hasher() -> PasswordHasher`（依赖）。
    - `TokenPair(access_token: str, refresh_token: str)`（frozen dataclass）；`TokenService(keys: AuthKeys, settings: Settings, clock: Clock)`，`issue_pair(self, user_id: UUID) -> TokenPair`：载荷只有 `sub`（用户 id 字符串）、`iat`、`exp`（整数秒），HS256，访问令牌用 `keys.access`、刷新令牌用 `keys.refresh`，有效期取 `jwt_access_ttl_seconds` 与 `jwt_refresh_ttl_seconds`。`get_token_service(...)`（依赖）。
    - `VerificationCodeService.verify(self, email: str, purpose: str, code: str) -> UUID`：通过返回记录 id，任何失败抛 `BadRequestError("验证码错误或已过期")`。
    - `AuthResult(tokens: TokenPair, user: User, is_new: bool)`；`AuthService.register(self, raw_email: str, code: str, password: str) -> AuthResult`。
    - `RegisterRequest(CamelModel)`：`email`（≤ 320）、`code`（≤ 16）、`password`（≤ 256）；`AuthUser(CamelModel)`：`id: str`、`nickname: str`、`avatar_url: str | None`、`timezone: str`；`AuthResponse(CamelModel)`：`access_token`、`refresh_token`、`is_new: bool`、`user: AuthUser`。
    - 路由：`POST /api/v1/auth/register` → 201，路由函数名 `register`，带 `Depends(enforce_source_rate_limit)`。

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
  - `test_验证码邮件发送失败__失败后旧验证码仍有效`：发码得 `123456`，`advance(70)`，`email_sender.rejecting = True` 再发码得 503，然后用 `123456` 与合格密码注册 → 201。
  - `test_注册接口__发码与注册的邮箱大小写不同`：用 `alice@example.com` 发码，用 `"  ALICE@Example.com "` 注册 → 201，库里的邮箱是 `alice@example.com`。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `cd apps/api && uv run pytest tests/unit/test_password_rules.py tests/unit/test_passwords.py tests/integration/test_register.py -v`
  Expected: 单元测试 `ModuleNotFoundError: No module named 'app.core.auth.passwords'`；集成测试里注册请求得 404（路由还不存在）。
- [ ] **Step 3: 实现（GREEN）**
  - `verify` 的顺序：取该邮箱该用途 `created_at` 最新的记录，没有就失败；然后**原子地占用一次尝试机会**：`UPDATE … SET attempts = attempts + 1, updated_at = :now WHERE id = :id AND consumed_at IS NULL AND expires_at > :now AND attempts < 5 RETURNING id`，没返回行就失败；**先 `await session.commit()`**（尝试次数必须保留，骨架的 `get_session` 会在请求结束时回滚未提交的内容）；再用 `hmac.compare_digest` 比对 `hash_code(…)`，不一致就失败。
  - `register` 的顺序：规范化邮箱 → `password_rule_error`（有错误就抛 `BadRequestError(该文案)`，先于验证码）→ `codes.verify` → 哈希密码 → 同一个事务里 `consume`（`UPDATE … SET consumed_at = :now WHERE id = :id AND consumed_at IS NULL`，没更新到行就抛「验证码错误或已过期」）并 `UserRepository.add(User(email=…, password_hash=…, nickname=local_part[:64]))`，提交；邮箱唯一索引冲突回滚后抛 `ConflictError("该邮箱已注册")`；提交之后再 `issue_pair`。
  - 请求模型只检查类型与长度上限，邮箱与密码的格式规则只在 service 里。
  - 用 `cd apps/api && uv add argon2-cffi PyJWT` 加入依赖；在 verification.md 记下用途、许可证、体积。
  - 运行 `make api-client` 并提交生成物。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2。
  Expected: 上面的场景测试与辅助测试全部 PASSED，单元测试全部 PASSED。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `cd apps/api && uv run ruff format . && uv run ruff check --fix .`，然后 `make check`
  Expected: 退出码 0，`api-contract` 显示 `Contract check PASSED`。
- [ ] **Step 6: 提交**
  `git add apps/api apps/web/src/lib/api-client && git commit -m "feat(account): 注册接口、密码规则与验证码校验"`

### Task 6: 登录接口、失败统一与锁定
- OpenSpec tasks: 2.2
- Proves: account / 登录接口 / 登录成功、邮箱大小写与空格不影响登录、含令牌的响应不被缓存；account / 登录失败响应统一 / 全部 4 个场景；account / 登录失败锁定 / 全部 3 个场景；用真实登录接口复核 account / 接口来源限流 / 超出限额，account / 接口错误格式 / 业务错误、限流错误带重试秒数、未预期的服务端错误，account / 注册接口 / 验证码错误时不创建账号（随后登录得到 401）
- Files:
  - Modify: `apps/api/app/core/auth/repositories.py`（`UserRepository.get_by_email`、`record_login_failure`、`clear_login_failures`）、`service.py`（加 `login`）、`schemas.py`（`LoginRequest`）、`routers.py`、`deps.py`
  - Create (tests): `tests/integration/test_login.py`
  - 生成物：`apps/api/openapi.json`、`apps/web/src/lib/api-client/`
- Interfaces:
  - Consumes: Task 5 的 `PasswordHasher`、`TokenService`、`AuthResult`、`AuthResponse`；Task 4 的 `try_normalize_email`、`UserRepository`；Task 2 的 `enforce_source_rate_limit`。
  - Produces:
    - `MAX_FAILED_LOGINS = 5`、`LOCK_SECONDS = 900`。
    - `UserRepository.record_login_failure(self, user_id: UUID, now: datetime, max_failures: int, lock_seconds: int) -> None`：一条 `UPDATE`，`failed_login_count + 1 >= max_failures` 时写 `locked_until = now + lock_seconds` 并把计数清零，否则计数加一；`clear_login_failures(self, user_id: UUID) -> None`。
    - `AuthService.login(self, raw_email: str, password: str) -> AuthResult`；`LoginRequest(CamelModel)`：`email`（≤ 320）、`password`（≤ 256）。
    - 路由：`POST /api/v1/auth/login` → 200，路由函数名 `login`，带 `Depends(enforce_source_rate_limit)`，响应头 `Cache-Control: no-store`。

- [ ] **Step 1: 写失败测试（RED）**
  `test_login.py`（先用注册接口建好 alice，密码 `abc12345`，每次调用默认用不同来源）：
  - `test_登录接口__登录成功`：200，`isNew == false`，`user.nickname == "alice"`，`user` 的键恰好是 `{"id", "nickname", "avatarUrl", "timezone"}`。`__邮箱大小写与空格不影响登录`：邮箱 `"  ALICE@Example.com "` → 200。`__含令牌的响应不被缓存`：`Cache-Control` 含 `no-store`。
  - `test_登录失败响应统一__密码错误`：`wrong12345` → 401，`message == "邮箱或密码错误"`。`__邮箱未注册`、`__邮箱格式不合法`（`"alice@"`）、`__账号不可用`（把 alice 的 `status` 直接改成 2）：都是 401，`response.json()` 与密码错误时完全相同，账号不可用的正文里没有 `accessToken`。
  - `test_登录失败锁定__第五次失败后被锁定`：连续 5 次错误密码，每次 401；再用正确密码 → 429，`message == "登录失败次数过多，账号已临时锁定，请 15 分钟后再试"`，`retryAfterSeconds` 在 895 到 900 之间。`__锁定到期后恢复`：`clock.advance(901)` 后用正确密码 → 200。`__登录成功使失败次数清零`：4 次错误、1 次正确（200）、4 次错误、1 次正确 → 最后一次 200。
  - `test_登录接口__登录不套用注册的密码规则`：100 个字符的错误密码 → 401「邮箱或密码错误」（不是 400）；300 个字符的密码 → 400，`message` 是列表。
  - 复核：`test_接口来源限流__超出限额_登录接口复核`：来源固定 `203.0.113.7`，用未注册邮箱登录 10 次各得 401，第 11 次改用 alice 的邮箱与错误密码 → 429，`message == "操作太频繁，请稍后再试"`，`retryAfterSeconds` 与 `Retry-After` 一致且在 1 到 60 之间，alice 的 `failed_login_count` 仍是 0，`PasswordHasher.verify` 没有被调用（monkeypatch 计数）。`test_接口错误格式__业务错误_登录接口复核`：错误密码 → `Content-Type` 为 `application/problem+json`，`status == statusCode == 401`，`title == error == "Unauthorized"`，`message == detail == "邮箱或密码错误"`。`test_接口错误格式__限流错误带重试秒数_登录接口复核`：第 11 次的正文含整数 `retryAfterSeconds`。`test_接口错误格式__未预期的服务端错误_登录接口复核`：monkeypatch `UserRepository.get_by_email` 抛 `OperationalError("SELECT 1 FROM users", {}, Exception("connection to host db.internal closed"))` → 500，`message == "Internal server error"`，正文与响应头里不含 `SELECT`、`db.internal`、`Traceback`。
  - `test_注册接口__验证码错误时不创建账号_随后登录得到401`：用验证码 `000000` 注册得 400，随后用同一邮箱与密码登录 → 401。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `cd apps/api && uv run pytest tests/integration/test_login.py -v`
  Expected: 登录请求得 404（路由还不存在），断言 `404 == 200` 失败，不是导入错误。
- [ ] **Step 3: 实现（GREEN）**
  - `login` 的顺序（同 mysecretary）：`try_normalize_email`（失败当作未知邮箱，不返回 400）→ 按邮箱取用户 → 用户存在且 `locked_until > now` 时抛 `TooManyRequestsError(f"登录失败次数过多，账号已临时锁定，请 {ceil(秒数 / 60)} 分钟后再试", 秒数)`，秒数是 `ceil((locked_until - now).total_seconds())` → 用户不存在或 `status != 1` 时 `await hasher.burn(password)` 再抛 `UnauthorizedError("邮箱或密码错误")` → 密码不对时 `record_login_failure`，**先 `await session.commit()` 再抛** `UnauthorizedError("邮箱或密码错误")` → 密码对且 `failed_login_count > 0` 或 `locked_until` 不为空时 `clear_login_failures`，提交 → 签发令牌，`is_new=False`。
  - 路由用 `Response` 参数设置 `Cache-Control: no-store`；登录请求不调用 `password_rule_error`。
  - 运行 `make api-client` 并提交生成物。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2。
  Expected: 上面所有测试 PASSED。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `cd apps/api && uv run ruff format . && uv run ruff check --fix .`，然后 `make check`
  Expected: 退出码 0，`api-contract` 显示 `Contract check PASSED`。
- [ ] **Step 6: 提交**
  `git add apps/api apps/web/src/lib/api-client && git commit -m "feat(account): 登录接口、失败统一与锁定"`

### Task 7: 续期、退出与当前用户
- OpenSpec tasks: 3.1
- Proves: account / 令牌与续期接口 / 全部 4 个场景；account / 退出接口 / 全部 2 个场景；account / 当前用户接口 / 全部 5 个场景；account / 接口日志不含凭据 / 日志不含凭据、失败请求的日志也不含凭据；account / 密码存储 / 响应里没有密码与哈希（登录与 `/users/me` 的响应）；design.md D7 对控制台发信通道的界定
- Files:
  - Modify: `apps/api/app/core/auth/tokens.py`（加 `decode`）、`repositories.py`（`UserRepository.get_by_id`）、`service.py`（加 `refresh`）、`schemas.py`、`routers.py`（`/auth/refresh`、`/auth/logout`、新增 `users_router`）、`deps.py`（加 `current_user`）、`apps/api/app/router.py`（`api_v1.include_router(users_router)`）
  - Create (tests): `tests/unit/test_tokens.py`、`tests/integration/test_tokens_and_me.py`、`tests/integration/test_auth_logging.py`
  - 生成物：`apps/api/openapi.json`、`apps/web/src/lib/api-client/`
- Interfaces:
  - Consumes: Task 5 的 `TokenService`、`TokenPair`、`AuthKeys`；Task 6 的 `AuthResult`；Task 1 的 `install_log_redaction`；Task 3 的 `ConsoleEmailSender`、`get_email_sender`。
  - Produces:
    - `InvalidTokenError(Exception)`；`TokenKind = Literal["access", "refresh"]`；`TokenClaims(sub: str, iat: int, exp: int)`（frozen dataclass）；`TokenService.decode(self, token: str, kind: TokenKind) -> TokenClaims`。
    - `AuthService.refresh(self, refresh_token: str) -> TokenPair`。
    - `async def current_user(request: Request, ...) -> User`（依赖）。
    - `RefreshRequest(CamelModel)`：`refresh_token: str`；`RefreshResponse(CamelModel)`：`access_token`、`refresh_token`；`LogoutResponse(CamelModel)`：`success: bool`；`MeResponse(CamelModel)`：`id: str`、`nickname`、`avatar_url: str | None`、`timezone`、`created_at: datetime`。
    - 路由（路由函数名即 operationId）：`POST /api/v1/auth/refresh` → 201，函数 `refresh`（不带限流，响应头 `Cache-Control: no-store`）；`POST /api/v1/auth/logout` → 200 `{"success": true}`，函数 `logout`（不带限流、不要令牌）；`GET /api/v1/users/me` → 200，函数 `get_me`，响应头 `Cache-Control: no-store`。

- [ ] **Step 1: 写失败测试（RED）**
  `test_tokens.py`（`FakeClock`，`AuthKeys` 用固定字节）：`issue_pair` 之后 `decode(access, "access")` 与 `decode(refresh, "refresh")` 成功；不验签解码的载荷键恰好是 `{"sub", "iat", "exp"}`，`exp - iat` 分别是 7200 与 2592000；用另一种 `kind` 解码抛 `InvalidTokenError`；`advance` 超过 `exp` 之后抛 `InvalidTokenError`；`alg` 为 `none` 的令牌抛 `InvalidTokenError`；签名有效但 `sub` 是 `"not-a-uuid"` 的令牌抛 `InvalidTokenError`。
  `test_tokens_and_me.py`（先用注册接口建 alice 与 bob，密码 `abc12345`；需要具体密钥时读 `app.state.auth_keys`）：
  - `test_令牌与续期接口__续期成功`：用登录得到的刷新令牌 R1 → 201，正文含新的 `accessToken` 与 `refreshToken`，`Cache-Control` 含 `no-store`；用新访问令牌请求 `/users/me` 得 200。
  - `test_令牌与续期接口__刷新令牌已过期或被篡改`：`advance(30 * 86400 + 1)` 后提交刷新令牌 → 401；另取一个把中间一个字符改掉的刷新令牌 → 401；两次的 `message` 都是「refresh token 已过期，请重新登录」。
  - `test_令牌与续期接口__访问令牌不能用来续期`：把访问令牌当 `refreshToken` 提交 → 401，同样的 `message`。
  - `test_令牌与续期接口__令牌载荷与有效期`：解码登录响应里的两个令牌（不验签），键都是 `{"sub", "iat", "exp"}`，`exp - iat` 分别是 7200 与 2592000。
  - `test_退出接口__未带令牌退出`：200，正文恰好是 `{"success": true}`。`__退出不使令牌失效`：退出后用同一访问令牌请求 `/users/me` → 200。
  - `test_当前用户接口__读取自己的资料`：用 alice 的访问令牌 → 200，正文的键恰好是 `{"id", "nickname", "avatarUrl", "timezone", "createdAt"}`，`nickname == "alice"`，`timezone == "Asia/Shanghai"`，文本里不含 bob 的 id、`bob`、任何邮箱。`__缺少令牌`：401，`message == "缺少 Authorization header"`。`__令牌过期、被篡改或是刷新令牌`：过期的访问令牌（`advance(7201)`）、改了一个字符的访问令牌、alice 的刷新令牌，三次都是 401，`message == "token 无效或已过期"`。`__账号状态不可用`：把 alice 的 `status` 直接改成 2，未过期的令牌 → 401。`__带登录态的响应不被缓存`：`Cache-Control` 含 `no-store`。
  - `test_当前用户接口__畸形令牌一律401`（参数化）：`Authorization: Basic abc`、`Bearer`（没有令牌）、`Bearer ` 加 5000 个字符、`alg` 为 `none` 的令牌、用 `app.state.auth_keys.refresh` 签的访问令牌、签名有效但 `sub` 不是 UUID 的令牌，状态码都是 401，没有 500。
  - `test_密码存储__响应里没有密码与哈希_登录与当前用户`：登录与 `/users/me` 的响应文本里不含 `abc12345` 与库里的 `password_hash`。
  `test_auth_logging.py`：建一个写入 `StringIO` 的 handler，用 `install_log_redaction([handler])` 装上过滤器（与生产接线一致），挂到根 logger，`app` 这一层设成 `DEBUG`：
  - `test_接口日志不含凭据__日志不含凭据`：验证码固定 `123456`、邮箱 `carol@example.com`、密码 `S3cret-pass1`，完成发码、注册、登录、续期；输出里不含密码、验证码、两个令牌、邮箱。
  - `test_接口日志不含凭据__失败请求的日志也不含凭据`：邮箱 `alice@example.com` 与错误密码 `Wr0ng-pass1` 登录得 401；验证码 `000000` 注册得 400；过期的访问令牌请求 `/users/me` 得 401；输出里不含密码、验证码、该令牌、邮箱，也不含这三个请求体序列化后的原文。
  - `test_接口日志不含凭据__开发邮件通道不算接口日志`：把 `get_email_sender` 覆盖成 `ConsoleEmailSender(stream=buffer)`（`buffer` 是 `StringIO`），完成发码与注册；经 `install_log_redaction` 装好的 handler 捕获的日志里仍不含验证码、密码、令牌与邮箱，而 `buffer.getvalue()` 里有 `[dev-mail] begin`、收件邮箱与 6 位验证码。这条证明控制台通道是「发送渠道」，不是接口日志。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `cd apps/api && uv run pytest tests/unit/test_tokens.py tests/integration/test_tokens_and_me.py tests/integration/test_auth_logging.py -v`
  Expected: `test_tokens.py` 因 `TokenService` 没有 `decode` 而失败（`AttributeError`）；集成测试里续期、退出、`/users/me` 请求得 404。
- [ ] **Step 3: 实现（GREEN）**
  - `decode`：`jwt.decode(token, key, algorithms=["HS256"], options={"verify_exp": False, "verify_iat": False, "require": ["sub", "iat", "exp"]})`，`key` 按 `kind` 取访问或刷新密钥；之后用 `clock.now()` 手工判断 `exp`（`exp <= 当前整数秒` 即过期）；`sub` 不是合法 UUID 字符串、任何 `jwt.PyJWTError` 都转成 `InvalidTokenError`。
  - `refresh`：`decode(…, "refresh")`，按 `sub` 取用户，用户不存在或 `status != 1` 都抛 `UnauthorizedError("refresh token 已过期，请重新登录")`，所有失败的消息相同；成功返回新的 `TokenPair`。
  - `current_user`：没有 `Authorization` 头抛 `UnauthorizedError("缺少 Authorization header")`；头存在但不是 `Bearer <令牌>` 的形式、令牌无效或过期、用户不存在、`status != 1`，都抛 `UnauthorizedError("token 无效或已过期")`。
  - `/users/me` 只返回当前令牌对应用户自己的资料。运行 `make api-client` 并提交生成物。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2。
  Expected: 上面所有测试 PASSED（含参数化的 6 个畸形令牌用例）。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `cd apps/api && uv run ruff format . && uv run ruff check --fix .`，然后 `make check`
  Expected: 退出码 0，`api-contract` 显示 `Contract check PASSED`。
- [ ] **Step 6: 提交**
  `git add apps/api apps/web/src/lib/api-client && git commit -m "feat(account): 续期、退出与当前用户接口"`

### Task 8: 协议文档表、种子与读取、同意接口
- OpenSpec tasks: 4.1
- Proves: account / 协议文档接口 / 全部 4 个场景；account / 协议同意接口 / 全部 3 个场景；account / 接口来源限流 / 其他接口不计入限额
- Files:
  - Create: `apps/api/app/core/legal/__init__.py`（空）、`constants.py`、`models.py`、`repositories.py`、`service.py`、`routers.py`、`seeds/terms.html`、`seeds/privacy.html`（从 mysecretary 的 `backend/src/legal/seeds/terms.html` 与 `privacy.html` 原样拷贝，不改一个字；`apps/api/Dockerfile` 的 `COPY app/ ./app/` 会把它们带进镜像）；`alembic/versions/` 下新迁移（表 `legal_documents`，编号 0004）
  - Modify: `apps/api/app/core/auth/repositories.py`（`UserRepository.record_terms_consent`）、`app/main.py`（lifespan 里启动后台发布任务，退出时取消）、`app/router.py`（`api_v1.include_router(legal_router)`）、`app/models.py`（加 `import app.core.legal.models  # noqa: F401`）
  - Modify (tests): `tests/integration/conftest.py`（`make_app` 在进入 lifespan 之后 `await app.state.legal_seed_task`，使每个测试开始时协议文档已发布）；Create: `tests/integration/test_legal.py`、`tests/unit/test_legal_seed_safe.py`
  - 生成物：`apps/api/openapi.json`、`apps/web/src/lib/api-client/`
- Interfaces:
  - Consumes: Task 7 的 `current_user`；Task 4 的 `User`；Task 1 的 `NotFoundError`、`BadRequestError`、`Clock`。
  - Produces:
    - `LEGAL_CURRENT_VERSION = "2026-12-03"`；`SEEDS_DIR: Path`。
    - `LegalDocument(Base, TimestampMixin)`：`id: UUID`、`type`（`terms` 或 `privacy`）、`version`、`html_content`、`is_active: bool`；部分唯一索引：每个 `type` 至多一行 `is_active`。
    - `publish_seed_documents(session_factory: async_sessionmaker[AsyncSession], *, version: str = LEGAL_CURRENT_VERSION, seeds_dir: Path = SEEDS_DIR) -> None`：对每个类型，生效版本等于 `version` 就跳过；否则在一个事务里把旧的生效行置为不生效，再插入新行；并发时撞到唯一索引的一方忽略冲突。`publish_seed_documents_safely(session_factory) -> None`：调用上面那个，捕获 `Exception` 只记录异常类型名（不记连接串），不抛出。
    - lifespan：`app.state.legal_seed_task = asyncio.create_task(publish_seed_documents_safely(factory))`，**不 `await`**，退出时先 `cancel()`（并吞掉 `CancelledError`）再释放连接池。原因：既有的 `test_readyz` 两个用例要求数据库不可达或挂起时应用仍能启动，且挂起的那个要求整个 lifespan 加 `/readyz` 在 3 秒内完成，所以启动时不能等数据库。
    - `LegalService`：`async get_document(self, doc_type: str) -> LegalDocumentView`（`version`、`html`；没有生效文档抛 `NotFoundError(f"No active {doc_type} document found")`）、`async get_versions(self) -> LegalVersions`（`terms_version: str | None`、`privacy_version: str | None`）、`async agree(self, user_id: UUID, version: str) -> None`（不等于当前生效的用户协议版本抛 `BadRequestError("Invalid or outdated version")`，否则记录版本与 `clock.now()`）。
    - 路由（函数名即 operationId）：`GET /api/v1/legal/terms` 函数 `get_legal_terms`、`/privacy` 函数 `get_legal_privacy` → 200 `{version, html}`；`GET /api/v1/legal/version` 函数 `get_legal_version` → 200 `{termsVersion, privacyVersion}`；三者响应头 `Cache-Control: public, max-age=300` 与 `ETag`（`"` 包起来的 `sha256(f"{version}\n{html}")` 十六进制），`If-None-Match` 与 `ETag` 相同或为 `*` 时返回 304、同样的头、空正文；`POST /api/v1/legal/agree` 函数 `agree_legal_terms`，请求体 `{"version": str}`，要令牌，→ 200 `{"success": true}`。

- [ ] **Step 1: 写失败测试（RED）**
  `test_legal.py`（真实 PostgreSQL；`make_app` 之后协议文档已由后台任务发布）：
  - `test_协议文档接口__获取当前协议`：不带令牌，`GET /api/v1/legal/terms` → 200，`version == "2026-12-03"` 且 `html` 非空；`GET /api/v1/legal/version` 的正文恰好是 `{"termsVersion": "2026-12-03", "privacyVersion": "2026-12-03"}`。
  - `test_协议文档接口__公开文档可被共享缓存`：第一个响应头含 `Cache-Control: public` 与 `ETag`；带 `If-None-Match` 再请求 → 304，正文为空。
  - `test_协议文档接口__没有生效文档`：先 `DELETE FROM legal_documents`，再 `GET /api/v1/legal/terms` → 404。
  - `test_协议文档接口__版本升级后只有新版本生效`：再调用 `publish_seed_documents(app.state.session_factory, version="2026-12-10")`；`/legal/version` 两个字段都是 `"2026-12-10"`；库里 `2026-12-03` 的行 `is_active` 为假，每个类型恰好一行生效。
  - `test_协议同意接口__同意当前版本`：alice 登录后提交 `{"version": "2026-12-03"}` → 200，正文 `{"success": true}`；`users.terms_version == "2026-12-03"`，`terms_agreed_at` 与 `clock.now()` 相差不超过 5 秒。`__版本不是当前版本`：`"2026-12-02"` → 400，`message == "Invalid or outdated version"`，`terms_version` 仍为空。`__未登录`：不带 `Authorization` → 401，库里没有记录任何同意。
  - `test_接口来源限流__其他接口不计入限额`：来源固定 `203.0.113.7`，用未注册邮箱登录 10 次；随后 `POST /auth/refresh`（任意令牌）、`POST /auth/logout`、`GET /users/me`（alice 的令牌）、`GET /legal/terms` 都没有得到 429。
  - `test_协议文档表__并发发布只留一行生效`：先清空表，再 `asyncio.gather` 并发调用两次 `publish_seed_documents`，每个类型恰好一行 `is_active`。
  `test_legal_seed_safe.py`（单元，不连数据库）：`test_协议文档表__发布失败只记日志不抛出`：用 `create_session_factory(Settings(app_env="local", database_url="postgresql+psycopg://user:pass@127.0.0.1:1/db"))`，`await publish_seed_documents_safely(factory)` 正常返回；`caplog` 里有一条警告，含异常类型名，不含 `pass` 或连接串。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `cd apps/api && uv run pytest tests/integration/test_legal.py tests/unit/test_legal_seed_safe.py -v`
  Expected: `ModuleNotFoundError: No module named 'app.core.legal'`。
- [ ] **Step 3: 实现（GREEN）**
  - 先拷贝两份 HTML 并核对：`shasum -a 256 /Users/cxu160/curryxuxiaogang/mysecretary/backend/src/legal/seeds/terms.html apps/api/app/core/legal/seeds/terms.html`，两行的哈希必须相同，`privacy.html` 同理；把结果写进 verification.md（一次性核对，CI 里没有 mysecretary）。
  - `get_versions` 对没有生效文档的类型返回 `None`（同 mysecretary）；`agree` 只比较用户协议（`terms`）的版本。
  - 迁移用 `cd apps/api && uv run alembic revision --autogenerate --rev-id 0004 -m "legal documents"` 生成，核对只新增 `legal_documents`。
  - 运行 `make api-client` 并提交生成物。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: 同 Step 2；再 `cd apps/api && uv run pytest tests/integration/test_readyz.py tests/integration/test_migrations.py -v`
  Expected: 上面所有测试 PASSED；既有的 `test_readyz` 两个不可达数据库的用例仍 PASSED（它们是「启动不等数据库」的回归保护）；迁移与模型一致。
- [ ] **Step 5（Verify）: 全量绿灯**
  Run: `cd apps/api && uv run ruff format . && uv run ruff check --fix .`，然后 `make check`
  Expected: 退出码 0，`api-contract` 显示 `Contract check PASSED`；拷贝核对的两行哈希相同。
- [ ] **Step 6: 提交**
  `git add apps/api apps/web/src/lib/api-client && git commit -m "feat(account): 协议文档表、种子与读取、同意接口"`

### Task 9: OpenAPI 声明与接口客户端核对
- OpenSpec tasks: 4.2
- Proves: account / 接口错误格式（OpenAPI 对成功与错误响应的声明；design.md D8(h) 的生成物与契约一致性检查）
- Files:
  - Modify: `apps/api/app/core/problem.py`（加 `problem_responses`）、`app/core/auth/routers.py`、`app/core/legal/routers.py`（每个路由加 `response_model`、`responses`、`tags`）
  - Create: `apps/api/tests/unit/test_auth_openapi.py`
  - 生成物：`apps/api/openapi.json`、`apps/web/src/lib/api-client/`（`make api-client` 重新生成并提交）
- Interfaces:
  - Consumes: 全部路由与 `ProblemDetails`；骨架的 `operation_id`（`app/core/openapi.py`，operationId 就是路由函数名）。
  - Produces:
    - `problem_responses(*statuses: int) -> dict[int | str, dict[str, Any]]`：每个状态码的值指向 `ProblemDetails`，`Content-Type` 为 `application/problem+json`。
    - 10 个操作的 operationId 与生成的 SDK 函数名（camelCase）：`send_code`/`sendCode`、`register`/`register`、`login`/`login`、`refresh`/`refresh`、`logout`/`logout`、`get_me`/`getMe`、`get_legal_terms`/`getLegalTerms`、`get_legal_privacy`/`getLegalPrivacy`、`get_legal_version`/`getLegalVersion`、`agree_legal_terms`/`agreeLegalTerms`。

- [ ] **Step 1: 写失败测试（RED）**
  `test_auth_openapi.py`（仿骨架的 `test_openapi.py`，用 `create_app(Settings(database_url="postgresql+psycopg://openapi:openapi@localhost:5432/openapi"))` 加 `app.openapi()`，不连数据库）：
  - `test_接口错误格式__OpenAPI声明成功与错误响应`：对上面 10 个操作，断言路径在 `/api/v1` 下、成功状态码有响应模型（`send_code` 200、`register` 201、`login` 200、`refresh` 201、`logout` 200、`get_me` 200、三个协议 GET 200、`agree_legal_terms` 200），并声明错误响应且内容类型是 `application/problem+json`、引用 `ProblemDetails`：`send_code` 400、409、429、503；`register` 400、409、429；`login` 400、401、429；`refresh` 401；`get_me` 401；协议 `terms` 与 `privacy` 404；`agree_legal_terms` 400、401；每个操作都声明 500。
  - `test_openapi__全部业务路径带_api_v1_前缀`：除 `/healthz`、`/readyz` 外，没有不以 `/api/v1/` 开头的路径。
- [ ] **Step 2: 运行，确认按预期失败**
  Run: `cd apps/api && uv run pytest tests/unit/test_auth_openapi.py -v`
  Expected: 断言失败：缺少错误响应声明与 `ProblemDetails` 引用，不是导入错误。
- [ ] **Step 3: 实现（GREEN）**
  - 每个操作按 Step 1 的表加 `responses=problem_responses(...)`；成功响应的 `response_model` 用前面各 Task 定义的响应模型（协议文档用 `LegalDocumentView`，版本用 `LegalVersions`，退出用 `LogoutResponse`）。
  - 运行 `make api-client`，提交 `apps/api/openapi.json` 与 `apps/web/src/lib/api-client/` 的变化。
- [ ] **Step 4（Verify）: 运行，确认通过**
  Run: `cd apps/api && uv run pytest tests/unit/test_auth_openapi.py tests/unit/test_openapi.py -v`；再 `make api-client && git status --porcelain -- apps/api/openapi.json apps/web/src/lib/api-client`
  Expected: 测试 PASSED（骨架的 `test_openapi.py`「operationId 等于路由函数名且全局唯一」仍 PASSED，说明 10 个函数名没有重名）；`git status --porcelain` 没有输出（重新生成后工作区无改动）。
- [ ] **Step 5（Verify）: 全量绿灯，并核对生成物**
  Run: `make check`；`grep -cE '^export const (sendCode|register|login|refresh|logout|getMe|getLegalTerms|getLegalPrivacy|getLegalVersion|agreeLegalTerms) ' apps/web/src/lib/api-client/sdk.gen.ts`；`grep -cE '^export type [A-Za-z]+Errors ' apps/web/src/lib/api-client/types.gen.ts`；`grep -c '^export type ProblemDetails ' apps/web/src/lib/api-client/types.gen.ts`
  Expected: `make check` 退出码 0（含接口契约一致性检查）；三条 `grep -c` 依次输出 `10`、`10`、`1`，说明生成的客户端含 10 个操作的函数与各自的错误类型，以及 `ProblemDetails`。
- [ ] **Step 6: 提交**
  `git add apps/api apps/web/src/lib/api-client && git commit -m "feat(account): 声明 OpenAPI 的成功与错误响应"`

## Review Focus

下面五条是规格隐含、但 Scenario 没有逐字覆盖、又最可能伤到使用者的输入或情形，最可能的排在前面；每条在拥有对应代码的 Task 里都有测试钉住：

1. **连点两次「获取验证码」**：期望只发一封邮件，另一个请求被冷却拒绝，不出现两封互相取代的验证码。钉在 Task 4 的 `test_验证码发送频率限制__并发请求只发一封`。
2. **邮箱的大小写、首尾空格与长度边界在各接口一致**：用小写发码、用大写加空格注册仍然能用同一个验证码；254 个字符通过，255 个字符得 400。钉在 Task 5 的 `test_注册接口__发码与注册的邮箱大小写不同` 与 Task 4 的 `test_发送验证码接口__邮箱长度边界`。
3. **密码的边界，以及登录不能套用注册的密码规则**：阿拉伯-印度数字不算数字，多字节字符按字符数计；登录时 100 个字符的错误密码得 401 而不是 400。钉在 Task 5 的 `test_密码规则__非ASCII数字不算数字` 与 Task 6 的 `test_登录接口__登录不套用注册的密码规则`。
4. **畸形的令牌与 `Authorization` 头**：非 `Bearer`、没有令牌、超长令牌、`alg` 为 `none`、另一把密钥签的、`sub` 不是 UUID，一律得 401，不会得到 500。钉在 Task 7 的 `test_当前用户接口__畸形令牌一律401` 与 `test_tokens.py`。
5. **`X-Forwarded-For` 缺失、项数不够、含空项或是 IPv6**：不抛异常，退回到连接地址，限流仍然生效。钉在 Task 2 的 `test_source_address.py` 与 `test_接口来源限流__没有转发头时按连接地址计数`。

另有两条由 owner 的决定与骨架的约束直接带来的守卫，不算在上面五条里，但同样有测试：生产模式拒绝控制台发信（Task 3 的 `test_mail_backend__*`）；数据库不可达时应用仍能启动、协议文档发布失败只记日志（Task 8 的 `test_协议文档表__发布失败只记日志不抛出` 与既有的 `test_readyz`）。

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

