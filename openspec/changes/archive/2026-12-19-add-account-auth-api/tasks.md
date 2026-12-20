# Tasks

## 1. 错误格式、限流与验证码

- [x] 1.1 实现统一错误响应（problem+json 与兼容成员、校验失败 400、500 不泄露细节）、结构化日志脱敏过滤器与来源限流（固定窗口、可信代理跳数、PostgreSQL 计数表与其迁移、表里只存来源地址的 HMAC）（Req: 接口错误格式、接口来源限流、接口日志不含凭据；Verify: pytest 集成测试用测试专用路由断言业务错误、校验失败、500 的响应体与 Content-Type，限流的第 11 次 429、来源隔离、61 秒后恢复、伪造转发头无效、两个应用实例共用同一数据库时合计计数；单元测试断言脱敏过滤器不输出密码、验证码、令牌与邮箱）
- [x] 1.2 实现发送验证码接口与邮件适配器（SES 实现、控制台实现、假实现、10 秒超时；`MAIL_BACKEND` 选择实现，生产模式拒绝控制台），建 users 与 auth_verification_codes 两张表及迁移，实现签发规则：邮箱规范化、60 秒冷却、每小时 5 次、先发后存、失败不计数、顺带清理旧记录（Req: 发送验证码接口、验证码发送频率限制、验证码邮件发送失败；Verify: pytest 连真实 PostgreSQL，假时钟断言剩余 40 秒、第 6 次被拒、61 秒后可再发，已注册邮箱得到 409 且账号由测试直接写入 users 表，邮件失败后 503，恢复后立即再请求仍得到 200，旧验证码仍可用；响应不含验证码，邮件主题为「【curryxu】验证码」，purpose 为 reset_password 得到 400；适配器测试用假 SES 客户端，断言拒绝与 10 秒超时都映射为发送失败；`Settings` 的单元测试断言 (production, console) 与缺省 APP_ENV 加 console 启动失败、(local, console) 通过；控制台实现把邮件块写入注入的流且不经 logging）

## 2. 注册与登录

- [x] 2.1 实现注册接口：邮箱与密码规则、验证码校验（10 分钟、一次性、新码取代旧码、5 次错误作废）、argon2id 哈希、令牌签发、并发只建一个账号、user 只含 id、nickname、avatarUrl、timezone（Req: 注册接口、密码规则、密码存储、验证码校验规则；Verify: pytest 覆盖注册成功与 user 字段清单、验证码错误不建账号、邮箱格式错误、并发注册，密码 7、8、64、65 位与缺字母、缺数字的边界且不消耗验证码，验证码过期、重放、被取代、第 5 次错误，库中无明文且两个账号的值不同、响应不含密码与哈希）
- [x] 2.2 实现登录接口：统一失败响应、连续 5 次失败锁定 15 分钟、成功清零、令牌响应 no-store，并用真实登录接口复核限流与错误格式中以登录触发的场景（Req: 登录接口、登录失败响应统一、登录失败锁定、接口来源限流、接口错误格式；Verify: pytest 覆盖登录成功与 user 字段清单、邮箱大小写与空格、三种失败响应逐字相同，第 5 次失败后 429 与 retryAfterSeconds、锁定到期恢复、成功后失败次数清零；同一来源第 11 次登录得到 429 且没有触发密码校验与失败计数，retryAfterSeconds 与 Retry-After 头一致，错误密码得到 problem+json 的 401）

## 3. 续期、退出与当前用户

- [x] 3.1 实现续期、退出与当前用户接口，访问与刷新令牌用两把密钥签发（Req: 令牌与续期接口、退出接口、当前用户接口、接口日志不含凭据；Verify: pytest 覆盖续期换发、过期与篡改的 401、访问令牌不能续期、刷新令牌不能访问 /users/me、载荷只含 sub、iat、exp 且有效期为 2 小时与 30 天、退出后令牌仍可用、用户 A 读不到用户 B 且正文只含五个字段、账号不可用 401、含登录态的响应 no-store；完成发码、注册、登录、续期后捕获的日志不含密码、验证码、令牌与邮箱，失败请求的日志同样不含；console 通道开启并完成发码、注册后，日志仍不含凭据与邮箱，注入的流里有验证码邮件）

## 4. 协议文档与接口客户端

- [x] 4.1 实现协议文档表与迁移、启动种子（原样拷贝 mysecretary 的 terms.html 与 privacy.html，版本 2026-12-03）、协议读取接口与同意接口（Req: 协议文档接口、协议同意接口、接口来源限流；Verify: pytest 覆盖读取当前协议与版本、无生效文档 404、升版后只有新版本生效、缓存头与 304，同意当前版本并记录时间、旧版本 400、未登录 401；同一来源提交 10 次登录后，refresh、logout、/users/me 与协议接口都没有得到 429；拷贝的两份 HTML 与 mysecretary 源文件的 sha256 一致，一次性核对，结果写入 verification.md）
- [x] 4.2 声明 OpenAPI 的成功与错误响应类型，重新生成前端接口客户端，`make check` 的契约一致性检查通过（Req: 接口错误格式；Verify: `make api-client` 后工作区无改动，`make check` 通过，生成的类型含全部接口的成功与错误体）

## Workflow follow-up

- 部署前：在 Secrets Manager 配置后端的访问与刷新两把 JWT 密钥与验证码哈希密钥，在 SSM Parameter Store 配置 SES 区域（ap-southeast-1）、发件地址 `no-reply@curryxu.com` 与可信代理跳数；基础设施把 `APP_ENV` 设为 `production`、`MAIL_BACKEND` 保持缺省的 `ses`；确认 mysecretary 的 base 栈里 `curryxu.com` 的 SES 域名身份仍有效、博客任务角色已授权 `ses:SendEmail`，并确认账号已退出 SES 沙箱（design.md D7）。
- 部署后：界面 change 上线之前没有页面，用命令行客户端对生产接口依次完成发送验证码、注册、登录，用一个真实邮箱确认验证码邮件送达。
- 基础设施 change 定 Fargate 规格时：argon2id 默认每次哈希约占 64 MiB 内存，未知邮箱登录也会哈希一次，要按并发哈希数估算内存，或给哈希加并发上限（verify S2，owner 2026-12-19 决定带到基础设施 change）。
- 开放注册之前：把协议文本换成博客专用版本并升版（owner 决定，需要替换的位置见 design.md Risks）；完成数据导出与注销（建议 change：`add-account-data-controls`）。
- 后续另开：`add-account-password-reset`（找回密码）。
