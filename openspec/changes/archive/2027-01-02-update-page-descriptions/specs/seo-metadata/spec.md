# Spec Delta

## MODIFIED Requirements

### Requirement: 页面标题与简介
公开页面 MUST 带标签标题与简介：文章页分别是文章标题与摘要；首页、标签页、归档页、订阅说明页用固定文案，随界面语言为中文或英文。订阅说明页的标题是「订阅 · curryxu」或「Subscribe · curryxu」。

#### Scenario: 文章页的标题与简介
- **GIVEN** 已发布文章的标题是「第一篇」，摘要是「这是摘要」
- **WHEN** 请求它的文章页
- **THEN** title 是「第一篇」，meta description 是「这是摘要」

#### Scenario: 固定文案随界面语言
- **WHEN** 分别用中文与英文界面请求 /、/tags、/archive
- **THEN** 中文的简介依次是「读 AI、软件、硬件、具身智能、开发工具、项目管理、职场、商业和生活方面的文章。」「按标签浏览博客文章。」「按月份浏览博客文章。」
- **AND** 英文依次是「Posts on AI, software, hardware, embodied AI, developer tools, project management, careers, business and life.」「Browse blog posts by tag.」「Browse blog posts by month.」
- **AND** /subscribe 的简介是「用订阅阅读器接收博客的新文章。」，英文是「Get new posts from the blog in a feed reader.」

#### Scenario: 说明里不写是谁的博客
- **WHEN** 分别用中文与英文界面请求 /、/?page=2、/tags、/archive、/subscribe
- **THEN** meta description 与 og:description 相同，都不含「curry」
