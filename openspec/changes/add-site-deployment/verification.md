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

<!-- 每次运行 /openspec-verify-change 追加一个小节：时间、commit、是否新上下文、CRITICAL / WARNING / SUGGESTION 逐条与处理结论。尚未运行。 -->

## Baseline Compliance

<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 |。尚未运行。 -->

## Human Acceptance

<!-- 上线后由 owner 按 deploy/README.md 的「上线后手工验收清单」执行并记录：验收人、时间、步骤、结论。尚未执行（本次没有部署）。 -->
