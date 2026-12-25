# Design

## Context

动机见 proposal.md。以下是 2026-12-24 只读核对代码所得，没有调用任何线上服务，也没有对 AWS 做调用。

**「我的秘书」账号服务**（`backend/src/auth/auth.controller.ts`、`auth.service.ts`、`verification-code.service.ts`、`password-rules.ts`、`auth.throttle.ts`，App 端 `forgot_password_page.dart`、`auth_widgets.dart`、`l10n/app_zh.arb`）：

- `POST /auth/email/send-code`，请求体 `{email, purpose}`，`purpose` 可取 `register` 或 `reset_password`。用途为 `reset_password` 时：邮箱未注册或已注销，同样走冷却与次数检查并返回 200 `{resendAfterSeconds: 60}`，只是**不发邮件**；已注册邮箱才发邮件。邮件发送失败返回 503「邮件发送失败，请稍后重试」（不占冷却）。冷却 60 秒，同一邮箱同一用途每小时 5 次，验证码 10 分钟有效，每个验证码最多比对 5 次。
- `POST /auth/password/reset`，请求体 `{email, code, newPassword}`，成功返回 200 `{success: true}`，**不签发令牌，不自动登录**。顺序是：先校验密码规则（8 至 64 位、含字母与数字，400 并给出密码提示），再校验验证码。验证码不存在、过期、已用过、次数用尽、不匹配，以及邮箱未注册或账号已停用，一律返回 400「验证码错误或已过期」，不区分原因。成功后清零登录失败计数与锁定，签发早于改密的令牌失效（续期返回 401）。
- 限流：整个 auth 控制器共用 `ThrottlerGuard`，每个 IP 每分钟 10 次，登录、注册、发码、重置共用；带有效服务密钥的请求按 `X-Trusted-Client-IP` 计数，另有总上限每分钟 60 次。所以重置也要带服务密钥与访客来源地址。
- App 的流程：登录页「忘记密码？」→ 标题「重置密码」，邮箱、验证码、新密码，成功提示「密码已重置，请用新密码登录」后回登录页；没有协议勾选。

**博客现状**：

- `apps/web/src/lib/auth-api/client.ts` 的 `sendCode` 把 `purpose` 写死为 `register`；带服务密钥与来源地址的操作集合 `IP_KEYED_OPS` 只有 `sendCode`、`register`、`login`；没有重置操作。
- 认证服务的 4xx 字符串原文由 `errors.ts` 归一化为 `business` 显示；429 归一化为「操作太频繁，请稍后再试」；5xx 与网络类归一化为「服务暂时不可用，请稍后重试」；只有 `sendCode` 的 503 会原样显示专门提示。这些规则对重置请求直接适用。
- 测试替身 `src/testing/auth-stub/` 只实现注册用途的发码，对已注册邮箱发码一律 409，没有 `/api/auth/password/reset`。
- 密码规则内联在 `features/account/validation.ts` 的 `validateRegister` 里。验证码用 `/^\d{6}$/` 直接测原始输入，不去空白，`registerAction` 也原样提交；从邮件复制的验证码前后带空格时会被拒绝。登录页以 `notice` 属性显示「需要登录后才能访问该页面」。
- 跨站写请求在 `proxy.ts` 的 `originGate` 对所有非安全方法拦截，每个 Server Action 另有 `rejectIfCrossSite`；新的 Server Action 自动落在这两道防护之内。
- 注册页的提示放在表单上方（`formError`）与成功提示放在表单上方（`codeSentMessage`）；`fix-agreement-hint` 已证明在手机上这样的位置可能看不到，改为就近显示并滚动入视野（该 change 的 D2、D3、D6）。

## Goals / Non-Goals

**Goals:**
- 访客能在登录页进入重置页，用邮箱验证码设置新密码，再用新密码登录。
- 所有提示都显示在触发它的按钮旁，手机屏幕上看得到。
- 页面表现不泄露邮箱是否已注册，与「我的秘书」的实际行为一致。
- 注册页与重置页的验证码都先去掉首尾空白再校验与提交（D15）。
- 沿用现有的客户端、替身、限流头、跨站防护与日志约定；不新增依赖、令牌、共享组件。

**Non-Goals:**
- 不改「我的秘书」，不改其接口、文案与限额。
- 不做修改密码（已登录状态下）、重置后自动登录、重置后踢出本站其他会话的额外逻辑（由「我的秘书」令牌失效实现）。
- 不改注册页、登录页的错误提示位置（它们沿用表单上方）；注册页只改验证码去空白这一处。
- 不新增 WebKit 或移动端 Playwright 项目。

## Decisions

G1（2026-12-24）：owner 在 Orca item「博客：忘记密码」上看过规划汇报后答复：「其余决定都接受，提交 G1 并开始实现吗? → 全部接受，开始实现」；并答复了 Review Focus 2：「从邮件复制的验证码前后带空格时，要不要自动去掉（注册页和重置页一起改）? → 自动去掉」，据此新增 D15 与需求「验证码前后的空白被去掉」，同时把 prod.md §3 的 `account` 一行补上「重置密码」（基线小改动，提交 `e36e294`）。因此 D1 至 D15 的来源都是「人确认（owner 2026-12-24）」；D1 至 D14 在规划时由 Agent 自定、被 owner 接受的，在各条里注明。没有偏离基线。

- **D1 路径 `/forgot-password`；登录页的入口「忘记密码？」放在「登录」按钮下方、「还没有账号？去注册」之上；页面带 `noindex`，合法的 `next` 参数在入口、「返回登录」、成功后的登录页地址中一路保留** —— 备选：入口放在密码框下方右对齐（更醒目，但会在 Tab 顺序里插进「显示密码」与「登录」之间，改变现有键盘流程）；路径用 `/reset-password` —— 理由：不改动登录页现有的键盘流程与既有 e2e；`/forgot-password` 与 App 的「忘记密码」及任务简报同名；`next` 的处理沿用注册页的 `sanitizeNextPath` —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，owner 接受） —— 依据：docs/baseline/design.md §5 链接、§7 键盘。
- **D2 重置成功后回登录页，不自动登录** —— 备选：成功后由服务端用新密码再调一次登录（少一步，但多一次带新密码的请求，还多消耗一次每 IP 每分钟 10 次的共享限额，登录失败时页面状态混乱） —— 理由：重置接口不返回令牌（见 Context），站点只做界面与会话，不替访客代登录 —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，依任务简报「按重置接口是否返回令牌来定」由接口事实推出，owner 接受） —— 依据：arch.md §7 账号、prod.md §4 BR-9。
- **D3 登录页靠地址里的 `reset=1` 得知刚重置过：成功后跳转 `/login?reset=1`，有来源页时为 `/login?reset=1&next=<编码后的路径>`；只认字面值 `1`；该提示（成功色、`role="status"`，沿用现有 `.successNotice` 样式）与「需要登录后才能访问该页面」不同时出现，重置提示优先；不预填邮箱** —— 备选：一次性 Cookie（刷新后提示消失，但要在会话 Cookie 之外多一个 Cookie 面）；把邮箱放进地址预填登录框（地址里出现个人信息） —— 理由：无状态、好测、不新增 Cookie；刷新后提示仍在，可接受，提示本身不含任何敏感信息 —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，owner 接受） —— 依据：arch.md §7、prod.md §4 BR-9、docs/baseline/design.md §2.4 成功色对比度。
- **D4 提示就近显示：「获取验证码」触发的成功与失败提示都放在按钮所在行（`codeRow`）之后、占满表单宽度；「重置密码」触发的失败提示放在新密码输入框之后、「重置密码」按钮之前；字段级的输入校验错误仍在各自输入框下方；页面上同一时间只有一条提示；失败提示复用 `FormAlert`（`role="alert"`），成功提示是普通段落、另有一个常驻且视觉隐藏的 `role="status"` 容器播报（沿用注册页做法）；不改 `FormAlert`，不新增令牌与共享组件** —— 备选：沿用登录页、注册页的做法放在表单上方（手机上可能在屏幕之外，`fix-agreement-hint` 已为此改过一次）；两处同时显示（同一句话出现两次） —— 理由：任务要求「错误提示显示在手机屏幕上看得到的位置」；表单子项之间是 `--space-5`（20px）间距，紧邻按钮的提示与按钮相距 20px，规格里的 40px 判据有余量 —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，owner 接受） —— 依据：docs/baseline/design.md §5 输入框与提示条、§6 错误（就地提示）、§7 表单与动态变化。
- **D5 滚动与焦点：提示渲染进 DOM 之后（在 effect 里），对「提示与触发它的按钮」共同的包裹元素调用 `scrollIntoView({ block: 'nearest', behavior })`，系统偏好减少动效时 `behavior` 为 `'auto'`，否则 `'smooth'`；焦点留在被点击的按钮上，不移动；为此冷却期的「获取验证码」与提交期间的「重置密码」用 `aria-disabled="true"` 而不是 `disabled`，点击与 Enter 在处理函数里拦截，不依赖浏览器的禁用** —— 备选：被点击的按钮用 `disabled`，请求结束后把焦点放回（冷却期的按钮仍是 `disabled`，焦点放不回去，做不到）；把焦点移到提示（要给提示加 `tabindex`，改变 Tab 顺序；键盘用户还要退回去再点一次）；`block: 'center'`（会把按钮推出视口） —— 理由：`disabled` 的按钮会让焦点在 Chromium 里落回 `BODY`（第 1 次 verify 实测；jsdom 复现不了，所以由 e2e 断言 `document.activeElement`），键盘用户要从页面开头重新 Tab；焦点留在按钮上，键盘用户可立即重试，读屏靠 `role="alert"`/`role="status"` 收到通知；`nearest` 只滚到刚好可见，同时保证提示与按钮都在视口内（规格要求两者同屏）；先渲染再滚动，避免提示插入后落点偏移（`fix-agreement-hint` D6 的做法） —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，owner 接受）；第 1 次 verify 后 owner 要求焦点不丢（2026-12-24，Orca item「博客：忘记密码」：「都修（焦点不丢、非字符串按空值）」），用 `aria-disabled` 而不是「失败后把焦点还回」是 Agent 自定 —— 依据：docs/baseline/design.md §7 焦点、动态变化、动效（尊重 `prefers-reduced-motion`）、键盘。注册页的「获取验证码」仍是 `disabled`，冷却期间焦点同样落回 `BODY`（Chromium 实测），本 change 不改，已记录待另起 change；登录页失败后焦点仍在「登录」按钮上，没有这个问题。
- **D6 手机视口用 375 × 320 CSS 像素，而不是 `fix-agreement-hint` 用的 375 × 480；测试在点击前自己把页面滚到使被点击的按钮（「获取验证码」或「重置密码」）下边缘距视口下沿 8 像素的位置，点击后等页面滚动停止（500 毫秒内 `scrollY` 不变）再断言提示与按钮同屏** —— 备选：沿用 375 × 480 —— 理由：按现有样式估算，重置页上方到「获取验证码」行下边缘约 350 至 380 CSS 像素，提示再占约 64 像素；480 高时提示本来就在首屏，不写滚动代码也能通过，测试证明不了任何事。320 高接近小屏 iPhone 弹出软键盘后的可视高度，必须滚动才能同屏，用例在没有滚动代码时会失败（先红）。前置不用「页面滚到最底部」：页面底部约 84 像素的内边距使提示与「重置密码」按钮在没有滚动代码时也在 320 高的视口内，用例先红不了（实测，见 verification.md）。这是读代码的估算，实现时以实测为准，若估算不成立，用 `/openspec-update-change` 改视口高度，不静默放宽 —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，owner 接受）；第 1 次 verify 后收紧两条手机视口 Scenario 的前置与等待（owner 2026-12-24：「改测试或改规格措辞，写明选择」），选择改规格措辞并让测试与之一致，而不是放宽测试，是 Agent 自定 —— 依据：arch.md §5 端到端与可追溯、docs/baseline/design.md §8 响应式。
- **D7 文案：标题「重置密码」、按钮「获取验证码」「重置密码」、输入框标签「邮箱」「验证码」「新密码」、链接「忘记密码？」「返回登录」、登录页提示「密码已重置，请用新密码登录」（以上取自 App 的 `forgotTitle`、`forgotSubmit`、`loginForgotPassword`、`forgotDone`，标签沿用站点注册页的「邮箱」「验证码」）；发码成功的提示用「如果该邮箱已注册，验证码已发送，请查收邮件（可能在垃圾邮件里）」，不用注册页的「验证码已发送，…」** —— 备选：照搬注册页的发码成功提示 —— 理由：用途为重置时，未注册邮箱收不到邮件但页面表现与已注册一致（D8）；照搬「验证码已发送」会对打错邮箱的人说谎，他会一直等一封不会来的邮件；加上「如果该邮箱已注册」既诚实又不泄露。规格里「页面上没有『该邮箱已注册』字样」指的是没有注册页对已注册邮箱给出的那句独立提示，成功提示本身含这五个字；这处措辞在 apply 阶段（2026-12-24，Task 5）澄清，行为不变 —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，owner 接受） —— 依据：docs/baseline/design.md §9 文案（先说发生了什么、同一概念同一叫法）。
- **D8 不泄露邮箱是否已注册：站点对已注册与未注册邮箱不做任何区分，也不新增会区分它们的文案、链接或请求；发码失败与重置失败的提示一律显示认证服务给出的原文，其中「验证码错误或已过期」对两类邮箱相同** —— 备选：站点自己再加一层模糊（例如把所有发码失败都换成同一句通用提示）——会吞掉有用的冷却与次数信息，且不改变服务端行为 —— 理由：按「我的秘书」的实际行为，发码对两类邮箱返回相同的 200 与相同冷却，重置失败的原因被合并为一句话，所以只要站点不额外区分，页面就不泄露。**残余差异来自「我的秘书」，站点消除不了也不放大**：(a) 邮件服务故障时，只有已注册邮箱会得到 503「邮件发送失败，请稍后重试」（未注册邮箱不发信，所以不会失败）；(b) 已注册邮箱的发码响应多一次发信耗时。两项都需要邮件服务出问题或精细计时才能利用，与 App 现状相同 —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，依任务简报「按实际行为写清楚」，owner 接受） —— 依据：docs/baseline/design.md §6（不泄露它是否存在的精神）、prod.md §4 BR-9。
- **D9 认证客户端：`AuthApi.sendCode` 的入参改为 `{email, purpose}`，`purpose` 取 `register` 或 `reset_password`，注册页改为传 `register`，行为不变；新增 `resetPassword({email, code, newPassword}, ctx)`，`POST /auth/password/reset`，响应用既有的 `{success: true}` 守卫校验；`resetPassword` 加入 `AuthOperation` 与 `IP_KEYED_OPS`，带服务密钥与访客来源地址；不改 `errors.ts` 的归一化规则（400 字符串显示原文、429、5xx 与网络类的现有映射对重置都适用）** —— 备选：为重置另写一个客户端；`sendCode` 另加一个重置专用方法 —— 理由：用途只是请求体里的一个字段，一个方法最少重复；`errors.ts` 已按状态码与操作分类，无需为重置新增分支 —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，owner 接受） —— 依据：arch.md §3 前端（认证客户端手写、不散落 `fetch`）、§7 账号（转发访客自己的来源地址）。
- **D10 Server Actions：新增 `sendResetCodeAction({email})` 与 `resetPasswordAction({email, code, newPassword, next})`，放在 `features/account/actions/`；都先调 `rejectIfCrossSite()`，再在服务端重新校验输入，不信任客户端；邮箱去首尾空白，新密码不去空白；成功后 `redirect('/login?reset=1…')`，`redirect` 放在 try/catch 之外；失败返回 `{ok: false, message, retryAfterSeconds?}`；这两个动作不写任何日志** —— 备选：给既有的 `sendCodeAction` 加用途参数（它带 `agreed` 协议语义，混在一起会让「重置不需要协议」变成条件分支）；重置动作里记录一条「重置成功」日志（没有价值，还增加泄露面） —— 理由：与登录、注册动作同一模式，风险最小；没有日志就没有凭据可泄露 —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，owner 接受） —— 依据：arch.md §4（日志脱敏，BR-9）、§7（写请求校验来源）。
- **D11 输入规则复用：把 `validateRegister` 里内联的密码检查抽成 `validatePassword(password)`，注册与重置共用（长度先于字母数字、文案与阈值不变）；新增 `validateReset({email, code, newPassword})`，顺序为邮箱、验证码、新密码，没有协议这一项** —— 备选：重置页复制一份密码规则 —— 理由：密码规则只能有一份，且必须与「我的秘书」的 8 至 64 位、含字母与数字一致；抽取不改变注册行为，由既有的注册校验测试守住 —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，owner 接受） —— 依据：docs/baseline/design.md §9（同一概念同一句话）、prod.md §4 BR-9。
- **D12 重置页不要协议勾选框；已登录用户访问被带走（有合法 `next` 去 `next`，否则去首页），与登录页、注册页一致；「新密码」输入框复用 `PasswordField`（带「显示密码」开关，`autoComplete="new-password"`），不新增可见性之外的任何限制（允许粘贴）** —— 备选：重置页也要求勾选协议（App 没有）；已登录用户可进入重置页（站点没有「修改密码」入口，进了也没有用） —— 理由：协议在注册时已同意；与现有访问规则一致，不另立例外 —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，owner 接受） —— 依据：prod.md §2 角色、docs/baseline/design.md §7 表单。
- **D13 测试替身：`sendCode` 按用途区分——用途为重置时，不返回 409，未注册邮箱同样返回 `{resendAfterSeconds: 60}` 且不记验证码，已注册邮箱才记验证码（`fixedCode` 同样只对已注册邮箱生效）；验证码按「用途 + 邮箱」分别保存，`issueCode` 增加可选的用途参数，默认 `register`；新增 `POST /api/auth/password/reset`：先校验密码规则，再校验验证码，未注册邮箱、验证码缺失或不匹配统一返回 400「验证码错误或已过期」，成功后更新密码、删除该邮箱的令牌与验证码，返回 200 `{success: true}`** —— 备选：为重置另起一个替身 —— 理由：替身要和「我的秘书」的实际行为一致，e2e 才能证明站点在真实行为下表现正确；它的依据是 2026-12-24 对上述后端源码的只读核对，写进替身的头部注释 —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，owner 接受） —— 依据：arch.md §2（测试不访问真实外部服务）、§5。
- **D14 e2e：新增 `e2e/forgot-password.spec.ts`（页面、发码、重置、不泄露、就近显示与 375 × 320 视口）；在 `rate-limit-headers`、`cross-site`、`credentials`、`resilience`、`a11y`、`responsive`、`keyboard` 各自的 spec 里补重置用例；测试名含 Requirement 与 Scenario 的名称** —— 备选：全部写进一个新文件 —— 理由：跨站、限流头、凭据这类横切需求的既有用例各有自己的文件，同一需求的用例放在一起便于追溯 —— 来源：人确认（owner 2026-12-24；规划时为 Agent 自定，owner 接受） —— 依据：arch.md §5 可追溯与端到端分层。

- **D15 验证码前后的空白被去掉：注册页与重置页一起改。`validation.ts` 新增 `normalizeCode(raw: unknown): string`（字符串则 `raw.trim()`，含全角空格；缺失或非字符串返回空串，`validatePassword` 同样把非字符串当空值，伪造的 Server Action 请求不再抛 TypeError），`validateRegister` 与 `validateReset` 都对去空白之后的值检查 `^\d{6}$`，`registerAction` 与 `resetPasswordAction` 提交去空白之后的值；只去前后，不去中间的空白；不改输入框里显示的内容** —— 备选：只改重置页（两页行为不一致）；在输入框 `onChange` 里就地去空白（会吞掉粘贴内容、光标跳动，访客看不到发生了什么）；去掉所有空白，包括中间的（替访客猜测；验证码邮件里是连续的 6 位数字，中间有空白几乎只会是输入错误） —— 理由：手机上从邮件复制验证码常带前后空白，被拒绝时提示「请输入邮箱收到的 6 位验证码」，访客看不出问题在哪；中间空白仍判不合格，保持「6 位数字」这条规则不变 —— 来源：人确认（owner 2026-12-24，Orca item「博客：忘记密码」：「从邮件复制的验证码前后带空格时，要不要自动去掉（注册页和重置页一起改）? → 自动去掉」）；只去前后、不改显示值、用 `trim()` 这些做法是 Agent 自定，随 G1 一并被接受；缺失或非字符串当空值是第 1 次 verify 后 owner 要求的（2026-12-24：「非字符串按空值」），做法与昵称校验一致 —— 依据：docs/baseline/design.md §9（同一概念同一句话）、prod.md §4 BR-9（不增加收集，只放宽输入）。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| prod.md §3 能力地图 | 不引入新能力，仍是 `account`；本 change 同时把 `account` 一行的说明补上「重置密码」，是基线小改动，单独提交（`e36e294`），维护人（owner）在 G1 接受 | 否（基线小改动已由维护人接受） |
| arch.md §1 技术栈与版本 | 不新增依赖，不升级任何包 | 否 |
| arch.md §2 绿灯 = `make check`；`make e2e` | 在最终树上跑，证据写入 verification.md；测试只用测试替身，不访问 AWS 与线上认证服务 | 否 |
| arch.md §3 前端结构与依赖规则 | 页面在 `app/forgot-password/`，逻辑在 `features/account/`；复用 `components/form/` 的组件，`components` 不导入 `features`；认证调用只经手写的 `lib/auth-api/`，不散落 `fetch`；受保护页之外无需服务端权限检查，已登录判断在服务端页面里做 | 否 |
| arch.md §3 接口约定、OpenAPI | 博客后端不变，`make api-contract` 应无差异 | 否 |
| arch.md §4 TypeScript | strict、无 `any`；ESLint `jsx-a11y`、`react-hooks` 通过；注释只写为什么（如为什么先渲染再滚动、为什么焦点留在按钮上） | 否 |
| arch.md §4 日志与脱敏（BR-9） | 新增的两个 Server Action 不写日志；新密码与验证码不进地址（成功后的地址只含 `reset=1` 与 `next`） | 否 |
| arch.md §5 测试分层与可追溯 | 见 Test Strategy；每个 Scenario 至少一个自动化测试，测试名含 Requirement 与 Scenario 名 | 否 |
| arch.md §7 账号 | 令牌、Cookie 不变（重置不产生任何会话 Cookie）；写请求校验来源（`originGate` 与 `rejectIfCrossSite`）；服务密钥只在服务端；重置请求同样转发访客自己的来源地址（D9） | 否 |
| arch.md §8 发布与回滚 | 合并后由 owner 按既有流程重发站点；回滚用 `deploy/rollback.sh <标签>` | 否 |
| arch.md §9 工具链排除目录 | 不新增目录与工具 | 否 |
| arch.md §10 影响清单追加项 | 见 proposal.md Impact：无迁移、无契约变化、无基础设施与成本变化、无任务与队列、无新增依赖 | 否 |
| docs/baseline/design.md §2 令牌、§2.4 对比度 | 只用既有令牌（`danger`、`danger-text`、`danger-soft`、`success-text`、`success-soft`、`space-*`、`radius-md`）；`no-hardcoded-values` 契约测试继续通过；e2e 的 axe 检查覆盖错误态与成功提示（浅色与深色） | 否 |
| docs/baseline/design.md §5 按钮、输入框、提示条、链接 | 每屏一个主要按钮（「重置密码」），「获取验证码」是次要按钮；输入框带显式 label，错误信息与控件关联；提示条用图标加文字、就地显示、不用弹窗；链接常驻下划线 | 否 |
| docs/baseline/design.md §6 外部服务失败、错误 | 失败就地提示，用户已输入的内容保留，可立即重试（AC-3） | 否 |
| docs/baseline/design.md §7 可访问性 | 键盘可完成全部操作、Tab 顺序与视觉顺序一致、焦点环不被覆盖、点击后焦点留在按钮上（D5，按钮冷却与提交期间用 `aria-disabled`）、错误出现时通知读屏、尊重 `prefers-reduced-motion`、状态不只靠颜色、目标尺寸沿用全局 ≥ 24 × 24 | 否 |
| docs/baseline/design.md §8 响应式 | 320px 无横向滚动条；375 × 320 视口内提示与按钮同屏（D6） | 否 |
| docs/baseline/design.md §9 文案 | 简体中文、无感叹号与表情符号；中文与数字之间加空格（「6 位」「64 位」）；发码提示按 D7 | 否 |
| prod.md §4 BR-9 个人信息最小化 | 站点不存邮箱、密码、验证码；新密码与验证码只经服务端转发给「我的秘书」，不入日志与地址 | 否 |
| prod.md §4 BR-10 外部集成规则 | 「我的秘书」是作者自有服务，接入方式沿用已批准的账号集成；凭据（服务密钥）只在服务端；失败不影响其他页面，用户能看到发生了什么、可重试 | 否 |
| prod.md §4 BR-11 用量上限 | 发邮件有成本，上限由「我的秘书」实施（冷却 60 秒、每邮箱每用途每小时 5 次、每 IP 每分钟 10 次、站点总上限每分钟 60 次）；站点转发访客来源地址，使限额按访客计；站点不另设额度 | 否 |
| prod.md §8 AC-1、AC-4、AC-5 | 不适用：重置页不展示内容、没有站点侧的成本、不保存个人数据 | 不适用 |
| prod.md §8 AC-2 | 不适用于访问控制：重置页是公开页，不渲染受保护内容；已登录用户访问被带走由 Scenario 覆盖 | 不适用 |
| prod.md §8 AC-3 | 发码与重置的服务异常、超限、验证码错误场景覆盖：看到什么、输入保留、可重试 | 否 |
| prod.md §8 AC-6 | 错误状态由 Scenario 覆盖；空状态不适用（表单页） | 部分不适用 |

## Risks / Trade-offs

- [页面不泄露邮箱是否已注册，依赖「我的秘书」现行为（D8）；若它日后对未注册邮箱返回错误，站点会把原文显示出来而泄露] → 站点不写死区分，替身与 e2e 钉住现行行为；owner 日后改「我的秘书」这两个接口时需同步看本站。
- [邮件服务故障时已注册与未注册邮箱可以区分，发信耗时也有差异（D8）] → 来自「我的秘书」，站点不能消除也不放大，与 App 现状相同；需要邮件服务出问题或精细计时才能利用。
- [375 × 320 的估算来自读代码（D6）；Chromium 无法复现 iOS Safari 弹出软键盘时的真实表现] → 先在实现时实测，估算不成立就走 `/openspec-update-change`；iOS Safari 真机复测由 owner 在 verify 阶段的 Human Acceptance 完成，只用 owner 自己的账号（会真的发邮件、改密码）。
- [替身与「我的秘书」的实际行为日后分叉（D13）] → 替身头部注明依据与核对日期；上线后真机验收用真实服务走一遍。
- [登录、注册、发码、重置共用每 IP 每分钟 10 次的额度] → 正常使用远低于上限；超限时提示「操作太频繁，请稍后再试」，输入保留。
- [重置会让其他设备上的登录失效、并清除登录失败锁定（「我的秘书」行为）] → 站点沿用既有的「刷新令牌被拒绝则回登录页」规格；页面不另行说明，与 App 一致。
- [`reset=1` 可被手工构造或在刷新后继续显示（D3）] → 提示不含任何敏感信息，没有安全影响。
- [`scrollIntoView` 的 `smooth` 在个别浏览器被忽略] → 退化为瞬时滚动，仍满足「同屏」；规格只对减少动效偏好要求无动画。
- [`aria-disabled` 的按钮仍可聚焦、可点击，Enter 与空格仍会触发（D5）] → 处理函数里先判断冷却与提交中并直接返回；组件与 e2e 用例钉住冷却期间与提交期间不会再发请求。
- [注册页「获取验证码」仍用 `disabled`，冷却期间焦点落回 `BODY`（D5）] → 本 change 不改注册页，已在 D5 与 verification.md 记录，另起 change 处理。
- [注册页验证码去空白改变了既有行为（D15）] → 只放宽前后空白，「6 位数字」规则与 `12345` 被拒绝的既有用例不变；中间的空白仍被拒绝。

## Migration Plan

无。新增一个对外 URL `/forgot-password`（`noindex`，不属于内容页，不进 sitemap，也不需要 301）；对外接口、令牌与 Cookie 格式、数据都不变，博客后端与数据库不变。合并后线上要等 owner 重发站点才生效，发布不在本 change 内执行。回滚：`deploy/rollback.sh <标签>` 回到上一个镜像，回到的就是现状（登录页没有入口，`/forgot-password` 返回 404）。

## Test Strategy

按 arch.md §5 的测试分层：「前端单元与组件」是同目录的 Vitest；「端到端」是 `apps/web/e2e/` 的 Playwright（`make e2e`，含 axe 可访问性检查）。所有用例用测试替身，不访问 AWS 与线上认证服务。Server Action 的单元测试用假的认证 API 与日志探针，日志不含凭据在这一层证明（e2e 取不到服务端日志，见 `rate-limit-headers.spec.ts` 头部说明）。既有 Scenario 的测试保持不变并随 `make check`、`make e2e` 通过。

| Requirement / Scenario | 测试层 | 证明方式 |
|---|---|---|
| 登录页提供忘记密码入口 / 登录页有忘记密码入口、入口保留来源页、不合法的 next 不被带到重置页 | 组件 + 端到端 | `LoginForm.test.tsx`：链接文字、`href`、位于「登录」按钮之后、合法与不合法 `next`；`e2e/forgot-password.spec.ts`：从 /login?next=%2Faccount 点入口后地址为 /forgot-password?next=%2Faccount |
| 忘记密码页的内容与访问 / 访客看到的重置表单、返回登录保留来源页 | 组件 + 端到端 | `ResetPasswordForm.test.tsx`：标题、三个标签的顺序、「显示密码」开关、没有复选框、「返回登录」`href`；e2e 同样读取页面并点击「返回登录」 |
| 忘记密码页的内容与访问 / 已登录用户访问重置页、已登录用户访问重置页且没有 next | 页面组件 + 端到端 | `app/forgot-password/page.test.tsx`：已登录时调用 `redirect` 且参数为 `next` 或 `/`；e2e：带会话 Cookie 访问两种地址 |
| 发送重置密码验证码 / 发送成功后进入冷却 | 动作单元 + 组件 + 端到端 | `send-reset-code.test.ts`：请求体含邮箱与 `reset_password`，返回冷却秒数；`ResetPasswordForm.test.tsx`：提示是按钮行的下一个兄弟元素、按钮文字倒数（假定时器）；e2e 读替身 `requests` 的 `purpose` |
| 发送重置密码验证码 / 邮箱格式错误 | 单元 + 组件 | `validation.test.ts`、`ResetPasswordForm.test.tsx`：提示、焦点、动作未被调用 |
| 发送重置密码验证码 / 请求过于频繁、每小时发送次数用尽、邮件发送失败时可立即重试 | 组件 + 端到端 | 组件用假动作返回三种失败：倒计时、无倒计时、不进入冷却且输入保留；e2e 用替身 `failNext('sendCode', …)` |
| 重置密码输入校验 / 验证码不是 6 位数字、新密码过短、新密码缺少数字、新密码超过 64 位、邮箱格式错误时提交、多个问题只提示第一个 | 单元 + 组件 | `validation.test.ts` 钉规则与顺序；`ResetPasswordForm.test.tsx` 钉提示位置、焦点、重置动作未被调用 |
| 重置密码输入校验 / 恰好 8 位的新密码可以提交、恰好 64 位的新密码可以提交 | 动作单元 + 端到端 | `reset-password.test.ts` 与 e2e 读替身 `requests` 的新密码 |
| 验证码前后的空白被去掉 / 注册页的验证码前后空白被去掉、只有空白的验证码不合格 | 单元 + 动作单元 + 端到端 | `validation.test.ts`：`normalizeCode`、`validateRegister` 对前后空白（半角、全角）通过、对 6 个空格返回验证码提示；`register.test.ts`：替身收到的验证码为去空白之后的值；`e2e/register.spec.ts` 读替身 `requests` |
| 验证码前后的空白被去掉 / 重置页的验证码前后空白被去掉、验证码中间的空白不合格 | 单元 + 动作单元 + 组件 + 端到端 | `validation.test.ts`、`reset-password.test.ts`（替身收到去空白之后的值）、`ResetPasswordForm.test.tsx`（`123 456` 提示在验证码输入框下方且动作未调用）、`e2e/forgot-password.spec.ts` |
| （支撑，D15）验证码与新密码缺失或不是字符串按空值处理 | 单元 + 动作单元 | `validation.test.ts`：`normalizeCode` 返回空串、`validatePassword` 返回「密码至少需要 8 位」、`validateReset` 与 `validateRegister` 对应字段的提示；`reset-password.test.ts` 与 `register.test.ts`：伪造请求返回校验提示、不抛异常、替身没有收到请求 |
| 用验证码重置密码 / 提交的内容、新密码首尾空格原样提交 | 客户端单元 + 动作单元 + 端到端 | `client.test.ts`：路径 `/auth/password/reset`、请求体字段；`reset-password.test.ts`：邮箱去空白、新密码原样；e2e 读替身 `requests` |
| 用验证码重置密码 / 验证码错误时不改变登录态 | 组件 + 端到端 | 组件：提示在按钮正上方、输入保留；e2e：替身 400，三个输入框保留，随后访问 /account 被引导到 /login?next=%2Faccount |
| 用验证码重置密码 / 连续点击只发一次重置请求 | 组件 + 端到端 | 组件：重复点击只调用一次动作；e2e：`delayNext('resetPassword', 1000)` 加双击，替身 `requests` 里恰好 1 条 |
| 重置成功后回到登录页 / 重置成功后回到登录页并提示、重置成功后保留来源页 | 动作单元 + 页面组件 + 端到端 | `reset-password.test.ts`：`redirect` 目标为 `/login?reset=1` 或 `/login?reset=1&next=…`；`app/login/page.test.tsx`：`reset=1` 显示提示且与「需要登录」互斥；e2e：浏览器地址、提示、没有会话 Cookie |
| 重置成功后回到登录页 / 新密码生效且旧密码失效 | 替身单元 + 端到端 | `server.test.ts`：重置后旧密码登录 401、新密码 200；e2e 走完整页面流程 |
| 重置成功后回到登录页 / 地址不含 reset=1 时不显示重置提示 | 页面组件 | `app/login/page.test.tsx`：`reset=yes` 与缺失时不渲染提示 |
| 重置流程不泄露邮箱是否已注册 / 三个场景 | 替身单元 + 组件 + 端到端 | `server.test.ts`：未注册邮箱发码 200 且不记码、重置统一 400；组件与 e2e 断言两类邮箱的页面文字逐字相同，且页面文本除成功提示外不含「未注册」「没有账号」「该邮箱已注册」，没有「去登录」「去注册」链接 |
| 重置页的提示就近显示并在小屏可见 / 获取验证码的提示紧邻按钮所在行、重置失败的提示紧邻重置按钮 | 组件 + 端到端 | 组件：DOM 顺序与 `main` 内只有一个 alert；e2e：`getBoundingClientRect` 量边缘间距 ≤ 40px |
| 重置页的提示就近显示并在小屏可见 / 手机视口下获取验证码的提示可见、手机视口下重置失败时提示与按钮可见 | 端到端 | `e2e/forgot-password.spec.ts`：视口 375 × 320，先滚动到规格给定的前置位置（被点击的按钮下边缘距视口下沿 8 像素），点击后等页面滚动停止，再断言提示与按钮 `toBeInViewport({ ratio: 1 })`；没有滚动代码时应失败 |
| （支撑，D5，没有对应的 Scenario）重置页的提示就近显示并在小屏可见 / 提示出现后焦点仍在触发它的按钮上 | 组件 + 端到端 | 组件：冷却与提交期间按钮是 `aria-disabled` 而没有 `disabled`，点击冷却中的按钮与提交期间在输入框按 Enter 都不再调用动作；e2e（Chromium，jsdom 证明不了）：重置失败、发码失败进入冷却、发码成功进入冷却之后按钮 `toBeFocused()`，冷却期间在焦点所在的按钮上按 Enter 与空格不再发请求 |
| 重置页的提示就近显示并在小屏可见 / 减少动效偏好下滚动不带动画 | 组件 + 端到端 | 组件：局部桩 `scrollIntoView` 与 `matchMedia`，断言 `behavior` 与 `block: 'nearest'`，且调用时提示已在 DOM；e2e：`emulateMedia({ reducedMotion: 'reduce' })` 后连读两次 `scrollY` |
| 重置页的可访问性与外观 / 浅色外观下的对比度、深色外观下的对比度、重置成功提示在两种外观下的对比度 | 端到端 | `e2e/a11y.spec.ts`：`assertAxe` 扫 /forgot-password（错误态）与 /login?reset=1，浅色与深色各一次 |
| 重置页的可访问性与外观 / 320px 宽度下没有横向滚动条 | 端到端 | `e2e/responsive.spec.ts`：320px 视口，点击「获取验证码」后 `scrollWidth ≤ clientWidth` |
| 重置页的可访问性与外观 / 只用键盘完成重置 | 端到端 | `e2e/keyboard.spec.ts`：按 Tab 的聚焦顺序、焦点环 2px、Enter 提交后地址 |
| 跨站写请求被拒绝 / 跨站重置密码请求（既有三条不变） | 端到端 | `e2e/cross-site.spec.ts`：伪造 Origin 的 POST 返回 403，替身没有收到请求，旧密码仍可登录 |
| 认证请求来源限流 / 发送重置验证码与重置密码同样带上、重置页发送验证码超出限额时的提示、重置页提交超出限额时的提示（既有七条不变） | 客户端单元 + 端到端 | `client.test.ts`：`resetPassword` 与 `reset_password` 的 `sendCode` 都带两个请求头；`e2e/rate-limit-headers.spec.ts`；超限提示用替身 `failNext(…, {status: 429})` |
| 认证服务异常时的表现 / 重置时认证服务返回服务端错误、发送重置验证码时认证服务不可达（既有四条不变） | 端到端 | `e2e/resilience.spec.ts`：替身 500 与断开连接，提示位置、输入保留、可重试 |
| 凭据不外泄 / 重置密码的日志不含凭据、重置密码的地址栏不含凭据、页面与脚本里没有服务密钥（既有四条不变） | 动作单元 + 端到端 | `reset-password.test.ts` 与 `send-reset-code.test.ts`：日志探针不含新密码、验证码、服务密钥；`e2e/credentials.spec.ts`：全部访问过的地址、`/forgot-password` 页面与脚本 |

## Open Questions

无。prod.md §3 的 `account` 一行已补上「重置密码」（基线小改动，提交 `e36e294`，维护人 owner 在 G1 接受）。
