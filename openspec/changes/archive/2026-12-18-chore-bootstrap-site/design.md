# Design

<!-- 这是 change 级的技术设计，不是项目设计基线 docs/baseline/design.md。 -->

## Context

**现状**：仓库只有 SDD 脚手架（OpenSpec、Superpowers、基线文档、`sdd-check` 工作流），没有任何应用代码、Makefile、compose 或 CI；docs/baseline/arch.md §2 的「落地状态」是「未落地」，所以「绿灯 = `make check`」目前没有命令可跑。

**为什么先做它**：docs/sdd/workflow.md §7 与 arch.md §2 都要求先有启动类 change。两个已过 G1 的 change 依赖本 change，它们 plan.md 开头的占位符表（后端 12 个、站点 10 个，共 22 个）就是本 change 的验收清单，见 Decisions 末尾的「占位符交接表」：

- `add-account-auth-api`（后端认证接口）：在 `/Users/cxu160/curryxuxiaogang/curryxu/.worktrees/add-account-auth-api/openspec/changes/add-account-auth-api/`
- `add-account-registration-login`（注册登录界面）：在 `/Users/cxu160/curryxuxiaogang/curryxu/.worktrees/add-account-registration-login/openspec/changes/add-account-registration-login/`

顺序：本 change → `add-account-auth-api` → `add-account-registration-login`。

**范围边界**：arch.md §2 建议把启动类拆成 `chore-bootstrap-site`（工程骨架、测试、本地环境、CI 检查）和 `chore-bootstrap-infra`（Terraform 与部署流水线），本 change 是前者。owner 已定（2026-12-14、2026-12-15）：后端用 FastAPI（按 arch.md），站点按 arch.md（Next.js 16 + React 19 + TypeScript strict）；骨架含后端（FastAPI 工程、数据库连接与 Alembic、pytest 含 testcontainers 连真实 PostgreSQL、compose 里的 PostgreSQL、`make api-client`、含契约一致性检查的 `make check`）；验证码邮件生产走 SES，复用 `curryxu.com` 已验证身份，SES 与 IAM 授权属基础设施 change，不在这里。owner 2026-12-15 又决定：本地不用任何邮件捕获工具，验证码邮件由后端打印到终端（D6）。

**owner 对 G1 前问题的答复（2026-12-15）**：
1. `make dev` 不起 SQS 本地模拟、MinIO、worker：批准（D5）。
2. `make e2e` 的站点由 Playwright `webServer` 起、不进 compose：批准（D5）。
3. 不用 Mailpit，也不用任何邮件捕获工具；本地开发后端把验证码邮件打印到终端，自动测试照旧用 `FakeEmailSender`；打印实现只能在本地开发模式启用，生产模式必须拒绝启动；这是对 arch.md §2 `make dev` 行「邮件捕获工具」的偏离，已批准（D6）。
4. TypeScript 6.0、ESLint 9：接受（D3）。
5. `/healthz`、`/readyz` 不写 spec：接受（D1）。
6. CI 含 e2e 与安全扫描（pip-audit、pnpm audit、gitleaks）：接受（D16）。

**owner 读完 plan.md 后批准 G1（2026-12-15）**，并明确接受：把本地打印验证码界定为「发送通道」而非接口日志；D6 (a) 至 (e)（`APP_ENV` 缺省 `production`、`MAIL_BACKEND` 缺省 `ses`、e2e 从容器日志取验证码等）；D19 全部。这些条目现标「人确认（owner，2026-12-15）」。D2、D4、D7 至 D15、D17、D18，以及 D3、D5、D16 里标明的 Agent 自定部分，本次批准没有逐条点名，它们的标注保持不变。

**本机实测（2026-12-15，规划时）**：没有 Docker 运行时（`docker`、colima、podman、OrbStack 均无）；Node 只有 nvm 里的 16.15.0 与 24.16.0；`pnpm` 6.11.0；系统 Python 3.7.6；没有 `uv`；GNU Make 3.81（macOS 自带）。后果见 D4（Makefile 语法）与 Risks（apply 前要装的工具）。

**调研依据（2026-12-15 查询）**：npm registry、PyPI、Docker Hub、nodejs.org 的版本与许可证；Next.js 官方文档 proxy 页（2026-12-01 更新）；FastAPI 官方文档「Generate Clients」页；mysecretary 的 `backend/src/email/email-sender.factory.ts`（只读，提交 8ea4a3f：mock 发送器在生产模式下抛错，缺省模式按生产处理）。没有查到的事实如实写成「文档未说明」，不据此决策。

## Goals / Non-Goals

**Goals:**
- 在干净检出上，`make check`、`make dev`、`make e2e`、`make migrate`、`make api-client` 都能从零跑通，且 `make check` 即绿灯；回填 arch.md §2 使「落地状态」为「已落地」。
- 交付 22 个占位符各自的真实值，或说明为什么不属于本 change（见交接表）。
- 站点与后端各有一条完整的「写代码 → 类型检查 → lint → 测试 → 构建」链路，后端有真实 PostgreSQL 的集成测试，站点有组件测试与带可访问性检查的端到端测试。
- 后端 OpenAPI 与站点生成客户端的一致性由 `make check` 守住。

**Non-Goals:**
- 任何产品能力、业务接口与数据表；`/healthz`、`/readyz` 之外不增加接口。
- `core/` 里其余统一机制（quota、任务、集成适配层、AI 网关）、worker、SQS 本地模拟、MinIO。
- Terraform、ECR 推送、部署流水线、web 容器镜像、RDS（`chore-bootstrap-infra`）。
- 亮色主题与主题切换入口（design.md 基线 §2.5）；GeistMono 字体文件（基线遗留事项）。
- 模块依赖方向的自动检查、Lighthouse CI 与体积预算、自定义 404 / 5xx 页（见 Open Questions）。

## Decisions

**D1 本 change 声明 `skip_specs: true`，不写 specs** —— 备选：为 `/healthz`、`/readyz` 与占位首页新建能力（如 `service-health`）并写 Scenario —— 理由：交付物是工程骨架与命令，没有 prod.md 能力地图里的产品行为；两个探针由 arch.md §8 直接规定，是运维接口而非用户可见能力；新建能力还要同步改 prod.md 能力地图并在归档时落成主规格，收益很小。tasks 里的 `Req:` 因此引用基线条款而不是需求名，验证靠测试与 `make check` 的证据 —— 来源：人确认（owner，2026-12-15：`/healthz`、`/readyz` 不写 spec）—— 依据：sdd-standard §3.2「纯工程变更」、openspec schema 的 skip_specs 说明。

**D2 工程布局：不建根 workspace；`apps/api` 是独立的 uv 工程，`apps/web` 是独立的 pnpm 工程** —— 备选：根目录 pnpm workspace + 单一 `pnpm-lock.yaml`；根目录 uv workspace —— 理由：站点是仓库里唯一的 Node 工程，后端是唯一的 Python 工程，没有跨包共享代码，workspace 只增加一层配置；锁文件分别在 `apps/web/pnpm-lock.yaml` 与 `apps/api/uv.lock`；版本固定写在 `apps/api/.python-version`（3.14）、`apps/web/package.json` 的 `packageManager` 与 `engines`、根目录 `.node-version`（26）。加依赖命令：`cd apps/api && uv add <包>`、`pnpm --dir apps/web add <包>` —— 来源：Agent 自定 —— 依据：arch.md §1（只规定锁文件名）、§3（目录）。

**D3 版本与取舍**（精确版本以锁文件为准，下面是 2026-12-15 查询到的最新稳定版与本 change 取用的主版本） —— 备选见各条 —— 来源：arch.md §1 已定的主版本沿用（人确认 curry，2026-12-11）；TypeScript 6.0 与 ESLint 9 的取舍人确认（owner，2026-12-15）；arch.md 没定的其余部分为 Agent 自定 —— 依据：arch.md §1。

| 项 | 取用 | 查询到的最新 | 说明 |
|---|---|---|---|
| Node.js | 26 LTS | v26.15.0 (Lithium) | arch.md 已定 |
| pnpm | 12.x | 12.29.0 | arch.md「最新稳定主版本」 |
| Next.js / React | 16.x / 19.x | 16.5.1 / 19.3.1 | arch.md 已定；next 16.5.1 要求 node ≥ 20.9 |
| TypeScript | **6.0.x** | 7.0.2 | **人确认（owner，2026-12-15）**；原因：`eslint-config-next@16.5.1` 与 `typescript-eslint` 的 peer 范围都是 `<6.1.0`，TS 7 现在装不上；`@hey-api/openapi-ts` 的 peer 接受 6.0 |
| ESLint | **9.x** | 10.17.0 | **人确认（owner，2026-12-15）**；原因：`eslint-plugin-jsx-a11y@6.10.2`（arch.md §4 要求 jsx-a11y）的 peer 只到 ESLint 9；`eslint-config-next` 要求 ≥ 9 |
| Vitest / Testing Library / jsdom | 5.x / 16.x / 31.x | 5.1.2 / 16.3.3 / 31.3.0 | arch.md §5 指定 Vitest + Testing Library；Vitest 5 要求 node ≥ 22.12 |
| Playwright / axe | 1.x / `@axe-core/playwright` 4.x | 1.66.0 / 4.14.1 | arch.md §5 指定 |
| Prettier | 3.x | 3.10.3 | arch.md §4 指定 |
| Python | 3.14 | — | arch.md 已定；`psycopg-binary`、`pydantic-core`、`greenlet` 都有 cp314 轮子（已查） |
| FastAPI / Uvicorn / pydantic-settings | 当前稳定 | 0.168.1 / 0.57.0 / 2.16.4 | arch.md §1「当前稳定」；FastAPI 未 1.0，升级看变更日志 |
| SQLAlchemy / psycopg / Alembic | 2.1.x（属 arch.md 的 2.x）/ 3.3.x / 1.20.x | 2.1.10 / 3.3.10 / 1.20.1 | arch.md §1；异步用 `postgresql+psycopg://` |
| pytest / pytest-asyncio / testcontainers / httpx | 9.x / 1.x / 4.x / 0.29.x | 9.2.0 / 1.5.0 / 4.15.0 / 0.29.0 | arch.md §5 指定 pytest + testcontainers + httpx |
| mypy / ruff | 2.x / 0.17.x | 2.4.1 / 0.17.7 | arch.md §4 指定 |
| PostgreSQL（容器） | 18.x，用具体小版本 tag，不用 `latest` | Docker Hub 上查到 18.0、18.1、18.2 等 tag（未穷举） | arch.md §1、§4 |

**D4 根目录 `Makefile` 是唯一入口，语法限定在 GNU Make 3.81 能解析的范围内** —— 备选：要求开发者装 GNU Make 4；用 `just`、`task` 等新工具 —— 理由：本机就是 3.81，arch.md §2 指定了 Makefile；复杂逻辑（`dev`、`e2e`、契约检查）放进 `scripts/*.sh`，Makefile 只做编排，不用 `.ONESHELL`、`$(file ...)`、分组目标等新语法；`check` 声明 `.NOTPARALLEL`，因为契约检查要比较生成前后的文件。命令与 arch.md §2 一一对应：

| 目标 | 做什么 |
|---|---|
| `make check` | 依次 `api-contract`、`lint`、`typecheck`、`test`、`build`（绿灯；不含 e2e） |
| `make test` | `cd apps/api && uv run pytest`；`pnpm --dir apps/web exec vitest run` |
| `make typecheck` | `cd apps/api && uv run mypy .`；`pnpm --dir apps/web exec tsc --noEmit` |
| `make lint` | `uv run ruff check .` 与 `uv run ruff format --check .`；`eslint .` 与 `prettier --check .` |
| `make build` | `pnpm --dir apps/web build`；`docker build` 后端镜像（`apps/api/Dockerfile`） |
| `make e2e` | `scripts/e2e.sh`：独立 compose 项目起栈 → 构建站点 → Playwright（`E2E_ARGS` 传用例）→ 无论成败都拆栈 |
| `make dev` | `scripts/dev.sh`：`docker compose up -d --wait postgres` → `make migrate` → 并行起 API 热更新（`APP_ENV=local`）与 `next dev`，Ctrl-C 一起退出 |
| `make migrate` | `cd apps/api && uv run alembic upgrade head` |
| `make api-client` | 运行 `scripts/api-client.sh`：导出 OpenAPI 并生成站点客户端（D11） |
| `make api-contract` | `scripts/check-api-contract.sh`：D11 的一致性检查 |

本地开发的默认配置（`APP_ENV=local`、`DATABASE_URL` 等）写在 Makefile 与 compose 里，用 `?=` 让环境变量可覆盖，不引入 `.env` 文件（arch.md §4：配置只来自环境变量）。`APP_ENV` 的含义与守卫见 D6。`NEXT_TELEMETRY_DISABLED=1` 在 Makefile 与 CI 里设置 —— 来源：Agent 自定 —— 依据：arch.md §2。

**D5 本地环境：compose 只起 `postgres`，另有 profile `full` 的 `migrate` 与 `api`；`make dev` 的 API 与站点跑在宿主机** —— 备选：把 web 也放进 compose；`make dev` 也用容器跑 API —— 理由：
- `postgres`：`postgres:18.x`（具体小版本，apply 时取当时最新的 18.x），命名卷 `pgdata`，`pg_isready` 健康检查。
- `migrate`（profile `full`）：用后端镜像跑 `alembic upgrade head`，一次性；`api` 依赖它成功退出。迁移作为独立步骤先于应用启动，贴近 arch.md §8。
- `api`（profile `full`）：后端镜像，`uvicorn app.main:create_app --factory`，环境变量 `APP_ENV=local`（compose 是本地环境；生产部署由基础设施 change 显式设 `production`，D6），健康检查用 Python 标准库访问 `/readyz`（slim 镜像没有 curl）。
- 宿主端口全部可由环境变量覆盖：开发默认 PostgreSQL 5432、API 8000；`make e2e` 用独立的 compose 项目名 `curryxu-e2e` 与另一组端口（PostgreSQL 5532、API 8100、站点 3100），测试数据不污染开发库，结束后 `down -v` 清卷（arch.md §5：测试数据由测试创建并清理）。
- **偏离基线：arch.md §2 `make dev` 行（SQS 兼容的本地模拟、MinIO、worker）**：基线写的是起「SQS 兼容的本地模拟、MinIO」并起 worker；本 change 不起它们，因为现在没有任何代码使用队列、对象存储或 worker。由首个用到它们的 change 加入，并同步改 arch.md §2。**已批准（owner，2026-12-15）**。
- **偏离基线：arch.md §2 `make e2e` 行**：基线写「对 docker compose 起的完整站点运行」；本 change 的站点由 Playwright 的 `webServer` 以 `next start` 起（连 compose 里的 api），不进 compose。理由：web 容器镜像归基础设施 change（arch.md §2 `make build` 也只含后端镜像）；下游 change 需要按 Playwright project 起多份不同配置的站点（如认证替身，见 add-account-registration-login D15）。**已批准（owner，2026-12-15）**。
- **偏离基线：arch.md §2 `make dev` 行（邮件捕获工具）**：不起邮件捕获工具，见 D6。**已批准（owner，2026-12-15）**。

—— 来源：两处偏离的批准与「不起邮件捕获工具」为人确认（owner，2026-12-15）；其余（服务划分、profile、端口、镜像 tag、独立 e2e 项目）Agent 自定 —— 依据：arch.md §2、§4（镜像不用 latest）、§5、§8。

**D6 本地不用邮件捕获工具：验证码邮件由后端打印到终端，只在 `APP_ENV=local` 时启用，生产模式拒绝启动；自动测试用 `FakeEmailSender`** —— 备选：Mailpit（MIT，SMTP 加 REST，本设计初稿的建议；它不兼容 SES，会要求 add-account-auth-api 补一个 SMTP 适配器）；moto server、LocalStack（SES 仿真，初稿查到的读取方式与镜像授权要求都没有文档依据）。owner 否决了所有捕获工具 —— 理由：本地开发只需要看见验证码，一个打印通道足够；少一个容器、一组端口，也不必为本地环境改生产用的邮件适配器的接口。

**已定（人确认，owner，2026-12-15）**：不用 Mailpit，也不用任何邮件捕获工具；本地开发时后端把验证码邮件打印到终端；自动测试照旧用假实现；打印实现只能在本地开发模式启用，生产模式必须拒绝启动（像 mysecretary 的 mock 发送器在 production 下报错那样）；这是对 arch.md §2 `make dev` 行「邮件捕获工具」的偏离，**已批准（owner，2026-12-15）**。

**谁交付什么**（`EmailSender` 协议由 add-account-auth-api 的 Task 3 创建，本 change 不建邮件模块，以免与它重叠）：

| 内容 | 由谁交付 |
|---|---|
| `APP_ENV` 配置项与校验；compose、`make dev`、`make e2e` 设 `APP_ENV=local`；`make e2e` 给 Playwright 的读取 API 输出的环境变量，并验证读取命令可用 | **本 change** |
| `ConsoleEmailSender`、`MAIL_BACKEND` 配置项、「生产加 console 即拒绝启动」的校验及其测试、与「接口日志不含凭据」的边界说明与测试 | add-account-auth-api（本 change 在下面给出约束） |
| 冒烟用例里「取验证码」一步 | add-account-registration-login |

**以下 (a) 至 (e) 原为 Agent 自定，已由 owner 在 G1 确认（人确认，owner，2026-12-15）：**

**(a) `APP_ENV`：`local` 或 `production`，缺省按 `production`，其他值启动失败。** 沿用 mysecretary 的做法：`email-sender.factory.ts` 在 `app.mode` 缺省时按 production 处理（提交 8ea4a3f）。让「严格」成为缺省值，开发专用功能必须显式 opt-in，漏配只会失败、不会放开。备选：必填不设缺省（迁移脚本、CI 里每个进程都要多传一个变量，而缺省取严格值已经达到同样的安全性）。`Settings` 提供 `is_production`。本 change 里它还不控制任何行为，只有一个单元测试守住它的取值与缺省；compose 的 `api`、`make dev`、`make e2e` 都设 `local`，生产部署由基础设施 change 显式设 `production`。

**(b) 给 add-account-auth-api 的约束（由它落实并测试）：**
- 邮件发送实现由 `MAIL_BACKEND` 选择，取值 `ses`（缺省，生产用）或 `console`（本地开发专用，须显式设置）；缺省取 `ses` 是因为这样迁移脚本与生产不必为它传值，而 `console` 只可能由开发者主动开启。
- 守卫写在 `Settings` 的 `model_validator` 里：`APP_ENV` 为 `production` 且 `MAIL_BACKEND` 为 `console` 时抛 `ValueError`，错误信息写明两个值。`Settings` 在 uvicorn 创建应用时就会构造，所以进程直接退出，不会带着打印通道上线。守卫放在配置层而不是工厂函数里，是为了让迁移脚本、`export_openapi.py`、测试都走同一个校验。
- 测试：单元测试断言（`production`, `console`）失败、（`local`, `console`）通过、缺省 `APP_ENV` 加 `console` 失败。

**(c) 与 add-account-auth-api「接口日志不含凭据」的协调：开发邮件输出是「开发专用的邮件发送通道」，不是接口日志，两者彻底分开。**
- 冲突在哪里：该 Requirement 要求完成发码、注册、登录、续期后捕获的日志不含验证码与邮箱；而打印验证码邮件必然含收件邮箱与验证码。mysecretary 的 mock 发送器经 `Logger.warn` 输出 `to=` 与正文，正是这种混在一起的写法；在本项目里，它会被脱敏过滤器改写成 `[email]`、`[redacted]`，打印等于白做，若为它给过滤器开例外，又在脱敏路径上留下一个绕过口。
- 方案：`ConsoleEmailSender` 向构造时注入的文本流（缺省 `sys.stderr`）直接 `write` 并 `flush`，**不经过 `logging`**。因此它不走根 logger，不经 `RedactingFilter`，不在 `install_log_redaction` 所装的 handler 上，捕获日志的测试也看不到它；脱敏路径上没有任何例外要开，也就不存在绕过。用 stderr 是为了让 stdout 上的 JSON 日志保持可被机器解析。（`ruff` 的 `T20` 禁 `print`，所以写流而不是 `print`。）
- 这个通道的范围由三道保险约束：只有 `MAIL_BACKEND=console` 时才存在；`console` 只在 `APP_ENV=local` 时允许，生产直接拒绝启动；自动测试一律用 `FakeEmailSender`，不经过它。
- 剩余风险：本地 `make dev` 的终端与 `docker compose logs` 里会出现验证码与收件邮箱。这属于开发者自己的机器，收件地址是开发者自己填的；如果有人把它当成「日志」，则它是对 BR-9 与 arch.md §4「日志脱敏」的一处解释，已写入 Baseline Compliance；owner 已在 G1 确认这一界定（人确认，owner，2026-12-15）。
- 要求 auth-api 在它的 design.md 里写明：「接口日志不含凭据」只管 `logging` 的输出，不含开发专用邮件通道；并加一个集成测试：`console` 通道开启并完成发码、注册后，经 `install_log_redaction` 捕获的日志仍不含凭据与邮箱，而注入的流里有验证码邮件。

**(d) e2e 里取验证码：读 API 的输出，不新增任何只为测试存在的接口。** 没有捕获工具之后，`make e2e` 的 API 仍在 compose 里，它用 `console` 通道，输出进入容器日志。本 change 做两件事：`scripts/e2e.sh` 向 Playwright 传三个环境变量 `E2E_COMPOSE_PROJECT`（`curryxu-e2e`）、`E2E_COMPOSE_FILE`（`docker-compose.yml` 的绝对路径）、`E2E_API_SERVICE`（`api`），读取命令是 `docker compose -p "$E2E_COMPOSE_PROJECT" -f "$E2E_COMPOSE_FILE" logs --no-color --no-log-prefix "$E2E_API_SERVICE"`；并在任务 6.1 实跑它，证明能读到 API 输出。邮件在输出里的格式、从正文取 6 位验证码的方法，是 auth-api 的邮件模板与 `ConsoleEmailSender` 的事；读取与解析的测试代码在 registration-login。被否决的做法：只在测试环境暴露「取最近一封验证码」的接口（给生产镜像多一个会泄露凭据的入口，再靠开关关掉，风险比读日志大）；把邮件另写进文件（多一个路径约定，收益不大，下游若更喜欢可以改用，不影响本 change）。代价：冒烟用例要求宿主机有 `docker` 命令（`make e2e` 本来就要 Docker，不新增前置）。

**(e) 打印格式的约束（格式本身由 auth-api 定）：** 一封邮件对应一个以固定标记（例如 `[dev-mail]`）开头和结尾的块；块内含收件地址、主题、正文，正文原样输出，不转义、不截断；同一封邮件不重复输出。

—— 来源：不用任何邮件捕获工具、本地打印、生产模式拒绝启动、对 arch.md §2 `make dev` 行的偏离为人确认与已批准（owner，2026-12-15）；(a) 至 (e) 原为 Agent 自定，已人确认（owner，2026-12-15，G1） —— 依据：arch.md §2（测试用假实现）、§3（集成适配层）、§4（日志脱敏、`print` 禁用）、prod.md BR-9；mysecretary 提交 8ea4a3f 的 `email-sender.factory.ts`（只读）。下游 change 因此要改的地方见「下游 change 因 D6 要改的地方」。

**D7 后端应用结构** —— 备选：模块级 `app = FastAPI()`；把探针也放 `/api/v1/` —— 理由与内容：
- `apps/api/app/main.py`：`create_app(settings=None) -> FastAPI` 工厂（uvicorn 用 `--factory`），导入时不读环境变量、不连库；lifespan 里创建引擎与会话工厂放进 `app.state`，退出时释放；路由统一挂在 `apps/api/app/router.py` 的 `api_v1`（前缀 `/api/v1`），下游 change 在这里加 `include_router`。
- `apps/api/app/core/config.py`：`Settings(BaseSettings)` 与 `get_settings()`，只读环境变量，不读 `.env`；字段只有 `APP_ENV`（`local` 或 `production`，缺省 `production`，其他值启动失败，D6）、`DATABASE_URL`（必填，缺失即启动失败）与 `LOG_LEVEL`（默认 INFO）；属性 `is_production`。
- `/healthz`（存活，不碰数据库）与 `/readyz`（含数据库连通）在根路径，符合 arch.md §8，不在 `/api/v1/` 下（探针不属于对外契约，但留在 OpenAPI 里，D11）；响应带 `Cache-Control: no-store`；`/readyz` 失败返回 503 与 `application/problem+json`（`type`、`title`、`status`、`detail`，手工构造，不创建 `core/problem.py`，那是 add-account-auth-api 的文件）。连通检查在 `app/core/db/health.py`（带 2 秒超时的 `SELECT 1`），router 只调用它，不在 router 里访问数据库。
- `apps/api/app/models.py`：导入所有模型模块，使 `Base.metadata` 完整，供 Alembic 与测试清表使用；新增表的 change 在这里加一行 import。
- 质量工具：`ruff`（选 `E F I UP B SIM T20 ASYNC S608`，覆盖 arch.md §4 里工具能查的禁止项：`print`、字符串拼接 SQL、异步路径里的阻塞调用）；`mypy` `strict = true`（含 pydantic 插件）；排除目录见 D17。
- `core/` 里现在只有 `config`、`logging`、`db`；content 与 tools 目录不建。

—— 来源：Agent 自定 —— 依据：arch.md §3（分层、接口约定）、§4、§8。

**D8 数据库约定的落地** —— 备选：同步 SQLAlchemy；会话依赖结束时自动提交 —— 理由：
- `core/db/base.py`：`Base`（`DeclarativeBase`）带约束命名约定（`ix_`、`uq_`、`fk_`、`pk_`、`ck_`），保证 Alembic 生成的名字稳定；`TimestampMixin` 提供 `created_at`、`updated_at`（`timestamptz`，库端默认 `now()`，更新时刷新）。不规定主键形式，由各表自定（arch.md §3：对外不暴露自增 id）。
- `core/db/session.py`：`create_session_factory(settings)` 返回 `async_sessionmaker[AsyncSession]`（`expire_on_commit=False`）；FastAPI 依赖 `get_session` 产出会话，**不自动提交**，退出时回滚未提交的事务。add-account-auth-api 的 plan 要求「repositories 不提交，service 在抛领域异常之前先提交必须保留的写入」，自动提交会与它冲突。
- Alembic：用异步模板，`env.py` 从 `Settings` 取连接串、以 `Base.metadata` 为目标；迁移文件放 `apps/api/alembic/versions/`，文件名带日期前缀；带一个空的基线迁移，使 `alembic upgrade head` 在没有任何表时也有确定行为，且 `alembic_version` 表存在。
- 迁移与模型一致性：集成测试在升级到 head 后运行 `alembic check`（自动生成的差异为空），后续 change 忘记写迁移或忘记在 `app/models.py` 登记模型时会失败。

—— 来源：Agent 自定 —— 依据：arch.md §1、§3（数据库约定）、§5。

**D9 后端测试夹具与约定** —— 备选：SQLite 内存库；每个测试在事务里回滚 —— 理由：arch.md §5 禁止不连真实 PostgreSQL；回滚式隔离与「service 会 commit」的写法不兼容，所以用清表。
- `tests/unit/`：不连库；`tests/integration/`：连真实 PostgreSQL。位置、工具按 arch.md §5。
- `tests/integration/conftest.py`：session 级 `postgres_url`（testcontainers 起 PostgreSQL 18 容器并执行 `alembic upgrade head`）、function 级 `db_session`、`client`（`httpx.AsyncClient` 经 `ASGITransport` 调 `create_app`，会话依赖指向容器库）、自动清表（`TRUNCATE` 除 `alembic_version` 外的所有表，`RESTART IDENTITY CASCADE`）。容器镜像的 tag 与 compose 里的一致。
- **没有 Docker 时集成测试失败，不跳过**：跳过会让「全绿」掩盖没跑过集成测试的事实，错误信息要写明「需要 Docker 运行时」。
- pytest-asyncio 用 `asyncio_mode = "auto"`；测试名用 `test_<对象>__<情形>`（本 change 没有 Scenario，不使用需求名）。

—— 来源：Agent 自定 —— 依据：arch.md §2（测试用容器里的真实 PostgreSQL）、§5（不 mock 数据库）。

**D10 日志用 `python-json-logger`，stdlib `logging` 加 JSON 格式化** —— 备选：structlog；手写 JSON 格式化类 —— 理由：add-account-auth-api 的 plan 里的脱敏器是 `logging.Filter`（`RedactingFilter`），stdlib 方案直接兼容；成熟库已处理 `extra`、异常与堆栈的序列化，手写容易漏。`app/core/logging.py` 的 `setup_logging(settings)` 在根 logger 上装一个写 stdout 的 handler，uvicorn 的日志并入同一个 handler；脱敏过滤器由 add-account-auth-api 挂到这个 handler 上。本 change 的应用不记录请求体与凭据；开发专用的邮件输出不走 `logging`，不经这个 handler（D6） —— 来源：Agent 自定 —— 依据：arch.md §4（结构化 JSON、脱敏）、§8。

**D11 接口契约流水线：`apps/api/openapi.json` 与生成的客户端都入库，用 `@hey-api/openapi-ts` 生成，一致性检查比较「生成前后」** —— 备选：`openapi-typescript` + `openapi-fetch`（更小更稳，但没有按操作命名的函数，只有路径字符串）；`orval`；检查用 `git diff --exit-code`（对未提交的工作区会误报） —— 理由：
- FastAPI 官方文档的客户端生成示例就是 `@hey-api/openapi-ts`（MIT，当前 0.99.0，**未到 1.0**，所以锁精确版本，升级单独走 PR），它按 operationId 生成命名函数，与 registration-login 的 plan（按「函数名」列出 8 个操作）吻合。
- 后端用 `generate_unique_id_function` 令 operationId 等于路由函数名（FastAPI 默认的 `login_api_v1_auth_login_post` 太长）；单元测试断言 operationId 全局唯一。
- `make api-client` 运行 `scripts/api-client.sh`：先由 `apps/api/scripts/export_openapi.py` 用显式构造的 `Settings`（假连接串，不连库）创建应用并写 `apps/api/openapi.json`（键排序、缩进 2、末尾换行，保证稳定），再由 `openapi-ts` 生成到 `apps/web/src/lib/api-client/`。两处都入库，OpenAPI 的变化在评审中可见（arch.md §3：OpenAPI 是契约）。
- `make api-contract` 运行 `scripts/check-api-contract.sh`：先记录两处的内容哈希，运行同一个 `scripts/api-client.sh`，再比较；不同则失败并列出变化的文件。比 `git diff` 更准确：开发者带着未提交的改动运行也不会误报，而在干净检出（CI）上与基线的字面要求等价。生成器输出必须是确定的（连跑两次无差异），apply 时验证。
- 生成目录排除 ESLint 与 Prettier（生成物，不手改），但参与 `tsc --noEmit`。
- 骨架阶段 OpenAPI 只有 `healthz`、`readyz` 两个操作（让流水线有东西可生成、可检查）。

—— 来源：Agent 自定 —— 依据：arch.md §2（`make api-client`、契约一致性检查）、§3（所有后端调用经生成的客户端）。

**D12 前端基线配置** —— 备选：`create-next-app` 脚手架 —— 理由：脚手架会带入 Geist 的 `next/font/google`（违反 design.md 基线 §3 不加载网络字体）与示例样式，手写最小工程更干净。
- App Router，`src/` 目录，路径别名 `@/*` → `src/*`，TypeScript `strict`，`tsconfig` 只包含 `src` 与配置文件。
- ESLint 9 扁平配置：`eslint-config-next`（core-web-vitals 与 typescript），显式加 `jsx-a11y` 推荐规则与 `react-hooks`（arch.md §4）；`@typescript-eslint/no-explicit-any: error`；`react/no-danger: error`（未经消毒的 `dangerouslySetInnerHTML` 一律禁止，将来的消毒封装处再显式放行）；`src/lib/` 之外禁止直接使用全局 `fetch`（arch.md §4：组件内不散落 fetch，后端调用经生成的客户端）。Prettier 3。
- 样式：不引入 Tailwind，用全局 CSS 与 CSS Modules，颜色、字号、间距、圆角只引用 `tokens.css` 的变量（design.md 基线 §2.1）。没有新依赖。
- Vitest 5 + Testing Library + jsdom，测试与源码同目录 `*.test.ts(x)`（arch.md §5）。
- 新增依赖的用途与许可证见本节末的「新增依赖清单」；安装体积在 apply 时测量并记入 verification.md。

—— 来源：Agent 自定 —— 依据：arch.md §1、§3、§4、§5；design.md 基线 §2.1、§3。

**D13 设计令牌：复制上游 x-ai 的 `tokens.css`，按 design.md 基线 §2.3 覆盖，并用契约测试守住** —— 备选：Tailwind v4 版 token；只写用到的几个变量 —— 理由：
- 来源与归属：fork 自 `CurryXuXiaoGang/open-design` 的 `design-systems/x-ai/tokens.css`（本机 clone，规划时最新提交 `5898d2fe6`，2026-12-10），文件头保留来源与 Apache-2.0 说明（人确认：design.md 基线 §2.1，curry 2026-12-11）。
- 覆盖项照基线 §2.3 逐项落实：`muted` 白 55%、新增 `border-input`（白 40%）、`focus-ring` 改为 2px 实线白色加 2px 间距（拆成 `focus-ring` 与 `focus-ring-offset`）、新增 `success-text`、`danger-text`、`warn-text`、`fg-reading`（白 88%）、`font-body` 用系统无衬线栈（带中文回退）、新增 `text-reading`（17px）与 `leading-reading`（1.8）、`meta` 注释仅限禁用状态。
- **字号用 rem**（design.md 基线 §3：「字号一律用 rem」；上游是 px），按 16px = 1rem 换算，这是实现层面的补充，不改变基线数值。
- 只有暗色；不提供主题切换入口；不加载任何字体文件，`GeistMono` 只作为栈里的第一个名字，实际回退到系统等宽。
- 契约测试（Vitest）：解析 `tokens.css`，断言基线 §2.2 的令牌全部存在；按 §2.4 在 `bg`、`surface`、`surface-warm`、悬停底色（白 8%）四种底色上计算对比度（半透明色先叠加到底色再算），断言 `fg`、`fg-reading`、`fg-2`、`muted`、`success-text`、`warn-text`、`danger-text` ≥ 4.5，`accent-on` 对 `accent` ≥ 4.5，焦点环与 `border-input` ≥ 3；断言字号令牌都是 rem。

—— 来源：fork 本身人确认；覆盖与测试方式 Agent 自定 —— 依据：design.md 基线 §2、§3；arch.md §9（令牌文件由启动类 change 创建）。

**D14 页面外壳最小化** —— 备选：同时做页脚、404、主题切换 —— 理由：只做下游需要和基线 §7 要求的最小集：`apps/web/src/app/layout.tsx`（`<html lang="zh-CN">`、「跳到正文」链接作为第一个可聚焦元素、`SiteHeader`、`<main id="main">`）、`apps/web/src/components/SiteHeader.tsx`（站名链接与一个只含「首页」的 `nav`，`aria-label` 标明；账号入口等由各自的 change 加）、`apps/web/src/app/page.tsx`（唯一的 `h1`「curryxu」与一句说明，全部引用令牌）。链接带下划线，焦点环用令牌，可点击区域不小于 24 × 24 CSS px。页脚、404 / 5xx 页、目录等归后续 change（`site-shell` 等）。站点不使用任何第三方统计脚本 —— 来源：Agent 自定 —— 依据：design.md 基线 §5、§7、§8；arch.md §7。

**D15 端到端：Playwright 只跑 Chromium，配置为数组结构，便于下游追加** —— 备选：同时跑 Firefox 与 WebKit —— 理由：骨架阶段页面极少，先控制 CI 时间；浏览器矩阵留到首个内容 change（Open Questions）。`apps/web/playwright.config.ts` 的 `projects` 与 `webServer` 都是数组，基础 project 为 `chromium`，站点端口 3100，`webServer` 用 `next start`（`make e2e` 先构建）；环境变量 `API_BASE_URL`、`E2E_COMPOSE_PROJECT`、`E2E_COMPOSE_FILE`、`E2E_API_SERVICE`（D6 (d)）由 `scripts/e2e.sh` 传入，缺省指向开发端口。冒烟用例（`apps/web/e2e/`）：首页返回 200、唯一的 `h1`、`<html lang>` 为 `zh-CN`、第一次 Tab 聚焦「跳到正文」、320px 宽度下无横向滚动条、axe 对首页无 serious / critical；compose 栈：API `/readyz` 返回 200，且 D6 (d) 的读取命令能读到 API 容器的输出 —— 来源：Agent 自定 —— 依据：arch.md §5（端到端、可访问性）；design.md 基线 §7、§8。

**D16 CI：新增 `.github/workflows/ci.yml`，三类 job；不改现有的 `sdd-check.yml`** —— 备选：只跑 `make check`；用 gitleaks 官方 Action —— 理由：arch.md §8 要求 PR 必须通过 `make check`，arch.md §5 要求每个 PR 跑依赖漏洞与密钥扫描，arch.md §2 的拆分说明把「CI 检查」划给本 change。
- `check`：`make check`（ubuntu-latest 自带 Docker，testcontainers 与镜像构建可用）。
- `e2e`：`make e2e`，失败时上传 Playwright 报告。
- `security`：`pip-audit`（对 `apps/api` 的锁定依赖，任何已知漏洞即失败）、`pnpm audit --audit-level=high`、gitleaks。gitleaks 用其 MIT 许可的命令行二进制（固定版本），不用官方 Action（其仓库许可证在 GitHub 上显示为 NOASSERTION，组织账号还需许可证密钥）；`.gitleaks.toml` 排除 `.sdd/`、`.claude/`、`.agents/`、`.worktrees/`（内置的 OpenSpec 与技能文件，D17）；compose 里本地容器的占位口令不对应任何真实环境，必要时登记放行。
- Actions 与现有 `sdd-check.yml` 一致用主版本号引用（`actions/checkout`、`actions/setup-node`、`astral-sh/setup-uv`、`pnpm/action-setup`），`permissions: contents: read`，Node 26、Python 由 `.python-version` 决定。
- 本地无法完整验证工作流：用 `actionlint` 做语法检查，真实运行结果在 PR 上取得（Workflow follow-up）。
- Lighthouse CI（arch.md §5 的「发布前」项）不在本 change。

—— 来源：CI 含 e2e 与安全扫描（pip-audit、pnpm audit、gitleaks）人确认（owner，2026-12-15）；job 划分、gitleaks 的取用方式、Actions 引用方式等细节 Agent 自定 —— 依据：arch.md §2、§5、§7、§8、§9。

**D17 工具链排除目录（arch.md §9）按工具落实** —— 备选：靠「只在 `apps/*` 里运行」隐式排除 —— 理由：隐式排除一旦有人在根目录运行工具就失效，显式写进各工具配置才是可检查的约束：

| 工具 | 排除方式 |
|---|---|
| ruff、mypy、pytest（`apps/api`） | `pyproject.toml` 的 `exclude` / `testpaths`，另排除 `.venv`、各类缓存 |
| `tsc`、ESLint、Prettier、Vitest（`apps/web`） | `tsconfig` 的 `include`、ESLint 的全局忽略、`.prettierignore`、Vitest 的 `exclude`；另排除 `node_modules`、`.next`、`coverage`、`playwright-report`、`test-results`、`src/lib/api-client`（仅 ESLint 与 Prettier） |
| gitleaks、`pip-audit`、`pnpm audit` | `.gitleaks.toml` 排除 `.worktrees/`、`.superpowers/`、`.sdd/`、`.claude/`、`.agents/`；两个审计命令只作用于各自的 `apps/*` |
| 根目录 `.gitignore` 追加 | `node_modules/`、`.venv/`、`.next/`、`dist/`、`build/`、`coverage/`、`__pycache__/`、`.mypy_cache/`、`.ruff_cache/`、`.pytest_cache/`、`playwright-report/`、`test-results/`、`*.tsbuildinfo`、`.env`（写在 SDD 脚手架块之外） |

—— 来源：Agent 自定 —— 依据：arch.md §9（必须排除与建议排除）；sdd-standard §6.9。

**D18 基线回填的范围（任务 7.1，须基线维护人评审）** —— 备选：只改「落地状态」一格 —— 理由：「常用命令」要成为真实可用的契约，需要写清各命令的实际含义。改动清单：
- docs/baseline/arch.md §2：「落地状态」改为「已落地」并写明验证它的 commit 与日期；`make dev`、`make e2e` 两行按 D5、D6 的批准结果改写（`make dev` 去掉 SQS 模拟、MinIO、worker 与邮件捕获工具，注明验证码邮件由后端打印到终端、只在 `APP_ENV=local` 时允许、生产拒绝启动；`make e2e` 注明站点由 Playwright `webServer` 起；这两处与「由首个用到它们的 change 加入」的说明都写成约定，由对应 change 实现）；新增「单个测试的运行方式」（后端 `cd apps/api && uv run pytest <路径或路径::测试名>`；站点 `pnpm --dir apps/web exec vitest run <路径>`；端到端 `make e2e E2E_ARGS="e2e/<文件>.spec.ts"`）与「本地环境前置」（Docker 运行时、Node 26、pnpm 12、uv、GNU Make ≥ 3.81）；删除「启动类 change 完成并验证…」那段已完成的约定，保留对 `chore-bootstrap-infra` 的说明。
- docs/baseline/arch.md §3：目录示例补 `apps/api/app/` 根下的 `main.py`、`router.py`、`models.py`，以及 `scripts/`。
- docs/baseline/design.md 遗留事项：「令牌文件尚未创建」改为已创建及其位置。
- docs/baseline/README.md「当前状态」段：改成现状（命令已落地）。
- README.md：补「本地开发」步骤（前置工具、`make dev`、`make check`、端口覆盖）。
- 改动提交后基线修订号会变，进行中的两个下游 change 在 apply 前需要对比 `x-baseline-rev`（sdd-standard §1）；它们本来就要用 `/openspec-update-change` 替换占位符。

—— 来源：回填本身人确认（owner 指示，2026-12-15）；具体改写 Agent 自定 —— 依据：arch.md §2 落地状态说明、sdd-standard §1。

**D19（写 plan 时新增）plan 阶段的实现细节决定** —— 这些是上面各条没有写死、写 plan 时必须定下的接缝，全部在 plan.md 对应 Task 的 Interfaces 与 GREEN 里落地 —— 来源：原为 Agent 自定，已人确认（owner，2026-12-15，G1）—— 依据：arch.md §2、§3、§4、§5；sdd-standard §3.5。
- **任务划分**：tasks.md 14 条合并为 10 个 Task（2.1 与 2.2、3.2 与 3.3、4.1 与 4.2、7.1 与 7.2 各合一个），正好在 sdd-standard §2 的上限 10；不再合并，否则 Task 2 与 Task 8 过大。
- **后端**：探针路由放 `apps/api/app/probes.py`，`router.py` 只留 `api_v1`；`create_session_factory(settings)` 内部建引擎，释放用 `dispose_session_factory(factory)`（取 `factory.kw["bind"]`），`lifespan` 把工厂放进 `app.state`；Alembic 的连接串优先取显式配置（测试用），否则取 `Settings`，基线迁移的版本号固定为 `0001`、文件名带日期前缀；`tests/`、`tests/unit/`、`tests/integration/` 都带 `__init__.py`，使夹具可被导入。
- **集成夹具**：清表时的表名取自 `pg_tables`（`public` 模式，排除 `alembic_version`），用方言的标识符引用，该行带 `# noqa: S608` 与原因；用会话级的 `fixture_probe` 探针表证明「清表」与「会话依赖不自动提交」，探针表不进迁移；`alembic check` 在容器里另建的 `migration_check` 库上跑，不被探针表干扰；迁移相关测试写成同步函数，因为 `env.py` 内部用 `asyncio.run`。
- **站点测试**：ESLint 规则用 ESLint API 的 `lintText` 在 Vitest 里检查代码片段，片段只是字符串，不产生违规文件，取代 tasks.md 3.1 原先写的「样例不入库」（tasks.md 3.1 已同步）；新增「样式文件不写死颜色与像素字号」的测试守住基线 §2.1 的「禁止写死」；对比度函数 `contrast.ts` 放在 `src/styles/`。
- **compose 与镜像**：`POSTGRES_IMAGE` 常量在集成夹具里定值，compose 用同一个 tag，由 `test_compose_consistency.py`（正则读取，不依赖 Docker）守住；uv 镜像固定 `ghcr.io/astral-sh/uv:0.13.15`（2026-12-15 GitHub 最新发布）。
- **端到端**：冒烟用例 `compose栈__能读到API容器的输出` 以输出含 `startup complete`（uvicorn 的启动完成日志）为准；用变异检查（临时改 `lang`）确认一开始就通过的用例会失败。
- **CI**：Actions 引用主版本号，与 `sdd-check.yml` 一致：`actions/checkout@v7`、`actions/setup-node@v7`、`pnpm/action-setup@v6`、`astral-sh/setup-uv@v10`、`actions/upload-artifact@v7`（2026-12-15 查询 GitHub 最新发布）；gitleaks 固定 v8.30.1，校验和写死在工作流里，`security` job 扫描 git 历史（`fetch-depth: 0`）；`actionlint` 固定 v1.7.12，只在本地使用。
- **安装步骤**：不新增 `make setup` 之类基线之外的目标；首次安装命令写进根 README，CI 里显式运行。

**D20（apply 阶段）Agent 自定的决定** —— 以下条目是 apply 阶段未经 owner 逐条确认、由 Agent 自主做出的接缝决策；按 CLAUDE.md 规则 9 要求如实列出，以文件为准 —— 来源：Agent 自定 —— 依据：各条下注明。

| # | 决定 | 理由 | 代价/回退 |
|---|---|---|---|
| D20.1 | 每个 Task 的提交附带 verification.md 的原始证据 | 保持树干干净、证据与提交绑定 | 多一个文件进每个提交 |
| D20.2 | 宿主 PostgreSQL 占 5432，本机验证一律 `POSTGRES_PORT=5433`；Makefile 与 `scripts/dev.sh` 的 `DATABASE_URL` 由 `POSTGRES_PORT` 派生 | 不动 owner 的服务 | 本机默认 `make dev` 会端口冲突，README 写明覆盖方式 |
| D20.3 | `apps/web` 的 ESLint ignores、`.prettierignore`、Vitest exclude、tsconfig exclude 都显式列出 `.worktrees`/`.superpowers`/`.sdd`/`.claude`/`.agents` | D17 要求显式 | 无 |
| D20.4 | Vitest 的 `@` 别名用 `resolve.alias` 配置 | 不加依赖 | 无 |
| D20.5 | gitleaks、actionlint 的固定版本二进制下载到 `.superpowers/tools`（git 忽略），用发布页校验和验证 | 本机没装、不做系统级安装 | 工具目录是临时的 |
| D20.6 | 「落地状态」写验证它的提交 SHA 时，取 `make check` 与 `make e2e` 通过的最后一个提交 | 文档提交不能写自己的 SHA | — |
| D20.7 | `apps/web/next-env.d.ts` 不入库并加入 `.gitignore`（推翻先前的临时裁定） | `next dev` 与 `next build` 会来回改写它，入库会让 `make dev` 后工作区变脏；任务 4 的实验与干净克隆都证明没有它 `tsc --noEmit` 也通过 | 若以后类型检查依赖它，需改回入库或在 typecheck 前生成 |
| D20.8 | `apps/web/next.config.ts` 设 `agentRules: false` 与 `experimental.agentUpgrade: false` | Next 16.5 的 `next dev` 会在项目里生成写给 AI agent 的 AGENTS.md，来自第三方依赖而非 owner；本仓库的 agent 指引只由 CLAUDE.md 管理 | 升级 Next 后要确认这两个选项仍有效 |
| D20.9 | `env.sh`（本地会话脚本，不入库）：取消 `UV_NATIVE_TLS`、改用 `UV_SYSTEM_CERTS=1`，为 Colima 导出 `DOCKER_HOST` 与 `TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE` | docker CLI 用 Colima context，但 docker SDK（testcontainers）忽略 context，`/var/run/docker.sock` 指向未运行的 Docker Desktop | 在此机器上 `make test` 需要 `DOCKER_HOST`，README 前置条件里写明 |
| D20.10 | 依赖逐个记录体积（`du -skL`，仅该包自身）与许可证 | plan 与 arch.md §7 要求 | — |
| D20.11 | Task 9（CI、gitleaks）先于 Task 6–8 执行 | 环境阻塞下 Task 9 不需要拉镜像 | 最终树上要重跑 gitleaks |
| D20.12 | 用 `pnpm overrides` 修补 `@hey-api/openapi-ts@0.99.0` 传递依赖的已知漏洞；`apps/web/pnpm-workspace.yaml` 只放 `overrides`（不含 `packages:`，不构成根 workspace，仍符合 D2） | 生成器 0.99.0 已是最新版，D11 要求精确锁版本，`pnpm audit --audit-level=high` 要保持干净 | openapi-ts 自带修复后应删除这些 overrides |
| D20.13 | `.gitleaks.toml` 对文档里的存根令牌只放行确切字面量；不放行任何路径 | 路径放行会让整个 `openspec/` 失去扫描 | 以后证据里不要再写形似密钥的字符串 |
| D20.14 | 离线验证模式：Docker VM 不信任企业 TLS CA，镜像拉取/构建类命令失败；离线能验证的照常验证，其余如实记录，对应任务不勾选 | 见任务笔记 | 已解除：owner 在 VM 里装好根证书后，2026-12-18 全部补跑通过（见 verification.md「待补跑执行记录」） |
| D20.15 | `test_compose__api与migrate设置APP_ENV为local` 逐服务断言；operationId 测试只用公开接口；`lint-rules.test.ts` 放宽超时 | 各见对应 Task 的 verification.md | — |
| D20.16 | Makefile `.DEFAULT_GOAL := check`；开发用 API 绑定 `127.0.0.1`；`scripts/dev.sh` 用 `set -m` 让后台作业成为独立进程组 | arch.md §2「绿灯 = make check」；本地开发安全；进程组独立才能正确 Ctrl-C | — |
| D20.17 | `scripts/e2e.sh` 的 trap 用 `trap '_teardown' EXIT` + `exit 130/143` 写法，拆栈失败打印警告但不覆盖退出码；`reuseExistingServer: false`（信号转发的最终做法见 D20.21） | 避免本地误用旧站点 | — |
| D20.18 | PostgreSQL 取 `postgres:18.7`（apply 时 Docker Hub 最新 18.x 小版本，实现者最初取了 18.4，经评审改正）；compose 顶层 `name: curryxu` | 不用 latest；项目名与卷名不依赖 worktree 目录名 | — |
| D20.19 | `.gitleaks.toml`、`ci.yml` 等 Task 9 产物在最终的树上重跑 gitleaks | — | — |
| D20.20 | 整分支评审（无 Critical/Important）之后只修一轮、只修便宜且涉及下游接口的次要项：日志 `timestamp` 字段改为单一来源（ISO-8601 带时区）并加原始行断言、`alembic.ini` 的 `file_template` 加 `%%(rev)s`（不改已存在的基线迁移文件名）、令牌测试里与背景无关的断言移出循环、`check-api-contract.sh` 的显示辅助改用 `grep -F`；其余次要项选择不改：`e2e.sh` 里重复安装 Chromium、`.gitattributes` 只管 `*.sh`、CI 不加依赖缓存、`apps/web` 开发依赖的 `^` 范围（锁文件固定）、`z-index: 999`、浮动的 `python:3.14-slim`（plan 指定）、`start_postgres` 的宽泛 `except`、`_service_block` 不去 CR | 这几项直接影响下游 change 要依赖的接口（日志格式、迁移文件名）；其余无行为影响，或无法在本机验证（CI 缓存） | 不改的项由 owner 决定是否返工（owner 2026-12-18 决定：Minor 项不返工，留待以后）；`_db_engine` 夹具经 `-W error::ResourceWarning` 实测无警告，故未改 |
| D20.21 | `scripts/e2e.sh` 把收到的 INT/TERM 一律以 SIGINT 转发给当前步骤的进程组，等待最多 30 秒后再 SIGKILL；每个步骤作为后台作业运行（`set -m`、标准输入取自 `/dev/null`），主脚本用 `wait` 等待，使 trap 立即生效；EXIT trap 仍只做一次拆栈 | 补跑时在真实栈上发现：Playwright 1.66 只在 SIGINT 时优雅关闭它启动的、独立进程组的 Web 服务；SIGTERM 下 Playwright 直接退出，`next start` 成为孤儿并占住 3100，下一次 `make e2e` 被挡住，违反 plan 的 Review Focus #3。前台命令运行时 bash 的 TERM trap 也会被推迟 | 脚本更复杂；若 Playwright 以后给 Web 服务加上 SIGTERM 处理，这层转发可以简化。修复前后的复现与对比见 verification.md「e2e.sh 信号修复验证」 |
| D20.22 | owner 2026-12-18 要求合并前修 verify 的两条 SUGGESTION，做法（Agent 自定）：① 新增 `scripts/check-toolchain.sh`，Makefile 里用到 Node 或 pnpm 的目标（`check`、`test`、`typecheck`、`lint`、`build`、`dev`、`api-client`、`api-contract`、`e2e`）依赖内部目标 `_toolchain`，版本不符时在运行任何工具之前把当前版本、要求的版本、要求的来源文件与修复办法一并打印到 stderr，退出 1；`migrate` 只用 uv，不检查。要求取自 `.node-version`（Node 主版本 ≥，与 `engines` 的 `>=26` 一致）和 `apps/web/package.json` 的 `packageManager`（pnpm 主版本必须相等），用 `sed`/`tr` 解析而不是 node（node 可能正是缺失或过旧的那个）；不检查次版本与补丁版本；`pnpm --version` 在仓库根目录取，那里没有 `package.json`，得到的是已安装 pnpm 自己的版本；要求来源读不出版本时报错而不是放行。② `.gitleaks.toml` 三个放行字面量各自带中文说明（是什么、出自哪里、为什么要精确放行），去掉过时的行号；放行的字面量与范围不变。两处都先写测试并看到失败再实现：`apps/api/tests/unit/test_check_toolchain.py`、`test_gitleaks_config.py` | 旧行为：Node 16 / pnpm 6 下 `next build` 以 ELIFECYCLE 失败，看不出原因，还会留下 `.pnpm-debug.log`；要求只读现有的钉版本文件，没有第二份要同步的拷贝；注释里的行号会随文件修改过时，而这条放行本身仍然需要（字面量留在 verification.md 与提交 `cb237c6` 的历史里） | 若某个版本的 pnpm 会按 `packageManager` 自动切换版本，本检查仍会拒绝主版本不同的安装（偏保守；本机没有验证 pnpm 的切换行为），报错里给了 `npm install -g pnpm@12`；要放宽只需改 `check-toolchain.sh` 里的比较。CI 的 `setup-node` 与 `pnpm/action-setup` 读的正是这两个文件，预期通过，真实结果要等 PR 上的 CI。verification.md 里记录当时情况的旧证据文字（含「第 932 行」「第 32 行」）按当时的状态保留，不回改 |
| D20.23 | PR #1 第一次真实运行里 `check`、`e2e`、`security` 都在「Set up job」失败（`astral-sh/setup-uv@v10` 标签不存在）；把 `ci.yml` 里三处 `setup-uv@v10` 改成确实存在的完整标签 `v10.4.2`，其余四个 action 的标签逐个核对过、不改（Agent 自定） | setup-uv 只发布完整版本号的标签，没有浮动的 `v10`；用 `gh api` 逐个核对过每个 action 的标签存在 | 固定到具体小版本后，setup-uv 以后的升级要手动改 `ci.yml`；`actionlint` 不检查标签是否存在，以后改动 action 版本时需要用 `gh api repos/<owner>/<repo>/git/ref/tags/<tag>` 之类的办法核对。证据见 verification.md「PR 上 CI 的第一次真实运行」 |

**apply 时订正（D14，页面外壳）**：design.md D14 写「`apps/web/src/app/page.tsx`（唯一的 `h1`「curryxu」与一句说明，全部引用令牌）」。实现时 `h1` 文字仍为「curryxu」，说明文字为「curry 的个人博客」，均引用令牌变量，无偏离。

**apply 时订正（D18，落地状态）**：apply 阶段（2026-12-17）因 Docker VM 无法拉取镜像，`make check` 的镜像构建与 `make e2e` 无法完成，当时 arch.md 只写了中间状态（D20.14）；依据设计批注「仅在 `make check` 与 `make e2e` 通过之后改为「已落地」」（D20.6），2026-12-18 Docker VM 恢复后补跑，两条命令在提交 `9a4f8e2` 与干净克隆上通过，才把该格改为「已落地」。

**占位符交接表修订**：design.md 交接表项 #2（`apps/web/next-env.d.ts` 被提及）：D20.7 决定该文件不入库。对交接表本身无影响（`next-env.d.ts` 不是任何占位符的值）。design.md 交接表项 #21（`COMPOSE_API_BASE_URL`）：e2e 的 `API_BASE_URL` 值为 `http://localhost:8100/api/v1`（由 `scripts/e2e.sh` 中的 `API_PORT=8100` 派生），与设计一致。

### 新增依赖清单（arch.md §7：用途、许可证、体积）

许可证为 2026-12-15 查询所得；标「apply 时核对」的未查到。体积在 apply 时测量，写入 verification.md。

| 依赖 | 用途 | 许可证 |
|---|---|---|
| fastapi、uvicorn、pydantic-settings | 后端框架、服务器、配置 | MIT、BSD-3-Clause、MIT |
| sqlalchemy（asyncio）、psycopg（binary）、alembic | ORM、PostgreSQL 驱动、迁移 | MIT、LGPL-3.0-only（arch.md 指定，作为未修改的库使用）、MIT |
| python-json-logger | JSON 日志 | BSD-2-Clause |
| pytest、pytest-asyncio、testcontainers、httpx | 后端测试 | MIT、Apache-2.0、Apache-2.0、BSD-3-Clause |
| mypy、ruff、pip-audit（开发） | 类型、lint、依赖审计 | MIT、MIT、apply 时核对 |
| next、react、react-dom | 站点框架 | MIT |
| @hey-api/openapi-ts（开发） | 生成接口客户端 | MIT |
| typescript、eslint（9.x）、eslint-config-next、prettier（开发） | 类型、lint、格式 | apply 时核对、MIT、apply 时核对、MIT |
| vitest、@testing-library/react、@testing-library/jest-dom、jsdom（开发） | 站点单元与组件测试 | MIT |
| @playwright/test（开发） | 端到端 | Apache-2.0 |
| @axe-core/playwright（开发） | 可访问性自动检查 | MPL-2.0（文件级弱 copyleft；只作开发依赖使用，不随站点发布） |
| 容器镜像：postgres、python:3.14-slim | 本地依赖与后端镜像 | 镜像许可以各自上游为准，apply 时核对 |

### 占位符交接表

「状态」：✅ 本 change 交付真实值；◐ 交付约定或一部分，其余由指明的 change 完成；✗ 不属于本 change。这里是设计值，apply 完成后逐项以 verification.md 的实测记录为准，下游 change 用 `/openspec-update-change` 替换占位符。

| # | 占位符 | 所属 change | 本 change 交付的真实值 | 状态 |
|---|---|---|---|---|
| 1 | `<API_TEST_CMD>` | auth-api | `cd apps/api && uv run pytest <路径>`，或 `<路径>::<测试名>`；全量用 `make test` | ✅ |
| 2 | `<API_APP_FACTORY>` | auth-api | `apps/api/app/main.py` 的 `create_app(settings=None)`（uvicorn：`app.main:create_app --factory`）；路由挂在 `apps/api/app/router.py` 的 `api_v1`（前缀 `/api/v1`） | ✅ |
| 3 | `<DB_BASE_MODEL>` | auth-api | `apps/api/app/core/db/base.py`：`Base` 与 `TimestampMixin`（`created_at`、`updated_at`）；新模型模块要在 `apps/api/app/models.py` 加一行 import | ✅ |
| 4 | `<DB_SESSION_DEP>` | auth-api | `apps/api/app/core/db/session.py`：依赖 `get_session`（产出 `AsyncSession`，不自动提交）；工厂 `create_session_factory(settings)` 返回 `async_sessionmaker[AsyncSession]`，存于 `app.state.session_factory` | ✅ |
| 5 | `<PG_TEST_FIXTURE>` | auth-api | `apps/api/tests/integration/conftest.py`：`postgres_url`（session 级，testcontainers + `alembic upgrade head`）、`db_session`、`client`、自动清表；无 Docker 时失败 | ✅ |
| 6 | `<ALEMBIC_REVISION_CMD>` | auth-api | `cd apps/api && uv run alembic revision --autogenerate -m "<说明>"` | ✅ |
| 7 | `<ALEMBIC_VERSIONS_DIR>` | auth-api | `apps/api/alembic/versions/`（含一个空基线迁移） | ✅ |
| 8 | `<SETTINGS_MODULE>` | auth-api | `apps/api/app/core/config.py`：`Settings`、`get_settings()`；现有字段 `APP_ENV`（`local` \| `production`，缺省 `production`）、`DATABASE_URL`（必填）、`LOG_LEVEL`；属性 `is_production`。下游加的配置项（如 `MAIL_BACKEND`）及其校验器也放在这个类里 | ✅ |
| 9 | `<LOGGING_SETUP>` | auth-api | `apps/api/app/core/logging.py`：`setup_logging(settings)`，根 logger 上一个 stdout 的 JSON handler，脱敏过滤器挂在它上面；`create_app` 里调用 | ✅ |
| 10 | `<API_ADD_DEP_CMD>` | auth-api | `cd apps/api && uv add <包>`（开发依赖加 `--dev`）；锁文件 `apps/api/uv.lock` | ✅ |
| 11 | `<API_CLIENT_DIR>` | auth-api | `apps/web/src/lib/api-client/`（生成并入库）；契约文件 `apps/api/openapi.json`；命令 `make api-client` | ✅ |
| 12 | `<MAIL_CAPTURE_ENDPOINT>` | auth-api | **占位符作废：本地没有邮件捕获端点**（owner 2026-12-15 决定，D6）。本 change 交付的替代：运行模式 `APP_ENV`（`local` \| `production`，缺省 `production`；compose 的 `api`、`make dev`、`make e2e` 都设 `local`）。`ConsoleEmailSender`（写 stderr，不经 `logging`）、`MAIL_BACKEND`（`ses` 缺省 \| `console`）、「生产加 console 拒绝启动」的校验由 auth-api 实现（D6 (b)(c)）；它的 plan 里「本地把 `ses_endpoint_url` 指向捕获端点」一步取消 | ◐ |
| 13 | `<WEB_TEST_FILE_CMD>` | registration-login | `pnpm --dir apps/web exec vitest run <文件或目录>` | ✅ |
| 14 | `<E2E_SPEC_CMD>` | registration-login | `make e2e E2E_ARGS="e2e/<文件>.spec.ts"`（自动起栈、跑、拆栈） | ✅ |
| 15 | `<PLAYWRIGHT_CONFIG>` | registration-login | `apps/web/playwright.config.ts`；用例在 `apps/web/e2e/`；`projects`、`webServer` 为数组，基础 project 是 `chromium`，站点端口 3100 | ✅ |
| 16 | `<NEXT_INTERCEPT_FILE>` | registration-login | `apps/web/src/proxy.ts`（Next.js 16 把 middleware 改名为 proxy，默认 Node.js 运行时，与 `app/` 同级；对照官方文档 2026-12-01 版核对）。本 change 锁定 Next 16.x，**不创建**该文件 | ◐ |
| 17 | `<HTTP_STATUS_MECHANISM>` | registration-login | **不属于本 change**：由它的 Task 6 在 apply 时对照官方文档确定。本 change 只提供可断言 HTTP 状态码的 Playwright 环境 | ✗ |
| 18 | `<SITE_HEADER_FILE>` | registration-login | `apps/web/src/components/SiteHeader.tsx`（本 change 创建：站名与「首页」），由 `apps/web/src/app/layout.tsx` 渲染 | ✅ |
| 19 | `<GENERATED_CLIENT_MODULE>` | registration-login | 导入路径 `@/lib/api-client`（入口 `apps/web/src/lib/api-client/index.ts`，别名 `@/*` → `apps/web/src/*`） | ✅ |
| 20 | `<GENERATED_CLIENT_OPS>` | registration-login | 命名规则：operationId 等于后端路由函数名，SDK 函数名是其 camelCase。本 change 生成的操作只有 `healthz`、`readyz`；那 8 个认证操作在 auth-api 合入并 `make api-client` 之后才存在 | ◐ |
| 21 | `<COMPOSE_API_BASE_URL>` | registration-login | 开发 compose：`http://localhost:8000/api/v1`；`make e2e`：`http://localhost:8100/api/v1`，经环境变量 `API_BASE_URL` 传给 Playwright | ✅ |
| 22 | `<MAIL_CATCHER_API>` | registration-login | **占位符作废：没有读取邮件的接口**（D6）。替代：验证码取自 API 的开发邮件输出。`scripts/e2e.sh` 向 Playwright 传 `E2E_COMPOSE_PROJECT`（`curryxu-e2e`）、`E2E_COMPOSE_FILE`（`docker-compose.yml` 的绝对路径）、`E2E_API_SERVICE`（`api`）；读取命令 `docker compose -p "$E2E_COMPOSE_PROJECT" -f "$E2E_COMPOSE_FILE" logs --no-color --no-log-prefix "$E2E_API_SERVICE"`（任务 6.1 实跑验证）。**邮件块的格式与从正文取 6 位验证码的方法不在本 change**（auth-api 的 `ConsoleEmailSender` 与邮件模板，D6 (e)） | ◐ |

合计：✅ 17 个，◐ 4 个（12、16、20、22），✗ 1 个（17）。

### 下游 change 因 D6 要改的地方（只列出，本 change 不改它们）

行号取自 2026-12-15 两个 worktree 里的检出，仅供定位；改动都经 `/openspec-update-change`，改完两个 change 各自重新过 G1。站点本身的代码不受影响：站点只经后端接口发码，不接触邮件。

**add-account-auth-api**（`.worktrees/add-account-auth-api/openspec/changes/add-account-auth-api/`）：

| 位置 | 要改什么 |
|---|---|
| plan.md 第 32 行，占位符 `<MAIL_CAPTURE_ENDPOINT>` | 删除这个占位符（没有端点）；「若是 SMTP，Task 3 之后要补一个 SMTP 适配器」一句作废，不补 SMTP 适配器 |
| plan.md Task 3（第 191 至 225 行）与 Global Constraints「邮件」一条（第 69 行） | 新增 `app/core/email/console.py`（`ConsoleEmailSender(stream)`，写 stderr，不经 `logging`，输出块格式见 D6 (e)）；`<SETTINGS_MODULE>` 新增 `mail_backend`（`ses` 缺省 \| `console`）与「`APP_ENV=production` 且 `console` 即失败」的 `model_validator`；`get_email_sender` 按 `mail_backend` 选实现；RED 加三个测试（console 把收件人、主题、正文写入注入的流；（production, console）启动失败；（local, console）通过）；第 216 行「本地开发把 `ses_endpoint_url` 指向 `<MAIL_CAPTURE_ENDPOINT>`」删除，`ses_endpoint_url` 配置项可一并去掉；Global Constraints 补一句「开发邮件通道不走 logging，生产禁用」 |
| plan.md Task 7（接口日志不含凭据的测试，第 385 至 387 行附近） | 加一个用例：`console` 通道开启并完成发码、注册后，日志仍不含凭据与邮箱，而注入的流里有验证码邮件（D6 (c)） |
| design.md 第 9 行、第 75 行（D7）、第 190 行（Open Questions） | 「compose 里的邮件捕获工具」「本地开发用邮件捕获工具」改为开发邮件打印；D7 补「接口日志不含凭据只管 `logging` 的输出，不含开发专用邮件通道（生产禁用）」；「邮件捕获工具的具体选型」一条关闭 |
| tasks.md 第 6 行（1.2） | Verify 加上面三个测试与日志用例的要点 |
| 由 chore-bootstrap-site 创建、它要修改的文件 | `docker-compose.yml` 的 `api` 服务、`scripts/dev.sh`（`make dev` 的 API 进程）加 `MAIL_BACKEND=console`；`migrate` 服务、`export_openapi.py` 不需要它（`MAIL_BACKEND` 缺省 `ses`） |
| tasks.md 第 24 行（部署前） | 补：基础设施把 `APP_ENV` 设为 `production`、`MAIL_BACKEND` 为 `ses` |

**add-account-registration-login**（`.worktrees/add-account-registration-login/openspec/changes/add-account-registration-login/`）：

| 位置 | 要改什么 |
|---|---|
| plan.md 第 37 行，占位符 `<MAIL_CATCHER_API>` | 改为「从 API 的开发邮件输出取验证码的方法」，值见本表第 22 行；取码的正则取决于 auth-api 定的块格式，auth-api 合入后再填 |
| plan.md 第 19 行（前置条件） | 去掉「compose 里的邮件捕获工具」 |
| plan.md Task 9（第 418 至 436 行）`smoke-real-backend.spec.ts` 与 Consumes（第 427 行） | 「从 `<MAIL_CATCHER_API>` 取出邮件里的 6 位验证码」改为：用 `E2E_COMPOSE_PROJECT`、`E2E_COMPOSE_FILE`、`E2E_API_SERVICE` 跑 `docker compose logs`，在输出里找发给该随机邮箱的最近一个邮件块并取验证码；`smoke` project 的环境变量里带上这三个变量 |
| tasks.md 第 28 行（5.1） | 「与邮件捕获工具的冒烟用例」「验证码取自捕获的邮件」改为取自 API 的开发邮件输出 |
| design.md 第 73 行（Baseline Compliance）与第 107 行（Test Strategy） | 「邮件捕获工具」改为 API 的开发邮件输出 |

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §1 技术栈与版本 | Next.js 16、React 19、Node 26 LTS、pnpm、Python 3.14、FastAPI + Pydantic v2 + Uvicorn、SQLAlchemy 2.x 异步 + psycopg 3 + Alembic、uv、PostgreSQL 18 容器（D3）；arch.md 没定的 TypeScript、ESLint 等为 Agent 自定且有依据（D3） | 否 |
| arch.md §1 AWS 服务选型、Region | 不适用：本 change 不触碰 AWS，SES 与基础设施归 `chore-bootstrap-infra` | 否 |
| arch.md §2 命令与绿灯 | `make check` = `api-contract` + `lint` + `typecheck` + `test` + `build`，其余目标齐全（D4） | 否 |
| arch.md §2 `make dev` | 起 PostgreSQL、API、站点热更新；不起 SQS 本地模拟、MinIO、worker（D5）；不起邮件捕获工具，验证码邮件由后端打印到终端（D6） | **偏离基线：arch.md §2 `make dev` 行（SQS 模拟、MinIO、worker）**，**已批准（owner，2026-12-15）**。理由：当前没有代码使用队列、对象存储或 worker，由首个用到它们的 change 加入。<br>**偏离基线：arch.md §2 `make dev` 行（邮件捕获工具）**，**已批准（owner，2026-12-15）**。理由：本地只需看见验证码，打印通道足够；约束是只在 `APP_ENV=local` 启用、生产拒绝启动（D6） |
| arch.md §2 `make e2e` | Playwright 对 compose 里的 API、数据库运行；站点由 `webServer` 起，不在 compose（D5、D15）；验证码从 API 容器的输出读取（D6 (d)） | **偏离基线：arch.md §2 `make e2e` 行**，**已批准（owner，2026-12-15）**。理由：web 容器镜像归基础设施 change；下游需按 project 起多份站点 |
| arch.md §2 接口契约一致性检查 | `make check` 里重新生成并比较前后，有变化即失败（D11） | 否（对带未提交改动的工作区比基线字面更准确，在干净检出上等价） |
| arch.md §2 测试不得访问真实 AWS 与外部服务 | 测试只用容器里的 PostgreSQL；本 change 没有邮件调用，邮件的自动测试用假实现由 auth-api 提供（D6）；e2e 冒烟用 `local` 模式下的打印通道，不访问任何外部服务 | 否 |
| prod.md BR-9、arch.md §4 日志脱敏 | 开发专用的邮件输出含验证码与收件邮箱，但它不是日志：不经 `logging`、不经脱敏过滤器，只在 `APP_ENV=local` 且 `MAIL_BACKEND=console` 时存在，生产模式拒绝启动；接口日志本身不受影响（D6 (b)(c)） | 否。依赖一处**界定**：把开发邮件通道界定为「发送通道」而非「接口日志」；该界定已由 owner 在 G1 确认（人确认，owner，2026-12-15），因此不构成对 BR-9 的偏离 |
| arch.md §2 落地状态 | 任务 7.1 回填为「已落地」（D18），须在命令都实测通过之后 | 否 |
| arch.md §3 目录 | `apps/web`、`apps/api`、`docker-compose.yml`、`Makefile`；另有 `scripts/`（arch.md §5 产物检查的位置）；`infra/` 不建（基础设施 change） | 否 |
| arch.md §3 后端分层与依赖方向 | 只有 `core/` 的 `config`、`logging`、`db`；content、tools 不建，依赖方向暂无可违反处；自动检查推迟（Open Questions） | 否 |
| arch.md §3 routers 不访问数据库、repositories 是唯一发 SQL 处 | `/readyz` 的连通检查放在 `core/db/health.py`，router 只调用；该文件视为探针专用的数据访问处（D7） | 否 |
| arch.md §3 接口约定 | 业务接口前缀 `/api/v1/`（`router.py`）；探针在根路径（arch.md §8）；`/readyz` 失败用 problem+json；探针响应 `Cache-Control: no-store`；分页、长任务、鉴权不适用 | 否 |
| arch.md §3 数据库约定 | `snake_case`、`timestamptz`、`created_at` / `updated_at` 混入类、Alembic、空基线迁移、向前兼容由下游遵守；`alembic check` 守住模型与迁移一致（D8） | 否 |
| arch.md §3 个人数据强制规则 | 不适用：没有任何个人数据表 | 否 |
| arch.md §4 Python | ruff（含 print、字符串拼接 SQL、异步阻塞的规则）、mypy strict、配置只来自环境变量并校验、探针的数据库检查带超时、结构化 JSON 日志（D7、D8、D10）；领域异常与脱敏过滤器的落点在 add-account-auth-api | 否 |
| arch.md §4 TypeScript / React | strict、禁 `any`、`jsx-a11y` 与 `react-hooks`、禁 `react/no-danger`、`src/lib/` 之外禁用 `fetch`（D12） | 否 |
| arch.md §4 通用 | 依赖用锁文件固定；Docker 基础镜像用具体 tag，不用 `latest`；注释只写为什么 | 否 |
| arch.md §5 测试分层 | 后端单元与集成、站点 Vitest、Playwright 与 axe、产物检查（契约脚本）、安全扫描（CI）都落位；Lighthouse CI 不在本 change | 否（Lighthouse 是「发布前」项，随首个内容 change） |
| arch.md §5 可追溯、权限与隔离必测 | 不适用：本 change 没有 Scenario，也没有权限或个人数据；测试名用 `test_<对象>__<情形>` | 否 |
| arch.md §5 不 mock 数据库 | 涉及数据库的测试都连容器里的真实 PostgreSQL（D9） | 否 |
| arch.md §6 NFR | 不适用：没有内容页与业务接口，首屏 JS 体积、LCP、接口时延等预算检查随首个内容 change | 否 |
| arch.md §7 安全与隐私 | 不开放 CORS；无账号、Cookie、第三方统计脚本；依赖的用途与许可证见 Decisions 末尾的「新增依赖清单」；compose 的本地口令只对应本地容器，不对应任何真实环境 | 否 |
| arch.md §8 发布、日志、健康检查 | CI 里 PR 必须过 `make check`（D16）；JSON 日志；`/healthz`、`/readyz`；镜像推送与部署、告警归基础设施 change | 否 |
| arch.md §9 工具链排除项 | 逐工具落实（D17） | 否 |
| arch.md §10 影响清单追加项 | proposal 的 Impact 已逐项回答：迁移（空基线）、契约（新增探针，非破坏）、基础设施（无）、AWS 成本（无）、任务与队列（无）、依赖（本 design 的清单） | 否 |
| design.md 基线 §2 令牌 | `tokens.css` 来自 fork，覆盖项逐项落实，对比度与令牌契约有自动测试，不提供主题切换（D13） | 否 |
| design.md 基线 §3 字体与排版 | 系统无衬线栈带中文回退；不加载网络字体与字体文件；字号用 rem；中文标题不用等宽 | 否 |
| design.md 基线 §5、§7、§8 组件、可访问性、响应式 | 首页与页眉：`lang="zh-CN"`、「跳到正文」、唯一的 `h1`、地标、链接下划线、焦点环、目标尺寸；320px 无横向滚动；axe 无 serious / critical（D14、D15） | 否 |
| design.md 基线 §6 状态（404 / 5xx、空与错误状态） | 不适用：没有任何需求涉及这些状态；Next 默认 404 页仍是英文，由 `site-shell` 类 change 替换（Risks） | 否 |
| design.md 基线 §9 文案 | 简体中文，无感叹号与表情 | 否 |
| prod.md BR-1 至 BR-12、§8 AC-1 至 AC-6 | 不适用：没有内容、账号、外部集成、成本功能或列表页 | 否 |
| sdd-standard §2 规模上限 | tasks 14 条（上限 15）、plan 10 个 Task（上限 10，D19）、0 个 capability（上限 3） | 否 |

## Risks / Trade-offs

- [本机缺 Docker 运行时、Node 26、pnpm 12、uv，Python 与 Make 版本偏旧，apply 在本机跑不了 `make check` 与 e2e] → apply 前 owner 安装 Docker 运行时（Docker Desktop、OrbStack 或 Colima）、Node 26、pnpm 12（corepack）、uv（由它安装 Python 3.14）；Makefile 保持 Make 3.81 兼容，不要求升级 Make；回填的 arch.md「本地环境前置」写明这些。没装好就不要开始 apply，否则 TDD 的「确认测试按预期失败」无法执行。
- [规模贴着上限：tasks 14 / 15，plan 正好 10 个 Task（上限 10）] → apply 时若发现需要超过 10 个 Task，按 sdd-standard §2 拆分：后端骨架（任务 1、2）与其余部分分成两个 change。
- [`@hey-api/openapi-ts` 未到 1.0，升级可能改变生成物] → 精确锁版本，升级单独走 PR；`make api-contract` 会把任何变化显示出来；备选 `openapi-typescript` 已在 D11 记录。
- [TypeScript 6.0 与 ESLint 9 是受 peer 约束的取舍，不是最新] → 生态跟上（`eslint-config-next`、`jsx-a11y` 放宽 peer）后升级走 PR，D3 已写明原因。
- [pnpm 12 的行为未实测，例如默认不执行依赖的构建脚本需要显式批准（pnpm 10 起如此）] → apply 时按 pnpm 12 的实际机制配置，结果记入 verification.md。
- [开发邮件打印会把验证码与收件邮箱写到终端与容器日志；若带着它上线，等于把凭据写进生产输出] → 只在 `APP_ENV=local` 且 `MAIL_BACKEND=console` 时存在；`APP_ENV` 缺省按 `production`，生产部署漏设也只会失败；「production 加 console」由 `Settings` 校验器拒绝启动，守卫及其测试在 auth-api（D6 (b)）。剩余风险是「生产误设 `APP_ENV=local` 并设 `MAIL_BACKEND=console`」，由基础设施 change 的部署配置与上线检查覆盖，本 change 不覆盖。
- [本 change 先于 auth-api 合入，此时守卫还没有被守的对象，只有 `APP_ENV` 的取值测试] → 守卫的完整测试由 auth-api 承担，其 plan 里要有对应用例（D6 (b)、下游改动表）；`gate-apply` 检查占位符，不检查这一点，评审 auth-api 的 G1 时要核对。
- [e2e 的冒烟用例要读 API 容器日志，依赖宿主机的 `docker` 命令与 auth-api 定的输出格式] → `make e2e` 本来就要求 Docker，不新增前置；读取命令在任务 6.1 实跑验证；输出格式由 auth-api 定并有测试；若日后嫌读日志脆弱，可改成输出块同时写文件（D6 (d)），不影响本 change。
- [生产的 SES 路径不被本地与 e2e 覆盖] → auth-api 用假 SES 客户端做单元测试；基础设施 change 之后在 SES 沙箱里手测真实发信。
- [e2e 只跑 Chromium，Firefox、WebKit 兼容性未验证（design.md 基线 §8 要求四类浏览器）] → 首个内容 change 之前决定是否扩矩阵（Open Questions）。
- [CI 工作流本地无法完整验证] → 本地 `actionlint` 做语法检查，PR 上的运行结果是最终证据，失败则回到 apply 修；该证据在合并前取得，记入 Workflow follow-up。
- [开发默认端口与本机已有服务冲突（本机装有 PostgreSQL 客户端，可能也有服务）] → 端口全部可用环境变量覆盖，README 写明；`make e2e` 用另一组端口。
- [`tokens.css` 上游含与 xAI 品牌相似的色值与字体] → 这是 design.md 基线遗留事项，对外公开前处理，不在本 change。
- [Next 默认 404 页是英文，与 `lang="zh-CN"` 不一致] → 站点尚未对外，由后续 `site-shell` 类 change 替换。

## Migration Plan

无。全新工程，没有已有的对外接口、数据格式或 URL 需要迁移。数据库只有空基线迁移，回滚方式为删除本地开发库的卷（`docker compose down -v`）；生产尚无数据库。基线文档的回填是文档变更，回滚即回退 PR。

## Test Strategy

本 change 没有 Scenario（D1）。下表按 arch.md §5 的分层说明每项交付由哪一层证明；每个任务的 Verify 见 tasks.md。

| 交付物 | 证明它的层 | 位置与方式 |
|---|---|---|
| `Settings` 缺 `DATABASE_URL` 即失败；`APP_ENV` 缺省为 `production`、取值 `local` 通过、其他值失败；日志是单行 JSON；`/healthz` 返回 200 且不碰数据库；operationId 唯一 | 后端单元 | `apps/api/tests/unit/`，`make test` |
| `/readyz` 在真实 PostgreSQL 上返回 200，数据库不可达时返回 503 与 problem+json；会话依赖不自动提交；Alembic 升级到 head 后 `alembic check` 无差异；清表夹具使测试互不可见 | 后端集成 | `apps/api/tests/integration/`，testcontainers PostgreSQL 18 |
| 令牌契约（令牌齐全、对比度、rem）；`SiteHeader` 的地标与链接；ESLint 规则（`any`、`fetch`、`no-danger`）生效 | 前端单元与组件 | `apps/web/src/**/*.test.ts(x)`，Vitest；ESLint 规则用 ESLint API 的 `lintText` 对违规代码片段报错来证明（D19），片段只是字符串，不产生违规文件 |
| 首页 200、唯一 `h1`、`lang`、跳到正文、320px 无横向滚动、axe 无 serious / critical；compose 栈里 `/readyz` 可达，且 D6 (d) 的读取命令能读到 API 容器的输出 | 端到端与可访问性 | `apps/web/e2e/`，`make e2e` |
| OpenAPI 与生成客户端一致；生成器输出确定 | 产物检查 | `scripts/check-api-contract.sh`；验证：加一个路由不重新生成则失败，重新生成后通过，连续生成两次无差异；证据记入 verification.md |
| Makefile 各目标与 `scripts/*.sh` | 命令实跑 | 每个目标逐个运行并记录命令与输出；`make -n` 在本机 Make 3.81 下解析通过 |
| CI 工作流 | 工作流运行 | 本地 `actionlint`；PR 上三个 job 通过 |
| 依赖漏洞与密钥泄漏 | 安全 | CI 的 `security` job；本地可先跑 `pip-audit`、`pnpm audit`、gitleaks |

纯配置与纯文档项（Dockerfile 与 compose、Makefile、CI、基线回填）不走先写失败测试的 TDD，依 sdd-standard §4 的例外，改用「命令实跑并记录输出」作为替代验证，plan 阶段逐项写明。

## Open Questions

- 模块依赖方向与前端 `features` 边界的自动检查（后端 `import-linter`、前端受限路径规则、令牌写死色值的 stylelint 检查）何时加：建议在首个同时存在 content 与 tools 模块的 change 之前。不影响本 change 的 specs、方案或任务。
- worker、SQS 本地模拟、MinIO 进入 compose 的时机：首个使用它们的 change，同步改 arch.md §2 的 `make dev` 行。
- e2e 冒烟里读取开发邮件输出的方式：owner 已确认从容器日志读取（`docker compose logs`，D6 (d)，人确认，owner，2026-12-15）；邮件块的格式与取码方法由 auth-api 与 registration-login 在各自的 `/openspec-update-change` 里确定，是否让 `ConsoleEmailSender` 另写文件作备选也在那时再定，不影响本 change。
- `MAIL_BACKEND` 缺省值：owner 已确认缺省 `ses`（D6 (b)，人确认，owner，2026-12-15），由 auth-api 落实。
- web 容器镜像、ECR 推送与部署：`chore-bootstrap-infra`。
- Firefox 与 WebKit 加入 e2e 的时机：首个内容 change 之前决定。
- Lighthouse CI 与首屏 JS 体积预算：首个有内容页的 change。
