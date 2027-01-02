# seo-metadata Specification

## Purpose

让搜索引擎能发现并正确理解本站的公开页面，让分享到聊天软件与社交网站的链接带上标题、简介和图片；这些信息只取自已发布的内容，草稿与下线文章不出现在其中。

## Requirements

### Requirement: 页面标题与简介
公开页面 MUST 带标签标题与简介：文章页分别是文章标题与摘要；首页、标签页、归档页、订阅说明页用固定文案，随界面语言为中文或英文。订阅说明页的标题是「订阅 · curryxu」或「Subscribe · curryxu」。

#### Scenario: 文章页的标题与简介
- **GIVEN** 已发布文章的标题是「第一篇」，摘要是「这是摘要」
- **WHEN** 请求它的文章页
- **THEN** title 是「第一篇」，meta description 是「这是摘要」

#### Scenario: 固定文案随界面语言
- **WHEN** 分别用中文与英文界面请求 /、/tags、/archive
- **THEN** 中文的简介依次是「读 AI、软件、硬件、具身智能、开发工具、项目管理、职场、商业和生活方面的文章。」「按标签浏览博客文章。」「按月份浏览博客文章。」
- **AND** 英文依次是「Posts on AI, software, hardware, embodied AI, developer tools, project management, careers, business and life.」「Browse blog posts by tag.」「Browse blog posts by month.」
- **AND** /subscribe 的简介是「用订阅阅读器接收博客的新文章。」，英文是「Get new posts from the blog in a feed reader.」

#### Scenario: 说明里不写是谁的博客
- **WHEN** 分别用中文与英文界面请求 /、/?page=2、/tags、/archive、/subscribe
- **THEN** meta description 与 og:description 相同，都不含「curry」

### Requirement: 规范地址与收录
可收录的页面 MUST 声明指向自身内容的 canonical，且不带 noindex；地址以 https://blog.curryxu.com 开头。第 1 页的地址不带 page。

#### Scenario: 各类页面的 canonical
- **GIVEN** 有 11 篇已发布文章，其中一篇 slug 为 hello，带标签「FastAPI」
- **WHEN** 请求 /?page=1、/?page=2、/posts/hello/?from=x、/tags、/tags?name=fastapi、/archive、/archive?month=2026-12、/subscribe
- **THEN** canonical 依次是 https://blog.curryxu.com（与末尾带 / 等同）、https://blog.curryxu.com/?page=2、https://blog.curryxu.com/posts/hello/、https://blog.curryxu.com/tags、https://blog.curryxu.com/tags?name=FastAPI、https://blog.curryxu.com/archive、https://blog.curryxu.com/archive?month=2026-12、https://blog.curryxu.com/subscribe
- **AND** 这些响应都没有 noindex

#### Scenario: 不收录的页面
- **WHEN** 请求 /search?q=a、/write、/write/edit、/write/images、/no-such-page、/posts/no-such-post/
- **THEN** 每个响应都声明 noindex，且没有 canonical

#### Scenario: 读取失败时不收录
- **GIVEN** 读取文章数据失败
- **WHEN** 请求 /、/tags、/archive 与一篇文章页
- **THEN** 每个响应都没有 canonical
- **AND** 文章页状态仍是 503 并声明 noindex，其他三页不声明 noindex

### Requirement: 元信息直接在页头
对带非空且不超过 1024 个字符的任意 User-Agent，页面返回的 HTML MUST 在 head 里直接含标题、简介、canonical、分享字段与订阅发现链接，不执行脚本即可读到。

#### Scenario: 名单之外的抓取程序
- **WHEN** 用 User-Agent「UnknownBot/1.0」请求一篇文章页，只读返回的 HTML
- **THEN** title、meta description、canonical、og:title、og:image 都在 </head> 之前

#### Scenario: 状态码不变
- **GIVEN** 一个不存在的文章地址，以及读取文章数据失败时的一个文章地址
- **WHEN** 用「UnknownBot/1.0」请求
- **THEN** 状态依次是 404 与 503

### Requirement: 分享卡片字段
首页、标签页、归档页、订阅说明页与文章页 MUST 带 og:title（不含站名后缀）、og:description、og:url（等于 canonical）、og:site_name「curryxu」、og:type、og:locale、og:image（绝对地址，带宽、高、alt）与 twitter:card「summary_large_image」。例外：首页、标签页、归档页读取数据失败时 MUST NOT 给这些 og 字段，和不给 canonical 一样。

#### Scenario: 中文文章
- **GIVEN** 中文文章「第一篇」发布于 2026-12-01T08:00:00Z，更新于 2026-12-02T08:00:00Z
- **WHEN** 请求它的文章页
- **THEN** og:title 是「第一篇」，og:type 是 article，og:locale 是 zh_CN
- **AND** 发布时间与更新时间字段是这两个时刻

#### Scenario: 语言取值
- **GIVEN** 一篇英文文章，界面语言为中文
- **WHEN** 请求该文章页与首页
- **THEN** 文章页 og:locale 是 en_US，首页是 zh_CN，首页 og:type 是 website、og:title 是「博客」

#### Scenario: 读取失败时不给分享字段
- **GIVEN** 读取文章数据失败
- **WHEN** 请求 /、/tags 与 /archive
- **THEN** 三个页面都没有 og 字段，也没有 canonical

### Requirement: 分享图的选择
文章页分享图 MUST 是正文里第一张同时满足以下条件的图：本站 /media/ 图片、JPEG 或 PNG、宽不小于 600、高不小于 315、高不大于宽。没有时，以及首页、标签页、归档页、订阅说明页，MUST 用默认图 https://blog.curryxu.com/og-default.png（1200×630）。

#### Scenario: 取第一张合格的图
- **GIVEN** 正文依次是外站图片、本站 GIF、本站 WebP、本站 PNG 400×300、本站 JPEG 800×1200、本站 JPEG 1200×800（alt「示意图」）
- **WHEN** 请求文章页
- **THEN** og:image 是最后一张的绝对地址，宽 1200、高 800、alt「示意图」

#### Scenario: 边界尺寸与默认图
- **GIVEN** 一篇只有一张 600×315 本站 PNG，另一篇只有一张 599×315 本站 PNG
- **WHEN** 请求两篇的文章页
- **THEN** 第一篇用该图，第二篇用默认图（宽 1200、高 630）

#### Scenario: 图片可匿名读取
- **WHEN** 不带任何 Cookie 请求某篇文章的 og:image 地址与默认图地址
- **THEN** 两者都返回 200，内容类型是 image/jpeg 或 image/png

### Requirement: 文章结构化数据
文章页 MUST 含一段 BlogPosting 类型的 JSON-LD：headline、description、image（同分享图）、datePublished、dateModified、inLanguage（zh-CN 或 en）、author、mainEntityOfPage（canonical）。作者资料开关关闭时，站长文章的 author MUST 是名为「curry」、不带 url 的 Person，别人的 MUST 省略；开启时 MUST 是该文笔名、url 为其作者主页的 Person，归属账号没有资料时省略 author。退出写作后保留的匿名文章例外（见 author-data）：无论开关，author MUST 是名为「已注销的作者」（英文界面 Former author）的 Person 且不带 url。其他页面与读不到文章时 MUST NOT 输出。

#### Scenario: 字段取值
- **GIVEN** 开关开启，归属站长的中文文章「第一篇」，摘要「这是摘要」
- **WHEN** 请求文章页并解析 JSON-LD
- **THEN** headline 是「第一篇」，description 是「这是摘要」，inLanguage 是 zh-CN，author.name 是「curry」，author.url 是 https://blog.curryxu.com/authors/curry/

#### Scenario: 标题含标记字符
- **GIVEN** 标题是「</script><b>x</b>」
- **WHEN** 请求文章页
- **THEN** 页面里没有因此多出的元素，解析 JSON-LD 得到的 headline 与原标题相同

#### Scenario: 笔名含标记字符
- **GIVEN** 开关开启，笔名是「</script>&"'😀」
- **WHEN** 请求文章页
- **THEN** 页面里没有因此多出的元素，解析 JSON-LD 得到的 author.name 与笔名相同

#### Scenario: 归属账号没有资料
- **GIVEN** 开关开启，一篇已发布文章归属的账号没有资料
- **WHEN** 请求文章页
- **THEN** JSON-LD 没有 author 字段，其余字段齐全

#### Scenario: 开关关闭
- **GIVEN** 开关关闭
- **WHEN** 请求归属站长的文章页
- **THEN** JSON-LD 的 author 恰是 {"@type": "Person", "name": "curry"}

#### Scenario: 开关关闭时别人的文章
- **GIVEN** 开关关闭，甲（林一）有一篇已发布文章
- **WHEN** 请求该文章页
- **THEN** JSON-LD 没有 author 字段，页面里没有把 curry 写成这篇文章的作者

#### Scenario: 匿名文章
- **GIVEN** 一篇保留匿名的已发布文章，开关开启或关闭
- **WHEN** 分别以中文与英文界面请求它的文章页
- **THEN** JSON-LD 的 author 是没有 url 的 Person，name 依次是「已注销的作者」与「Former author」

### Requirement: 爬虫规则文件
/robots.txt MUST 返回 200 的纯文本，只含对所有爬虫的三项内容：User-agent: *、Disallow: /api/、Sitemap: https://blog.curryxu.com/sitemap.xml。

#### Scenario: 内容
- **WHEN** 请求 /robots.txt
- **THEN** 状态 200，非空行依次是上述三行

#### Scenario: 不挡需要读到的页面与图片
- **WHEN** 按该文件判断 /search、/write 与 /media/ 下的地址
- **THEN** 三者都允许抓取

### Requirement: 站点地图
/sitemap.xml MUST 是合法的 XML 站点地图，只列首页、每篇已发布文章的当前地址，以及作者资料开关开启时每位有已发布文章的作者主页；文章的 lastmod 为最后更新时间（首页与作者主页取各自文章中最新的），按每次请求时的已发布内容生成。

#### Scenario: 已发布文章与首页
- **GIVEN** 开关关闭，两篇已发布文章，更新时间为 2026-12-01T08:00:00Z 与 2026-12-03T08:00:00Z
- **WHEN** 请求 /sitemap.xml
- **THEN** 恰有 3 个条目：https://blog.curryxu.com/ 与两个文章地址，首页 lastmod 是 2026-12-03T08:00:00Z
- **AND** 没有 priority 与 changefreq

#### Scenario: 作者主页
- **GIVEN** 开关开启，站长与甲（linyi）各有已发布文章，乙有资料、只有草稿
- **WHEN** 请求 /sitemap.xml
- **THEN** 另有 https://blog.curryxu.com/authors/curry/ 与 https://blog.curryxu.com/authors/linyi/ 两个条目，lastmod 是各自已发布文章中最新的更新时间
- **AND** 没有乙的主页，文件里找不到任何账号编号

#### Scenario: 草稿、下线与未更新的改动
- **GIVEN** 一篇草稿、一篇下线文章、一篇改了 slug 但还没点「更新」的已发布文章
- **WHEN** 请求 /sitemap.xml
- **THEN** 只有那篇已发布文章的原地址，没有草稿、下线文章与新 slug

#### Scenario: 改地址与下线后
- **GIVEN** 文章 slug 从 a 改为 b 并已更新，另一篇刚下线
- **WHEN** 下一次请求 /sitemap.xml
- **THEN** 有 /posts/b/，没有 /posts/a/ 和下线文章

#### Scenario: 作者最后一篇下线后
- **GIVEN** 开关开启，甲唯一的已发布文章刚下线
- **WHEN** 下一次请求 /sitemap.xml
- **THEN** 没有甲的作者主页

#### Scenario: 没有文章
- **GIVEN** 没有已发布文章
- **WHEN** 请求 /sitemap.xml
- **THEN** 状态 200，只有首页条目且不带 lastmod

#### Scenario: 读取数据失败
- **GIVEN** 读取文章数据失败
- **WHEN** 请求 /sitemap.xml
- **THEN** 状态是 5xx，不返回空的站点地图

### Requirement: 站点地图的缓存与限流
/sitemap.xml MUST 支持 GET 与 HEAD，带 Cache-Control: no-cache 与 ETag，内容未变时答 304；它与订阅源合计每分钟最多 120 次，超出答 429。

#### Scenario: 条件请求与 HEAD
- **WHEN** 先 GET /sitemap.xml，再带 If-None-Match 请求一次，再发 HEAD
- **THEN** 依次是 200（带 ETag）、304、200 且无正文、带同样的 ETag

#### Scenario: 超过限额
- **GIVEN** 一分钟内两个地址合计已请求 120 次（含 304）
- **WHEN** 再请求 /sitemap.xml
- **THEN** 状态 429，带 Retry-After（1 至 60 的整数）与 Cache-Control: no-store

### Requirement: 作者主页的元信息
作者资料开关开启时，作者主页 MUST 在页头含标题（笔名加站点名）、简介（作者简介，为空时为「笔名 发布的文章。」）与指向本页当前页码的 canonical（第 1 页不带 page）。不存在的主页与开关关闭时的任何作者主页 MUST 答 404 并声明不收录。

#### Scenario: 页头字段
- **GIVEN** 开关开启，甲（林一，linyi，简介「写一点方法和工具」）
- **WHEN** 请求 /authors/linyi/
- **THEN** 页头标题是「林一 · curryxu」，description 是该简介，canonical 是 https://blog.curryxu.com/authors/linyi/

#### Scenario: 不存在或关闭
- **WHEN** 开关开启时请求 /authors/nobody/，或开关关闭时请求 /authors/curry/
- **THEN** 状态 404，页面带 noindex，没有 canonical

### Requirement: 排行榜与最热的元信息
/ranking 与带 sort=hot 的首页、分类页 MUST 像首页一样带标题、简介、canonical 与分享字段，MUST NOT 声明 noindex；canonical 的参数次序固定为 name、sort、page，第 1 页不带 page。读不到数据时 MUST NOT 给 canonical 与 og 字段。站点地图 MUST NOT 列出它们。

#### Scenario: 规范地址与分享字段
- **GIVEN** 两个开关都开着，各有 11 篇
- **WHEN** 请求 /ranking?page=1、/ranking?page=2、/?page=2&sort=hot、/tags?sort=hot&name=ai
- **THEN** canonical 依次是 https://blog.curryxu.com/ranking、https://blog.curryxu.com/ranking?page=2、https://blog.curryxu.com/?sort=hot&page=2、https://blog.curryxu.com/tags?name=AI&sort=hot，og:url 与它相同
- **AND** og:title 依次是「排行榜」「排行榜」「最热」「AI · 最热」，简介与首页或标签页相同，分享图是默认图

#### Scenario: 读不到与站点地图
- **GIVEN** 文章接口返回 500
- **WHEN** 请求 /ranking；接口恢复后请求 /sitemap.xml
- **THEN** 前者没有 canonical 与 og 字段；后者没有 /ranking，也没有带 sort 的地址

#### Scenario: 英文的说明与分享标题
- **GIVEN** 两个开关都开着，英文界面
- **WHEN** 请求 /ranking、/?sort=hot、/tags?name=AI&sort=hot
- **THEN** 标签标题依次是「Most read · curryxu」「Most liked · curryxu」「AI · Most liked · curryxu」，og:title 依次是「Most read」「Most liked」「AI · Most liked」
- **AND** meta description 与 og:description 是首页或标签页当时的英文说明，不含中文
