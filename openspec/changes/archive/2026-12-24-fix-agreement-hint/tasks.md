# Tasks

## 1. 点「获取验证码」未勾选时，提示出现在按钮下方

- [x] 1.1 新增失败在先的组件测试，再让注册页在「获取验证码」按钮所在行之后显示提示（复用 FormAlert，外层带 id），复选框带 `aria-invalid` 与指向该提示的 `aria-describedby`，焦点移到复选框，分散的同一句文案收敛为一个常量（Req: 注册须同意协议、协议提示可被读屏读到；Verify: `pnpm --dir apps/web exec vitest run src/features/account/components/RegisterForm.test.tsx`，新增用例先红后绿，既有「未勾选时请求验证码」用例同步更新并通过）
- [x] 1.2 让发送验证码动作返回的 `field: 'agreed'` 与客户端判断显示一致（Req: 注册须同意协议；Verify: 同一测试文件新增用例，`sendCodeAction` 返回 agreed 失败时提示出现在按钮行下方）
- [x] 1.3 把 `e2e/register.spec.ts` 的「未勾选时请求验证码」改为断言提示上边缘与按钮行下边缘相距 ≤ 40px，且 `main` 内只有一个 alert（Req: 注册须同意协议、协议提示可被读屏读到；Verify: `make e2e E2E_ARGS="e2e/register.spec.ts"`，该用例对改动前的代码失败）

## 2. 点「注册并登录」与勾选后的状态切换

- [x] 2.1 让提交路径的提示显示在勾选行内，先后点击两个按钮时提示只出现在最后一处（Req: 注册须同意协议；Verify: 组件测试新增「未勾选时提交注册」「先后点击两个按钮时提示只在最后一处」，页面上提示只出现一次）
- [x] 2.2 勾选复选框时清除错误态与提示，取消勾选不触发（Req: 注册须同意协议；Verify: 组件测试新增「勾选后错误态与提示消失」，`sendCodeAction` 与 `registerAction` 均未被调用）

## 3. 勾选框错误态的外观

- [x] 3.1 给复选框与说明文字所在的 label 加 `--danger` 边框的错误态，默认态占位透明边框使说明文字不跳动，只用令牌，不改复选框原生外观（Req: 注册须同意协议；Verify: `pnpm --dir apps/web exec vitest run src/styles` 契约测试通过；`e2e/register.spec.ts` 新增「勾选框错误态的外观」，浅色读到 #EF4444 与 #B91C1C、深色读到 #F87171，`make e2e E2E_ARGS="e2e/register.spec.ts"`）

## 4. 滚动到可视区域

- [x] 4.1 在错误态渲染之后，让注册页用 `focus({ preventScroll: true })` 聚焦复选框、并对勾选行调用 `scrollIntoView({ block: 'nearest' })`，减少动效偏好时 `behavior` 为 `auto`、否则为 `smooth`（Req: 注册须同意协议、协议提示在小屏上可见；Verify: 组件测试局部桩 `scrollIntoView` 与 `matchMedia`，断言调用参数，并断言调用时提示已在 DOM 中，先红后绿）
- [x] 4.2 在 `e2e/register.spec.ts` 新增 375 × 480 视口用例（先断言点击前复选框下边缘在视口之外）：点「获取验证码」后提示与复选框都在视口内；填好表单、页面滚到底后点「注册并登录」，提示与复选框都在视口内；减少动效偏好下点击后连读两次 `scrollY`（间隔 500ms），首次大于 0 且两次相同（Req: 协议提示在小屏上可见；Verify: `make e2e E2E_ARGS="e2e/register.spec.ts"`）

## 5. 键盘、读屏、对比度与 320px 回归

- [x] 5.1 在 `e2e/keyboard.spec.ts` 的「未勾选按 Enter」用例里补上「空格后提示消失」与「三次 Tab 依次是两个协议链接和「注册并登录」」（Req: 协议提示可被读屏读到；Verify: `make e2e E2E_ARGS="e2e/keyboard.spec.ts"`，既有的「焦点到复选框」断言继续通过）
- [x] 5.2 在 `e2e/a11y.spec.ts` 新增 `/register` 错误态的浅色与深色 axe 检查，在 `e2e/responsive.spec.ts` 新增 320px 下错误态没有横向滚动条（Req: 协议提示可被读屏读到、协议提示在小屏上可见；Verify: `make e2e E2E_ARGS="e2e/a11y.spec.ts"` 与 `make e2e E2E_ARGS="e2e/responsive.spec.ts"` 通过）

## 6. 全量验证

- [x] 6.1 在最终树上跑全量检查并记录证据（Req: 全部；Verify: `make check`、`make e2e`、`gitleaks git .`（与 CI 同一调用）通过，命令、输出摘要与 commit SHA 写入 verification.md）

## Workflow follow-up

- 另开新会话运行 `/openspec-verify-change fix-agreement-hint`。
- owner 在手机浏览器（iOS Safari）上用发布后的站点重测：不勾选点「获取验证码」，看到提示在按钮下方、勾选框标红并在屏幕内；结果写入 verification.md 的 Human Acceptance。
