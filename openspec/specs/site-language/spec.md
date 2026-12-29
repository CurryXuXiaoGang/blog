# site-language Specification

## Purpose

规定博客公开页面的界面语言：按读者这次访问的选择和浏览器语言决定显示中文还是英文，读者可以随时切换；文章本身保持作者写的语言，读屏软件和搜索引擎能分清界面与内容各是什么语言。

## Requirements

### Requirement: 界面语言的决定
公开页面 MUST 按此顺序决定界面语言：本页上刚点的语言；已登录账号里选的语言（没能存进账号的点击优先于它）；这个浏览器里记住的语言；浏览器首选语言列表的第一项，以 zh 开头用中文，其他语言用英文；取不到首选语言时用中文。

#### Scenario: 按浏览器语言
- **GIVEN** 没有点过语言按钮，没登录
- **WHEN** 首选语言分别为 zh-TW、en-US、fr 的浏览器打开首页
- **THEN** 依次显示中文、英文、英文

#### Scenario: 点过的优先
- **GIVEN** 没登录，首选语言为 en-US，读者点过「中文」
- **WHEN** 打开一篇文章页
- **THEN** 界面是中文

#### Scenario: 没有首选语言或记录值不认识
- **GIVEN** 没登录，请求不带首选语言，语言记录的值是 fr.account
- **WHEN** 打开首页
- **THEN** 界面是中文

#### Scenario: 账号没选过语言
- **GIVEN** 读者已登录，账号语言为空，首选语言为 en-US
- **WHEN** 打开首页
- **THEN** 界面是英文

### Requirement: 语言按钮
页眉 MUST 提供语言按钮，文字是另一种语言的名称（中文界面为「English」，英文界面为「中文」）。点击后当前页面的全部界面文字 MUST 换成该语言，MUST NOT 重新载入页面。

#### Scenario: 切到英文再切回
- **GIVEN** 中文界面，读者在一篇长文章的中部
- **WHEN** 点「English」，再点「中文」
- **THEN** 第一次后页眉、发布信息、页脚都是英文，按钮写「中文」；第二次后都换回中文
- **AND** 两次都没有发出页面请求

#### Scenario: 浏览器禁用 Cookie
- **GIVEN** 浏览器禁止本站写 Cookie，首选语言为 zh-CN
- **WHEN** 点「English」
- **THEN** 当前页面变为英文；刷新后回到中文，页面没有报错

#### Scenario: 标签标题跟着页面语言
- **GIVEN** 页面与语言记录可能不一致：读者刚点过语言按钮，或另一个标签页改过语言
- **WHEN** 点页眉「博客」，不重新载入页面就到首页
- **THEN** 标签标题与页面文字是同一种语言，即本页正在用的那种

### Requirement: 选择只保留到浏览器关闭
语言记录 MUST 是本站的 Cookie `blog_lang`，值只能是 zh、en，或它们带 `.account`、`.unsaved` 标记；不设过期时间，不指定 Domain；只在读者点语言按钮时和问到账号状态时由页面改写或删除。刷新、换页和新开标签页 MUST 沿用它。

#### Scenario: 换页、刷新与新标签页
- **GIVEN** 没登录的读者在首页点了「English」
- **WHEN** 点开一篇文章、刷新、再在新标签页打开首页
- **THEN** 三次看到的都是英文界面
- **AND** `blog_lang` 的值是 en，没有 Max-Age、Expires 与 Domain

#### Scenario: 没点过就不记
- **GIVEN** 首选语言为 en-US 的浏览器，没有任何 Cookie，读者没登录
- **WHEN** 打开首页与一篇文章
- **THEN** 浏览器里没有本站写的任何 Cookie

### Requirement: 回到旧页面时跟上选择
从浏览器后退缓存恢复页面时，界面 MUST 换成当时记录的语言。其他已经打开的标签页不要求立即变化，下次载入时 MUST 使用记录的语言。

#### Scenario: 后退回来
- **GIVEN** 读者在中文首页点开一篇文章，在文章页点「English」
- **WHEN** 按浏览器后退
- **THEN** 首页是英文界面

#### Scenario: 另一个标签页
- **GIVEN** 甲、乙两个标签页都是中文首页，在甲点了「English」
- **WHEN** 在乙刷新
- **THEN** 乙变为英文界面

### Requirement: 打开时直接是目标语言
按浏览器语言或已记录的值（含带标记的值）决定语言时，服务器返回的页面 MUST 已经是该语言，MUST NOT 先显示另一种语言。记录里还没有的账号语言只能在浏览器问到后应用，此前按上述规则显示。浏览器关闭脚本时页面按服务器的结果显示，MUST NOT 出现语言按钮。

#### Scenario: 返回的页面已是英文
- **WHEN** 带 `Accept-Language: en-US` 请求首页，不执行脚本
- **THEN** 返回内容里的界面文字是英文，`html` 的语言是 en，没有「最新文章」

#### Scenario: 关闭脚本
- **GIVEN** 浏览器关闭脚本，首选语言为 en-US
- **WHEN** 打开首页
- **THEN** 界面是英文，页眉里没有名为「中文」或「English」的按钮

#### Scenario: 账号语言先后两次显示
- **GIVEN** 首选语言 zh-CN，账号语言 en，浏览器里还没有记录
- **WHEN** 打开首页
- **THEN** 服务器返回的内容是中文，问到答复后换成英文

### Requirement: 英文界面的文字
英文界面 MUST 使用本需求各场景写明的文字。日期格式 MUST 与中文界面相同（Asia/Shanghai，YYYY-MM-DD）。

#### Scenario: 页眉与页脚
- **GIVEN** 读者已登录
- **WHEN** 英文界面打开任一公开页面并展开「Download」
- **THEN** 依次有「Skip to content」「Blog」「mysecretary」「Daily AI News」「Download」「Account」，下拉项「mysecretary」的说明是「An AI secretary that runs your schedule by conversation」
- **AND** 页脚链接是「Terms of Service」「Privacy Policy」

#### Scenario: 没登录的账号入口
- **GIVEN** 读者没登录
- **WHEN** 英文界面打开首页
- **THEN** 账号入口是「Sign in」

#### Scenario: 首页
- **GIVEN** 有 11 篇已发布文章，第一篇阅读时长 1 分钟
- **WHEN** 英文界面打开首页
- **THEN** 标题「Blog」，简介「curry’s personal blog, with notes on technology and things I’m learning.」，二级标题「Latest posts」
- **AND** 该项显示日期与「1 min read」，分页是「Page 1」与「Next」；第 2 页有「Previous」
- **AND** 标签标题是「Blog · curryxu」

#### Scenario: 文章页
- **GIVEN** 一篇发布后在另一天改过、含 3 个二级标题、代码块、任务列表、表格和脚注的文章，没有上一篇与下一篇
- **WHEN** 英文界面打开它
- **THEN** 有「Published 日期 · Updated 日期 · N min read」「Contents」「Copy」「Footnotes」
- **AND** 上一篇位置是「Previous post」与「No earlier posts」，下一篇位置是「Next post」与「No newer posts」

#### Scenario: 复制结果
- **GIVEN** 英文界面的文章含代码块
- **WHEN** 点「Copy」，剪贴板分别可用与被拒绝
- **THEN** 依次显示「Copied」与「Copy failed」

#### Scenario: 空状态与读取失败
- **WHEN** 英文界面分别打开没有文章的首页、读不到数据的首页、读不到数据的文章页
- **THEN** 依次显示「No posts yet」；「This can’t be loaded right now. Please try again later.」与链接「Try again」；后两项文字相同

#### Scenario: 页面不存在
- **WHEN** 英文界面打开 /no-such-page
- **THEN** 状态 404，一级标题「Page not found」，链接「Back to the blog home」

#### Scenario: 读屏名称
- **WHEN** 英文界面读取首页与上述文章页的可访问名称
- **THEN** 主导航「Main」、菜单按钮「Menu」、分页「Pagination」、上下篇区域「Previous and next posts」
- **AND** 代码块「Code, bash」（未标语言为「Code」）、表格「Table」、复选框「Completed」或「Not completed」、脚注返回链接「Back to reference 1」

### Requirement: 内容保持原文并标明语言
文章标题、摘要、正文、目录项与上下篇标题 MUST NOT 翻译，并 MUST 标记为中文（zh-CN）。`html` 的语言 MUST 是当前界面语言（zh-CN 或 en）；内容区域里的界面文字与读屏名称 MUST 标记为界面语言。

#### Scenario: 英文界面看中文文章
- **GIVEN** 英文界面
- **WHEN** 打开一篇含代码块的文章
- **THEN** `html` 的语言是 en；标题与正文所在元素的语言是 zh-CN；「Copy」按钮的语言是 en

#### Scenario: 切换后 html 语言跟着变
- **GIVEN** 中文界面的首页
- **WHEN** 点「English」
- **THEN** `html` 的语言由 zh-CN 变为 en，文章标题仍是原文且语言为 zh-CN

### Requirement: 写作页面固定中文
/write 及其下级页面 MUST 始终显示中文界面（含页眉、页脚、预览），MUST NOT 提供语言按钮，MUST NOT 改动已记录的语言。

#### Scenario: 选了英文后进写作页
- **GIVEN** 作者点过「English」
- **WHEN** 打开 /write
- **THEN** 页眉、页脚、正文都是中文，`html` 的语言是 zh-CN，没有语言按钮
- **AND** 再打开首页仍是英文

#### Scenario: 从写作页点回博客
- **GIVEN** 同上，停在 /write
- **WHEN** 点页眉「博客」
- **THEN** 首页是英文界面，页眉有「中文」按钮

### Requirement: 其他规格的中文文字
其他规格里写明的界面文字与「中文说明页」MUST 理解为中文界面下的要求；英文界面下同一位置 MUST 用本能力规定的英文，其余行为不变。

#### Scenario: 中文界面不变
- **GIVEN** 首选语言为 zh-CN，读者没登录
- **WHEN** 打开首页、文章页与 /no-such-page
- **THEN** 页眉有「English」按钮与账号入口「登录」，其余界面文字与只有中文界面时相同

#### Scenario: 英文界面的状态码不变
- **GIVEN** 英文界面
- **WHEN** 打开 /no-such-page 与 /?page=abc
- **THEN** 两个响应状态都是 404

### Requirement: 英文界面的窄屏与点击范围
英文界面在 320px 宽时 MUST NOT 出现横向滚动条，页眉站名、语言按钮、菜单按钮与分页链接 MUST NOT 重叠；语言按钮点击范围 MUST ≥ 44×44 CSS px。浅色与深色下自动化无障碍检查 MUST 没有 serious 或 critical 问题。

#### Scenario: 320px 的英文页面
- **GIVEN** 视口宽 320px，根字号 16px，有 11 篇已发布文章
- **WHEN** 英文界面打开首页第 1、2 页、一篇文章页与 /no-such-page
- **THEN** 都没有横向滚动条，页眉三个控件与分页各项互不重叠

#### Scenario: 放大字号与无障碍
- **GIVEN** 视口宽 320px 根字号 32px，以及 1280px 根字号 16px
- **WHEN** 英文界面在浅色与深色下打开首页与文章页
- **THEN** 没有横向滚动条，0 项 serious 或 critical

### Requirement: 搜索引擎看到的语言
两种界面语言 MUST 使用同一个地址，页面 MUST NOT 声明分语言的替代地址。请求不带 `Accept-Language` 时 MUST 返回中文界面。

#### Scenario: 爬虫请求
- **WHEN** 不带 `Accept-Language` 与 Cookie 请求首页和一篇文章
- **THEN** 界面是中文，`html` 的语言是 zh-CN

#### Scenario: 地址不随语言变化
- **GIVEN** 首页分页第 2 页
- **WHEN** 点「English」
- **THEN** 地址仍是 /?page=2，页面没有 `hreflang` 链接

### Requirement: 账号语言的应用
问到已登录且账号选过语言时，页面 MUST 用账号语言（浏览器里记住的不同也一样），MUST NOT 重新载入，站内换页 MUST 沿用；并 MUST 记为 `blog_lang` 的 `zh.account` 或 `en.account`，使关掉浏览器前打开的下一页直接是该语言。本页上刚点的语言和没能存进账号的点击除外；带 unsaved 标记的语言与账号语言相同时说明账号里已经是它，MUST 改记为带 account 标记。账号没选过语言时 MUST 用浏览器里自己点的记录或浏览器语言。博客 MUST NOT 因答复修改账号里的语言。

#### Scenario: 第一次换一次，之后不闪
- **GIVEN** 浏览器首选 zh-CN，没有记录，读者已登录且账号语言 en
- **WHEN** 打开首页，记录写好后再打开首页
- **THEN** 第一次在答复到达后换成英文，没有第二次页面请求；第二次服务器返回的内容就是英文

#### Scenario: 账号里后来改过
- **GIVEN** 记录是 zh.account，读者在主页把账号语言改成 en
- **WHEN** 打开博客首页两次
- **THEN** 第一次先中文、问到后换英文；第二次直接是英文

#### Scenario: 账号语言盖过浏览器里点的
- **GIVEN** 没登录时点过「中文」，然后登录，账号语言 en
- **WHEN** 打开博客首页
- **THEN** 答复到达后是英文，记录为 en.account

#### Scenario: 账号没选过语言
- **GIVEN** 没登录时点过「English」，然后登录，账号语言为空，浏览器首选 zh-CN
- **WHEN** 打开博客首页
- **THEN** 界面是英文，没有发往 /api/auth/language 的请求

#### Scenario: 答复到达前点了按钮
- **GIVEN** 账号语言 zh，登录服务 1 秒后答复
- **WHEN** 打开首页后立即点「English」
- **THEN** 答复到达后界面仍是英文，账号语言记为 en，记录为 en.account

#### Scenario: 存上了但页面没等到答复
- **GIVEN** 已登录读者账号语言 zh，点「English」后不等答复就整页打开一篇文章，保存实际成功
- **WHEN** 文章页问到账号语言 en
- **THEN** 记录是 en.account
- **AND** 之后账号语言在别处改成 zh，再打开博客跟着显示中文

#### Scenario: 没存上的点击继续生效
- **GIVEN** 记录是 en.unsaved，账号语言是 zh
- **WHEN** 打开首页与一篇文章
- **THEN** 两页都是英文，记录仍是 en.unsaved，没有发往 /api/auth/language 的请求

#### Scenario: 问不到时不动语言
- **GIVEN** 记录是 en.account
- **WHEN** 打开首页而询问失败
- **THEN** 界面是英文，记录不变

### Requirement: 退出登录后忘掉账号语言
问到「未登录」时，页面 MUST 删除带 account、unsaved 标记的记录并换回浏览器语言；不带标记的记录 MUST 保留。问到已登录但账号没选过语言时，MUST 删除带 account 标记的记录，保留其他记录。

#### Scenario: 退出后下一个人
- **GIVEN** 记录是 en.account，浏览器首选 zh-CN，读者已退出登录
- **WHEN** 打开首页，之后再打开一次
- **THEN** 第一次问到后换成中文并删掉记录；第二次直接是中文

#### Scenario: 从后退缓存回来
- **GIVEN** 账号语言 en 的读者打开首页，离开去退出登录
- **WHEN** 后退回来，首页从后退缓存恢复并收到未登录的答复
- **THEN** 界面换回浏览器语言

#### Scenario: 自己点的记录保留
- **GIVEN** 没登录时点过「English」
- **WHEN** 再打开首页，问到未登录
- **THEN** 仍是英文

### Requirement: 点过的语言记到账号
已登录的读者点语言按钮时，浏览器 MUST 带凭证把所选语言 POST 到登录服务的 /api/auth/language，只带 Content-Type 头；点在答复到达前的，答复为已登录后 MUST 补记一次。没登录时 MUST NOT 发出该请求。保存成功 MUST 记为带 account 标记，没有成功 MUST 记为带 unsaved 标记；失败 MUST NOT 打断阅读、显示错误或自动重试。带 unsaved 标记的语言 MUST 继续生效，直到读者退出登录、关掉浏览器，或问到账号语言与它相同（此时改记为带 account 标记）。例外：页面进后退缓存时还没发出的保存 MUST NOT 再发出，那次点击留 unsaved 标记；恢复以后才到的保存答复 MUST NOT 改记录。

#### Scenario: 换设备跟着走
- **GIVEN** 读者在一台设备上登录，账号语言为空
- **WHEN** 在博客点「English」，再在另一台首选语言为 zh-CN 的设备上登录打开博客首页
- **THEN** 账号语言是 en，第二台设备在答复到达后显示英文

#### Scenario: 没登录不发请求
- **GIVEN** 读者没登录
- **WHEN** 点「English」
- **THEN** 没有发往 /api/auth/language 的请求

#### Scenario: 要重新同意协议
- **GIVEN** 账号语言 zh，账号没同意当前协议
- **WHEN** 点「English」后刷新，再点开一篇文章
- **THEN** 接口返回 403，没有提示；记录是 en.unsaved，两页问到账号语言 zh 后仍是英文
- **AND** 同意协议后再点一次「中文」再点「English」，账号语言变为 en，记录为 en.account

#### Scenario: 会话已失效
- **GIVEN** 会话已在别处失效
- **WHEN** 点「English」，接口返回 401
- **THEN** 当前页面是英文，没有提示；下次打开问到未登录，删掉记录
