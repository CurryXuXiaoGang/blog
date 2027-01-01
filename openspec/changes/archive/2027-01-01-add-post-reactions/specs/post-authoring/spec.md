# Spec Delta

## MODIFIED Requirements

### Requirement: 写作接口只对作者开放
/api/v1/admin/ 下的接口 MUST 只为令牌有效、通过两步验证且账号是作者（站长，或作者名单里的账号）的请求服务。令牌缺失、无效或过期 MUST 返回 401（code 为 unauthenticated）；有效但未通过两步验证 MUST 返回 403（mfa_required）；通过两步验证但不是作者 MUST 返回 403（not_author）。名单里的作者（站长除外）注销账号后，即使令牌有效且通过两步验证，读与写也 MUST 返回 401（unauthenticated）。拒绝 MUST 发生在读取任何文章之前。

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

#### Scenario: 名单里的作者
- **GIVEN** 甲在作者名单里、不是站长，令牌含两步验证标记
- **WHEN** 甲请求文章列表
- **THEN** 响应状态为 200
- **AND** 把甲从名单删除后再请求，响应 403 not_author

#### Scenario: 名单里的作者注销后写作接口也拒绝
- **GIVEN** 甲在作者名单里、不是站长，账号已注销，令牌仍有效且含两步验证标记
- **WHEN** 甲请求文章列表，再新建一篇草稿
- **THEN** 两个响应都是 401，code 为 unauthenticated，没有草稿被保存
