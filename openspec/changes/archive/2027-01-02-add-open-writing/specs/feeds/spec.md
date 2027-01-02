# Spec Delta

## ADDED Requirements

### Requirement: 订阅源里的固定文字中英文写在一起
订阅阅读器不会说明读者用哪种语言，所以订阅源里由站点写的固定文字 MUST 中英文写在同一处，用「 · 」隔开：副标题「curryxu 博客 · curryxu blog」，没有资料的作者「未署名 · Unsigned」，退出后匿名保留的作者「已注销的作者 · Former author」。MUST NOT 因开放写作的开关而不同。文章的标题、摘要与笔名 MUST 照原文。换文字 MUST NOT 改变条目的 id、链接与时间。

#### Scenario: 副标题
- **GIVEN** 开放写作分别关闭与开启
- **WHEN** 请求 /feed.xml
- **THEN** 两次的 subtitle 都是「curryxu 博客 · curryxu blog」，文件里没有「curry 的博客」

#### Scenario: 没有资料的作者
- **GIVEN** 一篇已发布文章归属的账号没有资料
- **WHEN** 请求 /feed.xml
- **THEN** 该条目 author 是「未署名 · Unsigned」

#### Scenario: 匿名保留的作者
- **GIVEN** 一篇退出写作后保留的文章
- **WHEN** 请求 /feed.xml
- **THEN** 该条目 author 是「已注销的作者 · Former author」

#### Scenario: 已订阅的人不会重新收到旧文章
- **GIVEN** 换文字之前就有站长的、没有资料的与匿名保留的文章各一篇
- **WHEN** 换文字之后请求 /feed.xml
- **THEN** 每个条目的 id 仍是 urn:uuid: 加文章原来的编号，链接、published、updated、标题与摘要都和换之前相同

## MODIFIED Requirements

### Requirement: 订阅源内容
/feed.xml MUST 是合法的 Atom 1.0 订阅源（application/atom+xml），按发布时间倒序列出最新 20 篇已发布文章，每条只给摘要与作者名。作者名：站长的条目在作者资料开关关闭时 MUST 是「curry」，开启时是站长笔名，没有笔名时是「curryxu」；退出写作后保留的匿名文章 MUST 是「已注销的作者 · Former author」，开关关闭时也一样（见 author-data）；别人的其他条目在开启且有笔名时写笔名，否则 MUST 写「未署名 · Unsigned」。作者只给名字。源 title 为「curryxu」，subtitle 为「curryxu 博客 · curryxu blog」，id 与 alternate 为 https://blog.curryxu.com/，self 为 https://blog.curryxu.com/feed.xml。

#### Scenario: 条目字段
- **GIVEN** 归属站长的已发布文章「第一篇」，摘要「这是摘要」，slug 为 hello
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

#### Scenario: 别的作者的条目
- **GIVEN** 开关开启，甲（林一）有一篇已发布文章
- **WHEN** 请求 /feed.xml
- **THEN** 该条目 author 是「林一」，文件里找不到甲的账号编号

#### Scenario: 归属账号没有资料
- **GIVEN** 开关开启，一篇已发布文章归属的账号没有资料
- **WHEN** 请求 /feed.xml
- **THEN** 订阅源仍合法，该条目 author 是「未署名 · Unsigned」

#### Scenario: 开关关闭
- **GIVEN** 开关关闭，甲（林一）有一篇已发布文章
- **WHEN** 请求 /feed.xml
- **THEN** 该条目 author 是「未署名 · Unsigned」，文件里没有「林一」，站长的条目仍是「curry」

#### Scenario: 笔名含标记字符
- **GIVEN** 开关开启，笔名含 &、<、引号、表情与 U+FFFE
- **WHEN** 解析 /feed.xml
- **THEN** 解析成功，author 是去掉 U+FFFE 后的笔名

#### Scenario: 改笔名后
- **GIVEN** 读者拿着订阅源的 ETag，作者改了笔名
- **WHEN** 带 If-None-Match 再请求 /feed.xml
- **THEN** 状态 200，条目 id 不变，author 是新笔名

#### Scenario: 匿名文章的条目
- **GIVEN** 一篇保留匿名的已发布文章，开关开启或关闭
- **WHEN** 请求 /feed.xml
- **THEN** 该条目 author 是「已注销的作者 · Former author」
