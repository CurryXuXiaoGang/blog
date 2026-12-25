# Verification: fix-web-task-hostname

## Implementation Evidence

### 1. 模板断言（Task 1，commit 01f950e）

- RED：`uv run --with pyyaml==6.0.5 python deploy/tests/assert_templates.py`，只有新增用例失败，其余 21 个通过，退出码 1：
  `失败 站点监听所有网络接口 / 任务运行配置显式要求监听所有接口：容器环境变量里未找到 HOSTNAME`
- GREEN（改 `deploy/cfn/app.yaml` 之后）：同一命令 22 个用例全部「通过」，其中 `通过 站点监听所有网络接口 / 任务运行配置显式要求监听所有接口`。
- `uvx cfn-lint==1.64.0 deploy/cfn/app.yaml deploy/cfn/base.yaml deploy/cfn/ci.yaml`：无输出，退出码 0。

### 2. 本机 Docker 复现（Task 2，镜像 `curryxu-web:local` = `c158c6a913b3`）

用 `--hostname cwi-host -e HOSTNAME=cwi-host` 模拟 ECS 把 `HOSTNAME` 设成容器主机名；仅本机 Docker，没有任何 AWS 调用。

| 步骤 | 命令（运行时变量 `AUTH_API_SERVICE_KEY` 用测试值，`SITE_ORIGIN=https://blog.curryxu.com`，`AUTH_API_BASE_URL=http://127.0.0.1:9`） | 结果 |
|---|---|---|
| 反例：启动 | `docker run -d --name hn-repro-a --hostname cwi-host -e HOSTNAME=cwi-host ... curryxu-web:local` | 容器运行 |
| 反例：日志 | `docker logs hn-repro-a` | `- Local: http://cwi-host:3000`、`- Network: http://cwi-host:3000`（与线上日志一样，不是 0.0.0.0） |
| 反例：容器自检 | `docker exec hn-repro-a node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"` | **退出码 1**（连不上） |
| 修复后：启动 | `docker run -d --name hn-repro-b --hostname cwi-host -p 3400:3000 -e HOSTNAME=0.0.0.0 ... curryxu-web:local` | 容器运行 |
| 修复后：日志 | `docker logs hn-repro-b` | `- Local: http://localhost:3000`、`- Network: http://0.0.0.0:3000` |
| 修复后：容器自检 | 同上的 `docker exec hn-repro-b node -e ...` | **退出码 0** |
| 修复后：容器外 | `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3400/healthz` | `200`；`curl -s http://127.0.0.1:3400/healthz` 正文 `{"status":"ok"}` |

清理：`docker rm -f hn-repro-a hn-repro-b`。

**这次复现能证明与不能证明的**：它证明站点的监听地址跟随 `HOSTNAME`，主机名被覆盖时容器自检必然失败，取值 `0.0.0.0` 时自检与容器外访问都通过。它**不能**证明 ECS 里「任务定义声明的环境变量」优先于「ECS 运行时注入的 `HOSTNAME`」，那只能上线后看容器日志的监听地址确认（design.md Risks）。

### 3. 镜像检查第 ⑦ 项（Task 3，commit c47e13b）

- RED（变异检查）：临时把 ⑦ 的 `-e "HOSTNAME=0.0.0.0"` 改成 `-e "HOSTNAME=cwi-host-$$"`，`bash scripts/check-web-image.sh`，退出码 1：
  `通过 ①镜像构建` 至 `通过 ⑥资源探测`，`失败 ⑦监听所有接口：容器内自检在 30s 内未通过`。随后还原。
- GREEN（还原后）：同一命令，退出码 0：`通过 ①镜像构建`、`②/healthz`、`③重定向地址`、`④响应不含密钥`、`⑤镜像环境不含密钥`、`资源探测：峰值内存 72 MB，请求 200/200`、`通过 ⑥资源探测`、`通过 ⑦监听所有接口`。
- `shellcheck --shell=bash --severity=warning scripts/check-web-image.sh`：无输出。运行后 `docker ps -a --filter name=cwi- --filter name=hn-repro` 无残留容器。

### 4. 全量检查（Task 4，代码提交 c47e13b；之后只增加了本文件与 tasks.md 的勾选）

| 命令 | 结果 |
|---|---|
| `make check` | 退出码 0。ruff `All checks passed!`；pytest `77 passed in 27.66s`；Vitest `Test Files 55 passed (55)`、`Tests 464 passed (464)`；`deploy-check`：cfn-lint 无输出，`assert_templates.py` 含 `通过 站点监听所有网络接口 / 任务运行配置显式要求监听所有接口`，`assert_workflow.py` 通过，`check-web-image.sh` 含 `通过 ⑦监听所有接口`，shellcheck 无输出，`deploy/tests/run.sh` `通过 61 / 失败 0`，末行 `deploy-check 通过` |
| `make e2e` | 退出码 0，Playwright `142 passed (49.3s)`。输出里的 `account_delete_failed` 日志行来自 resilience 用例有意注入的失败 |
| `uvx cfn-lint==1.64.0 deploy/cfn/app.yaml deploy/cfn/base.yaml deploy/cfn/ci.yaml` | 无输出，退出码 0 |
| `bash deploy/tests/run.sh` | `--- 测试结果：通过 61 / 失败 0 ---` |
| `docker run --rm -v "$PWD":/repo -w /repo rhysd/actionlint:1.7.12` | 无输出，退出码 0（本机没有 actionlint，`make check` 里的这一步按设计被跳过，所以用与 CI 同版本的官方镜像单独运行） |
| `docker run --rm -v "$PWD":"$PWD" -v <主仓库>/.git:<主仓库>/.git -w "$PWD" zricethezav/gitleaks:v8.30.1 git . --config .gitleaks.toml --redact --no-banner` | `247 commits scanned.`、`no leaks found`（本机没有 gitleaks；工作区是 worktree，所以把主仓库的 `.git` 一并挂进容器）。这次扫描在本文件提交之前；提交之后重跑的结果见下一行 |
| 同一条 gitleaks 命令，在含本文件的提交 9190d1a 之后重跑 | `248 commits scanned.`、`no leaks found` |

没有失败项，没有「不是本次造成」的失败。

### 5. Scenario → 测试覆盖

| Scenario | 自动化测试 | 层 |
|---|---|---|
| 任务运行配置显式要求监听所有接口 | `deploy/tests/assert_templates.py` 的 `站点监听所有网络接口 / 任务运行配置显式要求监听所有接口` | 产物检查（模板断言） |
| 容器自带的健康检查通过 | `scripts/check-web-image.sh` 第 ⑦ 项（容器内跑与 app.yaml 相同的自检命令，退出码 0） | 产物检查（镜像检查） |
| 经容器的内网地址也能连上 | `scripts/check-web-image.sh` 第 ⑦ 项（容器外经映射端口 `/healthz` 返回 200） | 产物检查（镜像检查） |

### 6. 基线自检

- 只改 `deploy/cfn/app.yaml` 一处环境变量、`deploy/tests/assert_templates.py` 一个用例、`scripts/check-web-image.sh` 一项检查；没有改 Dockerfile、README、IAM、安全组、mysecretary 与其他 change。
- 没有任何 AWS 调用：测试与复现只用模板断言、fake aws 与本机 Docker。
- 新环境变量名 `HOSTNAME` 不含 `KEY`、`PASSWORD`、`SECRET`，`通过 密钥只存在于密钥服务与运行时 / 任务定义里没有密钥明文` 继续通过；任务安全组入站仍只放行 ALB 到 3000（`通过 站点任务只接受来自负载均衡的连接 / 公网直连站点任务失败`）。

### 7. 已知限制（需要 owner 知道）

本机无法证明 ECS 里「任务定义声明的 `HOSTNAME`」优先于「ECS 运行时注入的 `HOSTNAME`」。重新发布后必须看容器日志里的 `Network:` 一行是 `http://0.0.0.0:3000`，并确认服务稳定、断路器没有触发；如果仍是内网地址，改用 design.md D1 的备选 (a)（Dockerfile 的 `CMD` 里设 `HOSTNAME`），另开 `fix-` change。

## OpenSpec Verify

### 第 1 次（2026-12-23，被验证的 commit 9ab5e23，新上下文：是）

验证者没有参与规划与实现；没有任何 AWS 调用（只用本机命令与本机 Docker）。分支已含最新 `origin/main`（`git fetch origin` 后 `git merge-base --is-ancestor origin/main HEAD` 成立，两者都在 `4d319e6`）。`x-baseline-rev 9dabdfc` 之后 `docs/baseline`、`docs/sdd/sdd-standard.md` 没有变化。分支相对 `origin/main` 只改了 `deploy/cfn/app.yaml`、`deploy/tests/assert_templates.py`、`scripts/check-web-image.sh` 与本 change 目录，没有碰 `apps/`、`openspec/specs/`、mysecretary 和其他 change。

#### 总览

| 维度 | 状态 |
|---|---|
| Completeness | tasks 5/5 已勾选；1 条 ADDED 需求、3 个 Scenario 全部有实现与自动化测试对应 |
| Correctness | 1/1 条需求有实现（`deploy/cfn/app.yaml:78`）；3/3 个 Scenario 有测试；自己动手做的变异检查都被抓住 |
| Coherence | 遵循 design.md D1 至 D6；代码风格与相邻用例、相邻检查项一致 |

#### 亲自重跑的证据

| 命令 | 结果 |
|---|---|
| `make check` | 退出码 0：ruff 通过；mypy 无问题；pytest `77 passed in 20.15s`；Vitest `Test Files 55 passed`、`Tests 464 passed`；`next build` 成功；`deploy-check`：`assert_templates.py` 22 个用例全部「通过」（含 `站点监听所有网络接口 / 任务运行配置显式要求监听所有接口`）、`assert_workflow.py` 通过、`check-web-image.sh` ①至⑦ 全部「通过」（含 `通过 ⑦监听所有接口`，峰值内存 73 MB）、`deploy/tests/run.sh` `通过 61 / 失败 0`、末行 `deploy-check 通过`（本机没有 actionlint，该步按设计跳过，下面单独跑） |
| `make e2e` | 退出码 0，Playwright `142 passed (52.9s)`；`account_delete_failed` 日志行来自 resilience 用例有意注入的失败 |
| `uvx cfn-lint==1.64.0 deploy/cfn/app.yaml deploy/cfn/base.yaml deploy/cfn/ci.yaml` | 无发现（只有 uv 的 `UV_NATIVE_TLS` 弃用提示） |
| `bash deploy/tests/run.sh` | `--- 测试结果：通过 61 / 失败 0 ---` |
| `uv run --with pyyaml==6.0.5 python deploy/tests/assert_templates.py` | 22 个用例全部「通过」 |
| `shellcheck --shell=bash --severity=warning scripts/check-web-image.sh` | 无输出 |
| `docker run --rm -v "$PWD":/repo -w /repo rhysd/actionlint:1.7.12` | 无输出（与 CI 同版本，本机没有 actionlint） |
| `docker run --rm -v "$PWD":"$PWD" -v <主仓库>/.git:<主仓库>/.git -w "$PWD" zricethezav/gitleaks:v8.30.1 git . --config .gitleaks.toml --redact --no-banner`（与 CI 同一调用，本机没有 gitleaks） | `249 commits scanned.`、`no leaks found`（扫描到 9ab5e23，不含本节的提交；提交之后的重跑见下一行） |
| 同一条 gitleaks 命令，在含本节的提交 86d904a 之后重跑 | `250 commits scanned.`、`no leaks found` |
| `.sdd/bin/openspec validate fix-web-task-hostname --strict` | `Change 'fix-web-task-hostname' is valid` |
| `.sdd/scripts/check.sh` | `Totals: 5 passed, 0 failed`（`--all --strict`）、`Totals: 7 passed, 0 failed`（`--archived`）、`✓ 规格校验全部通过` |
| `git diff --check origin/main HEAD`；改动文件里的 CR 个数 | 无输出；四个改动文件都是 0（UTF-8 + LF） |

#### 亲自用 Docker 复现（镜像 `curryxu-web:local` = `a822ad7b2891`，容器名 `hn-verify-a`、`hn-verify-b`，之后已 `docker rm -f`，无残留）

| 步骤 | 命令 | 结果 |
|---|---|---|
| 反例：模拟 ECS 覆盖 | `docker run -d --name hn-verify-a --hostname cwi-host -e HOSTNAME=cwi-host -e AUTH_API_SERVICE_KEY=verify-test-key -e SITE_ORIGIN=https://blog.curryxu.com -e AUTH_API_BASE_URL=http://127.0.0.1:9 curryxu-web:local` | `docker logs`：`Local: http://cwi-host:3000`、`Network: http://cwi-host:3000` |
| 反例：容器自检 | `docker exec hn-verify-a node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"` | **退出码 1**（连不上 127.0.0.1） |
| 修复后 | `docker run -d --name hn-verify-b --hostname cwi-host -p 3410:3000 -e HOSTNAME=0.0.0.0 ...`（其余参数同上） | `docker logs`：`Local: http://localhost:3000`、`Network: http://0.0.0.0:3000` |
| 修复后：容器自检 | 同一条 `docker exec hn-verify-b node -e ...` | **退出码 0** |
| 修复后：容器外 | `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3410/healthz`；`curl -s http://127.0.0.1:3410/healthz` | `200`；正文 `{"status":"ok"}` |

#### 变异检查（临时改动，用 Edit 改后又改回，`git status` 干净）

| 改动 | 命令 | 结果 |
|---|---|---|
| `app.yaml` 里 `HOSTNAME` 的值改成 `'127.0.0.1'` | `assert_templates.py` | 退出码 1，`失败 站点监听所有网络接口 / 任务运行配置显式要求监听所有接口：HOSTNAME 的值应为字符串 '0.0.0.0'，实际：'127.0.0.1'`，其余 21 个「通过」 |
| 值改成 `!Ref SiteOrigin` | 同上 | 退出码 1，`...实际：{'Ref': 'SiteOrigin'}` |
| 整行删掉 | 同上 | 退出码 1，`...容器环境变量里未找到 HOSTNAME` |
| `check-web-image.sh` 第 ⑦ 项的 `-e "HOSTNAME=0.0.0.0"` 改成 `-e "HOSTNAME=cwi-host-$$"` | `bash scripts/check-web-image.sh` | 退出码 1，①至⑥ 通过，`失败 ⑦监听所有接口：容器内自检在 30s 内未通过` |

#### 重点核对

- **`HOSTNAME` 写在 web 容器的 `Environment` 里，没有被同名变量冲掉**：`deploy/cfn/app.yaml:71-78`，`HOSTNAME` 与 `SITE_ORIGIN`、`AUTH_API_BASE_URL`、`TRUSTED_PROXY_HOPS`、`NODE_ENV` 同在 `ContainerDefinitions[0].Environment`；模板里只有一个容器（`web`），`Secrets` 里只有 `AUTH_API_SERVICE_KEY`，没有第二处 `HOSTNAME`；值是字面量字符串 `'0.0.0.0'`，不是 `!Ref`。仓库里除 Dockerfile 的 `ENV HOSTNAME=0.0.0.0` 外没有别的设置 `HOSTNAME` 的地方。
- **健康检查命令与端口一致**：`app.yaml` 的 `PortMappings.ContainerPort` 是 3000，`HealthCheck` 访问 `http://127.0.0.1:3000/healthz`，Dockerfile 的 `PORT=3000`、`EXPOSE 3000`；`test_app_arm64_specs_healthcheck` 钉住了该 URL；第 ⑦ 项里的 `SELF_CHECK` 与模板里的命令逐字相同（上面 Docker 复现用的就是这条命令）。
- **第 ⑦ 项确实抓得住回归**：见变异检查最后一行。它抓的是「镜像在 ECS 式主机名下不再监听所有接口」这一类回归；「`app.yaml` 里删掉或写错 `HOSTNAME`」由模板断言抓（前三行变异）。两层分工，缺一不可：第 ⑦ 项自己写死 `-e HOSTNAME=0.0.0.0`，不读 `app.yaml`，所以单靠它抓不到模板被改。
- **tasks.md 3.1 的 gitleaks 写法**：`gitleaks git .` 与 `.github/workflows/ci.yml:92` 一致。

#### Design Adherence：D1 至 D6

| 决定 | 实现是否遵循 | 评价（供 owner 复核 D2 至 D5） |
|---|---|---|
| D1 | 是，`app.yaml:78` | owner 已确认。 |
| D2 值写成字面量，不做参数 | 是 | 合理。不是部署时要调的旋钮；做成参数要同步改 `release.sh`、`rollback.sh` 的传参和 `run.sh` 的响应序列，扩大改动面。 |
| D3 保留 Dockerfile 的 `ENV HOSTNAME` 与健康检查命令 | 是，Dockerfile 与健康检查没动 | 合理。本机运行、`make e2e`（`next start`）与第 ② 至 ⑥ 项仍依赖镜像默认值；健康检查访问 127.0.0.1 本身是对的。也为 D1 备选 (a) 保留了后路。 |
| D4 模板断言 + 第 ⑦ 项，反例只作手工证据 | 是 | 合理。分层清楚、Docker 是 `make check` 既有前置条件；反例不进自动检查，避免钉住 Next.js 内部行为。见 S1、S2。 |
| D5 不加 README 条目与告警 | 是，README 没动 | 合理。核实：`deploy/tests/run.sh` 用例 49、50、52 确实逐条检查 README；`deploy/cfn/base.yaml:200` 确有 `UnHealthyHostCount` 告警。代价是排错知识只留在本 change 里；建议下次改 README 时补一条「日志里监听地址不是 0.0.0.0」的排错条目（后续事项，不计入本次问题）。 |
| D6 单个 worker、不开子 Agent | 是 | 来自协调者指令，plan.md 头部已注明例外。 |

#### 发现

**CRITICAL（0 条）**：无。

**WARNING（1 条）**

- **W1 本机无法证明 ECS 里任务定义声明的 `HOSTNAME` 盖过 ECS 运行时注入的值**（Scenario「任务运行配置显式要求监听所有接口」只能证明模板写对了，「站点启动后健康检查通过」在 ECS 上能否成立，要重新发布后才知道）。建议：重新发布后看容器日志的 `Network:` 一行是 `http://0.0.0.0:3000`、服务稳定、断路器没触发，再跑 `deploy/smoke.sh`；不成立就走 design.md D1 的备选 (a) 另开 `fix-` change。**处理结论**：已知风险，已写在 design.md Risks、本文件「已知限制」与 Human Acceptance 栏，接受，由 owner 在 Human Acceptance 里闭环。

**SUGGESTION（3 条）**

- **S1** 第 ⑦ 项的输出名 `⑦监听所有接口` 不含 Requirement 名「站点监听所有网络接口」或 Scenario 名，严格读 sdd-standard §4 / arch.md §5「测试名包含 Requirement 或 Scenario 的名称」不满足；① 至 ⑥ 沿用同一写法（靠文件头的 `Proves:` 注释与本文件的覆盖表追溯），所以按既有惯例算可接受。建议：把 `scripts/check-web-image.sh` 的标签改成 `⑦站点监听所有网络接口`。处理结论：不阻塞，留给 owner 决定是否跟进。
- **S2** 第 ⑦ 项里的 `-e "HOSTNAME=0.0.0.0"` 与 `SELF_CHECK` 是 `app.yaml` 的手工拷贝，模板断言只钉了健康检查里的 URL 子串。若有人只改健康检查命令的其余部分（比如判成功的条件），第 ⑦ 项不会跟着变。建议：让 `assert_templates.py` 钉住整条健康检查命令，或让第 ⑦ 项从 `app.yaml` 读取。处理结论：不阻塞。
- **S3** `test_app_listens_on_all_interfaces`（`deploy/tests/assert_templates.py:620`）只看第一个名为 `HOSTNAME` 的项，若以后重复出现第二个 `HOSTNAME` 项，断言不会发现。建议加一句「`HOSTNAME` 恰好出现一次」。处理结论：不阻塞。

#### 结论

没有 CRITICAL；1 条 WARNING（W1，已写明理由并接受）；3 条 SUGGESTION。所有适用检查都已运行，没有被跳过的检查。可以进入 G2 评审；G2 还差人工验收与 owner 的人工评审，见 Human Acceptance 栏与本次汇报。

#### owner 评审（2026-12-23，Orca item「博客上线前准备」）

owner 看过上面的 verify 结论后回复：「这 4 点和三处改动都接受，归档、开 PR 吗? → 接受，开 PR」。据此记录：

- **关键代码人工 review 通过**：`deploy/cfn/app.yaml`、`deploy/tests/assert_templates.py`、`scripts/check-web-image.sh` 三处改动，owner 接受。
- **D2 至 D5 已确认**：design.md 里这四条的来源已改为「Agent 自定，owner 2026-12-23 接受」。
- **W1 的处理结论 owner 接受**：本机无法证明 ECS 里任务定义声明的 `HOSTNAME` 盖过 ECS 运行时注入的值，是已知风险；接受的理由是它只能在重新发布后验证，失败的后果仅是断路器回滚、线上状态与现在相同（`blog.curryxu.com` 本来就不可用），不成立时按 design.md D1 的备选 (a) 另开 `fix-` change。闭环放在下面的 Human Acceptance，重新发布后补记。
- S1、S2、S3 三条建议不阻塞，不在本 change 内处理。
- 合并由 owner 自己 review 后完成，不在 worker 的授权内。

## Baseline Compliance

第 1 次 verify（2026-12-23，commit 9ab5e23）对照 `docs/baseline/README.md` 列出的基线逐条核对。没有未批准的偏离。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §1 基础设施即代码（CloudFormation，脚本放 `deploy/`） | 只改 `deploy/cfn/app.yaml` 一行环境变量与它的注释；`uvx cfn-lint==1.64.0` 三个模板无发现 | 符合 |
| arch.md §1 计算（ECS on Fargate，web 与「我的秘书」共用 ALB） | 任务定义、服务、目标组、安全组均未改 | 符合 |
| arch.md §2 绿灯 = `make check`，另跑 `make e2e` | 在 9ab5e23 上亲自重跑：`make check` 退出码 0，`make e2e` 退出码 0（142 passed） | 符合 |
| arch.md §2 测试不得访问真实 AWS | 只用模板断言、fake aws（`run.sh`）与本机 Docker；没有 AWS 调用 | 符合 |
| arch.md §4 密钥不进仓库与镜像 | 新增的 `HOSTNAME` 非敏感；`通过 密钥只存在于密钥服务与运行时 / 任务定义里没有密钥明文` 继续通过；gitleaks 249 个提交无发现 | 符合 |
| arch.md §4 依赖要锁版本，Docker 基础镜像不用 `latest` | 没有新增依赖与镜像；验证命令都带固定版本（`cfn-lint==1.64.0`、`pyyaml==6.0.5`、actionlint 1.7.12、gitleaks v8.30.1） | 符合 |
| arch.md §4 注释只写「为什么」 | `app.yaml:76-77` 与 `assert_templates.py:625` 的注释解释的是 ECS 覆盖 `HOSTNAME` 的原因，不是复述代码 | 符合 |
| arch.md §5 可追溯（每个 Scenario 至少一个自动化测试，名含 Requirement 或 Scenario 名） | 3 个 Scenario 都有自动化测试，覆盖表见 Implementation Evidence §5；模板断言的名称含 Scenario 名；第 ⑦ 项沿用 ① 至 ⑥ 的标签写法（见 S1） | 符合（S1 为建议） |
| arch.md §7 任务只接受负载均衡入站 | 安全组没动；`通过 站点任务只接受来自负载均衡的连接 / 公网直连站点任务失败` 继续通过（两个用例） | 符合 |
| arch.md §8 发布与回滚 | 重新发布、回滚流程不变；`run.sh` 61 个用例（含回滚、`ROLLBACK_COMPLETE` 重建）全部通过 | 符合 |
| arch.md §9 工具链排除目录 | 没有新增目录与工具；`.superpowers/` 被 `.gitignore` 排除；`make check` 在 `.superpowers/reports/` 存在时通过 | 符合 |
| arch.md §10 影响清单追加项 | proposal.md Impact 逐项回答了数据库、接口契约、基础设施与权限、成本、任务与队列、依赖 | 符合 |
| sdd-standard §2 UTF-8 + LF；提交用 Conventional Commits | `git diff --check origin/main HEAD` 无输出，改动文件 CR 个数为 0；分支 6 个提交都是 `docs(spec)`、`fix(deploy)`、`test(deploy)` | 符合 |
| sdd-standard §4 TDD、证据、可追溯 | RED 证据（模板断言先失败、第 ⑦ 项变异检查）与 GREEN 证据都在 Implementation Evidence；本次又亲自做了变异检查 | 符合 |
| docs/baseline/design.md（界面） | 不涉及界面，没有改 `apps/web` | 不适用 |
| docs/baseline/prod.md §8 AC-1 至 AC-6 | 不展示内容、不涉及登录、外部服务、成本与个人数据，不是列表页（design.md Baseline Compliance 已写明） | 不适用 |

## Human Acceptance

- 确认人：curryxu-Login模块（查日志），不是 owner 验收。
- 时间：2026-12-25 20:03（北京时间）发布之后。
- 步骤：
  1. 合并后，owner 运行 `bash deploy/deploy.sh release` 重新发布 app 栈（`prepare_stack` 会先删除处于 `ROLLBACK_COMPLETE` 或 `CREATE_FAILED` 的 app 栈再重建）。
  2. 看站点容器的 CloudWatch 日志，`Network:` 一行必须是 `http://0.0.0.0:3000`，而不是内网主机名。
  3. 确认 ECS 服务稳定、部署断路器没有触发。
  4. 运行 `deploy/smoke.sh`，全部通过。
- 结论：通过。容器日志为 `Network: http://0.0.0.0:3000`，负载均衡目标健康，冒烟 7 项全过。这次是由 GitHub 工作流发布的，不是照步骤 1 在本机运行 `bash deploy/deploy.sh release`。步骤 3 的 ECS 服务稳定与部署断路器没有单独结果。补记（change fix-ci-compose-and-web-followups）：依据由协调者转述，补记时未独立核实。若 `Network:` 仍是内网地址，说明任务定义的环境变量没有盖过 ECS 运行时注入的值，改用 design.md D1 的备选 (a)（Dockerfile 的 `CMD` 里设置 `HOSTNAME`），另开 `fix-` change。

本节是归档与开 PR 时的状态：功能验收要等重新发布后才能做，结果由 owner 届时补记在这里；owner 已于 2026-12-23 接受 verify 结论并同意归档、开 PR（见「OpenSpec Verify」末尾的「owner 评审」）。
