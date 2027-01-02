# owner-stats Specification

## Purpose

让站长在 curryxu.com 的总后台看到博客的几项统计：只回答登录服务签发的站长查询令牌，给数量、时间和公开的名字，不给读过、点赞或收藏了哪一篇，也不给邮箱和账号编号以外的个人信息。

## Requirements

### Requirement: 只认站长查询令牌
`/api/v1/internal/owner/` 下的接口 MUST 只按 `Authorization: Bearer` 里的令牌放行：RS256 签名、`iss` 为登录服务、`aud` 为 `blog-owner`、`exp` 未过（误差至多 30 秒）、`type` 为 `owner.query`、`sub` 为配置的站长账号。令牌不对 MUST 返回 401，`sub` 不是站长或未配置站长返回 403，取不到公钥返回 503。MUST NOT 读 Cookie。

#### Scenario: 合格令牌
- **GIVEN** 站长账号已配置
- **WHEN** 带合格令牌请求任一接口
- **THEN** 响应 200

#### Scenario: 令牌不合格
- **WHEN** 没有令牌，或签名、`iss`、`aud`、`exp`、`type` 任一不对（含登录 Cookie 里的访问令牌和注销通知令牌）
- **THEN** 响应 401，请求体有错也是 401（超过 1 MB 的请求体在认证之前回 413）

#### Scenario: 不是站长
- **WHEN** 令牌合格但 `sub` 是别的账号，或博客没有配置站长
- **THEN** 响应 403

#### Scenario: 取不到公钥
- **GIVEN** 登录服务的公钥读不到且本地没有
- **WHEN** 带令牌请求
- **THEN** 响应 503

#### Scenario: 其他接口拒绝查询令牌
- **WHEN** 把查询令牌用在写作接口、读者接口或账号注销通知接口
- **THEN** 响应 401

### Requirement: 站长接口不缓存不记内容
这些接口的每个响应（含错误）MUST 带含 `no-store` 的 `Cache-Control`，日志 MUST NOT 含令牌、请求体、响应内容或账号编号。

#### Scenario: 响应头
- **WHEN** 任一接口返回 200 或 401
- **THEN** `Cache-Control` 含 `no-store`

#### Scenario: 日志
- **WHEN** 处理过一次带账号编号的请求
- **THEN** 日志里没有该编号和令牌

### Requirement: 全站阅读统计
`GET /api/v1/internal/owner/overview?days=` SHALL 返回 `daily`、`since`、`views`、`topPosts`。`days` 只能是 7、30、90，缺省 30，其他值 400。范围是到昨天为止的 N 个北京日历日。`daily` 从 `since` 起每天一条 `{date, views}`，没人读是 0；`since` 是每天总数最早的记录日期，还没有记录时是 `null`（`daily` 为空、`views` 为 0，`topPosts` 照给）；`views` 是 `daily` 之和。`topPosts` 是按累计阅读量从多到少的至多 5 篇公开中且读过的文章 `{title, views}`。阅读量开关关闭时 MUST 返回 404。

#### Scenario: 有记录
- **GIVEN** 记录从 3 天前开始，前 3 天里有一天没人读
- **WHEN** 请求 `days=7`
- **THEN** `daily` 有 3 条，没人读那天是 0，`since` 是 3 天前，`views` 是三天之和，不含今天

#### Scenario: 还没有记录
- **WHEN** 开关已开但还没有任何每天记录
- **THEN** `daily` 为空，`views` 为 0，`since` 是 `null`，`topPosts` 照常列出

#### Scenario: 热门文章
- **GIVEN** 6 篇公开文章和 1 篇下线文章都读过
- **WHEN** 请求全站统计
- **THEN** `topPosts` 是累计最多的 5 篇公开文章

#### Scenario: 范围不对
- **WHEN** 请求 `days=14`
- **THEN** 响应 400

#### Scenario: 开关关闭
- **GIVEN** 阅读量开关关闭
- **WHEN** 带合格令牌请求全站统计
- **THEN** 响应 404

### Requirement: 一批账号的数字
`POST /api/v1/internal/owner/users`，请求 `{"ids": […]}`（1 到 50 个），SHALL 返回 `{"users": {"<id>": {publishedPosts, likesAndFavorites}}}`，每个请求的编号一项。`publishedPosts` 是公开中的文章数；`likesAndFavorites` 是该账号点赞记录数加收藏记录数。编号是配置的站长时，文章按站长的内容计。

#### Scenario: 作者与读者
- **GIVEN** 甲有 2 篇公开、1 篇草稿，点赞 2 篇、收藏 1 篇
- **WHEN** 请求甲和一个从没出现过的编号
- **THEN** 甲是 2 和 3，另一个是 0 和 0

#### Scenario: 站长
- **WHEN** 请求的编号是站长
- **THEN** `publishedPosts` 是站长公开中的文章数

#### Scenario: 个数不对
- **WHEN** `ids` 为空或有 51 个
- **THEN** 响应 400

### Requirement: 一个账号的详情
`POST /api/v1/internal/owner/user`，请求 `{"id": "…"}`，SHALL 返回 `penName`（没有为 `null`）、`publishedPosts`、`likesAndFavorites`、`published`（公开中文章的首次发布时间 `{at}`，新的在前，至多 50 条）、`pending`（等待审核的提交时间 `{at}`，新的在前；站长的待审核列表里有的才算）。MUST NOT 含文章标题、地址、退回原因、邮箱、账号昵称或账号编号。

#### Scenario: 作者详情
- **GIVEN** 甲有笔名和 2 篇公开文章，没有等待审核的
- **WHEN** 请求甲
- **THEN** 得到笔名、数量 2、两个发布时间（新的在前），`pending` 为空

#### Scenario: 没有任何内容的账号
- **WHEN** 请求一个从没出现过的编号
- **THEN** `penName` 为 `null`，两个数量为 0，两个列表为空

#### Scenario: 有等待审核的
- **GIVEN** 甲先后提交了 2 篇在等待审核，另有被退回的、撤回的、已通过的各一篇
- **WHEN** 请求甲
- **THEN** `pending` 有 2 条，是那 2 篇的提交时间，新的在前；响应里没有标题、地址和退回原因

#### Scenario: 不在作者名单里
- **GIVEN** 甲有一篇等待审核，随后被手工移出作者名单
- **WHEN** 请求甲
- **THEN** `pending` 为空；加回名单后又有这一条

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
