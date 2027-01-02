# Spec Delta

## ADDED Requirements

### Requirement: 列表每项的内容
首页、标签页、归档页与作者主页的文章列表，每项 MUST 含：指向 /posts/slug/ 的标题链接、只占一行的摘要（放不下时以省略号结尾）、署名、阅读量、点赞数与标签链接（/tags?name=，按作者的顺序，保持原文）。标签靠右，其余靠左，放不下时标签换行。署名按「没有资料的归属」与 author-data 显示。数字的开关关着时 MUST NOT 显示它和图标，MUST NOT 写 0；一项都没有时 MUST NOT 留空行。归档页另写按 Asia/Shanghai 的发布日期。数字 MUST 在初始 HTML 里。

#### Scenario: 都开着
- **GIVEN** 三个开关都开着，文章署名 curry、阅读量 1204、46 个赞、标签「软件」
- **WHEN** 读者打开首页，不执行脚本
- **THEN** 该项有「curry」「1.2k」「46」「软件」；读屏读到「阅读 1,204」「点赞 46」；没有日期和「约 N 分钟读完」

#### Scenario: 都关着
- **GIVEN** 三个开关都关着，文章甲有标签「软件」，文章乙没有标签
- **WHEN** 读者打开首页
- **THEN** 甲的摘要下面只有「软件」；乙的摘要下面什么都没有，不占一行；页面上没有数字 0，也没有眼睛和拇指图标

#### Scenario: 真的是 0
- **GIVEN** 两个数字的开关开着，一篇文章没人读过、没人赞过
- **WHEN** 读者打开首页
- **THEN** 该项显示两个 0

#### Scenario: 大数字的写法
- **WHEN** 阅读量分别是 999、1000、1999、12345、1250000
- **THEN** 依次显示 999、1k、1.9k、12k、1.2m，读屏读到完整数字

#### Scenario: 中文界面
- **GIVEN** 三个开关都开着，一篇文章署名 curry、阅读量 1、1 个赞、标签「软件」
- **WHEN** 在 1280px 宽用中文界面打开首页
- **THEN** 读屏读到「阅读 1」「点赞 1」；「curry」左边与标题左边相差不超过 1px，「软件」的右边与该项文字栏的右边相差不超过 1px

#### Scenario: 英文界面
- **GIVEN** 三个开关都开着，两篇文章都署名 curry、带标签「软件」，一篇阅读量 1、1 个赞，另一篇阅读量 1204、46 个赞
- **WHEN** 用英文界面打开首页
- **THEN** 读屏依次读到「1 view」「1 like」与「1,204 views」「46 likes」；署名与标签仍是原文，列表里除标题、摘要、署名与标签外没有中文

#### Scenario: 手机与无障碍
- **GIVEN** 一篇文章署名是 30 个字的笔名，有 5 个标签，其中一个是 30 个无空格英文字符
- **WHEN** 在 320px 宽、根字号 16px 与 32px、浅色与深色、中文与英文界面打开首页
- **THEN** 没有横向滚动条，标签换行，署名与每个标签的点击范围不小于 44×44 且互不重叠，0 项 serious 或 critical

## MODIFIED Requirements

### Requirement: 首页最新文章列表
首页 MUST 含一级标题「博客」、分类导航（见 taxonomy）、二级标题「最新文章」与已发布文章列表，依此顺序，没有介绍；列表按首次发布时间从新到旧。每项的内容见「列表每项的内容」。

#### Scenario: 按发布时间倒序
- **GIVEN** 有三篇已发布文章，发布时间为 12-12、12-20、12-27
- **WHEN** 读者打开首页
- **THEN** 列表依次为 12-27、12-20、12-12 三篇，每项有标题链接、摘要与笔名

#### Scenario: 不靠下划线也能辨认标题
- **GIVEN** 视口宽 375px 的触屏设备，有两篇已发布文章
- **WHEN** 读者打开首页
- **THEN** 每项第一行是标题，字重 600、字号大于同项摘要，两项之间有 1px 分隔线；轻触标题打开该文章

#### Scenario: 日期按上海时区
- **GIVEN** 一篇文章的首次发布时间是 2026-12-26T17:00:00Z
- **WHEN** 读者打开首页与 /archive
- **THEN** 首页该项没有日期；归档页列在「2026 年 12 月」，该项日期显示 2026-12-27

#### Scenario: 署名链接
- **GIVEN** 甲的笔名是林一、主页地址 linyi，有一篇已发布文章
- **WHEN** 读者点该项的「林一」
- **THEN** 到达 /authors/linyi/；该链接在 390px 宽下可点区域不小于 44×44 CSS px

#### Scenario: 没有资料的归属
- **GIVEN** 一篇已发布文章归属的账号没有资料
- **WHEN** 读者打开首页
- **THEN** 该项不显示笔名，其余照常

#### Scenario: 没有介绍
- **GIVEN** 作者资料功能开启或关闭，一位或两位作者有已发布文章
- **WHEN** 分别用中文与英文界面打开首页
- **THEN** 页面上没有「这是 curry 的个人博客」「这里记录技术思考与学习笔记」及其英文，也没有作者卡片

### Requirement: 公开文章列表接口
GET /api/v1/posts MUST 匿名返回 items、page、pageSize、total；items 每项含 slug、title、summary、coverImageUrl、url、publishedAt、updatedAt、readingMinutes、tags、views、likes，按首次发布时间倒序。url 是文章页完整网址；本期 coverImageUrl 恒为 null。page 默认 1，page_size 默认 10、最大 50；参数不合法时 MUST 返回 400 的 application/problem+json。每项还给出署名 author（笔名与主页地址；归属账号没有资料或作者资料功能关闭时为 null，退出写作后保留的匿名文章除外（见 author-data））；可用 author=<主页地址> 只列一位作者。

#### Scenario: 取最近三篇
- **GIVEN** 线上配置下有 5 篇已发布文章
- **WHEN** 匿名请求 GET /api/v1/posts?page_size=3
- **THEN** 状态 200，items 为最新 3 篇，page 为 1，pageSize 为 3，total 为 5，各项没有正文
- **AND** 每项 url 为 https://blog.curryxu.com/posts/该项slug/，coverImageUrl 为 null

#### Scenario: 没有文章
- **GIVEN** 库中只有 1 篇草稿
- **WHEN** 匿名请求 GET /api/v1/posts?page_size=3
- **THEN** 状态 200，items 为空数组，total 为 0

#### Scenario: 参数超限
- **GIVEN** 接口可用
- **WHEN** 分别请求 page_size=51、page=0
- **THEN** 状态都是 400，Content-Type 为 application/problem+json

#### Scenario: 按作者筛选未知地址
- **WHEN** 请求 author=nobody
- **THEN** 返回 200 与空列表，total 为 0

#### Scenario: 标签与数字
- **GIVEN** 两个开关都开着，已发布文章甲标签依次为「软件」「树莓派」、阅读量 1204、46 个赞，已发布文章乙没有标签、没人读过、没人赞过
- **WHEN** 匿名请求列表
- **THEN** 甲的 tags 是 ["软件","树莓派"]、views 是 1204、likes 是 46；乙依次是 []、0、0；响应里没有收藏数，也没有任何账号编号

#### Scenario: 开关关着
- **GIVEN** 阅读量开关关着、点赞收藏开关开着；再反过来
- **WHEN** 匿名请求列表
- **THEN** 前者 views 为 null、likes 是数字；后者相反

#### Scenario: 一次查出
- **GIVEN** 有 10 篇已发布文章，再换成有 50 篇、page_size=50
- **WHEN** 各请求一次列表
- **THEN** 两次发给数据库的语句条数相同
