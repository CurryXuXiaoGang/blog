# Design

## Context

- 语言由 `LanguageProvider` 决定；写作路径靠代理请求头 `x-ui-fixed` 和路径判断强制中文。
- 写作页文字散在 `features/post-authoring` 约 15 个文件里，有一部分存在状态里：上传项的失败原因、确认框内容。
- 作者看得到的后端中文只有两类：字段错误（`errors[].code` 齐全）与上传、恢复图片的拒绝原因（`detail`，其中 413 和「今天已传满」没有 `code`）。其余失败页面本来就用自己的话。
- 写作页没有原生表单校验和日期控件；选图用隐藏的文件框加自己的按钮。

## Goals / Non-Goals

**Goals:** 三个写作页面中英两套；切换不碰稿子；以后漏翻在 `make check` 里失败。

**Non-Goals:** 文章语言属性；翻译内容；标签、归档、搜索；API 按语言返回。

## Decisions

**D1 一个 change** —— 备选：文字与切换分两个 change —— 只改一个能力，任务与 plan Task 都在上限内；一次合并，不会有半中半英的页面上线 —— Agent 自定 —— sdd-standard §2。

**D2 写作页文字单独成表**：`features/post-authoring/messages.ts`（`zh` 与 `en: Record<Key, string>`），组件用 `useWriteText()` —— 备选：并进 `lib/i18n/messages.ts` —— 那张表会进公开页面的脚本包。只有三个标签标题放公开表（`writeTitle`、`editTitle`、`imagesTitle`），沿用 `generateMetadata` + `DocumentTitle` —— Agent 自定 —— arch §3、§6。

**D3 状态里只存代号，渲染时才翻** —— 备选：切换时重新生成字符串 —— 上传项存 `{key, values}` 或失败对象；确认框存 `{kind, seen}`，每次渲染现拼；图片处理返回 key。账号答复晚到时，开着的框和已显示的原因跟着换 —— Agent 自定。

**D4 语言不进任何有副作用的依赖** —— 建保存控制器、上传队列、备份、离开拦截的 effect MUST NOT 依赖 `t` 或 `lang`：一重建就丢稿、丢上传。离开提醒经 ref 在点击时取句子。元素的 `key` 与 `id` 不用译文（冲突面板现在用中文当 `key`，要改）。切换因此只是一次重渲染：输入框是同一个节点，光标、撤销记录、定时器都不动 —— Agent 自定。

**D5 语言按钮在 `mousedown` 上 `preventDefault`**（全站同一个按钮） —— 备选：点完把焦点放回去（手机键盘会收起再弹，组字会断） —— 焦点留在输入框；键盘 Tab 过去按回车照常，焦点在按钮上 —— Agent 自定 —— design 基线（可访问性）。已在待办 125 告诉 owner。

**D6 删掉固定中文机制**：`x-ui-fixed`、`isWritePath`、`fixed` 一并删除，外部带这个请求头从此无效 —— Agent 自定。

**D7 前端按代码翻后端原因**

| 方案 | 改动 | 切换后已显示的原因 | 漏翻 |
|---|---|---|---|
| 前端按代码翻（选） | 前端一张对照；后端给数字加一个字段 | 立即跟着换 | 由 D9 的检查挡住 |
| 后端按 `Accept-Language` | 每处原因两套；每个请求要显式带界面语言（浏览器默认值是浏览器语言） | 停在旧语言，除非重发请求 | 后端另做检查 |
| 后端两种都返回 | 每处原因两套；契约和客户端都改 | 能换 | 后端另做检查 |

来源：Agent 自定 —— arch §3（problem+json）。

**D8 没有代码和带数字的原因**
- 「今天已传满」加 `code: daily_limit`；413 按状态码认，不改后端。
- `ProblemDetails` 加可选 `params: dict[str, int]`：`storage_full` 给 `usedBytes`，`daily_limit` 给 `limit`。`detail` 原样保留。
- 字段错误按 `(field, code)` 翻；长度上限按字段取（标题 120、摘要 300、地址 200、正文 100000）；`slug` 的 `invalid_format` 用地址规则那句。
- `slug` 的 `invalid_format` 有一处例外：服务器原句正好是「含有不允许的字符」时显示这句，否则用地址规则那句。原因：两种拒绝同一个代码，而中文界面要与现在逐字相同 —— 协调者确认，2026-12-30。
- 认不出的代码显示「服务器出了问题 / Something went wrong on the server」。
- 中文界面也走前端对照，中文与后端现在的句子逐字相同。

来源：Agent 自定。

**D9 三道漏翻检查**
1. 类型：`en: Record<Key, string>`，少一条 `tsc` 失败。
2. lint：`apps/web/src` 的非测试代码里，字符串、模板、JSX 文字出现中文或全角标点即报错；两张文字表除外；渲染器里两处运行时会被替换的占位词逐行豁免。
3. 后端：`features/post-authoring/serverReasons.json` 列出 `apps/api/app` 里每一句中文（不含文档串），值是文字表的 key，作者看不到的值为 `null`。pytest 用 `ast` 找出未登记的句子；Vitest 核对每个 key 存在且中文逐字相同。

查不出的：新写的纯英文硬编码（中文界面露英文），靠评审。来源：Agent 自定。

**D10 浏览器自带的话**

| 项 | 能否跟界面语言 | 处理 |
|---|---|---|
| 关标签页、刷新的离开提醒 | 不能，浏览器用自己的话（[MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event)） | 照旧 |
| 站内链接的 `confirm` | 句子能翻；「确定 / 取消」跟浏览器（[MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/confirm)） | 句子翻译，保留 `confirm` |
| 必填提示 | 页面没有用原生校验 | 无 |
| 选文件按钮 | 原生按钮已隐藏，用自己的按钮 | 已能翻 |
| iOS 的照片选择面板 | 不能；按系统语言（一手资料未查到明文） | 照旧，真机确认 |

保留 `confirm`：换成自制对话框要改拦截时序 —— owner 2026-12-30 确认。

**D11 预览按作者现在的界面语言** —— 备选：固定中文；另加一个预览语言开关 —— 发布后控件本来就按各读者的语言显示，没有唯一的「发布后的样子」；正文、目录项、阅读时长逐字一致，作者用语言按钮就能看另一种。说明句写明这一点 —— owner 2026-12-30 确认。

**D12 内容语言一个常量**：写作页显示或编辑内容的元素用 `lib/i18n/lang.ts` 的 `CONTENT_LANG`（不从渲染器引，免得列表页带上它）。待办 126 做时换成文章字段即可 —— Agent 自定。

**D13 写法**：日期 `YYYY-MM-DD`、时间 `HH:mm`（北京时间），与公开页面一致；单复数用两个 key（`_one`、`_other`）；英文字数上限写 `100,000`，其他数字不加分隔；大小写作 `850 KB`、`12 MB`、`1.99 GB`、`under 1 MB`；尺寸 `1600×1200`；英文引号用弯引号；英文原因句尾不加句号 —— Agent 自定。

**D14 按钮允许换行**：`.button`、`.primary` 去掉 `white-space: nowrap`，文字居中。中文只在放不下时换行 —— Agent 自定 —— design 基线（320px、44×44）。已在待办 125 告诉 owner。实机构建量过（同一页面套回旧样式作“改前”，中英文，宽 320 与 390）：根字号 16px 时单行按钮 48→48px、编辑页固定栏 89→89px；32px 时单行按钮 48→63px（换行的 108px），固定栏在 390 宽下 108→123px、320 宽下 108→168px，页脚链接在固定栏上方始终点得到；因此放大字号时中文按钮不换行也会变高，`padding-block` 保留 —— 协调者确认，2026-12-30。

**D15 能力地图**：`prod.md` §3 `site-language` 一行「公开页面」改为「公开页面与写作页面」 —— 偏离：无；改基线随本 PR 由维护人评审 —— Agent 自定。

**D16 实施中补定的细节**

- 上传收到的 413 一律显示“提交的内容过大”，包括代理返回的非 problem+json 413（原来显示“服务器出了问题”），依 D8 按状态码认 —— Agent 自定。
- 上传因通用请求校验收到 400 时显示通用说明（原来是“格式不正确 / 此项必填 / 内容过长”）；页面正常操作触发不到 —— Agent 自定。
- 正文上限的两句单独用 `maxBodyChars`、`overBodyLimit`：英文写 `100,000`，中文不变 —— Agent 自定。
- 429 响应里 `retryAfterSeconds` 与 `extra` 的同名键冲突时，以前者为准 —— Agent 自定。
- 上传收到有 `detail`、没有 `code` 的 429（旧 api）仍算拒绝：停下队列，显示通用说明 —— Agent 自定。
- 删除草稿、丢弃内容确认框里引用的标题，只在框开着时标 `zh-CN`（关着的框里的副本不能冒充页面上那个）；图片删除框要列出多篇标题，`ConfirmDialog` 的 `lines` 放宽为 `ReactNode[]` —— Agent 自定。
- 界面句子里的地址不标 `zh-CN`：地址是拉丁字母，标了读屏会用中文语音念句子的这一段 —— Agent 自定。
- 图片描述框标 `zh-CN`（依 D12），框里的英文占位提示也随之带上这个标记 —— Agent 自定。
- 引号、分隔符等拼句用的部分在文字表里单独成 key；`usageTotalUnder` 单列，保住中文“已用不到 1 MB”中间不加空格 —— Agent 自定。
- `reasons.ts` 里 `storage_full` 的大小用不分语言的写法（状态里不存译好的字）；不到 1 MB 时会写成“0 MB”，容量已满时不会出现 —— Agent 自定。
- 底部固定栏窄到不足 9.75rem（如 320px 宽、根字号 32px）时，英文界面两个按钮的左右内边距由 16px 改 8px，“changes” 不再从中间断开；用容器查询，按读者的字号算 —— 协调者确认，2026-12-30。只对英文生效、阈值取 9.75rem —— Agent 自定。
- 宽度不足 640px 时，英文界面图片描述框的占位提示用 13px、框的右内边距 4px，根字号 16px 时在 375px 与 390px 宽完整；输入的字仍为 17px —— 协调者确认，2026-12-30。已知限制：根字号 16px 时 320px 宽提示末尾仍被截掉；根字号 32px 时 320px 与 390px 宽都会截掉。
- 已知限制：320px 宽、根字号 32px 时，地址提示里的网址从中间换行。

**D17 补 site-shell 的增量**：verify 发现主规格 site-shell「手机页眉的菜单」还写着语言按钮「写作页面没有」，与本 change 矛盾。补一条 MODIFIED，只删这个括号 —— 协调者确认，2026-12-30（不是 owner 批准）。写作页有语言按钮本身是 owner 批准过的：待办 125 的 e2941 回答 e2931，e2931 写明「文章列表、编辑页、图片页的页眉多一个「English / 中文」按钮。规则和看文章的页面一样：登录了以账号为准，在这里点了也存进账号。」`docs/sdd/workflow.md` 要求已提交的规划改完重新过 G1，没写由谁过；这次由协调者决定通过。

人确认（owner 2026-12-29 原话）：「写作页先不放「English」，一直用中文。那里约有 120 处文字，图片上传还在改，现在翻会翻两遍。 写作业可以不放，但是整个系统是支持中英文切换的。」「英语也要做的」。

人确认（owner 2026-12-30，待办 125，回答两个问题）：

- 「英文措辞和上面三处，都照这样做吗？」→「可以，都照这样做」
- 「做好并通过测试和独立复查后，由我推送、开 PR 并合并上线，可以吗？」→「可以，由你推送并合并上线」（指由协调者推送和合并，不是对代码的认可）

owner 看到的是样图、160 句对照、三处决定（措辞；预览按作者当时的语言显示，说明句的中文一并改；离开提醒沿用浏览器的框）和两个小变化（点语言按钮光标不动，全站一样；英文按钮太长时换行），以及标签页标题跟着变。因此 D10、D11 与下面的中英对照表为 owner 2026-12-30 确认；其余决定仍是 Agent 或协调者定的。

## 隐私政策

逐句核对了线上 V3.4 中英两版：第一条第（二）项写的是「您在博客点选的语言」，第（十一）项写「您登录后在博客切换语言，会保存到您的账号」「打开博客的页面时」问登录接口，都没有限定公开页面；第（十一）项「打开写作后台……读取 cx_access」不变（服务器画页面仍不读）。不用改。

## 中英对照表

owner 2026-12-30 确认。`{…}` 是数字或作者的内容。左列是现在页面上的字（预览说明除外）。

**页面与导航**

| 中文 | English |
|---|---|
| 写作 | Write |
| 编辑文章（标题与标签标题） | Edit post |
| 修改已发布的文章 | Edit published post |
| 图片 | Images |
| 写新文章 | New post |
| 回到文章列表 | Back to posts |
| 回到博客首页 | Back to the blog home |
| 编辑 | Edit |
| 预览 | Preview |
| 返回编辑 | Back to editing |

**列表**

| 中文 | English |
|---|---|
| 无标题 | Untitled |
| 草稿 / 已发布 / 已下线 | Draft / Published / Unpublished |
| 有未发布的修改 | Unpublished changes |
| 上次保存 {时间} | Last saved {time} |
| 读者看不到 | Hidden from readers |
| 发布于 {日期} | Published {date} |
| 继续写 | Keep writing |
| 编辑 | Edit |
| 这台设备上没保存的内容 | Unsaved work on this device |
| 最后改动 {时间} | Last changed {time} |
| 丢弃 | Discard |
| 正在读取 | Loading… |
| 文章列表读不出来 | The post list can’t be loaded |
| 还没有文章 | No posts yet |
| 重试 | Try again |

**编辑页**

| 中文 | English |
|---|---|
| 标题 / 摘要 / 地址 / 正文 | Title / Summary / Address / Body |
| 正文（Markdown） | Body (Markdown) |
| 现在的地址是 /posts/{旧}/。点“更新”后换成新地址，旧地址自动跳过来。 | The current address is /posts/{slug}/. “Update” switches to the new one, and the old one redirects to it. |
| blog.curryxu.com/posts/{地址}/ · 只用小写字母、数字和连字符 | blog.curryxu.com/posts/{slug}/ · lowercase letters, numbers and hyphens only |
| 你填的地址 | your-address |
| 现在有 {n} 个字符，最多 {m} 个 | {n} characters; the limit is {m} |
| 读者现在看到的还是旧内容。点“更新”后才会换成这里的内容。 | Readers still see the old version. Select “Update” to replace it with what’s here. |
| 文章不存在 / 文章读不出来 | Post not found / This post can’t be loaded |
| 这台设备上有没保存的内容，最后改动于 {时间}。恢复后可以接着写，丢弃后找不回来。 | There’s unsaved work on this device, last changed {time}. Restore it to keep writing. If you discard it, it can’t be recovered. |
| 恢复 | Restore |
| 这篇草稿已经删除。 | This draft has been deleted. |
| 另存为新草稿 | Save as a new draft |
| 丢弃本机内容 | Discard my copy |

**按钮与状态**

| 中文 | English |
|---|---|
| 保存草稿 / 保存修改 | Save draft / Save changes |
| 发布 / 更新 / 下线 | Publish / Update / Unpublish |
| 放弃修改 / 删除草稿 | Discard changes / Delete draft |
| 尚未保存 / 保存中 / 保存失败 | Not saved yet / Saving… / Couldn’t save |
| 已保存 {时间} / 修改已保存 {时间} | Saved {time} / Changes saved {time} |
| 停止打字几秒后会自动保存 | Saves automatically a few seconds after you stop typing |
| 自动保存和“保存修改”都不会让读者看到 | Autosave and “Save changes” don’t change what readers see |
| 没有未更新的修改 | No changes to update |
| 本机备份不可用 | Can’t back up on this device |
| 已发布，读者现在能看到。 | Published. Readers can see it now. |
| 已更新，读者现在看到的是新内容。 | Updated. Readers now see the new version. |
| 查看文章 | View post |
| 内容已在别处改过，请确认后再操作。 | This post was changed elsewhere. Check it, then try again. |
| 先写点内容再保存 / 先写点内容再发布 | Write something before saving / Write something before publishing |
| 没确认删掉，请重试。 | Couldn’t confirm it was deleted. Please try again. |
| 没确认成功，请重试。 | Couldn’t confirm it worked. Please try again. |

**保存与操作失败**

| 中文 | English |
|---|---|
| 保存失败：{原因} | Couldn’t save: {reason} |
| 发布失败：{原因} | Couldn’t publish: {reason} |
| 更新失败：{原因} | Couldn’t update: {reason} |
| 下线失败：{原因} | Couldn’t unpublish: {reason} |
| 放弃修改失败：{原因} | Couldn’t discard the changes: {reason} |
| 删除草稿失败：{原因} | Couldn’t delete the draft: {reason} |
| 网络断开了。内容还在，联网后点“{按钮}”。 | You’re offline. Your text is still here; select “{button}” once you’re back online. |
| 有内容不符合要求，改好后会再次保存。 | Some fields need fixing. It will save again once you fix them. |
| 有内容不符合要求，改好后再点“{按钮}”。 | Some fields need fixing. Fix them, then select “{button}” again. |
| 内容太多，存不下。删掉一些后点“{按钮}”。 | This is too long to save. Shorten it, then select “{button}”. |
| 内容已在别处改过。请选“用本机内容覆盖”或“改用别处的版本”。 | It was changed elsewhere. Choose “Overwrite with mine” or “Use the other version”. |
| 已经发布过，不能删除，只能下线。 | It has been published, so it can’t be deleted, only unpublished. |
| 这篇文章的编号已被占用。内容还在，请再点一次“{按钮}”。 | This post’s ID is already taken. Your text is still here; select “{button}” again. |
| 服务器出了问题。内容还在，请稍后点“{按钮}”。 | Something went wrong on the server. Your text is still here; select “{button}” later. |
| {字段}：{原因} | {field}: {reason} |

**冲突**

| 中文 | English |
|---|---|
| 内容已在别处改过。别处版本上次保存 {时间}。 | This post was changed elsewhere. The other version was last saved {time}. |
| 用本机内容覆盖 / 改用别处的版本 | Overwrite with mine / Use the other version |
| 别处版本 / 本机内容 | Other version / Mine |
| （空） | (empty) |

**确认框**（两个按钮；取消一侧英文一律 Cancel）

| 中文 | English |
|---|---|
| 发布这篇文章？ | Publish this post? |
| 发布后立即生效： | As soon as you publish: |
| 任何人都能在博客首页和 /posts/{地址}/ 看到它 | Anyone can see it on the blog home and at /posts/{slug}/ |
| curryxu.com 首页的最近文章里也会出现 | It also appears under recent posts on the curryxu.com home page |
| 地址换成 /posts/{地址}/，旧地址自动跳过来 | The address changes to /posts/{slug}/, and the old one redirects to it |
| 发布时间仍是 {日期} | The publish date is still {date} |
| 发布时间从现在算起，之后不能改 | The publish date is set now and can’t be changed later |
| 有 {n} 张图片没写描述 | 1 image has no description / {n} images have no description |
| 先不发布 / 发布 | Cancel / Publish |
| 更新给读者看？ | Update what readers see? |
| 立即生效： | As soon as you update: |
| 读者看到修改后的标题、摘要和正文 | Readers see the new title, summary and body |
| 发布时间不变，页面上显示更新日期 | The publish date stays the same, and the page shows when it was updated |
| 先不更新 / 更新 | Cancel / Update |
| 下线这篇文章？ | Unpublish this post? |
| 下线后立即生效，博客首页、curryxu.com 和文章地址都看不到它，地址打开是“页面不存在”。内容保留，可以再发布。 | It disappears right away from the blog home, curryxu.com and its own address, which will show “Page not found”. The content is kept and can be published again. |
| 先不下线 / 下线 | Cancel / Unpublish |
| 删除这篇草稿？ | Delete this draft? |
| “{标题}”删掉后找不回来。 | “{title}” can’t be recovered after it’s deleted. |
| 先不删 / 删除草稿 | Cancel / Delete draft |
| 丢弃没保存的内容？ | Discard unsaved work? |
| “{标题}”丢弃后找不回来。 | “{title}” can’t be recovered after it’s discarded. |
| 先不丢弃 / 丢弃 | Cancel / Discard |
| 放弃修改？ | Discard changes? |
| 丢掉还没更新的修改，读者看到的内容不变。 | This removes the changes you haven’t published yet. What readers see stays the same. |
| 先不放弃 / 放弃修改 | Cancel / Discard changes |
| 删除这张图片？ | Delete this image? |
| 30 天内可以恢复。 | You can restore it within 30 days. |
| 这些文章还在用它： | These posts still use it: |
| {标题}（已发布，读者马上看不到这张图） | {title} (published; readers will stop seeing this image right away) |
| 先不删 / 删除图片 | Cancel / Delete image |
| 有还没保存的内容，确定离开？ | You have unsaved work. Leave this page? |

**插入图片**

| 中文 | English |
|---|---|
| 插入图片 | Add images |
| 一次最多 10 张 | Up to 10 at a time |
| 一次最多 10 张，也可以拖进正文或直接粘贴 | Up to 10 at a time. You can also drag them into the body or paste |
| 请把图片拖到正文里 | Drop images into the body |
| 处理中…… / 等待上传 / 上传中…… / 已传好 | Processing… / Waiting to upload / Uploading… / Uploaded |
| 全部重试 | Try all again |
| 插入的图片（读屏） | Added images |
| 第 {n} 张 | Image {n} |
| 没传上去：{原因}。正文和图片都还在。 | Not uploaded: {reason}. Your text and the image are still here. |
| 描述（看不见图片的人读到它） | Description (read to people who can’t see the image) |
| 不填也能发布，发布前会提醒 | Optional. You’ll be reminded before publishing |
| 重试 / 从正文删掉 / 知道了 | Try again / Remove from body / OK |

**上传失败的原因**

| 中文 | English |
|---|---|
| 网络断了 | No connection |
| 网速太慢，超时了 | The connection is too slow and timed out |
| 服务器出了问题 | Something went wrong on the server |
| 正文太长，插不进图片 | The body is too long to add an image |
| 只支持 JPEG、PNG、WebP、GIF | Only JPEG, PNG, WebP and GIF are supported |
| 会动的图片只支持 GIF | Animated images must be GIF |
| 原文件超过 40 MB，请缩小后再传 | The file is over 40 MB. Make it smaller and try again |
| GIF 超过 5 MB，请换一张小一点的 | The GIF is over 5 MB. Choose a smaller one |
| 处理后还是超过 5 MB，请换一张 | Still over 5 MB after processing. Choose another one |
| 这张图太大，处理不了，请缩小后再传 | This image is too large to process. Make it smaller and try again |
| 这个浏览器读不了这种图片，请换成 JPG 或 PNG | This browser can’t read this image type. Use JPG or PNG |

**服务器给的原因**

| 中文 | English |
|---|---|
| 提交的内容过大 | The upload is too large |
| 图片尺寸超出限制 | The image dimensions are over the limit |
| 图片文件不完整 | The image file is incomplete |
| 图片存储暂时不可用 | Image storage is unavailable right now |
| 该编号已被使用 | That ID is already in use |
| 这张图片已经找不回 | This image can no longer be recovered |
| 今天已传满 {n} 张，明天 00:00 后恢复 | You’ve reached today’s limit of {n} images. Uploads resume after 00:00 tomorrow |
| 图片已用 {大小}（上限 2 GB）。删掉不用的图片，30 天后腾出空间 | Images use {size} (limit 2 GB). Delete unused ones; the space is freed after 30 days |
| 发布前必须填写 | Required before publishing |
| 只能用小写字母、数字和连字符，最多 100 个字符 | Use lowercase letters, numbers and hyphens, up to 100 characters |
| 这个地址已被使用 | This address is already taken |
| 含有不允许的字符 | Contains characters that aren’t allowed |
| 最多 {n} 个字符 | At most {n} characters |
| 正文里有没传上去或已删除的图片 | The body has an image that didn’t upload or was deleted |

**图片页**

| 中文 | English |
|---|---|
| 没有描述 / 已删除 | No description / Deleted |
| {日期} 上传 | Uploaded {date} |
| 没有文章用到 | Not used in any post |
| 用在：《{标题}》（已发布）、… | Used in: “{title}” (published), … |
| {日期} 删除， | Deleted {date}. |
| {日期} 以后找不回 | Can’t be restored after {date} |
| 删除 / 恢复 | Delete / Restore |
| 没删成，请稍后再试 / 没恢复成，请稍后再试 | Couldn’t delete it. Try again later / Couldn’t restore it. Try again later |
| 已用 {大小} / 2 GB | {size} of 2 GB used |
| 不到 1 MB | under 1 MB |
| 今天已传 {n} 张，上限 {m} 张 | {n} of {m} uploads used today |
| 图片已用 {大小}，上限 2 GB | Images use {size} of 2 GB |
| 图片列表读不出来 / 还没有图片 | The image list can’t be loaded / No images yet |

**登录与权限**

| 中文 | English |
|---|---|
| 需要登录 / 需要两步验证 | Sign-in required / Two-step verification required |
| 这个账号没有写作权限 | This account can’t write posts |
| 登录状态无法确认 | Couldn’t confirm your sign-in |
| 暂时无法确认身份 | Can’t verify who you are right now |
| 去登录 | Sign in |
| 写作后台要求用两步验证登录。如果刚开启，请重新登录一次。 | Writing requires signing in with two-step verification. If you just turned it on, sign in again. |
| 去用两步验证登录 | Sign in with two-step verification |

**预览**

| 中文 | English |
|---|---|
| 这是预览，只有你看得到。发布后，「复制」「目录」等按读者的语言显示。 | This is a preview only you can see. Once published, controls like “Copy” and “Contents” follow each reader’s language. |
| 预览加载失败 | Couldn’t load the preview |

预览说明的中文改了一句（D11），原句是「这是预览，只有你看得到。样子和发布后一样。」。六句「…失败」各用一个 key，不拼接。页眉、页脚沿用公开页面已有的文字。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| prod §1 界面中英两套、文章不翻译 | 本 change 补齐写作页面；D12 | 否 |
| prod §2 作者、§8 AC-2/3/6 | 权限不变；英文的无权限、失败、空状态有场景 | 否 |
| prod §8 AC-1/4/5 | 不新增公开内容、成本功能、个人数据 | 不适用 |
| arch §3 分层、`features` 经 `index.ts`、problem+json、OpenAPI 契约 | D2、D8；`params` 是新增可选字段 | 否 |
| arch §4 TS strict、mypy strict、注释只写为什么 | 照做 | 否 |
| arch §5 测试分层、Scenario 可追溯 | 见 Test Strategy | 否 |
| arch §6 体积预算 | 公开页面脚本不含写作页文字（D2） | 否 |
| arch §7 只有 `/api/v1/admin/` 读 `cx_access` | 服务器画写作页面仍不读 | 否 |
| design 基线：44×44、320px、读屏名称、live region、不写死色值 | D5、D14；沿用现有令牌 | 否 |

## Risks / Trade-offs

- [切换时 live region 和 alert 会被读屏再读一遍] → 接受，是用户主动切换。
- [账号语言晚到，写作中途整页换字、按钮宽度变] → 正文框不动（文字在它外面的部分变长由现有的原位保持处理）；场景覆盖。
- [iOS 上 `preventDefault` 是否保住键盘和组字，自动化测不到] → Human Acceptance 真机确认。
- [浏览器语言与界面语言不同时，离开提醒与照片面板是另一种语言] → 接受（D10）。
- [lint 只认中文] → 见 D9。

## Migration Plan

无数据迁移、无 URL 变化。站点与 api 同一标签发布；回滚回到固定中文，`blog_lang` 原样可用。新站点配旧 api 时，带数字的两句显示通用说明。

## Test Strategy

| Scenario 所在 Requirement | 证明层 |
|---|---|
| 写作页面的界面语言 | 前端组件（语言上下文、页眉）、E2E |
| 写作页面的首屏 | E2E（直接请求 HTML） |
| 切换语言不影响稿子 | 组件（控制器与队列不重建、同一节点与选区、定时器）、E2E（撤销、组字、保存请求次数） |
| 写作页面的英文界面 | 组件（各组件英文渲染）、E2E |
| 服务器原因用界面语言 | 前端单元、组件；后端单元与集成（`params`、`daily_limit`） |
| 作者写的内容不翻译、预览 | 组件、E2E |
| 窄屏 | E2E（320px、32px 字号、axe） |
| 其他规格的中文文字 | 现有中文测试原样通过 |

## Open Questions

无。对照表措辞已由 owner 2026-12-30 确认。
