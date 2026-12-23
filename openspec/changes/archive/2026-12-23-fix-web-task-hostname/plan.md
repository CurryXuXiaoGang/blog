# Implementation Plan: fix-web-task-hostname

Spec: openspec/changes/fix-web-task-hostname/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **执行说明（来源：人确认，协调者任务指令 2026-12-23）**：本次由协调者派发的单个 worker 亲自按下面的 Task 顺序执行，不再开子 Agent；每个 Task 仍严格走 RED → GREEN → 重构，并在 verification.md 里留证据。

**Goal:** 让 ECS 上的站点容器监听所有接口，使容器自带的健康检查（`http://127.0.0.1:3000/healthz`）能通过。

**Architecture:** 在 `deploy/cfn/app.yaml` 的 web 容器 `Environment` 里显式声明 `HOSTNAME=0.0.0.0`，盖过 ECS 运行时注入的容器主机名；用模板断言钉住它，用镜像检查的第 ⑦ 项证明镜像在这个取值下确实监听所有接口。

**Tech Stack:** CloudFormation（cfn-lint 1.64.0）、Python 模板断言（PyYAML 6.0.5）、bash 镜像检查、Docker。

**Spec:** `openspec/changes/fix-web-task-hostname/specs/site-deployment/spec.md`（需求「站点监听所有网络接口」）、`design.md`（D1 至 D6）。

## Global Constraints

- sdd-standard §4：「**TDD**：每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。」
- sdd-standard §4：「**绿灯**：以 docs/baseline/arch.md 定义的全量测试命令为准，没定义时先补进基线。不能只跑新测试文件。失败要逐个点名，包括不是你造成的。」
- sdd-standard §4：「**可追溯**：每个 Scenario 至少由 1 个自动化测试证明；测试名包含 Requirement 或 Scenario 的名称。」
- sdd-standard §4：「**证据**：命令 + 输出摘要 + commit SHA，写入 verification.md。」
- arch.md §2：「**绿灯 = `make check` 通过。**」；「测试**不得访问真实的 AWS 资源、外部服务与 AI**」。
- arch.md §4：「密钥不进代码与镜像」；「Docker 基础镜像不用 `latest`」。
- arch.md §9：工具链「**必须排除**：`.worktrees/`、`.superpowers/`、`.sdd/`、`.claude/`」。
- sdd-standard §2：「文件统一用 UTF-8 + LF」；提交用 Conventional Commits（代码用 fix / test）。
- 任务指令：不对 AWS 做任何调用；不 push、不开 PR、不 archive；不改 mysecretary 与其他 change。

## Review Focus

- `HOSTNAME` 写成 `!Ref`、参数或非字符串 → 断言要求 `Value` 恰为字符串 `'0.0.0.0'`（Task 1）。
- 值误写成 `127.0.0.1` 或 `localhost` → 站点只监听回环，ALB 连不上；断言要求严格等于 `0.0.0.0`，第 ⑦ 项还从容器外访问映射端口（Task 1、Task 3）。
- 加环境变量时误删或改动邻近的 `TRUSTED_PROXY_HOPS`、`NODE_ENV` → 现有 `test_app_trusted_proxy_hops`、`test_app_no_secrets_in_env` 必须继续通过（Task 1、Task 4）。
- 第 ⑦ 项的容器没清理，或端口与第 ① 至 ⑥ 项冲突 → 用 `PORT+2`，并加入 `cleanup` 的 trap（Task 3）。
- 第 ⑦ 项用的自检命令与模板里的健康检查命令走样 → 两处命令逐字一致，模板断言已钉住 URL `http://127.0.0.1:3000/healthz`（Task 1、Task 3）。

## Tasks

### Task 1: 模板断言与 app.yaml 显式声明 HOSTNAME

- OpenSpec tasks: 1.1、1.2
- Proves: site-deployment / 站点监听所有网络接口 / 任务运行配置显式要求监听所有接口
- Files:
  - Modify: `deploy/tests/assert_templates.py`（在 `test_app_trusted_proxy_hops` 之后新增用例）
  - Modify: `deploy/cfn/app.yaml`（web 容器 `Environment`，第 71 至 75 行）
- Interfaces:
  - Consumes: `_load_app()`、`_get_task_def(t)`、`_get_web_container(td_props)`（均已在 assert_templates.py 中定义）
  - Produces: 测试 `test_app_listens_on_all_interfaces()`，用 `@register('站点监听所有网络接口 / 任务运行配置显式要求监听所有接口')` 注册

- [ ] **Step 1: 写失败的断言** —— `test_app_listens_on_all_interfaces()`：取 web 容器 `Environment`，找出 `Name == 'HOSTNAME'` 的项；断言存在（消息「容器环境变量里未找到 HOSTNAME」），且 `Value == '0.0.0.0'`（消息含实际值，用 `{!r}` 格式化，以区分字符串与 `{'Ref': ...}`）。
- [ ] **Step 2: 运行并确认按预期失败**
  Run: `uv run --with pyyaml==6.0.5 python deploy/tests/assert_templates.py`
  Expected: 仅新增用例输出「失败 站点监听所有网络接口 / 任务运行配置显式要求监听所有接口：容器环境变量里未找到 HOSTNAME」，退出码 1，其余用例「通过」。
- [ ] **Step 3: 最小实现** —— 在 `deploy/cfn/app.yaml` 的 `Environment` 末尾加 `- { Name: HOSTNAME, Value: '0.0.0.0' }`，上方加一行中文注释说明 why：ECS 运行时会把 `HOSTNAME` 设成容器主机名并盖过镜像里的默认值，导致只监听内网地址、容器自检连不上 127.0.0.1。
- [ ] **Step 4: 运行并确认通过**
  Run: `uv run --with pyyaml==6.0.5 python deploy/tests/assert_templates.py`
  Expected: 全部「通过」，退出码 0。
  Run: `uvx cfn-lint==1.64.0 deploy/cfn/app.yaml deploy/cfn/base.yaml deploy/cfn/ci.yaml`
  Expected: 无输出，退出码 0。
- [ ] **Step 5: 提交**
  `git add deploy/tests/assert_templates.py deploy/cfn/app.yaml`，提交信息 `fix(deploy): declare HOSTNAME=0.0.0.0 in the web task definition`（先提交失败的测试再提交实现也可，但两者都要在合并前绿）。

### Task 2: 用 Docker 在本机复现并证明

- OpenSpec tasks: 2.1
- Proves: site-deployment / 站点监听所有网络接口 / 容器自带的健康检查通过（手工对照，反例只作证据，不进自动检查，见 design.md D4）
- Files:
  - Create: `openspec/changes/fix-web-task-hostname/verification.md`（写入「## Implementation Evidence」下的复现小节）
- Interfaces:
  - Consumes: 镜像 `curryxu-web:local`（`docker build -t curryxu-web:local apps/web`）
  - Produces: 复现证据（命令、输出摘要），供 Task 4 与 verify 阶段引用

- [ ] **Step 1: 构建镜像**
  Run: `docker build -t curryxu-web:local apps/web`
  Expected: 构建成功。
- [ ] **Step 2: RED —— 模拟 ECS 覆盖** —— 启动容器：`--name hn-repro-a --hostname cwi-host -e HOSTNAME=cwi-host`，并带上与镜像检查相同的三个运行时变量（`AUTH_API_SERVICE_KEY` 用测试值、`SITE_ORIGIN=https://blog.curryxu.com`、`AUTH_API_BASE_URL=http://127.0.0.1:9`）。
  Run: `docker logs hn-repro-a`
  Expected: 监听地址是 `http://cwi-host:3000`，不是 `0.0.0.0`。
  Run: `docker exec hn-repro-a node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"`
  Expected: 退出码 1（连不上）。
- [ ] **Step 3: GREEN —— 加上 `-e HOSTNAME=0.0.0.0`** —— 同样的启动参数换容器名 `hn-repro-b`，`HOSTNAME` 取 `0.0.0.0`，并加 `-p 3400:3000`。
  Run: 同一条 `docker exec ... node -e ...` 自检命令。
  Expected: 退出码 0。
  Run: `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3400/healthz`
  Expected: `200`。
- [ ] **Step 4: 清理并记录** —— `docker rm -f hn-repro-a hn-repro-b`；把上面各命令与输出摘要写入 verification.md。如果 Step 2 的反例没有复现（自检也通过），停下来记录并回报，不要硬凑证据。

### Task 3: 镜像检查新增第 ⑦ 项

- OpenSpec tasks: 2.2
- Proves: site-deployment / 站点监听所有网络接口 / 容器自带的健康检查通过；经容器的内网地址也能连上
- Files:
  - Modify: `scripts/check-web-image.sh`（头部注释改为七项并加 ⑦ 说明；变量区加 `LISTEN_PORT=$((PORT + 2))`、`LISTEN_CTR="cwi-listen-$$"`；`cleanup` 加 `docker rm -f "$LISTEN_CTR"`；在最后的 `exit "$FAIL"` 之前加 ⑦ 块）
- Interfaces:
  - Consumes: 现有的 `pass`、`fail`、`IMAGE`、`PORT`、`K`
  - Produces: 输出行 `通过 ⑦监听所有接口` 或 `失败 ⑦监听所有接口：<原因>`

- [ ] **Step 1: 写第 ⑦ 项** —— 启动 `--name "$LISTEN_CTR" --hostname "cwi-host-$$" -p "${LISTEN_PORT}:3000" -e HOSTNAME=0.0.0.0` 加同样三个运行时变量；最多等 30 秒，直到 `docker exec "$LISTEN_CTR" node -e "<与 app.yaml 逐字相同的自检命令>"` 退出码为 0，超时则 `fail "⑦监听所有接口" "容器内自检在 30s 内未通过"`；再 `curl` 容器外映射端口 `/healthz`，状态不是 200 则 `fail "⑦监听所有接口" "HTTP <状态>，期望 200"`；都通过则 `pass "⑦监听所有接口"`。
- [ ] **Step 2: RED（变异检查）** —— 临时把 ⑦ 里的 `-e HOSTNAME=0.0.0.0` 改成 `-e HOSTNAME="cwi-host-$$"`。
  Run: `bash scripts/check-web-image.sh`
  Expected: 输出 `失败 ⑦监听所有接口：容器内自检在 30s 内未通过`，退出码 1。随后把改动还原。
- [ ] **Step 3: GREEN** —— 还原为 `-e HOSTNAME=0.0.0.0`。
  Run: `bash scripts/check-web-image.sh`
  Expected: 输出 `通过 ①镜像构建` 至 `通过 ⑥资源探测` 与 `通过 ⑦监听所有接口`，退出码 0。
- [ ] **Step 4: 静态检查与提交**
  Run: `shellcheck --shell=bash --severity=warning scripts/check-web-image.sh`
  Expected: 无输出。
  `git add scripts/check-web-image.sh`，提交信息 `test(deploy): check the web image listens on all interfaces with an overridden hostname`。

### Task 4: 全量验证与证据

- OpenSpec tasks: 3.1
- Proves: 全部 Scenario 在最终树上绿灯；DoD 的「全量测试、构建、lint 通过且有证据」
- Files:
  - Modify: `openspec/changes/fix-web-task-hostname/verification.md`（写满「## Implementation Evidence」：时间、commit、命令与结果、Scenario → 测试覆盖表、基线自检）
  - Modify: `openspec/changes/fix-web-task-hostname/tasks.md`（勾选已完成项）
- Interfaces:
  - Consumes: Task 1 至 Task 3 的提交
  - Produces: 最终 commit SHA 与证据，供新会话的 `/openspec-verify-change` 使用

- [ ] **Step 1: 全量检查**
  Run: `make check`
  Expected: 退出码 0（含 `deploy-check` 的 `assert_templates.py`、第 ⑦ 项、`deploy/tests/run.sh`）。
  Run: `make e2e`
  Expected: 退出码 0。
- [ ] **Step 2: 专项检查**
  Run: `uvx cfn-lint==1.64.0 deploy/cfn/app.yaml deploy/cfn/base.yaml deploy/cfn/ci.yaml`
  Expected: 无输出。
  Run: `bash deploy/tests/run.sh`
  Expected: 末行 `--- 测试结果：通过 N / 失败 0 ---`。
  Run: `actionlint`、`gitleaks`：本机未安装时，用与 CI 相同的版本（actionlint 1.7.12、gitleaks 8.30.1，配置 `.gitleaks.toml`）的官方 Docker 镜像运行；工作区是 git worktree，gitleaks 要把主仓库的 `.git` 目录一并挂进容器。Expected: 0 条发现。
- [ ] **Step 3: 写 verification.md 并勾选 tasks.md** —— 失败要逐个点名，包括不是本次造成的；不要把子步骤的自述当证据。
- [ ] **Step 4: 提交**
  `git add openspec/changes/fix-web-task-hostname/verification.md openspec/changes/fix-web-task-hostname/tasks.md`，提交信息 `docs(spec): record the implementation evidence for fix-web-task-hostname`。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1（Step 1、2） |
| 1.2 | Task 1（Step 3、4） |
| 2.1 | Task 2 |
| 2.2 | Task 3 |
| 3.1 | Task 4 |
