# Proposal

## Why

每篇文章的内容都固定标为中文。英文文章因此会被读屏软件用中文读法念（[W3C](https://www.w3.org/International/questions/qa-lang-why)：语言标注帮助语音合成选对读法）。写作时浏览器也可能按这个标注选拼写规则（[HTML 标准](https://html.spec.whatwg.org/multipage/interaction.html)写的是 may，不保证）。它帮不到 Google：[Google 按看得见的文字判断语言，不看 lang](https://developers.google.com/search/docs/specialty/international/managing-multi-regional-sites)。

## What Changes

- 写作页标题上面选「文章语言」中文（默认）或 English，已发布的也能改，点「更新」后读者端生效
- 文章页、各列表、搜索结果、相关文章、写作页按文章语言标注；标签不随文章
- 代存稿件包可带语言
- 发布时正文与所选语言明显不符则提醒
- 只改语言不动更新日期

## Capabilities

### New Capabilities

无

### Modified Capabilities

- `site-language`：按文章语言标注
- `post-authoring`：选择与发布语言
- `agent-drafts`：包可带语言
- `site-search`：结果与相关文章按文章语言标注

## Impact

- 用户可见：写作页多一个单选项，读者所见不变
- 内容兼容：旧文章算中文，旧稿件包可用
- 可访问性：英文按英文朗读
- 数据库：两表各加一列；回滚不降库
- 接口：只增字段；公开文章列表多一个可选参数 `language`，不带时不变
- 部署：现有流程；上线那几分钟见 design.md
- 性能、安全与隐私、可观测性、URL / SEO、公开可见性、个人数据、外部依赖、AWS 成本、基础设施与权限、任务队列、供应链：无变化

## Non-goals

不翻译；不做中英版本互链；首页不按语言筛选；不给标签分语言。
