# Design

## Context
见 proposal.md - Why。2026-12-25 只读核对：
- `gh api`：`blog` 仓库 ID 1510359029，账号 ID 363370841，默认 `sub` 为不可变格式。
- IAM `GetRole curryxu-blog-github-deploy`：信任的仍是 `repo:CurryXuXiaoGang@363370841/curryxu@1492134466:environment:production`。
- `blog` 仓库已有 `production` Environment 与两个 secrets；PR 1 合并触发的 deploy 运行 51750072989 停在审批上。

## Goals / Non-Goals
**Goals:** 脚本渲染出 `repo:CurryXuXiaoGang@363370841/blog@1510359029:environment:production`，测试断言仓库名是 `blog`。
**Non-Goals:** 见 proposal.md - Non-goals。本 change 不改 AWS 与 GitHub 设置。

## Decisions
- **D1 仓库名仍写死，改为 `blog`** —— 备选：从 `git remote` 或参数推导 —— 信任对象应是显式、可评审的常量 —— 人确认（任务范围）—— arch.md §8。
- **D2 测试用真实仓库 ID 1510359029，断言完整 `sub`** —— 备选：保留假 ID 1234567890 —— 断言即目标值，一眼可核对 —— Agent 自定 —— arch.md §2 绿灯。
- **D3 更正 README 排错中「只改仓库名不影响」** —— 备选：不动 —— `sub` 含仓库名且按 `StringEquals` 整串匹配，改名后必须重跑 `ci-role` —— Agent 自定 —— sdd-standard §4 证据。
- **D4 `ci-role.sh` 中「改名或转让不会让信任漂移」的注释补一句「改名后须重跑」；`cfn/ci.yaml` 的同义描述不动** —— 备选：一并改模板 —— 模板不在本次范围，改描述会让栈多一处变更 —— Agent 自定。
- **D5 归档验收补记单独一个 `docs(spec)` 提交，G1 批准后执行** —— 只改 `2026-12-24-fix-agreement-hint/verification.md` 的 Human Acceptance 两处待补记 —— 人确认（任务范围）。拟写文字：
  - 时间：2026-12-24 发布后复测，2026-12-25 再次确认
  - 结论：第 2 步提示在手机上看得到，通过。owner 原话：「我用 iPhone Safari 复测了注册页没勾协议时的提示，提示在按钮旁边看得到」。第 2 步的勾选框标红并滚进屏幕、未发出验证码，以及第 3、4 步没有单独结果。
- **D6 附 Apache 2.0 全文（人确认：owner 于待办 56 批准，事件 e955）** —— 加：`LICENSES/Apache-2.0.txt` 与 `LICENSES/README.md`（写明只适用于 `apps/web/src/styles/tokens.css`，其余见根目录 MIT `LICENSE`）。放根目录，因为 `apps/web/**` 会触发发布。上游 `open-design` 有根目录 `LICENSE`；递归查文件名未见 `NOTICE` 文件。
- **D7 项目名不改（人确认：同上）** —— README、CLAUDE.md、`openspec/config.yaml`、`prod.md` 保持 `curryxu`：它是站名与产品名，不是仓库名。若改 `prod.md`，须产品负责人批准。
- **D8 plan.md 不另请 owner 逐字审阅，自查后与规划一起提交** —— 备选：停下再问一次 —— owner 已批准提案和设计（e955），派单要求「确认后提交再实施」；plan 只细化已批准的决定 —— Agent 自定 —— sdd-standard §5 G1。
- **D9 README 与 `ci-role.sh` 注释写明：改名或转让后须先改脚本和用例里写死的账号名、仓库名，再重跑 `ci-role`** —— 备选：按 D3/D4 只写「须重跑」 —— 名称是写死的常量，原样重跑仍渲染旧名（Task 1 评审发现）—— Agent 自定 —— sdd-standard §4。
- **D10 `LICENSES/README.md` 的「其余按 MIT」排除自带许可证的第三方内容** —— 备选：照 D6 原文 —— 仓库还带着 `.sdd/vendor/`、`.claude/skills/superpowers/`，原文说法不准（终审发现）—— Agent 自定 —— sdd-standard §4。

## Baseline Compliance
| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2 绿灯 `make check` | 实施后全量运行，含 deploy 脚本测试 | 否 |
| arch.md §3 目录 | 只改 `deploy/`、归档记录，可选 `LICENSES/` | `LICENSES/` 是新增的根目录项；否 |
| arch.md §8 发布 | 发布方式与审批不变 | 否 |
| design.md | 不涉及界面 | 不适用 |
| prod.md §8 AC-1 至 AC-6 | 无用户可见行为变化 | 不适用 |

## Risks / Trade-offs
- [合并后、重跑 `ci-role.sh` 前批准发布，预计在扮演角色处失败] → 先重跑，再批准。
- [重跑后旧仓库 `curryxu` 不能再发布] → 符合迁移目的；需要回退时用旧脚本重跑。

## Migration Plan
1. 合并本 change（不触发发布：改动不在 `deploy.yml` 的路径里）。
2. 管理员运行 `bash deploy/deploy.sh ci-role`（改 AWS，须 owner 决定时间）。
3. 只读核对角色信任策略的 `sub`，再决定是否批准等待中的运行或重新触发。
回退：用旧版脚本重跑，`sub` 回到 `curryxu`。

## Test Strategy
脚本测试（`deploy/tests/run.sh`，假 `gh`/`aws`）：用例 46 断言请求路径 `repos/CurryXuXiaoGang/blog` 与完整 `sub`；用例 47 断言取不到 ID 时不部署。先改测试见红，再改脚本。文档用 `grep` 核对无残留旧仓库名。无 spec Scenario（`skip_specs`）。

## Open Questions
无。Migration Plan 第 2 步的时间仍由 owner 决定，不影响本 change 的实施。
