# integration-curryxu Specification

## Purpose

规定账号、登录与协议交给 curryxu.com 之后博客的可观察行为：读者从博客进入账号页与协议页的入口、旧账号地址的处理，以及公开页面与博客自身数据不依赖也不保存任何账号信息。

## Requirements

### Requirement: 页眉账号入口指向 curryxu.com
站点每个页面的页眉 MUST 提供账号入口：已登录（含需要重新同意协议）是链接「账号」，指向登录服务的 /account；否则是链接「登录」，指向 /login?next=当前完整网址（经 URL 编码）。都在当前标签页打开；登录、退出、改密码与注销不在博客上提供。

#### Scenario: 首页的账号链接
- **GIVEN** 访客没有任何 Cookie
- **WHEN** 访客打开首页
- **THEN** 页眉里「登录」的地址是 https://curryxu.com/login?next= 加编码后的首页完整网址，没有 target 属性

#### Scenario: 404 页上的账号链接
- **GIVEN** 访客没登录
- **WHEN** 访客打开 /no-such-page
- **THEN** 页眉里「登录」的 next 是这个不存在地址的完整网址

#### Scenario: 已登录
- **GIVEN** 读者已登录
- **WHEN** 打开首页
- **THEN** 页眉里「账号」的地址是 https://curryxu.com/account，没有 target 属性

#### Scenario: 站内换页后点登录
- **GIVEN** 没登录的读者在第 2 页 /?page=2
- **WHEN** 点页眉「博客」回到首页后点「登录」
- **THEN** 到达登录页的地址里 next 是首页完整网址，不含 page=2

### Requirement: 页脚提供协议链接
站点每个页面的页脚 MUST 提供「用户协议」与「隐私政策」两个链接，分别指向 https://curryxu.com/legal/terms 与 https://curryxu.com/legal/privacy。

#### Scenario: 首页页脚的两个链接
- **WHEN** 访客打开首页
- **THEN** 页脚里「用户协议」的地址是 https://curryxu.com/legal/terms，「隐私政策」的地址是 https://curryxu.com/legal/privacy

#### Scenario: 小屏与键盘
- **GIVEN** 视口宽 320px
- **WHEN** 访客打开首页并用 Tab 键依次移动焦点
- **THEN** 两个链接都能获得焦点并显示焦点环与下划线，页面没有横向滚动条

### Requirement: 旧账号地址不存在
博客的 /login、/register、/forgot-password、/account、/legal/terms、/legal/privacy MUST 返回 404，MUST NOT 重定向。

#### Scenario: 六个旧地址都返回 404
- **WHEN** 访客不跟随重定向，依次 GET 这六个地址
- **THEN** 六个响应状态都是 404，都没有 Location 响应头

#### Scenario: 带着旧登录 Cookie 访问
- **GIVEN** 浏览器留有改动前博客写下的登录 Cookie
- **WHEN** 访客 GET /account
- **THEN** 响应状态是 404，响应没有 Set-Cookie 头

### Requirement: 公开页面不依赖登录状态
博客服务器对公开页面的请求 MUST 返回与登录 Cookie 无关的相同内容，MUST NOT 为渲染页面调用任何账号服务，MUST NOT 写 Cookie。页面脚本只写语言 Cookie `blog_lang`（见 site-language），MUST NOT 写其他 Cookie。浏览器向登录服务询问登录状态不受此限。

#### Scenario: 带登录 Cookie 的请求得到相同页面
- **GIVEN** 请求带 Cookie `cx_access=anything`
- **WHEN** 请求首页，并与不带 Cookie 的请求比较
- **THEN** 两个响应状态都是 200，页面正文文字与链接相同，都没有 Set-Cookie 头

#### Scenario: 账号服务不可达时首页照常
- **GIVEN** 站点所在环境无法连接任何外部账号服务，且没有任何认证配置
- **WHEN** 访客打开首页
- **THEN** 响应状态是 200

#### Scenario: 点语言按钮只写一个 Cookie
- **GIVEN** 浏览器没有本站写的 Cookie
- **WHEN** 打开首页后点「English」
- **THEN** 本站新增的 Cookie 只有 `blog_lang`

### Requirement: 博客后端不提供账号接口
系统 MUST NOT 在博客后端提供注册、登录、续期、退出、当前用户、验证码、协议文档与协议同意接口；账号与鉴权由 curryxu.com 提供。博客后端的 /healthz 与 /readyz MUST 保持可用。

#### Scenario: 已删除的账号接口都返回 404
- **GIVEN** 博客后端已启动，数据库可连
- **WHEN** 客户端依次请求 POST /api/v1/auth/email/send-code、POST /api/v1/auth/register、POST /api/v1/auth/login、POST /api/v1/auth/refresh、POST /api/v1/auth/logout、GET /api/v1/users/me、GET /api/v1/legal/terms、GET /api/v1/legal/privacy、GET /api/v1/legal/version、POST /api/v1/legal/agree
- **THEN** 十个响应的状态码都是 404，没有一个是 2xx、401 或 405

#### Scenario: 接口契约里只剩探针
- **GIVEN** 导出博客后端的 OpenAPI 契约
- **WHEN** 列出契约的全部 paths
- **THEN** 没有任何以 /api/v1/auth、/api/v1/users、/api/v1/legal 开头的路径，/healthz 与 /readyz 都在其中

#### Scenario: 探针不受影响
- **GIVEN** 数据库可连
- **WHEN** 客户端请求 GET /healthz 与 GET /readyz
- **THEN** 两个响应状态码都是 200，正文都是 {"status":"ok"}，响应头 Cache-Control 都是 no-store

### Requirement: 博客数据库不保存账号数据
系统 MUST NOT 在博客数据库中保存账号、邮箱、密码哈希、验证码、来源限流计数与协议文档；只可为点赞、收藏、关注和评论保存读者的账号编号与昵称，为内容归属、审核记录、写作账号与停写记录保存作者的账号编号，在已注销标记里保存账号编号与时间。升级到最新迁移后，这些数据表 MUST 不存在，原先已存在的这些表及其数据 MUST 被删除。

#### Scenario: 新库升级后没有账号表
- **GIVEN** 一个空的 PostgreSQL 数据库
- **WHEN** 把它升级到最新迁移，并列出 public schema 的全部表
- **THEN** 没有 users、auth_verification_codes、auth_rate_limits、legal_documents，alembic_version 记录的是最新迁移号

#### Scenario: 旧库升级后账号表被删除
- **GIVEN** 数据库停在迁移 0004，users、auth_verification_codes、auth_rate_limits、legal_documents 四张表各有一行数据
- **WHEN** 把它升级到最新迁移
- **THEN** 升级没有报错，四张表都不存在，alembic_version 记录的是最新迁移号

#### Scenario: 读者数据不含邮箱
- **GIVEN** 读者点过赞、关注过作者、发过评论
- **WHEN** 查看博客数据库的全部内容
- **THEN** 只找得到它的账号编号与昵称，找不到邮箱和访问凭据

### Requirement: 按登录服务约定校验访问令牌
博客 MUST 只接受用登录服务公钥以 RS256 验签通过、签发方为配置的登录服务地址、受众为 curryxu、未过期（时钟误差最多 30 秒）且带账号编号的令牌；仅当 amr 是数组且含 mfa 时视为通过两步验证。

#### Scenario: 合格令牌
- **GIVEN** 令牌各项合格，amr 为 ["pwd","otp","mfa"]
- **WHEN** 作者请求写作接口
- **THEN** 响应状态为 200

#### Scenario: 不合格令牌
- **WHEN** 分别使用 HS256 签名、别的私钥签名、签发方错误、受众为 mysecretary-events、过期 31 秒、缺账号编号的令牌请求
- **THEN** 六个响应都是 401

#### Scenario: amr 形状不对
- **WHEN** 分别使用没有 amr、amr 为字符串 mfa、amr 为 ["pwd"] 的有效令牌请求
- **THEN** 三个响应都是 403 mfa_required

#### Scenario: 时钟误差与换钥
- **GIVEN** 登录服务启用了新的签名密钥
- **WHEN** 用过期 20 秒的令牌、以及用新密钥签名的令牌请求
- **THEN** 两个响应都是 200

### Requirement: 只在需要身份的接口读取登录 Cookie
博客服务器 MUST 只在处理 /api/v1/admin/ 与 /api/v1/me/ 下的请求时读取 cx_access；后者不要求两步验证。另有一处：打开 /write/admin 及其下的页面时，站点 MUST 只把 cx_access 转给博客后端问「是不是站长」，MUST NOT 记录或保存它。它处理首页、文章页与公开接口时 MUST NOT 读取它、MUST NOT 因它改变响应，也 MUST NOT 为它调用登录服务；文章页 MUST NOT 显示编辑入口。

#### Scenario: 作者带登录状态看文章
- **GIVEN** 请求带作者的有效 cx_access
- **WHEN** 请求首页、文章页与公开接口，并与不带 Cookie 的请求比较
- **THEN** 状态码与正文内容相同，没有指向写作后台的链接，博客没有请求过公钥

#### Scenario: 登录服务不可达时照常阅读
- **GIVEN** 登录服务无法访问，请求带任意 cx_access
- **WHEN** 读者打开首页与一篇文章
- **THEN** 两个响应都是 200

#### Scenario: 读者接口不要求两步验证
- **GIVEN** 读者的令牌有效、没有 amr
- **WHEN** 请求点赞接口与写作接口
- **THEN** 点赞成功，写作接口返回 403 mfa_required

#### Scenario: 读者接口的响应不被缓存
- **WHEN** 请求任一 /api/v1/me/ 接口
- **THEN** 响应带 Cache-Control private, no-store

#### Scenario: 打开后台页面
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 带有效 cx_access 打开 /write/admin
- **THEN** 站点与后端的日志里都找不到该令牌

### Requirement: 登录凭据与账号编号不外泄
访问令牌 MUST NOT 出现在博客的日志、数据库、错误响应、公开仓库与发布流水线输出中。账号编号同样 MUST NOT 出现在这些地方，例外只有数据库里的读者数据与本人的数据导出，以及数据库里的已注销标记、作者的内容归属、审核记录、写作账号与停写记录。站长的账号编号 MUST NOT 写进这四处。

#### Scenario: 各种结果下的日志与数据库
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 依次发生 401、两种 403、503、400、409 与一次成功发布
- **THEN** 日志与数据库全部内容中都找不到所用令牌与账号编号

#### Scenario: 读者操作的日志
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 读者点赞、评论、被限流、注销通知被处理
- **THEN** 日志里找不到令牌与账号编号

#### Scenario: 受邀作者的编号只在归属与名单里
- **GIVEN** 日志级别为 DEBUG，开放写作开启
- **WHEN** 甲开始写作、建文章、提交，站长通过，再停掉甲的写作
- **THEN** 甲的编号只出现在归属列、写作账号与停写记录里，日志与响应中找不到它，也找不到所用令牌

#### Scenario: 部署输出
- **GIVEN** 作者账号编号已写入
- **WHEN** 运行基础设施部署、发布与回滚
- **THEN** 三者的输出中都不含该编号

### Requirement: 写作页面静默续期
写作接口返回 401 时，页面 MUST 由浏览器带凭证向登录服务的续期接口请求一次（不加自定义请求头），成功后把原请求重发一次。同时发生的多个 401 MUST 共用一次续期。续期成功后重发仍 401 时 MUST 显示错误，MUST NOT 跳转或再次续期。

#### Scenario: 续期后继续保存
- **GIVEN** 访问令牌过期、登录会话有效，编辑页有改动
- **WHEN** 自动保存
- **THEN** 续期一次、保存成功，页面不跳转

#### Scenario: 续期后仍 401
- **GIVEN** 续期成功但新令牌仍被拒绝
- **WHEN** 打开 /write
- **THEN** 续期请求恰好一次，显示「登录状态无法确认」与「重试」，没有登录链接

### Requirement: 需要登录时给登录链接
续期返回 401 时页面 MUST 显示「需要登录」与指向登录服务 /login?next=当前完整网址 的链接，MUST NOT 自动跳转；编辑中的内容 MUST 保留。

#### Scenario: 未登录打开写作页
- **WHEN** 未登录者打开 /write
- **THEN** 地址栏不变，链接为 https://curryxu.com/login?next= 加编码后的当前网址

#### Scenario: 编辑途中会话失效
- **GIVEN** 作者重置过密码，编辑页有未保存内容（含还没建到服务器的新文章）
- **WHEN** 自动保存后点登录链接并确认离开，登录后返回
- **THEN** 回到带同一编号的编辑地址，内容可从本机备份恢复

### Requirement: 未过两步验证时给链接
写作接口返回需要两步验证时，页面 MUST 显示「需要两步验证」、刚开启需重新登录的说明与指向 /login?mfa=1&next=当前完整网址 的链接，MUST NOT 自动跳转。

#### Scenario: 打开写作页
- **GIVEN** 令牌没有两步验证标记；登录的是站长，或开放写作关闭时没开始过写作的账号
- **WHEN** 打开 /write
- **THEN** 显示该说明与带 mfa=1 的链接，地址栏不变，没有续期请求

#### Scenario: 关闭两步验证后
- **GIVEN** 站长关闭两步验证，旧令牌已过期
- **WHEN** 保存
- **THEN** 续期成功后得到两步验证提示，输入内容仍在

### Requirement: 身份无法确认时可重试
写作接口返回身份服务不可用，或续期请求失败但不是 401 时，页面 MUST 显示「暂时无法确认身份」与「重试」，MUST NOT 显示登录链接，MUST 保留输入。

#### Scenario: 公钥取不到
- **GIVEN** 写作接口返回 503
- **WHEN** 打开 /write，恢复后点「重试」
- **THEN** 先显示该提示，点后显示列表

#### Scenario: 续期接口出错
- **GIVEN** 访问令牌过期，续期接口返回 503 或网络失败
- **WHEN** 自动保存
- **THEN** 显示该提示，没有登录链接，输入内容仍在

### Requirement: 写作页面的登录服务地址可配置
续期请求与登录链接 MUST 使用站点运行时配置的登录服务地址，未配置时为 https://curryxu.com。更换地址 MUST NOT 需要重新构建。

#### Scenario: 默认地址
- **GIVEN** 没有配置
- **WHEN** 未登录者打开 /write
- **THEN** 链接以 https://curryxu.com/login 开头

#### Scenario: 本机联调地址
- **GIVEN** 配置为 http://localhost:5174
- **WHEN** 未登录者打开 /write
- **THEN** 续期请求与链接都指向 http://localhost:5174

### Requirement: 浏览器向登录服务询问登录状态
每个页面 MUST 由读者的浏览器带凭证向登录服务 GET /api/auth/signed-in 询问是否已登录和账号语言，不加自定义请求头。整页载入问一次，在站内换页 MUST NOT 再问；从后退缓存恢复时 MUST 再问一次。MUST NOT 为此续期或延长会话。

#### Scenario: 一次整页载入只问一次
- **GIVEN** 读者停在一篇文章页
- **WHEN** 打开后点页眉「博客」在站内换到首页
- **THEN** 发往 /api/auth/signed-in 的请求共 1 个，方法 GET，带着登录服务的 Cookie
- **AND** 没有续期请求

#### Scenario: 从后退缓存回来
- **GIVEN** 读者没登录时打开首页，离开去登录，登录成功
- **WHEN** 按浏览器后退，首页从后退缓存恢复
- **THEN** 页面再问一次，账号入口由「登录」变为「账号」
- **AND** 收到答复前仍显示「登录」，不变空白

#### Scenario: 答复形状不对
- **WHEN** 接口返回 200 但正文没有布尔值 signedIn
- **THEN** 账号入口显示「登录」，界面语言不变

### Requirement: 查到登录状态之前与查不到时
答复到达前账号入口 MUST 占位但不可见、不可聚焦；请求失败时 MUST 显示「登录」；整页载入时 1 秒内没有答复也 MUST 显示「登录」，之后到的答复仍 MUST 生效。从后退缓存恢复时，答复之前 MUST 保持原来的字。出现文字与换字时页眉其他项 MUST NOT 移动。关闭脚本时 MUST 显示「账号」，指向账号页。

#### Scenario: 答复之前
- **GIVEN** 视口宽 1280px，登录服务 500 毫秒后答复已登录
- **WHEN** 打开首页
- **THEN** 答复前看不到「登录」「账号」；答复后出现「账号」，页眉其他各项的左边缘位置不变

#### Scenario: 超时后又收到答复
- **GIVEN** 读者已登录，登录服务 3 秒后才答复
- **WHEN** 打开首页
- **THEN** 打开约 1 秒时显示「登录」，约 3 秒时变为「账号」

#### Scenario: 从后退缓存回来时答复很慢
- **GIVEN** 首页已显示「账号」，读者离开后登录服务变为 3 秒后才答复
- **WHEN** 后退回来，首页从后退缓存恢复
- **THEN** 答复到达前一直显示「账号」，不变空白、不变「登录」

#### Scenario: 登录服务不通时照常阅读
- **GIVEN** 登录服务无法访问
- **WHEN** 打开首页并点开一篇文章
- **THEN** 列表与正文照常显示，账号入口是「登录」，页面没有错误提示

#### Scenario: 关闭脚本
- **GIVEN** 浏览器关闭脚本
- **WHEN** 打开首页
- **THEN** 页眉有链接「账号」，地址是 https://curryxu.com/account

### Requirement: 登录状态的答复不保存不回传
博客 MUST 只把「是否已登录」留在打开着的页面里，MUST NOT 把它写进 Cookie、浏览器存储或地址，MUST NOT 发给博客服务器或任何第三方。账号语言只按 site-language 记进 `blog_lang`。

#### Scenario: 已登录读者看一圈之后
- **GIVEN** 读者已登录，账号语言是 en，没点过语言按钮
- **WHEN** 打开首页、一篇文章页，再站内换回首页
- **THEN** localStorage、sessionStorage 是空的，本站写的 Cookie 只有 `blog_lang`，值 en.account
- **AND** 发给博客服务器的请求里没有 signedIn

#### Scenario: 发给博客服务器的请求
- **WHEN** 同上，收集发往博客自身地址的全部请求
- **THEN** 所有请求的地址与正文都不含 signedIn

### Requirement: 接收账号注销通知
博客 SHALL 在站点地址的 POST /api/v1/internal/account-events 接收账号注销通知：请求头 Authorization: Bearer 带登录服务以 RS256 签名、签发方为登录服务、受众为 blog-events、type 为 account.deleted、带账号编号且未过期（时钟误差最多 30 秒）的令牌时，MUST 返回 204。同一事件多次到达 MUST 每次都返回 204。

#### Scenario: 合格通知经站点地址送达
- **GIVEN** 一个各项合格的事件令牌
- **WHEN** 向站点地址 POST /api/v1/internal/account-events
- **THEN** 响应状态是 204，正文为空

#### Scenario: 同一通知重复到达
- **GIVEN** 同一个事件令牌已经得到过 204
- **WHEN** 再发一次
- **THEN** 响应状态仍是 204

### Requirement: 拒绝不合格的注销通知
通知没有令牌或令牌任一项不合格时，博客 MUST 返回 401，MUST NOT 执行清理。无法取得登录服务公钥因而无法验签时 MUST 返回 503。带未知密钥编号的请求 MUST NOT 使博客在 30 秒内向登录服务取公钥超过一次。

#### Scenario: 伪造或不合格的令牌
- **WHEN** 分别不带令牌，或带 HS256 签名、别的私钥签名、签发方错误、受众为 curryxu、type 不是 account.deleted、没有 type、过期 31 秒、没有 exp、没有账号编号的令牌
- **THEN** 每个响应都是 401，没有清理被执行

#### Scenario: 拿访问令牌冒充
- **GIVEN** 一个有效的访问令牌
- **WHEN** 用它发注销通知
- **THEN** 响应状态是 401

#### Scenario: 连续的未知密钥编号
- **WHEN** 30 秒内发来多个密钥编号互不相同的令牌
- **THEN** 博客只向登录服务取一次公钥

#### Scenario: 公钥取不到
- **GIVEN** 博客还没有取到过公钥，登录服务无法访问
- **WHEN** 发来一个合格令牌
- **THEN** 响应状态是 503

### Requirement: 清理全部完成才确认送达
博客 MUST 只在全部已登记的清理处理成功后返回 204；任一失败 MUST 返回非 2xx 并撤销本次通知已做的改动，让登录服务重试。

#### Scenario: 全部成功
- **GIVEN** 登记了两项清理处理
- **WHEN** 收到合格通知
- **THEN** 两项都以该账号编号执行过，改动已保存，响应 204

#### Scenario: 一项失败
- **GIVEN** 第一项清理成功、第二项失败
- **WHEN** 收到合格通知
- **THEN** 响应状态是 500，第一项的改动没有保存

### Requirement: 处理通知不留账号信息
博客 MUST NOT 因注销通知保存事件编号或令牌；账号编号只允许保存在已注销标记里（只含账号编号与时间）。处理通知（接受或拒绝）MUST NOT 写带账号编号、事件编号或令牌的日志。

#### Scenario: 接受后数据库与日志
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 收到一条合格通知
- **THEN** 数据库只多出该账号的已注销标记，日志中找不到账号编号、事件编号与令牌

#### Scenario: 拒绝后的日志
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 收到一条过期的通知
- **THEN** 响应 401，日志中找不到账号编号、事件编号与令牌
