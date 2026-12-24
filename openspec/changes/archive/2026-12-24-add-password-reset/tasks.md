# Tasks

## 1. 认证客户端与测试替身支持重置密码

- [x] 1.1 让认证客户端按用途发送验证码，并新增「重置密码」操作（`POST /auth/password/reset`，带服务密钥与访客来源地址，响应按 `{success: true}` 校验），注册页改为显式传 `register`（Req: 发送重置密码验证码、认证请求来源限流；Verify: `pnpm --dir apps/web exec vitest run src/lib/auth-api` 新增用例先红后绿：两种用途的请求体、重置请求的路径与请求体、两个请求头、响应形状不符时回调契约不符；既有注册与登录用例不变且通过）
- [x] 1.2 让测试替身按用途发码并支持重置接口，行为与「我的秘书」一致（Req: 用验证码重置密码、重置流程不泄露邮箱是否已注册；Verify: `pnpm --dir apps/web exec vitest run src/testing/auth-stub` 新增用例先红后绿：重置用途对未注册邮箱返回 200 且不记码、对已注册邮箱不返回 409；重置时密码规则先于验证码；验证码缺失、不匹配与邮箱未注册统一 400「验证码错误或已过期」；成功后旧密码登录 401、新密码 200；`fixedCode` 只对已注册邮箱生效）

## 2. 输入规则

- [x] 2.1 把注册校验里的密码规则抽成共用的 `validatePassword`，新增按邮箱、验证码、新密码顺序检查的 `validateReset`，并让注册与重置的验证码都先去掉首尾空白再校验与提交（Req: 重置密码输入校验、验证码前后的空白被去掉；Verify: `pnpm --dir apps/web exec vitest run src/features/account/validation.test.ts src/features/account/actions/register.test.ts` 新增 8 位与 64 位边界、三种密码错误、邮箱错误、验证码非 6 位数字、前后空白（半角、全角）被去掉、中间空白与 6 个空格被拒绝、多个问题只报第一个、注册动作提交去空白之后的验证码；`make e2e E2E_ARGS="e2e/register.spec.ts"` 新增注册页前后空白与 6 个空格两个用例；均先红后绿，既有注册校验用例不变且通过）

## 3. 登录页入口与重置页

- [x] 3.1 在登录页的「登录」按钮下方加「忘记密码？」链接，合法的 `next` 带到链接上，不合法或缺失时不带（Req: 登录页提供忘记密码入口；Verify: `pnpm --dir apps/web exec vitest run src/features/account/components/LoginForm.test.tsx` 新增三个 Scenario 的用例先红后绿；既有登录页用例与 `e2e/login.spec.ts`、`e2e/keyboard.spec.ts` 的 Tab 顺序断言不变且通过）
- [x] 3.2 新增 `/forgot-password` 页面与表单骨架：标题、三个输入框、新密码的「显示密码」开关、「获取验证码」与「重置密码」按钮、「返回登录」链接（保留 `next`）、已登录用户被带走、`noindex`；此时按钮只渲染不接线（Req: 忘记密码页的内容与访问；Verify: `app/forgot-password/page.test.tsx` 与 `ResetPasswordForm.test.tsx` 先红后绿；`make e2e E2E_ARGS="e2e/forgot-password.spec.ts"` 的页面、返回登录、已登录访问三类用例通过）

## 4. 发送重置密码验证码

- [x] 4.1 新增 `sendResetCodeAction`（跨站校验、邮箱校验、用途为重置、返回冷却秒数或认证服务的失败原因），并把表单里的「获取验证码」接上：不要求勾选协议、冷却倒计时、提示显示在按钮所在行的正下方、成功提示「如果该邮箱已注册，…」、已注册与未注册邮箱表现一致、不出现注册页那句独立的「该邮箱已注册」与「去登录」（Req: 发送重置密码验证码、重置流程不泄露邮箱是否已注册；Verify: `send-reset-code.test.ts` 与 `ResetPasswordForm.test.tsx` 先红后绿；`make e2e E2E_ARGS="e2e/forgot-password.spec.ts"` 的发码用例读替身 `requests` 的邮箱与用途，覆盖冷却 60 秒、请求过于频繁、每小时次数用尽、邮件发送失败、未注册邮箱）

## 5. 重置密码并回到登录页

- [x] 5.1 新增 `resetPasswordAction`（跨站校验、服务端复核输入、邮箱去首尾空白、新密码原样、成功后跳转登录页、失败返回认证服务的原因、不写日志），并把表单提交接上：失败提示显示在「重置密码」按钮正上方、输入全部保留、不改变登录态、连续点击只发一次请求（Req: 用验证码重置密码、重置成功后回到登录页、验证码前后的空白被去掉；Verify: `reset-password.test.ts` 与 `ResetPasswordForm.test.tsx` 先红后绿，日志探针不含新密码、验证码与服务密钥；`make e2e E2E_ARGS="e2e/forgot-password.spec.ts"` 的提交内容、首尾空格、验证码前后空白与中间空白、验证码错误、连续点击、新旧密码用例通过）
- [x] 5.2 让登录页在地址含 `reset=1` 时显示「密码已重置，请用新密码登录」，保留 `next`，与「需要登录后才能访问该页面」不同时出现，不认其他取值（Req: 重置成功后回到登录页；Verify: `app/login/page.test.tsx` 与 `LoginForm.test.tsx` 新增用例先红后绿；`e2e/forgot-password.spec.ts` 的重置成功、保留来源页、新密码生效旧密码失效、`reset=yes` 用例通过）
- [x] 5.3 在既有的横切 e2e 里补重置用例：跨站重置被拒绝；发码与重置都带服务密钥与来源地址，两处超出限额的提示；重置时服务端错误与发码时不可达；重置的地址栏与脚本里没有凭据，`/forgot-password` 页面里没有服务密钥（Req: 跨站写请求被拒绝、认证请求来源限流、认证服务异常时的表现、凭据不外泄、重置流程不泄露邮箱是否已注册；Verify: `make e2e E2E_ARGS="e2e/cross-site.spec.ts"`、`e2e/rate-limit-headers.spec.ts`、`e2e/resilience.spec.ts`、`e2e/credentials.spec.ts` 各自通过，新增用例名含 Requirement 与 Scenario 名，既有用例不变）

## 6. 提示在小屏可见

- [x] 6.1 让提示出现后滚动到「提示与触发按钮」同屏，减少动效偏好时不带动画，焦点留在按钮上（Req: 重置页的提示就近显示并在小屏可见；Verify: `ResetPasswordForm.test.tsx` 局部桩 `scrollIntoView` 与 `matchMedia`，断言调用参数且调用时提示已在 DOM，先红后绿；`make e2e E2E_ARGS="e2e/forgot-password.spec.ts"` 新增 375 × 320 视口用例，先把页面滚到规格给定的前置位置，再断言提示与按钮同屏，该用例对没有滚动代码的实现失败；两处紧邻按钮的 40px 判据用例通过）

## 7. 可访问性与外观

- [x] 7.1 补重置页与重置成功提示的自动化检查：浅色与深色的 axe（含错误态，及 `/login?reset=1`）、320px 无横向滚动条、只用键盘完成重置；发现的问题在本任务内修复（Req: 重置页的可访问性与外观；Verify: `make e2e E2E_ARGS="e2e/a11y.spec.ts"`、`e2e/responsive.spec.ts`、`e2e/keyboard.spec.ts` 通过，`pnpm --dir apps/web exec vitest run src/styles` 契约测试通过）

## 8. 全量验证

- [x] 8.1 在最终树上跑全量检查并记录证据（Req: 全部；Verify: `make check`、`make e2e`、`gitleaks git .`（与 CI 同一调用）通过，命令、输出摘要与 commit SHA 写入 verification.md）

## Workflow follow-up

- 另开新会话运行 `/openspec-verify-change add-password-reset`。
- 合并后由 owner 按既有流程重发站点。
- owner 在手机浏览器（iOS Safari）上用发布后的站点，只用自己的账号走一遍：登录页点「忘记密码？」，获取验证码，重置，用新密码登录（会真的发邮件、改密码）；再在软键盘弹出时点一次「获取验证码」与「重置密码」，看提示是否在屏幕内。结果写入 verification.md 的 Human Acceptance。
- 发布后用一个没有注册的邮箱点一次「获取验证码」，页面表现应与已注册邮箱逐字相同（D8）。
