# Design

## Context

动机与范围见 proposal.md；行为见 specs/account/spec.md 与 specs/site-shell/spec.md。

**本次更新（2026-12-20）**：本 change 的 G1 于 2026-12-15 批准（f788962）。之后 main 合入了站点骨架（`chore-bootstrap-site`）、博客自己的账号接口（`add-account-auth-api`，`apps/api`）和风格改版（`update-site-visual-style`，主规格 `site-shell`，docs/baseline/design.md v1.1），owner 又做了新决定。本次用 `/openspec-update-change` 修订全部产物，改动处在决定里标「2026-12-20 更新」或「新增」，需 owner 重新过 G1。

**认证后端变了**：owner 2026-12-19 决定博客与「我的秘书」共用一套账号，博客站点服务端直接调用「我的秘书」的线上账号服务（D16）。`add-account-auth-api` 已归档，它在 `apps/api` 里的账号接口不再用于登录，本 change 不删它（以后另开 remove- change），界面也不调用它（D20）。因此本 change 只依赖已合入的 `chore-bootstrap-site` 与 `update-site-visual-style`。

**「我的秘书」认证契约**（以源码 `mysecretary/backend/src` 为准，2026-12-20 阅读；访客 IP 通道一节与 origin/main 上的 `auth/trusted-client-ip` 主规格及 `auth.throttle.ts`、`trusted-client-ip.ts` 一致）。基础地址 `https://mysecretary.curryxu.com/api`，错误体是 NestJS 默认形状 `{statusCode, message, error}`：

| 操作 | 方法与路径 | 请求体 | 成功响应 | 说明 |
|---|---|---|---|---|
| 发验证码 | POST `/auth/email/send-code` | `{email, purpose: "register"}` | 200 `{resendAfterSeconds}`（60） | 已注册 409「该邮箱已注册」；冷却内 429 带 `retryAfterSeconds`；每邮箱每小时 5 次，超出 429「该邮箱发送验证码次数过多，请稍后再试」；邮件失败 503「邮件发送失败，请稍后重试」；限流 |
| 注册 | POST `/auth/register` | `{email, code, password}` | 201 `{accessToken, refreshToken, isNew, user}` | 验证码错 400「验证码错误或已过期」；密码规则 400；限流 |
| 登录 | POST `/auth/login` | `{email, password}` | 200 同上 | 错误 401「邮箱或密码错误」（未知邮箱与错误密码相同）；连错 5 次锁 15 分钟，429 带 `retryAfterSeconds`；限流 |
| 续期 | POST `/auth/refresh` | `{refreshToken}` | 201 `{accessToken, refreshToken}` | 401「refresh token 已过期，请重新登录」；不限流 |
| 当前用户 | GET `/users/me`（Bearer） | — | 200 `{id, nickname, avatarUrl, timezone, …, createdAt}` | 401「token 无效或已过期」；没有邮箱 |
| 协议版本 | GET `/legal/version` | — | 200 `{termsVersion, privacyVersion}` | 无需登录 |
| 协议文档 | GET `/legal/terms`、`/legal/privacy` | — | 200 `{version, html}` | 无需登录；找不到 404 |
| 同意协议 | POST `/legal/agree`（Bearer） | `{version}` | 201 `{success: true}` | 只记录用户协议版本；版本不符 400（英文） |

校验失败（ValidationPipe）的 `message` 是英文数组；超出限流的 429 是英文 `ThrottlerException: Too Many Requests`；`/auth/logout` 只返回 `{success: true}`，什么也不做，所以站点退出时不调用它。限流：每个访客 IP 每分钟 10 次（登录、注册、发验证码、重置密码合计），带有效服务密钥的请求合计每分钟 60 次（D10）。

**骨架现状**（已落地，arch.md §2「已落地」）：`Makefile`（`make check`、`make test`、`make e2e`）；`apps/web`（Next.js 16.5、React 19、Vitest + Testing Library、Playwright + `@axe-core/playwright`、ESLint 与 Prettier）；`apps/web/src/styles/tokens.css`（新风格令牌）；根布局 `src/app/layout.tsx`（跳到正文链接、`SiteHeader`、`main`）；`src/components/SiteHeader.tsx`（站名与「首页」）；`src/app/globals.css`。还没有 `features/`、`proxy.ts`、表单样式。`apps/web/src/lib/api-client/` 是博客自己 `apps/api` 的生成客户端，本 change 不使用。

## Goals / Non-Goals

**Goals:**
- 注册、登录、续期、退出、受保护页引导全部在站点服务端完成，浏览器拿不到令牌，也拿不到服务密钥。
- 公开页面（文章页等）的 HTML 与登录态无关，保持可被 CDN 缓存。
- 站点只经 `lib/auth-api/` 与 `AUTH_API_BASE_URL` 访问认证服务，换后端只改配置。
- 界面按新设计基线：浅色与深色跟随系统。
- 页面正文与页眉共用左右边距，修掉正文紧贴左边缘。

**Non-Goals:**
- 不改「我的秘书」，不改也不删博客 `apps/api` 的账号接口（以后另开 remove- change）。
- 不做找回密码（后续另开 `add-account-password-reset`）、「记住我」、资料编辑、数据导出与注销、角色（作者）体系、协议升版后的复确认、手动切换外观。
- 站点不自建限流。

## Decisions

确认状态：2026-12-14、15 的决定已由 owner 在原 G1 确认；2026-12-20 的更新由 owner 在 Orca item「博客网站：注册登录界面」上答复「全部接受，开始实现」，本次更新里原先标「Agent 自定」的决定与 3 处基线偏离，来源都已改为「人确认（owner 2026-12-20）」，G1 重新通过。2026-12-21 第 1 次 verify 之后，owner 在同一个 Orca item 上答复：登录页加「还没有账号？去注册」入口并补进规格——「可以，补上」，并明确这算批准 G1；4 条警告都修（含替身启动命令）——「都修」；建议 S1、S3、S4、S6 顺手修、S2 验收时看、S5 以后再说——「按建议」。规格的这次补充（需求「登录页与注册页互通」）与 D4、D6、D7、D10、D13、D15 的对应补充，来源都是「人确认（owner 2026-12-21）」，G1 再次通过。plan 阶段原 10 条决定及新增条目的状态见 plan.md「Plan 阶段的决定」。

编号说明：D 编号是本 change 内部的；引用其他 change 时写 change 名。

**D2 浏览器端的会话由站点服务端放进 HttpOnly Cookie，浏览器从不直接调用认证服务** —— 备选：浏览器直连认证服务，令牌放 localStorage —— 理由：arch.md §7 要求 HttpOnly + Secure + SameSite=Lax；§3 要求受保护页面的权限检查在服务端；脚本可读的 30 天刷新令牌是 XSS 的高价值目标。认证服务沿用响应体里的令牌与 `Authorization: Bearer`，所以站点服务端（Server Action、拦截层）调用它拿到令牌，写进博客域名下的 Cookie，之后每次调用时从 Cookie 取出放进 Bearer 头。两个 Cookie：访问令牌与刷新令牌，`Path=/`、`HttpOnly`、`SameSite=Lax`、生产环境 `Secure`；`Max-Age` 取各自 JWT 的 `exp`（站点解码载荷时不验签，仅用来算有效期，不作信任依据，真正的校验是 D3 的 `GET /users/me`）。代价：站点服务端要带上服务密钥与访客地址，见 D10 —— 来源：人确认（owner 2026-12-14）；2026-12-20 更新：令牌改由「我的秘书」签发（访问令牌默认 2 小时、刷新令牌默认 30 天，以 JWT 的 `exp` 为准），用 Bearer 令牌是它的做法，博客不再承担这一偏离 —— 依据：arch.md §3、§7。

**D3 续期在拦截层完成，且只作用于需要登录的路径；拦截层也核对会话是否可用** —— 备选：每个页面请求都续期；在页面里续期 —— 理由：服务端组件不能写 Cookie，必须在拦截层（Next.js 16 的 `proxy.ts`，旧称 middleware）或 Server Action 里写；每个页面都续期会让公开页面变成动态页，违背 D4。拦截层对受保护路径依次做：需要时续期（访问令牌缺失或 30 秒内到期）、再用访问令牌调 `GET /users/me`：401 视为未登录，清除 Cookie 并重定向到登录页；网络类失败与 5xx 返回 503 页面（D17）；成功则放行，并把新令牌转发给页面。页面渲染时仍自己调一次 `GET /users/me`，不信任拦截层以外的任何东西（Server Function 不一定经过拦截层，官方文档要求每处自己校验）。同进程内对同一刷新令牌的并发续期共用一次结果。「已登录」的判定统一为「Cookie 存在且 `GET /users/me` 成功」，登录页用同一判定决定是否跳走，避免 Cookie 残留造成跳转死循环。代价：访问受保护页时 `GET /users/me` 被调两次，现在只有 `/account` 一个受保护页、规模为百级用户，可以接受 —— 来源：人确认（owner 2026-12-20；原为 Agent 自定，2026-12-14 已批准）；2026-12-20 更新：拦截层增加 `GET /users/me` 一步，为的是 D17 的 503 —— 依据：arch.md §1、§3（带登录态的响应不得被共享缓存）、design.md §6。

**D4 页眉只放一个静态的「账号」链接指向 /account** —— 备选：客户端挂载后探测登录态，显示「登录 / 注册」或昵称（会闪烁，还要额外的探测接口）；服务端渲染昵称（所有页面变成动态、不可缓存）—— 理由：HTML 与登录态无关，零闪烁、可缓存、无脚本；访客点击后经 D5 到登录页。代价：访客不能在页眉直接看到「注册」入口，只能从登录页进入，所以登录页的表单下方提供「还没有账号？去注册」入口，指向 `/register` 并带上同一个（已校验的）`next`，注册页「邮箱已注册」时的「去登录」链接同样保留 `next`（规格「登录页与注册页互通」）。链接用 `prefetch={false}`：否则每个带页眉的页面都会预取 `/account`，每次预取都会经过拦截层，已登录用户每次浏览都会触发续期与 `GET /users/me` —— 来源：人确认（owner 2026-12-14；日后若要页眉直接显示「登录 / 注册」，改为客户端探测，工作量约 +1 个任务）；2026-12-20 补充：`prefetch={false}`，人确认（owner 2026-12-20；原为 Agent 自定）；2026-12-21 补充：登录页的注册入口（第 1 次 verify 的 C1：原先整个站点没有任何链接指向 `/register`），人确认（owner 2026-12-21：「可以，补上」）—— 依据：design.md §1「快」、arch.md §1、§3、prod.md AC-2。

**D5 未登录访问受保护页面时重定向到 `/login?next=<原路径>`，由登录页显示「需要登录后才能访问该页面」** —— 备选：原地渲染「需要登录」页（不跳转）—— 理由：满足 design.md §6「只显示『需要登录』与登录入口，登录后回到原页，不渲染受保护内容」，且复用登录表单。`next` 只接受以单个 `/` 开头、第二个字符不是 `/` 或 `\`、不含控制字符、长度 ≤ 512 的站内路径，其余一律当作缺失 —— 来源：Agent 自定（2026-12-14 已批准）—— 依据：design.md §6、prod.md AC-2。

**D6 写操作用 Server Action，不用 `/api` 下的 Route Handler** —— 备选：`app/api/...` Route Handler —— 理由：`/api/v1/` 是博客后端命名空间（arch.md §3），站点自己的 `/api/*` 可能被 ALB 规则转给后端；Server Action 自带同源校验，再在拦截层与动作里显式校验 `Origin` 兜底（规格「跨站写请求被拒绝」），错误以结构化结果返回，不涉及 RFC 9457。`SITE_ORIGIN` 默认 `http://localhost:3000`，生产漏配会让所有登录、注册、退出请求被当成跨站静默拒绝，所以生产环境没有配置 `SITE_ORIGIN` 时在站点服务端打一条不含值的警告日志（只打一次）—— 来源：Agent 自定（2026-12-14 已批准）；2026-12-21 补充：缺 `SITE_ORIGIN` 的警告（第 1 次 verify 的 S4），人确认（owner 2026-12-21，「建议 S1、S3、S4、S6 顺手修」）—— 依据：arch.md §3、§7（CSRF）、§8。

**D7 站点用手写的接口客户端调用认证服务，只在服务端使用，所有请求带 15 秒超时**（2026-12-20 更新，取代「用生成的客户端」）—— 备选：用生成的客户端（`@hey-api/openapi-ts`，博客自己的 `lib/api-client/` 就是这么来的）；在浏览器端直接调用 —— 理由：生成的前提是有一份可用的 OpenAPI 文件，「我的秘书」没有：它只在运行时提供 Swagger（`/api/docs`），没有随仓库提供的文件；它的请求体类没有 `@ApiProperty`，接口直接返回对象，没有装 Swagger 的类型推断插件，生成物里的响应类型是空的；从线上地址生成会让 `make check` 依赖网络，违背 arch.md §2「测试不得访问真实的外部服务」；把别人的 OpenAPI 快照放进仓库会悄悄过期。所以手写 `lib/auth-api/`：8 个操作（上面的契约表），响应经形状守卫校验，形状不符按「服务不可用」处理并记一条不含正文的日志（`getAuthApi()` 创建客户端时把 `onContractMismatch` 接到服务端日志器，事件名 `auth_api_contract_mismatch`，字段只有操作名，日志器带上服务密钥的值做过滤；2026-12-21 按第 1 次 verify 的 W2 接线）；契约样例取自它的源码（每个样例注明源文件），同时供客户端测试与认证服务替身使用。客户端只在服务端使用（Server Action 与拦截层），浏览器端不调用；错误归一见 D8。`src/lib/**` 允许 `fetch`（ESLint 已放行），组件内仍禁止 —— 来源：人确认（owner 2026-12-20；原为 Agent 自定）；偏离基线：arch.md §3「所有后端调用经 `lib/` 里生成的接口客户端」，已批准（owner，2026-12-20）；2026-12-21 补充：形状不符日志的接线（W2），人确认（owner 2026-12-21，「4 条警告都修」）—— 依据：arch.md §2、§3、§4。

**D8 错误归一** —— 备选：把认证服务响应原样给界面 —— 理由：业务提示是用户可读的中文，直接展示；但校验失败的 `message` 是英文数组、限流是英文 `ThrottlerException`、5xx 是英文。规则：4xx 且 `message` 为字符串则展示它（429 同时带 `retryAfterSeconds`）；`message` 为数组则展示「请检查输入内容是否完整、格式是否正确」；含 `ThrottlerException` 展示「操作太频繁，请稍后再试」；网络错误、超时、其余 5xx、响应不是 JSON 或形状不符展示「服务暂时不可用，请稍后重试」；唯一例外是发验证码的 503（认证服务给出中文「邮件发送失败，请稍后重试」），原样展示。发验证码要求等待超过 60 秒（每邮箱每小时 5 次的限制）时，只展示提示、不倒计时 —— 来源：人确认（owner 2026-12-14，含原样展示后端文案）；2026-12-20 补充：超过 60 秒不倒计时，人确认（owner 2026-12-20；原为 Agent 自定），对应规格「每小时发送次数用尽」—— 依据：design.md §9（错误先说发生了什么，再说怎么办）、prod.md AC-3。

**D9 注册成功后记录同意的协议版本，记录失败不回滚；协议页取到文档后在站点消毒再渲染** —— 备选：把记录失败当注册失败；站点自己托管协议文本 —— 理由：提交注册时先取 `GET /legal/version` 的 `termsVersion`，注册成功后用新令牌 `POST /legal/agree`，失败只记一条不含敏感信息的日志；账号已建立，回滚不可能；认证服务只记录用户协议的版本，不记录隐私政策的版本；协议升版后的复确认流程不做。协议页 `/legal/terms`、`/legal/privacy` 取 `GET /legal/terms|privacy` 的 `html`，渲染前经白名单消毒（prod.md BR-5、arch.md §4：不信任任何来源的 HTML），取不到文档时返回 503（D17）。协议文本沿用「我的秘书」线上的版本（owner 2026-12-14 决定，2026-12-20 重申），它升版时站点自动显示新版，不在本仓库维护。新增依赖：站点侧 HTML 白名单消毒库，已选 `sanitize-html`（人确认，owner 2026-12-15）—— 来源：人确认（owner 2026-12-14，按现方案接受）—— 依据：prod.md BR-5、arch.md §4、§7。

**D10 站点服务端带服务密钥与访客真实 IP 调用认证服务，站点不自建限流**（2026-12-20 更新，取代「转发 X-Forwarded-For」）—— 备选：站点另做一层限流；不带密钥（所有访客共用站点服务器 IP 的每分钟 10 次额度，任何人刷几下就能让所有人登录不了）—— 理由：「我的秘书」已合并 PR #53 的访客 IP 通道。约定（人确认，owner 2026-12-20）：在 `POST /auth/login`、`/auth/register`、`/auth/email/send-code`（及 `/auth/password/reset`，本 change 不调）上带 `X-Service-Key: <密钥>` 与 `X-Trusted-Client-IP: <单个 IPv4 或 IPv6 地址，不能是列表>`；每个访客 IP 每分钟 10 次（四个接口合计），带有效密钥的请求合计每分钟 60 次，超出 429；续期与退出不限流；密钥缺失或错误时两个头都被忽略、按站点服务器自己的 IP 计、不报 401；访客 IP 无效时退回站点服务器 IP、不报 400。密钥放站点服务端的运行时环境变量，绝不用 `NEXT_PUBLIC_` 前缀；访客 IP 取最外层可信代理或托管平台写入的值，绝不转发访客自带的 `X-Forwarded-For`。本 change 的实现决定（owner 2026-12-20 已确认）：① 环境变量名 `AUTH_API_SERVICE_KEY`，可选；② 两个头只加在发验证码、注册、登录三个请求上，续期、取当前用户、协议请求都不带，减少密钥的暴露；③ 没有配置密钥时两个头都不带（认证服务本来也会忽略）；④ 访客 IP 取 `X-Forwarded-For` 倒数第 N 项，N 来自 `TRUSTED_PROXY_HOPS`（默认 1，沿用 2026-12-14 人确认的做法），取到的值必须通过 `net.isIP` 校验是单个地址，否则当作取不到，只带密钥、不带地址（认证服务会退回站点服务器 IP）；⑤ 生产环境没有配置密钥时，创建客户端时打一条不含值的警告日志，不阻止启动，因为密钥要等 owner 上线前才配置，在那之前全站访客共用站点服务器 IP 的每分钟 10 次额度，所以开放注册前必须先配置；⑥ 日志不记访客 IP 与密钥，日志脱敏器按密钥的值与键名过滤；站点服务端所有生产日志（警告、协议记录失败、形状不符）都经同一个把密钥值传给脱敏器的日志器工厂创建（2026-12-21 按第 1 次 verify 的 S3 补，人确认（owner 2026-12-21））。站点前面是 CloudFront 加 ALB 时 N 的取值由基础设施 change 核对 —— 来源：人确认（约定，owner 2026-12-20；取 `X-Forwarded-For` 倒数第 N 项的做法，owner 2026-12-14；实现决定 ①–⑥，owner 2026-12-20，原为 Agent 自定）—— 依据：arch.md §7（注册、登录、发邮件的接口必须限流；密钥放 Secrets Manager，由基础设施 change 注入运行时环境变量）、prod.md BR-9。

**D11 页眉与账号页的最小实现** —— 备选：等 `site-shell` change 做完整导航 —— 理由：骨架已有页眉（站名、「首页」），本 change 只在主导航里加「账号」入口。`components/` 不得导入 `features/`（arch.md §3），所以入口组件 `AccountEntry` 放在 `features/account/`，由 `app/layout.tsx` 作为子元素传给 `SiteHeader`，`SiteHeader` 把子元素渲染在主导航里「首页」之后，并导出导航链接的样式类名供入口使用。`/account` 只显示昵称与「退出登录」，作为第一个受保护页面，也是 AC-2 的验证对象 —— 来源：人确认（owner 2026-12-20；原为 Agent 自定，2026-12-14 已批准）；2026-12-20 更新：页眉已存在，改为「插槽」写法 —— 依据：design.md §5（顶部导航含账号入口）、prod.md §3（`site-shell` 归属）、arch.md §3。

**D12 不做「记住我」：登录态固定为刷新令牌的有效期（默认 30 天，每次续期重新计算）** —— 备选：加「记住我」复选框，不勾选时用会话 Cookie —— 理由：认证服务没有这个概念，令牌有效期是它的配置项；个人站点少一个选项少一份歧义 —— 来源：人确认（owner 2026-12-14 接受，登录态 30 天滚动）—— 依据：无条款，属于产品范围决定。

**D13 表单交互与样式遵循设计基线 v1.1**（2026-12-20 更新样式部分）—— 交互：控件有显式 `label`（不用占位文字代替）；字段错误挂在字段下方，用 `aria-invalid` 与 `aria-describedby` 关联，并把焦点移到第一个出错字段；服务端错误显示在表单上方的提示条，带图标与文字，`role="alert"`；按钮不置灰，条件不满足时点击后说明原因（也便于读屏）；「获取验证码」是次要按钮，每屏只有「注册并登录」或「登录」一个主要按钮；倒计时不逐秒播报，只在开始与结束时通知读屏；`autocomplete` 取 `email`、`current-password`、`new-password`、`one-time-code`，密码可粘贴、可显示（WCAG 2.2 3.3.8）；倒计时文案写「60 秒后重发」，数字与中文之间留空格（design.md §9）；昵称取认证服务返回的 `nickname`，不显示邮箱。样式（design.md §5、§2、§4）：输入框带 `border-input` 边框、`radius-md`、高度 `control-height`，聚焦边框变 `accent`、焦点环用 `outline`（不加 `box-shadow`，设计基线 §4 零阴影），出错边框变 `danger`；字段错误文字用 `text-sm`（13px）与 `danger-text`，不用只给角标与指示符用的 `text-xs`（设计基线 §3）；主要按钮 `accent` 底 `accent-on` 字，悬停 `accent-hover`、按下 `accent-active`；次要按钮透明底 `border-input` 描边，悬停 `surface-warm`，倒计时期间 `disabled` 时文字用 `muted`（它承载「60 秒后重发」，要读得清，不用只限禁用状态的 `meta`）；提示条用 `*-soft` 底、`*-text` 字、图标加文字；链接常驻下划线；表单是单列窄栏，宽度用 `rem` 的局部取值，不新增令牌；区块纵向间距取 `space-8` 到 `space-12`；所有颜色、字号、间距、圆角只引用 `tokens.css` 的令牌，不新增颜色 —— 来源：人确认（owner 2026-12-20；原为 Agent 自定，交互部分 2026-12-14 已批准）；2026-12-21 补充：字段错误字号改为 `text-sm`、去掉聚焦光晕（第 1 次 verify 的 W1、S1），人确认（owner 2026-12-21，「4 条警告都修」「按建议」）—— 依据：design.md §2、§3、§4、§5、§6、§7、§9。

**D14 外观按新基线：浅色与深色跟随系统，无切换入口，不新增颜色**（2026-12-20 更新，取代「只做暗色」）—— 备选：无 —— 理由：原 D14「只做暗色」以及 2026-12-14 对旧基线「亮色令牌」遗留事项的偏离批准，随风格改版作废；`tokens.css` 已带浅色默认与深色覆盖，本 change 只引用令牌，两种外观下都用 axe 检查对比度（规格「认证页面的外观与小屏表现」）。原计划另开的 `add-light-theme` 不再需要 —— 来源：人确认（owner 2026-12-19 至 20：界面用新风格，按已合并的基线）—— 依据：docs/baseline/design.md §2.5、site-shell 主规格。

**D15 站点的测试用「认证服务替身」，不依赖真实的认证服务** —— 实现本 change 用到的 8 个接口，路径、状态码与错误体取自「我的秘书」源码，状态在内存，可注入失败、延迟、过期令牌，并记录收到的请求头（含服务密钥与访客 IP 头），供 Vitest 与 Playwright 共用；地址由 `AUTH_API_BASE_URL` 指向它。替身不模拟「我的秘书」自己的限流计数，那是它的契约；限流只用注入的 429 响应测站点的表现。替身的密码规则与「我的秘书」一致（8 至 64 位且同时含字母与数字，不要求大小写；规格示例密码 `abc12345` 因此能被真正跑通）。替身可以独立启动，方便在本机手动验收：`pnpm --dir apps/web stub:auth`（监听 `127.0.0.1:4101`，基础地址 `http://127.0.0.1:4101/api`，对任意邮箱发固定验证码 `123456`，把收到的请求头打印到终端；只放在 `apps/web/package.json` 的脚本里，没有加 make 目标，所以 arch.md 的命令表不变）。命令的运行方式（实现时选定）：直接用 Node 内置的 TypeScript 类型剥离运行 `src/testing/auth-stub/cli.ts`，不新增依赖（不加 `tsx`）；为此替身文件里的运行时导入写明 `.ts` 后缀，`apps/web/tsconfig.json` 打开 `allowImportingTsExtensions`（项目本来就是 `noEmit`，`tsc`、Vitest、ESLint、Playwright 与 `next build` 实测不受影响）。固定验证码与请求日志都是替身的可选项，默认行为不变，测试与 Playwright 照旧 —— 来源：人确认（owner 2026-12-20；原为 Agent 自定，2026-12-14 已批准）；2026-12-20 更新：改为模拟「我的秘书」的形状；2026-12-21 补充：密码规则与独立启动命令（第 1 次 verify 的 W4），人确认（owner 2026-12-21，「4 条警告都修（含模拟服务启动命令）」）；命令的运行方式（类型剥离、`allowImportingTsExtensions`）：Agent 自定 —— 依据：arch.md §2（测试不得访问真实的外部服务）、prod.md BR-10。

**D16 认证对接「我的秘书」线上账号服务，与它共用账号**（新增）—— 备选：用博客自己 `apps/api` 的账号接口（`add-account-auth-api`，原方案）—— 理由：owner 要注册一次、两边都能登录。做法：站点服务端调用 `https://mysecretary.curryxu.com/api` 的认证接口（发码、注册、登录、续期）、`/users/me` 与 `/legal/*`，令牌放博客域名的 HttpOnly Cookie；退出由站点自己清 Cookie（它的 `logout` 本来什么都不做）。影响：① `apps/api` 的账号接口不再用于登录，本 change 不删（以后另开 remove- change），界面不调用（D20）；② 在博客注册即在「我的秘书」创建账号并初始化其点数，登录连续失败 5 次会锁定该账号 15 分钟，App 端同样受影响；③ 认证的可用性取决于「我的秘书」线上服务，公开页面不受影响；④ 博客没有角色体系，它也没有（作者角色的缺口见 Open Questions）；⑤ 站点不保存任何账号数据。偏离基线（已批准（owner，2026-12-20），见 Baseline Compliance 表中标 **偏离基线** 的行）：arch.md §1、§3、§7 假定账号与鉴权由博客的 FastAPI 后端承担，这一块改由「我的秘书」（NestJS）承担；arch.md §7 的「密码用 argon2id」改由它负责（它用 scrypt，博客不存储密码）；arch.md §3 的「生成的接口客户端」见 D7 —— 来源：人确认（owner 2026-12-19，Orca item「博客网站：注册登录界面」）；偏离基线已批准（owner，2026-12-20）—— 依据：arch.md §1、§3、§7、prod.md BR-7 至 BR-9。

**D17 页面返回 503 的机制：由拦截层在渲染前判定**（新增，取代 plan 里「apply 时再定」的占位）—— 备选：页面里抛错（Next.js 的错误边界返回 500，不是 503）；Route Handler 手写整页 HTML（失去布局与样式）；接受 200 加 noindex（违背 design.md §6「HTTP 状态码必须与页面一致」）—— 理由：Next.js 16 官方文档（`loading.md`「Status codes」、`proxy.md`「Producing a Response」）写明页面开始流式输出时状态码已固定为 200，只有拦截层或 Route Handler 能直接决定状态码，并建议「在 Proxy 里做检查」。做法：拦截层对 `/legal/terms`、`/legal/privacy` 用同一个接口客户端取一次协议文档，对 `/account` 沿用 D3 的续期与 `GET /users/me`；结果是「服务不可用」（网络、超时、5xx，不含 4xx 业务错误）时返回 `NextResponse.rewrite(new URL("/service-unavailable", request.url), { status: 503 })`。`/service-unavailable` 是一个静态页面：「服务暂时不可用，请稍后重试」与「重试」链接（链接指回浏览器当前地址，因此用一个很小的客户端组件读当前路径）。页面自己仍会再取一次数据，若此时才失败（拦截层与页面之间的竞态），就地渲染同样的提示，状态码为 200，这个窗口很窄，可以接受。`rewrite` 带 `status` 的写法在官方文档里没有明确保证，Task 6 第一步用 `next start` 加 `curl -i` 实测；不行就退回拦截层直接 `return new Response(最小的 HTML, { status: 503 })`（无站点样式），把实测结果写进 verification.md；两种都不行就停下汇报，不自行改规格（owner 2026-12-20 的指示）。代价：协议页每次多一次文档请求，可接受；将来受保护页变多时，改为拦截层把结果传给页面，另开 change —— 来源：人确认（owner 2026-12-20；原为 Agent 自定）—— 依据：design.md §6（5xx 的状态码与页面一致）、arch.md §3（权限检查在服务端）。

**D18 页面正文与页眉共用同一套左右边距，修掉正文紧贴左边缘**（新增）—— 备选：只给 `main` 加一个固定的内边距（页眉与正文在宽屏上仍然错位）—— 理由：首页等页面的 `main` 没有内边距，而页眉有。做法：`globals.css` 定义局部变量 `--page-gutter`（视口 640px 以下取 `container-gutter-phone`，640 至 1023px 取 `container-gutter-tablet`，1024px 及以上取 `container-gutter-desktop`），`main` 与页眉的内层容器都用「最宽 `container-max`、水平居中、左右内边距 `--page-gutter`」，页眉外层继续铺满视口并保留背景与下边线；`main` 上下留 `space-8`（工具页的紧凑间距）。不新增令牌，不写死像素。规格见 specs/site-shell/spec.md「页面正文与页眉对齐」。页眉原来在所有宽度上都用桌面边距，一并改为随视口 —— 来源：人确认（owner 2026-12-20：放进本 change 顺手修；640 与 1024 的分界取自 design.md §8 的断点、对齐的做法与上下间距，owner 2026-12-20，原为 Agent 自定）—— 依据：design.md §4（容器与边距）、§8。

**D19 不做连真实「我的秘书」的冒烟用例**（新增）—— 备选：端到端冒烟连线上服务；连一个本地起的「我的秘书」—— 理由：连线上服务会创建真实账号、发真实邮件，违背 arch.md §2「测试不得访问真实的外部服务」；本地起「我的秘书」需要它的数据库与配置，不在本仓库的 compose 里。替代：契约样例取自它的源码（D7）、替身按它的形状实现（D15）、部署后由人用真实邮箱完整走一遍并记入 verification.md（Workflow follow-up）。风险见 Risks —— 来源：人确认（owner 2026-12-20；原为 Agent 自定）—— 依据：arch.md §2、prod.md BR-10。

**D20 博客自己的账号接口：不用、不删，由测试守住界面不调用它**（新增）—— 备选：同一 change 里删除；让界面继续经它登录 —— 理由：owner 决定本 change 不删它、以后另开 remove- change；它的主规格（`openspec/specs/account/spec.md`）仍有效。测试：一个 Vitest 用例扫描 `src/app`、`src/features`、`src/components`、`src/lib/{auth-api,session,security,logging,config}`，不得出现对 `@/lib/api-client` 的导入；同一用例还断言带 `"use client"` 的文件不导入服务端模块、`src` 下没有 `NEXT_PUBLIC_` 字样、服务密钥的环境变量名只出现在 `lib/config/env.ts` —— 来源：人确认（不用、不删，owner 2026-12-19；守卫测试，owner 2026-12-20，原为 Agent 自定）—— 依据：arch.md §3、§7。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| prod.md BR-5 展示前消毒 | 协议页 HTML 在站点渲染前经白名单消毒（D9） | 否 |
| prod.md BR-6 / AC-2 需要登录 | 未登录与会话失效：重定向到登录页，不渲染受保护内容（D5） | 「已登录但无权」不适用：本 change 没有区分角色的页面，留给 `tool-hub` |
| prod.md BR-7 用户数据归属 | 账号页只显示当前令牌对应用户自己的昵称，没有读取他人数据的路径；站点不保存账号数据 | 否 |
| prod.md BR-8 / AC-5 导出与删除、BR-11 / AC-4 用量上限 | 本 change 不保存个人数据，不新增有成本的功能；界面没有导出与注销入口。账号数据在「我的秘书」，它的 App 有注销（`DELETE /users/me`），博客侧入口留给后续 `add-account-data-controls` | 不适用；开放注册前必须有导出与注销入口，见 Workflow follow-up |
| prod.md BR-9 个人信息最小化 | 站点不保存邮箱与密码，只在表单提交时经服务端转给认证服务；密码、令牌、验证码、服务密钥、访客 IP 不进日志与 URL（规格「凭据不外泄」，D10） | 否 |
| prod.md BR-10 外部集成 | 认证服务是外部集成：15 秒超时、统一的失败表现、测试用替身（D7、D8、D15） | 否 |
| prod.md BR-12 / AC-3 失败行为 | 就地提示、保留输入、可重试（D8，规格「认证服务异常时的表现」）；公开页面不调用认证服务，它不可用不影响公开页面 | 否 |
| prod.md AC-1 展示内容 | 不展示文章等内容 | 不适用 |
| prod.md AC-6 页面类需求 | 错误状态由规格覆盖，协议页与 `/account` 取不到数据时返回 503（D17）；这些页面没有列表，空状态不适用 | 否 |
| arch.md §1 技术栈 | Next.js 16 App Router、React 19、TypeScript strict | 否 |
| arch.md §1、§3、§7 账号与鉴权由博客后端承担（FastAPI，`apps/api/app/core`） | 账号、验证码、密码、令牌签发都由「我的秘书」承担，博客站点服务端直接调用它（D16）；`apps/api` 的账号接口不用于登录，本 change 不改动 | **偏离基线：arch.md §1「后端 FastAPI」、§3「`core` 承担账号与鉴权」、§7「账号」**，owner 2026-12-19 决定共用账号，已批准（owner，2026-12-20） |
| arch.md §7 密码用 argon2id | 博客不存储密码；「我的秘书」用 scrypt 哈希（`password.util.ts`） | **偏离基线：arch.md §7「密码用 argon2id」**，原因同上，已批准（owner，2026-12-20） |
| arch.md §7 角色与权限 | 本 change 没有区分角色的页面；「我的秘书」没有作者角色 | 作者角色的缺口见 Open Questions，留给 `post-authoring` |
| arch.md §2 命令与落地状态 | 绿灯用 `make check`；单个测试的命令见 plan.md「命令与路径」；骨架已落地 | 否 |
| arch.md §2 / §3 生成的接口客户端 | 认证服务没有可用的 OpenAPI 描述，改为手写 `lib/auth-api/`，只在服务端使用（D7）；博客自己的生成客户端不使用（D20） | **偏离基线：arch.md §3「所有后端调用经 `lib/` 里生成的接口客户端」**，已批准（owner，2026-12-20） |
| arch.md §2 测试不得访问真实外部服务 | 认证服务替身（D15）；不做连真实服务的冒烟（D19） | 否 |
| arch.md §3 目录与依赖方向 | `features/account/`（经 `index.ts` 对外）、`components/`（通用表单件、页眉）、`lib/auth-api`、`lib/session`、`lib/security`、`lib/logging`、`lib/config`；`components` 不导入 `features`（D11 的插槽写法）；`src/testing/` 放测试辅助（2026-12-15 人确认）；后端目录无改动 | 否 |
| arch.md §3 接口约定 | 站点不新增 `/api/v1/` 接口；Server Action 无 HTTP 契约，不适用 RFC 9457（D6）；带登录态的响应 `Cache-Control: no-store` | 否 |
| arch.md §4 TypeScript | strict、无 `any`、无组件内 `fetch`；协议页的 `dangerouslySetInnerHTML` 只在 `LegalDocument` 一处、输入经消毒，并加说明理由的 ESLint 豁免注释；外部调用 15 秒超时；日志结构化 JSON 并脱敏 | 否 |
| arch.md §5 测试分层 | 见 Test Strategy；规格里的每个 Scenario 至少一个自动化测试，测试名含需求或场景名 | 否 |
| arch.md §6 NFR | 静态页眉链接不给文章页增加脚本，首屏 JS 预算不受影响；认证页只在需要的组件里用客户端脚本 | 否 |
| arch.md §7 账号与会话（站点一侧） | 浏览器与站点之间用 HttpOnly + Secure + SameSite=Lax 的 Cookie，写操作校验 Origin（D2、D6）；来源限流在认证服务，站点带服务密钥与访客地址（D10） | 否 |
| arch.md §7 密钥与依赖 | 服务密钥只放服务端运行时环境变量，由基础设施 change 从 Secrets Manager 注入，不进仓库与镜像；新增一个 HTML 消毒库（D9），选型时说明用途、许可证、体积 | 否 |
| arch.md §8 可观测性 | 站点的认证事件输出结构化 JSON 日志，不含凭据、邮箱、服务密钥与访客 IP | 否 |
| arch.md §9 工具链排除目录 | 由 `chore-bootstrap-site` 配置，本 change 不新增 | 否 |
| design.md §2 令牌 | 只引用令牌，不写死色值、字号、间距、圆角；不新增颜色与令牌；新增的 `--page-gutter` 是文件内的局部变量（D18） | 否 |
| design.md §2.5 主题 | 浅色默认、深色跟随系统，无切换入口（D14） | 否 |
| design.md §3 / §4 字体、间距与容器 | 中文标题与标签不用等宽；表单单列窄栏，取工具页的紧凑间距；容器最宽 `container-max`、边距随视口（D18） | 否 |
| design.md §5 组件 | 带边框的输入框、每屏一个主要按钮、提示条就地显示不用弹窗、链接带下划线（D13） | 否 |
| design.md §6 状态 | 未登录访问受保护页、外部服务失败（保留输入、可重试）、5xx 状态码与页面一致（D17） | 否 |
| design.md §7 可访问性 | WCAG 2.2 AA；显式 label、错误关联与通知、键盘可达、焦点环、目标尺寸、可粘贴的密码框（D13）；两种外观都跑 axe | 否 |
| design.md §8 响应式 | 移动优先，320 px 无横向滚动 | 否 |
| design.md §9 文案 | 简体中文，无感叹号，中文与数字之间留空格，术语与 prod.md §5 一致 | 否 |

## Risks / Trade-offs

- [「我的秘书」线上服务不可用或改了契约] → 公开页面不受影响；响应经形状守卫，形状不符按「服务不可用」处理并记日志；契约样例取自它的源码；上线后由人用真实邮箱走一遍并记入 verification.md；它改认证接口时需要同步本 change。
- [服务密钥没配置就上线：全站访客共用站点服务器 IP 的每分钟 10 次额度，几个人同时登录就会 429] → 生产环境缺密钥时打警告日志（D10）；开放注册前由 owner 配置，列入 Workflow follow-up；缺密钥时站点仍可用，只是限流粗。
- [可信代理跳数配置错误：设小了会让限额取到代理的地址，设大了会让限额可被伪造的转发头绕过] → 规格有「访客自带的转发头不被采信」场景；跳数默认 1，由基础设施 change 核对站点、CloudFront、ALB 之间的实际拓扑后设定；取到的值再经 `net.isIP` 校验。
- [共用账号带来的副作用：在博客注册会创建「我的秘书」账号并初始化点数；连续登录失败会锁定它在 App 端的登录] → owner 已决定共用账号（D16）；锁定提示原样展示。
- [认证服务替身与真实服务不一致] → 契约样例取自源码、替身与客户端共用同一份样例；没有真实服务冒烟（D19），靠部署后人工走一遍补上。
- [CloudFront 转发 Cookie 会让公开页面失去缓存] → D4 保证 HTML 不依赖登录态；基础设施 change 需配置公开路径不转发 Cookie、不把它加入缓存键。
- [Next.js 16 的拦截层、`rewrite` 带状态码、Server Action 同源校验的细节与本文假设不一致] → Task 3 的 GREEN 先读 `proxy.md`，Task 6 的 GREEN 第一步实测 `rewrite` 带 503（见 D17），不一致就用 `/openspec-update-change` 回改。
- [拦截层与页面各调一次 `GET /users/me`，协议页多一次文档请求] → 现在只有 `/account` 一个受保护页、规模为百级用户，可以接受（D3、D17）；以后受保护页变多再优化。
- [页眉改成随视口的边距与内层容器，可能影响 `site-shell` 已有的端到端用例] → Task 8 要求 `make e2e` 里 `e2e/site-shell.spec.ts` 保持通过，页眉背景与下边线仍在外层。

## Migration Plan

无破坏性变化：新增 /register、/login、/account、/legal/terms、/legal/privacy、/service-unavailable，不改既有 URL，站点没有数据库变更，`apps/api` 与它的接口契约无改动。新增配置项（均为站点服务端运行时环境变量）：`AUTH_API_BASE_URL`（必填，非敏感，放 SSM Parameter Store，生产取值 `https://mysecretary.curryxu.com/api`；本地与测试指向认证服务替身）、`AUTH_API_SERVICE_KEY`（可选，敏感，放 Secrets Manager，由基础设施 change 注入，owner 在上线前配置）、`SITE_ORIGIN`（默认 `http://localhost:3000`）、`TRUSTED_PROXY_HOPS`（默认 1）。回滚：回退站点镜像到上一版本；账号数据在「我的秘书」，不受影响。

## Test Strategy

按 arch.md §5 的分层。每个 Scenario 至少一个自动化测试，测试名包含需求名或场景名。「前端单元与组件」指 Vitest + Testing Library（含站点服务端逻辑，用认证服务替身与模拟的请求上下文）；「端到端」指 Playwright 对 `make e2e` 里 `next start` 起的站点，认证地址指向进程内的认证服务替身（D15），可访问性用 axe。没有连真实认证服务的冒烟（D19）。

| 需求 | 前端单元与组件 | 端到端 |
|---|---|---|
| 邮箱验证码注册并自动登录 | 注册动作：成功写入 Cookie、失败不写；表单保留输入 | 注册全流程；验证码错误场景 |
| 发送注册验证码 | 倒计时（模拟计时器）、409 / 429 / 503 的提示与按钮状态；超过 60 秒不倒计时 | —（单元与组件已覆盖；端到端只在「认证请求来源限流」里走一次发码） |
| 注册输入校验 | 校验函数与表单：6 个场景及校验顺序、无请求 | —（单元与组件已覆盖） |
| 注册须同意协议 | 未勾选不发请求；注册后记录版本、记录失败不回滚 | 未勾选提示；注册后替身收到版本记录 |
| 协议页面 | 消毒（含 script、onerror）；拦截层 503 判定 | 从注册页新标签页打开；503 状态码与页面 |
| 邮箱密码登录 | 登录动作（含邮箱大小写与空格）；显示 / 隐藏密码；空输入 | 登录成功；键盘走完登录 |
| 登录后的去向 | `next` 校验函数（站外、双斜杠、缺失）；已登录跳走 | 回到来源页；站外与双斜杠地址被忽略；已登录访问 /login、/register |
| 登录页与注册页互通 | 登录表单：「去注册」链接地址含编码后的 `next`、不合法或缺失的 `next` 不被带过去；注册表单：「去登录」链接保留 `next` | 从 /login?next=%2Faccount 点入口到 /register?next=%2Faccount，注册成功后回到 /account |
| 登录失败的提示 | 三种失败文案（密码错误与未注册邮箱逐字一致）；输入保留 | —（单元与组件已覆盖；端到端只在 axe 用例里渲染一次失败提示条） |
| 认证服务异常时的表现 | 15 秒超时（模拟计时器）；不可达、500、非 JSON 与形状不符的提示 | 20 秒延迟的计时（15–17 秒）；认证服务整体不可用时公开页面 200 |
| 登录态保持与续期 | 续期、换发、拒绝、网络失败；并发共用一次续期 | 过期令牌后访问 /account；刷新令牌被拒 |
| 凭据不外泄 | 日志脱敏（含服务密钥的值）；Cookie 属性；服务密钥环境变量名与客户端文件的守卫 | 页面脚本读取 Cookie 与存储；全程地址检查；页面与脚本文件里没有服务密钥 |
| 跨站写请求被拒绝 | 动作与拦截层的 Origin 校验 | 带 evil Origin 的登录与退出请求得到 403 |
| 认证请求来源限流 | 访客来源地址提取（可信跳数、伪造转发头、非法地址）；三个请求带两个头、其余请求不带、无密钥不带、地址非法只带密钥；429 的提示与输入保留 | 替身收到的服务密钥与来源地址；替身返回 429 时的提示 |
| 退出登录 | 退出动作不依赖认证服务 | 退出后访问 /account；认证服务不可用时退出 |
| 受保护页面需要登录 | 会话判定与拦截层（401 清 Cookie 重定向、网络失败 503） | 未登录与会话被撤销的重定向；`Cache-Control: no-store` |
| 账号入口与账号页 | 页眉组件渲染；入口不预取 | 访客与已登录点击入口；首页对访客与已登录响应一致且无 `Set-Cookie` |
| 认证页面的外观与小屏表现 | 样式契约（既有的令牌与写死值检查）；表单 label、`aria-describedby`、`autocomplete` | 四个页面在浅色与深色下 axe 无违规；320 px 无横向滚动；键盘走完注册与登录 |
| 页面正文与页眉对齐（site-shell） | 页眉组件与全局样式的结构断言 | 1280、768、320 三种视口下首页与 /login 的左边缘量测 |

另有 `make check` 的类型检查、lint、构建与接口契约一致性检查；设计走查清单（docs/baseline/design.md §10）在 verify 阶段逐项勾选。

## Open Questions

**owner 已于 2026-12-20 全部接受，没有待回答的问题**：
- 偏离基线三处：arch.md §1、§3、§7 账号与鉴权改由「我的秘书」承担（D16）；arch.md §7 密码哈希由它负责且是 scrypt（D16）；arch.md §3 手写接口客户端取代生成客户端（D7）。
- D10 的实现决定 ①–⑥（密钥环境变量名、头只加在三个请求、缺密钥与非法 IP 的处理、生产缺密钥只警告）。
- 2026-12-21 的补充（第 1 次 verify 的 C1、W1 至 W4、S1、S3、S4、S6）：owner 在 Orca item「博客网站：注册登录界面」上答复「可以，补上」「都修」「按建议」，S2 由 owner 验收时看，S5 以后再说（不改）。
- D17：503 由拦截层判定、带 `status` 的 `rewrite` 实测不行时的回退做法（实测不行且回退也不行时，停下汇报，不自行改规格）；D18：边距分界取 640 与 1024；D19：不做真实服务冒烟；D3：拦截层多调一次 `GET /users/me`。

可以延后、不改变规格与任务拆分的问题：
- 访问令牌已过期（2 小时）而刷新令牌仍有效的用户访问 /login 与 /register 时不会被带走（登录页只用 `GET /users/me` 判定，不续期，与 D3 的「已登录」定义一致，与规格「已登录用户访问登录页」的字面有出入）；要不要在这两页先续期，owner 2026-12-21 答复「以后再说」（第 1 次 verify 的 S5）。
- 协议勾选框的原生样式在暗色下偏暗、控件边界 ≥ 3:1 没有自动检查覆盖：owner 验收时人工看（第 1 次 verify 的 S2）。
- 站点到认证服务的网络路径与可信代理跳数的取值：由基础设施 change 核对后设定（Risks 第二、三条）。
- 协议升版后的复确认流程：沿用 Non-Goals，另开 change。
- 找回密码：后续另开 `add-account-password-reset`（认证服务已有 `POST /auth/password/reset`）。
- 作者角色：「我的秘书」的用户没有角色，`post-authoring` 与 `tool-hub` 的 change 需要另行解决。
- 删除博客自己的账号接口：另开 remove- change。该 change 还要处理主规格 `openspec/specs/account/spec.md` 的 Purpose：它写着「由站点自己的认证接口提供这些能力」，与本次决定不符，而 Purpose 只能随新能力的 delta 写入，本 change 无法改它。
