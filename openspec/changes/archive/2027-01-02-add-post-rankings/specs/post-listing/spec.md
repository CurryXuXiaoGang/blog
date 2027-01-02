# Spec Delta

## ADDED Requirements

### Requirement: 列表接口的排序
GET /api/v1/posts MUST 接受可选参数 sort：latest（默认，按首次发布时间）、likes（按点赞数）、views（按阅读量，只列读过至少一次的），都从多到少或从新到旧；数字相同时首次发布晚的在前，再相同按固定次序，翻页 MUST NOT 重复或遗漏。可与 tag、month、language、author 一起用。对应开关关着时 MUST 返回 404，其他取值 MUST 返回 400。响应 MUST 含 sorts，列出此刻可用的取值。

#### Scenario: 三种排序
- **GIVEN** 两个开关开着；甲 12-01 发布、读过 5 次、3 个赞，乙 12-02、9 次、3 个赞，丙 12-03、没人读过、没人赞
- **WHEN** 分别以 latest、likes、views 请求
- **THEN** 依次是丙乙甲、乙甲丙、乙甲；views 的 total 是 2；sorts 都是 ["latest","likes","views"]

#### Scenario: 开关关着
- **GIVEN** 点赞收藏开关关着、阅读量开关开着
- **WHEN** 请求 sort=likes、sort=views 与不带 sort
- **THEN** 依次是 404、200、200，后两个的 sorts 是 ["latest","views"]，不带 sort 时的顺序与现在相同

#### Scenario: 不合法
- **WHEN** 请求 sort=hot、sort= 与 sort 给两次
- **THEN** 都是 400 problem+json

#### Scenario: 下线的文章
- **GIVEN** 读得最多的一篇刚下线，另有草稿
- **WHEN** 再请求 sort=views
- **THEN** 没有它，也没有草稿，后面的依次往前

### Requirement: 最新与最热页签
点赞收藏开关开着时，首页与九个分类页的列表上方 MUST 有名为「排序」的导航，依次有「最新」「最热」两个链接，当前一项标明为当前页。「最热」按点赞数，地址是当前列表加 sort=hot，翻页保留它。开关关着时 MUST NOT 有「最热」，sort=hot MUST 返回 404；只剩「最新」一个时 MUST NOT 有这个导航，列表标题照旧。

#### Scenario: 在分类里看最热
- **GIVEN** 开关开着，「AI」下有 11 篇，各有不同的点赞数
- **WHEN** 读者在 /tags?name=AI 点「最热」，再点「下一页」，再后退两次
- **THEN** 先到 /tags?name=AI&sort=hot，赞最多的在前，「最热」是当前项、左边「AI」仍是当前项；再到 page=2，只有赞最少的一篇；后退后是「最新」

#### Scenario: 没有文章的分类
- **GIVEN** 开关开着，没有已发布文章带「硬件」
- **WHEN** 读者打开 /tags?name=硬件 与 /tags?name=硬件&sort=hot
- **THEN** 都是 200，有「最新」「最热」两个页签，列表卡片里是「还没有文章」

#### Scenario: 关着
- **GIVEN** 开关关着，没有别的页签
- **WHEN** 读者打开 / 与 /?sort=hot
- **THEN** 前者没有页签，有二级标题「最新文章」，不留空位；后者 404

#### Scenario: 每份列表一个地址
- **WHEN** 请求 /?sort=hot、/?sort=hot&page=1、/?sort=hot&page=2、/?sort=latest、/?sort=x
- **THEN** 前三个的 canonical 依次是 https://blog.curryxu.com/?sort=hot、同一地址、https://blog.curryxu.com/?sort=hot&page=2；后两个是 404

#### Scenario: 英文界面与标签标题
- **WHEN** 分别用中文与英文界面打开 /?sort=hot
- **THEN** 前两个页签是「最新」「最热」与「Latest」「Most liked」，标签标题是「最热 · curryxu」与「Most liked · curryxu」

### Requirement: 排行榜
阅读量开关开着时，/ranking MUST 返回 200，版式同首页，二级标题「排行榜」，按阅读量从多到少列出读过至少一次的已发布文章，每页 10 篇；每项有名次、标题链接、署名与阅读量。名次跨页连续，数字相同的也各占一个名次，首次发布晚的在前。开关关着时 MUST 返回 404。

#### Scenario: 名次
- **GIVEN** 有 12 篇读过的文章，第 3、第 4 多的阅读量相同
- **WHEN** 读者打开 /ranking，再点「下一页」
- **THEN** 第 1 页名次 1 到 10，3 是两篇里发布较晚的；第 2 页地址是 /ranking?page=2，名次 11、12；左边「排行榜」是当前项

#### Scenario: 还没人读过
- **GIVEN** 开关刚打开，没有任何阅读量
- **WHEN** 读者打开 /ranking 与 /ranking?page=2
- **THEN** 前者 200，显示「还没有阅读记录」（英文界面「No reads yet」），没有名次；后者 404

#### Scenario: 开关关着
- **GIVEN** 阅读量开关关着
- **WHEN** 读者打开 /ranking
- **THEN** 404，首页没有指向它的链接

#### Scenario: 读取失败
- **GIVEN** 文章接口返回 500
- **WHEN** 读者打开 /ranking
- **THEN** 200，显示「文章暂时读不出来，请稍后重试」与指向当前地址的「重试」，没有 canonical

#### Scenario: 页头、英文与无障碍
- **WHEN** 分别用中文与英文界面、320px 与 1280px、浅色与深色打开 /ranking
- **THEN** 二级标题是「排行榜」或「Most read」，标签标题是「排行榜 · curryxu」或「Most read · curryxu」，英文界面除文章、标签与笔名外没有中文，canonical 是 https://blog.curryxu.com/ranking，没有 noindex，没有横向滚动条，0 项 serious 或 critical
