# Design

## Context

owner 2026-12-29（e2585）：「英语也要做的，还有账号也可以变成登录啊，不登录时可以看别人的文章，这个博客首页将来应该不是显示自己的文章，将来可能是一些别人的文章推荐啥的吧」。后半句是未定的方向，本次不做，界面文字不写死成只有一个作者。

owner 2026-12-29（e2618）：
- 「写作页先不放「English」……写作业可以不放，但是整个系统是支持中英文切换的。」（「写作业」指写作页）
- 「读者点了「English」，记到关掉浏览器为止……不是的，要做到跟用户的选择一致，和我的秘书一样。」
- 「账号里选的语言和浏览器不一样时……按照账号为准」

现状（本分支基点 80c5d04）：

- 界面文字直接写在组件里，全部是中文；`html lang="zh-CN"`。
- 公开页面由服务器每次现画（首页读 `searchParams`，文章页读接口），没有前置 CDN（arch.md §1）。
- 列表、上下篇、分页的链接是整页载入；页眉「博客」与 404 的回首页链接在浏览器内换页，换页时外层版式不重画。
- 页眉按 `update-site-nav`（已批准，2026-12-29 正在实施：到 ed63a09 做了宽屏导航与「下载」下拉，手机菜单等未做）做完的样子规划。它的 design.md「以后加 English 和登录」约定：语言按钮放在宽屏导航之后、菜单按钮之前，样式照主页。
- 我的秘书（mysecretary main，只读）长期记住点过的语言（网页 `localStorage`、App 本机偏好）；它让本机点过的优先于账号，登录时还会把本机选择写回账号。这两点与 owner「按照账号为准」及「没登录时点的不自动写进账号」不同，博客按后者。
- 主页（curryxu 仓库 301bfce，只读）`apps/home/src/lib/i18n/`：这次访问点的（`sessionStorage`，按标签页）优先，其次账号语言的本机副本，再次 `navigator.languages[0]`，取不到用中文。按钮文字是另一种语言的名称。
- 登录服务与隐私政策 V3.4 尚未动工（任务单）。现行政策写「博客目前不收集个人数据」，登录用的 Cookie 只列了两个。

本 change 依赖 `update-site-nav`：它归档并合入 main 之后才能实施。

### 读者看得到的文字

以导航 change 做完为准。品牌名「curryxu」、文章内容不算。

| 出现在哪里 | 条数 | 内容 |
|---|---|---|
| 每页都有（页眉、页脚、跳到正文） | 12 | 含语言按钮本身与读屏名「菜单」「主导航」 |
| 首页另有 | 10 | 含读屏名「分页」 |
| 文章页另有 | 17 | 含读屏名与隐藏标题 7 条 |
| 找不到页面 | 2 | |
| 浏览器标签 | 1 | 只有首页的「博客 · curryxu」；文章页用文章标题，其余是「curryxu」 |
| 合计 | 42 | 其中只给读屏的 10 条：菜单、主导航、分页、代码、表格、上一篇与下一篇、已完成、未完成、脚注、返回引用 |
| 写作页面（本次不翻译） | 约 120 | 现有代码 25 个文件里的不同字符串；图片上传还会增加 |

### 中英对照表（请 owner 过目）

标「主页」的与 curryxu.com 的 `en.ts` 一字不差。

| 中文 | 英文 | 备注 |
|---|---|---|
| 跳到正文 | Skip to content | 主页 |
| 博客 | Blog | 主页 |
| 我的秘书 | mysecretary | 主页 |
| 每日 AI 新闻 | Daily AI News | 主页 |
| 下载 | Download | 主页 |
| 用说话就能管日程的 AI 秘书 | An AI secretary that runs your schedule by conversation | 主页 |
| 账号 | Account | 主页 |
| 菜单 / 主导航 | Menu / Main | 主页 |
| English（按钮） | 中文 | 主页 |
| 用户协议 / 隐私政策 | Terms of Service / Privacy Policy | 主页 |
| 这是 curry 的个人博客，记录技术思考与学习笔记。 | curry’s personal blog, with notes on technology and things I’m learning. | |
| 最新文章 | Latest posts | |
| 还没有文章 | No posts yet | |
| 文章暂时读不出来，请稍后重试 | This can’t be loaded right now. Please try again later. | |
| 重试 | Try again | 主页 |
| 约 N 分钟读完 | N min read | N=1 同样写法，没有单复数问题 |
| 上一页 / 下一页 / 第 N 页 / 分页 | Previous / Next / Page N / Pagination | |
| 发布 日期 / 更新 日期 | Published 日期 / Updated 日期 | 日期仍是 2026-12-20 |
| 目录 | Contents | |
| 复制 / 已复制 / 复制失败 | Copy / Copied / Copy failed | |
| 代码 / 代码，bash | Code / Code, bash | |
| 表格 | Table | 主页 |
| 上一篇 / 下一篇 | Previous post / Next post | |
| 没有更早的文章了 / 没有更新的文章了 | No earlier posts / No newer posts | |
| 上一篇与下一篇 | Previous and next posts | |
| 已完成 / 未完成 | Completed / Not completed | |
| 脚注 / 返回引用 1 | Footnotes / Back to reference 1 | |
| 页面不存在 | Page not found | |
| 回到博客首页 | Back to the blog home | |
| 博客 · curryxu | Blog · curryxu | |

界面里会随数量变化的只有阅读时长、页码、引用序号，三种写法在 1 和多个时相同，不需要单复数规则。

## Goals / Non-Goals

**Goals:** 公开页面整页中英可切换；第一屏就是对的语言；为下一个 change 接账号语言留一个用得上的接口。

**Non-Goals:** 「登录 / 账号」与账号语言；写作页面翻译；文章翻译、分语言地址、首页推荐他人文章。

## Decisions

- **D1 做中英两套界面，文章内容不翻译** —— 备选：只做中文 —— owner：「英语也要做的」 —— 人确认（做英文） —— 偏离基线：docs/baseline/prod.md §1（见 D11）。「文章不翻译」来自任务单，Agent 自定（照协调者要求）。
- **D2 语言长期记住：Cookie `blog_lang`，由博客服务器写** —— 备选见下表 —— owner：「要做到跟用户的选择一致，和我的秘书一样」 —— 长期记住为人确认（e2618）；用什么办法记为 Agent 自定 —— 依据 arch.md §7、prod.md §4 BR-9。

  | 做法 | Safari 上能留多久 | 第一屏 | 结论 |
  |---|---|---|---|
  | 脚本写 Cookie（`document.cookie`） | 最长 7 天 | 对 | 不够长 |
  | 浏览器存储（我的秘书网页用 `localStorage`） | 7 天没和网站交互就删 | 服务器看不到，先错后换 | 不采用 |
  | 博客服务器用 `Set-Cookie` 写 | 不受上面两条限制 | 对 | 采用 |

  出处：WebKit《Intelligent Tracking Prevention 2.1》<https://webkit.org/blog/8613/intelligent-tracking-prevention-2-1/>：`document.cookie` 写的持久 Cookie 最长 7 天，「Only cookies created through document.cookie are affected」。WebKit《Tracking Prevention》<https://webkit.org/tracking-prevention/>：脚本写的 Cookie 和其他脚本可写存储在 7 天没有交互后删除；服务器写的 Cookie 只在第三方 CNAME / IP 伪装时限 7 天，博客页面向自己的地址发请求不属于这种情况（按定义推断）。iPhone 上的 Chrome 也用 WebKit。没有在真机上验证过。
  Chrome 把有效期上限压在 400 天（<https://developer.chrome.com/blog/cookie-max-age-expires>），所以取 400 天。
- **D16 写长期 Cookie 的办法**：站点加 `POST /ui-language`（Next Route Handler），只收 `application/json` 的 `{"value":"zh"|"en"}`，回 204 与 `Set-Cookie: blog_lang=…; Path=/; Max-Age=34560000; SameSite=Lax`（`x-forwarded-proto` 为 https 时加 `Secure`；不加 `HttpOnly`，后退缓存恢复时脚本要读）。脚本不写 Cookie，只读（后退缓存恢复时用）；点按钮时发请求（`keepalive`，多次点击按先后排队发）；整页载入时已有记录就按原值再发一次续期。写作页面不发。跨站网页发不出 `application/json`（要预检，这里不应答）。备选：请求代理给每个页面响应补 `Set-Cookie`（点完没再开页面就只剩 7 天，页面响应从此带 Set-Cookie）；Server Action（还是一次请求，多一套机制） —— Agent 自定 —— 依据 arch.md §3、§4。
- **D3 顺序：浏览器里记住的 > 浏览器首选语言第一项 > 中文** —— 本 change 问不到登录状态，登录读者点的语言也只记在浏览器里；账号语言由 `add-account-entry` 排在最前（owner：「按照账号为准」，人确认 e2618） —— 依据 prod.md §4 BR-10。服务器取 `Accept-Language` 里权重最高的一项，等同主页取 `navigator.languages[0]`。
- **D4 文字表在前端，由外层的语言上下文决定，点按钮只在浏览器里换字** —— 备选：点击后整页重载，由服务器画另一种语言 —— 下一个 change 要在问到账号语言后当场换字，不重载；另外换页时外层版式不重画，只靠服务器会出现半中半英 —— Agent 自定 —— 依据 arch.md §4。会变的文字是客户端小组件，仍由服务器端渲染出首屏。
- **D5 `/write` 这次固定中文、不显示按钮** —— 备选：按钮只换页眉页脚；本次连写作页一起翻 —— owner：「写作页先不放「English」……但是整个系统是支持中英文切换的」 —— 人确认（e2618：先不放） —— 这是先后问题：图片上传上线后另开 change 翻译写作页并放按钮。接法已留好：写作页文字加进同一张 `messages.ts`，组件用 `<T>` / `useI18n()`，再删掉「`/write` 固定中文」的判断与 D14 的请求头即可。
- **D6 语言标注**：`html lang` 为界面语言；文章标题、摘要、正文、目录项、上下篇标题标 `zh-CN`；这些区域里的界面文字（复制按钮、脚注标题等）再标回界面语言 —— 备选：整页一个语言 —— WCAG 2.2 SC 3.1.2（AA）要求能读出每段内容的语言 —— Agent 自定 —— 依据 design.md §7。文章没有语言字段，一律按中文；以后出现英文文章或他人文章时另开 change 加字段。浏览器标签里的中文文章标题不单独标注。
- **D7 两种语言同一地址，不加 `hreflang`、不分 `/en/`** —— 备选：分地址 —— 只换界面不换内容，分地址会让同一篇文章出现两份 —— Agent 自定 —— 依据 prod.md §7 URL/SEO。Google 抓取时不带 `Accept-Language`，看到中文版。
- **D8 关闭脚本时按服务器画的语言显示，隐藏按钮** —— 备选：按钮做成表单提交到服务器 —— 为此新增写 Cookie 的接口不值得 —— Agent 自定 —— 依据 design.md §8。
- **D9 日期两种语言都用 YYYY-MM-DD；英文阅读时长写「N min read」** —— 备选：英文写 Dec 20, 2026 —— 主页的文章日期两种语言也是 YYYY-MM-DD —— Agent 自定 —— 依据 prod.md §6、design.md §9。
- **D10 其他规格里写明的中文文字按「中文界面」理解，用一条需求说明** —— 备选：逐条 MODIFIED 四个能力 —— 超过 3 个能力的上限，且行为没变 —— Agent 自定 —— 依据 sdd-standard §2。
- **D11 本分支改基线**：prod.md §1 与「已确认的默认值」去掉「不做多语言」、能力地图加 `site-language`；design.md §7「语言」与 §9 改为中英两套 —— 备选：只记偏离 —— 基线与 owner 的话直接冲突 —— Agent 自定（改法），做英文本身人确认 —— 偏离基线：docs/baseline/prod.md §1、docs/baseline/design.md §7 §9，需基线维护人在 G1 批准。
- **D12 拆成两个 change**：本 change（语言）在先；`add-account-entry`（登录 / 账号与账号语言）在后 —— 备选：合成一个 —— 能力超过 3 个、任务超过 15 条，且后者要等登录服务 —— Agent 自定 —— 依据 sdd-standard §2。
- **D13 从后退缓存恢复时重读 `blog_lang`；其他打开的标签页下次载入时跟上，两个标签页点得不一样以后点的为准** —— 备选：跨标签页实时同步 —— 主页也不做实时同步 —— Agent 自定 —— 依据 design.md §6。
- **D14 服务器怎么知道是写作页**：现有请求代理给 `/write` 下的请求加内部请求头 `x-ui-fixed`，外层版式据此写 `html lang`；浏览器内换页后按当前路径判断 —— 备选：只在浏览器里改 `lang`（首屏标错） —— Agent 自定 —— 依据 arch.md §4。
- **D15 语言按钮是页眉最右的控件（宽屏），左外边距照主页 `space-4`**：宽屏上贴内容区右边缘的是它，不再是「账号」；导航仍靠右排在它左侧 —— 备选：不加左外边距 —— 主页有这 16px；`update-site-nav` 的场景「放大字号时换行」要求导航右边缘贴内容区，只在按钮挤不进导航那一行时成立（见 Risks） —— Agent 自定 —— 依据 design.md §8。

### 各情形下显示什么

| 情形 | 显示 | 会不会闪 |
|---|---|---|
| 第一次打开 | 浏览器语言 | 不会 |
| 刷新、点链接换页、新标签页、重开浏览器 | 记住的；没点过按浏览器语言 | 不会 |
| 两个标签页点得不一样 | 各自保持，下次载入都用后点的 | 不会 |
| 后退缓存回来 | 先是离开时的语言，随即换成记录的 | 换过语言时，旧语言会露一下 |
| 超过 400 天没打开博客，或清了 Cookie | 浏览器语言 | 不会 |
| 关闭脚本 | 按已有 Cookie 或浏览器语言；没有按钮，不续期 | 不会 |
| 禁用 Cookie | 点击只管当前页面 | 不会 |

账号语言在 `add-account-entry`。只上本 change 时，登录读者和没登录一样：点的语言记在这个浏览器里，不进账号、不跨设备。`add-account-entry` 上线后，账号里已有语言的读者以账号为准（这段时间在博客点的会被盖掉一次）；账号里没有语言的，继续用记住的，且不自动写进账号。

## 浏览器里存什么与隐私政策

两个 change 合起来只有一个 Cookie `blog_lang`，不用 localStorage、sessionStorage。下面的政策文字两个 change 一次写全（V3.4，只让大家重新同意一次），由 owner 转登录服务；本 change 上线前它要先上线。

| 项 | 内容 |
|---|---|
| 名字 | `blog_lang` |
| 值 | `zh`、`en`（没登录时在博客点的）；`zh.account`、`en.account`（来自账号）；`en.unsaved.zh` 这类（登录时点了、没能存进账号；后一段是当时账号里的语言 `zh`、`en` 或 `none`）。带后缀的值由 `add-account-entry` 引入 |
| 有效期 | `Max-Age=34560000`（400 天），整页载入时续期 |
| 属性 | `Path=/; SameSite=Lax`，https 下 `Secure`；不设 `Domain`；没有 `HttpOnly`（页面脚本要读） |
| 什么时候设 | 只由博客服务器在 `/ui-language` 的响应头里设：点语言按钮时；问到账号语言时；带着它整页载入时续期 |
| 什么时候清 | 页面问到「未登录」时清掉带后缀的值；问到已登录但账号没选过语言时清掉 `.account`（和上一个账号留下的 `.unsaved.zh/en`）；400 天没打开博客后过期；读者自己清 |

原来拟加的那句「博客的服务器收不到这个答复，也不保存」不再成立：账号里的语言会记进 Cookie。带后缀的值也让博客服务器看得出这个浏览器登录过账号，所以政策不能写「看不到有没有登录」。

### 中文

**（二）表格和「退出登录时……」一段之后，新增一段：**
博客另有一个与登录无关的 Cookie blog_lang，只发给 blog.curryxu.com，用来记住博客用中文还是英文显示，网页脚本可以读取它。里面是 zh 或 en：您在博客点选的语言（不带标记）；或者您账号里选的语言（带 account 标记）；或者您登录时在博客点选、但还没能存进账号的语言（带 unsaved 标记，并记下当时账号里的语言）。它在浏览器里最长保存 400 天，每次打开博客重新计算。博客页面发现您已退出登录时，会删除带标记的内容；发现您已登录但账号里没有选过语言时，会删除账号留下的内容。您也可以在浏览器里清除它。

**（二）`cx_refresh` 一行「发给谁」改为：** 只发给 curryxu.com 的登录接口（三个站的网页向这个接口续期或退出时，以及博客页面询问您是否已登录、保存界面语言时，也会带上）

**（十一）整项改为：**
（十一）博客：阅读博客不需要登录，没有评论，也不要求您填写任何内容。
打开博客的页面时，您的浏览器会向 curryxu.com 的登录接口询问您是否已登录，以及您在账号里选过的界面语言，用来决定显示「登录」还是「账号」、用哪种语言。是否已登录这个答复，博客不保存，也不发给博客的服务器。账号里选过的语言会记进 Cookie blog_lang（见第（二）项），下次打开时直接用它显示。
博客的服务器能从 blog_lang 看到语言是 zh 还是 en，并能从标记看出它是否来自账号（也就看得出这个浏览器登录过账号）。blog_lang 里没有账号编号等身份信息。
您已登录时在博客点「English」或「中文」，所选语言会保存到您的账号，curryxu.com 和博客在您的其他设备上也会使用。
和访问其他网站一样，第（八）项所说的访问日志仍会记录；如果您已登录，浏览器会把 cx_access 一并发给博客。看文章和记语言时，博客不读取它；打开写作后台或在那里操作时，博客会读取它，用来确认您是不是博客作者、是否通过了两步验证。博客不保存它。以后博客增加评论等功能时，我们会先更新本政策。

**「本次更新的主要变化」加：** 博客支持中英文切换，用 Cookie blog_lang 记住语言；打开博客页面时会询问您是否已登录；登录后在博客切换语言会保存到账号。

### English

**(2) Add a paragraph after the cookie table and "Both cookies are cleared when you log out...":**
The blog also has a cookie that is not used for logging in, blog_lang. It is sent only to blog.curryxu.com, remembers whether the blog is shown in Chinese or English, and can be read by page scripts. It contains zh or en: the language you picked on the blog (unmarked); or the language chosen in your account (marked "account"); or a language you picked on the blog while logged in that could not yet be saved to your account (marked "unsaved", together with the language your account had then). It is kept in the browser for up to 400 days, counted again each time you open the blog. When a blog page finds that you have logged out, it deletes marked content; when it finds that you are logged in but your account has no chosen language, it deletes what an account left behind. You can also clear it in your browser.

**(2) `cx_refresh`, "Sent to" becomes:** Only the login endpoints on curryxu.com (it is also sent when a page on any of the three sites renews or ends your session there, and when a blog page asks whether you are logged in or saves your interface language)

**(11) Replace with:**
(11) Blog: you do not need to log in to read the blog, there are no comments, and you are not asked to enter anything.
When you open a page of the blog, your browser asks the login endpoint on curryxu.com whether you are logged in and which interface language you chose in your account, to decide whether to show "Sign in" or "Account" and which language to use. The blog does not store whether you are logged in and does not send it to the blog's server. A language chosen in your account is recorded in the blog_lang cookie (see item (2)) so that the next page is shown in it right away.
The blog's server can see from blog_lang whether the language is zh or en, and from the mark whether it came from an account (and therefore that this browser has been logged in). blog_lang contains no account number or other identity information.
If you are logged in and choose "English" or "中文" on the blog, your choice is saved to your account and is also used by curryxu.com and the blog on your other devices.
As with any website, the access logs described in item (8) are still recorded; if you are logged in, your browser also sends cx_access to the blog. When you read posts or when the language is recorded, the blog does not read it; when you open the writing dashboard or do something there, the blog reads it to check whether you are the blog author and whether you passed two-step verification. The blog does not store it. If the blog adds comments or similar features later, we will update this Policy first.

**"Main changes in this update", add:** the blog can be shown in Chinese or English and remembers the language in the blog_lang cookie; blog pages ask whether you are logged in; and a language you choose on the blog while logged in is saved to your account.


## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| prod.md §1 不做多语言 | 中英两套界面 | 是：D1、D11 |
| prod.md §4 BR-2 URL 不可变 | 地址不变 | 否 |
| prod.md §4 BR-9 个人信息最小化 | Cookie 只记 zh 或 en，不带标识 | 否 |
| prod.md §8 AC-1、AC-2、AC-4、AC-5 | 不适用：不改可见性与权限，无登录功能、无成本、不存个人数据 | 否 |
| prod.md §8 AC-3 | 无外部服务；Cookie 写不进时有场景 | 否 |
| prod.md §8 AC-6 | 空状态与错误状态有英文场景 | 否 |
| arch.md §3 分层 | 文字表与上下文在 `lib/i18n`，`components` 不引用 `features` | 否 |
| arch.md §4 服务端优先 | 首屏仍由服务器渲染；只有会换的文字是客户端组件 | 否 |
| arch.md §4 禁止组件内散落 fetch | `POST /ui-language` 是站点自己的地址，不在后端 OpenAPI 里；请求集中在 `lib/i18n` | 否 |
| arch.md §5 测试 | 单元与组件、端到端、可访问性 | 否 |
| arch.md §6 文章页首屏 JS ≤ 150 KB | 现有体积用例复跑；只加文字表，不加依赖 | 否 |
| arch.md §7 隐私、依赖 | 不引入第三方脚本和依赖 | 否 |
| design.md §2.1 令牌 | 按钮只用现有令牌 | 否 |
| design.md §7 语言 `zh-CN` | 随界面语言 | 是：D11 |
| design.md §7 可访问性 | 按钮 44×44、读屏名称随语言、axe 复查 | 否 |
| design.md §8 响应式 | 320px 英文无横向滚动 | 否 |
| design.md §9 简体中文 | 增加英文 | 是：D11 |

## Risks / Trade-offs

- [隐私政策没先上线就合并] 合并即发布 → plan Task 1 与任务 1.1 要求先确认线上政策含上面那段；没有就停。
- [英文浏览器的读者上线当天就看到英文界面、中文文章] → 这是顺序规则的结果，点「中文」即可。
- [主页上点了 English，来博客仍可能是中文] 两个站各记各的，主页记在它自己的标签页里 → 登录且账号里有语言时由下一个 change 带过来；访客不带。
- [主页按标签页记，博客按浏览器记] 同一浏览器两个标签页想看不同语言做不到。
- [Safari 的行为按 WebKit 文档推断，没在 iPhone 上试] → Workflow follow-up 里点一次后隔 8 天以上复查。
- [`/ui-language` 失败] 这次的选择只管当前页面。
- [点完按钮马上整页换页] 下一页的请求可能早于 Cookie 写好，仍是旧语言；请求带 `keepalive` 照样发完，再下一页正确。
- [有记录的读者每次整页载入多一个小请求] 不挡页面显示。
- [全部页面因读请求头而每次现画] 现在公开页面本来就每次现画；以后加 CDN 时缓存键要带 `Accept-Language` 与 `blog_lang`。
- [与 `add-image-upload`] 两边都改 `renderMarkdown.tsx`；它还改 `arch.md`、`post-reading` 与 `post-authoring` 规格，本 change 不写这三处的增量。后合并的一方先合入 main；它新增的 `/write/images` 落在 D5 的前缀内，保持中文。
- [以后新增界面文字忘了配英文] 类型检查保证两张表键一致；直接写在组件里的中文只能靠评审发现，verify 时用英文打开各公开页面逐页查一遍。

## Migration Plan

没有数据与公开地址变化，站点新增 `POST /ui-language`。顺序：隐私政策含 Cookie 说明并上线 → `update-site-nav` 归档上线 → 本 change。回滚：回滚到上一个镜像；浏览器里剩下的 `blog_lang` 无人读取，最长 400 天后过期。

## Test Strategy

| 规格场景 | 层 |
|---|---|
| 界面语言的决定 | 单元（取语言函数）+ 端到端（`locale`） |
| 语言按钮、选择的保留、回到旧页面 | 组件 + 端到端 |
| `POST /ui-language` | 单元（Route Handler） + 端到端 |
| 打开时直接是目标语言 | 端到端（直接请求 HTML；`javaScriptEnabled: false`） |
| 英文界面的文字 | 组件（逐条）+ 端到端 |
| 内容保持原文并标明语言、写作页面固定中文 | 组件 + 端到端 |
| 其他规格的中文文字 | 现有用例在 `zh-CN` 下不改即通过 |
| 窄屏、点击范围、无障碍 | 端到端（量尺寸、axe） |
| 搜索引擎看到的语言 | 端到端（不带请求头） |
| site-shell 两条 MODIFIED | 组件 + 端到端（随导航用例改；右边缘的断言由「账号」改量语言按钮） |
| integration-curryxu | 端到端（`public-pages`） |

现有端到端默认浏览器语言要在 Playwright 配置里固定为 `zh-CN`，否则默认 en-US 会让中文断言全部失败。

## Open Questions

提交 16e67fa（docs(spec): approve add-english-ui）记的「owner 批准」未经 owner 确认，作废；本 change 仍停在 G1。

- **Q1 中英对照表**里有没有要改的词，特别是作者简介那一句。未答复。

已定：写作页这次不放按钮（D5）；长期记住（D2）；账号语言优先（`add-account-entry`）。退出登录后语言怎么办等账号相关的问题在 `add-account-entry`。
