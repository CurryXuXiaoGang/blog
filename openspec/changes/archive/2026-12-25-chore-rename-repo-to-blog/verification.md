# Verification: chore-rename-repo-to-blog

## Implementation Evidence

记录时间：2026-12-25。代码树：`5694bdb`（本文件提交之前的 HEAD）。

### 提交

| 提交 | 说明 |
|---|---|
| `d0bc13f` | docs(spec): approve chore-rename-repo-to-blog |
| `893476f` | fix(deploy): CI 角色的仓库名改为 blog |
| `99ab7b1` | docs(spec): 记录改名后须先改脚本名称的决定 |
| `00f83c9` | fix(deploy): 说明改名或转让后须先改脚本里的仓库名 |
| `82a2038` | docs: 附 tokens.css 适用的 Apache 2.0 全文 |
| `c91cea1` | docs(spec): 补记 fix-agreement-hint 的人工验收 |
| `f336973` | docs(spec): 勾选 chore-rename-repo-to-blog 的任务 |
| `6849be0` | docs: 许可说明排除自带许可证的第三方内容 |
| `5694bdb` | docs(spec): 按终审意见更正任务 1.1 说明并记录许可说明决定 |

### TDD 过程（Task 1）

- 改动前：`make check` 退出码 0（部署脚本测试 63 通过 / 0 失败）。
- RED：只改测试后 `bash deploy/tests/run.sh` 退出码 1，62 通过 / 1 失败（用例 46：`期望退出码 0，实际 1`）。用例 47 保持通过：它只要求非 0 且不部署。
- GREEN：改 `ci-role.sh` 后退出码 0，63 通过 / 0 失败。
- Task 2、3 是纯文档，按 plan.md 用校验和与 diff 代替 TDD。

### 全量与专项检查（代码树 `5694bdb`）

| 命令 | 结果 |
|---|---|
| `make check` | 退出码 0：ruff 通过；mypy 48 个源文件无问题；pytest 77 passed；Vitest 59 个文件、721 条通过；前端构建成功；部署脚本测试 63 通过 / 0 失败；`deploy-check 通过` |
| `git grep -nE 'CurryXuXiaoGang[^ ]*curryxu' -- deploy` | 无输出（退出码 1） |
| `shasum -a 256 LICENSES/Apache-2.0.txt` | `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30` |
| `git diff --name-only main...HEAD -- apps` | 无输出 |
| `openspec validate chore-rename-repo-to-blog --strict` | 通过（`skip_specs`） |
| `.sdd/scripts/check.sh` | 12 passed, 0 failed |
| 对新增行查邮箱、12 位数字、`AKIA` 密钥格式 | 无匹配 |

`make e2e` 不在绿灯定义内，本次没有界面与接口改动，未运行。`actionlint` 本机未安装，`make check` 跳过了它。

### Scenario → 测试覆盖

`skip_specs: true`，无 Scenario。design Goals（`sub` 指向 `blog`）由 `deploy/tests/run.sh` 用例 46 证明。

### 基线自检（对照 design.md Baseline Compliance）

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 | 上表 `make check` | 符合 |
| arch.md §3 目录 | 改动在 `deploy/`、`openspec/`，新增根目录 `LICENSES/`（design D6） | 符合 |
| arch.md §8 发布 | `deploy.yml` 与审批未改；改动不命中它的 `paths` | 符合 |
| design.md、prod.md §8 | 无界面与用户可见行为变化 | 不适用 |

### 评审

逐 Task 评审加一次整分支终审：无遗留 Critical / Important。处理过的意见：

- Task 1（Important）：只写「改名后重跑」不够，名称在脚本里写死。已改（design D9）。
- Task 2（Important）：提交署名模型名。未改，全分支沿用主会话的署名约定。
- 终审（Minor）：许可说明「其余按 MIT」不准、任务 1.1 的验证说明不准。已改（design D10）。

遗留的 Minor，均未改：

- `deploy/cfn/ci.yaml` 两处注释没提改名后的步骤（design D4 有意不改模板）。
- 用例 47 不校验请求路径（路径由用例 46 覆盖）。
- 任务 1.1 标题仍写「改用例 46、47 并见红」，实际以其 Verify 说明为准。

### 未覆盖与已知限制

- 没有运行 `ci-role`，没有改 AWS 与 GitHub 设置；线上角色是否信任 `blog` 要在合并后由管理员重跑并只读核对。
- 没有推送、开 PR 或批准发布。

## OpenSpec Verify

### 第 1 次：2026-12-25，commit `a30ddfe`，新上下文

**执行方式**：未参与实施的会话独立核对；另用 `.sdd/scripts/claude.sh -p` 开了一个只读的新会话运行 `/openspec-verify-change`，两份结论合并如下。那个只读会话没有按要求报告 `superpowers:*` 技能是否已加载；本次未做修复，没有用到这些技能。

**结论**：CRITICAL 0，WARNING 2，SUGGESTION 4。tasks 5/5；`skip_specs: true`，需求与 Scenario 检查不适用；实现与 design.md D1–D10 一致。

| 级别 | 问题 | 处理结论 |
|---|---|---|
| CRITICAL | 无 | — |
| WARNING W1 | proposal.md 的 Impact 没有逐项回答 arch.md §10（数据库迁移、接口契约、基础设施与权限、AWS 成本、任务与队列、依赖），却写「项目基线追加的条目：无」。本次会改 IAM 角色的信任策略 | 未改，待 owner 决定：用 `/openspec-update-change` 补齐并重新过 G1，或批准不补 |
| WARNING W2 | design.md 在 G1 批准提交 `d0bc13f` 之后新增了 D9（`99ab7b1`）、D10（`5694bdb`），仓库里没有 owner 确认它们的记录；D8 记录 plan.md 未请 owner 逐字审阅 | 未处理，待 owner 确认 |
| SUGGESTION S1 | 「评审」小节写「无遗留 Critical / Important」，同节又列了一条未改的 Important（提交署名） | 未改 |
| SUGGESTION S2 | `deploy/tests/run.sh` 用例 47 不校验请求路径，路径写错时也会通过（路径由用例 46 覆盖） | 未改 |
| SUGGESTION S3 | `deploy/cfn/ci.yaml` 两处注释没提改名后的步骤（design D4 有意保留） | 未改 |
| SUGGESTION S4 | 机器高负载时前端测试不稳定（见下）；本 change 没有改 `apps/` | 不在本 change 范围 |

**检查结果**（代码树 `a30ddfe`）

| 命令 | 结果 |
|---|---|
| `make check` 第 1 次 | **失败**（退出码 2）：Vitest 5 failed / 716 passed。当时同时跑着上述只读会话，机器负载很高 |
| `make check` 第 2 次 | 退出码 0：ruff 通过；mypy 48 个源文件无问题；pytest 77 passed；Vitest 59 个文件、721 条通过；部署脚本测试 63 通过 / 0 失败；`deploy-check 通过`。actionlint 本机未安装，被跳过（`ci.yml` 的 `security` 作业会另行运行） |
| `make e2e` | 退出码 0：204 passed |
| `openspec validate chore-rename-repo-to-blog --strict` | 通过（`skip_specs`） |
| `.sdd/scripts/check.sh` | 12 passed, 0 failed |

第 1 次失败的 5 条（4 条超时，协议页竞态那条报匹配到多个元素；第 2 次全部通过）：

- `src/lint-rules.test.ts` > any：src 下的 any 报错
- `src/app/forgot-password/page.test.tsx` > 已登录且 next="/account"
- `src/app/login/page.test.tsx` > 已登录且 next 为 "/account"
- `src/features/account/components/LegalDocument.test.tsx` > 渲染版本号与正文
- 同上文件 > API 失败时渲染失败说明与重试链接

### 第 1 次的后续处理：2026-12-25

**owner 确认**（待办 56，事件 e1028），原话：「补齐清单，认可其余，脚本我看过了」。含义：认可 design.md 的 D8、D9、D10 和 plan.md；已人工看过 `deploy/ci-role.sh`。

| 项 | 结果 |
|---|---|
| W1 | 已用 `/openspec-update-change` 补齐 proposal.md 的 Impact（arch.md §10 逐项回答；另补第 1 次漏查的 prod.md §7 一行）。改动了已批准的规划，**待重新过 G1**，批准前 proposal.md 不提交 |
| W2 | 已解决：owner 认可 D8、D9、D10 和 plan.md |
| 关键代码人工 review | owner 已看过 `deploy/ci-role.sh` |
| S1–S4 | 按 owner 安排不改 |

### G1 重新批准与 W1 结案：2026-12-25

owner 在 blog 聊天里对补齐后的 Impact 回答「批准」，待办 56 事件 e1038 同为「批准」，含多补的 prod.md §7 一行，原样保留。重新过 G1 通过，proposal.md 已提交。

- W1：**已解决**。
- G2：CRITICAL 0；W1、W2 均已处理；Baseline Compliance 无未批准的偏离；关键代码已经 owner 人工 review（e1028）；本 change 无用户可见行为，无单独验收项。owner 在 e1028 对「按建议处理并通过验证关卡吗」的回答，加上本次批准，G2 条件已满足。

## Baseline Compliance

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 | `make check` 第 2 次退出码 0；第 1 次在高负载下 5 条失败 | 符合（附 S4） |
| arch.md §3 目录 | 改动在 `deploy/`、`openspec/`、新增根目录 `LICENSES/`（design D6） | 符合 |
| arch.md §4 注释写「为什么」 | `deploy/ci-role.sh` 新增注释说明改名后为何要重跑 | 符合 |
| arch.md §7 最小权限、OIDC | `sub` 仍是带数字 ID 的完整值、限定 `production`；只读查询的仓库 ID 与用例 46 一致 | 符合 |
| arch.md §8 发布 | `deploy.yml` 未改；改动不命中它的 `paths` | 符合 |
| arch.md §10 影响清单追加项 | proposal.md 的 Impact 已逐项回答，owner 于 2026-12-25 重新批准 | 符合 |
| docs/baseline/design.md | 无界面改动 | 不适用 |

基线自 `x-baseline-rev`（`ad4c8a4`）以来无变化。

## Human Acceptance

本 change 无用户可见行为，无单独验收项。归档的 `fix-agreement-hint` 验收补记见 `c91cea1`。
