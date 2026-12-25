# curryxu

curry 的个人博客。

<!-- SDD:START（由 SDD 脚手架维护；修改走 PR） -->
## 开发方式：SDD 标准模式（OpenSpec 为主 + Superpowers 执行）

规格与流程以 OpenSpec 为唯一真相源，执行纪律由 Superpowers 保证。两者都已内置在仓库中：
- OpenSpec CLI：`.sdd/bin/openspec`。会话里由钩子放进 PATH；如果找不到 `openspec` 命令，所有 openspec 调用（包括技能里的）都改用这个路径。
- Superpowers：位于 `.claude/skills/superpowers/`。如果会话里没有 `superpowers:*` 技能（常见原因：用户级装过同名的市场版 Superpowers，它会遮蔽内置版），请用户改用 `.sdd/scripts/claude.sh` 启动会话，不要自行去安装或下载。

相关文档：
- 流程与产物格式：docs/sdd/sdd-standard.md
- 基线索引：docs/baseline/README.md（生成或评审任何产物前先读，再读相关基线）
- 操作手册：docs/sdd/workflow.md

| 阶段 | 入口 | 同时使用的 Superpowers 技能 | 产出 | 门禁 |
|---|---|---|---|---|
| 0 开工 | `.sdd/scripts/new-change.sh <id>` → `cd .worktrees/<id> && claude` | 与 using-git-worktrees 的约定一致 | worktree + feature/<id> | — |
| 1 探索（可选） | `/openspec-explore` | brainstorming（只用于追问澄清） | 对话结论 | — |
| 2 提案 | `/openspec-propose <id>` | writing-plans（schema 的 plan 产物） | proposal / specs / design / tasks / plan | G1 |
| 3 实施（先 /clear） | `/openspec-apply-change <id>` | subagent-driven-development + test-driven-development；完成时 verification-before-completion | 代码与测试、tasks 勾选、verification.md | — |
| 4 验证（新上下文） | `/openspec-verify-change <id>` | 修复时 systematic-debugging + TDD | verification.md 的 OpenSpec Verify 与 Baseline Compliance | G2 |
| 5 归档收尾 | `/openspec-archive-change <id>` | 完成后 finishing-a-development-branch（lifecycle 自动触发） | specs 同步、归档、合并或 PR、清理 | G3 |

### 硬性规则
1. **唯一真相源**：规格只存在于 openspec/specs/ 和当前 change 中。Superpowers 不另起规格。
2. **不写 docs/superpowers/**：brainstorming 的结论并入 proposal / design；writing-plans 的输出就是 openspec/changes/<id>/plan.md。
3. **执行方式**：只用 superpowers:subagent-driven-development，禁止 Native / executing-plans。每个 Task 走 superpowers:test-driven-development，「绿」以 docs/baseline/arch.md 定义的全量测试命令为准。
4. **工作位置**：实现只在 .worktrees/<change-id> 中进行，不在默认分支上写业务代码。始终在仓库根目录或 worktree 根目录启动会话。
5. **规格更新与归档**：openspec/specs/ 只能经 /openspec-archive-change 更新，禁止手改。归档必须用技能，不用 `openspec archive` CLI。
6. **不改生成和内置的文件**：不修改 OpenSpec 生成的技能（.agents/skills/openspec-*、.claude/skills/openspec-*），也不修改内置的 .claude/skills/superpowers/ 和 .sdd/vendor/。定制只改 openspec/config.yaml 与 openspec/schemas/team-sdd/；升级用 .sdd/scripts/vendor.sh。
7. **基线**：先读索引，再读相关基线。基线之间冲突时停下来问人；偏离基线必须写进 design.md 并获得批准。
8. **证据**：「完成 / 通过」必须附证据（命令 + 输出摘要），写入 verification.md。子 Agent 的自述不算证据。
9. **决策透明**：你替人做的每个决定，都要在对话中逐条列出，并写进 design.md 的 Decisions，标注「Agent 自定」。评审以文件为准。
10. **流程主控**：用户显式调用 OpenSpec 技能时，以该技能的流程为主控。除探索阶段外，不要自行启动 brainstorming。
11. **verify 之后**：运行 /openspec-verify-change 后，做两件事：
    - 把完整结论追加到 verification.md 的「## OpenSpec Verify」，写明时间、commit、是否新上下文，以及 CRITICAL / WARNING / SUGGESTION 逐条与处理结论；
    - 对照适用基线（docs/baseline/arch.md 的代码规范、docs/baseline/design.md 的界面规范）做核对，结果写入「## Baseline Compliance」。
12. **新建 worktree**：优先用 new-change.sh。如果用 superpowers:using-git-worktrees，目录与分支命名必须同上。

### 常用命令
- 环境自检：`.sdd/scripts/doctor.sh`
- 规格校验：`.sdd/scripts/check.sh`，或 `openspec validate <id> --strict`
- 查看进度：`openspec status --change <id>`、`openspec view`

### 提交约定
Conventional Commits：规划产物用 docs(spec)，归档用 chore(spec)，代码用 feat / fix / test / refactor。一个 change 对应一个分支、一个 PR。
<!-- SDD:END -->
