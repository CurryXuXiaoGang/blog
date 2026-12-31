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
/tags?name=标签 MUST 返回 200，一级标题含该标签，按首次发布时间从新到旧列出带它的已发布文章（项的内容同首页），并有回「全部标签」的链接。名称匹配 MUST 不分大小写、全角半角与空白。没有已发布文章带它时 MUST 返回 404。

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
首页「最新文章」标题所在行 MUST 有链接「标签」（/tags）与「归档」（/archive），文章列表读取失败或为空时也在。页眉、手机菜单与页脚 MUST NOT 增加这两个入口。

#### Scenario: 从首页进入
- **WHEN** 读者在 320px 宽打开首页
- **THEN** 两个链接可见、点击范围不小于 44×44，页面无横向滚动条，分别打开 /tags 与 /archive

#### Scenario: 导航不变
- **WHEN** 读者分别在 1280px 与 375px 宽查看页眉与手机菜单
- **THEN** 导航入口仍只有「博客」「我的秘书」「每日 AI 新闻」「下载」和账号

### Requirement: 浏览页的语言与标题
/tags 与 /archive 的界面文字、月份名与浏览器标签标题 MUST 按站点界面语言显示中文或英文，标签与文章内容 MUST 保持原文并标明内容语言。标签标题依次为「标签 · curryxu」「标签：名称 · curryxu」「归档 · curryxu」。两页 MUST NOT 声明 noindex。

#### Scenario: 英文界面
- **GIVEN** 界面语言为英文
- **WHEN** 读者打开 /archive 与 /tags?name=示例
- **THEN** 显示「Archive」「December 2026」「Tags」等英文，标签「示例」与文章标题仍是中文

#### Scenario: 收录
- **WHEN** 爬虫请求 /tags 与 /archive
- **THEN** 响应里没有 noindex

### Requirement: 浏览页的手机宽度与可访问性
/tags 与 /archive 在 320px 宽时 MUST NOT 出现页面级横向滚动条；浅色与深色下自动化无障碍检查 MUST 没有 serious 或 critical 问题。

#### Scenario: 长标签
- **GIVEN** 有一个 30 个无空格英文字符的标签
- **WHEN** 在 320px 宽、根字号 16px 与 32px 打开 /tags、该标签页与带它的文章页
- **THEN** 标签换行显示，没有横向滚动条

#### Scenario: 无障碍检查
- **WHEN** 在浅色与深色下对有数据与空数据的两页做检查
- **THEN** 0 项 serious 或 critical
