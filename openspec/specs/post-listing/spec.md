# post-listing Specification

## Purpose

让读者在首页按发布时间从新到旧浏览已发布的文章，并让主站 curryxu.com 能读取最近几篇的标题与摘要；没有文章或读取失败时，读者看到明确的说明。

## Requirements

### Requirement: 首页最新文章列表
首页 MUST 含一级标题「博客」、一句简介、二级标题「最新文章」与已发布文章列表，阅读顺序依次为标题、简介、列表；列表按首次发布时间从新到旧。每项 MUST 含指向 /posts/slug/ 的标题链接（该项的主链接，样式按 site-shell「链接可辨识」的列表标题例外）、摘要、笔名链接（指向作者主页，该项另一个链接；作者资料功能关闭或归属账号没有资料时不显示；退出写作后保留的匿名文章写不带链接的「已注销的作者」，英文界面 Former author，开关关闭时也一样，见 author-data）、按 Asia/Shanghai 的发布日期（YYYY-MM-DD）与「约 N 分钟读完」。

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

### Requirement: 首页版式
首页 MUST 把一级标题放在左上角并与页眉站名左对齐；简介在作者卡片里，文章列表在列表卡片里。视口宽 1024px 及以上 MUST 为两栏，列表在左、作者卡片在右；更窄 MUST 为单栏，自上而下为标题、作者卡片、列表卡片。卡片 MUST 用卡片色背景、1px 边框色边线、12px 圆角，不带阴影，左边缘与站名对齐。

#### Scenario: 宽屏两栏
- **GIVEN** 有 1 篇已发布文章
- **WHEN** 分别在 1280px 与 1024px 宽打开首页
- **THEN** 标题与列表卡片的左边缘都与页眉站名对齐（相差不超过 1px），作者卡片在列表卡片右侧、两者上边缘对齐（相差不超过 1px），标题在两张卡片之上

#### Scenario: 窄屏单栏
- **GIVEN** 有 1 篇已发布文章
- **WHEN** 分别在 1023px 与 375px 宽打开首页
- **THEN** 自上而下依次是标题、作者卡片、列表卡片，三者左边缘都与页眉站名对齐（相差不超过 1px）

#### Scenario: 卡片样式
- **GIVEN** 系统偏好分别为浅色与深色
- **WHEN** 读者打开首页
- **THEN** 两张卡片的背景在浅色下为 #FFFFFF、深色下为 #191A1B，边线为 1px 实线，浅色 #E6E6E6、深色 #23252A，圆角 12px，没有阴影

#### Scenario: 阅读顺序不随版式改变
- **GIVEN** 视口宽 1280px
- **WHEN** 按页面结构顺序读首页正文（读屏的顺序）
- **THEN** 依次读到一级标题「博客」、简介、二级标题「最新文章」与文章项

### Requirement: 首页分页
首页 MUST 每页最多 10 篇，用链接「上一页」「下一页」与当前页码翻页，第 N 页地址为 /?page=N。page 不是正整数或超过总页数时 MUST 返回 404；没有文章时第 1 页不算超出。

#### Scenario: 第二页
- **GIVEN** 有 11 篇已发布文章
- **WHEN** 读者打开首页并点击「下一页」
- **THEN** 地址为 /?page=2，列表只有最早的 1 篇，有「上一页」链接、没有「下一页」链接

#### Scenario: 超出范围
- **GIVEN** 有 11 篇已发布文章
- **WHEN** 读者分别访问 /?page=3、/?page=0、/?page=abc
- **THEN** 三个响应状态码都是 404

### Requirement: 空状态与读取失败
没有已发布文章时，首页 MUST 在列表卡片里显示「还没有文章」。读不到文章数据时，首页 MUST 仍返回 200 并显示标题与简介，在列表卡片里显示「文章暂时读不出来，请稍后重试」与「重试」链接。

#### Scenario: 没有文章
- **GIVEN** 库中只有 1 篇草稿
- **WHEN** 读者打开首页
- **THEN** 列表卡片里显示「还没有文章」，没有文章项与分页链接

#### Scenario: 文章数据读不到
- **GIVEN** 文章接口不可用
- **WHEN** 读者打开首页
- **THEN** 状态码 200，有标题「博客」与简介，列表卡片里有提示「文章暂时读不出来，请稍后重试」与指向 / 的「重试」链接

### Requirement: 公开文章列表接口
GET /api/v1/posts MUST 匿名返回 items、page、pageSize、total；items 每项含 slug、title、summary、coverImageUrl、url、publishedAt、updatedAt、readingMinutes，按首次发布时间倒序。url 是文章页完整网址；本期 coverImageUrl 恒为 null。page 默认 1，page_size 默认 10、最大 50；参数不合法时 MUST 返回 400 的 application/problem+json。每项还给出署名 author（笔名与主页地址；归属账号没有资料或作者资料功能关闭时为 null，退出写作后保留的匿名文章除外（见 author-data））；可用 author=<主页地址> 只列一位作者。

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

### Requirement: 列表接口缓存与下线即时生效
列表接口的 200 响应 MUST 带 ETag 与 Cache-Control: no-cache，使任何缓存在复用前必须向源站确认；If-None-Match 与当前 ETag 相同时 MUST 返回 304。

#### Scenario: 内容未变返回 304
- **GIVEN** 客户端拿到过 ETag E
- **WHEN** 带 If-None-Match: E 再次请求，期间数据没变
- **THEN** 状态 304，没有正文

#### Scenario: 下线后立即生效
- **GIVEN** 客户端拿到过含文章甲的响应与 ETag E
- **WHEN** 甲被下线后立即带 If-None-Match: E 请求
- **THEN** 状态 200，items 中没有甲

### Requirement: 列表接口跨站读取
仅列表接口 MUST 允许一个配置的来源（线上为 https://curryxu.com）用不带凭证的简单 GET 跨站读取；响应 MUST NOT 带 Access-Control-Allow-Credentials，也 MUST NOT 用 * 放行。其他来源与其他接口 MUST NOT 得到 Access-Control-Allow-Origin。

#### Scenario: curryxu.com 可以读取
- **GIVEN** 线上配置的站点在运行
- **WHEN** 带 Origin: https://curryxu.com 请求 GET /api/v1/posts?page_size=3
- **THEN** 响应的 Access-Control-Allow-Origin 为 https://curryxu.com，Vary 含 Origin，没有 Access-Control-Allow-Credentials；带 If-None-Match 得到的 304 同样带该头

#### Scenario: 其他来源与其他接口不放行
- **GIVEN** 存在已发布文章 slug 为 a
- **WHEN** 带 Origin: https://example.com 请求列表接口，带 Origin: https://curryxu.com 请求 /api/v1/posts/a
- **THEN** 两个响应都没有 Access-Control-Allow-Origin

#### Scenario: 本地联调换一个来源
- **GIVEN** 允许来源配置为 http://localhost:5174
- **WHEN** 分别带 Origin: http://localhost:5174 与 Origin: https://curryxu.com 请求列表接口
- **THEN** 前者的 Access-Control-Allow-Origin 为 http://localhost:5174，后者没有该头

#### Scenario: 通配来源被拒绝
- **GIVEN** 允许来源配置为 *
- **WHEN** 启动博客后端
- **THEN** 启动失败，错误输出指出该配置项

#### Scenario: 带 Cookie 不改变结果
- **GIVEN** 有 1 篇已发布文章
- **WHEN** 带任意 Cookie 与不带 Cookie 各请求一次列表接口
- **THEN** 两个响应正文一致，都没有 Set-Cookie

### Requirement: 首页手机宽度与可访问性
首页在 320px 宽时 MUST NOT 出现横向滚动条，浅色与深色下自动化无障碍检查 MUST 没有 serious 或 critical 问题。

#### Scenario: 320px 宽的长标题
- **GIVEN** 视口宽 320px，有一篇标题为 80 个无空格英文字符的文章
- **WHEN** 读者打开首页
- **THEN** 页面没有横向滚动条

#### Scenario: 无障碍检查
- **GIVEN** 分别为有文章与没有文章两种数据
- **WHEN** 在浅色与深色下打开首页并运行自动化无障碍检查
- **THEN** 每次都是 0 项 serious 或 critical

### Requirement: 首页的浏览器标签标题
博客首页（含分页）的浏览器标签标题 MUST 是「博客 · curryxu」；返回 404 的分页地址与其他找不到的页面一样，标签标题 MUST 是「curryxu」；其他页面的标签标题规则 MUST 保持不变。

#### Scenario: 首页与分页
- **GIVEN** 有 11 篇已发布文章
- **WHEN** 读者分别打开 / 与 /?page=2
- **THEN** 两页的标签标题都是「博客 · curryxu」

#### Scenario: 打不开的分页地址
- **GIVEN** 有 11 篇已发布文章
- **WHEN** 读者分别打开 /?page=999、/?page=3、/?page=abc 与 /?page=0
- **THEN** 响应状态都是 404，标签标题都是「curryxu」

#### Scenario: 其他页面不变
- **GIVEN** 有 1 篇标题为「甲」的已发布文章
- **WHEN** 读者分别打开它的文章页、/no-such-page 与 /write
- **THEN** 标签标题依次是「甲」「curryxu」「写作」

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
