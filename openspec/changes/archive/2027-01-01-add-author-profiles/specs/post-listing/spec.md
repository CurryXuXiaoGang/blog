# Spec Delta

## MODIFIED Requirements

### Requirement: 公开文章列表接口
GET /api/v1/posts MUST 匿名返回 items、page、pageSize、total；items 每项含 slug、title、summary、coverImageUrl、url、publishedAt、updatedAt、readingMinutes，按首次发布时间倒序。url 是文章页完整网址；本期 coverImageUrl 恒为 null。page 默认 1，page_size 默认 10、最大 50；参数不合法时 MUST 返回 400 的 application/problem+json。每项还给出署名 author（笔名与主页地址；归属账号没有资料或作者资料功能关闭时为 null）；可用 author=<主页地址> 只列一位作者。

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

### Requirement: 首页最新文章列表
首页 MUST 含一级标题「博客」、一句简介、二级标题「最新文章」与已发布文章列表，阅读顺序依次为标题、简介、列表；列表按首次发布时间从新到旧。每项 MUST 含指向 /posts/slug/ 的标题链接（该项的主链接，样式按 site-shell「链接可辨识」的列表标题例外）、摘要、笔名链接（指向作者主页，该项另一个链接；作者资料功能关闭或归属账号没有资料时不显示）、按 Asia/Shanghai 的发布日期（YYYY-MM-DD）与「约 N 分钟读完」。

#### Scenario: 按发布时间倒序
- **GIVEN** 有三篇已发布文章，发布时间为 12-12、12-20、12-27
- **WHEN** 读者打开首页
- **THEN** 列表依次为 12-27、12-20、12-12 三篇，每项有标题链接、摘要、笔名、日期与阅读时长

#### Scenario: 不靠下划线也能辨认标题
- **GIVEN** 视口宽 375px 的触屏设备，有两篇已发布文章
- **WHEN** 读者打开首页
- **THEN** 每项第一行是标题，字重 600、字号大于同项摘要，两项之间有 1px 分隔线；轻触标题打开该文章

#### Scenario: 日期按上海时区
- **GIVEN** 一篇文章的首次发布时间是 2026-12-26T17:00:00Z
- **WHEN** 读者打开首页
- **THEN** 该项日期显示 2026-12-27

#### Scenario: 署名链接
- **GIVEN** 甲的笔名是林一、主页地址 linyi，有一篇已发布文章
- **WHEN** 读者点该项的「林一」
- **THEN** 到达 /authors/linyi/；该链接在 390px 宽下可点区域不小于 44×44 CSS px

#### Scenario: 没有资料的归属
- **GIVEN** 一篇已发布文章归属的账号没有资料
- **WHEN** 读者打开首页
- **THEN** 该项不显示笔名，其余照常

## ADDED Requirements

### Requirement: 首页作者列表
作者资料功能开启且有两位及以上作者有已发布文章时，首页作者卡片 MUST 显示站点简介与二级标题「作者」列表：每位有已发布文章的作者一行，含笔名链接与篇数，站长排第一，其余按首次发布时间从早到晚。只有一位时卡片 MUST 保持现有内容，笔名链到其主页。

#### Scenario: 两位以上
- **GIVEN** 站长有 3 篇、甲有 1 篇已发布文章，乙只有草稿
- **WHEN** 打开首页
- **THEN** 卡片依次列「curry 3 篇」「林一 1 篇」，没有乙

#### Scenario: 只有站长
- **GIVEN** 只有站长有已发布文章
- **WHEN** 打开首页
- **THEN** 卡片是现有的「curry」与原简介，没有「作者」列表

#### Scenario: 作者列表读不出来
- **GIVEN** 作者列表读取失败、文章列表正常
- **WHEN** 打开首页
- **THEN** 卡片按只有站长的样子显示，文章列表照常
