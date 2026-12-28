# Spec Delta

## ADDED Requirements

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
