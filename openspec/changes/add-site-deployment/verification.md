# Verification: add-site-deployment

## Implementation Evidence

时间：2026-12-23（apply 结束时）　被验证的提交：`b0db483`（`fix(deploy): address the final review findings`）；之后只有勾选 tasks.md 与本文件的文档提交。所有命令都在仓库的 worktree 根目录运行，全程没有调用 AWS，也没有对 `curryxu.com` 发任何网络请求（测试用假的 `aws`、`docker`、`curl`、`gh`）。

### 命令与结果

| 命令 | 结果 |
|---|---|
| `make check`（api-contract、lint、typecheck、test、build、deploy-check） | 退出码 0；pytest 77 passed；Vitest 55 个文件、464 passed；`make build` 构建了站点与后端两个镜像 |
| 其中 `deploy-check`：`cfn-lint==1.64.0` 检查 `base.yaml`、`app.yaml`、`ci.yaml` | 0 条告警或错误 |
| `deploy-check`：`assert_templates.py`（PyYAML 6.0.5） | 21 项通过 |
| `deploy-check`：`assert_workflow.py` | 11 项通过 |
| `deploy-check`：`scripts/check-web-image.sh` | 6 项通过；资源探测（容器 `--memory=512m --memory-swap=512m --cpus=0.25`，10 路并发 200 个请求）：峰值内存 78 MB，请求 200/200，未被 OOM 杀掉（Docker 虚拟机为 aarch64）。历次实施中的实测峰值 66–81 MB，远低于 410 MB 的门槛，所以 design.md D6 的 `WebCpu='256'`、`WebMemory='512'` 默认值不升级 |
| `deploy-check`：`bash -n`、`shellcheck`（`--severity=warning`） | 无告警 |
| `deploy-check`：`bash deploy/tests/run.sh` | 57 通过 / 0 失败 |
| `make e2e` | 退出码 0；Playwright 142 passed（含 `/healthz` 与 HSTS 响应头的新用例） |
| `openspec validate add-site-deployment --strict` | `Change 'add-site-deployment' is valid` |
| `.sdd/scripts/check.sh` | 4 项 + 6 个归档 change 全部通过 |
| `.superpowers/bin/actionlint`（v1.7.12，官方发布包，sha256 已核对） | 对 `.github/workflows/*.yml` 无输出，退出码 0 |
| `.superpowers/bin/gitleaks git . --config .gitleaks.toml --redact --no-banner`（v8.30.1，官方发布包，sha256 已核对） | 227 个提交，`no leaks found`（首次扫描命中 `deploy/tests/run.sh` 里的假测试密钥，已用精确字面量放行，提交 `914826e`） |

两个 GitHub Actions 的提交 SHA 已用 GitHub API 核对：`astral-sh/setup-uv@v10.4.2` = `36300ba…`，`pnpm/action-setup@v6`（注解标签）= `73e4699…`；其余三个取自「我的秘书」已用的工作流。

基线修订（design.md D19）：`git diff --stat 965d613 HEAD -- docs/baseline` 只含 `arch.md`（v1.1 → v1.2）与 `prod.md`（§3 能力地图加 `site-deployment` 一行）。

### Scenario → 测试覆盖

「离线」指 `make check` 里自动运行的测试（假 AWS）；「上线后」指必须在真实环境验证、由 owner 手工验收或 CI 冒烟证明的部分（本次没有部署，所以这一列尚未执行）。

| Requirement / Scenario | 离线自动化证明 | 上线后 |
|---|---|---|
| 站点经 HTTPS…/ 访客用 HTTPS 打开首页 | `assert_templates.py`「访客用 HTTPS 打开首页」（证书域名、DNS 验证、别名记录）；`run.sh`「全部检查通过」「home / TLS 错误」 | 冒烟 `home`；浏览器查看证书 |
| …/ 明文请求被重定向 | `run.sh`「停止条件 / 80 监听器默认动作不是 301 到 HTTPS 443」「http-redirect / 非 301 时判失败」 | 冒烟 `http-redirect` |
| …/ 响应带 HSTS 头 | Vitest `next-config.test.ts`；e2e `public-pages.spec.ts`；`run.sh` 三个 hsts 用例（`includeSubDomains`、`preload`、`max-age` 过小） | 冒烟 `hsts` |
| …/ 未登录访问账号页的跳转地址使用公开域名 | Vitest `proxy.test.ts`「未登录访问账号页的跳转地址使用公开域名」；`check-web-image.sh` ③（带转发头请求容器）；`run.sh` 两个 account-redirect 用例 | 冒烟 `account-redirect` |
| 站点提供…健康检查 / 健康检查返回成功 | Vitest `healthz/route.test.ts`；e2e `public-pages.spec.ts` | 冒烟 `healthz` |
| …/ 「我的秘书」不可用时健康检查仍成功 | Vitest `healthz/route.test.ts`（`fetch` 被替换为抛错，断言未被调用）；`proxy.test.ts`（无 `AUTH_API_BASE_URL` 时放行） | — |
| 接入共用负载均衡…/ 接入后监听器的默认转发与已有配置不变 | `assert_templates.py`（没有 `LoadBalancer`/`Listener`，只有一条主机名规则和一个监听器证书）；`run.sh` infra 用例：前后快照对比、7 个停止条件（栈未就绪、目标组不一致、80 监听器不是 301、优先级被占、已有规则或记录）、部署后默认动作变了/证书数不对/无健康目标 | `deploy/deploy.sh status` 输出；owner 前后各 `curl` 秘书 `/health` |
| …/ 接入后「我的秘书」仍可访问 | `run.sh`「部署后「我的秘书」目标组没有健康目标时非0」「status」 | owner 手工 `curl` |
| …/ 移除博客后「我的秘书」不受影响 | `assert_templates.py`「没有 DeletionPolicy: Retain」；README 回退章节与文档测试 | owner 手工（可选） |
| 站点任务只接受来自负载均衡的连接 / 公网直连站点任务失败 | `assert_templates.py`（任务安全组入站只有 3000、来源只有 ALB 安全组参数；服务使用该安全组） | owner 手工 `nc -w 10` |
| …/ 经负载均衡访问正常 | `run.sh` smoke `healthz` | 冒烟 |
| 发布时新版本通过健康检查…/ 发布成功 | `run.sh`「发布成功」（调用顺序：`describe-images` → `docker build` → `docker push` → `cloudformation deploy` → `ecs wait`）；`assert_templates.py`（镜像、负载均衡、集群） | 首次真实发布；发布期间每 5 秒请求 `/healthz` |
| …/ 新版本起不来时自动保持旧版本 | `assert_templates.py`（断路器 `Enable`/`Rollback`、最小健康比例 100、最大 200、宽限期 90）；`run.sh` 三条路径：等待失败、栈更新失败、主部署不是这次的任务定义（后两条做过变异检查） | — |
| …/ 镜像构建失败时不改线上 | `run.sh`「镜像构建失败时不改线上」 | — |
| 可回滚…/ 回滚到上一个版本 | `run.sh`「回滚到上一个版本」（单次 deploy、无 docker build） | owner 回滚演练 |
| …/ 目标版本不存在 | `run.sh`「目标版本不存在」（非 0、无 deploy） | — |
| 密钥只存在于…/ 仓库与模板里没有密钥 | gitleaks 本地扫描 227 个提交无发现（CI `security` 作业同样运行）；`assert_templates.py`（`Environment` 无密钥名、`Secrets` 只有 ARN、执行角色只读 `curryxu-blog/*`） | — |
| …/ 镜像与浏览器响应里没有服务密钥 | `check-web-image.sh` ④（首页、登录、注册与全部静态资源不含测试密钥）与 ⑤（镜像环境不含） | — |
| …/ 上传密钥的脚本不打印密钥 | `run.sh`「上传密钥的脚本不打印密钥」「上传失败时不留下含密钥的临时文件」×2 | — |
| 发布后自动冒烟检查 / 全部检查通过 | `run.sh`「全部检查通过」（7 行「通过」）；`deploy.sh all` 顺序与 `SKIP_SMOKE` 用例 | CI 发布任务里的冒烟步骤 |
| …/ 某项检查失败 | `run.sh`「某项检查失败」；`deploy.sh all` 冒烟失败整体非 0 | — |
| …/ 域名尚未解析时重试 | `run.sh`「域名尚未解析时重试」 | 首次部署时 |
| 访客地址按实际代理层数解析 / 当前层数下跳数为 1 | `assert_templates.py`（`TRUSTED_PROXY_HOPS` 默认 `'1'`）；现有 `client-ip.test.ts` 与 `e2e/rate-limit-headers.spec.ts`（解析逻辑） | — |
| …/ 伪造的转发头不改变限流归属 | 同上（解析逻辑） | owner 手工：连发 11 次登录 |

### 基线自检（design.md Baseline Compliance 逐条）

- 能自动检查的：`make check`（arch.md §2 绿灯）、测试不访问真实 AWS（所有脚本测试走假 `aws`/`docker`/`curl`/`gh`，假 `aws` 对未预期的调用以退出码 99 失败）、基础镜像不用 `latest`（`node:26-slim`）、Actions 固定提交 SHA（`assert_workflow.py`）、IAM 最小权限与无 `GetSecretValue`（`assert_templates.py`）、HSTS 与 HTTPS（见上表）、密钥不进仓库与镜像（gitleaks、`check-web-image.sh`）。
- 偏离已在 G1 由 owner 批准（2026-12-22）：arch.md §1 CDN 行（暂不前置 CloudFront）、密钥与配置行的 SSM 部分、IaC 行（Terraform → CloudFormation）；基线文件已按 D19 清单修订（arch.md v1.2、prod.md §3 加 `site-deployment`、README 部署入口）。
- 不适用项见 design.md：队列、SES、S3、数据库（本 change 不部署后端）、界面（无变化）。

### 已知未验证与延期事项

- 全部真实 AWS 行为（ALB 监听器写入、证书签发、ECS 发布与回滚、预算的标签筛选、CI 角色权限是否足够）都没有验证，需要 owner 按 `deploy/README.md` 首次部署并完成验收清单。
- CloudFormation 的 `AWS::Budgets::Budget` 带 `TagKeyValue` 成本筛选的创建行为没有在真实账号验证；`infra.sh` 在成本分配标签 `Project` 未激活时以 `CreateBudget=false` 部署。
- `check-web-image.sh` 的资源探测在运行它的机器的架构上测量（本机 Docker 虚拟机为 aarch64，与生产一致；GitHub 的 x86 runner 上数值会略有不同）。
- 延期的小项（不阻塞）：`deploy/tests/fakes/curl` 里一处 `ls`（SC2012，文件无 `.sh` 后缀所以不在检查范围）；`secrets.sh` 的 `die` 分支会打印失败的 `get-secret-value` 的错误文本（只含 AWS 错误信息）；`check-web-image.sh` 只提取双引号包裹的 `/_next/static` 路径。

## OpenSpec Verify

### 第 1 次：2026-12-23 11:22，被验证的 commit `2b35fb3`，新上下文：是

执行者是没有参与规划与实现的新会话。全程没有调用 AWS：只读了 AWS 官方文档页面（ECS 指标名、`aws cloudformation deploy` 参数行为）、`/Users/cxu160/curryxuxiaogang/mysecretary/deploy` 下的文件（只用 Read），以及一次只读的 `gh repo view`（仓库可见性）。没有改 `mysecretary`、`/Users/cxu160/curryxu` 与其他 change，没有 push、PR、archive，没有填 Human Acceptance。本次不修复问题，只记录。

#### 本会话亲自重跑的检查

| 命令 | 结果 |
|---|---|
| `git fetch origin`；`git merge-base --is-ancestor origin/main HEAD` | `origin/main` = `965d613`，是 HEAD 的祖先（退出码 0）：本分支包含最新的 origin/main |
| `make check`（第 1 次） | **退出码 2，原因是机器负载，不是代码**：pytest 77 passed；Vitest 49 个文件、407 passed，另有 6 个测试文件的 worker 没能启动（`Timeout waiting for worker to respond`，`RegisterForm`、`LegalDocument`、`LoginForm`、`login/page`、`register/page` 等）；当时机器负载很高（`uptime`：load average 26 / 52 / 44，28 users，Defender 守护进程占约 90% 单核）。没有任何断言失败，但这次不算通过 |
| `make check`（第 2 次，负载降到 12 后整条重跑） | 退出码 0：pytest 77 passed；Vitest 55 个文件、464 passed、0 error；`cfn-lint==1.64.0` 无输出；`assert_templates.py` 21 项、`assert_workflow.py` 11 项、`check-web-image.sh` 6 项（资源探测 `--memory=512m --cpus=0.25`：峰值内存 75 MB，请求 200/200）；`bash -n`、`shellcheck`、`actionlint` 无告警；`deploy/tests/run.sh` 通过 57 / 失败 0（共 95 行「通过」= 21+11+6+57） |
| `make e2e` | 退出码 0；Playwright 142 passed（1.2 分钟）。日志里的 `account_delete_failed` 是删除账号失败路径用例的预期输出 |
| `uvx cfn-lint==1.64.0 deploy/cfn/app.yaml deploy/cfn/base.yaml deploy/cfn/ci.yaml`（单独运行） | 退出码 0，无发现 |
| `bash deploy/tests/run.sh`（单独运行，假 aws / docker / curl / gh，不碰 AWS） | 通过 57 / 失败 0 |
| `openspec validate add-site-deployment --strict` | `Change 'add-site-deployment' is valid` |
| `.sdd/scripts/check.sh` | schema 有效；`validate --all --strict` 4 项通过；归档 6 项通过 |
| `.superpowers/bin/actionlint` | 无输出，退出码 0 |
| `.superpowers/bin/gitleaks git . --config .gitleaks.toml --redact --no-banner` | 228 个提交，`no leaks found` |
| `openspec instructions apply --change add-site-deployment --json` | tasks 12/12，`state: all_done`；plan.md 无未替换占位符 |

#### Summary Scorecard

| Dimension | Status |
|---|---|
| Completeness | 12/12 tasks；9 条 Requirement（全部是 ADDED，没有 REMOVED / RENAMED）、24 个 Scenario 都找到实现与离线测试 |
| Correctness | 9/9 条 Requirement 离线满足；24 个 Scenario 都有离线证据，其中 10 个的最终证明要等上线：Not verified（没有部署，见「上线后才能证明的 Scenario」） |
| Coherence | D1–D22 基本被遵循；有 4 处实现与设计的偏离（W1–W4）；基线修订与 D19 清单一致 |

#### Requirement 逐条核对

| Requirement | 实现位置 | 本会话看到的离线证据 | 结论 |
|---|---|---|---|
| 站点经 HTTPS 在公开域名提供服务 | `next.config.ts` 的 `headers()`（HSTS，`max-age=31536000`，无 `includeSubDomains`/`preload`）；`proxy.ts` 用 `getSiteOrigin()` 生成重定向；`base.yaml` 的 `Certificate`、`ListenerCertificate`、`DnsRecord`；80→301 由共用 ALB 完成，`infra.sh:43-64` 部署前核查 | Vitest `next-config.test.ts`、`proxy.test.ts`；e2e `public-pages.spec.ts`；`check-web-image.sh` ③（带转发头请求容器，`Location` 以 `https://blog.curryxu.com/login?next=%2Faccount` 开头）；`assert_templates.py`；`run.sh` 的 http-redirect、hsts 用例 | 离线满足 |
| 健康检查不依赖外部服务 | `apps/web/src/app/healthz/route.ts`（`{"status":"ok"}` + `no-store`） | Vitest `healthz/route.test.ts`（`fetch` 被替换为抛错，断言未调用）；e2e；`check-web-image.sh` ② | 满足 |
| 接入共用负载均衡不影响「我的秘书」 | `base.yaml` 只有 `ListenerCertificate`、一条仅 `host-header` 的 `ListenerRule`、博客自己的目标组；`infra.sh:25-101` 前置核查，`:151-240` 前后快照对比与秘书目标组健康检查，`common.sh:197-254` 全是 `describe-*` | `assert_templates.py`（无 `LoadBalancer`/`Listener`，无 `DeletionPolicy: Retain`）；`run.sh` 的 6 个停止条件（栈未就绪、默认动作目标组不一致、80 监听器不是 301、优先级被占、已有主机名规则、已有 DNS 记录）与 3 个部署后异常用例（默认动作变了、证书数不对、秘书目标组无健康目标） | 离线满足 |
| 站点任务只接受来自负载均衡的连接 | `base.yaml:86-95`（入站只有 3000，来源只有 ALB 安全组参数）；服务用该安全组 | `assert_templates.py` | 离线满足 |
| 新版本通过健康检查才接收流量，失败保持旧版本 | `app.yaml:106-112`（宽限期 90、最小健康 100、最大 200、断路器 Enable+Rollback）；`release.sh` | `run.sh`：发布成功、镜像构建失败不改线上、起不来 ×3 条路径 | 离线满足 |
| 可回滚到保留的任一版本 | `rollback.sh`（先查 ECR，单次 deploy，无 docker build） | `run.sh`：回滚到上一个版本、目标版本不存在 | 离线满足 |
| 密钥只存在于密钥服务与运行时 | `app.yaml:71-78`（`Secrets` 只有 `AUTH_API_SERVICE_KEY`，值是密钥 ARN 参数）；`secrets.sh` | gitleaks；`check-web-image.sh` ④⑤；`run.sh` 的 secrets 用例（含失败时不留临时文件） | 满足 |
| 发布后自动冒烟检查 | `deploy/smoke.sh`（7 项、DNS 重试） | `run.sh`：全部通过、某项失败、域名尚未解析时重试，另有 hsts、redirect、TLS 错误的支撑用例 | 满足 |
| 访客地址按实际代理层数解析 | `app.yaml:39-44` 与 `:74`（`TRUSTED_PROXY_HOPS` 默认 `'1'`） | `assert_templates.py`；既有 `client-ip.test.ts`、`e2e/rate-limit-headers.spec.ts` | 离线满足（改值的路径见 W2） |

**上线后才能证明的 Scenario（Not verified：没有部署）**：访客用 HTTPS 打开首页（证书有效）、明文请求被重定向（真实 80 监听器）、接入后「我的秘书」仍可访问、移除博客后「我的秘书」不受影响、公网直连站点任务失败、经负载均衡访问正常、发布成功（发布期间 `/healthz` 无非 200）、新版本起不来时自动保持旧版本（真实断路器）、回滚到上一个版本（真实 ECS）、伪造的转发头不改变限流归属。它们由首次部署、冒烟与 Human Acceptance 证明。

#### 重点核对

| 核对项 | 证据 | 结论 |
|---|---|---|
| 共用 ALB：只在 443 监听器上加规则、目标组与证书，不改它的模板与栈 | 博客三个模板里没有 `LoadBalancer`/`Listener` 资源；对秘书的访问只有 `describe-stack-resource`、`describe-stacks`、`elbv2 describe-*`（`common.sh:197-254`、`infra.sh`），没有任何写调用；只读了 `mysecretary/deploy/cfn/base.yaml`：`HttpsListener`（`:257-268`）默认动作转发 `mysecretary-tg`、默认证书只含秘书的 `Certificate`，`HttpListener` 301（`:270-281`），全文件没有 `ListenerRule`/`ListenerCertificate`，输出里也没有导出监听器 ARN（`:373-407`），所以它的 app 栈引用不到监听器 | 满足 |
| 规则优先级不与它现有规则冲突 | 秘书现在没有任何监听器规则，博客用 100 不会冲突；`infra.sh:69-101` 在栈不存在时检查优先级与主机名冲突，冲突就停；已有栈沿用栈里的值（`:80-83`）。缺口：冲突后提示的补救办法并不存在（W3） | 当前满足；补救路径有缺陷 |
| 删除博客栈不影响「我的秘书」 | base 栈的规则、监听器证书、目标组、DNS、证书、安全组都是博客自己的；`mysecretary/deploy/teardown.sh` 只删秘书自己的栈；D22 第 6 点（集群里有博客服务、ALB 安全组被博客安全组引用）与它的模板一致。缺口：README 的「完整回退」漏了 ci 栈，且说 ci 与 base 可以互换顺序，与 `ci.yaml:137,151` 的导出引用矛盾（W4） | 机制满足；文档有误 |
| 任务 0.25 vCPU / 0.5 GB ARM64 | `app.yaml:23-30`（`'256'`、`'512'`）、`:57-59`（ARM64）；资源探测在 512 MB / 0.25 CPU 下峰值 75 MB、200/200 个请求全 200、未 OOM | 满足 |
| 只有 `AUTH_API_SERVICE_KEY` 一个密钥且只在服务端 | `app.yaml:71-78`；变量名不带 `NEXT_PUBLIC_`；`check-web-image.sh` ④（首页、登录、注册与全部静态资源）与 ⑤（镜像环境）不含测试密钥 | 满足 |
| `SITE_ORIGIN`、`AUTH_API_BASE_URL`、`TRUSTED_PROXY_HOPS` 与 ALB 层数一致 | `app.yaml:31-44`：`https://blog.curryxu.com`、`https://mysecretary.curryxu.com/api`（与秘书 README「接口都在 `/api` 下」一致）、`'1'`；站点前只有一层共用 ALB，没有 CloudFront | 创建时满足；以后改值的路径有缺陷（W2） |
| 预算只统计博客、上限 20 | `base.yaml:292-322`：`TagKeyValue = user:Project$curryxu-blog`，默认 20，实际 >80% 与预测 >100% 发邮件，条件 `CreateBudget`；栈标签 `Project`（`common.sh:173`）、密钥 `--tags`（`secrets.sh:59`）、`PropagateTags: SERVICE`（`app.yaml:126`）；`infra.sh:128-144` 标签未激活时提示并以 `CreateBudget=false` 部署 | 满足；真实账号里带标签筛选的预算能否创建没有验证（已在上面「已知未验证」声明） |
| 成本分配标签怎么激活写清楚 | `deploy/README.md:82-88`、`:538-540`：控制台路径「账单与成本管理 → 成本分配标签 → 用户定义的标签 → Project → 激活」、最长 24 小时、未激活时的行为、激活后重跑 `deploy/deploy.sh infra`；口径局限（任务公网 IPv4 与共用 ALB 不在预算里）写在 `:536` 与 D13 | 满足 |
| CI 角色最小权限 | `ci.yaml`：无 `iam:*` 写、无 `GetSecretValue`、无 `elasticloadbalancing` 写（只有 `Describe*`）；CloudFormation 写动作只对 `stack/curryxu-blog-app/*`，对 base 只读；`PassRole` 只给执行角色且限 `ecs-tasks.amazonaws.com`；ECS 写限定 `mysecretary` 集群里的 `curryxu-blog-web`；`assert_templates.py` 有对应断言 | 满足（S1 是注释不准） |
| OIDC 只信本仓库 main 与 production 环境 | `ci.yaml:31-35`：`aud = sts.amazonaws.com`，`sub` = `repo:CurryXuXiaoGang/curryxu:environment:production`（`ci-role.sh:54-76`，按 `gh api` 的格式渲染，有测试）；`deploy.yml`：`release` 作业 `environment: production` + `id-token: write`，`permissions: contents: read`，Actions 全部固定 40 位 SHA，没有 `AWS_ACCESS_KEY_ID`（`assert_workflow.py` 11 项）。IAM 信任里没有分支条件，「只信 main」靠 GitHub 的 `production` Environment 部署分支规则，README 没写怎么建（W5）。仓库是 PUBLIC（`gh repo view`），必需审批人可用，设计里「私有仓库可能不支持必需审批」的担心不成立 | 部分满足（IAM 侧满足；`main` 限制依赖未文档化的 GitHub 配置） |
| 没有秘密进仓库 | gitleaks 228 个提交无发现；`.gitleaks.toml` 只精确放行测试假值 `^s3cr3t_k3y_v4lue_xyz$`；`.gitignore` 含 `deploy/deploy.local.env` 与 `deploy/*.local`（`run.sh` 用例用 `git check-ignore` 验证） | 满足 |
| `deploy/README.md` 首次部署与验收清单完整可照做 | 章节齐全，`run.sh` 的文档用例通过；验收清单含 HTTPS、HSTS、重定向、`nc` 隔离、注册/登录/注销、限流归属、回滚演练、秘书前后对比。但有不可照做之处（W5–W8） | 完整，但不能逐字照做 |
| 基线 arch.md v1.2 与 prod.md 的修订与 D19 一致 | `git diff origin/main HEAD -- docs/baseline`：§1 五行（IaC、CDN、计算、密钥与配置、CI/CD）、§2（`make build`、`make check`、新增 `make deploy-check`、落地状态下的句子）、§3 目录树、§8 发布与回滚、§9、§10、「已确认的默认值」与「遗留事项」、prod.md §3 加 `site-deployment` 行、仓库 README「部署」一节；数据库行未改。额外多改了 §1「域名与证书」行（写上当前域名），D19 清单没列，内容无害 | 一致（一处清单外的小改动，见 Baseline Compliance） |
| 后端与数据库确实没有部署，后补路径写清楚 | 三个模板里没有 RDS、后端镜像仓库、迁移任务、数据库密钥；`deploy.yml` 与 `release.sh` 只发布 web；`make build` 仍在本地构建后端镜像但不部署。design.md D7、D8 写了后补路径（共用秘书 RDS、新建库与用户、网络二选一、PostgreSQL 16 与基线 18 的偏离、两段式发布、连接池、约 12.7 美元/月），tasks.md 的 follow-up 与 Open Questions 有对应条目；D8 里的事实（`mysecretary-db`、`db.t4g.micro`、PostgreSQL 16、`mysecretary/db`、导出 `TaskSecurityGroupId`）都与秘书的 `base.yaml` 一致 | 满足 |

#### Issues

**CRITICAL：0 条。**

**WARNING：8 条。** 处理结论统一为：本次 verify 不改实现，均未处理；W1–W4 是小改动，建议在归档前修；其余由 owner 决定修，或写明不修的理由（G2 的要求）。

- **W1　`CpuUtilization` 应为 `CPUUtilization`，CPU 告警永远收不到数据。** `deploy/cfn/base.yaml:270` 用了 `CpuUtilization`，AWS 文档里 `AWS/ECS` 的指标名是 `CPUUtilization`（大小写敏感）；`TreatMissingData: notBreaching` 让它永远是 OK，不会报错也不会告警。`deploy/tests/assert_templates.py:408-424` 把错误拼写当成了正确值，`design.md` D6/D13/测试表与 `deploy/README.md:319,598` 也沿用了它，所以 D6 的「CPU 持续超过 70% 就升规格」触发条件实际是失效的，README 里「首周确认 CPU 告警无持续触发」也会白白通过。建议：改模板、断言与文档里的拼写；补一条断言指标名取自 AWS 文档。
- **W2　改 `app.yaml` 的参数默认值，对已存在的栈不会生效。** `aws cloudformation deploy` 对没有出现在 `--parameter-overrides` 里的参数，更新已有栈时沿用栈里现有的值（AWS CLI 文档原话：If you're updating a stack and you don't specify a parameter, the command uses the stack's existing value）。`release.sh:52-57` 与 `rollback.sh:42-47` 只传了 `ClusterName`、`SubnetIds`、`WebImageTag`、`AuthServiceKeySecretArn`、`WebDesiredCount`，所以 `deploy/README.md:597-600` 的升级路径「修改 `app.yaml` 的 `WebMemory` 默认值再 `release`」不会改变内存，D21「前面加一层代理就把 `TRUSTED_PROXY_HOPS` 改成 2」同理会悄悄不生效，正是 spec「访客地址按实际代理层数解析」要防的情形。建议：让 `release.sh` 与 `rollback.sh` 显式传 `WebCpu`、`WebMemory`、`SiteOrigin`、`AuthApiBaseUrl`、`TrustedProxyHops`（读环境变量，默认取模板的值），并加测试断言它们出现在 `cloudformation deploy` 的参数里。
- **W3　优先级冲突时提示的补救办法并不存在。** `deploy/infra.sh:91` 说「请在 deploy.local.env 里设置不同的 ListenerRulePriority」，但 `infra.sh:85` 把新栈的优先级写死为 100，`common.sh:27-34` 与 `deploy.example.env` 都没有这个变量。现在秘书没有任何规则，不会触发；将来秘书加了优先级 100 的规则，博客首次部署会停在一个无法按提示解决的错误上。建议：加 `LISTENER_RULE_PRIORITY`（默认 100）并写进示例文件与测试，或把提示改成真实可行的办法。
- **W4　README 的删除/回退步骤与 ci 栈的导出依赖矛盾。** `ci.yaml:137,151` 通过 `Fn::ImportValue` 引用 `curryxu-blog-base-ExecutionRoleArn`，所以 ci 栈存在时 base 栈删不掉（导出被引用）。但 `deploy/README.md:485-499`「完整回退」只删 app、base 两个栈，`:641` 还写「ci 栈独立，可与 base 栈顺序互换」，`:640` 给的原因（任务安全组引用 ALB 安全组）也不对：app 先删是因为它导入 base 的导出。按「完整回退」操作且 ci 栈已部署时，base 删除会失败，而这条路径正是 spec「移除博客后『我的秘书』不受影响」的操作步骤。秒级回退（删规则）不受影响。建议：「完整回退」加上删 ci 栈，并改正顺序说明与原因。
- **W5　README 没写怎么建 GitHub `production` Environment，而「只信 main」靠它。** IAM 信任只匹配 `environment:production`（`ci.yaml:35`），没有分支条件；design.md D14 要求 Environment「必需审批人、仅限 `main`」，`tasks.md:43` 也写了，但 `deploy/README.md:443-445` 的 CI 凭证章节只说「把两个值写入 production Environment」，没有建 Environment、设必需审批人、把部署分支限定为 `main` 的步骤。不照做时，任何有写权限的人从别的分支手动触发 `deploy.yml`（`workflow_dispatch`）都能让流水线扮演这个角色。建议：在 README 的 CI 凭证章节补这三步，并说明现状（仓库是 PUBLIC，必需审批人可用）。我没有核对 GitHub 上 Environment 现在是否存在。
- **W6　README 的「注册 → 登录 → 注销」验收步骤与站点实际不符。** `deploy/README.md:266` 写「收到验证邮件，点击链接后账号激活」，实际是邮件里的验证码要填进注册表单（`RegisterForm.tsx:215`「验证码」）；清单只测「注销账号」，漏了「退出登录」（`LogoutButton.tsx:8`）；没有提醒「注销账号」会同时注销该邮箱在「我的秘书」的账号且不可逆（`delete-account-copy.ts:3`），所以必须用一次性的测试邮箱。建议：按真实流程改写（发送验证码 → 填码注册 → 登录 → 退出登录 → 再登录 → 注销账号），并加上邮箱必须是专用测试邮箱的警告。
- **W7　首次部署步骤里的预期输出和第 1 步不能照着做。** `deploy/README.md:137` 写预期输出含 `[INFO] infra 部署完成`，`:150` 写 `[INFO] 密钥已上传：arn:aws:secretsmanager:…`，而脚本实际输出是 `[HH:MM:SS] 栈 curryxu-blog-base 部署完成。监听器快照正常…`（`infra.sh:242`）和 `密钥 … 已创建/无变化/已更新`（`secrets.sh:62,80,93`），从不打印 ARN；`:152` 要求密钥文件权限为 600，`secrets.sh` 并不检查；`:168` 写「`1/1`」，实际输出是「运行 1 / 期望 1 个任务」（`release.sh:89`）。第 1 步（`:115-119`）只说「请参考『我的秘书』仓库的部署文档」，没有给出要改哪个配置项、哪条命令。照着做的人会不确定每一步是否成功。建议：把预期输出改成脚本的真实输出，第 1 步写出具体的步骤与命令。
- **W8　`release.sh`、`rollback.sh`、`restart.sh` 没有执行权限（git 模式 100644），但文档让人直接运行它们。** `deploy/README.md:334,344` 写 `deploy/release.sh` 与 `deploy/release.sh --tag <标签>`，`release.sh:5`、`rollback.sh:4` 的用法，以及 `rollback.sh:20`、`restart.sh:16` 的报错提示（「请先运行 deploy/release.sh」）也是这个写法；直接运行会得到 `Permission denied`。`deploy.sh` 与 `deploy.yml` 都是用 `bash …` 调用，所以主流程和 CI 不受影响。建议：`git update-index --chmod=+x` 这三个脚本（`lib/common.sh` 是被 source 的，不需要）。

**SUGGESTION：8 条。** 处理结论同上：未处理，由 owner 决定。

- **S1** `ci.yaml:92` 的注释说「IAM 条件限制 family」，但这段权限没有任何 `Condition`（`RegisterTaskDefinition` 等本来就只能写 `*`）；改注释，避免读的人以为有 family 限制。
- **S2** arch.md §2 的 `make deploy-check` 行写它包含 shellcheck 与 actionlint，但 `scripts/deploy-check.sh:50-72` 是「有则运行，没有就跳过」（actionlint 在 CI 里由 `ci.yml` 的 `security` 作业另行下载运行）；在基线里注明「有则运行」。
- **S3** `deploy/README.md:653` 与 D22 第 6 点把「秘书删栈会失败」称为保护机制，说得偏满：CloudFormation 删除不是原子的，集群、安全组删不掉之前，ALB、数据库（留快照）、DNS 等可能已经被删。建议改成「关闭秘书之前，先按顺序删博客的栈」。
- **S4** `ci-role.sh:56` 在默认格式下信任的是按名字的 `sub`（`repo:CurryXuXiaoGang/curryxu:environment:production`），秘书的 CI 角色用的是带数字 ID 的不可变格式（它的 README 写了原因：仓库改名或转让不会让信任漂移）；可考虑同样的做法。
- **S5** `proposal.md` 的 Impact 没有逐项写 arch.md §10 的追加项（数据库迁移、接口契约、任务与队列、依赖与供应链）；这些在 design.md 的 Baseline Compliance 里答了，建议 proposal 里也补一行「无 / 见 D17」。
- **S6** 机器负载高时 Vitest 的 worker 启动会超时（本次第 1 次 `make check` 就是这样失败的）；可考虑调低并发或加大启动超时，避免绿灯命令对机器负载敏感。
- **S7** `release.sh:50` 每次发布都用 `WEB_DESIRED_COUNT` 默认值 1 覆盖期望任务数，而 `WEB_DESIRED_COUNT` 没有写进 `deploy.example.env` 与 README；D6 说「要扩就改 `WebDesiredCount`」，现在没有文档化的办法。
- **S8** arch.md §8 要求「5xx 比例」告警，实现是 5 分钟内 5xx 计数 ≥ 10（`base.yaml:218-238`）。流量很小时计数更稳，且 D13 已选定并经 G1 批准，但 design.md 的 Baseline Compliance 把这一行写成「否」；建议在 D13 里写明这是对基线措辞的有意取舍。

#### Final Assessment

0 个 CRITICAL，8 个 WARNING，8 个 SUGGESTION。**不声明可以归档**：10 个 Scenario 的上线后证据没有验证（没有部署）、Human Acceptance 没有执行、tasks 8.2 要求的基线维护人 owner 评审没有记录；这些不是实现缺陷，而是 G2 还没走完。按 G2，8 个 WARNING 需要逐条处理或写明理由。

## Baseline Compliance

第 1 次 verify（2026-12-23，commit `2b35fb3`）。对照 `docs/baseline/arch.md`（v1.2）的代码规范与适用条款、`docs/baseline/prod.md` 的适用条款、`docs/baseline/design.md`。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §1 IaC、CDN、计算、密钥与配置、CI/CD 行 | `git diff origin/main HEAD -- docs/baseline` 与 D19 清单逐条对照一致；三处偏离（CloudFormation 代替 Terraform、暂不前置 CloudFront、非敏感配置不用 SSM）都已写进 arch.md 并注明已批准（owner 2026-12-22，G1）；数据库行未改，PostgreSQL 16 与基线 18 的偏离留给后端上线的 change（D8） | 符合；无未批准的偏离 |
| arch.md §1 Region ap-southeast-1 | `common.sh:71-72` 前置检查强制区域必须是 `ap-southeast-1`（读代码确认；没有对应的自动化用例，但所有脚本都经过 `preflight`，`load_config` 默认值也是该区域） | 符合 |
| arch.md §2 绿灯 `make check`（含 `deploy-check`）与 `make e2e` | 本会话：`make check` 第 1 次因机器负载失败（Vitest 6 个文件 worker 启动超时，不是断言失败），第 2 次退出码 0；`make e2e` 142 passed | 符合（S6：绿灯对机器负载敏感） |
| arch.md §3 分层、目录、数据库约定 | 业务代码只新增 `healthz/route.ts`、`next.config.ts` 配置、`proxy.ts` 一行；顶层目录 `deploy/` 已登记在目录树；没有迁移 | 符合 |
| arch.md §4 TypeScript strict 无 `any`、Docker 基础镜像不用 `latest`、依赖锁版本、新增依赖说明 | `make check` 里 `tsc`、`eslint`、`prettier` 通过；Dockerfile 基础镜像 `public.ecr.aws/docker/library/node:26-slim`；Actions 全部固定 40 位 SHA（`assert_workflow.py`）；`cfn-lint==1.64.0`、`pyyaml==6.0.5`、actionlint 1.7.12 版本写死；用途与许可证在 D17 | 符合 |
| arch.md §5 测试分层、可追溯、不访问真实 AWS | 测试名含 Requirement 或 Scenario 名称（见 `make check` 输出）；假 `aws` 对未预期的调用以退出码 99 失败；本会话全程没有调用 AWS | 符合 |
| arch.md §6 容量、可用性、月度成本 | 资源探测在 512 MB / 0.25 CPU 下峰值 75 MB、200/200 个请求全 200；D20 估算约 14 美元/月；预算上限 20（只统计博客） | 符合（带标签筛选的预算在真实账号能否创建没有验证） |
| arch.md §7 全程 HTTPS、HSTS | `next.config.ts` 的 `headers()`；ALB 80→301 由 `infra.sh` 部署前核查 | 符合（离线） |
| arch.md §7 密钥不进仓库与镜像、IAM 最小权限、OIDC 不放长期密钥 | gitleaks 228 个提交无发现；`check-web-image.sh` ④⑤；执行角色只读 `curryxu-blog/*`、没有任务角色；CI 角色无 IAM 写、无 `GetSecretValue`、无 ELB 写、只能改 app 栈；`deploy.yml` 没有 `AWS_ACCESS_KEY_ID` | 符合；「只信 main」依赖未文档化的 GitHub Environment 配置（W5）；S1、S4 为建议 |
| arch.md §8 发布与回滚 | `deploy.yml`：`make check` 先于发布、`production` Environment、`concurrency` 不取消进行中的发布；`release.sh` 一段式、`rollback.sh` 不重新构建；断路器自动回滚 | 符合（离线）；README 缺 Environment 的建法（W5） |
| arch.md §8 日志、告警、健康检查 | 日志组保留 14 天；`/healthz` 不依赖外部服务；4 条告警，但 CPU 告警的指标名拼错，永远收不到数据（W1）；5xx 用计数而非基线写的比例（S8） | **部分符合** |
| arch.md §9 工具链排除项 | `deploy/` 下没有会被 tsconfig、测试 runner、lint 扫描的源码；`make lint`、`typecheck`、`test` 均通过 | 符合 |
| arch.md §10 影响清单追加项 | design.md 的 Baseline Compliance 逐项回答（迁移无、契约无、基础设施与权限 D3/D15/D22、成本 D20、队列无、依赖 D17）；`proposal.md` 的 Impact 没有逐项写 | 部分符合（S5） |
| 基线修订范围：只改 D19 清单里的条款 | arch.md 多改了 §1「域名与证书」行（加了「当前站点域名 `blog.curryxu.com`」），D19 清单没列，但与「已确认的默认值」里回填的域名一致；其余都在清单内 | 符合；一处清单外的小改动，请维护人评审时确认 |
| arch.md §2 `make deploy-check` 行的描述 | 写的是包含 shellcheck、actionlint，实际是「有则运行」（`deploy-check.sh:50-72`） | 小偏差（S2） |
| prod.md §3 能力地图 | `site-deployment` 行已加（运维域，说明与 spec 一致） | 符合 |
| prod.md §4 BR-9 日志无敏感信息 | 上传密钥脚本的标准输出与标准错误不含密钥（`run.sh` 用例）；失败时不留含密钥的临时文件（2 条用例）；`check-web-image.sh` 证明镜像与响应不含密钥 | 符合 |
| prod.md §4 BR-10 外部集成失败不拖垮其他功能 | `/healthz` 不调用「我的秘书」（Vitest 断言 `fetch` 未被调用）；冒烟不含协议页与秘书的 `/health`；对共用 ALB 只加不改，前后对比，秒级回退（删规则） | 符合 |
| prod.md §8 AC-3 外部服务失败 | 发布失败、镜像构建失败、目标版本不存在、域名未解析，各有 Scenario 写明作者所见，且有测试 | 符合 |
| docs/baseline/design.md（界面） | 本 change 没有界面变化；`make e2e` 里含可访问性检查并通过 | 不适用 |
| 未批准的偏离 | 除上面标出的 W1（告警指标名）、S2、S5、S8 外，没有发现未登记的偏离；设计里已登记的三处偏离都有 G1 批准 | 无未批准的偏离；基线维护人（owner）对 arch.md v1.2 与 prod.md 修订的评审（tasks 8.2）尚未记录 |

## Fix Round 1（第 1 次 verify 之后）

owner 2026-12-23 在 Orca item「博客上线前准备」上答复：「8 条警告全修，建议除 S6 外顺手修，再快速 verify」。本轮在 `feature/add-site-deployment` 上修复，**没有对 AWS 做任何调用**，没有 push、PR、archive；修复后的 verify 由另一个新会话补跑（它的结论写进上面「OpenSpec Verify」的下一个「第 N 次」）。能写测试的先写会失败的测试再改（红、绿都跑过），代码修复与文档修订分开提交。

| 条目 | 处理 | 提交 |
|---|---|---|
| W1 CPU 告警指标名 | 改为 `CPUUtilization`；模板断言补「`AWS/ECS` 告警指标名必须在 AWS 文档的允许名单里」；README、design、plan、tasks 的拼写同步 | `90b658d`；文档 `45f4dbf`、`8f5b863` |
| W2 改默认值不生效 | `release.sh` 读 `app.yaml` 里的 Default 并显式传 `WebCpu`、`WebMemory`、`SiteOrigin`、`AuthApiBaseUrl`、`TrustedProxyHops`、`WebDesiredCount`（读不到就停止）；`rollback.sh` 从现有栈读出这些值再显式传入（只换镜像）；测试复制 `deploy/` 并改副本的默认值，证明「改默认值再发布」生效 | `a73273d`；文档 `45f4dbf`、`8f5b863` |
| W3 优先级提示 | 选「删掉那句提示」：不加配置项，改为提示 `describe-rules` 查占用者、由 owner 决定新值（理由：设计里它只是确认无冲突后传入的参数，秘书现在没有任何监听器规则，冲突是异常，不值得为从没触发的情形加一个开关）；测试断言提示里没有 `deploy.local.env` 且含 `describe-rules`。Agent 自定，已写进 design.md | `c1ac242`；文档 `8f5b863` |
| W4 完整回退漏 ci 栈 | 完整回退与删除顺序补上 ci 栈（app → ci → base），原因改为「app、ci 都导入 base 的导出」；新增测试核对顺序与措辞 | `45f4dbf` |
| W5 production Environment | README「CI 凭证」补建法（必需审批人、部署分支只限 `main`、写 secrets、只读核对命令）与私有仓库的退路；新增测试核对关键词 | `45f4dbf`；design `8f5b863` |
| W6 验收清单账号流程 | 按站点真实控件改写（获取验证码 → 填码注册并登录 → 退出登录 → 再登录 → 注销账号 → 确认已注销），醒目警告必须用专门的测试邮箱（注销会同时注销「我的秘书」账号） | `45f4dbf` |
| W7 首次部署 | 预期输出改为脚本真实输出（新增测试把 README 引用的输出短语与脚本源码交叉核对）；第 1 步写成「我的秘书」仓库里的具体步骤（拉取完整的 `secrets.local.yaml`、加 `auth.trusted_client_ip_keys`、上传并重启、看日志确认），步骤出自它的 README | `45f4dbf` |
| W8 可执行位 | `release.sh`、`rollback.sh`、`restart.sh` 改 `100755`；新增测试检查 `deploy/*.sh`、`deploy/tests/run.sh` 与 `fakes/*` 的 git 模式与磁盘模式 | `09d7dae` |
| S1 | `ci.yaml` 注释改成「没有 Condition，IAM 不限制 family」 | `8005ff3` |
| S2 | arch.md §2 `deploy-check` 行注明 shellcheck、actionlint「有则运行」 | `9dabdfc` |
| S3 | README 与 D22 去掉「保护机制」，改成「关闭秘书之前先按顺序删博客的栈」，并说明 CloudFormation 删除不是原子的 | `45f4dbf`、`8f5b863` |
| S4 | `ci-role.sh` 只渲染带数字 ID 的不可变格式 `sub`（不再按 `use_default` 二选一），取不到 ID 时停止；README 与 design D15 同步；README 排错加「首次 CI 发布被 STS 拒绝」 | `8005ff3`；文档 `45f4dbf`、`8f5b863` |
| S5 | proposal.md 的 Impact 逐项回答 arch.md §10 的追加项 | `8f5b863` |
| S6 | **按 owner 的决定不改** | — |
| S7 | `WEB_DESIRED_COUNT` 写进 README 与 `deploy.example.env`，默认值改取模板的 `WebDesiredCount`（W2 的同一处修改） | `a73273d`、`45f4dbf` |
| S8 | D13 写明 5xx 用 5 分钟计数是对基线措辞的有意取舍（Agent 自定，待 owner 确认），Baseline Compliance 那一行不再写「否」 | `8f5b863` |

另外：S4 的修复同时纠正了一个比建议更实质的问题：GitHub 对 2026-07-15 之后创建的仓库默认签发不可变格式的 `sub`（本仓库首个提交是 2026-12-11），原先在 `use_default` 为 true 时渲染按名字的 `sub`，会与真实令牌对不上。这是对 GitHub 文档的推断，没有对 GitHub 与 AWS 实测；首次 CI 发布若被 STS 拒绝，README 排错有对应条目。

### 修复后的证据（HEAD `9dabdfc` 之后，本会话亲自运行）

- `make check` 退出码 0：pytest 77 通过，Vitest 464 通过，cfn-lint 无发现，模板断言 21 项通过，工作流断言 11 项通过，镜像检查 6 项通过（资源探测峰值 80 MB，200/200），`deploy/tests/run.sh` 61 通过 / 0 失败（第 1 次 verify 时是 57），shellcheck、`bash -n`、actionlint 无输出。
- `make e2e` 退出码 0：142 passed。
- `openspec validate add-site-deployment --strict`、`.sdd/scripts/check.sh` 通过；`actionlint`（`.superpowers/bin/actionlint`）无输出；单独运行 `cfn-lint deploy/cfn/base.yaml deploy/cfn/app.yaml deploy/cfn/ci.yaml` 无输出；`.superpowers/bin/gitleaks git` 扫描 237 个提交，无泄露。
- 没有验证的部分与第 1 次相同：所有真实 AWS 与 GitHub 行为都没有验证（监听器写入、证书签发、带标签筛选的预算、CI 角色权限、真实的断路器与回滚、`production` Environment 的现状、本仓库 OIDC `sub` 的真实格式）。

## Human Acceptance

<!-- 上线后由 owner 按 deploy/README.md 的「上线后手工验收清单」执行并记录：验收人、时间、步骤、结论。尚未执行（本次没有部署）。 -->
