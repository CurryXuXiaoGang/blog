# Spec Delta

## MODIFIED Requirements

### Requirement: 搜索界面的语言与可访问性
本能力的界面文字 MUST 有中英两套并跟随界面语言；文章标题与片段保持原文并标为该文章的语言（中文 zh-CN，英文 en）。/search 与带相关文章的文章页在 320px 宽时 MUST NOT 有页面级横向滚动条，浅色与深色下自动化无障碍检查 MUST 没有 serious 或 critical 问题。

#### Scenario: 英文界面
- **WHEN** 英文界面依次打开首页、有结果、超过 20 篇、无结果、只有符号、超长、被限流、读取失败的搜索页，以及一篇文章
- **THEN** 依次出现「Search posts」「Found: 2」「Showing the first 20 of 25」「No posts matched. Try another word.」「Enter some letters or numbers.」「Use 50 characters or fewer.」「Too many searches. Please try again in a minute.」「Search isn’t available right now. Please try again later.」「Related posts」，按钮是「Search」

#### Scenario: 窄屏与无障碍
- **GIVEN** 视口宽 320px，标题很长且含长英文串
- **WHEN** 打开搜索结果页与文章页
- **THEN** 没有横向滚动条，0 项 serious 或 critical

#### Scenario: 中英结果混排
- **GIVEN** 含同一个词的一篇中文文章与一篇英文文章
- **WHEN** 中文界面搜索这个词，再打开以英文那篇为相关文章的页面
- **THEN** 英文那篇的标题与片段语言是 en，中文那篇是 zh-CN
