# Tasks

## 1. 站点容器化与健康检查

- [x] 1.1 新增站点 `/healthz` 路由与 HSTS 响应头，`next.config.ts` 仅在 `NEXT_OUTPUT=standalone` 时启用 standalone（Req: 站点提供不依赖外部服务的健康检查、站点经 HTTPS 在公开域名提供服务；Verify: `pnpm --dir apps/web exec vitest run src/app/healthz src/next-config.test.ts` 通过，覆盖 200 与 `no-store`、认证服务不可达时仍 200 且没有发出 `fetch`、HSTS 的 `max-age=31536000` 且不含 `includeSubDomains` 与 `preload`、默认不启用 standalone；`make e2e E2E_ARGS="e2e/public-pages.spec.ts"` 通过）
- [x] 1.2 新增站点 Dockerfile、`.dockerignore` 与镜像检查脚本 `scripts/check-web-image.sh`（含 0.25 vCPU / 512 MB 的资源探测），`make build` 增加站点镜像构建（Req: 站点经 HTTPS 在公开域名提供服务、密钥只存在于密钥服务与运行时；Verify: `make build` 通过；`scripts/check-web-image.sh` 通过，容器 `/healthz` 为 200，带 `Host`、`X-Forwarded-Host`、`X-Forwarded-Proto` 请求 `/account` 的 `Location` 以 `https://blog.curryxu.com/login?next=%2Faccount` 开头，运行时测试密钥 K 不出现在首页、静态资源与镜像环境中，资源探测 200 个请求全部 200、未被 OOM 杀掉、内存峰值低于 410 MB，并把实测数字记入 verification.md）

## 2. 基础栈：接入共用负载均衡

- [x] 2.1 编写 `deploy/cfn/base.yaml` 的 ECR 仓库、站点任务安全组、证书、监听器证书、站点目标组、监听器规则与 DNS 记录，并建立 `make deploy-check`（`cfn-lint` + 模板断言）且并入 `make check`（Req: 接入共用负载均衡不影响「我的秘书」、站点任务只接受来自负载均衡的连接、站点经 HTTPS 在公开域名提供服务；Verify: `make deploy-check` 通过，断言覆盖模板里没有 `LoadBalancer` 与 `Listener` 资源、只有一条条件仅为主机名的 `ListenerRule` 和一个 `ListenerCertificate`、证书域名与 DNS 记录名为 `blog.curryxu.com`、任务安全组入站只有 3000 且来源只有 ALB 安全组参数、目标组健康检查路径 `/healthz`、仓库标签不可变且保留 10 个、资源没有 `DeletionPolicy: Retain`）

## 3. 基础栈：角色、日志、告警与预算

- [x] 3.1 编写 `base.yaml` 的执行角色、日志组、四条告警（发到「我的秘书」的告警主题）与预算，以及导出与输出（Req: 密钥只存在于密钥服务与运行时、发布时新版本通过健康检查才接收流量，失败时保持旧版本；Verify: `make deploy-check` 通过，断言覆盖执行角色读密钥的资源只有 `curryxu-blog/*` 前缀、没有任务角色、日志保留 14 天、4 条告警的指标与阈值、预算默认上限 20、带成本筛选 `TagKeyValue = user:Project$curryxu-blog`、实际超 80% 与预测超 100% 发邮件、只在参数 `CreateBudget` 为 `true` 时创建）

## 4. 应用栈

- [x] 4.1 编写 `deploy/cfn/app.yaml` 的站点任务定义与服务（在共用集群里）（Req: 发布时新版本通过健康检查才接收流量，失败时保持旧版本、访客地址按实际代理层数解析、密钥只存在于密钥服务与运行时、站点任务只接受来自负载均衡的连接；Verify: `make deploy-check` 通过，断言覆盖 ARM64、`WebCpu` 与 `WebMemory` 默认 `'256'` 与 `'512'`、容器健康检查访问 `/healthz`、断路器 `Enable` 与 `Rollback`、最小健康比例 100、`TRUSTED_PROXY_HOPS` 默认 `'1'`、`Environment` 里没有密钥名、`Secrets` 只有 `AUTH_API_SERVICE_KEY` 且值是密钥 ARN 参数、服务使用 base 的任务安全组与目标组、`AssignPublicIp` 开启）

## 5. 部署脚本：首次部署、发布与回滚

- [x] 5.1 编写 `deploy/lib/common.sh`、`deploy.sh`、`infra.sh`（只读查询并核对共用 ALB，部署前后对比）、`secrets.sh`、`deploy.example.env`，更新 `.gitignore`，建立 `deploy/tests/run.sh` 与假 `aws`，并起草 `deploy/README.md` 的前置条件、首次部署与接入共用 ALB 的回退章节（Req: 接入共用负载均衡不影响「我的秘书」、密钥只存在于密钥服务与运行时；Verify: `deploy/tests/run.sh` 的 infra 与 secrets 用例通过，覆盖首次与重复运行、「我的秘书」栈未就绪时停止、默认动作的目标组与「我的秘书」不一致时停止、80 监听器不是 301 时停止、优先级被占用或已有 `blog.curryxu.com` 规则或记录时停止、部署后默认动作变了或证书数、规则数不对时非 0 并提示回退、秘书目标组没有健康目标时非 0、账号 ID 不符时拒绝、成本分配标签 `Project` 未激活时提示并以 `CreateBudget=false` 部署、已激活时 `CreateBudget=true`、`secrets.sh` 的输出不含测试密钥 K 且密钥带标签 `Project=curryxu-blog`、密钥文件缺失或是占位符时拒绝、带 CRLF 与空白的密钥被清理；`git check-ignore` 命中 `deploy/auth-service-key.local` 与 `deploy/deploy.local.env`）
- [x] 5.2 编写 `release.sh`、`rollback.sh`、`restart.sh`、`status.sh` 与 README 的日常发布、回滚章节（Req: 发布时新版本通过健康检查才接收流量，失败时保持旧版本、可回滚到仓库中保留的任一版本、接入共用负载均衡不影响「我的秘书」；Verify: `deploy/tests/run.sh` 的 release 与 rollback 用例通过，覆盖调用顺序（`describe-images` → `docker push` → `cloudformation deploy` → `wait services-stable`）、`docker build` 失败时没有栈更新、`deploy` 失败或服务未稳定时非 0、镜像已在仓库时跳过构建、同一标签重复发布退出码 0、脏工作区标签、回滚只有一次 `deploy` 且没有 `docker build`、目标镜像不存在时非 0 且没有 `deploy`、`status.sh` 打印监听器默认动作的目标组、证书数、规则数、服务任务数；`deploy.sh all` 的顺序用例通过）

## 6. 冒烟检查

- [x] 6.1 编写 `deploy/smoke.sh` 的 7 项匿名检查、脚本测试与 README 的冒烟章节（Req: 发布后自动冒烟检查；Verify: `deploy/tests/run.sh` 的 smoke 用例通过，覆盖 7 项全部通过时 7 行「通过」且退出码 0、`/healthz` 返回 503 时输出 `healthz` 与 503 且非 0、curl 退出码 6 时按间隔重试到上限后非 0 并提示域名解析失败）

## 7. 持续交付

- [x] 7.1 编写 `deploy/cfn/ci.yaml`、`deploy/ci-role.sh` 与 README 的 CI 凭证章节（Req: 密钥只存在于密钥服务与运行时、接入共用负载均衡不影响「我的秘书」；Verify: `make deploy-check` 通过，断言覆盖信任策略只接受本仓库的 `production` Environment、权限里没有 `iam:*` 写操作与 `secretsmanager:GetSecretValue`、没有任何 `elasticloadbalancing` 写动作、不能修改 base 栈；`deploy/tests/run.sh` 的 ci-role 用例通过，覆盖用假 `gh` 的输出渲染信任策略）
- [x] 7.2 编写 `.github/workflows/deploy.yml`（Req: 发布时新版本通过健康检查才接收流量，失败时保持旧版本、发布后自动冒烟检查；Verify: `deploy/tests/assert_workflow.py` 通过，断言覆盖 `main` 与路径过滤、`make check` 先于发布、发布任务使用 `production` Environment 与 `id-token: write`、`concurrency` 不取消进行中的发布、Actions 引用固定到提交 SHA、冒烟步骤在发布步骤之后、手动模式 `smoke` 只跑冒烟且不需要 AWS 凭证；`actionlint` 无错误（CI 里运行））

## 8. 基线修订与整体核对

- [x] 8.1 补全 `deploy/README.md` 的费用、排错、删除顺序章节与仓库 README 的部署入口（Req: 密钥只存在于密钥服务与运行时；Verify: `deploy/tests/run.sh` 的文档用例通过：README 引用的每个脚本与文件都存在，含章节前置条件、首次部署、日常发布、回滚、冒烟检查、CI 凭证、接入共用 ALB 的回退、费用、排错、删除顺序；`gitleaks` 对工作区无发现）
- [x] 8.2 按 design.md D19 的清单修订 `docs/baseline/arch.md` 与 `docs/baseline/prod.md`（Req: 站点经 HTTPS 在公开域名提供服务；Verify: 逐条对照 D19 清单核对修订；`.sdd/scripts/check.sh` 通过；基线维护人 owner 评审；最后 `make check` 全量通过）—— owner 2026-12-23 评审通过，依据见 verification.md「Baseline Compliance → 基线与部署文件评审记录」

## Workflow follow-up

- 首次部署由 owner 执行（需要管理员凭证与能连 AWS API 的网络；建议选「我的秘书」低峰时段）：先在能连的网络上 `curl https://mysecretary.curryxu.com/health` 记下基线；在「账单与成本管理 → 成本分配标签」里激活用户定义的标签 `Project`（预算只统计带 `Project=curryxu-blog` 的资源，激活后最长 24 小时开始统计）；准备 `deploy/deploy.local.env`（预算邮箱、预算上限 20、期望的账号 ID）与 `deploy/auth-service-key.local`；先把同一个密钥加入「我的秘书」的 `auth.trusted_client_ip_keys` 并上传、重启它；再运行 `deploy/deploy.sh all`；部署后再 `curl` 一次它的 `/health` 并运行 `deploy/status.sh` 核对监听器的默认动作、证书数与规则数。
- 首次冒烟：本机连不上 `curryxu.com` 时，在 GitHub Actions 里用 `deploy.yml` 的手动模式 `smoke` 跑一次。
- owner 运行 `deploy/ci-role.sh`，在 GitHub 建 `production` Environment（必需审批人、仅限 `main`），写入 `AWS_ROLE_ARN` 与 `EXPECTED_ACCOUNT_ID`；合并一个小改动，确认第一次 CI 发布成功（可能因权限遗漏被拒，见 design.md Risks，由管理员补）。
- 上线后验收，记入 verification.md 的 Human Acceptance：浏览器打开 `https://blog.curryxu.com/` 看证书；在公网机器上用 `nc -w 10` 连站点任务公网 IP 的 3000；用一次发布演练回滚（`deploy/rollback.sh`）；首周看 `MemoryUtilization` 与 `CPUUtilization`，按 design.md D6 决定是否升规格；标签激活 24 小时后确认预算 `curryxu-blog-monthly` 的「当前花费」在统计博客的资源（design.md D13）。
- owner 在能连 `curryxu.com` 的网络上，用一个测试账号对线上走一遍：注册 → 登录 → 注销（承接 add-account-deletion 的同一条后续项）；并用不存在的邮箱、同一网络、带不同伪造 `X-Forwarded-For`，一分钟内连发 11 次登录，确认第 11 次出现限流提示。
- 后端上线时（另一个 change）：按 design.md D8 共用「我的秘书」的 RDS，并记录 PostgreSQL 16 与基线 18 的偏离。
- 归档后由基线维护人合并基线修订 PR；G2 通过后用 /openspec-archive-change 归档。
