# Spec Delta

## ADDED Requirements

### Requirement: 账号语言的应用
浏览器问到账号语言后 MUST 把当前页面换成它（这次访问里先前点过别的语言也一样），MUST NOT 重新载入；之后在站内换页 MUST 沿用。本页上、答复到达前刚点的语言除外。博客 MUST NOT 因答复写 Cookie 或浏览器存储，MUST NOT 因答复修改账号里的语言。

#### Scenario: 账号语言与浏览器语言不同
- **GIVEN** 浏览器首选 zh-CN，读者已登录且账号语言 en，没点过按钮
- **WHEN** 打开首页
- **THEN** 答复到达后页眉、正文框架、页脚换成英文，按钮写「中文」，没有第二次页面请求
- **AND** 点开一篇文章与点页眉「Blog」回首页后仍是英文，首页标签标题是「Blog · curryxu」

#### Scenario: 账号里后来改过
- **GIVEN** 读者在博客点过「中文」，之后在主页把账号语言改成 en
- **WHEN** 再打开博客首页
- **THEN** 答复到达后界面是英文

#### Scenario: 答复到达前点了按钮
- **GIVEN** 浏览器首选 zh-CN，账号语言 zh，登录服务 1 秒后答复
- **WHEN** 打开首页后立即点「English」
- **THEN** 答复到达后界面仍是英文，账号语言记为 en

#### Scenario: 退出登录后回来
- **GIVEN** 账号语言 en 的读者打开首页，离开去退出登录
- **WHEN** 后退回来，首页从后退缓存恢复并收到未登录的答复
- **THEN** 界面换回浏览器语言

#### Scenario: 问不到时不动语言
- **GIVEN** 界面已按账号语言显示英文
- **WHEN** 从后退缓存恢复，这次请求失败
- **THEN** 界面仍是英文

### Requirement: 点过的语言记到账号
已登录的读者点语言按钮时，浏览器 MUST 带凭证把所选语言 POST 到登录服务的 /api/auth/language；点在答复到达前的，答复为已登录后 MUST 补记一次。没登录时 MUST NOT 发出该请求。保存失败 MUST NOT 打断阅读或显示错误，本页保持所选语言。

#### Scenario: 换设备跟着走
- **GIVEN** 读者在一台设备上登录，账号语言为空
- **WHEN** 在博客点「English」，再在另一台首选语言为 zh-CN 的设备上登录打开博客首页
- **THEN** 账号语言是 en，第二台设备在答复到达后显示英文

#### Scenario: 没登录不发请求
- **GIVEN** 读者没登录
- **WHEN** 点「English」
- **THEN** 没有发往 /api/auth/language 的请求

#### Scenario: 保存失败
- **GIVEN** 读者已登录，保存语言的接口返回 403 或无法访问
- **WHEN** 点「English」
- **THEN** 当前页面是英文，没有错误提示，账号语言不变

## MODIFIED Requirements

### Requirement: 界面语言的决定
公开页面 MUST 按此顺序决定界面语言：本页上刚点的语言；已登录账号里选的语言；读者这次访问里点过的语言；浏览器首选语言列表的第一项，以 zh 开头用中文，其他语言用英文；取不到首选语言时用中文。

#### Scenario: 按浏览器语言
- **GIVEN** 没有点过语言按钮，没登录
- **WHEN** 首选语言分别为 zh-TW、en-US、fr 的浏览器打开首页
- **THEN** 依次显示中文、英文、英文

#### Scenario: 点过的优先
- **GIVEN** 没登录，首选语言为 en-US，读者点过「中文」
- **WHEN** 打开一篇文章页
- **THEN** 界面是中文

#### Scenario: 没有首选语言或记录值不认识
- **GIVEN** 没登录，请求不带首选语言，语言记录的值是 fr
- **WHEN** 打开首页
- **THEN** 界面是中文

#### Scenario: 账号没选过语言
- **GIVEN** 读者已登录，账号语言为空，首选语言为 en-US
- **WHEN** 打开首页
- **THEN** 界面是英文

### Requirement: 打开时直接是目标语言
按浏览器语言或已记录的选择决定语言时，服务器返回的页面 MUST 已经是该语言，MUST NOT 先显示另一种语言。账号语言只能在浏览器问到后应用，此前按上述规则显示。浏览器关闭脚本时页面按服务器的结果显示，MUST NOT 出现语言按钮。

#### Scenario: 返回的页面已是英文
- **WHEN** 带 `Accept-Language: en-US` 请求首页，不执行脚本
- **THEN** 返回内容里的界面文字是英文，`html` 的语言是 en，没有「最新文章」

#### Scenario: 关闭脚本
- **GIVEN** 浏览器关闭脚本，首选语言为 en-US
- **WHEN** 打开首页
- **THEN** 界面是英文，页眉里没有名为「中文」或「English」的按钮

#### Scenario: 账号语言先后两次显示
- **GIVEN** 首选语言 zh-CN，账号语言 en，没点过按钮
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
