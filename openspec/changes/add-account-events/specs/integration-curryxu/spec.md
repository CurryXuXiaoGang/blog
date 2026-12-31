# Spec Delta

## ADDED Requirements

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
现阶段博客 MUST NOT 因注销通知保存账号编号、事件编号或令牌；处理通知（接受或拒绝）MUST NOT 写带账号编号、事件编号或令牌的日志。

#### Scenario: 接受后数据库与日志
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 收到一条合格通知
- **THEN** 数据库内容没有变化，日志中找不到账号编号、事件编号与令牌

#### Scenario: 拒绝后的日志
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 收到一条过期的通知
- **THEN** 响应 401，日志中找不到账号编号、事件编号与令牌
