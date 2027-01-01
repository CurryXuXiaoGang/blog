# Spec Delta

## ADDED Requirements

### Requirement: 别人文章里的外部图片显示成链接
归属站长以外账号（含已匿名保留）的文章，打开时 MUST NOT 让读者的浏览器向本站以外的地址要任何内容。正文里只有上传到本站的图片显示为图片；指向 http 或 https 地址的其他图片 MUST 显示为链接，文字是图片描述，描述为空时是网址；其余地址 MUST 只显示描述文字。例外：协议写成大写（含大小写混合），写明协议的地址前有空格、制表符、换行或其他控制字符，或协议中间夹着制表符或换行时，只显示描述文字，浏览器同样不发请求。

#### Scenario: 外部图片
- **GIVEN** 甲的已发布文章含一张 https://example.com/a.png（描述「示例」）和一张上传到本站的图片
- **WHEN** 读者打开它并滚动到底
- **THEN** 「示例」是指向该网址的链接，浏览器没有向 example.com 发请求；本站图片照常显示

#### Scenario: 各种写法
- **GIVEN** 甲的文章用 HTML 的 img（含 srcset）、picture 与 source、不带协议的 //example.com/a.png、/api/ 开头的本站地址、data: 地址写图片，并写了 video、audio、poster、style 里的 url()、svg 里的 image 与预取用的 link
- **WHEN** 读者打开它并滚动到底
- **THEN** 浏览器没有向这些地址发任何请求，img 的描述文字都还在

#### Scenario: 正文相同的两篇
- **GIVEN** 站长与甲各有一篇正文完全相同、含 https://example.com/a.png 的已发布文章
- **WHEN** 读者依次打开两篇，不论先后
- **THEN** 站长那篇显示图片，甲那篇显示链接

#### Scenario: 站长的文章不变
- **GIVEN** 站长的文章含 https://example.com/a.png
- **WHEN** 读者打开它
- **THEN** 图片照常显示

### Requirement: 别人文章里的链接标明来历
归属站长以外账号的文章，正文里指向其他站点的链接 MUST 带 nofollow、ugc、noopener、noreferrer；站长文章里的链接 MUST 不变。

#### Scenario: 别人的文章
- **GIVEN** 甲的文章含指向 https://example.com/ 的链接和指向本页标题的链接
- **WHEN** 请求文章页
- **THEN** 前者的 rel 含 nofollow、ugc、noopener、noreferrer，后者没有 rel

#### Scenario: 站长的文章
- **GIVEN** 站长的文章含同样两个链接
- **WHEN** 请求文章页
- **THEN** 两个链接与改动前相同

## MODIFIED Requirements

### Requirement: 外部图片照常显示
归属站长的文章，正文中指向其他站点的图片 MUST 保持原地址、按原方式显示，宽度不超过正文栏。

#### Scenario: 旧文章的外部图片
- **GIVEN** 站长的文章含 https://example.com/a.png
- **WHEN** 读者打开它
- **THEN** 图片的地址仍是该网址，页面没有给它加宽高

#### Scenario: 很宽的外部图片
- **GIVEN** 站长的文章里外部图片宽 3000px，视口宽 320px
- **WHEN** 读者打开文章
- **THEN** 图片宽度不超过正文栏，页面没有横向滚动条

### Requirement: 公开文章详情接口
GET /api/v1/posts/slug MUST 匿名返回已发布文章的 slug、title、summary、coverImageUrl、url、publishedAt、updatedAt、readingMinutes、bodyMarkdown、previous、next（含 slug 与 title，或 null）与 tags（线上标签，可为空数组）。历史 slug 返回 301 指向当前 slug 的接口地址；其余返回 404 的 problem+json。200 与 301 带 Cache-Control: no-cache，200 带 ETag 并支持 304。响应还给出署名 author，归属账号没有资料或作者资料功能关闭时为 null；退出写作后保留的匿名文章除外（见 author-data），author 给出「已注销的作者」、空的主页地址与已离开标记。归属站长以外账号（含匿名保留）的文章 MUST 另带 guest 为 true，站长的文章 MUST NOT 有这个字段。

#### Scenario: 读取与缓存
- **GIVEN** 有已发布文章 a
- **WHEN** 请求详情，再带 If-None-Match 请求
- **THEN** 先得到 200 与上述字段及 ETag，再得到 304

#### Scenario: 下线后立即生效
- **GIVEN** 客户端拿到过 a 的 ETag
- **WHEN** a 下线后立即带 If-None-Match 请求
- **THEN** 状态 404，Content-Type 为 application/problem+json

#### Scenario: 详情带署名
- **GIVEN** 归属账号的笔名是「林一」
- **WHEN** 请求该文章详情
- **THEN** author 为笔名「林一」与其主页地址，不含账号编号

#### Scenario: 别人的文章带标记
- **GIVEN** 开关开启或关闭，站长、甲与已匿名保留的账号各有一篇已发布文章
- **WHEN** 请求三篇的详情
- **THEN** 后两篇的 guest 为 true，站长那篇没有 guest，三个响应都不含账号编号
