# SDD 标准：流程与产物格式 v1.0

> 适用于本仓库所有 OpenSpec change 的通用标准，不随业务变化。项目特有的约束写在项目基线里，索引见 docs/baseline/README.md。
>
> 冲突裁决，从高到低：
> 1. OpenSpec 解析器的硬性格式；
> 2. 流程与产物格式问题以本标准为准，产品、技术、设计内容问题以对应的项目基线为准；
> 3. schema 模板与 OpenSpec 内置指令；
> 4. Superpowers 默认约定；
> 5. Agent 习惯。
>
> 多份基线之间冲突时，停下来问人。

## 0. 术语
- **change**：一次变更的规划与实施单元，目录 `openspec/changes/<change-id>/`。
- **capability（能力）**：一组稳定的用户可见行为，对应 `openspec/specs/<capability>/spec.md`。
- **requirement / scenario**：需求（SHALL / MUST 陈述）与验收场景（GIVEN / WHEN / THEN）。
- **delta**：change 对规格的增量（ADDED / MODIFIED / REMOVED / RENAMED）。
- **plan**：superpowers:writing-plans 产出的文件级实施计划 `plan.md`。
- **基线（baseline）**：项目长期有效的约束文档，如产品、架构、设计基线，由各自的维护人负责。
- 本仓库的「SDD」指规格驱动开发。Superpowers 文档里的「SDD」指 subagent-driven development，提到时写全称。

## 1. 基线的使用
- 生成或修改产物前，先读 docs/baseline/README.md，再只读与当前产物相关的基线。
- 创建 change 时，在 `.openspec.yaml` 记录 `x-baseline-rev`，即基线目录最后一次提交的短 SHA，用于追溯规划所依据的基线版本。
- **偏离基线**：在 design.md 的 Decisions 中标注「偏离基线：<文件 §条款>」并说明理由，须由该基线的维护人在 G1 批准。如果要改基线本身，在同一分支修改基线文件，并由其维护人评审。
- 基线更新后，进行中的 change 在 apply 之前要对比 `x-baseline-rev`，确认规划是否需要调整。

## 2. 通用写作规范
- **语言**：正文用简体中文。OpenSpec 结构标题（`## Why`、`## What Changes`、`## ADDED Requirements`、`### Requirement:`、`#### Scenario:` 等）和 SHALL / MUST / GIVEN / WHEN / THEN / AND 保持英文原样，否则解析器识别不了。
- **change-id**：小写 ASCII kebab-case，以 add、update、remove、refactor、fix、chore 之一开头，不超过 48 字符。分支为 `feature/<change-id>`，worktree 为 `.worktrees/<change-id>`。
- **单一目的**：一个 change 只解决一个可独立验收的问题。超过以下任一规模就拆分：
  - tasks.md 15 条；
  - plan.md 10 个 Task；
  - 涉及 3 个 capability。
- **分工**：规格写行为（specs），设计写方案（design），任务写步骤（tasks），计划写做法（plan）。实现细节不得写进 specs。
- 文件统一用 UTF-8 + LF。

## 3. 产物格式
每个 change 目录最终包含：`.openspec.yaml`、`proposal.md`、`specs/<capability>/spec.md`、`design.md`、`tasks.md`、`plan.md`、`verification.md`。

### 3.1 proposal.md（不超过 500 字）
章节顺序固定：
- `## Why`
- `## What Changes`（破坏性变化以 **BREAKING** 开头）
- `## Capabilities`（`### New Capabilities` / `### Modified Capabilities`）
- `## Impact`
- `## Non-goals`

Impact 逐项回答影响清单，没有影响写「无」：
- 用户可见行为
- 数据与内容兼容
- 性能
- 安全与隐私
- 可访问性
- 可观测性
- 构建、部署与运维
- 项目基线追加的条目

### 3.2 specs/<capability>/spec.md（delta）
硬性格式。违反会让 validate 失败，或在 archive 时静默丢失内容：
- **二级标题**：除下面的 `## Purpose` 外，只允许 `## ADDED / MODIFIED / REMOVED / RENAMED Requirements` 四种；第一个 Requirement 之前不写其他说明文字。
- **Purpose（只有新能力的 delta 才写）**：新能力的 delta 必须以 `## Purpose` 开头，写一两句话说明这个能力是做什么的，**至少 50 个字符**（中文也按字符数计，约 50 个汉字）。归档时它会被复制进新建的主规格；缺失或太短，主规格里会留下 `TBD` 占位符或「Purpose section is too brief」，之后 `validate --all --strict`（即 CI 的 `check.sh`）会失败。已有能力的 delta 不要写 Purpose，写了会被忽略。要改已有能力的 Purpose，直接改 `openspec/specs/<capability>/spec.md`。（OpenSpec 2.3.0 实测）
- **需求名称**：`### Requirement: <名称>` 中的名称是归档时的匹配键，必须在 capability 内唯一、稳定、简短，不含冒号。
- **需求正文**：必须含 SHALL 或 MUST，单条不超过 300 字。OpenSpec 对超过 500 字的需求给出警告，`--strict` 下会失败。
- **场景数量**：每条需求至少 2 个 `#### Scenario:`，即 1 个主路径，加上至少 1 个边界或异常场景。这是团队约定：`validate --strict` 只要求至少 1 个场景（实测），第 2 个靠 config.yaml 的 rules 和 G1 评审保证。
- **场景写法**：用 `- **GIVEN** …` / `- **WHEN** …` / `- **THEN** …` / `- **AND** …` 列表行；必须有 WHEN（或 GIVEN）和 THEN。
- **验收可判定**：Scenario 就是验收标准，合格线是「两个人照着做，得到同一个结果」。GIVEN 写前置（谁、处在什么状态），WHEN 写操作（做了什么），THEN 写**观察点与期望值**（在哪里看、看到什么）。不用「顺畅」「基本」「合理」「尽量」这类无法判定的词；期望值写具体的内容、数量或状态，不写程度。
  - 无法判定：THEN 出错时提示友好。可判定：THEN 页面顶部出现提示「保存失败，请重试」，已输入的内容仍在输入框里。
  - 无法判定：THEN 搜索结果基本准确。可判定：THEN 搜索「FastAPI」，结果列表的前 3 条标题都含「FastAPI」。
- **数字带测量条件**：时延、体积、次数等数字，必须写清设备、网络、数据量、工具，缺一项就会在验收时被质疑。「≤ 2 秒」不是判据；「中端安卓机、4G 网络、冷启动，首屏内容出现，≤ 2 秒」才是。
- **通用验收项**：docs/baseline/prod.md §8 列出跨需求都要覆盖的验收项（AC-1 至 AC-7，有界面文字就适用 AC-7）。specs 对适用的项逐项写 Scenario；不适用的，在 design.md 的 Baseline Compliance 里写明理由。
- **只写可观察的结果**：写用户或外部系统看得到的内容、接口响应、产物文件；不出现组件名、源码路径、库名。
- **MODIFIED**：先完整复制原需求，包括所有仍然有效的 Scenario，再做修改。漏掉的 Scenario 会在归档时被删除。
- **REMOVED / RENAMED**：REMOVED 写 **Reason** 与 **Migration**；RENAMED 用 `- FROM: ### Requirement: 旧名` 和 `- TO: ### Requirement: 新名` 成对书写。
- **纯工程变更**：没有可观察行为变化时，在 `.openspec.yaml` 声明 `skip_specs: true`，并在 Why 中说明原因。

示例（博客，新能力）：
```markdown
## Purpose

保证草稿文章不会出现在任何对外页面、订阅源或站点地图中，避免未完成的内容被读者、搜索引擎或订阅用户提前看到，保护作者的写作进度。

## ADDED Requirements

### Requirement: 草稿不对外发布
系统 MUST NOT 在任何对外页面、订阅源或站点地图中暴露 draft: true 的文章。

#### Scenario: 草稿不出现在首页列表
- **GIVEN** 存在一篇 draft: true 的文章「未完成的草稿」
- **WHEN** 读者打开首页
- **THEN** 文章列表中不包含「未完成的草稿」

#### Scenario: 直接访问草稿地址返回 404
- **GIVEN** 草稿文章的 slug 为 unfinished-draft
- **WHEN** 读者访问 /posts/unfinished-draft/
- **THEN** 返回 404 页面
```

### 3.3 design.md（change 级技术设计，不是设计基线）
章节：`## Context`、`## Goals / Non-Goals`、`## Decisions`、`## Baseline Compliance`、`## Risks / Trade-offs`、`## Migration Plan`、`## Test Strategy`、`## Open Questions`。
- **Decisions**：每条写成「**D1 决策** —— 备选 —— 理由 —— 来源（人确认 / Agent 自定）—— 依据（基线条款）」。Agent 自行做的决定必须标注「Agent 自定」，并在对话中逐条列出。
- **Baseline Compliance**：用表格写，表头为「| 基线条款 | 本设计如何满足 | 是否偏离及理由 |」。覆盖 docs/baseline/arch.md 的适用条款；涉及界面时还要覆盖 docs/baseline/design.md。
- **Test Strategy**：按 docs/baseline/arch.md 的测试分层，说明每个 Scenario 由哪一层证明。
- **Migration Plan**：对外接口、数据格式、URL 等发生变化时必须写，说明兼容与迁移方式。
- 小改动可以写得很短，但不能省略 Decisions、Baseline Compliance 和 Test Strategy。

### 3.4 tasks.md
示例（博客）：
```markdown
# Tasks

## 1. 草稿过滤
- [ ] 1.1 文章查询只返回已发布文章（Req: 草稿不对外发布；Verify: 单元测试覆盖草稿与已发布两种输入）
- [ ] 1.2 草稿地址返回 404（Req: 草稿不对外发布；Verify: E2E 访问草稿 URL 得到 404）

## 2. 订阅源与站点地图
- [ ] 2.1 订阅源与 sitemap 排除草稿（Req: 草稿不对外发布；Verify: 构建产物检查）

## Workflow follow-up
- 部署后用 RSS 阅读器确认订阅源不含草稿
```
- 只用 `- [ ]` 复选框，因为 OpenSpec 只统计复选框。编号 N.M 要与所在的 `## N.` 分组一致。
- 每个分组是一个可独立验收的行为切片，组内完成自己的测试与文档。不得把测试堆到最后一组。
- 每条任务以动词开头，括号里写 Req 与 Verify。
- 只能在归档或部署之后做的事，放进 `## Workflow follow-up`，用普通列表，不加复选框。

### 3.5 plan.md（由 superpowers:writing-plans 生成）
- 位置固定为本 change 目录下的 `plan.md`，不得写到 `docs/superpowers/`。
- **头部**：写明 `Spec: openspec/changes/<change-id>/`、`Execution: superpowers:subagent-driven-development`，以及 Global Constraints（从本标准和适用基线中逐字摘录）。
- **Task 标题**：统一写成 `### Task N: <标题>`。英文单词 Task 必须保留，Superpowers 的辅助脚本靠它识别任务。
- **每个 Task 写明**：
  - 对应的 OpenSpec 任务编号；
  - 要证明的 Requirement / Scenario；
  - 涉及的文件；
  - Interfaces；
  - RED：失败测试与预期的失败原因；
  - GREEN：最小实现的签名与取值；
  - Verify：命令与预期输出。
- **Review Focus**：包含这一节。
- **覆盖表**：末尾附「tasks.md → Plan Task」覆盖表，tasks.md 的每一条都必须被覆盖。
- 计划记录决策，不写整段代码；不执行 Execution Handoff。
- **基线缺口与占位符**：基线缺口（例如 arch.md 的测试命令是 TBD）导致写不出真实的文件路径或命令时，用 `<STATS_MODULE>` 这样的大写尖括号占位符，并在计划开头用表格列出每个占位符的含义与来源，不要编造。占位符未替换、或 arch.md 的全量测试命令仍是 TBD 时，`gate-apply` 会拦住 apply；待基线回填后用 `/openspec-update-change` 替换，并重新过 G1。

### 3.6 verification.md（证据档案）
```markdown
# Verification: <change-id>

## Implementation Evidence
<!-- apply 完成时由 lifecycle 动作写入：时间、commit、命令与结果、Scenario → 测试覆盖表、基线自检结果 -->

## OpenSpec Verify
<!-- 每次运行 /openspec-verify-change 追加一个小节：时间、commit、是否新上下文、CRITICAL / WARNING / SUGGESTION 逐条与处理结论 -->

## Baseline Compliance
<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 | -->

## Human Acceptance
<!-- 关键功能必填：验收人、时间、步骤、结论 -->
```

### 3.7 .openspec.yaml 扩展元数据
可加以 `x-` 开头的自定义键，例如 `x-baseline-rev`（必填，由 lifecycle 写入）、`x-owner`、`x-issue`。其他未知键会被 validate 判为问题。

## 4. 测试与证据
- **TDD**：每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。纯配置、纯文档、纯样式微调可以例外，但必须在 plan 中写明原因和替代的验证方式。
- **绿灯**：以 docs/baseline/arch.md 定义的全量测试命令为准，没定义时先补进基线。不能只跑新测试文件。失败要逐个点名，包括不是你造成的。
- **分层**：按 docs/baseline/arch.md 的测试分层执行。基线未定义时，默认分为：单元、组件或集成、端到端、产物检查、非功能（可访问性、性能、安全）。
- **可追溯**：每个 Scenario 至少由 1 个自动化测试证明；测试名包含 Requirement 或 Scenario 的名称。
- **证据**：命令 + 输出摘要 + commit SHA，写入 verification.md。子 Agent 的「已完成」自述、对话里的总结都不算证据。

## 5. 门禁与完成定义（DoD）
- **G1 规划评审**（propose 结束）：
  - 评审人逐个打开 proposal / specs / design / tasks / plan 文件阅读，不能只看对话摘要；
  - 确认所有「Agent 自定」的决定，以及 Baseline Compliance 中的每一处偏离；
  - 通过后提交 `docs(spec): approve <change-id>`。未提交的规划不得进入 apply。
- **G2 验证评审**（verify 结束）：
  - verification.md 中最新一次 OpenSpec Verify 的 CRITICAL = 0，WARNING 均已处理或写明理由；
  - Baseline Compliance 无未批准的偏离；
  - 关键功能完成人工验收，关键代码经过人工 review。
- **G3 收尾**：归档成功（specs 已同步）→ finishing-a-development-branch 合并或建 PR → 清理 worktree。
- **DoD**：
  - tasks 全部勾选；
  - `openspec validate <change-id> --strict` 通过；
  - 全量测试、构建、lint 通过且有证据；
  - G1–G3 全部完成。

  归档后发现的问题另开 `fix-` change，不修改已归档的产物。

## 6. 注意事项（踩坑清单）
1. **命令已改名**：`/opsx:*` 命令在 OpenSpec 2.0 已移除，统一用 `/openspec-*` 技能。
2. **verify 不在默认 profile 里**：本仓库通过包装器使用仓库级配置来固定 profile。不要绕过包装器去运行别处安装的 openspec，尤其是 `openspec update`。
3. **不要手改生成或内置的文件**：
   - `.agents/skills/openspec-*` 与 `.claude/skills/openspec-*` 会被 `openspec update` 覆盖，而且不留备份；
   - `.claude/skills/superpowers/` 只能用 `.sdd/scripts/vendor.sh` 升级；
   - 需要定制时，只改 `openspec/config.yaml`、`openspec/schemas/team-sdd/`，或者新建不以 `openspec-` 开头的技能。
4. **归档只用 `/openspec-archive-change`**：直接运行 `openspec archive` CLI 不会触发 lifecycle 动作，门禁和收尾都会被跳过。
5. **不用 Native 执行方式**：Superpowers 的计划交接会给出 Subagent-driven 与 Native 两种执行方式，本仓库只用 Subagent-driven。选 Native 会跳过 verify、归档等后续环节。
6. **不写 `docs/superpowers/`**：不在其中写 spec 或 plan；brainstorming 的结论并入 proposal / design。
7. **评审读文件，不读摘要**：Agent 在文件里做出的决定，可能没有出现在对话总结中。
8. **需要首个提交**：新仓库至少要有一个提交，worktree 与 Superpowers 的辅助脚本才能工作。
9. **工具链排除目录**：tsconfig、测试 runner、lint、构建、格式化都必须排除 `.worktrees/`、`.superpowers/`、`.sdd/`、`.claude/`。
10. **同一 capability 的并行 change**：后归档的一方必须先合入最新的默认分支，按最新规格重写 MODIFIED delta，再重新校验。
11. **YAML 引号**：`openspec/config.yaml` 的 rules 每项都要加引号；未加引号且含「: 」的条目，会让整组规则失效。
12. **Windows 成员**：`.claude/skills/openspec-*` 是指向 `.agents/skills` 的符号链接，需要开启 git 的 `core.symlinks`（以及系统开发者模式）。
13. **自建技能命名**：不要与 Claude Code 内置技能重名（如 verify、code-review），也不要以 `openspec-` 开头。
14. **启动位置**：始终在仓库根目录或 worktree 根目录启动 `claude`。skills-directory 插件只从会话主工作目录的 `.claude/skills/` 加载。
15. **同名文件用完整路径**：基线文件与 OpenSpec 产物同名时（如 design.md），一律写完整路径。
16. **同名遮蔽**：如果你在用户级安装过同名的市场版 Superpowers，它会占着 `superpowers` 这个名字，内置版显示 `Not loaded`，会话里没有任何 Superpowers 技能（在项目里把市场版设为 false 也没用，Claude Code 2.1.212 实测）。用 `.sdd/scripts/claude.sh` 启动即可，它等价于 `claude --plugin-dir .claude/skills/superpowers`；`doctor.sh` 会检测并提示。
17. **恢复的会话没有 `openspec` 命令**：用 `claude --continue` / `--resume` 恢复的会话拿不到 SessionStart 钩子注入的 PATH（Claude Code 2.1.212 实测）。新开会话，或用 `.sdd/scripts/claude.sh --continue` 恢复，或直接运行 `.sdd/bin/openspec`。
18. **不要照着 `plugin list` 的误报去装市场版**：它会提示 `run claude plugin install superpowers@claude-plugins-official --scope project`，照做会装上同名插件遮蔽内置版。
19. **没有 `superpowers:*` 技能时要停下**：Agent 不得改为读取 `.claude/skills/superpowers/.../SKILL.md` 照着做，也不得自行安装；应请用户用 `.sdd/scripts/claude.sh` 重启会话。读文件代替技能，会漏掉技能的加载机制与辅助脚本，而且事后才披露的做法等于违背事前的承诺（端到端演练中出现过）。
20. **会话必须在 worktree 根目录启动**：在主检出目录启动会话后，不要靠对话里的 `cd` 进入 worktree 继续，那不会改变会话的项目根目录，也不一定在后续命令里保持。退出，`cd .worktrees/<change-id>`，再启动（演练中出现过）。

## 7. 维护
- 版本固定在 `.sdd/versions.env`。升级 OpenSpec 或 Superpowers 只能由维护人运行 `vendor.sh` 完成，并经 PR 评审。
- `team-sdd` 是 spec-driven 的快照。如果要吸收新版内置模板，重新 fork 到新名字，再把差异移植过来。
- 升级 Superpowers 之前，先用一个演练 change 走一遍 propose → apply，确认计划位置、执行方式、worktree 目录这些行为没变。
- 修改本标准走 PR；涉及格式的修改要同步模板与 rules。
