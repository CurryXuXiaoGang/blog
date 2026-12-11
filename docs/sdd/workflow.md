# SDD 操作手册

本仓库用「OpenSpec 管规格 + Superpowers 管执行」的流程开发。规格与流程以 OpenSpec 为唯一真相源，写代码的纪律（计划、TDD、子代理、收尾）由 Superpowers 保证。

- 流程与产物格式的硬性标准：[sdd-standard.md](sdd-standard.md)
- 项目基线索引：[../baseline/README.md](../baseline/README.md)
- 下文的示例用博客场景：给文章页加一个「预计阅读时长」，change-id 为 `add-reading-time`。

## 1. 成员上手

1. `git clone` 本仓库。
2. 在**仓库根目录**运行 `claude`，信任该目录。完成。

不需要安装 OpenSpec 或 Superpowers，它们都在仓库里。唯一的前提是本机有 **Node >= 22.20**：

- 用 nvm、fnm 或 volta 管理 Node 的话，`.sdd/bin/openspec` 会自动找到满足要求的版本，不必切换默认版本。
- 找不到时它会给出清晰的报错和修复命令，例如 `nvm install 24`。也可以用环境变量 `OPENSPEC_NODE=/path/to/node` 指定。

可选：
- 运行 `.sdd/scripts/doctor.sh` 做环境自检，失败项会附带修复命令。
- 想在普通终端里直接敲 `openspec`：安装 direnv，在仓库根目录执行 `direnv allow`（仓库里的 `.envrc` 会把 `.sdd/bin` 加进 PATH）。Claude 会话里不需要，钩子已经处理好了。
- Windows 成员：需要 Git for Windows（钩子用 bash），并开启 git 的 `core.symlinks`（以及系统的开发者模式），因为 `.claude/skills/openspec-*` 是符号链接。

> 如果你在用户级装过市场版 Superpowers，会话里可能没有 `superpowers:*` 技能。请改用 `.sdd/scripts/claude.sh` 启动，原因见「故障排查」。

## 2. 一个 change 的完整生命周期

一个 change 对应一个分支、一个 worktree、一个 PR。下面每一步都写了命令、你要做什么、产物和门禁。

### 2.1 开工

```bash
.sdd/scripts/new-change.sh add-reading-time
cd .worktrees/add-reading-time && claude
```

- 脚本会检查命名（以 add / update / remove / refactor / fix / chore 开头的小写 kebab-case，不超过 48 字符）、要求主检出目录工作区干净，然后创建 worktree `.worktrees/add-reading-time` 和分支 `feature/add-reading-time`。
- **产物**：worktree 与分支。**门禁**：无。
- 之后这个 change 的所有工作都在这个 worktree 的会话里进行。**一定要先 `cd` 进 worktree 再启动 `claude`**：在主检出目录启动的会话，Agent 会按 lifecycle 守卫停下来要求你重启，不会靠对话里的 `cd` 绕过。

### 2.2 探索（可选）

```text
/openspec-explore
```

需求还模糊时，和 Agent 一起追问澄清。结论会并入后面的 proposal 和 design，不会单独写文档，也不会生成 `docs/superpowers/` 下的任何文件。

### 2.3 提案

```text
/openspec-propose add-reading-time 文章页在标题下方显示预计阅读时长，按每分钟 300 字估算
```

1. Agent 生成 proposal、specs、design、tasks 四件套。
2. **你要做的**：逐个打开这四个文件阅读，重点看三处：
   - design.md 里标注「Agent 自定」的决定；
   - design.md 的 Baseline Compliance 表里每一处偏离；
   - specs 里的 Scenario 是否可观察、可测、含边界。
3. 满意后回复同意，Agent 调用 writing-plans 生成 `plan.md`。
4. **你要做的**：直接阅读 `plan.md`，不要只看对话摘要。
5. 确认后提交：

```bash
git add openspec/changes/add-reading-time
git commit -m "docs(spec): approve add-reading-time"
```

- **产物**：`openspec/changes/add-reading-time/` 下的 `.openspec.yaml`（含 `x-baseline-rev`）、`proposal.md`、`specs/`、`design.md`、`tasks.md`、`plan.md`。
- **门禁 G1**：未提交的规划不得进入 apply。

### 2.4 实施

```text
/clear
/openspec-apply-change add-reading-time
```

- 先 `/clear` 腾出上下文。Agent 以 `plan.md` 为依据，用 subagent-driven-development 逐个 Task 执行，每个 Task 走 TDD（先写失败测试，再写最小实现）。
- 实施前，`gate-apply` 会检查规划已提交、基线没有漂移。基线在规划之后改过，它会列出变化并问你是否先修订规划。
- 中断后重新运行**同一条命令**，会从已有进度继续。
- 如果 Agent 发现规格缺口，它会暂停；用 `/openspec-update-change add-reading-time` 修正产物后再继续。
- **产物**：代码与测试、tasks.md 的勾选、`verification.md` 的「Implementation Evidence」。
- 全部完成后，Agent 会提示你执行下一步的 `/clear`。

### 2.5 验证

```text
/clear
/openspec-verify-change add-reading-time
```

- 必须在新上下文里做，避免实施时的先入为主。
- **你要做的**：
  1. 处理 CRITICAL 和 WARNING。需要修复时，用 systematic-debugging 加 TDD。
  2. 确认 Agent 把完整结论追加到了 `verification.md` 的「OpenSpec Verify」，并把对照基线的核对写进了「Baseline Compliance」。
  3. 关键功能完成人工验收，把验收人、时间、步骤、结论写进「Human Acceptance」。
- **门禁 G2**：最新一次 verify 的 CRITICAL = 0；Baseline Compliance 无未批准的偏离。

### 2.6 归档收尾

```text
/openspec-archive-change add-reading-time
```

- **只用这条技能**，不要直接运行 `openspec archive`：CLI 不会触发 lifecycle 动作，门禁和收尾都会被跳过。
- 归档前，`gate-archive` 检查：tasks 全部勾选、CRITICAL = 0、工作区干净、分支已包含最新的 `main`。任一项不满足它会停下并逐条报告。
- 归档成功后，specs 同步到 `openspec/specs/`，然后自动进入 finishing-a-development-branch：重跑全量测试，让你选择本地合并或推送并创建 PR，然后清理 worktree。
- 完成后退出这个会话（worktree 目录可能已被删除）。**门禁 G3**：归档成功，已合并或已建 PR。

## 3. 评审清单

### G1 规划评审（提案结束时）

- [ ] proposal：Why 真实；Non-goals 明确；Impact 逐项回答，没有影响写「无」；全文不超过 500 字
- [ ] specs：可观察、可测、含边界；没有实现细节；每条需求至少 2 个 Scenario；MODIFIED 完整复制了原需求；新能力的 delta 有 `## Purpose`（至少 50 个字符）
- [ ] design：逐条确认「Agent 自定」的决定；Baseline Compliance 中的偏离已由该基线的维护人批准；Test Strategy 覆盖全部 Scenario
- [ ] tasks：切片合理，每条有 Req 与 Verify；测试没有堆在最后一组
- [ ] plan：覆盖表完整（tasks.md 每条都有对应 Task）；每个 Task 有 RED / GREEN / Verify；没有大段代码；Execution 是 subagent-driven-development

### G2 验证评审（验证结束时）

- [ ] 证据完整：命令、输出摘要、commit SHA 都在 `verification.md` 里，子 Agent 的自述不算证据
- [ ] 最新一次 OpenSpec Verify 的 CRITICAL = 0，WARNING 都已处理或写明理由
- [ ] Baseline Compliance 无未批准的偏离
- [ ] 关键功能有人工验收记录，关键代码经过人工 review

## 4. 常见情况

| 情况 | 怎么做 |
|---|---|
| 需求中途变化 | `/openspec-update-change <id>`，修正产物并保持它们彼此一致；已提交过的规划，改完要重新过 G1 |
| change 太大 | 超过 tasks 15 条、plan 10 个 Task 或涉及 3 个 capability 就拆分，一个 change 只解决一个可独立验收的问题 |
| 并行 change 改同一个 capability | 后归档的一方先合入最新的 `main`，按最新规格重写 MODIFIED delta，再重新校验 |
| 放弃 change | 不归档。确认没有需要保留的内容后：`git worktree remove .worktrees/<id>`，再 `git branch -D feature/<id>` |
| 纯工程变更（无可观察行为变化） | 在 `.openspec.yaml` 里声明 `skip_specs: true`，并在 Why 中说明原因 |
| 紧急修复 | 仍然走 `fix-` 开头的 change，design 可以精简，但 Decisions、Baseline Compliance、Test Strategy 不能省 |
| 一个人并行多个 change | 每个 change 一个 worktree、一个会话，互不干扰 |
| 修改基线 | 在同一分支修改基线文件，由该基线的维护人评审，走 PR；合并后，进行中的 change 在 apply 前会对比 `x-baseline-rev` |
| 归档后发现问题 | 另开 `fix-` change，不修改已归档的产物 |

## 5. 维护与升级（仅维护人）

升级 OpenSpec 或 Superpowers 只能用脚本，并经 PR 评审，不要手改 `.sdd/vendor/` 与 `.claude/skills/superpowers/`：

```bash
.sdd/scripts/vendor.sh openspec 2.4.0       # 升级内置 OpenSpec CLI，并刷新生成的技能
.sdd/scripts/vendor.sh superpowers v7.1.0    # 升级内置 Superpowers
```

脚本会依次完成：下载与校验、替换内置目录、更新 `.sdd/versions.env` 与 `.sdd/VENDORED.md`、用包装器运行 `openspec update` 刷新技能、跑 doctor 与 check，最后打印 diff 摘要。

- **schema**：`team-sdd` 是 spec-driven 的快照。想吸收新版内置模板，重新 fork 到新名字（`.sdd/bin/openspec schema fork spec-driven team-sdd-v2`），再把差异移植过来。
- **升级 Superpowers 之前**：先用一个演练 change 走一遍 propose → apply，确认 plan 的保存位置、执行方式、worktree 目录这些行为没变。
- **修改 sdd-standard**：走 PR；涉及格式的修改要同步模板与 rules。

## 6. 故障排查

| 现象 | 原因与处理 |
|---|---|
| 会话里没有 `superpowers:*` 技能；`claude plugin list` 显示 `superpowers@skills-dir: Not loaded — the name "superpowers" is already taken…` | 你在用户级装过同名的市场版 Superpowers，它占着这个名字（Claude Code 2.1.212 实测：在项目里把它设为 false 也没用）。用 `.sdd/scripts/claude.sh` 启动，它等价于 `claude --plugin-dir .claude/skills/superpowers`，优先级更高。也可以在用户级卸载那个市场版 |
| 其他原因导致 Superpowers 没加载 | 目录未信任；没有在仓库根目录或 worktree 根目录启动；被托管设置禁止（`/status` 里看 `Setting sources` 是否含 Enterprise managed settings） |
| `openspec` 命令找不到 | 最常见的原因：这是用 `claude --continue` / `--resume` 恢复的会话。恢复的会话拿不到 SessionStart 钩子注入的 PATH（Claude Code 2.1.212 实测，钩子运行了，但环境写进了新会话 ID 的目录，Bash 工具读的是原会话 ID 的目录）。新开一个会话即可；要恢复旧会话就用 `.sdd/scripts/claude.sh --continue`，它会先把 `.sdd/bin` 放进 PATH。随时可以直接运行 `.sdd/bin/openspec`。其他原因：钩子被禁用或 `CLAUDE_ENV_FILE` 不可用 |
| `claude plugin list` 提示 `Plugin "superpowers" is enabled in project settings but isn't installed — run claude plugin install superpowers@claude-plugins-official --scope project` | 这是 2.1.212 对项目设置里 `false` 条目的**误报**，**不要照做**：那条命令会装上一份同名市场版，反而遮蔽内置的 Superpowers。忽略即可 |
| 提示需要 Node >= 22.20 | `nvm install 24`（或 fnm / volta 的等价命令）；或设置 `OPENSPEC_NODE` |
| `/openspec-verify-change` 不存在 | 检查仓库级 profile：`.sdd/bin/openspec config list` 的 workflows 应包含 verify；缺失就不要绕过包装器去用别处的 openspec |
| lifecycle 没触发 | 运行 `.sdd/bin/openspec lifecycle actions` 确认配置；确认没有误用 CLI（`openspec new change`、`openspec archive` 都不会触发动作，要用技能） |
| plan 写到了 `docs/superpowers/` | 检查 CLAUDE.md 的硬性规则 2 与 schema 的 plan 产物指令；删掉误写的文件，让 Agent 重新生成到 change 目录 |
| Agent 说「当前会话在 main 的仓库根目录」并拒绝创建 change | 会话是在主检出目录启动的。退出，`cd .worktrees/<change-id>`，再启动 `claude`（没有 Superpowers 技能时用 `.sdd/scripts/claude.sh`） |
| Agent 在 plan 或 apply 前说调不出 `superpowers:*` 技能，要你重启 | 照做：用 `.sdd/scripts/claude.sh` 重启后让它重试。它不应该读 SKILL.md 文件来代替，也不应该自行安装 |
| `gate-apply` 拦住 apply，提示占位符未替换或测试命令是 TBD | 基线还没回填。先做启动类 change（如 `chore-bootstrap-site`）回填 `arch.md`，再用 `/openspec-update-change <id>` 把 plan 里的占位符换成真实路径与命令，重新过 G1 |
| Superpowers 辅助脚本报错 | 仓库没有提交，或路径问题。至少要有一个提交 |
| Windows 下技能链接失效 | 开启 git 的 `core.symlinks`，并打开系统的开发者模式，然后重新 checkout |
| `validate --all --strict` 在归档后失败，提示 Purpose 是占位符或太短 | 新能力的 delta 漏了 `## Purpose` 或不足 50 个字符。直接编辑 `openspec/specs/<capability>/spec.md` 的 Purpose 补全 |
| `openspec update` 想把技能切到全局 | 选 Keep in this project。`openspec/config.yaml` 里已有 `skillsScope: project`，正常不会再问 |

## 7. 建议的首批 change

当前三份基线（prod / arch / design）都是 v0.1 草案，技术栈是 TBD。建议先做两件事：

1. 请各基线的维护人把骨架补到可用，至少把 `docs/baseline/prod.md` 的能力地图填出来。
2. 第一个 change 做项目启动，建议命名 `chore-bootstrap-site`（change-id 必须以 add / update / remove / refactor / fix / chore 之一开头）：确定技术栈、搭工程骨架与测试框架、配置 CI，并**回填** `docs/baseline/arch.md` 的「常用命令」。这些命令补全之前，apply 与 verify 阶段没有可执行的「绿灯」标准。

之后可以按能力逐个推进，例如：`add-post-content` → `add-post-listing` → `add-post-reading` → `add-feeds` → `add-seo-metadata`（仅为建议，以 prod.md 的能力地图为准）。
