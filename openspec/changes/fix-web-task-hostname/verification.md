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

<!-- 每次运行 /openspec-verify-change 追加一个小节：时间、commit、是否新上下文、CRITICAL / WARNING / SUGGESTION 逐条与处理结论 -->

## Baseline Compliance

<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 | -->

## Human Acceptance

<!-- 关键功能必填：验收人、时间、步骤、结论。本次需要 owner 重新发布后确认容器日志的监听地址与服务稳定。 -->
