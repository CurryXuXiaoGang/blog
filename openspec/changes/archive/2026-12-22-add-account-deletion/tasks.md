# Tasks

## 1. 认证客户端与测试替身支持注销接口

- [x] 1.1 在认证客户端新增 `deleteAccount(accessToken, ctx)`：`DELETE /users/me`，只带 Bearer，用 `parseSuccess` 校验，`401` 归一为 `unauthorized`（Req: 确认后注销账号并结束登录态；Verify: `pnpm --dir apps/web exec vitest run src/lib/auth-api` 通过，覆盖请求方法与路径、请求头不含服务密钥与来源地址、成功、401、500、网络失败、响应格式不符）
- [x] 1.2 在测试替身新增 `DELETE /api/users/me` 与 `delayNext(op, ms)`（Req: 确认后注销账号并结束登录态；Verify: `pnpm --dir apps/web exec vitest run src/testing/auth-stub` 通过，覆盖无令牌与无效令牌得 401、成功后用户与令牌被删除、同邮箱再登录得 401、`delayNext` 先延迟再成功）

## 2. 注销主路径：入口、确认、成功

- [x] 2.1 实现 `deleteAccountAction` 的跨站校验、续期、注销与成功分支（Req: 确认后注销账号并结束登录态、跨站写请求被拒绝；Verify: `pnpm --dir apps/web exec vitest run src/features/account/actions/delete-account.test.ts` 通过，覆盖成功清会话并跳 `/?notice=account-deleted`、续期后用新令牌注销且顺序先续期后注销、跨站时不调认证服务、日志不含令牌）
- [x] 2.2 实现 `DeleteAccountPanel`（入口、确认面板、取消、焦点管理、防重复提交）与样式，并渲染到 `/account`（Req: 账号页提供注销入口并要求二次确认；Verify: `DeleteAccountPanel.test.tsx` 与 `app/account/page.test.tsx` 通过，`no-hardcoded-values.test.ts` 与 `tokens.test.ts` 仍通过）
- [x] 2.3 实现 `AccountDeletedNotice` 并放入首页，首页保持静态（Req: 确认后注销账号并结束登录态；Verify: `AccountDeletedNotice.test.tsx` 与 `app/page.test.tsx` 通过，无查询参数时首页 HTML 不含提示）
- [x] 2.4 补注销主路径的端到端用例（Req: 账号页提供注销入口并要求二次确认、确认后注销账号并结束登录态、跨站写请求被拒绝；Verify: `make e2e E2E_ARGS="e2e/account-deletion.spec.ts"` 与 `e2e/cross-site.spec.ts`、`e2e/account.spec.ts` 通过，覆盖入口与确认说明、取消、访客无入口、注销成功、先续期、连续点击、不带服务密钥与来源地址、bob 不受影响、跨站注销）

## 3. 失败与登录失效

- [x] 3.1 实现 `deleteAccountAction` 的失败与失效分支，并在面板内显示失败提示（Req: 注销失败时可重试、注销时登录已失效；Verify: `delete-account.test.ts` 与 `DeleteAccountPanel.test.tsx` 通过，覆盖 500、网络失败、续期网络失败时统一返回「注销失败，请稍后重试」且 Cookie 不变，没有会话与 401 时清会话并跳 `/login?next=%2Faccount`）
- [x] 3.2 补失败与失效的端到端用例（Req: 注销失败时可重试、注销时登录已失效；Verify: `make e2e E2E_ARGS="e2e/account-deletion.spec.ts"` 通过，覆盖 500、不可达后重试成功、续期网络失败、点击时已没有会话、认证服务拒绝访问令牌）

## 4. 可访问性与小屏

- [x] 4.1 补键盘、焦点与读屏提示的验证，必要时修正面板（Req: 注销流程的可访问性与小屏表现；Verify: `make e2e E2E_ARGS="e2e/keyboard.spec.ts"` 通过，覆盖只用键盘完成注销、取消后焦点回到入口、失败与成功提示为 alert 角色）
- [x] 4.2 补浅色、深色对比度与 320px 的验证，必要时修正样式（Req: 注销流程的可访问性与小屏表现；Verify: `make e2e E2E_ARGS="e2e/a11y.spec.ts"` 与 `e2e/responsive.spec.ts` 通过，面板展开且失败提示显示的状态下 axe 无 serious 或 critical 违规，320px 下无横向滚动条；最后 `make check` 与 `make e2e` 全量通过）

## Workflow follow-up

- owner 2026-12-21 决定不做合并前的线上联调（本机连不上 curryxu.com），改为部署后、开放注册前，用一个测试账号对线上「我的秘书」走一遍注销：确认站点收到成功响应、会话被清、首页出现提示、随后用该邮箱无法登录、「我的秘书」App 里该账号已注销；结果记入 verification.md 的 Human Acceptance。
- 归档后由基线维护人决定是否另开基线 PR：docs/baseline/design.md §6 的「30 天删除期」措辞，以及 docs/baseline/arch.md 遗留事项「账号注销与数据导出的对接」。
- G2 通过后用 /openspec-archive-change 归档。
