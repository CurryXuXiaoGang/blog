# Design

## Context

动机见 proposal.md。现状：

- 线上只有站点一个容器（Fargate ARM 0.25 vCPU / 512 MB），`release.sh` 一段式发布，冒烟 6 项。
- 后端（FastAPI）只有 `/healthz`、`/readyz` 与空的 `/api/v1` 路由组；配置只认 `DATABASE_URL`；迁移到 0005 后库里没有业务表。
- 共用 RDS PostgreSQL 16.16（16 系默认强制 TLS），库 `blog`、账号 `blog_app` 已建（建库脚本把库属主设为 `blog_app`，见 mysecretary 仓库 `deploy/docker/admin/db-split.js`），密钥 `blog/db`（键 `username`、`password`，默认 KMS 密钥）。
- 共用栈 `mysecretary-base` 输出 `DbEndpoint`、`BlogDbSecretArn`、`DbSecurityGroupId`。
- 线上情况（协调方只读查过）：共用数据库是 PostgreSQL 16.16，连接数和存储都有充足余量，共用栈已有连接数和存储空间两条告警；成本分配标签 `Project` 已激活。
- 本地、测试与基线用的是 PostgreSQL 18。
- 管理员部署 `base`、`ci` 两个栈；CI 角色部署应用栈。

## Goals / Non-Goals

**Goals:** 后端与站点一起运行并连上 blog 库；发布含迁移；任何一步失败线上仍可用；主人只手动操作一次。

**Non-Goals:** 独立的 api 服务与扩缩、ALB 规则与目标组、worker 与 SQS、CloudFront、新增告警、业务接口与表。

## Decisions

**D1 后端作为第二个容器放进现有站点任务，0.25 vCPU / 1024 MB，两个容器都 `Essential`。** 备选：独立 api 服务。理由：月增约 1.6 美元（Fargate ARM 内存）加日志与镜像不超过 0.2；独立服务约 12.65 美元（含公网 IPv4），单价见 deploy/README.md「费用」。来源：Agent 自定（协调）；人确认（owner 2026-12-27）。**偏离基线：arch.md §1「web、api、worker 三个服务」**，需主人 G1 批准。

**D2 不加 ALB 规则与目标组，站点把 `/api/v1/:path*` 与 `/api/readyz`（→ `/readyz`）转给 `http://127.0.0.1:8000`。** 备选：ALB 按路径分流到后端端口。理由：不改共用监听器，后端端口不开放。来源：Agent 自定（协调）。依据 arch.md §7。

**D3 转发用 `next.config.ts` 的 rewrites，目标取构建时的 `API_INTERNAL_URL`，缺省 `http://127.0.0.1:8000`。** 备选：`proxy.ts` 或 route handler 在运行时读变量。理由：standalone 构建下 rewrites 在构建时固化（写进路由清单），而线上目标恒为任务内回环地址，缺省值即正确；不必多一层代码。e2e（API 在 8100）与 `make dev`（`API_PORT` 可改）在构建或启动前导出该变量。任务定义给站点容器设同名变量，供后续服务端渲染取数在运行时读。来源：rewrites 与变量名为 Agent 自定（协调），「构建时读取」为 Agent 自定。说明：worktree 未装前端依赖，依据是 nextjs.org 的 rewrites 与 self-hosting 文档；固化行为由镜像检查实测（D17）。

**D4 任务里后端只监听 `127.0.0.1`（任务定义覆盖启动命令的 `--host`），不声明端口映射。** 备选：沿用镜像的 `0.0.0.0` 只靠安全组。理由：多一层保证。来源：Agent 自定。

**D5 后端容器健康检查用 `/healthz`，ALB 仍只查站点 `/healthz`。** 备选：`/readyz`。理由：数据库抖动不该让整个任务被杀。来源：Agent 自定（协调）。依据 arch.md §8。

**D6 博客 `base` 栈新增：**到共用数据库安全组的 5432 入站（独立的 `SecurityGroupIngress`，源是博客任务安全组）、执行角色只读 `blog/db` 这一个密钥的内联策略、ECR 仓库 `curryxu-blog-api`、日志组 `/ecs/curryxu-blog/api`（14 天），并输出 `ApiRepositoryUri`、`ApiLogGroupName`、`DbHost`、`DbSecretArn`。`infra.sh` 只在这里读共用栈。CI 角色不读共用栈。来源：Agent 自定（协调）。依据 arch.md §7。

**D7 新增的值一律由发布脚本读 `base` 输出后作为栈参数传给应用栈与迁移栈，不新增 `Export` / `ImportValue`。** 备选：导出后 `ImportValue`。理由：被导入的导出改不了（例如恢复数据库后地址变化会卡住 `base` 栈）；`ci` 栈与 `base` 栈的部署先后因此没有依赖；回滚到无后端版本时不需要这些值。任务安全组的 `GroupDescription` 不改（改了会替换资源，而它的导出正被应用栈引用）。来源：Agent 自定。

**D8 数据库连接用 verify-full，根证书包用 RDS ap-southeast-1 区域包，提交进 `apps/api/certs/` 并拷进镜像。** 备选：构建时下载（网络依赖、内容会变）；全球包（大得多）。来源：TLS 要求为 Agent 自定（协调），区域包入库为 Agent 自定。依据 arch.md §7。

**D9 配置：设了 `DB_HOST` 就用分项（`DB_HOST`、`DB_PORT`=5432、`DB_NAME`、`DB_USER`、`DB_PASSWORD`、`DB_SSLMODE`=verify-full、`DB_SSLROOTCERT`），否则用 `DATABASE_URL`。** 密码用 `SecretStr`，校验错误不回显输入。密码经任务定义 `Secrets` 注入。来源：分项与 Secrets 为 Agent 自定（协调），优先级与默认值为 Agent 自定。依据 arch.md §4。

**D10 迁移：先部署只含任务定义的 `curryxu-blog-migrate` 栈，`run-task` 跑 `alembic upgrade head`，等停止后看退出码，非 0 或没有退出码就停。** 备选：容器启动时迁移（并发与失败语义差）；脚本直接注册任务定义（偏离 CloudFormation）。来源：Agent 自定（协调）。依据 arch.md §8。

**D11 迁移超时靠数据库侧与连接参数：`PGCONNECT_TIMEOUT=10`，`PGOPTIONS=-c lock_timeout=30s -c statement_timeout=300s`；脚本等待超时只报任务 ID，不停任务。** 备选：给 CI `ecs:StopTask`。理由：`StopTask` 只能按集群限定，会波及集群里别的项目；DDL 在事务内，超时即回滚。来源：Agent 自定。依据 arch.md §4、§7。

**D12 两个镜像都构建并推送完，才动任何栈。** 来源：Agent 自定。依据 site-deployment「镜像构建失败时不改线上」。

**D13 CI 角色按脚本实际调用补权限。** 来源：Agent 自定（协调）；末两行为 Agent 自定。

| 调用 | 权限与范围 |
|---|---|
| 推送与查询后端镜像 | 现有 ECR 动作加仓库 `curryxu-blog-api` |
| `cloudformation deploy` 迁移栈、查状态与输出 | 现有变更集与 Describe 动作加 `stack/curryxu-blog-migrate/*` |
| 注册 / 注销任务定义 | 已有（`*`） |
| 给任务定义打标签 | `ecs:TagResource` 等加 `task-definition/curryxu-blog-migrate:*` |
| `run-task` | `ecs:RunTask`，资源限迁移任务定义族，条件 `ecs:cluster` 限 `mysecretary` |
| `wait tasks-stopped`、`describe-tasks` | `ecs:DescribeTasks`，资源 `task/mysecretary/*`，同样的集群条件 |
| 传执行角色 | 已有 `PassRole` |
| 首次建迁移栈失败后的清理（`prepare_stack` 删 `ROLLBACK_COMPLETE` 栈） | `cloudformation:DeleteStack` 仅迁移栈 |
| `run-task --propagate-tags TASK_DEFINITION`（任务带 Project 标签，计入预算） | `ecs:TagResource` 于 `task/mysecretary/*`，条件 `ecs:CreateAction=RunTask` |

应用栈更新、回滚、失败输出（`describe-services`、栈事件）沿用现有权限；回滚在本机用管理员凭证运行。脚本不读日志内容，只打印 `aws logs tail` 命令。

**D14 `release.sh` 在任何写操作前检查 `base` 的四个新输出，缺任一项报错退出并给出两条命令。** 来源：Agent 自定（协调）。

**D15 两个镜像同一标签。** 回滚先查站点镜像（不存在即失败），再查后端镜像：没有（或后端仓库还不存在）就以 `ApiImageTag` 为空部署，只跑站点，并警告。数据库参数取自 `base` 输出（回滚到有后端的版本时必需）。回滚不跑迁移、不降库。回滚后任务内存保持线上现值。来源：Agent 自定（协调）；「警告」与参数来源为 Agent 自定。依据 arch.md §3、§8。

**D16 冒烟加第 7 项 `api-readyz`。** `deploy.yml` 触发路径加 `apps/api/**`、`deploy/cfn/migrate.yaml`，干净检查与镜像标签的 dirty 判断算上 `apps/api`。`base.yaml`、`ci.yaml` 由管理员部署，不进触发路径。来源：Agent 自定（协调）；后半句为 Agent 自定。

**D17 镜像检查加一项双容器转发检查：**后端镜像与站点镜像共享网络命名空间（与 awsvpc 任务一致），后端指向不可达的数据库，经站点请求 `/api/readyz` 应得 503 problem+json，`/api/v1/x` 应得 404 problem+json。来源：Agent 自定。依据 arch.md §5。

**D18 PostgreSQL 统一到 16（镜像 `postgres:16.16`）：**compose、testcontainers、arch.md §1（含 Region 行共三处）。compose 数据卷挂 `/var/lib/postgresql/data` 并改名 `pgdata16`，避免沿用 18 布局的旧卷。现有迁移只用 16 支持的特性，由集成测试从空库升级证明。CI 没有单独的数据库服务，随 testcontainers 与 compose 生效。来源：Agent 自定（协调）；卷改名为 Agent 自定；版本改为 16 经人确认（owner 2026-12-27）。

**D19 基础镜像一律取自 Docker Hub：后端 `python:3.14-slim` 保持不动，`apps/web/Dockerfile` 的两个 `FROM` 改为 `node:26-slim`。** 备选与不选的理由：(a) 发布任务登录 ECR Public（CI 角色加 `ecr-public:GetAuthorizationToken` 与 `sts:GetServiceBearerToken`，us-east-1，费用 0）：只覆盖批准后的发布任务，`deploy.yml` 的 `check` 任务和 `ci.yml` 没有 AWS 凭证，仍是匿名下载；(b) 脚本里重试：同一台机器的 IP 不变，无用。理由（以下事实由协调方提供，协调会话查过官方文档）：
- 2026-12-25 本仓库 main 上两次 CI 下载 `public.ecr.aws/docker/library/node:26-slim` 报 429「toomanyrequests: Data limit exceeded」；同一次运行里 Docker Hub 的 `python:3.14-slim` 构建成功。
- ECR Public 匿名下载按来源 IP 限量（每月 500 GB），登录后按账号 5 TB（aws.amazon.com/ecr/pricing）；GitHub 托管机的 IP 是共用的。
- GitHub 托管机拉 Docker Hub 公开镜像不受其限流，自托管机受限（docs.github.com/en/actions/reference/limits）。
- Docker Hub 匿名下载按 IP 每 6 小时 100 次（Docker 文档），只影响在本机手动发布，够用。

万一仍下载失败：线上不受影响，重跑工作流并重新批准。不加 AWS 权限，不加费用。来源：Agent 自定（协调）；人确认（owner 2026-12-27）。**推翻 `add-site-deployment` D11 里经主人确认（2026-12-22）的镜像源选择（ECR Public），需主人 G1 批准。** 依据 arch.md §4（基础镜像不用 `latest`，标签仍带主版本）。

**D20 不新增告警。** 现有任务级 CPU、内存告警与 5xx 告警覆盖两个容器；共用栈已有数据库连接数与存储空间告警。来源：Agent 自定。

**D21 `/api/readyz` 公开且不限流。** 备选：只在内网检查。理由：冒烟要经公网验证整条链路，响应只含状态。来源：路径为 Agent 自定（协调），不限流为 Agent 自定。

**D22 integration-curryxu 两个场景改为只断言没有账号接口与账号表。** 下一个 change 加接口与表时不必再改。来源：Agent 自定（协调）。场景名「接口契约里只剩探针」与新断言不完全相符但保留：`MODIFIED` 不允许删改场景名（`validate --strict` 报错），改名只能把整条需求删掉重建。来源：Agent 自定。

**D23 只给后端容器开 ECS 容器重启策略：`RestartPolicy` `Enabled: true`、`RestartAttemptPeriod: 60`，两个容器仍 `Essential`。** 备选：不开（后端一退出就换整个任务，页面跟着中断）；后端改为非 `Essential`（坏版本不再触发断路器）。依据 AWS 文档 container-restart-policy 与 CloudFormation `AWS::ECS::TaskDefinition` 的 `RestartPolicy`（协调会话查过）：Fargate 支持（Windows 除外），`Essential` 容器可用。边界：
- 容器须运行满 `RestartAttemptPeriod`（可设 60 到 1800 秒）才会原地重启；之内退出照旧按 `Essential` 停掉任务，所以启动即崩的版本仍触发断路器。
- 只针对进程退出；健康检查判不健康（进程卡死）仍换整个任务。
- 任务启动阶段站点要等后端健康（D26）：这时后端起不来，站点不会启动，新任务不接流量。

CI 与执行角色无需新权限，费用 0。仓库固定的 cfn-lint 1.64.0 对这个写法检查通过（协调方验证）。线上没有办法安全地触发后端崩溃，这条行为的证据只到模板断言与 AWS 文档。来源：Agent 自定（协调）。依据 arch.md §6「可用性」。

**D24 实施中的三处取舍。**(a) 后端仓库 `curryxu-blog-api` 与站点仓库一样保留 `EmptyOnDelete` 与 `ScanOnPush`（删 `base` 栈时后端镜像一并删除，README 已写明）。(b) arch.md §1 数据库行的备注改为「与线上共用 RDS 的主版本一致」，基线版本 v1.3 → v1.4（含本 change 对 §1、§8 的修改）。(c) `app.yaml` 的参数 `ApiLogGroupName` 默认值取 `/ecs/curryxu-blog/api`，偏离 plan 的「默认均为空串」：cfn-lint W1030 不接受空默认值，又不想加忽略规则；发布与回滚仍显式传入，`base` 缺任一新输出时发布照旧失败。来源：协调者决定，owner 2026-12-27 批准，见待办 79。

**D25 实现细节。**
- `DB_HOST` 为空串视为未设（回落到 `DATABASE_URL`）；`DB_NAME`、`DB_USER`、`DB_PASSWORD` 为空串视为缺失；`DB_SSLMODE` 不限取值（缺省 `verify-full`）。
- 后端健康检查命令里的 `urlopen` 不另设超时（由容器健康检查的 `Timeout` 5 秒兜底）；后端容器不设 `StopTimeout`。
- 迁移容器名与日志流前缀为 `migrate`；`migrate.yaml` 的参数没有默认值；`run-task` 与应用服务一样用 ALB 子网的前两个。
- `base` 栈新增资源的逻辑 ID 为 `ApiRepository`、`ApiLogGroup`、`DbIngressFromWebTask`，执行角色内联策略名 `read-blog-db-secret`。
- 回滚（D15 补充）：后端镜像存在而 `base` 输出 `ApiLogGroupName`、`DbHost`、`DbSecretArn` 缺任一项时，在部署前停止；只回滚站点时后端参数只传空的 `ApiImageTag=`。
- `dev.sh` 不覆盖已经设置的 `API_INTERNAL_URL`。

来源：Agent 自定。

**D26 站点等后端健康后才启动：`web` 容器 `DependsOn` `api` `HEALTHY`（只在带后端时），服务宽限期 90 → 180 秒。** 依据 site-deployment「新版本的站点与后端都通过健康检查后才接收流量」：负载均衡只检查站点，不加这条，站点会先于后端接流量。备选：让负载均衡的检查路径经过后端（要改 `base` 栈，且数据库或后端故障会牵连页面，与 D5 冲突）。不设 `startTimeout`。行为：
- 依赖只在任务启动时判定，后端之后原地重启（D23）不影响站点；任务停止时顺序相反，先停站点再停后端。
- 后端启动即退出仍按 `Essential` 停任务。
- 后端进程在但一直不健康时站点不启动，任务进不了 `RUNNING`：宽限期内服务调度器忽略健康检查失败，之后按不健康替换任务；Fargate 默认 3 分钟的启动超时是另一道兜底。两条都没有在线上试过。

来源：协调者决定，owner 2026-12-27 批准，见待办 79。

宽限期算法（**由 AWS 文档推断，没有在线上试过**）：
- 宽限期是任务「first started」之后服务忽略健康检查失败的时间（`healthCheckGracePeriodSeconds`）。文档没写从任务生命周期的哪一刻起算，而负载均衡目标在 `ACTIVATING` 阶段就注册；这里保守地从后端容器启动起算。若实际从 `RUNNING` 起算，余量只会更大。
- 容器健康检查第一次何时运行，ECS 文档只说 `Interval` 是两次检查的间隔。按 Docker 文档（启动后过一个 `Interval` 才第一次检查）取 30 秒，不指望更早。
- 站点启动时间：本机 `--cpus=0.25` 实测约 2 秒（不是 Fargate 的 CPU），预算取 30 秒。
- 负载均衡：新注册的目标只需一次检查成功就算健康（AWS 文档 load-balancer-healthcheck；`HealthyThresholdCount: 2` 只用于从不健康恢复）。检查间隔 30 秒，站点刚好错过一次时再等 30 秒。
- 合计 = 后端通过检查的时刻 + 站点启动 + 30：
  - 后端第一次检查通过：实测站点时间下 30 + 2 + 30 = 62 秒；用满站点预算是 30 + 30 + 30 = 90 秒，正好到原宽限期，没有余量。
  - 第二次才通过（两次检查各至多 5 秒超时，约 70 秒）且用满预算：70 + 30 + 30 = 130 秒，超过 90，所以 90 不够。
  - 第三次才通过（约 105 秒）：105 + 30 + 30 = 165 秒，仍在 180 之内，取 180。
  - 即使负载均衡按两次检查算（多 30 秒），180 仍盖得住第二次通过的情形（160 秒）。
- 这里说「不够」是指宽限期盖不住；超出后是否真的被替换，还要看目标是否已被判为不健康，本算法不依赖这一点。
- 改宽限期而不缩短后端检查的 `Interval`：单独把它改到 10 秒，第二次通过的情形约为 30 + 30 + 30 = 90 秒，仍没有余量，第三次通过（约 45 秒）就是 105 秒；它还会改变任务整个生命周期里判定卡死的快慢（连续 3 次失败从约 90 秒变约 30 秒），并让 0.25 vCPU 上的检查频率变为 3 倍。代价：新任务健康检查不过时，最多晚 90 秒才被替换。没有删掉任何检查。
- 首次发布时要看任务从创建到 `RUNNING`、到目标健康各用了多久。

**D27 数据库连接池开 `pool_pre_ping`。** 数据库重启、故障切换或回收空闲连接后，池里的连接已经失效，不检查的话下一次就绪检查返回 503。代价是每次取连接多一次往返。由真实 PostgreSQL 上的集成测试证明。来源：协调者决定，owner 2026-12-27 批准，见待办 79。

**D28 verify 之后的三处修改。**(a) 实施时改了不在 plan Task 4 文件清单里的 `deploy/tests/assert_queries.py`：只给假共用栈加三条假数据（`DbEndpoint`、`BlogDbSecretArn`、`DbSecurityGroupId`），断言未改。(b) D13 漏了 `cloudformation:TagResource`：部署都带 `--tags`，AWS 权限参考表把它列在 `CreateChangeSet`、`ExecuteChangeSet` 之下，CI 角色又是第一次新建带标签的迁移栈。把它加进应用栈与迁移栈的变更集语句，资源范围不变。协调者在线上核对过同类角色带这条权限、博客现有角色没有；加上后的效果要到首次发布才能确认。(c) 发布脚本在构建任何镜像之前先查一次后端仓库，权限被拒时提示运行 `deploy/deploy.sh ci-role` 并说明线上没有变化；不加权限。来源：协调者决定，owner 2026-12-27 批准，见待办 79。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §1 数据库版本 | 改基线为 16 并统一本地与测试（D18） | 基线修改，G1 批准 |
| arch §1 计算「web、api、worker 三个服务」 | api 为站点任务内的容器，无 worker（D1） | **偏离**：成本；G1 批准 |
| arch §1 密钥与配置、IaC、CI/CD、Region | 密码放 Secrets Manager；非敏感值在任务定义（沿用已批准偏离）；CloudFormation；OIDC 与手动批准 | 否 |
| arch §2 绿灯 `make check` | 模板断言、脚本测试、镜像检查随各任务扩充 | 否 |
| arch §3 分层、接口、数据库约定 | 只改 `core/config` 与 `core/db`；不加接口、表、迁移 | 否 |
| arch §4 配置、超时、日志、依赖 | 环境变量加 pydantic-settings；连接与语句超时（D11）；不记录密码；无新依赖；基础镜像带主版本标签（D19） | 否（D19 推翻的是已归档 change 的决定，不是基线条款） |
| arch §5 测试分层 | 见 Test Strategy；数据库测试连真实 PostgreSQL | 否 |
| arch §6 成本、备份 | 月增约 1.8 美元，预算内合计约 12（上限 20）；备份属共用库 | 否 |
| arch §7 安全 | TLS 校验、最小权限、后端端口不开放；同源访问不需要 CORS | 否 |
| arch §8 发布、回滚、日志、健康检查 | 迁移先于应用；镜像标签回滚；日志 14 天；`/healthz`、`/readyz` | 否（§8 文字随实施更新） |
| arch §8 告警（含数据库） | 不新增（D20）；数据库连接数与存储告警已在共用栈 | 否 |
| arch §9 工具链排除 | 不新增工具目录 | 否 |
| docs/baseline/design.md | 不涉及界面 | 不适用 |
| prod §8 AC-1、AC-2、AC-4、AC-5、AC-6 | 无内容展示、登录功能、成本调用、个人数据与页面 | 不适用 |
| prod §8 AC-3 | 数据库或后端不可用的场景 | 否 |

## Risks / Trade-offs

- [两个容器同在一个任务：后端出问题会连累页面] → 后端运行满 60 秒后进程退出时只原地重启它（D23）；启动不连数据库，`/healthz` 不依赖数据库。仍会换整个任务的情形：启动 60 秒内退出（部署时由断路器回滚）、进程卡死被健康检查判不健康。
- [启动 60 秒之后才反复崩溃的版本不触发断路器] → 页面正常、接口间歇不可用，发布可能显示成功；冒烟的 `api-readyz` 只能发现检查那一刻不可用的情况。发现后查后端日志并回滚。
- [0.25 vCPU 两进程，启动变慢] → 保留健康检查 `StartPeriod` 60 秒，宽限 180 秒（D26）；CPU、内存告警观察。
- [站点要等后端首次健康检查通过才启动，每次换任务（发布、重启、扩容、故障替换）多花约 30 秒] → 发布时旧任务继续服务；单任务故障替换期间的中断相应变长。首次发布时看实际启动时间（D26）。
- [1 GB 内存不够] → 现有内存告警；改 `app.yaml` 默认值即可升。
- [占用共用数据库连接] → 单任务、默认连接池，滚动发布时短暂翻倍；余量充足且共用栈有连接数告警，后续 change 上业务接口时复核。
- [RDS 根证书轮换] → 区域包含当前全部根 CA；更换时更新文件并发布。
- [`/api/readyz` 被刷] → 每次一个 `SELECT 1`、2 秒超时；出现再限流。
- [迁移成功而应用发布失败] → 迁移按扩展 / 收缩向前兼容，旧版本继续可用。
- [`blog_app` 没有建表权限（PostgreSQL 15 起非属主默认不能在 `public` 建表）] → 代码层面已确认：建库脚本把库 `blog` 的属主设为 `blog_app`。线上实际执行情况以首次迁移为准；迁移失败时应用不更新，线上保持旧版本。

## Migration Plan

**主人的手动步骤（一次，电脑上，管理员凭证）**：合并 PR 后、批准发布前：

1. 仓库主目录 `git switch main && git pull`。
2. `deploy/deploy.sh infra`，看到「监听器快照正常」。
3. `deploy/deploy.sh ci-role`（需要 `gh` 已登录），看到角色 ARN；两个 GitHub secrets 值不变，不用重填。
4. 手机或电脑打开 GitHub Actions 里停在审批的 `deploy` 运行，批准 `production`；冒烟 7 项通过后，手机打开首页与 `/api/readyz`。首次发布时在 ECS 控制台看新任务的创建、启动和目标健康时间，核对 D26 的推断。

这样足够：`deploy.local.env` 已有 `infra.sh` 需要的值；两条命令之间没有新的跨栈引用（D7），`ci` 栈只导入已存在的执行角色导出，先后颠倒也不会失败，按上面的顺序写进文档即可。合并到批准之间不要批准别的发布。

**预算**：博客预算 `curryxu-blog-monthly` 已经存在（上限 20 美元），上线不新建预算，没有变化。

**停在任何一步线上是什么样**

| 停在 | 线上 | 恢复 |
|---|---|---|
| 合并后未做任何事 | 旧版本（只有站点） | — |
| 没跑 `infra` 就批准 | 旧版本；发布在最前面报缺基础设施 | 跑两条命令，重跑工作流 |
| 只跑了 `infra` | 旧版本；多了空仓库、日志组、入站规则。批准则在查后端仓库时被拒绝，栈未改 | 跑 `ci-role` 后重跑 |
| `infra` 中途失败 | 旧版本；CloudFormation 回滚 `base` | 看事件后重跑 |
| 两条都跑了未批准 | 旧版本 | — |
| 镜像构建或推送失败（含基础镜像下载失败） | 旧版本 | 重跑工作流并重新批准 |
| 迁移失败或超时 | 旧版本；事务内 DDL 回滚 | 看 `/ecs/curryxu-blog/api` 日志，修复后重跑 |
| 应用栈更新失败 | 断路器回到旧版本；库已迁移（不影响旧版本） | 修复后重跑 |
| 冒烟失败 | 新版本在线，页面可用性按失败项判断 | 修复，或 `deploy/deploy.sh rollback <旧标签>`（只剩站点，`api-readyz` 会失败，属预期） |

**删除顺序**：app、migrate、ci，最后 base。

## Test Strategy

| Scenario | 证明层 |
|---|---|
| integration 契约无账号接口；探针；账号接口 404 | 后端单元 / 集成（pytest） |
| integration 两个迁移场景 | 后端集成（真实 PostgreSQL 16） |
| 就绪经域名；接口由后端应答；其他地址不暴露 | e2e（经站点请求）+ 镜像检查（D17）；线上由冒烟与人工验收 |
| 后端连不上时首页仍返回 200 | 镜像检查（停掉后端容器） |
| 数据库故障两个场景 | 后端集成 + 镜像检查 |
| 无 TLS 拒绝；报错不含密码 | 后端集成 / 单元；线上 TLS 成功由冒烟 |
| 端口不开放（3000、8000） | 模板断言（安全组只放行 3000、后端监听回环）；线上人工 `nc` |
| 迁移三个场景、基础设施未就绪两个场景 | 部署脚本测试（假 aws） |
| 发布成功、起不来保持旧版、构建失败 | 模板断言（两容器 essential、断路器、站点依赖后端 `HEALTHY`）+ 脚本测试；「发布期间无非 200」上线时人工观察 |
| 回滚三个场景 | 脚本测试；线上演练可选 |
| 后端进程退出后原地恢复三个场景 | 只有模板断言（重启策略、`Essential`、健康检查）加 AWS 文档；线上不演练（D23） |
| 冒烟场景 | 脚本测试（假 curl） |

**本次发布的验收项**（不写进规格）：上线后页面与之前一致，由现有页面测试与 e2e 原样通过，加主人手机查看首页证明。

## Open Questions

- 库 `blog` 当前是否为空（查不到，以首次迁移为准）；有同名旧表会使迁移失败。
