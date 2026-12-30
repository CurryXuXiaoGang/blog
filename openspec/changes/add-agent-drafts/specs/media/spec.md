# Spec Delta

## MODIFIED Requirements

### Requirement: 只有作者能上传和管理图片
经本站接口上传、列出、删除、恢复图片以及经作者接口读取图片 MUST 只对通过两步验证的作者开放，拒绝方式与写作接口相同（401、403、503），写请求 MUST 带本站 Origin。拒绝时 MUST NOT 保存任何内容，MUST NOT 透露某张图片是否存在。本站接口之外，只有代存草稿的收件通道可以保存图片。

#### Scenario: 未登录与无权
- **GIVEN** 库中有图片 P
- **WHEN** 未登录者与通过两步验证的非作者分别上传一张图，并分别读取 P 和一个不存在的图片
- **THEN** 未登录者得到 401，非作者得到 403 not_author；同一身份下两个读取响应的状态码与正文相同；图片总数不变

#### Scenario: 其他来源的写请求
- **GIVEN** 作者已登录
- **WHEN** 带 Origin https://curryxu.com 上传
- **THEN** 响应 403 origin_not_allowed，图片总数不变

### Requirement: 删除基础设施时保留图片
图片存储 MUST 不允许公开访问并开启静态加密；删除或替换基础设施时 MUST 保留其中的图片。

#### Scenario: 桶的设置
- **WHEN** 检查部署模板
- **THEN** 图片桶阻止全部公开访问、启用加密、删除与替换策略为保留，运行权限只含对该桶对象的读、写、删，以及只限收件前缀的列举

#### Scenario: 匿名直连存储
- **GIVEN** 基础设施已部署
- **WHEN** 匿名直接请求桶里的对象
- **THEN** 得到 403
