# Spec Delta

## Purpose

规定博客公开页面的界面语言：按读者记住的选择和浏览器语言决定显示中文还是英文，读者可以随时切换；文章本身保持作者写的语言，读屏软件和搜索引擎能分清界面与内容各是什么语言。

## ADDED Requirements

### Requirement: 界面语言的决定
公开页面 MUST 按此顺序决定界面语言：这个浏览器里记住的语言；没有则看浏览器首选语言列表的第一项，以 zh 开头用中文，其他语言用英文；取不到首选语言时用中文。

#### Scenario: 按浏览器语言
- **GIVEN** 没有点过语言按钮
- **WHEN** 首选语言分别为 zh-TW、en-US、fr 的浏览器打开首页
- **THEN** 依次显示中文、英文、英文

#### Scenario: 点过的优先
- **GIVEN** 首选语言为 en-US，读者点过「中文」
- **WHEN** 打开一篇文章页
- **THEN** 界面是中文

#### Scenario: 没有首选语言或记录值不认识
- **GIVEN** 请求不带首选语言，语言记录的值是 fr
- **WHEN** 打开首页
- **THEN** 界面是中文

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

### Requirement: 选择长期记住
点过的语言 MUST 记在本站的 Cookie `blog_lang` 里，值只能是 zh 或 en，有效期 400 天，不指定 Domain。MUST 只由博客服务器在响应头里写（POST /ui-language），脚本 MUST NOT 写。保存请求答复之后打开的页面 MUST 是该语言。整页载入时已有 `blog_lang` 的，MUST 请服务器按原值续期；没有的 MUST NOT 写。刷新、换页、新开标签页和关掉浏览器再打开 MUST 沿用它。

#### Scenario: 换页、刷新与重开浏览器
- **GIVEN** 读者在首页点了「English」
- **WHEN** 点开一篇文章、刷新、关掉浏览器再打开首页
- **THEN** 三次看到的都是英文界面
- **AND** `blog_lang` 的值是 en，约 400 天后过期，没有 Domain

#### Scenario: 服务器写长期 Cookie
- **WHEN** 点「English」
- **THEN** POST /ui-language 返回 204，带 `Set-Cookie: blog_lang=en`，含 `Max-Age=34560000`、`Path=/`、`SameSite=Lax`

#### Scenario: 服务器保存失败
- **GIVEN** /ui-language 无法访问
- **WHEN** 点「English」
- **THEN** 当前页面是英文，没有错误提示；点开一篇文章按此前的记录或浏览器语言显示

#### Scenario: 不认识的请求
- **WHEN** 向 /ui-language 发送语言为 fr 的请求，或发送表单编码的请求
- **THEN** 依次返回 400 与 415，都没有 Set-Cookie

#### Scenario: 没点过就不记
- **GIVEN** 首选语言为 en-US 的浏览器，没有任何 Cookie
- **WHEN** 打开首页与一篇文章
- **THEN** 浏览器里没有本站写的任何 Cookie，没有发往 /ui-language 的请求

### Requirement: 回到旧页面时跟上选择
从浏览器后退缓存恢复页面时，界面 MUST 换成当时记录的语言。其他已经打开的标签页不要求立即变化，下次载入时 MUST 使用记录的语言。两个标签页点得不一样时，后点的那次 MUST 是记录下来的语言。

#### Scenario: 后退回来
- **GIVEN** 读者在中文首页点开一篇文章，在文章页点「English」
- **WHEN** 按浏览器后退
- **THEN** 首页是英文界面

#### Scenario: 另一个标签页
- **GIVEN** 甲、乙两个标签页都是中文首页，在甲点了「English」
- **WHEN** 在乙刷新
- **THEN** 乙变为英文界面

### Requirement: 打开时直接是目标语言
按浏览器语言或已记录的选择决定语言时，服务器返回的页面 MUST 已经是该语言，MUST NOT 先显示另一种语言。浏览器关闭脚本时页面按同样规则显示，MUST NOT 出现语言按钮。

#### Scenario: 返回的页面已是英文
- **WHEN** 带 `Accept-Language: en-US` 请求首页，不执行脚本
- **THEN** 返回内容里的界面文字是英文，`html` 的语言是 en，没有「最新文章」

#### Scenario: 关闭脚本
- **GIVEN** 浏览器关闭脚本，首选语言为 en-US
- **WHEN** 打开首页
- **THEN** 界面是英文，页眉里没有名为「中文」或「English」的按钮

### Requirement: 英文界面的文字
英文界面 MUST 使用本需求各场景写明的文字。日期格式 MUST 与中文界面相同（Asia/Shanghai，YYYY-MM-DD）。

#### Scenario: 页眉与页脚
- **WHEN** 英文界面打开任一公开页面并展开「Download」
- **THEN** 依次有「Skip to content」「Blog」「mysecretary」「Daily AI News」「Download」「Account」，下拉项「mysecretary」的说明是「An AI secretary that runs your schedule by conversation」
- **AND** 页脚链接是「Terms of Service」「Privacy Policy」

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
- **GIVEN** 首选语言为 zh-CN
- **WHEN** 打开首页、文章页与 /no-such-page
- **THEN** 界面文字与本 change 之前相同，仅页眉多出「English」按钮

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
