# feeds Specification

## Purpose

让读者用订阅阅读器跟进本站的新文章：提供一个只含已发布文章的 Atom 订阅源，并让阅读器和读者在每个公开页面上找得到它，草稿与下线文章不进入订阅源。

## Requirements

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
每个页面的 head MUST 带指向 https://blog.curryxu.com/feed.xml 的订阅发现链接（rel=alternate，type=application/atom+xml）；页脚 MUST 在「隐私政策」之后有指向 /subscribe 的链接，中文「订阅」，英文「Subscribe」。

#### Scenario: 发现链接
- **WHEN** 请求首页、一篇文章页、/tags、/archive、/search、/subscribe 与 /no-such-page
- **THEN** 每个响应的 head 里恰有一个上述发现链接

#### Scenario: 页脚链接的文字与顺序
- **WHEN** 分别用中文与英文界面打开首页
- **THEN** 页脚链接依次是「用户协议」「隐私政策」「订阅」，英文为「Terms of Service」「Privacy Policy」「Subscribe」
- **AND** 点第三个链接打开 /subscribe

### Requirement: 订阅说明页
/subscribe MUST 按界面语言显示一级标题「订阅」、用法说明、订阅地址 https://blog.curryxu.com/feed.xml 的可选中文字、复制该地址的按钮，以及指向 /feed.xml 的链接「打开订阅源」（英文「Open the feed」）。不执行脚本时地址与链接 MUST 仍可见可用，且不显示复制按钮。320px 宽时 MUST NOT 出现横向滚动条。

#### Scenario: 中英文内容
- **WHEN** 分别用中文与英文界面请求 /subscribe
- **THEN** 一级标题是「订阅」与「Subscribe」
- **AND** 说明依次是「把下面的订阅地址添加到订阅阅读器，有新文章时会自动收到。订阅里只有摘要，全文回博客看。」「Add the address below to a feed reader to receive new posts. The feed has summaries only; read the full post on the blog.」

#### Scenario: 复制订阅地址
- **WHEN** 读者点「复制」
- **THEN** 剪贴板内容是 https://blog.curryxu.com/feed.xml，页面显示「已复制」
- **AND** 剪贴板不可用时显示「复制失败」，地址仍可选中

#### Scenario: 没有脚本
- **GIVEN** 浏览器关闭脚本
- **WHEN** 读者打开 /subscribe
- **THEN** 订阅地址以文字显示，「打开订阅源」链接指向 /feed.xml，看不到复制按钮

#### Scenario: 窄屏与可访问性
- **GIVEN** 视口宽 320px
- **WHEN** 打开 /subscribe
- **THEN** 页面没有横向滚动条，浅色与深色下自动化无障碍检查没有 serious 或 critical 问题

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
