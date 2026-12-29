# Spec Delta

## MODIFIED Requirements

### Requirement: 公开页面不依赖登录状态
博客的公开页面 MUST 对带与不带登录 Cookie 的请求返回相同内容，MUST NOT 为渲染页面调用任何账号服务。页面响应 MUST NOT 带 Set-Cookie。博客只写语言 Cookie `blog_lang`（点语言按钮时，以及给已有记录续期时），MUST NOT 写其他 Cookie；处理保存语言的请求时 MUST NOT 读取登录 Cookie。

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
