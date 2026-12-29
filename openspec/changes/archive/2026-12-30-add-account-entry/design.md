# Design

## Context

动机见 proposal.md。owner 原话（2026-12-29，e2585）：「英语也要做的，还有账号也可以变成登录啊，不登录时可以看别人的文章，这个博客首页将来应该不是显示自己的文章，将来可能是一些别人的文章推荐啥的吧」。

owner 2026-12-29（e2618）：「账号里选的语言和浏览器不一样时……按照账号为准」。

owner 2026-12-29（e2653「可以，就这样」，回答 e2651）：没登录的人关掉浏览器就忘，登录的人跟着账号走；写作页这次先用中文。这取代 e2618 里长期记住的要求。三个小处照推荐，两处基线偏离一并批准。

登录服务 2026-12-29 经协调者答复：保存语言的接口可以放行 https://blog.curryxu.com（带凭证、`Content-Type: application/json`，有一次预检，不要加别的头）；账号没同意当前协议时返回 403。

现状与前置（2026-12-29 核对）：

- `update-site-nav`：已批准（0c57e80），分支上有一个实现提交，另有未提交的改动，未归档。它的计划让导航组件 `SiteNav` 以当前路径作 `key`，换页即重新挂载。
- `add-english-ui`：提供语言上下文、`<T>`、中英文字表和会话 Cookie `blog_lang`（页面脚本写，值 `zh`、`en`）。它先上线时问不到登录状态，只会出现这两种值。
- 登录服务（curryxu 仓库 main 301bfce，只读）：契约 `docs/contracts/login.md` 与各分支里都还没有 `/api/auth/signed-in`。任务单给的约定：返回 `{"signedIn", "language": "zh"|"en"|null}`，要重新同意协议的人算已登录，不写 Cookie、不续期、`no-store`，只放行 `https://blog.curryxu.com` 带凭证的 GET。
- `cx_refresh` 只发给 curryxu.com，`Path=/api/auth`、`SameSite=Strict`（契约 §6）；博客与它同站，浏览器带凭证请求时会带上。`cx_access` 的 `Domain=curryxu.com`，也会一起带去。
- 主页做法（301bfce）：`useAccountEntry.ts` 1 秒兜底、之后到的答复仍应用、从后退缓存回来重查且不退回空白；`Header.tsx` 两个词叠在同一格；`lib/next-url` 要求 `next` 是绝对地址、来源在名单里（含 blog.curryxu.com）、长度 ≤ 2048，所以登录后能回到原文章。超长时登录页忽略 `next`。
- 保存语言的接口见契约第 6 版 3.2 节（`POST /api/auth/language`，认 `cx_refresh`，只返回 `{language}`，不延长会话；现只放行来源 https://curryxu.com；没同意当前协议返回 403，会话失效返回 401 并清掉两个登录 Cookie）。契约标注它尚未发布上线。`Content-Type: application/json` 不在免预检的三种里（Fetch 标准 <https://fetch.spec.whatwg.org/> 的 CORS-safelisted request-header），所以浏览器先发 OPTIONS；登录服务现在的跨域中间件只给 refresh、logout、account/delete 应答，要把本接口加上。
- 现有内容安全策略只有写作页的 `frame-ancestors`，没有 `connect-src`，博客这边不用放行。
- 我的秘书（mysecretary main，只读）让本机点过的优先于账号，登录时把本机选择写回账号；博客按 owner「以账号为准」和登录服务的约定不这样做。
- `deploy/smoke.sh` 要求首页 HTML 里有 `href="https://curryxu.com/account"`。

实施前核对（2026-12-29，代码已合入 `add-english-ui` 与 `update-site-nav`），与规划时不同的地方：

- 登录服务两个接口与隐私政策 V3.4 已于 2026-12-29 22:11 上线。约定以 curryxu 仓库 main 的 `docs/contracts/login.md` 第 7 版为准：signed-in 不按 IP 限流、不记日志；保存语言的接口放行博客，401 会清掉两个登录 Cookie，403 也带跨域头；**博客保存成功后不续期**；访问令牌多带 `language`、`language_rev`，博客后端不看。
- 站内换页不再重新挂载导航，菜单与下拉改为路径变化时收起。
- `DocumentTitle` 已经会监看标题并改回页面语言。
- 「页面不存在」页在查询串变化时整页重载。
- 导航条目的标识是文字表的键（账号项为 `account`）。
- `lib/login.ts` 已有 `loginUrl(authUrl, currentUrl)`，「登录」的地址用它。

## Goals / Non-Goals

**Goals:** 页眉按登录状态显示「登录」或「账号」；账号语言生效且同一次浏览器会话里第二页起不闪，已登录时点的语言记进账号；登录服务慢或不通时阅读不受影响；「是否已登录」不离开打开着的页面。

**Non-Goals:** 博客上的登录表单、续期、跨标签页实时同步、写作页面翻译、首页推荐他人文章。

## Decisions

- **D1 按登录状态显示「登录」或「账号」** —— 备选：固定「账号」 —— owner：「账号也可以变成登录啊」 —— 人确认（e2585） —— 依据 arch.md §7。
- **D2 由浏览器直接问登录服务，博客服务器不参与** —— 备选：博客服务器代问 —— `cx_refresh` 到不了博客服务器 —— Agent 自定（照与登录服务的约定） —— 依据 arch.md §7、prod.md §4 BR-10。
- **D3 请求放在 `lib/account/`，用原生 `fetch`** —— 备选：走生成的接口客户端 —— 它不在博客的 OpenAPI 里，生成不出来 —— Agent 自定 —— 依据 arch.md §3、§4。`credentials: 'include'`、`cache: 'no-store'`、不加请求头；10 秒后放弃（`AbortSignal.timeout`），免得请求一直挂着；失败、非 200、形状不对都当作「问不到」。
- **D4 状态放在外层版式的 `AccountEntryProvider` 里，页眉只读它** —— 备选：放在导航组件里 —— 「是否已登录」还要给语言上下文用，宽屏与手机菜单两处共用一次询问 —— Agent 自定 —— 依据 arch.md §4。没有 Provider 时按「答复之前」渲染，现有组件测试不受影响。
- **D5 查到前占位不可见，1 秒后显示「登录」，晚到的答复仍生效** —— 备选：先显示「账号」 —— 主页做法，且约定写明超过 1 秒或失败显示「登录」 —— Agent 自定 —— 依据 design.md §6。两个词叠在同一格占位。1 秒从请求发出算起。
- **D6 服务器画的初始内容是「账号」链接加隐藏样式，关闭脚本时样式不生效** —— 备选：服务器不画这一项 —— 关闭脚本时仍有入口，部署冒烟也照旧通过 —— Agent 自定；关闭脚本时写「账号」为人确认（e2653） —— 依据 design.md §8。用 `.pending { visibility: hidden }` 加 `@media (scripting: none)` 复原。
- **D7 「登录」的 `next` 取浏览器当前完整网址** —— 备选：服务器按请求拼 —— 只有浏览器知道完整网址 —— Agent 自定 —— 依据 design.md §6。路径变化时更新，指针按下与获得焦点时再取一次（站内换页可能只变查询参数）。
- **D8 登录服务地址用现有运行时变量 `AUTH_SERVICE_URL`，默认 https://curryxu.com，由外层版式传给浏览器** —— 备选：构建时变量 —— 现有规格要求更换地址不重新构建 —— Agent 自定 —— 依据 arch.md §4。
- **D9 语言上下文加 `follow(account)`** —— 备选：另做一个语言上下文 —— 只有一处决定语言 —— Agent 自定 —— 依据 arch.md §3。写作页上照样记录，只是显示固定中文；写作页页眉也分「登录 / 账号」（人确认 e2653）。
- **D10 登录的人跟着账号走** —— owner：「按照账号为准」、e2653 —— 人确认 —— 账号选过语言就用账号的。没登录时点的，登录后不自动写进账号（主页做法、登录服务约定）。
- **D10a `blog_lang` 仍是会话 Cookie，由页面脚本读写，多两种标记** —— 备选：不存账号语言（每页都闪）—— 第一屏要对，退出后要能清掉 —— Agent 自定（照 e2653 后协调者的要求） —— 依据 prod.md §4 BR-9。值：`zh`/`en` 没登录时点的；`x.account` 账号语言的副本；`x.unsaved` 登录时点了、没存进账号。问到答复后：

  | 答复 | `zh` / `en` | `.account` | `.unsaved` |
  |---|---|---|---|
  | 登录了，账号选过语言 | 用账号的，改记成 `.account` | 用账号的，更新 | 与账号语言相同：改记成 `.account`；不同：保留，仍用它 |
  | 登录了，账号没选过 | 保留 | 删掉，用浏览器语言 | 保留 |
  | 没登录 | 保留 | 删掉，用浏览器语言 | 删掉，用浏览器语言 |
  | 超时或失败 | 都保留 | 都保留 | 都保留 |

  没有记录时：账号选过语言就记 `.account`，否则不记。表只管页面载入前就有的值，本页刚点的按 D10e。
  `.unsaved` 在账号语言于别处改过后仍然生效，到关掉浏览器或退出为止；会话期很短，不再记当时的账号语言。
- **D10b 保存用 `POST {AUTH_SERVICE_URL}/api/auth/language`**：`credentials: 'include'`、只加 `Content-Type: application/json`、正文 `{"language"}`，10 秒超时，请求放 `lib/account/`，多次点击按先后排队；保存成功后不续期（约定第 7 版）。备选：失败时提示 —— 阅读页面不为此打扰 —— Agent 自定（照约定：403 不提示） —— 依据 design.md §6。
- **D10e 本页刚点的盖过后到的答复** —— 登录时点按钮：马上换，先记 `x.unsaved` 再存账号，成功且记录仍是 `x.unsaved` 时改为 `x.account`（页面中途离开也不丢这次选择）。答复之前点的：记 `x`；答复为已登录时照上面补存最后一次，不套用 D10a 的表；未登录时保持 `x`。后退缓存恢复算重新开始：先按当前 Cookie，再按新答复 —— Agent 自定 —— 依据 design.md §6。
- **D11 只在整页载入和后退缓存恢复时问** —— 备选：标签页重新可见时再问 —— 主页也不这样做 —— Agent 自定，人确认（e2653：别的标签页登录或退出后本页刷新才变） —— 依据 design.md §6。
- **D12 端到端用现有假登录服务加一个接口** —— 备选：在浏览器里拦截 —— 要证明 Cookie 与跨域头确实可用 —— Agent 自定 —— 依据 arch.md §2。`cx_refresh` 为 `author`、`no-mfa`、`stranger`、`stale` 算已登录；账号语言与延迟由只给测试用的 `/e2e/` 地址设置。
- **D14 归档按场景名核对，两个旧场景名保留、内容改写** —— site-shell「已登录时名称不变」、site-language「没点过就不记」；`add-english-ui` 归档时已把打不开的分页地址那一场景挪到「不存在的地址显示中文说明页」下（名为「从说明页回到首页」），本 delta 不再照录它 —— 备选：删掉或改名（归档会拒绝丢场景）—— Agent 自定 —— 依据 sdd-standard。
- **D13 同一分支改基线** —— arch.md §7「账号」加一句：公开页面由读者的浏览器向登录服务询问是否已登录与界面语言，博客服务器不调用登录服务、不保存；账号语言经 Cookie `blog_lang` 让博客服务器看到；本偏离 owner 2026-12-29 批准（e2653）；prod.md §3 `integration-curryxu` 的说明同步 —— 备选：只记偏离 —— 这两行与新行为直接冲突 —— Agent 自定 —— 偏离基线：docs/baseline/arch.md §7，已批准。
- **D15 只有最后一次点击的保存结果能把记录改成 `.account`** —— 备选：任一次成功就改 —— 连点 en、zh、en 时，第一次的成功不能替后面还没存上的几次作数；`subscribeSave`、`saved` 因此多传一个点击序号 —— Agent 自定（实施时），协调者认可（2026-12-30） —— 依据 design.md §6。
- **D16 没有记录、且页面上的语言也不是来自账号时，问到未登录不换语言** —— 备选：一律换回浏览器语言 —— 否则 Cookie 被屏蔽时点过的语言在后退后丢掉，服务器按请求头选的语言也会被脚本改掉；来自账号的语言仍换回 —— Agent 自定（实施时），协调者认可（2026-12-30） —— 依据 D10a「没有记录时不记」。
- **D17 页面进后退缓存时就丢掉还没答复的那次询问** —— 备选：只在恢复时丢 —— 旧答复可能先于 `pageshow` 到达 —— Agent 自定（实施时），协调者认可（2026-12-30）。
- **D18 `next` 用 `useSyncExternalStore` 读当前网址** —— 备选：D7 原写法存进状态 —— 仓库 lint 规则不许在副作用里直接设状态；行为同 D7 —— Agent 自定（实施时），协调者认可（2026-12-30） —— 依据 arch.md §4。
- **D19 `.unsaved` 与账号语言相同时改记 `.account`** —— 备选：一律保留 —— 保存已成功、页面没等到答复就换走时，记录会一直停在 unsaved，与政策「还没存进账号的语言」对不上，还会盖过之后在别处改的账号语言 —— 评审中由协调者定（2026-12-30） —— 依据 prod.md §4 BR-9。
- **D20 页面进后退缓存时丢掉还没发出的保存** —— 备选：照发 —— 恢复时可能已经换了人登录。丢掉的那次点击仍记着 `x.unsaved`；已发出的不中止，它的答复在恢复后到达也不改记录 —— 评审中由协调者定（2026-12-30）。没进后退缓存、页面一直开着时别的标签页换了人，再点语言是新的人点的，存进新的人的账号，照现状。
- **D21 「1 秒内没有答复显示「登录」」只管整页载入** —— 备选：后退缓存恢复也套用 —— 恢复时页眉已有字，答复前保持原字；只改规格，代码不变 —— 评审中由协调者定（2026-12-30）。
- **D22 site-language「点过的语言记到账号」写明 D20 的例外** —— 备选：只记在 design —— 规格写着「保存成功 MUST 记为带 account 标记」，丢掉的保存与恢复后才到的答复与它字面不符 —— 协调者定（2026-12-30）。

### 各情形下显示什么

| 情形 | 账号入口 | 语言 |
|---|---|---|
| 整页载入，1 秒内答复 | 空位，然后「登录」或「账号」 | 先按 Cookie 或浏览器语言；账号的不同就换一次 |
| 超过 1 秒 / 失败 | 「登录」，答复到了再换 | 不动，答复到了再定 |
| 站内换页 | 不变，不重问 | 不变 |
| 后退缓存回来 | 保持原字，重问后更新 | 先换成 Cookie 里的，再按答复 |
| 别的标签页登录或退出 | 本页刷新才变 | 同左 |
| 关掉浏览器重开 | 同整页载入 | 没有记录，按浏览器语言，问到后换 |
| 关闭脚本 | 「账号」 | 按 Cookie 或浏览器语言 |
| 脚本加载失败 | 一直空位 | 按 Cookie 或浏览器语言 |

## 浏览器里存什么与隐私政策

两个 change 合起来只有一个会话 Cookie `blog_lang`，不用 localStorage、sessionStorage。政策文字一次写全（V3.4，只重新同意一次），已上线。

| 项 | 内容 |
|---|---|
| 名字 | `blog_lang` |
| 内容 | `zh`、`en`（读者在博客点的）；`zh.account`、`en.account`（账号里选的语言的副本）；`zh.unsaved`、`en.unsaved`（登录时点了、没存进账号）。带标记的值由本 change 引入 |
| 有效期 | 会话 Cookie：不写 `Max-Age`、`Expires`，关掉浏览器即删（恢复标签页的浏览器可能一并恢复） |
| HttpOnly | 没有（由页面脚本读写） |
| Path / SameSite | `Path=/`；`SameSite=Lax`；https 下 `Secure`；不设 `Domain` |
| 什么时候设 | 读者点语言按钮时；问到账号选过语言时（记 `.account`） |
| 什么时候清 | 问到账号没选过语言时清 `.account`；问到没登录时清 `.account`、`.unsaved`；关掉浏览器；读者自己清 |

以下是线上 V3.4 里与博客有关的原文（2026-12-29 22:11 北京时间上线，逐字照录；核对结果见 verification.md）。

### 中文

**第一条第（二）项：**
博客支持切换中英文后，还会用一个不用于登录的 Cookie：blog_lang。它只发给 blog.curryxu.com，网页脚本可以读写，用来记住博客用中文还是英文显示。内容是 zh 或 en，有的还带一个标记：没有标记的，是您在博客点选的语言；带 account 标记的，是您账号里的语言；带 unsaved 标记的，是您登录后点选、还没存进账号的语言。关掉浏览器时它会被删除，但有的浏览器恢复上次的标签页时会一并恢复。博客页面发现您没有登录时，删除带标记的内容；发现您已登录但账号里没有语言时，删除带 account 标记的内容。

**第一条第（二）项表格 cx_refresh 一行「发给哪些站」：**
只发给 curryxu.com 的登录接口（三个站的网页向这个接口续期或退出时，以及博客页面询问您是否已登录、保存界面语言时，也会带上）

**第一条第（十一）项：**
（十一）博客：阅读博客不需要登录，没有评论，也不要求您填写任何内容。从博客按登录状态显示「登录」或「账号」时起，您登录后在博客切换语言，会保存到您的账号（见第（一）项）；打开博客的页面时，您的浏览器会问 curryxu.com 的登录接口：您是否已登录、账号里选的是哪种语言。答复用来决定显示「登录」还是「账号」、用哪种语言显示。博客的页面不保存答复里的「是否已登录」，也不把它发给博客的服务器；账号里的语言会记进 Cookie blog_lang（见第（二）项），博客的服务器能从它看到语言和标记，从标记能看出您登录过账号。
和访问其他网站一样，第（八）项所说的访问日志仍会记录；如果您已登录，浏览器会把 cx_access 一并发给博客。看文章时，博客不读取它；打开写作后台或在那里操作时，博客会读取它，用来确认您是不是博客作者、是否通过了两步验证。博客不保存它。以后博客增加评论等功能时，我们会先更新本政策。

**「本次更新的主要变化」：**
本次更新（V3.4）的主要变化：博客将支持切换中英文，用一个 Cookie 记住语言，并询问您是否已登录；登录后选的界面语言将由 curryxu.com、博客和我的秘书共用；写清楚了注销后哪些记录还带您的用户编号、您的其他设备上的数据何时删除、发给 DeepSeek 的内容包括界面语言，以及公开的错误信息包含什么。

### English

**Section 1(2):**
Once the blog can be switched between Chinese and English, it also uses a cookie that is not for logging in: blog_lang. It is sent only to blog.curryxu.com, can be read and written by page scripts, and remembers whether the blog is shown in Chinese or English. It contains zh or en, sometimes with a marker: without a marker, it is the language you picked on the blog; marked "account", it is the language in your account; marked "unsaved", it is a language you picked while logged in that has not been saved to your account. It is deleted when you close your browser, although some browsers bring it back when they restore your previous tabs. When a blog page finds that you are not logged in, it deletes marked content; when it finds that you are logged in but your account has no language, it deletes content marked "account".

**Section 1(2), table row cx_refresh, "Sent to":**
Only the login endpoints on curryxu.com (it is also sent when a page on any of the three sites renews or ends your session there, and when a blog page asks whether you are logged in or saves your interface language)

**Section 1(11):**
(11) Blog: you do not need to log in to read the blog, there are no comments, and you are not asked to enter anything. Once the blog shows "Sign in" or "Account" depending on whether you are logged in, a language you choose on the blog while logged in is saved to your account (see item (1)), and when you open a page of the blog, your browser asks the login endpoint on curryxu.com whether you are logged in and which language your account has chosen. The answer decides whether "Sign in" or "Account" is shown and which language is used. The blog's pages do not store the part of the answer that says whether you are logged in, and do not send it to the blog's server. The language in your account is recorded in the blog_lang cookie (see item (2)); from it, the blog's server can see the language and its marker, and a marker shows that you have logged in to an account.
As with any website, the access logs described in item (8) are still recorded; if you are logged in, your browser also sends cx_access to the blog. When you read posts, the blog does not read it; when you open the writing dashboard or do something there, the blog reads it to check whether you are the blog author and whether you passed two-step verification. The blog does not store it. If the blog adds comments or similar features later, we will update this Policy first.

**Main changes in this update:**
Main changes in this update (V3.4): the blog will be available in Chinese and English, remember the language in a cookie, and ask whether you are logged in; the interface language you choose while logged in will be shared by curryxu.com, the blog, and mysecretary; and this version makes clear which records still carry your user ID after you delete your account, when data on your other devices is deleted, that what is sent to DeepSeek includes your interface language, and what published error information contains.

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| prod.md §4 BR-7、BR-9 | 「是否已登录」只在页面内存；Cookie 只记语言与来源标记；不入库不入日志 | 否 |
| prod.md §4 BR-10 集成失败不拖垮 | 超时与失败显示「登录」，内容照常 | 否 |
| prod.md §8 AC-1、AC-2 | 不适用：不改内容可见性，没有受登录保护的功能 | 否 |
| prod.md §8 AC-3 | 失败场景：显示「登录」，没有用户输入；不另给重试，刷新即重问 | 否 |
| prod.md §8 AC-4、AC-5、AC-6 | 不适用：无成本、不存个人数据、无新列表与页面 | 否 |
| arch.md §3 分层 | 请求与状态在 `lib/`，页眉在 `components`，不引用 `features` | 否 |
| arch.md §3 所有后端调用经生成客户端 | 这不是博客后端；请求集中在 `lib/account/`（D3） | 否 |
| arch.md §4 超时、禁止散落 fetch、禁止 any | 10 秒超时；响应先当 `unknown` 再收窄 | 否 |
| arch.md §5 测试不访问外部服务 | 假登录服务 | 否 |
| arch.md §6 首屏 JS ≤ 150 KB | 不加依赖；复跑体积用例 | 否 |
| arch.md §7 账号（页面只放链接） | 浏览器询问登录状态 | 是：D13 |
| arch.md §7 CORS | 针对博客后端，本次无变化 | 否 |
| arch.md §7 隐私 | 不引入第三方脚本；政策先行 | 否 |
| design.md §2.1 令牌 | 沿用导航链接样式 | 否 |
| design.md §7 可访问性 | 不可见时不可聚焦；点击范围沿用 | 否 |
| design.md §8 响应式 | 占位按较宽的词；320px 用例复跑 | 否 |
| design.md §9 文案 | 「登录」「Sign in」与主页一致 | 否 |

## Risks / Trade-offs

- [登录服务不通时点了语言] 记为不带标记的值、不存账号；下次问到账号语言就以账号为准。
- [共用设备] 上一个人退出后、没关浏览器时，第一次打开博客仍先用他的语言画一屏；若他退出后下一个人直接登录、博客没见过「没登录」，他的 `.unsaved` 会留到关掉浏览器。
- [带标记的 Cookie 让博客服务器看得出登录过账号] → 政策如实写。
- [隐私政策上线那天] 所有账号都是「需要重新同意」，点语言一律 403，记为 unsaved；同意后要再点一次才进账号。
- [脚本加载失败] 那一格一直空着，少一个入口。
- [答复晚于 1 秒] 读者可能正要点「登录」时它变成「账号」；已登录者点到 /login?next= 会被登录页直接送回。
- [会话已失效时点语言] 接口返回 401 并清掉两个登录 Cookie，页眉下次整页载入显示「登录」。
- [要重新同意协议的作者] 页眉写「账号」，写作页续期却返回 401 显示「需要登录」（契约 §5）；点登录链接同意后即恢复。
- [只看博客的读者] 本接口不续期，30 天没续期后显示「登录」，即使浏览器里还有 Cookie。
- [站内换页后首页标签标题] 服务器给的标题按浏览器语言；现有 `DocumentTitle` 会改回页面语言 → Task 里用端到端守住。
- [现有端到端按名称找「账号」] 没登录时变「登录」，一批用例要改。
- [与 `add-image-upload`] 它改 arch.md §1、§2，本 change 改 §7；它改 `next.config.ts`，本 change 不改。它不写本 change 的三个能力。后合并的一方先合入 main，写作页新增的「图片」页自动带上新页眉。
- [答复到达前点了语言，接着整页换页] 这次点击记成不带标记的值，和没登录时点的分不开；下一页问到账号语言后以账号为准，这次点击不会存进账号。规格只要求本页上的这种点击生效。用例：`e2e/account.spec.ts`「答复到达前点了就换页，这次点击不进账号」。
- [保存失败后又在别处改了账号语言] 博客分不出，仍用读者在博客点的那个，直到关掉浏览器或退出登录；政策写的是「登录后点选、还没存进账号的语言」，与此一致。本次不改。
- [很快点两次语言就离开页面，最后一次点击丢掉] 账号语言是 zh 时点「English」又点「中文」：第一次保存已发出、还没在账号里生效，第二次在排队；这时整页换页（排队的随页面消失），或进后退缓存（D20 丢掉它）再回来。下一次询问答的还是 zh，记录 `zh.unsaved` 按 D19 改记 `zh.account`；第一次保存随后生效。读者看到的：当时仍是中文，下一次打开变成英文；账号里是 en，即被撤回的那一次。要重新点「中文」。保存在询问之前生效时没有这个问题（记录保持 `zh.unsaved`，仍是中文）。用例：`e2e/account.spec.ts`「很快点两次就离开且保存慢时，最后一次点击丢掉」（整页换页）。不修：页面此时分不出「账号本来就是 zh」和「上一次点击还没生效」，要分得出就得在 `blog_lang` 里加新的值（政策与规格只允许现有几种）；去掉 D19 会让已存上的点击一直停在 unsaved；离开时补发排队的保存违反 D20，且不保证先后；不排队、点了就发则账号里的先后不再有保证（D10b）。要两次快速点击、保存比下一页的询问还慢才会出现。
- [几秒内换人登录，刚点的语言存进后来那个人的账号] 条件：要在一次请求的 10 秒之内，在别的标签页换人登录，而本页一直没换页。两种：连点两次、第一次保存没回来时换人，排队的第二次带后来者的登录发出；答复到达前点了语言、答复回来前换人，补存时带后来者的登录。后果：只改了那个人的界面语言，点一下就能改回来，不涉及别的数据。协调者定（2026-12-30）接受，不用这几种缓解：页面转到后台就丢掉排队的保存 —— 平常切一下标签页，正常的点击也会存不上；给排队的保存设时限 —— 网慢时，连点两次的最后一次会丢，账号停在被撤回的那一次，比几秒内换人更常见；让登录服务返回账号标识 —— 文章页就拿得到能认出是谁的东西，不值得。

## Migration Plan

没有数据与地址变化。顺序：隐私政策 V3.4（一次写全两个 change）与 `update-site-nav` → `add-english-ui` → 登录服务上线 signed-in 与保存语言接口并放行博客 → 本 change。回滚：回到上一个镜像，页眉回到固定「账号」；旧代码不认带标记的值，按浏览器语言显示，点按钮即覆盖。

## Test Strategy

| 规格场景 | 层 |
|---|---|
| 询问的次数、凭证、后退缓存、答复形状 | 单元与组件 + 端到端 |
| 查到之前、超时、晚到、不通 | 组件（假时钟） + 端到端（假服务延迟） |
| 关闭脚本 | 端到端 |
| 语言记录、退出后清除、存不进账号 | 单元（状态判断） + 端到端（假服务） |
| 不保存登录状态 | 端到端（查存储与请求） |
| 账号入口地址、next、换页后点登录 | 组件 + 端到端 |
| 公开页面不依赖登录状态、只在写作接口读取 Cookie | 现有端到端与后端用例不改仍通过 |
| site-shell 两条 | 端到端（量位置） + 现有用例改 |
| site-language：账号语言的应用、决定顺序、点过的语言记到账号 | 单元 + 组件 + 端到端（假服务） |
| site-language：打开时直接是目标语言、英文文字、中文文字 | 现有用例加「登录 / Sign in」 |

## Open Questions

没有。关掉脚本时写「账号」、写作页页眉也分「登录 / 账号」、别的标签页登录或退出后本页刷新才变：人确认（e2653，照推荐）。

## G1 记录

现依据 owner 2026-12-29 e2653「可以，就这样」批准本规划（含 D13 的基线偏离）。规划窗口里 13:31 到 13:40 的话，owner 已确认是他说的。
