# Tasks

<!-- 本 change 声明 skip_specs，没有需求名，所以 Req 写所依据的基线条款（design.md D1）。 -->

## 1. 后端工程与应用外壳

- [x] 1.1 建立 apps/api 的 uv 工程（Python 3.14、ruff、mypy strict、pytest 配置、排除目录），实现 `create_app`、`Settings`（含运行模式 `APP_ENV`）、JSON 日志与 `/healthz`（Req: arch.md §1、§4、§8、§9；design.md D6 (a)；Verify: `cd apps/api && uv run pytest tests/unit` 通过，含「缺 DATABASE_URL 启动失败」「APP_ENV 缺省为 production、local 通过、其他值启动失败」「日志为单行 JSON」「/healthz 返回 200 且带 no-store、不连数据库」四个单元测试；`uv run mypy .`、`uv run ruff check .`、`uv run ruff format --check .` 均通过）

## 2. 数据库、迁移与集成测试夹具

- [x] 2.1 实现 `Base`、`TimestampMixin`、异步会话工厂与 `get_session` 依赖，配置 Alembic 异步环境与空基线迁移，提供 testcontainers PostgreSQL 夹具（`postgres_url`、`db_session`、`client`、自动清表）（Req: arch.md §1、§3 数据库约定、§5 后端集成；Verify: 集成测试：升级到 head 后 `alembic_version` 有记录且 `alembic check` 无差异；前一个测试写入的行对后一个测试不可见；无 Docker 时失败并提示需要 Docker；单元测试：`TimestampMixin` 两列为 timestamptz 且非空、`Base` 的约束命名约定生效）
- [x] 2.2 实现 `core/db/health.py` 与 `/readyz`（Req: arch.md §3 接口约定、§8 健康检查；Verify: 集成测试：真实 PostgreSQL 上返回 200；数据库不可达时 2 秒内返回 503，`Content-Type` 为 `application/problem+json`，带 `Cache-Control: no-store`；会话依赖不自动提交：写入未提交的行，另一个连接读不到）

## 3. 前端工程、令牌与页面外壳

- [x] 3.1 建立 apps/web 工程（Next.js 16、React 19、TypeScript 6.0 strict、ESLint 9、Prettier、Vitest + Testing Library + jsdom），配置 `any`、`fetch`、`react/no-danger` 规则与排除目录（Req: arch.md §1、§4、§5、§9；Verify: `pnpm --dir apps/web exec tsc --noEmit`、`exec eslint .`、`exec prettier --check .`、`exec vitest run` 均通过；对故意违规的代码片段（`any`、组件内 `fetch`、`dangerouslySetInnerHTML`、缺 `alt` 的 `img`）ESLint 各自报错，用 ESLint API 的 `lintText` 写成 Vitest 测试，片段只是字符串、不产生违规文件，输出记入 verification.md）
- [x] 3.2 创建 `apps/web/src/styles/tokens.css`（fork 上游、落实覆盖项、带来源与 Apache-2.0 归属头）并写令牌契约测试（Req: design.md 基线 §2.1 至 §2.4、§3；Verify: Vitest 契约测试通过：基线 §2.2 的令牌齐全，各文字与边框组合在四种底色上对比度达标，字号令牌都是 rem；文件头含来源与许可证说明）
- [x] 3.3 实现根布局（`lang="zh-CN"`、跳到正文链接、`<main id="main">`）、`SiteHeader` 与占位首页（Req: design.md 基线 §5、§7、§8；arch.md §3 前端目录；Verify: Vitest + Testing Library：`SiteHeader` 有带名称的 `nav`、站名链接与「首页」链接，首页只有一个 `h1`；`pnpm --dir apps/web build` 成功）

## 4. 接口契约流水线

- [x] 4.1 后端用 `generate_unique_id_function` 令 operationId 等于路由函数名，实现 `export_openapi.py` 与 `scripts/api-client.sh`，用 `@hey-api/openapi-ts` 生成站点客户端并入库（Req: arch.md §2 `make api-client`、§3 接口约定与前端「所有后端调用经生成的客户端」；Verify: 单元测试：operationId 全局唯一且等于路由函数名；`apps/api/openapi.json` 含 `healthz`、`readyz`；`apps/web/src/lib/api-client/` 生成后 `tsc --noEmit` 通过；连续运行两次生成脚本，工作区无差异）
- [x] 4.2 实现 `scripts/check-api-contract.sh`（生成前后哈希比较，列出变化的文件）（Req: arch.md §2 接口契约一致性检查；Verify: 在后端临时加一个路由且不重新生成时脚本失败并列出文件（RED）；运行生成脚本后再运行检查通过（GREEN）；带未提交改动的工作区上，生成结果不变时检查通过；三次运行的命令与输出记入 verification.md）

## 5. 本地环境与根 Makefile

- [x] 5.1 编写 `apps/api/Dockerfile`（多阶段、非 root、基础镜像用具体 tag）与 `docker-compose.yml`（`postgres`，profile `full` 的 `migrate`、`api`；`api` 设 `APP_ENV=local`；端口可由环境变量覆盖；不含邮件捕获工具）（Req: arch.md §2 `make dev` 与 `make build`、§4 镜像不用 latest、§8 迁移独立步骤；design.md D5、D6；Verify: `docker build` 成功；`docker compose --profile full up -d --wait` 后 `curl localhost:8000/readyz` 返回 200；`docker compose --profile full config` 里没有任何邮件相关服务，`api` 的环境变量含 `APP_ENV=local`；`docker compose --profile full down -v` 后无残留容器与卷）
- [x] 5.2 编写根 `Makefile`（`check`、`test`、`typecheck`、`lint`、`build`、`dev`、`migrate`、`api-client`、`api-contract`，Make 3.81 兼容）与 `scripts/dev.sh`（Req: arch.md §2 命令表；Verify: 在干净检出上逐个运行各目标，退出码均为 0，命令与输出摘要记入 verification.md；`make check` 通过；`make dev` 启动后 `curl localhost:8000/healthz` 与 `curl localhost:3000/` 均返回 200，Ctrl-C 后 API 与站点进程都退出；`make -n check` 在本机 GNU Make 3.81 下解析通过）

## 6. 端到端与 CI

- [x] 6.1 配置 Playwright（chromium、数组式 `projects` 与 `webServer`、`@axe-core/playwright`）、`scripts/e2e.sh`（独立 compose 项目与端口，向 Playwright 传 `API_BASE_URL`、`E2E_COMPOSE_PROJECT`、`E2E_COMPOSE_FILE`、`E2E_API_SERVICE`）与 `make e2e`，写冒烟用例（Req: arch.md §2 `make e2e`、§5 端到端与可访问性；design.md 基线 §7、§8；design.md D6 (d)；Verify: `make e2e` 通过：首页 200、唯一 `h1`、`lang` 为 `zh-CN`、第一次 Tab 聚焦「跳到正文」、320px 宽度无横向滚动、axe 无 serious 或 critical；compose 栈里 `/readyz` 返回 200，且用那三个环境变量跑 `docker compose -p "$E2E_COMPOSE_PROJECT" -f "$E2E_COMPOSE_FILE" logs --no-color --no-log-prefix "$E2E_API_SERVICE"` 能读到 API 容器的输出（命令与输出摘要记入 verification.md）；故意让一个用例失败，确认 compose 栈仍被拆除）
- [x] 6.2 新增 `.github/workflows/ci.yml`（`check`、`e2e`、`security` 三个 job）与 `.gitleaks.toml`，逐工具核对排除目录（Req: arch.md §5 安全、§8 发布、§9 排除项；Verify: `actionlint` 无错误；本地 gitleaks 扫描整个仓库无发现，且 `.sdd/`、`.claude/`、`.agents/`、`.worktrees/` 在排除之列；各工具的排除配置逐项对照 design.md D17 的表，结果记入 verification.md）

## 7. 基线回填与交接

- [ ] 7.1 回填 docs/baseline/arch.md §2、§3、docs/baseline/design.md 遗留事项、docs/baseline/README.md 当前状态，并在根 README.md 补「本地开发」步骤；arch.md §2 的 `make dev`、`make e2e` 两行按已批准的偏离改写（去掉 SQS 模拟、MinIO、worker 与邮件捕获工具，注明验证码邮件由后端打印、仅 `APP_ENV=local` 允许、生产拒绝启动）（Req: arch.md §2 落地状态说明；sdd-standard §1；design.md D5、D6、D18；Verify: 写入基线的每条命令都在 verification.md 有本 change 的运行记录；「落地状态」仅在 `make check` 与 `make e2e` 通过之后改为「已落地」；基线维护人评审通过）
- [x] 7.2 逐项核对 22 个占位符的最终值并写入 verification.md 的「占位符交接」（Req: add-account-auth-api 与 add-account-registration-login 各自 plan.md 的占位符表；Verify: 每项给出命令与输出或文件路径；与 design.md 交接表不一致的，回改 design.md 并注明；✗ 与 ◐ 项写明由哪个 change 完成）

## Workflow follow-up

- 合入主干后，在 add-account-auth-api 与 add-account-registration-login 各自的 worktree 里，用 `/openspec-update-change` 把 plan.md 的占位符替换为 verification.md 记录的最终值，并重新过 G1。两个 change 还要按 design.md「下游 change 因 D6 要改的地方」一并改：add-account-auth-api 补 `ConsoleEmailSender`、`MAIL_BACKEND` 与「生产加 console 拒绝启动」的守卫，并删除 `<MAIL_CAPTURE_ENDPOINT>`；add-account-registration-login 改为从 API 的开发邮件输出取验证码，并删除 `<MAIL_CATCHER_API>`。
- 在 PR 上确认 `ci.yml` 的 `check`、`e2e`、`security` 三个 job 通过；失败则另开 `fix-` change。
- 基础设施 change 开始前，确认 web 容器镜像、ECR 推送与 SES 授权的归属（design.md Open Questions）。
