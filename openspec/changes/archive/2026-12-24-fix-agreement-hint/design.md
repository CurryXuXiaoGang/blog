# Design

## Context

动机见 proposal.md。现状（2026-12-23 只读核对代码，没有在手机真机上复现，也没有调用任何线上服务）：

- `apps/web/src/features/account/components/RegisterForm.tsx`：`handleSendCode` 与 `handleSubmit` 在未勾选时把提示写进 `fieldErrors.agreed` 并 `focus()` 勾选框；提示渲染成勾选行（`.agreeRow`）里的一个 `<span id="agreed-error">`，这一行是表单的最后一个字段，与「获取验证码」按钮隔着昵称、密码两个输入框。勾选复选框不会清除错误。
- 「获取验证码」按钮与「验证码」输入框并排在 `.codeRow`（flex，`align-items: flex-end`）里，按钮列按样式估算约 100 CSS 像素宽；表单子项之间的间距是 `--space-5`（20px）。
- 同一句提示文案分散在 `validation.ts`、`RegisterForm.tsx`（两处）与发送验证码动作的返回里。
- 站点 CSS 里没有 sticky 或 fixed 的元素（grep 无结果），滚动到复选框不会被遮挡，无需 `scroll-margin`。`globals.css` 的 `prefers-reduced-motion` 只把动效令牌归零，不影响脚本滚动。源码里没有 `scrollIntoView` 与 `matchMedia` 的用法，jsdom 也没有这两个 API。
- 既有测试：`e2e/register.spec.ts` 的「未勾选时请求验证码」只断言 `main` 文本里含该句，提示在屏幕外也能通过；`e2e/keyboard.spec.ts` 钉住了「未勾选按 Enter 后焦点到复选框」；Playwright 只有 chromium（Desktop Chrome）一个项目。
- 症状的推断成因：提示离被点击的按钮较远（隔着昵称、密码两个输入框，按现有样式估算约 270 CSS 像素），手机上很可能不同屏；`focus()` 之后浏览器是否把复选框滚进视野，各浏览器不一致且脚本无法控制。**这是读代码的推断，未在 iOS Safari 实测。**

## Goals / Non-Goals

**Goals:**
- 点哪个按钮，提示就出现在哪个按钮附近；复选框同时进入错误态并被滚进视野。
- 提示可被读屏读到，键盘流程与现有 e2e 行为不变。
- 沿用现有组件与令牌，不新增依赖、令牌、共享组件。

**Non-Goals:**
- 不改其他字段的错误表现与聚焦方式（它们的提示紧贴自己的输入框）。
- 不改 `validateRegister` 的检查顺序、`sendCodeAction` 与 `registerAction` 的行为、协议页与同意记录。
- 不新增 WebKit / 移动端 Playwright 项目（见 D8）。

## Decisions

G1（2026-12-23）：owner 在 Orca item「博客上线前准备」上看过规划汇报后答复：「这些决定都接受，提交 G1 并开始实现吗? → 全部接受，开始实现」。因此 D1 至 D8 的来源都是「人确认（owner 2026-12-23）」；D2 至 D8 在规划时由 Agent 自定、被 owner 接受的，在各条里注明。没有偏离基线。

- **D1 提示显示在「获取验证码」按钮下方，同时把勾选框标红并滚动到它** —— 备选：只把提示挪到按钮旁；只改滚动 —— 理由：owner 在 Orca item「博客上线前准备」上选定这个做法 —— 来源：人确认（owner 2026-12-23） —— 依据：docs/baseline/design.md §5 输入框（错误时边框变 danger，错误信息与控件关联）、§7 表单。
- **D2 提示用现有的 `FormAlert`（danger：⚠ 图标 + 文字 + `role="alert"` + `danger-soft` 底），放在 `.codeRow` 之后、占满表单宽度，外面包一层带 id 的容器供复选框 `aria-describedby` 引用；不改 `FormAlert` 本身** —— 备选：(a) 放进按钮那一列（约 100px 宽，19 个字放不下）；(b) 沿用 `.fieldError` 纯文字样式；(c) 给 `FormAlert` 加 `id` 属性 —— 理由：设计基线「提示条」要求图标加文字、颜色用 `*-text`、背景用 `*-soft`，`FormAlert` 已满足并自带 alert 角色；「按钮下方」在按钮与输入框并排的行里只能解释为「这一行的正下方」，与按钮之间只隔表单的 20px 间距；不动共享组件，避免影响登录页 —— 来源：人确认（owner 2026-12-23；规划时为 Agent 自定、owner 接受） —— 依据：docs/baseline/design.md §5 提示条、§7 表单与动态变化、§2.1 令牌。
- **D3 提示只出现一处，随点击的按钮移动：点「获取验证码」→ 按钮行下方；点「注册并登录」→ 勾选行内、复选框说明文字下方；不在「注册并登录」按钮下方另显示。两种情形下复选框都进入错误态** —— 备选：(a) 两处同时显示（最稳，但同一句话在页面上出现两次，读屏与 `getByText` 类断言都要处理重复）；(b) 一律显示在被点击按钮的下方（提交时就在「注册并登录」下方，离红框反而更远）；(c) 一律留在勾选行 —— 理由：勾选行紧贴「注册并登录」按钮上方，提交时提示与按钮已经相邻，再加一处没有收益；「获取验证码」距勾选行约 270px，手机上可能不同屏，所以提示要跟着它走。代价：视口很小或放大到 200% 时，滚到复选框后按钮下的提示可能被推出视口顶端，此时只剩红框，见 Risks —— 来源：人确认（owner 2026-12-23；对应任务第 2 项「提交时是否也在按钮附近显示」的判断，规划时为 Agent 自定、owner 接受） —— 依据：docs/baseline/design.md §7 状态不能只靠颜色、§6 错误（就地提示）。
- **D4 复选框「标红」= 给复选框与说明文字所在的那个 `label` 加 `--danger` 边框与圆角 `--radius-md`（提交时行内的提示在边框之外），不改原生复选框外观；默认态保留同样占位的透明边框，使进入错误态时说明文字不横向跳动；不新增颜色令牌** —— 备选：(a) 自绘复选框（`appearance: none`）把方框描红，要重做选中态、焦点环与高对比模式，可访问性风险大；(b) 给复选框自身加 `outline`，会与全局 `:focus-visible` 焦点环互相覆盖，违反「焦点环始终可见」；(c) 整行铺 `danger-soft` 背景，软底色只允许铺在 `bg` 与 `surface` 上 —— 理由：`danger` 边框对比度 3.42 / 5.61（≥ 3），`danger-text` 5.88 / 5.61，基线已算过，无需新增颜色；复选框同时带 `aria-invalid`、行内或行外有文字提示，状态不只靠颜色 —— 来源：人确认（owner 2026-12-23；规划时为 Agent 自定、owner 接受） —— 依据：docs/baseline/design.md §2.2、§2.4、§5 输入框、§7 焦点与表单。
- **D5 读屏：提示本身是 `role="alert"`（FormAlert 自带），复选框的 `aria-describedby` 指向提示容器，`aria-invalid` 在错误态为 true；点击后仍把焦点移到复选框，不新增 tabindex，提示不可聚焦，Tab 顺序不变** —— 备选：(a) 只靠 `aria-describedby` 加焦点（现状）；(b) 只用 live region，不关联复选框 —— 理由：各读屏器对「脚本移动焦点」的朗读表现不一，`alert` 不依赖焦点移动；`aria-describedby` 保证焦点停在复选框上时读到原因。代价：个别桌面读屏器可能把同一句话读两遍，见 Risks —— 来源：人确认（owner 2026-12-23；规划时为 Agent 自定、owner 接受） —— 依据：docs/baseline/design.md §7 表单（错误信息与控件关联、错误出现时通知读屏）、动态变化。
- **D6 滚动与焦点：先让错误态与提示渲染到 DOM，再（在 effect 里）调用 `checkbox.focus({ preventScroll: true })`，并对勾选行（复选框、说明文字，提交时还含行内的提示）调用 `scrollIntoView({ block: 'nearest', behavior })`；`behavior` 在系统偏好 `prefers-reduced-motion: reduce` 时为 `'auto'`，否则为 `'smooth'`** —— 备选：(a) `block: 'center'`（会把按钮下方的提示推出视口顶端）；(b) 继续只靠 `focus()` 的默认滚动（现状，行为不可控）；(c) 一律 `'auto'`（更简单，但少了滚动的方向感）；(d) 点击当下就滚动，不等渲染（插入提示会把复选框再向下推约 40px，滚动落点不准）—— 理由：`nearest` 只滚到刚好可见，提示（按钮下）与复选框间隔按现有样式估算约 270 CSS 像素，一般能同屏，实现时用 e2e 实测；`preventScroll` 避免与自己的滚动互相抢；个别浏览器若忽略 `smooth`，只是退化为瞬时滚动（见 Risks） —— 来源：人确认（owner 2026-12-23；规划时为 Agent 自定、owner 接受） —— 依据：docs/baseline/design.md §7 动效（尊重 `prefers-reduced-motion`）、§1 克制。
- **D7 勾选时立即清除错误态与提示（取消勾选不触发）；发送验证码动作返回 `field: 'agreed'` 时与客户端判断同样处理（提示在按钮下）；分散在几处的同一句文案收敛为一个常量** —— 备选：(a) 等下一次点击才清除（现状）；(b) 忽略服务端返回的 `agreed` —— 理由：规格要求勾选后消失；服务端分支现已存在，应与客户端表现一致 —— 来源：人确认（owner 2026-12-23；规划时为 Agent 自定、owner 接受） —— 依据：docs/baseline/design.md §6 错误、§9 文案（同一概念同一句话）。
- **D8 测试：(1) jsdom 没有 `scrollIntoView` 与 `matchMedia`，在 `RegisterForm.test.tsx` 里局部桩，不改全局 `vitest.setup.ts`；(2) e2e 在 375 × 480 的 Chromium 视口断言「提示紧邻按钮下方且与复选框都在视口内」，新增「提示紧邻按钮下方」（距离 ≤ 40px）断言作为失败在先的用例，视口内断言作为回归守卫；高度取 480 而不是常见的 667，是因为按现有样式估算，667 高时页面顶部的复选框本来就在首屏，检验不到滚动，所以用例先断言「点击前复选框的下边缘在视口之外」，使用例不会空转；(3) 不新增 WebKit 项目；(4) iOS Safari 真机上的复测由 owner 在 verify 阶段的 Human Acceptance 完成** —— 备选：加 webkit 项目 —— 理由：Chromium 的 `focus()` 本来就会滚到被聚焦的元素，所以「复选框在视口内」在现有代码上也会通过，自动化无法复现 owner 在手机上看到的症状；能在现有代码上失败的是「提示紧邻按钮下方」这条位置断言。加 WebKit 要下载浏览器、拉长 CI，属于测试基础设施变更，不在这次 fix 里 —— 来源：人确认（owner 2026-12-23；规划时为 Agent 自定、owner 接受） —— 依据：arch.md §5 可追溯与端到端分层、§1 技术栈（不为一条 fix 引入新的测试基础设施）。

以下 D9 至 D11 是实施阶段（2026-12-23 至 2026-12-24）Agent 自行做出的决定（apply 汇报里的 Ruling R1、R2、R7）。当时没有写进本文件，2026-12-24 的 verify 把它列为 W1，owner 当日在 Orca item「博客上线前准备」上答复「review 通过、补完这些文档小项后归档并开 PR 吗? → 通过，补文档后开 PR」，据此补记。三条都没有偏离基线。

- **D9 Task 1 同时接上「注册并登录」路径的最小接线：未勾选时在勾选行内显示提示，而不是留到 Task 2** —— 备选：严格按 plan.md，Task 1 只改「获取验证码」路径，提交路径留到 Task 2 —— 理由：Task 1 删除了 `fieldErrors.agreed`，不接线会让既有的「未勾选时提交注册」用例在 Task 1 结束时变红，破坏每个 Task 结束时全量测试为绿的纪律；代价是 Task 2 里提示位置类用例先红的力度变弱，清除与切换用例仍先红（实施汇报 Ruling R1，提交 `96af1d2`） —— 来源：Agent 自定，owner 2026-12-24 接受 —— 依据：arch.md §2 绿灯、sdd-standard §4（TDD）。
- **D10 `.agreeRow` 的行内间距由 `--space-1` 改为 `--space-3`** —— 备选：保持 `--space-1`（4px）—— 理由：D4 的边框用负外边距抵消边框与内边距，使红框的边框盒比行盒向外多出 9px（1px 边框加 `--space-2` 内边距）；提交路径的提示在行内、紧接着 label，间距只有 4px 时红框会压住提示，12px 留出 3px 余量（e2e「勾选框错误态的外观（提交时边框不遮挡提示）」断言提示上边缘低于 label 下边缘，verify 阶段探针实测相差 3px）；`--space-3` 是基线间距尺度里已有的令牌，没有新增令牌（实施汇报 Ruling R2，提交 `88d0a3b`） —— 来源：Agent 自定，owner 2026-12-24 接受 —— 依据：docs/baseline/design.md §2.1 令牌、§4 间距尺度。
- **D11 给 `.agreeRow` 加 `scroll-margin-block: var(--space-3)`，让 D6 的滚动落点把整个红框留在视口内** —— 备选：(a) 把 D6 的 `block: 'nearest'` 改成 `'center'`（D6 已否决，会把按钮下的提示推出视口顶端）；(b) 在脚本里手算滚动偏移 —— 理由：D4 的红框比被滚动的行盒多出 9px，`scrollIntoView({ block: 'nearest' })` 对齐的是行盒的边缘，红框下沿被视口裁掉约 9px（e2e 先红：红框只有 81.7% 在视口内）；用 CSS 的 `scroll-margin-block` 把滚动目标推离视口边缘，不改 D6 的调用参数，也不影响桌面（实施汇报 Ruling R7，提交 `288427c`） —— 来源：Agent 自定，owner 2026-12-24 接受 —— 依据：docs/baseline/design.md §7 目标可见与动效、本文件 D4、D6。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §1 技术栈与版本 | 不新增依赖，不升级任何包 | 否 |
| arch.md §2 绿灯 = `make check`；`make e2e` | 在最终树上跑，证据写入 verification.md；测试不访问 AWS 与线上认证服务 | 否 |
| arch.md §3 前端结构与依赖规则 | 改动在 `features/account/components/`；复用 `components/form/FormAlert`，`components` 不导入 `features`；不新增 `fetch` | 否 |
| arch.md §3 接口约定、OpenAPI | 博客后端不变，`make api-contract` 应无差异 | 否 |
| arch.md §4 TypeScript | strict、无 `any`；ESLint `jsx-a11y`、`react-hooks` 通过；注释只写为什么（如为什么先渲染再滚动） | 否 |
| arch.md §4 日志与脱敏（BR-9） | 不新增日志 | 否 |
| arch.md §5 测试分层与可追溯 | 见 Test Strategy；测试名含 Requirement 与 Scenario 名 | 否 |
| arch.md §7 账号与会话 | 令牌、Cookie、来源校验都不变；本 change 只改客户端界面 | 否 |
| arch.md §8 发布与回滚 | 合并后由 owner 按既有流程重发站点；回滚用 `deploy/rollback.sh <标签>` | 否 |
| arch.md §9 工具链排除目录 | 不新增目录与工具 | 否 |
| arch.md §10 影响清单追加项 | 见 proposal.md Impact：无迁移、无契约变化、无基础设施与成本变化、无新增依赖 | 否 |
| docs/baseline/design.md §2 令牌 | 只用 `--danger`、`--danger-text`、`--danger-soft`、`--radius-md`、`--space-*`；`no-hardcoded-values` 契约测试继续通过 | 否 |
| docs/baseline/design.md §2.4 对比度 | `danger` 边框 ≥ 3、`danger-text` 在 `danger-soft` 上 ≥ 4.5，沿用基线已算值；e2e 的 axe 检查覆盖错误态（浅色与深色） | 否 |
| docs/baseline/design.md §5 输入框、提示条 | 错误态边框变 `danger`，错误信息用图标加文字的提示条，与控件用 `aria-describedby` 关联，就地显示、不用弹窗 | 否 |
| docs/baseline/design.md §6 错误 | 就地提示；用户补勾即可恢复，无需重试按钮 | 否 |
| docs/baseline/design.md §7 可访问性 | 键盘可完成、Tab 顺序不变、焦点环不被覆盖（D4）、错误出现时读屏收到通知（D5）、尊重 `prefers-reduced-motion`（D6）、状态不只靠颜色 | 否 |
| docs/baseline/design.md §7 目标尺寸 | 复选框点击区域沿用现状（整个 label 可点，全局规则保证 ≥ 24 × 24），本 change 不改 | 否 |
| docs/baseline/design.md §8 响应式 | 320px 无横向滚动条（Scenario 覆盖）；375 × 480 视口内可见 | 否 |
| docs/baseline/design.md §9 文案 | 文案不变：「请先勾选同意《用户协议》和《隐私政策》」 | 否 |
| prod.md §4 BR-8、BR-9 | 不收集、不记录任何新的个人数据 | 否 |
| prod.md §8 AC-1、AC-2、AC-4、AC-5、AC-6 | 不适用：注册页不展示内容、不受登录保护、没有成本、不保存个人数据、不是列表页 | 不适用 |
| prod.md §8 AC-3 | 不适用：提示在发出任何请求之前出现，不依赖外部服务 | 不适用 |

## Risks / Trade-offs

- [提示只出现一处（D3），视口很小或放大到 200% 时，滚到复选框后按钮下的提示可能离开视口顶端，只剩红框] → 红框带 `aria-invalid` 与 `aria-describedby`，说明文字本身是「我已阅读并同意……」，用户仍能知道要勾选；375 × 480 与 320 宽的 e2e 守住小屏手机；若 owner 觉得不够，改为两处同时显示（D3 备选 a）只需增加一个渲染点，规格里「只出现一次」的两句要同步改。
- [`alert` 加 `aria-describedby` 可能让个别桌面读屏器把同一句话读两遍（D5）] → 接受；比「手机读屏完全没有提示」好，且每次点击只出现一次。
- [自动化测试在 Chromium 上无法复现 iOS Safari 的原症状（D8）] → 用位置断言证明提示已紧邻按钮，用视口断言做回归守卫，真机由 owner 在 Human Acceptance 复测；复测不通过就回到 D6 调整滚动策略。
- [`scrollIntoView` 的 `smooth` 在个别浏览器忽略选项] → 退化为瞬时滚动，仍满足「在可视区域内」；规格只对减少动效偏好要求无动画。
- [勾选行的边框与内边距在 320px 下占宽] → 默认态已占位（D4），e2e 的 320px 用例覆盖错误态，既有 responsive 用例继续通过。

## Migration Plan

无。对外 URL、接口、数据格式都不变；只是客户端界面与脚本。合并后线上要等 owner 重发站点才生效，发布不在本 change 内执行。回滚：`deploy/rollback.sh <标签>` 回到上一个镜像，回到的就是现状。

## Test Strategy

按 arch.md §5 的测试分层：「前端单元与组件」是同目录的 Vitest（`RegisterForm.test.tsx`）；「端到端」是 `apps/web/e2e/` 的 Playwright（`make e2e`，含 axe 可访问性检查）。所有用例用测试替身，不访问 AWS 与线上认证服务。

| Scenario | 测试层 | 证明方式 |
|---|---|---|
| 注册须同意协议 / 未勾选时请求验证码 | 组件 + 端到端 | `RegisterForm.test.tsx`：提示是「获取验证码」按钮所在那一行的下一个兄弟元素、页面上只出现一次、复选框 `aria-invalid`、焦点在复选框、`sendCodeAction` 未调用、按钮没有 disabled；`e2e/register.spec.ts`：提示上边缘与按钮行下边缘相距 ≤ 40px（在现有代码上失败） |
| 注册须同意协议 / 未勾选时提交注册 | 组件 + 端到端 | `RegisterForm.test.tsx`：提示在勾选行内、说明文字之后、只出现一次，`registerAction` 未调用；`e2e/register.spec.ts`：提示位于复选框与「注册并登录」按钮之间 |
| 注册须同意协议 / 勾选框错误态的外观 | 端到端 | `e2e/register.spec.ts`：浅色与深色（`emulateMedia`）下读勾选行的边框颜色与提示文字颜色，与规格给出的色值一致 |
| 注册须同意协议 / 勾选后错误态与提示消失 | 组件 | `RegisterForm.test.tsx`：点击复选框后提示消失、`aria-invalid` 消失、`sendCodeAction` 仍未调用 |
| 注册须同意协议 / 先后点击两个按钮时提示只在最后一处 | 组件 | `RegisterForm.test.tsx`：先点「获取验证码」再点「注册并登录」，提示只在勾选行内、只出现一次 |
| 注册须同意协议 / 注册成功后记录协议版本、记录失败不影响注册 | 单元 + 端到端 | 既有用例不变（`consent.test.ts`、`register.test.ts`、`e2e/register.spec.ts`），随 `make check` 与 `make e2e` 通过 |
| 协议提示在小屏上可见 / 手机视口下请求验证码的提示可见 | 端到端 | `e2e/register.spec.ts`：`viewport: 375 × 480`，先断言点击前复选框下边缘在视口之外，点击后 `toBeInViewport({ ratio: 1 })` 同时断言提示与复选框 |
| 协议提示在小屏上可见 / 手机视口下提交注册时复选框可见 | 端到端 | `e2e/register.spec.ts`：同视口，页面滚到底后点「注册并登录」，提示与复选框都在视口内 |
| 协议提示在小屏上可见 / 减少动效偏好下滚动不带动画 | 组件 + 端到端 | `RegisterForm.test.tsx`：桩 `matchMedia` 为 reduce 时 `scrollIntoView` 的 `behavior` 为 `'auto'`、`block` 为 `'nearest'`，否则为 `'smooth'`；`e2e/register.spec.ts`：`emulateMedia({ reducedMotion: 'reduce' })`，点击后连读两次 `scrollY`（间隔 500ms），首次大于 0 且两次相同 |
| 协议提示在小屏上可见 / 320px 宽度下错误态没有横向滚动条 | 端到端 | `e2e/responsive.spec.ts`：320px 视口点击「获取验证码」后 `scrollWidth ≤ clientWidth` |
| 协议提示可被读屏读到 / 提示被读屏朗读并关联到复选框 | 组件 + 端到端 | `RegisterForm.test.tsx`：`getByRole('alert')` 文本正确，复选框 `aria-describedby` 指向的元素文本为同一句；`e2e/register.spec.ts`：`main` 内只有一个 alert |
| 协议提示可被读屏读到 / 只用键盘处理未勾选的提示 | 端到端 | `e2e/keyboard.spec.ts`：既有「Enter 后焦点到复选框」用例补上「空格后提示消失、三次 Tab 依次是两个协议链接与提交按钮」 |
| 协议提示可被读屏读到 / 浅色外观下、深色外观下错误态的对比度 | 端到端 | `e2e/a11y.spec.ts`：沿用 `assertAxe`，在 `/register` 点击「获取验证码」后各扫一次浅色与深色 |

## Open Questions

无。iOS Safari 真机复测由 owner 在 verify 阶段的 Human Acceptance 完成（D8），不影响规格、方案与任务拆分。
