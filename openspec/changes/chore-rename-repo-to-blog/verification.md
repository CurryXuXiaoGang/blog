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

## Baseline Compliance

## Human Acceptance

本 change 无用户可见行为，无单独验收项。归档的 `fix-agreement-hint` 验收补记见 `c91cea1`。
