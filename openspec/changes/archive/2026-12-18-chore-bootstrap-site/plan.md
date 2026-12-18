# Implementation Plan: chore-bootstrap-site

Spec: openspec/changes/chore-bootstrap-site/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

> **For agentic workers:** REQUIRED SUB-SKILL: 用 superpowers:subagent-driven-development 逐个 Task 执行本计划，步骤用复选框（`- [ ]`）跟踪。

**Goal:** 交付站点与后端的工程骨架，使 `make check`、`make dev`、`make e2e`、`make migrate`、`make api-client` 在干净检出上从零跑通，并把两个下游 change 的 22 个占位符的真实值交出去。

**Architecture:** `apps/api` 是独立的 uv 工程（FastAPI 工厂函数、异步 SQLAlchemy、Alembic、真实 PostgreSQL 的集成测试），`apps/web` 是独立的 pnpm 工程（Next.js 16 App Router、令牌 CSS、Vitest、Playwright）；两者经 `apps/api/openapi.json` 与生成的客户端衔接，一致性由脚本守住；根目录 `Makefile` 是唯一入口，复杂逻辑放 `scripts/*.sh`；compose 只起 PostgreSQL，另有 profile `full` 的迁移与 API。

**Tech Stack:** Python 3.14、FastAPI + Pydantic v2、SQLAlchemy 2（异步）+ psycopg 3 + Alembic、PostgreSQL 18、pytest + testcontainers + httpx；Node 26、pnpm 12、Next.js 16、React 19、TypeScript 6.0 strict、ESLint 9、Vitest 5、Playwright + axe、`@hey-api/openapi-ts`；Docker、GNU Make 3.81 语法。

## 占位符

无。本 change 是启动类 change，路径与命令都由它自己确定，plan 里没有大写尖括号占位符。下游两个 change 的 22 个占位符如何交接，见 Task 10 与 design.md 的「占位符交接表」。

## 开工前提

apply 前必须满足，任一项不满足就停止并报告，不要自行安装（design.md Risks 第一条，owner 待办）：`docker info` 成功；`node -v` 为 v26.x；`pnpm -v` 为 12.x；`uv --version` 成功；`make --version` 为 GNU Make 3.81 或更新。

## Global Constraints

以下逐字摘自 sdd-standard、适用基线与本 change 的 design.md，每个 Task 的要求都隐含这一节。

- docs/sdd/sdd-standard.md §2：文件统一用 UTF-8 + LF。
- docs/sdd/sdd-standard.md §4：**TDD**：每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。纯配置、纯文档、纯样式微调可以例外，但必须在 plan 中写明原因和替代的验证方式。
- docs/sdd/sdd-standard.md §4：**绿灯**：以 docs/baseline/arch.md 定义的全量测试命令为准，没定义时先补进基线。不能只跑新测试文件。失败要逐个点名，包括不是你造成的。
- docs/sdd/sdd-standard.md §4：**证据**：命令 + 输出摘要 + commit SHA，写入 verification.md。子 Agent 的「已完成」自述、对话里的总结都不算证据。
- docs/baseline/arch.md §1：精确版本以各自的锁文件为准（`pnpm-lock.yaml`、`uv.lock`），升级走 PR。主版本：React 19；Next.js（App Router，TypeScript strict）16；Node.js LTS 26；pnpm 最新稳定主版本；Python 3.14；FastAPI + Pydantic v2 + Uvicorn 当前稳定；SQLAlchemy 2.x（异步）+ psycopg 3 + Alembic，异步与同步不混用；uv 最新稳定；PostgreSQL 18。
- docs/baseline/arch.md §2：仓库根目录的 `Makefile` 是唯一入口，内部分别调用前后端的工具。**绿灯 = `make check` 通过。**
- docs/baseline/arch.md §2：**接口契约一致性检查**：`make check` 里会重新生成接口客户端，生成后工作区有改动就失败。
- docs/baseline/arch.md §2：测试**不得访问真实的 AWS 资源、外部服务与 AI**：……邮件用假实现，数据库用容器里的真实 PostgreSQL。
- docs/baseline/arch.md §3：`apps/web/` 前端：Next.js 应用；`apps/api/` 后端：FastAPI 应用；`docker-compose.yml` 本地依赖；`Makefile` 统一入口。
- docs/baseline/arch.md §3：所有后端调用经 `lib/` 里**生成的**接口客户端，不在组件里散落 `fetch`。
- docs/baseline/arch.md §3：错误响应统一用 RFC 9457 `application/problem+json`。**带登录态的响应必须标记为不可被共享缓存**。
- docs/baseline/arch.md §3：表与列用 `snake_case`，时间一律 `timestamptz`（UTC），每张表有 `created_at` 与 `updated_at`。迁移用 Alembic，**已应用的迁移文件不得修改**。
- docs/baseline/arch.md §4：ruff 管 lint 与格式化；mypy 对 `apps/api` 用 strict。配置只来自环境变量，用 `pydantic-settings` 加载并校验；密钥不进代码与镜像。所有外部调用（HTTP、AI、邮件）**必须设置超时**。
- docs/baseline/arch.md §4：日志用结构化 JSON，并经统一的脱敏过滤；**不记录密码、令牌、手机号、证件号与完整请求体**（BR-9）。禁止：`print` 调试、字符串拼接 SQL、在异步路径里做阻塞调用、在 `routers` 里直接访问数据库。
- docs/baseline/arch.md §4：`strict` 打开；禁止 `any`（确需时用 `unknown` 加收窄，或写明理由）。ESLint 带 `jsx-a11y`、`react-hooks`，Prettier 管格式。禁止：组件内散落 `fetch`、在渲染路径里改全局状态、未经消毒的 `dangerouslySetInnerHTML`。
- docs/baseline/arch.md §4：依赖要锁版本；Docker 基础镜像不用 `latest`。注释只写「为什么」，不解释「是什么」。
- docs/baseline/arch.md §5：后端单元 `apps/api/tests/unit/`（不连数据库）；后端集成 `apps/api/tests/integration/`（pytest + testcontainers + httpx，连**真实 PostgreSQL**）；前端测试与源码同目录 `*.test.ts(x)`；端到端与可访问性 `apps/web/e2e/`（Playwright、axe）；产物检查 `scripts/`；安全：pip-audit、`pnpm audit`、gitleaks，每个 PR。
- docs/baseline/arch.md §5：**不 mock 数据库**：涉及数据读写的测试必须连真实 PostgreSQL，避免 mock 与生产行为分叉。测试数据由测试自己创建并清理，不依赖共享的固定数据。
- docs/baseline/arch.md §7：新增依赖要说明用途、许可证与体积；每个 PR 跑依赖漏洞与密钥泄漏扫描。**CORS**：只允许本站域名。
- docs/baseline/arch.md §8：PR 必须通过 `make check`；数据库迁移作为独立步骤先于应用部署；API 提供 `/healthz`（存活）与 `/readyz`（含数据库连通）。
- docs/baseline/arch.md §9：tsconfig、测试 runner、lint、构建、格式化都**必须排除**：`.worktrees/`、`.superpowers/`、`.sdd/`、`.claude/`。建议同时排除 `.agents/` 与 `node_modules/`、`.venv/`、`.next/`、`dist/`、`build/`、`coverage/`、`infra/**/.terraform/`。
- docs/baseline/design.md §2.1：`apps/web/src/styles/tokens.css` 是唯一真源，由本 change 创建；复制自上游，文件头必须保留来源与 Apache-2.0 的归属说明；组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。
- docs/baseline/design.md §3：字号一律用 `rem`，尊重用户的浏览器字号设置。不加载任何 CJK 网络字体。
- docs/baseline/design.md §7、§8：有「跳到正文」链接；`<html lang="zh-CN">`；每页一个 `h1`；可点击元素至少 24 × 24 CSS px；最小支持宽度 320px，不出现横向滚动条；关键页面 axe 无 serious / critical 问题。
- docs/baseline/design.md §9：简体中文，平实、简洁；不用感叹号和表情符号。
- design.md（本 change）D6（人确认，owner，2026-12-15）：`APP_ENV` 取 `local` 或 `production`，缺省 `production`，其他值启动失败；开发邮件输出不走 `logging`，只在 `APP_ENV=local` 时允许；本 change 不建邮件模块。
- CLAUDE.md 提交约定：Conventional Commits：规划产物用 docs(spec)，归档用 chore(spec)，代码用 feat / fix / test / refactor。一个 change 对应一个分支、一个 PR。

## 本计划的约定

- **没有 Scenario**（design.md D1）。后端测试名用 `test_<对象>__<情形>`，中文原样，空格换成下划线；前端 `it("<对象>：<情形>")`；Playwright 用例名 `<页面>__<情形>`。
- **TDD 的例外**（sdd-standard §4）：Task 6（Dockerfile 与 compose）、Task 7（Makefile 与 `dev.sh`）、Task 9（CI）、Task 10（文档）以配置与文档为主，原因是它们的正确性只能靠实跑命令证明；替代验证是「命令实跑，命令与输出摘要写入 verification.md」。其余 Task 都有先写的失败测试。Task 3 的工具配置用 Vitest 里的 ESLint 检查测试证明。
- **证据文件**：`openspec/changes/chore-bootstrap-site/verification.md`，按 sdd-standard §3.6 的结构，每个 Task 的 Verify 结果追加到「## Implementation Evidence」。
- **依赖**：每引入一个依赖，在 verification.md 记下用途、许可证与安装体积（arch.md §7）；许可证与体积到 PyPI、npm 页面核对，不凭记忆写；design.md 里标「apply 时核对」的（`typescript`、`pip-audit`、`eslint-config-next`、容器镜像）此时补上。后端用 `cd apps/api && uv add 包名`（开发依赖加 `--dev`），站点用 `pnpm --dir apps/web add 包名`（开发依赖加 `-D`），都写锁文件。
- **版本**：取用主版本见 design.md D3；`@hey-api/openapi-ts`、`pnpm`、`uv` 镜像用精确版本；PostgreSQL 取 apply 时 Docker Hub 上存在的最新 `18.x` 具体 tag。
- **并行**：Task 按序号顺序执行，每个 Task 提交一次；后面的 Task 依赖前面的产物。
- **plan 阶段新增的实现细节决定**见 design.md D19，原为 Agent 自定，已人确认（owner，2026-12-15，G1）；其中 `APP_ENV` 缺省 `production`、`MAIL_BACKEND` 缺省 `ses`、e2e 从容器日志取验证码、本地打印验证码是发送通道而非接口日志（design.md D6 (a) 至 (e)），同样已人确认（owner，2026-12-15）。

## 文件结构

新增（路径相对仓库根）：

| 文件 | 职责 |
|---|---|
| `apps/api/pyproject.toml`、`.python-version`、`uv.lock` | uv 应用工程（`[tool.uv] package = false`），ruff、mypy、pytest 配置与排除目录 |
| `apps/api/app/main.py` | `create_app`；`lifespan` 创建与释放会话工厂 |
| `apps/api/app/probes.py` | `/healthz`、`/readyz` |
| `apps/api/app/router.py` | `api_v1`（前缀 `/api/v1`），下游在此挂路由 |
| `apps/api/app/models.py` | 导入所有模型模块，使 `Base.metadata` 完整 |
| `apps/api/app/core/config.py`、`logging.py`、`openapi.py` | `Settings`；`setup_logging`；`operation_id` |
| `apps/api/app/core/db/base.py`、`session.py`、`health.py` | `Base`、`TimestampMixin`；会话工厂与依赖；连通检查 |
| `apps/api/alembic.ini`、`alembic/env.py`、`alembic/script.py.mako`、`alembic/versions/` | 异步迁移与空基线迁移 |
| `apps/api/scripts/export_openapi.py`、`apps/api/openapi.json` | 导出契约（入库） |
| `apps/api/Dockerfile`、`.dockerignore` | 后端镜像 |
| `apps/api/tests/unit/`、`tests/integration/` | 各 Task 列出的测试；`integration/conftest.py` 与 `integration/postgres.py` 提供夹具 |
| `apps/web/package.json`、`pnpm-lock.yaml`、`tsconfig.json`、`next.config.ts`、`eslint.config.mjs`、`.prettierrc.json`、`.prettierignore`、`vitest.config.ts`、`vitest.setup.ts`、`openapi-ts.config.ts`、`playwright.config.ts` | 站点工程配置 |
| `apps/web/src/styles/tokens.css`、`contrast.ts`、`tokens.test.ts` | 设计令牌、对比度计算、令牌契约测试 |
| `apps/web/src/app/layout.tsx`、`page.tsx`、`globals.css` | 根布局、占位首页、全局样式（只引用令牌） |
| `apps/web/src/components/SiteHeader.tsx`、`SiteHeader.module.css` | 页眉 |
| `apps/web/src/lib/api-client/` | 生成的客户端（入库） |
| `apps/web/e2e/smoke.spec.ts` | 端到端冒烟 |
| `Makefile`、`docker-compose.yml`、`.node-version`、`.gitleaks.toml`、`.github/workflows/ci.yml`、`README.md`（追加） | 根目录入口与环境 |
| `scripts/dev.sh`、`e2e.sh`、`api-client.sh`、`check-api-contract.sh` | 编排脚本 |
| `.gitignore`（追加） | design.md D17 的追加项，写在 SDD 脚手架块之外 |

## Tasks

### Task 1: 后端工程与应用外壳
- OpenSpec tasks: 1.1
- Proves: 无 Scenario（skip_specs）；证明 arch.md §1、§4、§8、§9 与 design.md D6 (a)、D7、D10：`Settings` 校验、JSON 日志、`/healthz`、导入时无副作用。
- Files:
  - Create: `apps/api/pyproject.toml`、`.python-version`（`3.14`）、`uv.lock`、`app/__init__.py`、`app/main.py`、`app/probes.py`、`app/router.py`、`app/core/__init__.py`、`app/core/config.py`、`app/core/logging.py`
  - Create (tests): `apps/api/tests/__init__.py`、`tests/unit/__init__.py`、`tests/integration/__init__.py`（使 `tests.integration.postgres` 可被夹具与单元测试导入）、`tests/unit/test_config.py`、`test_logging.py`、`test_healthz.py`
  - Modify: `.gitignore`（追加 design.md D17 最后一行表格里的条目）
- Interfaces:
  - Produces: `Settings(BaseSettings)`：字段 `app_env: Literal["local", "production"] = "production"`、`database_url: str`（必填）、`log_level: Literal["DEBUG","INFO","WARNING","ERROR","CRITICAL"] = "INFO"`；`model_config` 不读 `.env`；属性 `is_production: bool`；`get_settings() -> Settings`（`lru_cache`）。
  - Produces: `setup_logging(settings: Settings) -> None`：根 logger 上只有一个写 stdout 的 handler，格式化器 `pythonjsonlogger.json.JsonFormatter`，字段名 `timestamp`、`level`、`logger`、`message`；`uvicorn`、`uvicorn.error`、`uvicorn.access` 清掉自带 handler 并向上传播；重复调用不叠加 handler。
  - Produces: `create_app(settings: Settings | None = None) -> FastAPI`（`None` 时在函数内调用 `get_settings()`；导入模块时不读环境变量、不连库；调用 `setup_logging`；挂 `probes.router` 与 `router.api_v1`）；`api_v1 = APIRouter(prefix="/api/v1")`；`GET /healthz` → 200，正文 `{"status": "ok"}`，头 `Cache-Control: no-store`，不访问数据库。
- [ ] **RED**：先写测试，再运行 `cd apps/api && uv run pytest tests/unit -q`，预期收集失败于 `ModuleNotFoundError: No module named 'app'`。
  - `test_config.py`（每个用例先 `monkeypatch.delenv` 清掉 `APP_ENV`、`DATABASE_URL`，并以 `Settings(_env_file=None)` 构造）：`test_settings__缺少DATABASE_URL时启动失败`（`ValidationError`）；`test_settings__APP_ENV缺省为production`（`app_env == "production"` 且 `is_production`）；`test_settings__APP_ENV为local时通过`（`is_production` 为假）；`test_settings__APP_ENV取值非法时启动失败`（`"prod"`、`"staging"`、`""` 各一次）；`test_settings__导入应用模块不读环境变量`（清空环境后 `importlib.import_module("app.main")` 不抛）。
  - `test_logging.py`：`test_logging__输出为单行JSON`（`setup_logging` 后记录一条 `logging.getLogger("t").info("你好")`，用 `capsys` 读 stdout，恰好一行，`json.loads` 后含四个字段且 `message == "你好"`）；`test_logging__重复调用不叠加handler`（调用两次后根 logger 的 handler 数相同，一条日志只输出一行）。
  - `test_healthz.py`：`test_healthz__返回200且带no_store且不连数据库`（`create_app(Settings(app_env="local", database_url="postgresql+psycopg://x:x@127.0.0.1:1/x"))`，`httpx.AsyncClient(transport=ASGITransport(app=app))`，断言 200、正文、`cache-control == "no-store"`；数据库地址指向关闭的端口，说明没有连接）。
- [ ] **GREEN**：`uv init --app` 风格建工程后按下列取值配置，用 `uv add` 写锁文件。运行时依赖：`fastapi`、`uvicorn[standard]`、`pydantic-settings`、`sqlalchemy[asyncio]`、`psycopg[binary]`、`alembic`、`python-json-logger`；开发依赖：`pytest`、`pytest-asyncio`、`testcontainers[postgresql]`、`httpx`、`mypy`、`ruff`、`pip-audit`。`pyproject.toml`：`requires-python = ">=3.14,<3.15"`；ruff `line-length = 100`、`select = ["E","F","I","UP","B","SIM","T20","ASYNC","S608"]`；mypy `strict = true`、`plugins = ["pydantic.mypy"]`；pytest `asyncio_mode = "auto"`、`testpaths = ["tests"]`、`pythonpath = ["."]`；ruff、mypy、pytest 都排除 design.md D17 表中的目录。`app/probes.py` 里 `/healthz` 的函数名是 `healthz`。
- [ ] **Verify**：`cd apps/api && uv run pytest tests/unit -q` 全部 PASSED；`uv run mypy .`、`uv run ruff check .`、`uv run ruff format --check .` 退出码均为 0。命令与输出摘要写入 verification.md。
- [ ] **Commit**：`git add .gitignore apps/api && git commit -m "feat(api): 后端工程、Settings、JSON 日志与 healthz"`

### Task 2: 数据库层、迁移、集成测试夹具与 /readyz
- OpenSpec tasks: 2.1、2.2
- Proves: 无 Scenario；证明 arch.md §1、§3（数据库约定）、§5（后端集成、不 mock 数据库）、§8（健康检查）与 design.md D7、D8、D9：约束命名与时间戳混入类、会话依赖不自动提交、迁移与模型一致、清表夹具、无 Docker 时失败、`/readyz` 的 200 与 503。
- Files:
  - Create: `apps/api/app/core/db/__init__.py`、`base.py`、`session.py`、`health.py`、`app/models.py`
  - Create: `apps/api/alembic.ini`、`alembic/env.py`、`alembic/script.py.mako`、`alembic/versions/20261215_0001_baseline.py`
  - Modify: `apps/api/app/main.py`（`lifespan`）、`app/probes.py`（`/readyz`）
  - Create (tests): `tests/unit/test_db_base.py`、`tests/unit/test_postgres_helper.py`、`tests/integration/postgres.py`、`conftest.py`、`test_migrations.py`、`test_cleanup_fixture.py`、`test_session_dependency.py`、`test_readyz.py`
- Interfaces:
  - Consumes: `Settings`、`create_app`（Task 1）。
  - Produces: `NAMING_CONVENTION: dict[str, str]`（`ix`、`uq`、`ck`、`fk`、`pk`）；`Base(DeclarativeBase)`，`metadata = MetaData(naming_convention=NAMING_CONVENTION)`；`TimestampMixin`：`created_at`、`updated_at` 为 `Mapped[datetime]`，`DateTime(timezone=True)`、`nullable=False`、`server_default=func.now()`，后者加 `onupdate=func.now()`。
  - Produces: `create_session_factory(settings: Settings) -> async_sessionmaker[AsyncSession]`（内部建异步引擎，`expire_on_commit=False`，引擎懒连接）；`async def dispose_session_factory(factory: async_sessionmaker[AsyncSession]) -> None`（释放 `factory.kw["bind"]`）；`async def get_session(request: Request) -> AsyncIterator[AsyncSession]`（从 `request.app.state.session_factory` 取会话，**不提交**，退出时关闭并回滚未提交的事务）。
  - Produces: `async def check_database(session_factory: async_sessionmaker[AsyncSession], timeout_seconds: float = 2.0) -> bool`（`SELECT 1`，`asyncio.timeout` 限时；`SQLAlchemyError`、`OSError`、`TimeoutError` 返回假并记录异常类型名，不记连接串）。
  - Produces: `GET /readyz`（路由函数名 `readyz`，operationId 随之而定，Task 5）：成功 200 `{"status": "ok"}`；失败 503，`Content-Type: application/problem+json`，正文含 `type`（`"about:blank"`）、`title`、`status`（503）、`detail`；两种响应都带 `Cache-Control: no-store`。`create_app` 的 `lifespan` 把 `session_factory` 放进 `app.state`，退出时 `dispose_session_factory`。
  - Produces（夹具，`tests/integration/conftest.py`）：`postgres_url`（session 级，`str`，指向 testcontainers 的 PostgreSQL 容器并已 `alembic upgrade head`）、`db_session`（function 级 `AsyncSession`）、`client`（`httpx.AsyncClient`，`ASGITransport` 加 `async with app.router.lifespan_context(app)` 跑 `create_app` 的 lifespan，`Settings(app_env="local", database_url=postgres_url)`）、自动清表（autouse，每个测试后对 `public` 模式里除 `alembic_version` 外的所有表 `TRUNCATE … RESTART IDENTITY CASCADE`，表名取自 `pg_tables` 并用 `dialect.identifier_preparer.quote` 引用，该行加 `# noqa: S608` 与一句原因）、`probe_table`（session 级，建表 `fixture_probe(id serial primary key, note text not null)`，结束时删除）。`tests/integration/postgres.py`：`POSTGRES_IMAGE`（取 apply 时 Docker Hub 上存在的最新 `postgres:18.x` 具体 tag，先 `docker pull` 确认，Task 6 的 compose 用同一个值）、`start_postgres() -> tuple[PostgresContainer, str]`，Docker 不可用时抛 `pytest.fail`，信息含「需要 Docker 运行时」。
  - Alembic：`env.py` 的连接串优先取 Alembic 配置里显式设置的 `sqlalchemy.url`（测试用），否则取 `get_settings().database_url`；`target_metadata = Base.metadata`（经 `app.models`）；`compare_type=True`；`file_template` 带日期前缀。
- [ ] **RED**：先写测试并运行 `cd apps/api && uv run pytest -q`，预期失败于 `ModuleNotFoundError: No module named 'app.core.db'`。
  - 单元：`test_db_base__约束命名约定生效`（用一个仅在测试里建的临时 `MetaData`/`Base` 子类声明含主键、唯一、外键的两张表，断言生成的约束名形如 `pk_…`、`uq_…`、`fk_…`）；`test_db_base__TimestampMixin两列为timestamptz且非空`（检查列类型 `timezone=True`、`nullable is False`）；`test_postgres夹具__没有Docker时失败并提示需要Docker`（`monkeypatch.setenv("DOCKER_HOST", "unix:///nonexistent.sock")`，调用 `start_postgres()`，断言抛 `pytest.fail.Exception` 且信息含「需要 Docker 运行时」）。
  - 集成（迁移测试写成同步函数：`env.py` 内部用 `asyncio.run`，不能在运行中的事件循环里调用）：`test_migrations__升级到head后alembic_version有记录`；`test_migrations__alembic_check无差异`（在容器里用 `CREATE DATABASE migration_check` 新建库，对它 `command.upgrade` 再 `command.check`，不污染主库）。
  - 集成：`test_清表夹具__写入一行` 与 `test_清表夹具__下一个测试看不到上一个测试的行`（成对，按定义顺序执行：前者经 `db_session` 往 `fixture_probe` 插入并提交，后者断言行数为 0）；`test_会话依赖__不自动提交`（测试里给应用加一条用 `Depends(get_session)` 的路由，插入一行不提交，随后用另一个连接查询，行数为 0）。
  - 集成：`test_readyz__真实数据库返回200`；`test_readyz__数据库拒绝连接时返回503`（端口 1，断言 503、`content-type` 含 `application/problem+json`、`cache-control == "no-store"`、正文含四个成员）；`test_readyz__数据库挂起时2秒内返回503`（起一个只 `listen` 不 `accept` 的本地 socket，把 `database_url` 指向它，计时断言 `elapsed < 3.0` 且为 503）。
- [ ] **GREEN**：按 Interfaces 实现；空基线迁移的 `revision = "0001"`，`upgrade` 与 `downgrade` 都是空函数；`app/models.py` 只含 `from app.core.db.base import Base` 与 `__all__ = ["Base"]`。`/readyz` 在 `probes.py`，只调用 `check_database`，不直接访问数据库。
- [ ] **Verify**：`cd apps/api && uv run pytest -q` 全部 PASSED（需要 Docker）；关掉 Docker 后只运行 `uv run pytest tests/integration -q`，预期集成测试全部失败而不是跳过，信息含「需要 Docker 运行时」，随后恢复 Docker；`uv run mypy .`、`uv run ruff check .`、`uv run ruff format --check .` 退出码为 0。写入 verification.md。
- [ ] **Commit**：`git add apps/api && git commit -m "feat(api): 数据库层、Alembic 基线、集成测试夹具与 readyz"`

### Task 3: 站点工程与 ESLint 规则
- OpenSpec tasks: 3.1
- Proves: 无 Scenario；证明 arch.md §1、§4、§5、§9 与 design.md D12、D17：TypeScript strict、禁 `any`、禁组件内 `fetch`、禁 `dangerouslySetInnerHTML`、`jsx-a11y`、排除目录。
- Files:
  - Create: `.node-version`（`26`）、`apps/web/package.json`（`packageManager` 写 pnpm 12 的精确版本，`engines.node` 为 `>=26`；脚本 `dev`、`build`、`start`、`lint`、`format:check`、`typecheck`、`test`）、`pnpm-lock.yaml`、`tsconfig.json`、`next.config.ts`、`eslint.config.mjs`、`.prettierrc.json`、`.prettierignore`、`vitest.config.ts`、`vitest.setup.ts`
  - Create (test): `apps/web/src/lint-rules.test.ts`
- Interfaces:
  - Produces: `tsconfig` 别名 `@/*` → `src/*`，`strict: true`，`include` 只含 `src`、`e2e` 与配置文件；ESLint 扁平配置（`eslint-config-next` 的 core-web-vitals 与 typescript、`jsx-a11y`、`react-hooks`）；Vitest（jsdom、`src/**/*.test.{ts,tsx}`、`vitest.setup.ts` 引入 `@testing-library/jest-dom/vitest`）。
- [ ] **RED**：先写 `lint-rules.test.ts`：用 `new ESLint({ cwd: <apps/web> })` 的 `lintText(code, { filePath })` 检查代码片段（片段只是字符串，不产生违规文件）。运行 `pnpm --dir apps/web exec vitest run src/lint-rules.test.ts`，预期失败于 ESLint 配置文件不存在或规则未生效。用例：`it("any：src 下的 any 报错")`（`const x: any = 1`，规则 `@typescript-eslint/no-explicit-any`）；`it("fetch：组件内直接 fetch 报错")`（`src/components/Bad.tsx` 里 `fetch("/x")`，含 `window.fetch` 与 `globalThis.fetch` 两种写法）；`it("fetch：src/lib 内允许")`（`src/lib/ok.ts` 里 `fetch("/x")` 无报错）；`it("no-danger：dangerouslySetInnerHTML 报错")`（规则 `react/no-danger`）；`it("jsx-a11y：缺 alt 的 img 报错")`（规则 `jsx-a11y/alt-text`）；`it("排除：src/lib/api-client 下的文件被忽略")`（`isPathIgnored` 为真）。
- [ ] **GREEN**：`pnpm --dir apps/web add next react react-dom`；`pnpm --dir apps/web add -D typescript@6.0 eslint@9 eslint-config-next typescript-eslint eslint-plugin-jsx-a11y eslint-plugin-react-hooks prettier vitest @vitejs/plugin-react @testing-library/react @testing-library/jest-dom jsdom @types/node @types/react @types/react-dom`。配置：`fetch` 用 `no-restricted-globals` 与 `no-restricted-properties` 在 `src/**` 里禁止，对 `src/lib/**` 关闭；`react/no-danger: "error"`；全局忽略与 `.prettierignore` 含 `node_modules`、`.next`、`coverage`、`playwright-report`、`test-results`、`src/lib/api-client`；Vitest 的 `exclude` 含 `e2e`、`node_modules`、`.next`。pnpm 12 对依赖构建脚本的批准机制按其实际行为配置，结果写进 verification.md。
- [ ] **Verify**：`pnpm --dir apps/web exec vitest run`、`exec tsc --noEmit`、`exec eslint .`、`exec prettier --check .` 退出码均为 0；在仓库根目录运行 `pnpm --dir apps/web exec eslint .` 确认不扫入 `.worktrees/`。写入 verification.md。
- [ ] **Commit**：`git add .node-version apps/web && git commit -m "feat(web): 站点工程、ESLint 规则与 Vitest"`

### Task 4: 设计令牌与页面外壳
- OpenSpec tasks: 3.2、3.3
- Proves: 无 Scenario；证明 design.md 基线 §2.1 至 §2.4、§3、§5、§7、§8 与 design.md D13、D14：令牌齐全、对比度达标、字号 rem、组件不写死值、页眉与首页的语义与地标。
- Files:
  - Create: `apps/web/src/styles/tokens.css`、`contrast.ts`、`tokens.test.ts`、`no-hardcoded-values.test.ts`
  - Create: `apps/web/src/app/layout.tsx`、`page.tsx`、`globals.css`、`apps/web/src/components/SiteHeader.tsx`、`SiteHeader.module.css`、`SiteHeader.test.tsx`、`apps/web/src/app/layout.test.tsx`、`page.test.tsx`
- Interfaces:
  - Produces（`contrast.ts`）：`type Rgba = { r: number; g: number; b: number; a: number }`；`parseColor(value: string): Rgba`（支持 `#rrggbb` 与 `rgba(r, g, b, a)`）；`over(top: Rgba, base: Rgba): Rgba`（先叠加）；`contrastRatio(fg: Rgba, bg: Rgba): number`（WCAG 相对亮度公式，`fg` 先叠加到 `bg`）；`readTokens(css: string): Record<string, string>`（解析 `:root` 里的 `--名称: 值`）。
  - Produces：`SiteHeader(): JSX.Element`：`header` 内含站名链接（文字 `curryxu`，指向 `/`）与 `nav`（`aria-label="主导航"`，内含文字为「首页」的链接，指向 `/`）；`RootLayout({ children })`：`<html lang="zh-CN">`，`body` 内第一个可聚焦元素是文字为「跳到正文」的链接（`href="#main"`），随后 `SiteHeader`，再是 `<main id="main">`；首页只有一个 `h1`，文字 `curryxu`，另有一句简体中文说明（无感叹号与表情）。
- [ ] **RED**：先写测试，运行 `pnpm --dir apps/web exec vitest run`，预期失败于文件不存在。
  - `tokens.test.ts`：`it("令牌：基线 §2.2 的令牌全部存在")`（色彩 15 个：`bg surface surface-warm fg fg-reading fg-2 muted meta border border-input accent accent-on success-text warn-text danger-text`；排版：`font-display font-body font-mono text-xs … text-4xl text-reading leading-body leading-reading leading-tight`；间距：`space-1 space-2 space-3 space-4 space-5 space-6 space-8 space-12` 与 `radius-sm radius-md radius-lg radius-pill`；交互：`focus-ring focus-ring-offset motion-fast motion-base ease-standard`；布局：`container-max container-gutter-desktop container-gutter-tablet container-gutter-phone section-y-desktop section-y-tablet section-y-phone`）；`it("覆盖项：数值与基线 §2.3 一致")`（`muted` 为 `rgba(255, 255, 255, 0.55)`、`border-input` 为 `rgba(255, 255, 255, 0.4)`、`fg-reading` 为 `rgba(255, 255, 255, 0.88)`、`success-text` 为 `#22c55e`、`danger-text` 为 `#f87171`、`warn-text` 为 `#eab308`、`focus-ring` 为 `2px solid #ffffff`、`focus-ring-offset` 为 `2px`、`text-reading` 为 `1.0625rem`、`leading-reading` 为 `1.8`；`font-body` 为基线 §3 的系统无衬线栈，且不含 `universalSans`）；`it("对比度：各组合在四种底色上达标")`（底色为 `bg`、`surface` 与 `surface-warm` 各叠加到 `bg` 上、白 8% 叠加到 `bg` 上；`fg`、`fg-reading`、`fg-2`、`muted`、`success-text`、`warn-text`、`danger-text` ≥ 4.5，`accent-on` 对 `accent` ≥ 4.5，白色焦点环与 `border-input` ≥ 3）；`it("字号：text-* 令牌都是 rem")`；`it("文件头：含来源与 Apache-2.0 归属")`（含 `CurryXuXiaoGang/open-design`、`design-systems/x-ai/tokens.css`、`Apache-2.0`）；`it("meta：注释限定为禁用状态")`（`--meta` 所在行的注释含「禁用」）。
  - `no-hardcoded-values.test.ts`：`it("样式文件不写死颜色与像素字号")`：除 `tokens.css` 外的 `src/**/*.css` 里没有 `#` 十六进制色、`rgb(`、`rgba(`、`hsl(`，没有 `font-size` 取 `px`。
  - `SiteHeader.test.tsx`：`it("SiteHeader：带名称的 nav、站名链接与首页链接")`；`page.test.tsx`：`it("首页：只有一个 h1")`；`layout.test.tsx`：`it("布局：html 的 lang 为 zh-CN，跳到正文是 body 的第一个子元素")`（直接调用 `RootLayout`，检查返回的元素树，不渲染 `html`）。
- [ ] **GREEN**：`tokens.css` 复制自 `/Users/cxu160/curryxuxiaogang/open-design/design-systems/x-ai/tokens.css`（规划时的提交 `5898d2fe6`），文件头保留原有说明并追加本项目的来源、日期与 Apache-2.0 归属；按 design.md D13 落实覆盖项；字号换算为 rem（16px = 1rem）；`--meta` 行加注释「仅限禁用状态」。`globals.css` 只引用令牌：链接带下划线、`:focus-visible` 用 `focus-ring` 与 `focus-ring-offset`、「跳到正文」聚焦前移出视口、可点击元素最小 24 × 24 CSS px、不设阴影与渐变。`layout.tsx` 导入 `@/styles/tokens.css` 与 `./globals.css`，`metadata` 的 `title` 为 `curryxu`。不新增依赖。
- [ ] **Verify**：`pnpm --dir apps/web exec vitest run`、`exec tsc --noEmit`、`exec eslint .`、`exec prettier --check .` 均通过；`pnpm --dir apps/web build` 成功（输出中没有网络字体请求）。写入 verification.md。
- [ ] **Commit**：`git add apps/web && git commit -m "feat(web): 设计令牌与页面外壳"`

### Task 5: 接口契约流水线
- OpenSpec tasks: 4.1、4.2
- Proves: 无 Scenario；证明 arch.md §2（`make api-client`、接口契约一致性检查）、§3（所有后端调用经生成的客户端、OpenAPI 是契约）与 design.md D11：operationId 等于路由函数名、导出稳定、生成可复现、漂移被检出。
- Files:
  - Create: `apps/api/app/core/openapi.py`、`apps/api/scripts/export_openapi.py`、`apps/api/openapi.json`、`apps/web/openapi-ts.config.ts`、`apps/web/src/lib/api-client/`（生成）、`scripts/api-client.sh`、`scripts/check-api-contract.sh`
  - Modify: `apps/api/app/main.py`（传 `generate_unique_id_function`）
  - Create (tests): `apps/api/tests/unit/test_openapi.py`、`test_export_openapi.py`；`apps/web/src/lib/api-client.test.ts`
- Interfaces:
  - Produces: `operation_id(route: APIRoute) -> str`（返回 `route.name`）；`main(output: Path) -> None`（`export_openapi.py`：用 `Settings(app_env="local", database_url="postgresql+psycopg://openapi:openapi@localhost:5432/openapi")` 建应用，不跑 lifespan、不连库，写入 `app.openapi()`，`json.dumps(sort_keys=True, indent=2, ensure_ascii=False)` 加末尾换行；脚本入口默认写 `apps/api/openapi.json`）。
  - Produces: `@/lib/api-client` 导出 SDK 函数 `healthz`、`readyz` 及类型（函数名是 operationId 的 camelCase）。`scripts/api-client.sh`：先运行导出脚本，再运行 `openapi-ts`；`scripts/check-api-contract.sh`：对两处产物（`apps/api/openapi.json` 与整个 `apps/web/src/lib/api-client/`）记录内容哈希（`shasum -a 256`），运行 `scripts/api-client.sh`，再比较，有差异时列出变化的文件并以非零码退出，临时文件放 `mktemp -d` 并用 `trap` 清理。
- [ ] **RED**：先写测试，运行 `cd apps/api && uv run pytest tests/unit/test_openapi.py tests/unit/test_export_openapi.py -q` 与 `pnpm --dir apps/web exec vitest run src/lib/api-client.test.ts`，预期分别失败于 `ModuleNotFoundError: No module named 'app.core.openapi'`、`Cannot find module '@/lib/api-client'`。
  - `test_openapi__operationId等于路由函数名且全局唯一`（遍历 `app.routes` 里的 `APIRoute`，断言 `openapi()` 里每个 `operationId` 等于对应路由的 `name`，且无重复）；`test_openapi__含healthz与readyz`；`test_export_openapi__连续导出内容一致`（两次写到临时文件，字节相同，末尾为单个换行）。
  - `api-client.test.ts`：`it("客户端：导出 healthz 与 readyz 函数")`（`typeof client.healthz === "function"`，`readyz` 同）。
- [ ] **GREEN**：`FastAPI(..., generate_unique_id_function=operation_id)`；`pnpm --dir apps/web add -D -E @hey-api/openapi-ts`；`openapi-ts.config.ts` 的输入为 `../api/openapi.json`、输出为 `src/lib/api-client`，用 fetch 客户端与 SDK、类型插件，配置键以锁定版本的官方文档为准，选用的键与版本写进 verification.md；生成过程不联网、不上报遥测。先运行 `scripts/api-client.sh` 生成并检查产物，再写 `scripts/check-api-contract.sh`。
- [ ] **Verify**：上面的测试 PASSED；`pnpm --dir apps/web exec tsc --noEmit` 通过（含生成目录）；连续运行两次 `scripts/api-client.sh`，`git status --porcelain` 的输出两次相同；三次运行检查脚本并记录命令与输出：（1）在 `apps/api/app/probes.py` 临时加一个路由、不重新生成，脚本失败并列出 `openapi.json` 与客户端文件（RED），随后 `git checkout -- apps/api/app/probes.py` 还原；（2）重新生成后脚本退出码 0（GREEN）；（3）在工作区有无关的未提交改动时，生成结果不变，脚本仍退出码 0。写入 verification.md。
- [ ] **Commit**：`git add apps/api apps/web scripts && git commit -m "feat(contract): OpenAPI 导出、客户端生成与一致性检查"`

### Task 6: 后端镜像与 compose
- OpenSpec tasks: 5.1
- Proves: 无 Scenario；证明 arch.md §2（`make dev`、`make build`）、§4（镜像不用 `latest`）、§8（迁移独立步骤）与 design.md D5、D6 (a)：compose 只含 PostgreSQL，另有 `full` profile 的 `migrate` 与 `api`，不含邮件工具，`api` 设 `APP_ENV=local`。
- Files:
  - Create: `apps/api/Dockerfile`、`apps/api/.dockerignore`、`docker-compose.yml`
  - Create (test): `apps/api/tests/unit/test_compose_consistency.py`
- Interfaces:
  - Produces: 镜像 `curryxu-api:local`（构建上下文 `apps/api`）；compose 服务 `postgres`、`migrate`（profile `full`，命令 `alembic upgrade head`，一次性）、`api`（profile `full`，`uvicorn app.main:create_app --factory --host 0.0.0.0 --port 8000`，依赖 `migrate` 成功退出）；卷 `pgdata`；宿主端口环境变量 `POSTGRES_PORT`（缺省 5432）、`API_PORT`（缺省 8000）；本地口令是 `curryxu` 的固定占位值，只对应本地容器。
- [ ] **RED**：先写 `test_compose_consistency.py`（不依赖 Docker，用正则读取仓库根的 `docker-compose.yml`），运行 `cd apps/api && uv run pytest tests/unit/test_compose_consistency.py -q`，预期失败于 `FileNotFoundError`。用例：`test_compose__postgres镜像与集成夹具一致`（`image: postgres:18.x` 与 `POSTGRES_IMAGE` 相同，且 tag 不是 `latest`）；`test_compose__不含邮件相关服务`（不出现 `mailpit`、`smtp`）；`test_compose__api与migrate设置APP_ENV为local`。
- [ ] **GREEN**：Dockerfile 两阶段：构建阶段 `python:3.14-slim` 加 `COPY --from=ghcr.io/astral-sh/uv:0.13.15`，`uv sync --frozen --no-dev` 到 `/app/.venv`；运行阶段 `python:3.14-slim`，非 root 用户（uid 10001），复制 `.venv`、`app/`、`alembic/`、`alembic.ini`，`PATH` 含 `.venv/bin`，不用 `latest`。compose 的 `postgres` 用与 Task 2 的 `POSTGRES_IMAGE` 相同的具体 tag，`pg_isready` 健康检查；`api` 的健康检查用 Python 标准库请求 `/readyz`（slim 镜像没有 curl）；`DATABASE_URL` 指向 compose 内的 `postgres:5432`。
- [ ] **Verify**（配置类，命令实跑，写入 verification.md）：`docker build -t curryxu-api:local apps/api` 成功；`docker run --rm curryxu-api:local id -u` 输出非 0；`docker compose --profile full config --services` 恰好列出 `postgres`、`migrate`、`api`；`docker compose --profile full up -d --wait` 后 `curl -fsS localhost:8000/readyz` 返回 200；`docker compose --profile full exec api printenv APP_ENV` 输出 `local`；`docker compose --profile full down -v` 后 `docker ps -a` 与 `docker volume ls` 中无本项目残留；`uv run pytest tests/unit/test_compose_consistency.py -q` PASSED。
- [ ] **Commit**：`git add apps/api docker-compose.yml && git commit -m "chore(env): 后端镜像与 compose"`

### Task 7: 根 Makefile 与本地开发脚本
- OpenSpec tasks: 5.2
- Proves: 无 Scenario；证明 arch.md §2 命令表与 design.md D4：各目标可运行、`make check` 为绿灯、Make 3.81 可解析、`make dev` 的启动与退出。
- Files:
  - Create: `Makefile`、`scripts/dev.sh`
- Interfaces:
  - Consumes: Task 1 至 6 的全部产物。
  - Produces: 目标 `check`（依次 `api-contract`、`lint`、`typecheck`、`test`、`build`）、`test`、`typecheck`、`lint`、`build`、`dev`、`migrate`、`api-client`、`api-contract`，声明 `.PHONY` 与 `.NOTPARALLEL`；变量用 `?=` 可被环境覆盖：`APP_ENV`（`local`）、`DATABASE_URL`（指向 `localhost:5432` 的本地库）、`POSTGRES_PORT`、`API_PORT`（8000）、`WEB_PORT`（3000），并 `export NEXT_TELEMETRY_DISABLED=1`。各目标的命令按 design.md D4 的表。`scripts/dev.sh`：`docker compose up -d --wait postgres` → `make migrate` → 后台起 API（`uv run uvicorn app.main:create_app --factory --reload --port` 加 `API_PORT`）与 `pnpm --dir apps/web exec next dev --port` 加 `WEB_PORT`；捕获 INT、TERM、EXIT，退出时结束两个子进程及其子进程。只用 GNU Make 3.81 的语法，不用 `.ONESHELL`、`$(file ...)`、分组目标。
- [ ] **RED**：配置类，无先写的单元测试；替代的验证是：Makefile 写出前运行 `make check`，预期 `make: *** No rule to make target 'check'`；之后以 Verify 的逐项实跑作为 GREEN。
- [ ] **GREEN**：按 Interfaces 写 Makefile 与脚本；`check` 的各前置目标之间不并行。复杂逻辑只放 `scripts/`，Makefile 只做编排。
- [ ] **Verify**（命令与输出摘要写入 verification.md）：
  - `make -n check` 在 GNU Make 3.81 下解析通过（`make --version` 输出附在记录里）。
  - 在干净检出上验证：`git clone . /tmp/curryxu-clean`，进入后先 `uv sync --frozen`（在 `apps/api`）与 `pnpm --dir apps/web install --frozen-lockfile`，再依次运行 `make api-contract`、`make lint`、`make typecheck`、`make test`、`make build`、`make migrate`、`make api-client`，退出码均为 0；最后运行 `make check` 退出码 0。
  - `make dev` 启动后 `curl -fsS localhost:8000/healthz` 与 `curl -fsS -o /dev/null -w '%{http_code}' localhost:3000/` 返回 200；对 `make dev` 进程发 INT（Ctrl-C）后，`lsof -i :8000 -i :3000` 无监听进程，`docker compose ps` 里 `postgres` 仍在运行（`dev.sh` 不拆 compose）。
- [ ] **Commit**：`git add Makefile scripts/dev.sh && git commit -m "chore(dev): 根 Makefile 与 dev 脚本"`

### Task 8: 端到端冒烟与 make e2e
- OpenSpec tasks: 6.1
- Proves: 无 Scenario；证明 arch.md §2（`make e2e`）、§5（端到端、可访问性）、design.md 基线 §7、§8 与 design.md D5、D6 (d)、D15：首页的语义与响应式、axe、compose 栈可达、API 容器输出可读、失败时仍拆栈。
- Files:
  - Create: `apps/web/playwright.config.ts`、`apps/web/e2e/smoke.spec.ts`、`scripts/e2e.sh`
  - Modify: `Makefile`（新增 `e2e` 目标）、`apps/web/package.json`（`pnpm --dir apps/web add -D @playwright/test @axe-core/playwright`）
- Interfaces:
  - Produces: `playwright.config.ts`：`projects` 是数组，基础 project `chromium`；`webServer` 是数组，命令 `pnpm exec next start --port 3100`，`url` 为 `http://localhost:3100`；`baseURL` 为同一地址；报告目录 `playwright-report`。`scripts/e2e.sh`：compose 项目名 `curryxu-e2e`，端口 `POSTGRES_PORT=5532`、`API_PORT=8100`、`WEB_PORT=3100`；`trap` 保证无论成败都执行 `docker compose -p curryxu-e2e --profile full down -v --remove-orphans`；起栈（`up -d --build --wait`）→ `pnpm --dir apps/web build` → `playwright install chromium` → 运行 Playwright，用例参数取环境变量 `E2E_ARGS`；向 Playwright 传 `API_BASE_URL`（`http://localhost:8100/api/v1`）、`E2E_COMPOSE_PROJECT`（`curryxu-e2e`）、`E2E_COMPOSE_FILE`（`docker-compose.yml` 的绝对路径）、`E2E_API_SERVICE`（`api`）。`make e2e` 把 `E2E_ARGS` 传给脚本。
- [ ] **RED**：先写 `smoke.spec.ts`，运行 `make e2e`，预期失败于 `No rule to make target 'e2e'`；加好目标、配置与脚本之前的失败是预期的。用例：`首页__状态码200`；`首页__只有一个h1`；`首页__html的lang为zh-CN`；`首页__第一次Tab聚焦跳到正文`；`首页__320px宽度无横向滚动`（视口 320 × 640，`scrollWidth <= clientWidth`）；`首页__axe无serious或critical`（`@axe-core/playwright` 的 `AxeBuilder`）；`compose栈__readyz返回200`（用 Playwright 的 `request` 夹具请求 `new URL("/readyz", API_BASE_URL)`）；`compose栈__能读到API容器的输出`（`execFileSync("docker", ["compose", "-p", E2E_COMPOSE_PROJECT, "-f", E2E_COMPOSE_FILE, "logs", "--no-color", "--no-log-prefix", E2E_API_SERVICE])`，断言输出含 `startup complete`）。
- [ ] **GREEN**：按 Interfaces 配置；Playwright 与 axe 的安装体积、许可证（axe 为 MPL-2.0，只作开发依赖）记入 verification.md。
- [ ] **Verify**（写入 verification.md）：`make e2e` 退出码 0，输出列出全部用例通过；`make e2e E2E_ARGS="e2e/smoke.spec.ts"` 同样通过；变异检查（用例一开始就通过时必须确认它会失败）：临时把 `layout.tsx` 的 `lang` 改成 `en`，`make e2e` 应使「html的lang为zh-CN」失败，再 `git checkout -- apps/web/src/app/layout.tsx` 还原；故意加一个必失败的临时用例（不提交），运行后 `docker compose -p curryxu-e2e ps -a` 与 `docker volume ls` 无残留，说明栈仍被拆除；`docker ps` 里无占用 5532、8100、3100 的进程。
- [ ] **Commit**：`git add apps/web scripts/e2e.sh Makefile && git commit -m "test(e2e): Playwright 冒烟与 make e2e"`

### Task 9: CI 工作流与密钥扫描
- OpenSpec tasks: 6.2
- Proves: 无 Scenario；证明 arch.md §2（CI 检查）、§5（安全）、§7、§8（PR 必须通过 `make check`）、§9 与 design.md D16、D17：三个 job、排除目录逐工具落实。
- Files:
  - Create: `.github/workflows/ci.yml`、`.gitleaks.toml`
- Interfaces:
  - Produces: `ci.yml`：`on: pull_request` 与 `push` 到 `main`；`permissions: contents: read`；全局 `NEXT_TELEMETRY_DISABLED: "1"`；Actions 引用主版本号，与现有 `sdd-check.yml` 一致：`actions/checkout@v7`（`security` job 设 `fetch-depth: 0`）、`actions/setup-node@v7`（`node-version-file: .node-version`）、`pnpm/action-setup@v6`、`astral-sh/setup-uv@v10`、`actions/upload-artifact@v7`。job `check`：安装依赖（`uv sync --frozen`、`pnpm --dir apps/web install --frozen-lockfile`）后 `make check`。job `e2e`：同样安装，`pnpm --dir apps/web exec playwright install --with-deps chromium`，`make e2e`，失败时上传 `apps/web/playwright-report`。job `security`（node、pnpm、uv 的安装步骤同 `check`）：`pip-audit`（对 `uv export --frozen --no-dev --no-hashes` 的结果，任何已知漏洞即失败）、`pnpm --dir apps/web audit --audit-level=high`、gitleaks v8.30.1 命令行二进制（下载发布页的压缩包，用同一发布页 checksums 文件里的 SHA-256 校验后再解压，校验和写死在工作流里；不用官方 Action），扫描 git 历史。gitleaks 的子命令以该版本 `gitleaks --help` 为准：历史扫描用 `git`（旧名 `detect`），目录扫描用 `dir`（旧名 `detect --no-git`）。`.gitleaks.toml`：继承默认规则，路径白名单含 `.worktrees/`、`.superpowers/`、`.sdd/`、`.claude/`、`.agents/`；compose 里的本地占位口令若被报告，登记放行并写一句原因。
- [ ] **RED**：配置类。替代的验证是 Verify 里的排除检查先失败再通过：先不写 `.gitleaks.toml`，在 `.sdd/` 下临时放一个含 AWS 访问密钥示例串的文件，运行 `gitleaks dir . --redact`，预期报告该文件（RED）；写好配置后同一命令不再报告它，且同样内容放进 `apps/` 下时仍被报告（GREEN）；临时文件都不提交，验证后删除。
- [ ] **GREEN**：按 Interfaces 写 `ci.yml` 与 `.gitleaks.toml`，不改现有 `sdd-check.yml`。
- [ ] **Verify**（写入 verification.md）：`actionlint .github/workflows/ci.yml`（v1.7.12，可用其发布的二进制或官方镜像）退出码 0；本地 `gitleaks dir . --config .gitleaks.toml --redact` 与 `gitleaks git . --config .gitleaks.toml --redact` 无发现；`cd apps/api && uv export --frozen --no-dev --no-hashes -o /tmp/req.txt` 后 `uv run pip-audit -r /tmp/req.txt --no-deps --disable-pip` 与 `pnpm --dir apps/web audit --audit-level=high` 在本地运行并记录结果（有已知漏洞时逐个点名并处理）；按 design.md D17 的表逐工具核对排除配置，结果写成表格。三个 job 在 PR 上的真实运行结果是合并前的证据（design.md Workflow follow-up），此处写明「待 PR」。
- [ ] **Commit**：`git add .github/workflows/ci.yml .gitleaks.toml && git commit -m "ci: 三个 job 与 gitleaks 配置"`

### Task 10: 基线回填与占位符交接
- OpenSpec tasks: 7.1、7.2
- Proves: 无 Scenario；证明 arch.md §2 落地状态说明、sdd-standard §1 与 design.md D5、D6、D18：基线与实际命令一致；22 个占位符的最终值有取证。
- Files:
  - Modify: `docs/baseline/arch.md`（§2、§3）、`docs/baseline/design.md`（遗留事项）、`docs/baseline/README.md`（当前状态）、`README.md`（追加「本地开发」）
  - Create/Modify: `openspec/changes/chore-bootstrap-site/verification.md`（「占位符交接」小节）
- Interfaces:
  - Consumes: Task 1 至 9 的全部产物与 verification.md 里的运行记录。
  - Produces: 回填后的基线，和一份逐项取证的占位符交接表。
- [ ] **RED**：纯文档，无先写的单元测试；替代的验证是回填前后对照：回填前对每条要写入基线的命令检查 verification.md 是否已有本 change 的运行记录，缺哪条就回到对应 Task 补跑，不得凭设计文档直接写入。
- [ ] **GREEN**：按 design.md D18 改动：
  - `arch.md` §2：`make dev`、`make e2e` 两行按已批准的偏离改写（去掉 SQS 模拟、MinIO、worker 与邮件捕获工具；注明验证码邮件由后端打印到终端、只在 `APP_ENV=local` 时允许、生产模式拒绝启动，这一条写成约定，由首个发邮件的 change 实现；`make e2e` 注明站点由 Playwright `webServer` 起）；新增「单个测试的运行方式」与「本地环境前置」；删除「启动类 change 完成并验证…」那段已完成的约定，保留对 `chore-bootstrap-infra` 的说明。
  - `arch.md` §3：目录示例补 `apps/api/app/` 根下的 `main.py`、`router.py`、`models.py`，以及 `scripts/`。
  - `design.md` 遗留事项：「令牌文件尚未创建」改为已创建及位置。`docs/baseline/README.md`「当前状态」改成现状。根 `README.md` 补「本地开发」：前置工具、首次安装（`cd apps/api && uv sync`、`pnpm --dir apps/web install`）、`make dev`、`make check`、`make e2e`、端口覆盖变量。
  - 「落地状态」一格最后改：只有在最新提交上 `make check` 与 `make e2e` 都实测通过之后，才改为「已落地」，并写明验证它的 commit 与日期。
  - 占位符交接：在 verification.md 的「占位符交接」里，对下表 22 项逐项给出命令与输出或文件路径，与 design.md 交接表不一致的，回改 design.md 并注明；标 ◐ 与 ✗ 的写明由哪个 change 完成。
- [ ] **Verify**：`make check` 与 `make e2e` 在最新提交上退出码均为 0（输出摘要与 commit SHA 写入 verification.md）；基线里的每条命令都能在 verification.md 找到运行记录；`openspec validate chore-bootstrap-site --strict` 与 `.sdd/scripts/check.sh` 通过；基线维护人评审回填。占位符取证（名称为 design.md 交接表里的占位符名，此处不带尖括号）：

| 编号与名称 | 取证 |
|---|---|
| 1 `API_TEST_CMD` | `cd apps/api && uv run pytest tests/unit/test_healthz.py::test_healthz__返回200且带no_store且不连数据库 -q` 通过 |
| 2 `API_APP_FACTORY` | `grep -n "def create_app" apps/api/app/main.py`；`grep -n "api_v1" apps/api/app/router.py`；`uv run python -c "from app.main import create_app"` |
| 3 `DB_BASE_MODEL` | `grep -nE "class (Base|TimestampMixin)" apps/api/app/core/db/base.py`；`cat apps/api/app/models.py` |
| 4 `DB_SESSION_DEP` | `grep -nE "def (get_session|create_session_factory)" apps/api/app/core/db/session.py`；`test_会话依赖__不自动提交` 通过 |
| 5 `PG_TEST_FIXTURE` | `grep -nE "def (postgres_url|db_session|client)" apps/api/tests/integration/conftest.py`；无 Docker 时失败的记录 |
| 6 `ALEMBIC_REVISION_CMD` | `cd apps/api && uv run alembic revision --autogenerate -m "probe"` 生成文件后立刻删除并记录输出 |
| 7 `ALEMBIC_VERSIONS_DIR` | `ls apps/api/alembic/versions/` 含基线迁移 |
| 8 `SETTINGS_MODULE` | `grep -nE "app_env|database_url|log_level|def get_settings" apps/api/app/core/config.py` |
| 9 `LOGGING_SETUP` | `grep -n "def setup_logging" apps/api/app/core/logging.py`；`test_logging__输出为单行JSON` 通过 |
| 10 `API_ADD_DEP_CMD` | `cd apps/api && uv add --dev pytest-cov`（试加后用 `git checkout -- apps/api/pyproject.toml apps/api/uv.lock` 还原）并记录输出 |
| 11 `API_CLIENT_DIR` | `ls apps/web/src/lib/api-client/ apps/api/openapi.json`；`make api-client` 退出码 0 |
| 12 `MAIL_CAPTURE_ENDPOINT`（◐） | `grep -n "app_env" apps/api/app/core/config.py`；`docker compose --profile full config` 里 `api` 的 `APP_ENV` 为 `local`；写明其余由 add-account-auth-api 完成 |
| 13 `WEB_TEST_FILE_CMD` | `pnpm --dir apps/web exec vitest run src/components/SiteHeader.test.tsx` 通过 |
| 14 `E2E_SPEC_CMD` | `make e2e E2E_ARGS="e2e/smoke.spec.ts"` 通过 |
| 15 `PLAYWRIGHT_CONFIG` | `grep -nE "projects|webServer|3100" apps/web/playwright.config.ts`；`ls apps/web/e2e/` |
| 16 `NEXT_INTERCEPT_FILE`（◐） | `grep -n '"next"' apps/web/package.json` 为 16.x；写明路径 `apps/web/src/proxy.ts` 由 add-account-registration-login 创建 |
| 17 `HTTP_STATUS_MECHANISM`（✗） | 写明不属于本 change；记录 `make e2e` 的 Playwright 环境可断言 HTTP 状态码（`首页__状态码200`） |
| 18 `SITE_HEADER_FILE` | `ls apps/web/src/components/SiteHeader.tsx`；`grep -n "SiteHeader" apps/web/src/app/layout.tsx` |
| 19 `GENERATED_CLIENT_MODULE` | `api-client.test.ts` 通过；`ls apps/web/src/lib/api-client/index.ts` |
| 20 `GENERATED_CLIENT_OPS`（◐） | 列出生成的操作名（`healthz`、`readyz`）；写明 8 个认证操作要等 add-account-auth-api 合入后重新生成 |
| 21 `COMPOSE_API_BASE_URL` | `curl -fsS localhost:8000/readyz`（开发 compose）；`scripts/e2e.sh` 中 `API_BASE_URL` 为 `http://localhost:8100/api/v1` |
| 22 `MAIL_CATCHER_API`（◐） | Task 8 的 `compose栈__能读到API容器的输出` 通过；写明邮件块格式与取验证码的方法由 add-account-auth-api 定 |

- [ ] **Commit**：`git add docs README.md openspec/changes/chore-bootstrap-site/verification.md && git commit -m "docs(baseline): 回填启动类 change 的落地状态与命令"`

## Review Focus

下面五条是设计隐含、但没有哪个 Scenario 逐字覆盖、又最可能伤到使用者的情形，最可能的排在前面；每条在拥有对应代码的 Task 里都有测试或实跑钉住：

1. **本机没有 Docker 时，`make test` 悄悄「全绿」**：期望集成测试失败并提示需要 Docker，而不是跳过。钉在 Task 2 的 `test_postgres夹具__没有Docker时失败并提示需要Docker` 与 Verify 里关掉 Docker 的实跑。
2. **数据库「挂起」而不是「拒绝连接」时，`/readyz` 不返回**：期望 2 秒内返回 503。钉在 Task 2 的 `test_readyz__数据库挂起时2秒内返回503`。
3. **`make e2e` 中途失败或被中断，留下容器与占用的端口**：期望无论成败都拆栈，下一次运行不被占用的端口卡住。钉在 Task 8 的 Verify 里「故意失败的临时用例」与端口检查。
4. **`make dev` 被 Ctrl-C 后遗留 API 或站点进程**：期望两者及其子进程都退出，端口释放。钉在 Task 7 的 Verify 里对 8000、3000 的检查。
5. **在仓库根目录运行工具时扫进 `.worktrees/`、`.sdd/`，或把生成的客户端当作手写代码做 lint**：期望排除生效。钉在 Task 3 的 `排除：src/lib/api-client 下的文件被忽略` 与根目录运行 eslint 的检查，以及 Task 9 里 `.sdd/` 下临时密钥串不被报告的先失败再通过。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 2.1 | Task 2 |
| 2.2 | Task 2 |
| 3.1 | Task 3 |
| 3.2 | Task 4 |
| 3.3 | Task 4 |
| 4.1 | Task 5 |
| 4.2 | Task 5 |
| 5.1 | Task 6 |
| 5.2 | Task 7 |
| 6.1 | Task 8 |
| 6.2 | Task 9 |
| 7.1 | Task 10 |
| 7.2 | Task 10 |

## Coverage: design.md 决定 → Plan Task

| 决定 | Plan Task |
|---|---|
| D1（skip_specs） | 全部（无 Scenario，约定一节） |
| D2、D3（工程布局、版本） | Task 1、Task 3 |
| D4（Makefile） | Task 7、Task 8 |
| D5（compose 与两处偏离） | Task 6、Task 8、Task 10 |
| D6（开发邮件与 `APP_ENV`） | Task 1（`APP_ENV`）、Task 6（compose 设 `local`）、Task 8（读取 API 输出）、Task 10（基线改写、占位符 12 与 22） |
| D7、D8、D9（后端结构、数据库、夹具） | Task 1、Task 2 |
| D10（日志） | Task 1 |
| D11（契约流水线） | Task 5 |
| D12（前端配置） | Task 3 |
| D13、D14（令牌、页面外壳） | Task 4 |
| D15（端到端） | Task 8 |
| D16、D17（CI、排除目录） | Task 3、Task 9 |
| D18（基线回填） | Task 10 |
| D19（plan 阶段的决定） | 各 Task 的 Interfaces 与 GREEN |
