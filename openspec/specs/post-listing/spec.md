# post-listing Specification

## Purpose

让读者在首页按发布时间从新到旧浏览已发布的文章，并让主站 curryxu.com 能读取最近几篇的标题与摘要；没有文章或读取失败时，读者看到明确的说明。

## Requirements

### Requirement: 首页最新文章列表
首页 MUST 含一级标题「博客」、分类导航（见 taxonomy）、二级标题「最新文章」与已发布文章列表，依此顺序，没有介绍；列表按首次发布时间从新到旧。每项的内容见「列表每项的内容」。

#### Scenario: 按发布时间倒序
- **GIVEN** 有三篇已发布文章，发布时间为 12-12、12-20、12-27
- **WHEN** 读者打开首页
- **THEN** 列表依次为 12-27、12-20、12-12 三篇，每项有标题链接、摘要与笔名

#### Scenario: 不靠下划线也能辨认标题
- **GIVEN** 视口宽 375px 的触屏设备，有两篇已发布文章
- **WHEN** 读者打开首页
- **THEN** 每项第一行是标题，字重 600、字号大于同项摘要，两项之间有 1px 分隔线；轻触标题打开该文章

#### Scenario: 日期按上海时区
- **GIVEN** 一篇文章的首次发布时间是 2026-12-26T17:00:00Z
- **WHEN** 读者打开首页与 /archive
- **THEN** 首页该项没有日期；归档页列在「2026 年 12 月」，该项日期显示 2026-12-27

#### Scenario: 署名链接
- **GIVEN** 甲的笔名是林一、主页地址 linyi，有一篇已发布文章
- **WHEN** 读者点该项的「林一」
- **THEN** 到达 /authors/linyi/；该链接在 390px 宽下可点区域不小于 44×44 CSS px

#### Scenario: 没有资料的归属
- **GIVEN** 一篇已发布文章归属的账号没有资料
- **WHEN** 读者打开首页
- **THEN** 该项不显示笔名，其余照常

#### Scenario: 没有介绍
- **GIVEN** 作者资料功能开启或关闭，一位或两位作者有已发布文章
- **WHEN** 分别用中文与英文界面打开首页
- **THEN** 页面上没有「这是 curry 的个人博客」「这里记录技术思考与学习笔记」及其英文，也没有作者卡片

### Requirement: 首页版式
首页 MUST 把一级标题放在左上角并与页眉站名左对齐。视口宽 1024px 及以上 MUST 为两栏，分类在左、列表在右；更窄 MUST 为单栏，自上而下为标题、搜索框（640px 及以上与标题同行）、分类、列表卡片。卡片 MUST 用卡片色背景、1px 边框色边线、12px 圆角，不带阴影；最左一栏的左边缘与站名对齐。

#### Scenario: 宽屏两栏
- **GIVEN** 有 1 篇已发布文章
- **WHEN** 分别在 1280px 与 1024px 宽打开首页
- **THEN** 标题与分类卡片的左边缘都与页眉站名对齐（相差不超过 1px），列表卡片在分类卡片右侧、两者上边缘对齐（相差不超过 1px），标题在两张卡片之上

#### Scenario: 窄屏单栏
- **GIVEN** 有 1 篇已发布文章
- **WHEN** 分别在 1023px 与 375px 宽打开首页
- **THEN** 自上而下依次是标题、分类、列表卡片，三者左边缘都与页眉站名对齐（相差不超过 1px）；375px 时搜索框在标题与分类之间

#### Scenario: 卡片样式
- **GIVEN** 系统偏好分别为浅色与深色，视口宽 1280px
- **WHEN** 读者打开首页
- **THEN** 两张卡片的背景在浅色下为 #FFFFFF、深色下为 #191A1B，边线为 1px 实线，浅色 #E6E6E6、深色 #23252A，圆角 12px，没有阴影

#### Scenario: 阅读顺序不随版式改变
- **GIVEN** 视口宽 1280px 与 375px
- **WHEN** 按页面结构顺序读首页正文（读屏的顺序），或按 Tab
- **THEN** 依次是一级标题「博客」、搜索框、分类、二级标题「最新文章」与文章项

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
没有已发布文章时，首页 MUST 在列表卡片里显示「还没有文章」。读不到文章数据时，首页 MUST 仍返回 200 并显示标题与分类，在列表卡片里显示「文章暂时读不出来，请稍后重试」与「重试」链接。

#### Scenario: 没有文章
- **GIVEN** 库中只有 1 篇草稿
- **WHEN** 读者打开首页
- **THEN** 列表卡片里显示「还没有文章」，没有文章项与分页链接

#### Scenario: 文章数据读不到
- **GIVEN** 文章接口不可用
- **WHEN** 读者打开首页
- **THEN** 状态码 200，有标题「博客」与全部分类，列表卡片里有提示「文章暂时读不出来，请稍后重试」与指向 / 的「重试」链接

### Requirement: 公开文章列表接口
GET /api/v1/posts MUST 匿名返回 items、page、pageSize、total；items 每项含 slug、title、summary、coverImageUrl、url、publishedAt、updatedAt、readingMinutes、tags、views、likes，按首次发布时间倒序。url 是文章页完整网址；coverImageUrl 见「列表里的小图」，没有时为 null。page 默认 1，page_size 默认 10、最大 50；参数不合法时 MUST 返回 400 的 application/problem+json。每项还给出署名 author（笔名与主页地址；归属账号没有资料或作者资料功能关闭时为 null，退出写作后保留的匿名文章除外（见 author-data））；可用 author=<主页地址> 只列一位作者。

#### Scenario: 取最近三篇
- **GIVEN** 线上配置下有 5 篇已发布文章
- **WHEN** 匿名请求 GET /api/v1/posts?page_size=3
- **THEN** 状态 200，items 为最新 3 篇，page 为 1，pageSize 为 3，total 为 5，各项没有正文
- **AND** 每项 url 为 https://blog.curryxu.com/posts/该项slug/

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

#### Scenario: 标签与数字
- **GIVEN** 两个开关都开着，已发布文章甲标签依次为「软件」「树莓派」、阅读量 1204、46 个赞，已发布文章乙没有标签、没人读过、没人赞过
- **WHEN** 匿名请求列表
- **THEN** 甲的 tags 是 ["软件","树莓派"]、views 是 1204、likes 是 46；乙依次是 []、0、0；响应里没有收藏数，也没有任何账号编号

#### Scenario: 开关关着
- **GIVEN** 阅读量开关关着、点赞收藏开关开着；再反过来
- **WHEN** 匿名请求列表
- **THEN** 前者 views 为 null、likes 是数字；后者相反

#### Scenario: 一次查出
- **GIVEN** 有 10 篇已发布文章，再换成有 50 篇、page_size=50
- **WHEN** 各请求一次列表
- **THEN** 两次发给数据库的语句条数相同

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

### Requirement: 列表每项的内容
首页、标签页、归档页与作者主页的文章列表，每项 MUST 含：指向 /posts/slug/ 的标题链接、只占一行的摘要（放不下时以省略号结尾）、署名、阅读量、点赞数与标签链接（/tags?name=，按作者的顺序，保持原文）。标签靠右，其余靠左，放不下时标签换行。署名按「没有资料的归属」与 author-data 显示。数字的开关关着时 MUST NOT 显示它和图标，MUST NOT 写 0；一项都没有时 MUST NOT 留空行。归档页另写按 Asia/Shanghai 的发布日期。数字 MUST 在初始 HTML 里。

#### Scenario: 都开着
- **GIVEN** 三个开关都开着，文章署名 curry、阅读量 1204、46 个赞、标签「软件」
- **WHEN** 读者打开首页，不执行脚本
- **THEN** 该项有「curry」「1.2k」「46」「软件」；读屏读到「阅读 1,204」「点赞 46」；没有日期和「约 N 分钟读完」

#### Scenario: 都关着
- **GIVEN** 三个开关都关着，文章甲有标签「软件」，文章乙没有标签
- **WHEN** 读者打开首页
- **THEN** 甲的摘要下面只有「软件」；乙的摘要下面什么都没有，不占一行；页面上没有数字 0，也没有眼睛和拇指图标

#### Scenario: 真的是 0
- **GIVEN** 两个数字的开关开着，一篇文章没人读过、没人赞过
- **WHEN** 读者打开首页
- **THEN** 该项显示两个 0

#### Scenario: 大数字的写法
- **WHEN** 阅读量分别是 999、1000、1999、12345、1250000
- **THEN** 依次显示 999、1k、1.9k、12k、1.2m，读屏读到完整数字

#### Scenario: 中文界面
- **GIVEN** 三个开关都开着，一篇文章署名 curry、阅读量 1、1 个赞、标签「软件」
- **WHEN** 在 1280px 宽用中文界面打开首页
- **THEN** 读屏读到「阅读 1」「点赞 1」；「curry」左边与标题左边相差不超过 1px，「软件」的右边与该项文字栏的右边相差不超过 1px

#### Scenario: 英文界面
- **GIVEN** 三个开关都开着，两篇文章都署名 curry、带标签「软件」，一篇阅读量 1、1 个赞，另一篇阅读量 1204、46 个赞
- **WHEN** 用英文界面打开首页
- **THEN** 读屏依次读到「1 view」「1 like」与「1,204 views」「46 likes」；署名与标签仍是原文，列表里除标题、摘要、署名与标签外没有中文

#### Scenario: 手机与无障碍
- **GIVEN** 一篇文章署名是 30 个字的笔名，有 5 个标签，其中一个是 30 个无空格英文字符
- **WHEN** 在 320px 宽、根字号 16px 与 32px、浅色与深色、中文与英文界面打开首页
- **THEN** 没有横向滚动条，标签换行，署名与每个标签的点击范围不小于 44×44 且互不重叠，0 项 serious 或 critical

### Requirement: 列表接口的排序
GET /api/v1/posts MUST 接受可选参数 sort：latest（默认，按首次发布时间）、likes（按点赞数）、views（按阅读量，只列读过至少一次的），都从多到少或从新到旧；数字相同时首次发布晚的在前，再相同按固定次序，翻页 MUST NOT 重复或遗漏。可与 tag、month、language、author 一起用。对应开关关着时 MUST 返回 404，其他取值 MUST 返回 400。响应 MUST 含 sorts，列出此刻可用的取值。

#### Scenario: 三种排序
- **GIVEN** 两个开关开着；甲 12-01 发布、读过 5 次、3 个赞，乙 12-02、9 次、3 个赞，丙 12-03、没人读过、没人赞
- **WHEN** 分别以 latest、likes、views 请求
- **THEN** 依次是丙乙甲、乙甲丙、乙甲；views 的 total 是 2；sorts 都是 ["latest","likes","views"]

#### Scenario: 开关关着
- **GIVEN** 点赞收藏开关关着、阅读量开关开着
- **WHEN** 请求 sort=likes、sort=views 与不带 sort
- **THEN** 依次是 404、200、200，后两个的 sorts 是 ["latest","views"]，不带 sort 时的顺序与现在相同

#### Scenario: 不合法
- **WHEN** 请求 sort=hot、sort= 与 sort 给两次
- **THEN** 都是 400 problem+json

#### Scenario: 下线的文章
- **GIVEN** 读得最多的一篇刚下线，另有草稿
- **WHEN** 再请求 sort=views
- **THEN** 没有它，也没有草稿，后面的依次往前

### Requirement: 最新与最热页签
点赞收藏开关开着时，首页与九个分类页的列表上方 MUST 有名为「排序」的导航，依次有「最新」「最热」两个链接，当前一项标明为当前页；关注开关开着时末尾另有「喜欢」（见 author-follows）。「最热」按点赞数，地址是当前列表加 sort=hot，翻页保留它。开关关着时 MUST NOT 有「最热」，sort=hot MUST 返回 404；只剩「最新」一个时 MUST NOT 有这个导航，列表标题照旧。

#### Scenario: 在分类里看最热
- **GIVEN** 开关开着，「AI」下有 11 篇，各有不同的点赞数
- **WHEN** 读者在 /tags?name=AI 点「最热」，再点「下一页」，再后退两次
- **THEN** 先到 /tags?name=AI&sort=hot，赞最多的在前，「最热」是当前项、左边「AI」仍是当前项；再到 page=2，只有赞最少的一篇；后退后是「最新」

#### Scenario: 没有文章的分类
- **GIVEN** 开关开着，没有已发布文章带「硬件」
- **WHEN** 读者打开 /tags?name=硬件 与 /tags?name=硬件&sort=hot
- **THEN** 都是 200，有「最新」「最热」两个页签，列表卡片里是「还没有文章」

#### Scenario: 关着
- **GIVEN** 开关关着，没有别的页签
- **WHEN** 读者打开 / 与 /?sort=hot
- **THEN** 前者没有页签，有二级标题「最新文章」，不留空位；后者 404

#### Scenario: 每份列表一个地址
- **WHEN** 请求 /?sort=hot、/?sort=hot&page=1、/?sort=hot&page=2、/?sort=latest、/?sort=x
- **THEN** 前三个的 canonical 依次是 https://blog.curryxu.com/?sort=hot、同一地址、https://blog.curryxu.com/?sort=hot&page=2；后两个是 404

#### Scenario: 英文界面与标签标题
- **WHEN** 分别用中文与英文界面打开 /?sort=hot
- **THEN** 前两个页签是「最新」「最热」与「Latest」「Most liked」，标签标题是「最热 · curryxu」与「Most liked · curryxu」

### Requirement: 排行榜
阅读量开关开着时，/ranking MUST 返回 200，版式同首页，二级标题「排行榜」，按阅读量从多到少列出读过至少一次的已发布文章，每页 10 篇；每项有名次、标题链接、署名与阅读量。名次跨页连续，数字相同的也各占一个名次，首次发布晚的在前。开关关着时 MUST 返回 404。

#### Scenario: 名次
- **GIVEN** 有 12 篇读过的文章，第 3、第 4 多的阅读量相同
- **WHEN** 读者打开 /ranking，再点「下一页」
- **THEN** 第 1 页名次 1 到 10，3 是两篇里发布较晚的；第 2 页地址是 /ranking?page=2，名次 11、12；左边「排行榜」是当前项

#### Scenario: 还没人读过
- **GIVEN** 开关刚打开，没有任何阅读量
- **WHEN** 读者打开 /ranking 与 /ranking?page=2
- **THEN** 前者 200，显示「还没有阅读记录」（英文界面「No reads yet」），没有名次；后者 404

#### Scenario: 开关关着
- **GIVEN** 阅读量开关关着
- **WHEN** 读者打开 /ranking
- **THEN** 404，首页没有指向它的链接

#### Scenario: 读取失败
- **GIVEN** 文章接口返回 500
- **WHEN** 读者打开 /ranking
- **THEN** 200，显示「文章暂时读不出来，请稍后重试」与指向当前地址的「重试」，没有 canonical

#### Scenario: 页头、英文与无障碍
- **WHEN** 分别用中文与英文界面、320px 与 1280px、浅色与深色打开 /ranking
- **THEN** 二级标题是「排行榜」或「Most read」，标签标题是「排行榜 · curryxu」或「Most read · curryxu」，英文界面除文章、标签与笔名外没有中文，canonical 是 https://blog.curryxu.com/ranking，没有 noindex，没有横向滚动条，0 项 serious 或 critical

### Requirement: 列表标题与翻页链接的点击范围
视口窄于 1024px 时，首页、分类、标签、归档、作者主页列表里的标题链接，以及翻页的「上一页」「下一页」链接，点击范围 MUST 各不小于 44×44 CSS px，与相邻链接的点击范围、页码文字互不重叠；扩大点击范围 MUST NOT 改变看得见的大小和位置。

#### Scenario: 中文界面的短标题与翻页
- **GIVEN** 中文界面，视口宽 320px 与 390px，五种列表里各有相邻两篇标题为一个汉字与两个字母的文章，另有超过一页的列表停在中间一页
- **WHEN** 读者在各标题链接与翻页链接中心点四周 ±21.5px 处轻触
- **THEN** 都命中该链接
- **AND** 上下两项的标题、标题与同项的署名和标签、两个翻页链接与页码，点击范围两两不重叠
- **AND** 根字号 32px、视口宽 320px 时同样两两不重叠，页面没有横向滚动

#### Scenario: 英文界面的翻页
- **GIVEN** 英文界面，其余同上
- **WHEN** 读者在「Previous」「Next」与各标题链接中心点四周 ±21.5px 处轻触
- **THEN** 都命中该链接
- **AND** 两个翻页链接与页码、各相邻链接的点击范围两两不重叠

#### Scenario: 样子不变
- **GIVEN** 视口宽 320px 与 390px，中文与英文界面
- **WHEN** 读者打开上述列表页
- **THEN** 短标题链接与翻页链接自身盒子的宽度等于其文字宽度与 24px 中的较大者（差不超过 1px），键盘焦点框随该盒子、不随点击范围
- **AND** 短标题链接的左边缘与同项摘要的左边缘对齐（相差不超过 1px）

### Requirement: 列表里的小图
coverImageUrl MUST 是正文里第一张合格图片的小图完整网址，只看最先出现的 5 张，没有时为 null。合格指：以图片形式写在正文里、地址是本站图片地址、图片归属这篇文章的账号、没有删除、没有大到不做小图（见 media「小图地址」）。别的网站的图片、别人的图片、只写在代码块里的地址 MUST NOT 被选用。视口宽 640px 及以上时，列表页有它 MUST 在该项右边显示，位置事先留好；没有时文字占满整行。更窄时 MUST NOT 显示，也 MUST NOT 下载。排行榜不放小图。

#### Scenario: 选第一张合格的
- **GIVEN** 已发布文章的正文依次有：代码块里的本站图片地址、外站图片、已删除的本站图片、没删除的本站图片 A、图片 B
- **WHEN** 匿名请求列表
- **THEN** 该项的 coverImageUrl 是 A 的小图网址，以 https://blog.curryxu.com/media/ 开头

#### Scenario: 没有合格的
- **GIVEN** 甲的已发布文章只有一张外站图片，乙的已发布文章只提到甲的图片地址
- **WHEN** 请求列表并打开首页
- **THEN** 两项的 coverImageUrl 都是 null，文字占满整行，浏览器没有向外站发请求

#### Scenario: 太大的图片换下一张
- **GIVEN** 甲的已发布文章依次有一张 1600×2501 的 WebP 和一张普通图片 A，乙的只有一张同样大的 WebP
- **WHEN** 请求列表
- **THEN** 甲的 coverImageUrl 是 A 的小图网址，乙的是 null

#### Scenario: 没更新的改动
- **GIVEN** 已发布文章的编辑稿里加了一张图，没有点「更新」
- **WHEN** 请求列表
- **THEN** coverImageUrl 不变

#### Scenario: 等待审核的改动里的图
- **GIVEN** 甲（不是站长）的已发布文章没有图，甲提交了一版加了图的改动，站长还没处理
- **WHEN** 匿名请求列表与那张图的小图地址
- **THEN** coverImageUrl 是 null，小图地址返回 404

#### Scenario: 晚到或打不开都不跳
- **GIVEN** 首页有一篇带小图的文章，视口宽分别为 640px 与 1280px
- **WHEN** 拦住小图 3 秒后放行；另一次让它返回 429
- **THEN** 前后各项文字的位置与大小不变；打不开时原处是一块浅底，没有破图标

#### Scenario: 手机上没有小图
- **GIVEN** 首页有一篇带小图的文章，视口 375px
- **WHEN** 读者打开首页并滚到底
- **THEN** 该项文字占满整行，没有留空的框，浏览器没有请求任何 -thumb.jpg

#### Scenario: 读屏与键盘
- **WHEN** 用读屏与 Tab 走过带小图的一项
- **THEN** 读不到图片，焦点不停在图片上

#### Scenario: 中文界面
- **GIVEN** 三个开关都开着，首页有一篇带小图的文章，署名 curry、阅读量 1204、46 个赞、标签「软件」，视口宽 1280px
- **WHEN** 用中文界面打开首页
- **THEN** 小图的右边与该项右边相差不超过 1px，「软件」在小图左边，两者不重叠；读屏读到「阅读 1,204」「点赞 46」，读不到图片；没有横向滚动条

#### Scenario: 英文界面
- **GIVEN** 与「中文界面」相同
- **WHEN** 用英文界面打开首页
- **THEN** 小图的右边与该项右边相差不超过 1px，「软件」在小图左边，两者不重叠；读屏读到「1,204 views」「46 likes」，读不到图片；没有横向滚动条，也没有因小图多出来的中文
