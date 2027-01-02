# Spec Delta

## ADDED Requirements

### Requirement: 文章页标题区
/posts/slug/ MUST 返回 200 并显示唯一的一级标题（文章标题）、署名、发布日期、「约 N 分钟读完」、阅读量（见 post-views）与正文；更新时间的日期晚于发布日期时 MUST 另显示更新日期。日期按 Asia/Shanghai，格式 YYYY-MM-DD。浏览器标题含文章标题。

#### Scenario: 发布后修改过
- **GIVEN** 文章 12-20 发布，12-28 更新
- **WHEN** 读者打开它
- **THEN** 显示「发布 2026-12-20」「更新 2026-12-28」，一级标题只有文章标题

#### Scenario: 当天内没有另一天的更新
- **GIVEN** 文章发布与更新时间在上海时区同一天
- **WHEN** 读者打开它
- **THEN** 只显示发布日期，页面上没有「更新」日期

### Requirement: 文章页版面
视口宽 1024px 及以上，文章页 MUST 左边是互动栏、中间是装着标题区与正文的卡片，互动栏左边缘与页眉站名对齐；更窄时 MUST 没有卡片底，标题与正文左边缘与站名对齐，互动栏在屏幕底部。正文一行 MUST NOT 宽于 42rem，正文的二级标题下 MUST 有一条 1px 分隔线。没有目录也没有作者信息时 MUST NOT 留出空的右栏。带刘海与底部横条的手机上，竖屏和横屏的页眉、正文与互动栏按钮都 MUST NOT 被刘海、圆角或横条挡住；没有这些的设备与其他页面 MUST 与原来一样。

#### Scenario: 宽屏
- **GIVEN** 视口宽分别为 1440、1280 与 1024px，浅色与深色
- **WHEN** 读者打开一篇文章
- **THEN** 互动栏左边缘与站名对齐（相差不超过 1px），卡片底色是 #FFFFFF 或 #191A1B、1px 边线、圆角 12px、没有阴影，一级标题与正文左边缘相同，二级标题下有 1px 边线，没有横向滚动条

#### Scenario: 手机
- **GIVEN** 视口宽 375px 与 320px
- **WHEN** 读者打开一篇文章
- **THEN** 一级标题与正文的左边缘与站名对齐（相差不超过 1px），正文没有背景色与边框，互动栏贴着屏幕底边、左右铺满，底色与卡片相同

#### Scenario: 手机横过来
- **GIVEN** 视口 874×402px，屏幕左右各有 62px、底部有 20px 被刘海、圆角与横条占着，中文与英文界面
- **WHEN** 读者打开一篇文章，按一次 Tab 露出「跳到正文」，再滚到正文末尾
- **THEN** 站名、菜单按钮、「跳到正文」、标题、正文与互动栏的按钮都在左右 62px 以内，按钮底边在底部 20px 以上，互动栏的底色铺满屏幕宽，没有横向滚动条

#### Scenario: 没有刘海的手机与别的页面
- **GIVEN** 屏幕四边都没有被占的地方，视口宽分别为 390 与 874px
- **WHEN** 读者打开文章页、首页与归档页
- **THEN** 页眉站名与内容的左右边距等于页面原来的边距，只有文章页声明内容可以伸到屏幕边缘

### Requirement: 分享文章
文章页的互动栏 MUST 有「分享」，不受任何开关影响，不需要登录。触屏且浏览器支持系统分享时 MUST 打开系统分享；否则 MUST 把文章的规范地址复制到剪贴板并说明结果。MUST NOT 连接任何第三方。

#### Scenario: 电脑上复制
- **GIVEN** 读者从 /posts/hello/?from=x 打开文章
- **WHEN** 点「分享」
- **THEN** 剪贴板是 https://blog.curryxu.com/posts/hello/，显示「链接已复制」（英文界面「Link copied」）并能被读屏读出，页面没有跳动

#### Scenario: 复制不了
- **GIVEN** 浏览器拒绝写剪贴板
- **WHEN** 点「分享」
- **THEN** 显示「复制失败」（英文界面「Copying failed」）与可选中的文章地址

#### Scenario: 手机上取消
- **GIVEN** 触屏，浏览器支持系统分享
- **WHEN** 点「分享」后关掉系统面板
- **THEN** 没有错误提示，也没有复制

## MODIFIED Requirements

### Requirement: 公开文章详情接口
GET /api/v1/posts/slug MUST 匿名返回已发布文章的 slug、title、summary、coverImageUrl、url、publishedAt、updatedAt、readingMinutes、bodyMarkdown、previous、next（含 slug 与 title，或 null）与 tags（线上标签，可为空数组），另含 views 与 likes（对应开关关着时为 null）。历史 slug 返回 301 指向当前 slug 的接口地址；其余返回 404 的 problem+json。200 与 301 带 Cache-Control: no-cache，200 带 ETag 并支持 304。响应还给出署名 author，归属账号没有资料或作者资料功能关闭时为 null；退出写作后保留的匿名文章除外（见 author-data），author 给出「已注销的作者」、空的主页地址与已离开标记。归属站长以外账号（含匿名保留）的文章 MUST 另带 guest 为 true，站长的文章 MUST NOT 有这个字段。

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

#### Scenario: 详情带数字
- **GIVEN** 阅读量开关开着、点赞收藏开关关着，文章读过 1204 次
- **WHEN** 请求详情
- **THEN** views 是 1204，likes 是 null，没有收藏数

## REMOVED Requirements

### Requirement: 文章页内容
**Reason**: 正文改放进卡片，左边多了互动栏；原来「正文没有背景色与边框、与站名对齐」只在手机上成立。
**Migration**: 标题、日期、时长的规定原样移到「文章页标题区」，版面移到「文章页版面」。
