# account Specification

## Purpose

账号（注册、登录、会话、退出）由「我的秘书」的线上账号服务提供，博客自己不存账号与密码；站点只负责注册、登录、账号与协议页面，以及登录态的保持、续期与保护，使需要登录的页面与工具能够识别并保护用户身份。

## Requirements

### Requirement: 发送验证码接口
系统 MUST 提供 POST /api/v1/auth/email/send-code，接收 email 与 purpose；purpose 为 register 且该邮箱未注册时，向该邮箱发送一封含 6 位数字验证码的邮件，返回 200 与 resendAfterSeconds（60）。响应 MUST NOT 含验证码；邮箱忽略首尾空格与大小写。purpose 的其他取值 MUST 被拒绝。

#### Scenario: 发送成功
- **GIVEN** alice@example.com 没有账号
- **WHEN** 客户端提交 {"email":"  Alice@Example.com ","purpose":"register"}
- **THEN** 响应状态码 200，正文为 {"resendAfterSeconds":60}；邮件发往 alice@example.com，主题为「【curryxu】验证码」，正文含 6 位数字验证码与「10 分钟内有效」；响应正文中不含该验证码

#### Scenario: 邮箱已注册
- **GIVEN** alice@example.com 已有账号
- **WHEN** 客户端提交 {"email":"alice@example.com","purpose":"register"}
- **THEN** 响应状态码 409，message 为「该邮箱已注册」，没有发出邮件

#### Scenario: 邮箱格式错误
- **GIVEN** 客户端准备提交邮箱 alice@
- **WHEN** 客户端提交 {"email":"alice@","purpose":"register"}
- **THEN** 响应状态码 400，message 为「邮箱格式不正确」，没有发出邮件

#### Scenario: 不支持的用途
- **GIVEN** alice@example.com 已有账号
- **WHEN** 客户端提交 {"email":"alice@example.com","purpose":"reset_password"}
- **THEN** 响应状态码 400，没有发出邮件

### Requirement: 验证码发送频率限制
系统 MUST 对同一邮箱与用途限制验证码的发送：距上一次成功发送不足 60 秒时拒绝；任意滚动 1 小时内最多成功发送 5 次。拒绝时 MUST 返回 429 与 retryAfterSeconds，并且 MUST NOT 发出邮件。

#### Scenario: 冷却期内再次请求
- **GIVEN** 20 秒前已向 alice@example.com 成功发送一封验证码
- **WHEN** 客户端再次请求向该邮箱发送注册验证码
- **THEN** 响应状态码 429，message 为「发送太频繁，请 40 秒后再试」，retryAfterSeconds 为 40，没有发出邮件

#### Scenario: 一小时内第六次请求
- **GIVEN** 过去 1 小时内已向 alice@example.com 成功发送 5 封验证码，距最近一次已过 61 秒
- **WHEN** 客户端再次请求
- **THEN** 响应状态码 429，message 为「该邮箱发送验证码次数过多，请稍后再试」，retryAfterSeconds 为从最早一次发送起满 1 小时所剩的秒数，没有发出邮件

#### Scenario: 冷却期结束后可再次发送
- **GIVEN** 61 秒前已向 alice@example.com 成功发送一封验证码
- **WHEN** 客户端再次请求
- **THEN** 响应状态码 200，发出新的验证码邮件

### Requirement: 验证码邮件发送失败
邮件服务发送失败时，系统 MUST 返回 503 与「邮件发送失败，请稍后重试」；该次失败 MUST NOT 计入冷却与每小时上限，也 MUST NOT 使该邮箱上一封尚未使用的验证码失效。

#### Scenario: 邮件服务拒绝发送
- **GIVEN** 邮件服务拒绝发送
- **WHEN** 客户端请求向 alice@example.com 发送注册验证码
- **THEN** 响应状态码 503，message 为「邮件发送失败，请稍后重试」

#### Scenario: 失败不占冷却与次数
- **GIVEN** 过去 1 小时内已向 alice@example.com 成功发送 4 封验证码，距最近一次已过 70 秒，现在邮件服务拒绝发送，客户端的请求得到 503
- **WHEN** 邮件服务恢复后，客户端立即再次请求
- **THEN** 响应状态码 200，发出新的验证码邮件

#### Scenario: 失败后旧验证码仍有效
- **GIVEN** 70 秒前向 alice@example.com 发送过验证码 123456，现在邮件服务拒绝发送，客户端的请求得到 503
- **WHEN** 客户端用验证码 123456 与合格密码提交注册
- **THEN** 响应状态码 201

### Requirement: 验证码校验规则
系统 MUST 使验证码在签发后 10 分钟内有效、只能使用一次，且同一邮箱同一用途只有最新签发的一封有效；对同一验证码连续 5 次错误尝试后 MUST 使其作废。任何验证不通过的情形 MUST 返回 400 与相同的「验证码错误或已过期」。

#### Scenario: 验证码已过期
- **GIVEN** 验证码 123456 签发于 11 分钟前
- **WHEN** 客户端用该验证码提交注册
- **THEN** 响应状态码 400，message 为「验证码错误或已过期」

#### Scenario: 验证码不能重复使用
- **GIVEN** 验证码 123456 已被一次成功的注册使用
- **WHEN** 客户端用同一邮箱与验证码 123456 再次提交注册
- **THEN** 响应状态码 400，message 为「验证码错误或已过期」

#### Scenario: 新验证码取代旧验证码
- **GIVEN** 先后向 alice@example.com 发送了验证码 111111 与 222222，间隔 61 秒
- **WHEN** 客户端先用 111111 提交注册，再用 222222 提交注册
- **THEN** 第一次响应状态码 400，第二次响应状态码 201

#### Scenario: 第五次错误尝试使验证码作废
- **GIVEN** 验证码 123456 已被连续 5 次错误的验证码尝试
- **WHEN** 客户端用正确的验证码 123456 与合格密码提交注册
- **THEN** 响应状态码 400，message 为「验证码错误或已过期」，没有创建账号

### Requirement: 注册接口
系统 MUST 提供 POST /api/v1/auth/register，接收 email、code 与 password；三者均合格时创建账号，返回 201 与 accessToken、refreshToken、isNew（true）和 user；昵称取邮箱 @ 之前的部分（至多 64 个字符）。同一规范化邮箱 MUST 至多对应一个账号。

#### Scenario: 注册成功
- **GIVEN** alice@example.com 已收到验证码 123456，没有账号
- **WHEN** 客户端提交 {"email":"alice@example.com","code":"123456","password":"abc12345"}
- **THEN** 响应状态码 201，正文含 accessToken、refreshToken、isNew 为 true，user.nickname 为「alice」，user 只含 id、nickname、avatarUrl、timezone 四个字段，不含邮箱、密码与哈希

#### Scenario: 验证码错误时不创建账号
- **GIVEN** alice@example.com 已收到验证码 123456
- **WHEN** 客户端提交验证码 000000 与合格密码
- **THEN** 响应状态码 400，message 为「验证码错误或已过期」；随后用 alice@example.com 与该密码登录，响应状态码 401

#### Scenario: 邮箱格式错误
- **GIVEN** 客户端准备提交邮箱 alice@
- **WHEN** 客户端提交 {"email":"alice@","code":"123456","password":"abc12345"}
- **THEN** 响应状态码 400，message 为「邮箱格式不正确」，没有创建账号

#### Scenario: 并发注册只创建一个账号
- **GIVEN** alice@example.com 已收到验证码 123456
- **WHEN** 客户端同时提交两个内容相同的注册请求
- **THEN** 恰好一个响应状态码为 201，另一个为 400 或 409，账号库中该邮箱只有一个账号

### Requirement: 密码规则
系统 MUST 要求密码为 8 至 64 个字符且同时含字母与数字；不合格时 MUST 返回 400 与具体原因，不创建账号，也不消耗验证码。该检查先于验证码校验。

#### Scenario: 密码过短
- **GIVEN** alice@example.com 已收到验证码 123456
- **WHEN** 客户端提交密码 abc1234
- **THEN** 响应状态码 400，message 为「密码至少需要 8 位」

#### Scenario: 密码缺少数字
- **GIVEN** alice@example.com 已收到验证码 123456
- **WHEN** 客户端提交密码 abcdefgh
- **THEN** 响应状态码 400，message 为「密码需要同时包含字母和数字」

#### Scenario: 密码超过 64 位
- **GIVEN** alice@example.com 已收到验证码 123456
- **WHEN** 客户端提交由 65 个字符组成且含字母与数字的密码
- **THEN** 响应状态码 400，message 为「密码最多 64 位」

#### Scenario: 密码不合格时不消耗验证码
- **GIVEN** alice@example.com 已收到验证码 123456
- **WHEN** 客户端先用密码 abc1234 提交注册并得到 400，再用验证码 123456 与密码 abc12345 提交注册
- **THEN** 第二次响应状态码为 201

### Requirement: 密码存储
系统 MUST 仅存储每个密码带盐的慢速单向哈希值；明文密码与哈希值 MUST NOT 出现在任何接口响应中。

#### Scenario: 账号库里没有明文密码
- **GIVEN** alice@example.com 与 bob@example.com 都以密码 abc12345 注册成功
- **WHEN** 读取账号库中两个账号的密码字段
- **THEN** 两个字段都不等于 abc12345，且两个字段的值互不相同

#### Scenario: 响应里没有密码与哈希
- **GIVEN** alice@example.com 以密码 abc12345 注册成功
- **WHEN** 检查注册、登录与 GET /api/v1/users/me 的响应正文
- **THEN** 正文中不含 abc12345 与账号库中的密码字段值

### Requirement: 登录接口
系统 MUST 提供 POST /api/v1/auth/login，接收 email 与 password；凭据正确时返回 200 与 accessToken、refreshToken、isNew（false）和 user，邮箱忽略首尾空格与大小写。

#### Scenario: 登录成功
- **GIVEN** alice@example.com 已注册，密码为 abc12345
- **WHEN** 客户端提交 {"email":"alice@example.com","password":"abc12345"}
- **THEN** 响应状态码 200，正文含 accessToken、refreshToken、isNew 为 false，user.nickname 为「alice」，user 只含 id、nickname、avatarUrl、timezone 四个字段

#### Scenario: 邮箱大小写与空格不影响登录
- **GIVEN** alice@example.com 已注册，密码为 abc12345
- **WHEN** 客户端提交邮箱「  ALICE@Example.com 」与密码 abc12345
- **THEN** 响应状态码 200

#### Scenario: 含令牌的响应不被缓存
- **GIVEN** alice@example.com 已注册，密码为 abc12345
- **WHEN** 客户端提交正确的邮箱与密码
- **THEN** 响应头 Cache-Control 含 no-store

### Requirement: 登录失败响应统一
系统 MUST 对邮箱未注册、邮箱格式不合法、密码错误和账号不可用的登录请求，返回相同的 401 与「邮箱或密码错误」，不泄露邮箱是否已注册。

#### Scenario: 密码错误
- **GIVEN** alice@example.com 已注册，密码为 abc12345
- **WHEN** 客户端提交该邮箱与密码 wrong12345
- **THEN** 响应状态码 401，message 为「邮箱或密码错误」

#### Scenario: 邮箱未注册
- **GIVEN** nobody@example.com 没有账号
- **WHEN** 客户端提交该邮箱与密码 abc12345
- **THEN** 响应状态码 401，message 与密码错误时逐字相同

#### Scenario: 邮箱格式不合法
- **GIVEN** 客户端准备提交邮箱 alice@
- **WHEN** 客户端提交 {"email":"alice@","password":"abc12345"}
- **THEN** 响应状态码 401，message 与密码错误时逐字相同

#### Scenario: 账号不可用
- **GIVEN** alice@example.com 已注册，密码为 abc12345，其账号状态已被置为不可用
- **WHEN** 客户端提交该邮箱与正确密码
- **THEN** 响应状态码 401，message 与密码错误时逐字相同，响应中没有令牌

### Requirement: 登录失败锁定
系统 MUST 在同一账号连续 5 次密码错误后锁定该账号的密码登录 15 分钟；锁定期间 MUST 返回 429 与 retryAfterSeconds，即使密码正确；一次登录成功 MUST 使失败次数清零。

#### Scenario: 第五次失败后被锁定
- **GIVEN** alice@example.com 已连续 5 次密码错误
- **WHEN** 客户端用正确密码 abc12345 登录
- **THEN** 响应状态码 429，message 为「登录失败次数过多，账号已临时锁定，请 15 分钟后再试」，retryAfterSeconds 在 895 到 900 之间

#### Scenario: 锁定到期后恢复
- **GIVEN** alice@example.com 的锁定已过 15 分钟
- **WHEN** 客户端用正确密码登录
- **THEN** 响应状态码 200

#### Scenario: 登录成功使失败次数清零
- **GIVEN** alice@example.com 已连续 4 次密码错误
- **WHEN** 客户端先用正确密码登录成功，再连续 4 次用错误密码登录，然后用正确密码登录
- **THEN** 最后一次响应状态码为 200，账号没有被锁定

### Requirement: 令牌与续期接口
系统 MUST 签发有效期为 2 小时的访问令牌与 30 天的刷新令牌（两者均为配置项），令牌载荷只含 sub、iat、exp；POST /api/v1/auth/refresh 接收 refreshToken，对有效的刷新令牌返回 201 与新的 accessToken、refreshToken，其余情形返回 401 与「refresh token 已过期，请重新登录」。访问令牌 MUST NOT 被当作刷新令牌接受。

#### Scenario: 续期成功
- **GIVEN** 客户端持有 alice 登录得到的刷新令牌 R1
- **WHEN** 客户端提交 {"refreshToken":"R1"}
- **THEN** 响应状态码 201，正文含新的 accessToken 与 refreshToken；用新的 accessToken 请求 GET /api/v1/users/me，响应状态码 200

#### Scenario: 刷新令牌已过期或被篡改
- **GIVEN** 客户端持有已过期的刷新令牌，以及一个中间被改动了一个字符的刷新令牌
- **WHEN** 客户端分别提交这两个令牌
- **THEN** 两次响应状态码都是 401，message 为「refresh token 已过期，请重新登录」

#### Scenario: 访问令牌不能用来续期
- **GIVEN** 客户端持有 alice 登录得到的访问令牌
- **WHEN** 客户端把它作为 refreshToken 提交
- **THEN** 响应状态码 401，message 为「refresh token 已过期，请重新登录」

#### Scenario: 令牌载荷与有效期
- **GIVEN** alice 刚登录成功
- **WHEN** 解码登录响应中的两个令牌的载荷
- **THEN** 载荷都只含 sub、iat、exp；访问令牌的 exp 减 iat 为 7200 秒，刷新令牌为 2592000 秒

### Requirement: 退出接口
系统 MUST 提供 POST /api/v1/auth/logout，无需令牌，返回 200 与 {"success":true}；退出接口 MUST NOT 使任何已签发的令牌失效。

#### Scenario: 未带令牌退出
- **GIVEN** 客户端没有携带任何令牌
- **WHEN** 客户端请求 POST /api/v1/auth/logout
- **THEN** 响应状态码 200，正文为 {"success":true}

#### Scenario: 退出不使令牌失效
- **GIVEN** alice 已登录并持有访问令牌
- **WHEN** 客户端请求 POST /api/v1/auth/logout，随后用该访问令牌请求 GET /api/v1/users/me
- **THEN** 后一个请求的响应状态码为 200

### Requirement: 当前用户接口
系统 MUST 提供 GET /api/v1/users/me，凭有效的访问令牌（Authorization: Bearer）返回 200 与 id、nickname、avatarUrl、timezone、createdAt，不含邮箱与密码。缺少令牌、令牌无效或过期、刷新令牌、账号不可用时 MUST 返回 401；用户 MUST 只能读到自己的资料。

#### Scenario: 读取自己的资料
- **GIVEN** alice 与 bob 各自登录，各持有访问令牌
- **WHEN** 客户端用 alice 的访问令牌请求 GET /api/v1/users/me
- **THEN** 响应状态码 200，正文只含 id、nickname、avatarUrl、timezone、createdAt 五个字段，nickname 为「alice」、timezone 为「Asia/Shanghai」，正文中不含 bob 的 id 与昵称，不含邮箱

#### Scenario: 缺少令牌
- **GIVEN** 客户端没有携带 Authorization 头
- **WHEN** 客户端请求 GET /api/v1/users/me
- **THEN** 响应状态码 401，message 为「缺少 Authorization header」

#### Scenario: 令牌过期、被篡改或是刷新令牌
- **GIVEN** 客户端持有已过期的访问令牌、被改动了一个字符的访问令牌，以及 alice 的刷新令牌
- **WHEN** 客户端分别用这三个令牌请求 GET /api/v1/users/me
- **THEN** 三次响应状态码都是 401，message 为「token 无效或已过期」

#### Scenario: 账号状态不可用
- **GIVEN** alice 持有未过期的访问令牌，其账号状态已被置为不可用
- **WHEN** 客户端用该令牌请求 GET /api/v1/users/me
- **THEN** 响应状态码 401

#### Scenario: 带登录态的响应不被缓存
- **GIVEN** alice 已登录并持有访问令牌
- **WHEN** 客户端用该令牌请求 GET /api/v1/users/me
- **THEN** 响应头 Cache-Control 含 no-store

### Requirement: 协议文档接口
系统 MUST 无需登录地提供 GET /api/v1/legal/terms 与 /api/v1/legal/privacy，返回 200 与 version、html；GET /api/v1/legal/version 返回 termsVersion 与 privacyVersion。没有生效文档时 MUST 返回 404。版本号变更并重启后，只有新版本生效。

#### Scenario: 获取当前协议
- **GIVEN** 生效的协议版本为 2026-12-03
- **WHEN** 未带令牌的客户端请求 GET /api/v1/legal/terms 与 GET /api/v1/legal/version
- **THEN** 第一个响应状态码 200，正文的 version 为「2026-12-03」且 html 非空；第二个响应正文为 {"termsVersion":"2026-12-03","privacyVersion":"2026-12-03"}

#### Scenario: 公开文档可被共享缓存
- **GIVEN** 生效的用户协议版本为 2026-12-03
- **WHEN** 客户端请求 GET /api/v1/legal/terms，随后带着响应的 ETag 作为 If-None-Match 再次请求
- **THEN** 第一个响应头含 Cache-Control: public 与 ETag，第二个响应状态码为 304

#### Scenario: 没有生效文档
- **GIVEN** 协议文档表中没有生效的用户协议
- **WHEN** 客户端请求 GET /api/v1/legal/terms
- **THEN** 响应状态码 404

#### Scenario: 版本升级后只有新版本生效
- **GIVEN** 协议版本常量由 2026-12-03 改为 2026-12-10 并重启
- **WHEN** 客户端请求 GET /api/v1/legal/version
- **THEN** 正文的 termsVersion 与 privacyVersion 都是「2026-12-10」，协议文档表中版本 2026-12-03 的记录不再生效

### Requirement: 协议同意接口
系统 MUST 提供 POST /api/v1/legal/agree，需要访问令牌；请求的 version 与当前生效的用户协议版本一致时，记录该账号同意的版本与时间并返回 200 与 {"success":true}，否则返回 400 与「Invalid or outdated version」。

#### Scenario: 同意当前版本
- **GIVEN** alice 已登录，当前生效的用户协议版本为 2026-12-03
- **WHEN** 客户端提交 {"version":"2026-12-03"}
- **THEN** 响应状态码 200，正文为 {"success":true}；账号库中 alice 的同意版本为「2026-12-03」，同意时间与请求时间相差不超过 5 秒

#### Scenario: 版本不是当前版本
- **GIVEN** alice 已登录，当前生效的用户协议版本为 2026-12-03
- **WHEN** 客户端提交 {"version":"2026-12-02"}
- **THEN** 响应状态码 400，message 为「Invalid or outdated version」，alice 的同意版本没有变化

#### Scenario: 未登录
- **GIVEN** 客户端没有携带 Authorization 头
- **WHEN** 客户端提交 {"version":"2026-12-03"}
- **THEN** 响应状态码 401，没有记录任何同意

### Requirement: 接口来源限流
系统 MUST 对同一来源地址的发送验证码、注册和登录请求合计限制为每个 60 秒窗口最多 10 次，第 11 次起返回 429、「操作太频繁，请稍后再试」、retryAfterSeconds 与 Retry-After 头；续期、退出、当前用户与协议接口不计入。来源地址取受信任代理追加的最后一项，访客自带的转发头 MUST NOT 被采信。

#### Scenario: 超出限额
- **GIVEN** 来源 203.0.113.7 在 60 秒内已提交 10 次登录
- **WHEN** 该来源提交第 11 次登录
- **THEN** 响应状态码 429，message 为「操作太频繁，请稍后再试」，retryAfterSeconds 与 Retry-After 头一致且在 1 到 60 之间，该次请求没有触发密码校验与失败计数

#### Scenario: 不同来源互不影响
- **GIVEN** 来源 203.0.113.7 在 60 秒内已提交 10 次登录
- **WHEN** 来源 203.0.113.8 提交登录
- **THEN** 该请求被正常处理

#### Scenario: 窗口过后恢复
- **GIVEN** 来源 203.0.113.7 在 60 秒内已提交 10 次登录并被拒绝
- **WHEN** 距其第一次请求已过 61 秒，该来源再次提交登录
- **THEN** 该请求被正常处理

#### Scenario: 其他接口不计入限额
- **GIVEN** 来源 203.0.113.7 在 60 秒内已提交 10 次登录
- **WHEN** 该来源请求 POST /api/v1/auth/refresh、POST /api/v1/auth/logout、GET /api/v1/users/me 与 GET /api/v1/legal/terms
- **THEN** 四个请求都没有得到 429

#### Scenario: 伪造的转发头不能绕过限额
- **GIVEN** 受信任代理追加的真实来源地址为 203.0.113.7，该来源在 60 秒内已提交 10 次登录
- **WHEN** 该来源再次提交登录，每次请求自带不同的 X-Forwarded-For 首项
- **THEN** 响应状态码 429

#### Scenario: 多个应用实例合计计数
- **GIVEN** 两个应用实例共用同一个账号库，来源 203.0.113.7 在 60 秒内向实例甲提交了 6 次登录、向实例乙提交了 4 次登录
- **WHEN** 该来源向实例甲提交第 11 次登录
- **THEN** 响应状态码 429，该次请求没有触发密码校验与失败计数

### Requirement: 接口错误格式
系统 MUST 以 application/problem+json 返回所有错误，除 type、title、status、detail 外还带 statusCode、message、error；输入校验失败 MUST 返回 400（不是 422），此时 message 为字符串数组；429 另带 retryAfterSeconds；未预期的服务端错误 MUST 返回 500 且不泄露内部细节。

#### Scenario: 业务错误
- **GIVEN** alice@example.com 已注册
- **WHEN** 客户端以错误密码登录
- **THEN** 响应的 Content-Type 为 application/problem+json，status 与 statusCode 为 401，title 与 error 为「Unauthorized」，message 与 detail 为「邮箱或密码错误」

#### Scenario: 输入校验失败
- **GIVEN** 客户端准备提交缺少 password 字段的注册请求
- **WHEN** 客户端提交 {"email":"alice@example.com","code":"123456"}
- **THEN** 响应状态码 400，message 是非空的字符串数组，没有创建账号

#### Scenario: 限流错误带重试秒数
- **GIVEN** 来源 203.0.113.7 在 60 秒内已提交 10 次登录
- **WHEN** 该来源提交第 11 次登录
- **THEN** 正文含整数 retryAfterSeconds

#### Scenario: 未预期的服务端错误
- **GIVEN** 账号库的连接被断开
- **WHEN** 客户端以任意凭据登录
- **THEN** 响应状态码 500，正文的 message 为「Internal server error」，正文与响应头中不含堆栈、SQL 与主机名

### Requirement: 接口日志不含凭据
系统 MUST NOT 让密码、验证码、访问令牌、刷新令牌与邮箱地址出现在认证接口输出的日志中，也 MUST NOT 记录请求体原文；请求成功与失败时都一样。

#### Scenario: 日志不含凭据
- **GIVEN** 客户端以密码 S3cret-pass1、验证码 123456 通过认证接口完成发送验证码、注册、登录与续期
- **WHEN** 检查认证接口在此期间输出的全部日志
- **THEN** 日志中不含该密码、该验证码、任何令牌和邮箱地址

#### Scenario: 失败请求的日志也不含凭据
- **GIVEN** 客户端以邮箱 alice@example.com 与错误密码 Wr0ng-pass1 登录并得到 401，以验证码 000000 注册并得到 400，并以已过期的访问令牌请求 GET /api/v1/users/me 得到 401
- **WHEN** 检查认证接口在此期间输出的全部日志
- **THEN** 日志中不含该密码、该验证码、该令牌、邮箱地址，也不含这三个请求体的原文

### Requirement: 邮箱验证码注册并自动登录
系统 MUST 在访客提交邮箱、该邮箱收到的 6 位验证码和符合规则的密码后创建账号，并使访客立即处于登录状态。注册失败时 MUST NOT 创建账号，并保留访客已输入的内容。

#### Scenario: 注册成功并自动登录
- **GIVEN** 访客位于 /register，已勾选协议，邮箱 alice@example.com 收到了验证码 123456
- **WHEN** 访客填写该邮箱、验证码 123456 和密码 abc12345，点击「注册并登录」
- **THEN** 浏览器地址变为 /，随后访问 /account，页面显示昵称「alice」

#### Scenario: 验证码错误时不创建账号
- **GIVEN** 访客位于 /register，已勾选协议，认证服务判定验证码错误
- **WHEN** 访客填写邮箱、验证码 000000 和密码 abc12345，点击「注册并登录」
- **THEN** 地址仍为 /register，表单上方出现提示「验证码错误或已过期」，邮箱、验证码、密码三个输入框保留所填内容，随后访问 /account 会被引导到 /login

### Requirement: 发送注册验证码
系统 MUST 在访客填写格式正确的邮箱并已勾选协议后，向该邮箱请求发送注册验证码，并在冷却期内禁止重复发送，冷却秒数以认证服务返回为准；认证服务要求等待超过 60 秒时，MUST 只显示它给出的提示，不倒计时。

#### Scenario: 发送成功后进入冷却
- **GIVEN** 访客位于 /register，邮箱格式正确，已勾选协议，认证服务返回冷却 60 秒
- **WHEN** 访客点击「获取验证码」
- **THEN** 页面出现提示「验证码已发送，请查收邮件（可能在垃圾邮件里）」，按钮文字变为「60 秒后重发」且不可点击，倒数到 0 后恢复为「获取验证码」

#### Scenario: 邮箱已注册
- **GIVEN** 认证服务对该邮箱返回「该邮箱已注册」
- **WHEN** 访客点击「获取验证码」
- **THEN** 邮箱输入框下方出现「该邮箱已注册」和指向 /login 的链接「去登录」，按钮没有进入冷却，仍可再次点击

#### Scenario: 请求过于频繁
- **GIVEN** 认证服务返回「发送太频繁，请 40 秒后再试」，并告知剩余 40 秒
- **WHEN** 访客点击「获取验证码」
- **THEN** 页面显示「发送太频繁，请 40 秒后再试」，按钮文字变为「40 秒后重发」并按秒倒数

#### Scenario: 每小时发送次数用尽
- **GIVEN** 认证服务返回「该邮箱发送验证码次数过多，请稍后再试」，并告知剩余 1800 秒
- **WHEN** 访客点击「获取验证码」
- **THEN** 页面显示「该邮箱发送验证码次数过多，请稍后再试」，按钮文字仍为「获取验证码」且可再次点击，页面上没有倒计时数字

#### Scenario: 邮件发送失败时可立即重试
- **GIVEN** 认证服务返回「邮件发送失败，请稍后重试」
- **WHEN** 访客点击「获取验证码」
- **THEN** 页面显示「邮件发送失败，请稍后重试」，邮箱、验证码、密码输入框保留所填内容，按钮没有进入冷却，可立即再次点击

### Requirement: 注册输入校验
系统 MUST 在提交注册前按协议、邮箱、验证码、密码的顺序检查输入，在对应输入框下方提示发现的第一个问题并把焦点移到该输入框，且 MUST NOT 向认证服务发出任何请求。邮箱须形如 name@host.tld，验证码须为 6 位数字，密码须为 8 至 64 位且同时含字母与数字。

#### Scenario: 密码过短
- **GIVEN** 访客已勾选协议，邮箱格式正确，验证码为 6 位数字
- **WHEN** 访客填写密码 abc1234 并点击「注册并登录」
- **THEN** 密码输入框下方出现「密码至少需要 8 位」，焦点位于密码输入框，没有向认证服务发出请求

#### Scenario: 密码缺少数字
- **GIVEN** 访客已勾选协议，邮箱格式正确，验证码为 6 位数字
- **WHEN** 访客填写密码 abcdefgh 并点击「注册并登录」
- **THEN** 密码输入框下方出现「密码需要同时包含字母和数字」，没有向认证服务发出请求

#### Scenario: 密码超过 64 位
- **GIVEN** 访客已勾选协议，邮箱格式正确，验证码为 6 位数字
- **WHEN** 访客填写由 65 个字符组成且含字母与数字的密码并点击「注册并登录」
- **THEN** 密码输入框下方出现「密码最多 64 位」，没有向认证服务发出请求

#### Scenario: 验证码不是 6 位数字
- **GIVEN** 访客已勾选协议，邮箱格式正确
- **WHEN** 访客填写验证码 12345 并点击「注册并登录」
- **THEN** 验证码输入框下方出现「请输入邮箱收到的 6 位验证码」，没有向认证服务发出请求

#### Scenario: 邮箱格式错误
- **GIVEN** 访客已勾选协议
- **WHEN** 访客填写邮箱 alice@ 并点击「获取验证码」或「注册并登录」
- **THEN** 邮箱输入框下方出现「请输入正确的邮箱地址」，没有向认证服务发出请求

#### Scenario: 多个问题只提示第一个
- **GIVEN** 访客已勾选协议
- **WHEN** 访客填写邮箱 alice@、验证码 123、密码 abc 并点击「注册并登录」
- **THEN** 页面只出现「请输入正确的邮箱地址」一条输入提示

### Requirement: 注册须同意协议
系统 MUST 在访客勾选同意《用户协议》和《隐私政策》之前，既不请求验证码也不提交注册；「获取验证码」和「注册并登录」保持可点击，点击时说明原因。注册成功后 MUST 记录该账号同意的协议版本。

#### Scenario: 未勾选时请求验证码
- **GIVEN** 访客位于 /register，协议复选框未勾选，邮箱已填写
- **WHEN** 访客点击「获取验证码」
- **THEN** 页面出现「请先勾选同意《用户协议》和《隐私政策》」，没有向认证服务发出请求，按钮仍可点击

#### Scenario: 未勾选时提交注册
- **GIVEN** 访客位于 /register，协议复选框未勾选，邮箱、验证码、密码均已填写且合格
- **WHEN** 访客点击「注册并登录」
- **THEN** 页面出现「请先勾选同意《用户协议》和《隐私政策》」，没有向认证服务发出请求

#### Scenario: 注册成功后记录协议版本
- **GIVEN** 注册提交时认证服务当前生效的协议版本为「2026-12-03」，访客已勾选协议
- **WHEN** 注册成功
- **THEN** 认证服务记录到该账号同意的协议版本为「2026-12-03」

#### Scenario: 记录失败不影响注册
- **GIVEN** 认证服务拒绝了协议版本的记录请求
- **WHEN** 访客注册成功
- **THEN** 访客仍处于登录状态，地址为 /，账号没有被撤销

### Requirement: 协议页面
系统 MUST 在 /legal/terms 与 /legal/privacy 向任何访客展示当前生效的《用户协议》《隐私政策》的版本号与正文；正文中的脚本和未经允许的 HTML MUST 在展示前被移除。

#### Scenario: 从注册页打开协议
- **GIVEN** 认证服务当前协议版本为「2026-12-03」
- **WHEN** 访客在 /register 点击《用户协议》链接
- **THEN** 浏览器在新标签页打开 /legal/terms，页面显示版本号「2026-12-03」和协议正文，注册页上已填写的内容保持不变

#### Scenario: 正文含脚本时被移除
- **GIVEN** 认证服务返回的协议正文含 script 标签和带 onerror 属性的图片标签，以及一段普通段落
- **WHEN** 访客打开 /legal/terms
- **THEN** 页面没有执行任何脚本，页面文本中不出现脚本内容，普通段落正常显示

#### Scenario: 协议内容无法加载
- **GIVEN** 认证服务没有响应
- **WHEN** 访客打开 /legal/terms
- **THEN** 响应状态码为 503，页面显示「协议内容暂时无法加载，请稍后重试」和「重试」链接

### Requirement: 邮箱密码登录
系统 MUST 在访客提交已注册邮箱和正确密码后使其登录，邮箱的大小写与首尾空格不影响匹配；密码输入框 MUST 提供「显示密码」开关，并允许粘贴。

#### Scenario: 登录成功
- **GIVEN** alice@example.com 已注册，密码为 abc12345
- **WHEN** 访客在 /login 填写该邮箱和密码，点击「登录」
- **THEN** 浏览器地址变为 /，随后访问 /account，页面显示昵称「alice」

#### Scenario: 邮箱大小写与空格不影响登录
- **GIVEN** alice@example.com 已注册，密码为 abc12345
- **WHEN** 访客在 /login 填写邮箱「  ALICE@Example.com 」和密码 abc12345，点击「登录」
- **THEN** 登录成功，地址变为 /

#### Scenario: 显示与隐藏密码
- **GIVEN** 访客在 /login 的密码输入框粘贴了 abc12345
- **WHEN** 访客点击「显示密码」
- **THEN** 密码输入框以明文显示 abc12345，按钮文字变为「隐藏密码」；再次点击后输入框恢复为遮蔽显示

#### Scenario: 输入为空时不发请求
- **GIVEN** 访客位于 /login
- **WHEN** 访客在邮箱为空或格式错误时点击「登录」，或在邮箱正确、密码为空时点击「登录」
- **THEN** 邮箱输入框下方出现「请输入正确的邮箱地址」，或密码输入框下方出现「请输入密码」，没有向认证服务发出请求

### Requirement: 登录后的去向
系统 MUST 在登录或注册成功后，把用户带到 next 参数指定的站内路径；next 缺失、不是以单个「/」开头的站内路径时 MUST 去首页 /。已登录用户访问 /login 或 /register 时 MUST 同样被带走。

#### Scenario: 回到来源页
- **GIVEN** 访客位于 /login?next=%2Faccount
- **WHEN** 访客登录成功
- **THEN** 浏览器地址为 /account

#### Scenario: 站外地址被忽略
- **GIVEN** 访客位于 /login?next=https%3A%2F%2Fevil.example%2F
- **WHEN** 访客登录成功
- **THEN** 浏览器地址为本站的 /，主机名没有变化

#### Scenario: 以双斜杠开头的地址被忽略
- **GIVEN** 访客位于 /login?next=%2F%2Fevil.example
- **WHEN** 访客登录成功
- **THEN** 浏览器地址为本站的 /，主机名没有变化

#### Scenario: 已登录用户访问登录页
- **GIVEN** 用户已登录
- **WHEN** 用户访问 /login?next=%2Faccount
- **THEN** 地址变为 /account，页面不显示登录表单

#### Scenario: 已登录用户访问注册页
- **GIVEN** 用户已登录
- **WHEN** 用户访问 /register
- **THEN** 地址变为 /，页面不显示注册表单

### Requirement: 登录页与注册页互通
系统 MUST 在登录页的表单下方提供「还没有账号？去注册」入口，其中「去注册」是指向 /register 的链接；登录页带有合法的 next 参数时，链接 MUST 带上同一个 next（经编码），next 缺失或不合法时 MUST NOT 带 next。注册页在提示邮箱已注册时给出的「去登录」链接 MUST 同样保留 next。

#### Scenario: 登录页有注册入口
- **GIVEN** 访客位于 /login
- **WHEN** 访客查看表单下方
- **THEN** 出现文字「还没有账号？去注册」，其中「去注册」是指向 /register 的链接

#### Scenario: 注册入口保留来源页
- **GIVEN** 访客位于 /login?next=%2Faccount
- **WHEN** 访客点击「去注册」，并在注册页完成注册
- **THEN** 点击后地址为 /register?next=%2Faccount，注册成功后浏览器地址为 /account

#### Scenario: 不合法的 next 不被带到注册页
- **GIVEN** 访客位于 /login?next=https%3A%2F%2Fevil.example%2F
- **WHEN** 访客查看「去注册」链接
- **THEN** 链接指向 /register，地址里没有 next 参数

#### Scenario: 邮箱已注册时的去登录链接保留来源页
- **GIVEN** 访客位于 /register?next=%2Faccount，认证服务对该邮箱返回「该邮箱已注册」
- **WHEN** 访客点击「获取验证码」
- **THEN** 邮箱输入框下方出现的「去登录」链接指向 /login?next=%2Faccount

### Requirement: 登录失败的提示
系统 MUST 在登录失败时就地显示认证服务给出的原因，并保留已输入的邮箱与密码；对未知邮箱与错误密码 MUST 显示完全相同的「邮箱或密码错误」，不泄露邮箱是否已注册。

#### Scenario: 密码错误
- **GIVEN** alice@example.com 已注册，密码为 abc12345
- **WHEN** 访客在 /login 填写该邮箱和密码 wrong12345，点击「登录」
- **THEN** 表单上方出现提示「邮箱或密码错误」，地址仍为 /login，邮箱与密码输入框保留所填内容

#### Scenario: 邮箱未注册
- **GIVEN** nobody@example.com 没有账号
- **WHEN** 访客在 /login 填写该邮箱和密码 abc12345，点击「登录」
- **THEN** 表单上方出现与密码错误时逐字相同的提示「邮箱或密码错误」

#### Scenario: 账号被临时锁定
- **GIVEN** 认证服务返回「登录失败次数过多，账号已临时锁定，请 15 分钟后再试」
- **WHEN** 访客点击「登录」
- **THEN** 表单上方显示该提示，地址仍为 /login，「登录」按钮仍可点击

### Requirement: 认证服务异常时的表现
认证服务不可达、超时或返回服务端错误（发送验证码失败时认证服务给出的专门提示除外）时，系统 MUST 在表单上方就地显示「服务暂时不可用，请稍后重试」，保留已输入的内容并允许立即重试。系统对认证服务的每次请求 MUST 在 15 秒内结束，并且 MUST NOT 影响不依赖认证服务的公开页面。

#### Scenario: 登录时认证服务不可达
- **GIVEN** 认证服务拒绝连接
- **WHEN** 访客在 /login 填写邮箱和密码，点击「登录」
- **THEN** 表单上方出现「服务暂时不可用，请稍后重试」，邮箱与密码输入框保留所填内容，再次点击「登录」会再次发出请求

#### Scenario: 认证服务无响应时超时
- **GIVEN** 认证服务对请求延迟 20 秒才响应（本地完整站点环境，用浏览器自动化工具计时）
- **WHEN** 访客点击「登录」
- **THEN** 点击后 15 秒到 17 秒之间，表单上方出现「服务暂时不可用，请稍后重试」

#### Scenario: 注册时认证服务返回服务端错误
- **GIVEN** 认证服务对注册请求返回 500
- **WHEN** 访客提交合格的注册表单
- **THEN** 表单上方出现「服务暂时不可用，请稍后重试」，邮箱、验证码、密码输入框保留所填内容，地址仍为 /register

#### Scenario: 公开页面不受影响
- **GIVEN** 认证服务整体不可用
- **WHEN** 访客打开首页
- **THEN** 响应状态码为 200，页面内容与认证服务正常时相同

### Requirement: 登录态保持与续期
系统 MUST 在访问令牌过期后用刷新令牌自动续期，使用户无需重新登录，每次续期 MUST 同时更换刷新令牌；刷新令牌被认证服务拒绝时 MUST 结束登录态；网络类失败 MUST NOT 结束登录态。

#### Scenario: 访问令牌过期后无感续期
- **GIVEN** 用户已登录，访问令牌已过期，刷新令牌有效
- **WHEN** 用户访问 /account
- **THEN** 页面显示昵称，地址没有变为 /login

#### Scenario: 续期时更换刷新令牌
- **GIVEN** 用户已登录，访问令牌已过期，刷新令牌为 R1，认证服务在续期时返回新的刷新令牌 R2
- **WHEN** 用户访问 /account，随后访问令牌再次过期，用户再次访问 /account
- **THEN** 认证服务收到的两次续期请求依次使用 R1 与 R2

#### Scenario: 刷新令牌被拒绝
- **GIVEN** 访问令牌已过期，认证服务对续期请求返回 401（例如密码已被重置）
- **WHEN** 用户访问 /account
- **THEN** 地址变为 /login?next=%2Faccount；再次访问 /account 仍被引导到登录页，没有再发出续期请求

#### Scenario: 续期时网络失败不退出登录
- **GIVEN** 访问令牌已过期，续期请求因网络错误失败
- **WHEN** 用户访问 /account
- **THEN** 页面显示「服务暂时不可用，请稍后重试」，地址没有变为 /login；认证服务恢复后刷新该页面，页面显示昵称

### Requirement: 凭据不外泄
系统 MUST NOT 让密码、验证码、访问令牌、刷新令牌和调用认证服务用的服务密钥出现在地址栏、页面脚本可读取的位置（含 document.cookie 与浏览器本地存储、页面与脚本文件的内容）或服务端日志中。会话 Cookie MUST 带 HttpOnly 与 SameSite=Lax，生产环境并带 Secure。

#### Scenario: 页面脚本读不到令牌
- **GIVEN** 用户刚登录成功
- **WHEN** 页面脚本读取 document.cookie、localStorage 与 sessionStorage 的全部内容
- **THEN** 读到的内容中不含访问令牌与刷新令牌的任何连续 20 个字符

#### Scenario: 会话 Cookie 的属性
- **GIVEN** 用户刚登录成功
- **WHEN** 检查登录响应设置的全部会话 Cookie
- **THEN** 每个会话 Cookie 都带 HttpOnly 与 SameSite=Lax；在生产配置下还带 Secure

#### Scenario: 页面与脚本里没有服务密钥
- **GIVEN** 站点配置了服务密钥 K
- **WHEN** 访客请求首页、/login、/register 的页面，并请求这些页面引用的全部脚本文件
- **THEN** 所有响应内容中都不含 K

#### Scenario: 日志不含凭据
- **GIVEN** 站点配置了服务密钥 K，访客以密码 S3cret-pass1、验证码 123456 完成注册与登录
- **WHEN** 检查站点服务端在此期间输出的全部日志
- **THEN** 日志中不含该密码、该验证码、K 和任何令牌

#### Scenario: 地址栏不含凭据
- **GIVEN** 访客完成注册与登录
- **WHEN** 检查流程中出现过的全部页面地址
- **THEN** 没有任何地址含有密码、验证码或令牌

### Requirement: 跨站写请求被拒绝
系统 MUST 拒绝来源不是本站的注册、登录、发送验证码和退出请求，并且这些请求 MUST NOT 改变任何登录态。

#### Scenario: 跨站登录请求
- **GIVEN** 请求的 Origin 为 https://evil.example，携带正确的邮箱和密码
- **WHEN** 该请求提交到本站的登录
- **THEN** 请求被拒绝，响应状态码为 403，响应没有设置会话 Cookie，认证服务没有收到任何请求

#### Scenario: 跨站退出请求
- **GIVEN** 用户已登录，请求的 Origin 为 https://evil.example
- **WHEN** 该请求提交到本站的退出
- **THEN** 响应状态码为 403，随后访问 /account 仍显示昵称

### Requirement: 认证请求来源限流
系统 MUST 在向认证服务发送验证码、注册和登录请求时，带上服务密钥和访客自己的来源地址（单个 IPv4 或 IPv6 地址，取受信任代理写入的真实地址，忽略访客自带的转发头），使认证服务按访客而不是按站点计算限额。没有配置服务密钥时 MUST 两项都不带；取不到合法的访客来源地址时 MUST 只带服务密钥。续期、取当前用户、协议文档与同意协议请求 MUST NOT 带这两项。认证服务因请求过于频繁拒绝时，MUST 在表单上方显示「操作太频繁，请稍后再试」并保留已输入的内容。

#### Scenario: 转发访客自己的来源地址
- **GIVEN** 站点配置了服务密钥 K，访客经受信任代理访问站点，代理写入的来源地址为 203.0.113.7
- **WHEN** 访客在 /login 提交登录
- **THEN** 认证服务收到的这次请求带有服务密钥 K 和来源地址 203.0.113.7，来源地址不是站点服务端自己的地址

#### Scenario: 发送验证码与注册同样带上
- **GIVEN** 站点配置了服务密钥 K，代理写入的来源地址为 203.0.113.7
- **WHEN** 访客在 /register 点击「获取验证码」，随后提交注册
- **THEN** 认证服务收到的这两次请求都带有服务密钥 K 和来源地址 203.0.113.7

#### Scenario: 访客自带的转发头不被采信
- **GIVEN** 站点配置了服务密钥 K，访客请求自带 X-Forwarded-For 值 198.51.100.9，受信任代理追加了真实来源地址 203.0.113.7
- **WHEN** 访客在 /login 提交登录
- **THEN** 认证服务收到的来源地址是 203.0.113.7，不是 198.51.100.9，也不是整条转发链

#### Scenario: 取不到合法来源地址时只带服务密钥
- **GIVEN** 站点配置了服务密钥 K，请求的转发头缺失或取到的值不是合法的 IP 地址
- **WHEN** 访客在 /login 提交登录
- **THEN** 认证服务收到的这次请求带有服务密钥 K，不带来源地址，登录仍按正常流程处理

#### Scenario: 没有配置服务密钥时两项都不带
- **GIVEN** 站点没有配置服务密钥（本地开发与测试环境），代理写入的来源地址为 203.0.113.7
- **WHEN** 访客在 /login 提交登录
- **THEN** 认证服务收到的这次请求既不带服务密钥，也不带来源地址

#### Scenario: 续期与取当前用户不带服务密钥
- **GIVEN** 站点配置了服务密钥 K，用户已登录且访问令牌已过期
- **WHEN** 用户访问 /account，站点续期并取当前用户
- **THEN** 认证服务收到的续期请求与取当前用户请求都不带服务密钥，也不带来源地址

#### Scenario: 超出限额时的提示
- **GIVEN** 认证服务对登录请求返回 429（超出限流，没有给出账号锁定的说明）
- **WHEN** 访客在 /login 填写邮箱和密码，点击「登录」
- **THEN** 表单上方出现「操作太频繁，请稍后再试」，邮箱与密码输入框保留所填内容，地址仍为 /login，「登录」按钮仍可点击

### Requirement: 退出登录
系统 MUST 在用户点击「退出登录」后立即结束登录态并回到首页，且 MUST NOT 依赖认证服务可用。

#### Scenario: 退出成功
- **GIVEN** 用户已登录，位于 /account
- **WHEN** 用户点击「退出登录」
- **THEN** 地址变为 /；随后访问 /account，地址变为 /login?next=%2Faccount

#### Scenario: 认证服务不可用时退出
- **GIVEN** 用户已登录，认证服务不可达
- **WHEN** 用户在 /account 点击「退出登录」
- **THEN** 地址变为 /；随后访问 /account，地址变为 /login?next=%2Faccount

### Requirement: 受保护页面需要登录
系统 MUST 在未登录或登录已失效的访客访问需要登录的页面时，不渲染该页面的任何受保护内容，而是引导到登录页并提示「需要登录后才能访问该页面」，登录后回到原页面；这类页面的响应 MUST 标记为不可被共享缓存。

#### Scenario: 未登录访问账号页
- **GIVEN** 访客没有任何会话
- **WHEN** 访客访问 /account
- **THEN** 地址变为 /login?next=%2Faccount，页面显示「需要登录后才能访问该页面」，页面中不含昵称等账号信息；登录成功后地址为 /account

#### Scenario: 会话已被认证服务撤销
- **GIVEN** 浏览器仍带着会话 Cookie，但认证服务对访问令牌与续期请求都返回 401（例如账号已注销）
- **WHEN** 用户访问 /account
- **THEN** 地址变为 /login?next=%2Faccount，页面显示「需要登录后才能访问该页面」，页面中不含昵称等账号信息

#### Scenario: 登录态页面不被共享缓存
- **GIVEN** 用户已登录
- **WHEN** 用户请求 /account
- **THEN** 响应头 Cache-Control 含 no-store

### Requirement: 账号入口与账号页
系统 MUST 在每个页面的页眉提供「账号」入口：访客点击后进入登录引导，已登录用户进入 /account；账号页显示昵称与「退出登录」。公开页面的内容 MUST NOT 因登录态而不同，以便被共享缓存。

#### Scenario: 访客点击账号入口
- **GIVEN** 访客位于首页
- **WHEN** 访客点击页眉的「账号」
- **THEN** 地址变为 /login?next=%2Faccount

#### Scenario: 已登录用户点击账号入口
- **GIVEN** 用户 alice@example.com 已登录，位于首页
- **WHEN** 用户点击页眉的「账号」
- **THEN** 地址变为 /account，页面显示昵称「alice」和「退出登录」按钮

#### Scenario: 公开页面不随登录态变化
- **GIVEN** 首页是公开页面
- **WHEN** 分别以访客身份和已登录用户身份请求首页
- **THEN** 两次响应的正文逐字相同，都不含 Set-Cookie 头，也都不含 private 或 no-store 的缓存指令

### Requirement: 认证页面的外观与小屏表现
登录、注册、账号和协议页面 MUST 按访客系统的外观偏好显示浅色或深色配色，不提供手动切换入口；两种外观下文字与背景的对比度 MUST ≥ 4.5:1，在 320px 宽的视口下 MUST NOT 出现横向滚动条。

#### Scenario: 浅色外观下的对比度
- **GIVEN** 访客的系统外观偏好为浅色
- **WHEN** 访客未登录时依次打开 /login、/register、/legal/terms，登录后打开 /account，对每个页面运行自动化无障碍检查
- **THEN** 每个页面的背景色为 #F7F8F8，检查报告 0 项文字对比度违规

#### Scenario: 深色外观下的对比度
- **GIVEN** 访客的系统外观偏好为深色
- **WHEN** 访客未登录时依次打开 /login、/register、/legal/terms，登录后打开 /account，对每个页面运行自动化无障碍检查
- **THEN** 每个页面的背景色为 #0F1011，检查报告 0 项文字对比度违规

#### Scenario: 320px 宽度下没有横向滚动条
- **GIVEN** 视口宽度为 320px，协议正文含一张宽表格
- **WHEN** 访客未登录时依次打开 /login、/register、/legal/terms，登录后打开 /account
- **THEN** 每个页面的内容宽度不超过视口宽度，协议页里的表格在自己的容器内横向滚动
