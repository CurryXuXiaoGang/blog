# Implementation Plan: add-password-reset

Spec: openspec/changes/add-password-reset/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 登录页加「忘记密码？」入口，新增 `/forgot-password`：邮箱验证码重置密码，成功后回登录页；所有提示就近显示，手机屏幕上看得到。

**Architecture:** 认证客户端（手写，`lib/auth-api/`）按用途发码并新增重置操作；替身按「我的秘书」的实际行为扩展；两个 Server Action（发码、重置）放在 `features/account/actions/`，表单组件 `ResetPasswordForm` 放在 `features/account/components/`，页面在 `app/forgot-password/`；登录页靠 `?reset=1` 显示成功提示。设计依据见 design.md D1 至 D14。

**Tech Stack:** Next.js 16（App Router，Server Actions）、React 19、TypeScript strict、Vitest + Testing Library、Playwright + axe；不新增依赖。

## Global Constraints

下列条目逐字摘自 sdd-standard 与适用基线，每个 Task 的要求都隐含包含本节。

- sdd-standard §4 TDD：「每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。纯配置、纯文档、纯样式微调可以例外，但必须在 plan 中写明原因和替代的验证方式。」
- sdd-standard §4 绿灯：「以 docs/baseline/arch.md 定义的全量测试命令为准，没定义时先补进基线。不能只跑新测试文件。失败要逐个点名，包括不是你造成的。」
- sdd-standard §4 可追溯：「每个 Scenario 至少由 1 个自动化测试证明；测试名包含 Requirement 或 Scenario 的名称。」
- sdd-standard §2：「文件统一用 UTF-8 + LF。」
- arch.md §2：「**绿灯 = `make check` 通过。**」；「测试**不得访问真实的 AWS 资源、外部服务与 AI**：外部服务用假实现」
- arch.md §3：「所有后端调用经 `lib/` 里**生成的**接口客户端，不在组件里散落 `fetch`；认证客户端（`lib/auth-api/`，调用「我的秘书」账号服务）除外，它是手写的，见 §7。」；「`features` 之间只能通过各自的 `index.ts` 互相引用，**工具之间不得互相引用**；`components` 不得导入 `features`。」
- arch.md §4：「`strict` 打开；禁止 `any`（确需时用 `unknown` 加收窄，或写明理由）。」；「日志用结构化 JSON，并经统一的脱敏过滤；**不记录密码、令牌、手机号、证件号与完整请求体**（BR-9）。」；「注释只写「为什么」，不解释「是什么」。」
- arch.md §7：「写请求校验来源以防 CSRF，服务密钥只在服务端；调用时转发访客自己的来源地址，让「我的秘书」按访客限流。」
- docs/baseline/design.md §2.1：「组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。」
- docs/baseline/design.md §7：「**表单**：控件有显式 `label`；错误信息与控件关联；错误出现时通知读屏。」；「**动效**：尊重 `prefers-reduced-motion`；不自动播放，不闪烁。」
- docs/baseline/design.md §8：「最小支持宽度 320px：不出现横向滚动条（代码块与表格在自己的容器内滚动）。」
- docs/baseline/design.md §9：「简体中文，平实、简洁，像对一个读者说话；不用感叹号和表情符号。」；「中文与英文、数字之间加一个空格（如「使用 React 开发」）。」
- prod.md §4 BR-9：「密码、令牌、手机号、证件号等敏感信息不得出现在日志、URL 和埋点里。」

本计划没有占位符：arch.md §2 的命令都已落地，下文所有路径取自 2026-12-24 对 `apps/web` 的核对。每个 Task 提交前都要运行 `make check`（exit 0）；涉及 e2e 的 Task 另跑它写明的 `make e2e E2E_ARGS="…"`。除特别写明外，下文路径都相对 `apps/web/`，单个 Vitest 文件用 `pnpm --dir apps/web exec vitest run <文件路径>`。e2e 用例放在 `e2e/forgot-password.spec.ts`（简称 FP spec），从 `./support/stub` 取 `test`、`expect`，已登录用 `./support/session` 的 `loginAs`。

## Tasks

### Task 1: 认证客户端按用途发码并支持重置密码

- OpenSpec tasks: 1.1
- Proves: account / 发送重置密码验证码（请求体用途）、认证请求来源限流 / 发送重置验证码与重置密码同样带上、用验证码重置密码 / 提交的内容（客户端一层）
- Files:
  - Modify: `src/lib/auth-api/types.ts`、`src/lib/auth-api/client.ts`、`src/lib/auth-api/index.ts`、`src/lib/auth-api/samples.ts`、`src/features/account/actions/send-code.ts`
  - Test: `src/lib/auth-api/client.test.ts`
- Interfaces:
  - Produces（types.ts）：`type SendCodePurpose = 'register' | 'reset_password'`；`AuthOperation` 增加 `'resetPassword'`；`AuthApi.sendCode(input: { email: string; purpose: SendCodePurpose }, ctx: CallContext): Promise<Result<{ resendAfterSeconds: number }>>`；`AuthApi.resetPassword(input: { email: string; code: string; newPassword: string }, ctx: CallContext): Promise<Result<{ success: true }>>`。`index.ts` 导出 `SendCodePurpose`。`samples.ts` 增加 `resetPasswordSample: { success: true }`，来源注释写 `auth/auth.controller.ts`（`resetPassword`）。

- [ ] **Step 1: 写失败的测试。** 在 `client.test.ts` 沿用该文件已有的假 `fetchImpl` 写法，新增三个 describe，测试名含 Requirement 与 Scenario 名：
  - `发送重置密码验证码 / 请求体含用途`：`sendCode({ email: 'a@b.co', purpose: 'reset_password' }, ctx)` 向 `${baseUrl}/auth/email/send-code` POST，请求体为 `{"email":"a@b.co","purpose":"reset_password"}`；`purpose: 'register'` 时为 `register`。
  - `认证请求来源限流 / 发送重置验证码与重置密码同样带上`：有 `serviceKey: 'k'` 且 `ctx.clientIp` 为 `203.0.113.7` 时，`sendCode`（两种用途）与 `resetPassword` 都带 `x-service-key: k` 与 `x-trusted-client-ip: 203.0.113.7`；`clientIp` 为 `null` 时只带前者；没有 `serviceKey` 时两项都不带；`refresh` 仍两项都不带（既有用例保持）。
  - `用验证码重置密码 / 提交的内容`：`resetPassword({ email: 'a@b.co', code: '123456', newPassword: ' Abc12345 ' }, ctx)` 向 `${baseUrl}/auth/password/reset` POST，请求体的 `newPassword` 逐字等于 `' Abc12345 '`；响应 200，体为 `resetPasswordSample`，得 `{ ok: true, value: { success: true } }`；200 `{}` 得 `ok: false` 且 `onContractMismatch` 以 `'resetPassword'` 被调用；400 `{statusCode:400,message:'验证码错误或已过期'}` 得 `error.kind === 'business'` 且 `message` 逐字相同；429 得 `rate_limited`；500 得 `unavailable`。
- [ ] **Step 2: 运行确认失败。** `pnpm --dir apps/web exec vitest run src/lib/auth-api/client.test.ts`，期望：`purpose` 恒为 `register`、`api.resetPassword is not a function` 导致上述新用例失败，既有用例通过。
- [ ] **Step 3: 实现。** `client.ts`：`sendCode` 请求体改为 `{ email: input.email, purpose: input.purpose }`；`IP_KEYED_OPS` 加入 `'resetPassword'`；新增 `resetPassword`，`POST /auth/password/reset`，请求体 `{ email, code, newPassword }`，用 `parseSuccess` 解析。`errors.ts` 不改。`send-code.ts` 调用处改为传 `purpose: 'register'`，行为不变。
- [ ] **Step 4: 运行确认通过。** 同上命令全绿；再跑 `make check`，期望 exit 0（注册页既有测试不变且通过）。
- [ ] **Step 5: 提交。** `git add apps/web/src/lib/auth-api apps/web/src/features/account/actions/send-code.ts && git commit -m "feat(web): 认证客户端按用途发码并支持重置密码"`

### Task 2: 测试替身按用途发码并支持重置接口

- OpenSpec tasks: 1.2
- Proves: account / 重置流程不泄露邮箱是否已注册（替身层）、重置成功后回到登录页 / 新密码生效且旧密码失效（替身层）
- Files:
  - Modify: `src/testing/auth-stub/state.ts`、`src/testing/auth-stub/server.ts`
  - Test: `src/testing/auth-stub/server.test.ts`
- Interfaces:
  - Consumes: Task 1 的 `SendCodePurpose`。
  - Produces: `StubOp` 增加 `'resetPassword'`；`AuthStub.issueCode(email: string, code: string, purpose?: SendCodePurpose): void`（缺省 `register`，既有调用不变）；`stubIssueCode(state, email, code, purpose = 'register')`、`stubSetPassword(state: StubState, email: string, password: string): void`（改密码并删除该邮箱名下全部令牌）；`state.codes` 的键改为 `${purpose}:${normalizedEmail}`。替身对 `POST /api/auth/password/reset` 记录 `{ op: 'resetPassword', headers, body }`。

- [ ] **Step 1: 写失败的测试。** 在 `server.test.ts` 新增（用该文件已有的 `fetch` 访问替身的写法）：
  - `重置流程不泄露邮箱是否已注册 / 替身`：用途为 `reset_password` 时，已注册与未注册邮箱发码都返回 200 `{resendAfterSeconds: 60}`，已注册邮箱发码不返回 409；用途 `register` 对已注册邮箱仍 409（既有）。未注册邮箱发码后用任意验证码重置得 400 `{statusCode:400, message:'验证码错误或已过期'}`，与已注册邮箱验证码错误时的响应体逐字相同。
  - `用验证码重置密码 / 替身行为`：密码规则先于验证码（`abc1234` 加错误验证码得 400「密码至少需要 8 位」）；已注册邮箱 `issueCode(email, '123456', 'reset_password')` 后，正确验证码得 200 `{success:true}`，同一验证码再用得 400；`startAuthStub({ fixedCode: '123456' })` 时发码即记码，只对已注册邮箱生效；`register` 用途的验证码不能用来重置，反之亦然。
  - `重置成功后回到登录页 / 新密码生效且旧密码失效（替身）`：重置后用旧密码登录 401「邮箱或密码错误」，新密码登录 200；重置前签发的令牌访问 `/api/users/me` 得 401。
  - 请求记录：重置请求的 `stub.requests` 项含 `op: 'resetPassword'`、请求头与请求体。
- [ ] **Step 2: 运行确认失败。** `pnpm --dir apps/web exec vitest run src/testing/auth-stub`，期望：重置路由 404、重置用途对已注册邮箱 409，新用例失败；`cli.test.ts` 与既有用例通过。
- [ ] **Step 3: 实现。** `server.ts` 路由 `POST /api/auth/password/reset` → `'resetPassword'`；`sendCode` 读取 `purpose`（缺省 `register`，其他取值返回 400）：`register` 沿用 409 与记码逻辑，`reset_password` 对未注册邮箱只返回 200 不记码、对已注册邮箱记码（`fixedCode` 同样），始终返回 200 `{resendAfterSeconds: 60}`；`resetPassword` 按「密码规则 → 验证码」顺序校验，成功后调用 `stubSetPassword` 并删除该验证码。文件头注释写明依据：2026-12-24 只读核对「我的秘书」的 `auth.controller.ts`、`auth.service.ts`、`verification-code.service.ts`。
- [ ] **Step 4: 运行确认通过。** 同上命令全绿；`make check` exit 0。
- [ ] **Step 5: 提交。** `git commit -m "test(web): 替身按用途发码并支持重置密码接口"`（先 `git add apps/web/src/testing/auth-stub`）

### Task 3: 共用的密码规则、重置输入校验与验证码去空白

- OpenSpec tasks: 2.1
- Proves: account / 重置密码输入校验（规则与顺序）、验证码前后的空白被去掉（校验层与注册页）
- Files:
  - Modify: `src/features/account/validation.ts`、`src/features/account/index.ts`、`src/features/account/actions/register.ts`
  - Test: `src/features/account/validation.test.ts`、`src/features/account/actions/register.test.ts`、`e2e/register.spec.ts`
- Interfaces:
  - Produces: `normalizeCode(raw: string): string`（`raw.trim()`，含全角空格；只去前后，中间不动）；`validatePassword(password: string): string | null`（返回提示或 `null`，规则与文案取自现有 `validateRegister`：先长度 `密码至少需要 8 位` / `密码最多 64 位`，再 `密码需要同时包含字母和数字`）；`validateReset(input: { email: string; code: string; newPassword: string }): { field: 'email' | 'code' | 'password'; message: string } | null`，顺序邮箱 `请输入正确的邮箱地址`、验证码 `请输入邮箱收到的 6 位验证码`（对 `normalizeCode(code)` 检查 `^\d{6}$`）、新密码；`index.ts` 导出三者。`validateRegister` 改为调用 `validatePassword`，验证码也改为对 `normalizeCode(code)` 检查，其余输出不变；`registerAction` 提交 `normalizeCode(input.code)`。Task 6 的 `resetPasswordAction` 复用 `normalizeCode`。

- [ ] **Step 1: 写失败的测试。**
  - `validation.test.ts` 新增 `describe('重置密码输入校验', …)`：`validateReset` 对 `alice@` 返回 `{ field: 'email', message: '请输入正确的邮箱地址' }`；验证码 `12345`、`12345a`、`'123 456'`、6 个空格都返回验证码提示；新密码 `abc1234`、`abcdefgh`、65 位含字母数字串分别返回三条密码提示，`field` 为 `'password'`；`Abc12345`（8 位）与 64 位含字母数字串返回 `null`；邮箱 `alice@`、验证码 `123`、密码 `abc` 同时出错时只返回邮箱提示。`validatePassword` 对同一批取值返回对应字符串或 `null`。
  - `validation.test.ts` 新增 `describe('验证码前后的空白被去掉', …)`：`normalizeCode(' 123456 ')` 与 `normalizeCode('　123456 ')` 都是 `'123456'`，`normalizeCode('123 456')` 仍是 `'123 456'`；`validateReset` 与 `validateRegister` 对 `' 123456 '`、`'　123456 '` 返回 `null`（验证码这一项通过），对 `'123 456'` 与 6 个空格返回验证码提示。既有 `validateRegister` 用例原样保留（`12345` 仍被拒绝）。
  - `register.test.ts`（沿用该文件已有的写法）新增 `验证码前后的空白被去掉 / 注册页的验证码前后空白被去掉`：`registerAction` 收到验证码 `' 123456 '` 时，替身收到的注册请求里 `code` 为 `'123456'`；`只有空白的验证码不合格`：6 个空格返回 `{ ok: false, field: 'code', message: '请输入邮箱收到的 6 位验证码' }`，替身未收到任何请求。
  - `e2e/register.spec.ts` 新增同名的两个用例：`stub.issueCode('alice@example.com', '123456')`，验证码框填 `' 123456 '` 完成注册，地址为 `/`，`stub.requests` 的注册请求 `code` 为 `'123456'`；验证码框填 6 个空格，邮箱、昵称、密码合格，点击后验证码框下方出现提示且 `stub.requests` 为空。
- [ ] **Step 2: 运行确认失败。** `pnpm --dir apps/web exec vitest run src/features/account/validation.test.ts src/features/account/actions/register.test.ts`，期望：`validateReset` / `validatePassword` / `normalizeCode` 未导出，注册动作对带空格的验证码返回验证码提示；`make e2e E2E_ARGS="e2e/register.spec.ts"`，期望前后空白用例失败。
- [ ] **Step 3: 实现。** 在 `validation.ts` 新增 `normalizeCode`、抽出 `validatePassword` 并让 `validateRegister` 使用二者；新增 `validateReset`；`registerAction` 提交 `normalizeCode(input.code)`；`index.ts` 增加导出。
- [ ] **Step 4: 运行确认通过。** 上述 Vitest 与 `make e2e E2E_ARGS="e2e/register.spec.ts"` 全绿；`make check` exit 0。
- [ ] **Step 5: 提交。** `git add apps/web && git commit -m "refactor(web): 抽出共用密码规则，验证码先去首尾空白，新增重置校验"`

### Task 4: 登录页入口与 /forgot-password 页面骨架

- OpenSpec tasks: 3.1、3.2
- Proves: account / 登录页提供忘记密码入口（三个 Scenario）、忘记密码页的内容与访问（四个 Scenario）
- Files:
  - Create: `src/app/forgot-password/page.tsx`、`src/features/account/components/ResetPasswordForm.tsx`
  - Modify: `src/features/account/components/LoginForm.tsx`、`src/features/account/components/account-form.module.css`、`src/features/account/index.ts`
  - Test: `src/features/account/components/LoginForm.test.tsx`、`src/app/forgot-password/page.test.tsx`（新）、`src/features/account/components/ResetPasswordForm.test.tsx`（新）、`e2e/forgot-password.spec.ts`（新）
- Interfaces:
  - Consumes: `sanitizeNextPath`、`getSessionUser`、`getNextCookieJar`、`getCallContext`（与注册页相同的用法）；`TextField`、`PasswordField`（`autoComplete: 'new-password'`）。
  - Produces: `ResetPasswordForm({ next }: { next?: string })`，`next` 已经过 `sanitizeNextPath`，非根路径才传入；输入框 id 为 `email`、`code`、`newPassword`，标签「邮箱」「验证码」「新密码」，自动填充属性依次为 `email`、`one-time-code`、`new-password`；两个按钮「获取验证码」（`type="button"`）与「重置密码」（`type="submit"`）本 Task 只渲染不接线，表单 `onSubmit` 只 `preventDefault`。`LoginForm` 在表单之后、「还没有账号？去注册」之前渲染 `<a>` 文字「忘记密码？」，`href` 为 `/forgot-password` 或 `/forgot-password?next=<encodeURIComponent(next)>`。CSS 只用令牌，新增 `.forgotEntry`。

- [ ] **Step 1: 写失败的测试。**
  - `LoginForm.test.tsx`（`登录页提供忘记密码入口 / …`）：链接可按名称「忘记密码？」找到，`href` 为 `/forgot-password`；传 `next="/account"` 时为 `/forgot-password?next=%2Faccount`；该链接在文档顺序中位于「登录」按钮之后、「去注册」链接之前（`compareDocumentPosition`）；既有登录页用例不变。
  - `app/forgot-password/page.test.tsx`（`忘记密码页的内容与访问 / 已登录用户访问重置页…`，沿用 `app/login/page.test.tsx` 的 mock 写法）：已登录且 `next=/account` 时 `redirect('/account')`；已登录且无 `next`、`next=//evil.example`、`next=https://evil.example/` 时 `redirect('/')`；未登录不调用 `redirect`，渲染结果含 `h1`「重置密码」。
  - `ResetPasswordForm.test.tsx`（`忘记密码页的内容与访问 / 访客看到的重置表单`、`返回登录保留来源页`）：三个输入框的标签顺序为「邮箱」「验证码」「新密码」，`autocomplete` 属性如上；两个按钮名称；页面没有 `checkbox`；点击「显示密码」后「新密码」输入框 `type` 变为 `text` 且按钮名称变为「隐藏密码」；「返回登录」`href` 为 `/login`，传 `next="/account"` 时为 `/login?next=%2Faccount`。
  - FP spec（`忘记密码页的内容与访问 / …`、`登录页提供忘记密码入口 / …`）：从 `/login?next=%2Faccount` 点「忘记密码？」地址变为 `/forgot-password?next=%2Faccount`；`/login?next=https%3A%2F%2Fevil.example%2F` 的链接 `href` 为 `/forgot-password`；`/forgot-password` 的 h1、控件顺序、无复选框、有「显示密码」；`/forgot-password?next=%2Faccount` 点「返回登录」地址为 `/login?next=%2Faccount`；`loginAs` 后访问 `/forgot-password?next=%2Faccount` 地址为 `/account`，访问 `/forgot-password` 地址为 `/`，两种情形页面都没有「重置密码」按钮。
- [ ] **Step 2: 运行确认失败。** 三个 Vitest 文件各跑一次，期望：找不到链接、找不到模块 `ResetPasswordForm` 与页面文件；`make e2e E2E_ARGS="e2e/forgot-password.spec.ts"`，期望新用例失败（`/forgot-password` 404）。
- [ ] **Step 3: 实现。** 页面 `ForgotPasswordPage({ searchParams })` 仿 `app/register/page.tsx`：`robots: { index: false }`、`sanitizeNextPath`、已登录 `redirect(cleanNext)`、渲染 `<h1>重置密码</h1>` 与 `<ResetPasswordForm next={cleanNext !== '/' ? cleanNext : undefined} />`；`ResetPasswordForm` 与 `LoginForm` 按 Interfaces 实现；`features/account/index.ts` 导出 `ResetPasswordForm`。
- [ ] **Step 4: 运行确认通过。** 三个 Vitest 文件与 FP spec 全绿；`pnpm --dir apps/web exec vitest run src/styles` 契约测试通过；`make e2e E2E_ARGS="e2e/login.spec.ts"` 与 `E2E_ARGS="e2e/keyboard.spec.ts"` 通过（登录页 Tab 顺序不变）；`make check` exit 0。
- [ ] **Step 5: 提交。** `git commit -m "feat(web): 登录页加忘记密码入口，新增重置密码页面骨架"`（先 `git add apps/web`）

### Task 5: 发送重置密码验证码

- OpenSpec tasks: 4.1
- Proves: account / 发送重置密码验证码（五个 Scenario）、重置流程不泄露邮箱是否已注册（发码两个 Scenario）、重置页的提示就近显示并在小屏可见 / 获取验证码的提示紧邻按钮所在行
- Files:
  - Create: `src/features/account/actions/send-reset-code.ts`、`src/features/account/reset-copy.ts`
  - Modify: `src/features/account/components/ResetPasswordForm.tsx`、`src/features/account/components/account-form.module.css`、`src/features/account/index.ts`
  - Test: `src/features/account/actions/send-reset-code.test.ts`（新）、`src/features/account/components/ResetPasswordForm.test.tsx`、`e2e/forgot-password.spec.ts`
- Interfaces:
  - Consumes: Task 1 的 `api.sendCode`；Task 2 的替身；`isValidEmail`；`useCooldown`（`secondsLeft`、`label`、`start(seconds)`）；`FormAlert`。
  - Produces: `sendResetCodeAction(input: { email: string }): Promise<SendResetCodeResult>`，`SendResetCodeResult = { ok: true; resendAfterSeconds: number } | FormFailure`（失败含 `message`、`retryAfterSeconds?`，邮箱格式错误时 `field: 'email'`）；`reset-copy.ts` 导出 `RESET_CODE_SENT_MESSAGE = '如果该邮箱已注册，验证码已发送，请查收邮件（可能在垃圾邮件里）'`。表单里「验证码」输入框与「获取验证码」按钮并排在 `.codeRow`；`.codeRow` 与提示槽共同放进一个新增的 `.actionGroup` 容器（纵向 flex，间距 `var(--space-5)`，只用令牌）；槽里同一时间只有一条提示：失败用 `FormAlert tone="danger"`，成功是普通段落（沿用 `.successNotice`），另有常驻、视觉隐藏的 `role="status"` 容器播报「验证码已发送」（沿用注册页做法）；按钮在冷却中用 `aria-disabled`（不用 `disabled`，见 design D5），点击在处理函数里拦截，发送中显示「发送中…」，并用 ref 防止并发请求；`retryAfterSeconds` 在 1 至 60 之间才倒计时（`useCooldown` 已有此限制）。

- [ ] **Step 1: 写失败的测试。**
  - `send-reset-code.test.ts`（`// @vitest-environment node`，照抄 `send-code.test.ts` 的 mock 与真实替身写法）：`发送重置密码验证码 / 发送成功后进入冷却`——已注册邮箱返回 `{ ok: true, resendAfterSeconds: 60 }`，替身收到的请求体为 `{ email: 'alice@example.com', purpose: 'reset_password' }`，邮箱前后空格被去掉（输入 `'  ALICE@example.com '` 时请求体邮箱为 `'ALICE@example.com'`，不转小写）；`邮箱格式错误`——`alice@` 返回 `field: 'email'` 与「请输入正确的邮箱地址」且替身未收到请求；跨站（`rejectIfCrossSite` 返回失败）时替身未收到请求；`请求过于频繁`、`每小时发送次数用尽`、`邮件发送失败时可立即重试`——替身 `failNext('sendCode', …)` 注入 429（含 `retryAfterSeconds`）、429（1800）、503「邮件发送失败，请稍后重试」，返回的 `message` 与 `retryAfterSeconds` 与注入值一致；`不泄露`——未注册邮箱与已注册邮箱返回逐字相同的结果；邮箱 321 个字符且替身返回 400 数组消息时，`message` 为「请检查输入内容是否完整、格式是否正确」。
  - `ResetPasswordForm.test.tsx`（mock 两个动作，沿用 `RegisterForm.test.tsx` 的写法，用假定时器）：成功后 `RESET_CODE_SENT_MESSAGE` 出现在 `.codeRow` 之后的下一个兄弟元素里，按钮文字依次为「60 秒后重发」「59 秒后重发」…… 倒数到 0 恢复「获取验证码」，倒数期间按钮 `aria-disabled`，点击它不再调用动作；`邮箱格式错误`——输入 `alice@` 点击后邮箱输入框下方出现提示、焦点在邮箱输入框、动作未调用；失败返回 `retryAfterSeconds: 40` 时提示在按钮行下方、按钮文字「40 秒后重发」；失败返回 `retryAfterSeconds: 1800` 时按钮文字仍为「获取验证码」且无倒计时；503 失败时按钮不进入冷却、三个输入框内容保留；页面主体内同时只有一个 alert，且除成功提示外没有「该邮箱已注册」，也没有「去登录」「未注册」；连续点击两次只调用一次动作（`sendingRef`）。
  - FP spec：`发送重置密码验证码 / …` 与 `重置流程不泄露邮箱是否已注册 / …` 的 e2e：已注册邮箱发码后读 `stub.requests` 的 `sendCode` 请求体为 `{ email, purpose: 'reset_password' }`，页面出现 `RESET_CODE_SENT_MESSAGE` 与「60 秒后重发」；`failNext('sendCode', { status: 429, body: { statusCode: 429, message: '发送太频繁，请 40 秒后再试', retryAfterSeconds: 40 } })` 后提示出现、按钮「40 秒后重发」，并用 `getBoundingClientRect` 断言 alert 上边缘与按钮行下边缘相距 ≤ 40，`main` 内只有一个 alert；1800 秒与 503 两种失败；未注册 `nobody@example.com` 的页面文字与已注册邮箱逐字相同，页面文本除成功提示外不含「未注册」「没有账号」「该邮箱已注册」。
- [ ] **Step 2: 运行确认失败。** 先跑 `pnpm --dir apps/web exec vitest run src/features/account/actions/send-reset-code.test.ts src/features/account/components/ResetPasswordForm.test.tsx`，期望：模块不存在、按钮未接线；再跑 `make e2e E2E_ARGS="e2e/forgot-password.spec.ts"`，期望发码用例失败。
- [ ] **Step 3: 实现。** `sendResetCodeAction`：`'use server'`；先 `rejectIfCrossSite()`，再 `isValidEmail`，然后 `api.sendCode({ email: input.email.trim(), purpose: 'reset_password' }, ctx)`；失败原样返回 `result.error.message` 与 `retryAfterSeconds`，不写日志。表单接线按 Interfaces；`index.ts` 导出动作与结果类型。
- [ ] **Step 4: 运行确认通过。** 上述 Vitest 与 FP spec 全绿；`make e2e E2E_ARGS="e2e/register.spec.ts"` 仍通过；`make check` exit 0。
- [ ] **Step 5: 提交。** `git commit -m "feat(web): 重置页可发送重置验证码，提示紧邻按钮"`（先 `git add apps/web`）

### Task 6: 重置密码并回到登录页

- OpenSpec tasks: 5.1、5.2
- Proves: account / 重置密码输入校验（组件层与恰好 8、64 位）、验证码前后的空白被去掉（重置页）、用验证码重置密码（四个 Scenario）、重置成功后回到登录页（四个 Scenario）、重置流程不泄露邮箱是否已注册 / 未注册邮箱重置失败的提示与验证码错误相同、重置页的提示就近显示并在小屏可见 / 重置失败的提示紧邻重置按钮、凭据不外泄 / 重置密码的日志不含凭据
- Files:
  - Create: `src/features/account/actions/reset-password.ts`
  - Modify: `src/features/account/components/ResetPasswordForm.tsx`、`src/features/account/components/LoginForm.tsx`、`src/app/login/page.tsx`、`src/features/account/next-path.ts`、`src/features/account/reset-copy.ts`、`src/features/account/index.ts`
  - Test: `src/features/account/actions/reset-password.test.ts`（新）、`src/features/account/next-path.test.ts`、`src/features/account/components/ResetPasswordForm.test.tsx`、`src/features/account/components/LoginForm.test.tsx`、`src/app/login/page.test.tsx`、`e2e/forgot-password.spec.ts`
- Interfaces:
  - Consumes: Task 1 的 `api.resetPassword`；Task 3 的 `validateReset` 与 `normalizeCode`；Task 5 的 `ResetPasswordForm` 骨架与 `.actionGroup`。
  - Produces: `resetPasswordAction(input: { email: string; code: string; newPassword: string; next?: string }): Promise<FormFailure>`（只在失败时返回，成功时 `redirect`，且 `redirect` 在 try/catch 之外）；`resetLoginPath(next?: string): string`（`next-path.ts`，经 `sanitizeNextPath` 后为 `/` 时返回 `/login?reset=1`，否则 `/login?reset=1&next=` 加 `encodeURIComponent`）；`reset-copy.ts` 增加 `RESET_DONE_MESSAGE = '密码已重置，请用新密码登录'`；`LoginForm` 的 `notice` 取值增加 `'password-reset'`，以 `role="status"` 的成功色段落显示 `RESET_DONE_MESSAGE`；登录页 `searchParams.reset === '1'` 时 `notice` 为 `'password-reset'`，优先于 `'login-required'`。表单把「新密码」输入框与「重置密码」按钮之间放失败提示（`FormAlert`，与按钮同在一个 `.actionGroup` 容器里），同一时间页面只有一条提示。

- [ ] **Step 1: 写失败的测试。**
  - `reset-password.test.ts`（`// @vitest-environment node`，mock `next/navigation` 的 `redirect`，用真实替身，日志探针 spy `getServerLogger()` 与 `console.*`）：`用验证码重置密码 / 提交的内容`——输入邮箱 `'  alice@example.com  '`、验证码 `123456`、新密码 `Newpass123`，替身收到的重置请求为 `{ email: 'alice@example.com', code: '123456', newPassword: 'Newpass123' }`，`redirect` 以 `/login?reset=1` 调用；`新密码首尾空格原样提交`——`' Abc12345 '` 逐字到达替身；`恰好 8 位`、`恰好 64 位`的新密码都到达替身；`验证码前后的空白被去掉`——验证码 `' 123456 '` 与 `'　123456 '` 到达替身时都是 `'123456'`，`'123 456'` 返回 `field: 'code'` 且替身未收到请求；`next: '/account'` 时 `redirect('/login?reset=1&next=%2Faccount')`，`next` 为 `//evil.example` 或 `https://evil.example/` 时 `redirect('/login?reset=1')`；`重置密码输入校验`——服务端复核，非法输入返回 `{ ok: false, field, message }` 且替身未收到请求；验证码错误（替身 400）返回「验证码错误或已过期」且不调用 `redirect`；跨站时替身未收到请求；`凭据不外泄 / 重置密码的日志不含凭据`——整个过程中探针记录的所有字符串都不含新密码、验证码与服务密钥（可以没有任何日志）。
  - `next-path.test.ts`：`resetLoginPath` 的四种输入（缺失、`/`、`/account`、`//evil.example`）。
  - `ResetPasswordForm.test.tsx`：`重置密码输入校验` 的六条（邮箱、验证码、三种密码、多个问题只报第一个）各自出现在对应输入框下方、焦点移到该输入框、重置动作未调用；`验证码前后的空白被去掉`——验证码框填 `' 123456 '` 提交时动作收到 `code: '123456'`，填 `'123 456'` 时提示在验证码输入框下方且动作未调用；`用验证码重置密码 / 验证码错误时不改变登录态`——动作返回失败后 `FormAlert` 是「重置密码」按钮之前的相邻兄弟、文字「验证码错误或已过期」、三个输入框内容保留、按钮仍可点击；连续点击只调用一次动作；在「新密码」输入框按 Enter 与点击「重置密码」等价且只调用一次；`恰好 8 位`、`恰好 64 位` 的密码调用了动作；提示与上一次发码提示不同时出现（页面同时只有一条提示）。
  - `app/login/page.test.tsx`、`LoginForm.test.tsx`：`reset=1` 时 `notice` 为 `password-reset`、显示 `RESET_DONE_MESSAGE` 且不显示「需要登录后才能访问该页面」；`reset=1&next=/account` 时仍只显示前者且 `next` 传给表单；`reset=yes`、缺失、`reset=1` 之外的取值都不显示。
  - FP spec：`重置成功后回到登录页 / …` 四个 Scenario（成功后地址 `/login?reset=1`、提示、`context.cookies()` 里没有 `cx_access_token`/`cx_refresh_token`、随后访问 `/account` 被引导到 `/login?next=%2Faccount`；新旧密码依次登录；`next` 保留且用新密码登录后到 `/account`；`/login?reset=yes` 无提示）；`验证码前后的空白被去掉 / 重置页…` 两个用例（`' 123456 '` 提交后替身收到 `'123456'` 并回到 `/login?reset=1`；`'123 456'` 提交后验证码框下方出现提示且替身 `requests` 为空）；`用验证码重置密码 / …` 的提交内容、首尾空格、验证码错误（`stub` 不 `issueCode`，重置得 400）与连续点击（`stub.delayNext('resetPassword', 1000)` 加 `dblclick`，`stub.requests` 里恰好 1 条 `resetPassword`）；`重置流程不泄露邮箱是否已注册 / 未注册邮箱重置失败的提示与验证码错误相同`；`重置页的提示就近显示并在小屏可见 / 重置失败的提示紧邻重置按钮`（alert 下边缘与按钮上边缘相距 ≤ 40，`main` 内只有一个 alert）。
- [ ] **Step 2: 运行确认失败。** 先跑本 Task 的四个 Vitest 文件，期望：动作与 `resetLoginPath` 未定义、`notice` 取值不识别；再跑 `make e2e E2E_ARGS="e2e/forgot-password.spec.ts"`，期望重置相关用例失败。
- [ ] **Step 3: 实现。** `resetPasswordAction`：`'use server'`；顺序 `rejectIfCrossSite()` → `validateReset`（失败返回字段与提示）→ `api.resetPassword({ email: input.email.trim(), code: normalizeCode(input.code), newPassword: input.newPassword }, ctx)` → 失败返回 `result.error.message` 与 `retryAfterSeconds` → `redirect(resetLoginPath(input.next))`；不写日志。表单：提交时先在客户端校验（同一份 `validateReset`），再 `startTransition` 调用动作，用 ref 防重复提交；字段错误放在对应输入框下方并聚焦；失败提示放在 `.actionGroup` 里「重置密码」按钮之前；提交成功后不再需要任何客户端处理（服务端已 `redirect`）。登录页与 `LoginForm` 按 Interfaces 修改。
- [ ] **Step 4: 运行确认通过。** 本 Task 的 Vitest 与 FP spec 全绿；`make e2e E2E_ARGS="e2e/login.spec.ts"` 通过；`make check` exit 0。
- [ ] **Step 5: 提交。** `git commit -m "feat(web): 用邮箱验证码重置密码并回到登录页"`（先 `git add apps/web`）

### Task 7: 横切需求的 e2e：跨站、来源限流、服务异常、凭据

- OpenSpec tasks: 5.3
- Proves: account / 跨站写请求被拒绝 / 跨站重置密码请求；认证请求来源限流 / 发送重置验证码与重置密码同样带上、重置页发送验证码超出限额时的提示、重置页提交超出限额时的提示；认证服务异常时的表现 / 重置时认证服务返回服务端错误、发送重置验证码时认证服务不可达；凭据不外泄 / 重置密码的地址栏不含凭据、页面与脚本里没有服务密钥（含 `/forgot-password`）
- Files:
  - Modify（只加用例，不改实现）: `e2e/cross-site.spec.ts`、`e2e/rate-limit-headers.spec.ts`、`e2e/resilience.spec.ts`、`e2e/credentials.spec.ts`
- Interfaces:
  - Consumes: Task 2 的 `stub.issueCode(email, code, 'reset_password')`、`failNext('resetPassword' | 'sendCode', …)`；`E2E_SERVICE_KEY`。
  - Produces: 无。
- **TDD 例外：** 这些用例证明的行为已由 Task 1、5、6 实现，直接写出来就是绿的，没有「先红」可看。替代的验证方式：每个用例写完后，各做一次临时破坏，确认它按预期失败，再还原，破坏不提交（见 Step 2）。

- [ ] **Step 1: 写用例，测试名含 Requirement 与 Scenario 名。**
  - `cross-site.spec.ts` `跨站写请求被拒绝 / 跨站重置密码请求`：`seedUser(alice, abc12345)`；用 `page.context().request.fetch('/forgot-password', { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/x-www-form-urlencoded' }, data: '' })` 得 403；`stub.requests` 长度为 0；随后在 `/login` 用 `abc12345` 登录成功（地址不再是 `/login`）。
  - `rate-limit-headers.spec.ts` `认证请求来源限流 / 发送重置验证码与重置密码同样带上`：沿用文件头的 `X-Forwarded-For: '198.51.100.9, 203.0.113.7'`；`seedUser` + `issueCode(email, '123456', 'reset_password')`；在 `/forgot-password` 点「获取验证码」再重置；断言 `sendCode` 与 `resetPassword` 两个请求的 `x-service-key` 为 `E2E_SERVICE_KEY`、`x-trusted-client-ip` 为 `203.0.113.7`；另两条用例 `failNext('sendCode', { status: 429, body: { statusCode: 429, message: 'ThrottlerException: Too Many Requests' } })` 与对 `resetPassword` 同样注入，断言「操作太频繁，请稍后再试」分别出现在按钮行下方与「重置密码」按钮上方、输入保留、按钮仍可点击、地址不变。
  - `resilience.spec.ts` `认证服务异常时的表现 / 重置时认证服务返回服务端错误`：`failNext('resetPassword', { status: 500 })`，提交合格表单，断言「服务暂时不可用，请稍后重试」在「重置密码」按钮上方、三个输入框保留、地址仍为 `/forgot-password`，再次点击会再发请求（`stub.requests` 里有两条 `resetPassword`）；`发送重置验证码时认证服务不可达`：`failNext('sendCode', { network: true })`，提示在按钮行下方，按钮文字仍为「获取验证码」且可再点。
  - `credentials.spec.ts` `凭据不外泄 / 重置密码的地址栏不含凭据`：记录 `framenavigated` 地址，完成「发码 → 重置 → 用新密码登录」后，所有地址不含旧密码、新密码、`123456` 与 `eyJ…` 令牌片段，且出现过 `/login?reset=1`；在既有 `页面与脚本里没有服务密钥` 用例的路径数组里加入 `/forgot-password`。`重置密码的日志不含凭据` 由 Task 6 的单元用例证明（e2e 取不到服务端日志，见 `rate-limit-headers.spec.ts` 头部说明）。
- [ ] **Step 2: 运行并做破坏性验证。** 先 `make e2e E2E_ARGS="e2e/cross-site.spec.ts"`，再分别对其余三个 spec 运行，期望全部通过。然后逐项临时破坏并确认对应用例失败、还原后再次通过：从 `IP_KEYED_OPS` 去掉 `'resetPassword'`（限流头用例失败）；让 `proxy.ts` 里的 `originGate` 调用恒得 `null`、`rejectIfCrossSite` 恒返回 `{ ok: true }`（跨站用例失败）；让替身对 `resetPassword` 恒返回 200（超限与服务异常用例失败）；在 `resetPasswordAction` 里临时 `console.log(input.newPassword)`（Task 6 的日志用例失败，不属于本 Task 的 e2e，但借此确认探针有效）。破坏用 `git checkout -- <文件>` 还原，`git status` 确认干净。
- [ ] **Step 3: 全量检查。** `make check` exit 0，`make e2e` 全部通过。
- [ ] **Step 4: 提交。** `git add apps/web/e2e && git commit -m "test(web): 重置密码的跨站、限流、服务异常与凭据用例"`

### Task 8: 提示出现后滚动入视野，减少动效时不带动画

- OpenSpec tasks: 6.1
- Proves: account / 重置页的提示就近显示并在小屏可见 / 手机视口下获取验证码的提示可见、手机视口下重置失败时提示与按钮可见、减少动效偏好下滚动不带动画
- Files:
  - Modify: `src/features/account/components/ResetPasswordForm.tsx`、`src/features/account/components/account-form.module.css`
  - Test: `src/features/account/components/ResetPasswordForm.test.tsx`、`e2e/forgot-password.spec.ts`
- Interfaces:
  - Consumes: Task 5 与 Task 6 的两个 `.actionGroup`（发码组：`.codeRow` 加提示槽；提交组：失败提示加「重置密码」按钮）。
  - Produces: 每个 `.actionGroup` 带 `ref`；提示状态变化后（`useEffect`，此时提示已在 DOM）对出现提示的那个组调用 `scrollIntoView({ block: 'nearest', behavior })`，`behavior` 在 `matchMedia('(prefers-reduced-motion: reduce)').matches` 时为 `'auto'`，否则 `'smooth'`；不移动焦点；`.actionGroup` 加 `scroll-margin-block: var(--space-3)`。

- [ ] **Step 1: 写失败的测试。**
  - 组件测试（在文件里局部桩 `Element.prototype.scrollIntoView` 与 `window.matchMedia`，写法照搬 `RegisterForm.test.tsx` 的 `beforeEach`/`afterEach`，不改全局 setup）：`发送失败`后 `scrollIntoView` 被调用一次，参数为 `{ block: 'nearest', behavior: 'smooth' }`，被调用的元素包含「获取验证码」按钮与提示，调用时提示已在 DOM；`matchMedia` 返回 reduce 时 `behavior` 为 `'auto'`；`重置失败`后同样对包含「重置密码」按钮与提示的组调用；焦点仍在刚点击的按钮上（`document.activeElement`）；没有提示时不调用。
  - FP spec，视口 375 × 320（`page.setViewportSize({ width: 375, height: 320 })`）：辅助函数 `scrollButtonBottomTo8pxAboveViewportBottom(page)` 把页面滚到使「获取验证码」按钮的下边缘距视口下沿 8 像素（用 `evaluate` 读 `getBoundingClientRect().bottom` 与 `innerHeight` 后 `scrollBy`），并断言前置条件成立（`bottom` 为 `innerHeight - 8`，误差 ≤ 1）；辅助函数 `waitForScrollStop(page)` 轮询 `scrollY` 直到 500 毫秒内不变。用例 `手机视口下获取验证码的提示可见`：注入 429 `发送太频繁，请 40 秒后再试`，点击后等待滚动停止，断言 alert 与按钮 `toBeInViewport({ ratio: 1 })`；`手机视口下重置失败时提示与按钮可见`：三项填合格、用同一个辅助函数把「重置密码」按钮的下边缘放到距视口下沿 8 像素（不用「滚到页面最底部」，页面底部内边距使它在没有滚动代码时也通过，见 design D6）、替身对重置返回 400，点击「重置密码」后等待滚动停止，同样断言；`减少动效偏好下滚动不带动画`：`emulateMedia({ reducedMotion: 'reduce' })`，点击后立刻读 `scrollY`（大于点击前的值），500 毫秒后再读，两次相等。
- [ ] **Step 2: 运行确认失败。** 组件测试期望 `scrollIntoView` 未被调用；`make e2e E2E_ARGS="e2e/forgot-password.spec.ts"` 期望两个「可见」用例失败（提示或按钮落在视口之外），减少动效用例失败（滚动位置不变）。若前置条件断言本身不成立（页面比估算的短，无法把按钮滚到该位置），停止并用 `/openspec-update-change add-password-reset` 修正视口高度，不要静默放宽断言。
- [ ] **Step 3: 实现。** 按 Interfaces 加 `ref` 与 `useEffect`（用「提示序号」状态触发，使同一条提示连续出现两次也会滚动）；注释写明为什么先渲染再滚动、为什么焦点留在按钮上。
- [ ] **Step 4: 运行确认通过。** 组件测试与 FP spec 全绿；`pnpm --dir apps/web exec vitest run src/styles` 通过；`make check` exit 0。
- [ ] **Step 5: 提交。** `git commit -m "feat(web): 重置页提示出现后滚动入视野并尊重减少动效"`（先 `git add apps/web`）

### Task 9: 重置页的可访问性与外观回归

- OpenSpec tasks: 7.1
- Proves: account / 重置页的可访问性与外观（五个 Scenario）
- Files:
  - Modify: `e2e/a11y.spec.ts`、`e2e/responsive.spec.ts`、`e2e/keyboard.spec.ts`；发现问题时修复 `ResetPasswordForm.tsx`、`account-form.module.css` 或 `LoginForm.tsx`
- Interfaces:
  - Consumes: 各 spec 已有的 `assertAxe`、`assertPageProps`、`LIGHT_BG`、`DARK_BG` 与 `test.use({ colorScheme })` 写法。
  - Produces: 无。
- **TDD 例外：** 这些是对 Task 4 至 8 已实现界面的回归守卫，写完可能直接是绿的。替代的验证方式：每个用例做一次临时破坏确认它会失败（Step 2）；若直接是红的，按 systematic-debugging 在本 Task 内修复实现。

- [ ] **Step 1: 写用例，测试名含 Requirement 与 Scenario 名。**
  - `a11y.spec.ts`：`重置页的可访问性与外观 / 浅色外观下的对比度`、`深色外观下的对比度`——`/forgot-password` 注入发码 429 并点击「获取验证码」使提示出现后 `assertPageProps(…, LIGHT_BG / DARK_BG, …)` 与 `assertAxe`；`重置成功提示在两种外观下的对比度`——打开 `/login?reset=1`，浅色与深色各 `assertAxe`，并断言「密码已重置，请用新密码登录」可见。
  - `responsive.spec.ts`：`320px 宽度下没有横向滚动条`——视口 320，注入发码 429 并点击后断言 `document.documentElement.scrollWidth <= clientWidth`。
  - `keyboard.spec.ts`：`只用键盘完成重置`——`seedUser` 与 `issueCode(…, 'reset_password')`，从邮箱输入框出发按 Tab，依次断言聚焦的是「验证码」输入框、「获取验证码」按钮、「新密码」输入框、「显示密码」按钮、「重置密码」按钮，每个聚焦控件的 `outline` 宽度为 2px 且样式为 solid；填写合格内容后在「重置密码」上按 Enter，地址变为 `/login?reset=1`。
- [ ] **Step 2: 运行并做破坏性验证。** 运行 `make e2e E2E_ARGS="e2e/a11y.spec.ts"`、`e2e/responsive.spec.ts`、`e2e/keyboard.spec.ts`，期望通过；再逐项临时破坏并确认失败后还原：把「新密码」输入框的 `label` 与输入框的关联去掉（axe 失败）；给表单容器临时加 `min-width: 400px`（320px 用例失败）；把「获取验证码」按钮挪到「验证码」输入框之前（键盘顺序用例失败）。`git status` 确认已还原。
- [ ] **Step 3: 全量检查。** `make check` exit 0；`make e2e` 全部通过。
- [ ] **Step 4: 提交。** `git add apps/web && git commit -m "test(web): 重置页的对比度、320px 与键盘用例"`

### Task 10: 全量验证与证据

- OpenSpec tasks: 8.1
- Proves: 全部 Requirement
- Files:
  - Create/Modify: `openspec/changes/add-password-reset/verification.md`（「Implementation Evidence」一节，由 apply 完成时的 lifecycle 动作写入，格式见 sdd-standard §3.6）
- Interfaces:
  - Consumes: 前九个 Task 的提交。
  - Produces: 证据档案。

- [ ] **Step 1: 全量检查。** `make check`，期望 exit 0，记录命令、输出摘要、commit SHA。
- [ ] **Step 2: 端到端。** `make e2e`，期望全部通过（含 axe），记录同上。
- [ ] **Step 3: 密钥扫描。** `gitleaks git .`（与 CI 同一调用），期望无泄漏。
- [ ] **Step 4: Scenario 覆盖表。** 对照 design.md 的 Test Strategy，逐个 Scenario 写出测试文件与测试名，写入 `verification.md`；没有自动化测试的 Scenario 列出并说明原因。
- [ ] **Step 5: 基线自检与提示。** 按 design.md 的 Baseline Compliance 表自检并写入证据；然后提示用户执行 `/clear` 再运行 `/openspec-verify-change add-password-reset`。

## Review Focus

下列输入或情形，规格没有逐条写出，但最可能在真人使用时出问题；每条已加进负责它的 Task 的测试里。

1. 邮箱前后带空格、大小写混合（手机输入法自动补空格）：发码与重置都只去首尾空白、不改大小写，由「我的秘书」规范化；Task 5 的动作测试与 Task 6 的提交内容用例覆盖。
2. 验证码前后带空白（半角或全角，从邮件复制）：注册页与重置页都先去掉再校验与提交（owner 2026-12-24 确认，design.md D15）；中间的空白与全是空白仍判不合格，不替访客猜；Task 3 的校验与注册动作测试、Task 6 的重置动作测试覆盖。
3. `next` 为 `//evil.example`、`https://evil.example/`、含控制字符：入口、返回登录、成功后的登录页地址都不带 `next`，已登录用户被带到 `/`；Task 4 的页面测试与 Task 6 的 `resetLoginPath` 测试覆盖。
4. 邮箱超过 320 个字符：认证服务按 400 数组消息拒绝，页面显示「请检查输入内容是否完整、格式是否正确」，输入保留；Task 5 的动作测试覆盖。
5. 在「新密码」输入框按 Enter：等同点击「重置密码」且只发一次请求；Task 6 的组件测试覆盖。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 让认证客户端按用途发送验证码并新增重置密码操作 | Task 1 |
| 1.2 让测试替身按用途发码并支持重置接口 | Task 2 |
| 2.1 抽出共用密码规则、新增重置校验，验证码去首尾空白 | Task 3 |
| 3.1 在登录页加「忘记密码？」入口 | Task 4 |
| 3.2 新增 /forgot-password 页面与表单骨架 | Task 4 |
| 4.1 发送重置密码验证码的动作与表单接线 | Task 5 |
| 5.1 重置动作与表单提交 | Task 6 |
| 5.2 登录页识别 reset=1 显示成功提示 | Task 6 |
| 5.3 横切 e2e：跨站、限流、服务异常、凭据 | Task 7 |
| 6.1 提示出现后滚动到可视区域 | Task 8 |
| 7.1 可访问性与外观的自动化检查 | Task 9 |
| 8.1 全量验证并记录证据 | Task 10 |
