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

共 18 个 Requirement、69 个 Scenario，已映射 69 个；没有未映射的 Scenario。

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

来源：`pnpm view` 的 version、license、dist.unpackedSize 与 dependencies。`@axe-core/playwright` 是骨架已有的开发依赖，本 change 没有新增。

### 评审与修复记录

- 每个 Task 一个实现子代理（先写失败测试）加一次任务评审（规格符合度与代码质量）；评审发现的 Critical 与 Important 问题都经修复轮并由范围受限的复评确认：Task 1（边界测试扫描目录写错、超时默认值没有被验证）、Task 3（日志信封字段可被覆盖）、Task 5（提交与获取验证码按钮被置灰、登录页嵌套 `<main>`）、Task 6（协议页 503 文案与规格不符、依赖记录不全）、Task 7（退出测试没有断言不调用认证服务、点击目标测试是恒真式）、Task 8（`/account` 等页面与页眉边距未对齐）、Task 9（测试密钥在多个 spec 里各写一份）、Task 10（e2e 辅助函数重复）。
- 整枝评审（最强模型）发现：C1 发送验证码成功提示缺「（可能在垃圾邮件里）」，测试正则过松；I1 `proxy.ts` 对每个请求都读取认证配置，`make dev` 缺 `AUTH_API_BASE_URL` 时公开页面也 500；I2 `waitForTimeout(500)`；I3 过期的 `test.fixme` 注释。修复波一并处理，并加了 `proxy.test.ts`（缺 `AUTH_API_BASE_URL` 时公开页面放行、跨站 POST 仍是 403）。
- 整理本表时发现 Task 7 的部分测试标题混入了日文假名与异体字，名称对不上规格，已统一改为简体中文（`b12a94b`，只改标题，不改断言）。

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

_（由 /openspec-verify-change 运行后追加）_

## Baseline Compliance

_（由 /openspec-verify-change 运行后追加）_

## Human Acceptance

_（人工验收后填写）_
