# Verification: chore-require-make-check

## Implementation Evidence

- 时间：2026-12-31；代码 commit：2eaa23a（基于 026bcd5）。

### 命令与结果

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check`（主会话在 2eaa23a 上重跑） | 退出 0。ruff `All checks passed!`；mypy 140 个文件无问题；API `1480 passed`；web `65 passed` 文件 / `2184 passed`；两个镜像构建成功；deploy-check `通过 131 / 失败 0` |
| `openspec validate chore-require-make-check --strict` | `Change 'chore-require-make-check' is valid` |
| `uv run --with pyyaml==6.0.5 python deploy/tests/assert_workflow.py` | 退出 0，含新用例「跑 make check 的 PR 作业检查名 make-check 唯一且不可跳过」 |
| 类型检查、lint、构建 | 都包含在 `make check` 里（arch.md §2） |
| actionlint | 本机未安装，`make check` 输出 `actionlint：未安装，跳过`；由 PR 的 `security` 作业运行 |

`make check` 输出里有 `UV_NATIVE_TLS` 弃用告警（来自本机环境变量，与本改动无关）和 web 测试故意触发的 `read-failed` 日志。

### TDD 与改坏验证（实现子代理报告）

- RED（改名前）：退出 1，仅新用例失败：`['ci.yml:check', 'deploy.yml:check', 'sdd-check.yml:check']`。
- GREEN（改名后）：退出 0。
- 作业加 `if: false`、作业加 `needs`、步骤加 `continue-on-error`、`pull_request` 加 `paths`、`sdd-check.yml` 作业加 `name: make-check`：五项各自退出 1。终审子代理在临时副本里独立复现了同类改坏（含改回旧名、`make check || true`）。
- jq 离线核对（只 GET，未发 PUT）：加项只多 `make-check`；执行两次结果相同；去项后与原配置一致。终审子代理对线上 ruleset 复核一致。

### Scenario → 测试覆盖

无 Scenario（`skip_specs: true`）。守住 design.md D1、D3 的是上述断言。

### 基线自检（design.md Baseline Compliance）

| 条款 | 依据 |
|---|---|
| arch.md §2 绿灯 = `make check` | 上表退出 0 |
| arch.md §4 依赖锁版本、注释 | `git diff 026bcd5 2eaa23a --stat` 只有 `ci.yml`、`assert_workflow.py` 与本 change 目录；无依赖变化 |
| arch.md §5 产物检查 | 断言经 `deploy-check` 运行 |
| arch.md §8 PR 必须通过 `make check` | 检查名已唯一；设为必过由主人执行，生效前仍未强制 |
| prod.md §8 AC-1 至 AC-6 | 不适用 |

### 评审

- 任务评审：通过；无 Critical / Important。
- 整分支终审：无 Critical / Important。
- 两次评审的 Minor 均未修（Agent 自定，超出 D3 列举或只是文档加固）：
  - 断言不拒绝步骤的 `shell:` / `working-directory:`、`defaults.run`、`env` 里的 `MAKEFLAGS`、表达式拼出的作业名。
  - design.md「加必过项」的 PUT 块没有 `[ -s body.json ]` 保护，须与生成块在同一个 shell 里执行；回退只核对检查名。
  - `deploy/README.md:759` 写着必过检查是 `e2e`、`security`，主人改设置后需更新。
- design.md 的「当时没有打开的 PR」是规划时快照；终审时 PR #22 已打开，按 Migration Plan 第 4 步处理。

## OpenSpec Verify

### 第 1 次（2026-12-31 14:13 CST）

- commit：2eaa23a（对比基点 026bcd5；本文件当时尚未提交）。
- 新上下文：是（子代理）。

| 维度 | 状态 |
|---|---|
| Completeness | tasks 3/3 完成；Spec Coverage 不适用（`skip_specs: true`） |
| Correctness | Requirement 映射与 Scenario 覆盖不适用（无 delta spec） |
| Coherence | D1 至 D5 均遵循；代码沿用所在文件的既有写法 |

**CRITICAL**：无。

**WARNING**：无。

**SUGGESTION**（3 条）：

1. `deploy/tests/assert_workflow.py:242` 起的新断言只守 D3 列举的写法。本次复现：给 `make check` 步骤加 `shell: bash -c "true" {0}`，断言仍通过。`working-directory`、`defaults.run`、`env` 里的 `MAKEFLAGS`、表达式作业名按代码阅读同样不检查（未逐个实测）。处理：本次不改。超出 D3 范围，不构成与设计的偏离。
2. design.md「加必过项」的 PUT 命令与生成 `body.json` 的命令分在两个代码块，PUT 块没有 `[ -s "$d/body.json" ]` 之类的保护；执行人须在同一个 shell 里执行，并先看过 `diff` 输出。处理：本次不改，主人执行时注意。
3. `deploy/README.md:759` 写必过检查为 `e2e`、`security`。当前与线上一致；主人加上 `make-check` 后会过时。处理：本次不改，设置生效后另行更新。

**对 Implementation Evidence 的复核**

| 声明 | 复核方式 | 结果 |
|---|---|---|
| 全量 `make check` 退出 0 及各项计数 | 读 `.superpowers/make-check-2eaa23a.log`（未重跑） | 相符：末行 `exit=0 head=2eaa23a`；1480、65 / 2184、131 / 0、mypy 140、两个镜像打标签成功、actionlint 跳过 |
| `validate --strict` 通过 | 重跑 | 相符 |
| 工作流断言退出 0 | 重跑 | 相符 |
| RED：改名前三处重名 | 用 026bcd5 的工作流跑新断言 | 相符：`ci.yml:check`、`deploy.yml:check`、`sdd-check.yml:check` |
| 改坏验证 | 在临时副本里重做：作业加 `if` / `needs` / `strategy` / `name` / `continue-on-error`，步骤加 `if` / `continue-on-error`，`pull_request` 加 `paths` 或删除，别处重名，`make check \|\| true` | 各项均使断言失败 |
| jq 离线核对 | 对 ruleset 30668178 只读 GET 后离线执行，未发 PUT | 相符：只多 `make-check`；重复执行不变；去项后复原。线上必过项仍只有 `e2e`、`security` |
| 打开的 PR | `gh pr list`（只读） | PR #22 之外，#23 现在也已打开；两者同按 Migration Plan 第 4 步处理 |
| 任务评审与整分支终审结论 | 无可独立复核的产物 | 未复核，不作为本次结论依据 |

尚待发生（不是本次问题）：PR 上 `make-check` 与 `security`（actionlint）的结果；主人修改 ruleset。

**结论**：CRITICAL 0、WARNING 0、SUGGESTION 3。适用的检查全部通过，可进入归档（附上述建议）。

## Baseline Compliance

对照 `git diff 026bcd5 HEAD`（`ci.yml`、`assert_workflow.py` 与本 change 目录）。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | 日志末行 `exit=0 head=2eaa23a`（主会话运行，本次只读日志） | 符合 |
| arch.md §2 测试不访问真实 AWS 与外部服务 | 新断言只读本地工作流文件 | 符合 |
| arch.md §3 分层与目录 | 断言放在 `deploy/tests/`；未动应用代码 | 符合 |
| arch.md §4 依赖锁版本 | diff 无依赖文件改动；沿用 `pyyaml==6.0.5` | 符合 |
| arch.md §4 注释只写为什么 | 新增两条注释均说明原因（重名会让必过检查变绿；跳过算通过） | 符合 |
| arch.md §4 Python：ruff；不用 `print` 调试、不裸 `except` | 新代码无 `print`、无 `except`。`make lint` 的 ruff 只覆盖 `apps/api`；按该配置对本文件另查，新增行只有 UP015、UP032 风格提示，与文件既有写法一致（基点版本已有同类 42 条） | 符合 |
| CLAUDE.md 提交约定（arch.md §4 引用） | `docs(spec): approve …`、`fix: …` | 符合 |
| arch.md §5 产物检查、可追溯 | 断言经 `scripts/deploy-check.sh` 进 `make check`，日志含该用例「通过」；无 Scenario | 符合 |
| arch.md §7 权限与供应链 | `ci.yml` 只改作业 id；`permissions`、`uses` 固定版本未变 | 符合 |
| arch.md §8 PR 必须通过 `make check` | 检查名已唯一；线上 ruleset 尚未把 `make-check` 列为必过 | 代码部分符合；强制生效待主人修改设置（design.md 已写明，非偏离） |
| arch.md §10 影响清单 | proposal.md Impact 已逐项回答 | 符合 |
| docs/baseline/design.md 界面规范 | diff 无界面改动 | 不适用 |

无未批准的偏离。

## 补记：设置生效（2026-12-31）

- PR #24 已合并进 `main`（d7da199，14:38 CST）。
- 主人在待办 100 里答「合并 PR 24，并设为必过」。设置由协调者执行，不是主人亲手执行；design.md 与 tasks.md 原写的是由主人执行。
- `make-check` 已在 2026-12-31 14:38 左右设为必过。
- 协调者的核对：把 ruleset 读回来和准备好的请求体比较，一致；`rules/branches/main` 的必过项为 `e2e`、`security`、`make-check`，其余规则没有变化。
- 收尾时复查（14:43 CST，只读）：`gh api repos/CurryXuXiaoGang/blog/rules/branches/main` 的必过检查输出 `e2e`、`security`、`make-check`。
- 上文各处「尚未强制」「待主人修改设置」是当时的状态，现已生效。`deploy/README.md` 已随之更新。

## Human Acceptance

未进行。本 change 无用户可见行为；合并与仓库设置由主人决定和执行，Agent 不代填。
