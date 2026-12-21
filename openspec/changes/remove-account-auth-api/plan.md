# Implementation Plan: remove-account-auth-api

Spec: openspec/changes/remove-account-auth-api/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 删掉 `apps/api` 里博客自己的账号接口、账号表、账号配置与只为它们引入的依赖，让后端只剩骨架，并让契约、客户端、基线与文档同步。

**Architecture:** 先下线路由并锁死契约（Task 1–2），再删模块、加迁移、缩配置与依赖（Task 3–7），最后改基线、规格 Purpose 与文档（Task 8–9），全量验证收口（Task 10）。每个 Task 结束时后端 `pytest`、`ruff`、`mypy` 全绿；`make check` 在 Task 2、Task 10 各跑一次。

**Tech Stack:** FastAPI、SQLAlchemy 2（异步）+ Alembic、pytest + testcontainers（真实 PostgreSQL 18）、uv、`@hey-api/openapi-ts`、Vitest。

## Global Constraints

逐字摘录，出处在括号里。每个 Task 隐含包含本节。

- 「TDD：每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。纯配置、纯文档、纯样式微调可以例外，但必须在 plan 中写明原因和替代的验证方式。」（sdd-standard §4）
- 「绿灯：以 docs/baseline/arch.md 定义的全量测试命令为准，没定义时先补进基线。不能只跑新测试文件。失败要逐个点名，包括不是你造成的。」（sdd-standard §4）
- 「**绿灯 = `make check` 通过。**」（arch.md §2）
- 「测试**不得访问真实的 AWS 资源、外部服务与 AI**」「**不 mock 数据库**：涉及数据读写的测试必须连真实 PostgreSQL」（arch.md §2、§5）
- 「**可追溯**：每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称。」（arch.md §5）
- 「迁移用 Alembic，**已应用的迁移文件不得修改**。」「破坏性迁移要在 design.md 里获得批准，并注明回滚方式。」（arch.md §3 数据库约定）
- 「ruff 管 lint 与格式化；mypy 对 `apps/api` 用 strict。」「依赖要锁版本」（arch.md §4）
- 「**执行方式**：只用 superpowers:subagent-driven-development，禁止 Native / executing-plans。」「实现只在 .worktrees/<change-id> 中进行」「openspec/specs/ 只能经 /openspec-archive-change 更新，禁止手改」（CLAUDE.md 规则 3、4、5；Task 9 是 design.md D13 的唯一例外，owner 2026-12-21 已批准）
- 「不修改 OpenSpec 生成的技能（.agents/skills/openspec-*、.claude/skills/openspec-*），也不修改内置的 .claude/skills/superpowers/ 和 .sdd/vendor/。」（CLAUDE.md 规则 6）
- 「Conventional Commits：规划产物用 docs(spec)，归档用 chore(spec)，代码用 feat / fix / test / refactor。」（CLAUDE.md）

## Tasks

### Task 1: 下线账号路由与应用接线

- OpenSpec tasks: 1.1、1.2
- Proves: account / 博客后端不提供账号接口 / 已删除的账号接口都返回 404、接口契约里只剩探针、探针不受影响
- Files:
  - Create: `apps/api/tests/integration/test_account_removed.py`
  - Modify: `apps/api/tests/unit/test_openapi.py`、`apps/api/app/main.py`、`apps/api/app/router.py`、`apps/api/tests/integration/conftest.py`
  - Delete（9 个测试文件 + 1 个辅助）：`tests/integration/test_login.py`、`test_register.py`、`test_legal.py`、`test_tokens_and_me.py`、`test_auth_logging.py`、`test_source_rate_limit.py`、`test_email_wiring.py`、`test_send_code.py`、`tests/unit/test_auth_openapi.py`、`tests/integration/helpers.py`
- Interfaces:
  - Consumes: 既有 `client` 夹具（`tests/integration/conftest.py`，真实 PostgreSQL + 应用 lifespan）、`create_app(settings: Settings | None = None) -> FastAPI`、`app.core.problem.problem_responses(*statuses: int)`
  - Produces: `app.router.api_v1`（前缀 `/api/v1`、没有任何路由）；`create_app` 的 lifespan 只设置 `app.state.session_factory` 并在退出时释放；conftest 不再有 `clock`、`email_sender`、`make_app`、`app`、`api` 夹具
- [ ] **Step 1: 写失败测试。**
  - `test_account_removed.py::test_博客后端不提供账号接口__已删除的账号接口都返回404(client)`：逐个请求 `POST /api/v1/auth/email/send-code`、`POST /api/v1/auth/register`、`POST /api/v1/auth/login`、`POST /api/v1/auth/refresh`、`POST /api/v1/auth/logout`、`GET /api/v1/users/me`、`GET /api/v1/legal/terms`、`GET /api/v1/legal/privacy`、`GET /api/v1/legal/version`、`POST /api/v1/legal/agree`（POST 不带请求体、不带 Authorization 头），每个都断言 `status_code == 404` 且 `content-type` 以 `application/problem+json` 开头。
  - `test_openapi.py::test_博客后端不提供账号接口__接口契约里只剩探针`：`set(create_app(settings).openapi()["paths"]) == {"/healthz", "/readyz"}`。
  - `test_openapi.py::test_openapi__problem_responses声明problem加json且无422`：在探针应用上挂一条带请求体、`responses=problem_responses(401)` 的路由，断言 401 响应的 `content["application/problem+json"]["schema"]["$ref"]` 含 `ProblemDetails`、任何操作都没有 `"422"`、`components.schemas` 含 `ProblemDetails` 且不含 `HTTPValidationError`、`ValidationError`。
- [ ] **Step 2: 确认先红。** Run: `cd apps/api && uv run pytest tests/integration/test_account_removed.py tests/unit/test_openapi.py -v`。Expected: 前两个新用例 FAIL（路由仍在，状态码不是 404、paths 含 /api/v1），`problem_responses` 用例 PASS（它证明的是保留的通用部分）。
- [ ] **Step 3: GREEN。**
  - `router.py` 只留 `api_v1 = APIRouter(prefix="/api/v1")`，删三个 `include_router`。
  - `main.py` 的 `lifespan` 只做 `factory = create_session_factory(_settings)`、`app.state.session_factory = factory`、`yield` 后 `await dispose_session_factory(factory)`；删 `resolve_auth_keys`、`build_email_sender`、`publish_seed_documents_safely` 与相关导入（`asyncio`、`Task`、`suppress`、`Any`）。
  - `conftest.py` 删 `clock`、`email_sender`、`make_app`、`app`、`api` 夹具与 `FakeClock`、`FakeEmailSender`、`Api` 的导入；其余夹具不动。
  - 删上面列出的 10 个文件。
- [ ] **Step 4: 验证。** Run: `cd apps/api && uv run pytest`；`uv run ruff check .`；`uv run ruff format --check .`；`uv run mypy .`。Expected: 全部通过；`grep -rnE "make_app|\bApi\b" apps/api/tests` 无输出。此时 `make api-contract` 会失败（契约已变、客户端未重生），由 Task 2 收口。
- [ ] **Step 5: 提交。** `git commit -m "refactor(api): take the account routes offline and pin the 404 contract"`

### Task 2: 重新生成接口契约与前端客户端

- OpenSpec tasks: 1.3
- Proves: account / 博客后端不提供账号接口 / 接口契约里只剩探针（提交的产物与代码一致）
- Files: Modify（均为生成产物）`apps/api/openapi.json`、`apps/web/src/lib/api-client/sdk.gen.ts`、`apps/web/src/lib/api-client/types.gen.ts`
- Interfaces:
  - Consumes: Task 1 之后的 `create_app`
  - Produces: 客户端只导出 `healthz`、`readyz`（及 `types.gen.ts` 里的 `ProblemDetails` 等类型）
- [ ] **Step 1: 确认先红。** Run: `make api-contract`。Expected: FAIL，输出列出 `CHANGED: .../openapi.json`、`CHANGED: .../sdk.gen.ts`、`CHANGED: .../types.gen.ts`（这就是 RED：契约检查证明产物已陈旧）。
- [ ] **Step 2: GREEN。** Run: `make api-client`，不手改生成文件。
- [ ] **Step 3: 验证。** Run: `make api-contract`，Expected: `Contract check PASSED`；`pnpm --dir apps/web exec tsc --noEmit` 通过；`pnpm --dir apps/web exec vitest run` 全绿（含 `src/lib/api-client.test.ts` 与 `boundaries.test.ts`）；`grep -cE "sendCode|login|register|getMe|agreeLegalTerms" apps/web/src/lib/api-client/sdk.gen.ts` 输出 `0`。
- [ ] **Step 4: 提交。** `git commit -m "refactor(api): regenerate the contract and client without account operations"`

### Task 3: 删除账号、协议、邮件、时钟模块及其测试

- OpenSpec tasks: 2.1
- Proves: account / 博客后端不提供账号接口（支撑：无遗留代码）
- Files:
  - Delete（代码）：`apps/api/app/core/auth/` 下除 `__init__.py`、`models.py` 之外的全部文件；`apps/api/app/core/legal/` 下除 `__init__.py`、`models.py` 之外的全部文件（含 `seeds/*.html`）；`apps/api/app/core/email/`；`apps/api/app/core/clock.py`
  - Delete（测试，10 个）：`tests/integration/test_ses_adapter.py`；`tests/unit/test_auth_keys.py`、`test_console_email_sender.py`、`test_emails.py`、`test_legal_seed_safe.py`、`test_password_rules.py`、`test_passwords.py`、`test_source_address.py`、`test_tokens.py`、`test_verification_rules.py`；以及 `tests/fakes.py`
- Interfaces: Consumes: Task 1 之后没有任何保留代码导入这些模块；Produces: 两个 `models.py` 仍在（只依赖 `app.core.db.base`），表结构仍与迁移 0004 一致，所以 `alembic check` 仍无差异。
- **TDD 例外**：纯删除，没有新行为，写不出「先红」的测试。替代验证：删除后后端 `pytest`、`ruff`、`mypy` 全绿且 `grep` 无遗留引用，证明没有保留代码依赖被删模块；被删行为本身的「不存在」由 Task 1 的 404 测试证明。
- [ ] **Step 1: 删除上面列出的文件与目录。**
- [ ] **Step 2: 验证。** Run: `cd apps/api && uv run pytest`、`uv run ruff check .`、`uv run mypy .`。Expected: 全部通过。Run: `grep -rnE "core\.(auth|legal|email)|core\.clock|tests\.fakes" apps/api/app apps/api/tests apps/api/scripts apps/api/alembic`。Expected: 只剩 `app/models.py` 里对两个 `models` 模块的导入。
- [ ] **Step 3: 提交。** `git commit -m "refactor(api): remove the account, legal, email and clock modules"`

### Task 4: 迁移 0005 删除 4 张账号表，并删除模型

- OpenSpec tasks: 2.2
- Proves: account / 博客数据库不保存账号数据 / 新库升级后没有账号表、旧库升级后账号表被删除
- Files:
  - Create: `apps/api/alembic/versions/20261221_0005_drop_account_tables.py`
  - Modify: `apps/api/tests/integration/test_migrations.py`、`apps/api/app/models.py`、`apps/api/tests/unit/test_layering.py`
  - Delete: `apps/api/app/core/auth/`、`apps/api/app/core/legal/`（整个目录，含 `__init__.py` 与 `models.py`）
- Interfaces:
  - Consumes: 迁移 `0004`（`revision = "0004"`）；既有 `postgres_url` 会话夹具（取管理库 URL 的方式照搬 `test_migrations__alembic_check无差异`：`rsplit("/", 1)` 后换库名）
  - Produces: `revision = "0005"`、`down_revision = "0004"`；`upgrade()` 依次 `op.drop_table` `legal_documents`、`users`、`auth_verification_codes`、`auth_rate_limits`；`downgrade()` 按 0002、0003、0004 的原样定义重建这 4 张表及索引（`ix_auth_verification_codes_email_purpose_created_at`、部分唯一索引 `ix_legal_documents_type_active`）；`app/models.py` 只剩 `from app.core.db.base import Base` 与 `__all__ = ["Base"]`
- [ ] **Step 1: 写失败测试**（`test_migrations.py`，同步函数，沿用文件里 `asyncio.run` 建库、`command.upgrade` 的写法；每个用例用自己的临时库并在 `finally` 里删掉）：
  - `test_博客数据库不保存账号数据__新库升级后没有账号表`：新库 `account_gone_new` 升到 `head`，`SELECT tablename FROM pg_tables WHERE schemaname='public'` 的结果等于 `['alembic_version']`。
  - `test_博客数据库不保存账号数据__旧库升级后账号表被删除`：新库 `account_gone_old` 先升到 `"0004"`，各插一行——`users`（`id=gen_random_uuid()`、`email='old@example.com'`、`password_hash='x'`、`nickname='old'`、`timezone='Asia/Shanghai'`、`status=1`、`failed_login_count=0`）、`auth_verification_codes`（`id=gen_random_uuid()`、`email='old@example.com'`、`purpose='register'`、`code_hash='x'`、`expires_at=now()`、`attempts=0`）、`auth_rate_limits`（`source_key='203.0.113.7'`、`window_start=now()`、`count=1`）、`legal_documents`（`id=gen_random_uuid()`、`type='terms'`、`version='2026-12-03'`、`html_content='<p>x</p>'`、`is_active=true`）——再升到 `head`：不抛异常，4 张表都不在 `pg_tables`，`alembic_version` 的唯一一行等于 `ScriptDirectory.from_config(cfg).get_current_head()`。
  - `test_迁移0005__回滚往返`：新库升到 `head`，`command.downgrade(cfg, "0004")` 后 4 张表都存在且各 `count(*) == 0`，再 `command.upgrade(cfg, "head")` 不抛异常，4 张表再次消失。
- [ ] **Step 2: 确认先红。** Run: `cd apps/api && uv run pytest tests/integration/test_migrations.py -v`。Expected: 三个新用例 FAIL（`head` 仍是 0004，账号表还在），原有两个用例 PASS。
- [ ] **Step 3: GREEN。** 新建迁移文件；删 `core/auth/`、`core/legal/` 两个目录；`app/models.py` 去掉两行 `import app.core.*.models`；`test_layering.py` 的 `_ALLOWLIST` 去掉 `"core/legal/models.py"` 与它上方的注释，只剩 `"core/db/health.py"`。
- [ ] **Step 4: 验证。** Run: `cd apps/api && uv run pytest`、`uv run ruff check .`、`uv run ruff format --check .`、`uv run mypy .`。Expected: 全部通过，其中 `test_migrations__alembic_check无差异` 仍然 PASS（模型与库都是空的）。
- [ ] **Step 5: 提交。** `git commit -m "feat(api): drop the account tables with migration 0005 and remove their models"`

### Task 5: 缩减配置

- OpenSpec tasks: 3.1
- Proves: account / 博客后端不提供账号接口（支撑：账号配置项已删，遗留环境变量无害）
- Files: Modify `apps/api/app/core/config.py`、`apps/api/tests/unit/test_config.py`；Delete `apps/api/tests/unit/test_mail_backend_guard.py`
- Interfaces: Produces: `Settings` 只有字段 `app_env: Literal["local", "production"]`（缺省 `"production"`）、`database_url: str`、`log_level`（取值与缺省不变）和属性 `is_production`；`get_settings()` 不变
- [ ] **Step 1: 写失败测试。** `test_config.py::test_settings__忽略已删除的账号环境变量(monkeypatch)`：`delenv("APP_ENV")`，再 `setenv` `MAIL_BACKEND=console`、`AUTH_HASH_SECRET=x`、`JWT_ACCESS_SECRET=x`、`JWT_REFRESH_SECRET=x`、`SES_REGION=eu-west-1`、`TRUSTED_PROXY_HOPS=3`；`s = Settings(_env_file=None, database_url="postgresql+psycopg://x:x@127.0.0.1:1/x")` 不抛异常，`s.app_env == "production"`，且 `not hasattr(s, "mail_backend")`、`not hasattr(s, "trusted_proxy_hops")`。
- [ ] **Step 2: 确认先红。** Run: `cd apps/api && uv run pytest tests/unit/test_config.py -v`。Expected: 新用例 FAIL（`MAIL_BACKEND=console` 加缺省 production 触发 `ValidationError`）。
- [ ] **Step 3: GREEN。** 删 `trusted_proxy_hops`、`auth_hash_secret`、`jwt_access_secret`、`jwt_refresh_secret`、`jwt_*_ttl_seconds`、`mail_backend`、`ses_region`、`ses_from_address` 与 `_guard_mail_backend`，清理不再用的导入（`Field`、`SecretStr`、`model_validator`）；删 `test_mail_backend_guard.py`。
- [ ] **Step 4: 验证。** Run: `cd apps/api && uv run pytest`、`uv run ruff check .`、`uv run mypy .`。Expected: 全部通过。
- [ ] **Step 5: 提交。** `git commit -m "refactor(api): trim settings to the fields the skeleton uses"`

### Task 6: 清理 compose 与 dev 脚本里的邮件变量

- OpenSpec tasks: 3.2
- Proves: account / 博客后端不提供账号接口（支撑：本地环境不再配置邮件）
- Files: Modify `docker-compose.yml`、`scripts/dev.sh`、`apps/api/tests/unit/test_compose_consistency.py`；Delete `apps/api/tests/unit/test_dev_script_env.py`
- Interfaces: Produces: `api` 服务的 `environment` 只剩 `DATABASE_URL`、`APP_ENV`；`dev.sh` 的导出行为 `export APP_ENV POSTGRES_PORT API_PORT WEB_PORT DATABASE_URL`
- [ ] **Step 1: 写失败测试。** `test_compose_consistency.py` 删除 `test_compose__api设置MAIL_BACKEND为console且migrate不设置`，新增 `test_compose与dev脚本__不含MAIL_BACKEND`：`docker-compose.yml` 与 `scripts/dev.sh` 的全文都不含 `MAIL_BACKEND`（路径解析沿用文件里的 `REPO_ROOT`）。
- [ ] **Step 2: 确认先红。** Run: `cd apps/api && uv run pytest tests/unit/test_compose_consistency.py -v`。Expected: 新用例 FAIL，其余三个保留用例 PASS。
- [ ] **Step 3: GREEN。** 删 compose `api` 服务的 `MAIL_BACKEND: console` 行；删 `dev.sh` 的 `: "${MAIL_BACKEND:=console}"` 行，并把导出行里的 `MAIL_BACKEND` 去掉；删 `test_dev_script_env.py`。
- [ ] **Step 4: 验证。** Run: `cd apps/api && uv run pytest`；`grep -rn MAIL_BACKEND docker-compose.yml scripts`。Expected: pytest 全绿，grep 无输出；`docker compose config -q` 退出码 0。
- [ ] **Step 5: 提交。** `git commit -m "chore(api): drop the mail backend variable from compose and the dev script"`

### Task 7: 删除 4 个依赖并更新锁文件

- OpenSpec tasks: 3.3
- Proves: account / 博客后端不提供账号接口（支撑：依赖面缩小）
- Files: Modify `apps/api/pyproject.toml`、`apps/api/uv.lock`
- Interfaces: Produces: `dependencies` 只剩 `fastapi`、`uvicorn[standard]`、`pydantic-settings`、`sqlalchemy[asyncio]`、`psycopg[binary]`、`alembic`、`python-json-logger`；`[[tool.mypy.overrides]]` 里的 `boto3` 条目一并删除
- **TDD 例外**：纯依赖配置，没有行为可写失败测试。替代验证：删除后用 `uv sync --frozen` 重建环境，后端 `pytest`、`ruff`、`mypy` 全绿，证明没有任何代码还在导入被删依赖；`git diff` 证明锁文件只减不增；容器构建证明 `uv sync --frozen --no-dev` 与锁文件一致。
- [ ] **Step 1: 改 `pyproject.toml`，然后在 `apps/api` 运行 `uv lock`（不加 `--upgrade`，需联网）。**
- [ ] **Step 2: 验证。** Run: `cd apps/api && uv sync --frozen`、`uv run pytest`、`uv run mypy .`；`git diff apps/api/uv.lock`。Expected: 测试与类型检查通过；diff 里以 `+` 开头的行（`+++` 除外）为 0，若有则逐行说明原因，不接受任何版本上调。Run: `docker build -t curryxu-api:local apps/api`。Expected: 构建成功。
- [ ] **Step 3: 提交。** `git commit -m "chore(api): remove boto3, email-validator, argon2-cffi and pyjwt"`

### Task 8: 修订架构基线 arch.md

- OpenSpec tasks: 4.1
- Proves: 无 Scenario；对应 design.md 的「基线修订清单」12 项
- Files: Modify `docs/baseline/arch.md`
- Interfaces: Produces: 文件头版本 `v1.1`；清单第 2–12 项的新措辞（以 design.md 清单表为唯一依据，逐字照改）
- **TDD 例外**：纯文档。替代验证：逐条对照清单；grep 断言；清单 12 项已获 owner 2026-12-21 批准，实际改动随 PR 评审（docs/sdd/workflow.md「修改基线」）。
- [ ] **Step 1: 按 design.md「基线修订清单」第 1–12 项逐条修改，不改清单之外的任何文字。**
- [ ] **Step 2: 验证。** Run: `grep -nE "argon2|MAIL_BACKEND" docs/baseline/arch.md`，Expected: 无输出。Run: `grep -n "v1.1" docs/baseline/arch.md`，Expected: 恰好 1 行（文件头）。Run: `grep -n "SES" docs/baseline/arch.md`，Expected: 只剩 AWS 表「邮件」行、Region 行、§8 告警行三处，均带清单规定的限定语。Run: `git diff --stat docs/baseline`，Expected: 只改 `arch.md`。
- [ ] **Step 3: 提交。** `git commit -m "docs(baseline): record that accounts and auth now come from the secretary service"`

### Task 9: 主规格 Purpose、注释与文档核对

- OpenSpec tasks: 4.2、4.3
- Proves: 无 Scenario；对应 design.md D13
- Files: Modify `openspec/specs/account/spec.md`（只改 `## Purpose` 一段）、`apps/api/app/core/db/session.py`（注释）
- Interfaces: Produces: Purpose 为「账号（注册、登录、会话、退出）由「我的秘书」的线上账号服务提供，博客自己不存账号与密码；站点只负责注册、登录、账号与协议页面，以及登录态的保持、续期与保护，使需要登录的页面与工具能够识别并保护用户身份。」
- **TDD 例外**：纯文档与注释。替代验证：`openspec validate` 严格校验、grep 断言。
- [ ] **Step 1: 把 `account/spec.md` 的 Purpose 整段换成上面的文字（逐字），不动 `## Requirements` 以下任何内容；把 `core/db/session.py` 里的注释 `hide_parameters keeps bound values (password hash, nickname) out of DBAPIError messages` 改为 `hide_parameters keeps bound values out of DBAPIError messages`。**
- [ ] **Step 2: 核对文档。** Run: `grep -rnE "argon2|/auth/|MAIL_BACKEND|password hash" apps/api docs README.md docker-compose.yml scripts --exclude-dir=.venv --exclude-dir=.mypy_cache --exclude-dir=.ruff_cache --exclude-dir=.pytest_cache --exclude-dir=__pycache__`。Expected: 只剩四处——`apps/api/app/core/log_redaction.py` 与 `tests/unit/test_log_redaction.py` 里保留的 argon2 哈希脱敏（通用日志脱敏，D2 决定保留）、`tests/unit/test_config.py` 与 `tests/unit/test_compose_consistency.py` 里 Task 5、Task 6 新增的「遗留变量不再生效」断言；`docs/`、根目录 `README.md`、`docker-compose.yml`、`scripts/` 没有命中。
- [ ] **Step 3: 验证。** Run: `openspec validate account --type spec --strict`，Expected: `Specification 'account' is valid`；`.sdd/scripts/check.sh`，Expected: 末行 `✓ 规格校验全部通过`。
- [ ] **Step 4: 提交。** `git commit -m "docs(spec): rewrite the account purpose for the shared secretary account"`

### Task 10: 全量验证

- OpenSpec tasks: 5.1
- Proves: account / 博客数据库不保存账号数据（及全部 Scenario 的整体回归）
- Files: 无代码改动；证据写入 `openspec/changes/remove-account-auth-api/verification.md`（由 apply 完成时的 lifecycle 动作创建，命令与输出摘要由 `superpowers:verification-before-completion` 填写）
- Interfaces: Consumes: Task 1–9 的全部产物
- [ ] **Step 1: 运行并记录。** Run: `make check`，Expected: 退出码 0，依次通过 `api-contract`、`lint`、`typecheck`、`test`（后端 pytest 含真实 PostgreSQL 集成测试 + 前端 Vitest）、`build`（`pnpm build` 与 `docker build`）。Run: `make e2e`，Expected: 退出码 0，其中 `compose栈__readyz返回200` 与 `compose栈__能读到API容器的输出` 通过。
- [ ] **Step 2: 补充核对。** Run: `git diff --stat main...HEAD -- apps/web/src`，Expected: 只有 `apps/web/src/lib/api-client/` 下的生成文件，没有任何手写源码（D14）。Run: `git status`，Expected: 除尚未提交的 `verification.md` 外工作区干净。
- [ ] **Step 3: 失败时逐个点名**（包括不是本 change 造成的），不得以「与本 change 无关」为由跳过。

## Review Focus

按最可能出事的顺序，每条已在对应 Task 的测试里钉住：

1. 本地库停在 0004、账号表里有数据：升到 0005 不报错，`alembic_version` 正确（Task 4 旧库用例）。
2. 本地 shell 或旧 compose override 里遗留 `MAIL_BACKEND=console`、`AUTH_HASH_SECRET` 等变量：后端仍能启动，不因生产守卫失败（Task 5）。
3. 访问已删除的接口且不带请求体、不带 `Authorization` 头：一律 404 `problem+json`，不是 405、401、400 或 500（Task 1）。
4. 回滚往返：降到 0004 重建的是空表，再次升级不报「表已存在」（Task 4 往返用例）。
5. 删依赖时 `uv lock` 顺带升级了别的包，或 Docker 构建与锁文件不一致（Task 7 的 diff 检查与 `docker build`）。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 先写失败测试，再摘掉账号路由与 lifespan 接线 | Task 1 |
| 1.2 删除依赖账号接口与旧夹具的测试，迁移通用 OpenAPI 检查 | Task 1 |
| 1.3 重新生成接口契约与前端客户端 | Task 2 |
| 2.1 删除 auth、legal、email、clock 的代码与测试，保留两个 models.py | Task 3 |
| 2.2 迁移 0005、删除模型、去掉 layering 放行项 | Task 4 |
| 3.1 缩减 Settings，删除 mail_backend 守卫 | Task 5 |
| 3.2 删除 compose 与 dev.sh 里的 MAIL_BACKEND 及对应测试 | Task 6 |
| 3.3 删除 4 个依赖并更新 uv.lock | Task 7 |
| 4.1 修改 arch.md | Task 8 |
| 4.2 编辑 account 主规格的 Purpose | Task 9 |
| 4.3 核对其余文档与注释 | Task 9 |
| 5.1 运行全量检查与端到端 | Task 10 |
