# Design

动机与范围见 proposal.md；行为见 specs/site-shell/spec.md。本文件是 change 级技术设计，不是 docs/baseline/design.md（设计基线）；两者同名时一律写完整路径。

## Context

**站点现状**（`chore-bootstrap-site` 已落地，2026-12-18）：`apps/web/src/styles/tokens.css` 是令牌唯一真源，取自 open-design 的 x-ai，只有一个 `:root`（暗色）；`apps/web/src/app/globals.css`、`apps/web/src/components/SiteHeader.module.css` 只引用令牌；页面只有首页与页眉。两个契约测试守着令牌：`src/styles/tokens.test.ts`（令牌齐全、对比度、rem）与 `src/styles/no-hardcoded-values.test.ts`（不写死色值与像素字号、链接不去下划线）；`src/styles/contrast.ts` 的 `readTokens` 只解析第一个 `:root` 块。

**风格来源**：「我的秘书」App 的 `frontend/lib/theme/app_theme.dart`（只读参考，不改）。owner 已看过并认可按它画的示意图（2026-12-19）。App 给出：浅色与深色两套色值、字号阶梯 32/20/17/15/13/11、圆角 8/12/20/999、零阴影、输入框填充卡片色并带边框、聚焦时主色 1.5px 边框、主按钮高 52px。App 没有的（网页正文、链接、焦点环、悬停态、对比度不达标处的替代色）由本文件的 Agent 自定决定补齐。

**与进行中的 change 的关系**：`add-account-registration-login` 的 D14「只做暗色，不补亮色令牌」（含对基线 §2.5 的偏离批准）在本 change 合并后过时；owner 已决定该 change 之后再同步，本 change 不改它。它的 plan 只引用了 `border-input` 一个令牌名，本 change 保留该名。

## Goals / Non-Goals

**Goals:**
- 令牌、全局样式、页眉换成 App 的风格，浅色与深色两套，纯 CSS 跟随系统。
- 不低于 WCAG 2.2 AA：文字 ≥ 4.5:1，控件边界与焦点 ≥ 3:1，正文内链接有非颜色的区分。
- docs/baseline/design.md 与 `tokens.css` 一致，x-ai 的出处与相关遗留项清理干净。

**Non-Goals:**
- 不做手动主题切换、不记住选择、不加主题相关脚本。
- 不新增页面或组件（按钮、输入框、卡片的样式只写进基线并备好令牌，由用到它们的 change 实现）。
- 不调整页面布局（页眉与首页内容的对齐、容器、边距）；不改 mysecretary、arch.md、其他 change；prod.md 只改 §3 `site-shell` 说明里的一处措辞（D3）。

## Decisions

owner 已于 2026-12-19 在 Orca 确认全部决定：D1、D2 是 owner 自己的决定；D3–D17 是 Agent 提出的方案，owner 逐条接受（含 D6、D7 的无障碍取值与六处基线改动，以及 D3 里 prod.md 的措辞改动）。来源写「人确认（owner，2026-12-19，Orca；方案由 Agent 提出）」的，就是这一类。

D18–D23 是 apply 阶段 Agent 自定的决定，第 1 次 verify 指出它们没有写进本文件；owner 于 2026-12-20 在 Orca（item「博客前端换风格」）接受，来源写「Agent 自定，owner 2026-12-20 接受」。D24 是 verify 之后修复阶段 Agent 自定的口径，owner 于 2026-12-20 在 Orca 接受，来源写「Agent 自定，owner 2026-12-20 接受」。D8、D11、D12 里 App 没有对应项的新令牌（`focus-ring`、`accent-hover`、`accent-active`、深色 `fg-reading` #E3E6EA），owner 于 2026-12-20 再次确认接受，见各条来源。

**D1 风格取「我的秘书」App 的 app_theme.dart，替换 x-ai** —— 备选：保留 x-ai 只补浅色；在 x-ai 上微调 —— 理由：owner 要求网站与 App 风格一致，并已认可示意图 —— 来源：人确认（owner，2026-12-19，Orca）—— 依据：推翻 docs/baseline/design.md「已确认的默认值」（2026-12-11）里的 x-ai 与暗色默认；基线随本 change 同一分支改写，由 owner 评审（sdd-standard §1、workflow.md §4「修改基线」）。

**D2 外观跟随系统，纯 CSS，不提供切换入口，不记住选择** —— 备选：三态切换（暗色 / 亮色 / 跟随系统，基线 §2.5 原计划）；`data-theme` 加 localStorage —— 理由：owner 要求「浅色与深色跟随系统，和 App 一样」；纯 CSS 首屏没有闪烁、没有脚本，不占首屏 JS 预算 —— 来源：人确认（owner，2026-12-19，Orca）—— 依据：design.md §1「快」、arch.md §6。原 §2.5 的切换计划作废，日后要切换另开 change。

**D3 capability 取 `site-shell`，新建** —— 备选：`site-theme` 或 `site-appearance`（都不在 prod.md §3 能力地图，须同一 PR 改地图）；挂到 `account`（语义不符）—— 理由：prod.md §3 把「站点外壳：导航、页脚、主题切换、404 与错误页」列为 `site-shell`，外观规则放在这里，日后导航、页脚、404 的需求加进同一能力 —— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出） —— 依据：prod.md §3 命名规则。副作用：地图说明里的「主题切换」与 D2（没有切换入口）不一致，owner 同意改成「主题（跟随系统）」，本 change 同步改 prod.md §3 这一处措辞（tasks.md 1.2），其余不动。

**D4 令牌名沿用基线 §2.2，只换取值；契约增删如下** —— 备选：改名对齐 App（`surface-warm`→`surface-subtle`、`meta`→`disabled`）—— 理由：改名牵动测试、基线引用和进行中的 change，收益只是名字，映射写进基线即可 —— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出） —— 依据：design.md §2.1。
- 对应关系：`bg`=background，`surface`=card，`surface-warm`=subtle（语义是次级底色，名称沿用），`border`=border，`fg`=textPrimary，`fg-2`=textSecondary，`muted`=textWeak，`meta`=disabled（仅限禁用状态），`accent`=primary，`accent-on`=onPrimary，`accent-soft`=primarySoft，`success`/`warn`/`danger` 与其 `*-soft` 同名。
- 新增或纳入契约：`accent-hover`、`accent-active`（文件里原本就有，但不在 §2.2）、`accent-text`、`accent-soft`、`success-soft`、`warn-soft`、`danger-soft`、`leading-snug`（1.3，App 的 title 与 heading）、`control-height`（3.25rem，见 D13）。
- 删除：`font-display`（标题不再用等宽，站名与标题直接用 `font-body`）、`text-3xl`、`text-4xl`、`--tracking-display`、`--elev-flat`、`--elev-ring`、`--elev-raised`（零阴影，没有用处）。
- `text-*`：`xs` 11px、`sm` 13px、`base` 15px、`lg` 17px、`xl` 20px、`2xl` 32px，另保留 `text-reading` 17px；一律 rem。
- `radius-*`：`sm` 8px、`md` 12px、`lg` 20px、`pill` 999px（按钮、输入框、卡片用 `md`，对话框用 `lg`，小标签用 `sm`）。`font-mono` 去掉 GeistMono，只留系统等宽栈。

**D5 令牌取值**（App 色值原样采用，例外见 D6–D12；对比度为最差底色上的实测，2026-12-19 按 `contrast.ts` 同一公式计算）—— 来源：App 色值为人确认（owner 认可示意图），例外为人确认（owner，2026-12-19，Orca；方案由 Agent 提出）—— 依据：design.md §2.4。

| 令牌 | 浅色 | 深色 | 来源 |
|---|---|---|---|
| `bg` | #F7F8F8 | #0F1011 | App |
| `surface` | #FFFFFF | #191A1B | App |
| `surface-warm` | #F3F4F5 | #232427 | App |
| `fg` | #0F1011 | #F7F8F8 | App |
| `fg-reading` | #0F1011 | #E3E6EA | D11 |
| `fg-2` | #5B6068 | #D0D6E0 | App |
| `muted` | #6B7078 | #8A8F98 | App |
| `meta`（仅禁用） | #B4B8BF | #62666D | App |
| `border`（装饰） | #E6E6E6 | #23252A | App |
| `border-input` | #80868F | #70757D | D7 |
| `accent` | #4F6AF0 | #8296F7 | App |
| `accent-on` | #FFFFFF | #0F1011 | App |
| `accent-hover` | #4259D8 | #94A5FA | D12 |
| `accent-active` | #3B50C8 | #A4B3FB | D12 |
| `accent-text` | #3F57D4 | #8296F7 | D6 |
| `accent-soft` | rgba(79, 106, 240, 0.1) | rgba(130, 150, 247, 0.16) | App |
| `success` / `warn` / `danger` | #10B981 / #F59E0B / #EF4444 | #34D399 / #FBBF24 / #F87171 | App |
| `success-text` | #047857 | #34D399 | D6 |
| `warn-text` | #92400E | #FBBF24 | D6 |
| `danger-text` | #B91C1C | #F87171 | D6 |
| `success-soft` / `warn-soft` / `danger-soft` | rgba(16, 185, 129, 0.1) / rgba(245, 158, 11, 0.1) / rgba(239, 68, 68, 0.1) | rgba(52, 211, 153, 0.16) / rgba(251, 191, 36, 0.16) / rgba(248, 113, 113, 0.16) | App |
| `focus-ring` | 2px solid #4F6AF0 | 2px solid #8296F7 | D8 |

对比度契约（浅色 / 深色，最差底色上的实测）：
- 文字 ≥ 4.5，底色取 `bg`、`surface`、`surface-warm`：`fg` 17.30 / 14.59，`fg-reading` 17.30 / 12.40，`fg-2` 5.75 / 10.63，`muted` 4.53 / 4.78，`accent-text` 5.41 / 5.66，`success-text` 4.98 / 8.07，`warn-text` 6.44 / 9.30，`danger-text` 5.88 / 5.61。
- 淡色底上的文字 ≥ 4.5（`*-soft` 只铺在 `bg` 与 `surface` 上）：`success-text`、`warn-text`、`danger-text` 在各自淡色底上 4.71 / 6.61、6.20 / 7.34、5.36 / 4.96；`fg`、`fg-2`、`accent-text` 在 `accent-soft` 上（铺在 `surface`）16.79 / 12.69、5.58 / 9.24、5.25 / 4.92。
- 主按钮文字 `accent-on` 在 `accent` / `accent-hover` / `accent-active` 上：4.51 / 6.94、5.75 / 8.18、6.63 / 9.45。
- 非文字 ≥ 3，底色取 `bg`、`surface`、`surface-warm`：`border-input` 3.33 / 3.35，`accent`（按钮边界与焦点环）4.10 / 5.66，`danger`（错误边框）3.42 / 5.61。
- 底色集合由原来的四种（含白 8% 悬停底）改为三种加专项组合；悬停底色取 `surface-warm`，所以不再单列（人确认，owner，2026-12-19；方案由 Agent 提出）。

**D6 浅色下作文字用的颜色比 App 深一档：`accent-text`、`success-text`、`warn-text`、`danger-text`；按钮与图标的填充仍用 App 原色** —— 备选：直接把 App 的 primary、success、warning、danger 当文字色（浅色下对比度 2.0–4.2，不达 4.5）；把 `accent` 本身加深（按钮就与 App 不一致）—— 理由：文字要 ≥ 4.5；填充色保持 App 原样，按钮外观与 App 一致。深色下 App 色值本身达标，文字令牌与原色相同。`success`、`warn`、`danger` 原色只用于装饰性色块与错误边框（`danger` ≥ 3），承载信息的图标与文字一律用 `*-text` —— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出） —— 依据：design.md §2.3、§2.4、§7；WCAG 1.4.3、1.4.11。

**D7 `border-input` 比 App 的输入框边框深（浅色 #80868F，深色 #70757D）** —— 备选：与 App 一致，输入框用 `border`（#E6E6E6 / #23252A，对比度 1.1–1.3，边界难辨，不满足 3:1）；用 App 的 borderStrong（#D0D6E0 / #34343A，约 1.5 与 1.3，同样不满足）—— 理由：基线 §2.3 已要求输入框边界 ≥ 3:1，owner 本次要求保留可访问性约束。视觉上输入框与次要按钮的描边会比示意图深一档，是本 change 对「与 App 一致」最明显的让步 —— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出） —— 依据：design.md §2.3、§7；WCAG 1.4.11。

**D8 焦点环：2px 实线主色，与元素间隔 2px；深色用 #8296F7** —— 备选：沿用白色环（与靛蓝主色不搭）；用 App 的「聚焦时 1.5px 主色边框」代替（会改变布局，且不是所有元素都有边框）—— 理由：一套机制覆盖链接、按钮、输入框；主色在三种底色上都 ≥ 3:1（见 D5）。输入框聚焦时另加边框变 `accent`（只写进基线，本 change 没有输入框）—— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出）；`focus-ring` 是 App 没有的新令牌，人确认（owner 2026-12-20） —— 依据：design.md §2.3、§7；WCAG 2.4.7、1.4.11。

**D9 链接：正文内常驻下划线 + `accent-text`；页眉与导航里的链接静止时不加下划线，悬停与键盘聚焦时出现** —— 备选：全站链接常驻下划线（原基线 §5 规则，与示意图里的页眉不一致）；全站不加下划线、只靠颜色（正文链接违反 WCAG 1.4.1）—— 理由：owner 提出「正文内链接仍要有非颜色的区分」；导航由位置与结构识别，示意图的页眉没有下划线。正文链接悬停时下划线加粗（不再降到 `muted`）；导航链接悬停时文字变 `fg` 并出现下划线。这放宽了基线 §5，须同步改基线并由 owner 批准；静态测试「链接选择器不设 text-decoration: none」相应改为只放行页眉导航的选择器，且要求同一文件里有悬停与聚焦时出现下划线的规则 —— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出） —— 依据：design.md §5、§7；WCAG 1.4.1。

**D10 字号：界面用 App 阶梯；文章正文保留 17px / 1.8；文章内标题取 32 / 20 / 17，一律 600 字重** —— 备选：沿用旧的 40 / 30 / 24 标题（不在 App 阶梯上）；文章正文改成 App 的 15px / 1.5（中文长文偏小，且 owner 2026-12-11 已确认 17 / 1.8）—— 理由：界面正文 15px/1.5、说明 13px、h1 32px/1.2；h2 20px/1.3、h3 17px/1.3（与正文同号，靠字重与间距区分）；`text-xs`（11px）不承载需要阅读的信息，元信息与日期用 13px。字重只用 400 与 600。`html` 保持 `1rem`，界面字号设在 `body`，使 rem 仍以浏览器根字号为准。本 change 只给 `body` 与 `h1` 写样式，h2、h3 与文章版式等用到它们的 change 再写 —— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出） —— 依据：design.md §3；owner 2026-12-11 的「已确认的默认值」。

**D11 `fg-reading`：浅色等于 `fg`，深色 #E3E6EA** —— 备选：删掉这个令牌（旧基线「长文正文降低眩光」的意图丢失）；深色用 App 的 textSecondary（浅色下无对应的合适值）—— 理由：深色下纯 #F7F8F8 长时间阅读偏刺眼，低一档仍有 12.40 —— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出）；深色 `fg-reading` #E3E6EA 与 App 的 `textPrimary` 不同，人确认（owner 2026-12-20） —— 依据：design.md §1「阅读第一」。

**D12 主色按钮的悬停与按下色（App 没有这两态）：浅色加深（#4259D8、#3B50C8），深色提亮（#94A5FA、#A4B3FB）；禁用态用 `border` 填充加 `muted` 文字（沿用 App 的 disabled 配色）** —— 备选：用透明度叠加（与 `accent-on` 的对比度难以固定）—— 理由：方向与 Material 的状态层一致，且文字对比度全部 ≥ 4.5（见 D5）；禁用控件不受对比度要求 —— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出）；`accent-hover`、`accent-active` 是 App 没有的新令牌，人确认（owner 2026-12-20） —— 依据：design.md §5。

**D13 控件高度统一为 52px（`control-height`）：主按钮、输入框、与输入框并排的按钮** —— 备选：输入框 50px（示意图）、主按钮 52px —— 理由：并排的输入框与「获取验证码」按钮要对齐；App 只规定主按钮 52px。令牌只备好，本 change 没有用到它的组件 —— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出） —— 依据：design.md §7（目标尺寸 ≥ 24px，移动端按 44px 设计）。

**D14 令牌文件头与遗留事项** —— 备选：保留 x-ai 的完整归属说明；删光所有出处 —— 理由：x-ai 的取值已全部移除，所以不再写「取自 x-ai」；令牌名与分组仍沿用 open-design 的 token schema，留一行 Apache-2.0 归属最稳妥，另写明色值取自 mysecretary 的 `app_theme.dart`、2026-12-19 重写。基线遗留事项相应处理：删除「亮色令牌」（已补齐）、「品牌相似度」（风格不再参照 xAI 官网）、「GeistMono 的许可证」（不再使用 GeistMono），重写「令牌文件」条目。`tokens.test.ts` 的文件头用例改为检查 `open-design`、`Apache-2.0`、`app_theme.dart` —— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出） —— 依据：design.md §2.1。

**D15 深色用 `@media (prefers-color-scheme: dark)` 里的 `:root` 覆盖，浅色是默认；`html` 声明 `color-scheme: light dark`** —— 备选：浅色与深色各写一个媒体查询；`[data-theme]` 属性 —— 理由：浅色为默认，不支持该查询的浏览器得到浅色；`color-scheme` 让滚动条与表单控件一同跟随；`:root` 块一律写在文件最前，深色块紧随其后。测试辅助 `readTokens(css, scheme)` 扩展为：`'light'`（默认，行为不变）读第一个 `:root`，`'dark'` 返回浅色令牌被深色块覆盖后的结果 —— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出） —— 依据：design.md §2.1（唯一真源）、arch.md §5。

**D16 测试：令牌用 Vitest，外观用 Playwright 的 `emulateMedia` 切换，新增 `e2e/site-shell.spec.ts`；正文链接用向页面注入一个段落的方式观察** —— 备选：给首页加一个示例链接（改内容）；只做静态 CSS 检查（看不到计算后的样式）—— 理由：jsdom 不加载样式，计算值只有浏览器里能测；首页没有正文链接，注入元素不改产品代码。另加静态测试「组件 CSS 引用的令牌都已定义」，因为删除令牌后，漏改的引用会静默失效 —— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出） —— 依据：arch.md §5。

**D17 基线改写放在 apply 的第一个任务，本文件的表格是蓝本；改 docs/baseline/design.md，另改 docs/baseline/prod.md §3 一处措辞** —— 备选：本次规划就改基线 —— 理由：规划阶段不写实现；基线随同一分支一起评审（workflow.md §4）。改写范围：头部说明与 §1、§2（来源、令牌契约、覆盖项、对比度契约、主题）、§3（字体与排版）、§4（圆角与层级）、§5（链接、按钮、输入框、卡片等规则）、§7（焦点）、§10（走查清单）、「已确认的默认值」与「遗留事项」。prod.md 只把 §3 能力地图里 `site-shell` 说明的「主题切换」改为「主题（跟随系统）」，版本号与其余条款不动。不动 arch.md、docs/baseline/README.md —— 来源：人确认（owner，2026-12-19，Orca；方案由 Agent 提出） —— 依据：sdd-standard §1。

**D18 `tokens.css` 与 `tokens.test.ts` 的 hex 取小写；基线与 D5 的表保持大写** —— 备选：CSS 与测试也写大写（Prettier 会把 CSS 里的 hex 改回小写，要么豁免要么与格式化器对抗）；把基线与 D5 也改成小写 —— 理由：`make check` 含 `prettier --check`，CSS 里的 hex 只能是小写；取值逐项一致，核对时用大小写不敏感的比较；代价是两处写法不同，日后 owner 若要同一大小写，只改一处格式 —— 来源：Agent 自定，owner 2026-12-20 接受 —— 依据：arch.md §2（绿灯 `make check`）。

**D19 终审的 7 条 Minor 不改** —— 备选：全部修掉；逐条挑选 —— 理由：这 7 条（注释与 JSDoc 风格、`focusRingMatch!`、`declPattern` 过匹配、`isLinkSelector` 伪类、无阴影用例不断言元素数、多余的 `export`）不影响正确性，修了只会扩大 apply 的 diff 与再评审成本；代价是留下可顺手清理的小债。其中「多余的 `export`」与 e2e 里过时的注释，随第 1 次 verify 的建议 ② 由 owner 要求修掉（见 D24），其余仍不改 —— 来源：Agent 自定，owner 2026-12-20 接受 —— 依据：终审记录（verification.md「提交与评审」）。

**D20 终审 Important 的两处修正放进同一个修复提交 `8caebaf`，不拆成多个提交** —— 备选：每处修正一个提交 —— 理由：两处都只改 `e2e/site-shell.spec.ts`（正文段落定位改为 `main p`、跳到正文的焦点环补 `outline-style` 断言），共 3 行增 2 行删，拆开只增加提交噪音 —— 来源：Agent 自定，owner 2026-12-20 接受 —— 依据：tasks.md（修正不增加任务）。

**D21 apply 结束时不走 `superpowers:finishing-a-development-branch` 的合并、建 PR 或清理选项** —— 备选：按技能选合并或建 PR —— 理由：owner 要求不 push、不开 PR、不 archive；合并与 PR 留到 `/openspec-archive-change` 之后的收尾 —— 来源：Agent 自定，owner 2026-12-20 接受 —— 依据：CLAUDE.md 阶段表（阶段 5）。

**D22 保留 `.superpowers/sdd/plan/`，不在终审后删除** —— 备选：按 `superpowers:subagent-driven-development` 的建议终审后删除 —— 理由：该目录被 git 忽略，不入库；verification.md 的 TDD 证据摘要引用其中各 Task 的红绿原文，删了就没有出处；要删时直接 `rm -rf .superpowers/sdd/plan` —— 来源：Agent 自定，owner 2026-12-20 接受 —— 依据：CLAUDE.md 硬性规则 8（证据）。

**D23 G1 之前改工件直接用 Edit，没有走 `/openspec-update-change`** —— 备选：走技能 —— 理由：改动范围只有 owner 指定的两件事（D 条目的来源改写与 prod.md 的措辞），没有改 specs 与 tasks 的结构 —— 来源：Agent 自定，owner 2026-12-20 接受 —— 依据：CLAUDE.md 硬性规则 9、10。

**D24 verify 第 1 次之后的修复口径：归档后仍有效的引用写法，以及悬停变 `fg` 的测试** —— 备选：保留 D 编号、归档后另做映射；把 D 表整张抄进基线；给「悬停变 `fg`」加 Scenario 与 spec 条款，或把这句从基线删掉 —— 理由：基线与代码注释不该依赖本 change 的内部编号（归档后该文件移走，编号悬空）。写法：基线 §2.3 取值表的来源列由 D 编号改为「改动：<改动列表里的同名行>」，改动列表的原因列与 §2.5 去掉编号；代码里的中文注释写「设计基线 §x」，英文注释写 `docs/baseline/design.md §x`，不再出现 `design.md §x` 这种与本文件同名的写法；`site-shell.spec.ts` 去掉「Task 5–9」「design.md §16」，`Scheme`、`PALETTE`、`openHome` 去掉没人用的 `export`，并把 `§2.1` 改为 color-scheme 实际所在的 §2.5。悬停变 `fg`（D9 与基线 §5 已写）补一个独立的 e2e 用例 `链接可辨识__导航链接悬停时文字变为前景色`（静止 `fg-2`，悬停 `fg`，深色同），不新增 Scenario、不改 specs —— 来源：Agent 自定，owner 2026-12-20 接受（owner 要求修复第 1 次 verify 的建议 ②③，具体写法由 Agent 定） —— 依据：docs/baseline/arch.md §4（注释只写原因）、§5（测试名含需求名）；第 1 次 verify 的 SUGGESTION 2、3。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| design.md §1 设计原则 | 零阴影、零渐变；不加字体与脚本；一致性靠令牌 | 否 |
| design.md §2.1 来源与真源 | `tokens.css` 仍是唯一真源，来源改为 App（D1、D14）；组件只引用令牌，静态测试守着 | **改基线**：来源与文件头要求（D14），随本 change 改写；owner 已批准（2026-12-19） |
| design.md §2.2 令牌契约 | 令牌名沿用，增删见 D4 | **改基线**：契约增删（D4）；owner 已批准（2026-12-19） |
| design.md §2.3 覆盖项 | 改写为「相对 App 的改动」：D6–D8、D10–D12 | **改基线**；owner 已批准（2026-12-19） |
| design.md §2.4 对比度契约 | 两套主题都验证；底色集合见 D5 | **改基线**：四种底色改为三种加专项组合；owner 已批准（2026-12-19） |
| design.md §2.5 主题：暗色为默认，亮色待补 | 浅色与深色都定义，跟随系统，无切换入口（D2） | **改基线**：owner 已决定（2026-12-19）推翻 2026-12-11 的「暗色为默认」 |
| design.md §3 字体与排版 | 系统无衬线栈；无等宽标题；字号阶梯见 D10 | **改基线**：删除 GeistMono 与等宽标题规则，字号表改写（D10）；owner 已批准（2026-12-19） |
| design.md §4 间距、宽度、形状 | 间距、容器、阅读栏不变；圆角 8/12/20/999，零阴影 | **改基线**：圆角由「默认 0」改为 App 的圆角（D4）；owner 已批准（2026-12-19） |
| design.md §5 组件 | 链接规则放宽（D9）；按钮、输入框、卡片改写（D12、D13）；本 change 只实现页眉与全局样式 | **改基线**：§5 链接、按钮、输入框；owner 已批准（2026-12-19） |
| design.md §6 交互与状态 | 不涉及（没有新状态） | 否 |
| design.md §7 可访问性 | 对比度、焦点环、目标尺寸、语义、动效保持 WCAG 2.2 AA；链接见 D9 | 否（链接放宽已在 §5 行说明） |
| design.md §8 响应式 | 不改断点与 320px 要求；e2e 里保留 320px 无横向滚动用例 | 否 |
| design.md §9 文案 | 不涉及 | 否 |
| design.md §10 走查清单 | 「暗色下检查过；亮色补齐后…」改为「浅色与深色下都检查过」 | **改基线**；owner 已批准（2026-12-19） |
| prod.md §3 站点外壳、BR-1 至 BR-12、AC-1 至 AC-6 | 不新增内容、登录、外部服务、有成本的功能、个人数据、列表或页面；AC-1 至 AC-6 不适用；`site-shell` 取自能力地图（D3） | **改基线**：仅 §3 `site-shell` 说明里的「主题切换」改为「主题（跟随系统）」（D3、tasks.md 1.2）；owner 已批准（2026-12-19），产品负责人同为 owner |
| arch.md §1 技术栈 | 只改 CSS 与 TypeScript 测试，不增依赖 | 否 |
| arch.md §2 命令与绿灯 | 绿灯是 `make check`；新增的 Playwright 用例用 `make e2e` 跑（`E2E_ARGS` 可指定文件） | 否 |
| arch.md §3 前端目录 | 样式留在 `src/styles/`、`src/app/`、`src/components/`；不新增目录 | 否 |
| arch.md §4 TypeScript | strict，无 `any`；测试辅助的签名有类型 | 否 |
| arch.md §5 测试分层 | 令牌与静态检查用前端单元（Vitest），外观用端到端与可访问性（Playwright + axe）；测试名含需求或场景名 | 否 |
| arch.md §6 NFR | 无新增 JS、字体与请求；首屏 JS 预算不受影响 | 否 |
| arch.md §7 安全、依赖 | 无新增依赖、无新输入 | 否 |
| arch.md §9 工具链排除目录 | 不改 | 否 |

## Risks / Trade-offs

- [浅色下 `muted` 在 `surface-warm` 上只有 4.53、`accent-on` 在 `accent` 上只有 4.51，余量很小] → 契约测试逐组合守住；日后任何调色先跑 `tokens.test.ts`。
- [App 的颜色在浅色下大面积不达标，另定取值后与 App 并排看有细微差别（输入框描边更深、浅色下链接与语义文字更深）] → D6、D7 已由 owner 在 G1 确认（2026-12-19：接受比 App 深一档以达到无障碍标准）。
- [页眉导航链接静止时无下划线，放宽了原基线的「必须带下划线」] → 只限页眉与导航，悬停与聚焦必须出现下划线；静态测试限定放行的选择器，页面里没有出现在文字段落里的导航链接。
- [`@media (prefers-color-scheme: dark)` 在构建时被改写或丢失] → 端到端用例读取构建产物的计算样式，不是读源码。
- [基线与 `tokens.css` 的取值各写一份，日后漂移] → 令牌取值只在 `tokens.css` 与基线 §2 的表里各出现一次，`tokens.test.ts` 的取值用例与基线表逐项对应；verify 阶段逐项核对。
- [进行中的 `add-account-registration-login` 的 D14 与基线偏离批准过时] → 本 change 合并前由 owner 另行同步该 change；两者没有文件冲突，它只引用 `border-input`。
- [首页没有容器与边距，浅色下更显眼] → 属于既有状态，Non-goal；之后用到页面布局的 change 一并处理。
- [11px 文字太小] → D10 规定不承载需要阅读的信息；字号以 rem 计，放大浏览器字号后可读。

## Migration Plan

无：没有 URL、接口、数据格式变化。回滚：回退本 change 的提交（纯 CSS 与测试，没有数据与配置）。进行中的 `add-account-registration-login` 在 apply 前会因 `x-baseline-rev` 变化被提示，届时按 owner 的安排同步。

## Test Strategy

按 arch.md §5 的分层。「单元」指 Vitest（`src/styles/*.test.ts`）；「端到端」指 Playwright（`e2e/site-shell.spec.ts`，Chromium，用 `page.emulateMedia({ colorScheme })` 切换外观，读 `getComputedStyle`）；「可访问性」指端到端里的 axe（`color-contrast` 规则）。测试名用「需求名__场景名」。

| 需求 | Scenario | 证明层 |
|---|---|---|
| 外观跟随系统偏好 | 系统为浅色 / 深色 / 未设置偏好 | 端到端：三种偏好下的背景色、标题色、`color-scheme` |
| | 页面打开后偏好改变 | 端到端：同一页面上 `emulateMedia` 切换后重读 |
| | 没有手动切换入口 | 端到端：按名称查找按钮、开关、链接，数量为 0 |
| 配色取值 | 浅色 / 深色下的页眉 | 端到端：页眉背景、下边线、站名与导航链接颜色；单元：`tokens.test.ts` 的取值用例 |
| 文字与控件边界对比度 | 浅色 / 深色首页文字对比度 | 可访问性：axe `color-contrast` 0 项 |
| | 色板组合的对比度契约 | 单元：`tokens.test.ts` 对两套主题计算全部组合 |
| 键盘焦点可见 | 浅色 / 深色焦点环 | 端到端：Tab 到「首页」链接，读轮廓宽度、样式、颜色、间距 |
| | 第一次按 Tab 键出现「跳到正文」 | 端到端：Tab 一次，检查可见性与轮廓 |
| 链接可辨识 | 正文链接始终带下划线 | 端到端：向 `main` 注入段落与链接，读下划线与颜色（浅色，再切深色）；单元：静态测试守全局 `a` 规则 |
| | 导航链接悬停 / 聚焦时出现下划线 | 端到端：悬停与 Tab 聚焦前后读 `text-decoration-line`；单元：静态测试只放行页眉导航选择器 |
| | （D9 的补充，无独立 Scenario）导航链接悬停时文字变 `fg` | 端到端：静止读 `fg-2`、悬停读 `fg`，再切深色重读（D24） |
| 层级不靠阴影与渐变 | 浅色 / 深色首页 | 端到端：遍历全部元素，`box-shadow`、`text-shadow`、`background-image` 均为 `none`（回归守卫，用临时加阴影验证它能失败） |
| 字号、字重与行高 | 界面正文、标题与站名 | 端到端：段落与 `h1` 的字号、字重、行高、字体族 |
| | 字号随根字号缩放 | 端到端：把根字号设为 20px，读段落字号；单元：`text-*` 令牌全是 rem |
| | 不请求字体文件 | 端到端：监听请求，字体类型为 0 |

另有 `make check`（接口契约、lint、类型检查、全量单元测试、构建）与 `make e2e`（含既有首页用例：状态码、单个 h1、lang、跳到正文、320px 无横向滚动、axe）。设计走查清单（docs/baseline/design.md §10）在 verify 阶段逐项勾选，并人工看一遍首页的浅色与深色。prod.md 的措辞改动无 Scenario 对应，由 `grep` 核对（tasks.md 1.2）。

## Open Questions

- `add-account-registration-login` 的同步（D14、proposal 与 tasks 里「亮色主题另开 `add-light-theme`」的说法）：owner 已决定之后再做。
- 是否给浏览器的地址栏与状态栏上色（`theme-color`）：不影响规格，需要时另开 change。
- Windows 高对比度（`forced-colors`）模式下的外观：本 change 不专门处理，沿用浏览器默认。
