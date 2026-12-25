# Implementation Plan: add-account-deletion

Spec: openspec/changes/add-account-deletion/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 在 `/account` 加「注销账号」：二次确认后，站点服务端调「我的秘书」`DELETE /users/me`，成功清会话 Cookie、回首页并提示，失败就地提示、可重试。

**Architecture:** 认证客户端（`lib/auth-api`）加 `deleteAccount`；Server Action `deleteAccountAction` 依次做跨站校验、续期、注销、结果分流；客户端组件 `DeleteAccountPanel` 在账号页就地展开确认面板；首页用客户端组件 `AccountDeletedNotice` 读 `?notice=account-deleted` 显示提示（首页保持静态）；测试替身补 `DELETE /api/users/me`。决策见 design.md D1–D12。

**Tech Stack:** Next.js 16（App Router）、React 19、TypeScript strict、Vitest + Testing Library、Playwright + axe。全部命令在仓库根目录执行。

**占位符：** 无。arch.md §2 的命令均已落地，下文路径与命令均为真实值。

## Global Constraints

逐字摘录，出处在行尾。

- 每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。（sdd-standard §4）
- 绿灯：以 docs/baseline/arch.md 定义的全量测试命令为准，没定义时先补进基线。不能只跑新测试文件。失败要逐个点名，包括不是你造成的。（sdd-standard §4）
- 每个 Scenario 至少由 1 个自动化测试证明；测试名包含 Requirement 或 Scenario 的名称。（sdd-standard §4）
- 绿灯 = `make check` 通过。（arch.md §2）
- 测试**不得访问真实的 AWS 资源、外部服务与 AI**：外部服务用假实现。（arch.md §2）
- 所有后端调用经 `lib/` 里**生成的**接口客户端，不在组件里散落 `fetch`；认证客户端（`lib/auth-api/`，调用「我的秘书」账号服务）除外，它是手写的。（arch.md §3）
- `features` 之间只能通过各自的 `index.ts` 互相引用；`components` 不得导入 `features`。（arch.md §3）
- 受保护页面的权限检查在**服务端**做；前端隐藏按钮不算权限。（arch.md §3）
- `strict` 打开；禁止 `any`（确需时用 `unknown` 加收窄，或写明理由）。（arch.md §4）
- 所有外部调用（HTTP、AI、邮件）**必须设置超时**。（arch.md §4）
- 日志用结构化 JSON，并经统一的脱敏过滤；**不记录密码、令牌、手机号、证件号与完整请求体**（BR-9）。（arch.md §4）
- 令牌只放 `HttpOnly`、`SameSite=Lax`（生产环境加 `Secure`）的 Cookie，写请求校验来源以防 CSRF，服务密钥只在服务端。（arch.md §7）
- 组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。（docs/baseline/design.md §2.1）
- 提示条：就地显示，带图标与文字，不用弹窗；颜色用 `*-text` 令牌，背景用 `*-soft`。（design.md §5）
- 所有功能可只用键盘完成；焦点环始终可见；可点击元素至少 24 × 24 CSS px；进度、保存状态、用量提示的变化要能被读屏读到（live region）。（design.md §7）
- 简体中文，平实、简洁；不用感叹号和表情符号；按钮用动词。（design.md §9）
- 提交约定 Conventional Commits：代码用 feat / fix / test / refactor。（CLAUDE.md）
- 本 change 不改 `apps/api`、`docs/baseline/`、`openspec/specs/`、其他 change，也不改 mysecretary。（design.md Non-Goals；CLAUDE.md 硬性规则 5）

## Tasks

文案以 specs 为准，测试里**逐字写出**，不引用实现里的常量，以免文案悄悄漂移：

- 确认标题：「确认注销账号」
- 确认说明：「这会同时注销你在「我的秘书」的账号。注销后账号立即停用，聊天记录、任务和日历数据将被清除，此操作不可逆。充值订单和点数流水会匿名保留。」
- 失败提示：「注销失败，请稍后重试」
- 成功提示：「账号已注销，「我的秘书」账号也已一并注销。」
- 成功后的跳转地址：`/?notice=account-deleted`；登录失效的跳转地址：`/login?next=%2Faccount`

### Task 1: 认证客户端新增 deleteAccount
- OpenSpec tasks: 1.1
- Proves: account / 确认后注销账号并结束登录态 / 注销请求不带服务密钥与来源地址（及支撑：成功、401、5xx、网络、超时、响应格式不符）
- Files:
  - Modify: `apps/web/src/lib/auth-api/types.ts`、`apps/web/src/lib/auth-api/client.ts`、`apps/web/src/lib/auth-api/errors.ts`
  - Test: `apps/web/src/lib/auth-api/client.test.ts`、`apps/web/src/lib/auth-api/errors.test.ts`
- Interfaces:
  - Produces: `AuthOperation` 增加 `'deleteAccount'`；`AuthApi.deleteAccount(accessToken: string, ctx: CallContext): Promise<Result<{ success: true }>>`；内部 `call()` 的 `method` 增加 `'DELETE'`。`IP_KEYED_OPS` 不变。
- RED: 先写下列测试并运行，预期失败原因是 `api.deleteAccount is not a function`（类型检查也会报缺属性）：
  1. `注销请求不带服务密钥与来源地址`：`createAuthApi({ baseUrl, serviceKey: 'K', fetchImpl })`，`deleteAccount('tok', { clientIp: '203.0.113.7' })`；断言 URL 为 `${baseUrl}/users/me`，`method` 为 `'DELETE'`，`Authorization` 为 `Bearer tok`，请求头里没有 `X-Service-Key` 与 `X-Trusted-Client-IP`。
  2. `注销成功`：响应 200 `{"success":true,"message":"账号已注销"}` → `{ ok: true, value: { success: true } }`。
  3. 响应 401 → `error.kind === 'unauthorized'`；500 → `'unavailable'`；`fetchImpl` 抛错 → `'unavailable'`。
  4. `响应格式不符`：200 与 `{}` → `ok: false`，且 `onContractMismatch` 以 `'deleteAccount'` 被调用一次。
  5. `请求挂起时按超时收尾`：`timeoutMs: 50`，`fetchImpl` 永不返回但响应 abort 信号 → `error.kind === 'unavailable'`。
  6. `errors.test.ts`：`normalizeError({ operation: 'deleteAccount', status: 401, body: { message: 'x' } })` 的 `kind` 为 `'unauthorized'`。
- GREEN: `types.ts` 加操作名与接口方法；`client.ts` 实现 `deleteAccount(accessToken, ctx)`，调用 `call('deleteAccount', { method: 'DELETE', path: '/users/me', bearer: accessToken, ctx }, parseSuccess)`；`errors.ts` 把 `deleteAccount` 加入 401 → `unauthorized` 的条件。完成后运行 `make typecheck`，给报缺属性的 `AuthApi` 测试替身补 `deleteAccount`。
- Verify: `pnpm --dir apps/web exec vitest run src/lib/auth-api` 全部通过；`make typecheck` 退出码 0。
- Commit: `feat(web): add deleteAccount to the auth api client`

### Task 2: 测试替身新增注销接口与 delayNext
- OpenSpec tasks: 1.2
- Proves: account / 确认后注销账号并结束登录态 / 注销成功、连续点击只发一次注销请求（替身支撑）
- Files:
  - Modify: `apps/web/src/testing/auth-stub/state.ts`、`apps/web/src/testing/auth-stub/server.ts`
  - Test: `apps/web/src/testing/auth-stub/server.test.ts`
- Interfaces:
  - Consumes: Task 1 的路径约定 `DELETE {baseUrl}/users/me`（替身的 `baseUrl` 以 `/api` 结尾）。
  - Produces: `StubOp` 增加 `'deleteAccount'`；`AuthStub.delayNext(op: StubOp, ms: number): void`（下一次该操作先等待 `ms` 毫秒，再按正常逻辑处理，用后即清）；`state.ts` 导出 `stubDeleteUser(state: StubState, email: string): void`（删除用户及其全部令牌）；`reset()` 同时清空待生效的延迟。
- RED: 在 `server.test.ts` 写下列测试，预期失败原因是路由返回 404：
  1. `无令牌或无效令牌得 401`：`DELETE /api/users/me` → 401，`message` 为「token 无效或已过期」。
  2. `注销成功后用户与令牌失效`：seed alice 并取令牌；`DELETE` 带 Bearer → 200，正文 `{ success: true, message: '账号已注销' }`；随后同一令牌调 `me` → 401，`login` alice → 401「邮箱或密码错误」，旧刷新令牌调 `refresh` → 401。
  3. `注销只影响当事人`：同时 seed bob；alice 注销后 bob 的 `me` 仍为 200。
  4. `delayNext 先延迟再成功`：`delayNext('deleteAccount', 200)`，请求耗时 ≥ 200 ms 且 200 成功；第二次请求不再延迟。
  5. `failNext('deleteAccount', { status: 500 })` 生效；`reset()` 清掉未用完的延迟。
- GREEN: `server.ts` 路由加 `DELETE /api/users/me` → `deleteAccount`；处理逻辑：取 Bearer，`stubValidateToken` 失败回 401，成功则 `stubDeleteUser`，回 200 与上述正文。`state.ts` 增加 `nextDelays: Map<StubOp, number>`，在故障检查之前消费延迟。
- Verify: `pnpm --dir apps/web exec vitest run src/testing/auth-stub` 全部通过（含原有用例）。
- Commit: `feat(web): add deleteAccount to the auth stub`

### Task 3: deleteAccountAction 的成功路径
- OpenSpec tasks: 2.1
- Proves: account / 确认后注销账号并结束登录态 / 注销成功、访问令牌过期时先续期再注销、注销过程的日志不含令牌；account / 跨站写请求被拒绝 / 跨站注销账号请求（单元层）
- Files:
  - Create: `apps/web/src/features/account/delete-account-copy.ts`、`apps/web/src/features/account/actions/delete-account.ts`
  - Test: `apps/web/src/features/account/actions/delete-account.test.ts`（模块 mock 方式照 `logout.test.ts`）
- Interfaces:
  - Consumes: `AuthApi.deleteAccount`（Task 1）；`renewIfNeeded`、`clearSession`、`defaultCoalescer`、`ACCESS_COOKIE`（`@/lib/session`）；`rejectIfCrossSite`、`getNextCookieJar`、`getCallContext`（`@/lib/session/next`）；`getAuthApi`；`getServerConfig().secureCookies`；`getServerLogger`；`FormFailure`（`features/account/types.ts`）。
  - Produces: `export type DeleteAccountState = FormFailure | null`；`export async function deleteAccountAction(_prev: DeleteAccountState, _formData: FormData): Promise<DeleteAccountState>`；`delete-account-copy.ts` 导出 `DELETE_CONFIRM_TITLE`、`DELETE_CONFIRM_BODY`、`DELETE_FAILED_MESSAGE`、`ACCOUNT_DELETED_MESSAGE`、`ACCOUNT_DELETED_PATH`（`'/?notice=account-deleted'`）、`ACCOUNT_DELETED_NOTICE`（`'account-deleted'`）。`'use server'` 文件只能导出异步函数与类型，所以常量放在 copy 文件里。
- RED: 先写下列测试，预期失败原因是模块不存在：
  1. `注销成功`：`renewIfNeeded` 返回 `{ kind: 'fresh' }`，`jar.get(ACCESS_COOKIE)` 为 `'access-1'`，`deleteAccount` 返回成功；断言 `deleteAccount` 以 `('access-1', ctx)` 调用、`clearSession(jar)` 被调用、`redirect` 以 `'/?notice=account-deleted'` 调用（mock 的 `redirect` 抛 `REDIRECT`，用 `rejects.toThrow`）。
  2. `访问令牌过期时先续期再注销`：`renewIfNeeded` 返回 `{ kind: 'renewed', tokens: { accessToken: 'new-access', refreshToken: 'new-refresh' } }`；断言 `deleteAccount` 收到 `'new-access'`，且 `renewIfNeeded` 的调用序号小于 `deleteAccount`。
  3. `访问令牌 10 秒后到期也先续期`：用真实的 `renewIfNeeded`（`vi.importActual`），Cookie 里放 `exp = now + 10` 的令牌，替身 `refresh` 返回新令牌；断言 `refresh` 被调用且 `deleteAccount` 用的是新令牌。
  4. `跨站注销账号请求`：`rejectIfCrossSite` 返回 `{ ok: false, message }`；结果为 `{ ok: false, message }`，`getAuthApi`、`clearSession`、`redirect` 都没被调用。
  5. `注销过程的日志不含令牌`：用真实 `createLogger({ sink, secrets: ['K'] })` 替换 `getServerLogger`，跑成功路径；所有日志行里不含访问令牌、刷新令牌与 `K`，且含事件名 `account_delete_succeeded`。
- GREEN: 实现 `deleteAccountAction`：① `rejectIfCrossSite`，失败返回 `{ ok: false, message }`；② `renewIfNeeded({ api, jar, ctx, nowMs: Date.now(), secure, coalesce: defaultCoalescer })`，`fresh` 取 `jar.get(ACCESS_COOKIE)`，`renewed` 取 `outcome.tokens.accessToken`；③ 调 `api.deleteAccount`，成功则 `clearSession`、记 `account_delete_succeeded`（无字段）、`redirect(ACCOUNT_DELETED_PATH)`。本 Task 未覆盖的分支（续期为 `none / rejected / unavailable`，注销未成功）一律先 fail-closed 返回 `{ ok: false, message: DELETE_FAILED_MESSAGE }`，Task 7 再细分。
- Verify: `pnpm --dir apps/web exec vitest run src/features/account/actions/delete-account.test.ts` 5 个用例通过。
- Commit: `feat(web): add deleteAccountAction success path`

### Task 4: DeleteAccountPanel 与账号页入口
- OpenSpec tasks: 2.2
- Proves: account / 账号页提供注销入口并要求二次确认 / 点击入口后出现确认说明、取消后不注销；account / 确认后注销账号并结束登录态 / 连续点击只发一次注销请求（组件层）；account / 注销流程的可访问性与小屏表现 / 取消后焦点回到入口（组件层）
- Files:
  - Create: `apps/web/src/features/account/components/DeleteAccountPanel.tsx`、`apps/web/src/features/account/components/delete-account.module.css`
  - Modify: `apps/web/src/app/account/page.tsx`（已登录分支里 `<LogoutButton />` 之后渲染 `<DeleteAccountPanel />`，`unavailable` 分支不渲染）、`apps/web/src/features/account/index.ts`（导出 `DeleteAccountPanel`）
  - Test: `apps/web/src/features/account/components/DeleteAccountPanel.test.tsx`、`apps/web/src/app/account/page.test.tsx`（追加 mock `@/features/account/actions/delete-account`，并断言已登录页面有「注销账号」按钮、`unavailable` 页面没有）
- Interfaces:
  - Consumes: `deleteAccountAction`、`DeleteAccountState`（Task 3）。失败提示（`FormAlert`）由 Task 7 加入，本 Task 不渲染。
  - Produces: `'use client'` 组件 `export function DeleteAccountPanel(): JSX.Element`。DOM 约定（后续 e2e 依赖）：入口 `button`「注销账号」带 `aria-expanded` 与 `aria-controls`；展开后是 `section`（`aria-labelledby` 指向标题），标题为 `h2`「确认注销账号」且 `tabIndex={-1}`，其后是说明段落，按钮顺序为「取消」「确认注销」；「确认注销」是 `<form action={dispatch}>` 内的 `type="submit"`。
- RED: 组件测试（`vi.mock` 动作模块），预期失败原因是组件不存在：
  1. `点击入口后出现确认说明`：点击「注销账号」后，`h2`「确认注销账号」获得焦点；说明段落文字与上文**逐字相同**；「取消」「确认注销」两个按钮存在；入口 `aria-expanded` 为 `true`；动作未被调用。
  2. `取消后不注销`：点击「取消」，面板消失，焦点回到「注销账号」按钮，动作未被调用。
  3. `确认后提交一次`：点击「确认注销」，动作被调用一次。
  4. `连续点击只发一次注销请求`：动作返回永不结束的 Promise，对「确认注销」连续点击两次，动作只被调用一次，按钮文字变为「注销中…」。
  5. `app/account/page.test.tsx`：已登录渲染结果含「注销账号」，`unavailable` 渲染结果不含。
- GREEN: `useActionState(deleteAccountAction, null)` 驱动；`open` 状态控制面板；展开后用 effect 把焦点给标题，取消后把焦点还给入口（`ref`）；沿用 `LoginForm` 的 `submittingRef` 防重复，`isPending` 时按钮文字为「注销中…」且不 `disabled`。`delete-account.module.css` 按 design.md D9：入口与「取消」同 `logout-button.module.css` 的次要按钮样式；「确认注销」为次要按钮加 `var(--danger-text)` 文字、`var(--danger)` 边框，悬停底 `var(--danger-soft)`；面板 `var(--surface)` 底、`var(--border)` 边框、`var(--radius-md)`；按钮高度 `var(--control-height)`；两个按钮之间用 `var(--space-*)` 间距分开；焦点环用 `var(--focus-ring)` 与 `var(--focus-ring-offset)`。只用令牌，不写死任何色值与像素。
- Verify: `pnpm --dir apps/web exec vitest run src/features/account/components/DeleteAccountPanel.test.tsx src/app/account/page.test.tsx src/styles` 全部通过（`src/styles` 里的 `no-hardcoded-values.test.ts` 与 `tokens.test.ts` 会扫描新样式文件）。
- Commit: `feat(web): add the delete account panel to the account page`

### Task 5: 首页成功提示 AccountDeletedNotice
- OpenSpec tasks: 2.3
- Proves: account / 确认后注销账号并结束登录态 / 注销成功（首页提示）；account / 注销流程的可访问性与小屏表现 / 成功提示会被读屏朗读（组件层）；account / 账号入口与账号页 / 公开页面不随登录态变化（回归）
- Files:
  - Create: `apps/web/src/features/account/components/AccountDeletedNotice.tsx`
  - Modify: `apps/web/src/app/page.tsx`（用 `Suspense fallback={null}` 包住 `<AccountDeletedNotice />`，放在 `<article>` 之前）、`apps/web/src/features/account/index.ts`（导出）
  - Test: `apps/web/src/features/account/components/AccountDeletedNotice.test.tsx`、`apps/web/src/app/page.test.tsx`
- Interfaces:
  - Consumes: `ACCOUNT_DELETED_MESSAGE`、`ACCOUNT_DELETED_NOTICE`（Task 3）；`FormAlert tone="success"`（自带 `role="alert"`）；`useSearchParams`（`next/navigation`）。
  - Produces: `'use client'` 组件 `export function AccountDeletedNotice(): JSX.Element | null`。
- RED: 预期失败原因是组件不存在：
  1. `成功提示会被读屏朗读`：`useSearchParams` 返回 `new URLSearchParams('notice=account-deleted')`，渲染后 `getByRole('alert')` 的文字为「账号已注销，「我的秘书」账号也已一并注销。」。
  2. `提示参数取其他值或没有路由上下文时不渲染`：`notice=other`、空参数、`useSearchParams()` 返回 `null`，三种情况下都没有 `alert`，也不抛错。
  3. `app/page.test.tsx`：渲染 `HomePage`，仍只有一个 `h1`，且没有 `alert`。若 `useSearchParams` 在无路由上下文的 jsdom 里抛错，则在该测试里 mock `next/navigation`。
- GREEN: `useSearchParams()` 为 `null` 或 `get('notice') !== ACCOUNT_DELETED_NOTICE` 时返回 `null`，否则渲染 `<FormAlert tone="success">{ACCOUNT_DELETED_MESSAGE}</FormAlert>`。首页保持不依赖请求的静态页面，不读 `searchParams` prop。
- Verify: `pnpm --dir apps/web exec vitest run src/features/account/components/AccountDeletedNotice.test.tsx src/app/page.test.tsx` 通过；`pnpm --dir apps/web build` 输出里 `/` 仍标为静态（`○`）。
- Commit: `feat(web): show an account deleted notice on the home page`

### Task 6: 注销主路径的端到端验收
- OpenSpec tasks: 2.4
- Proves: account / 账号页提供注销入口并要求二次确认 / 三个 Scenario；account / 确认后注销账号并结束登录态 / 注销成功、访问令牌过期时先续期再注销、连续点击只发一次注销请求、注销请求不带服务密钥与来源地址；account / 跨站写请求被拒绝 / 跨站注销账号请求
- Files:
  - Create: `apps/web/e2e/account-deletion.spec.ts`
  - Modify: `apps/web/e2e/cross-site.spec.ts`（追加 `跨站写请求被拒绝 / 跨站注销账号请求`：带 `Origin: https://evil.example` 向 `/account` POST，状态 403，`stub.requests` 长度 0，随后访问 `/account` 仍显示昵称）
- Interfaces:
  - Consumes: `test`、`expect`（`./support/stub`）；`loginAs`、`makeSessionCookies`（`./support/session`）；替身的 `delayNext`、`failNext`、`requests`（Task 2）；Task 4、5 的 DOM 约定。
  - Produces: 无。
- RED（例外，sdd-standard §4）: 本 Task 只补端到端验收，被验收的行为已由 Task 3–5 先红后绿；e2e 走真实接线，首次运行即是验证。替代验证：每个用例首次运行必须通过；若失败，按 systematic-debugging 在出问题的那一层先补一个能复现的失败单元或组件测试，再修实现，不得放宽断言。用例（名称以 Requirement / Scenario 开头）：
  1. `点击入口后出现确认说明`、`取消后不注销`（`stub.requests` 中没有 `deleteAccount`，刷新后仍显示昵称「alice」）、`访客看不到注销入口`（未登录访问 `/account` 跳登录页，没有「注销账号」按钮）。
  2. `注销成功`：登录、打开面板、点「确认注销」；地址路径为 `/`，页面有 `alert` 与成功提示；两个会话 Cookie 都不在；替身记录恰好一条 `deleteAccount`，其 `authorization` 为 `Bearer <此前的访问令牌>`；再访问 `/account` 跳 `/login?next=%2Faccount`；在首页刷新，提示仍在，`deleteAccount` 记录仍是一条。
  3. `注销只影响当事人`：同时 seed bob 并取令牌；alice 注销后，用 bob 的令牌直接请求替身的 `/users/me` 仍为 200。
  4. `访问令牌过期时先续期再注销`：登录、打开面板后，用 `stub.mintTokens(..., { accessSec: -100, refreshSec: 86400 })` 覆盖 Cookie，再点「确认注销」；替身记录里 `refresh` 出现在 `deleteAccount` 之前，`deleteAccount` 的令牌不等于过期令牌，最终地址路径为 `/`。
  5. `连续点击只发一次注销请求`：`stub.delayNext('deleteAccount', 1000)`，对「确认注销」做 `dblclick`；`deleteAccount` 记录恰好一条，最终地址路径为 `/`。
  6. `注销请求不带服务密钥与来源地址`：`page.context().setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.7' })`，走一遍注销；`deleteAccount` 记录的请求头里没有 `x-service-key` 与 `x-trusted-client-ip`。
- GREEN: 无实现代码；若用例暴露缺陷，按上面的替代验证处理。
- Verify: `make e2e E2E_ARGS="e2e/account-deletion.spec.ts"` 与 `make e2e E2E_ARGS="e2e/cross-site.spec.ts"` 全部通过。
- Commit: `test(web): e2e for the account deletion happy path`

### Task 7: 失败与登录失效分支，面板显示失败提示
- OpenSpec tasks: 3.1
- Proves: account / 注销失败时可重试 / 认证服务返回服务端错误、续期时网络失败不注销也不退出登录；account / 注销时登录已失效 / 点击时已没有会话、认证服务拒绝访问令牌；account / 注销流程的可访问性与小屏表现 / 失败提示会被读屏朗读（组件层）
- Files:
  - Modify: `apps/web/src/features/account/actions/delete-account.ts`、`apps/web/src/features/account/components/DeleteAccountPanel.tsx`
  - Test: `apps/web/src/features/account/actions/delete-account.test.ts`、`apps/web/src/features/account/components/DeleteAccountPanel.test.tsx`
- Interfaces:
  - Consumes: Task 3 的动作与 `DeleteAccountState`；Task 4 的面板。
  - Produces: 动作的完整分流（design.md D3）：续期 `none` 或 `rejected` → `clearSession` 后 `redirect('/login?next=%2Faccount')`；续期 `unavailable` → 返回失败、不改 Cookie、不调用 `deleteAccount`；`deleteAccount` 为 `unauthorized` → `clearSession` 后 `redirect('/login?next=%2Faccount')`；其他失败 → 返回 `{ ok: false, message: '注销失败，请稍后重试' }`，不改 Cookie，记 `account_delete_failed`（字段只有 `status`、`kind`）。
- RED: 先写下列测试，预期失败原因是当前一律返回失败而不跳转，或日志事件不存在：
  1. 动作 `认证服务返回服务端错误`：`deleteAccount` 返回 `{ ok: false, error: { kind: 'unavailable', status: 500, message } }` → 返回失败文案，`clearSession` 与 `redirect` 都没被调用，日志含 `account_delete_failed` 且字段只有 `status: 500`、`kind: 'unavailable'`。
  2. 动作 `响应格式不符按失败处理`：`error.status` 为 200、`kind` 为 `'unavailable'` → 同上，Cookie 不变。
  3. 动作 `续期时网络失败不注销也不退出登录`：续期 `unavailable` → `deleteAccount` 没被调用，返回失败文案，`clearSession` 没被调用。
  4. 动作 `点击时已没有会话`：续期 `none` → `deleteAccount` 没被调用，`clearSession` 被调用，`redirect('/login?next=%2Faccount')`；续期 `rejected` 同样跳转。
  5. 动作 `认证服务拒绝访问令牌`：`deleteAccount` 返回 `unauthorized` → `clearSession` 被调用，`redirect('/login?next=%2Faccount')`。
  6. 组件 `失败后面板仍在，可再次点击`：mock 动作返回 `{ ok: false, message: '注销失败，请稍后重试' }`；点「确认注销」后 `getByRole('alert')` 文字为该提示，标题、「取消」「确认注销」仍在且「确认注销」可点击，再点一次动作被调用第二次。
- GREEN: 按 Produces 补全动作分支；面板在 `state?.ok === false` 时于标题之后、按钮之前渲染 `<FormAlert tone="danger">{state.message}</FormAlert>`。
- Verify: `pnpm --dir apps/web exec vitest run src/features/account` 全部通过。
- Commit: `feat(web): handle delete account failures and expired sessions`

### Task 8: 失败与失效的端到端验收
- OpenSpec tasks: 3.2
- Proves: account / 注销失败时可重试 / 三个 Scenario；account / 注销时登录已失效 / 两个 Scenario
- Files:
  - Modify: `apps/web/e2e/account-deletion.spec.ts`
- Interfaces:
  - Consumes: Task 6 的文件与辅助函数；替身的 `failNext`、`failAll`、`revokeAll`。
  - Produces: 无。
- RED（例外，同 Task 6 的说明）: 追加用例，首次运行应全部通过：
  1. `认证服务返回服务端错误`：`failNext('deleteAccount', { status: 500 })`；点击后面板内 `alert` 文字为「注销失败，请稍后重试」，标题与两个按钮仍在，地址仍为 `/account`；随后访问 `/account` 仍显示「alice」。
  2. `认证服务不可达后重试成功`：`failNext('deleteAccount', { network: true })`；第一次点击出现失败提示且「确认注销」可点击；再点一次，地址路径为 `/`，首页有成功提示。
  3. `续期时网络失败不注销也不退出登录`：打开面板后换成过期访问令牌，`failAll('refresh', { network: true })`；点击后出现失败提示，`deleteAccount` 记录为 0 条；`failAll('refresh', null)` 后访问 `/account` 显示「alice」。
  4. `点击时已没有会话`：打开面板后 `page.context().clearCookies()`；记下 `stub.requests.length`，点击后地址为 `/login?next=%2Faccount`，`main` 含「需要登录后才能访问该页面」，`stub.requests.length` 不变，页面没有「账号已注销」。
  5. `认证服务拒绝访问令牌`：打开面板后 `stub.revokeAll()`；点击后地址为 `/login?next=%2Faccount`，两个会话 Cookie 都不在，页面没有「账号已注销」。
- GREEN: 无实现代码。
- Verify: `make e2e E2E_ARGS="e2e/account-deletion.spec.ts"` 全部通过。
- Commit: `test(web): e2e for delete account failures and expired sessions`

### Task 9: 键盘、焦点与读屏提示的验收
- OpenSpec tasks: 4.1
- Proves: account / 注销流程的可访问性与小屏表现 / 只用键盘完成注销、取消后焦点回到入口、失败提示会被读屏朗读、成功提示会被读屏朗读
- Files:
  - Modify: `apps/web/e2e/keyboard.spec.ts`；如用例失败，修正 `DeleteAccountPanel.tsx` 或 `delete-account.module.css`
- Interfaces:
  - Consumes: `keyboard.spec.ts` 里已有的 `tabUntilFocused(page, locator, maxTabs)`；Task 4 的 DOM 约定。
  - Produces: 无。
- RED（例外，同 Task 6 的说明；此处失败即暴露可访问性缺陷，修正后需保持 Task 4、7 的组件测试通过）：
  1. `只用键盘完成注销`：只用 `page.keyboard`；`tabUntilFocused` 到「注销账号」，Enter；断言 `h2`「确认注销账号」获得焦点；Tab 到「取消」，再 Tab 到「确认注销」，两者聚焦时 `toHaveCSS('outline-width', '2px')` 且 `outline-style` 为 `solid`；Enter 后地址路径为 `/`。
  2. `取消后焦点回到入口`：Tab 到「取消」按 Enter，面板消失，「注销账号」获得焦点。
  3. `失败提示会被读屏朗读`：`failNext('deleteAccount', { status: 500 })`，确认后 `getByRole('alert')` 文字为「注销失败，请稍后重试」。
  4. `成功提示会被读屏朗读`：确认成功后首页 `getByRole('alert')` 文字为「账号已注销，「我的秘书」账号也已一并注销。」。
- GREEN: 仅在用例失败时修正组件或样式，修正前先在 Task 4 / 7 的组件测试里补一条复现。
- Verify: `make e2e E2E_ARGS="e2e/keyboard.spec.ts"` 全部通过。
- Commit: `test(web): e2e keyboard and screen reader checks for account deletion`

### Task 10: 对比度、320px 与全量绿灯
- OpenSpec tasks: 4.2
- Proves: account / 注销流程的可访问性与小屏表现 / 浅色外观下的对比度、深色外观下的对比度、320px 宽度下没有横向滚动条
- Files:
  - Modify: `apps/web/e2e/a11y.spec.ts`、`apps/web/e2e/responsive.spec.ts`；如用例失败，修正 `delete-account.module.css`
- Interfaces:
  - Consumes: `a11y.spec.ts` 的 `assertAxe`、`responsive.spec.ts` 的 `assertNoHorizontalScroll`、`loginAs`、`failNext`。
  - Produces: 无。
- RED（例外，同 Task 6 的说明）：
  1. `a11y.spec.ts` 浅色与深色两个 `describe` 各追加 `/account 注销确认与失败提示`：`loginAs`，`failNext('deleteAccount', { status: 500 })`，打开面板、点「确认注销」，等 `alert` 出现，再 `assertAxe`（0 项 serious / critical，且 `color-contrast` 规则已运行）。
  2. `responsive.spec.ts` 的 320px `describe` 追加同样的状态，`assertNoHorizontalScroll`。
- GREEN: 仅在用例失败时修正样式；修正后重跑 `src/styles` 契约测试。
- Verify: `make e2e E2E_ARGS="e2e/a11y.spec.ts"`、`make e2e E2E_ARGS="e2e/responsive.spec.ts"` 通过；随后 `make check` 与 `make e2e` 全量退出码均为 0（失败要逐个点名，包括不是本 change 造成的）。命令、输出摘要与 commit SHA 写入 verification.md。
- Commit: `test(web): axe and 320px checks for the account deletion panel`

## Review Focus

spec 没有写、但最可能咬到用户的情形，每条已在所属 Task 里有对应测试：

1. 认证服务回 200 但正文不是 `{ success: true }`：按失败处理，Cookie 不变，面板仍可重试（Task 1 用例 4，Task 7 用例 2）。
2. 注销请求挂起不返回：15 秒内以失败收尾，面板可再次点击（Task 1 用例 5 验证超时，Task 7 用例 6 验证重试）。
3. 访问令牌还剩不到 30 秒就到期：按需续期后再注销，不拿快过期的令牌去调（Task 3 用例 3）。
4. 首页 `?notice=` 取其他值、为空，或没有路由上下文：不显示提示也不报错（Task 5 用例 2）。
5. 注销成功后在首页刷新：只再显示一次提示，不会再向认证服务发注销请求（Task 6 用例 2）。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 2 |
| 2.1 | Task 3 |
| 2.2 | Task 4 |
| 2.3 | Task 5 |
| 2.4 | Task 6 |
| 3.1 | Task 7 |
| 3.2 | Task 8 |
| 4.1 | Task 9 |
| 4.2 | Task 10 |
