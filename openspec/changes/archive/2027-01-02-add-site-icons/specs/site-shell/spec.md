# Spec Delta

## ADDED Requirements

### Requirement: 页面带站点图标
站点每个页面（含 404 与 503） MUST 在页面头部声明三个图标：SVG 标签页图标、给不认 SVG 的浏览器的 ICO、180×180 的主屏幕图标；认 SVG 的浏览器按 HTML 规则应选 SVG。图标地址 MUST 带随图片内容变化的哈希，不登录即可取到，MUST NOT 跳转。/favicon.ico MUST NOT 被永久缓存。

#### Scenario: 各页面声明三个图标
- **GIVEN** 访客没有登录
- **WHEN** 打开首页、一篇文章页、归档、标签、搜索、订阅、一个作者主页、/me、/write、/write/edit、/write/images、/write/profile、/write/data
- **THEN** 每一页头部依次有 rel=icon 的 ICO（sizes=48x48）、rel=icon 的 SVG（type=image/svg+xml，sizes=any）、rel=apple-touch-icon 的 PNG（sizes=180x180）
- **AND** 三个地址都在路径后带内容哈希

#### Scenario: 页面不存在与读不出来时
- **GIVEN** 一个不存在的地址，以及文章数据读取失败时的一篇文章
- **WHEN** 分别打开
- **THEN** 状态码分别是 404 与 503，两页头部都有同样的三个图标

#### Scenario: 取图标文件
- **GIVEN** 访客没有登录
- **WHEN** 请求页面头部里的三个地址
- **THEN** 都返回 200，不跳转，类型依次为 image/x-icon、image/svg+xml、image/png，内容与选定的图一字节不差

#### Scenario: 浏览器自己请求 /favicon.ico
- **GIVEN** 浏览器不带查询串请求 /favicon.ico，文章数据读取失败也一样
- **WHEN** 站点返回响应
- **THEN** 状态码 200，类型 image/x-icon，不跳转
- **AND** Cache-Control 不含 immutable，max-age 不超过 86400 秒
