# site-language Specification

## Purpose

规定博客公开页面与写作页面的界面语言：按账号里的选择、读者这次访问的选择和浏览器语言决定显示中文还是英文，随时可以切换；文章本身保持作者写的语言，读屏软件和搜索引擎能分清界面与内容各是什么语言。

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
- **AND** 页脚链接是「Terms of Service」「Privacy Policy」「Subscribe」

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
文章标题、摘要、正文、图片描述、目录项与上下篇标题 MUST NOT 翻译，并 MUST 标记为该文章的语言（中文 zh-CN，英文 en）；上下篇与各处列表里的每一项按它指向的那篇。标签名不随文章语言，仍标 zh-CN。`html` 的语言 MUST 是当前界面语言（zh-CN 或 en）；内容区域里的界面文字与读屏名称 MUST 标记为界面语言。

#### Scenario: 英文界面看中文文章
- **GIVEN** 英文界面
- **WHEN** 打开一篇语言为中文、含代码块的文章
- **THEN** `html` 的语言是 en；标题与正文所在元素的语言是 zh-CN；「Copy」按钮的语言是 en

#### Scenario: 切换后 html 语言跟着变
- **GIVEN** 中文界面的首页
- **WHEN** 点「English」
- **THEN** `html` 的语言由 zh-CN 变为 en，中文文章的标题仍是原文且语言为 zh-CN

#### Scenario: 中文界面看英文文章
- **GIVEN** 中文界面，一篇语言为英文、带标签「示例」、含 3 个二级标题、代码块、表格和一张带描述图片的已发布文章
- **WHEN** 打开它
- **THEN** 一级标题、正文、代码内容、表格、目录项与图片描述的语言是 en；标签「示例」、`html` 与「复制」按钮的语言是 zh-CN

#### Scenario: 各处列表中英混排
- **GIVEN** 按时间先后有中文文章甲、英文文章乙、中文文章丙，三篇带同一个标签、同一个月发布
- **WHEN** 打开首页、该标签页、归档页与乙的文章页
- **THEN** 三个列表里乙的标题与摘要语言是 en，甲、丙是 zh-CN；乙页的上一篇与下一篇标题语言是 zh-CN

### Requirement: 其他规格的中文文字
其他规格里写明的界面文字与「中文说明页」MUST 理解为中文界面下的要求；英文界面下同一位置 MUST 用本能力规定的英文（写作页面用与中文一一对应的英文），其余行为不变。

#### Scenario: 中文界面不变
- **GIVEN** 首选语言为 zh-CN，读者没登录
- **WHEN** 打开首页、文章页与 /no-such-page
- **THEN** 页眉有「English」按钮与账号入口「登录」，其余界面文字与只有中文界面时相同

#### Scenario: 英文界面的状态码不变
- **GIVEN** 英文界面
- **WHEN** 打开 /no-such-page 与 /?page=abc
- **THEN** 两个响应状态都是 404

#### Scenario: 中文写作页面文字不变
- **GIVEN** 中文界面的作者
- **WHEN** 走一遍新建、保存、发布、下线和删除图片
- **THEN** 页面文字与只有中文时相同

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

### Requirement: 写作页面的界面语言
/write、/write/edit、/write/images MUST 按公开页面的规则决定界面语言，并遵守本能力关于语言按钮、记录、账号语言与退出登录的全部要求。页眉、页脚、页面内容与标签标题 MUST 是同一种语言。

#### Scenario: 选了英文后进写作页
- **GIVEN** 作者在首页点过「English」
- **WHEN** 打开 /write、/write/edit、/write/images
- **THEN** `html` 的语言是 en，页眉有「中文」按钮，标签标题依次是「Write」「Edit post」「Images」

#### Scenario: 在写作页点按钮记到账号
- **GIVEN** 已登录作者账号语言 zh，停在 /write
- **WHEN** 点「English」，再打开首页
- **THEN** 账号语言是 en，记录是 en.account，首页是英文

#### Scenario: 没点过按浏览器语言
- **GIVEN** 账号没选过语言，没点过按钮，浏览器首选 zh-CN
- **WHEN** 打开 /write
- **THEN** 界面是中文，按钮写「English」，浏览器里没有 `blog_lang`

### Requirement: 写作页面的首屏
写作页面服务器返回的内容 MUST 已经是按记录或浏览器语言决定的语言，MUST NOT 含任何文章或图片内容，MUST NOT 因登录 Cookie 不同而不同。

#### Scenario: 返回的页面已是英文
- **WHEN** 带 `Accept-Language: en-US` 请求 /write，不执行脚本
- **THEN** `html` 的语言是 en，一级标题是「Write」，返回内容里没有「写作」「正在读取」

#### Scenario: 带不带登录 Cookie 一样
- **GIVEN** 服务器上有一篇标题为「示例草稿」的草稿
- **WHEN** 带与不带作者的登录 Cookie 各请求一次 /write
- **THEN** 两次返回的界面文字相同，都不含「示例草稿」

### Requirement: 切换语言不影响稿子
写作页面的语言变化（点按钮、账号答复到达、后退缓存恢复）MUST NOT 重新载入页面或重新读取文章，MUST NOT 改变输入框里的内容、选区与撤销记录，MUST NOT 触发、推迟或取消保存与上传，已打开的确认框与提示 MUST 保持打开。用鼠标或触摸点语言按钮 MUST NOT 让输入框失去焦点。

#### Scenario: 写到一半切换
- **GIVEN** 作者在正文框中间打了字，选中了 3 个字
- **WHEN** 点「English」
- **THEN** 正文与选区不变，焦点仍在正文框，没有页面请求和读取文章的请求
- **AND** 按撤销键，刚打的字被撤销

#### Scenario: 自动保存时机不变
- **GIVEN** 作者刚停止打字 1 秒
- **WHEN** 点语言按钮，不再输入，等 5 秒
- **THEN** 恰好发出一次保存请求，时间在最后一次输入约 3 秒后，内容是输入框里的内容

#### Scenario: 图片上传中切换
- **GIVEN** 三张图片，一张已传好、一张上传中、一张等待上传
- **WHEN** 账号答复使界面由中文换成英文
- **THEN** 三条仍在，状态文字是英文，上传中的继续，每张只有一个上传请求

#### Scenario: 组字中切换
- **GIVEN** 标题框里输入法正在组字
- **WHEN** 点语言按钮，再完成组字
- **THEN** 标题里是组出的文字，没有丢字或重复

#### Scenario: 确认框开着时账号答复到达
- **GIVEN** 中文界面打开了发布确认框，账号语言是 en
- **WHEN** 答复到达
- **THEN** 确认框仍开着，文字换成英文，点「Publish」发布打开时的那份内容

#### Scenario: 冲突与恢复提示
- **GIVEN** 页面上显示着冲突面板或恢复本机内容的提示
- **WHEN** 点语言按钮
- **THEN** 提示换成另一种语言，两份内容与各按钮的作用不变

### Requirement: 写作页面的英文界面
英文界面下写作页面的按钮、标题、状态、提示、确认框、错误原因与只给读屏的名字 MUST 是英文，MUST NOT 出现中文界面文字。日期与时间格式 MUST 与中文界面相同。

#### Scenario: 列表与编辑页
- **GIVEN** 有一篇草稿与一篇带未发布修改的已发布文章
- **WHEN** 英文界面打开 /write，再打开已发布那篇
- **THEN** 列表有「Images」「New post」「Draft」「Published」「Unpublished changes」「Keep writing」「Edit」
- **AND** 编辑页有「Title」「Summary」「Address」「Body (Markdown)」「Add images」「Save changes」「Update」「Discard changes」「Unpublish」

#### Scenario: 发布确认框
- **GIVEN** 英文界面，草稿正文有 1 张没写描述的图片
- **WHEN** 点「Publish」
- **THEN** 标题「Publish this post?」，有「1 image has no description」，按钮「Cancel」与「Publish」

#### Scenario: 图片页
- **WHEN** 英文界面打开有 1 张在用图片的 /write/images 并点「Delete」
- **THEN** 有「Uploaded 日期」「Used in: …」，确认框标题「Delete this image?」，按钮「Cancel」与「Delete image」

#### Scenario: 空状态与读取失败
- **WHEN** 英文界面分别打开没有文章的 /write、没有图片的 /write/images 和读不到列表的 /write
- **THEN** 依次显示「No posts yet」「No images yet」「The post list can’t be loaded」与按钮「Try again」

#### Scenario: 没有权限
- **WHEN** 英文界面下分别以未登录和非作者账号打开 /write
- **THEN** 依次显示「Sign-in required」与「This account can’t write posts」，没有任何文章内容

#### Scenario: 离开未保存的页面
- **GIVEN** 英文界面，编辑页有没保存的内容
- **WHEN** 点页眉「Blog」
- **THEN** 询问的句子是「You have unsaved work. Leave this page?」

### Requirement: 服务器原因用界面语言
写作页面显示服务器给出的原因时 MUST 用当前界面语言，原因里的数字 MUST 保留；已经显示的原因在切换语言后 MUST 一起换。页面不认识的原因 MUST 显示当前语言的通用说明，MUST NOT 显示另一种语言的原文。

#### Scenario: 带数字的原因
- **GIVEN** 英文界面，浏览器首选 zh-CN，图片已用 1.99 GB
- **WHEN** 上传一张放不下的图片
- **THEN** 原因含「1.99 GB」与「2 GB」，没有中文

#### Scenario: 显示后再切换
- **GIVEN** 编辑页显示着「地址：这个地址已被使用」
- **WHEN** 点「English」
- **THEN** 同一处变为「Address: This address is already taken」，没有新请求

#### Scenario: 不认识的原因
- **GIVEN** 英文界面，上传被一个页面不认识的代码拒绝
- **WHEN** 页面显示原因
- **THEN** 显示「Something went wrong on the server」

### Requirement: 作者写的内容不翻译
标题、摘要、正文、地址与图片描述 MUST NOT 翻译；写作页面里显示或编辑它们的元素 MUST 标记为该内容所属文章的语言（中文 zh-CN，英文 en），语言未知时标 zh-CN。编辑页 MUST 按当前所选的文章语言标记，改选后立即跟着变。

#### Scenario: 英文界面编辑中文文章
- **GIVEN** 标题为「示例文章」、语言为中文的文章
- **WHEN** 英文界面打开列表与编辑页
- **THEN** 标题原样显示，各内容输入框与列表标题的语言是 zh-CN，`html` 的语言是 en

#### Scenario: 没有标题
- **GIVEN** 标题为空的草稿
- **WHEN** 英文界面打开 /write
- **THEN** 该行显示「Untitled」，它的语言是 en

#### Scenario: 改选后输入框跟着变
- **GIVEN** 中文界面的编辑页，文章语言为中文
- **WHEN** 作者选「English」
- **THEN** 标题、摘要、地址、正文和图片描述输入框的语言立即是 en，框里的文字不变

#### Scenario: 图片页
- **GIVEN** 一张在用图片的描述来自一篇英文文章
- **WHEN** 中文界面打开 /write/images
- **THEN** 该描述与这篇文章的标题语言是 en，「上传于」等界面文字是 zh-CN

### Requirement: 预览用作者的界面语言
编辑页预览里的界面控件与读屏名称 MUST 用作者当前的界面语言，文章内容保持原文。

#### Scenario: 英文预览
- **GIVEN** 英文界面，正文含二级标题与代码块
- **WHEN** 点「Preview」
- **THEN** 有「Contents」「Copy」，说明文字是英文，正文是原文

#### Scenario: 预览中切换
- **GIVEN** 预览开着
- **WHEN** 点「中文」
- **THEN** 控件换成「目录」「复制」，仍在预览，正文不变

### Requirement: 写作页面英文界面的窄屏
320px 宽、根字号 16px 与 32px 时，英文写作页面 MUST NOT 出现横向滚动条，按钮文字 MUST 完整可见，底部固定栏 MUST NOT 盖住滚到底的页面末尾内容。浅色与深色下自动化无障碍检查 MUST 没有 serious 或 critical 问题。

#### Scenario: 320px 各页面
- **WHEN** 英文界面打开列表、编辑页（含一张失败图片）、发布确认框、图片页
- **THEN** 都没有横向滚动条，同一组的按钮互不重叠

#### Scenario: 放大字号
- **GIVEN** 根字号 32px
- **WHEN** 打开编辑页并滚到底
- **THEN** 按钮文字可换行且完整，页脚链接在固定栏上方可点

### Requirement: 公开接口给出文章语言
公开的文章列表、详情（含上一篇、下一篇）、搜索结果与相关文章接口 MUST 为每篇文章给出 language 字段，值只能是 zh 或 en，取读者正在看到的已发布版本；更新后下一次请求即是新值。公开文章列表接口 MUST 接受可选参数 language（zh 或 en）：只列已发布版本是该语言的文章，total 与分页按筛选结果计，可与 tag、month 一起用且都满足才列；不带时结果与不支持该参数时相同；别的值或同一参数给两次 MUST 返回 400。

#### Scenario: 四处接口
- **GIVEN** 一篇含「缓存」的英文文章，它的上一篇是中文文章
- **WHEN** 匿名请求列表、该英文文章的详情、搜索「缓存」、另一篇相似文章的相关文章
- **THEN** 这篇的 language 处处是 en；列表里另一篇与详情的 previous.language 是 zh

#### Scenario: 没发布的改动看不到
- **GIVEN** 已发布的中文文章，作者把语言改为英文并保存，没有点「更新」
- **WHEN** 匿名请求详情接口与文章页
- **THEN** language 仍是 zh，正文所在元素的语言仍是 zh-CN

#### Scenario: 只改语言更新后立即生效
- **GIVEN** 读者已经搜到过这篇中文文章
- **WHEN** 作者只把语言改为英文并点「更新」，读者再搜一次
- **THEN** 该结果的 language 是 en

#### Scenario: 按语言筛列表
- **GIVEN** 已发布中文、英文文章各 3 篇，其中中英各有带同一标签、同一月发布的
- **WHEN** 匿名分别以 page_size 为 2 请求列表：language=zh、language=en、不带 language、language=en 加该 tag 与 month，再请求 language=fr、language=EN、空值与 language 给两次
- **THEN** 前两个各只列该语言、total 为 3、第二页 1 篇；不带的 total 为 6；组合的只列三个条件都满足的；后四个都返回 400 problem+json，detail 指出是 language（与 month 写错时一样，公开接口的 400 不带 errors 数组）

#### Scenario: 筛选只认已发布版本
- **GIVEN** 已发布的中文文章，作者把草稿语言改为英文并保存
- **WHEN** 匿名请求 language=en 的列表，作者点「更新」后再请求一次
- **THEN** 第一次没有这篇；第二次有，language=zh 的列表里没有了

#### Scenario: 原有文章算中文
- **GIVEN** 升级数据库之前就已发布的一篇文章
- **WHEN** 升级后请求它的详情接口
- **THEN** language 是 zh
