# account Specification

## Purpose

让访客用邮箱、验证码和密码注册成为注册用户，让注册用户用邮箱和密码登录、保持登录状态并随时退出，并由站点自己的认证接口提供这些能力，使需要登录的页面与工具能够识别并保护用户身份。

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
