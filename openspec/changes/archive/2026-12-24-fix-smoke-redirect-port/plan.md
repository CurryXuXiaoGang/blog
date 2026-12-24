# Implementation Plan: fix-smoke-redirect-port

Spec: openspec/changes/fix-smoke-redirect-port/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **执行说明（来源：人确认，协调者任务指令 2026-12-24；design.md D7）**：本次由协调者派发的单个 worker 亲自按下面的 Task 顺序执行，不再开子 Agent；每个 Task 仍严格走 RED → GREEN → 重构，并在 verification.md 里留证据。

**Goal:** 让发布后冒烟检查的 `http-redirect` 把 `Location` 里 https 的默认端口 `:443` 视为等价，消除对共用 ALB 返回的 `https://blog.curryxu.com:443/login?next=%2Faccount` 的误报，同时其余差异仍判失败。

**Architecture:** 在 `deploy/smoke.sh` 加一个只做字符串处理的小函数 `_strip_https_default_port`，对实际 `Location` 去掉主机后紧跟的 `:443`，再与不带端口的期望地址全等比较；用 `deploy/tests/run.sh` 里基于 fake curl 的离线用例钉住两个方向。

**Tech Stack:** bash（兼容 3.2）、`deploy/tests/run.sh` 与 `deploy/tests/fakes/curl`、shellcheck。

**Spec:** `openspec/changes/fix-smoke-redirect-port/specs/site-deployment/spec.md`（需求「发布后自动冒烟检查」「站点经 HTTPS 在公开域名提供服务」）、`design.md`（D1 至 D7）。

## Global Constraints

- sdd-standard §4：「**TDD**：每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。」
- sdd-standard §4：「**绿灯**：以 docs/baseline/arch.md 定义的全量测试命令为准，没定义时先补进基线。不能只跑新测试文件。失败要逐个点名，包括不是你造成的。」
- sdd-standard §4：「**可追溯**：每个 Scenario 至少由 1 个自动化测试证明；测试名包含 Requirement 或 Scenario 的名称。」
- sdd-standard §4：「**证据**：命令 + 输出摘要 + commit SHA，写入 verification.md。」
- arch.md §2：「**绿灯 = `make check` 通过。**」；「测试**不得访问真实的 AWS 资源、外部服务与 AI**」。
- arch.md §4：「注释只写「为什么」，不解释「是什么」。」
- arch.md §9：工具链「**必须排除**：`.worktrees/`、`.superpowers/`、`.sdd/`、`.claude/`」。
- sdd-standard §2：「文件统一用 UTF-8 + LF」；提交用 Conventional Commits（代码用 fix / test，文档用 docs）。
- 任务指令（协调者，2026-12-24）：不对 AWS 做任何调用；只改冒烟检查的比较，不放宽其他检查；不 push、不开 PR、不 archive；不改 mysecretary 与其他 change。

## Review Focus

- `Location` 的端口不是 443（`:8443`）却被当成等价放过 → 规范化只认恰为 `:443`；42b 用例钉住（Task 1、Task 2 的变异检查 a）。
- 协议不是 https 的 `http://blog.curryxu.com:443/…` 被当成等价 → 规范化只作用于 `https://` 开头；42b 钉住（Task 1、Task 2 的变异检查 b）。
- 带 `:443` 但路径或查询仍然不同（`https://blog.curryxu.com:443/account`）被放过 → 去掉端口后仍做全等比较；42b 钉住（Task 1）。
- 路径或查询里恰好出现 `:443`（`…next=%2Faccount:443`）被误当成端口去掉 → 只处理主机部分，不能对整串做全局替换；42b 钉住（Task 1）。
- `Location` 缺失或为空 → 仍判失败，输出里「实际」为空而不是崩溃；42b 钉住（Task 1）。

## Tasks

### Task 1: 新增 42a、42b 用例（RED）

- OpenSpec tasks: 1.1
- Proves: site-deployment / 发布后自动冒烟检查 / 明文重定向的地址带默认端口 443 时仍通过；明文重定向的地址与期望不一致时失败；以及 站点经 HTTPS 在公开域名提供服务 / 明文请求被重定向（带 `:443` 的一半，不带的一半由既有用例 36 证明）
- Files:
  - Modify: `deploy/tests/run.sh`（在用例 42「http-redirect / 非 301 时判失败」的 `end_case` 之后、用例 43 的分隔注释之前插入两个用例）
- Interfaces:
  - Consumes: `begin_case`、`end_case`、`_fail`、`assert_exit`、`assert_contains`、`_run_path`、`_setup_smoke_responses <dir>`（已在 run.sh 中定义）；fake curl 的响应文件格式「第 1 行状态码，其后每行一个响应头」，http-redirect 的文件名固定为 `<dir>/http__blog_curryxu_com_login_next__2Faccount`
  - Produces: 用例 42a、42b；名称分别以「发布后自动冒烟检查 / 明文重定向的地址带默认端口 443 时仍通过」「发布后自动冒烟检查 / 明文重定向的地址与期望不一致时失败」开头（与 spec 的 Requirement 与 Scenario 名一致）

- [ ] **Step 1: 写用例 42a** —— `begin_case "发布后自动冒烟检查 / 明文重定向的地址带默认端口 443 时仍通过"`：`_setup_smoke_responses` 建好健康响应后，用 `printf '301\nLocation: %s\n' 'https://blog.curryxu.com:443/login?next=%2Faccount'` 覆盖 http-redirect 响应文件（用 `%s` 传值，避免 `%2F` 被当成格式符）；运行 `smoke.sh`（写法同用例 36：`PATH="$(_run_path)" FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR=<dir> bash "${DEPLOY_DIR}/smoke.sh" 2>&1`）；断言 `assert_exit "$rc" 0`、`assert_contains "$output" "通过 http-redirect"`、以 `^通过 ` 统计恰为 7 行、以 `^失败 ` 统计为 0 行（统计与失败信息写法同用例 36）。
- [ ] **Step 2: 写用例 42b** —— `begin_case "发布后自动冒烟检查 / 明文重定向的地址与期望不一致时失败"`：对下面 8 个 `Location` 值逐个循环（每次重写 http-redirect 响应文件、重新运行 `smoke.sh`），前 5 个来自 spec，后 3 个来自 Review Focus：
  1. `https://blog.curryxu.com:8443/login?next=%2Faccount`
  2. `https://other.curryxu.com/login?next=%2Faccount`
  3. `https://blog.curryxu.com/account`
  4. `https://blog.curryxu.com/login?next=%2Fother`
  5. `http://blog.curryxu.com:443/login?next=%2Faccount`
  6. `https://blog.curryxu.com:443/account`
  7. `https://blog.curryxu.com/login?next=%2Faccount:443`
  8. 空串（响应头 `Location: ` 后面没有值）

  每次断言：退出码非 0（否则 `_fail "Location=<值> 时 smoke 应以非 0 退出"`）；输出含以 `^失败 http-redirect` 开头的一行；输出含原样的 `实际 <值>）`（用 `grep -qF --`，因为值里有 `?`、`%`、`:`）；以 `^通过 ` 统计恰为 6 行（其余 6 项不受影响）。失败信息里带上当前 `Location` 值，便于定位是哪一个。
- [ ] **Step 3: 运行并确认按预期失败**
  Run: `bash deploy/tests/run.sh`
  Expected: 仅用例 42a 输出 `失败 发布后自动冒烟检查 / 明文重定向的地址带默认端口 443 时仍通过：assert_exit: 期望退出码 0，实际 1`；42b 此时已「通过」（旧脚本对这 8 个值本来就判失败，它是防放宽的护栏，不是 RED）；末行 `--- 测试结果：通过 N / 失败 1 ---`，退出码 1。
- [ ] **Step 4: 提交（红灯，仅测试）**
  `git add deploy/tests/run.sh`，提交信息 `test(deploy): cover the smoke http-redirect accepting :443 and rejecting other differences`（先提交失败的测试再提交实现，两者都要在合并前绿）。

### Task 2: 在 smoke.sh 实现 `:443` 等价（GREEN）

- OpenSpec tasks: 1.2
- Proves: site-deployment / 发布后自动冒烟检查 / 明文重定向的地址带默认端口 443 时仍通过；明文重定向的地址与期望不一致时失败
- Files:
  - Modify: `deploy/smoke.sh`（在 `_header_val` 之后新增函数；`http-redirect` 检查里把 `"$_loc" != "$_expected_loc"` 的左边换成规范化后的值，第 88 行附近）
- Interfaces:
  - Consumes: `_loc`（`_header_val` 取到的原始 `Location`）、`_expected_loc`（`${BASE_URL}/login?next=%2Faccount`）
  - Produces: `_strip_https_default_port <url>`：把结果写到标准输出（不带换行），恒返回 0。取值：`https://h:443/p?q` → `https://h/p?q`；`https://h:443` → `https://h`；`https://h:8443/p`、`https://h:4430/p`、`http://h:443/p`、`https://h/p:443`、`https://u:443@h/p`、空串都原样返回

- [ ] **Step 1: 实现 `_strip_https_default_port`** —— 只用 bash 参数展开（兼容 3.2）：不以 `https://` 开头就原样输出；否则取主机部分（`https://` 之后、到第一个 `/`、`?` 或 `#` 之前），仅当它恰以 `:443` 结尾时才去掉这四个字符，再拼回其余部分。函数上方一行中文注释写为什么（共用 ALB 的重定向会显式写出默认端口，两个地址等价；只放宽 https 的 443，其余必须一致），不写它做了什么。
- [ ] **Step 2: 接入比较** —— 在 `http-redirect` 检查里，`elif` 条件改为 `[ "$(_strip_https_default_port "$_loc")" != "$_expected_loc" ]`；失败信息仍用原始 `_loc`（D4），`_expected_loc` 与其他检查一律不动。
- [ ] **Step 3: 运行并确认通过**
  Run: `bash deploy/tests/run.sh`
  Expected: 42a、42b 与既有用例全部「通过」，末行 `--- 测试结果：通过 N / 失败 0 ---`，退出码 0。
- [ ] **Step 4: 变异检查（让 42b 真正变红一次，随后还原）**
  (a) 把函数临时改成「`https://` 开头时去掉主机后任意 `:数字` 端口」。
  Run: `bash deploy/tests/run.sh`
  Expected: 42b 输出 `失败 …明文重定向的地址与期望不一致时失败：…Location=https://blog.curryxu.com:8443/…`，退出码 1。还原。
  (b) 把函数临时改成「不检查协议，任何以 `<scheme>://` 开头的地址都去掉 `:443`」。
  Run: `bash deploy/tests/run.sh`
  Expected: 42b 输出 `失败 …Location=http://blog.curryxu.com:443/…`，退出码 1。还原。
  两次还原后 `git diff deploy/smoke.sh` 只含 Step 1、Step 2 的改动。
- [ ] **Step 5: 静态检查与提交**
  Run: `shellcheck --shell=bash --severity=warning deploy/smoke.sh`
  Expected: 无输出，退出码 0。
  `git add deploy/smoke.sh`，提交信息 `fix(deploy): treat the default https port 443 as equal in the smoke http-redirect check`。

### Task 3: README 同步

- OpenSpec tasks: 1.3
- Proves: 文档与脚本一致（支撑，不对应 Scenario；`deploy/tests/run.sh` 用例 49、50、52 钉住 README 的其余内容，须继续通过）
- Files:
  - Modify: `deploy/README.md`（「冒烟检查」表里 `http-redirect` 那一行，第 508 行附近）
- Interfaces:
  - Produces: 该行文字改为：HTTP `/login?next=%2Faccount` → 301，Location 与 HTTPS 地址一致，https 的默认端口 `:443` 写不写都算（共用 ALB 的 80 监听器会写出 `:443`），其余部分必须完全一致

- [ ] **Step 1: 改 README 该行** —— 只改这一行，不引入新的 `deploy/…` 路径或 `make` 目标（用例 49 会逐个核对）。
- [ ] **Step 2: 运行并确认通过**
  Run: `bash deploy/tests/run.sh`
  Expected: 末行 `--- 测试结果：通过 N / 失败 0 ---`，退出码 0（含用例 49、50、52）。
- [ ] **Step 3: 提交**
  `git add deploy/README.md`，提交信息 `docs(deploy): say the smoke http-redirect check treats :443 as equal`。

### Task 4: 全量验证与证据

- OpenSpec tasks: 2.1
- Proves: 全部 Scenario 在最终树上绿灯；DoD 的「全量测试、构建、lint 通过且有证据」
- Files:
  - Create: `openspec/changes/fix-smoke-redirect-port/verification.md`（格式见 sdd-standard §3.6；写满「## Implementation Evidence」：时间、commit、命令与输出摘要、Scenario → 测试覆盖表、基线自检；其余三节留占位注释）
  - Modify: `openspec/changes/fix-smoke-redirect-port/tasks.md`（勾选已完成项）
  - Create: `.superpowers/reports/fix-smoke-redirect-port-apply-report.md`（简短中文汇报；该目录被 git 忽略，不提交）
- Interfaces:
  - Consumes: Task 1 至 Task 3 的提交
  - Produces: 最终 commit SHA 与证据，供新会话的 `/openspec-verify-change` 使用

- [ ] **Step 1: 全量检查**
  Run: `make check`
  Expected: 退出码 0（含 `deploy-check` 里的 `deploy/tests/run.sh`，不必单独再跑）。
- [ ] **Step 2: 专项检查**
  Run: `openspec validate fix-smoke-redirect-port --strict`
  Expected: 输出 valid，退出码 0。
  Run: `.sdd/scripts/check.sh`
  Expected: 退出码 0。
  Run: `actionlint`、`gitleaks`：本机未安装，用与 CI 相同版本（actionlint v1.7.12、gitleaks v8.30.1，配置 `.gitleaks.toml`，调用 `gitleaks git . --config .gitleaks.toml --redact --no-banner`）的官方 Docker 镜像运行；工作区是 git worktree，gitleaks 要把主仓库根目录按相同的绝对路径挂进容器，容器内才解析得到 `.git` 指向的目录。Expected: 两者都 0 条发现，退出码 0。镜像拉取是访问 Docker 镜像仓库，不是 AWS。
- [ ] **Step 3: 写 verification.md、勾选 tasks.md、写汇报** —— 失败要逐个点名，包括不是本次造成的；子步骤自述不算证据，只写命令与输出摘要。
- [ ] **Step 4: 提交**
  `git add openspec/changes/fix-smoke-redirect-port/verification.md openspec/changes/fix-smoke-redirect-port/tasks.md`，提交信息 `docs(spec): record the implementation evidence for fix-smoke-redirect-port`。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 2 |
| 1.3 | Task 3 |
| 2.1 | Task 4 |
