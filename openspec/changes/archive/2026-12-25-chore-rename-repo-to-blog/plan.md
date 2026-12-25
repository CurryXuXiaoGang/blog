# 仓库改名为 blog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development。步骤用 `- [ ]` 跟踪。

**Goal:** 部署脚本信任新仓库 `CurryXuXiaoGang/blog`，补记一条人工验收，为 `tokens.css` 附 Apache 2.0 全文。

**Spec:** openspec/changes/chore-rename-repo-to-blog/（`skip_specs: true`，以 proposal.md 与 design.md 为准）

**Execution:** superpowers:subagent-driven-development

**Tech Stack:** bash 部署脚本、`deploy/tests/run.sh`（假 `aws` / `gh`）、Markdown。

## Global Constraints

- arch.md §2：「**绿灯 = `make check` 通过。**」
- sdd-standard：「每个 plan Task 都按 RED → GREEN → 重构推进……纯配置、纯文档、纯样式微调可以例外，但必须在 plan 中写明原因和替代的验证方式。」
- sdd-standard：「**证据**：命令 + 输出摘要 + commit SHA，写入 verification.md。」
- proposal Non-goals：「不改 AWS 栈名与资源名、域名、页面站名、`tokens.css` 归属声明；不做网站拆分。」
- design Non-Goals：「本 change 不改 AWS 与 GitHub 设置。」不运行 `ci-role`，不批准发布，不推送。
- design D7：README.md、CLAUDE.md、`openspec/config.yaml`、`prod.md` 里的项目名 `curryxu` 保持不变；`curryxu-blog-*` 是资源名，不改。
- `apps/web/**` 无任何改动（改了会触发发布）。
- 提交用 Conventional Commits；不写邮箱、AWS 账号 ID、密钥，不放新旧提交号对照表。

## Review Focus

- README 里可复制执行的命令（`gh secret set … --repo`、`gh api …`）仍指向旧仓库：会写到旧仓库。应全部指向 `blog`（Task 1 的 `git grep`）。
- 把资源名 `curryxu-blog-*`、域名一起替换掉：会新建栈或断站。diff 里只应出现仓库引用的变化（Task 1 的 diff 检查）。
- 取不到仓库 ID 时仍部署出错误的 `sub`：应非 0 且不部署（用例 47）。
- 许可全文与官方文本不一致：应逐字一致（Task 2 的 `shasum`）。
- 读者误以为整个仓库是 Apache 2.0：`LICENSES/README.md` 应写明只适用于 `tokens.css`（Task 2）。

---

### Task 1: CI 角色信任仓库 blog

**OpenSpec 任务：** 1.1、1.2、1.3
**Requirement / Scenario：** 无（`skip_specs`）；design Goals：`sub` 为 `repo:CurryXuXiaoGang@363370841/blog@1510359029:environment:production`

**Files:**
- Test: `deploy/tests/run.sh`（用例 46、47）
- Modify: `deploy/ci-role.sh`、`deploy/README.md`

**Interfaces:** 假 `gh` 的响应文件名为请求路径把 `/` 换成 `__`：`repos__CurryXuXiaoGang__blog`。

- [ ] **Step 1 (RED):** 用例 46 的响应文件改为 `repos__CurryXuXiaoGang__blog`，内容 `{"owner":{"id":363370841},"id":1510359029}`；断言 `GitHubSubject=repo:CurryXuXiaoGang@363370841/blog@1510359029:environment:production`。用例 47 的响应文件与 `.rc` 文件同样改名为 `repos__CurryXuXiaoGang__blog`。
- [ ] **Step 2:** `bash deploy/tests/run.sh`。预期：非 0，只有用例 46 失败（脚本仍请求 `repos/CurryXuXiaoGang/curryxu`，假 `gh` 严格模式退出 99）。用例 47 此时仍通过：它只要求非 0 且不部署，假 `gh` 缺响应文件同样满足；如实记录，不为见红改弱或加料。
- [ ] **Step 3 (GREEN):** `deploy/ci-role.sh`：`gh api repos/CurryXuXiaoGang/blog`，报错文案同改，`GITHUB_SUBJECT="repo:CurryXuXiaoGang@${OWNER_ID}/blog@${REPO_ID}:environment:production"`；按 design D4 在「改名或转让不会让信任漂移」那段注释补一句「改名后须重跑本脚本，`sub` 里含仓库名且整串匹配」。
- [ ] **Step 4:** `bash deploy/tests/run.sh`。预期：退出码 0，无「失败」行。
- [ ] **Step 5（文档，TDD 例外：纯文档，用 `git grep` 与 diff 代替）:** `deploy/README.md`：`gh api` 路径、`sub` 示例两处、`gh secret set --repo` 两处改为 `blog`。排错一节「（只改仓库名不影响，数字 ID 不变）」按 design D3 更正：`sub` 含仓库名并整串匹配，仓库改名后同样要重跑 `deploy/deploy.sh ci-role`。同节其他写到「改名或转让后信任不会漂移」的句子若会让人以为改名后不用重跑，一并补明。
- [ ] **Step 6:** `git grep -nE 'CurryXuXiaoGang[^ ]*curryxu' -- deploy` 预期无输出（退出码 1）；`git diff -- deploy` 里没有 `curryxu-blog-` 或 `blog.curryxu.com` 的改动。
- [ ] **Step 7:** `git commit`：`fix(deploy): CI 角色的仓库名改为 blog`。

### Task 2: tokens.css 的 Apache 2.0 全文

**OpenSpec 任务：** 2.2（design D6，owner 已批准）
**Requirement / Scenario：** 无

**Files:**
- Create: `LICENSES/Apache-2.0.txt`、`LICENSES/README.md`

TDD 例外：纯文档，用校验和与 `git diff` 代替。

- [ ] **Step 1:** 在新建的空临时目录里下载 `https://www.apache.org/licenses/LICENSE-2.0.txt`，原样复制为 `LICENSES/Apache-2.0.txt`（不改空白、不填版权占位）。
- [ ] **Step 2:** `shasum -a 256 LICENSES/Apache-2.0.txt` 预期 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`。
- [ ] **Step 3:** 写 `LICENSES/README.md`（简体中文）：`Apache-2.0.txt` 只适用于 `apps/web/src/styles/tokens.css`（token schema 沿用 `CurryXuXiaoGang/open-design`）；仓库其余部分按根目录 MIT `LICENSE`。
- [ ] **Step 4:** `git status --porcelain -- apps/web` 预期无输出。
- [ ] **Step 5:** `git commit`：`docs: 附 tokens.css 适用的 Apache 2.0 全文`。

### Task 3: 补记 fix-agreement-hint 的人工验收

**OpenSpec 任务：** 2.1（design D5）
**Requirement / Scenario：** 无

**Files:**
- Modify: `openspec/changes/archive/2026-12-24-fix-agreement-hint/verification.md`（只改 Human Acceptance 的「时间」「结论」两行）

TDD 例外：纯记录，用 diff 代替。

- [ ] **Step 1:** 两行的「待补记……」换成 design D5 拟写的时间与结论文字，逐字照抄；「结论」行后半句「复测不通过时，回到 design.md D6 调整滚动策略，另开 `fix-` change。」保留。不改步骤和段落说明。
- [ ] **Step 2:** `git diff --stat` 只含该文件，`git diff` 只有两行变化。
- [ ] **Step 3:** `git commit`：`docs(spec): 补记 fix-agreement-hint 的人工验收`。

## tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1、1.2、1.3 | Task 1 |
| 2.1 | Task 3 |
| 2.2 | Task 2 |
