# Spec Delta

## MODIFIED Requirements

### Requirement: 首页入口
首页「最新文章」标题所在行 MUST 有链接「标签」（/tags）与「归档」（/archive），文章列表读取失败或为空时也在。页眉、手机菜单与页脚 MUST NOT 增加这两个入口。

#### Scenario: 从首页进入
- **WHEN** 读者在 320px 宽打开首页
- **THEN** 两个链接可见、点击范围不小于 44×44，页面无横向滚动条，分别打开 /tags 与 /archive

#### Scenario: 导航不变
- **WHEN** 读者分别在 1280px 与 375px 宽查看页眉与手机菜单
- **THEN** 导航入口仍只有「博客」「我的秘书」「每日 AI 新闻」「下载」和账号
