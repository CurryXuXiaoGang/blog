# post-reading Specification

## Purpose

让读者用固定地址阅读一篇已发布的文章：正文按 Markdown 安全地呈现，代码易读可复制，有目录与上下篇导航，手机上也能完整阅读；旧地址能找到新地址。

## Requirements

### Requirement: 阅读时长
阅读时长 MUST 由正文计算：汉字数除以 400，加上英文单词与数字串数除以 200，向上取整，最少 1 分钟；链接与图片地址、HTML 标签不计。页面与接口给出同一个值。

#### Scenario: 中英混合
- **GIVEN** 正文含 600 个汉字与 200 个英文单词
- **WHEN** 读者打开文章页并请求详情接口
- **THEN** 页面显示「约 3 分钟读完」，readingMinutes 为 3

#### Scenario: 极短与空正文
- **GIVEN** 两篇文章，正文分别为 10 个汉字与空
- **WHEN** 读者打开它们
- **THEN** 都显示「约 1 分钟读完」

### Requirement: Markdown 呈现
正文 MUST 按 CommonMark 与 GFM 呈现，含表格、任务列表、删除线与带语言标注的代码块。正文中的标题级别 MUST 低于页面一级标题。宽表格在自身容器内横向滚动。

#### Scenario: GFM 元素
- **GIVEN** 正文含表格、已勾与未勾的任务项、删除线
- **WHEN** 读者打开文章页
- **THEN** 分别呈现为表格、两个不可操作且读屏可辨「已完成」「未完成」的复选框、带删除线的文字

#### Scenario: 正文里写了一级标题
- **GIVEN** 正文含「# 甲」与「## 乙」
- **WHEN** 读者打开文章页
- **THEN** 页面只有 1 个一级标题，甲为二级，乙为三级

### Requirement: 展示前消毒
正文中的原始 HTML MUST 经白名单过滤后才呈现：脚本、事件属性、样式、内嵌框架、表单与 javascript: 链接 MUST NOT 出现在页面中；白名单内的元素照常呈现。

#### Scenario: 危险内容被去掉
- **GIVEN** 正文含 script 标签、带 onerror 的图片、iframe、href 为 javascript: 的链接
- **WHEN** 读者打开文章页
- **THEN** 页面里没有这些脚本、事件属性、框架与 javascript: 地址，也没有脚本被执行

#### Scenario: 安全的 HTML 保留
- **GIVEN** 正文含 details 与 summary 标签
- **WHEN** 读者打开文章页
- **THEN** 呈现为可展开的区块

### Requirement: 代码高亮与复制
每个代码块 MUST 显示语言名（未标注时不显示）与「复制」按钮，按语言着色，长行在块内横向滚动；语言标注为 text 的代码块除外，它 MUST 自动换行显示。点击后把代码原文写入剪贴板并显示「已复制」；失败时显示「复制失败」。页面上由换行元素分开的行，复制结果中 MUST 同样换行。

#### Scenario: 复制代码
- **GIVEN** 文章含一个标注为 bash 的两行代码块
- **WHEN** 读者点击「复制」
- **THEN** 剪贴板内容与两行原文一致，按钮旁显示「已复制」且能被读屏读出

#### Scenario: 剪贴板不可用
- **GIVEN** 浏览器拒绝写剪贴板
- **WHEN** 读者点击「复制」
- **THEN** 显示「复制失败」，代码仍可手动选中

#### Scenario: 手写换行的代码块
- **GIVEN** 正文里手写的 pre 代码块内容是「甲」、br 标签、「乙」
- **WHEN** 读者点击「复制」
- **THEN** 剪贴板内容是两行「甲」与「乙」

#### Scenario: text 代码块换行
- **GIVEN** 文章含一个标注为 text 的代码块（中文长句、英文长句、很长的网址、行首空格、连续空行），以及未标语言、bash、js 的长行代码块各一个
- **WHEN** 读者在 390px 与 320px 宽打开文章页或预览页
- **THEN** text 块不用左右滚动就显示全部内容，作者的换行与空格保留，页面没有横向滚动条，键盘 Tab 不停在这一块上
- **AND** 点「复制」或选中后用键盘复制，剪贴板里的文字与原文相同，没有多出换行（末尾换行除外）
- **AND** 另外三个代码块仍在块内横向滚动

### Requirement: 文章目录
正文的二级与三级标题合计不少于 3 个时 MUST 显示目录，各项链接到对应标题。视口宽 1024px 及以上在正文右侧；更窄时位于正文开头且默认收起。

#### Scenario: 宽屏与手机
- **GIVEN** 正文有 3 个二级标题
- **WHEN** 分别在 1280px 与 375px 宽打开
- **THEN** 1280px 时目录在正文右侧；375px 时正文前有收起的「目录」，展开后点第 2 项跳到第 2 个标题

#### Scenario: 标题不足
- **GIVEN** 正文只有 2 个二级标题
- **WHEN** 读者打开文章页
- **THEN** 页面上没有目录

### Requirement: 上一篇与下一篇
文章页末尾 MUST 按首次发布时间给出上一篇（更早）与下一篇（更新）的已发布文章链接；没有时显示「没有更早的文章了」或「没有更新的文章了」。

#### Scenario: 中间一篇
- **GIVEN** 三篇已发布文章甲、乙、丙按时间先后
- **WHEN** 读者打开乙
- **THEN** 上一篇链接到甲，下一篇链接到丙

#### Scenario: 最新一篇
- **GIVEN** 同上
- **WHEN** 读者打开丙
- **THEN** 下一篇位置显示「没有更新的文章了」，没有链接

### Requirement: 文章地址与旧地址跳转
已发布文章的地址 MUST 为 /posts/slug/。访问它的历史地址 MUST 以状态码 301 跳到当前地址（一次到达）；缺少结尾斜杠 MUST 以 301 跳到带斜杠的地址；查询参数保留。其他页面与健康检查地址的行为不变。

#### Scenario: 旧地址 301
- **GIVEN** 已发布文章的 slug 由 a 改为 b，又改为 c
- **WHEN** 不跟随跳转地请求 /posts/a/?from=x 与 /posts/b
- **THEN** 两个响应状态都是 301，Location 指向本站的 /posts/c/（前者带 from=x）

#### Scenario: 健康检查与其他地址不受影响
- **GIVEN** 站点在运行
- **WHEN** 请求 /healthz，以及不跟随跳转地请求 /login/
- **THEN** /healthz 直接返回 200；/login/ 仍以 308 跳到 /login

### Requirement: 不存在与未公开的文章返回 404
不存在、草稿或下线的文章地址，响应状态码 MUST 是 404（不是 200 的说明页），显示站点的「页面不存在」页。

#### Scenario: 不存在的地址
- **GIVEN** 没有 slug 为 nope 的文章
- **WHEN** 分别以浏览器与爬虫的 User-Agent 请求 /posts/nope/
- **THEN** 状态码都是 404，一级标题是「页面不存在」

#### Scenario: 不合法的 slug
- **GIVEN** 站点在运行
- **WHEN** 请求 /posts/A_B/
- **THEN** 状态码 404

### Requirement: 文章读取失败
读不到文章数据时，文章页 MUST 返回状态码 503，显示「文章暂时读不出来，请稍后重试」与「重试」链接，MUST NOT 显示「页面不存在」。地址检查已经通过、页面随后再次读取才失败时，MAY 返回状态码 200，但 MUST 显示同样的提示与「重试」链接，并声明不被收录（协调者决定，owner 2026-12-28 批准）。

#### Scenario: 接口不可用
- **GIVEN** 文章接口不可用
- **WHEN** 读者访问 /posts/a/
- **THEN** 状态码 503，显示上述提示与指向当前地址的「重试」链接

#### Scenario: 恢复后重试
- **GIVEN** 读者停在上述页面，接口已恢复
- **WHEN** 点击「重试」
- **THEN** 状态码 200，显示文章

#### Scenario: 地址检查通过后读取失败
- **GIVEN** 地址检查读到了文章，页面随后的读取失败
- **WHEN** 读者访问 /posts/a/
- **THEN** 页面显示上述提示与「重试」链接，并声明不被收录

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

### Requirement: 文章页手机宽度、可访问性与脚本体积
文章页在 320px 宽时 MUST NOT 出现页面级横向滚动条；浅色与深色下自动化无障碍检查 MUST 没有 serious 或 critical 问题；首屏脚本（含框架，gzip 合计）MUST ≤ 150 KB。测量数据：含长代码行、宽表格、长链接、3 个代码块的示例文章，生产构建。

#### Scenario: 320px 与无障碍
- **GIVEN** 上述示例文章，视口宽 320px
- **WHEN** 读者打开它并在浅色与深色下运行无障碍检查
- **THEN** 页面没有横向滚动条，0 项 serious 或 critical

#### Scenario: 脚本体积
- **GIVEN** 上述示例文章的生产构建
- **WHEN** 对页面引用的全部脚本（不含仅旧浏览器加载的）逐个 gzip 后求和
- **THEN** 合计不超过 153600 字节

### Requirement: 正文图片不让页面跳动
正文里本站图片 MUST 按地址中的宽高预留位置，宽度不超过正文栏，保持比例；加载前后图片下方内容的位置 MUST NOT 改变。作者只写了 `width` 或只写了 `height`（像素数）的本站图片，另一边 MUST 按地址中的比例补上；两个都写了的 MUST 照写的尺寸。打不开时 MUST 在原位置显示描述文字。

#### Scenario: 图片晚到
- **GIVEN** 文章含一张 1600×1200 的本站图片，下面还有一段文字，视口宽 375px
- **WHEN** 拦住图片请求 3 秒后放行
- **THEN** 放行前后那段文字的纵坐标相差 0，页面没有横向滚动条

#### Scenario: 作者只写了一边
- **GIVEN** 正文里 1600×1200 的本站图片用 `img` 标签写了 `width="200"`，没写 `height`
- **WHEN** 读者打开文章页
- **THEN** 图片带 `width="200"` 和 `height="150"`

#### Scenario: 图片打不开
- **GIVEN** 图片请求返回 404，描述是「示例树林」
- **WHEN** 读者打开文章页
- **THEN** 图片位置显示「示例树林」，其余内容照常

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

### Requirement: 文章页的标签
文章页 MUST 在标题区日期下方按作者的顺序显示线上标签，每个链接到 /tags?name=该标签；没有标签时不显示这一行。预览 MUST 显示编辑中的标签，但不做成链接。

#### Scenario: 点标签
- **GIVEN** 已发布文章带「示例」「机器学习」
- **WHEN** 读者点「机器学习」
- **THEN** 打开该标签的文章列表

#### Scenario: 没有标签
- **GIVEN** 文章没有标签
- **WHEN** 读者打开它
- **THEN** 标题区与改动前一样

### Requirement: 文章页署名
作者资料功能开启时，文章页标题下 MUST 显示笔名链接（指向作者主页），与发布日期、阅读时长同在一处；正文之后 MUST 有「关于作者」块，含笔名链接与简介。预览 MUST NOT 显示可点的作者链接。退出写作后保留的匿名文章例外（见 author-data）：标题下 MUST 写「已注销的作者」（英文界面 Former author）且不带链接，「关于作者」块只写这个名字、不带链接与简介，开关关闭时也一样。

#### Scenario: 署名与关于作者
- **GIVEN** 甲（林一，简介「写一点方法和工具」）有一篇已发布文章
- **WHEN** 读者打开该文
- **THEN** 标题下有链到 /authors/linyi/ 的「林一」，正文后「关于作者」含同一链接与简介

#### Scenario: 简介为空或没有资料
- **GIVEN** 一篇归属站长（简介为空）的文章和一篇归属账号没有资料的文章
- **WHEN** 分别打开
- **THEN** 前者「关于作者」只有笔名；后者没有署名也没有「关于作者」

#### Scenario: 匿名文章
- **GIVEN** 一篇保留匿名的已发布文章
- **WHEN** 读者打开该文
- **THEN** 标题下是不带链接的「已注销的作者」，「关于作者」只有这个名字，没有链接与简介

### Requirement: 别人文章里的外部图片显示成链接
归属站长以外账号（含已匿名保留）的文章，打开时 MUST NOT 让读者的浏览器向本站以外的地址要任何内容。正文里只有上传到本站的图片显示为图片；指向 http 或 https 地址的其他图片 MUST 显示为链接，链接的文字以「图片：」开头（英文文章是 “Image: ”），后面是图片描述；描述里没有看得见的字时（只有空白、零宽空格、零宽连接符、方向标记这类）用网址。两张图紧挨着写时，两个链接之间 MUST 看得出分开。其余地址 MUST 只显示描述文字。例外：协议写成大写（含大小写混合），写明协议的地址前有空格、制表符、换行或其他控制字符，或协议中间夹着制表符或换行时，只显示描述文字，浏览器同样不发请求。

#### Scenario: 外部图片
- **GIVEN** 甲的已发布文章含一张 https://example.com/a.png（描述「示例」）和一张上传到本站的图片
- **WHEN** 读者打开它并滚动到底
- **THEN** 「图片：示例」是指向该网址的链接，浏览器没有向 example.com 发请求；本站图片照常显示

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

#### Scenario: 有描述
- **GIVEN** 甲的中文文章含一张描述为「示例」的外部图片
- **WHEN** 读者打开它
- **THEN** 链接的文字是「图片：示例」

#### Scenario: 描述只有零宽空格
- **GIVEN** 甲的文章含一张描述只有零宽空格的外部图片
- **WHEN** 读者打开它
- **THEN** 链接的文字是「图片：」加该图片的网址

#### Scenario: 没有描述
- **GIVEN** 甲的文章含一张没有描述的外部图片
- **WHEN** 读者打开它
- **THEN** 链接的文字是「图片：」加该图片的网址

#### Scenario: 两张连着
- **GIVEN** 甲的文章把两张外部图片紧挨着写，中间没有空格
- **WHEN** 读者打开它
- **THEN** 看得出是两个分开的链接

#### Scenario: 英文文章
- **GIVEN** 甲的英文文章含一张描述为 “diagram” 的外部图片
- **WHEN** 读者以中文界面打开它
- **THEN** 链接的文字是 “Image: diagram”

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
