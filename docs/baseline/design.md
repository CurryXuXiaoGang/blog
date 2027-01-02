# 设计基线（design.md）

> 维护人：curry ｜ 版本：v1.1（2026-12-19）｜ 作用于：涉及界面的 specs、design、apply、verify
>
> 注意：这里是项目级设计规范，不是 OpenSpec change 里的 design.md（技术设计）。引用时请写完整路径。
>
> 本文件是**约束层**：规定界面必须满足什么，而不是描述界面长什么样。视觉风格取自作者的「我的秘书」App（app_theme.dart）：浅色与深色跟随系统、系统字体、圆角、零阴影；具体令牌见 §2。遗留事项见文末。

## 1. 设计原则
1. **阅读第一**：内容站的一切为长文阅读服务，界面退到内容后面。
2. **克制**：不用装饰性动效、渐变、阴影；层级靠边框、背景色阶和留白表达；每屏只有一个主要动作。
3. **快**：不加载任何 CJK 网络字体，不为风格牺牲加载速度（预算见 arch.md §6）。
4. **人人可用**：键盘、读屏、小屏、低视力都要能正常使用，不当作事后补丁。
5. **一致**：同一件事在所有页面用同一种表现；新增样式先复用令牌，不在组件里写死色值、字号、间距。

## 2. 令牌：来源、真源与契约

### 2.1 来源与真源
- **来源**：作者的「我的秘书」App，`frontend/lib/theme/app_theme.dart`（2026-12-19 取用，只读参考，不改）。令牌名与分组沿用 open-design token schema（Apache-2.0）；色值取自 App。
- **唯一真源**：`apps/web/src/styles/tokens.css`（由 `chore-bootstrap-site` 创建，于 `update-site-visual-style` 重写，2026-12-19）。文件头必须保留 open-design 来源与 Apache-2.0 归属说明，并注明色值取自 `app_theme.dart`。
- 组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。

### 2.2 令牌契约（必须存在的语义令牌）
| 类别 | 令牌 |
|---|---|
| 色彩 | `bg`、`surface`、`surface-warm`、`fg`、`fg-reading`、`fg-2`、`muted`、`meta`、`border`、`border-input`、`accent`、`accent-on`、`accent-hover`、`accent-active`、`accent-text`、`accent-soft`、`success`、`warn`、`danger`、`success-text`、`warn-text`、`danger-text`、`success-soft`、`warn-soft`、`danger-soft` |
| 排版 | `font-body`、`font-mono`、`text-xs` 到 `text-2xl`、`text-reading`、`leading-body`、`leading-reading`、`leading-tight`、`leading-snug` |
| 间距与形状 | `space-1` 到 `space-12`、`radius-sm`、`radius-md`、`radius-lg`、`radius-pill` |
| 交互 | `focus-ring`、`motion-fast`、`motion-base`、`ease-standard` |
| 布局 | `container-max`、`container-gutter-*`、`section-y-*` |
| 控件 | `control-height` |

**新增颜色的规则**：先对所有底色算对比度（§2.4），达标后才能进入令牌表。半透明颜色必须先叠加到底色上再算。

**App 名称 → 令牌对应**：

| App 名称 | 本项目令牌 | 说明 |
|---|---|---|
| background | `bg` | |
| card | `surface` | |
| subtle | `surface-warm` | 语义是次级底色，名称沿用 |
| border | `border` | 仅装饰 |
| textPrimary | `fg` | |
| textSecondary | `fg-2` | |
| textWeak | `muted` | |
| disabled | `meta` | 仅限禁用状态 |
| primary | `accent` | |
| onPrimary | `accent-on` | |
| primarySoft | `accent-soft` | |
| success / warn / danger | `success` / `warn` / `danger` | 同名 |
| success-soft / warn-soft / danger-soft | `success-soft` / `warn-soft` / `danger-soft` | 同名 |

### 2.3 相对 App 的改动

**改动列表**（取值以下方取值表为准）：

| 项 | App 原值 | 本项目 | 原因 |
|---|---|---|---|
| 语义文字颜色（浅色下） | primary、success、warning、error 用作文字时对比度 2.0–4.2:1 | accent-text、success-text、warn-text、danger-text 加深一档 | 文字 ≥ 4.5:1（WCAG 1.4.3） |
| 输入框边框 | border（装饰级，对比度 1.1–1.3） | border-input：浅色 #80868F / 深色 #70757D，≥ 3:1 | 控件边界 ≥ 3:1（WCAG 1.4.11） |
| 焦点环 | 聚焦时 1.5px 主色边框 | 2px 实线主色，与元素间隔 2px | 统一覆盖链接、按钮、输入框；主色三底色上均 ≥ 3:1 |
| 字号阶梯 | 32 / 20 / 17 / 15 / 13 / 11px | 同 App 阶梯，删除旧 40 / 30 / 24px 阶梯，另加 text-reading（17px，长文） | 与 App 一致 |
| fg-reading（深色） | 无此令牌 | #E3E6EA（降低深色长文眩光，对比度 12.40） | 阅读舒适度 |
| 按钮悬停与按下态 | 无 | accent-hover / accent-active：浅色加深，深色提亮 | 网页交互需要；文字对比度全部 ≥ 4.5 |
| 控件高度 | 主按钮 52px | control-height（3.25rem = 52px），统一主按钮与输入框 | 并排输入框与按钮需对齐 |

**完整取值表**（十六进制大写；浅色为默认，深色跟随系统偏好；来源列的「App」表示取 App 原值，「改动：…」对应上方改动列表的同名行）：

| 令牌 | 浅色 | 深色 | 来源 |
|---|---|---|---|
| `bg` | #F7F8F8 | #0F1011 | App |
| `surface` | #FFFFFF | #191A1B | App |
| `surface-warm` | #F3F4F5 | #232427 | App |
| `fg` | #0F1011 | #F7F8F8 | App |
| `fg-reading` | #0F1011 | #E3E6EA | 改动：fg-reading（深色） |
| `fg-2` | #5B6068 | #D0D6E0 | App |
| `muted` | #6B7078 | #8A8F98 | App |
| `meta`（仅禁用） | #B4B8BF | #62666D | App |
| `border`（装饰） | #E6E6E6 | #23252A | App |
| `border-input` | #80868F | #70757D | 改动：输入框边框 |
| `accent` | #4F6AF0 | #8296F7 | App |
| `accent-on` | #FFFFFF | #0F1011 | App |
| `accent-hover` | #4259D8 | #94A5FA | 改动：按钮悬停与按下态 |
| `accent-active` | #3B50C8 | #A4B3FB | 改动：按钮悬停与按下态 |
| `accent-text` | #3F57D4 | #8296F7 | 改动：语义文字颜色（浅色下） |
| `accent-soft` | rgba(79, 106, 240, 0.1) | rgba(130, 150, 247, 0.16) | App |
| `success` / `warn` / `danger` | #10B981 / #F59E0B / #EF4444 | #34D399 / #FBBF24 / #F87171 | App |
| `success-text` | #047857 | #34D399 | 改动：语义文字颜色（浅色下） |
| `warn-text` | #92400E | #FBBF24 | 改动：语义文字颜色（浅色下） |
| `danger-text` | #B91C1C | #F87171 | 改动：语义文字颜色（浅色下） |
| `success-soft` / `warn-soft` / `danger-soft` | rgba(16, 185, 129, 0.1) / rgba(245, 158, 11, 0.1) / rgba(239, 68, 68, 0.1) | rgba(52, 211, 153, 0.16) / rgba(251, 191, 36, 0.16) / rgba(248, 113, 113, 0.16) | App |
| `focus-ring` | 2px solid #4F6AF0 | 2px solid #8296F7 | 改动：焦点环 |

`success`、`warn`、`danger` 只用于背景、边框、图标；文字一律用对应的 `*-text`。装饰色不用于需要阅读的信息（`text-xs` 11px 同理，不承载需要阅读的信息）。

### 2.4 对比度契约
**所有组合在 `bg`、`surface`、`surface-warm` 三种底色上都必须达标**，下表给出最差底色上的实测值（浅色 / 深色，2026-12-19 计算）：

| 组合 | 要求 | 实测（浅色 / 深色，最差底色） |
|---|---|---|
| `fg` 正文 | ≥ 4.5 | 17.30 / 14.59 |
| `fg-reading` 长文正文 | ≥ 4.5 | 17.30 / 12.40 |
| `fg-2` 次要文字 | ≥ 4.5 | 5.75 / 10.63 |
| `muted` 三级文字 | ≥ 4.5 | 4.53 / 4.78 |
| `accent-text` 链接与强调文字 | ≥ 4.5 | 5.41 / 5.66 |
| `success-text` | ≥ 4.5 | 4.98 / 8.07 |
| `warn-text` | ≥ 4.5 | 6.44 / 9.30 |
| `danger-text` | ≥ 4.5 | 5.88 / 5.61 |
| `accent-on` 在 `accent` 上（主按钮正常态） | ≥ 4.5 | 4.51 / 6.94 |
| `accent-on` 在 `accent-hover` 上（悬停态） | ≥ 4.5 | 5.75 / 8.18 |
| `accent-on` 在 `accent-active` 上（按下态） | ≥ 4.5 | 6.63 / 9.45 |
| `border-input`（控件边界） | ≥ 3 | 3.33 / 3.35 |
| `accent`（按钮边界与焦点环） | ≥ 3 | 4.10 / 5.66 |
| `danger`（错误边框） | ≥ 3 | 3.42 / 5.61 |

另，`*-soft` 底色上的文字（`*-soft` 只铺在 `bg` 与 `surface` 上）：`success-text`、`warn-text`、`danger-text` 在各自淡色底上 4.71 / 6.61、6.20 / 7.34、5.36 / 4.96；`fg`、`fg-2`、`accent-text` 在 `accent-soft`（铺在 `surface`）上 16.79 / 12.69、5.58 / 9.24、5.25 / 4.92。

### 2.5 主题：浅色与深色，跟随系统
- 浅色为默认，深色通过 `@media (prefers-color-scheme: dark)` 覆盖；`html` 声明 `color-scheme: light dark`。
- **无手动切换入口**。日后如需切换，另开 change，并改写本节。
- 两套主题使用同一组令牌名，对比度契约相同（§2.4）。

## 3. 字体与排版
- **正文**：系统无衬线栈，带中文回退：`-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", Roboto, "Helvetica Neue", Arial, sans-serif`。
- **等宽（`font-mono`）**：系统等宽栈（`ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace`）。**只用于**代码块与拉丁字母元信息。**中文标题不用等宽**。
- **字体加载**：不加载任何网络字体（CJK 或其他）。
- **字号**：一律用 `rem`，尊重用户的浏览器字号设置。`text-xs`（11px）不承载需要阅读的信息，仅用于角标、指示性符号等。

| 用途 | 字号令牌 | 像素值 | 行高令牌 |
|---|---|---|---|
| 文章正文 | `text-reading` | 17px | `leading-reading`（1.8） |
| 界面正文 | `text-base` | 15px | `leading-body`（1.5） |
| 文章 / 界面 h1 | `text-2xl` | 32px | `leading-tight`（1.2） |
| h2（文章内） | `text-xl` | 20px | `leading-snug`（1.3） |
| h3（文章内） | `text-lg` | 17px | `leading-snug`（1.3） |
| 次要文字、说明 | `text-sm` | 13px | 1.5 |
| 元信息（日期等） | `text-sm` | 13px | 1.5 |
| 角标、指示符 | `text-xs` | 11px | 1.5 |

字重只用 400 与 600。`html` 保持 `1rem`，界面字号设在 `body`，使 rem 仍以浏览器根字号为准。

## 4. 间距、宽度、形状
- **间距尺度**（4px 基数）：4、8、12、16、20、24、32、48。
- **容器**：最大 `1200px`；边距桌面 24px、平板 16px、手机 12px。
- **阅读栏**：文章正文宽度 `42rem`（约 672px，17px 字号下一行约 39 个汉字），靠左。
- **圆角**：`radius-sm`（8px）用于小标签；`radius-md`（12px）用于按钮、输入框、卡片；`radius-lg`（20px）用于对话框；`radius-pill`（999px）用于胶囊形控件。
- **层级**：零阴影零渐变。层级靠 `border` 与 `surface` 系列背景表达，悬停底用 `surface-warm`。
- **工具页用同一套令牌，只是更紧凑**：区块纵向间距取 `space-8` 到 `space-12`，不使用内容站的 `section-y-*`。

## 5. 组件与模式
| 组件 | 要点 |
|---|---|
| 链接 | 正文内链接常驻下划线，颜色用 `accent-text`；悬停时下划线加粗。页眉与导航链接静止时不加下划线，悬停与键盘聚焦时出现下划线，同时文字变 `fg`。写作页面里做成按钮样子的链接不加下划线，但必须有可见的边框或底色、悬停换底色、键盘聚焦有焦点环（按 owner 2026-12-27 批准的样图；规格与基线的补充待 owner 确认）。博客首页的「写文章」同此例外，只加这一处（`add-write-entry`；样图 owner 看过，2027-01-01 答「可以，开始写代码」）。文章列表里的作者名与标签静止时不加下划线，悬停与键盘聚焦时出现；标签有浅底色 |
| 主要按钮 | `accent` 底，`accent-on` 字，每屏至多一个；悬停 `accent-hover`，按下 `accent-active`；禁用时 `border` 底加 `muted` 文字 |
| 次要按钮 | 透明底，`border-input` 描边；悬停背景取 `surface-warm` |
| 输入框 | **带边框**（`border-input`），圆角 `radius-md`，必须有显式的 `label`；聚焦时边框变 `accent`；错误时边框变 `danger`，错误信息与控件关联 |
| 顶部导航 | 与 curryxu.com 页眉一致：站名（指向 curryxu.com 主页）、博客、我的秘书、每日 AI 新闻、下载（下拉）、登录 / 账号；视口 < 768px 折叠为菜单按钮，「下载」在菜单里单独分组。标签、订阅、工具入口做出来时另开 change 决定位置 |
| 文章卡片 | 标题（链接）、一行摘要、署名、阅读量、点赞数、标签；发布日期只在归档页；整张卡片只有一个主要链接目标。列表里的标题链接用 `fg`，静止无下划线，悬停与键盘聚焦时出现下划线 |
| 文章头部 | 标题、发布日期、更新日期（若有）、标签；阅读辅助信息放在这里 |
| 正文排版 | 阅读栏宽度；标题层级不跳级；正文用 `fg-reading` |
| 目录 | 标题数 ≥ 3 时出现；≥ 1024px 作为侧边栏，更小的屏幕折叠在文章开头 |
| 互动栏 | 点赞、收藏、分享；1024px 及以上在左侧并随滚动停留，更窄在屏幕底部、读到文章末尾停住；点赞带数字；提示浮在栏旁，可关 |
| 代码块 | `text` 代码块自动换行，其余横向滚动不换行；右上角显示语言与「复制」按钮；复制后有文字反馈 |
| 图片 | 必须有 `alt` 或标记为装饰；写明宽高避免布局抖动；首屏以下懒加载 |
| 标签 | 小号，`radius-sm` 圆角，是链接；不依赖颜色区分 |
| 分页 | 上一页 / 下一页加当前页码，是链接而不是按钮 |
| 分类导航 | 左栏，1024px 以下一排左右滑；当前项用 `accent-soft` 底、`accent-text` 字、字重 600 |
| 工具卡片 | 工具名、一句话说明、可用状态（可用 / 需登录 / 用量已满）、入口 |
| 用量显示 | 已用 / 上限与恢复时间；用文字加进度条，不只靠颜色 |
| 提示条 | 就地显示，带图标与文字，不用弹窗；颜色用 `*-text` 令牌，背景用 `*-soft` |
| 主题切换 | 无入口，跟随系统，见 §2.5 |
| 页脚 | 版权、订阅链接、回到顶部 |
| 页签 | 一组链接，`aria-current` 标当前项；当前项字重 600、`fg` 字、`accent` 下边线 |
| 排行榜 | 名次、标题链接、署名、阅读量；前三名数字用 `accent-text`；不写摘要、点赞数、标签 |

## 6. 交互与状态
下表是 prod.md §8 的通用验收项在界面上的落点，每个相关需求的 specs 都要有对应 Scenario。

| 状态 | 表现 | 验收项 |
|---|---|---|
| 未登录访问受保护页 | 只显示「需要登录」与登录入口（登录后回到原页）；**不渲染受保护内容的任何部分** | AC-2 |
| 已登录但无权 | 说明没有权限，给出可去的页面；**访问他人的数据时显示与 404 相同的页面**，不泄露它是否存在 | AC-2、BR-7 |
| 外部服务或长任务失败 | 就地提示发生了什么（用户能看懂的话）与「重试」；**用户已输入的内容保留** | AC-3 |
| 长任务进行中 | 显示进度（步骤或百分比）；离开页面后回来仍能看到状态；完成或失败时有明确提示 | BR-12 |
| 用量超限 | 提示「本时段已用完」、已用 / 上限、何时恢复；相关按钮不可用，并说明原因（可被读屏读出） | AC-4 |
| 用量接近上限 | 达到 80% 时提前提示 | BR-11 |
| 导出个人数据 | 导出完成后给出下载入口，说明包含哪些内容 | AC-5 |
| 删除个人数据 / 注销账号 | 二次确认，说明后果与 30 天的删除期，确认动作与取消动作清楚分开 | AC-5 |
| 空状态 | 一句话说明并指向下一步，例如「还没有文章」 | AC-6 |
| 加载 | 服务端已渲染的页面不显示骨架屏；客户端请求超过 1 秒才显示骨架屏 | — |
| 错误 | 就地提示加重试；不用弹窗 | AC-6 |
| 404 / 5xx | 说明页面不存在或站点出了问题；**HTTP 状态码必须与页面一致** | AC-6 |
| 后台保存 | 明确显示「已保存」「保存中」「保存失败」；有未保存内容时离开要确认 | — |
| 后台发布 / 下线 | 二次确认，并说明对外可见性的变化 | BR-1 |

## 7. 可访问性
目标：**WCAG 2.2 AA**。
- **对比度**：见 §2.4。**状态不能只靠颜色**，必须配文字或图标。
- **键盘**：所有功能可只用键盘完成；Tab 顺序与视觉顺序一致；有「跳到正文」链接。
- **焦点**：焦点环始终可见（§2.3），不得用 `outline: none` 去掉而不替代。
- **语义**：用 `header`、`nav`、`main`、`article`、`footer` 等地标；每页一个 `h1`；标题不跳级。
- **目标尺寸**：可点击元素至少 24 × 24 CSS px（WCAG 要求），移动端按 44 × 44 设计。
- **表单**：控件有显式 `label`；错误信息与控件关联；错误出现时通知读屏。
- **动态变化**：进度、保存状态、用量提示的变化要能被读屏读到（live region）。
- **图片**：有意义的图片有 `alt`；装饰图用空 `alt`。发布时缺 `alt` 给提示而不阻止。
- **动效**：尊重 `prefers-reduced-motion`；不自动播放，不闪烁。
- **语言**：`html lang` 随界面语言，内容区域标内容语言。
- **自动化检查**：关键页面 axe 无 serious / critical 问题（见 arch.md §5）。

## 8. 响应式与兼容性
- **移动优先**，断点：`640`、`768`、`1024`、`1280`（px）。
- 最小支持宽度 320px：不出现横向滚动条（代码块与表格在自己的容器内滚动）。
- 触摸设备不依赖 hover。
- **浏览器**：Chrome、Edge、Firefox、Safari（含 iOS）的最近两个主版本。不支持 IE。

## 9. 文案与语气
- 界面文字中英两套，中文平实、简洁，像对一个读者说话；不用感叹号和表情符号。见 prod.md BR-13。
- 中文与英文、数字之间加一个空格（如「使用 React 开发」）。
- 日期用 `2026-12-11`；不用「3 天前」这类相对时间。
- 按钮用动词（「发布」「保存」「复制」）；错误文案先说发生了什么，再说怎么办。
- 术语以 prod.md §5 为准，同一个概念全站用同一种叫法。

## 10. 设计走查清单（verify 时逐项勾选）
- [ ] 所有颜色、字号、间距、圆角都来自令牌，没有写死的值
- [ ] 新增颜色已在三种底色上算过对比度并登记到令牌表
- [ ] 浅色与深色下都检查过
- [ ] 链接带下划线或在悬停 / 聚焦时出现下划线；状态不只靠颜色
- [ ] 只用键盘能完成该功能；Tab 顺序合理；焦点环始终可见
- [ ] 中文标题没有使用等宽字体
- [ ] 320px 宽度下没有横向滚动条
- [ ] 放大浏览器字号到 200% 后内容不丢失、不重叠
- [ ] 图片都有 `alt` 或被标记为装饰，且写了宽高
- [ ] 标题层级不跳级，每页只有一个 `h1`
- [ ] §6 中与该需求相关的状态都有对应表现，且 HTTP 状态码正确
- [ ] 表单控件有 `label`，错误信息与控件关联
- [ ] 打开 `prefers-reduced-motion` 后没有非必要动效
- [ ] 文案符合 §9，术语与 prod.md 一致
- [ ] 中文和英文界面都检查过，没有漏翻或混用，字较长时版面不坏（prod.md BR-13）
- [ ] axe 对该页面无 serious / critical 问题

## 已确认的默认值
以下由维护人 curry 确认：

- 2026-12-11：长文正文 17px / 行高 1.8；工具页与内容站共用同一套令牌、只是更紧凑。2026-12-11 的风格与主题决定已被 2026-12-19 的决定取代。
- 2026-12-19：视觉风格取自「我的秘书」App（app_theme.dart）；外观跟随系统偏好（浅色与深色），不提供手动切换入口。

## 遗留事项
- **令牌文件**：`apps/web/src/styles/tokens.css` 由 `update-site-visual-style`（2026-12-19）重写，色值取自「我的秘书」App 的 `app_theme.dart`，令牌名沿用 open-design 分组（Apache-2.0）。两个契约测试守住它：`src/styles/tokens.test.ts`（令牌齐全、对比度、rem）与 `src/styles/no-hardcoded-values.test.ts`（组件 CSS 不写死色值与像素字号）。
