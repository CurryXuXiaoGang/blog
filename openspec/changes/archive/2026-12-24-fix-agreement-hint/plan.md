# Implementation Plan: fix-agreement-hint

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Spec: openspec/changes/fix-agreement-hint/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 没勾选协议就点「获取验证码」时，提示显示在按钮下方，勾选框标红并滚进视野；点「注册并登录」时同样标红滚动。

**Architecture:** 只改 `apps/web` 的注册表单。用一个状态 `agreementHint`（锚点 `'code' | 'submit'`）取代 `fieldErrors.agreed`，提示复用 `components/form/FormAlert`；错误态靠 label 上的 `data-invalid` 加 CSS；滚动与聚焦放在错误态渲染之后的 effect 里（design.md D2 至 D7）。

**Tech Stack:** React 19、Next.js 16、TypeScript strict、CSS Modules、Vitest + Testing Library、Playwright（chromium）。无新增依赖。

占位符：无（arch.md §2 的命令均已定义）。

## Global Constraints

逐字摘录，出处在括号里。

- 「**TDD**：每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。纯配置、纯文档、纯样式微调可以例外，但必须在 plan 中写明原因和替代的验证方式。」（sdd-standard §4）
- 「**绿灯**：以 docs/baseline/arch.md 定义的全量测试命令为准，没定义时先补进基线。不能只跑新测试文件。失败要逐个点名，包括不是你造成的。」（sdd-standard §4）
- 「**可追溯**：每个 Scenario 至少由 1 个自动化测试证明；测试名包含 Requirement 或 Scenario 的名称。」（sdd-standard §4）
- 「**证据**：命令 + 输出摘要 + commit SHA，写入 verification.md。子 Agent 的「已完成」自述、对话里的总结都不算证据。」（sdd-standard §4）
- 「Conventional Commits：规划产物用 docs(spec)，归档用 chore(spec)，代码用 feat / fix / test / refactor。一个 change 对应一个分支、一个 PR。」（CLAUDE.md 提交约定）
- 「**绿灯 = `make check` 通过。**」；「测试**不得访问真实的 AWS 资源、外部服务与 AI**：外部服务用假实现，数据库用容器里的真实 PostgreSQL。」（arch.md §2）
- 单个测试：前端 `pnpm --dir apps/web exec vitest run <文件路径>`；端到端 `make e2e E2E_ARGS="e2e/<文件>.spec.ts"`（arch.md §2）
- 「`features` 之间只能通过各自的 `index.ts` 互相引用，**工具之间不得互相引用**；`components` 不得导入 `features`。」（arch.md §3）
- 「`strict` 打开；禁止 `any`（确需时用 `unknown` 加收窄，或写明理由）。」「ESLint 带 `jsx-a11y`、`react-hooks`，Prettier 管格式。」「注释只写「为什么」，不解释「是什么」。」（arch.md §4）
- 「组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。」（docs/baseline/design.md §2.1）
- 「**焦点**：焦点环始终可见（§2.3），不得用 `outline: none` 去掉而不替代。」「**表单**：控件有显式 `label`；错误信息与控件关联；错误出现时通知读屏。」「**动效**：尊重 `prefers-reduced-motion`；不自动播放，不闪烁。」「**状态不能只靠颜色**，必须配文字或图标。」（docs/baseline/design.md §7）
- 「最小支持宽度 320px：不出现横向滚动条」（docs/baseline/design.md §8）
- 规格固定的值：提示文案「请先勾选同意《用户协议》和《隐私政策》」；错误边框浅色 #EF4444、深色 #F87171；提示文字浅色 #B91C1C、深色 #F87171；提示上边缘与按钮行下边缘相距 ≤ 40 CSS 像素；手机视口 375 × 480；320px 视口无横向滚动条（specs/account/spec.md）
- 不动：mysecretary、其他 change、`openspec/specs/`、`.claude/skills/`、`.sdd/vendor/`、`apps/web/vitest.setup.ts`、`FormAlert` 与 `TextField`。

## File Structure

| 文件 | 责任 |
|---|---|
| `apps/web/src/features/account/validation.ts` | 新增并导出 `AGREEMENT_REQUIRED_MESSAGE`，`validateRegister` 改用它 |
| `apps/web/src/features/account/actions/send-code.ts` | 未勾选的返回改用该常量 |
| `apps/web/src/features/account/components/RegisterForm.tsx` | 状态、渲染位置、清除、滚动与聚焦 |
| `apps/web/src/features/account/components/account-form.module.css` | label 的错误态；删除不再使用的 `.fieldError` |
| `apps/web/src/features/account/components/RegisterForm.test.tsx` | 组件用例；文件内局部桩 `scrollIntoView` 与 `matchMedia` |
| `apps/web/src/styles/form-style.test.ts` | 新增错误态样式守卫 |
| `apps/web/e2e/register.spec.ts`、`keyboard.spec.ts`、`a11y.spec.ts`、`responsive.spec.ts` | 端到端用例 |

## Tasks

### Task 1: 点「获取验证码」未勾选时，提示出现在按钮下方
- OpenSpec tasks: 1.1、1.2、1.3
- Proves: account / 注册须同意协议 / 未勾选时请求验证码；account / 协议提示可被读屏读到 / 提示被读屏朗读并关联到复选框（「获取验证码」一半）
- Files: Modify `validation.ts`、`actions/send-code.ts`、`RegisterForm.tsx`、`RegisterForm.test.tsx`、`e2e/register.spec.ts`
- Interfaces:
  - Produces（后续 Task 依赖）：`export const AGREEMENT_REQUIRED_MESSAGE: string`（validation.ts）；`RegisterForm` 内 `type AgreementHint = { anchor: 'code' | 'submit' }`，`const [agreementHint, setAgreementHint] = useState<AgreementHint | null>(null)`，每次失败点击都 `setAgreementHint({ anchor })`（新对象，使依赖它的 effect 每次重跑）；提示渲染为 `<div id="agreement-hint"><FormAlert tone="danger">…</FormAlert></div>`，同一时刻最多出现一个；复选框 `aria-invalid={agreementHint ? true : undefined}`、`aria-describedby={agreementHint ? 'agreement-hint' : undefined}`；label 带 `data-invalid="true"`（错误态时）。
  - 删除：`fieldErrors['agreed']`、`agreedError`、`id="agreed-error"`。
- [ ] RED（组件）：在 `RegisterForm.test.tsx` 更新 describe「注册须同意协议 / 未勾选时请求验证码」：邮箱填好、未勾选，点「获取验证码」后，`screen.getAllByText(AGREEMENT_REQUIRED_MESSAGE)` 长度为 1；`#agreement-hint` 是「获取验证码」按钮的父元素的下一个兄弟元素，内含 `role="alert"`；复选框 `aria-invalid="true"` 且 `aria-describedby="agreement-hint"`；焦点在复选框；`sendCodeAction` 未调用；按钮不 disabled。新增用例（名含「注册须同意协议 / 未勾选时请求验证码」）：邮箱留空、未勾选时点按钮，提示是协议文案而不是邮箱提示；`sendCodeAction` 被桩成返回 `{ ok: false, message, field: 'agreed' }` 且复选框已勾选时，提示同样出现在按钮行下方。运行 `pnpm --dir apps/web exec vitest run src/features/account/components/RegisterForm.test.tsx`，预期新增与更新的用例失败：找不到 `#agreement-hint`。
- [ ] RED（端到端）：把 `e2e/register.spec.ts` 的「注册须同意协议 / 未勾选时请求验证码」改为：点击后用**一次** `page.evaluate` 同时读按钮与提示两个矩形（避免滚动期间两次读数不同帧），断言提示上边缘与按钮下边缘的差在 0 至 40 之间；`page.locator('main').getByRole('alert')` 数量为 1 且含提示文案（不要用不带 `main` 的 alert，Next.js 路由播报器也是 alert）。运行 `make e2e E2E_ARGS="e2e/register.spec.ts"`，预期该用例失败：`main` 内 alert 数量为 0。
- [ ] GREEN：`validation.ts` 导出 `AGREEMENT_REQUIRED_MESSAGE` 并让 `validateRegister` 与 `send-code.ts` 使用；`RegisterForm.tsx` 用 `agreementHint` 取代 `fieldErrors.agreed`：`handleSendCode` 先 `setAgreementHint(null)` 清除，未勾选或服务端返回 `field: 'agreed'` 时 `setAgreementHint({ anchor: 'code' })`；锚点为 `'code'` 时在 `.codeRow` 之后渲染提示容器；复选框加 `aria-invalid` 与 `aria-describedby`，label 加 `data-invalid`；暂时保留现有的 `checkboxRef.current?.focus()`。
- [ ] Verify：上述两条命令通过；`pnpm --dir apps/web exec tsc --noEmit` 无输出；`pnpm --dir apps/web exec eslint src/features/account` 无输出。
- [ ] Commit：`git add apps/web/src/features/account apps/web/e2e/register.spec.ts` 后 `git commit -m "fix(web): 未勾选协议点「获取验证码」时提示显示在按钮下方"`。

### Task 2: 点「注册并登录」与勾选后的状态切换
- OpenSpec tasks: 2.1、2.2
- Proves: account / 注册须同意协议 / 未勾选时提交注册；先后点击两个按钮时提示只在最后一处；勾选后错误态与提示消失
- Files: Modify `RegisterForm.tsx`、`RegisterForm.test.tsx`
- Interfaces: Consumes Task 1 的 `agreementHint`、`#agreement-hint`。Produces：锚点 `'submit'` 时提示容器渲染在 `.agreeRow` 内、label 之后；复选框 `onChange` 在勾选时 `setAgreementHint(null)`，取消勾选不触发；`.agreeRow` 带 `ref={agreeRowRef}`（Task 4 使用，本 Task 先加上）。
- [ ] RED：更新 describe「注册须同意协议 / 未勾选时提交注册」：提示在复选框所在 label 的父元素内、位于 label 之后，页面上只出现一次，`registerAction` 未调用，焦点在复选框，复选框 `aria-invalid`。新增 describe 并各写一条用例：「注册须同意协议 / 先后点击两个按钮时提示只在最后一处」（先点按钮得到按钮行下的提示，再点提交，提示移到勾选行内，总数仍为 1）；「注册须同意协议 / 勾选后错误态与提示消失」（点「获取验证码」后点复选框：无 alert、无 `aria-invalid`、无 `aria-describedby`、`sendCodeAction` 未调用）。再在后一个 describe 里补三条边界用例：勾选后立刻再点「获取验证码」，`sendCodeAction` 被调用一次且页面无 alert；勾选再取消勾选，无 `aria-invalid`、无提示；提示显示期间在邮箱框输入文字，提示仍在。运行同一测试文件，预期失败：提交路径下 `#agreement-hint` 不在勾选行内。
- [ ] GREEN：`handleSubmit` 的未勾选分支（含 `validateRegister` 返回 `field: 'agreed'` 的分支）改为 `setAgreementHint({ anchor: 'submit' })`；锚点为 `'submit'` 时在 `.agreeRow` 内渲染提示；`handleSubmit` 开头同样先清除；复选框 `onChange` 勾选时清除。
- [ ] Verify：`pnpm --dir apps/web exec vitest run src/features/account/components/RegisterForm.test.tsx` 全部通过；`tsc --noEmit` 与 eslint 无输出。
- [ ] Commit：`git commit -m "fix(web): 未勾选协议点「注册并登录」时提示留在勾选行，勾选后立即消失"`（先 `git add` 两个文件）。

### Task 3: 勾选框错误态的外观
- OpenSpec tasks: 3.1
- Proves: account / 注册须同意协议 / 勾选框错误态的外观
- Files: Modify `account-form.module.css`、`src/styles/form-style.test.ts`、`e2e/register.spec.ts`
- Interfaces: Consumes Task 1 的 `label[data-invalid="true"]`。Produces：`.agreeLabel[data-invalid='true']` 的边框色为 `var(--danger)`。
- 例外说明（TDD）：样式本身没有可单测的逻辑，用「读文件的样式守卫」加「端到端读计算样式」替代；两者都先红后绿。
- [ ] RED：在 `form-style.test.ts` 新增用例「account-form.module.css — 勾选框错误态使用 var(--danger) 边框」：CSS 文本里 `data-invalid` 选择器的规则含 `var(--danger)`，且不含 `fieldError`。在 `e2e/register.spec.ts` 新增「注册须同意协议 / 勾选框错误态的外观」：`page.emulateMedia({ colorScheme })` 分别取 `light` 与 `dark`，点「获取验证码」后，`label[data-invalid="true"]` 的 `border-top-color` 为 `rgb(239, 68, 68)`（浅）与 `rgb(248, 113, 113)`（深）；`main` 内 alert 的 `color` 为 `rgb(185, 28, 28)`（浅）与 `rgb(248, 113, 113)`（深）。运行 `pnpm --dir apps/web exec vitest run src/styles/form-style.test.ts` 与 `make e2e E2E_ARGS="e2e/register.spec.ts"`，预期新增用例失败。
- [ ] GREEN：`.agreeLabel` 默认带 `border: 1px solid transparent`、`border-radius: var(--radius-md)`、`padding: var(--space-2)`，并用负外边距抵消边框加内边距的占位，使进入错误态时说明文字不移位；`.agreeLabel[data-invalid='true']` 把 `border-color` 设为 `var(--danger)`；删除 `.fieldError`；不新增颜色令牌，不用 `outline`（避免覆盖焦点环）。
- [ ] Verify：`pnpm --dir apps/web exec vitest run src/styles` 全部通过（含 `no-hardcoded-values`、`tokens`）；`make e2e E2E_ARGS="e2e/register.spec.ts"` 通过。
- [ ] Commit：`git commit -m "fix(web): 未勾选协议时给勾选框加错误边框"`。

### Task 4: 滚动到可视区域
- OpenSpec tasks: 4.1、4.2
- Proves: account / 协议提示在小屏上可见 / 手机视口下请求验证码的提示可见、手机视口下提交注册时复选框可见、减少动效偏好下滚动不带动画
- Files: Modify `RegisterForm.tsx`、`RegisterForm.test.tsx`、`e2e/register.spec.ts`
- Interfaces: Consumes Task 2 的 `agreeRowRef`。Produces：`useEffect(…, [agreementHint])`：`agreementHint` 为空则返回；否则 `checkboxRef.current?.focus({ preventScroll: true })`，并 `agreeRowRef.current?.scrollIntoView({ block: 'nearest', behavior })`，`behavior` 为 `window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'`；删除各处直接的 `checkboxRef.current?.focus()`。
- [ ] RED（组件）：先在 `RegisterForm.test.tsx` 文件级 `beforeEach` 里装桩：`Element.prototype.scrollIntoView` 换成记录 `this`、参数以及「调用时 `#agreement-hint` 是否已在 DOM」的 `vi.fn`，`window.matchMedia` 换成按变量返回 `matches` 的实现；确认既有用例仍全绿。再新增 describe「协议提示在小屏上可见 / 减少动效偏好下滚动不带动画」：reduce 为真时点按钮，`scrollIntoView` 以 `{ behavior: 'auto', block: 'nearest' }` 被调一次；为假时 `behavior` 为 `'smooth'`；被调用的元素包含复选框；调用时提示已在 DOM 中；复选框的 `focus` 以 `{ preventScroll: true }` 调用；同一按钮连点两次，`scrollIntoView` 共被调两次。运行该文件，预期新增用例失败：`scrollIntoView` 未被调用。
- [ ] RED（端到端，守卫例外）：在 `e2e/register.spec.ts` 新增 `test.describe`，`test.use({ viewport: { width: 375, height: 480 } })`，三个用例：(a)「协议提示在小屏上可见 / 手机视口下请求验证码的提示可见」：邮箱填好，先断言复选框下边缘大于 480（用例不空转），点击后 `toBeInViewport({ ratio: 1 })` 同时断言提示与复选框；(b)「… / 手机视口下提交注册时复选框可见」：四项填好、`window.scrollTo(0, document.documentElement.scrollHeight)` 后点「注册并登录」，提示与复选框 `toBeInViewport({ ratio: 1 })`；(c)「… / 减少动效偏好下滚动不带动画」：`emulateMedia({ reducedMotion: 'reduce' })`，点击后立即读 `window.scrollY`，等 500ms 再读，首次大于 0 且两次相等。这三条是回归守卫：Chromium 的 `focus()` 本来会滚到焦点元素，预期在实现前就通过（design.md D8）；失败在先的是上面的组件用例。若点击前复选框下边缘不大于 480，说明布局估算有误，停下来用 `/openspec-update-change` 调整规格的视口高度，不要自行改数。
- [ ] GREEN：实现上述 effect；先渲染后滚动是必须的（提示插入会把勾选行推下约 40px）；注释只写这一条「为什么」。
- [ ] Verify：`pnpm --dir apps/web exec vitest run src/features/account/components/RegisterForm.test.tsx` 与 `make e2e E2E_ARGS="e2e/register.spec.ts"` 通过；`tsc --noEmit` 与 eslint 无输出。
- [ ] Commit：`git commit -m "fix(web): 未勾选协议时把勾选行滚进视野，尊重减少动效偏好"`。

### Task 5: 键盘、读屏、对比度与 320px 回归
- OpenSpec tasks: 5.1、5.2
- Proves: account / 协议提示可被读屏读到 / 只用键盘处理未勾选的提示、浅色外观下错误态的对比度、深色外观下错误态的对比度；协议提示在小屏上可见 / 320px 宽度下错误态没有横向滚动条
- Files: Modify `e2e/keyboard.spec.ts`、`e2e/a11y.spec.ts`、`e2e/responsive.spec.ts`
- Interfaces: Consumes Task 1 至 4 的最终界面；`a11y.spec.ts` 里已有的 `assertAxe(page, label)`、`responsive.spec.ts` 里已有的 `assertNoHorizontalScroll(page, label)`。
- 例外说明（TDD）：这三处是对已实现行为的回归守卫，Scenario 的失败在先已由 Task 1 至 4 证明；预期首次运行即通过，若失败说明前面某个 Task 的样式或结构有问题，回到那个 Task 修，不在这里放宽断言。
- [ ] 写用例：`keyboard.spec.ts` 的「只用键盘完成注册」用例：按 Enter 后断言 `main` 内 alert 含提示文案；按空格后 alert 数量为 0；三次 Tab 依次断言《用户协议》链接、《隐私政策》链接、「注册并登录」获得焦点。`a11y.spec.ts` 在浅色与深色两个 describe 各加「/register 未勾选提示」：填邮箱、点「获取验证码」、等 `main` 内 alert 可见，再 `assertAxe`。`responsive.spec.ts` 的 320px describe 加「/register 未勾选提示」：同样触发后 `assertNoHorizontalScroll`。测试名含 Requirement 与 Scenario 名。
- [ ] Verify：`make e2e E2E_ARGS="e2e/keyboard.spec.ts"`、`make e2e E2E_ARGS="e2e/a11y.spec.ts"`、`make e2e E2E_ARGS="e2e/responsive.spec.ts"` 各自通过，输出里新增用例列为 passed。
- [ ] Commit：`git commit -m "test(web): 覆盖未勾选协议提示的键盘、读屏、对比度与 320px 表现"`。

### Task 6: 全量验证
- OpenSpec tasks: 6.1
- Proves: 全部 Scenario 的自动化证据；基线自检
- Files: Create `openspec/changes/fix-agreement-hint/verification.md`
- Interfaces: 无。
- [ ] 在最终树（`git rev-parse --short HEAD`）上依次运行 `make check`、`make e2e`、`gitleaks git .`，三者都要通过；失败逐个点名，包括不是本 change 造成的。
- [ ] 按 sdd-standard §3.6 写 `verification.md` 的「Implementation Evidence」：时间、commit SHA、三条命令与输出摘要、Scenario → 测试覆盖表（对照 design.md 的 Test Strategy）、基线自检结果（design.md 的 Baseline Compliance 逐行）。
- [ ] Commit：`git add openspec/changes/fix-agreement-hint/tasks.md openspec/changes/fix-agreement-hint/verification.md` 后 `git commit -m "docs(spec): record implementation evidence for fix-agreement-hint"`（tasks.md 的勾选在各 Task 完成时随提交更新）。

## Review Focus

以下输入或情形规格隐含但没有单独的 Scenario，最容易出问题，各自的测试已加在所属 Task：

1. 提示已显示、再点同一个按钮：状态没有变化也要再次聚焦并滚动（Task 4 的「连点两次 `scrollIntoView` 共两次」）。
2. 邮箱为空且未勾选就点「获取验证码」：提示协议，不是邮箱格式错误（Task 1 新增用例）。
3. 勾选后立刻再点「获取验证码」：正常发送，没有残留的旧提示（Task 2：勾选后再点按钮，`sendCodeAction` 调用一次，页面无 alert）。
4. 勾选又取消勾选：不凭空出现错误态（Task 2：勾选再取消，无 `aria-invalid`、无提示）。
5. 提示显示期间修改邮箱等其他输入：提示保持，直到勾选或下一次点击（Task 2：输入邮箱后提示仍在）。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 1 |
| 1.3 | Task 1 |
| 2.1 | Task 2 |
| 2.2 | Task 2 |
| 3.1 | Task 3 |
| 4.1 | Task 4 |
| 4.2 | Task 4 |
| 5.1 | Task 5 |
| 5.2 | Task 5 |
| 6.1 | Task 6 |
