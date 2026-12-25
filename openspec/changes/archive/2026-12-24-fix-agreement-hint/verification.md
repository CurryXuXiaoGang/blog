# Verification: fix-agreement-hint

## Implementation Evidence

时间：2026-12-24（Asia/Shanghai）。验证所在提交：`8f403bb`（分支 `feature/fix-agreement-hint`，基于 `main` 的 `20a723e`；本节自身的提交不在被验证的范围内）。没有对 AWS 做任何调用，没有访问线上认证服务。

### 提交

| 提交 | 说明 |
|---|---|
| `9fff3a2` | docs(spec): plan fix-agreement-hint |
| `98fd059` | docs(spec): approve fix-agreement-hint（G1，owner 2026-12-23 全部接受 D1 至 D8） |
| `96af1d2` | Task 1：「获取验证码」未勾选时提示显示在按钮下方（含提交路径的最小接线，Ruling R1） |
| `ccae77b` | Task 2：提交路径提示留在勾选行，先后点击两个按钮、勾选后立即消失 |
| `88d0a3b` | Task 3：勾选框错误边框（`--danger`） |
| `ba645db` | Task 4：渲染后聚焦并滚动，尊重减少动效 |
| `3cf5dc4` | Task 4 修复：e2e 读 `scrollY` 前先等滚动发生 |
| `4a48041` | Task 5：键盘、对比度、320px 的 e2e 守卫 |
| `23ac98b` | 终审后修复：删除不可达的 `case 'agreed'`，整理注释，收紧样式守卫的正则 |
| `288427c` | 截图复核后修复：`scroll-margin-block`，使滚动后红框完整可见（e2e 先红：红框只有 81.7% 在视口内） |
| `8f403bb` | 测试命名：读屏与键盘两个 Scenario 各有一个以 Scenario 名命名的测试 |

代码与测试改动统计（`git diff --stat 20a723e..HEAD -- apps`）：10 个文件，+564 / −37（含测试；原写 +501，2026-12-24 verify 实测为 +564，已更正）。生产代码只有 `RegisterForm.tsx`、`account-form.module.css`、`validation.ts`、`actions/send-code.ts` 四个文件；没有新增依赖。

### 命令与结果（均在 `8f403bb` 上运行）

| 命令 | 输出摘要 |
|---|---|
| `make check` | 退出码 0：`Contract check PASSED`；ruff `All checks passed!`、`48 files already formatted`；mypy `no issues found in 48 source files`；后端 `77 passed`；前端 vitest `Test Files 55 passed (55)`、`Tests 555 passed (555)`；eslint、prettier、`tsc --noEmit` 无输出；`docker build` 的 `curryxu-api:local`、`curryxu-web:local` 构建成功；`deploy-check`：`测试结果：通过 61 / 失败 0`、`deploy-check 通过` |
| `make e2e` | 退出码 0：`Running 157 tests using 1 worker`，`157 passed (51.4s)`（输出里的 `account_delete_failed` 日志来自既有的「注销失败」用例，是预期的） |
| `openspec validate fix-agreement-hint --strict` | `Change 'fix-agreement-hint' is valid` |
| `.sdd/scripts/check.sh` | `Totals: 5 passed, 0 failed`（当前规格与本 change）、`Totals: 9 passed, 0 failed`（已归档）、`规格校验全部通过` |
| `docker run --rm -v <worktree>:<worktree>:ro -v <主仓库>/.git:<主仓库>/.git:ro -w <worktree> zricethezav/gitleaks:v8.30.1 git . --config .gitleaks.toml --redact --no-banner`（与 `.github/workflows/ci.yml:92` 同一调用，本机没有 gitleaks） | `282 commits scanned.`、`no leaks found`（扫描到 `8f403bb`，不含本文件的提交） |

两次说明：
- 实施中途，控制器在 `apps/web/e2e/` 里临时放了一个截图用例，恰好被当时正在跑的 `make check` 的 prettier 步骤扫到，那次运行因此失败（`[warn] e2e/zz-agreement-screenshots.spec.ts`，`make: *** [lint] Error 1`）。这不是代码问题；文件已删除，之后的 `make check` 全部重跑并通过。截图用例用完即删，没有提交。
- 更早的几轮全量验证（`23ac98b`、`288427c`）都通过，但随后又有提交，以上表格只保留最终树 `8f403bb` 的结果。

### 截图（Playwright，Chromium，375 × 480，浅色；拍于 `288427c`，其后只有测试改动）

- `.superpowers/reports/fix-agreement-hint-375x480-get-code.png`：没勾选点「获取验证码」后，提示在按钮行正下方，勾选框的红框完整，与提示同屏。
- `.superpowers/reports/fix-agreement-hint-375x480-submit.png`：没勾选点「注册并登录」后，勾选框红框完整，提示在其下方、按钮之上。

### Scenario → 测试覆盖表

| Scenario | 自动化测试 |
|---|---|
| 注册须同意协议 / 未勾选时请求验证码 | `RegisterForm.test.tsx` describe「注册须同意协议 / 未勾选时请求验证码」；`e2e/register.spec.ts`「注册须同意协议 / 未勾选时请求验证码」（提示上边缘与按钮行下边缘相距 0 至 40px、`main` 内只有一个 alert） |
| 注册须同意协议 / 未勾选时提交注册 | `RegisterForm.test.tsx` describe「注册须同意协议 / 未勾选时提交注册」 |
| 注册须同意协议 / 勾选框错误态的外观 | `e2e/register.spec.ts`「注册须同意协议 / 勾选框错误态的外观」（浅色与深色的边框与提示文字颜色）、「…（提交时边框不遮挡提示）」；`src/styles/form-style.test.ts` 样式守卫 |
| 注册须同意协议 / 勾选后错误态与提示消失 | `RegisterForm.test.tsx` describe「注册须同意协议 / 勾选后错误态与提示消失」 |
| 注册须同意协议 / 先后点击两个按钮时提示只在最后一处 | `RegisterForm.test.tsx` describe「注册须同意协议 / 先后点击两个按钮时提示只在最后一处」 |
| 注册须同意协议 / 注册成功后记录协议版本 | 既有：`e2e/register.spec.ts`「注册须同意协议 / 注册成功后记录协议版本」，`consent.test.ts`、`register.test.ts` |
| 注册须同意协议 / 记录失败不影响注册 | 既有：`actions/register.test.ts` describe、`actions/consent.test.ts` |
| 协议提示在小屏上可见 / 手机视口下请求验证码的提示可见 | `e2e/register.spec.ts` describe「协议提示在小屏上可见」下的「手机视口下请求验证码的提示可见」（375 × 480，先断言点击前复选框下边缘在视口之外；提示、复选框、红框都 `toBeInViewport({ ratio: 1 })`） |
| 协议提示在小屏上可见 / 手机视口下提交注册时复选框可见 | 同 describe 的「手机视口下提交注册时复选框可见」 |
| 协议提示在小屏上可见 / 减少动效偏好下滚动不带动画 | `RegisterForm.test.tsx` describe「协议提示在小屏上可见 / 减少动效偏好下滚动不带动画」（`behavior` 为 `auto` / `smooth`，调用时提示已在 DOM 中）；`e2e/register.spec.ts` 同 describe 的「减少动效偏好下滚动不带动画」 |
| 协议提示在小屏上可见 / 320px 宽度下错误态没有横向滚动条 | `e2e/responsive.spec.ts`「协议提示在小屏上可见 / 320px 宽度下错误态没有横向滚动条」 |
| 协议提示可被读屏读到 / 提示被读屏朗读并关联到复选框 | `RegisterForm.test.tsx` describe「协议提示可被读屏读到 / 提示被读屏朗读并关联到复选框」（两个按钮各一条）；`e2e/register.spec.ts`「未勾选时请求验证码」里的 `main` alert 计数 |
| 协议提示可被读屏读到 / 只用键盘处理未勾选的提示 | `e2e/keyboard.spec.ts`「协议提示可被读屏读到 / 只用键盘处理未勾选的提示」 |
| 协议提示可被读屏读到 / 浅色外观下错误态的对比度 | `e2e/a11y.spec.ts`「协议提示可被读屏读到 / 浅色外观下错误态的对比度」（axe，对比度规则已运行） |
| 协议提示可被读屏读到 / 深色外观下错误态的对比度 | `e2e/a11y.spec.ts`「协议提示可被读屏读到 / 深色外观下错误态的对比度」 |

先红后绿的证据（各 Task 报告，保存在 git 忽略的 `.superpowers/sdd/plan/` 下，要点如下）：Task 1 组件 2 个用例先红（找不到 `#agreement-hint`）、e2e 先红（`main` 内 alert 数为 0）；Task 2 清除类用例先红 2 个；Task 3 样式守卫与外观 e2e 先红（颜色不符）；Task 4 组件 4 个用例先红（`scrollIntoView` 未被调用、`focus` 未带 `preventScroll`），其 e2e 为回归守卫，按 design.md D8 预期实现前就通过；复核后修复的红框裁切 e2e 先红（`ratio` 0.8173828125）后绿。Task 5 与读屏、键盘命名测试是对已实现行为的回归守卫（plan.md 已写明例外）。

### 基线自检（design.md Baseline Compliance 逐行，在最终树上）

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §1 技术栈 | `git diff 20a723e..HEAD --stat` 无 `package.json`、`pnpm-lock.yaml`、`uv.lock` 变化 | 符合 |
| arch.md §2 绿灯 | 上表 `make check`、`make e2e` 退出码 0 | 符合 |
| arch.md §3 前端结构 | 改动在 `features/account/`，复用 `components/form/FormAlert`，未改共享组件；无 `fetch` | 符合 |
| arch.md §3 接口约定、OpenAPI | `make check` 的 `Contract check PASSED` | 符合 |
| arch.md §4 TypeScript | `tsc --noEmit`、`eslint .`（含 `jsx-a11y`、`react-hooks`）无输出；终审确认无 `any`；注释按「为什么」整理（唯一遗留：新键盘用例里 `// code input`、`// get-code button` 两行，与该文件既有风格一致） | 符合，一处细小遗留 |
| arch.md §4 日志与脱敏 | 没有新增日志 | 符合 |
| arch.md §5 测试分层与可追溯 | 见上表；15 个 Scenario 都有名称含 Requirement 或 Scenario 的自动化测试 | 符合 |
| arch.md §7、§8、§9、§10 | 令牌与 Cookie 逻辑未动；发布与回滚见 Workflow follow-up；没有新增目录；无迁移、契约、基础设施、成本、依赖变化 | 符合 |
| design.md §2 令牌 | `src/styles` 契约测试（`no-hardcoded-values`、`tokens`、`form-style`）在 `make check` 中通过；只用 `--danger`、`--radius-md`、`--space-*` | 符合 |
| design.md §2.4 对比度 | `e2e/a11y.spec.ts` 浅色与深色错误态 axe 通过（对比度规则已运行） | 符合 |
| design.md §5 输入框、提示条 | 错误边框用 `danger`，提示用图标加文字的提示条，`aria-describedby` 与 `aria-invalid` 关联，就地显示 | 符合 |
| design.md §6、§7 | 键盘用例通过、焦点环不被覆盖（错误态用边框，不用 outline）、alert 通知读屏、`prefers-reduced-motion` 有组件与 e2e 用例、状态不只靠颜色（图标加文字） | 符合 |
| design.md §8 响应式 | 320px 无横向滚动条（e2e 通过）；375 × 480 视口内可见（e2e 通过，截图复核） | 符合 |
| design.md §9 文案 | 文案未变，收敛为 `AGREEMENT_REQUIRED_MESSAGE` | 符合 |
| prod.md §4 BR-8、BR-9 | 没有新增个人数据与日志 | 符合 |
| prod.md §8 AC-1 至 AC-6 | 不适用，理由见 design.md | 不适用 |

没有偏离基线。

## OpenSpec Verify

时间：2026-12-24（Asia/Shanghai）。验证所在提交：`e01916a`（代码止于 `8f403bb`；`git diff --stat 8f403bb HEAD` 只有本 change 目录下的 tasks.md 与 verification.md）。**新上下文：是**——验证者没有参与规划与实现，只读了 proposal、specs、design、tasks、plan、apply 报告与代码，命令与探针都由验证者亲自运行。没有对 AWS 做任何调用，没有访问线上认证服务，没有 push、开 PR 或 archive。

### 与 main 的关系

`git fetch origin` 后 `origin/main` 为 `20a723e`，`git merge-base HEAD origin/main` 也是 `20a723e`，`git rev-list --count HEAD..origin/main` 为 0：本分支包含最新 origin/main，没有落后。

### 重跑的命令（在 `e01916a` 上）

| 命令 | 输出摘要 |
|---|---|
| `make check` | 退出码 0：`Contract check PASSED`；ruff `All checks passed!`、`48 files already formatted`；eslint、prettier、`tsc --noEmit` 无输出；mypy `no issues found in 48 source files`；后端 `77 passed`；vitest `Test Files 55 passed (55)`、`Tests 555 passed (555)`；`next build` 与两个 `docker build` 成功；`deploy-check`：`测试结果：通过 61 / 失败 0`、`deploy-check 通过`（`deploy/tests/run.sh` 已含在其中，没有单独再跑） |
| `make e2e` | 退出码 0：`157 passed (51.7s)`（日志中的 `account_delete_failed` 来自既有「注销失败」用例，是预期的） |
| `openspec validate fix-agreement-hint --strict` | `Change 'fix-agreement-hint' is valid` |
| `.sdd/scripts/check.sh` | `Totals: 5 passed, 0 failed`（当前规格与本 change）、`Totals: 9 passed, 0 failed`（已归档）、`规格校验全部通过` |
| gitleaks（本机没有二进制；与 `.github/workflows/ci.yml:92` 同一调用：`docker run --rm`，挂载工作树与主仓库 `.git`（只读），`zricethezav/gitleaks:v8.30.1 git . --config .gitleaks.toml --redact --no-banner`） | `283 commits scanned.`、`no leaks found`（扫描到 `e01916a`） |

### 重点核对（用户点名的几项）

| 项 | 结论 | 证据 |
|---|---|---|
| 未勾选点「获取验证码」：提示在该按钮下方 | 通过 | 组件测试（`RegisterForm.test.tsx:152-173`）：提示是按钮所在行的下一个兄弟元素；e2e（`register.spec.ts:125`）：提示上边缘与按钮下边缘相距 0 至 40px、`main` 内只有 1 个 alert；探针实测相距 20px |
| 勾选行标红 | 通过 | e2e（`register.spec.ts:335`）：浅色边框 `rgb(239, 68, 68)`（#EF4444）、提示文字 `rgb(185, 28, 28)`（#B91C1C），深色两者都是 `rgb(248, 113, 113)`（#F87171）；样式守卫 `form-style.test.ts:55` |
| 滚动到勾选框，尊重减少动效 | 通过 | `RegisterForm.tsx:81-88`；组件测试（`RegisterForm.test.tsx:817-865`）：减少动效时 `behavior: 'auto'`，否则 `'smooth'`，`block: 'nearest'`，调用时提示已在 DOM，`focus({ preventScroll: true })`；e2e 375 × 480：点击前复选框下边缘 > 480，点击后提示、复选框、红框都 `toBeInViewport({ ratio: 1 })`；**变异检查**：临时把 `behavior` 强制为 `'smooth'` 后，e2e「减少动效偏好下滚动不带动画」失败（`Expected: 202 Received: 3`，`1 failed, 18 passed`），已还原，`git status` 为空 |
| 读屏能读到 | 通过 | `FormAlert` 是 `role="alert"`，图标 `aria-hidden`；组件与 e2e 都断言 `main` 内恰好 1 个 alert；复选框 `aria-invalid="true"`、`aria-describedby="agreement-hint"`；探针用 `toHaveAccessibleDescription`，两条路径的无障碍描述都恰好是「请先勾选同意《用户协议》和《隐私政策》」；axe 浅色与深色 0 serious / critical |
| 点「注册并登录」：提示在勾选行 | 通过 | 组件测试（`RegisterForm.test.tsx:210`）；探针：提示与 label 同属一行，label 下边缘 615.3 < 提示上边缘 618.3，提示下边缘 661.8 < 「注册并登录」按钮上边缘 681.8；页面仍在 `/register`；认证服务桩没有收到新请求 |
| 提示同时只出现一处 | 通过 | 组件测试（`RegisterForm.test.tsx:237`）；探针：先点「获取验证码」再点「注册并登录」，`getByText` 与 `main` 内 alert 都恒为 1，最终提示在勾选行内 |
| 勾选后提示与标红消失 | 通过 | 组件测试（`RegisterForm.test.tsx:261-325`）；探针：alert 为 0，复选框无 `aria-invalid`，`label[data-invalid]` 消失，边框回到 `rgba(0, 0, 0, 0)`，桩无新请求 |
| 375 × 480 视口内提示与复选框都可见 | 通过 | e2e `register.spec.ts:391`（请求验证码）与 `:408`（页面滚到底后提交）；实施阶段的两张截图（`.superpowers/reports/fix-agreement-hint-375x480-*.png`）验证者目视复核 |
| 昵称、邮箱等已有校验不受影响 | 通过 | 既有组件与 e2e 用例全部在 555 与 157 之内通过；探针：已勾选时邮箱留空点提交 → 邮箱错误、焦点在邮箱、无协议提示；先未勾选触发提示，再勾选，昵称留空点提交 → 「请输入昵称」、焦点在昵称、提示已消失 |
| 本分支包含最新 origin/main | 通过 | 见上节，落后 0 个提交 |

探针：验证者写了一个临时 e2e 文件（`apps/web/e2e/zz-verify-probe.spec.ts`，6 个用例，用 `make e2e E2E_ARGS="e2e/zz-verify-probe.spec.ts"` 运行，`6 passed`），用完已删除，没有提交；变异检查同样已还原。根字号放大到 200%（`html{font-size:200%}`）时：375 × 480 与 320 × 568 都没有横向滚动条，错误边框与提示不重叠；但点「获取验证码」后，按钮下的提示会滚出视口顶端（提示上边缘 −66px / −56px），只剩红框与勾选框在屏内——这正是 design.md Risks 里已记录并由 owner 接受的取舍，见下面的 SUGGESTION。

### Verification Report: fix-agreement-hint

| Dimension | Status |
|---|---|
| Completeness | 11/11 tasks 已勾选；3 个 requirement（1 MODIFIED + 2 ADDED）全部找到实现 |
| Correctness | 3/3 requirements 有实现与测试覆盖；15/15 Scenario 都有名称含 Requirement 或 Scenario 的自动化测试，且验证者重跑全绿。**iOS Safari 真机**：Not verified（自动化只在 Chromium 上，design.md D8 已说明，由 owner 在 Human Acceptance 复测） |
| Coherence | D1 至 D8 全部遵循；1 处流程偏差（W1）；3 处小建议 |

**Completeness**

- Task Completion：`openspec instructions apply` 报告 `total 11, complete 11, remaining 0`。
- Spec Coverage：`account` 的 MODIFIED「注册须同意协议」（7 个 Scenario，含 2 个原有 Scenario 原样保留）与 ADDED「协议提示在小屏上可见」（4 个）、「协议提示可被读屏读到」（4 个）都能在代码里找到对应实现：`RegisterForm.tsx:99-102`、`:148-151`、`:265-269`、`:289-318`、`:81-88`，`account-form.module.css:98-126`。没有 REMOVED 与 RENAMED。

**Correctness**

| Scenario | 自动化测试 | 验证者结论 |
|---|---|---|
| 注册须同意协议 / 未勾选时请求验证码 | `RegisterForm.test.tsx:152`、`e2e/register.spec.ts:125` | 通过 |
| 注册须同意协议 / 未勾选时提交注册 | `RegisterForm.test.tsx:210`、`e2e/register.spec.ts:363` | 通过 |
| 注册须同意协议 / 勾选框错误态的外观 | `e2e/register.spec.ts:335`、`form-style.test.ts:55` | 通过 |
| 注册须同意协议 / 勾选后错误态与提示消失 | `RegisterForm.test.tsx:261` | 通过 |
| 注册须同意协议 / 先后点击两个按钮时提示只在最后一处 | `RegisterForm.test.tsx:237` | 通过 |
| 注册须同意协议 / 注册成功后记录协议版本、记录失败不影响注册 | 既有 `e2e/register.spec.ts:154`、`consent.test.ts`、`register.test.ts` | 通过（全量重跑） |
| 协议提示在小屏上可见 / 手机视口下请求验证码的提示可见 | `e2e/register.spec.ts:391` | 通过 |
| 协议提示在小屏上可见 / 手机视口下提交注册时复选框可见 | `e2e/register.spec.ts:408` | 通过 |
| 协议提示在小屏上可见 / 减少动效偏好下滚动不带动画 | `RegisterForm.test.tsx:817`、`e2e/register.spec.ts:426` | 通过，变异检查证明该 e2e 能失败 |
| 协议提示在小屏上可见 / 320px 宽度下错误态没有横向滚动条 | `e2e/responsive.spec.ts:34` | 通过 |
| 协议提示可被读屏读到 / 提示被读屏朗读并关联到复选框 | `RegisterForm.test.tsx:949`、`e2e/register.spec.ts:125` | 通过；无障碍描述由探针补证 |
| 协议提示可被读屏读到 / 只用键盘处理未勾选的提示 | `e2e/keyboard.spec.ts:130` | 通过 |
| 协议提示可被读屏读到 / 浅色、深色外观下错误态的对比度 | `e2e/a11y.spec.ts`（两条） | 通过，对比度规则已运行 |

**Coherence**

- Design Adherence：D1 提示在按钮行下方并标红滚动；D2 复用 `FormAlert`（未改共享组件，带 id 的容器供 `aria-describedby` 引用）；D3 提示只出现一处；D4 用 `label` 的 `--danger` 边框且默认态占位；D5 `role="alert"` 加 `aria-describedby` 与 `aria-invalid`；D6 渲染后在 effect 里 `focus({ preventScroll: true })` 加 `scrollIntoView({ block: 'nearest', behavior })`；D7 勾选即清除、服务端 `agreed` 同样处理、文案收敛为 `AGREEMENT_REQUIRED_MESSAGE`；D8 组件测试局部桩、e2e 位置断言、未新增 WebKit 项目——均与代码一致。
- Code Pattern Consistency：改动都在 `features/account/` 与 `styles/` 的既有位置，测试名沿用「Requirement / Scenario」命名；没有 `any`，没有新增日志与 `fetch`，没有新增依赖（`package.json`、锁文件无变化）。

#### CRITICAL

无。

#### WARNING

- **W1 实施中 Agent 自定的三项决定没有写进 design.md 的 Decisions（违反 CLAUDE.md 硬性规则 9）**：R1（Task 1 提前接上提交路径，`96af1d2`）、R2（`.agreeRow` 的 `gap` 从 `--space-1` 改为 `--space-3`，`account-form.module.css:101-104`）、R7（给 `.agreeRow` 加 `scroll-margin-block: var(--space-3)`，`288427c`）都由 Agent 在实施中自行决定，R2 与 R7 改变了 D4、D6 没有写到的样式取值；它们只出现在 apply 报告、CSS 注释与 verification.md 的提交表里（R2 在 verification.md 里没有出现）。建议：用 `/openspec-update-change fix-agreement-hint` 在 design.md 的 Decisions 追加 D9（R2）、D10（R7）并标「Agent 自定」，R1 作为 D3 的实施说明，再请 owner 确认；或由 owner 在 G2 明确接受并记录。代码行为没有错误，不阻塞合并，只是留痕缺口。**处理结论：未改（验证阶段不改 design.md），待 owner 决定。**

#### SUGGESTION

- **S1 少量残留注释不符合 arch.md §4「注释只写为什么」**：`form-style.test.ts:57` 与 `:61` 的注释只是复述断言，`:62` 的断言信息引用了「spec §task-3」（任务编号会腐烂），且断言 `not.toContain('fieldError')` 锁住的是一个已删除的类名，改名即误报；`keyboard.spec.ts:142-143` 的 `// code input`、`// get-code button`（实施者已自述，与该文件既有风格一致）；`account-form.module.css:103` 引用了设计决定编号「(D4)」。建议删掉这些复述注释与任务、决定编号引用，并考虑去掉 `fieldError` 的否定断言。**处理结论：未改，不阻塞。**
- **S2 实施证据里的 diff 统计有误**：「Implementation Evidence」写「10 个文件，+501 / −37」，实测 `git diff --shortstat 20a723e HEAD -- apps` 为 `10 files changed, 564 insertions(+), 37 deletions(-)`（`8f403bb` 上同样是 564）。建议更正这个数字。**处理结论：未改（那一节是实施者的证据，验证阶段不改写）。**
- **S3 根字号 200% 且视口很小时，按钮下的提示会滚出视口**：探针实测 375 × 480 与 320 × 568 在 200% 根字号下，点「获取验证码」后提示上边缘分别为 −66px、−56px，只剩红框与勾选框在屏内（无横向滚动、无重叠）。这是 design.md Risks 已记录、owner 在 G1 接受的取舍，规格只要求 100% 字号下的 375 × 480；仅供 owner 在真机复测时留意，若觉得不够，按 Risks 的办法改为两处同时显示（D3 备选 a）。**处理结论：不改。**

**Final Assessment**：No critical issues found in the checks that ran. iOS Safari 真机上的实际表现 Not verified：自动化只在 Chromium 上（design.md D8），由 owner 在 Human Acceptance 复测。1 warning、3 suggestions。

#### Verify 后的处理与 owner 评审（2026-12-24，Orca item「博客上线前准备」）

owner 看过上面的 verify 结论后答复：「review 通过、补完这些文档小项后归档并开 PR 吗? → 通过，补文档后开 PR」。据此记录：

- **关键代码人工 review 通过**：本 change 改动的生产代码（`RegisterForm.tsx`、`account-form.module.css`、`validation.ts`、`actions/send-code.ts`）及其测试，owner 2026-12-24 review 通过。
- **W1 已处理**：design.md 的 Decisions 补记 D9（R1，Task 1 同时接上提交路径）、D10（R2，`.agreeRow` 间距改为 `--space-3`）、D11（R7，`scroll-margin-block`），来源均为「Agent 自定，owner 2026-12-24 接受」，没有偏离基线。
- **S1 已处理**：删掉了残留的复述注释与任务、决定编号引用，涉及 `keyboard.spec.ts` 的 `// code input`、`// get-code button`，`form-style.test.ts` 的两行注释，`account-form.module.css` 注释里的「(D4)」；提交 `b26f34b`，只改注释，断言与样式规则没动（`fieldError` 的否定断言及其信息字符串保留，不属于注释）。
- **S2 已处理**：「Implementation Evidence」里的 diff 统计更正为 `+564 / −37`。
- **S3 owner 接受，不改**：根字号 200% 且视口很小时，按钮下的提示会滚出视口顶端、只剩红框（无横向滚动、无重叠）。这是 design.md Risks 已记录的取舍，规格只要求 100% 字号下的 375 × 480；owner 在真机复测时若觉得不够，按 Risks 的办法改为两处同时显示（D3 备选 a），另开 change。
- 合并由 owner 自己 review 后完成，不在 worker 的授权内。

补完上述小项后，在 `060f78b`（代码止于 `b26f34b`，其后只有文档提交）上复验，`git fetch origin` 后 `origin/main` 仍是 `20a723e`，本分支落后 0 个提交：

| 命令 | 输出摘要 |
|---|---|
| `make check` | 退出码 0：`Contract check PASSED`；ruff、eslint、prettier、`tsc --noEmit`、mypy 通过；后端 `77 passed`；vitest `Test Files 55 passed (55)`、`Tests 555 passed (555)`；`docker build` 两个镜像成功；`deploy-check`：`测试结果：通过 61 / 失败 0` |
| `make e2e` | 退出码 0：`157 passed (53.4s)` |
| `openspec validate fix-agreement-hint --strict` | `Change 'fix-agreement-hint' is valid` |
| `.sdd/scripts/check.sh` | `Totals: 5 passed, 0 failed`、`Totals: 9 passed, 0 failed`、`规格校验全部通过` |
| gitleaks v8.30.1（docker，与 CI 同一调用） | `286 commits scanned.`、`no leaks found` |

## Baseline Compliance

时间：2026-12-24（Asia/Shanghai），验证所在提交 `e01916a`，新上下文，由验证者独立对照 docs/baseline/arch.md（代码规范）、docs/baseline/design.md（界面规范）与 docs/baseline/prod.md 核对，不沿用实施阶段的「基线自检」结论。基线之间没有冲突；没有偏离基线（design.md 的 Baseline Compliance 全部为「否」，核对后成立）。

### docs/baseline/arch.md

| 条款 | 核对方式与证据 | 结论 |
|---|---|---|
| §1 技术栈与版本 | `git diff --name-only 20a723e HEAD -- package.json pnpm-lock.yaml apps/web/package.json apps/api/uv.lock apps/api/pyproject.toml` 无输出，未新增或升级依赖 | 符合 |
| §2 绿灯 | 验证者重跑 `make check` 退出码 0、`make e2e` 退出码 0（`157 passed`），测试不访问 AWS 与线上认证服务（认证用桩） | 符合 |
| §3 前端结构与依赖规则 | 生产代码只改 `features/account/`（`RegisterForm.tsx`、`account-form.module.css`、`validation.ts`、`actions/send-code.ts`），复用 `components/form/FormAlert` 且未改它；`components` 未导入 `features`；没有新增 `fetch` | 符合 |
| §3 接口约定、OpenAPI | `make check` 中 `Contract check PASSED`，博客后端未改 | 符合 |
| §4 TypeScript / React | `eslint .`（含 `jsx-a11y`、`react-hooks`）、`prettier --check`、`tsc --noEmit` 通过；改动文件里 `grep` 无 `any`、无 `console.*`；Hooks 用法合规（effect 依赖 `[agreementHint]`） | 符合 |
| §4 注释只写为什么 | 生产代码的注释都是「Why」；测试与样式里有少量残留（见 OpenSpec Verify 的 S1） | 基本符合，一处细小遗留（S1） |
| §4 日志与脱敏（BR-9） | 没有新增日志 | 符合 |
| §5 测试分层与可追溯 | 组件测试在同目录，e2e 在 `apps/web/e2e/`，axe 经 Playwright；15 个 Scenario 都有名称含 Requirement 或 Scenario 的自动化测试（覆盖表见 OpenSpec Verify） | 符合 |
| §7 账号与会话 | 令牌、Cookie、来源校验代码未改动（改动文件不含 `lib/session`、`lib/auth-api`） | 符合 |
| §8 发布与回滚 | 本 change 不执行发布；合并后由 owner 重发站点、回滚用 `deploy/rollback.sh <标签>` | 符合 |
| §9 工具链排除项 | 没有新增目录与工具；`.superpowers/` 含报告与截图时 prettier、eslint、tsc 仍通过 | 符合 |
| §10 影响清单追加项 | proposal 的 Impact 已回答：无迁移、无契约、无基础设施与成本变化、无新增依赖 | 符合 |

### docs/baseline/design.md

| 条款 | 核对方式与证据 | 结论 |
|---|---|---|
| §2.1 令牌：组件里禁止写死色值、字号、间距、圆角 | `account-form.module.css` 新增样式只用 `--danger`、`--radius-md`、`--space-2`、`--space-3`；`src/styles` 契约测试（`no-hardcoded-values`、`tokens`、`form-style`）在 `make check` 中通过。唯一的字面量是边框宽度 `1px` 及抵消它的 `-1px`（`margin: calc(-1px - var(--space-2))`），不属于色值、字号、间距、圆角，契约测试放行 | 符合 |
| §2.4 对比度 | `e2e/a11y.spec.ts` 浅色与深色错误态 axe 0 serious / critical，对比度规则已运行；边框与文字颜色实测与基线取值一致（#EF4444 / #B91C1C，深色 #F87171） | 符合 |
| §4 零阴影、圆角 | 新增样式无 `box-shadow`，`form-style.test.ts` 零阴影守卫通过；圆角 `--radius-md` | 符合 |
| §5 输入框、提示条 | 错误态边框变 `danger`，提示用 `FormAlert`（图标加文字、`role="alert"`、`*-text` 与 `*-soft`），与控件用 `aria-describedby` 关联，就地显示不用弹窗 | 符合 |
| §6 错误 | 就地提示，补勾即恢复，不用弹窗；显示提示的代码路径不改动任何输入框的状态，探针里先触发提示、再勾选并提交，校验推进到「昵称」，说明邮箱与验证码仍在 | 符合 |
| §7 键盘与焦点 | `e2e/keyboard.spec.ts:130`：Enter 后焦点在复选框，空格勾选，三次 Tab 依次是两个协议链接与「注册并登录」；错误态用边框而不用 `outline`，不覆盖全局焦点环 | 符合 |
| §7 表单与动态变化 | 错误信息与控件关联、错误出现时 `role="alert"` 通知读屏；探针确认无障碍描述就是那句提示 | 符合 |
| §7 状态不只靠颜色 | 红框之外还有 ⚠ 图标加文字提示与 `aria-invalid` | 符合 |
| §7 目标尺寸 | 整个 `label` 可点，且错误态的框比原来更大；本 change 未缩小任何可点击区域 | 符合 |
| §7 动效 | 减少动效偏好下滚动 `behavior: 'auto'`；组件测试加 e2e，变异检查证明 e2e 能失败 | 符合 |
| §8 响应式 | 320px 无横向滚动条（`e2e/responsive.spec.ts:34`，探针在 200% 根字号下 320 × 568 与 375 × 480 也无横向滚动）；375 × 480 视口内可见 | 符合 |
| §9 文案 | 文案不变且收敛为单一常量，无感叹号 | 符合 |
| §10 走查清单 | 令牌 ✓；未新增颜色 ✓；浅色与深色 ✓；链接下划线未改 ✓；键盘与焦点环 ✓；320px ✓；**200% 字号**：内容不丢失、不重叠，但按钮下的提示可能滚出视口顶端（S3，design.md Risks 已记录并获 owner 接受）；标题与图片不涉及；表单 `label` 与错误关联 ✓；`prefers-reduced-motion` ✓；文案 ✓；axe ✓ | 符合，一处已接受的取舍（S3） |

### docs/baseline/prod.md

| 条款 | 核对方式与证据 | 结论 |
|---|---|---|
| §4 BR-8、BR-9 | 没有新增收集的个人数据，没有新增日志、URL 参数或埋点 | 符合 |
| §8 AC-1、AC-2、AC-4、AC-5、AC-6 | 注册页不展示内容、不受登录保护、没有成本、不保存新的个人数据、不是列表页 | 不适用 |
| §8 AC-3 | 提示在发出任何请求之前出现，不依赖外部服务；探针确认点击后认证服务桩没有收到新请求 | 符合 |

### 与流程规则的对照（CLAUDE.md）

| 规则 | 结论 |
|---|---|
| 规则 4 工作位置 | 实现只在 `.worktrees/fix-agreement-hint`（分支 `feature/fix-agreement-hint`），符合 |
| 规则 5 规格只经 archive 更新 | `openspec/specs/` 在本分支无改动（`git diff --name-only 20a723e HEAD` 不含它），符合 |
| 规则 6 不改生成与内置文件 | 改动文件列表不含 `.agents/`、`.claude/skills/`、`.sdd/vendor/`，符合 |
| 规则 8 证据 | 命令与输出摘要写入本文件，符合 |
| 规则 9 决策透明 | **有缺口**：见 OpenSpec Verify 的 W1 |

结论：没有偏离基线；基线层面只有 S1（注释）与 S3（200% 字号的已接受取舍）两处小事，流程层面有 W1 一处留痕缺口。

## Human Acceptance

- 验收人：owner（curry）
- 时间：2026-12-24 发布后复测，2026-12-25 再次确认
- 步骤：
  1. 合并后，owner 在本机运行 `bash deploy/deploy.sh release` 重发站点。
  2. 用 iPhone 的 Safari 打开 `https://blog.curryxu.com/register`，填好邮箱但不勾选协议，点「获取验证码」：提示出现在该按钮下方，协议勾选框标红且滚进屏幕内，没有发出验证码。
  3. 填好验证码、昵称、密码，仍不勾选，点「注册并登录」：提示出现在勾选框所在行内，勾选框标红且在屏幕内，没有提交注册。
  4. 勾选协议：提示与红框消失。
- 结论：第 2 步提示在手机上看得到，通过。owner 原话：「我用 iPhone Safari 复测了注册页没勾协议时的提示，提示在按钮旁边看得到」。第 2 步的勾选框标红并滚进屏幕、未发出验证码，以及第 3、4 步没有单独结果。复测不通过时，回到 design.md D6 调整滚动策略，另开 `fix-` change。

本节是归档与开 PR 时的状态：自动化只能在 Chromium 上验证（design.md D8），iOS Safari 真机的结果要等发布后由 owner 复测并补记在这里；owner 已于 2026-12-24 接受 verify 结论并同意归档、开 PR（见「OpenSpec Verify」末尾的「Verify 后的处理与 owner 评审」）。
