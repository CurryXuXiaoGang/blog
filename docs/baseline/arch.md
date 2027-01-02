# 架构基线（arch.md）

> 维护人：curry ｜ 版本：v1.4 ｜ 作用于：design、tasks、plan、apply、verify
>
> 技术栈：React + Python FastAPI + PostgreSQL + AWS。本文件写**每一份设计都必须满足的技术约束**，不写具体的功能实现。版本号于 2026-12 对照 npm、PyPI、endoflife.date 与 AWS 文档核对。引用时写到章节或条款编号，例如「arch.md §3」。遗留事项见文末。

## 1. 技术栈与版本
这里只写**主版本**；精确版本以各自的锁文件为准（`pnpm-lock.yaml`、`uv.lock`），升级走 PR。

| 层 | 选型 | 主版本 | 备注 |
|---|---|---|---|
| 前端框架 | React | 19 | |
| 前端应用框架 | Next.js（App Router，TypeScript strict） | 16 | 文章页服务端渲染或增量静态再生成，利于 SEO 与分享预览 |
| 运行时 | Node.js LTS | 26 | 2026-10 起的 LTS，EOL 2029-04 |
| 前端包管理 | pnpm | 最新稳定主版本 | |
| 后端语言 | Python | 3.14 | 3.15 刚发布不久，先用 3.14（EOL 2030-10） |
| 后端框架 | FastAPI + Pydantic v2 + Uvicorn | 当前稳定 | FastAPI 尚未 1.0，升级时看变更日志 |
| 数据访问 | SQLAlchemy 2.x（异步）+ psycopg 3 + Alembic | 2.x / 3.x | 异步与同步不混用 |
| 依赖与环境 | uv | 最新稳定 | |
| 数据库 | PostgreSQL（Amazon RDS） | 16 | 与线上共用 RDS 的主版本一致 |

**AWS 服务选型**

| 用途 | 服务 | 说明 |
|---|---|---|
| CDN 与边缘缓存 | CloudFront | 缓存文章页 HTML、公开 GET 接口和媒体；遵循源站的 `Cache-Control`；**带登录态的响应不得被共享缓存**。**暂不前置；`add-post-reading` 评估后不引入（公开接口与页面每次回源，下线立即生效），性能指标不达标或访问量明显增长时另开 change**（G1 批准：2026-12-27） |
| 域名与证书 | Route 53 + ACM | 域名由维护人提供；当前站点域名 `blog.curryxu.com` |
| 计算 | ECS on Fargate：web、api、worker 三个服务，前置 ALB | api 与 worker 用同一份代码，启动命令不同。**当前只有一个 ECS 服务，与「我的秘书」共用 ALB 与集群（`mysecretary`）；api 是站点任务内的第二个容器（`add-backend-runtime`，偏离基线，已于 G1 批准）；worker 仍未建，待首个需要它的 change** |
| 任务队列 | SQS（含死信队列） | 长任务与重计算经队列交给 worker |
| 数据库 | RDS for PostgreSQL 16 | 起步单可用区；开启加密、自动备份与时间点恢复 |
| 对象存储 | S3 | 媒体与用户导出文件；桶私有。文章图片经站点地址 `/media/…` 由 api 从桶里读出发给读者，浏览器不直接访问 S3（`add-image-upload`，偏离原定「经 CloudFront OAC 或预签名链接访问」，owner 2026-12-29 批准）；其他文件仍经 CloudFront OAC 或预签名链接访问；IaC 状态另用独立桶 |
| 邮件 | Amazon SES | 暂无使用方：账号邮件由 curryxu.com 发送，博客后端不发邮件；首个需要发邮件的 change 启用并改写本行，启用后退信与投诉要监控 |
| 镜像仓库 | ECR | |
| 密钥与配置 | Secrets Manager（密钥）+ SSM Parameter Store（非敏感配置） | **当前（`add-site-deployment`）非敏感配置写在 ECS 任务定义的环境变量里，未使用 SSM（偏离基线，已批准 owner 2026-12-22）**。例外：站长账号编号存 SSM SecureString（`add-author-api`，owner 2026-12-27 批准） |
| 日志与监控 | CloudWatch Logs / Metrics / Alarms | |
| 基础设施即代码 | CloudFormation + bash 脚本 | Terraform 由 owner 要求改为 CloudFormation（`add-site-deployment`，偏离原定 Terraform，已批准 owner 2026-12-22）；脚本放 `deploy/`，幂等 |
| CI/CD | GitHub Actions，通过 OIDC 假设 IAM 角色 | 不使用长期访问密钥；合并到 `main` 即发布，没有手动批准（owner 2026-12-28，`add-author-api` design D20） |
| Region | ap-southeast-1（新加坡） | CloudFront 是全球的，源站放新加坡。各服务（含 RDS 16、SQS；SES 启用时再核对）在该 Region 的可用性，由基础设施 change 用 AWS CLI 核对，不满足时在它的 design.md 里记录并回到这里改 |

**AI 供应商**未定，由第一个使用 AI 的 change 决定，但所有 AI 调用必须经 §3 的统一 AI 网关层。

## 2. 常用命令（「绿灯」以此为准）
仓库根目录的 `Makefile` 是唯一入口，内部分别调用前后端的工具。**绿灯 = `make check` 通过。**

| 用途 | 命令 | 包含 |
|---|---|---|
| **全量检查（绿灯）** | `make check` | `api-contract` + `lint` + `typecheck` + `test` + `build` + `deploy-check`（含接口契约一致性检查与 CloudFormation 离线检查；不含 e2e） |
| 全量测试 | `make test` | 后端 pytest（含连真实 PostgreSQL 的集成测试）+ 前端 Vitest |
| 类型检查 | `make typecheck` | 后端 mypy + 前端 `tsc --noEmit` |
| lint | `make lint` | 后端 `ruff check` 与 `ruff format --check`；前端 ESLint 与 Prettier 检查 |
| 构建 | `make build` | 前端生产构建（`pnpm build`）+ 后端容器镜像构建（`docker build`）+ 站点镜像构建（`docker build apps/web`，`add-site-deployment` 新增） |
| CloudFormation 离线检查 | `make deploy-check` | `cfn-lint` 模板语法、模板断言、镜像检查、`bash deploy/tests/run.sh`；shellcheck 与 actionlint「有则运行、没有就跳过」（actionlint 在 CI 里由 `ci.yml` 的 `security` 作业另行下载运行）（`add-site-deployment` 新增） |
| 端到端 | `make e2e` | `scripts/e2e.sh`：独立 compose 项目（`curryxu-e2e`）起 PostgreSQL（5532）与 API（8100）；站点由 Playwright `webServer` 以 `next start` 起（端口 3100）；含可访问性检查；`E2E_ARGS` 可传单个用例路径；同一台电脑一次只跑一份，后来的自动排队 |
| 本地运行 | `make dev` | `scripts/dev.sh`：docker compose 起 PostgreSQL 与 S3 替身 moto（端口 9100，内存存储，只用占位凭据）；`make migrate`；并行起 API 热更新（`APP_ENV=local`，端口 8000）与前端热更新开发服务（端口 3000）；Ctrl-C 同时退出两者、留下 postgres 与 s3。不起邮件捕获工具；邮件发送、SQS 本地模拟、worker 由首个用到它们的 change 加入并同步改写本行 |
| 数据库迁移 | `make migrate` | `cd apps/api && uv run alembic upgrade head` |
| 重新生成接口客户端 | `make api-client` | 导出 `apps/api/openapi.json`，生成 `apps/web/src/lib/api-client/`（`scripts/api-client.sh`） |
| 接口契约检查 | `make api-contract` | 记录两处内容哈希，重新生成，比较前后（`scripts/check-api-contract.sh`） |

- **接口契约一致性检查**：`make check` 里会重新生成接口客户端，生成后工作区有改动就失败。
- 测试**不得访问真实的 AWS 资源、外部服务与 AI**：外部服务用假实现，数据库用容器里的真实 PostgreSQL。SQS、S3 的本地兼容实现由首个用到它们的 change 引入。

### 单个测试的运行方式

| 层 | 命令 |
|---|---|
| 后端单元或集成（指定路径或测试名） | `cd apps/api && uv run pytest <路径>` 或 `<路径>::<测试名>` |
| 前端单元与组件（指定文件） | `pnpm --dir apps/web exec vitest run <文件路径>` |
| 端到端（指定 spec 文件） | `make e2e E2E_ARGS="e2e/<文件>.spec.ts"` |

### 本地环境前置

| 工具 | 要求 | 说明 |
|---|---|---|
| Docker 运行时 | Docker Desktop、OrbStack 或 Colima | `make dev`、`make e2e`、`make build`（后端镜像）、`make test`（集成测试）均需要 |
| Node.js | 26（LTS），见根目录 `.node-version` | 建议用 nvm 或 fnm 管理 |
| pnpm | 12.x，见 `apps/web/package.json` 的 `packageManager` 字段 | `corepack enable && corepack prepare pnpm@12.29.0 --activate` |
| uv | 最新稳定版 | Python 3.14 由 uv 按 `apps/api/.python-version` 自动安装 |
| GNU Make | ≥ 3.81（macOS 自带 3.81 即满足） | — |
| Docker SDK（testcontainers） | 忽略 docker CLI context | Colima/OrbStack 等非 Docker Desktop 运行时须显式设置 `DOCKER_HOST`（指向 runtime socket）；Colima 还需 `TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock`，否则 `make test` 的集成测试无法连到 Docker |
| TLS 检查代理 | 若企业网络做 TLS 检查，需在 Docker VM 里信任企业 CA | 否则 `docker build` 与镜像拉取会以 `x509: certificate signed by unknown authority` 失败 |

默认端口：PostgreSQL 5432，API 8000，前端 3000；与宿主机服务冲突时用环境变量覆盖：`POSTGRES_PORT=5433 make dev`（`DATABASE_URL` 自动按 `POSTGRES_PORT` 派生）。`make e2e` 固定使用另一组端口（PostgreSQL 5532、API 8100、站点 3100），与开发环境互不干扰。

| 项 | 值 |
|---|---|
| **落地状态** | **已落地**（`chore-bootstrap-site`，2026-12-18）：`make check` 与 `make e2e` 在提交 `9a4f8e2` 上均通过，并在该提交的干净克隆上再次通过；`make dev`、`make migrate`、`make api-client` 也已在最终树上（`d0339f7`，`POSTGRES_PORT=5433`）重跑通过。证据（命令、输出、提交）见 `openspec/changes/archive/2026-12-18-chore-bootstrap-site/verification.md` 的「待补跑执行记录」。`9a4f8e2` 之后只有文档与证据提交，不影响这两条命令。基线维护人（curry）已于 2026-12-18 评审通过本次回填 |

> `chore-bootstrap-site`（工程骨架、测试、本地环境、CI 检查）已实现上述命令。`add-site-deployment`（CloudFormation + bash 部署脚本，2026-12-23）已实现 §1 中的基础设施部分与 §8 的发布流程（站点 `blog.curryxu.com`）。`add-backend-runtime` 让 api 作为站点任务内的容器上线；worker 待首个需要它的 change。

## 3. 分层、目录与依赖规则
**模块化单体**：一个代码库、一份后端代码，按模块划分边界；不拆微服务。

```
apps/web/      前端：Next.js 应用
apps/api/      后端：FastAPI 应用，同时提供 worker 的入口
  app/
    main.py    应用工厂 create_app（uvicorn 用 --factory）
    router.py  api_v1 路由组（前缀 /api/v1，下游 change 在此 include_router）
    models.py  聚合所有模型导入，使 Base.metadata 完整
deploy/        CloudFormation 模板（cfn/）、部署脚本、测试（`add-site-deployment` 新增）
docker-compose.yml   本地依赖
Makefile             统一入口
scripts/       契约检查、dev 与 e2e 的辅助脚本
```

**后端**（`apps/api/app/`）

```
core/          用量（quota）、任务、集成适配层、AI 网关层、数据库、统一错误格式、日志与脱敏、配置（账号与鉴权由 curryxu.com 提供，见 §7）
content/       内容站：文章、标签、订阅源、媒体等
tools/<tool>/  每个工具一个模块
```

- **依赖方向**：`content` 与 `tools/*` 只能依赖 `core`；`core` 不得依赖 `content` 或 `tools`；**`tools/<a>` 与 `tools/<b>` 之间、`content` 与 `tools` 之间不得互相导入**，需要共享时把能力上移到 `core`。
- **模块内分层**：`routers → services → repositories → models`，数据只通过 `schemas`（Pydantic）进出边界。
  - `routers` 只做请求解析、鉴权、调用 service、返回；不写业务规则。
  - `services` 放业务规则，不依赖 FastAPI。
  - `repositories` 是**唯一**发 SQL 的地方。
- **API 与 worker**：同一个镜像，启动命令不同。视频处理等重计算可以用独立的镜像（含 ffmpeg）和更大的规格，但仍是同一份代码库。

**`core` 里的统一机制（所有模块必须使用，不得各写各的）**
- **用量（quota）**：有成本的功能都经它检查与扣减；检查和扣减必须是原子的，防止并发时超限（BR-11）。
- **任务**：长任务与重计算经 SQS 交给 worker；**队列只传任务 id，任务状态与进度存数据库**；处理逻辑必须幂等；失败自动重试至多 3 次，之后进死信队列并告警（BR-12）。**机器人投递的收件由 api 进程内定时处理，不经 SQS 与 worker（`add-agent-drafts`，偏离基线，已批准 owner 2026-12-30）**
- **集成适配层**：每个外部系统一个适配器，统一超时、重试与失败表现；凭据存 Secrets Manager（BR-10）。
- **AI 网关层**：所有 AI 调用经它，统一超时、用量记录与失败处理；供应商在它后面可替换。

**个人数据的强制规则**（BR-7 到 BR-9）
- 保存个人数据的表必须有 `user_id` 并建索引；读写它的 repository 方法**必须接收并校验 `user_id`**，禁止裸查询。
- **登记制**：新增个人数据表的 change，必须把该表登记进「数据导出」与「账号注销」流程，并带测试。
- 本库没有 users 表，user_id 指 curryxu.com 账号的标识，不建外键。

**前端**（`apps/web/src/`）：`app/`（路由）、`features/<capability>/`（按能力组织，每个工具一个目录）、`components/`（通用 UI）、`lib/`（工具与接口客户端）。
- `features` 之间只能通过各自的 `index.ts` 互相引用，**工具之间不得互相引用**；`components` 不得导入 `features`。
- 所有后端调用经 `lib/` 里**生成的**接口客户端，不在组件里散落 `fetch`。
- 受保护页面的权限检查在**服务端**做；前端隐藏按钮不算权限。

**接口约定**
- 公开读接口在 `/api/v1/`；需要登录的接口同在 `/api/v1/` 并强制鉴权；工具接口在 `/api/v1/tools/<tool>/`；仅作者角色可用的接口在 `/api/v1/admin/`。
- 错误响应统一用 RFC 9457 `application/problem+json`。
- 列表接口分页：`page` 与 `page_size`（默认 10，最大 50）。
- 公开 GET 要返回合理的 `Cache-Control` 与 `ETag`；**带登录态的响应必须标记为不可被共享缓存**。
- 长任务接口：创建时返回 202 与任务 id，另提供查询进度的接口。
- OpenAPI 是契约：破坏性变更必须在 change 的 design.md 里写明迁移方式。

**数据库约定**
- 表与列用 `snake_case`，时间一律 `timestamptz`（UTC），每张表有 `created_at` 与 `updated_at`。
- 外键要有显式索引。对外只暴露 slug 或不可猜测的标识，不暴露自增 id。
- 迁移用 Alembic，**已应用的迁移文件不得修改**。
- 迁移必须向前兼容，分两次发布：先「扩展」（加列、加表，旧代码仍可运行），再「收缩」（删旧列）。破坏性迁移要在 design.md 里获得批准，并注明回滚方式。

## 4. 编码规范
**Python**
- ruff 管 lint 与格式化；mypy 对 `apps/api` 用 strict。
- 业务错误用领域异常，在统一的异常处理里转成 problem+json；不吞异常，不裸 `except`。
- 配置只来自环境变量，用 `pydantic-settings` 加载并校验；密钥不进代码与镜像。
- 所有外部调用（HTTP、AI、邮件）**必须设置超时**。
- 博客后端不存密码、不做密码哈希；账号密码由 curryxu.com 负责。
- 日志用结构化 JSON，并经统一的脱敏过滤；**不记录密码、令牌、手机号、证件号与完整请求体**（BR-9）。
- 禁止：`print` 调试、字符串拼接 SQL、在异步路径里做阻塞调用、在 `routers` 里直接访问数据库。

**TypeScript / React**
- `strict` 打开；禁止 `any`（确需时用 `unknown` 加收窄，或写明理由）。
- 函数组件加 Hooks；服务端能做的事不放到客户端。
- ESLint 带 `jsx-a11y`、`react-hooks`，Prettier 管格式。
- 禁止：组件内散落 `fetch`、在渲染路径里改全局状态、未经消毒的 `dangerouslySetInnerHTML`。

**通用**
- 依赖要锁版本；Docker 基础镜像不用 `latest`。
- 注释只写「为什么」，不解释「是什么」。
- 命名与提交约定见 CLAUDE.md 与 sdd-standard。

## 5. 测试分层
| 层 | 范围 | 工具 | 位置 | 触发 |
|---|---|---|---|---|
| 后端单元 | service 与纯函数，不连数据库 | pytest | `apps/api/tests/unit/` | `make test` |
| 后端集成 | repository、接口、迁移，连**真实 PostgreSQL**（容器）；**含权限与数据隔离测试** | pytest + testcontainers + httpx | `apps/api/tests/integration/` | `make test` |
| 任务与集成 | worker 的处理逻辑、集成适配器、AI 网关；用**假服务**，不访问真实外部与 AI | pytest | `apps/api/tests/integration/` | `make test` |
| 前端单元与组件 | 纯函数、组件的渲染与交互 | Vitest + Testing Library | 与源码同目录，`*.test.ts(x)` | `make test` |
| 端到端 | 浏览器里走完整的访客、注册用户与作者流程 | Playwright | `apps/web/e2e/` | `make e2e` |
| 产物检查 | RSS、sitemap 的有效性；草稿不泄漏到任何公开产物；接口契约一致 | 脚本 | `scripts/` 与 CI | `make check` |
| 可访问性 | 关键页面无 serious / critical 问题 | axe（经 Playwright） | `apps/web/e2e/` | `make e2e` |
| 性能 | Lighthouse 与体积预算 | Lighthouse CI | CI | 发布前 |
| 安全 | 依赖漏洞、密钥泄漏 | pip-audit、`pnpm audit`、gitleaks | CI | 每个 PR |

- **可追溯**：每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称。
- **不 mock 数据库**：涉及数据读写的测试必须连真实 PostgreSQL，避免 mock 与生产行为分叉。
- **权限与隔离必测**：prod.md §8 的 AC-1、AC-2 对应的 Scenario，必须有「用户 A 读不到用户 B 的数据」这类测试。
- 测试数据由测试自己创建并清理，不依赖共享的固定数据。

## 6. 非功能需求（NFR）
标注【建议值】的是草拟的目标，没有外部依据，需要在实际运行后校准。

| 指标 | 目标 | 度量 |
|---|---|---|
| 容量假设 | 百级注册用户，并发低于 50；超出时在 design.md 里重新评估 | 设计前提，不是验收项 |
| 移动端 Lighthouse 性能分 | ≥ 90【建议值】 | Lighthouse CI |
| LCP / CLS / INP | ≤ 2.5 s / ≤ 0.1 / ≤ 200 ms | 实验室数据；上线后看真实用户数据 |
| 文章页首屏 JS（gzip，含框架） | ≤ 150 KB【建议值】 | 构建产物检查 |
| 公开读接口 p95（回源） | ≤ 300 ms【建议值】 | CloudWatch |
| 长任务提交响应 | 3 秒内返回任务 id 与初始状态【建议值】 | 接口测试 |
| 任务失败处理 | 自动重试至多 3 次，之后进死信队列并告警 | 队列监控 |
| 可用性 | 99.5%【建议值，个人站点不承诺 SLA】 | 外部探活 |
| 数据恢复 | RPO ≤ 5 分钟；RTO ≤ 4 小时【建议值】 | RDS 时间点恢复，每季度演练一次 |
| 备份保留 | 自动备份 ≥ 7 天 | RDS 配置 |
| 月度 AWS 成本 | 上限未定，见遗留事项 | AWS Budgets |

## 7. 安全与隐私
- **账号**：账号、登录、会话与协议由 curryxu.com 提供；博客不接触密码与邮箱，页面只放指向 curryxu.com 登录页、账号页与协议页的链接。公开页面由读者的浏览器向 curryxu.com 询问是否已登录与界面语言；博客服务器不调用它、不保存答复，只经会话 Cookie `blog_lang` 看到语言及是否来自账号；已登录读者点语言时，浏览器把所选语言记到账号（`add-account-entry`，owner 2026-12-29 批准）。后端识别登录用户（`add-author-api`）：读登录 Cookie `cx_access`，用 curryxu.com 的公钥（JWKS）验 RS256 签名与声明；**只有 `/api/v1/admin/` 与 `/api/v1/me/` 读它**，后者是读者自己的接口，不要求二次验证（`add-post-reactions`）；另有一处：打开 `/write/admin` 及其下的页面时，站点把 `cx_access` 转给博客后端问是不是站长（`add-blog-admin`）；令牌不入库、不进日志与错误响应。
- **角色与权限**：visitor、user、author 三种角色，**权限只在服务端校验**。author 含站长与已开始写作的账号：**站长必须启用二次验证（TOTP）**，其他作者不要求（owner 2027-01-01）。作者判定（`add-author-api`、`add-post-ownership`，`add-open-writing` 改写）依次是：令牌的账号编号等于站长账号编号时只走站长这条路，`amr` 不含 `mfa` 即拒绝，不再当作普通作者；没有配置站长则全部拒绝；其他账号要在作者名单（`authors`）里、没有被停写（`writing_stops`），并且开放写作开着（它、作者资料开关、站长账号三样齐全才算开）。被停写或开关关着时，名单里的人仍能导出和退出。名单里的作者注销账号后，令牌即使仍有效，读写一律 401；站长由配置指定，不查已注销标记（`add-post-reactions`）。
- **数据隔离**：BR-7 在代码里的落点见 §3「个人数据的强制规则」。
- **个人数据**：RDS 与 S3 开启静态加密；全程 HTTPS，开启 HSTS；备份受同样的访问控制。数据导出与账号注销的实现见 §3 的登记制（BR-8）。
- **输入**：用户与工具产生的内容展示前必须经白名单消毒（BR-5）；上传文件校验类型与大小，文件名随机化；SQL 只用参数化查询。
- **密钥与权限**：密钥放 Secrets Manager（例外：站长账号编号存 SSM SecureString，`add-author-api`，owner 2026-12-27 批准），不进仓库与镜像；IAM 按最小权限；GitHub Actions 用 OIDC，不放长期密钥；S3 桶全部私有。
- **依赖**：新增依赖要说明用途、许可证与体积；每个 PR 跑依赖漏洞与密钥泄漏扫描。
- **隐私**：只收集必要的个人信息（BR-9）；不引入第三方统计或追踪脚本，确需时先写明用途与隐私影响。合规要求见遗留事项。
- **CORS**：只允许本站域名。例外：`GET /api/v1/posts` 允许一个配置的来源（`CORS_ALLOW_ORIGIN`，线上 `https://curryxu.com`）不带凭证读取。

## 8. 可观测性与运维
- **环境**：本地（docker compose）和生产两套；暂不建 staging，控制成本。
- **发布**：PR 必须通过 `make check`；合并到 `main` 即发布，没有手动批准（owner 2026-12-28，`add-author-api` design D20；改动不在 `deploy.yml` 触发路径里的合并不发布），由 `deploy/release.sh` 构建并推送站点与后端两个镜像（同一标签）→ 运行数据库迁移任务（`curryxu-blog-migrate`，失败则应用不更新）→ 部署 `curryxu-blog-app` 栈 → 等 ECS 服务稳定，之后跑冒烟。站点通过共用 ALB 的 host-header 规则接入。数据库迁移作为独立步骤先于应用部署，且遵守 §3 的兼容规则。
- **回滚**：应用回滚到上一个镜像版本（`deploy/rollback.sh <标签>`，用已有的 ECR 镜像重新部署 app 栈；该标签没有后端镜像时只运行站点）；回滚不运行迁移、不降库，数据库按「扩展 / 收缩」设计。
- **日志**：应用与 worker 输出结构化 JSON 到 CloudWatch Logs，设置保留期。
- **告警**：健康检查失败、5xx 比例、数据库存储与连接数、**队列积压与死信队列非空**、**SES 退信与投诉率（启用 SES 后）**、AWS Budgets 超预算。
- **成本与用量可见**：每个工具的用量与调用成本可统计，用于核对 BR-11 的上限是否合理。
- **健康检查**：API 提供 `/healthz`（存活）与 `/readyz`（含数据库连通）。

## 9. 工具链排除项
tsconfig、测试 runner、lint、构建、格式化都**必须排除**：`.worktrees/`、`.superpowers/`、`.sdd/`、`.claude/`。

建议同时排除：
- `.agents/`：OpenSpec 生成的技能，被格式化工具改写后，`openspec update` 会报告变更。
- 产物与缓存：`node_modules/`、`.venv/`、`.next/`、`dist/`、`build/`、`coverage/`。

## 10. 影响清单追加项
proposal 的 Impact 在 sdd-standard §3.1 与 prod.md §7 的清单之外，还要逐项回答：
- **数据库迁移与回滚**：是否改表结构；迁移是否向前兼容；回滚方式。
- **接口契约**：OpenAPI 是否有变化；是否有破坏性变更。
- **基础设施与权限**：CloudFormation 变更集与 cfn-lint 结果；IAM 权限是否变化。
- **AWS 成本**：月度成本的变化估算。
- **任务与队列**：是否新增任务类型；失败、重试、死信的处理。
- **依赖与供应链**：新增依赖的用途、许可证与体积。

## 已确认的默认值
以下条款由维护人 curry 于 2026-12-11 确认采用默认值：Next.js、ECS Fargate（web、api、worker）加 ALB、SQS、本地加生产两个环境、§1 的工具链与版本、模块化单体、账号体系（邮箱加密码并验证邮箱；由 curryxu.com 提供，见 §7）、容量假设（百级注册用户，并发低于 50）、维护人（curry）。Region 为新加坡，由维护人确认。IaC 由 owner 2026-12-22 确认改为 CloudFormation（`add-site-deployment`，偏离原定 Terraform）。站点域名 `blog.curryxu.com`（owner 2026-12-22 确认）。月度成本上限 20 美元，只统计博客，按标签 `Project=curryxu-blog`（owner 2026-12-22 确认）。

## 遗留事项（不影响本文件使用）
- **AI 供应商**：未定，由第一个使用 AI 的 change 决定（Amazon Bedrock 或第三方 API），并需同时考虑 prod.md 的合规遗留事项。
- **微信视频号发布能力**：能否由程序发布，需要先核实官方是否开放（BR-10）。核实前，不得为它开 change。
- **合规**：见 prod.md 的遗留事项。
- **后端识别登录用户**：已决定（`add-author-api`）：后端校验 `cx_access`，见 §7「账号」与该 change 的 design.md。
- **账号注销与数据导出的对接**：BR-8 要求注销后 30 天内删除个人数据，已决定：curryxu.com 注销账号后向本站发签名通知（`add-account-events`），本站收到即删除该账号的读者数据；读者在 `/me` 自行导出与删除（`add-post-reactions`）。以后新增个人数据表的 change 按 §3 登记制接入。
- **作者角色与 TOTP**：已决定（`add-author-api`）：作者账号由 curryxu.com 认证，TOTP 由它提供，只有站长必须启用（`add-open-writing`）；本站按 §7「角色与权限」判定。
