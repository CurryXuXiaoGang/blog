# Spec Delta

## MODIFIED Requirements

### Requirement: 文章结构化数据
文章页 MUST 含一段 BlogPosting 类型的 JSON-LD：headline、description、image（同分享图）、datePublished、dateModified、inLanguage（zh-CN 或 en）、author、mainEntityOfPage（canonical）。作者资料开关关闭时，站长文章的 author MUST 是名为「curry」、不带 url 的 Person，别人的 MUST 省略；开启时 MUST 是该文笔名、url 为其作者主页的 Person，归属账号没有资料时省略 author。退出写作后保留的匿名文章例外（见 author-data）：无论开关，author MUST 是名为「已注销的作者」（英文界面 Former author）的 Person 且不带 url。其他页面与读不到文章时 MUST NOT 输出。

#### Scenario: 字段取值
- **GIVEN** 开关开启，归属站长的中文文章「第一篇」，摘要「这是摘要」
- **WHEN** 请求文章页并解析 JSON-LD
- **THEN** headline 是「第一篇」，description 是「这是摘要」，inLanguage 是 zh-CN，author.name 是「curry」，author.url 是 https://blog.curryxu.com/authors/curry/

#### Scenario: 标题含标记字符
- **GIVEN** 标题是「</script><b>x</b>」
- **WHEN** 请求文章页
- **THEN** 页面里没有因此多出的元素，解析 JSON-LD 得到的 headline 与原标题相同

#### Scenario: 笔名含标记字符
- **GIVEN** 开关开启，笔名是「</script>&"'😀」
- **WHEN** 请求文章页
- **THEN** 页面里没有因此多出的元素，解析 JSON-LD 得到的 author.name 与笔名相同

#### Scenario: 归属账号没有资料
- **GIVEN** 开关开启，一篇已发布文章归属的账号没有资料
- **WHEN** 请求文章页
- **THEN** JSON-LD 没有 author 字段，其余字段齐全

#### Scenario: 开关关闭
- **GIVEN** 开关关闭
- **WHEN** 请求归属站长的文章页
- **THEN** JSON-LD 的 author 恰是 {"@type": "Person", "name": "curry"}

#### Scenario: 开关关闭时别人的文章
- **GIVEN** 开关关闭，甲（林一）有一篇已发布文章
- **WHEN** 请求该文章页
- **THEN** JSON-LD 没有 author 字段，页面里没有把 curry 写成这篇文章的作者

#### Scenario: 匿名文章
- **GIVEN** 一篇保留匿名的已发布文章，开关开启或关闭
- **WHEN** 分别以中文与英文界面请求它的文章页
- **THEN** JSON-LD 的 author 是没有 url 的 Person，name 依次是「已注销的作者」与「Former author」
