# Spec Delta

## ADDED Requirements

### Requirement: 排行榜与最热的元信息
/ranking 与带 sort=hot 的首页、分类页 MUST 像首页一样带标题、简介、canonical 与分享字段，MUST NOT 声明 noindex；canonical 的参数次序固定为 name、sort、page，第 1 页不带 page。读不到数据时 MUST NOT 给 canonical 与 og 字段。站点地图 MUST NOT 列出它们。

#### Scenario: 规范地址与分享字段
- **GIVEN** 两个开关都开着，各有 11 篇
- **WHEN** 请求 /ranking?page=1、/ranking?page=2、/?page=2&sort=hot、/tags?sort=hot&name=ai
- **THEN** canonical 依次是 https://blog.curryxu.com/ranking、https://blog.curryxu.com/ranking?page=2、https://blog.curryxu.com/?sort=hot&page=2、https://blog.curryxu.com/tags?name=AI&sort=hot，og:url 与它相同
- **AND** og:title 依次是「排行榜」「排行榜」「最热」「AI · 最热」，简介与首页或标签页相同，分享图是默认图

#### Scenario: 读不到与站点地图
- **GIVEN** 文章接口返回 500
- **WHEN** 请求 /ranking；接口恢复后请求 /sitemap.xml
- **THEN** 前者没有 canonical 与 og 字段；后者没有 /ranking，也没有带 sort 的地址

#### Scenario: 英文的说明与分享标题
- **GIVEN** 两个开关都开着，英文界面
- **WHEN** 请求 /ranking、/?sort=hot、/tags?name=AI&sort=hot
- **THEN** 标签标题依次是「Most read · curryxu」「Most liked · curryxu」「AI · Most liked · curryxu」，og:title 依次是「Most read」「Most liked」「AI · Most liked」
- **AND** meta description 与 og:description 是首页或标签页当时的英文说明，不含中文
