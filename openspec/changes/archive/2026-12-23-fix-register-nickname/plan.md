# Implementation Plan: fix-register-nickname

Spec: openspec/changes/fix-register-nickname/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让博客注册页带上「我的秘书」要求的昵称（规则、顺序、文案对齐 App），服务端拒绝昵称时就地显示在昵称框下，测试替身同步要求昵称。

**Architecture:** 昵称规则放在 `features/account/validation.ts`，表单与 Server Action 共用；认证客户端（手写）的注册入参加 `nickname`；`normalizeError` 识别认证服务的昵称错误并给 `ApiError` 加 `field`，Action 透传，注册页按 `field` 就地显示。替身用独立实现的规则按真实服务的顺序与响应形态校验。

**Tech Stack:** Next.js 16 / React 19 / TypeScript strict、Vitest + Testing Library、Playwright、bash（`deploy/tests/run.sh`）。

**Spec:** `openspec/changes/fix-register-nickname/specs/account/spec.md`（6 条需求，其中 5 条 MODIFIED、1 条 ADDED；「注册须同意协议」是 verify 第 1 次的 S2 之后补进来的，只改了一个 Scenario 的文字）、`design.md`（D1 至 D11；D10、D11 是 verify 第 1 次的 W1、S1 之后补记的）。

## Global Constraints

- sdd-standard §4：「**TDD**：每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。纯配置、纯文档、纯样式微调可以例外，但必须在 plan 中写明原因和替代的验证方式。」
- sdd-standard §4：「**绿灯**：以 docs/baseline/arch.md 定义的全量测试命令为准，没定义时先补进基线。不能只跑新测试文件。失败要逐个点名，包括不是你造成的。」
- sdd-standard §4：「**可追溯**：每个 Scenario 至少由 1 个自动化测试证明；测试名包含 Requirement 或 Scenario 的名称。」
- sdd-standard §4：「**证据**：命令 + 输出摘要 + commit SHA，写入 verification.md。子 Agent 的「已完成」自述、对话里的总结都不算证据。」
- arch.md §2：「**绿灯 = `make check` 通过。**」；「测试**不得访问真实的 AWS 资源、外部服务与 AI**：外部服务用假实现」。
- arch.md §3：「`components` 不得导入 `features`」；认证客户端（`lib/auth-api/`）是手写的。
- arch.md §4：「`strict` 打开；禁止 `any`」；「日志…**不记录密码、令牌、手机号、证件号与完整请求体**（BR-9）」；「注释只写「为什么」，不解释「是什么」」。
- arch.md §9：工具链「**必须排除**：`.worktrees/`、`.superpowers/`、`.sdd/`、`.claude/`」。
- docs/baseline/design.md §5：输入框「**带边框**（`border-input`），圆角 `radius-md`，必须有显式的 `label`…错误时边框变 `danger`，错误信息与控件关联」；§7「组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌」。
- sdd-standard §2：「文件统一用 UTF-8 + LF」；提交用 Conventional Commits（代码用 fix / test，文档用 docs）。
- 任务边界：不对 AWS 与线上认证服务做任何调用；不 push、不开 PR、不 archive；不改 mysecretary 与其他 change。
- Task 1 到 Task 3 结束时 `make check` 为绿，但 `make e2e` 预期为红（注册页要求昵称，e2e 里的注册步骤还没填），Task 4 恢复。

## Review Focus

- 20 个「😀」应当通过、21 个才超长：按 UTF-16 长度计数会把 20 个表情误判为 40 个字符 → Task 1 的校验表驱动用例与 Task 4 的 e2e。
- `\n`、`\t`、U+2028、U+2029、U+0085、U+007F 都应提示「昵称不能包含换行」，其中 JavaScript 的 `trim()` 不会去掉 U+0085，它留在两端也要被拒；全角空格（U+3000）与 NBSP 属于首尾空白，只含它们应提示「请输入昵称」 → Task 1。
- 昵称内部的空格是合法字符，不被压缩或删除（「小 艾」原样发送） → Task 1 的动作用例。
- 服务端 400 的消息数组里混有其他消息（例如邮箱超长）、或为英文文案、或用在登录操作上时，不得误挂到昵称框 → Task 2 的 `normalizeError` 用例。
- 昵称被服务端拒绝后，访客改正昵称再点「注册并登录」必须能再次发出请求（防重复提交的标记要复位），焦点回到昵称框 → Task 2 的组件用例与 Task 4 的 e2e。
- 页面的校验顺序与服务端不同（服务端昵称先于密码与验证码）：替身要按服务端顺序返回，页面按 App 的顺序提示，两者不能互相掩盖 → Task 3 的替身用例。

---

## Tasks

### Task 1: 昵称规则、注册动作与注册页接入

- OpenSpec tasks: 1.1、1.2、1.3
- Proves: account / 注册输入校验（全部昵称 Scenario 与既有 6 个 Scenario）；邮箱验证码注册并自动登录（注册成功并自动登录、昵称首尾空白被去掉、昵称输入框位于验证码与密码之间、验证码错误时不创建账号）；发送注册验证码（昵称为空不影响获取验证码、邮件发送失败时可立即重试）；认证服务异常时的表现 / 注册时认证服务返回服务端错误
- Files:
  - Modify: `apps/web/src/features/account/types.ts`（`FieldName` 加 `'nickname'`）
  - Modify: `apps/web/src/features/account/validation.ts`、`validation.test.ts`
  - Modify: `apps/web/src/lib/auth-api/types.ts`（`AuthApi.register` 入参）、`client.test.ts`（三处 `api.register(` 调用补昵称）
  - Modify: `apps/web/src/features/account/actions/register.ts`、`register.test.ts`
  - Modify: `apps/web/src/features/account/components/RegisterForm.tsx`、`RegisterForm.test.tsx`
- Interfaces:
  - Consumes: `TextField`（`apps/web/src/components/form/TextField.tsx`，已有 `id`、`label`、`value`、`onChange`、`error`、`autoComplete`）、`stub.requests`（替身记录的请求，含 `body`）
  - Produces（Task 2 起依赖）:
    - `type FieldName = 'email' | 'code' | 'nickname' | 'password' | 'agreed'`
    - `normalizeNickname(raw: string): string`（即 `raw.trim()`）
    - `validateNickname(raw: string): string | null`（返回提示文案或 `null`）
    - `validateRegister(input: { agreed: boolean; email: string; code: string; nickname: string; password: string }): { field: FieldName; message: string } | null`
    - `AuthApi.register(input: { email: string; code: string; password: string; nickname: string }, ctx: CallContext): Promise<Result<AuthSession>>`
    - `registerAction(input: { email: string; code: string; nickname: string; password: string; agreed: boolean; next?: string }): Promise<FormFailure>`
    - 注册页输入框：`id="nickname"`、标签「昵称」、`autoComplete="nickname"`，位于验证码行与密码框之间，无占位与提示文字

**A. 校验规则（任务 1.1）**

- [ ] **Step 1: RED —— 写失败的校验用例** —— 在 `validation.test.ts` 新增 `describe('注册输入校验 / 昵称')`，表驱动断言 `validateNickname`：
  - `''`、`'   '`、仅含全角空格 U+3000 与 NBSP U+00A0 各一个的字符串→ `'请输入昵称'`
  - `'小艾'`、`' 小艾 '`、`'小 艾'`、`'汉'.repeat(20)`、`'😀'.repeat(20)` → `null`
  - `'汉'.repeat(21)`、`'😀'.repeat(21)` → `'昵称最多 20 个字符'`
  - 下面的字符在测试源码里一律写成 `\uXXXX` 转义，不要写字面字符（它们不可见，且 U+2028 在 Markdown 里会被当成换行）：两字之间夹 U+2028（行分隔符）或 U+2029（段分隔符）的字符串、`'小\n艾'`、`'小\t艾'`、两字之间夹 U+0085 或 U+007F 的字符串、仅含一个 U+0085 的字符串（`trim()` 不会去掉 U+0085，所以不是「请输入昵称」）、21 个汉字、第 10 与第 11 个汉字之间夹一个 U+2028 的字符串（含换行又超长；U+2028 必须在中间，放在两端会被 `trim()` 去掉，那样就只是超长）→ `'昵称不能包含换行'`。另加一条：`'小艾' + U+2028`（U+2028 在末尾）→ `null`，因为服务端先 `trim()` 再检查禁用字符，页面不能比服务端更严

  再给 `validateRegister` 加用例（入参含 `nickname`）：邮箱错误且昵称为空 → `field: 'email'`；验证码错误且昵称为空 → `field: 'code'`；昵称为空且密码 `abc` → `{ field: 'nickname', message: '请输入昵称' }`；全部合格 → `null`。把既有 7 处 `validateRegister({...})` 调用补上 `nickname: '小艾'`，「多个问题只提示第一个」补上 `nickname: ''`。
- [ ] **Step 2: 运行并确认按预期失败**
  Run: `pnpm --dir apps/web exec vitest run src/features/account/validation.test.ts`
  Expected: 新增昵称用例因 `validateNickname is not a function` 与 `field` 不符而失败，退出码非 0。
- [ ] **Step 3: GREEN —— 在 `validation.ts` 实现** —— `normalizeNickname`、`validateNickname`（先判空、再判禁用字符 `/[\p{Cc}\p{Zl}\p{Zp}]/u`、最后判长度 `[...name].length > 20`，三条文案取自 App：「请输入昵称」「昵称最多 20 个字符」「昵称不能包含换行」），并让 `validateRegister` 在验证码之后、密码之前检查昵称；`types.ts` 的 `FieldName` 加 `'nickname'`。在 `validateNickname` 上方写一行注释：规则与「我的秘书」`parseProfileName` 一致，按码点计数是为了让表情算一个字符。
- [ ] **Step 4: 运行并确认通过**
  Run: `pnpm --dir apps/web exec vitest run src/features/account/validation.test.ts`
  Expected: 全部通过，退出码 0。

**B. 请求与动作（任务 1.2）**

- [ ] **Step 5: RED —— 写失败的请求用例** —— `register.test.ts`：`VALID_INPUT` 加 `nickname: '小艾'`；新增用例（名称含 Scenario 名）：
  - 「邮箱验证码注册并自动登录 / 昵称首尾空白被去掉」：入参昵称 `'  小艾  '`，替身收到的 `register` 请求 `body.nickname` 为 `'小艾'`
  - 「注册输入校验 / 昵称内部空格保留」：入参 `'小 艾'` → 请求体 `'小 艾'`
  - 「注册输入校验 / 昵称为空」：昵称 `'  '` → 返回 `{ ok: false, field: 'nickname', message: '请输入昵称' }`，`stub.requests` 长度为 0
  - 「注册输入校验 / 昵称含换行类字符」：昵称 `'小\n艾'` → `field: 'nickname'`，消息「昵称不能包含换行」，没有替身请求
  - 「注册输入校验 / 昵称先于密码检查」：昵称 `''`、密码 `'abc'` → `field: 'nickname'`

  `client.test.ts`：三处 `api.register(` 的入参补 `nickname: '小艾'`，新增 `'邮箱验证码注册并自动登录 / register 请求体含 nickname'`，断言替身记录的请求体 `toMatchObject({ nickname: '小艾' })`。
- [ ] **Step 6: 运行并确认按预期失败**
  Run: `pnpm --dir apps/web exec vitest run src/features/account/actions/register.test.ts src/lib/auth-api/client.test.ts`
  Expected: 请求体用例失败（`expected undefined to be '小艾'`）；校验类用例因 Step 3 已实现而直接通过，作为回归钉子；退出码非 0。
- [ ] **Step 7: GREEN** —— `lib/auth-api/types.ts` 的 `AuthApi.register` 入参加 `nickname: string`（`client.ts` 直接透传请求体，不用改）；`register.ts` 的入参加 `nickname`，调用 `api.register({ email: input.email.trim(), code: input.code, password: input.password, nickname: normalizeNickname(input.nickname) })`；动作对 `validateRegister(input)` 的调用不变，昵称随 `input` 带入。
- [ ] **Step 8: 运行并确认通过**
  Run: `pnpm --dir apps/web exec vitest run src/features/account/actions/register.test.ts src/lib/auth-api/client.test.ts`
  Expected: 全部通过。

**C. 注册页（任务 1.3）**

- [ ] **Step 9: RED —— 写失败的组件用例** —— `RegisterForm.test.tsx`：`fillValidForm` 加 `fireEvent.change(screen.getByLabelText('昵称'), { target: { value: '小艾' } })`；既有「密码过短」「未勾选时提交注册」「邮件发送失败时可立即重试」等用例按需补昵称，Tab 顺序用例改为邮箱、验证码、「获取验证码」、昵称、密码；新增：
  - 「邮箱验证码注册并自动登录 / 昵称输入框位于验证码与密码之间」：表单内 `input` 的 `id` 列表前四项依次为 `email`、`code`、`nickname`、`password`；昵称框 `autocomplete="nickname"`；有标签「昵称」；`aria-describedby` 为空，没有提示文字
  - 「注册输入校验 / 昵称为空」：勾选协议并填好邮箱、验证码、密码，点「注册并登录」→ 昵称框 `aria-invalid="true"`、获得焦点、描述文字为「请输入昵称」，`registerAction` 未调用
  - 「注册输入校验 / 昵称超过 20 个字符」：21 个汉字 → 「昵称最多 20 个字符」
  - 「注册输入校验 / 昵称先于密码检查」：昵称空、密码 `abc` → 只有昵称框 `aria-invalid`，密码框没有
  - 「发送注册验证码 / 昵称为空不影响获取验证码」：勾选协议、填邮箱、昵称留空，点「获取验证码」→ `sendCodeAction` 被调用一次，昵称框无 `aria-invalid`
  - 「邮箱验证码注册并自动登录 / 验证码错误时不创建账号」与「认证服务异常时的表现 / 注册时认证服务返回服务端错误」：`registerAction` 返回 `{ ok: false, message }` 后，`alert` 文字正确，邮箱、验证码、昵称、密码四个输入框值不变，昵称框无 `aria-invalid`
  - 既有的「注册成功后 redirect」用例补断言 `registerAction` 被调用时入参含 `nickname: '小艾'`
- [ ] **Step 10: 运行并确认按预期失败**
  Run: `pnpm --dir apps/web exec vitest run src/features/account/components/RegisterForm.test.tsx`
  Expected: 因找不到标签「昵称」的输入框而失败，退出码非 0。
- [ ] **Step 11: GREEN —— 改 `RegisterForm.tsx`** —— 新增 `nickname` 状态；在验证码行与 `PasswordField` 之间渲染 `<TextField id="nickname" label="昵称" value={nickname} onChange={setNickname} error={fieldErrors['nickname']} autoComplete="nickname" />`（不加 `maxLength`，不加提示）；`handleSubmit` 把 `nickname` 传给 `validateRegister`，聚焦分支加 `case 'nickname'`（`document.getElementById('nickname')`）；`registerAction` 调用带 `nickname`。样式沿用 `TextField`，不新增 CSS。
- [ ] **Step 12: 运行并确认通过，再跑全量**
  Run: `pnpm --dir apps/web exec vitest run src/features/account src/lib/auth-api`
  Expected: 全部通过。
  Run: `make lint typecheck test`
  Expected: 退出码 0（`tsc --noEmit` 无输出）。
- [ ] **Step 13: 提交** —— `git add apps/web/src/features/account apps/web/src/lib/auth-api`，提交信息 `fix(web): ask for a nickname on the register page and send it`。

### Task 2: 服务端昵称错误的识别与就地显示

- OpenSpec tasks: 2.1、2.2
- Proves: account / 认证服务拒绝昵称时就地提示（昵称被认证服务拒绝、改正昵称后重新提交、其他原因的 400 不显示在昵称框下）
- Files:
  - Modify: `apps/web/src/lib/auth-api/types.ts`（`ApiError` 加 `field?: 'nickname'`）、`errors.ts`、`errors.test.ts`
  - Modify: `apps/web/src/features/account/actions/register.ts`、`register.test.ts`
  - Modify: `apps/web/src/features/account/components/RegisterForm.tsx`、`RegisterForm.test.tsx`
- Interfaces:
  - Consumes: Task 1 的 `FieldName`、`registerAction`、昵称输入框 `id="nickname"`；`stub.failNext('register', { status, body })`
  - Produces: `ApiError.field?: 'nickname'`；`NICKNAME_INVALID_MESSAGES: readonly string[]`（从 `errors.ts` 导出，只用来识别：中文「名字需要 1 到 20 个字符，不能包含换行」与英文「Names must be 1 to 20 characters and can't contain line breaks」）；`NICKNAME_REJECTED_MESSAGE = '昵称需要 1 到 20 个字符，不能包含换行'`（从 `errors.ts` 导出，页面自己的文案）；`registerAction` 的失败结果在昵称错误时带 `field: 'nickname'` 与 `message: NICKNAME_REJECTED_MESSAGE`（不带服务端原文）

- [ ] **Step 1: RED —— 写失败的用例**
  - `errors.test.ts`：名称含「认证服务拒绝昵称时就地提示」。`normalizeError({ operation: 'register', status: 400, body })` 当 `body.message` 为 `['名字需要 1 到 20 个字符，不能包含换行']`、为同一字符串、为英文数组、为 `['email must be shorter than or equal to 320 characters', '名字需要 1 到 20 个字符，不能包含换行']` 时，都得到 `{ kind: 'business', status: 400, message: NICKNAME_REJECTED_MESSAGE, field: 'nickname' }`（`message` 不是命中的服务端原文，也不含「名字」）；`message` 为 `['email must be shorter than or equal to 320 characters']`、`'验证码错误或已过期'` 时没有 `field`（前者保持既有的 `INVALID_INPUT_MESSAGE` 归一）；同一段昵称文案用在 `operation: 'login'` 时没有 `field`。
  - `register.test.ts`：`stub.failNext('register', { status: 400, body: { statusCode: 400, message: ['名字需要 1 到 20 个字符，不能包含换行'], error: 'Bad Request' } })`，合格入参 → 返回 `{ ok: false, field: 'nickname', message: '昵称需要 1 到 20 个字符，不能包含换行' }`（页面自己的文案，不是替身返回的「名字…」），不写 Cookie；`failNext` 注入 400「验证码错误或已过期」→ 返回的 `field` 为 `undefined`。
  - `RegisterForm.test.tsx`：`registerAction` 返回 `{ ok: false, field: 'nickname', message: '昵称需要 1 到 20 个字符，不能包含换行' }` → 昵称框 `aria-invalid="true"`、获得焦点、`aria-describedby` 指向的文字为该文案，页面没有 `alert`，四个输入框值不变；随后把昵称改为「小艾二号」再点提交，`registerAction` 被调用第 2 次且入参昵称为「小艾二号」；返回不带 `field` 的失败时，`alert` 出现，昵称框无 `aria-invalid`。
- [ ] **Step 2: 运行并确认按预期失败**
  Run: `pnpm --dir apps/web exec vitest run src/lib/auth-api/errors.test.ts src/features/account/actions/register.test.ts src/features/account/components/RegisterForm.test.tsx`
  Expected: 三组新用例失败（没有 `field`；昵称错误显示成表单上方的 `alert`），其余通过，退出码非 0。
- [ ] **Step 3: GREEN** —— `types.ts`：`ApiError` 加 `field?: 'nickname'`。`errors.ts`：导出 `NICKNAME_INVALID_MESSAGES`；在 `normalizeError` 里、通用 4xx 分支之前加：`operation === 'register' && status === 400` 且 `body.message`（字符串或数组中任一条）命中其中一条时返回 `{ kind: 'business', status: 400, message: NICKNAME_REJECTED_MESSAGE, field: 'nickname' }`（新增导出的常量，页面自己的文案，不返回命中的服务端原文），找不到则走原有逻辑。`register.ts`：失败返回里加 `field: registerResult.error.field`。`RegisterForm.tsx`：失败结果带 `field === 'nickname'` 时 `setFieldErrors({ nickname: result.message })` 并聚焦昵称框，其他失败仍 `setFormError`；两个分支都要复位防重复提交的标记。
- [ ] **Step 4: 运行并确认通过，再跑全量**
  Run: `pnpm --dir apps/web exec vitest run src/lib/auth-api src/features/account`
  Expected: 全部通过。
  Run: `make lint typecheck test`
  Expected: 退出码 0。
- [ ] **Step 5: 提交** —— `git add apps/web/src/lib/auth-api apps/web/src/features/account`，提交信息 `fix(web): show the account service's nickname error under the nickname field`。

### Task 3: 测试替身要求昵称并按真实规则校验

- OpenSpec tasks: 3.1
- Proves: 替身与真实服务一致（design.md D7）；间接支撑 account / 认证服务拒绝昵称时就地提示、注册输入校验 的端到端用例
- Files:
  - Modify: `apps/web/src/testing/auth-stub/server.ts`、`server.test.ts`、`cli.test.ts`
- Interfaces:
  - Consumes: 无（刻意不引用站点的 `validateNickname`，规则是独立的第二份实现）
  - Produces: 替身 `POST /api/auth/register` 的行为：请求体缺少 `nickname`、或 `nickname` 不是合格昵称 → 400，body 为 `{ statusCode: 400, message: ['名字需要 1 到 20 个字符，不能包含换行'], error: 'Bad Request' }`；检查顺序为昵称、密码、验证码；成功时账号昵称是去掉首尾空白的请求值

- [ ] **Step 1: RED —— 写失败的替身用例** —— `server.test.ts`：已有的所有 `post('/auth/register', …)` 补 `nickname: '小艾'`；新增 `describe('认证服务替身契约 / 昵称规则与真实服务一致')`：缺昵称、`''`、`'   '`、`'汉'.repeat(21)`、两字之间夹 U+2028 的字符串、两字之间夹换行符的字符串 → 状态 400 且 `body.message` 为上述单元素数组、`body.error` 为 `'Bad Request'`；`'😀'.repeat(20)` → 201；`'  小艾  '` → 201 且 `user.nickname` 为 `'小艾'`；顺序用例：昵称不合格且密码 `weak` → 返回昵称数组而不是密码文案；昵称合格、密码 `weak`、验证码错误 → 返回密码文案。`cli.test.ts` 第 100 行附近的注册请求体补 `nickname: '小艾'`。
- [ ] **Step 2: 运行并确认按预期失败**
  Run: `pnpm --dir apps/web exec vitest run src/testing/auth-stub`
  Expected: 缺昵称等用例失败（得到 201 而不是 400），退出码非 0。
- [ ] **Step 3: GREEN** —— 在 `server.ts` 的 `register` 分支最前面校验昵称：新增文件内私有函数 `parseProfileName(raw: unknown): string | null`（字符串、`trim()` 后按码点 1 至 20、不含 `/[\p{Cc}\p{Zl}\p{Zp}]/u`），旁边注释写明它对应「我的秘书」`backend/src/users/profile-name.ts`；不合格返回上述 400；合格后沿用现有的密码与验证码检查，并把 `nickname` 存成 `parseProfileName` 的返回值，删除用邮箱前缀当昵称的那行。
- [ ] **Step 4: 运行并确认通过，再跑全量**
  Run: `pnpm --dir apps/web exec vitest run src/testing/auth-stub`
  Expected: 全部通过。
  Run: `make lint typecheck test`
  Expected: 退出码 0（Task 1 已让动作发送昵称，`register.test.ts` 等依赖替身的用例不受影响）。
- [ ] **Step 5: 提交** —— `git add apps/web/src/testing/auth-stub`，提交信息 `test(web): make the auth stub require and validate the nickname like the real service`。

### Task 4: 端到端用例与操作文档

- OpenSpec tasks: 4.1、4.2、4.3
- Proves: account / 邮箱验证码注册并自动登录、注册输入校验、认证服务拒绝昵称时就地提示 的端到端 Scenario；deploy/README.md 的冒烟步骤与注册页一致（纯文档，无 RED，替代验证见 Step 7）
- Files:
  - Modify: `apps/web/e2e/register.spec.ts`
  - Modify: `apps/web/e2e/login.spec.ts`（第 184 行附近的注册步骤与随后的昵称断言）、`credentials.spec.ts`（第 102 行附近）、`rate-limit-headers.spec.ts`（第 35 行附近）、`keyboard.spec.ts`（只用键盘注册的用例）
  - Modify: `deploy/README.md`（第 311 行）
- Interfaces:
  - Consumes: 替身 `stub.setLegal`、`stub.issueCode`、`stub.failNext`、`stub.requests`（`e2e/support/stub.ts`）；Task 1 至 Task 3 的页面与替身行为
  - Produces: 无（叶子 Task）

- [ ] **Step 1: RED —— 确认既有用例按预期失败**
  Run: `make e2e E2E_ARGS="e2e/register.spec.ts"`
  Expected: 填写注册表单但没填昵称的用例失败（页面出现「请输入昵称」，地址没有离开 /register），退出码非 0。
- [ ] **Step 2: 更新 `register.spec.ts` 的既有用例** —— 每个填写注册表单的用例在验证码之后加 `page.getByLabel('昵称').fill('小艾')`；「注册成功后访问 /account」断言 `main` 里可见「小艾」；「验证码错误时不创建账号」补断言四个输入框值保留、昵称框没有 `aria-invalid`。
- [ ] **Step 3: 新增用例（名称含 Scenario 名）** ——
  - 「邮箱验证码注册并自动登录 / 昵称首尾空白被去掉」：填 `'  小艾  '`，`stub.requests` 里 `register` 的 `body.nickname` 为 `'小艾'`，`/account` 显示「小艾」
  - 「注册输入校验 / 昵称为空」：昵称不填，提交后昵称框获得焦点、出现「请输入昵称」、`stub.requests` 里没有 `register`
  - 「注册输入校验 / 昵称含换行类字符」：`fill` 一个「小」与「艾」之间夹 U+2028 的字符串 → 「昵称不能包含换行」
  - 「注册输入校验 / 表情按一个字符计算」：`fill('😀'.repeat(20))` → 地址变为 `/`，请求体昵称为这 20 个表情
  - 「认证服务拒绝昵称时就地提示 / 昵称被认证服务拒绝」：`stub.failNext('register', { status: 400, body: { statusCode: 400, message: ['名字需要 1 到 20 个字符，不能包含换行'], error: 'Bad Request' } })`，合格输入提交 → 昵称框下出现「昵称需要 1 到 20 个字符，不能包含换行」、页面上没有「名字」二字、焦点在昵称框、其余三个输入框值保留、地址仍为 /register，随后访问 /account 被引导到 `/login?next=%2Faccount`
  - 「认证服务拒绝昵称时就地提示 / 改正昵称后重新提交」：接上例把昵称改为「小艾二号」再提交 → 地址 `/`，`/account` 显示「小艾二号」
- [ ] **Step 4: 更新其他 e2e** —— `login.spec.ts`：注册步骤补昵称，随后断言显示该昵称（不再是「alice」）；`credentials.spec.ts`、`rate-limit-headers.spec.ts`：注册步骤补昵称；`keyboard.spec.ts`：「只用键盘完成注册」在第一次提交失败后，焦点应在昵称框（密码、昵称都空时先提示昵称），输入昵称后 Tab 到密码框，再输入密码、依次 Tab 到「注册并登录」提交成功。
- [ ] **Step 5: 运行并确认通过**
  Run: `make e2e E2E_ARGS="e2e/register.spec.ts"`
  Expected: 全部通过。
  Run: `make e2e`
  Expected: 退出码 0（含可访问性与小屏用例对 /register 的检查）。
- [ ] **Step 6: 更新 `deploy/README.md` 第 311 行** —— 「把邮件里的验证码和密码填进注册表单」改为「把邮件里的验证码、自己取的昵称（1 至 20 个字符）和密码填进注册表单」，其余文字不变。纯文档，所以没有 RED。
- [ ] **Step 7: 替代验证并提交**
  Run: `bash deploy/tests/run.sh`
  Expected: 末行 `--- 测试结果：通过 N / 失败 0 ---`。
  `git add apps/web/e2e deploy/README.md`，提交信息 `test(web): fill the nickname in the register end-to-end flows` 与 `docs(deploy): mention the nickname in the manual account smoke steps`（可分两次提交）。

### Task 5: 全量验证与证据

- OpenSpec tasks: 5.1
- Proves: 全部 Scenario 在最终树上绿灯；DoD 的「全量测试、构建、lint 通过且有证据」
- Files:
  - Create: `openspec/changes/fix-register-nickname/verification.md`（「## Implementation Evidence」：时间、commit、命令与结果、Scenario → 测试覆盖表、Baseline Compliance 自检）
  - Modify: `openspec/changes/fix-register-nickname/tasks.md`（勾选已完成项）
- Interfaces:
  - Consumes: Task 1 至 Task 4 的提交
  - Produces: 最终 commit SHA 与证据，供新会话的 `/openspec-verify-change` 使用

- [ ] **Step 1: 全量检查**
  Run: `make check`
  Expected: 退出码 0（含 `api-contract` 无差异、`lint`、`typecheck`、`test`、`build`、`deploy-check`）。
  Run: `make e2e`
  Expected: 退出码 0。
- [ ] **Step 2: 密钥扫描** —— 与 CI 同一调用：`gitleaks git .`（本机没有就用与 CI 相同版本 8.30.1、配置 `.gitleaks.toml` 的官方镜像运行；工作区是 git worktree，要把主仓库的 `.git` 目录一并挂进容器）。Expected: 0 条发现。
- [ ] **Step 3: 截图（协调者要求，不属于规格）** —— 用 Playwright 对本地站点（`make e2e` 同一套替身与端口）截两张图存到 `.superpowers/reports/`：`fix-register-nickname-register-light.png`（浅色外观的注册页，含昵称框）与 `fix-register-nickname-nickname-error.png`（昵称报错状态）；截图只用临时脚本，不新增进仓库的测试或依赖，脚本用完删除。
- [ ] **Step 4: 写 verification.md 并勾选 tasks.md** —— 按 design.md 的 Baseline Compliance 表自检；覆盖表列出每个 Scenario 对应的测试名；失败要逐个点名，包括不是本次造成的；不要把子 Agent 的自述当证据。
- [ ] **Step 5: 提交** —— `git add openspec/changes/fix-register-nickname/verification.md openspec/changes/fix-register-nickname/tasks.md`，提交信息 `docs(spec): record the implementation evidence for fix-register-nickname`。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1（A：Step 1 至 4） |
| 1.2 | Task 1（B：Step 5 至 8） |
| 1.3 | Task 1（C：Step 9 至 13） |
| 2.1 | Task 2（Step 1 至 3 的 `errors.ts`、`register.ts` 部分） |
| 2.2 | Task 2（Step 1 至 3 的 `RegisterForm.tsx` 部分、Step 4、5） |
| 3.1 | Task 3 |
| 4.1 | Task 4（Step 1 至 3、5） |
| 4.2 | Task 4（Step 4、5） |
| 4.3 | Task 4（Step 6、7） |
| 5.1 | Task 5 |
