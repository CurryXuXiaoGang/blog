# Design

## Context

动机见 proposal.md。事实（2026-12-23 只读核对「我的秘书」本地工作区，没有调用线上服务）：

- 「我的秘书」commit 0d049a2（PR #78，2026-12-21）起，`POST /api/auth/register` 的请求体多了必填的 `nickname`：先由 `RegisterDto` 的 `@IsProfileName()` 校验，不合格时 NestJS 的 `ValidationPipe` 返回 400，`message` 按 NestJS 默认行为是**数组**（只读代码推断，未对线上服务实测），内容为 `user.nameInvalid`（中文「名字需要 1 到 20 个字符，不能包含换行」，英文「Names must be 1 to 20 characters and can't contain line breaks」）；没有全局异常过滤器改写它。通过 DTO 后，服务里 `parseProfileName` 再校验一次，失败抛字符串 `message` 的 400。服务端顺序：昵称（DTO）→ 密码规则 → 验证码。
- `parseProfileName`：`trim()` 后按 Unicode 码点计数 1 至 20，且不含 `\p{Cc}`（含换行、制表、DEL、C1 控制符）、`\p{Zl}`、`\p{Zp}`；合格返回去掉首尾空白的名字，不截断。
- App 注册页（`register_page.dart`）：输入框顺序为邮箱（带发送验证码按钮）、验证码、昵称、密码；昵称框只有标签「昵称」，没有占位文字和提示；提交时校验顺序为同意协议、邮箱、验证码、昵称、密码；昵称问题的文案为「请输入昵称」「昵称最多 20 个字符」「昵称不能包含换行」（`app_zh.arb`），判断顺序为空、含禁用字符、超长。「获取验证码」只要求勾选协议与邮箱格式。
- 博客现状：`RegisterForm` 有邮箱、验证码（含「获取验证码」）、密码、协议勾选；`validateRegister` 的顺序是协议、邮箱、验证码、密码；`registerAction` 调 `api.register({ email, code, password })`；`normalizeError` 把 400 的数组消息压成通用文案「请检查输入内容是否完整、格式是否正确」，因此服务端的昵称错误目前不会被看到；测试替身 `register` 用邮箱前缀当昵称、不看请求里的昵称。
- 协议核对（D8）：协议页与注册时记录的协议版本都取自认证服务的实时响应，博客代码没有写死版本号。

## Goals / Non-Goals

**Goals:**
- 注册请求带上合格的昵称，线上注册恢复可用。
- 站点前端的昵称校验与服务端 `parseProfileName` 判定一致，顺序与文案对齐 App。
- 测试替身与真实服务一样要求昵称，使缺昵称的回归能被测试发现。

**Non-Goals:**
- 不改登录、账号页、协议页、退出与注销；不做修改昵称；不在博客保存昵称。
- 不在测试里访问线上认证服务（arch.md §2）；不动 mysecretary 与其他 change。

## Decisions

G1（2026-12-23）：owner 在 Orca item「博客上线前准备」上看过规划汇报后答复：D6 的昵称错误文案要「页面自己的：昵称需要 1 到 20 个字符，不能包含换行」；「其余决定都接受，提交 G1 并开始实现吗? → 全部接受，开始实现」。因此 D1 至 D9 的来源都是「人确认（owner 2026-12-23）」；规划时由 Agent 自定、被 owner 接受的细节，在各条里注明。没有偏离基线。

- **D1 昵称输入框放在验证码与密码之间，标签「昵称」，不加占位文字与提示文字，`autoComplete="nickname"`，不设 `maxLength`** —— 备选：(a) 放在密码之后；(b) 加「1 至 20 个字符」提示；(c) 设 `maxLength=20` —— 理由：与 App 的位置、标签一致，App 也没有提示；超长靠提交时的提示说明，不用 `maxLength` 是因为粘贴超长内容会被静默截断，用户看不到发生了什么 —— 来源：人确认（owner 2026-12-23）；位置与标签来自任务指令「位置、标签、提示、错误文案与 App 尽量一致」，无提示、`autoComplete`、不设 `maxLength` 是规划时 Agent 自定、owner 接受 —— 依据：docs/baseline/design.md §5 输入框（显式 label）、§7 表单。
- **D2 校验规则与 `parseProfileName` 逐条一致：`trim()`、按 Unicode 码点计数（`[...s].length`）1 至 20、禁用 `\p{Cc}\p{Zl}\p{Zp}`；请求里发送去掉首尾空白后的昵称** —— 备选：(a) 按 UTF-16 长度计数；(b) 照 App 的 Dart 实现（Dart 的 `trim` 与 JavaScript 的在 U+0085 等个别字符上结果不同）；(c) 只做长度、不做字符检查 —— 理由：服务端是 JavaScript，以它为真相源最不容易出现「前端放行、服务端拒绝」；按码点计数才能让 20 个表情通过 —— 来源：人确认（owner 2026-12-23）；规则一致来自任务指令，取 JavaScript 语义与码点计数是规划时 Agent 自定、owner 接受 —— 依据：arch.md §4 TypeScript（无直接的校验规则条款）。
- **D3 校验顺序：协议 → 邮箱 → 验证码 → 昵称 → 密码；昵称内部先判空、再判禁用字符、最后判超长；「获取验证码」不检查昵称** —— 备选：昵称放在密码之后检查 —— 理由：与 App 的 `_submitError` 和页面上的输入框顺序一致，用户从上往下改；服务端的顺序（昵称先于密码与验证码）只影响真实服务返回哪条错误，页面检查先拦住 —— 来源：人确认（owner 2026-12-23；输入框位置由 D1 决定，顺序随之确定，规划时为 Agent 自定、owner 接受） —— 依据：docs/baseline/design.md §7 键盘与表单。
- **D4 昵称提示文案直接取自 App：「请输入昵称」「昵称最多 20 个字符」「昵称不能包含换行」** —— 备选：自拟更贴切的文案（例如把含制表符的情形另写一条） —— 理由：任务要求文案与 App 一致；制表符等控制字符也提示「换行」是 App 的既有表现，输入框里几乎输入不了它们 —— 来源：人确认（owner 2026-12-23；任务指令） —— 依据：docs/baseline/design.md §9 文案。
- **D5 昵称校验放在 `features/account/validation.ts`，`validateRegister` 增加 `nickname` 并返回 `field: 'nickname'`；`registerAction` 在服务端再校验一次并只发送去掉首尾空白的昵称；`AuthApi.register` 的入参增加 `nickname`** —— 备选：在表单组件里写校验 —— 理由：沿用现有模式（表单与 Server Action 共用同一个校验函数），Server Action 是信任边界，不能只靠页面检查；认证客户端是手写的，直接扩展入参类型 —— 来源：人确认（owner 2026-12-23；规划时为 Agent 自定、owner 接受） —— 依据：arch.md §3 前端结构（`features/<capability>/`、认证客户端手写）、§7 站点只做界面与会话。
- **D6 就地显示服务端的昵称错误，显示页面自己的文案：`normalizeError` 在注册操作收到 400、且消息（字符串，或数组中任一条）等于认证服务的昵称不合格文案（中文与英文各一条，只用来识别）时，返回 `ApiError`：`field: 'nickname'`，`message` 为页面自己的文案「昵称需要 1 到 20 个字符，不能包含换行」；`registerAction` 透传 `field` 与 `message`；`RegisterForm` 把带 `nickname` 的失败显示在昵称框下、聚焦昵称框、保留所有输入；其他失败仍显示在表单上方。框下不显示服务端原文（原文用的是「名字」，与页面标签「昵称」用词不同）** —— 备选：(a) 注册返回 400 且消息为数组就一律挂在昵称框下（email 超 320 字符等其他数组消息会被误挂）；(b) 框下显示服务端原文「名字需要 1 到 20 个字符，不能包含换行」；(c) 不识别，维持通用文案 —— 理由：只认已知文案，认不出时降级为现有通用提示，不会把别的错误挂错地方；页面文案与标签、App 的术语一致，服务端改措辞也不会影响页面显示 —— 来源：人确认（owner 2026-12-23：「服务端的昵称错误，昵称框下显示哪种文案? → 页面自己的：昵称需要 1 到 20 个字符，不能包含换行」）；显示位置来自任务指令「服务端 400 的昵称错误要就地显示在昵称框下」，识别方式是规划时 Agent 自定、owner 接受 —— 依据：docs/baseline/design.md §6 错误、§9 文案（术语统一），prod.md BR-10（失败时用户能看到发生了什么）。
- **D7 测试替身要求 `nickname`，用自己的实现按真实服务规则校验（不引用站点的校验函数）：顺序为昵称 → 密码 → 验证码；昵称不合格返回 400，`message` 为数组 `["名字需要 1 到 20 个字符，不能包含换行"]`；账号昵称取自请求（去掉首尾空白），不再取邮箱前缀** —— 备选：(a) 替身直接复用 `validateNickname`；(b) 沿用邮箱前缀、只在请求缺昵称时返回 400 —— 理由：复用会让前端写错的规则同时被替身接受，测试失去意义，替身里的密码规则同样是独立副本；数组形态与服务端顺序照搬真实行为，才能测到 D6 的识别 —— 来源：人确认（owner 2026-12-23）；同步替身来自任务指令第 3 项，独立实现、数组形态、顺序是规划时 Agent 自定、owner 接受 —— 依据：arch.md §2（外部服务用假实现）、§5 可追溯。
- **D8 协议升到 V2.1 不影响博客，本 change 不改协议页、不改同意记录** —— 备选：在注册页加昵称用途说明、或在测试里断言新版本号 —— 理由：核对结果：(1) 协议页的版本号与正文来自 `/legal/terms`、`/legal/privacy` 的响应，注册时记录的版本来自 `/legal/version`，站点代码与测试替身以外没有写死版本（测试里的「2026-12-03」是替身数据）；(2) V2.1（2026-12-22）改的是隐私政策与用户协议里关于昵称与秘书名字的文字，正文是 HTML，站点用白名单消毒后展示；核对四份种子 HTML，除头部的 `style`（随 `head` 一起被丢弃）外，没有 `div`、`span`、`h4` 等白名单以外的常见标签，`h1` 被转成 `h2`，展示不受影响；(3) 同意记录请求体仍只有 `version`，认证服务仍以中文版用户协议的版本校验；(4) 只读参考的工作区里生效版本已是 2026-12-23（其测试称 V2.2），站点同样是动态读取。线上实际生效的版本没有查证 —— 来源：人确认（owner 2026-12-23；任务要求核对并写清楚，结论是规划时 Agent 自定、owner 接受） —— 依据：prod.md BR-10（外部集成的失败与变化不应拖垮站点）。
- **D9 同步 deploy/README.md 账号流程第 2 步：补上「昵称」** —— 备选：不改文档 —— 理由：这是发布后人工冒烟的操作步骤，按旧步骤做会因缺昵称而注册失败；该行不在 `deploy/tests/run.sh` 钉住的内容里，改它不需要改测试 —— 来源：人确认（owner 2026-12-23；规划时为 Agent 自定、owner 接受） —— 依据：arch.md §8 发布。
- **D10 禁用字符（`\p{Cc}\p{Zl}\p{Zp}`）的检查对象是 `trim()` 之后的值，规格场景「昵称既含换行又超长时提示换行」里的 U+2028 从昵称末尾改到第 10 与第 11 个汉字之间，并新增「两端的 U+2028 合格」用例** —— 备选：(a) 对未修剪的原始值做检查，保留原规划用例「21 个汉字 + 末尾 U+2028 → 提示换行」；(b) 把规划用例改成不含 U+2028 的另一种换行 —— 理由：JavaScript 的 `trim()` 会去掉两端的 U+2028 与 U+2029，服务端 `parseProfileName` 先 `trim()` 再检查，所以「小艾 + 末尾 U+2028」在服务端合格；(a) 会让页面比服务端更严，违反 D2「以服务端为真相源、不出现前端拒绝而服务端放行的差异」；规格场景只澄清了 U+2028 的位置，行为意图（换行提示优先于超长提示）没变。这条是实现期间对已批准规格文字的一处修改，补记于此（verify 第 1 次的 W1）。提交：`5207ce0`（规格与 plan 的文字）、`d105d89`（代码）—— 来源：Agent 自定，owner 2026-12-23 接受（Orca item「博客上线前准备」上答复「W1、S2 补文档」）—— 依据：与 D2 相同（arch.md §4 TypeScript 没有直接的校验规则条款）。
- **D11 注册的服务端动作对缺失或非字符串的昵称、邮箱按空值处理，不抛异常：`validateNickname` 与 `isValidEmail` 的参数类型改为 `unknown`，不是字符串就当作空值（昵称 → 「请输入昵称」，邮箱 → 不合格 → 「请输入正确的邮箱地址」），不改密码与验证码的检查** —— 备选：(a) 维持现状，缺字段时抛 `TypeError`、访客得到 500；(b) 只修昵称，邮箱沿用既有行为；(c) 在 `registerAction` 入口增加入参结构校验（需要引入校验库）；(d) 连密码一起修（`validateRegister` 里 `input.password.length` 对缺失的密码同样会抛错）—— 理由：`registerAction` 是信任边界（D5），入参不受类型保护；最现实的触发是访客在发布前打开了没有昵称框的旧注册页、发布后提交，此时应看到「请输入昵称」而不是 500，与服务端 `parseProfileName` 对非字符串返回 `null` 的行为一致；`isValidEmail` 是同一个文件里同一种写法，且同样被 `validateRegister`、`validateLogin`、`sendCodeAction` 用到，一并修掉不增加复杂度；验证码的正则对缺失值本来就返回不合格；(d) 不做：旧注册页和新注册页都一直发送密码，没有现实的触发，owner 也没有要求 —— 来源：昵称：人确认（owner 2026-12-23：「S1 也修（缺昵称当空值处理）」）；邮箱同样处理：来自协调者按 owner 答复转达的任务指令；不改密码、新增的测试范围与 `unknown` 的类型写法：Agent 自定 —— 依据：design.md D5（信任边界）、arch.md §4 TypeScript（`unknown` 而非 `any`）。测试：`validation.test.ts`「注册输入校验 / 缺失或非字符串的字段按空值处理」、`actions/register.test.ts`「注册输入校验 / 请求里缺昵称或昵称不是字符串」。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §1 技术栈与版本 | 不新增依赖，不升级任何包 | 否 |
| arch.md §2 绿灯 = `make check`；`make e2e` | 在最终树上跑，证据写入 verification.md；测试不访问线上认证服务 | 否 |
| arch.md §3 前端结构与依赖规则 | 校验与动作改在 `features/account/`，认证客户端改在手写的 `lib/auth-api/`，`components/form/TextField` 原样复用，`components` 不导入 `features` | 否 |
| arch.md §3 接口约定、OpenAPI | 博客后端不变，`make api-contract` 无差异；只改对认证服务的请求体 | 否 |
| arch.md §4 TypeScript | strict、无 `any`；注释只写为什么（例如为什么按码点计数） | 否 |
| arch.md §4 日志与脱敏（BR-9） | 注册相关日志现状只记录操作名与状态，新代码不新增日志，昵称与请求体都不写日志 | 否 |
| arch.md §5 测试分层与可追溯 | 见 Test Strategy，测试名含 Requirement 与 Scenario 名 | 否 |
| arch.md §7 账号与会话 | 令牌与会话 Cookie 处理不变，来源校验（跨站写请求）不变，昵称不是凭据 | 否 |
| arch.md §8 发布与回滚 | 合并后由 owner 按既有流程重发站点；回滚用旧镜像 | 否 |
| arch.md §9 工具链排除目录 | 不新增目录与工具 | 否 |
| arch.md §10 影响清单追加项 | 见 proposal.md Impact：无迁移、无基础设施与成本变化、无新增依赖 | 否 |
| docs/baseline/design.md §2 令牌 | 不写新样式，沿用 `TextField` 现有样式与令牌，`no-hardcoded-values` 契约测试继续通过 | 否 |
| docs/baseline/design.md §5 输入框 | 带边框、显式 label、错误信息与控件关联（`aria-describedby`、`aria-invalid`） | 否 |
| docs/baseline/design.md §6 错误、§7 表单 | 就地提示，已输入内容保留；错误出现时焦点移到该输入框，读屏读到关联的错误描述；只用键盘可完成 | 否 |
| docs/baseline/design.md §9 文案 | 文案取自 App；数字与汉字间已有空格；术语统一为「昵称」，服务端原文里的「名字」不显示（D6） | 否 |
| prod.md §4 BR-8、BR-9 | 昵称由「我的秘书」保存，博客不存；注销账号入口已有（`add-account-deletion`）；注册只多收集必要的昵称 | 否 |
| prod.md §4 BR-10 | 认证服务拒绝或不可用时，用户看到原因并可重试，输入保留（见 Test Strategy） | 否 |
| prod.md §8 AC-1、AC-2、AC-4、AC-5、AC-6 | 不适用：注册页不展示内容、不受登录保护、没有成本、博客不保存个人数据、不是列表页 | 不适用 |
| prod.md §8 AC-3 | 适用：见需求「认证服务异常时的表现」「认证服务拒绝昵称时就地提示」，Scenario 写明提示、输入保留与可重试 | 否 |

## Risks / Trade-offs

- [服务端昵称规则将来变化（例如上限改成 30），站点会提前拦截或放过] → 前后端规则同源于 `parseProfileName`，改规则时要同步站点；放过的情形由 D6 兜底（服务端 400 就地显示）；提前拦截没有兜底，靠 `account` 规格与本 change 的校验测试暴露。测试不访问线上服务，无法自动发现漂移，上线后用一次性测试邮箱做一次手工冒烟（deploy/README.md 账号流程）。
- [D6 靠文案匹配识别昵称错误，服务端改了文案就认不出] → 降级为现有通用提示「请检查输入内容是否完整、格式是否正确」，输入保留，不会误挂到别的输入框；中英文两条都认，因为站点不发 Accept-Language，当前只会拿到中文。
- [页面检查与服务端的 `trim()` 在个别空白字符（如 U+0085）上与 App 的 Dart 实现不同] → 站点与服务端同为 JavaScript，行为一致，以服务端为准。
- [制表符等控制字符的提示写「换行」，不够准确] → 与 App 一致，D4 已接受。
- [表单多一个输入框，320px 下更长] → 复用同一组件，宽度由现有样式控制；e2e 的 responsive 与 a11y 用例已覆盖 /register。

## Migration Plan

博客对外 URL、后端 OpenAPI 无变化；对认证服务的注册请求多一个字段，认证服务自 2026-12-21 起已要求它，所以发布顺序没有约束。合并后线上注册才会恢复，发布由 owner 决定，不在本 change 内执行。回滚：`deploy/rollback.sh <标签>` 回到旧镜像（回到旧镜像等于注册继续失败，与现状相同，没有额外副作用）。

## Test Strategy

按 arch.md §5 的测试分层：「前端单元与组件」是同目录的 Vitest（含用真实 HTTP 测试替身的 Server Action 测试）；「端到端」是 `apps/web/e2e/` 的 Playwright（`make e2e`）。所有用例都用测试替身，不访问线上认证服务。

| Scenario | 测试层 | 证明方式 |
|---|---|---|
| 邮箱验证码注册并自动登录 / 注册成功并自动登录 | 单元 + 端到端 | `register.test.ts`：动作带昵称、写两个 Cookie、`redirect('/')`；`e2e/register.spec.ts`：填昵称「小艾」注册后 `/account` 显示「小艾」 |
| 邮箱验证码注册并自动登录 / 昵称首尾空白被去掉 | 单元 + 端到端 | `register.test.ts`：替身收到的注册请求 `nickname` 为「小艾」；`e2e/register.spec.ts` 同场景 |
| 邮箱验证码注册并自动登录 / 昵称输入框位于验证码与密码之间 | 组件 | `RegisterForm.test.tsx`：输入框 DOM 顺序为邮箱、验证码、昵称、密码，标签可见，没有提示文字；Tab 顺序用例同步更新 |
| 邮箱验证码注册并自动登录 / 验证码错误时不创建账号 | 单元 + 端到端 | `register.test.ts`、`e2e/register.spec.ts`：提示在表单上方，四个输入框保留，昵称框下没有提示 |
| 发送注册验证码 / 昵称为空不影响获取验证码 | 组件 | `RegisterForm.test.tsx`：昵称为空时点击「获取验证码」，`sendCodeAction` 被调用，昵称框无提示 |
| 发送注册验证码 / 邮件发送失败时可立即重试 | 组件 | `RegisterForm.test.tsx`：既有用例补上昵称保留的断言；其余四个 Scenario 的既有用例不变 |
| 注册输入校验 / 昵称为空、昵称只有空格、昵称超过 20 个字符、恰好 20 个字符、表情按一个字符计算、昵称含换行类字符、昵称既含换行又超长、昵称先于密码检查 | 单元 + 组件 + 端到端 | `validation.test.ts`：表驱动覆盖全部边界（20 个汉字通过、21 个汉字不通过、20 个「😀」通过、U+2028、`\n`、顺序）；`RegisterForm.test.tsx`：提示挂在昵称框下、焦点与 `aria-invalid`；`e2e/register.spec.ts`：昵称为空的提示与焦点，20 个表情注册成功；`register.test.ts`：动作端同样拒绝 |
| 注册输入校验 / 密码三条与验证码、邮箱、多个问题 | 单元 + 组件 | `validation.test.ts`、`RegisterForm.test.tsx`：既有用例补上合格的昵称；「多个问题只提示第一个」补上昵称留空 |
| 注册须同意协议 / 未勾选时提交注册 | 单元 + 组件 | 只改了 Scenario 文字（前提补上「昵称」，verify 第 1 次的 S2），行为不变：`register.test.ts`、`RegisterForm.test.tsx` 的既有用例 |
| 注册的服务端动作对缺失或非字符串的字段按空值处理（非 Scenario，D11） | 单元 | `validation.test.ts`：`validateNickname` 与 `isValidEmail` 对 `undefined`、`null`、数字、数组、对象不抛异常，`validateRegister` 缺昵称得 `field: nickname`、缺邮箱得 `field: email`，`validateLogin` 缺邮箱得邮箱提示；`register.test.ts`：动作收到缺 `nickname`、`nickname` 为数字、缺 `email` 都返回对应的 `field` 与提示，替身没有收到请求；「昵称框下显示」由既有的 `RegisterForm.test.tsx`「认证服务拒绝昵称时就地提示」（动作返回 `field: 'nickname'` → 框下显示并聚焦）接上 |
| 认证服务异常时的表现 / 注册时认证服务返回服务端错误 | 单元 + 组件 | `register.test.ts`（替身 500）；`RegisterForm.test.tsx`：失败后四个输入框保留 |
| 认证服务拒绝昵称时就地提示 / 昵称被认证服务拒绝 | 单元 + 组件 + 端到端 | `errors.test.ts`：数组、字符串、英文三种形态都识别为昵称错误且 `message` 是页面自己的文案「昵称需要 1 到 20 个字符，不能包含换行」，其他 400 不识别；`register.test.ts`：替身 400 数组 → 动作返回 `field: 'nickname'` 与该文案；`RegisterForm.test.tsx`：该文案显示在昵称框下并聚焦；`e2e/register.spec.ts`：`stub.failNext('register', …)` 注入，页面里看不到「名字」二字 |
| 认证服务拒绝昵称时就地提示 / 改正昵称后重新提交 | 端到端 | `e2e/register.spec.ts`：注入一次 400 后改昵称重提，成功并显示新昵称 |
| 认证服务拒绝昵称时就地提示 / 其他原因的 400 不显示在昵称框下 | 单元 + 组件 | `errors.test.ts`、`register.test.ts`、`RegisterForm.test.tsx`：「验证码错误或已过期」只在表单上方 |
| 测试替身（非 Scenario） | 单元 | `server.test.ts`：缺昵称、空昵称、21 个汉字、含 U+2028 都返回 400 数组；合格昵称注册后账号昵称等于去掉首尾空白的请求值；顺序为昵称先于密码；`cli.test.ts` 的冒烟请求带昵称 |
| 全站其他注册用例（非 Scenario） | 端到端 | `login.spec.ts`、`credentials.spec.ts`、`rate-limit-headers.spec.ts`、`keyboard.spec.ts` 里填写注册表单的步骤补上昵称，并随 `make e2e` 通过 |

## Open Questions

无。
