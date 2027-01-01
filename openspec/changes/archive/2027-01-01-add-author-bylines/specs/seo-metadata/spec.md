# Spec Delta

## MODIFIED Requirements

### Requirement: 文章结构化数据
文章页 MUST 含一段 BlogPosting 类型的 JSON-LD：headline、description、image（同分享图）、datePublished、dateModified、inLanguage（zh-CN 或 en）、author、mainEntityOfPage（canonical）。作者资料开关关闭时 author MUST 是名为「curry」的 Person 且不带 url；开启时 MUST 是该文笔名、url 为其作者主页的 Person，归属账号没有资料时省略 author。其他页面与读不到文章时 MUST NOT 输出。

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
- **WHEN** 请求任一文章页
- **THEN** JSON-LD 的 author 恰是 {"@type": "Person", "name": "curry"}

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

## ADDED Requirements

### Requirement: 作者主页的元信息
作者资料开关开启时，作者主页 MUST 在页头含标题（笔名加站点名）、简介（作者简介，为空时为「笔名 发布的文章。」）与指向本页当前页码的 canonical（第 1 页不带 page）。不存在的主页与开关关闭时的任何作者主页 MUST 答 404 并声明不收录。

#### Scenario: 页头字段
- **GIVEN** 开关开启，甲（林一，linyi，简介「写一点方法和工具」）
- **WHEN** 请求 /authors/linyi/
- **THEN** 页头标题是「林一 · curryxu」，description 是该简介，canonical 是 https://blog.curryxu.com/authors/linyi/

#### Scenario: 不存在或关闭
- **WHEN** 开关开启时请求 /authors/nobody/，或开关关闭时请求 /authors/curry/
- **THEN** 状态 404，页面带 noindex，没有 canonical
