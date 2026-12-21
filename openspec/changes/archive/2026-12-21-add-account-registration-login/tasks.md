# Tasks

## 1. 认证服务接入与会话

- [x] 1.1 手写「我的秘书」认证服务的接口客户端：8 个操作、响应形状守卫、错误归一、15 秒超时、发验证码、注册、登录三个请求带服务密钥与访客来源地址，并整理认证服务替身与契约样例（Req: 认证服务异常时的表现、认证请求来源限流、凭据不外泄；Verify: Vitest 契约测试覆盖 2xx、400、401、409、429、503、非 JSON、形状不符、网络错误与超时，全部经替身运行；断言三个请求带两个头、其余请求不带、无密钥不带、地址非法只带密钥；`src` 下没有 `NEXT_PUBLIC_` 字样、没有导入 `@/lib/api-client`）
- [x] 1.2 实现会话：Cookie 的写入与清除、到期判断、续期与刷新令牌更换、同进程并发共用一次续期、以 `GET /users/me` 判定登录态（Req: 登录态保持与续期、凭据不外泄；Verify: Vitest 覆盖续期成功、换发 R1 到 R2、401 拒绝后清除、网络失败不清除、Cookie 带 HttpOnly 与 SameSite=Lax）
- [x] 1.3 实现站点侧防护：Origin 校验、访客来源地址提取、结构化日志与脱敏（含服务密钥）、拦截层的跨站校验（Req: 跨站写请求被拒绝、认证请求来源限流、凭据不外泄；Verify: Vitest 断言 evil Origin 的写请求得到 403 且 Cookie 无变化，来源地址提取覆盖可信跳数、伪造的转发头与非法地址，捕获日志断言不含密码、验证码、令牌与服务密钥）

## 2. 登录

- [x] 2.1 实现 /login 页与登录动作：显式标签的表单、就地错误与保留输入、显示密码、空输入拦截，样式按设计基线 v1.1（Req: 邮箱密码登录、登录失败的提示、认证请求来源限流；Verify: Vitest 覆盖登录成功、邮箱大小写与空格、显示与隐藏密码、空输入不发请求、密码错误与未注册邮箱文案逐字一致、锁定提示、替身返回 429 时的限流提示；Playwright 登录后访问 /account 显示昵称）
- [x] 2.2 实现 `next` 校验与登录、注册后的去向，已登录用户访问 /login 与 /register 时跳走（Req: 登录后的去向；Verify: Vitest 的 `next` 校验函数覆盖站外地址、双斜杠、缺失；Playwright 覆盖回到来源页与已登录访问被带走）

- [x] 2.3 在登录页加「还没有账号？去注册」入口并保留 `next`，注册页的「去登录」同样保留 `next`（Req: 登录页与注册页互通；Verify: Vitest 断言链接地址含编码后的 `next`、不合法的 `next` 不被带过去；Playwright 从 /login?next=%2Faccount 点入口到 /register?next=%2Faccount，注册成功后回到 /account）

## 3. 注册

- [x] 3.1 实现 /register 页与注册动作：邮箱、验证码发送与倒计时、密码、校验顺序，注册成功后自动登录（Req: 邮箱验证码注册并自动登录、发送注册验证码、注册输入校验；Verify: Vitest 覆盖成功写入 Cookie、验证码错误不写且保留输入、模拟计时器断言「60 秒后重发」倒数到 0 恢复、409 与 429 与 503 的提示和按钮状态、要求等待超过 60 秒时不倒计时、校验的 6 个场景及焦点位置；Playwright 完成注册后访问 /account 显示昵称）
- [x] 3.2 实现协议勾选拦截与注册后记录协议版本（Req: 注册须同意协议；Verify: Vitest 断言未勾选时无请求、注册后替身收到版本记录、记录失败不回滚；Playwright 覆盖未勾选提示）
- [x] 3.3 实现 /legal/terms 与 /legal/privacy、503 页面与拦截层的协议文档判定，引入 HTML 消毒库（Req: 协议页面；Verify: Vitest 断言 script 与 onerror 被移除而普通段落保留；Playwright 断言认证服务无响应时状态码为 503、页面显示失败说明；依赖的用途、许可证、体积写入 plan.md 与 verification.md）

## 4. 账号入口、受保护页面、退出与页面容器

- [x] 4.1 实现需要登录的路径拦截（续期、`GET /users/me` 判定、重定向到 /login?next、网络失败返回 503、`Cache-Control: no-store`）、登录页的「需要登录后才能访问该页面」与 /account 页（Req: 受保护页面需要登录、账号入口与账号页；Verify: Vitest 覆盖无会话与会话被撤销两种重定向、网络失败的 503 判定；Playwright 断言响应头含 no-store、页面不含昵称，已登录时显示昵称与「退出登录」）
- [x] 4.2 实现页眉「账号」入口（Req: 账号入口与账号页；Verify: Vitest 渲染入口组件并断言不预取；Playwright 断言访客点击到 /login?next=%2Faccount、已登录点击到 /account）
- [x] 4.3 实现「退出登录」动作与按钮（Req: 退出登录；Verify: Vitest 断言动作不调用认证服务且清除 Cookie；Playwright 覆盖退出后访问 /account 被引导、认证服务不可用时退出）
- [x] 4.4 修正页面容器：页眉与正文共用左右边距，修掉首页正文紧贴左边缘（Req: 页面正文与页眉对齐（site-shell）；Verify: Playwright 在 1280、768、320 三种视口下量测首页与 /login 的标题与页眉站名的左边缘，`make e2e` 中既有的 `e2e/site-shell.spec.ts` 保持通过）

## 5. 跨切片的端到端与可访问性

- [x] 5.1 补齐跨切片的端到端检查（Req: 认证服务异常时的表现、登录态保持与续期、凭据不外泄、跨站写请求被拒绝、认证请求来源限流、账号入口与账号页；Verify: Playwright 覆盖认证服务整体不可用时首页 200、20 秒延迟下 15 到 17 秒出现提示、访问令牌过期后无感续期、刷新令牌被拒后重定向、续期网络失败不退出、页面脚本读不到令牌、页面与脚本文件里没有服务密钥、替身收到服务密钥与访客来源地址、首页对访客与已登录响应逐字一致）
- [x] 5.2 运行四个页面在浅色与深色下的 axe、320 px 宽度、键盘流程与设计走查（Req: 认证页面的外观与小屏表现、邮箱密码登录、邮箱验证码注册并自动登录；Verify: `make e2e` 无 serious 与 critical 问题，`make check` 全绿，docs/baseline/design.md §10 清单逐项勾选并写入 verification.md）

## Workflow follow-up

- 上线前：owner 配置站点服务端的 `AUTH_API_BASE_URL`（`https://mysecretary.curryxu.com/api`）、`AUTH_API_SERVICE_KEY`（与「我的秘书」配置里 `auth.trusted_client_ip_keys` 的某一项相同，至少 32 个字符，放 Secrets Manager 注入运行时环境变量，不用 `NEXT_PUBLIC_` 前缀）、`SITE_ORIGIN` 与 `TRUSTED_PROXY_HOPS`，并确认 CloudFront 对公开路径不转发 Cookie。密钥配置好之前不要开放注册。
- 部署后：用一个真实邮箱完整走一遍注册、登录、退出，确认验证码邮件送达，并确认在「我的秘书」App 里用同一账号能登录；结果写入 verification.md。
- 开放注册之前：完成数据导出与账号注销入口（建议 change：`add-account-data-controls`）。
- 后续另开：`add-account-password-reset`（找回密码）、一个 remove- change 删除博客自己的账号接口（并处理 `openspec/specs/account/spec.md` 的 Purpose）。
