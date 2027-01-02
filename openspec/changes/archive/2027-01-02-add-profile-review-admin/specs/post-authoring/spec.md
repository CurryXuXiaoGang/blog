# Spec Delta

## MODIFIED Requirements

### Requirement: 从写作页进后台
站长打开 /write 时 MUST 看到「博客后台」链接与等待审核的总数（文章加资料修改），为 0 时只显示链接。其他作者 MUST NOT 看到它，MUST NOT 为它多发请求。读不出数字时 MUST 仍显示链接。

#### Scenario: 站长与别人
- **GIVEN** 有 3 篇文章等待审核
- **WHEN** 站长与甲分别打开 /write
- **THEN** 站长看到「博客后台」与「3 个待审核」，甲的页面里没有「博客后台」

#### Scenario: 文章加资料
- **GIVEN** 有 2 篇文章和 1 份资料修改等待审核
- **WHEN** 站长打开 /write
- **THEN** 看到「3 个待审核」，英文界面的数字也是 3

#### Scenario: 数字读不出来
- **GIVEN** 数字接口失败
- **WHEN** 站长打开 /write
- **THEN** 有「博客后台」链接，没有数字，文章列表照常
