# Spec Delta

## MODIFIED Requirements

### Requirement: 总后台读等待审核的内容
`GET /api/v1/internal/owner/todo` MUST 和其他站长接口一样只认站长查询令牌，不认登录 Cookie。响应 MUST 有 posts、postsTotal、profiles、profilesTotal。posts 最多 50 条，提交早的在前，每条只含 id（这次提交的编号）、title、penName、submittedAt、isUpdate；profiles 最多 50 条，早的在前，每条只含 penName、proposedPenName、submittedAt。范围 MUST 和后台「待审核」相同。penName MUST NOT 是 null，没有资料的写「未署名」。MUST NOT 含账号编号、邮箱、正文、摘要与简介。

#### Scenario: 有等待审核的文章
- **GIVEN** 一篇没有作者资料的账号提交的新文章、一篇有笔名的修改、一篇草稿和一篇已退回的文章
- **WHEN** 总后台带查询令牌请求
- **THEN** posts 依提交时间只有前两篇，第一篇 penName 为「未署名」，postsTotal 为 2，profiles 为空，profilesTotal 为 0

#### Scenario: 有等待审核的资料
- **GIVEN** 两人都有公开过的文章；甲（林一）提交了笔名「林二」，之后乙（王五）只改了简介
- **WHEN** 总后台请求
- **THEN** profiles 依次是 林一→林二、王五→王五，profilesTotal 为 2，响应里没有两人的简介

#### Scenario: 超过 50 篇
- **GIVEN** 有 51 篇等待审核
- **WHEN** 请求待办
- **THEN** posts 有 50 条最早的，postsTotal 为 51

#### Scenario: 超过 50 份资料
- **GIVEN** 有 51 份资料修改等待审核
- **WHEN** 请求待办
- **THEN** profiles 有 50 条最早的，profilesTotal 为 51

#### Scenario: 拿错凭证
- **WHEN** 带站长的登录 Cookie 请求待办；带查询令牌请求 /api/v1/admin/site
- **THEN** 前者 401，后者和什么都不带一样（401），拿不到任何内容
