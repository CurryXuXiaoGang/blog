# Spec Delta

## MODIFIED Requirements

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
