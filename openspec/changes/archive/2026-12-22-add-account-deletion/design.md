# Design

<!-- 这是 change 级的技术设计，不是项目设计基线 docs/baseline/design.md。 -->

## Context

动机与范围见 proposal.md。现状（均已读源码核实）：

- `/account` 由 `apps/web/src/app/account/page.tsx` 渲染昵称与「退出登录」；页面强制动态、响应 `no-store`。受保护路径的续期与 `me` 校验在 `proxy.ts` 里**只对 GET** 做；Server Action 的 POST 不续期，访问令牌可能在页面停留期间过期。
- 认证客户端 `lib/auth-api/client.ts` 是手写的，只带服务密钥与来源地址给 `sendCode / register / login` 三个未登录操作；`me / refresh / agree` 不带；每次请求 15 秒超时；`401` 在 `me / refresh / agree` 上归一为 `unauthorized`。
- 「我的秘书」已有 `DELETE /users/me`（只读核对 `users.controller.ts`、`account-purge.service.ts`、App 的 `delete_account_dialog.dart` 与 `app_zh.arb`）：Bearer 鉴权，成功返回 HTTP 200 `{ success: true, message }`；在**同一个事务**里把账号置为已注销并**立即**清除聊天记录、任务、日历数据、邮箱、密码哈希、昵称等；充值订单与点数流水匿名保留。App 的确认文案见 `settingsDeleteWarning`。
- 测试替身 `testing/auth-stub` 目前没有注销接口；`{ delayMs }` 故障延迟后固定回 `200 {}`，无法表达「延迟后成功」。

## Goals / Non-Goals

**Goals:**
- 按 specs 的 5 条新增需求与 1 条修改需求，在 `/account` 提供注销入口、二次确认、成功与失败路径。
- 全部使用现有令牌与组件，不新增颜色，不改博客后端、数据库、OpenAPI。

**Non-Goals:**
- 不做数据导出（见 D10）；不做注销冷静期、撤销注销、重新激活。
- 不改「我的秘书」；不在博客保存任何账号或个人数据。
- 不改 `docs/baseline/` 下任何基线文件（基线措辞的修订另走 PR，见 Open Questions）。

## Decisions

G1（2026-12-21）：owner 看过规划汇报（含两处基线偏离与 D1–D13）后答复「继续」，全部接受。下面各条的来源因此记为「人确认（owner 2026-12-21）」，括号里保留这一条原先由谁提出。

**D1 确认界面用 `/account` 内就地展开的确认面板** —— 备选：原生 `<dialog>` 模态框；`window.confirm`；独立确认页 —— 理由：design.md §5「提示条就地显示，不用弹窗」的取向；不需要焦点陷阱，jsdom 也能测；`window.confirm` 无法写明后果与分开的按钮 —— 来源：人确认（owner 2026-12-21；原为 Agent 自定）—— 依据：docs/baseline/design.md §6「注销账号：二次确认，确认动作与取消动作清楚分开」、§7。

**D2 确认文案取自 App，改「账户」为「账号」，只加一句「这会同时注销你在「我的秘书」的账号」** —— 备选：沿用 App 原文；按 design.md §6 写「30 天删除期」—— 理由：owner 要求与 App 保持一致；站内术语统一用「账号」；「我的秘书」实际是**立即**清除，写 30 天会与事实不符 —— 来源：人确认（owner 2026-12-21；与 App 一致、告知同时注销与不可恢复本就来自 owner，具体措辞原为 Agent 自定）—— 依据：docs/baseline/design.md §9。**偏离基线：docs/baseline/design.md §6「说明后果与 30 天的删除期」**——已批准（owner，2026-12-21），文案如实写「立即停用……清除」（见 Baseline Compliance）。

**D3 注销走 Server Action `deleteAccountAction`，流程：跨站校验 → 续期 → 调注销接口 → 结果分流** —— 备选：Route Handler；浏览器直连「我的秘书」—— 理由：与 `loginAction / logoutAction` 同一模式；令牌只在服务端；浏览器直连会暴露令牌且绕过跨站校验 —— 来源：人确认（owner 2026-12-21；原为 Agent 自定）—— 依据：arch.md §3「受保护页面的权限检查在服务端」、§7「令牌只放 HttpOnly Cookie，写请求校验来源」。
  1. `rejectIfCrossSite()` 失败：返回失败，不碰认证服务、不改 Cookie。
  2. 复用 `renewIfNeeded`（`defaultCoalescer`）：`none` → 跳 `/login?next=%2Faccount`；`rejected` → Cookie 已被清，跳同一地址；`unavailable` → 返回「注销失败，请稍后重试」，不改 Cookie；`fresh` 取 Cookie 中的访问令牌，`renewed` 取新令牌。
  3. `api.deleteAccount(accessToken, ctx)`：成功 → `clearSession` → `redirect('/?notice=account-deleted')`；`unauthorized` → `clearSession` → 跳 `/login?next=%2Faccount`；其他失败 → 返回「注销失败，请稍后重试」。

**D4 认证客户端新增 `deleteAccount(accessToken, ctx)`：`DELETE /users/me`，只带 Bearer，响应用 `parseSuccess` 校验，`401` 归一为 `unauthorized`** —— 备选：在 Action 里直接 `fetch` —— 理由：违反 arch.md §3「认证客户端是手写的、集中在 `lib/auth-api/`」；沿用 `me / refresh / agree` 不带服务密钥与来源地址的既有规则（`IP_KEYED_OPS` 不变）—— 来源：人确认（owner 2026-12-21；经手写客户端调 `DELETE /users/me` 本就来自 owner，`401` 归一、`parseSuccess` 复用、请求方法类型加 `'DELETE'` 原为 Agent 自定）—— 依据：arch.md §3、§4「外部调用必须设置超时」（沿用 15 秒）、§7。

**D5 失败文案统一为「注销失败，请稍后重试」，不透传认证服务的消息** —— 备选：沿用 `result.error.message`（登录表单的做法）—— 理由：注销是破坏性操作，用户最需要知道「没有成功」；该接口除 `401` 外没有面向用户的业务错误，透传只会把限流、校验等内部文案暴露出来 —— 来源：人确认（owner 2026-12-21；原为 Agent 自定）—— 依据：prod.md §8 AC-3、BR-10、design.md §6「外部服务失败：就地提示加重试」。

**D6 成功后 `redirect('/?notice=account-deleted')`，首页用客户端组件读查询参数显示提示，首页保持静态** —— 备选：专门的 `/account/deleted` 页（不符合「回首页」）；一次性 flash Cookie（多一份状态要清理）；首页服务端读 `searchParams`（首页变动态，破坏共享缓存，违反「公开页面不随登录态变化」）—— 理由：客户端组件（`useSearchParams`，包在 `Suspense` 里）不改变首页的静态 HTML；提示用现有 `FormAlert tone="success"`（自带 `role="alert"`，动态插入也能被读屏读到）—— 来源：人确认（owner 2026-12-21；原为 Agent 自定）—— 依据：arch.md §1（CloudFront 缓存公开页面）、已有主规格「账号入口与账号页：公开页面不随登录态变化」。

**D7 防重复提交沿用 `LoginForm` 的 ref 守卫，等待期间按钮文字变为「注销中…」，按钮不禁用** —— 备选：`disabled`（焦点丢失、读屏体验差）—— 理由：与现有登录表单一致；请求最长 15 秒，需要给出进行中的反馈 —— 来源：人确认（owner 2026-12-21；原为 Agent 自定）—— 依据：design.md §7、§6「加载」。

**D8 焦点管理：展开后焦点移到面板标题（`tabIndex={-1}`）；按钮顺序为「取消」在前、「确认注销」在后；取消后焦点回到「注销账号」按钮** —— 备选：焦点落在「取消」按钮 —— 理由：标题获得焦点时读屏会先读出标题与其后的后果说明，再 Tab 到按钮；把安全选项放在前面 —— 来源：人确认（owner 2026-12-21；原为 Agent 自定）—— 依据：design.md §7「键盘、焦点、动态变化」。

**D9 样式：新增 `delete-account.module.css`，只引用现有令牌**。入口按钮与「取消」用次要按钮样式（同 `logout-button.module.css`）；「确认注销」是次要按钮加 `danger-text` 文字与 `danger` 边框，悬停底 `danger-soft`；面板 `surface` 底、`border` 边框、`radius-md`；不用实心 `danger` 底 —— 备选：实心危险按钮 —— 理由：浅色下 `accent-on`（#FFFFFF）在 `danger`（#EF4444）上只有 3.76:1，低于 4.5:1（2026-12-21 按 WCAG 公式计算）；`danger-text`、`danger-soft`、`danger` 边框的对比度已在 design.md §2.4 登记 —— 来源：人确认（owner 2026-12-21；原为 Agent 自定）—— 依据：docs/baseline/design.md §2.2、§2.4、§5。design.md §5 没有「危险按钮」条目，这个新增变体记为对 design.md §5 的补充（owner 2026-12-21 批准），不新增颜色（见 Baseline Compliance）。

**D10 导出不做；BR-8 的处理：注销半边完整实现，导出半边记为偏离，已批准（owner，2026-12-21）** —— 备选：本 change 同时做导出入口（owner 已否决）—— 理由：owner 2026-12-21 决定「导出先不做」；博客不保存个人数据，账号数据（邮箱、昵称、聊天、任务、日历）全在「我的秘书」，导出要先有对方的导出接口，博客没有可导出的东西。因此 **BR-8 的文字本身没有被违反**（它约束「保存个人数据的功能」），但 prod.md §2 把「导出自己的数据」列为注册用户的能力、design.md §6 有「导出个人数据」的状态行、prod.md §8 AC-5 要求导出与删除各一条 Scenario，这些承诺本 change 不兑现，按**偏离基线**记录。**补做时点：博客自己开始保存个人数据（如评论）时**，那次 change 要同时提供导出入口并补 AC-5 的导出 Scenario —— 来源：人确认（owner 2026-12-21，范围决定、偏离分类与补做时点均已确认）—— 依据：prod.md §2、§4 BR-8、§8 AC-5，design.md §6，arch.md §3「个人数据的强制规则」。

**D11 测试替身增加注销接口与「延迟后成功」** —— 备选：只靠单元测试覆盖，不动替身 —— 理由：e2e 要证明「认证服务收到一次带令牌的注销请求」「注销后会话失效」「连续点击只发一次」。`DELETE /api/users/me`：校验 Bearer，通过则删除该用户及其全部令牌，回 `200 { success: true, message: '账号已注销' }`，之后用同一邮箱密码登录得到 `401 邮箱或密码错误`（与真实服务「置为已注销并清除邮箱与密码哈希」一致）；新增 `delayNext(op, ms)`：先延迟，再按正常逻辑处理 —— 来源：人确认（owner 2026-12-21；原为 Agent 自定）—— 依据：arch.md §2「测试不得访问外部服务，用假实现」、§5。

**D12 日志：成功与失败各记一条结构化日志，字段只有 `status` 与 `kind`，不含令牌、账号标识、邮箱** —— 备选：不记日志 —— 理由：注销失败需要可排查；BR-9 禁止敏感信息进日志 —— 来源：人确认（owner 2026-12-21；原为 Agent 自定）—— 依据：prod.md BR-9，arch.md §4「日志经统一脱敏过滤」、§8。

**D13 规格只修改 `account` 里「跨站写请求被拒绝」这一条已有需求（把注销列入），其余已有需求不动** —— 备选：同时修改「账号入口与账号页」「认证请求来源限流」，把注销写进它们的枚举 —— 理由：这两条的文字是下限或不完全枚举，新增需求已自行覆盖，改动越少归档时越不容易丢场景 —— 来源：人确认（owner 2026-12-21；原为 Agent 自定）—— 依据：sdd-standard §3.2「MODIFIED 先完整复制原需求」。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| prod.md §4 BR-8 / §8 AC-5（删除） | 注销入口、二次确认、成功路径与失败重试都在 specs 里有 Scenario；个人数据由「我的秘书」在同一事务里立即清除（已读 `account-purge.service.ts`），早于 30 天上限 | 否 |
| prod.md §4 BR-8 / §8 AC-5（导出）、§2 注册用户「可导出自己的数据」 | 不提供 | **偏离基线：prod.md §2、§8 AC-5（导出项）**——见 D10；已批准（owner，2026-12-21）；补做时点：博客自己开始保存个人数据（如评论）时 |
| prod.md §8 AC-2 | 未登录：Scenario「访客看不到注销入口」「点击时已没有会话」；已登录但无权：不适用——注销接口不接收账号参数，只作用于所持令牌的账号，不存在「操作他人账号」的路径（BR-7）；测试里加一条「alice 注销后 bob 的会话不受影响」 | 否 |
| prod.md §8 AC-3 | 「注销失败时可重试」三个 Scenario；本功能没有用户输入，无需保留 | 否 |
| prod.md §8 AC-1、AC-4、AC-6 | AC-1（展示内容）、AC-4（有成本功能）、AC-6（列表与页面的空状态）：不适用，本功能不展示他人内容、无成本、不是列表 | 否 |
| prod.md §4 BR-9 | 日志只含 `status`、`kind`（D12）；有「注销过程的日志不含令牌」Scenario | 否 |
| prod.md §4 BR-10 | 沿用既有适配：15 秒超时，失败就地提示，不影响其他页面；凭据仍只在服务端 | 否 |
| prod.md §7 个人数据影响 | 不新增收集；博客不存；删除由「我的秘书」执行 | 否 |
| arch.md §3 前端：features 按能力组织、`components` 不导入 `features`、认证客户端手写 | 代码放 `features/account/` 与 `lib/auth-api/`；`app/` 层引用 `features/account` 的 `index.ts` | 否 |
| arch.md §3 个人数据的强制规则（`user_id`、登记制） | 不新增个人数据表，登记制不适用 | 否 |
| arch.md §3 接口约定、数据库约定；§10 迁移、接口契约、基础设施、成本、队列、依赖 | 不改 `apps/api`、不加迁移与依赖；`make api-contract` 应无差异 | 否 |
| arch.md §4 TypeScript/React、Python | strict、无 `any`；组件内不散落 `fetch`；外部调用有超时；日志脱敏 | 否 |
| arch.md §5 测试分层与可追溯 | 见 Test Strategy；测试名含 Requirement 或 Scenario 名称；不访问真实外部服务 | 否 |
| arch.md §7 安全 | 令牌仅在 HttpOnly Cookie 与服务端；写请求双层校验来源（`proxy.ts` 的 `originGate` 与 Action 内 `rejectIfCrossSite`）；注销请求不带服务密钥与来源地址（与 `me / refresh / agree` 一致；§7「转发访客来源地址」在既有主规格里只限定三个未登录操作） | 否 |
| arch.md §2 绿灯 | 以 `make check` 通过为准，另跑 `make e2e` | 否 |
| design.md §2、§2.4 令牌与对比度 | 只用已登记的 `danger-text`、`danger`、`danger-soft`、`surface`、`border`、`border-input`、`fg`、`surface-warm`；不新增颜色；`no-hardcoded-values` 契约测试守住 | 否 |
| design.md §5 组件 | 提示用 `FormAlert`（就地、图标加文字、`*-text` 与 `*-soft`）；每屏至多一个主要按钮（本页没有）；按钮用动词。新增「危险次要按钮」变体（D9） | 否——对 design.md §5 的补充：新增变体，未新增颜色；已批准（owner，2026-12-21）；基线文件本身的修订另走基线 PR |
| design.md §6「删除个人数据 / 注销账号」 | 二次确认、说明后果、确认与取消分开 | **偏离基线：design.md §6「说明……30 天的删除期」**——「我的秘书」实际立即清除，文案如实写「立即停用……清除」（D2）；已批准（owner，2026-12-21）；建议另开基线 PR 把该行改为「说明后果与删除时点」 |
| design.md §6「导出个人数据」 | 不提供 | **偏离基线：design.md §6「导出个人数据」**——同 D10；已批准（owner，2026-12-21）；补做时点：博客自己开始保存个人数据（如评论）时 |
| design.md §6「外部服务失败」「未登录访问受保护页」 | 失败就地提示加重试；登录失效跳登录页并显示「需要登录后才能访问该页面」 | 否 |
| design.md §7 可访问性 | 键盘可达、焦点环 2px、目标高度 `control-height`（52px，≥ 24px）、失败与成功提示 `role="alert"`、展开后焦点管理（D8）、320px 无横向滚动 | 否 |
| design.md §8、§9 | 无动效新增（悬停底色沿用 `motion-fast`）；文案无感叹号、中文与英文数字间的空格、术语用「账号」 | 否 |

## Risks / Trade-offs

- [请求超时或连接中断后，无法确定「我的秘书」是否已执行注销] → 用户看到「注销失败」，重试时认证服务对已失效的令牌返回 401，Action 清会话并引导到登录页，状态收敛；极端情况下用户会困惑于「登录提示邮箱或密码错误」，概率低，接受。
- [真实服务的响应格式变化，`parseSuccess` 失配] → 按失败处理，并经现有 `onContractMismatch` 记日志；同上，服务端可能已注销，收敛方式相同。
- [`/?notice=account-deleted` 任何人都能拼出来] → 提示不含个人信息，仅一句文案，接受。
- [注销立即且不可逆，没有冷静期] → owner 的范围决定；误触靠二次确认与明确文案防护。
- [测试不访问真实服务，`DELETE /users/me` 的真实行为未在自动化里验证] → 只读核对了源码；部署后、开放注册前用测试账号对线上走一遍（owner 2026-12-21 决定不做合并前联调，见 tasks.md 的 Workflow follow-up）。
- [「我的秘书」注销后，旧令牌在服务端是否立即失效，未核实] → 站点侧注销成功即清 Cookie，不依赖它；记入 Open Questions。

## Migration Plan

无。不改对外接口、数据格式与公开 URL；`?notice=account-deleted` 是首页的可选查询参数，首页内容与缓存行为不变。回滚即回退代码，不涉及数据。

## Test Strategy

测试层按 arch.md §5：前端单元与组件（Vitest）、端到端与可访问性（Playwright + axe，`make e2e`）、`make check` 里的接口契约与构建。每个 Scenario 至少由一个自动化测试证明，测试名含 Requirement 与 Scenario 名称。

| Requirement / Scenario | 证明层与位置 |
|---|---|
| 账号页提供注销入口并要求二次确认 / 点击入口后出现确认说明 | 组件：`DeleteAccountPanel.test.tsx`；e2e：`e2e/account-deletion.spec.ts` |
| …/ 取消后不注销 | 组件；e2e（`stub.requests` 中没有注销请求，刷新后仍显示昵称） |
| …/ 访客看不到注销入口 | e2e：`account-deletion.spec.ts` |
| 确认后注销账号并结束登录态 / 注销成功 | 单元：`delete-account.test.ts`（`clearSession`、`redirect('/?notice=account-deleted')`）；e2e（替身收到带 Bearer 的 `DELETE`，两个 Cookie 被清，再访问 `/account` 跳登录）；e2e 另加「alice 注销后 bob 不受影响」 |
| …/ 访问令牌过期时先续期再注销 | 单元（续期结果为 `renewed`，注销用新令牌，顺序先 `refresh` 后 `deleteAccount`）；e2e（页面加载后把访问令牌 Cookie 换成已过期的，再点击） |
| …/ 连续点击只发一次注销请求 | 组件（ref 守卫）；e2e（`delayNext('deleteAccount', 1000)` 加 `dblclick`，替身只记录一次） |
| …/ 注销请求不带服务密钥与来源地址 | 单元：`client.test.ts`（`deleteAccount` 的请求头）；e2e（`E2E_SERVICE_KEY` 已配置，替身记录的请求头里没有 `x-service-key` 与 `x-trusted-client-ip`） |
| …/ 注销过程的日志不含令牌 | 单元：`delete-account.test.ts`（用日志 `testSink` 捕获，不含令牌与 K） |
| 注销失败时可重试 / 认证服务返回服务端错误 | 单元（返回 `{ ok: false, message }`、Cookie 不变）；e2e（`failNext('deleteAccount', { status: 500 })`） |
| …/ 认证服务不可达后重试成功 | e2e（`failNext(..., { network: true })`，再次点击成功）；组件（失败后面板与按钮仍在） |
| …/ 续期时网络失败不注销也不退出登录 | 单元（`renewIfNeeded` 返回 `unavailable`，不调用 `deleteAccount`）；e2e |
| 注销时登录已失效 / 点击时已没有会话 | 单元（`none`，不调用认证服务，`redirect('/login?next=%2Faccount')`）；e2e（`clearCookies` 后点击） |
| …/ 认证服务拒绝访问令牌 | 单元（`unauthorized` → `clearSession` + 跳登录）；e2e（`stub.revokeAll()`） |
| 注销流程的可访问性与小屏表现 / 只用键盘完成注销、取消后焦点回到入口 | e2e：`keyboard.spec.ts` 追加；组件（焦点位置） |
| …/ 失败提示、成功提示会被读屏朗读 | 组件（`role="alert"`）；`AccountDeletedNotice.test.tsx`；e2e（`getByRole('alert')`） |
| …/ 浅色、深色外观下的对比度 | e2e：`a11y.spec.ts` 追加（面板展开加失败提示的状态，axe） |
| …/ 320px 宽度下没有横向滚动条 | e2e：`responsive.spec.ts` 追加 |
| 跨站写请求被拒绝 / 跨站注销账号请求 | e2e：`cross-site.spec.ts` 追加（带 `Origin: https://evil.example` 的 POST，403，替身无请求，会话仍在）；单元（`rejectIfCrossSite` 失败时不调用认证服务） |
| （支撑）认证客户端与错误归一 | 单元：`client.test.ts`、`errors.test.ts`、`guards.test.ts`；`boundaries.test.ts` 自动检查新客户端组件不导入服务端模块 |
| （支撑）测试替身 | 单元：`testing/auth-stub/server.test.ts`（`deleteAccount`、`delayNext`、注销后无法登录） |

## Open Questions

- 数据导出已定补做时点：博客自己开始保存个人数据（如评论）时（owner，2026-12-21）；不影响本 change 的 specs、方案与任务。
- docs/baseline/design.md §6 的「30 天删除期」措辞与 arch.md 遗留事项「账号注销与数据导出的对接」，是否在本 change 归档后另开基线 PR 修订：由基线维护人决定，不影响本 change 的 specs、方案与任务。
- 「我的秘书」注销后，已签发的访问令牌是否立即失效：未读到令牌校验代码；站点不依赖它，可延后核实。
