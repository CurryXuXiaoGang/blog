# post-authoring Specification

## Purpose

让站点唯一的作者在通过两步验证后，经写作接口新建、修改、发布和下线文章；写到一半的内容与读者看到的内容分开，多台设备之间不会悄悄互相覆盖，其他任何人都无法读取或改动。

## Requirements

### Requirement: 写作接口只对作者开放
/api/v1/admin/ 下的接口 MUST 只为令牌有效、通过两步验证且账号是作者的请求服务。令牌缺失、无效或过期 MUST 返回 401（code 为 unauthenticated）；有效但未通过两步验证 MUST 返回 403（mfa_required）；通过两步验证但不是作者 MUST 返回 403（not_author）。拒绝 MUST 发生在读取任何文章之前。

#### Scenario: 作者通过两步验证
- **GIVEN** 作者持有有效且含两步验证标记的令牌
- **WHEN** 请求文章列表
- **THEN** 响应状态为 200

#### Scenario: 未登录或令牌无效
- **WHEN** 分别不带 cx_access、带过期令牌、带无法解析的字符串请求文章列表，再只用 Authorization 请求头带有效令牌请求一次
- **THEN** 四个响应都是 401 problem+json，code 为 unauthenticated

#### Scenario: 已登录但无权
- **GIVEN** 甲是作者但令牌没有两步验证标记，乙通过两步验证但不是作者
- **WHEN** 甲乙分别请求文章列表
- **THEN** 甲得到 403 mfa_required，乙得到 403 not_author

#### Scenario: 拒绝时不泄露内容是否存在
- **GIVEN** 库中有草稿 P
- **WHEN** 未登录者与非作者分别读取 P 和一个不存在的编号
- **THEN** 同一身份下两个响应的状态码与正文完全相同

### Requirement: 身份服务不可用时拒绝
校验令牌所需的公钥取不到时，写作接口 MUST 返回 503（code 为 auth_unavailable）且 MUST NOT 改动任何数据；公开页面与公开接口 MUST 照常响应。公钥恢复可取后，同一请求 MUST 能成功，无须重启。

#### Scenario: 取不到公钥
- **GIVEN** 博客刚启动，公钥接口超时
- **WHEN** 作者保存一篇草稿
- **THEN** 响应是 503 auth_unavailable，草稿内容与版本号不变，公开列表接口返回 200

#### Scenario: 恢复后可重试
- **GIVEN** 上一场景之后公钥接口恢复
- **WHEN** 30 秒后作者重发同一请求
- **THEN** 响应是 200，内容已保存

### Requirement: 作者配置缺失时一律拒绝
没有配置作者账号时，系统 MUST 拒绝所有账号的写作请求，MUST 照常发布与提供公开页面和公开接口。

#### Scenario: 未配置时通过两步验证的账号被拒
- **GIVEN** 没有配置作者账号
- **WHEN** 任一通过两步验证的账号请求文章列表
- **THEN** 响应是 403 not_author

#### Scenario: 未配置时发布仍成功
- **GIVEN** 线上没有写入作者账号
- **WHEN** 发布新版本
- **THEN** 发布成功，首页与公开列表接口返回 200

### Requirement: 写请求只接受本站来源
写作接口的写请求 MUST 带与本站地址完全相同的 Origin，否则 MUST 返回 403（code 为 origin_not_allowed）且不改动数据。读请求不要求 Origin。

#### Scenario: 本站来源
- **GIVEN** 作者已通过校验
- **WHEN** 带 Origin https://blog.curryxu.com 新建文章
- **THEN** 响应是 201

#### Scenario: 其他子域或缺失来源
- **GIVEN** 作者已通过校验
- **WHEN** 分别带 Origin https://curryxu.com、https://mysecretary.curryxu.com、null 与不带 Origin 新建文章
- **THEN** 四个响应都是 403 origin_not_allowed，文章总数不变

### Requirement: 写作接口的响应不被缓存
/api/v1/admin/ 下的每个响应 MUST 带 Cache-Control: private, no-store。

#### Scenario: 成功响应
- **WHEN** 作者读取一篇文章
- **THEN** 响应头 Cache-Control 是 private, no-store

#### Scenario: 错误响应
- **WHEN** 未登录者请求文章列表
- **THEN** 401 响应头 Cache-Control 是 private, no-store

### Requirement: 新建与读取文章
作者 MUST 能新建标题、摘要、地址、正文全部或部分为空的草稿，能按最近保存时间倒序分页列出全部文章（草稿、已发布、下线），能读取任一篇的当前编辑内容、状态、版本号与线上信息。单篇读取与各写操作返回的单篇内容 MUST 带 readingMinutes，按当前编辑内容的正文、用与文章页相同的规则计算；列表条目不要求带。

#### Scenario: 只有标题的草稿
- **WHEN** 作者只填标题「开头」新建
- **THEN** 响应 201，状态 draft、版本号 1、首次发布时间为空，读取得到同样内容

#### Scenario: 阅读时长按编辑中的正文计算
- **GIVEN** 已发布文章线上正文为 10 个汉字
- **WHEN** 作者把正文改为 600 个汉字加 200 个英文单词并保存，再读取该篇
- **THEN** 两个响应的 readingMinutes 都是 3，公开详情接口仍是 1；发布后公开详情接口为 3

#### Scenario: 空正文的阅读时长
- **WHEN** 作者只填标题新建
- **THEN** 响应的 readingMinutes 为 1

#### Scenario: 空列表
- **GIVEN** 没有任何文章
- **WHEN** 作者请求列表
- **THEN** 响应 200，items 为空数组，total 为 0

#### Scenario: 不存在的文章
- **WHEN** 作者读取一个不存在的编号
- **THEN** 响应 404 problem+json

### Requirement: 重复新建不产生重复草稿
新建请求 MUST 带客户端生成的文章编号（UUID）。首次返回 201；同一编号再次新建 MUST 返回 200 与已有那篇的当前内容，MUST NOT 新建、覆盖或改版本号。编号缺失或不是 UUID 返回 400（field 为 id）；编号已被没有编辑内容的已发布文章占用返回 409（code 为 id_in_use）。

#### Scenario: 响应丢失后重发
- **GIVEN** 带编号 N 的新建已成功，之后内容被保存到版本 3
- **WHEN** 用编号 N 和最初的内容再次新建
- **THEN** 响应 200，内容是版本 3 的内容，文章总数仍是 1

#### Scenario: 两个相同请求同时到达
- **WHEN** 同时发出两个编号都是 N 的新建请求
- **THEN** 一个 201、一个 200，没有 500，库中只有一篇

#### Scenario: 编号不合格
- **WHEN** 分别不带编号、用编号 abc 新建
- **THEN** 两个响应都是 400，errors 的 field 为 id，文章总数不变

### Requirement: 删除草稿
作者 MUST 能带版本号删除从未发布过的草稿，成功返回 204，内容被清除且不再出现在列表与读取中。发布过的文章（含已下线）删除返回 409（code 为 not_draft）。删除后 MUST NOT 被迟到的请求复活：同编号新建返回 410（post_deleted），保存与发布返回 404。重复删除返回 204。

#### Scenario: 删除草稿
- **GIVEN** 版本 2 的草稿
- **WHEN** 作者带版本 2 删除
- **THEN** 响应 204，列表不含它，读取得 404，库中不再有它的标题与正文

#### Scenario: 发布过的不能删
- **GIVEN** 一篇已发布文章和一篇下线文章
- **WHEN** 作者分别删除
- **THEN** 两个响应都是 409 not_draft，内容、状态与地址不变

#### Scenario: 过期版本
- **GIVEN** 草稿当前版本为 3
- **WHEN** 带版本 2 删除
- **THEN** 响应 409 version_conflict，草稿仍在

#### Scenario: 删除后的迟到请求
- **GIVEN** 草稿 N 已删除
- **WHEN** 分别用编号 N 新建、对 N 发一次四项全空的保存、再删一次
- **THEN** 依次得到 410 post_deleted、404、204，列表仍不含 N

#### Scenario: 身份或来源不对
- **WHEN** 分别不带 Cookie、带错误 Origin 删除一篇草稿
- **THEN** 依次得到 401 与 403 origin_not_allowed，草稿仍在

### Requirement: 保存只改工作稿
保存 MUST 只改变文章的编辑内容，MUST NOT 改变读者看到的任何内容、地址、状态与时间。读取接口 MUST 返回保存后的编辑内容（供编辑与预览），并标明是否有未发布的修改。

#### Scenario: 改已发布文章后读者看不到
- **GIVEN** 已发布文章标题为「旧」
- **WHEN** 作者把标题改为「新」、地址改为 new-address 并保存
- **THEN** 公开接口与文章页仍是「旧」和原地址，/posts/new-address/ 返回 404，更新时间不变；作者读取得到「新」，有未发布修改为 true

#### Scenario: 改回线上内容
- **GIVEN** 上一场景之后
- **WHEN** 作者把标题与地址改回原值并保存
- **THEN** 有未发布修改为 false

### Requirement: 版本冲突不覆盖
保存、发布、下线、放弃修改与删除草稿 MUST 带版本号。版本号不是当前值时 MUST 返回 409（code 为 version_conflict），附当前版本号、保存时间与状态，且不改动数据。例外：保存内容与当前编辑内容完全相同时返回 200 与当前版本；删除发布过的文章（含已下线）时，不论版本号都返回 409（code 为 not_draft）；重复删除已删除的草稿返回 204。

#### Scenario: 两台设备先后保存
- **GIVEN** 手机与电脑都读到版本 3
- **WHEN** 电脑先保存，手机再用版本 3 保存不同内容
- **THEN** 手机得到 409，当前版本号为 4，库中仍是电脑保存的内容

#### Scenario: 过期版本不能发布、下线与放弃
- **GIVEN** 当前版本为 4
- **WHEN** 用版本 3 分别发布、下线、放弃修改
- **THEN** 三个响应都是 409 version_conflict，读者看到的内容与状态不变

#### Scenario: 响应丢失后重发同样内容
- **GIVEN** 版本 3 的保存已成功但客户端没收到响应
- **WHEN** 客户端用版本 3 重发同样内容
- **THEN** 响应 200，版本号为 4

#### Scenario: 过期版本删除发布过的文章
- **GIVEN** 一篇已发布文章和一篇下线文章，当前版本都是 2
- **WHEN** 作者带版本 1 分别删除
- **THEN** 两个响应都是 409 not_draft，内容、状态与地址不变

### Requirement: 字段限制与错误定位
标题 MUST 不超过 120 字符且无换行与控制字符，摘要 MUST 不超过 300 字符且同样限制，地址草稿值 MUST 不超过 200 字符，正文 MUST 不超过 100000 字符；长度按 Unicode 码点计。违反时返回 400 problem+json，errors 逐项给出 field、code 与中文 message。

#### Scenario: 保存超长字段
- **WHEN** 作者保存 121 字符的标题与 100001 字符的正文
- **THEN** 响应 400，errors 含 field 为 title 与 bodyMarkdown 的两项，code 为 too_long，库中内容不变

#### Scenario: 边界值与含 NUL 字符
- **WHEN** 分别保存 120 字符的标题、含 NUL 字符的正文
- **THEN** 前者 200，后者 400 且 field 为 bodyMarkdown

### Requirement: 发布与更新
发布 MUST 把当前编辑内容变为读者看到的内容。发布前标题、摘要、地址、正文去首尾空白后 MUST 非空，地址 MUST 只含小写字母、数字与连字符且 1 至 100 字符；不满足时返回 400 并逐项给出字段，读者看到的内容不变。首次发布记录发布时间，之后不变。

#### Scenario: 首次发布草稿
- **GIVEN** 字段齐全的草稿，地址 hello
- **WHEN** 作者发布
- **THEN** /posts/hello/ 返回 200，状态 published，发布时间与更新时间相等

#### Scenario: 缺字段不能发布
- **GIVEN** 草稿缺摘要，地址为 Hello World
- **WHEN** 作者发布
- **THEN** 响应 400，errors 含 summary（required）与 slug（invalid_format），公开列表为空，仍是草稿

#### Scenario: 更新已发布文章
- **GIVEN** 已发布文章有未发布的修改
- **WHEN** 作者发布
- **THEN** 下一次请求文章页即是新内容，发布时间不变，有未发布修改为 false

#### Scenario: 下线后再发布
- **GIVEN** 首次发布时间为 T1 的下线文章
- **WHEN** 作者发布
- **THEN** 文章重新公开，发布时间仍为 T1

### Requirement: 地址变更在发布时生效
已发布过的文章改地址后发布，旧地址 MUST 从此 301 到新地址。地址被别的文章当前或曾经使用时，发布 MUST 返回 400（field 为 slug，code 为 slug_taken）且不改动读者看到的内容。文章可以改回自己用过的地址。

#### Scenario: 改地址后旧地址跳转
- **GIVEN** 已发布文章地址 a
- **WHEN** 作者改为 b 并发布
- **THEN** /posts/b/ 返回 200，/posts/a/ 返回 301 到 /posts/b/

#### Scenario: 地址被占用
- **GIVEN** 下线文章用过地址 gone
- **WHEN** 作者把另一篇的地址设为 gone 并发布
- **THEN** 响应 400 slug_taken，该篇的状态与线上内容不变，编辑内容仍在

#### Scenario: 改回旧地址
- **GIVEN** 文章先后用过 a、b，当前为 b
- **WHEN** 作者改回 a 并发布
- **THEN** /posts/a/ 返回 200，/posts/b/ 301 到 /posts/a/

### Requirement: 下线
作者 MUST 能下线已发布文章：公开地址返回 404，编辑内容保留。对草稿或已下线文章下线返回 409（code 为 not_published）。

#### Scenario: 下线立即生效
- **GIVEN** 已发布文章有未发布的修改
- **WHEN** 作者下线
- **THEN** 下一次请求其地址得 404，状态 unpublished，未发布的修改仍可读取，发布时间与更新时间不变

#### Scenario: 草稿不能下线
- **WHEN** 作者对草稿下线
- **THEN** 响应 409 not_published，状态仍是 draft

### Requirement: 放弃修改
对发布过的文章，作者 MUST 能放弃未发布的修改，使编辑内容回到线上内容（含地址）；读者看到的内容与状态不变。草稿放弃修改返回 409（code 为 not_published）。没有未发布的修改时返回 200 和当前内容，版本号与保存时间不变；标题、摘要、地址只差首尾空白时算没有修改，编辑内容保持原样。

#### Scenario: 放弃已发布文章的修改
- **GIVEN** 已发布文章有未发布的修改，版本 5
- **WHEN** 作者放弃修改
- **THEN** 编辑内容等于线上内容，版本 6，有未发布修改为 false，线上与更新时间不变

#### Scenario: 草稿不能放弃
- **WHEN** 作者对从未发布的草稿放弃修改
- **THEN** 响应 409 not_published，草稿内容不变

#### Scenario: 没有可放弃的修改
- **GIVEN** 已发布或下线文章的编辑内容与线上内容相同，或标题、摘要、地址只差首尾空白
- **WHEN** 作者带当前版本号放弃修改
- **THEN** 响应 200 和当前内容，版本号、保存时间与编辑内容都不变
