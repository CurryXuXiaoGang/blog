# Spec Delta

## ADDED Requirements

### Requirement: 写作页面的界面语言
/write、/write/edit、/write/images MUST 按公开页面的规则决定界面语言，并遵守本能力关于语言按钮、记录、账号语言与退出登录的全部要求。页眉、页脚、页面内容与标签标题 MUST 是同一种语言。

#### Scenario: 选了英文后进写作页
- **GIVEN** 作者在首页点过「English」
- **WHEN** 打开 /write、/write/edit、/write/images
- **THEN** `html` 的语言是 en，页眉有「中文」按钮，标签标题依次是「Write」「Edit post」「Images」

#### Scenario: 在写作页点按钮记到账号
- **GIVEN** 已登录作者账号语言 zh，停在 /write
- **WHEN** 点「English」，再打开首页
- **THEN** 账号语言是 en，记录是 en.account，首页是英文

#### Scenario: 没点过按浏览器语言
- **GIVEN** 账号没选过语言，没点过按钮，浏览器首选 zh-CN
- **WHEN** 打开 /write
- **THEN** 界面是中文，按钮写「English」，浏览器里没有 `blog_lang`

### Requirement: 写作页面的首屏
写作页面服务器返回的内容 MUST 已经是按记录或浏览器语言决定的语言，MUST NOT 含任何文章或图片内容，MUST NOT 因登录 Cookie 不同而不同。

#### Scenario: 返回的页面已是英文
- **WHEN** 带 `Accept-Language: en-US` 请求 /write，不执行脚本
- **THEN** `html` 的语言是 en，一级标题是「Write」，返回内容里没有「写作」「正在读取」

#### Scenario: 带不带登录 Cookie 一样
- **GIVEN** 服务器上有一篇标题为「示例草稿」的草稿
- **WHEN** 带与不带作者的登录 Cookie 各请求一次 /write
- **THEN** 两次返回的界面文字相同，都不含「示例草稿」

### Requirement: 切换语言不影响稿子
写作页面的语言变化（点按钮、账号答复到达、后退缓存恢复）MUST NOT 重新载入页面或重新读取文章，MUST NOT 改变输入框里的内容、选区与撤销记录，MUST NOT 触发、推迟或取消保存与上传，已打开的确认框与提示 MUST 保持打开。用鼠标或触摸点语言按钮 MUST NOT 让输入框失去焦点。

#### Scenario: 写到一半切换
- **GIVEN** 作者在正文框中间打了字，选中了 3 个字
- **WHEN** 点「English」
- **THEN** 正文与选区不变，焦点仍在正文框，没有页面请求和读取文章的请求
- **AND** 按撤销键，刚打的字被撤销

#### Scenario: 自动保存时机不变
- **GIVEN** 作者刚停止打字 1 秒
- **WHEN** 点语言按钮，不再输入，等 5 秒
- **THEN** 恰好发出一次保存请求，时间在最后一次输入约 3 秒后，内容是输入框里的内容

#### Scenario: 图片上传中切换
- **GIVEN** 三张图片，一张已传好、一张上传中、一张等待上传
- **WHEN** 账号答复使界面由中文换成英文
- **THEN** 三条仍在，状态文字是英文，上传中的继续，每张只有一个上传请求

#### Scenario: 组字中切换
- **GIVEN** 标题框里输入法正在组字
- **WHEN** 点语言按钮，再完成组字
- **THEN** 标题里是组出的文字，没有丢字或重复

#### Scenario: 确认框开着时账号答复到达
- **GIVEN** 中文界面打开了发布确认框，账号语言是 en
- **WHEN** 答复到达
- **THEN** 确认框仍开着，文字换成英文，点「Publish」发布打开时的那份内容

#### Scenario: 冲突与恢复提示
- **GIVEN** 页面上显示着冲突面板或恢复本机内容的提示
- **WHEN** 点语言按钮
- **THEN** 提示换成另一种语言，两份内容与各按钮的作用不变

### Requirement: 写作页面的英文界面
英文界面下写作页面的按钮、标题、状态、提示、确认框、错误原因与只给读屏的名字 MUST 是英文，MUST NOT 出现中文界面文字。日期与时间格式 MUST 与中文界面相同。

#### Scenario: 列表与编辑页
- **GIVEN** 有一篇草稿与一篇带未发布修改的已发布文章
- **WHEN** 英文界面打开 /write，再打开已发布那篇
- **THEN** 列表有「Images」「New post」「Draft」「Published」「Unpublished changes」「Keep writing」「Edit」
- **AND** 编辑页有「Title」「Summary」「Address」「Body (Markdown)」「Add images」「Save changes」「Update」「Discard changes」「Unpublish」

#### Scenario: 发布确认框
- **GIVEN** 英文界面，草稿正文有 1 张没写描述的图片
- **WHEN** 点「Publish」
- **THEN** 标题「Publish this post?」，有「1 image has no description」，按钮「Cancel」与「Publish」

#### Scenario: 图片页
- **WHEN** 英文界面打开有 1 张在用图片的 /write/images 并点「Delete」
- **THEN** 有「Uploaded 日期」「Used in: …」，确认框标题「Delete this image?」，按钮「Cancel」与「Delete image」

#### Scenario: 空状态与读取失败
- **WHEN** 英文界面分别打开没有文章的 /write、没有图片的 /write/images 和读不到列表的 /write
- **THEN** 依次显示「No posts yet」「No images yet」「The post list can’t be loaded」与按钮「Try again」

#### Scenario: 没有权限
- **WHEN** 英文界面下分别以未登录和非作者账号打开 /write
- **THEN** 依次显示「Sign-in required」与「This account can’t write posts」，没有任何文章内容

#### Scenario: 离开未保存的页面
- **GIVEN** 英文界面，编辑页有没保存的内容
- **WHEN** 点页眉「Blog」
- **THEN** 询问的句子是「You have unsaved work. Leave this page?」

### Requirement: 服务器原因用界面语言
写作页面显示服务器给出的原因时 MUST 用当前界面语言，原因里的数字 MUST 保留；已经显示的原因在切换语言后 MUST 一起换。页面不认识的原因 MUST 显示当前语言的通用说明，MUST NOT 显示另一种语言的原文。

#### Scenario: 带数字的原因
- **GIVEN** 英文界面，浏览器首选 zh-CN，图片已用 1.99 GB
- **WHEN** 上传一张放不下的图片
- **THEN** 原因含「1.99 GB」与「2 GB」，没有中文

#### Scenario: 显示后再切换
- **GIVEN** 编辑页显示着「地址：这个地址已被使用」
- **WHEN** 点「English」
- **THEN** 同一处变为「Address: This address is already taken」，没有新请求

#### Scenario: 不认识的原因
- **GIVEN** 英文界面，上传被一个页面不认识的代码拒绝
- **WHEN** 页面显示原因
- **THEN** 显示「Something went wrong on the server」

### Requirement: 作者写的内容不翻译
标题、摘要、正文、地址与图片描述 MUST NOT 翻译；写作页面里显示或编辑它们的元素 MUST 标记为中文（zh-CN）。

#### Scenario: 英文界面编辑中文文章
- **GIVEN** 标题为「示例文章」的文章
- **WHEN** 英文界面打开列表与编辑页
- **THEN** 标题原样显示，各内容输入框与列表标题的语言是 zh-CN，`html` 的语言是 en

#### Scenario: 没有标题
- **GIVEN** 标题为空的草稿
- **WHEN** 英文界面打开 /write
- **THEN** 该行显示「Untitled」，它的语言是 en

### Requirement: 预览用作者的界面语言
编辑页预览里的界面控件与读屏名称 MUST 用作者当前的界面语言，文章内容保持原文。

#### Scenario: 英文预览
- **GIVEN** 英文界面，正文含二级标题与代码块
- **WHEN** 点「Preview」
- **THEN** 有「Contents」「Copy」，说明文字是英文，正文是原文

#### Scenario: 预览中切换
- **GIVEN** 预览开着
- **WHEN** 点「中文」
- **THEN** 控件换成「目录」「复制」，仍在预览，正文不变

### Requirement: 写作页面英文界面的窄屏
320px 宽、根字号 16px 与 32px 时，英文写作页面 MUST NOT 出现横向滚动条，按钮文字 MUST 完整可见，底部固定栏 MUST NOT 盖住滚到底的页面末尾内容。浅色与深色下自动化无障碍检查 MUST 没有 serious 或 critical 问题。

#### Scenario: 320px 各页面
- **WHEN** 英文界面打开列表、编辑页（含一张失败图片）、发布确认框、图片页
- **THEN** 都没有横向滚动条，同一组的按钮互不重叠

#### Scenario: 放大字号
- **GIVEN** 根字号 32px
- **WHEN** 打开编辑页并滚到底
- **THEN** 按钮文字可换行且完整，页脚链接在固定栏上方可点

## MODIFIED Requirements

### Requirement: 其他规格的中文文字
其他规格里写明的界面文字与「中文说明页」MUST 理解为中文界面下的要求；英文界面下同一位置 MUST 用本能力规定的英文（写作页面用与中文一一对应的英文），其余行为不变。

#### Scenario: 中文界面不变
- **GIVEN** 首选语言为 zh-CN，读者没登录
- **WHEN** 打开首页、文章页与 /no-such-page
- **THEN** 页眉有「English」按钮与账号入口「登录」，其余界面文字与只有中文界面时相同

#### Scenario: 英文界面的状态码不变
- **GIVEN** 英文界面
- **WHEN** 打开 /no-such-page 与 /?page=abc
- **THEN** 两个响应状态都是 404

#### Scenario: 中文写作页面文字不变
- **GIVEN** 中文界面的作者
- **WHEN** 走一遍新建、保存、发布、下线和删除图片
- **THEN** 页面文字与只有中文时相同

## REMOVED Requirements

### Requirement: 写作页面固定中文
**Reason**: 整个系统支持中英文切换（owner 2026-12-29）。
**Migration**: 写作页面改按「写作页面的界面语言」；已记录的语言直接生效，无需迁移数据。
