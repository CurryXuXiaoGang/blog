# Spec Delta

## MODIFIED Requirements

### Requirement: 文章页显示阅读量
已发布文章的文章页 SHALL 向所有读者显示该文章的阅读量；它在标题下日期那一行，MUST 在初始 HTML 里；取不到时 MUST NOT 显示数字，正文照常显示。

#### Scenario: 显示阅读量
- **GIVEN** 文章的阅读量是 1234
- **WHEN** 未登录的读者打开文章页
- **THEN** 标题下那一行末尾显示眼睛图标与 1,234，读屏读到「阅读 1,234」，英文界面读到「1,234 views」

#### Scenario: 计数读取失败
- **GIVEN** 阅读量读不出来，文章读得出来
- **WHEN** 读者打开文章页
- **THEN** 标题与正文照常显示，页面没有阅读数字，也没有「阅读 0」

#### Scenario: 下线文章的计数
- **GIVEN** 文章已下线
- **WHEN** 请求它的计数接口
- **THEN** 响应是 404，与不存在的文章相同
