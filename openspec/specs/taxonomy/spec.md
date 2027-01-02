# taxonomy Specification

## Purpose

让任何读者按标签或按首次发布的月份找到已发布的文章：列出全部标签与月份，打开其中一个看到它下面的文章；草稿与下线文章不出现也不计数。

## Requirements

### Requirement: 全部标签页
/tags MUST 匿名返回 200，一级标题「标签」，列出已发布文章用到的每个标签及篇数，按篇数从多到少、同数按名称排列；每项链接到该标签的文章。没有任何标签时 MUST 显示「还没有标签」与回博客首页链接。

#### Scenario: 只统计已发布
- **GIVEN** 已发布甲标签「示例」「FastAPI」，已发布乙标签「示例」，草稿与下线文章标签「秘密」
- **WHEN** 读者打开 /tags
- **THEN** 依次列出「示例 2 篇」「FastAPI 1 篇」，页面上没有「秘密」

#### Scenario: 没有标签
- **GIVEN** 有 1 篇没有标签的已发布文章
- **WHEN** 读者打开 /tags
- **THEN** 状态 200，显示「还没有标签」与回博客首页链接

### Requirement: 单个标签的文章
/tags?name=标签 MUST 返回 200，一级标题含该标签，按首次发布时间从新到旧列出带它的已发布文章（项的内容同首页），并有回「全部标签」的链接。名称匹配 MUST 不分大小写、全角半角与空白。没有已发布文章带它时 MUST 返回 404。九个分类例外，见「分类页」。

#### Scenario: 中文与大小写全半角
- **GIVEN** 已发布文章分别带「机器学习」与「FastAPI」
- **WHEN** 读者分别打开 /tags?name=%E6%9C%BA%E5%99%A8%E5%AD%A6%E4%B9%A0 与 /tags?name=ｆａｓｔ%20api
- **THEN** 两页都是 200，各列出对应文章，一级标题里的标签写法是文章上的「机器学习」「FastAPI」

#### Scenario: 带符号的标签
- **GIVEN** 已发布文章带「C#」「A/B」「问&答」
- **WHEN** 读者在 /tags 依次点这三项
- **THEN** 每次都是 200，列出该文章

#### Scenario: 不存在或只在草稿里
- **WHEN** 读者分别打开 /tags?name=nope、只有草稿带的标签、/tags?name= 与 /tags?name=%00
- **THEN** 四个响应都是 404，显示「页面不存在」

### Requirement: 按月归档页
/archive MUST 返回 200，一级标题「归档」，按从新到旧列出有已发布文章的每个月份及篇数，并显示当前月份的文章（项的内容同首页）。/archive?month=YYYY-MM 指定月份，不带参数时为最新的那个月。月份 MUST 按首次发布时间在 Asia/Shanghai 的日期算。没有文章时 MUST 显示「还没有文章」。

#### Scenario: 按上海时区分月
- **GIVEN** 一篇文章首次发布于 2026-11-30T17:00:00Z，之后在 2027-01 更新过
- **WHEN** 读者打开 /archive
- **THEN** 它列在「2026 年 12 月」，项里的日期是 2026-12-01，没有 2026 年 11 月与 2027 年 1 月

#### Scenario: 只有一篇时
- **GIVEN** 只有 1 篇已发布文章
- **WHEN** 读者打开 /archive
- **THEN** 同一页上有月份「1 篇」与这篇的标题、摘要、日期

#### Scenario: 不存在的月份
- **WHEN** 读者分别打开 /archive?month=2000-01、?month=2026-13、?month=abc
- **THEN** 三个响应都是 404

#### Scenario: 没有文章
- **GIVEN** 库中只有草稿
- **WHEN** 读者打开 /archive
- **THEN** 状态 200，显示「还没有文章」与回博客首页链接

### Requirement: 浏览页的分页与读取失败
标签与月份的文章列表 MUST 每页 10 篇，用「上一页」「下一页」与页码翻页，地址在原查询后加 page=N；page 不是正整数或超过总页数 MUST 返回 404。读不到数据时 MUST 返回 200，显示「文章暂时读不出来，请稍后重试」与指向当前地址的「重试」链接。

#### Scenario: 第二页
- **GIVEN** 标签「示例」下有 11 篇
- **WHEN** 读者打开它并点「下一页」
- **THEN** 地址含 name 与 page=2，只列最早的 1 篇，只有「上一页」

#### Scenario: 页码不对
- **WHEN** 读者分别打开该标签的 page=3、page=0、page=abc
- **THEN** 三个响应都是 404

#### Scenario: 接口不可用
- **GIVEN** 文章接口不可用
- **WHEN** 读者分别打开 /tags、/tags?name=示例 与 /archive
- **THEN** 三页都是 200，显示上述提示与「重试」

### Requirement: 首页入口
首页的分类导航末尾 MUST 有链接「全部标签」（/tags）与「归档」（/archive），文章列表读取失败或为空时也在。页眉、手机菜单与页脚 MUST NOT 增加这两个入口。

#### Scenario: 从首页进入
- **WHEN** 读者在 320px 宽打开首页，把分类滑到末尾
- **THEN** 两个链接可见、点击范围不小于 44×44，页面无横向滚动条，分别打开 /tags 与 /archive

#### Scenario: 导航不变
- **WHEN** 读者分别在 1280px 与 375px 宽查看页眉与手机菜单
- **THEN** 导航入口仍只有「博客」「我的秘书」「每日 AI 新闻」「下载」和账号

### Requirement: 浏览页的语言与标题
/tags 与 /archive 的界面文字、月份名与浏览器标签标题 MUST 按站点界面语言显示中文或英文，标签与文章内容 MUST 保持原文并标明内容语言。标签标题依次为「标签 · curryxu」「标签：名称 · curryxu」「归档 · curryxu」，九个分类为「分类名 · curryxu」。两页 MUST NOT 声明 noindex。

#### Scenario: 英文界面
- **GIVEN** 界面语言为英文
- **WHEN** 读者打开 /archive 与 /tags?name=示例
- **THEN** 显示「Archive」「December 2026」「Tags」等英文，标签「示例」与文章标题仍是中文

#### Scenario: 收录
- **WHEN** 爬虫请求 /tags 与 /archive
- **THEN** 响应里没有 noindex

#### Scenario: 分类的标题随语言
- **GIVEN** 有 1 篇带「软件」的已发布文章
- **WHEN** 分别用中文与英文界面打开 /tags?name=软件
- **THEN** 标签标题依次是「软件 · curryxu」与「Software · curryxu」

### Requirement: 浏览页的手机宽度与可访问性
/tags 与 /archive 在 320px 宽时 MUST NOT 出现页面级横向滚动条；浅色与深色下自动化无障碍检查 MUST 没有 serious 或 critical 问题。

#### Scenario: 长标签
- **GIVEN** 有一个 30 个无空格英文字符的标签
- **WHEN** 在 320px 宽、根字号 16px 与 32px 打开 /tags、该标签页与带它的文章页
- **THEN** 标签换行显示，没有横向滚动条

#### Scenario: 无障碍检查
- **WHEN** 在浅色与深色下对有数据与空数据的两页做检查
- **THEN** 0 项 serious 或 critical

### Requirement: 分类导航
首页、排行榜与九个分类页 MUST 有名为「分类」的导航，依次是「排行榜」（/ranking，只在阅读量开关开着时有）、「综合」（/）、「AI」「软件」「硬件」「具身智能」「开发工具」「项目管理」「职场」「商业」「生活」（/tags?name=该标签）、「全部标签」「归档」。当前一项 MUST 标明为当前页，且除颜色外字重也不同。1024px 以下 MUST 是一排可左右滑的按钮，打开时当前一项 MUST 在可见范围内。没有脚本时 MUST 同样可用。「喜欢」是列表上方的页签（见 author-follows），MUST NOT 在这个导航里。

#### Scenario: 点分类再后退
- **GIVEN** 有带「硬件」的已发布文章，视口宽 1280px
- **WHEN** 读者在首页点「硬件」，再按浏览器后退
- **THEN** 先到 /tags?name=硬件（地址经过编码），「硬件」是当前项、「综合」不是；后退回到 /，「综合」是当前项

#### Scenario: 手机上当前项看得见
- **GIVEN** 视口宽 320px
- **WHEN** 读者打开 /tags?name=商业
- **THEN** 「商业」整个按钮在视口内，每个按钮点击范围不小于 44×44，页面没有横向滚动条；按 Tab 能走到每一项，焦点所在的一项在视口内

#### Scenario: 英文界面
- **GIVEN** 阅读量开关开着
- **WHEN** 英文界面打开首页
- **THEN** 导航名为「Categories」，各项依次是「Most read」「All」「AI」「Software」「Hardware」「Embodied AI」「Developer tools」「Project management」「Careers」「Business」「Life」「All tags」「Archive」，地址与中文界面相同
- **AND** 1280px 与 1024px 宽时每项文字是一行，不超出左栏
- **AND** 文章页上的标签「软件」仍是「软件」

#### Scenario: 中文界面
- **GIVEN** 阅读量开关开着
- **WHEN** 中文界面在 1280px 与 320px 宽打开首页
- **THEN** 导航名为「分类」，前两项是「排行榜」「综合」；320px 时页面没有横向滚动条

#### Scenario: 还没有的功能不出现
- **GIVEN** 关注开关关着
- **WHEN** 读者打开首页与任一分类页
- **THEN** 没有「喜欢」「关注」「推荐」，也没有指向它们的链接

#### Scenario: 关注开着时只多「喜欢」
- **GIVEN** 关注开关开着
- **WHEN** 读者打开首页与任一分类页
- **THEN** 「排序」页签末尾有指向 /following 的「喜欢」；「分类」导航里没有它，页面上没有「推荐」

#### Scenario: 阅读量关着
- **GIVEN** 阅读量开关关着
- **WHEN** 读者打开首页
- **THEN** 导航第一项是「综合」，没有「排行榜」，前面不留空位

### Requirement: 分类页
/tags?name= 的名称与九个分类之一相同（不分大小写、全角半角与空白）时，MUST 显示与首页相同的版式：一级标题「博客」、搜索框、分类导航、以分类名为二级标题的文章列表。没有已发布文章带它时 MUST 返回 200 并显示「还没有文章」。canonical MUST 用分类的固定写法，与文章上怎么写无关。

#### Scenario: 没有文章的分类
- **GIVEN** 只有一篇草稿带「硬件」
- **WHEN** 读者打开 /tags?name=硬件 与 /tags?name=硬件&page=2
- **THEN** 前者 200，列表卡片里是「还没有文章」，没有草稿的标题；后者 404

#### Scenario: 写法不同只有一个规范地址
- **GIVEN** 最新一篇已发布文章的标签写作「ai」
- **WHEN** 请求 /tags?name=ai、/tags?name=ＡＩ 与 /tags?name=AI
- **THEN** 三页都是 200、列出同样的文章，二级标题都是「AI」，canonical 都是 https://blog.curryxu.com/tags?name=AI

#### Scenario: 第二页
- **GIVEN** 「AI」下有 11 篇
- **WHEN** 读者打开它并点「下一页」
- **THEN** 地址含 name=AI 与 page=2，只列最早的 1 篇，「AI」仍是当前项，canonical 是 https://blog.curryxu.com/tags?name=AI&page=2

#### Scenario: 读取失败
- **GIVEN** 文章接口不可用
- **WHEN** 读者打开 /tags?name=AI
- **THEN** 200，分类仍在，列表卡片里是「文章暂时读不出来，请稍后重试」与指向当前地址的「重试」，没有 canonical

#### Scenario: 无障碍检查
- **WHEN** 在浅色与深色、320px 与 1280px 下对有文章和没有文章的分类页做自动化检查
- **THEN** 0 项 serious 或 critical
