# Design

<!-- 这是 change 级的技术设计，不是项目设计基线 docs/baseline/design.md。 -->

## Context

动机与范围见 proposal.md。现状（均已读源码或文档核实；对 AWS 没有做任何调用）：

- **站点** `apps/web`：Next.js 16，服务端渲染 + Server Action + `proxy.ts`。运行时读 `SITE_ORIGIN`、`AUTH_API_BASE_URL`、`AUTH_API_SERVICE_KEY`（敏感）、`TRUSTED_PROXY_HOPS`（默认 1）、`NODE_ENV`（决定 Cookie 的 `Secure`）。**没有 Dockerfile，没有 `/healthz`**，`next.config.ts` 没有 standalone 输出。站点源码里没有任何地方调用 `apps/api`（生成的接口客户端只出现在测试与边界检查里），所以**站点上线不需要后端与数据库**。
- **后端** `apps/api`：有 Dockerfile 与 Alembic 迁移，但没有业务接口，也没有调用方。本 change 不部署它（D7）。
- **仓库**没有 `infra/` 与 `deploy/`；CI 只有 `ci.yml`（check、e2e、security）。远端是 GitHub `CurryXuXiaoGang/curryxu`。
- **参考一：`/Users/cxu160/curryxu`**（owner 指定的前端部署参考）是静态下载站：S3 + CloudFront + ACM（us-east-1）+ Route 53，`scripts/deploy.sh` 手写、没有 IaC。可借用的是同一 AWS 账号、同一个 `curryxu.com` 托管区，以及「带哈希的静态资源长缓存、HTML 每次回源确认」的缓存做法；不能照搬：站点是服务端渲染。它的 ACM 证书在 us-east-1 且属于 CloudFront，ALB 用不了。
- **参考二：`/Users/cxu160/curryxuxiaogang/mysecretary/deploy`**（owner 指定的部署方法）：三个 CloudFormation 栈、幂等 bash 脚本、ECS Fargate ARM64、GitHub Actions 经 OIDC 发布。其 `base.yaml`（只读核对）：
  - ALB `mysecretary-alb`（逻辑 ID `LoadBalancer`）、443 监听器（`HttpsListener`，默认动作转发到 `mysecretary-tg`，默认证书只含 `mysecretary.curryxu.com`，**没有通配证书**）、80 监听器（`HttpListener`，301 到 443，保留主机名与路径）、安全组 `AlbSecurityGroup`；目前**没有任何监听器规则**；
  - 开启了 ALB 访问日志（S3 桶，保留 30 天）；ECS 集群 `mysecretary`；告警主题与预算；
  - 导出只有 `mysecretary-base-{AlertTopicArn,RepositoryUri,ClusterName,TargetGroupArn,TaskSecurityGroupId,DbEndpoint,DbSecretArn,JwtSecretArn,SesIdentityArn,SesFromAddress}`——**不导出 ALB、监听器与 ALB 安全组**，博客要靠脚本只读查询后以参数传入；
  - 默认 VPC 与 `curryxu.com` 托管区不属于它的栈（脚本按名字查）。
  - README 记录了两个教训：CI 角色缺 IAM 写权限会让发布回滚后栈卡在 `UPDATE_ROLLBACK_FAILED`；公司网络会让 `aws` 命令出现 SSL 错误，要换网络。
- **约束**：owner 本机连不上 `curryxu.com`（公司网络），线上检查要在别的网络或由 CI 做；站点的 `AUTH_API_SERVICE_KEY` 要与「我的秘书」的 `auth.trusted_client_ip_keys` 中的一个相同；owner 2026-12-22 要求「最省钱」「预算只统计博客、上限 20 美元/月」，并同意共用「我的秘书」的 ALB 与集群、暂不部署后端与数据库。

## Goals / Non-Goals

**Goals:**
- 按 specs 的 9 条需求，把站点部署到 `https://blog.curryxu.com`，用 CloudFormation 与 bash 脚本，方法照「我的秘书」。
- 费用压到最低：共用已有的 ALB、集群、告警主题；不建后端、数据库、第二个镜像仓库。
- 一次发布可以重复、可以失败后保持旧版、可以回滚；日常发布不依赖 owner 本机网络。
- 说清共用 ALB 对承载支付宝回调的「我的秘书」有什么影响、怎么回退。

**Non-Goals:**
- 不部署后端、数据库、CloudFront、worker、SQS、S3、SES；不配自动扩缩；不做站点调用后端的通道；不做自动销毁脚本；不做 staging。
- **不改「我的秘书」的仓库、模板、栈与 CI**；对它只做只读查询（栈资源、栈输出、监听器、规则、目标组健康）。

## Decisions

G1（2026-12-22）：owner 看过规划汇报（含共用 ALB 的风险与回退、三项基线偏离、预算只统计博客且上限 20）后答复「全部接受，开始实现」。下面各条的来源因此记为「人确认（owner 2026-12-22）」，括号里保留这一条原先由谁提出（Agent 自定的写明）。

**D1 用 CloudFormation + bash 脚本，不用 CDK 和 Terraform** —— 备选：CDK（owner 否决）；Terraform（arch.md 原定）—— 理由：owner 要求；与「我的秘书」同一套做法 —— 来源：人确认（owner 2026-12-22）—— 依据：**偏离基线：arch.md §1「基础设施即代码 = Terraform」、§3 目录树 `infra/`、§9 `infra/**/.terraform/`、§10「Terraform plan 的摘要」、「已确认的默认值」里的 Terraform**——已批准（owner 2026-12-22），基线文件在 apply 阶段按 D19 的清单修订。

**D2 域名 `blog.curryxu.com`；证书用博客自己的 ACM 证书（ap-southeast-1，DNS 验证），记录写进已有的 `curryxu.com` 托管区，A 别名指向共用的 ALB** —— 备选：复用「我的秘书」的证书（只含 `mysecretary.curryxu.com`，不能用）；通配符证书（影响面更大，也要改它的监听器默认证书）—— 理由：ACM 公有证书免费；用 `ListenerCertificate` 加到监听器的 SNI 证书列表，**默认证书不动**；`infra.sh` 在创建前检查 `blog.curryxu.com` 是否已有记录，有就停止 —— 来源：人确认（owner 2026-12-22；域名由 owner 提供，其余原为 Agent 自定）—— 依据：arch.md §1「域名与证书」。

**D3 三个栈，前缀 `curryxu-blog`：`curryxu-blog-base`、`curryxu-blog-app`、`curryxu-blog-ci`** —— 备选：照搬「我的秘书」的 base/app/ops；单栈 —— 理由：
- **base**（用管理员凭证从本机部署，CI 不碰）：ECR 仓库、站点任务安全组、证书、**监听器证书与监听器规则（对共用 ALB 的写操作）**、站点目标组、DNS 记录、执行角色、日志组、告警、预算；
- **app**（CI 部署）：站点的任务定义与服务（在共用集群里），**不含任何 IAM、日志组、告警、对 ALB 的修改**；
- **ci**（只在首次或改权限时部署，管理员凭证）：GitHub OIDC 角色。

对共用 ALB 的写操作只放在管理员才能部署的 base 栈里，CI 角色碰不到「我的秘书」的监听器；IAM 与日志组放 base，还避开了「我的秘书」README 记录的「CI 角色改不了 IAM → 回滚 → 栈卡住」—— 来源：人确认（owner 2026-12-22；原为 Agent 自定）—— 依据：arch.md §7「IAM 按最小权限」「GitHub Actions 用 OIDC」。

**D4 与「我的秘书」共用与单建**（owner 2026-12-22 决定：最省钱，共用 ALB 与集群；暂不部署后端与数据库）—— 备选：全部单建（上一版方案，约 84 美元/月）—— 理由：

| 资源 | 决定 | 理由 |
|---|---|---|
| 账号、区域、默认 VPC 与子网、`curryxu.com` 托管区、GitHub OIDC 身份提供商 | **共用** | 本来就不属于「我的秘书」的栈，账号级唯一 |
| ALB（监听器 443 与 80、TLS 策略、访问日志、ALB 安全组） | **共用** | 省 ALB 小时费与两个公网 IPv4，约 27 美元/月；接入方式与影响见 D22 |
| ECS 集群 `mysecretary` | **共用** | 集群本身不收费，共用只是少建一个；代价是生命周期绑定（D22 第 6 点） |
| 告警 SNS 主题（邮箱已订阅并确认） | **共用** | 免建主题与订阅确认；告警名带 `curryxu-blog-` 前缀以便区分 |
| 证书、目标组、监听器规则、任务安全组 | **单建** | 无法共用：证书不含博客域名；规则、目标组必须是博客自己的 |
| ECR 仓库、密钥、日志组、执行角色、预算 | **单建** | 按项目隔离，几乎不收费（仓库与日志按量，密钥 0.40 美元/月） |
| RDS 数据库、后端镜像仓库与服务 | **本 change 不建** | D7；后端上线时共用「我的秘书」的 RDS 实例，做法见 D8 |

—— 来源：人确认（owner 2026-12-22；共用范围由 owner 决定，逐项划分原为 Agent 自定）—— 依据：arch.md §1「计算」「数据库」、§6「月度 AWS 成本」。

**D5 入口用共用 ALB 直连，暂不前置 CloudFront** —— 备选：现在就加 CloudFront（与 owner 指定的参考 `/Users/cxu160/curryxu` 一致）—— 理由：站点目前只有首页、登录、注册、账号和协议页，**没有需要边缘缓存的公开内容**；加 CloudFront 要处理 us-east-1 证书（多一个区域的栈）、只缓存 `/_next/static/*` 的缓存策略（默认缓存策略会缓存带 Cookie 的 HTML，arch.md 禁止）、锁定源站、`TRUSTED_PROXY_HOPS` 改为 2；共用 ALB 又不能给整个 ALB 加「只接受 CloudFront」的限制。**首个有可缓存内容的 change 引入 CloudFront，并同步改 D21 的跳数。** `/_next/static/*` 的文件名带内容哈希，Next 已默认返回 `immutable` 长缓存 —— 来源：人确认（owner 2026-12-22；原为 Agent 自定）—— 依据：**偏离基线：arch.md §1「CDN 与边缘缓存 = CloudFront」**（已批准，owner 2026-12-22）。

**D6 站点一个 Fargate 服务，共用集群：ARM64、固定 1 个任务、起步 0.25 vCPU / 0.5 GB，滚动发布、断路器自动回滚，不配自动扩缩** —— 备选：0.25 vCPU / 1 GB（+1.6 美元/月）；0.5 vCPU / 1 GB（上一版，+9 美元/月）—— 理由与依据：
- 0.25 vCPU / 0.5 GB 是 Fargate 的最小规格；owner 要求「能跑起来的最小规格」，容量假设是并发低于 50（arch.md §6）；
- 站点的负载很轻：首页静态；登录、注册只是表单与带 15 秒超时的认证服务调用；账号页服务端渲染一次；没有数据库、没有图片优化、没有大依赖；
- **设计时没有实测数据**（不能部署）。所以把规格做成参数 `WebCpu`、`WebMemory`（默认 `'256'`、`'512'`），并让 `scripts/check-web-image.sh` 在 apply 阶段做**资源探测**：容器加 `--memory=512m --cpus=0.25`，并发 10 路、共 200 个请求打 `/`、`/login`、`/register`、`/healthz`，要求全部 200、没有被 OOM 杀掉、`docker stats` 采样的内存峰值低于 410 MB（512 MB 的 80%），并把实测数字打印出来记入 verification.md；
- **升级路径**：探测不过，或上线一周内 `MemoryUtilization` 峰值超过 80%、出现 `OutOfMemoryError` 停止原因，先改 `WebMemory` 为 `'1024'`（0.25 vCPU / 1 GB，约 10.6 美元/月）；`CPUUtilization` 持续超过 70% 或首页响应明显变慢，再改 `WebCpu` 为 `'512'`（0.5 vCPU / 1 GB，约 18 美元/月）；两个指标各有一条告警（D13）；
- 其余：滚动发布最小健康比例 100%、最大 200%，新任务通过健康检查才替换旧任务；断路器开启并回滚；启动较慢，健康检查宽限期 90 秒；任务放在**共用 ALB 所在的两个子网**，带公网 IP（不建 NAT 网关，省每月约 40 美元），安全组只放行 ALB 到 3000 端口；要扩就改 `app.yaml` 里 `WebDesiredCount` 的默认值再发布（一次性的用本机的 `WEB_DESIRED_COUNT`，见 README），`release.sh` 每次都显式传入模板默认值（D9）；`worker` 不部署——还没有代码。
—— 来源：人确认（owner 2026-12-22；规格最小化由 owner 要求，具体数值与依据原为 Agent 自定）—— 依据：arch.md §1「计算」、§6「容量假设」「可用性 99.5%」。

**D7 后端与数据库本 change 不部署** —— 备选：照上一版同时部署（+约 36 美元/月）—— 理由：站点现在不调用后端，后端没有业务接口、没有调用方；owner 2026-12-22 决定等第一个用到后端的 change 再部署；因此本 change 不建后端镜像仓库、后端服务、迁移任务、数据库安全组、数据库密钥，发布也没有迁移步骤；上线时的做法见 D8 —— 来源：人确认（owner 2026-12-22）—— 依据：arch.md §1「数据库」（延后）、§8「迁移先于应用部署」（届时执行）。

**D8 后端上线时的做法与版本问题（供 owner 现在确认方向；不属于本 change 的任务）** —— 备选：新建 RDS（上一版方案）；Aurora —— 理由：owner 要求届时共用「我的秘书」的 RDS 实例（`mysecretary-db`，`db.t4g.micro`）。做法：
- **库与用户**：在共用实例里新建数据库 `curryxu` 与用户 `curryxu_app`，只授予该库的权限，`REVOKE CONNECT … FROM PUBLIC`；后端用这个用户连接，**不用主账号**；建库建用户用一次性 Fargate 任务以「我的秘书」的数据库密钥（`mysecretary/db`）里的主账号执行 SQL，由 owner 用管理员凭证触发，密钥内容不进 CI；`DATABASE_URL` 存成博客自己的密钥 `curryxu-blog/database-url`（口令由脚本生成）。
- **网络**：数据库安全组只放行「我的秘书」的任务安全组。后端任务要连库有两条路：(a) 后端任务直接使用它导出的 `mysecretary-base-TaskSecurityGroupId`——不改它的栈，代价是与秘书任务共用一个安全组；(b) 用独立的 `AWS::EC2::SecurityGroupIngress` 给它的数据库安全组加一条入站——要改它栈里的资源，它的栈将来更新该安全组时可能把这条规则撤掉。倾向 (a)，由那次 change 与 owner 确认。
- **版本**：该实例是 **PostgreSQL 16**，arch.md §1 要求 **18**。那次 change 要么记「偏离基线：arch.md §1 数据库行」并由 owner 批准，要么先由「我的秘书」自己升级实例（主版本升级要停机窗口、影响支付与秘书，不能由博客的 change 代做）。后端用 SQLAlchemy 2、psycopg 3、Alembic，16 上可用，迁移要避开只有 18 才有的语法；集成测试用的 PostgreSQL 容器版本要与线上一致，否则测试会掩盖不兼容。
- **容量与恢复**：1 GB 内存的实例两个应用共用连接数，后端连接池设小（≤ 5）；沿用实例的 7 天备份与时间点恢复，恢复会带上两个库，RPO/RTO 同「我的秘书」。
- **迁移与发布**：后端上线时加回两段式发布——先只换迁移任务定义的镜像标签并运行一次性迁移任务，成功后再换服务标签；迁移向前兼容（arch.md §3、§8）。
- **成本**：共用实例 0 新增；后端 0.25 vCPU / 0.5 GB 约 9 美元 + 任务 IPv4 3.65 美元，约 12.7 美元/月。
—— 来源：人确认（owner 2026-12-22；共用由 owner 决定，细节原为 Agent 自定） —— 依据：arch.md §1「数据库」、§3「数据库约定」、§8。

**D9 发布一段式：推送镜像 → 部署 app 栈 → 等服务稳定 → 冒烟** —— 备选：沿用两段式（后端上线再加）—— 理由：没有迁移就没有必要先换迁移标签。`release.sh` 的顺序：构建并推送镜像（标签 = git 短 SHA，工作区有改动带 `-dirty-<哈希>`；标签已在仓库就跳过构建）；部署 app 栈（新 `WebImageTag`，并把 `app.yaml` 里 `WebCpu`、`WebMemory`、`SiteOrigin`、`AuthApiBaseUrl`、`TrustedProxyHops`、`WebDesiredCount` 的默认值显式传入——`aws cloudformation deploy` 更新已有栈时会沿用没传的参数的旧值，不显式传的话，改模板默认值再发布不会生效；verify #1 的 W2 之后补）；`ecs wait services-stable` 并确认主部署是这次的任务定义；冒烟由调用方运行。镜像构建失败时不更新任何栈 —— 来源：人确认（owner 2026-12-22；原为 Agent 自定）—— 依据：arch.md §8「发布」。

**D10 秘密与配置：敏感值只有一个，放 Secrets Manager 并注入任务；非敏感配置写在任务定义的环境变量里，不放 SSM** —— 备选：非敏感配置放 SSM Parameter Store（arch.md 原写法）；敏感值也放 SSM SecureString（免费，省 0.40 美元/月，但偏离 arch.md §7「密钥放 Secrets Manager」）—— 理由：
- 敏感：`curryxu-blog/auth-service-key`（`AUTH_API_SERVICE_KEY`，由 owner 本机文件经 `secrets.sh` 上传，值不经过 CloudFormation），用 ECS 的 `Secrets` 注入；执行角色只被授权读 `curryxu-blog/*` 前缀；站点不带 `NEXT_PUBLIC_` 前缀，浏览器拿不到。没有数据库口令、没有 `DATABASE_URL`。
- 非敏感：`SITE_ORIGIN=https://blog.curryxu.com`、`AUTH_API_BASE_URL=https://mysecretary.curryxu.com/api`、`TRUSTED_PROXY_HOPS=1`、`NODE_ENV=production`，写在 `app.yaml` 的参数与环境变量里，随 PR 评审与版本管理。
- 任务不调用任何 AWS API，所以**不建任务角色**，只有执行角色。
—— 来源：人确认（owner 2026-12-22；原为 Agent 自定）—— 依据：arch.md §7「密钥放 Secrets Manager」；**偏离基线：arch.md §1「密钥与配置 = Secrets Manager + SSM Parameter Store（非敏感配置）」的 SSM 部分**（已批准，owner 2026-12-22）。

**D11 站点镜像：新增 `apps/web/Dockerfile`，Next standalone 输出，只在镜像构建时开启** —— 备选：镜像里带全部依赖并 `next start`（镜像约大 3 倍）；`output: 'standalone'` 一直开着（会让 `next start`、`make e2e` 出警告）—— 理由：`next.config.ts` 读构建参数 `NEXT_OUTPUT=standalone` 才启用，本地开发、`make check`、`make e2e` 与现在完全一致；多阶段构建，运行阶段只拷 `.next/standalone` 与 `.next/static`，非 root 用户（uid 10001），`HOSTNAME=0.0.0.0`、`PORT=3000`；基础镜像用 ECR Public 上 Docker 官方镜像的镜像站（`public.ecr.aws/docker/library/node:26-slim`，不用 `latest`，避开 Docker Hub 匿名拉取限流）；`make build` 增加站点镜像构建；后端 Dockerfile 不改 —— 来源：人确认（owner 2026-12-22；原为 Agent 自定）—— 依据：arch.md §4「Docker 基础镜像不用 `latest`」、§2「构建」。

**D12 站点新增 `/healthz` 与 HSTS 响应头，并保证重定向地址使用公开域名** —— 备选：HSTS 放在 ALB 监听器属性里（共用 ALB，不能改）；用 `/` 当健康检查 —— 理由：`app/healthz/route.ts` 返回 `{"status":"ok"}` 与 `Cache-Control: no-store`，不读认证服务、不读会话，所以「我的秘书」宕机不会让站点被判不健康（BR-10）；HSTS 写在 `next.config.ts` 的 `headers()`，值 `max-age=31536000`，**不加 `includeSubDomains` 和 `preload`**——`curryxu.com` 的根域名与其他子域名属于别的项目；`proxy.ts` 用 `new URL(location, request.url)` 生成重定向地址，站点在 ALB 后面，`request.url` 的主机与协议是否正确**只有真实容器才能证明**——镜像检查脚本带 `Host`、`X-Forwarded-Host`、`X-Forwarded-Proto` 请求 `/account`，断言 `Location` 以 `https://blog.curryxu.com/login?next=%2Faccount` 开头；不满足时的最小修复是在 `proxy.ts` 里用 `SITE_ORIGIN` 构造重定向地址（plan 的 Task 2 写成条件步骤）—— 来源：人确认（owner 2026-12-22；原为 Agent 自定）—— 依据：arch.md §7「全程 HTTPS，开启 HSTS」、§8「健康检查」、prod.md BR-10。

**D13 日志、告警与预算** —— 备选：另建 SNS 主题；不建预算；账号整体预算（上一版的 80）—— 理由：日志组 `/ecs/curryxu-blog/web` 保留 14 天；四条告警发到「我的秘书」的告警主题：博客目标组不健康主机数 ≥ 1、博客目标组 5xx 5 分钟内 ≥ 10、服务 `MemoryUtilization` 持续超过 80%、`CPUUtilization` 持续超过 70%（后两条服务于 D6 的规格评估；指标名大小写敏感，`CPUUtilization` 才是 `AWS/ECS` 的指标名，模板断言有允许名单）。**5xx 用 5 分钟计数而不是 arch.md §8 写的「5xx 比例」，这是对基线措辞的有意取舍（Agent 自定，verify #1 的 S8 之后补记；owner 2026-12-23 评审基线修订与部署文件时通过，见 verification.md）**：容量假设是并发低于 50，请求很少时一次 5xx 就能让比例到 100%，计数 ≥ 10 更稳；计数告警的清单经 G1 批准；预算 `curryxu-blog-monthly`，上限参数 `BUDGET_LIMIT_USD` **默认 20（owner 2026-12-22 指定：只统计博客）**，实际超 80% 或预测超 100% 发邮件。**只统计博客的办法**：预算带成本筛选 `TagKeyValue = user:Project$curryxu-blog`，博客的资源都打标签 `Project=curryxu-blog`（栈标签、`secrets.sh` 的 `--tags`、ECS 服务 `PropagateTags: SERVICE`）。**owner 要在「账单与成本管理 → 成本分配标签」里激活用户定义的标签 `Project`**（「我的秘书」的栈也用这个键，值是 `mysecretary`，激活后互不影响；激活后最长 24 小时开始统计，只统计激活之后的费用）。`infra.sh` 部署前用 `ce list-cost-allocation-tags` 查它是否已激活：没激活就提示并以 `CreateBudget=false` 部署其余资源，激活后重跑 `deploy/deploy.sh infra` 再建预算（不在未激活时建带标签筛选的预算，那种行为没有验证过）。**统计口径的局限**：按标签只能统计能打标签的资源——Fargate 任务、密钥、日志组、ECR、告警；任务的公网 IPv4（约 3.65）与共用的 ALB 不能按标签归到博客，不在这条预算里。博客可统计的部分估算约 10 美元（D20），上限 20 留了一倍的余量；账号整体的花费仍由「我的秘书」已有的 `mysecretary-monthly` 看。博客访问记录会写进「我的秘书」ALB 的访问日志桶（保留 30 天）——博客因此不必另开访问日志，也要知道访客 IP 会进这个桶 —— 来源：人确认（owner 2026-12-22；预算 20 与只统计博客由 owner 指定，其余原为 Agent 自定） —— 依据：arch.md §8「日志」「告警」、§6「月度 AWS 成本」。

**D14 部署在哪里执行，owner 要准备什么** —— 备选：全部走 GitHub Actions；全部走本机 —— 理由：
- **首次**（base 栈、密钥、ci 栈、第一次 app 发布）：owner 在本机用管理员凭证运行 `deploy/deploy.sh all`，需要能连 AWS API 的网络（公司网络出现 SSL 错误就换手机热点）；
- **日常**：合并到 `main` 后由 GitHub Actions 发布（`deploy.yml`：`make check` → 需 `production` Environment 批准的发布任务 → 冒烟），在 GitHub 的 Linux ARM 机器上构建；
- **冒烟**在发布任务里由 CI 运行；owner 本机连不上 `curryxu.com` 时，首次部署的冒烟用 `deploy.yml` 的手动模式 `smoke`（只跑冒烟，不要 AWS 凭证）在 GitHub 的机器上跑；
- **应急**：`deploy/release.sh`、`deploy/rollback.sh` 也能在本机运行；
- 注册 → 登录 → 注销需要真实收验证邮件，**不自动化**，由 owner 在能连的网络上手工做（tasks 的 Workflow follow-up）。

owner 要准备：AWS 管理员凭证；在账单里激活成本分配标签 `Project`（D13）；`deploy/deploy.local.env`（预算邮箱、预算上限 20、期望的账号 ID）；`deploy/auth-service-key.local`（`openssl rand -hex 32` 生成，先加进「我的秘书」的 `auth.trusted_client_ip_keys` 并上传、重启它）；GitHub 里建 `production` Environment（必需审批人、仅限 `main`；建法与私有仓库的退路见 README「CI 凭证」）并写入 `AWS_ROLE_ARN`、`EXPECTED_ACCOUNT_ID` —— 来源：人确认（owner 2026-12-22；方法照「我的秘书」由 owner 要求，其余原为 Agent 自定）—— 依据：arch.md §8「发布」、§7「GitHub Actions 用 OIDC，不放长期密钥」。

**D15 CI 的 AWS 权限：一个 OIDC 角色 `curryxu-blog-github-deploy`，无 IAM 写、不能读密钥内容、不能改 base 栈、不能碰「我的秘书」的监听器** —— 备选：给管理员权限 —— 理由：只允许：登录并推送 `curryxu-blog-web` 仓库；对 `curryxu-blog-app` 栈创建变更集并执行、读 `curryxu-blog-base` 与 `curryxu-blog-app` 的状态与输出；ECS 的任务定义注册与注销、`mysecretary` 集群里服务 `curryxu-blog-web` 的更新与读取、任务定义与服务的标签；把 base 导出的执行角色传给 ECS（`PassRole`，限定 `ecs-tasks.amazonaws.com`）；读 VPC、子网、安全组、目标组；`DescribeSecret`。信任策略只接受本仓库、`production` Environment 的任务；`sub` 用带账号与仓库数字 ID 的不可变格式 `repo:CurryXuXiaoGang@<账号 ID>/curryxu@<仓库 ID>:environment:production`，与「我的秘书」的 CI 角色一致，仓库改名或转让不会让信任漂移（`ci-role.sh` 用 `gh api repos/CurryXuXiaoGang/curryxu` 取 ID 后渲染；原为按 `customization/sub` 的 `use_default` 在按名字与数字 ID 两种格式间选，verify #1 的 S4 经 owner 2026-12-23 批准后改。GitHub 对 2026-07-15 之后创建的仓库默认签发不可变格式的 `sub`，按名字的信任会对不上）。「我的秘书」README 记录了权限清单要同时对照 CloudTrail 与 CloudFormation 资源处理器声明的权限，否则会出现 `ecs:TagResource` 这类隐含权限缺失；本设计按那份清单预先写入，**首次真实发布仍可能因遗漏被拒**，由管理员补（Risks）—— 来源：人确认（owner 2026-12-22；原为 Agent 自定）—— 依据：arch.md §7「IAM 按最小权限」。

**D16 回滚：`deploy/rollback.sh <标签>` 把站点切回指定版本** —— 备选：回退提交让流水线重发（更慢，也是备用路径）—— 理由：镜像标签不可变且保留最近 10 个，回滚就是用旧标签重新部署 app 栈（其余参数从现有栈读出并显式传入，所以只换镜像、不会把线上规格改回模板里的值），先检查镜像在仓库里，不在就非 0 退出且不改线上；新版本起不来时断路器已自动回滚；本 change 没有数据库，不涉及迁移 —— 来源：人确认（owner 2026-12-22；原为 Agent 自定）—— 依据：arch.md §8「回滚」。

**D17 `deploy/` 目录结构与测试工具** —— 备选：脚本放 `scripts/`、模板放 `infra/` —— 理由：照「我的秘书」，一个目录自成一体：
```
deploy/
  cfn/{base,app,ci}.yaml        lib/common.sh
  deploy.sh infra.sh secrets.sh release.sh rollback.sh restart.sh status.sh smoke.sh ci-role.sh
  tests/run.sh  tests/assert_templates.py  tests/assert_workflow.py  tests/fakes/{aws,docker,curl,gh}
  deploy.example.env  README.md
```
脚本兼容 macOS 自带 bash 3.2，幂等，前置检查（账号、区域必须是 ap-southeast-1、`EXPECTED_ACCOUNT_ID`）；`deploy/deploy.local.env`、`deploy/*.local` 加入 `.gitignore`。测试分三层：① `cfn-lint`（用 `uvx` 运行，版本在实施时核对并写死）检查三个模板；② `tests/assert_templates.py`（`uv run --with pyyaml`）对模板做断言；③ `tests/run.sh` 用放在 `PATH` 最前面的假 `aws`/`docker`/`curl`/`gh` 记录调用并断言顺序与分支。`shellcheck`、`actionlint` 有时运行（CI 里运行）。新增 `make deploy-check` 并入 `make check`。工具只在开发期使用，不进项目依赖：`cfn-lint`（Apache-2.0）、PyYAML（MIT）、shellcheck（GPL-3.0，只作为命令行工具运行）、actionlint（MIT）—— 来源：人确认（owner 2026-12-22；原为 Agent 自定）—— 依据：arch.md §5「产物检查 = 脚本」、§4「新增依赖要说明用途、许可证与体积」、§3 目录树（需修订，见 D19）。

**D18 冒烟检查 `deploy/smoke.sh`：7 项匿名检查** —— 备选：只查 `/healthz`；含「我的秘书」的 `/health` —— 理由：7 项是：`healthz`（200、`no-store`）、`home`（`/` 返回 200，证书有效）、`http-redirect`（`http://` 301 到同路径的 `https://`，由共用 ALB 的 80 监听器完成）、`hsts`（头存在、`max-age` ≥ 31536000、无 `includeSubDomains` 与 `preload`）、`account-redirect`（未登录 `/account` 跳 `https://blog.curryxu.com/login?next=%2Faccount`）、`login-page`（`/login` 200）、`register-page`（`/register` 200）；域名解析失败（curl 退出码 6）每 15 秒重试，最多 5 分钟；每项输出一行「通过 <名称>」或「失败 <名称>：<原因>」，任一失败退出码非 0。故意不含协议页与「我的秘书」的 `/health`（它们依赖对方是否在线，对方宕机不应让博客发布失败）；「接入没有影响秘书」由 `infra.sh` 的前后对比与 owner 的手工验收证明（D22）—— 来源：人确认（owner 2026-12-22；原为 Agent 自定）—— 依据：prod.md BR-10、arch.md §8。

**D19 新能力名 `site-deployment`；基线修订清单（owner 是各基线维护人，G1 批准后在 apply 阶段同分支修改）** —— 备选：`skip_specs: true`（纯工程）—— 理由：站点上线有外部可观察结果（地址、HTTPS、不影响秘书），值得有 Scenario 作验收；prod.md §3 要求新能力同一个 PR 加进能力地图。要修订的条款：
- arch.md §1：IaC 行改为 CloudFormation；CDN 行注明暂不前置 CloudFront；计算行注明当前只有 web 服务、与「我的秘书」共用 ALB 与集群，api 与 worker 待首个需要它们的 change；密钥与配置行注明非敏感配置在任务定义；CI/CD 行写明 `production` Environment 批准。数据库行**不改**（共用 PostgreSQL 16 的偏离由后端上线的 change 记，见 D8）。
- arch.md §2：`make build` 增加站点镜像；`make check` 增加 `deploy-check`；新增 `make deploy-check` 一行；落地状态下方「`chore-bootstrap-infra`」那句改为由 `add-site-deployment` 实现。
- arch.md §3：目录树 `infra/` 改为 `deploy/`；§8 发布与回滚写入一段式发布、`rollback.sh` 与「共用 ALB」；§9 删 `infra/**/.terraform/`；§10「Terraform plan 的摘要」改为「CloudFormation 变更集与 cfn-lint 结果」；「已确认的默认值」与「遗留事项」回填（域名 `blog.curryxu.com`；月度成本上限 20 美元，只统计博客，按标签 `Project=curryxu-blog`）。
- prod.md §3：能力地图加 `site-deployment` 一行。
- README.md：加「部署」一节指向 `deploy/README.md`。

—— 来源：人确认（owner 2026-12-22；原为 Agent 自定）—— 依据：sdd-standard §1「偏离基线」、prod.md §3「维护规则」。

**D20 成本估算**（arch.md 遗留事项：基础设施 change 的 design 必须给估算）—— 价格取自「我的秘书」README（2026-12-01 新加坡区按需价）与 AWS 公开价目的常识值，施工前以官方价目表复核。Fargate ARM 的单价由 README 的「0.5 vCPU / 1 GB = 18.0 美元」反推，0.25 vCPU / 0.5 GB 恰为其一半：

| 项目 | 月费（美元） | 说明 |
|---|---|---|
| Fargate ARM 站点 0.25 vCPU / 0.5 GB | 9.0 | 24 × 7 常驻，1 个任务 |
| 站点任务的公网 IPv4 × 1 | 3.65 | 每个 0.005 美元/小时；没有 NAT，任务要靠它拉镜像、连认证服务 |
| Secrets Manager × 1（`auth-service-key`） | 0.4 | 每个密钥 0.40 美元/月 |
| CloudWatch Logs（站点日志，估算低于 1 GB/月） | 约 0.3 | 保留 14 天 |
| CloudWatch 告警 × 4 | 0–0.4 | 账号内前 10 条标准告警免费，超出每条 0.10 |
| 预算 × 1 | 0–0.6 | 账号内前 2 个预算免费，超出每个约 0.6 |
| ECR 存储（约 1 GB） | 约 0.1 | 每 GB 0.10 美元 |
| Route 53 记录与查询 | 低于 0.1 | 托管区已存在，记录本身不收费 |
| ALB（共用）增量 | 约 0 | 小时费已含在「我的秘书」里；博客流量极小，新增的 LCU 可忽略 |
| ACM 证书、ECS 集群、SNS 邮件、共用的告警主题 | 0 | |
| 数据传输 | 约 0 | 账号每月前 100 GB 出站免费 |
| **合计** | **约 14（13.6–14.6）** | 对比上一版全部单建的约 84 |

预算只统计带标签 `Project=curryxu-blog` 的资源（D13）：Fargate 9.0 + 密钥 0.4 + 日志 0.3 + 告警 ≤ 0.4 + ECR 0.1 约 10 美元，在上限 20 之内；任务的公网 IPv4 3.65 与共用 ALB 不在这条预算里。更省的选项（均未采纳）：Fargate Spot 约 −6 美元（价格未核实；要独立集群并给集群加容量提供者，任务可能被回收造成数分钟中断）；用 SSM SecureString 代替 Secrets Manager 约 −0.4（偏离 arch.md §7）；不建博客自己的预算约 −0.6（由「我的秘书」的账号级预算覆盖）。后端上线时再加约 12.7（D8）—— 来源：人确认（owner 2026-12-22；原为 Agent 自定）—— 依据：arch.md §6「月度 AWS 成本」、遗留事项「月度成本上限」。

**D21 `TRUSTED_PROXY_HOPS=1`，并写进模板与断言** —— 备选：靠代码默认值 —— 理由：站点前只有一层 ALB；ALB 会把连接对端的地址追加到 `X-Forwarded-For` 末尾，取倒数第 1 项即真实访客地址，访客自带的前几项不会被采信；写成显式环境变量并由模板断言守住，**以后前面再加一层代理（如 CloudFront）必须同步改成 2**（改 `app.yaml` 的默认值再 `release`；`release.sh` 显式传入后才真正生效，见 D9）；密钥配对：站点的 `AUTH_API_SERVICE_KEY` 必须在「我的秘书」`auth.trusted_client_ip_keys` 里，没配对时站点退回按它自己的出口地址限流（不报错），所以上线后用 specs 里「伪造的转发头不改变限流归属」验收 —— 来源：人确认（owner 2026-12-22；原为 Agent 自定）—— 依据：arch.md §7「调用时转发访客自己的来源地址」，「我的秘书」README「博客服务器的访客 IP 通道」。

**D22 接入共用 ALB 的方式，对「我的秘书」（含支付宝回调）的影响，与回退办法** —— 备选：给博客单建 ALB（D4 的上一版）—— 理由：

**接入方式**：博客 base 栈新增 `AWS::ElasticLoadBalancingV2::TargetGroup`（博客自己的）、`ListenerRule`（条件只有主机名 `blog.curryxu.com`，动作转发到博客目标组，优先级参数 `ListenerRulePriority` 默认 100：`infra.sh` 确认无冲突后传入，已有栈沿用栈里的值；**没有配置项**——共用监听器现在没有任何规则，冲突是不该出现的异常，`infra.sh` 停下来并提示用 `describe-rules` 查占用者、由 owner 决定新值再改脚本里的默认值，而不是留一个从没被读取的开关，Agent 自定，verify #1 的 W3 之后补记）、`ListenerCertificate`（把博客的 ACM 证书加到 443 监听器的证书列表，默认证书不动）、Route 53 A 别名指向 ALB。监听器 ARN、ALB 安全组 ID、ALB 的 DNS 名与托管区 ID、VPC、ALB 所在的两个子网、集群名、告警主题全部作为**参数**传入，由 `infra.sh` 只读查询：
- 监听器与 ALB 安全组：`describe-stack-resource mysecretary-base` 的 `HttpsListener`、`AlbSecurityGroup`、`LoadBalancer`；
- ALB 的 DNS 名、托管区、VPC、子网：`elbv2 describe-load-balancers`；
- 集群名、告警主题、它的目标组：`mysecretary-base` 栈的输出。

不用 `Fn::ImportValue`，所以博客栈与它之间没有 CloudFormation 层面的硬依赖；**不改「我的秘书」仓库的任何模板，也不对它的栈做任何写操作**。

**对「我的秘书」的影响**（逐条）：
1. **路由**：规则只匹配 `Host = blog.curryxu.com`；`mysecretary.curryxu.com` 的请求（包括支付宝异步通知 `/api/billing/alipay/notify`）不匹配，落到默认动作（`mysecretary-tg`），和现在完全一致。
2. **证书**：只是往 SNI 证书列表里多一张证书；按 AWS 文档，默认证书不变（未在真实环境实测）。
3. **配置**：不改监听器的 TLS 策略、默认动作、80 监听器的 301、安全组、访问日志。
4. **容量**：规则、目标组、证书的数量远低于配额（默认：每监听器规则 100、每 ALB 目标组 100、每监听器证书 25，施工前复核）；博客流量极小，不改变 ALB 的计费方式。
5. **变更风险**：这些是对监听器的写操作，只由 owner 用管理员凭证从本机执行（base 栈），CI 的角色没有；`infra.sh` 在部署前后各读一次监听器的默认动作、证书列表、规则列表，并检查「我的秘书」目标组的健康目标数，默认动作的目标组变了就停止并提示回退。
6. **反向影响**：「我的秘书」删除它的 base 栈（`teardown.sh`）时，因为集群里有博客服务、ALB 安全组被博客的任务安全组引用，会**删除失败**——但 CloudFormation 的删除不是原子的，失败之前 ALB、数据库（留快照）、DNS 等可能已经被删，所以不能当成保护：关闭「我的秘书」之前，先按顺序删博客的栈；它的栈更新默认证书不影响博客的附加证书；它的 ALB 若被重建（新 ARN），要重新运行 `infra.sh` 更新参数；它改了 80 监听器的 301，博客冒烟的 `http-redirect` 会发现。
7. **访问日志**：博客请求会进它的 ALB 访问日志桶（保留 30 天），含访客 IP。

**回退办法**：
- **秒级**：只删博客那条规则：`aws elbv2 delete-rule --rule-arn <base 栈输出 ListenerRuleArn>`，`blog.curryxu.com` 立即不再转发，秘书不受影响；
- **完整**：先删 `curryxu-blog-app`，再删 `curryxu-blog-base`（规则、证书、目标组、DNS、安全组一并删除，监听器与证书列表恢复到接入前）；
- **验证**：回退前后各 `curl https://mysecretary.curryxu.com/health` 应为 200（在能连的网络上），`deploy/status.sh` 会打印监听器默认动作的目标组、证书数与规则数；
- 命令与顺序写进 `deploy/README.md`。

—— 来源：人确认（owner 2026-12-22；共用 ALB 由 owner 决定，影响分析与回退原为 Agent 自定）—— 依据：arch.md §1「计算」、§7「IAM 按最小权限」、prod.md BR-10（集成失败不得拖垮其他功能）的同一取向。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §1 前端 / 运行时 / 包管理 | 镜像用 Node 26、pnpm 12.29.0，版本取自现有 `packageManager` 与 `.node-version`（D11） | 否 |
| arch.md §1 后端、数据库 = RDS PostgreSQL 18 | 本 change 不部署后端与数据库（D7）；上线时共用 PostgreSQL 16 实例的版本问题写在 D8 | 否（偏离留给后端上线的 change 记录并由 owner 批准） |
| arch.md §1 CDN 与边缘缓存 = CloudFront | ALB 直连，暂不前置（D5） | **偏离基线：arch.md §1 CDN 行**——站点暂无可缓存的公开内容。已批准（owner，2026-12-22） |
| arch.md §1 域名与证书 = Route 53 + ACM | 既有托管区加记录，博客自己的 ACM 证书加到共用监听器（D2、D22） | 否 |
| arch.md §1 计算 = web、api、worker 三个服务，前置 ALB | 现在只有 web 一个服务，前置共用的 ALB，集群共用；api、worker 尚无调用方或代码（D4、D6、D7） | 否（基线措辞按 D19 注明） |
| arch.md §1 任务队列 SQS、对象存储 S3、邮件 SES | 不适用：本 change 不新增使用方 | 否 |
| arch.md §1 镜像仓库 = ECR | 一个仓库，标签不可变，推送时扫描，保留 10 个（D3） | 否 |
| arch.md §1 密钥与配置 = Secrets Manager + SSM | 敏感值用 Secrets Manager；非敏感配置在任务定义环境变量（D10） | **偏离基线：arch.md §1「密钥与配置」行的 SSM 部分**。已批准（owner，2026-12-22） |
| arch.md §1 日志与监控 = CloudWatch | 日志组、4 条告警、预算（D13） | 否 |
| arch.md §1 基础设施即代码 = Terraform | CloudFormation + bash（D1） | **偏离基线：arch.md §1 IaC 行、§3 `infra/`、§9、§10**——owner 2026-12-22 要求；已批准（owner，2026-12-22）；基线按 D19 修订 |
| arch.md §1 CI/CD = GitHub Actions + OIDC，不用长期密钥 | `deploy.yml` 经 OIDC 扮演 `curryxu-blog-github-deploy`（D14、D15） | 否 |
| arch.md §1 Region = ap-southeast-1 | 脚本前置检查强制该区域；共用的 ALB 也在该区域 | 否 |
| arch.md §2 绿灯 = `make check` | `make check` 增加 `deploy-check`；`make build` 增加站点镜像（D11、D17） | 否（命令表按 D19 修订） |
| arch.md §3 模块化单体、分层、前后端规则 | 不改业务代码；只新增 `app/healthz/route.ts` 与 `next.config.ts` 配置 | 否 |
| arch.md §3 目录树 | 新增顶层目录 `deploy/`（D17） | 基线未列 `deploy/`，按 D19 补充 |
| arch.md §3 数据库约定 | 不新增迁移、不部署数据库 | 否（不适用） |
| arch.md §3 个人数据的强制规则 | 不新增个人数据表 | 否（不适用） |
| arch.md §4 Python / TypeScript | 新增站点代码遵循 strict、无 `any`；配置只来自环境变量 | 否 |
| arch.md §4 通用：基础镜像不用 `latest`、依赖锁版本 | 镜像基础标签带主版本；GitHub Actions 引用固定到提交 SHA；开发期工具版本写死（D11、D17） | 否 |
| arch.md §5 测试分层与可追溯 | 见 Test Strategy；测试名含 Requirement 或 Scenario 名称；测试不访问真实 AWS | 否 |
| arch.md §6 NFR：容量、可用性 99.5% | 单任务、0.25 vCPU / 0.5 GB，容量假设并发低于 50，有资源探测与升级路径（D6）；99.5% 是目标不是承诺 | 否 |
| arch.md §6 数据恢复、备份保留 | 不适用：没有数据库（D7） | 否（不适用） |
| arch.md §6 月度 AWS 成本 | 给出估算与预算（D13、D20）；上限 20 美元由 owner 指定，只统计博客（按标签） | 否 |
| arch.md §7 全程 HTTPS、HSTS | 共用 ALB 的 80 → 443 重定向与 TLS 1.3 策略；应用返回 HSTS（D12、D22） | 否 |
| arch.md §7 密钥不进仓库与镜像；IAM 最小权限；CORS | 密钥只经密钥服务与运行时注入；CI 角色无 IAM 写、无法改共用 ALB（D10、D15）；没有浏览器直连后端，CORS 不适用 | 否 |
| arch.md §8 环境：本地加生产 | 只建生产环境 | 否 |
| arch.md §8 发布：PR 过 `make check`，合并后构建推送，手动批准部署，迁移先于应用 | `deploy.yml` 先 `make check`，`production` Environment 必需审批后发布（D9、D14）；没有迁移 | 否（仓库现为公开，必需审批人与部署分支限制可用；将来若变成私有且账号不支持，退路见 Risks 与 README「CI 凭证」） |
| arch.md §8 回滚、日志、告警、健康检查 | D16、D13、D12 | 措辞有偏离：基线写「5xx 比例」，实现用 5 分钟内 5xx 计数 ≥ 10，理由见 D13（Agent 自定；owner 2026-12-23 评审时通过）；队列、SES、数据库告警不适用 |
| arch.md §9 工具链排除项 | `deploy/` 不含会被 tsconfig、测试 runner 扫描的源码 | 否 |
| arch.md §10 影响清单追加项 | 迁移：无；契约：无；基础设施与权限：D3、D15、D22；成本：D20；队列：无；依赖：D17 | 否 |
| prod.md §4 BR-9 日志无敏感信息 | 脚本不打印密钥（specs 有 Scenario）；站点日志脱敏沿用现有实现 | 否 |
| prod.md §4 BR-10 外部集成失败不拖垮其他功能 | `/healthz` 不依赖「我的秘书」；冒烟不含协议页；对共用 ALB 的写操作只加不改，有回退办法（D12、D18、D22） | 否 |
| prod.md §8 AC-1、AC-2、AC-4、AC-5、AC-6 | 不适用：不展示内容、不涉及登录判定、无成本功能、不保存个人数据、非列表页 | 否 |
| prod.md §8 AC-3 外部服务失败 | 发布失败的 Scenario（起不来、镜像构建失败、目标版本不存在、域名未解析）写明作者看到什么 | 否 |
| prod.md §7 影响清单追加项 | URL 新增 `blog.curryxu.com`，无 301；无个人数据；成本 D20 | 否 |
| prod.md §3 能力地图维护规则 | 新能力 `site-deployment` 在 apply 阶段加进 prod.md（D19） | 否 |
| docs/baseline/design.md | 无界面变化 | 否（不适用） |

## Risks / Trade-offs

- [共用 ALB 的写操作出错，影响承载支付宝回调的「我的秘书」] → 规则只匹配博客主机名、默认动作不动；只由 owner 本机用管理员凭证执行；`infra.sh` 前后对比监听器与目标组健康，异常立即停止；秒级回退（删规则）与完整回退见 D22；首次部署选在秘书低峰时段，并在前后各 `curl` 一次它的 `/health`。
- [0.25 vCPU / 0.5 GB 不够] → 资源探测给出实测数字；规格是参数；告警与升级路径见 D6；升级到 1 GB 每月多 1.6 美元。
- [成本分配标签没激活，或某些费用归不到标签（公网 IPv4、共用 ALB），预算统计偏低] → `infra.sh` 先查标签是否激活，没激活就不建预算并提示；README 说明口径；账号整体花费仍看「我的秘书」的 `mysecretary-monthly`。
- [「我的秘书」重建 ALB 或改了监听器] → 博客的规则随之消失或失效；`status.sh` 与冒烟能发现；重新运行 `infra.sh` 恢复；它的 `teardown.sh` 会因博客服务与安全组引用而失败，要先删博客的栈。
- [站点在 ALB 后面生成的重定向地址带错主机或协议（`0.0.0.0`、端口、`http`）] → 镜像检查脚本（带转发头请求容器）与冒烟的 `account-redirect` 两处守住；失败时用 `SITE_ORIGIN` 构造重定向地址（D12）。
- [CI 角色遗漏隐含权限，首次真实发布被拒、栈回滚] → 按「我的秘书」的清单预先写入；IAM、日志组、告警与监听器改动都在 base，app 栈只含 ECS 资源，失败时线上仍运行旧版；由管理员补权限后重跑。
- [单任务：发布瞬间与任务故障时有短暂中断] → 99.5% 目标可接受；发布用滚动，旧任务在新任务健康后才下线。
- [owner 本机网络连不上 AWS API 或 `curryxu.com`] → 日常发布与冒烟在 GitHub 的机器上做（含手动 `smoke` 模式）；首次部署换网络。
- [仓库将来变成私有，账号套餐没有 Environment 的保护规则（必需审批人、部署分支限制）] → 现在仓库是公开的，不受影响（verify #1 核对）；退路写在 README「CI 凭证」：停用 `deploy.yml`、改用本机管理员凭证发布，或另开变更把信任改成分支条件。那种套餐下 Environment 的部署分支限制同样不可用，所以不能指望「仅限 `main`」兜底（Agent 自定）。
- [服务密钥与「我的秘书」没配对或轮换顺序错] → 先在「我的秘书」加入新密钥并重启，再让博客使用；轮换先加后删；上线后用限流 Scenario 验收。
- [ECR 只保留最近 10 个镜像，回滚窗口有限] → 约 10 次发布；更早的版本用回退提交重新构建。
- [后端上线时共用的 RDS 是 PostgreSQL 16，与基线的 18 不一致] → D8 已写明两条路，留给后端上线的 change 与 owner 决定。

## Migration Plan

对外接口、数据格式、公开 URL 没有变化；新增的公开主机名是 `blog.curryxu.com`，不影响 `curryxu.com` 与 `mysecretary.curryxu.com` 的任何记录。没有数据库，没有迁移。

新环境从零创建，每一步都可重复运行：`deploy.sh all` = `infra.sh`（只读核对「我的秘书」的监听器；部署 base 栈，等证书签发，首次约 5–10 分钟）→ `secrets.sh`（上传 `auth-service-key`）→ `release.sh`（构建推送镜像，部署 app 栈）→ `status.sh`（`SKIP_SMOKE` 未设置时再 `smoke.sh`）。`ci.yaml` 由 `ci-role.sh` 单独部署。回滚：app 栈用 `rollback.sh`；接入共用 ALB 的回退见 D22；整个博客不要时按 README 的删除顺序手工清理（app 栈 → ci 栈 → base 栈 → 密钥）。

## Test Strategy

测试层按 arch.md §5：**产物检查**（`make deploy-check`：`cfn-lint`、模板断言、假 `aws`/`docker`/`curl`/`gh` 脚本测试、镜像检查脚本）、前端单元与组件（Vitest）、端到端（Playwright，`make e2e`）、安全（gitleaks、依赖扫描，CI 的 `security` 作业）。测试不访问真实 AWS。**部署类 Scenario 只有上线后才能最终证明**，所以每条同时有「离线自动化证明」和「上线后证据」：前者在 `make check` 里跑，后者由发布后的冒烟或 owner 手工验收，记入 verification.md 的 Human Acceptance。测试名含 Requirement 或 Scenario 名称。

| Requirement / Scenario | 离线自动化证明 | 上线后证据 |
|---|---|---|
| 站点经 HTTPS…/ 访客用 HTTPS 打开首页 | 模板断言（证书域名 = `blog.curryxu.com`、`DNS` 验证、`ListenerCertificate` 指向参数里的监听器）；`smoke.sh` 的 `home` 项（假 curl） | 冒烟 `home`；owner 浏览器打开 |
| …/ 明文请求被重定向 | `infra.sh` 用例（80 监听器的默认动作不是 301 到 HTTPS 443 时停止）；冒烟 `http-redirect`（假 curl） | 冒烟 |
| …/ 响应带 HSTS 头 | Vitest（`next.config.ts` 的 `headers()`）；e2e（公开页面响应头）；冒烟 `hsts`（假 curl） | 冒烟 |
| …/ 未登录访问账号页的跳转地址使用公开域名 | 镜像检查脚本（容器 + 转发头）；冒烟 `account-redirect`（假 curl） | 冒烟 |
| 站点提供…健康检查 / 健康检查返回成功 | Vitest：`app/healthz/route.test.ts` | 冒烟 `healthz` |
| …/ 「我的秘书」不可用时健康检查仍成功 | Vitest：同文件，断言没有发出 `fetch` | 无 |
| 接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变 | 模板断言（模板里没有 `LoadBalancer`、`Listener` 资源，只有一条 `ListenerRule`，条件只有主机名，一个 `ListenerCertificate`）；`infra.sh` 用例（部署前后默认动作的目标组、证书数、规则数对比；变了就非 0） | `status.sh` 输出 |
| …/ 接入后「我的秘书」仍可访问 | `infra.sh` 用例（部署后「我的秘书」目标组没有健康目标时告警并非 0） | owner 手工：前后各 `curl https://mysecretary.curryxu.com/health` |
| …/ 移除博客后「我的秘书」不受影响 | 模板断言（规则、证书、目标组、DNS 都由栈管理，没有 `DeletionPolicy: Retain`） | owner 手工（可选）：只删博客规则后 `curl` 秘书 `/health` 仍 200，再重跑 `infra.sh` 恢复 |
| 站点任务只接受来自负载均衡的连接 / 公网直连站点任务失败 | 模板断言（任务安全组入站只有 3000，来源只有共用 ALB 的安全组参数，没有 `CidrIp`、`CidrIpv6`） | owner 手工：`nc -w 10 <任务公网 IP> 3000` |
| …/ 经负载均衡访问正常 | 冒烟 `healthz`（假 curl） | 冒烟 |
| 发布时新版本通过健康检查才接收流量…/ 发布成功 | 假 aws/docker 脚本测试（顺序：`describe-images` → `docker push` → `cloudformation deploy` → `wait services-stable`） | 首次真实发布；发布期间每 5 秒请求 `/healthz` 的记录 |
| …/ 新版本起不来时自动保持旧版本 | 模板断言（断路器 `Enable` 与 `Rollback`、最小健康比例 100）；脚本测试（`deploy` 失败或服务未稳定时退出码非 0 并打印原因） | 无 |
| …/ 镜像构建失败时不改线上 | 假 docker 脚本测试（`docker build` 失败：退出码非 0，没有 `cloudformation deploy`） | 无 |
| 可回滚…/ 回滚到上一个版本 | 假 aws 脚本测试（单次 `cloudformation deploy`，`WebImageTag` = 目标标签，没有 `docker build`） | owner 手工：发布后回滚一次 |
| …/ 目标版本不存在 | 假 aws 脚本测试（`describe-images` 找不到：退出码非 0，没有 `cloudformation deploy`） | 无 |
| 密钥只存在于…/ 仓库与模板里没有密钥 | CI `security` 作业的 gitleaks；模板断言（`Environment` 里没有密钥名，`Secrets` 的值是密钥 ARN） | 无 |
| …/ 镜像与浏览器响应里没有服务密钥 | 镜像检查脚本（运行时传入测试值 K，抓首页与所有静态资源，检索镜像环境与文件） | 无 |
| …/ 上传密钥的脚本不打印密钥 | 假 aws 脚本测试（输出不含 K） | 无 |
| 发布后自动冒烟检查 / 全部检查通过 | `smoke.sh` 脚本测试（假 curl 全部正常：7 行「通过」、退出码 0） | 发布任务里的冒烟步骤 |
| …/ 某项检查失败 | 同上（`/healthz` 返回 503：输出 `healthz` 与 503，退出码非 0） | 无 |
| …/ 域名尚未解析时重试 | 同上（假 curl 返回退出码 6，`SMOKE_RETRY_INTERVAL=0`：重试到上限后非 0，输出含「域名解析失败」） | 首次部署时 |
| 访客地址按实际代理层数解析 / 当前层数下跳数为 1 | 模板断言（`TRUSTED_PROXY_HOPS` = `'1'`）；现有 `client-ip.test.ts` 与 `rate-limit-headers.spec.ts` 已覆盖解析逻辑 | 无 |
| …/ 伪造的转发头不改变限流归属 | 同上（解析逻辑） | owner 手工：连发 11 次登录，第 11 次出现限流提示 |
| （支撑）`next.config.ts` 默认不启用 standalone | Vitest：未设 `NEXT_OUTPUT` 时无 `output` | 无 |
| （支撑）规格评估 | 镜像检查脚本的资源探测（512 MB / 0.25 CPU，打印峰值内存） | 首周看 `MemoryUtilization`、`CPUUtilization` |
| （支撑）整个脚本集 | `shellcheck`；`bash -n`；`deploy/tests/run.sh` | 无 |

## Open Questions

- **站点调用后端的通道**（Service Connect 或内部地址）与后端上线时的数据库做法（D8）：首个让站点调用后端的 change 决定。
- **CloudFront**：首个有可缓存公开内容（文章页）的 change 引入，同步改 D21 的跳数与缓存策略。
- **GitHub Environment 必需审批**：已核对仓库是公开的，必需审批人与部署分支限制可用（verify #1）；将来变成私有且账号不支持时的退路见 Risks 与 README「CI 凭证」，届时由 owner 决定。
- **Fargate Spot**（约 −6 美元/月，要独立集群，任务可能被回收）：owner 想再省时另开 change。
