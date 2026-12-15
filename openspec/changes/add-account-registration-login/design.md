# Design

## Context

动机与范围见 proposal.md；行为见 specs/account/spec.md。

**与后端 change 的关系**：本 change 只做界面（注册页、登录页、账号页、协议页、浏览器端会话与续期、退出、受保护页的引导）。后端认证接口在 `add-account-auth-api`（owner 2026-12-14 决定拆分：合并后 tasks 有 20 条，超过 sdd-standard §2 的 15 条上限）；接口契约、与 mysecretary 的差异、错误体与限流规则见它的 design.md。顺序：`chore-bootstrap-site` → `add-account-auth-api` → 本 change。两者共用 `account` 能力：`add-account-auth-api` 先归档并创建主规格，本 change 的 delta 不写 `## Purpose`，两个 change 的 Requirement 名称互不相同，归档前须合入最新的 main（sdd-standard §3.2、§6.10）。

**站点现状**：本仓库目前没有任何前端代码。docs/baseline/arch.md §2 的「落地状态」是「未落地」，`Makefile`、`apps/web/`、`tokens.css` 都要等 `chore-bootstrap-site` 创建，后端骨架与认证接口由前置 change 提供。因此本 change 不能先于它们进入 apply（arch.md §2 的约定，`gate-apply` 还会因 plan.md 里的占位符拦截）。以下路径按 arch.md §3 的约定目录写，落地后核对。

## Goals / Non-Goals

**Goals:**
- 注册、登录、续期、退出、受保护页引导全部在站点服务端完成，浏览器拿不到令牌。
- 公开页面（文章页等）的 HTML 与登录态无关，保持可被 CDN 缓存。
- 站点只经生成的接口客户端与 `AUTH_API_BASE_URL` 访问后端，换后端只改配置。

**Non-Goals:**
- 不做后端认证接口与数据库表（归 `add-account-auth-api`），不改 mysecretary。找回密码也不做，见 `add-account-auth-api` 的 Non-Goals，后续另开 `add-account-password-reset`。
- 不做「记住我」、资料编辑、数据导出与注销、角色（作者）体系、协议升版后的复确认、亮色主题。

## Decisions

owner 已于 2026-12-14 确认 D4、D8、D12，并按现方案接受 D2、D9、D10 的站点部分，三处偏离也已批准（D14，以及后端 change 的两处：Bearer 令牌、账号表先于导出与注销）；这些决策的来源已改为「人确认」。其余「Agent 自定」的决定也已逐条列出，见对话汇报。

plan 阶段的 10 条决定（Cookie 名与环境变量、拦截层跨站校验且缺 Origin 一律 403、协议版本取不到时跳过记录、`sanitize-html`、注册表单顺序与倒计时期间的 `disabled`、受控输入、测试辅助位置、`/account` 续期失败返回 503）以及「HTTP 503 的实现机制在 plan 的 Task 6 第一步对照官方文档确定，做不到就回改规格」的处理方式，已由 owner 读完 plan.md 后逐条接受，来源均为「人确认（owner，2026-12-15）」，见 plan.md 的「Plan 阶段的决定」。

编号说明：原 D1 与 D16–D20 属于 `add-account-auth-api`（对照：原 D1→D1、原 D16→D5、D17→D6、D18→D7、D19→D8、D20→D9），本 change 不含；其余编号保持不变，便于两个 change 互相引用。

**D2 浏览器端的会话由站点服务端放进 HttpOnly Cookie，浏览器从不直接调用后端的认证接口** —— 备选：浏览器直连后端，令牌放 localStorage；后端同时下发 Cookie、浏览器直连（后端一侧的取舍见 `add-account-auth-api` 的 D2）—— 理由：arch.md §7 要求 HttpOnly + Secure + SameSite=Lax；§3 要求受保护页面的权限检查在服务端，localStorage 里的令牌服务端读不到；脚本可读的 30 天刷新令牌是 XSS 的高价值目标。后端接口沿用响应体里的令牌与 `Authorization: Bearer`，所以站点服务端（Server Action、拦截层）调用后端拿到令牌，写进站点域名下的 Cookie，之后每次调用后端时从 Cookie 取出放进 Bearer 头。两个 Cookie：访问令牌与刷新令牌，`Path=/`、`HttpOnly`、`SameSite=Lax`、生产环境 `Secure`；`Max-Age` 取各自 JWT 的 `exp`（载荷是后端契约的一部分，站点解码时不验签，仅用来算有效期，不作信任依据，真正的校验是 D3 的 `GET /users/me`）。代价：站点服务端要转发访客的来源地址，见 D10 —— 来源：人确认（owner 要求提出方案，2026-12-14 按现方案接受）—— 依据：arch.md §3、§7；对 arch.md §7「会话用 Cookie」的偏离只在后端一侧（Bearer），由 `add-account-auth-api` 的 D2 承担，已批准（owner，2026-12-14）。

**D3 续期在请求拦截层完成，且只作用于需要登录的路径** —— 备选：每个页面请求都续期；在页面里续期 —— 理由：服务端组件不能写 Cookie，必须在拦截层（Next.js 16 的 proxy，旧称 middleware，以 apply 时官方文档为准）或 Server Action 里写；每个页面都续期会让公开页面变成动态页，违背 D4。受保护页面渲染时再用访问令牌调 `GET /users/me`：401 视为未登录，不信任 Cookie 里的内容。同进程内对同一刷新令牌的并发续期共用一次结果（沿用 mysecretary 客户端的做法）。「已登录」的判定统一为「Cookie 存在且 `GET /users/me` 成功」，登录页用同一判定决定是否跳走，避免 Cookie 残留造成跳转死循环 —— 来源：Agent 自定 —— 依据：arch.md §1（文章页 SSR / ISR）、§3（带登录态的响应不得被共享缓存）。

**D4 页眉只放一个静态的「账号」链接指向 /account** —— 备选：客户端挂载后探测登录态，显示「登录 / 注册」或昵称（会闪烁，还要额外的探测接口）；服务端渲染昵称（所有页面变成动态、不可缓存）—— 理由：HTML 与登录态无关，零闪烁、可缓存、无脚本；访客点击后经 D5 到登录页。代价：访客不能在页眉直接看到「注册」入口，只能从登录页进入 —— 来源：人确认（owner 2026-12-14 接受；日后若要页眉直接显示「登录 / 注册」，改为客户端探测，工作量约 +1 个任务）—— 依据：design.md §1「快」、arch.md §1、§3。

**D5 未登录访问受保护页面时重定向到 `/login?next=<原路径>`，由登录页显示「需要登录后才能访问该页面」** —— 备选：原地渲染「需要登录」页（不跳转）—— 理由：满足 design.md §6「只显示『需要登录』与登录入口，登录后回到原页，不渲染受保护内容」，且复用登录表单。`next` 只接受以单个 `/` 开头、第二个字符不是 `/` 或 `\`、不含控制字符、长度 ≤ 512 的站内路径，其余一律当作缺失 —— 来源：Agent 自定 —— 依据：design.md §6、prod.md AC-2。

**D6 写操作用 Server Action，不用 `/api` 下的 Route Handler** —— 备选：`app/api/...` Route Handler —— 理由：`/api/v1/` 是后端命名空间（arch.md §3），站点自己的 `/api/*` 可能被 ALB 规则转给后端；Server Action 自带同源校验，再在动作里显式校验 `Origin` 兜底（R「跨站写请求被拒绝」），错误以结构化结果返回，不涉及 RFC 9457 —— 来源：Agent 自定 —— 依据：arch.md §3、§7（CSRF）。

**D7 站点用生成的接口客户端调用后端，只在服务端使用，所有请求带 15 秒超时** —— 备选：手写客户端加契约样例；在浏览器端直接调用后端 —— 理由：arch.md §3 要求所有后端调用经 `lib/` 里生成的接口客户端，§4 要求外部调用设超时。客户端由 `add-account-auth-api` 的 `make api-client` 生成（OpenAPI 的声明与生成物见它的 D8h），生成后工作区有改动则 `make check` 失败（arch.md §2）；站点里只在服务端使用（Server Action 与拦截层），浏览器端不调用；错误归一见 D8 —— 来源：Agent 自定 —— 依据：arch.md §2、§3、§4。

**D8 错误归一** —— 备选：把后端响应原样给界面 —— 理由：后端的业务提示是用户可读的中文，直接展示；但校验失败的 `message` 是英文数组、限流可能是英文 `ThrottlerException`、5xx 是英文。规则：4xx 且 `message` 为字符串则展示它（429 同时带 `retryAfterSeconds`）；`message` 为数组则展示「请检查输入内容是否完整、格式是否正确」；含 `ThrottlerException` 展示「操作太频繁，请稍后再试」；网络错误、超时、其余 5xx 展示「服务暂时不可用，请稍后重试」；唯一例外是发验证码的 503（后端给出中文「邮件发送失败，请稍后重试」），原样展示 —— 来源：人确认（owner 2026-12-14 接受，含原样展示后端文案）—— 依据：design.md §9（错误先说发生了什么，再说怎么办）、prod.md AC-3。

**D9 注册成功后记录同意的协议版本，记录失败不回滚；协议页取到文档后在站点消毒再渲染** —— 备选：把记录失败当注册失败；在注册请求里直接带协议版本（会改后端契约，见 `add-account-auth-api` 的 D3）；站点自己托管协议文本 —— 理由：提交注册时先取 `GET /legal/version` 的 `termsVersion`，注册成功后用新令牌 `POST /legal/agree`，失败只记一条不含敏感信息的日志；账号已建立，回滚不可能；协议升版后的复确认流程不做，列入 Non-Goals。协议页 `/legal/terms`、`/legal/privacy` 取 `GET /legal/terms|privacy` 的 `html`，渲染前经白名单消毒（prod.md BR-5、arch.md §4：不信任任何来源的 HTML，包括后端仓库里的受控文件），取不到文档时返回 503。协议文本的来源（先原样沿用 mysecretary 的版本 2026-12-03，开放注册前换成博客专用文本）与需要替换的位置在 `add-account-auth-api` 的 D3 与 Risks，不在本 change。新增依赖：站点侧 HTML 白名单消毒库，选型在 plan 里按 arch.md §7 写明用途、许可证、体积（已选 `sanitize-html`，人确认（owner，2026-12-15））—— 来源：人确认（owner 2026-12-14，按现方案接受）—— 依据：prod.md BR-5、arch.md §4、§7。

**D10 站点服务端把访客自己的来源地址传给后端，站点不自建限流** —— 备选：站点另做一层限流（上一版方案，当时后端是 mysecretary，看到的永远是站点的 IP）；不转发来源地址 —— 理由：后端按来源地址限流（每 60 秒合计最多 10 次，限额与存储见 `add-account-auth-api` 的 D4），站点服务端调用后端时后端看到的是站点的地址，全站访客会共用这 10 次，任何人刷几下就能让所有人登录不了，所以站点必须转发访客地址。站点取访客地址的方式：可信代理追加的 `X-Forwarded-For` 倒数第 N 项，N 来自配置（默认 1，对应 ALB），忽略访客自带的转发头；调用后端时只放这一个地址（后端按它自己配置的可信跳数取，见 `add-account-auth-api` 的 D4）—— 来源：人确认（owner 2026-12-14，按现方案接受）—— 依据：arch.md §7（注册、登录、发邮件的接口必须限流）。

**D11 页眉与账号页的最小实现** —— 备选：等 `site-shell` change 做完整导航 —— 理由：「账号」入口做成独立的组件，挂到根布局的页眉；如果落地时还没有页眉，本 change 只加一个最小页眉（站名 + 账号入口），完整导航仍归 `site-shell`。`/account` 只显示昵称与「退出登录」，作为第一个受保护页面，也是 AC-2 的验证对象 —— 来源：Agent 自定 —— 依据：design.md §5（顶部导航含账号入口）、prod.md §3（`site-shell` 归属）。

**D12 不做「记住我」：登录态固定为刷新令牌的有效期（默认 30 天，每次续期重新计算）** —— 备选：加「记住我」复选框，不勾选时用会话 Cookie —— 理由：mysecretary 没有这个概念，后端令牌有效期是配置项，不支持按次选择；个人站点少一个选项少一份歧义 —— 来源：人确认（owner 2026-12-14 接受，登录态 30 天滚动）—— 依据：无条款，属于产品范围决定。

**D13 表单交互遵循设计基线** —— 控件有显式 `label`（不用占位文字代替）；字段错误挂在字段下方，用 `aria-invalid` 与 `aria-describedby` 关联，并把焦点移到第一个出错字段；服务端错误显示在表单上方的提示条，带图标与文字，`role="alert"`；按钮不置灰，条件不满足时点击后说明原因（沿用 mysecretary 的做法，也便于读屏）；「获取验证码」是次要按钮，每屏只有「注册并登录」或「登录」一个主要按钮；倒计时不逐秒播报，只在开始与结束时通知读屏；`autocomplete` 取 `email`、`current-password`、`new-password`、`one-time-code`，密码可粘贴、可显示（WCAG 2.2 3.3.8）；倒计时文案写「60 秒后重发」，数字与中文之间留空格（design.md §9）。昵称取后端返回的 `user.nickname`，不显示邮箱（后端响应里没有）—— 来源：Agent 自定 —— 依据：design.md §5、§6、§7、§9。

**D14 只做暗色，不补亮色令牌** —— 备选：本 change 补齐亮色令牌并逐项验证对比度 —— 理由：design.md 遗留事项写明亮色令牌由「第一个界面 change」补齐；本 change 若是第一个，补色值需要设计判断，且超出「注册登录」的范围。不提供主题切换入口，符合 design.md §2.5 的约束 —— 来源：人确认（owner 2026-12-14 批准推迟）—— 依据：偏离基线：design.md 遗留事项「亮色令牌」，已批准（owner，2026-12-14），亮色令牌以后单开 `add-light-theme`。

**D15 站点的测试用「认证服务替身」，不依赖真实的后端进程** —— 实现本 change 用到的接口，状态在内存，可注入失败、延迟、过期令牌，供 Vitest 与 Playwright 共用；地址由 `AUTH_API_BASE_URL` 指向它 —— 来源：Agent 自定 —— 依据：arch.md §2（测试不得访问真实的外部服务）、prod.md BR-10。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| prod.md BR-5 展示前消毒 | 协议页 HTML 在站点渲染前经白名单消毒（D9） | 否 |
| prod.md BR-6 / AC-2 需要登录 | 未登录与会话失效：重定向到登录页，不渲染受保护内容（D5） | 「已登录但无权」不适用：本 change 没有区分角色的页面，留给 `tool-hub` |
| prod.md BR-7 用户数据归属 | 账号页只显示当前令牌对应用户自己的昵称，没有读取他人数据的路径 | 否 |
| prod.md BR-8 / AC-5 导出与删除、BR-11 / AC-4 用量上限 | 本 change 不保存个人数据（账号数据在后端），不新增有成本的功能；界面没有导出与注销入口 | 不适用；个人数据表先于导出与注销的偏离由 `add-account-auth-api` 承担，已批准（owner，2026-12-14），入口留给后续 `add-account-data-controls` |
| prod.md BR-9 个人信息最小化 | 站点不保存邮箱与密码，只在表单提交时经服务端转给后端；密码、令牌、验证码不进日志与 URL（规格「凭据不外泄」） | 否 |
| prod.md BR-12 / AC-3 失败行为 | 就地提示、保留输入、可重试（D8，规格「认证服务异常时的表现」）；公开页面不调用后端，认证服务不可用不影响它们 | 否 |
| prod.md AC-1 展示内容 | 不展示文章等内容 | 不适用 |
| prod.md AC-6 页面类需求 | 错误状态由规格覆盖，协议页无法加载返回 503；这些页面没有列表，空状态不适用 | 否 |
| arch.md §1 技术栈 | Next.js 16 App Router、React 19、TypeScript strict | 否 |
| arch.md §2 命令与落地状态 | 绿灯用 `make check`；落地状态为「未落地」，本 change 须等 `chore-bootstrap-site` 与 `add-account-auth-api` | 否（前置依赖，见 Risks） |
| arch.md §2 / §3 生成的接口客户端 | 用 `add-account-auth-api` 的 `make api-client` 生成的客户端，只在服务端使用（D7） | 否 |
| arch.md §2 测试不得访问真实外部服务 | 站点的故障注入用认证服务替身（D15）；冒烟用例连 compose 里的后端与邮件捕获工具，不访问真实的 AWS | 否 |
| arch.md §3 目录与依赖方向 | `features/account/`（经 `index.ts` 对外）、`components/`（通用表单件）、`lib/session/` 与生成的客户端；`components` 不导入 `features`；后端目录无改动 | 否 |
| arch.md §3 接口约定 | 站点不新增 `/api/v1/` 接口；Server Action 无 HTTP 契约，不适用 RFC 9457（D6） | 否 |
| arch.md §4 TypeScript | strict、无 `any`、无组件内 `fetch`、无未消毒的 `dangerouslySetInnerHTML`；外部调用 15 秒超时；日志结构化 JSON 并脱敏 | 否 |
| arch.md §5 测试分层 | 见 Test Strategy；规格里的每个 Scenario 至少一个自动化测试，测试名含需求或场景名 | 否 |
| arch.md §6 NFR | 静态页眉链接不给文章页增加脚本，首屏 JS 预算不受影响；认证页只在需要的组件里用客户端脚本 | 否 |
| arch.md §7 账号与会话（站点一侧） | 浏览器与站点之间用 HttpOnly + Secure + SameSite=Lax 的 Cookie，写操作校验 Origin（D2、D6）；来源限流在后端，站点转发访客来源地址（D10）；角色与 TOTP 不在范围 | 否；后端接口用 Bearer 令牌的偏离由 `add-account-auth-api` 的 D2 承担，已批准（owner，2026-12-14）；作者角色后端暂无，后续 `post-authoring` 需另行解决 |
| arch.md §7 依赖 | 新增一个 HTML 消毒库（D9），选型时说明用途、许可证、体积 | 否 |
| arch.md §8 可观测性 | 站点的认证事件输出结构化 JSON 日志，不含凭据与邮箱 | 否 |
| arch.md §9 工具链排除目录 | 由 `chore-bootstrap-site` 配置，本 change 不新增 | 否 |
| design.md §2 令牌 | 只引用令牌，不写死色值、字号、间距；不新增颜色 | 否 |
| design.md §2.5 主题 | 只做暗色，无主题切换入口（D14） | **偏离基线：design.md 遗留事项「亮色令牌」**，已批准（owner，2026-12-14），亮色令牌以后单开 `add-light-theme` |
| design.md §3 / §4 字体与间距 | 中文标题与标签不用等宽；大写加字距只用于英文按钮标签；表单单列、窄栏，取工具页的紧凑间距 | 否 |
| design.md §5 组件 | 带边框的输入框、每屏一个主要按钮、链接带下划线、提示条就地显示不用弹窗 | 否 |
| design.md §6 状态 | 未登录访问受保护页、外部服务失败（保留输入、可重试）、5xx 状态码与页面一致 | 否 |
| design.md §7 可访问性 | WCAG 2.2 AA；显式 label、错误关联与通知、键盘可达、焦点环、目标尺寸、可粘贴的密码框（D13） | 否 |
| design.md §8 响应式 | 移动优先，320 px 无横向滚动 | 否 |
| design.md §9 文案 | 简体中文，无感叹号，中文与数字之间留空格，术语与 prod.md §5 一致 | 否 |

## Risks / Trade-offs

- [可信代理跳数配置错误：设小了会让所有访客共用一个限额，设大了会让限额可被伪造的转发头绕过] → 站点有「伪造转发头」场景（规格「认证请求来源限流」）；跳数默认 1，由基础设施 change 核对站点、ALB、后端之间的实际拓扑后设定；后端一侧见 `add-account-auth-api` 的 Risks。
- [认证服务替身与真实后端不一致] → 站点的类型来自后端生成的客户端（D7），端到端冒烟用例直接连 compose 里的真实后端（见 Test Strategy）。
- [CloudFront 转发 Cookie 会让公开页面失去缓存] → D4 保证 HTML 不依赖登录态；基础设施 change 需配置公开路径不转发 Cookie、不把它加入缓存键。
- [Next.js 16 的拦截层命名、Server Action 的同源校验细节、页面返回 HTTP 503 的机制与本文假设不一致] → apply 第一步对照官方文档核对（503 机制在 plan 的 Task 6 第一步确定，该处理方式已人确认（owner，2026-12-15）），不一致就用 `/openspec-update-change` 回改 design.md。
- [本 change 被基线落地状态与后端阻塞] → 按 docs/sdd/workflow.md §7，先做 `chore-bootstrap-site`，再做 `add-account-auth-api`（生成的客户端与真实后端冒烟用例依赖它）；apply 前 plan.md 里的占位符与 TBD 都要清掉。
- [与 `add-account-auth-api` 共用 `account` 能力：归档顺序错或 Requirement 重名会让归档失败或静默丢内容] → 后者先归档并创建主规格；本 change 的 delta 不写 Purpose，Requirement 名称与它互不相同；归档前合入最新的 main。

## Migration Plan

无破坏性变化：新增 /register、/login、/account、/legal/terms、/legal/privacy，不改既有 URL，站点没有数据库变更。新增配置项：`AUTH_API_BASE_URL`（非敏感，放 SSM Parameter Store，值含 `/api/v1`；本地与测试指向后端或认证服务替身）、站点的可信代理跳数（默认 1）。回滚：回退站点镜像到上一版本；账号数据在后端，不受影响。

## Test Strategy

按 arch.md §5 的分层。每个 Scenario 至少一个自动化测试，测试名包含需求名或场景名。下表的「前端单元与组件」指 Vitest + Testing Library（含站点服务端逻辑，用认证服务替身与模拟的请求上下文）；「端到端」指 Playwright 对 docker compose 起的完整站点运行，可访问性用 axe：故障与边界用例让认证地址指向替身（D15），另有一组冒烟用例直接连 compose 里的真实后端（`add-account-auth-api`）、数据库与邮件捕获工具（从捕获的邮件读验证码），证明两端契约在真实环境下一致。

| 需求 | 前端单元与组件 | 端到端 |
|---|---|---|
| 邮箱验证码注册并自动登录 | 注册动作：成功写入 Cookie、失败不写；表单保留输入 | 注册全流程（含真实后端冒烟）；验证码错误场景 |
| 发送注册验证码 | 倒计时（模拟计时器）、409 / 429 / 503 的提示与按钮状态 | 发送成功后的冷却显示 |
| 注册输入校验 | 校验函数与表单：6 个场景及校验顺序、无请求 | 一个代表场景 |
| 注册须同意协议 | 未勾选不发请求；注册后记录版本、记录失败不回滚 | 未勾选提示；注册后替身收到版本记录 |
| 协议页面 | 消毒（含 script、onerror）；503 | 从注册页新标签页打开；503 页面 |
| 邮箱密码登录 | 登录动作；显示 / 隐藏密码；空输入 | 登录成功（含真实后端冒烟）；邮箱大小写与空格 |
| 登录后的去向 | `next` 校验函数（站外、双斜杠、缺失）；已登录跳走 | 回到来源页；已登录访问 /login、/register |
| 登录失败的提示 | 三种失败文案；输入保留 | 密码错误与未注册邮箱文案逐字一致 |
| 认证服务异常时的表现 | 15 秒超时（模拟计时器）；不可达与 500 的提示 | 20 秒延迟的计时（15–17 秒）；认证服务整体不可用时公开页面 200 |
| 登录态保持与续期 | 续期、换发、拒绝、网络失败；并发共用一次续期 | 过期令牌后访问 /account；刷新令牌被拒 |
| 凭据不外泄 | 日志脱敏（捕获日志）；Cookie 属性 | 页面脚本读取 Cookie 与存储；全程地址检查 |
| 跨站写请求被拒绝 | 动作的 Origin 校验 | 带 evil Origin 的登录与退出请求得到 403 |
| 认证请求来源限流 | 访客来源地址的提取函数（可信跳数、伪造转发头）；429 的提示与输入保留 | 替身收到的来源地址；替身返回 429 时的提示 |
| 退出登录 | 退出动作不依赖认证服务 | 退出后访问 /account；认证服务不可用时退出 |
| 受保护页面需要登录 | 会话判定（Cookie 存在且 `GET /users/me` 成功） | 未登录与会话被撤销的重定向；`Cache-Control: no-store` |
| 账号入口与账号页 | 页眉组件渲染 | 访客与已登录点击入口；首页对访客与已登录响应一致且无 `Set-Cookie` |
| 通用（可访问性） | 控件 label、`aria-describedby`、`autocomplete` 属性 | 三个页面 axe 无 serious / critical；320 px 无横向滚动；键盘走完注册与登录 |

另有 `make check` 的类型检查、lint、构建与接口契约一致性检查；设计走查清单（design.md §10）在 verify 阶段逐项勾选。

## Open Questions

owner 已回答 G1 前的全部问题（2026-12-14）：认证后端自建并拆成 `add-account-auth-api`、找回密码不做、协议文本先沿用、用户资料字段（均落在后端 change）；D4、D8、D12 与 D2、D9、D10 的站点部分已确认；三处偏离已批准。本 change 没有待 owner 回答的问题。

可以延后、不改变规格与任务拆分的问题：
- 消毒库的具体选型：plan 阶段按 arch.md §7 写明用途、许可证与体积。
- 站点到后端的网络路径（经 ALB 或内部地址）与可信代理跳数的取值：由基础设施 change 核对后设定（Risks 第一条）。
- 协议升版后的复确认流程：沿用 Non-Goals，另开 change。
- 找回密码：见 `add-account-auth-api` 的 Non-Goals，后续另开 `add-account-password-reset`。
- 作者角色：后端用户表没有角色列，`post-authoring` 与 `tool-hub` 的 change 需要另行解决。
