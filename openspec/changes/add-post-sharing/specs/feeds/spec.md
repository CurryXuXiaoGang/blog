# Spec Delta

## Purpose

让读者用订阅阅读器跟进本站的新文章：提供一个只含已发布文章的 Atom 订阅源，并让阅读器和读者在每个公开页面上找得到它，草稿与下线文章不进入订阅源。

## ADDED Requirements

### Requirement: 订阅源内容
/feed.xml MUST 是合法的 Atom 1.0 订阅源（application/atom+xml），按发布时间倒序列出最新 20 篇已发布文章，每条只给摘要。源 title 为「curryxu」，subtitle 为「curry 的博客」，id 与 alternate 为 https://blog.curryxu.com/，self 为 https://blog.curryxu.com/feed.xml。

#### Scenario: 条目字段
- **GIVEN** 已发布文章「第一篇」，摘要「这是摘要」，slug 为 hello
- **WHEN** 请求 /feed.xml
- **THEN** 该条目有 id（urn:uuid:…）、title「第一篇」、指向 https://blog.curryxu.com/posts/hello/ 的 alternate 链接、published、updated、type 为 text 的 summary「这是摘要」、author「curry」
- **AND** 没有正文内容元素

#### Scenario: 上限 20 篇
- **GIVEN** 有 21 篇已发布文章
- **WHEN** 请求 /feed.xml
- **THEN** 恰有 20 条，按发布时间从新到旧，不含最早的一篇

#### Scenario: 改地址不产生重复条目
- **GIVEN** 订阅源里某条目的 id 为 X，作者改了它的 slug 并更新
- **WHEN** 再次请求 /feed.xml
- **THEN** 该条目的 id 仍是 X，链接是新地址

### Requirement: 条目语言
每个条目 MUST 用 xml:lang 标明该文章的语言：中文 zh-CN，英文 en。

#### Scenario: 中英混合
- **GIVEN** 一篇中文文章与一篇英文文章
- **WHEN** 请求 /feed.xml
- **THEN** 两个条目的 xml:lang 依次对应 zh-CN 与 en

#### Scenario: 与读者的界面语言无关
- **WHEN** 分别带中文与英文的 Accept-Language 请求 /feed.xml
- **THEN** 两次响应正文逐字节相同

### Requirement: 订阅源只含已发布内容
订阅源 MUST 只取当前已发布的公开内容；草稿、下线文章与还没点「更新」的改动 MUST NOT 出现。下线后的下一次请求起 MUST 不再包含该文章。

#### Scenario: 草稿与未更新的改动
- **GIVEN** 一篇草稿，以及一篇已发布文章把标题改了但还没点「更新」
- **WHEN** 请求 /feed.xml
- **THEN** 没有草稿，已发布那篇仍是原标题

#### Scenario: 下线后消失
- **GIVEN** 订阅源含文章「第一篇」
- **WHEN** 作者把它下线，再请求 /feed.xml
- **THEN** 订阅源里没有「第一篇」的任何字段

### Requirement: 订阅源始终合法
订阅源 MUST 在任何已发布内容下都能被 XML 解析器解析：XML 1.0 不允许的字符被去掉；没有文章时给出合法的空源。读取数据失败时 MUST 答 5xx，MUST NOT 给空源。

#### Scenario: 特殊字符
- **GIVEN** 一篇文章的标题是「A<B & C」且含字符 U+FFFE
- **WHEN** 解析 /feed.xml
- **THEN** 解析成功，该条目标题是「A<B & C」

#### Scenario: 没有文章
- **GIVEN** 没有已发布文章
- **WHEN** 请求 /feed.xml
- **THEN** 状态 200，0 个条目，源 updated 是 1970-01-01T00:00:00Z

#### Scenario: 读取数据失败
- **GIVEN** 读取文章数据失败
- **WHEN** 请求 /feed.xml
- **THEN** 状态是 5xx

### Requirement: 订阅源的缓存与限流
/feed.xml MUST 支持 GET 与 HEAD，带 Cache-Control: no-cache 与 ETag，内容未变时答 304；它与站点地图合计每分钟最多 120 次，超出答 429。

#### Scenario: 条件请求与 HEAD
- **WHEN** 先 GET /feed.xml，再带 If-None-Match 请求一次，再发 HEAD
- **THEN** 依次是 200（带 ETag）、304、200 且无正文、带同样的 ETag

#### Scenario: 超过限额
- **GIVEN** 一分钟内两个地址合计已请求 120 次
- **WHEN** 再请求 /feed.xml
- **THEN** 状态 429，带 Retry-After（1 至 60 的整数）与 Cache-Control: no-store

### Requirement: 订阅发现与页脚链接
每个页面的 head MUST 带指向 https://blog.curryxu.com/feed.xml 的订阅发现链接（rel=alternate，type=application/atom+xml）；页脚 MUST 在「隐私政策」之后有指向 /feed.xml 的链接，中文「订阅」，英文「Subscribe」。

#### Scenario: 发现链接
- **WHEN** 请求首页、一篇文章页、/tags、/archive、/search 与 /no-such-page
- **THEN** 每个响应的 head 里恰有一个上述发现链接

#### Scenario: 页脚链接的文字与顺序
- **WHEN** 分别用中文与英文界面打开首页
- **THEN** 页脚链接依次是「用户协议」「隐私政策」「订阅」，英文为「Terms of Service」「Privacy Policy」「Subscribe」
- **AND** 点第三个链接打开 /feed.xml
