# post-content Specification

## Purpose

规定一篇文章由哪些内容组成、处于什么状态、用什么地址标识以及时间如何记录，保证草稿与下线文章永远不对外、已经用过的地址不会被别的文章占用。

## Requirements

### Requirement: 文章内容与状态
系统 MUST 为每篇文章保存标题、摘要、Markdown 正文、状态、首次发布时间、创建时间与更新时间。状态 MUST 只能是 draft、published、unpublished 之一；published 与 unpublished 的文章 MUST 有非空的标题与摘要及首次发布时间；从未发布过的草稿 MAY 缺标题、摘要、地址或正文。时间按 UTC 保存。

#### Scenario: 写入一篇完整的已发布文章
- **GIVEN** 一个已升级到最新结构的空库
- **WHEN** 写入一篇标题、摘要、正文、首次发布时间齐全的 published 文章
- **THEN** 写入成功，公开列表接口返回 1 篇

#### Scenario: 不合法的状态或缺失字段被拒绝
- **GIVEN** 同上的空库
- **WHEN** 分别写入状态为 hidden 的文章、标题为空字符串的 published 文章、没有首次发布时间的 published 文章
- **THEN** 三次写入都失败，库中文章数仍为 0

### Requirement: 文章别名唯一且不复用
每篇发布过的文章 MUST 恰有一个当前 slug；slug MUST 只含小写字母、数字与连字符，长度 1 至 100。任何发布时用过的 slug（当前的或历史的，含下线文章的）MUST 全站唯一，MUST NOT 被分配给另一篇文章，也 MUST NOT 被删除。草稿里填写的地址在发布前不占用。

#### Scenario: 换过 slug 后保留旧值
- **GIVEN** 已发布文章的当前 slug 是 old-name
- **WHEN** 把它的当前 slug 换为 new-name
- **THEN** 该文章同时记有 old-name（历史）与 new-name（当前）

#### Scenario: 别的文章不能占用用过的 slug
- **GIVEN** 文章甲已下线，当前 slug 为 gone，历史 slug 为 older
- **WHEN** 为文章乙分别登记 gone、older
- **THEN** 两次都失败

#### Scenario: 格式不合法被拒绝
- **GIVEN** 一篇文章
- **WHEN** 分别登记 Hello、a_b、a b 与 101 个字符的 slug
- **THEN** 四次都失败

### Requirement: 发布时间不可改
首次发布时间一经写入 MUST NOT 被改变或清空；之后对文章的修改 MUST 只改变更新时间。

#### Scenario: 修改正文只更新更新时间
- **GIVEN** 文章首次发布时间为 T1，更新时间为 T1
- **WHEN** 经系统的数据层修改正文
- **THEN** 首次发布时间仍为 T1，更新时间晚于 T1

#### Scenario: 改动首次发布时间被拒绝
- **GIVEN** 一篇首次发布时间为 T1 的下线文章
- **WHEN** 分别尝试把首次发布时间改为 T2、清空它
- **THEN** 两次写入都失败，值仍为 T1

### Requirement: 草稿与下线文章永不对外
状态为 draft 或 unpublished 的文章 MUST NOT 出现在首页、列表接口、上一篇与下一篇、详情接口与旧地址跳转中。访问它们的当前或历史地址 MUST 得到状态码 404，且与访问从未存在过的地址无法区分。公开接口 MUST NOT 提供写入；写入只经须作者身份的写作接口。

#### Scenario: 列表与上下篇里没有未公开文章
- **GIVEN** 按时间依次有已发布甲、草稿乙、下线丙、已发布丁
- **WHEN** 读者打开首页、请求列表接口、打开甲与丁的文章页
- **THEN** 首页与接口只含甲、丁；甲的下一篇是丁，丁的上一篇是甲

#### Scenario: 直接访问与旧地址都是 404
- **GIVEN** 下线文章当前 slug 为 gone、历史 slug 为 older，另有草稿 slug 为 wip
- **WHEN** 读者不跟随跳转地访问 /posts/gone/、/posts/older/、/posts/wip/ 以及对应的详情接口
- **THEN** 全部返回 404，响应没有 Location 头，内容与访问 /posts/never-existed/ 一致

#### Scenario: 对外接口不能写入
- **GIVEN** 站点在运行
- **WHEN** 匿名请求向 /api/v1/posts 发 POST、向 /api/v1/posts/任一slug 发 PUT 与 DELETE
- **THEN** 三个响应状态码都是 405，库中数据不变

### Requirement: 更新时间只随公开内容变化
读者看到的更新时间 MUST 只在发布使标题、摘要、正文或地址发生变化时改变。保存、下线、放弃修改、无变化的发布与重新发布 MUST NOT 改变它。首次发布时它等于发布时间。

#### Scenario: 发布修改
- **GIVEN** 已发布文章更新时间为 T1
- **WHEN** 作者改正文、保存并发布
- **THEN** 更新时间晚于 T1，发布时间不变

#### Scenario: 无内容变化的操作
- **GIVEN** 已发布文章更新时间为 T1
- **WHEN** 作者依次保存修改、放弃修改、下线、原样重新发布
- **THEN** 更新时间仍为 T1
