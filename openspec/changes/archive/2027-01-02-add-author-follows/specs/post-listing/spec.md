# Spec Delta

## MODIFIED Requirements

### Requirement: 最新与最热页签
点赞收藏开关开着时，首页与九个分类页的列表上方 MUST 有名为「排序」的导航，依次有「最新」「最热」两个链接，当前一项标明为当前页；关注开关开着时末尾另有「喜欢」（见 author-follows）。「最热」按点赞数，地址是当前列表加 sort=hot，翻页保留它。开关关着时 MUST NOT 有「最热」，sort=hot MUST 返回 404；只剩「最新」一个时 MUST NOT 有这个导航，列表标题照旧。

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
