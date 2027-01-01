# Spec Delta

## MODIFIED Requirements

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
