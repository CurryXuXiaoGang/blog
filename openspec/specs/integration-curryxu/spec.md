# integration-curryxu Specification

## Purpose

规定账号、登录与协议交给 curryxu.com 之后博客的可观察行为：读者从博客进入账号页与协议页的入口、旧账号地址的处理，以及公开页面与博客自身数据不依赖也不保存任何账号信息。

## Requirements

### Requirement: 页眉账号入口指向 curryxu.com
站点每个页面的页眉 MUST 提供名为「账号」的链接，指向 https://curryxu.com/account，在当前标签页打开；登录、退出、改密码与注销不在博客上提供。该链接对访客与注册用户相同。

#### Scenario: 首页的账号链接
- **GIVEN** 访客没有任何 Cookie
- **WHEN** 访客打开首页
- **THEN** 页眉里名为「账号」的链接地址是 https://curryxu.com/account，没有 target 属性

#### Scenario: 404 页上的账号链接
- **WHEN** 访客打开 /no-such-page
- **THEN** 页眉里「账号」链接的地址仍是 https://curryxu.com/account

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
博客的公开页面 MUST 对带与不带登录 Cookie 的请求返回相同内容，MUST NOT 为渲染页面调用任何账号服务。服务器 MUST NOT 写 Cookie；页面只在读者点语言按钮时写语言 Cookie `blog_lang`，MUST NOT 写其他 Cookie。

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
系统 MUST NOT 在博客数据库中保存账号、密码哈希、验证码、来源限流计数与协议文档；升级到最新迁移后，这些数据表 MUST 不存在，原先已存在的这些表及其数据 MUST 被删除。

#### Scenario: 新库升级后没有账号表
- **GIVEN** 一个空的 PostgreSQL 数据库
- **WHEN** 把它升级到最新迁移，并列出 public schema 的全部表
- **THEN** 没有 users、auth_verification_codes、auth_rate_limits、legal_documents，alembic_version 记录的是最新迁移号

#### Scenario: 旧库升级后账号表被删除
- **GIVEN** 数据库停在迁移 0004，users、auth_verification_codes、auth_rate_limits、legal_documents 四张表各有一行数据
- **WHEN** 把它升级到最新迁移
- **THEN** 升级没有报错，四张表都不存在，alembic_version 记录的是最新迁移号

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

### Requirement: 只在写作接口读取登录 Cookie
博客 MUST 只在处理 /api/v1/admin/ 下的请求时读取 cx_access。首页、文章页与公开接口 MUST NOT 读取它、MUST NOT 因它改变响应，也 MUST NOT 为它调用登录服务；文章页 MUST NOT 显示编辑入口。

#### Scenario: 作者带登录状态看文章
- **GIVEN** 请求带作者的有效 cx_access
- **WHEN** 请求首页、文章页与公开接口，并与不带 Cookie 的请求比较
- **THEN** 状态码与正文内容相同，没有指向写作后台的链接，博客没有请求过公钥

#### Scenario: 登录服务不可达时照常阅读
- **GIVEN** 登录服务无法访问，请求带任意 cx_access
- **WHEN** 读者打开首页与一篇文章
- **THEN** 两个响应都是 200

### Requirement: 登录凭据与账号编号不外泄
访问令牌与账号编号 MUST NOT 出现在博客的日志、数据库、错误响应、公开仓库与发布流水线输出中。

#### Scenario: 各种结果下的日志与数据库
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 依次发生 401、两种 403、503、400、409 与一次成功发布
- **THEN** 日志与数据库全部内容中都找不到所用令牌与账号编号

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
- **GIVEN** 已登录但令牌没有两步验证标记
- **WHEN** 打开 /write
- **THEN** 显示该说明与带 mfa=1 的链接，地址栏不变，没有续期请求

#### Scenario: 关闭两步验证后
- **GIVEN** 作者关闭两步验证，旧令牌已过期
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
