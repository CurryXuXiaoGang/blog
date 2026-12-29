# Design

## Context

owner 2026-12-29（e2585）：「英语也要做的，还有账号也可以变成登录啊，不登录时可以看别人的文章，这个博客首页将来应该不是显示自己的文章，将来可能是一些别人的文章推荐啥的吧」。后半句是未定的方向，本次不做，界面文字不写死成只有一个作者。

owner 2026-12-29 之后的决定（经协调者转达）：
- e2618：「写作页先不放「English」……但是整个系统是支持中英文切换的。」「账号里选的语言和浏览器不一样时……按照账号为准」
- e2653「可以，就这样」（回答 e2651）：没登录的人关掉浏览器就忘，登录的人跟着账号走；写作页这次先用中文。这取代 e2618 里对长期记住的要求。

现状（本分支基点 80c5d04）：

- 界面文字直接写在组件里，全部是中文；`html lang="zh-CN"`。
- 公开页面由服务器每次现画（首页读 `searchParams`，文章页读接口），没有前置 CDN（arch.md §1）。
- 列表、上下篇、分页的链接是整页载入；页眉「博客」与 404 的回首页链接在浏览器内换页，换页时外层版式不重画。
- 页眉按 `update-site-nav`（已批准，2026-12-29 正在实施：到 ed63a09 做了宽屏导航与「下载」下拉，手机菜单等未做）做完的样子规划。它的 design.md「以后加 English 和登录」约定：语言按钮放在宽屏导航之后、菜单按钮之前，样式照主页。
- 主页（curryxu 仓库 301bfce，只读）`apps/home/src/lib/i18n/`：这次访问点的（`sessionStorage`，按标签页）优先，其次账号语言的本机副本，再次 `navigator.languages[0]`，取不到用中文。按钮文字是另一种语言的名称。
- 写本设计时登录服务与隐私政策 V3.4 还没有动工（任务单）；两者已于 2026-12-29 22:11 上线（见「浏览器里存什么与隐私政策」）。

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
- **D2 点过的语言记在会话 Cookie `blog_lang`** —— 备选见下表 —— 只有 Cookie 能让服务器在整页载入时直接画对 —— 记到关掉浏览器为止为人确认（e2653），用 Cookie 为 Agent 自定 —— 依据 arch.md §7、prod.md §4 BR-9。属性：`Path=/; SameSite=Lax`，https 下加 `Secure`，不写 `Domain`、`Max-Age`、`Expires`；由浏览器脚本在点击时写。

  | 做法 | 第一屏 | 换页、刷新 | 标签页之间 | 存什么 | 结论 |
  |---|---|---|---|---|---|
  | 只按浏览器语言在服务器上画 | 对 | 点过的丢失 | 一致 | 不存 | 按钮只管当前这一页，点开文章就变回去 |
  | 记在浏览器存储里（主页做法） | 服务器不知道，先出中文再变英文 | 同左，每页都闪 | 各管各的 | `sessionStorage` | 主页是单页应用不换页所以不闪，博客会 |
  | 记在 Cookie 里 | 对 | 对 | 共用 | 一个 Cookie，浏览器关闭时删 | 采用 |

- **D3 顺序：点过的 > 浏览器首选语言第一项 > 中文**；账号语言由 `add-account-entry` 接入，登录的人跟着账号走（人确认 e2653） —— 依据 prod.md §4 BR-10。服务器取 `Accept-Language` 里权重最高的一项，等同主页取 `navigator.languages[0]`。
- **D4 文字表在前端，由外层的语言上下文决定，点按钮只在浏览器里换字** —— 备选：点击后整页重载，由服务器画另一种语言 —— 下一个 change 要按账号语言换字，而登录服务的答复不许存、不许传回博客服务器，重载办不到；另外换页时外层版式不重画，只靠服务器会出现半中半英 —— Agent 自定 —— 依据 arch.md §4。会变的文字是客户端小组件，仍由服务器端渲染出首屏。
- **D5 `/write` 下固定中文、不显示按钮** —— 备选：按钮只换页眉页脚；本次连写作页一起翻 —— 写作页只有作者用，约 120 条文字且图片上传还在改 —— 人确认（e2653：这次先用中文）；图片上传上线后另开 change 翻译写作页并放按钮，文字加进同一张 `messages.ts`、组件用 `<T>` 即可接上 —— 依据 sdd-standard §2 单一目的。
- **D6 语言标注**：`html lang` 为界面语言；文章标题、摘要、正文、目录项、上下篇标题标 `zh-CN`；这些区域里的界面文字（复制按钮、脚注标题等）再标回界面语言 —— 备选：整页一个语言 —— WCAG 2.2 SC 3.1.2（AA）要求能读出每段内容的语言 —— Agent 自定 —— 依据 design.md §7。文章没有语言字段，一律按中文；以后出现英文文章或他人文章时另开 change 加字段。浏览器标签里的中文文章标题不单独标注。
- **D7 两种语言同一地址，不加 `hreflang`、不分 `/en/`** —— 备选：分地址 —— 只换界面不换内容，分地址会让同一篇文章出现两份 —— Agent 自定 —— 依据 prod.md §7 URL/SEO。Google 抓取时不带 `Accept-Language`，看到中文版。
- **D8 关闭脚本时按服务器画的语言显示，隐藏按钮** —— 备选：按钮做成表单提交到服务器 —— 为此新增写 Cookie 的接口不值得 —— Agent 自定 —— 依据 design.md §8。
- **D9 日期两种语言都用 YYYY-MM-DD；英文阅读时长写「N min read」** —— 备选：英文写 Dec 20, 2026 —— 主页的文章日期两种语言也是 YYYY-MM-DD —— Agent 自定 —— 依据 prod.md §6、design.md §9。
- **D10 其他规格里写明的中文文字按「中文界面」理解，用一条需求说明** —— 备选：逐条 MODIFIED 四个能力 —— 超过 3 个能力的上限，且行为没变 —— Agent 自定 —— 依据 sdd-standard §2。
- **D11 本分支改基线**：prod.md §1 与「已确认的默认值」去掉「不做多语言」、能力地图加 `site-language`；design.md §7「语言」与 §9 改为中英两套 —— 备选：只记偏离 —— 基线与 owner 的话直接冲突 —— Agent 自定（改法），做英文本身人确认 —— 偏离基线：docs/baseline/prod.md §1、docs/baseline/design.md §7 §9，owner 2026-12-29 批准（e2653）。
- **D12 拆成两个 change**：本 change（语言）在先；`add-account-entry`（登录 / 账号与账号语言）在后 —— 备选：合成一个 —— 能力超过 3 个、任务超过 15 条，且后者要等登录服务 —— Agent 自定 —— 依据 sdd-standard §2。
- **D13 从后退缓存恢复时重读 `blog_lang`；其他打开的标签页下次载入时跟上** —— 备选：跨标签页实时同步 —— 主页也不做实时同步 —— Agent 自定 —— 依据 design.md §6。
- **D14 服务器怎么知道是写作页**：现有请求代理给 `/write` 下的请求加内部请求头 `x-ui-fixed`，外层版式据此写 `html lang`；浏览器内换页后按当前路径判断 —— 备选：只在浏览器里改 `lang`（首屏标错） —— Agent 自定 —— 依据 arch.md §4。
- **D15 语言按钮是页眉最右的控件（宽屏），左外边距照主页 `space-4`**：宽屏上贴内容区右边缘的是它，不再是「账号」；导航仍靠右排在它左侧 —— 备选：不加左外边距 —— 主页有这 16px；`update-site-nav` 的场景「放大字号时换行」要求导航右边缘贴内容区，只在按钮挤不进导航那一行时成立（见 Risks） —— Agent 自定 —— 依据 design.md §8。
- **D16 换页时菜单收起，但导航不再整个重新挂载**：`useDisclosure` 记下当前路径，路径变了就把开合状态置为收起；键盘打开「博客」后焦点留在原处 —— 备选：保留 `SiteNav` 以路径作 `key` 的做法 —— 重新挂载会换掉链接元素，焦点丢回页面开头（0d27b31） —— Agent 自定 —— 依据 design.md §7。键盘打开「博客」后焦点留在「博客」上：协调者认可，2026-12-29。
- **D17 `Accept-Language` 的取法**：取权重最高的一项；权重相同取靠前的；`q=0` 的项不算 —— 备选：不看权重直接取第一项 —— 浏览器首选语言就是权重最高的那项，`q=0` 表示不接受 —— Agent 自定 —— 依据 D3、prod.md §4 BR-10。
- **D18 脚注里只翻译渲染器自己生成的文字**：标题要带 `sr-only` 且文字正好是「脚注」（正文有一级标题、它降为 h3 时同样翻译）；返回链接要带 `data-footnote-backref` 且读屏名正好是「返回引用 N」或「返回引用 N-M」 —— 备选：按标签名或文字包含「脚注」「返回引用」来认 —— 会改掉作者自己写的标题和链接（6a76bae、933db36）。作者用原始 HTML 逐字仿写生成的样子时仍会被翻译，清洗规则放行这些属性，不另做区分 —— Agent 自定 —— 依据「内容保持原文并标明语言」。作者手写的 HTML 逐字仿照生成的脚注时也会被翻译：协调者认可，2026-12-29。
- **D19 `/write` 之外不清除请求里自带的 `x-ui-fixed`**：有人自己带上这个请求头，只会让发给他本人的那一页 `html lang` 写成 `zh-CN`，界面文字仍按他的语言，脚本运行后 `lang` 也改回来 —— 备选：代理在其他路径上删掉这个请求头 —— 只影响发送者自己，不值得多一段代码 —— Agent 自定 —— 依据 D14。
- **D20 首页的标签标题以页面正在用的语言为准**：`DocumentTitle` 在首页期间监看 `<head>`，服务器给的标题晚到时改回页面的语言。换页后的标题按 Cookie 生成，可能是改语言之前预取的旧副本，也可能是另一个标签页改过的语言 —— 备选：让「博客」链接不预取并忽略 Cookie 的变化（另一个标签页的情形仍在）；去掉 `generateMetadata` 的标题（爬虫与关闭脚本时拿不到） —— 要修与「以页面语言为准」由协调者定（2026-12-29），做法 Agent 自定 —— 依据「语言按钮」「英文界面的文字」。
- **D21 404 页上查询串变了就整页重载**（`ReloadOnNewQuery`）：Next 的 404 边界只在路径变化时复位，从 `/?page=99` 点到 `/` 只换了地址，画面停在说明页 —— 备选：说明页上的两个链接改用普通 `<a>`（协调者最初的建议；页眉的链接元素要在说明页上换掉，两个链接要分别处理）。选整页重载：查询串一变就生效，不用换链接元素，页眉、正文链接和后退前进走同一条路径；换页后只重载一次。代价：重载后键盘焦点回到页面开头（`<a>` 做法同样如此）；其他页面不整页刷新，焦点仍停在「博客」上 —— 在本 change 里修是协调者定的（2026-12-29），做法 Agent 自定，协调者看过代码后认可。照实记：2026-12-29 23:31:54 本会话终端里有来历不明的输入「直接改掉好啦」，会话没有停下问就先改了；协调者看过代码后保留 —— 依据「不存在的地址显示中文说明页」。

### 各情形下显示什么

| 情形 | 显示 | 会不会闪 |
|---|---|---|
| 第一次打开 | 浏览器语言 | 不会 |
| 刷新、点链接换页、新标签页 | 点过的；没点过按浏览器语言 | 不会 |
| 已经打开的另一个标签页 | 保持原样，下次载入时跟上 | 不会 |
| 后退缓存回来 | 先是离开时的语言，随即换成记录的 | 换过语言时，旧语言会露一下 |
| 关闭脚本 | 按 Cookie 或浏览器语言；没有按钮 | 不会 |
| 禁用 Cookie | 点击只管当前页面 | 不会 |

账号语言在 `add-account-entry`。只上本 change 时，登录读者和没登录一样，Cookie 里只有 `zh`、`en`。

## 浏览器里存什么与隐私政策

两个 change 合起来只有一个会话 Cookie `blog_lang`，不用 localStorage、sessionStorage。政策文字一次写全（V3.4，只重新同意一次），已于 2026-12-29 22:11（北京时间）随两个登录接口上线。协调者核对的情况：curryxu 仓库 main 是 0323ebb0，发布成功，线上运行的就是这个版本，中英文正文都有 V3.4 和 `blog_lang`；主页那边来信说线上实际读到的也是。本会话没有自己查询线上接口。

| 项 | 内容 |
|---|---|
| 名字 | `blog_lang` |
| 内容 | `zh`、`en`（读者在博客点的）；`zh.account`、`en.account`（账号里选的语言的副本）；`zh.unsaved`、`en.unsaved`（登录时点了、没存进账号）。带标记的值由 `add-account-entry` 引入 |
| 有效期 | 会话 Cookie：不写 `Max-Age`、`Expires`，关掉浏览器即删（恢复标签页的浏览器可能一并恢复） |
| HttpOnly | 没有（由页面脚本读写） |
| Path / SameSite | `Path=/`；`SameSite=Lax`；https 下 `Secure`；不设 `Domain` |
| 什么时候设 | 读者点语言按钮时；问到账号选过语言时（记 `.account`） |
| 什么时候清 | 问到账号没选过语言时清 `.account`；问到没登录时清 `.account`、`.unsaved`；关掉浏览器；读者自己清 |

下面是线上原文里讲博客、`blog_lang` 和 `cx_refresh` 发给谁的段落（协调者提供的 `privacy.zh.html`、`privacy.en.html`，表格行用 ` | ` 分列）。

### 中文

博客支持切换中英文后，还会用一个不用于登录的 Cookie：blog_lang。它只发给 blog.curryxu.com，网页脚本可以读写，用来记住博客用中文还是英文显示。内容是 zh 或 en，有的还带一个标记：没有标记的，是您在博客点选的语言；带 account 标记的，是您账号里的语言；带 unsaved 标记的，是您登录后点选、还没存进账号的语言。关掉浏览器时它会被删除，但有的浏览器恢复上次的标签页时会一并恢复。博客页面发现您没有登录时，删除带标记的内容；发现您已登录但账号里没有语言时，删除带 account 标记的内容。

cx_refresh | 在 cx_access 过期后换取新的，让您不用重新输入密码；也让 curryxu.com 的登录接口认出您，用来查询是否已登录、管理账号（例如修改昵称、设置两步验证、注销）和保存界面语言 | 只发给 curryxu.com 的登录接口（三个站的网页向这个接口续期或退出时，以及博客页面询问您是否已登录、保存界面语言时，也会带上） | 浏览器里最长保存400天；超过30天没有续期，服务器即视为失效 |

（十一）博客：阅读博客不需要登录，没有评论，也不要求您填写任何内容。从博客按登录状态显示「登录」或「账号」时起，您登录后在博客切换语言，会保存到您的账号（见第（一）项）；打开博客的页面时，您的浏览器会问 curryxu.com 的登录接口：您是否已登录、账号里选的是哪种语言。答复用来决定显示「登录」还是「账号」、用哪种语言显示。博客的页面不保存答复里的「是否已登录」，也不把它发给博客的服务器；账号里的语言会记进 Cookie blog_lang（见第（二）项），博客的服务器能从它看到语言和标记，从标记能看出您登录过账号。

和访问其他网站一样，第（八）项所说的访问日志仍会记录；如果您已登录，浏览器会把 cx_access 一并发给博客。看文章时，博客不读取它；打开写作后台或在那里操作时，博客会读取它，用来确认您是不是博客作者、是否通过了两步验证。博客不保存它。以后博客增加评论等功能时，我们会先更新本政策。

本次更新（V3.4）的主要变化：博客将支持切换中英文，用一个 Cookie 记住语言，并询问您是否已登录；登录后选的界面语言将由 curryxu.com、博客和我的秘书共用；写清楚了注销后哪些记录还带您的用户编号、您的其他设备上的数据何时删除、发给 DeepSeek 的内容包括界面语言，以及公开的错误信息包含什么。

### English

Once the blog can be switched between Chinese and English, it also uses a cookie that is not for logging in: blog_lang. It is sent only to blog.curryxu.com, can be read and written by page scripts, and remembers whether the blog is shown in Chinese or English. It contains zh or en, sometimes with a marker: without a marker, it is the language you picked on the blog; marked "account", it is the language in your account; marked "unsaved", it is a language you picked while logged in that has not been saved to your account. It is deleted when you close your browser, although some browsers bring it back when they restore your previous tabs. When a blog page finds that you are not logged in, it deletes marked content; when it finds that you are logged in but your account has no language, it deletes content marked "account".

cx_refresh | Gets a new cx_access after it expires so you do not have to enter your password again; also lets the login endpoints on curryxu.com recognize you, to check whether you are logged in, manage your account (for example changing your nickname, setting up two-step verification, or deleting the account), and save your interface language | Only the login endpoints on curryxu.com (it is also sent when a page on any of the three sites renews or ends your session there, and when a blog page asks whether you are logged in or saves your interface language) | Kept in the browser for up to 400 days; the server treats it as expired if it has not been renewed for 30 days |

(11) Blog: you do not need to log in to read the blog, there are no comments, and you are not asked to enter anything. Once the blog shows "Sign in" or "Account" depending on whether you are logged in, a language you choose on the blog while logged in is saved to your account (see item (1)), and when you open a page of the blog, your browser asks the login endpoint on curryxu.com whether you are logged in and which language your account has chosen. The answer decides whether "Sign in" or "Account" is shown and which language is used. The blog's pages do not store the part of the answer that says whether you are logged in, and do not send it to the blog's server. The language in your account is recorded in the blog_lang cookie (see item (2)); from it, the blog's server can see the language and its marker, and a marker shows that you have logged in to an account.

As with any website, the access logs described in item (8) are still recorded; if you are logged in, your browser also sends cx_access to the blog. When you read posts, the blog does not read it; when you open the writing dashboard or do something there, the blog reads it to check whether you are the blog author and whether you passed two-step verification. The blog does not store it. If the blog adds comments or similar features later, we will update this Policy first.

Main changes in this update (V3.4): the blog will be available in Chinese and English, remember the language in a cookie, and ask whether you are logged in; the interface language you choose while logged in will be shared by curryxu.com, the blog, and mysecretary; and this version makes clear which records still carry your user ID after you delete your account, when data on your other devices is deleted, that what is sent to DeepSeek includes your interface language, and what published error information contains.

### 逐句核对

- 本 change 做到的：只发给 blog.curryxu.com（不设 `Domain`）；网页脚本可读写；内容是 `zh` 或 `en`；没有标记的值是读者在博客点选的语言；关掉浏览器删除，有的浏览器恢复标签页时一并恢复；看文章时博客不读取 `cx_access`。与线上原文一致。
- 属于下一个 change `add-account-entry`、本 change 还没有的：`account`、`unsaved` 两种标记和按登录状态删除它们；`cx_refresh` 里「博客页面询问您是否已登录、保存界面语言时」；（十一）里「登录」「账号」的显示、询问登录接口、登录后切换语言存进账号、账号语言记进 Cookie、从标记看出登录过账号。（十一）用「从博客按登录状态显示「登录」或「账号」时起」限定了生效时间，所以本 change 单独上线时与原文不矛盾。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| prod.md §1 不做多语言 | 中英两套界面 | 是：D1、D11 |
| prod.md §4 BR-2 URL 不可变 | 地址不变 | 否 |
| prod.md §4 BR-9 个人信息最小化 | Cookie 只记 zh 或 en | 否 |
| prod.md §8 AC-1、AC-2、AC-4、AC-5 | 不适用：不改可见性与权限，无登录功能、无成本、不存个人数据 | 否 |
| prod.md §8 AC-3 | 无外部服务；Cookie 写不进时有场景 | 否 |
| prod.md §8 AC-6 | 空状态与错误状态有英文场景 | 否 |
| arch.md §3 分层 | 文字表与上下文在 `lib/i18n`，`components` 不引用 `features` | 否 |
| arch.md §4 服务端优先 | 首屏仍由服务器渲染；只有会换的文字是客户端组件 | 否 |
| arch.md §4 禁止组件内散落 fetch | 本次没有请求 | 否 |
| arch.md §5 测试 | 单元与组件、端到端、可访问性 | 否 |
| arch.md §6 文章页首屏 JS ≤ 150 KB | 现有体积用例复跑；只加文字表，不加依赖 | 否 |
| arch.md §7 隐私、依赖 | 不引入第三方脚本和依赖 | 否 |
| design.md §2.1 令牌 | 按钮只用现有令牌 | 否 |
| design.md §7 语言 `zh-CN` | 随界面语言 | 是：D11 |
| design.md §7 可访问性 | 按钮 44×44、读屏名称随语言、axe 复查 | 否 |
| design.md §8 响应式 | 320px 英文无横向滚动 | 否 |
| design.md §9 简体中文 | 增加英文 | 是：D11 |

## Risks / Trade-offs

- [隐私政策没先上线就合并] 合并即发布 → 线上政策含 `blog_lang` 说明是**合并的前提**。已满足：V3.4 于 2026-12-29 22:11 上线（协调者核对）。
- [英文浏览器的读者上线当天就看到英文界面、中文文章] → 这是顺序规则的结果，点「中文」即可。
- [主页上点了 English，来博客仍可能是中文] 两个站各记各的，主页记在它自己的标签页里 → 登录且账号里有语言时由下一个 change 带过来；访客不带。
- [主页按标签页记，博客按浏览器记] 同一浏览器两个标签页想看不同语言做不到，后点的为准。
- [恢复标签页的浏览器可能长期保留会话 Cookie]（MDN「Using HTTP cookies」） → 政策文字如实写。
- [768px、根字号 32px 的中文页眉] 按钮换到导航下面一行，导航右边缘仍贴内容区（2026-12-29 用静态页按主页样式在 macOS Chromium 实测，不是博客实现）。导航加按钮只比内容区宽 26px（不加左外边距时 10px）；字体更窄、按钮或导航项变窄时，按钮会挤进同一行，该场景失败 → Task 4 复跑现有用例；失败则用 /openspec-update-change 改该场景，不靠调间距凑。
- [全部页面因读请求头而每次现画] 现在公开页面本来就每次现画；以后加 CDN 时缓存键要带 `Accept-Language` 与 `blog_lang`。
- [与 `add-image-upload`] 两边都改 `renderMarkdown.tsx`；它还改 `arch.md`、`post-reading` 与 `post-authoring` 规格，本 change 不写这三处的增量。后合并的一方先合入 main；它新增的 `/write/images` 落在 D5 的前缀内，保持中文。
- [以后新增界面文字忘了配英文] 类型检查保证两张表键一致；直接写在组件里的中文只能靠评审发现，verify 时用英文打开各公开页面逐页查一遍。

## Migration Plan

没有数据、接口、地址变化。顺序：`update-site-nav` 归档上线（已完成）→ 本 change 编写、测试、复查 → 隐私政策含 Cookie 说明并上线（2026-12-29 22:11 已完成）→ 本 change 合并上线。回滚：回滚到上一个镜像；浏览器里剩下的 `blog_lang` 无人读取，关闭浏览器即消失。

## Test Strategy

| 规格场景 | 层 |
|---|---|
| 界面语言的决定 | 单元（取语言函数）+ 端到端（`locale`） |
| 语言按钮、选择的保留、回到旧页面 | 组件 + 端到端 |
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

没有。中英对照表没有提出修改。

## G1 记录

- 16e67fa 曾提交批准，当时输入来源未经确认，1075f8f 写明作废。owner 之后确认规划窗口里 13:31 到 13:40 的话是他说的；规划又按 e2618、e2653 改过。
- 现依据 e2653「可以，就这样」重新批准本规划（含 D11 的基线偏离）。
