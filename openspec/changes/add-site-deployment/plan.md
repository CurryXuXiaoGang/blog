# Implementation Plan: add-site-deployment

Spec: openspec/changes/add-site-deployment/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 把站点部署到 `https://blog.curryxu.com`：站点镜像与 `/healthz`、三个 CloudFormation 栈（共用「我的秘书」的 ALB 与集群）、幂等部署脚本、GitHub Actions 发布与冒烟检查。后端与数据库不在本 change。

**Architecture:** `deploy/` 目录自成一体（模板、脚本、测试），照 `/Users/cxu160/curryxuxiaogang/mysecretary/deploy` 的结构；对共用 ALB 的写操作（监听器规则与证书）只放 base 栈，由管理员凭证从本机部署；app 栈只含站点的任务定义与服务，由 CI 发布；对「我的秘书」的栈与资源只做只读查询。

**Tech Stack:** CloudFormation、bash（兼容 macOS bash 3.2）、Python 标准库加 PyYAML（只做模板断言）、cfn-lint（`uvx`）、Next.js 16 standalone、Docker（ARM64）、GitHub Actions。

**本计划的范围：只写模板、脚本、测试与文档。对 AWS 的任何真实调用都不属于本计划，对「我的秘书」仓库与栈没有任何写操作**；真部署是 tasks.md「Workflow follow-up」里 owner 执行的步骤。所有测试用放在 `PATH` 最前面的假 `aws`、`docker`、`curl`、`gh`。

## Global Constraints

逐字摘自 docs/sdd/sdd-standard.md 与 docs/baseline/arch.md、prod.md：

- sdd-standard §4：「每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。纯配置、纯文档、纯样式微调可以例外，但必须在 plan 中写明原因和替代的验证方式。」
- sdd-standard §4：「绿灯：以 docs/baseline/arch.md 定义的全量测试命令为准……不能只跑新测试文件。失败要逐个点名，包括不是你造成的。」
- arch.md §2：「**绿灯 = `make check` 通过。**」；「测试**不得访问真实的 AWS 资源、外部服务与 AI**：外部服务用假实现」
- arch.md §5：「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称。」
- arch.md §4：「配置只来自环境变量……密钥不进代码与镜像。」；「依赖要锁版本；Docker 基础镜像不用 `latest`」；「注释只写「为什么」，不解释「是什么」。」
- arch.md §7：「密钥放 Secrets Manager，不进仓库与镜像；IAM 按最小权限；GitHub Actions 用 OIDC，不放长期密钥；S3 桶全部私有。」；「新增依赖要说明用途、许可证与体积」
- arch.md §8：「应用回滚到上一个镜像版本」；「健康检查：API 提供 `/healthz`（存活）与 `/readyz`（含数据库连通）。」
- arch.md §9：工具链「必须排除」`.worktrees/`、`.superpowers/`、`.sdd/`、`.claude/`。
- prod.md §4 BR-9：「密码、令牌、手机号、证件号等敏感信息不得出现在日志、URL 和埋点里。」；BR-10：「集成失败不得拖垮站点的其他功能」
- sdd-standard §2：「文件统一用 UTF-8 + LF。」；CLAUDE.md：提交用 Conventional Commits（代码用 feat / fix / test / refactor，规划产物用 docs(spec)）；不改 `.agents/skills/openspec-*`、`.claude/skills/`、`.sdd/vendor/`。
- 脚本约定（design.md D17）：兼容 macOS bash 3.2、幂等、`set -euo pipefail`、不打印密钥；区域强制 `ap-southeast-1`。
- 共用边界（design.md D22）：只读查询「我的秘书」；博客只新增一条仅匹配主机名的监听器规则和一张监听器证书，不改监听器的默认动作、默认证书、TLS 策略与 80 监听器。

## Fixed Names（逐字取自 design.md，所有 Task 共用）

| 项 | 值 |
|---|---|
| 项目名 / 栈 | `curryxu-blog`；`curryxu-blog-base`、`curryxu-blog-app`、`curryxu-blog-ci`；共用的栈 `mysecretary-base`（只读） |
| 域名 / 托管区 | `blog.curryxu.com`；`curryxu.com`（按名字查，不属于任何栈） |
| ECR 仓库 / 集群 | `curryxu-blog-web`；`mysecretary`（共用，名字取自 `mysecretary-base` 的输出 `ClusterName`） |
| 任务定义族 / 容器 / 服务 | `curryxu-blog-web` / `web` / `curryxu-blog-web` |
| 日志组 | `/ecs/curryxu-blog/web`，保留 14 天，流前缀 `web` |
| 密钥 | `curryxu-blog/auth-service-key`（`secrets.sh` 上传，值是裸字符串） |
| 目标组 / 规则 | `curryxu-blog-web-tg`；优先级参数 `ListenerRulePriority` 默认 100，条件只有主机名 |
| 角色 / 预算 | `curryxu-blog-github-deploy`；`curryxu-blog-monthly`（默认 20 美元，成本筛选 `TagKeyValue = user:Project$curryxu-blog`，参数 `CreateBudget` 为 `true` 才创建） |
| 标签 | 所有博客资源与密钥带 `Project=curryxu-blog`；owner 要在账单里激活成本分配标签 `Project` |
| 取自「我的秘书」的值 | 栈资源 `HttpsListener`、`AlbSecurityGroup`、`LoadBalancer`（`describe-stack-resource`）；栈输出 `ClusterName`、`AlertTopicArn`、`TargetGroupArn` |
| base 栈参数 | `ProjectName`、`DomainName`、`HostedZoneId`、`VpcId`、`AlbListenerArn`、`AlbDnsName`、`AlbCanonicalHostedZoneId`、`AlbSecurityGroupId`、`AlbFullName`、`AlbSubnetIds`、`ListenerRulePriority`、`ClusterName`、`AlertTopicArn`、`BudgetEmail`、`BudgetLimitUsd`、`CreateBudget` |
| base 栈导出（名称 `curryxu-blog-base-<键>`） | `WebRepositoryUri`、`WebTaskSecurityGroupId`、`WebTargetGroupArn`、`ExecutionRoleArn`、`WebLogGroupName`；输出（不导出）：`ClusterName`、`AlbSubnetIds`、`ListenerRuleArn`、`Url` |
| app 栈参数 | `ClusterName`、`SubnetIds`、`WebImageTag`、`AuthServiceKeySecretArn`、`WebDesiredCount`（默认 1）、`WebCpu`（默认 `'256'`）、`WebMemory`（默认 `'512'`）、`SiteOrigin`、`AuthApiBaseUrl`、`TrustedProxyHops`（默认 `'1'`）；规格与配置靠改模板默认值（随 PR 评审），脚本只传前五个 |
| 本地环境文件 | `deploy/deploy.local.env`、`deploy/auth-service-key.local`（都被 `.gitignore` 忽略） |
| 镜像标签 | `git rev-parse --short=8 HEAD`；工作区有改动为 `<sha>-dirty-<哈希>` |

## Review Focus

按最可能出问题的顺序；每一条的测试已放进拥有它的 Task：

1. 共用 ALB 的监听器在 `infra.sh` 前后必须保持：默认动作的目标组、默认证书、80 监听器的 301 不变，只多一条规则、一张证书；「我的秘书」栈未就绪、优先级被占用、已有 `blog.curryxu.com` 规则时必须停止而不是覆盖——Task 6。
2. 站点在 ALB 后面生成的重定向地址带错主机或协议（`0.0.0.0`、端口、`http`）——Task 2 的镜像检查带转发头请求容器。
3. 0.25 vCPU / 0.5 GB 实测不够：资源探测不过时要有明确的失败信息和升级路径（改 `WebMemory`），不能悄悄放过——Task 2。
4. `/healthz` 要在没有 `AUTH_API_BASE_URL` 时仍然 200：`proxy.ts` 会拦截所有非静态路径，不能因缺配置而报 500——Task 1。
5. 同一个标签重复发布（失败后重跑）与密钥文件带尾部换行、空白、CRLF 或占位符：不能悄悄传脏值，也不能在输出里打印——Task 6、Task 7。

---

## Tasks

### Task 1: 站点 `/healthz`、HSTS 与按需 standalone 输出
- OpenSpec tasks: 1.1
- Proves: site-deployment / 站点提供不依赖外部服务的健康检查（两个 Scenario）；站点经 HTTPS 在公开域名提供服务 / 响应带 HSTS 头
- Files:
  - Create: `apps/web/src/app/healthz/route.ts`、`apps/web/src/app/healthz/route.test.ts`、`apps/web/src/next-config.test.ts`
  - Modify: `apps/web/next.config.ts`、`apps/web/src/proxy.test.ts`（追加一个用例）、`apps/web/e2e/public-pages.spec.ts`（追加两个用例）
- Interfaces:
  - Produces: `export function GET(): Response`（`apps/web/src/app/healthz/route.ts`）；`nextConfig.headers(): Promise<Header[]>`；环境变量 `NEXT_OUTPUT`（只认 `standalone`，Task 2 的 Dockerfile 设置它）
- [ ] RED：写三组测试，先跑确认失败
  - `route.test.ts`，测试名含「站点提供不依赖外部服务的健康检查 / 健康检查返回成功」：`GET()` 返回 200，`await res.json()` 等于 `{ status: 'ok' }`，`Cache-Control` 等于 `no-store`；「… / 「我的秘书」不可用时健康检查仍成功」：`vi.stubGlobal('fetch', vi.fn(() => { throw new Error('unreachable') }))`，调用后 `fetch` 未被调用且状态 200。预期失败原因：模块不存在。
  - `next-config.test.ts`：「站点经 HTTPS 在公开域名提供服务 / 响应带 HSTS 头」断言 `headers()` 含 `source: '/:path*'` 且 `Strict-Transport-Security` 的值严格等于 `max-age=31536000`（不含 `includeSubDomains`、`preload`）；「（支撑）默认不启用 standalone」断言未设 `NEXT_OUTPUT` 时 `output` 为 `undefined`，用 `vi.stubEnv('NEXT_OUTPUT','standalone')` 加 `vi.resetModules()` 重新导入后为 `'standalone'`。预期失败原因：`headers` 未定义。
  - `proxy.test.ts` 追加「（支撑）/healthz 不依赖认证服务配置」：不设 `AUTH_API_BASE_URL`，GET `/healthz` 经 `proxy()` 得到 `NextResponse.next()`，没有抛错。
  - `e2e/public-pages.spec.ts` 追加：`GET /` 的响应头 `strict-transport-security` 等于 `max-age=31536000`；`GET /healthz` 为 200 且 `cache-control` 为 `no-store`。
- [ ] GREEN：`app/healthz/route.ts` 导出 `GET(): Response`，返回 `Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } })`；`next.config.ts` 增加 `async headers()` 返回 HSTS，并在 `NEXT_OUTPUT === 'standalone'` 时才带 `output: 'standalone'`（用条件展开，避免 `output: undefined` 违反严格类型）；不改 `proxy.ts`。
- [ ] Verify：`pnpm --dir apps/web exec vitest run src/app/healthz src/next-config.test.ts src/proxy.test.ts` 全部 PASS；`make e2e E2E_ARGS="e2e/public-pages.spec.ts"` PASS；`make lint`、`make typecheck` PASS。
- [ ] Commit：`feat(web): add /healthz and HSTS header`

### Task 2: 站点镜像、镜像检查与资源探测
- OpenSpec tasks: 1.2
- Proves: site-deployment / 站点经 HTTPS 在公开域名提供服务 / 未登录访问账号页的跳转地址使用公开域名；密钥只存在于密钥服务与运行时 / 镜像与浏览器响应里没有服务密钥；（支撑）规格评估
- Files:
  - Create: `apps/web/Dockerfile`、`apps/web/.dockerignore`、`scripts/check-web-image.sh`
  - Modify: `Makefile`（`build` 增加 `docker build -t curryxu-web:local apps/web`；新增 `web-image-check` 目标，运行 `scripts/check-web-image.sh`）
- Interfaces:
  - Consumes: Task 1 的 `NEXT_OUTPUT=standalone`、`/healthz`
  - Produces: 镜像 `curryxu-web:local`（本地）；`scripts/check-web-image.sh [镜像名]`，每项输出一行「通过 <名称>」或「失败 <名称>：<原因>」，任一失败退出码非 0；环境变量 `WEB_IMAGE_CHECK_PORT`（默认 3300）。Task 3 把它接进 `make deploy-check`。
- 例外说明：Dockerfile 属纯配置，不写单元测试；替代验证是下面先写的镜像检查脚本，它在 Dockerfile 存在之前必然失败。
- [ ] RED：先写 `check-web-image.sh`，六项检查：① `docker build` 成功且 `Config.User` 为 `10001`；② 以测试值 K（脚本里 `openssl rand -hex 16` 生成）作为运行时 `AUTH_API_SERVICE_KEY`、`SITE_ORIGIN=https://blog.curryxu.com`、`AUTH_API_BASE_URL=http://127.0.0.1:9`，容器内 `/healthz` 为 200；③ 带 `Host: blog.curryxu.com`、`X-Forwarded-Host: blog.curryxu.com`、`X-Forwarded-Proto: https` 请求 `/account`（不跟随重定向），`Location` 以 `https://blog.curryxu.com/login?next=%2Faccount` 开头；④ 抓 `/`、`/login`、`/register` 与其中引用的全部 `/_next/static/…` 文件，都不含 K；⑤ `docker image inspect` 的 `Config.Env` 不含 `AUTH_API_SERVICE_KEY` 与 K；⑥ 资源探测：另起容器，`--memory=512m --memory-swap=512m --cpus=0.25`，10 路并发、共 200 个请求轮流打 `/`、`/login`、`/register`、`/healthz`，要求全部 200、`State.OOMKilled` 为 false、每 0.5 秒采样 `docker stats` 的内存峰值低于 410 MB，输出一行「资源探测：峰值内存 <n> MB，请求 200/200」，不通过时输出「改 `WebMemory` 为 1024，见 design.md D6」。用 `trap` 清理容器。跑它，预期失败：`apps/web/Dockerfile` 不存在。
- [ ] GREEN：`apps/web/Dockerfile` 三阶段，基础镜像 `public.ecr.aws/docker/library/node:26-slim`；依赖阶段用 `corepack` 激活 `pnpm@12.29.0` 后 `pnpm install --frozen-lockfile`；构建阶段 `ENV NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1` 后 `pnpm build`；运行阶段只拷 `.next/standalone` 与 `.next/static`，`USER 10001`，`ENV HOSTNAME=0.0.0.0 PORT=3000 NODE_ENV=production`，`CMD ["node","server.js"]`。`.dockerignore` 只排除 `node_modules`、`.next`、`playwright-report`、`test-results`、`.env*`（保留 `e2e` 与测试文件，`next build` 的类型检查会读到它们）。
- [ ] 条件步骤：若检查③失败（Next 不采用转发头，`Location` 带 `0.0.0.0`、端口或 `http`），先在 `apps/web/src/proxy.test.ts` 加测试「站点经 HTTPS 在公开域名提供服务 / 未登录访问账号页的跳转地址使用公开域名」（请求地址 `http://0.0.0.0:3000/account`、`SITE_ORIGIN=https://blog.curryxu.com`，断言重定向 `Location` 以 `https://blog.curryxu.com/login?next=%2Faccount` 开头），确认失败；再把 `proxy.ts` 里重定向用的 `new URL(result.location, request.url)` 改为以 `getSiteOrigin()` 为基准。改完跑 `make e2e` 全量，确认 e2e 的 `SITE_ORIGIN` 与 `webServer` 地址一致（不一致就在 `playwright.config.ts` 里补上）。检查③一次通过则跳过本步。
- [ ] 条件步骤：若检查⑥不通过，把 `design.md` D6 的升级路径落到 `app.yaml` 的默认值（Task 5 再写），并把实测数字写进 verification.md；检查⑥通过则把数字原样记入。
- [ ] Verify：`make build` PASS；`bash scripts/check-web-image.sh` 输出 6 行「通过」加资源探测一行，退出码 0；`make lint typecheck test` PASS。
- [ ] Commit：`feat(web): add production Docker image and image check`

### Task 3: base 栈：接入共用 ALB，建立 `make deploy-check`
- OpenSpec tasks: 2.1
- Proves: site-deployment / 接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变、移除博客后「我的秘书」不受影响；站点任务只接受来自负载均衡的连接 / 公网直连站点任务失败；站点经 HTTPS 在公开域名提供服务 / 访客用 HTTPS 打开首页
- Files:
  - Create: `deploy/cfn/base.yaml`、`deploy/tests/assert_templates.py`、`scripts/deploy-check.sh`
  - Modify: `Makefile`（新增 `deploy-check` 目标；`check` 的依赖末尾追加 `deploy-check`）
- Interfaces:
  - Produces: `scripts/deploy-check.sh` 依次运行：`uvx cfn-lint==<版本> deploy/cfn/*.yaml`；`uv run --with pyyaml==<版本> python deploy/tests/assert_templates.py`；`bash scripts/check-web-image.sh`；`bash -n` 检查所有 `deploy/**/*.sh`；`shellcheck` 与 `actionlint` 存在时才运行。两个版本在实施时核对 PyPI 最新稳定版后写死，并在脚本注释里写明用途与许可证（arch.md §7）。
  - Produces: `assert_templates.py`：用能识别 `!Ref`、`!Sub`、`!GetAtt`、`!ImportValue`、`!Select`、`!Join`、`!If`、`!Equals`、`!FindInMap` 的 `yaml.SafeLoader` 子类读模板；每个测试是一个函数，函数名含 Requirement 或 Scenario 名称；运行器逐项输出「通过 <名称>」或「失败 <名称>：<原因>」，任一失败退出码非 0。
  - Produces（base 栈导出，Fixed Names）：`WebRepositoryUri`、`WebTaskSecurityGroupId`、`WebTargetGroupArn`；输出 `ListenerRuleArn`。
- [ ] RED：先写 `assert_templates.py` 里关于 base 栈的断言（模板文件不存在时全部失败）：
  - 「接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变」：模板里没有 `AWS::ElasticLoadBalancingV2::LoadBalancer` 与 `AWS::ElasticLoadBalancingV2::Listener` 资源；`ListenerRule` 恰有一条，`ListenerArn` 来自参数 `AlbListenerArn`，条件只有一项且是 `host-header`，值等于参数 `DomainName`，动作只有一个 `forward` 到 `WebTargetGroup`，`Priority` 来自参数 `ListenerRulePriority`；`ListenerCertificate` 恰有一个，`ListenerArn` 来自 `AlbListenerArn`；
  - 「… / 移除博客后「我的秘书」不受影响」：所有资源都没有 `DeletionPolicy: Retain`；
  - 「站点任务只接受来自负载均衡的连接 / 公网直连站点任务失败」：任务安全组的入站只有一条，tcp 3000，`SourceSecurityGroupId` 来自参数 `AlbSecurityGroupId`，没有 `CidrIp`、`CidrIpv6`；
  - 「站点经 HTTPS 在公开域名提供服务 / 访客用 HTTPS 打开首页」：证书 `DomainName` 等于参数 `DomainName`（默认 `blog.curryxu.com`）、`ValidationMethod` 为 `DNS`；`DnsRecord` 为 `A` 别名，名字等于 `DomainName`，目标取自 `AlbDnsName` 与 `AlbCanonicalHostedZoneId`；
  - 「（支撑）站点目标组」：协议 HTTP、端口 3000、`TargetType: ip`、健康检查路径 `/healthz`、匹配 `200`、`VpcId` 来自参数 `VpcId`；
  - 「（支撑）仓库标签不可变且只保留 10 个镜像」。
  再写 `scripts/deploy-check.sh` 与 Makefile 目标。运行 `make deploy-check`，预期失败：`deploy/cfn/base.yaml` 不存在。
- [ ] GREEN：`base.yaml` 参数 `ProjectName`、`DomainName`、`HostedZoneId`、`VpcId`、`AlbListenerArn`、`AlbDnsName`、`AlbCanonicalHostedZoneId`、`AlbSecurityGroupId`、`ListenerRulePriority`；资源：`WebRepository`（`IMMUTABLE`、推送扫描、保留 10 个、`EmptyOnDelete`）、`WebTaskSecurityGroup`、`Certificate`（DNS 验证记录写进 `HostedZoneId` 的托管区）、`ListenerCertificate`、`WebTargetGroup`（名称 `curryxu-blog-web-tg`，注销延迟 30 秒）、`ListenerRule`、`DnsRecord`。导出按 Fixed Names。
- [ ] Verify：`make deploy-check` 输出每项「通过」，退出码 0；`make check` 全量 PASS（含 `deploy-check`，需要 Docker 与网络）。
- [ ] Commit：`feat(deploy): add base stack attaching to the shared ALB, with deploy-check`

### Task 4: base 栈：执行角色、日志、告警与预算
- OpenSpec tasks: 3.1
- Proves: site-deployment / 密钥只存在于密钥服务与运行时（执行角色只读 `curryxu-blog/*`）；发布时新版本通过健康检查才接收流量，失败时保持旧版本（告警与日志支撑）
- Files: Modify `deploy/cfn/base.yaml`、`deploy/tests/assert_templates.py`
- Interfaces:
  - Consumes: Task 3 的参数与资源
  - Produces（追加的参数）：`AlbSubnetIds`（`List<AWS::EC2::Subnet::Id>`）、`AlbFullName`、`ClusterName`、`AlertTopicArn`、`BudgetEmail`、`BudgetLimitUsd`（默认 20）、`CreateBudget`（`true` 或 `false`，默认 `true`，条件 `BudgetEnabled`）
  - Produces（追加的导出）：`ExecutionRoleArn`、`WebLogGroupName`；输出：`ClusterName`、`AlbSubnetIds`（逗号连接）、`Url` = `https://blog.curryxu.com`
- [ ] RED：在 `assert_templates.py` 追加并确认失败：
  - 「密钥只存在于密钥服务与运行时 / 执行角色只能读 curryxu-blog 前缀的密钥」：执行角色的 `secretsmanager:GetSecretValue` 资源只有 `…:secret:curryxu-blog/*`，没有 `*`；没有任务角色（模板里没有第二个 `AWS::IAM::Role`）；
  - 「（支撑）日志组保留 14 天」；
  - 「发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 告警」：四条告警存在且动作发到参数 `AlertTopicArn`：目标组 `UnHealthyHostCount` ≥ 1、`HTTPCode_Target_5XX_Count` 5 分钟求和 ≥ 10（维度 `TargetGroup` 取自 `WebTargetGroup.TargetGroupFullName`，`LoadBalancer` 取自 `AlbFullName`）、`AWS/ECS` 的 `MemoryUtilization` 平均 > 80 且持续 3 个 5 分钟周期、`CPUUtilization` 平均 > 70 且持续 3 个周期（维度 `ClusterName`、`ServiceName` = `curryxu-blog-web`）；
  - 「（支撑）预算只统计博客」：名称 `curryxu-blog-monthly`，上限来自 `BudgetLimitUsd`（默认 20），`CostFilters` 的 `TagKeyValue` 恰为 `user:Project$curryxu-blog`，实际超 80% 与预测超 100% 各一条邮件通知，资源带条件 `BudgetEnabled`（`CreateBudget` 为 `true`）；
  - 「（支撑）标签」：模板里没有逐资源写死的别的 `Project` 值（栈标签由 `cfn_deploy` 统一传 `Project=curryxu-blog`）。
  预期失败原因：这些资源还不在模板里。
- [ ] GREEN：追加 `ExecutionRole`（`AmazonECSTaskExecutionRolePolicy` 加只读 `curryxu-blog/*` 密钥的内联策略）、`WebLogGroup`、四条告警、`Budget`，以及输出与导出。
- [ ] Verify：`make deploy-check` 全部「通过」；`make check` PASS。
- [ ] Commit：`feat(deploy): add base stack role, log group, alarms and budget`

### Task 5: app 栈：站点任务定义与服务
- OpenSpec tasks: 4.1
- Proves: site-deployment / 发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 新版本起不来时自动保持旧版本；访客地址按实际代理层数解析 / 当前层数下跳数为 1；密钥只存在于密钥服务与运行时；站点任务只接受来自负载均衡的连接
- Files: Create `deploy/cfn/app.yaml`；Modify `deploy/tests/assert_templates.py`
- Interfaces:
  - Consumes: base 栈的导出（Fixed Names）
  - Produces（参数，Task 7 传入前五个，其余用模板默认值）：`ClusterName`、`SubnetIds`、`WebImageTag`、`AuthServiceKeySecretArn`、`WebDesiredCount`（默认 1）；`WebCpu`（默认 `'256'`）、`WebMemory`（默认 `'512'`）、`SiteOrigin`（默认 `https://blog.curryxu.com`）、`AuthApiBaseUrl`（默认 `https://mysecretary.curryxu.com/api`）、`TrustedProxyHops`（默认 `'1'`）
  - Produces（输出）：`WebServiceName`、`WebTaskDefinitionArn`
- [ ] RED：在 `assert_templates.py` 追加并确认失败（`app.yaml` 不存在）：
  - 「发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 新版本起不来时自动保持旧版本」：服务的 `DeploymentCircuitBreaker` 为 `Enable: true`、`Rollback: true`，`MinimumHealthyPercent` 为 100、`MaximumPercent` 为 200，`HealthCheckGracePeriodSeconds` 为 90；
  - 「… / 发布成功」：任务定义镜像为 `<WebRepositoryUri 导入值>:<WebImageTag>`，服务的 `LoadBalancers` 恰有一项，指向导入的 `WebTargetGroupArn`、容器名 `web`、端口 3000，`Cluster` 来自参数 `ClusterName`；
  - 「访客地址按实际代理层数解析 / 当前层数下跳数为 1」：`Environment` 里 `TRUSTED_PROXY_HOPS` 来自参数，参数默认值严格等于 `'1'`；
  - 「密钥只存在于密钥服务与运行时 / 任务定义里没有密钥明文」：任一 `Environment` 的名字都不含 `KEY`、`PASSWORD`、`SECRET`；`Secrets` 只有 `AUTH_API_SERVICE_KEY`，值是参数 `AuthServiceKeySecretArn`；
  - 「站点任务只接受来自负载均衡的连接 / 公网直连站点任务失败」：服务的 `SecurityGroups` 是导入的 `WebTaskSecurityGroupId`，`AssignPublicIp` 为 `ENABLED`；
  - 「（支撑）ARM64、规格与健康检查」：`CpuArchitecture: ARM64`；`Cpu`、`Memory` 来自参数且默认 `'256'`、`'512'`；容器健康检查访问 `http://127.0.0.1:3000/healthz`；没有 `TaskRoleArn`。
- [ ] GREEN：照 Fixed Names 与 design.md D6、D10 写任务定义（执行角色用 base 导出；日志用 base 导出的日志组，流前缀 `web`；环境变量 `SITE_ORIGIN`、`AUTH_API_BASE_URL`、`TRUSTED_PROXY_HOPS`、`NODE_ENV=production`）与服务（`LaunchType: FARGATE`、子网取 `SubnetIds` 的前两个、`PropagateTags: SERVICE`）。若 Task 2 的资源探测要求升级规格，把默认值改成探测通过的值。
- [ ] Verify：`make deploy-check` 全部「通过」（含 `cfn-lint` 对 `app.yaml` 无错误）；`make check` PASS。
- [ ] Commit：`feat(deploy): add app stack with the web task definition and service`

### Task 6: 部署脚本骨架、`infra.sh`（核对共用 ALB）、`secrets.sh` 与脚本测试基础设施
- OpenSpec tasks: 5.1
- Proves: site-deployment / 接入共用负载均衡不影响「我的秘书」（接入前后对比）；密钥只存在于密钥服务与运行时 / 上传密钥的脚本不打印密钥
- Files:
  - Create: `deploy/lib/common.sh`、`deploy/deploy.sh`、`deploy/infra.sh`、`deploy/secrets.sh`、`deploy/deploy.example.env`、`deploy/README.md`（前置条件、首次部署、接入共用 ALB 的回退章节）、`deploy/tests/run.sh`、`deploy/tests/fakes/aws`
  - Modify: `.gitignore`（加 `deploy/deploy.local.env`、`deploy/*.local`）、`scripts/deploy-check.sh`（加运行 `bash deploy/tests/run.sh`）
- Interfaces:
  - Produces（`common.sh`，供 Task 7、Task 8 使用）：`log`、`warn`、`die`；`load_config`（读 `$DEPLOY_ENV_FILE` 默认 `deploy/deploy.local.env`，设置 Fixed Names 里的变量、`SECRETARY_STACK=mysecretary-base`、`AWS_REGION=ap-southeast-1`）；`preflight [--docker]`（区域必须是 `ap-southeast-1`、账号可取、与 `EXPECTED_ACCOUNT_ID` 不符就停止）；`stack_status <栈>`（栈不存在输出 `NONE`）、`stack_output <栈> <键>`、`stack_parameter <栈> <键>`、`is_stack_ready <状态>`、`wait_stack_settled`、`prepare_stack <栈>`（清理失败的首次创建；`DELETE_FAILED`、`UPDATE_ROLLBACK_FAILED` 只提示不处理）、`cfn_deploy <栈> <模板> <键=值>…`（`CAPABILITY_IAM`、`--no-fail-on-empty-changeset`、标签 `Project=curryxu-blog`）；`lookup_shared_alb`（只读，设 `ALB_ARN`、`LISTENER_ARN`、`ALB_SG_ID`、`ALB_DNS`、`ALB_ZONE_ID`、`VPC_ID`、`ALB_SUBNETS`、`ALB_FULL_NAME`、`SECRETARY_TG_ARN`、`SECRETARY_CLUSTER`、`SECRETARY_ALERT_TOPIC`；「我的秘书」栈状态不是就绪就停止）；`listener_snapshot`（输出一行 `default_tg=<arn> certs=<n> rules=<n>`）；测试用环境变量 `POLL_INTERVAL`、`DEPLOY_ENV_FILE`、`DEPLOY_REPO_ROOT`。
  - Produces（`deploy.sh <all|infra|secrets|release|rollback|restart|status|smoke>`）：子命令转发到同目录脚本；`all` 的顺序与它的测试在 Task 7、Task 8 加入。
  - Produces（测试基础设施）：`deploy/tests/fakes/aws` 把每次调用的参数追加到 `$FAKE_LOG`，按 `$FAKE_RESPONSES/<服务>__<操作>` 返回标准输出、按同名 `.rc` 文件返回退出码，没有对应文件的调用以退出码 99 失败（严格模式，防止脚本悄悄调到没预期的命令）；`run.sh` 提供 `case "<名称>"`、`assert_called`、`assert_not_called`、`assert_order`、`assert_output_lacks`，名称里写 Requirement 或 Scenario。
- [ ] RED：先写 `run.sh` 的用例并确认失败（脚本不存在）：
  - 「密钥只存在于密钥服务与运行时 / 上传密钥的脚本不打印密钥」：密钥文件内容为 K，`secrets.sh` 的标准输出与标准错误都不含 K，且 `create-secret` 以 `file://` 路径传值而不是把 K 放在参数里；
  - `secrets.sh`：文件缺失或以 `YOUR_` 开头时非 0；内容带尾部换行、空白或 CRLF 时上传的值已去掉它们；云上内容相同时不调用 `put-secret-value`，不同时调用；
  - 「接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变」：`infra.sh` 首次（栈 `NONE`）读完「我的秘书」栈资源后调用 `cloudformation deploy`，参数含 `AlbListenerArn`、`AlbSecurityGroupId`、`AlbDnsName`、`AlbCanonicalHostedZoneId`、`VpcId`、`AlbSubnetIds`、`AlbFullName`、`ClusterName`、`AlertTopicArn`、`HostedZoneId`、`BudgetEmail`；部署前后各调用一次 `listener_snapshot`，前后一致（证书数 +1、规则数 +1）时退出码 0；
  - 同一组用例里的停止条件：「我的秘书」栈状态不是就绪；默认动作的目标组与它的输出 `TargetGroupArn` 不一致；80 监听器默认动作不是 301 到 HTTPS 443；`ListenerRulePriority` 已被别的规则占用，或已有主机名为 `blog.curryxu.com` 的规则，或托管区里已有 `blog.curryxu.com` 记录而博客栈不存在——都非 0 且没有 `deploy` 调用；
  - 部署后默认动作的目标组变了，或证书数、规则数不是预期值：非 0，输出含回退命令 `aws elbv2 delete-rule`；部署后「我的秘书」目标组没有健康目标：非 0；
  - 成本分配标签：`ce list-cost-allocation-tags`（`--status Active --tag-keys Project`）没有返回激活项时，输出含「激活」与「Project」的提示，并以 `CreateBudget=false` 调用 `deploy`；返回激活项时 `CreateBudget=true`；`secrets.sh` 创建密钥时带 `--tags Key=Project,Value=curryxu-blog`；
  - `infra.sh` 其它：已有栈时 `ListenerRulePriority` 沿用现值；栈处于 `ROLLBACK_COMPLETE` 时先 `delete-stack` 再部署，`DELETE_FAILED` 时非 0；账号与 `EXPECTED_ACCOUNT_ID` 不符时非 0 且没有任何变更类调用；`BudgetEmail` 缺失时非 0；
  - `git check-ignore` 命中 `deploy/auth-service-key.local` 与 `deploy/deploy.local.env`。
- [ ] GREEN：按上面的 Interfaces 写 `common.sh`（语义照 mysecretary 的 `deploy/lib/common.sh`，只保留本项目用到的函数；对它的栈与 ELB 只用 `describe-*`）、`infra.sh`（核对共用 ALB → 查托管区与记录冲突 → `prepare_stack` → 快照 → `cfn_deploy` base 栈 → 快照对比 → 目标组健康检查）、`secrets.sh`（读 `deploy/auth-service-key.local`，去掉空白与 CR 后校验非空且不是占位符，用 `file://` 写入 `curryxu-blog/auth-service-key`，内容相同则不写；输出里只写密钥名与「已更新 / 无变化」）。README 写前置条件（AWS CLI v2、Docker、管理员凭证、能连 AWS 的网络、生成密钥的命令、先在「我的秘书」加密钥再上传）、首次部署，以及接入共用 ALB 的影响与回退（design.md D22 的秒级与完整两条路径、`curl` 验证命令）。
- [ ] Verify：`bash deploy/tests/run.sh` 输出每例「通过」且退出码 0；`bash -n deploy/*.sh deploy/lib/*.sh`；`shellcheck deploy/*.sh deploy/lib/*.sh`（有则运行）无告警；`make deploy-check` PASS。
- [ ] Commit：`feat(deploy): add deploy scripts for infra and secrets with fake-aws tests`

### Task 7: `release.sh` 发布、回滚、重启、状态
- OpenSpec tasks: 5.2
- Proves: site-deployment / 发布时新版本通过健康检查才接收流量，失败时保持旧版本（三个 Scenario）；可回滚到仓库中保留的任一版本（两个 Scenario）；接入共用负载均衡不影响「我的秘书」（`status.sh`）
- Files: Create `deploy/release.sh`、`deploy/rollback.sh`、`deploy/restart.sh`、`deploy/status.sh`、`deploy/tests/fakes/docker`（假 `docker`，记录调用，可按环境变量让 `build` 失败）；Modify `deploy/lib/common.sh`、`deploy/deploy.sh`、`deploy/tests/run.sh`、`deploy/README.md`（日常发布与回滚章节）
- Interfaces:
  - Consumes: Task 5 的 app 栈参数与输出、Task 6 的 `common.sh`
  - Produces（`common.sh` 追加）：`compute_image_tag`（见 Fixed Names；哈希只覆盖进入镜像的路径 `apps/web`）；`image_exists <仓库名> <标签>`（`ImageNotFoundException` 返回 1，其它错误停止）；`push_image_if_needed <镜像目录> <仓库 URI> <标签>`（`docker build --platform linux/arm64`，标签已在仓库就跳过）；`report_failed_rollout`（打印栈状态与 ECS 最近 5 条事件，提示 `aws logs tail /ecs/curryxu-blog/web`）。
  - Produces：`release.sh [--tag <标签>]`；`rollback.sh <标签>`；`restart.sh`；`status.sh`（只读，打印三个栈状态、当前镜像标签、任务 运行/期望 数、`listener_snapshot` 与「我的秘书」目标组的健康目标数、访问地址、`GET /healthz` 的状态码）。
- [ ] RED：在 `run.sh` 追加用例并确认失败：
  - 「发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 发布成功」：`assert_order` 依次为 `ecr describe-images` → `docker push` → `cloudformation deploy`（`WebImageTag` 为新标签，`ClusterName`、`SubnetIds` 取自 base 栈输出，`AuthServiceKeySecretArn` 取自 `describe-secret`）→ `ecs wait services-stable`；
  - 「… / 镜像构建失败时不改线上」：假 `docker build` 返回 1：脚本非 0，没有 `cloudformation deploy`；
  - 「… / 新版本起不来时自动保持旧版本」：`deploy` 返回非 0，或 `wait services-stable` 失败，或主部署不是这次的任务定义，脚本都非 0 并调用 `report_failed_rollout`；
  - 「（支撑）同一标签重复发布」：镜像已在仓库时没有 `docker build`、`docker push`；栈无变化时退出码 0；
  - 「（支撑）脏工作区标签」：改动只在 `docs/` 下时标签不变，改动在 `apps/web` 下时带 `-dirty-<哈希>`；
  - 「可回滚到仓库中保留的任一版本 / 回滚到上一个版本」：只有一次 `cloudformation deploy`，`WebImageTag` 为目标标签，没有 `docker build`；「… / 目标版本不存在」：`describe-images` 返回 `ImageNotFoundException` 时非 0 且没有 `deploy`；
  - 「（支撑）restart」：`update-service --force-new-deployment`，主部署编号没变时判定为被回滚而非 0；
  - 「接入共用负载均衡不影响「我的秘书」/ status」：`status.sh` 输出含默认动作的目标组、证书数、规则数；
  - 「（支撑）deploy.sh all」：顺序是 `infra` → `secrets` → `release` → `status`，未设 `SKIP_SMOKE` 时末尾 `smoke`（Task 8 加入）；重跑时每一步都能从当前状态继续。
- [ ] GREEN：按上面的 Interfaces 与 design.md D9、D16 写四个脚本与 `common.sh` 追加的函数；`release.sh` 的步骤严格是 design D9 的顺序（冒烟由调用方运行）；`rollback.sh` 先 `image_exists`，再单次 `cfn_deploy`（其余参数读自现有栈）。
- [ ] Verify：`bash deploy/tests/run.sh` 全部「通过」；`shellcheck`（有则运行）无告警；`make deploy-check` PASS。
- [ ] Commit：`feat(deploy): add release, rollback, restart and status scripts`

### Task 8: 冒烟检查 `smoke.sh`
- OpenSpec tasks: 6.1
- Proves: site-deployment / 发布后自动冒烟检查（三个 Scenario）；站点经 HTTPS 在公开域名提供服务（`http-redirect`、`hsts`、`account-redirect` 项）；站点任务只接受来自负载均衡的连接 / 经负载均衡访问正常（`healthz` 项）
- Files: Create `deploy/smoke.sh`、`deploy/tests/fakes/curl`；Modify `deploy/tests/run.sh`、`deploy/deploy.sh`（`all` 末尾在未设 `SKIP_SMOKE` 时追加 `smoke`）、`deploy/README.md`（冒烟章节）
- Interfaces:
  - Produces：`deploy/smoke.sh [基础地址]`，默认 `https://blog.curryxu.com`；环境变量 `SMOKE_RETRY_INTERVAL`（默认 15）、`SMOKE_RETRY_MAX_SECONDS`（默认 300）；每项输出「通过 <名称>」或「失败 <名称>：<原因>」；名称固定为 `healthz`、`home`、`http-redirect`、`hsts`、`account-redirect`、`login-page`、`register-page`；全部通过退出码 0，任一失败非 0；域名解析失败（`curl` 退出码 6）按间隔重试，超时后输出「失败 dns：域名解析失败」并非 0。
  - Produces：假 `curl` 按请求的 URL 与是否带 `-I` / `-D` 从 `$FAKE_CURL_DIR` 取固定的状态码、响应头与正文，并把参数记入 `$FAKE_LOG`。
- [ ] RED：在 `run.sh` 追加用例并确认失败（脚本不存在）：「发布后自动冒烟检查 / 全部检查通过」（输出恰好 7 行「通过」、退出码 0）；「… / 某项检查失败」（`/healthz` 返回 503：输出含 `healthz` 与 `503`，退出码非 0，其余项仍运行）；「… / 域名尚未解析时重试」（`SMOKE_RETRY_INTERVAL=0`、`SMOKE_RETRY_MAX_SECONDS=2`，假 `curl` 一直返回退出码 6：非 0，输出含「域名解析失败」，`curl` 被调用多次）；「（支撑）hsts 项」：响应头含 `includeSubDomains` 时判失败；「（支撑）account-redirect 项」：`Location` 带 `0.0.0.0` 或端口时判失败。
- [ ] GREEN：用 `curl -sS --max-time 15` 逐项检查（检查内容见 design.md D18）；`http-redirect` 把基础地址的 `https://` 换成 `http://` 请求 `/login?next=%2Faccount`，要求 301 且 `Location` 等于对应的 `https://` 地址；`account-redirect` 不跟随重定向，要求 `Location` 以 `<基础地址>/login?next=%2Faccount` 开头；不连 AWS。
- [ ] Verify：`bash deploy/tests/run.sh` 全部「通过」；`shellcheck`（有则运行）无告警；`make deploy-check` PASS。
- [ ] Commit：`feat(deploy): add post-release smoke checks`

### Task 9: CI 角色栈与 `deploy.yml` 工作流
- OpenSpec tasks: 7.1、7.2
- Proves: site-deployment / 密钥只存在于密钥服务与运行时（CI 无长期密钥、无 IAM 写、无读取密钥内容的权限）；接入共用负载均衡不影响「我的秘书」（CI 角色没有任何 ELB 写权限）；发布时新版本通过健康检查才接收流量，失败时保持旧版本、发布后自动冒烟检查（工作流顺序）
- Files:
  - Create: `deploy/cfn/ci.yaml`、`deploy/ci-role.sh`、`deploy/tests/fakes/gh`、`deploy/tests/assert_workflow.py`、`.github/workflows/deploy.yml`
  - Modify: `deploy/tests/assert_templates.py`、`deploy/tests/run.sh`、`scripts/deploy-check.sh`（加运行 `assert_workflow.py`）、`.github/workflows/ci.yml`（加 `actionlint` 步骤，下载固定版本并校验 sha256，写法同该文件里的 gitleaks 步骤）、`deploy/README.md`（CI 凭证章节）
- Interfaces:
  - Produces（`ci.yaml` 参数）：`ProjectName`、`GitHubOidcProviderArn`、`GitHubSubject`（要信任的 `sub` 声明，整串）；资源：角色 `curryxu-blog-github-deploy`；输出 `RoleArn`。
  - Produces（`ci-role.sh`）：查账号里的 GitHub OIDC 身份提供商（`token.actions.githubusercontent.com`，找不到就停止，不创建）；用 `gh api repos/CurryXuXiaoGang/curryxu` 取账号与仓库的数字 ID，渲染不可变格式的 `sub`：`repo:CurryXuXiaoGang@<账号 id>/curryxu@<仓库 id>:environment:production`（与「我的秘书」的 CI 角色一致；原计划按 `customization/sub` 的 `use_default` 在按名字与数字 ID 两种格式间选，verify #1 的 S4 之后改成只用这一种）；取不到数字 ID 时打印 `gh` 的原始输出并停止；部署 `curryxu-blog-ci` 栈（`CAPABILITY_NAMED_IAM`），打印 `RoleArn` 与「要写入 GitHub `production` Environment 的 secrets：`AWS_ROLE_ARN`、`EXPECTED_ACCOUNT_ID`」。
- [ ] RED：
  - `assert_templates.py` 追加「密钥只存在于密钥服务与运行时 / CI 角色没有 IAM 写与读密钥内容的权限」：策略里没有以 `iam:Create`、`iam:Put`、`iam:Attach`、`iam:Update`、`iam:Delete` 开头的动作、没有 `secretsmanager:GetSecretValue`、没有以 `elasticloadbalancing:` 开头的写动作（`Describe*` 除外）、没有对 `curryxu-blog-base` 栈的 `UpdateStack` 与 `CreateChangeSet`、没有 `Resource: '*'` 的写动作；ECS 写动作的资源限定在 `mysecretary` 集群里的 `curryxu-blog-web` 服务与 `curryxu-blog-web` 任务定义族；`iam:PassRole` 的资源只有 base 栈导出的执行角色，条件 `iam:PassedToService` 为 `ecs-tasks.amazonaws.com`；信任策略的 `sub` 条件等于参数 `GitHubSubject`，`aud` 为 `sts.amazonaws.com`；
  - `run.sh` 追加 `ci-role` 用例（假 `gh` 只提供 `gh api repos/CurryXuXiaoGang/curryxu`，断言传给 `cloudformation deploy` 的 `GitHubSubject` 是带数字 ID 的格式；取不到数字 ID 或找不到 OIDC 提供商时非 0 且没有 `deploy`；原为 `use_default: true` 与 `false` 两个用例，verify #1 的 S4 之后改）；
  - `assert_workflow.py`：用 `yaml.safe_load`（注意键 `on` 会被解析成布尔 `True`）断言 `deploy.yml`：触发是 `push` 到 `main`（带 `paths`，含 `apps/web/**`、`deploy/cfn/app.yaml`、`deploy/release.sh`、`deploy/lib/**`）与 `workflow_dispatch`（输入 `mode`，取值 `release` 或 `smoke`）；顶层 `permissions` 只有 `contents: read`；`concurrency.cancel-in-progress` 为 false；作业 `check` 先于作业 `release`（`needs`），两者只在不是 `smoke` 模式时运行；`release` 的 `environment` 为 `production`、`permissions` 含 `id-token: write`、`runs-on` 为 `ubuntu-24.04-arm`；步骤里 `deploy/release.sh` 在 `deploy/smoke.sh` 之前；作业 `smoke` 只在 `smoke` 模式运行，没有 `id-token`、没有 AWS 凭证步骤；所有 `uses:` 都是 40 位十六进制提交 SHA 加版本注释；没有 `AWS_ACCESS_KEY_ID`。
  先确认它们都失败（文件不存在）。
- [ ] GREEN：`ci.yaml` 的权限照 design.md D15 与 mysecretary 的 `deploy/ci/README.md` 权限表逐条列出，**不写 `iam:*` 写、不写 `GetSecretValue`、不写 ELB 写**；允许 ECR 登录与推送 `curryxu-blog-web`、CloudFormation 对 `curryxu-blog-app` 栈的变更集与读取 `curryxu-blog-base`、ECS 的任务定义注册与注销和对 `curryxu-blog-web` 服务的更新与读取、`ecs:TagResource`、`ecs:UntagResource`、`ecs:ListTagsForResource`、对被引用角色的只读 IAM 调用（`GetRole`、`GetRolePolicy`、`ListAttachedRolePolicies`、`ListRolePolicies`，限定执行角色）、EC2 与 ELB 的 `Describe*`、`DescribeSecret`。`deploy.yml`：作业 `check` 在 `ubuntu-24.04`，步骤同 `ci.yml` 的 `check` 作业（`make check`）；作业 `release` 依次：检出、`aws-actions/configure-aws-credentials`（`role-to-assume: ${{ secrets.AWS_ROLE_ARN }}`、区域 `ap-southeast-1`）、确认工作区干净、`bash deploy/release.sh`、`bash deploy/smoke.sh`；`EXPECTED_ACCOUNT_ID` 从 secrets 传入环境变量。Actions 的 SHA：`checkout`、`configure-aws-credentials`、`setup-node` 取 mysecretary 的 `deploy-backend.yml` 里已核对的值，`pnpm/action-setup`、`astral-sh/setup-uv` 用 `gh api` 把 `ci.yml` 现用的标签解析成 SHA。
- [ ] Verify：`make deploy-check` 全部「通过」（含 `assert_workflow.py` 与 `cfn-lint` 对 `ci.yaml`）；`bash deploy/tests/run.sh` PASS；`actionlint`（有则运行）无错误。
- [ ] Commit：`feat(deploy): add CI role stack and deploy workflow`

### Task 10: 文档收尾与基线修订
- OpenSpec tasks: 8.1、8.2
- Proves: 全部 Requirement 的可读性与可追溯性；site-deployment / 密钥只存在于密钥服务与运行时 / 仓库与模板里没有密钥
- Files: Modify `deploy/README.md`、`README.md`、`docs/baseline/arch.md`、`docs/baseline/prod.md`、`deploy/tests/run.sh`
- Interfaces: 无新接口。
- 例外说明：纯文档与基线修订，不写单元测试；替代验证是下面的文档测试、密钥扫描、`.sdd/scripts/check.sh` 与基线维护人（owner）的评审。
- [ ] RED：`run.sh` 追加用例「（支撑）README 引用的脚本与文件都存在」：从 `deploy/README.md` 里取所有 `deploy/…` 路径与 `make …` 目标，逐个确认存在，并断言 README 含章节：前置条件、首次部署、日常发布、回滚、冒烟检查、CI 凭证、接入共用 ALB 的回退、费用、排错、删除顺序；运行确认失败（费用、排错、删除顺序章节还没写）。
- [ ] GREEN：补全 `deploy/README.md`：费用（design.md D20 的表、预算只统计博客的口径与激活成本分配标签 `Project` 的步骤、更省的选项）、排错（公司网络出现 SSL 错误换网络；栈卡在 `UPDATE_ROLLBACK_FAILED` 用 `continue-update-rollback`；首次 CI 发布被 AccessDenied 时由管理员补权限；密钥与「我的秘书」配对与轮换：先加后删；`MemoryUtilization` 告警时按 design.md D6 升规格）、删除顺序（app 栈 → ci 栈 → base 栈 → 密钥 `curryxu-blog/auth-service-key`；顺序与对「我的秘书」的影响见 D22）；仓库 `README.md` 加「部署」一节指向 `deploy/README.md`。按 design.md D19 的清单修订基线：arch.md §1 的 IaC、CDN、计算、密钥与配置、CI/CD 行；§2 的 `make build`、`make check`、新增 `make deploy-check` 与落地状态下方那句；§3 目录树与 §8 发布回滚、§9、§10、「已确认的默认值」与「遗留事项」；prod.md §3 能力地图加 `site-deployment` 一行（域：运维；说明：线上地址与 HTTPS、不影响「我的秘书」、发布与回滚、密钥）。基线修订只改清单里的条款，不顺手改别处；arch.md §1 的数据库行不改。
- [ ] Verify：`bash deploy/tests/run.sh` PASS；`gitleaks git . --config .gitleaks.toml --redact --no-banner`（有则运行）0 条发现；`.sdd/scripts/check.sh` PASS；`git diff --stat docs/baseline` 只含 `arch.md`、`prod.md`；最后 `make check` 与 `make e2e` 全量 PASS，并把证据（命令、输出摘要、提交 SHA）写入 verification.md。
- [ ] Commit：`docs(deploy): finish deploy README and revise baselines for CloudFormation deployment`（基线文件的修订由 owner 在 PR 评审）

---

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 新增站点 `/healthz` 路由与 HSTS 响应头 | Task 1 |
| 1.2 新增站点 Dockerfile、`.dockerignore`、镜像检查脚本与资源探测 | Task 2 |
| 2.1 编写 `base.yaml` 的接入共用 ALB 部分，并建立 `make deploy-check` | Task 3 |
| 3.1 编写 `base.yaml` 的执行角色、日志组、告警与预算 | Task 4 |
| 4.1 编写 `app.yaml` 的站点任务定义与服务 | Task 5 |
| 5.1 编写 `common.sh`、`deploy.sh`、`infra.sh`、`secrets.sh` 与测试基础设施 | Task 6 |
| 5.2 编写 `release.sh`、`rollback.sh`、`restart.sh`、`status.sh` | Task 7 |
| 6.1 编写 `deploy/smoke.sh` 的 7 项匿名检查 | Task 8 |
| 7.1 编写 `ci.yaml` 与 `ci-role.sh` | Task 9 |
| 7.2 编写 `.github/workflows/deploy.yml` | Task 9 |
| 8.1 补全 `deploy/README.md` 与仓库 README 的部署入口 | Task 10 |
| 8.2 按 D19 清单修订 `arch.md` 与 `prod.md` | Task 10 |
