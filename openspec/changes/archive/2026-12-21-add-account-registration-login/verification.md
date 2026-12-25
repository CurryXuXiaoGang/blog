# Verification: add-account-registration-login

## Implementation Evidence

### Summary

日期：2026-12-21  
分支：`feature/add-account-registration-login`  
最终代码提交：`b12a94b`（`test(account): use simplified Chinese test names`，只改测试标题；功能代码最后一次变更是整枝评审修复波 `445b51a`，此后只有 verification.md 与 tasks.md 的提交）  
执行方式：superpowers:subagent-driven-development（10 个 Task，每个 Task 一个实现子代理加任务评审，修复轮按评审结论恢复原实现者，最后一次整枝评审与一次修复波）+ superpowers:test-driven-development。  
基线：`.openspec.yaml` 的 `x-baseline-rev: 0106cd1`，实施前 `git diff --quiet 0106cd1 HEAD -- docs/baseline docs/sdd/sdd-standard.md` 无差异。

---

### Scenario → Test Coverage

每个 Scenario 至少一个自动化测试；表中 文件:行 为提交 b12a94b 时的位置。

| Requirement | Scenario | 层 | 测试（文件:行 — 测试名） |
|---|---|---|---|
| 邮箱验证码注册并自动登录 | 注册成功并自动登录 | 单元+端到端 | `apps/web/src/features/account/actions/register.test.ts:107` — 两个 Cookie 写入、redirect("/")，操作顺序是 legalVersion、register、agree；`apps/web/e2e/register.spec.ts:13` — 邮箱验证码注册并自动登录 / 注册成功并自动登录 |
| 邮箱验证码注册并自动登录 | 验证码错误时不创建账号 | 单元+端到端 | `apps/web/src/features/account/actions/register.test.ts:207` — 替身 400 → 失败 message「验证码错误或已过期」、不写 Cookie；`apps/web/e2e/register.spec.ts:50` — 邮箱验证码注册并自动登录 / 验证码错误时不创建账号 |
| 发送注册验证码 | 发送成功后进入冷却 | 单元 | `apps/web/src/features/account/actions/send-code.test.ts:62` — 返回 resendAfterSeconds 为 60，替身收到的请求体含 purpose: "register"；`apps/web/src/features/account/components/RegisterForm.test.tsx:156` — 发送注册验证码 / 发送成功后进入冷却 |
| 发送注册验证码 | 邮箱已注册 | 单元 | `apps/web/src/features/account/actions/send-code.test.ts:77` — 409 → field:"email"、suggestLogin:true；`apps/web/src/features/account/components/RegisterForm.test.tsx:219` — 发送注册验证码 / 邮箱已注册 |
| 发送注册验证码 | 请求过于频繁 | 单元 | `apps/web/src/features/account/actions/send-code.test.ts:91` — 替身 429 retryAfterSeconds:40；`apps/web/src/features/account/components/RegisterForm.test.tsx:250` — 发送注册验证码 / 请求过于频繁 |
| 发送注册验证码 | 每小时发送次数用尽 | 单元 | `apps/web/src/features/account/actions/send-code.test.ts:111` — 替身 429 retryAfterSeconds:1800；`apps/web/src/features/account/components/RegisterForm.test.tsx:275` — 发送注册验证码 / 每小时发送次数用尽 |
| 发送注册验证码 | 邮件发送失败时可立即重试 | 单元 | `apps/web/src/features/account/actions/send-code.test.ts:131` — 替身 503 不带 retryAfterSeconds；`apps/web/src/features/account/components/RegisterForm.test.tsx:297` — 发送注册验证码 / 邮件发送失败时可立即重试 |
| 注册输入校验 | 密码过短 | 单元 | `apps/web/src/features/account/validation.test.ts:51` — 注册输入校验 / 密码过短；`apps/web/src/features/account/components/RegisterForm.test.tsx:132` — 注册输入校验 / 密码过短 |
| 注册输入校验 | 密码缺少数字 | 单元 | `apps/web/src/features/account/validation.test.ts:62` — 注册输入校验 / 密码缺少数字 |
| 注册输入校验 | 密码超过 64 位 | 单元 | `apps/web/src/features/account/validation.test.ts:71` — 注册输入校验 / 密码超过 64 位 |
| 注册输入校验 | 验证码不是 6 位数字 | 单元 | `apps/web/src/features/account/validation.test.ts:84` — 注册输入校验 / 验证码不是 6 位数字 |
| 注册输入校验 | 邮箱格式错误 | 单元 | `apps/web/src/features/account/validation.test.ts:94` — 注册输入校验 / 邮箱格式错误 |
| 注册输入校验 | 多个问题只提示第一个 | 单元 | `apps/web/src/features/account/validation.test.ts:104` — 注册输入校验 / 多个问题只提示第一个 |
| 注册须同意协议 | 未勾选时请求验证码 | 单元+端到端 | `apps/web/src/features/account/actions/send-code.test.ts:147` — 注册须同意协议 / 未勾选时请求验证码；`apps/web/src/features/account/components/RegisterForm.test.tsx:100` — 注册须同意协议 / 未勾选时请求验证码；`apps/web/e2e/register.spec.ts:92` — 注册须同意协议 / 未勾选时请求验证码 |
| 注册须同意协议 | 未勾选时提交注册 | 单元 | `apps/web/src/features/account/actions/register.test.ts:241` — 注册须同意协议 / 未勾选时提交注册；`apps/web/src/features/account/components/RegisterForm.test.tsx:115` — 注册须同意协议 / 未勾选时提交注册 |
| 注册须同意协议 | 注册成功后记录协议版本 | 单元+端到端 | `apps/web/src/features/account/actions/register.test.ts:127` — 注册须同意协议 / 注册成功后记录协议版本；`apps/web/src/features/account/actions/consent.test.ts:28` — recordConsent → recorded；`apps/web/e2e/register.spec.ts:101` — 注册须同意协议 / 注册成功后记录协议版本 |
| 注册须同意协议 | 记录失败不影响注册 | 单元 | `apps/web/src/features/account/actions/register.test.ts:157` — 注册须同意协议 / 记录失败不影响注册；`apps/web/src/features/account/actions/consent.test.ts:59` — recordConsent → failed |
| 协议页面 | 从注册页打开协议 | 端到端 | `apps/web/e2e/legal.spec.ts:13` — 协议页面 / 从注册页打开协议 |
| 协议页面 | 正文含脚本时被移除 | 单元+端到端 | `apps/web/src/features/account/legal/sanitize.test.ts:5` — 协议页面 / 正文含脚本时被移除；`apps/web/e2e/legal.spec.ts:43` — 协议页面 / 正文含脚本时被移除 |
| 协议页面 | 协议内容无法加载 | 端到端 | `apps/web/e2e/legal.spec.ts:65` — 协议页面 / 协议内容无法加载 |
| 邮箱密码登录 | 登录成功 | 单元+端到端 | `apps/web/src/features/account/actions/login.test.ts:98` — 邮箱密码登录 / 登录成功；`apps/web/e2e/login.spec.ts:41` — 登录成功 |
| 邮箱密码登录 | 邮箱大小写与空格不影响登录 | 单元 | `apps/web/src/features/account/actions/login.test.ts:114` — 邮箱大小写与空格不影响登录 |
| 邮箱密码登录 | 显示与隐藏密码 | 组件 | `apps/web/src/features/account/components/LoginForm.test.tsx:23` — 显示与隐藏密码 |
| 邮箱密码登录 | 输入为空时不发请求 | 单元 | `apps/web/src/features/account/components/LoginForm.test.tsx:47` — 输入为空时不发请求；`apps/web/src/features/account/validation.test.ts:25` — validateLogin / 邮箱为空时返回邮箱提示 |
| 登录后的去向 | 回到来源页 | 单元+端到端 | `apps/web/src/features/account/next-path.test.ts:5` — 以单个斜杠开头的站内路径原样返回（名称不含场景名，按行为对应）；`apps/web/e2e/login.spec.ts:54` — 登录后的去向 / 回到来源页 |
| 登录后的去向 | 站外地址被忽略 | 单元+端到端 | `apps/web/src/features/account/next-path.test.ts:12` — 站外地址被忽略；`apps/web/src/features/account/actions/login.test.ts:239` — next 为站外地址时 redirect("/")；`apps/web/e2e/login.spec.ts:64` — 登录后的去向 / 站外地址被忽略 |
| 登录后的去向 | 以双斜杠开头的地址被忽略 | 单元+端到端 | `apps/web/src/features/account/next-path.test.ts:17` — 以双斜杠开头的地址被忽略；`apps/web/e2e/login.spec.ts:78` — 登录后的去向 / 以双斜杠开头的地址被忽略 |
| 登录后的去向 | 已登录用户访问登录页 | 端到端 | `apps/web/e2e/account.spec.ts:152` — 登录后的去向 / 已登录用户访问登录页；`apps/web/e2e/login.spec.ts:133` — 登录后的去向 / 已登录用户访问登录页 |
| 登录后的去向 | 已登录用户访问注册页 | 端到端 | `apps/web/e2e/register.spec.ts:154` — 登录后的去向 / 已登录用户访问注册页；`apps/web/e2e/login.spec.ts:147` — 登录后的去向 / 已登录用户访问注册页 |
| 登录页与注册页互通 | 登录页有注册入口 | 组件与端到端 | `apps/web/src/features/account/components/LoginForm.test.tsx:140` — 登录页与注册页互通 / 登录页有注册入口；`apps/web/e2e/login.spec.ts:160` — 登录页与注册页互通 / 登录页有注册入口（无 next） |
| 登录页与注册页互通 | 注册入口保留来源页 | 组件与端到端 | `apps/web/src/features/account/components/LoginForm.test.tsx:149` — 登录页与注册页互通 / 注册入口保留来源页；`apps/web/e2e/login.spec.ts:171` — 登录页与注册页互通 / 注册入口保留来源页（点入口到 `/register?next=%2Faccount`，注册后回到 `/account`） |
| 登录页与注册页互通 | 不合法的 next 不被带到注册页 | 页面 | `apps/web/src/app/login/page.test.tsx:107` — 登录页与注册页互通 / 不合法的 next 不被带到注册页（站外地址与双斜杠地址各一条） |
| 登录页与注册页互通 | 邮箱已注册时的去登录链接保留来源页 | 组件 | `apps/web/src/features/account/components/RegisterForm.test.tsx:397` — 登录页与注册页互通 / 邮箱已注册时的去登录链接保留来源页（带与不带 next 各一条） |
| 登录失败的提示 | 密码错误 | 单元 | `apps/web/src/features/account/actions/login.test.ts:137` — 登录失败的提示：密码错误时返回「邮箱或密码错误」；`apps/web/src/features/account/components/LoginForm.test.tsx:109` — 错误提示条：动作返回失败后两个输入框内容保留（名称不含场景名，按行为对应） |
| 登录失败的提示 | 邮箱未注册 | 单元 | `apps/web/src/features/account/actions/login.test.ts:152` — 登录失败的提示：邮箱未注册时与密码错误返回完全相同的提示 |
| 登录失败的提示 | 账号被临时锁定 | 单元 | `apps/web/src/features/account/actions/login.test.ts:163` — 登录失败的提示：账号被临时锁定（429）时 message 原样返回 |
| 认证服务异常时的表现 | 登录时认证服务不可达 | 单元 | `apps/web/src/features/account/actions/login.test.ts:204` — 认证服务异常时的表现 / 登录时认证服务不可达；`apps/web/src/lib/auth-api/client.test.ts:65` — 认证服务异常时的表现：登录时认证服务不可达 |
| 认证服务异常时的表现 | 认证服务无响应时超时 | 单元+端到端 | `apps/web/src/lib/auth-api/client.test.ts:35` — 认证服务异常时的表现：认证服务无响应时超时；`apps/web/e2e/resilience.spec.ts:44` — 认证服务异常时的表现 / 认证服务无响应时超时 |
| 认证服务异常时的表现 | 注册时认证服务返回服务端错误 | 单元 | `apps/web/src/features/account/actions/register.test.ts:224` — 认证服务异常时的表现 / 注册时认证服务返回服务端错误；`apps/web/src/lib/auth-api/client.test.ts:79` — 认证服务异常时的表现：注册时认证服务返回服务端错误 |
| 认证服务异常时的表现 | 公开页面不受影响 | 单元+端到端 | `apps/web/src/proxy.test.ts:24` — 认证服务异常时的表现 / 公开页面不受影响；`apps/web/e2e/resilience.spec.ts:25` — 认证服务异常时的表现 / 公开页面不受影响 |
| 登录态保持与续期 | 访问令牌过期后无感续期 | 单元+端到端 | `apps/web/src/lib/session/renew.test.ts:36` — 登录态保持与续期 / 访问令牌过期后无感续期；`apps/web/src/lib/session/guard.test.ts:116` — 登录态保持与续期（拦截层一侧）/ 访问令牌过期后无感续期；`apps/web/e2e/session.spec.ts:18` — 登录态保持与续期 / 访问令牌过期后无感续期 |
| 登录态保持与续期 | 续期时更换刷新令牌 | 单元+端到端 | `apps/web/src/lib/session/renew.test.ts:64` — 登录态保持与续期 / 续期时更换刷新令牌；`apps/web/e2e/session.spec.ts:33` — 登录态保持与续期 / 续期时更换刷新令牌 |
| 登录态保持与续期 | 刷新令牌被拒绝 | 单元+端到端 | `apps/web/src/lib/session/renew.test.ts:110` — 登录态保持与续期 / 刷新令牌被拒绝；`apps/web/e2e/session.spec.ts:90` — 登录态保持与续期 / 刷新令牌被拒绝 |
| 登录态保持与续期 | 续期时网络失败不退出登录 | 单元+端到端 | `apps/web/src/lib/session/renew.test.ts:152` — 登录态保持与续期 / 续期时网络失败不退出登录；`apps/web/src/lib/session/guard.test.ts:140` — 登录态保持与续期 / 续期时网络失败不退出登录：refresh 网络失败 → unavailable 且 Cookie 不变；`apps/web/e2e/session.spec.ts:115` — 登录态保持与续期 / 续期时网络失败不退出登录 |
| 凭据不外泄 | 页面脚本读不到令牌 | 端到端 | `apps/web/e2e/credentials.spec.ts:12` — 凭据不外泄 / 页面脚本读不到令牌 |
| 凭据不外泄 | 会话 Cookie 的属性 | 单元+端到端 | `apps/web/src/lib/session/cookies.test.ts:30` — 凭据不外泄 / 会话 Cookie 的属性；`apps/web/e2e/credentials.spec.ts:66` — 凭据不外泄 / 会话 Cookie 的属性 |
| 凭据不外泄 | 页面与脚本里没有服务密钥 | 端到端 | `apps/web/e2e/credentials.spec.ts:154` — 凭据不外泄 / 页面与脚本里没有服务密钥 |
| 凭据不外泄 | 日志不含凭据 | 单元 | `apps/web/src/lib/logging/logger.test.ts:6` — 凭据不外泄 / 日志不含凭据 |
| 凭据不外泄 | 地址栏不含凭据 | 端到端 | `apps/web/e2e/credentials.spec.ts:88` — 凭据不外泄 / 地址栏不含凭据 |
| 跨站写请求被拒绝 | 跨站登录请求 | 单元+端到端 | `apps/web/src/lib/security/gate.test.ts:16` — 跨站写请求被拒绝 / originGate：POST + 跨站 Origin → 403；`apps/web/src/features/account/actions/login.test.ts:257` — 跨站写请求被拒绝：Origin 不匹配时不发任何替身请求；`apps/web/e2e/cross-site.spec.ts:15` — 跨站写请求被拒绝 / 跨站登录请求 |
| 跨站写请求被拒绝 | 跨站退出请求 | 单元+端到端 | `apps/web/src/features/account/actions/logout.test.ts:114` — 跨站写请求被拒绝 / 跨站退出请求：跨站时不调用 clearSession；`apps/web/e2e/cross-site.spec.ts:37` — 跨站写请求被拒绝 / 跨站退出请求 |
| 认证请求来源限流 | 转发访客自己的来源地址 | 单元+端到端 | `apps/web/src/lib/auth-api/client.test.ts:207` — 认证请求来源限流 / 转发访客自己的来源地址；`apps/web/src/features/account/actions/login.test.ts:220` — 认证请求来源限流 / 转发访客自己的来源地址；`apps/web/e2e/login.spec.ts:91` — 认证请求来源限流 / 转发访客自己的来源地址 |
| 认证请求来源限流 | 发送验证码与注册同样带上 | 单元+端到端 | `apps/web/src/features/account/actions/send-code.test.ts:158` — 认证请求来源限流 / 发送验证码与注册同样带上；`apps/web/e2e/register.spec.ts:121` — 认证请求来源限流 / 发送验证码与注册同样带上 |
| 认证请求来源限流 | 访客自带的转发头不被采信 | 单元+端到端 | `apps/web/src/lib/security/client-ip.test.ts:6` — 认证请求来源限流 / 访客自带的转发头不被采信；`apps/web/e2e/rate-limit-headers.spec.ts:18` — 认证请求来源限流 / 访客自带的转发头不被采信 |
| 认证请求来源限流 | 取不到合法来源地址时只带服务密钥 | 单元+端到端 | `apps/web/src/lib/security/client-ip.test.ts:42` — 取不到合法来源地址时只带服务密钥；`apps/web/src/lib/auth-api/client.test.ts:236` — 认证请求来源限流 / 取不到合法来源地址时只带服务密钥；`apps/web/e2e/rate-limit-headers.spec.ts:67` — 认证请求来源限流 / 取不到合法来源地址时只带服务密钥 |
| 认证请求来源限流 | 没有配置服务密钥时两项都不带 | 单元 | `apps/web/src/lib/auth-api/client.test.ts:263` — 没有配置服务密钥时两个头都没有（名称不含场景名，按行为对应） |
| 认证请求来源限流 | 续期与取当前用户不带服务密钥 | 单元+端到端 | `apps/web/src/lib/session/renew.test.ts:220` — 认证请求来源限流 / 续期与取当前用户不带服务密钥；`apps/web/src/lib/session/guard.test.ts:177` — 续期与取当前用户不带服务密钥：即使配置了 serviceKey，refresh 与 me 请求也不带 x-service-key；`apps/web/e2e/rate-limit-headers.spec.ts:91` — 认证请求来源限流 / 续期与取当前用户不带服务密钥 |
| 认证请求来源限流 | 超出限额时的提示 | 单元+端到端 | `apps/web/src/features/account/actions/login.test.ts:186` — 认证请求来源限流 / 超出限额时的提示；`apps/web/e2e/login.spec.ts:116` — 认证请求来源限流 / 超出限额时的提示 |
| 退出登录 | 退出成功 | 单元+端到端 | `apps/web/src/features/account/actions/logout.test.ts:50` — 退出登录 / 退出成功：两个 Cookie 被删除、redirect("/")；`apps/web/e2e/account.spec.ts:95` — 退出登录 / 退出成功 |
| 退出登录 | 认证服务不可用时退出 | 单元+端到端 | `apps/web/src/features/account/actions/logout.test.ts:67` — 认证服务不可用时退出：clearSession + redirect("/") 仍然执行；`apps/web/e2e/account.spec.ts:108` — 退出登录 / 认证服务不可用时退出 |
| 受保护页面需要登录 | 未登录访问账号页 | 单元+端到端 | `apps/web/src/lib/session/guard.test.ts:57` — 受保护页面需要登录 / 未登录访问账号页：没有 Cookie → redirect 到 /login?next=%2Faccount；`apps/web/e2e/account.spec.ts:29` — 受保护页面需要登录 / 未登录访问账号页 |
| 受保护页面需要登录 | 会话已被认证服务撤销 | 单元+端到端 | `apps/web/src/lib/session/guard.test.ts:73` — 受保护页面需要登录 / 会话已被认证服务撤销：访问令牌未过期但 revokeAll() 后 me 返回 401 → redirect 并删除 Cookie；`apps/web/e2e/account.spec.ts:51` — 受保护页面需要登录 / 会话已被认证服务撤销 |
| 受保护页面需要登录 | 登录态页面不被共享缓存 | 端到端 | `apps/web/e2e/account.spec.ts:72` — 登录态页面不被共享缓存 |
| 账号入口与账号页 | 访客点击账号入口 | 端到端 | `apps/web/e2e/header.spec.ts:13` — 账号入口与账号页 / 访客点击账号入口 |
| 账号入口与账号页 | 已登录用户点击账号入口 | 端到端 | `apps/web/e2e/header.spec.ts:25` — 账号入口与账号页 / 已登录用户点击账号入口 |
| 账号入口与账号页 | 公开页面不随登录态变化 | 端到端 | `apps/web/e2e/public-pages.spec.ts:11` — 账号入口与账号页 / 公开页面不随登录态变化 |
| 认证页面的外观与小屏表现 | 浅色外观下的对比度 | 端到端 | `apps/web/e2e/a11y.spec.ts:60` — test.describe 认证页面的外观与小屏表现 / 浅色外观下的对比度（/login、/register、/legal/terms、/account 及错误提示条共 5 个子测试） |
| 认证页面的外观与小屏表现 | 深色外观下的对比度 | 端到端 | `apps/web/e2e/a11y.spec.ts:108` — test.describe 认证页面的外观与小屏表现 / 深色外观下的对比度（/login、/register、/legal/terms、/account 及错误提示条共 5 个子测试） |
| 认证页面的外观与小屏表现 | 320px 宽度下没有横向滚动条 | 端到端 | `apps/web/e2e/responsive.spec.ts:20` — test.describe 认证页面的外观与小屏表现 / 320px 宽度下没有横向滚动条（/login、/register、/legal/terms、/account 及宽表格共 5 个子测试）；`apps/web/e2e/legal.spec.ts:85` — 协议页面 / 320px 宽度下表格在自己的容器内滚动 |
| 页面正文与页眉对齐 | 桌面宽度下正文不贴边 | 端到端 | `apps/web/e2e/layout.spec.ts:26` — 页面正文与页眉对齐 / 桌面宽度下正文不贴边 |
| 页面正文与页眉对齐 | 平板宽度下正文不贴边 | 端到端 | `apps/web/e2e/layout.spec.ts:39` — 页面正文与页眉对齐 / 平板宽度下正文不贴边 |
| 页面正文与页眉对齐 | 手机宽度下正文不贴边 | 端到端 | `apps/web/e2e/layout.spec.ts:53` — 页面正文与页眉对齐 / 手机宽度下正文不贴边 |
| 页面正文与页眉对齐 | 其他页面同样对齐 | 端到端 | `apps/web/e2e/layout.spec.ts:72` — 页面正文与页眉对齐 / 其他页面同样对齐（及后续 /register、/account、/legal/terms、/service-unavailable、/legal/unavailable、320/768 断点各对齐测试） |

共 19 个 Requirement、73 个 Scenario，已映射 73 个；没有未映射的 Scenario。其中「登录页与注册页互通」4 行是第 1 次 verify 之后补的（2026-12-21，第 2 次 verify 的 N1），文件:行为提交 `0bf7b5c` 时的位置。

以下 2 行测试名未逐字包含场景名，按 THEN 子句行为对应：
- `回到来源页`：`apps/web/src/features/account/next-path.test.ts:5` 测试名「以单个斜杠开头的站内路径原样返回」不含场景名，按 THEN 子句行为对应。
- `没有配置服务密钥时两项都不带`：`apps/web/src/lib/auth-api/client.test.ts:263` 测试名「没有配置服务密钥时两个头都没有」与场景名用词略异（两个头/两项），按行为对应。

---

### Green Evidence

以下均由控制会话在最终代码状态（提交 `b12a94b`）上直接运行，`make check` 与 `make e2e` 都不加环境变量前缀，端口无冲突；在 `445b51a` 上也各跑过一次，结果相同。

#### 绿灯：`make check`

命令：`make check`，结果：退出码 0。输出摘要：接口契约一致性检查通过（artifacts are up to date）；`ruff check` 与 `ruff format --check` 通过（95 个文件）；ESLint、Prettier 通过；`mypy` 95 个源文件无问题；`tsc --noEmit` 通过；pytest **237 passed**；Vitest **47 个文件、397 个测试全部通过**；`next build` 通过（`/`、`/legal/unavailable`、`/service-unavailable` 为静态，`/account`、`/login`、`/register`、`/legal/terms`、`/legal/privacy` 为动态，`ƒ Proxy (Middleware)` 已识别）；`docker build -t curryxu-api:local apps/api` 成功。

#### 端到端：`make e2e`

命令：`make e2e`（compose 项目 `curryxu-e2e`，端口 5532/8100/3100，认证服务用进程内替身 4101），结果：**117 passed（45.4 s）**，退出码 0，compose 栈已自动拆除。其中新增的账号相关用例含 a11y 10、account 9、credentials 4、cross-site 2、header 4、keyboard 6、layout 15、legal 4、login 9、public-pages 1、rate-limit-headers 3、register 8、resilience 2、responsive 5、session 4（合计 86）；既有的 `site-shell.spec.ts`（23）与 `smoke.spec.ts`（8）保持通过。

#### 截图

用 Playwright 连替身截取（不连真实「我的秘书」），存在 `.superpowers/reports/`：`shot-{home,login,register,account}-{light,dark}-1280.png` 与 `shot-register-light-375.png`。

---

### D17 实测记录（Task 6 第一步，503 机制）

首选机制：拦截层 `NextResponse.rewrite(new URL('/service-unavailable', request.url), { status: 503 })`。实测环境：用不可达的 `AUTH_API_BASE_URL=http://127.0.0.1:19999/api` 构建后以 `next start --port 4111` 启动。命令与输出摘录：

```
curl -si http://localhost:4111/legal/terms
HTTP/1.1 503 Service Unavailable
x-middleware-rewrite: /service-unavailable
...
<h1>服务暂时不可用</h1>
```

结论：`rewrite` 带 `status` 在 Next.js 16.5.2 上给出真实的 503，地址栏保持 `/legal/terms`；设计里的退路（拦截层直接返回最小 HTML）没有用上。评审后的两处调整：协议页的失败页改为专用的静态页 `/legal/unavailable`（文案「协议内容暂时无法加载，请稍后重试」，与规格逐字一致），`/service-unavailable` 留给 `/account`（规格「续期时网络失败不退出登录」：503、「服务暂时不可用，请稍后重试」、地址仍是 `/account`）。对应 e2e：`legal.spec.ts`「协议页面 / 协议内容无法加载」、`account.spec.ts`「续期时网络失败不退出登录（503）」、`session.spec.ts`「登录态保持与续期 / 续期时网络失败不退出登录」。

### 新增依赖记录（arch.md §7）

| 包 | 版本（pnpm-lock） | 用途 | 许可证 | 解包体积 | 直接依赖 |
|---|---|---|---|---|---|
| `sanitize-html` | 2.19.0（计划写的 2.18.2 是 2026-12-14 的查询值，实际安装的是当时最新稳定版，接口一致） | 协议页 HTML 渲染前的白名单消毒（BR-5） | MIT | 105 691 B | 5（launder、postcss、htmlparser2、is-plain-object、escape-string-regexp） |
| `@types/sanitize-html` | 2.16.2 | 上者的类型声明（仅开发依赖） | MIT | 8 382 B | 0 |
| `@testing-library/user-event` | 14.6.15（`^14.6.15`，仅开发依赖；2026-12-21 补登记，第 1 次 verify 的 W3） | 组件测试里模拟真实的点击、Tab 与粘贴（登录、注册表单的交互用例），不进生产构建 | MIT | 440 301 B | 0（对等依赖 `@testing-library/dom` ≥ 7.21.4，已由 `@testing-library/react` 带入） |

来源：`pnpm view` 的 version、license、dist.unpackedSize 与 dependencies。`@axe-core/playwright` 是骨架已有的开发依赖，本 change 没有新增。

### 评审与修复记录

- 每个 Task 一个实现子代理（先写失败测试）加一次任务评审（规格符合度与代码质量）；评审发现的 Critical 与 Important 问题都经修复轮并由范围受限的复评确认：Task 1（边界测试扫描目录写错、超时默认值没有被验证）、Task 3（日志信封字段可被覆盖）、Task 5（提交与获取验证码按钮被置灰、登录页嵌套 `<main>`）、Task 6（协议页 503 文案与规格不符、依赖记录不全）、Task 7（退出测试没有断言不调用认证服务、点击目标测试是恒真式）、Task 8（`/account` 等页面与页眉边距未对齐）、Task 9（测试密钥在多个 spec 里各写一份）、Task 10（e2e 辅助函数重复）。
- 整枝评审（最强模型）发现：C1 发送验证码成功提示缺「（可能在垃圾邮件里）」，测试正则过松；I1 `proxy.ts` 对每个请求都读取认证配置，`make dev` 缺 `AUTH_API_BASE_URL` 时公开页面也 500；I2 `waitForTimeout(500)`；I3 过期的 `test.fixme` 注释。修复波一并处理，并加了 `proxy.test.ts`（缺 `AUTH_API_BASE_URL` 时公开页面放行、跨站 POST 仍是 403）。
- 整理本表时发现 Task 7 的部分测试标题混入了日文假名与异体字，名称对不上规格，已统一改为简体中文（`b12a94b`，只改标题，不改断言）。

### 第 1 次 verify 之后的修复记录（2026-12-21）

owner 在 Orca item「博客网站：注册登录界面」上的答复（2026-12-21）：C1「可以，补上」并批准 G1；4 条警告「都修」；S1、S3、S4、S6「按建议」顺手修，S2 验收时看，S5 以后再说。规格与设计的补充经 `/openspec-update-change` 提交（`7e6f711`，docs(spec)），G1 重新通过（`3a37c5b`）。实现按 superpowers:subagent-driven-development（修复轮 A：界面；修复轮 B：服务端与替身）加 TDD，每轮各一次任务评审。

| 项 | 处理 | 提交 | 证据 |
|---|---|---|---|
| C1 登录页缺注册入口 | 登录页表单下方加「还没有账号？去注册」，链接带编码后的合法 `next`，不合法或缺失时不带；注册页「去登录」保留 `next`（需求「登录页与注册页互通」、tasks 2.3） | `9293cbb` | Vitest：`LoginForm.test.tsx`、`app/login/page.test.tsx`（`https://evil.example/`、`//evil.example` 都落到 `/register`）、`RegisterForm.test.tsx`；Playwright：`login.spec.ts` 两条（从 `/login?next=%2Faccount` 点入口、走完注册、回到 `/account`；无 `next` 时点入口到 `/register`） |
| W1 字段错误文字 11px | 字段错误的字号 `--text-xs` → `--text-sm` | `6f72d2b` | `styles/form-style.test.ts`（两份表单 CSS 不得再用 `--text-xs`，字段错误规则用 `--text-sm`） |
| S1 输入框聚焦阴影 | 去掉 `box-shadow` 及其过渡项，聚焦环仍由 `outline` 提供 | `6f72d2b`、`9f186fa` | 同上样式守卫，另对 `account-form.module.css` 守卫；往 CSS 临时注入 `box-shadow: 0 0 0 1px red;` 时守卫失败（红），恢复后通过；`a11y.spec.ts`、`keyboard.spec.ts`、`layout.spec.ts` 仍绿 |
| W2 契约不符没有日志 | `getAuthApi()` 接上 `onContractMismatch`，只记一条 `auth_api_contract_mismatch`，字段仅操作名 | `c37c276` | `lib/auth-api/server.test.ts`：登录响应体为 `{}` 时客户端返回 `unavailable`，日志恰一条，且不含响应体内容、令牌与服务密钥的值 |
| S3 生产日志不传密钥值 | 新增 `lib/logging/server-logger.ts` 的 `getServerLogger()`，把服务密钥的值交给脱敏；`server.ts`、`register.ts` 都改用它；密钥仍只在 `lib/config/env.ts` 读取（`getServiceKey()`） | `c37c276` | `lib/logging/server-logger.test.ts`（3 条：配置了密钥时脱敏、未配置时可用）；`boundaries.test.ts` 仍绿 |
| S4 缺 `SITE_ORIGIN` 无提示 | 生产环境缺 `SITE_ORIGIN` 时，在第一个非安全请求处记一条警告（每进程至多一次，不含任何值，非生产不记） | `c37c276` | `proxy.test.ts`：S4 三条（首个非安全请求一条、多次请求仍一条、非生产零条） |
| W3 依赖记录缺 `@testing-library/user-event` | 登记用途、许可证、体积、直接依赖 | `7e6f711` | 见上方「新增依赖记录」第三行；plan.md 同步 |
| W4 替身与独立启动命令 | W4a：替身密码规则与真实服务一致（8 至 64 位、字母与数字各至少一个）；W4b：`pnpm --dir apps/web stub:auth`，监听 `127.0.0.1:4101`，任意邮箱固定验证码 `123456`，每个请求打一行（服务密钥与令牌只显示 `[set]`/`[absent]`，访客 IP 头显示值），收到 SIGINT 或 SIGTERM 干净退出；不新增依赖，不加 make 目标 | `dfa9655`、`86f28b4` | `testing/auth-stub/server.test.ts`（`abc12345` 通过、纯字母、纯数字、7 位、65 位各自的提示）；`testing/auth-stub/cli.test.ts`（启动子进程，发码、注册返回 201 与令牌形状，输出不含密钥与令牌，SIGTERM 后退出码 0） |
| S6 Test Strategy 与实际测试不一致 | design.md 的 Test Strategy 改为与实际测试一致，并加「登录页与注册页互通」一行 | `7e6f711` | design.md Test Strategy 表 |
| S2、S5 | 按 owner 答复不改（S2 由 owner 验收时看，S5 以后再说） | — | — |

任务评审：修复轮 A 一次修复轮（缺少对 `account-form.module.css` 的 `box-shadow` 守卫，以及 e2e 无 `next` 用例补点击跳转），复评通过；修复轮 B 一次通过，没有 Critical、Important。遗留小项：`proxy.test.ts` 的 S4 用例末尾没有恢复 `NODE_ENV` 与间谍（vitest 每个测试文件独立进程，当前无影响）。

#### 绿灯（第 2 轮修复后，代码最后提交 `86f28b4`；本节之后只有 docs(spec) 提交）

- `make check`（不加环境变量前缀）：退出码 0。pytest **237 passed**；Vitest **50 个文件、422 个测试全部通过**；ESLint、Prettier、`tsc --noEmit`、ruff、mypy 通过；`next build` 通过；`docker build -t curryxu-api:local apps/api` 成功。
- `make e2e`（不加 `POSTGRES_PORT`，端口无冲突）：**119 passed（44.5 s）**，退出码 0（原 117 条加 C1 的 2 条），compose 栈已拆除。
- `openspec validate add-account-registration-login --strict`：valid；`.sdd/scripts/check.sh`：4 项通过、`validate --archived` 3 项通过。
- 截图：重新截取 `/login?next=%2Faccount` 的浅色与深色（1280 宽，新入口可见），存在 `.superpowers/reports/shot-login-light-1280.png` 与 `shot-login-dark-1280.png`。

### 基线自检（design.md Baseline Compliance 表）

| 基线条款 | 检查方式与结果 |
|---|---|
| arch.md §2 测试不得访问真实外部服务 | 所有单元与端到端用例只连进程内替身（`127.0.0.1`），`make check`、`make e2e` 在没有访问「我的秘书」的情况下通过；没有真实服务冒烟（D19） |
| arch.md §3 `components` 不导入 `features`、生成客户端不用于界面 | `SiteHeader.test.tsx` 的源码断言、`boundaries.test.ts`（D20）通过 |
| arch.md §4 无 `any`、无组件内 `fetch`、`dangerouslySetInnerHTML` 仅一处 | ESLint（`make check`）与 `lint-rules.test.ts`、LegalDocument 的扫描测试通过 |
| arch.md §7 Cookie、CSRF、消毒、密钥 | `credentials.spec.ts`（HttpOnly、SameSite=Lax、Secure、令牌与服务密钥不在页面与脚本里）、`cross-site.spec.ts`（跨站 403）、`sanitize.test.ts`、`rate-limit-headers.spec.ts` 通过 |
| design.md §2、§5 令牌与链接下划线 | `no-hardcoded-values.test.ts`、`tokens.test.ts` 通过 |
| design.md §2.5 无手动切换入口 | `site-shell.spec.ts`「没有手动切换入口」通过 |
| design.md §4、§8 容器与 320 px | `layout.spec.ts`（1280、768、320 对齐）、`responsive.spec.ts` 通过 |
| design.md §7 可访问性 | `a11y.spec.ts`（浅色与深色 axe）、`keyboard.spec.ts` 通过；200% 字号与文案评审是人工项，未做 |
| 偏离基线三处（arch.md §1、§3、§7 账号与鉴权、密码哈希、手写客户端） | 已批准（owner，2026-12-20），实现按 D7、D16 |

### 已知限制与交接

- 「日志不含凭据」在端到端层无法读取 `webServer` 的标准输出，由 Task 3 的 `logger.test.ts`（含服务密钥的值）与 `credentials.spec.ts` 的页面与脚本检查分别覆盖。
- 规格要求的「15 到 17 秒」窗口（`resilience.spec.ts`）按规格原文测量，重负载环境下有偶发超时的可能。
- `make dev` 要用账号页（登录、注册、账号、协议）必须自己导出 `AUTH_API_BASE_URL`（替身或其他服务）；公开页面不依赖它（`proxy.test.ts`）。`scripts/dev.sh` 没有默认值，避免开发时误连线上服务。
- 本机手动验收（第 1 次 verify 的 W4）：终端 1 运行 `pnpm --dir apps/web stub:auth`；终端 2 运行 `AUTH_API_BASE_URL=http://127.0.0.1:4101/api SITE_ORIGIN=http://localhost:3000 pnpm --dir apps/web dev`（另加 `AUTH_API_SERVICE_KEY=<至少 32 位>` 才能在替身终端看到发送验证码、注册、登录三类请求的服务密钥头标成 `[set]`），打开 `http://localhost:3000/login`。注册时验证码填 `123456`，密码用字母加数字（如 `abc12345`）。
- 部署前需要 owner 配置 `AUTH_API_BASE_URL`、`AUTH_API_SERVICE_KEY`、`SITE_ORIGIN`、`TRUSTED_PROXY_HOPS`，部署后用真实邮箱完整走一遍（tasks.md 的 Workflow follow-up）。

### Prove-It-Fails Evidence

#### Break 1 — prefers-reduced-motion (globals.css)

**Break**: Commented out the `@media (prefers-reduced-motion: reduce)` block from `globals.css`.

Command: `make e2e E2E_ARGS="e2e/keyboard.spec.ts"`

Result: **2 failed** — `邮箱密码登录 / prefers-reduced-motion 时没有过渡动画` and `邮箱验证码注册并自动登录 / prefers-reduced-motion 时没有过渡动画`; both expected `0s` but got `150ms`.

**Restore**: Reverted `globals.css`. All 6 keyboard tests → passed.

#### Break 2 — table scroll wrapper (sanitize.ts)

**Break**: Removed the `.replace()` calls that wrap `<table>` in `<div data-table-scroll>` from `sanitizeLegalHtml`.

Command: `make e2e E2E_ARGS="e2e/responsive.spec.ts"`

Result: **1 failed** — `/legal/terms 宽表格在自己的容器内滚动`; `scrollContainer` was null (no wrapper found), test received `false`.

**Restore**: Reverted `sanitize.ts`. All 5 responsive tests → passed.

#### Break 3 — page background color (a11y.spec.ts)

**Break**: Temporarily changed `LIGHT_BG` in `e2e/a11y.spec.ts` from `'rgb(247, 248, 248)'` to `'rgb(0, 0, 0)'`.

Command: `make e2e E2E_ARGS="e2e/a11y.spec.ts"`

Result (excerpt):
```
Error: /login 浅色: background-color
expect(locator).toHaveCSS(expected) failed
Locator:  locator('html')
Expected: "rgb(0, 0, 0)"
Received: "rgb(247, 248, 248)"
```
All 5 light-scheme tests failed on the `background-color` check.

**Restore**: Reverted `a11y.spec.ts`. Confirmed `git status` — `login/page.tsx` unmodified.

#### Break 4 — single h1 per page (a11y.spec.ts)

**Break**: Added a second `<h1>多余的 h1</h1>` to `src/app/login/page.tsx`.

Command: `make e2e E2E_ARGS="e2e/a11y.spec.ts"`

Result (excerpt):
```
Error: /login 浅色: must have exactly one h1
expect(locator).toHaveCount(expected) failed
Locator:  locator('h1')
Expected: 1
Received: 2
```
Both `/login` light and dark tests failed on the `toHaveCount(1)` check.

**Restore**: Reverted `login/page.tsx`. Confirmed `git status` — no scratch changes remain.

#### Break 5 — html[lang] (layout.tsx)

**Break**: Changed `<html lang="zh-CN">` to `<html lang="en">` in `src/app/layout.tsx`.

Command: `make e2e E2E_ARGS="e2e/a11y.spec.ts"`

Result: **8 failed** — all assertPageProps checks (`html lang must be zh-CN`) failed.

**Restore**: Reverted `layout.tsx` to `lang="zh-CN"`. All 10 a11y tests → passed.

---

### CSS Violations Found and Fixed

The following violations were discovered by writing the tests first (before fixes):

1. **`form.module.css` — focus outline suppressed on inputs**  
   `.input { outline: none }` removes the global `:focus-visible` outline. `.input:focus-visible` only set `border-color` and `box-shadow`, not `outline`.  
   Fix: Added `outline: var(--focus-ring); outline-offset: var(--focus-ring-offset);` to `.input:focus-visible`.

2. **`account-form.module.css` — low-contrast field error color**  
   `.fieldError { color: var(--danger) }` — `--danger` has ~3.55:1 contrast, below WCAG AA 4.5:1.  
   Fix: Changed to `var(--danger-text)` (5.88:1 contrast).

3. **`account-form.module.css` — low-contrast suggest-login link**  
   `.suggestLoginLink { color: var(--accent) }` — `--accent` has ~4.16:1 contrast, below WCAG AA 4.5:1.  
   Fix: Changed to `var(--accent-text)` (5.41:1 contrast).

4. **`globals.css` — no prefers-reduced-motion support**  
   No `@media (prefers-reduced-motion: reduce)` block. All animated components use `var(--motion-fast)` or `var(--motion-base)`.  
   Fix: Added media query override in `globals.css` (not `tokens.css`): `--motion-fast: 0ms; --motion-base: 0ms`.

5. **`legal-document.module.css` + `sanitize.ts` — wide table causes page-level horizontal scroll**  
   `.body table { display: block; overflow-x: auto; width: 100% }` causes Chrome to compress columns to fit the constrained width; `scrollWidth == clientWidth`, no scrolling.  
   Fix: Post-process sanitized HTML to wrap each `<table>` in `<div data-table-scroll="">`. CSS uses `.body [data-table-scroll] { overflow-x: auto }` on the wrapper div (a standard non-table block element that correctly allows the table to expand to its min-content width, then scrolls).

---

### 设计走查（docs/baseline/design.md §10）

| # | 检查项 | 结论 |
|---|---|---|
| 1 | 所有颜色、字号、间距、圆角都来自令牌，没有写死的值 | ✅ `no-hardcoded-values.test.ts` 与 `tokens.test.ts` 通过（`make check` 中 Vitest 397 tests） |
| 2 | 新增颜色已在三种底色上算过对比度并登记到令牌表 | ✅ 修复使用现有令牌 `--danger-text`、`--accent-text`，均已在令牌表中 |
| 3 | 浅色与深色下都检查过 | ✅ `a11y.spec.ts` 分别测试了浅色（`colorScheme: 'light'`）和深色（`colorScheme: 'dark'`）各 5 个页面 |
| 4 | 链接带下划线或在悬停 / 聚焦时出现下划线；状态不只靠颜色 | ✅ `globals.css` 有 `a { text-decoration: underline }`；`no-hardcoded-values.test.ts` 守住规则 |
| 5 | 只用键盘能完成该功能；Tab 顺序合理；焦点环始终可见 | ✅ `keyboard.spec.ts` 验证了完整键盘登录、注册流程及焦点环（`outline-style: solid, outline-width: 2px`） |
| 6 | 中文标题没有使用等宽字体 | ✅ `globals.css` 和组件 CSS 均使用 `var(--font-body)`，无等宽字体 |
| 7 | 320px 宽度下没有横向滚动条 | ✅ `responsive.spec.ts` 在 320px viewport 对 `/login`、`/register`、`/legal/terms`、`/account` 均通过 |
| 8 | 放大浏览器字号到 200% 后内容不丢失、不重叠 | 未做人工走查，留给 verify 与人工验收；间接证据：字号全部用 `var(--text-*)` 的 rem 令牌（`no-hardcoded-values.test.ts` 守住），既有的 `site-shell.spec.ts`「320px 宽放大根字号后无横向滚动」只覆盖首页 |
| 9 | 图片都有 `alt` 或被标记为装饰，且写了宽高 | N/A — 本 change 无图片 |
| 10 | 标题层级不跳级，每页只有一个 `h1` | ✅ `a11y.spec.ts` 对每个页面断言 `expect(page.locator('h1')).toHaveCount(1)` |
| 11 | §6 中与该需求相关的状态都有对应表现，且 HTTP 状态码正确 | ✅ `login.spec.ts`、`register.spec.ts`、`session.spec.ts`、`resilience.spec.ts` 覆盖各状态码场景 |
| 12 | 表单控件有 `label`，错误信息与控件关联 | ✅ axe 通过；所有 input 均有 `<label for>`；`aria-invalid` 和 `aria-describedby` 正确绑定 |
| 13 | 打开 `prefers-reduced-motion` 后没有非必要动效 | ✅ `keyboard.spec.ts` — `prefers-reduced-motion` 时 `transition-duration: 0s` 断言通过 |
| 14 | 文案符合 §9，术语与 prod.md 一致 | 实现者自查：界面文案取自规格原文（规格写作时已对照 §9：无感叹号、数字与中文间留空格）；没有独立的人工文案评审，留给 verify |
| 15 | axe 对该页面无 serious / critical 问题 | ✅ `a11y.spec.ts` — 10 个测试（4 页 × 2 配色 + 错误态）均通过 axe 扫描 |

---

## OpenSpec Verify

### 第 1 次：2026-12-21，commit `410340f`，新上下文：是

验证人没有参与规划与实现。功能代码的最终提交是 `b12a94b`，`410340f` 只是文档与勾选。下面的命令都由验证人在本分支上亲自重跑，没有采信实现报告。

#### 证据

| 命令 | 结果 |
|---|---|
| `git fetch origin`，再 `git rev-list --left-right --count origin/main...HEAD` | `0	33`：落后 0、领先 33。`git merge-base --is-ancestor origin/main HEAD` 退出码 0，已包含最新 origin/main（`5507ad5`，PR #3） |
| `git status --short` | 开始时与两个门禁跑完后都为空 |
| `.sdd/bin/openspec validate add-account-registration-login --strict` | `Change 'add-account-registration-login' is valid` |
| `make check`（不加环境变量前缀） | 退出码 0。接口契约一致；ruff 通过；pytest 237 passed；Vitest 47 个文件 397 个测试全部通过；类型检查、ESLint、Prettier、`next build`、`docker build` 通过 |
| `make e2e`（不加环境变量前缀，端口无冲突） | 退出码 0，`117 passed (47.9s)`，compose 栈自动拆除 |
| `git diff --stat 0106cd1 HEAD -- docs/baseline docs/sdd/sdd-standard.md` | 空：基线自规划后无变化 |
| `git diff --name-only origin/main...HEAD -- apps/api openspec/specs openspec/changes/archive` | 空：没有改后端、主规格与归档 |

#### 记分卡

| 维度 | 状态 |
|---|---|
| Completeness | 14/14 个任务已勾选；18 条 ADDED 需求（account 17、site-shell 1）、69 个 Scenario，没有 REMOVED 与 RENAMED；追溯表的 69 行都有测试，抽查 5 处的文件行号与测试名都对得上 |
| Correctness | 18/18 条需求已实现；69/69 个 Scenario 有自动化测试；1 个设计承诺缺失（C1），4 条警告 |
| Coherence | D2、D3、D5、D6、D8、D9、D10、D15 至 D20 按设计实现；D4 依赖的「从登录页进入注册」缺失（C1）；D7 的形状不符日志未接线（W2）；D15 的替身密码规则与真实服务不同（W4）；代码风格与项目一致 |

#### 重点核对

1. **接口与「我的秘书」源码一致**（只用 Read 读 `mysecretary/backend/src`）。
   - 路径与方法：`POST /auth/email/send-code`（200）、`/auth/register`（201）、`/auth/login`（200）、`/auth/refresh`（201）；`GET /users/me`；`GET /legal/version`、`/legal/terms`、`/legal/privacy`；`POST /legal/agree`（Bearer）。全局前缀 `api`（`app.setup.ts:9`），与 `AUTH_API_BASE_URL` 的约定一致。
   - 请求体：发码 `{email, purpose: "register"}`（`SendCodeDto` 的 `purpose` 取 `register` 或 `reset_password`）、注册 `{email, code, password}`、登录 `{email, password}`、续期 `{refreshToken}`、同意 `{version}`（`legal.controller.ts` 的 `@Body('version')`）。
   - 响应：发码 `{resendAfterSeconds}`；注册与登录 `{accessToken, refreshToken, isNew, user}`（`auth-response.ts`，多余字段被守卫忽略）；续期 `{accessToken, refreshToken}`；`/users/me` 含 `createdAt`；`/legal/*` 与守卫一致；同意 `{success: true}`。
   - 错误：验证码错误 400「验证码错误或已过期」、429 带 `retryAfterSeconds`（`verification-code.service.ts:137`、`auth.service.ts:77-83`）、邮件失败 503「邮件发送失败，请稍后重试」、续期与取当前用户 401、登录 401「邮箱或密码错误」，与 `lib/auth-api/errors.ts` 的归一规则一致。
   - 语言：站点请求不带语言偏好，服务端 `parseLanguage` 对缺失值返回 null，默认 `zh`（`language.ts:3`），所以错误文案是中文。
   - 邮箱在服务端 trim 并转小写（`email.util.ts:6`），站点只 trim；密码 8 至 64 位且含字母与数字，与 `password-rules.ts` 一致。
2. **限流头约定**。
   - `lib/auth-api/client.ts:17、53-60`：只有发码、注册、登录带 `X-Service-Key` 与 `X-Trusted-Client-IP`；没有密钥两个头都不带；地址未通过 `isIP` 只带密钥。头名与服务端 `trusted-client-ip.ts:8-9` 一致。
   - 密钥只在服务端：`AUTH_API_SERVICE_KEY` 只在 `lib/config/env.ts` 读取，经 `lib/auth-api/server.ts` 传给客户端。`NEXT_PUBLIC_` 在非测试源码、Dockerfile、compose、脚本、CI 与 Next 配置中为 0 处，只在两个测试文件里作为反例夹具出现（`boundaries.test.ts:113-127`、`env.test.ts:44-47`，实现报告的决定 2 已披露）。7 个 `"use client"` 文件都不导入服务端模块（`boundaries.test.ts` 与人工核对）。
   - 访客 IP：整个 `src` 只有 `client-ip.ts`、`session/next.ts:16`、`proxy.ts:51` 读取 `X-Forwarded-For`，读到后都经 `resolveClientIp`（倒数第 N 项加 `isIP`）才使用；客户端的请求头从零构造，没有透传入站头。
3. **令牌与日志**。两个 Cookie（`cx_access_token`、`cx_refresh_token`）带 `HttpOnly`、`SameSite=Lax`、`Path=/`，生产环境带 `Secure`，`Max-Age` 取 JWT 的 `exp`（`cookies.ts:6-12`、`env.ts:32`）；Server Action 只返回 `FormFailure`，令牌不回到浏览器。生产代码里的日志调用只有 3 处（`server.ts:21` 缺密钥警告、`consent.ts:22、32` 协议记录失败，字段只有 status 与 kind），没有 `console.*`；脱敏器对键名、JWT 形态与邮箱形态都做替换（`logger.ts`）。
4. **样式与对齐**。`a11y.spec.ts` 浅色与深色共 10 个用例、`responsive.spec.ts` 5 个用例、`keyboard.spec.ts` 6 个用例在本次运行中都通过；背景色断言为 `#F7F8F8` 与 `#0F1011`。页眉与正文共用边距：`globals.css:10-24、105-110` 与 `SiteHeader.module.css:10-31` 同为 12、16、24 px 加 `container-max`，`layout.spec.ts` 的 15 个用例通过（含首页与 /login 在 1280、768、320 下的左边缘量测）。另外看了 1280 宽的登录页（浅色）与注册页（深色）截图。偏离见 W1、S1、S2。
5. **界面没有调用博客自己的账号接口**。`@/lib/api-client` 在非测试源码里 0 处导入，`boundaries.test.ts` 守卫 8 个目录；`apps/api` 没有改动。

#### CRITICAL（1）

- **C1 访客无法通过界面进入注册页。** `LoginForm.tsx`、`app/login/page.tsx` 没有「注册」入口，整个 `src`（非测试）没有任何链接指向 `/register`；设计 D4 写明「访客不能在页眉直接看到注册入口，只能从登录页进入」，这是 proposal 要解决的「访客无法注册」的前提。规格没有写这个入口，所以没有 Scenario 与测试发现它；e2e 全是 `page.goto('/register')`。1280 宽的登录页截图也没有注册链接。建议：先用 `/openspec-update-change add-account-registration-login` 补一条规格（登录页提供指向 `/register` 的「注册」链接，保留 `next`；注册页提供「去登录」链接）并实现，或由 owner 在 design.md 的 Decisions 里明确记录「暂不开放注册入口」。**处理结论：待 owner 决定。**

#### WARNING（4）

- **W1 表单字段错误文字用了 11 px。** `components/form/form.module.css:46` 的 `.error` 用 `var(--text-xs)`，邮箱、验证码、密码三处校验提示都走它；docs/baseline/design.md §2.3 与 §3 写明 `text-xs` 不承载需要阅读的信息。axe 不检查字号，所以没有被发现；Baseline Compliance 没有登记这处偏离。建议改为 `var(--text-sm)`（与 `account-form.module.css` 的 `.fieldError` 一致）。**处理结论：待修。**
- **W2 设计里的日志承诺只接了一半。** design.md D7 写「响应形状不符记一条不含正文的日志」，`client.ts` 支持 `onContractMismatch`，但 `lib/auth-api/server.ts:26` 创建客户端时没有传，生产环境里认证服务改了契约时只会表现为「服务暂时不可用」而没有任何日志；Baseline Compliance 对 arch.md §8 写的是「认证事件输出结构化日志」，而实际只有缺密钥警告与协议记录失败两种。建议在 `server.ts` 里传入回调，记 `{operation}` 一条 warn，并补一个测试。**处理结论：待修。**
- **W3 新增依赖未登记。** `apps/web/package.json` 新增开发依赖 `@testing-library/user-event`（^14.6.15），verification.md 的「新增依赖记录」与 plan.md 都没有；arch.md §7 要求新增依赖说明用途、许可证与体积。建议补一行（用途：组件测试里模拟键盘与点击）。**处理结论：待修。**

- **W4 认证服务替身的密码规则比真实服务严，且没有手动验收用的启动方式。** `testing/auth-stub/server.ts:35-41` 要求密码同时含大写、小写字母与数字，并给出「密码需要包含至少一个大写字母」这类真实服务没有的文案；真实服务的规则只是 8 至 64 位且含字母与数字（`password-rules.ts:8-13`）。规格与 design.md 的示例密码 `abc12345` 在替身上注册会被拒，所以所有 e2e 都改用 `Abc12345!`，规格里「注册成功并自动登录」的示例值没有被真正跑过；这也与 D15「按它的形状实现」不一致。另外替身只能在测试进程里启动（`startAuthStub`），仓库里没有独立启动它的命令，也没有办法给注册发验证码（`issueCode` 只能在代码里调），所以 owner 无法在本机手动点一遍注册。建议把替身的密码规则改为与 `passwordRuleError` 一致并补测试用 `abc12345`，同时加一个可独立启动、能固定发 `123456` 的启动脚本。**处理结论：待修；启动脚本是否要加，待 owner 决定。**

#### SUGGESTION（6）

- **S1** `form.module.css:35` 的聚焦态加了 `box-shadow` 光晕；design.md §1、§4 要求零阴影，焦点环已由 `outline` 提供，可去掉。
- **S2** 注册页的协议勾选框是原生样式，暗色下肉眼偏暗；design.md §2.2、§2.4 要求控件边界对比度 ≥ 3:1（WCAG 1.4.11），axe 不检查非文字对比度。建议设置 `accent-color` 并由 owner 在人工验收时看一眼。
- **S3** 生产环境的日志器没有传 `secrets`（`server.ts:8`、`register.ts:35`），D10 ⑥ 写的「按密钥的值过滤」只剩键名过滤。目前没有任何调用会记录密钥，所以没有泄漏，只是少一道保险。
- **S4** `SITE_ORIGIN` 默认 `http://localhost:3000`（`env.ts:11、27`）；生产环境漏配时所有登录、注册、退出请求都会得到 403，没有任何提示。建议像缺密钥那样在生产环境缺它时打一条警告。
- **S5** 只剩刷新令牌的用户（访问令牌 2 小时后过期）访问 /login 与 /register 不会被带走，因为 `login/page.tsx:26` 只用访问令牌判定；这与 D3 对「已登录」的定义一致，但与规格「已登录用户访问登录页必须被带走」在 2 小时之后的情形有出入。可在登录页与注册页先续期，或把规格限定为访问令牌有效期内。
- **S6** design.md 的 Test Strategy 在端到端列里写了「密码错误与未注册邮箱文案逐字一致」与「邮箱大小写与空格」，实际只有单元与组件层测试（`login.test.ts`、`LoginForm.test.tsx`）；tasks.md 2.1 的 Verify 只要求 Vitest，所以不算缺陷，建议在下次更新规划时让两处保持一致。

#### 未验证

- docs/baseline/design.md §10 第 8 项（200% 字号）与文案评审：人工项，留给 owner。验证人通读了界面文案，对照 §9 没有发现感叹号与中英文数字之间缺空格，但这不替代评审。
- 连真实「我的秘书」的冒烟：D19 决定不做，部署后由人用真实邮箱完整走一遍。
- arch.md §6 的首屏 JS 预算：未测量（本 change 不涉及文章页）。
- 生产 HTTPS 下的 `Secure` Cookie：只在 `next start`（`NODE_ENV=production`）加 localhost 上由 e2e 验证。

#### 最终结论

1 个 CRITICAL，归档前必须处理（G2 要求 CRITICAL 为 0）；另有 4 条 WARNING、6 条 SUGGESTION。上面「未验证」的 4 项没有被当作通过。命令层面的绿灯（`make check`、`make e2e`、`validate --strict`）和 69 个 Scenario 的覆盖都已亲自确认。

### 第 2 次：2026-12-21，commit `0bf7b5c`，新上下文：是

验证人没有参与规划、实现与第 1 次之后的修复。功能代码的最终提交是 `86f28b4`，`0bf7b5c` 只是文档与勾选。下面的命令都由验证人在本分支上亲自重跑，没有采信修复报告。第 1 次的小节保持原样，不改。

#### 证据

| 命令 | 结果 |
|---|---|
| `git fetch origin`，再 `git rev-list --left-right --count origin/main...HEAD` | `0	44`：落后 0、领先 44。`git merge-base --is-ancestor origin/main HEAD` 退出码 0，已包含最新 origin/main（`5507ad5`，PR #3，与第 1 次相同） |
| `git status --short` | 开始时、两个门禁跑完后、替身启停后都为空 |
| `.sdd/bin/openspec validate add-account-registration-login --strict` | `Change 'add-account-registration-login' is valid` |
| `.sdd/scripts/check.sh` | schema `team-sdd` 有效；`validate --all --strict` 4 项通过；`validate --archived` 3 项通过；「规格校验全部通过」 |
| `make check`（不加环境变量前缀） | 退出码 0。接口契约一致；ruff 通过（95 个文件）；ESLint、Prettier、`tsc --noEmit`、mypy（95 个源文件）通过；pytest 237 passed；Vitest 50 个文件 422 个测试全部通过；`next build` 通过（`/account`、`/legal/*`、`/login`、`/register` 为动态，`ƒ Proxy (Middleware)` 已识别）；`docker build -t curryxu-api:local apps/api` 成功 |
| `make e2e`（不加 `POSTGRES_PORT`，端口无冲突） | 退出码 0，`119 passed (43.7s)`，compose 栈自动拆除 |
| `git diff --stat 0106cd1 HEAD -- docs/baseline docs/sdd/sdd-standard.md` | 空：基线自规划后无变化 |
| `git diff --name-only origin/main...HEAD -- apps/api openspec/specs openspec/changes/archive docs/baseline docs/sdd .claude .agents .sdd` | 空：没有改后端、主规格、归档、基线、流程文档与内置技能 |
| `git diff --name-only 410340f HEAD -- openspec/changes` | 只有本 change 的 design.md、plan.md、specs/account/spec.md、tasks.md、verification.md；没有碰其他 change，也没有碰 mysecretary |
| `pnpm --dir apps/web stub:auth`（Node v26.15.0，后台运行） | 输出 `Auth stub listening — base URL: http://127.0.0.1:4101/api`，独立启动，不依赖测试进程 |
| `curl -i -X POST http://127.0.0.1:4101/api/auth/email/send-code -H "X-Service-Key: <32 位以上的测试值>" -H "X-Trusted-Client-IP: 203.0.113.7" -d '{"email":"verify2@example.com","purpose":"register"}'` | `HTTP/1.1 200 OK`，正文 `{"resendAfterSeconds":60}`；替身终端打印 `POST /api/auth/email/send-code op=sendCode x-service-key=[set] x-trusted-client-ip=203.0.113.7 authorization=[absent]`，没有出现密钥的值 |
| 停掉替身后 `curl -s -o /dev/null -w "%{http_code}" --max-time 3 http://127.0.0.1:4101/api/legal/version` | `000`，退出码 7（连接被拒绝）：进程已退出，端口已释放 |

没有做的事：没有用 `pnpm dev` 加 `stub:auth` 在浏览器里手点完整注册流程（e2e 用进程内替身覆盖了同一流程，`stub:auth` 本身只验证了启动、发码接口与日志脱敏），这一步留给 owner 验收；没有再抽查第 1 次追溯表里旧行的行号（`b12a94b` 之后部分文件有改动，行号可能漂移，但对应测试都在本次的 422 与 119 里通过）。

#### 记分卡

| 维度 | 状态 |
|---|---|
| Completeness | 15/15 个任务已勾选（新增 2.3）；19 条 ADDED 需求（account 18、site-shell 1）、73 个 Scenario，没有 REMOVED 与 RENAMED；plan.md 覆盖表已含 2.3，没有未替换的占位符；新增的 4 个 Scenario 都有测试（见下），第 1 次追溯表里的 69 行不变 |
| Correctness | 19/19 条需求已实现；73/73 个 Scenario 有自动化测试；0 条 CRITICAL，0 条 WARNING |
| Coherence | D4、D6、D7、D10 ⑥、D13、D15 与实现一致；第 1 次指出的 D4 前提缺失（C1）、D7 日志未接线（W2）、D15 替身规则不一致（W4）都已消除；新增代码风格与项目一致 |

#### 第 1 次问题的复核

| 项 | 结论 | 依据（本次亲自核对） |
|---|---|---|
| C1 登录页缺注册入口 | **已消除** | `LoginForm.tsx:64` 生成 `registerHref`（有 `next` 时 `/register?next=${encodeURIComponent(next)}`，否则 `/register`），`:99-104` 在表单下方渲染「还没有账号？」与「去注册」链接；`app/login/page.tsx:21、38` 只把经 `sanitizeNextPath` 校验、且不等于 `/` 的 `next` 传给表单，所以站外与双斜杠地址不会被带到注册页。注册页 `RegisterForm.tsx:181` 的「去登录」同样保留 `next`。规格「登录页与注册页互通」4 个 Scenario 都有测试：「登录页有注册入口」`LoginForm.test.tsx:140`、`e2e/login.spec.ts:160`；「注册入口保留来源页」`LoginForm.test.tsx:149`、`e2e/login.spec.ts:171`（点入口到 `/register?next=%2Faccount`、注册成功后到 `/account`）；「不合法的 next 不被带到注册页」`app/login/page.test.tsx:107`（`https://evil.example/`、`//evil.example` 两种）；「邮箱已注册时的去登录链接保留来源页」`RegisterForm.test.tsx:397`（带与不带 `next` 各一条）。规格补充与重新批准的提交是 `7e6f711`、`3a37c5b`，来源写「人确认（owner 2026-12-21）」；1280 宽浅色截图 `shot-login-light-1280.png` 里入口可见、链接带下划线。a11y 用例对 `/login` 浅色与深色都在本次 119 条里通过 |
| W1 字段错误 11 px | **已消除** | `components/form/form.module.css:43` 的 `.error` 改为 `var(--text-sm)`；`src` 下除 `tokens.css` 的定义外，没有任何 CSS 再引用 `--text-xs`；`styles/form-style.test.ts` 守住两份表单 CSS |
| W2 契约不符没有日志 | **已消除** | `lib/auth-api/server.ts:36` 的 `onContractMismatch` 记 `auth_api_contract_mismatch`，字段只有 `operation`；`server.test.ts` 两条用例：登录响应 `{}`/异常载荷时客户端返回 `unavailable`、日志恰一条，日志不含响应体内容与服务密钥的值 |
| W3 依赖未登记 | **已消除** | verification.md「新增依赖记录」第三行（14.6.15、MIT、440 301 B、0 个直接依赖、仅开发依赖、用途）；plan.md:517 同步 |
| W4 替身 | **已消除** | W4a：`testing/auth-stub/server.ts:44` 的 `validatePassword` 改为 8 位起、64 位止、字母与数字各至少一个，三条提示与「我的秘书」`password-rules.ts` 和 `i18n/messages.ts` 逐字一致（「密码至少需要 8 位」「密码最多 64 位」「密码需要同时包含字母和数字」）；`server.test.ts` 与 `cli.test.ts` 用规格示例密码 `abc12345` 注册成功。W4b：`apps/web/package.json` 的 `stub:auth` 脚本真能独立启动，见上方证据；固定验证码、请求日志只在 CLI 里打开（`server.ts:98、158-160、179-182` 的 `fixedCode` 与 `onRequest` 是可选项），测试与 e2e 的默认行为不变（e2e 119 条通过）；`allowImportingTsExtensions` 与 `.ts` 后缀导入没有影响 `tsc`、ESLint、`next build` 与 Playwright |
| S1 聚焦阴影 | **已消除** | `form.module.css` 与 `account-form.module.css` 都没有 `box-shadow`，聚焦环仍是 `outline`（`form.module.css:26` 的过渡只剩 `border-color`）；`form-style.test.ts` 对两份 CSS 做守卫 |
| S3 日志不传密钥值 | **已消除** | `lib/logging/server-logger.ts` 的 `getServerLogger()` 把 `getServiceKey()` 的值交给脱敏；非测试源码里 `createLogger` 只在 `server-logger.ts` 与 `logger.ts` 出现，`server.ts`、`register.ts`、`proxy.ts` 都经工厂；密钥环境变量名仍只在 `lib/config/env.ts`（`boundaries.test.ts` 通过）；`server-logger.test.ts` 3 条 |
| S4 缺 `SITE_ORIGIN` | **已消除** | `proxy.ts:32-41`：生产环境、`SITE_ORIGIN` 为空、第一个非安全请求时记 `site_origin_not_configured`，每进程至多一次，不含任何值；`proxy.test.ts` 三条（首个请求一条、多次仍一条、非生产零条） |
| S6 Test Strategy 不一致 | **已消除** | design.md Test Strategy 表：「登录失败的提示」「邮箱密码登录」两行的端到端列与实际测试一致，新增「登录页与注册页互通」一行 |
| S2 协议勾选框暗色边界 | 按 owner 决定未改 | 留给 owner 验收时人工看；design.md Open Questions 已记 |
| S5 令牌过期后访问 /login | 按 owner 决定未改 | owner 答复「以后再说」；design.md Open Questions 已记 |

#### 修复没有引入新问题

- 门禁：`make check` 与 `make e2e` 都绿；Vitest 由 397 增至 422（+25），e2e 由 117 增至 119（+2，即 C1 的两条），两个门禁的输出里都没有 skipped 或 failed。
- 范围：`git diff --stat 410340f HEAD` 共 27 个文件，源码改动都落在上面各项的文件里；没有改 `apps/api`、主规格、基线、其他 change。
- 规格与设计：D4、D6、D7、D10、D13、D15 的补充与实现一致（上表）；`openspec validate --strict` 与 `check.sh` 通过。

#### CRITICAL（0）

无。

#### WARNING（0）

无。第 1 次的 4 条警告都已消除（W1、W2、W3、W4 见上表）。

#### SUGGESTION（6）

2 条是第 1 次留下的、owner 已决定的遗留，4 条是本次新发现的小问题，都不阻塞 G2。

- **S2（遗留）** 协议勾选框暗色下边界对比度 ≥ 3:1 没有自动检查，owner 验收时人工看。
- **S5（遗留）** 访问令牌过期后、刷新令牌仍有效的用户访问 /login 与 /register 不会被带走，owner 答复「以后再说」。
- **N1** verification.md「Scenario → Test Coverage」表没有补上新增的 4 个 Scenario，结尾仍写「共 18 个 Requirement、69 个 Scenario」，实际是 19 与 73；测试都存在（行号见上表 C1 行），只是追溯表与规格不同步。建议在表末补 4 行并改合计。**处理结论：已补（见下方「归档前的处理结论」）。**
- **N2** `testing/auth-stub/cli.test.ts:114` 断言「输出不含服务密钥的值」，但测试的请求没有带 `X-Service-Key`，替身永远收不到这个值，断言空转。我用 curl 带头手动验证了 CLI 只打印 `[set]`（见上方证据），所以行为是对的，只是测试没有守住。建议请求里带上该头，并断言输出含 `x-service-key=[set]`。**处理结论：已修（见下方「归档前的处理结论」）。**
- **N3** `lib/auth-api/server.ts:10-13` 的 `getAuthApi(opts?: { testSink })` 把测试专用参数放进生产函数签名，并且带它时绕过缓存。建议测试里用 `vi.mock` 替换 `getServerLogger`，或让 `_buildApi` 单独导出给测试。**处理结论：不改，理由见下方「归档前的处理结论」。**
- **N4** `stub:auth` 是 `apps/web/package.json` 的脚本，而 arch.md §2 写「仓库根目录的 `Makefile` 是唯一入口」。D15 已记录「不加 make 目标」的选择，但 Baseline Compliance 表没有登记这一条。我的判断：它是本机开发辅助、不在绿灯与构建路径上，可视为不偏离；请 owner 确认，或要求补一个 make 目标（那需要走 PR 改 arch.md 的命令表）。**处理结论：不改，理由见下方「归档前的处理结论」。**

遗留小项（修复报告已披露，不计入建议）：`proxy.test.ts` 的 S4 用例末尾没有恢复 `NODE_ENV` 与间谍（vitest 每个测试文件独立进程，当前无影响）；`RegisterForm.test.tsx` 新增的「去登录保留 next」与已有一条有重叠；登录页的注册链接复用了 `suggestLoginLink` 类名。

#### 未验证

- docs/baseline/design.md §10 第 8 项（200% 字号，含新增的注册入口）与文案评审：人工项，留给 owner。验证人读了新增的「还没有账号？去注册」，对照 §9 没有感叹号、没有缺空格，但这不替代评审。
- 手动全流程：浏览器里 `pnpm dev` 加 `stub:auth` 点一遍注册（见修复报告的启动步骤），留给 owner 验收。
- 连真实「我的秘书」的冒烟：D19 决定不做，部署后由人用真实邮箱完整走一遍。
- arch.md §6 的首屏 JS 预算：未测量（本 change 不涉及文章页）。
- 生产 HTTPS 下的 `Secure` Cookie：只在 `next start` 加 localhost 上由 e2e 验证。

#### 最终结论

0 个 CRITICAL，0 条 WARNING，6 条 SUGGESTION（2 条 owner 已决定的遗留、4 条新增小问题）。第 1 次的 C1、W1 至 W4、S1、S3、S4、S6 都已消除，没有新的阻塞问题；`make check`、`make e2e`、`validate --strict`、`check.sh` 都绿，origin/main 已包含。**G2 剩下 owner 的人工验收与关键代码 review**；N1、N2 建议在归档前顺手补上，N4 请 owner 一并看一眼。上面「未验证」的 5 项没有被当作通过。

#### 归档前的处理结论（2026-12-21，G3）

依据：owner 2026-12-21 在 Orca item「博客网站：注册登录界面」上的答复：「新建议：归档前顺手修 N1、N2，N3、N4 不改，可以吗？」「按这个来」。

- **N1 已补**：「Scenario → Test Coverage」表新增「登录页与注册页互通」4 行，合计改为 19 个 Requirement、73 个 Scenario、已映射 73 个。
- **N2 已修**：`testing/auth-stub/cli.test.ts` 的发码与注册请求现在带 `X-Service-Key`，并断言输出含 `x-service-key=[set]` 且不含密钥的值。先证明它能抓住回归：临时把 `cli.ts` 的 `formatRequest` 改成直接打印密钥值，`pnpm --dir apps/web exec vitest run src/testing/auth-stub/cli.test.ts` 失败（`expected ... to contain 'x-service-key=[set]'`，输出里出现 `x-service-key=cli-smoke-test-secret-key-xyz123`）；恢复后同一命令 1 passed；之后 `make check` 退出码 0（见下方绿灯记录）。
- **N3 不改**：`getAuthApi({ testSink })` 的测试专用参数只被 W2 的两条测试使用，不改变运行时行为，也不涉及安全；改成 `vi.mock` 要重写已通过评审的测试，收益只是函数签名更干净。owner 答复不改，留给以后顺手重构时处理。
- **N4 不改**：`stub:auth` 只是本机手动验收用的开发辅助脚本，不在绿灯、构建与部署路径上，不是 arch.md §2 命令表里的命令；D15 已记录「不加 make 目标」。owner 答复不改，因此不加 make 目标，也不另登记基线偏离。这一句是执行 owner 答复时的记录，不是新的设计决定，design.md 保持不变，PR 里请 owner 合并前复核。
- **绿灯**：N2 修复后在本分支上运行 `make check`（不加环境变量前缀），退出码 0：pytest 237 passed；Vitest 50 个文件 422 个测试全部通过；ESLint、Prettier、`tsc --noEmit`、ruff、mypy、`next build`、`docker build` 通过；接口契约一致。

## Baseline Compliance

核对时间：2026-12-21，commit `410340f`，对照 docs/baseline/arch.md（代码规范）与 docs/baseline/design.md（界面规范）。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §1 技术栈 | `package.json`：`next ^16.5.2`、`react ^19.3.1`；`make check` 的类型检查通过 | 符合 |
| arch.md §1、§3、§7 账号与鉴权由博客后端承担 | 改由「我的秘书」承担，实现按 D16；`apps/api` 无改动（`git diff` 为空） | 符合已批准的偏离（owner，2026-12-20） |
| arch.md §7 密码用 argon2id | 站点不存储与处理密码，只转给认证服务 | 符合已批准的偏离（owner，2026-12-20） |
| arch.md §3 生成的接口客户端 | 手写 `lib/auth-api/`，只在服务端使用；非测试源码里没有 `fetch(` 调用，`@/lib/api-client` 0 处导入 | 符合已批准的偏离（owner，2026-12-20） |
| arch.md §2 绿灯与命令 | 验证人亲自重跑 `make check`、`make e2e`，退出码 0 | 符合 |
| arch.md §2 测试不得访问真实外部服务 | `playwright.config.ts` 把认证地址指向 `127.0.0.1:4101` 的进程内替身 | 符合 |
| arch.md §3 目录与依赖方向 | `components/` 里没有 `@/features` 导入（grep 为空）；账号能力经 `features/account/index.ts`；`src/testing/` 放替身 | 符合 |
| arch.md §3 受保护页面在服务端校验、带登录态响应不被共享缓存 | `proxy.ts` 续期加 `GET /users/me`，页面再自校验；`/account` 响应带 `Cache-Control: no-store`（`proxy.ts:75`，e2e 通过） | 符合 |
| arch.md §4 TypeScript | 无 `any`（只在生成客户端）；组件内无 `fetch`；`dangerouslySetInnerHTML` 仅 `LegalDocument.tsx:34`，输入经 `sanitizeLegalHtml` 并带说明理由的豁免注释；无 `console.*`；外部调用 15 秒超时（`client.ts:19`） | 符合 |
| arch.md §5 可追溯与可访问性 | 69 个 Scenario 都有测试，测试名含场景名（2 行按行为对应，已披露）；axe 在浅色与深色下通过 | 符合 |
| arch.md §7 Cookie、CSRF、限流 | Cookie 属性见上；`proxy.ts:26-31` 与各动作的 `rejectIfCrossSite` 校验 Origin（`cross-site.spec.ts` 通过）；站点带服务密钥与访客 IP，限流在认证服务 | 符合 |
| arch.md §7 输入消毒（BR-5） | `sanitize.ts` 白名单加表格包装；`sanitize.test.ts` 与 `legal.spec.ts` 通过 | 符合 |
| arch.md §7 密钥 | 只在服务端运行时环境变量；`.gitleaks.toml` 新增一条精确放行 e2e 假密钥的规则 | 符合 |
| arch.md §7 新增依赖说明用途、许可证与体积 | `sanitize-html` 与 `@types/sanitize-html` 已登记；`@testing-library/user-event` 未登记 | 部分符合（W3） |
| arch.md §8 日志 | 结构化 JSON 加脱敏；认证事件只有 3 种，形状不符日志未接线 | 部分符合（W2） |
| arch.md §6 首屏 JS 预算 | 未测量 | 未验证 |
| design.md §2.1、§10 第 1 项 令牌 | `tokens.test.ts`、`no-hardcoded-values.test.ts` 通过；局部变量只有 `--page-gutter`、`--form-width` | 符合 |
| design.md §2.3、§3 `text-xs` 不承载需要阅读的信息 | `form.module.css:46` 字段错误文字用 `text-xs` | **未批准的偏离**（W1） |
| design.md §1、§4 零阴影 | `form.module.css:35` 聚焦态 `box-shadow` 光晕 | 轻微偏离（S1），未登记 |
| design.md §2.4、§2.5 对比度与主题 | `a11y.spec.ts` 浅色与深色各 5 页通过；`color-scheme: light dark`，无切换入口（`site-shell.spec.ts` 通过） | 符合；暗色勾选框边界待人工看（S2） |
| design.md §4、§8 容器、边距与 320 px | `layout.spec.ts` 15 项、`responsive.spec.ts` 5 项通过 | 符合 |
| design.md §5 组件 | 输入框带 `border-input`、显式 label；每屏一个主要按钮；提示条就地显示、带图标与文字；正文内链接常驻下划线，导航链接悬停与聚焦出现下划线 | 符合 |
| design.md §6 状态 | 未登录引导、保留输入、503 与页面一致（`legal.spec.ts`、`account.spec.ts`、`session.spec.ts` 通过） | 符合 |
| design.md §7 可访问性 | label、`aria-invalid`、`aria-describedby`、焦点环（`.input:focus-visible` 恢复 `outline`）、24 px 最小目标、`prefers-reduced-motion`、`lang="zh-CN"`；`keyboard.spec.ts` 通过 | 符合 |
| design.md §9 文案 | 通读界面文案：无感叹号，中文与数字之间有空格，按钮用动词 | 符合（owner 文案评审仍待做） |
| design.md §10 第 8 项 200% 字号 | 人工项 | 未验证，留给 owner |
| design.md §10 其余 14 项 | 第 9 项不适用（无图片）；第 14 项待 owner；其余按上面各行 | 符合，W1 与 S1 除外 |

结论：三处已批准的偏离按 D7、D16 实现；有 1 处未批准的偏离（W1），2 处部分符合（W2、W3）。G2 要求「Baseline Compliance 无未批准的偏离」，修复 W1 后可满足。

### 第 2 次核对

核对时间：2026-12-21，commit `0bf7b5c`，新上下文。**以本节为准**；上面第 1 次的表保留为历史记录，下表只列有变化的条款，其余条款与第 1 次相同、没有新增的代码触及它们。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| design.md §2.3、§3 `text-xs` 不承载需要阅读的信息 | `components/form/form.module.css:43` 字段错误改为 `var(--text-sm)`；`src` 下除 `tokens.css` 的定义外没有 CSS 引用 `--text-xs`；`styles/form-style.test.ts` 守卫（W1） | 符合；第 1 次的未批准偏离已消除 |
| design.md §1、§4 零阴影 | `src` 下所有 CSS 没有 `box-shadow`，聚焦环由 `outline` 提供；`form-style.test.ts` 守卫两份表单 CSS（S1） | 符合 |
| arch.md §7 新增依赖说明用途、许可证与体积 | verification.md「新增依赖记录」三行齐全（`sanitize-html`、`@types/sanitize-html`、`@testing-library/user-event`），plan.md:517 同步（W3） | 符合 |
| arch.md §8 日志 | 认证事件现有 4 种结构化日志，都经 `getServerLogger()` 并脱敏服务密钥：`auth_api_contract_mismatch`（`server.ts:36`）、`auth_service_key_not_configured`、`site_origin_not_configured`（`proxy.ts:32-41`）、协议记录失败（`consent.ts`）；日志字段不含响应体、令牌、服务密钥、邮箱与访客 IP（W2、S3、S4；`server.test.ts`、`server-logger.test.ts`、`proxy.test.ts`） | 符合 |
| design.md §5 组件（登录页新入口） | 「还没有账号？去注册」放在表单下方，链接常驻下划线，文字用 `text-sm` 与 `fg-2` 令牌，没有新增主要按钮；axe 在浅色与深色下对 `/login` 通过（`a11y.spec.ts`，本次 e2e 119 条） | 符合 |
| design.md §9 文案（新入口） | 「还没有账号？去注册」：无感叹号、不缺空格、术语与 prod.md 一致 | 符合（owner 文案评审仍待做） |
| design.md §2.4 控件边界 ≥ 3:1（协议勾选框暗色） | 没有自动检查 | 人工验收由 owner 完成并通过（G3 前更新，见 Human Acceptance） |
| arch.md §2「Makefile 是唯一入口」 | `stub:auth` 是 `apps/web/package.json` 的脚本，不在 Makefile，不在绿灯与构建路径上；D15 已记录选择 | owner 2026-12-21 答复 N4 不改：不加 make 目标，不另登记偏离（G3 前更新，见「归档前的处理结论」） |
| arch.md §1、§3、§7 三处已批准的偏离（账号与鉴权、密码哈希、手写客户端） | 实现按 D7、D16，本次新增代码没有改变这一点；`@/lib/api-client` 在非测试源码仍为 0 处导入（`boundaries.test.ts` 通过）；`apps/api` 无改动 | 符合已批准的偏离（owner，2026-12-20） |
| arch.md §6 首屏 JS 预算、design.md §10 第 8 项（200% 字号） | 未测量、人工项 | 首屏 JS 预算仍未测量；200% 字号由 owner 人工验收通过（G3 前更新，见 Human Acceptance） |

结论：**没有未批准的偏离。** 第 1 次的 W1、W2、W3、S1 对应的条款都已符合；N4 与 S2 在 G3 前由 owner 答复与人工验收处理完（见「归档前的处理结论」与 Human Acceptance），只剩首屏 JS 预算未测量。G2 的「Baseline Compliance 无未批准的偏离」已满足。

## Human Acceptance

- **验收人与关键代码 review 人**：owner（curryxu）
- **时间**：2026-12-21
- **依据**：owner 在 Orca item「博客网站：注册登录界面」上的答复。问：人工验收和关键代码 review 的结论是？答：「都通过，进 G3（归档、push、开 PR）」。本节由 G3 阶段的 Agent 按这条答复记录，owner 没有另给逐项的截图或备注，所以下面各项只写范围与结论，不补写没有发生过的细节。
- **关键功能人工验收的范围**：用 `pnpm --dir apps/web stub:auth` 加 `pnpm --dir apps/web dev` 在本机手动走注册、登录、账号页、退出登录；浅色与深色外观；200% 字号；界面文案；深色下协议勾选框（第 1 次 verify 的 S2）。步骤取自第 1 次 verify 报告与修复报告里的「owner 人工验收步骤」。
- **关键代码 review 的范围**：第 1 次 verify 报告列出的关键文件，以及第 2 次新增的 `features/account/components/LoginForm.tsx`、`lib/auth-api/server.ts`、`lib/logging/server-logger.ts`、`proxy.ts` 的 `SITE_ORIGIN` 警告段、`testing/auth-stub/cli.ts`。
- **结论**：**通过**，进入 G3（归档、push、开 PR）。人工项（200% 字号、文案评审、深色下勾选框边界）已由 owner 在验收中完成；首屏 JS 预算（本 change 不涉及文章页）、真实「我的秘书」冒烟与生产 HTTPS 下的 `Secure` Cookie 仍是部署后的事项，见上方「已知限制与交接」与 tasks.md 的 Workflow follow-up。
- **提醒 owner 复核**：N3、N4 按 owner 答复不改；N4 的「`stub:auth` 不算偏离 arch.md §2」是执行答复时的记录，design.md 没有登记，见「归档前的处理结论」。
