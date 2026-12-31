# Require make-check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development。

Spec: openspec/changes/chore-require-make-check/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 让跑 make check 的 PR 作业有唯一且不可跳过的检查名 `make-check`。

## Global Constraints

- 「绿灯 = `make check` 通过。」（arch.md §2）全量运行用 `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check`。
- 「依赖要锁版本」「注释只写「为什么」，不解释「是什么」。」（arch.md §4）
- 「**TDD**：每个 plan Task 都按 RED → GREEN → 重构推进」（sdd-standard §4）
- 不改 ruleset / 分支保护，不推送、不开 PR、不合并、不归档，不运行改动 AWS 的命令。
- colima 未运行可 `colima start`；不得停止、重启或改配置。

## Review Focus

- 有人给 `make-check` 作业或步骤加 `if` / `continue-on-error`，必过检查静默通过：Task 1 断言并做改坏验证。
- 给 `pull_request` 加 `paths` / `branches` 过滤，部分 PR 永远等不到结果：同上。
- 别的工作流新增 id 或 `name` 为 `make-check` 的作业：同上。

## Tasks

### Task 1: 断言加改名
- OpenSpec tasks: 1.1、1.2、1.3
- Proves: 无 Scenario（skip_specs）；守住 design.md D1、D3
- Files: Modify `deploy/tests/assert_workflow.py`、`.github/workflows/ci.yml`
- Interfaces: 沿用该文件的 `@register(name)`、`WORKFLOW_DIR`、`_get_jobs(wf)`；触发器用 `wf.get(True)`；不新增依赖。提交信息：`test`/`fix` 类 Conventional Commits，一个提交含断言与改名。

- [ ] **Step 1: RED** —— 注册用例 `所有工作流 / 跑 make check 的 PR 作业检查名 make-check 唯一且不可跳过`。取全部 `*.yml`、`*.yaml`；依次断言：
  - `ci.yml` 里恰有一个作业含 `run.strip() == 'make check'` 的步骤，记为 target，其检查名 `job.get('name', job_id)` 在所有工作流所有作业中只出现一次（失败信息列出 `文件:作业`）；
  - target 的作业 id 为 `make-check`，且不含 `name`、`if`、`needs`、`strategy`、`continue-on-error`；
  - 该步骤不含 `if`、`continue-on-error`；
  - `ci.yml` 触发器含 `pull_request` 键，且其值为 `None`。
- [ ] **Step 2:** `uv run --with pyyaml==6.0.5 python deploy/tests/assert_workflow.py`，预期退出 1，仅新用例失败，列出 `ci.yml:check`、`deploy.yml:check`、`sdd-check.yml:check`。
- [ ] **Step 3: GREEN** —— `ci.yml` 作业键 `check:` 改为 `make-check:`，步骤不变。
- [ ] **Step 4:** 同一命令，预期退出 0。
- [ ] **Step 5: 改坏验证** —— 逐个临时改动并确认退出 1，之后还原：作业加 `if: false`；加 `needs: e2e`；步骤加 `continue-on-error: true`；`pull_request` 加 `paths: [apps/**]`；`sdd-check.yml` 作业加 `name: make-check`。`git diff .github/workflows/sdd-check.yml` 为空。
- [ ] **Step 6: jq 离线核对** —— 把 design.md 的两个 jq 变换作用于 `gh api repos/CurryXuXiaoGang/blog/rulesets/30668178` 的只读结果（文件放 `.superpowers/`）：加项 diff 只多 `make-check`；对结果去项后与原配置一致；加项执行两次结果相同。不发 PUT。
- [ ] **Step 7:** 全量 `make check`，预期退出 0；记录 actionlint 本机跳过。
- [ ] **Step 8: Commit** —— `git commit -m "fix: rename the make check job to make-check and guard it"`，勾选 tasks.md 1.1–1.3。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 Step 1–2 |
| 1.2 | Task 1 Step 3–5、7 |
| 1.3 | Task 1 Step 6 |
