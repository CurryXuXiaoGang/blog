# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
