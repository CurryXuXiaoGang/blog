## Purpose

让读者用中文或英文搜到已发布的文章，并在看完一篇文章后看到几篇相关的文章；草稿与下线文章永远不会出现在这两处。

## ADDED Requirements

### Requirement: 搜索与推荐只含已发布内容
搜索结果与相关文章 MUST 只来自当前已发布的文章，并按读者现在看到的版本匹配；草稿、下线文章、已发布文章里尚未发布的改动 MUST NOT 被匹配或显示。发布、更新、下线后，下一次请求即生效。

#### Scenario: 草稿与下线文章搜不到
- **GIVEN** 三篇含「缓存」的文章，分别是已发布、草稿、下线
- **WHEN** 读者搜索「缓存」
- **THEN** 结果只有已发布那篇，总数是 1

#### Scenario: 未发布的改动与下线即时生效
- **GIVEN** 已发布文章「示例甲」的作者存了一处新增「火星」、尚未发布的改动
- **WHEN** 读者搜索「火星」
- **THEN** 没有结果
- **AND** 作者下线「示例甲」后，下一次搜索它原有的词，结果里没有它

### Requirement: 匹配规则
搜索词 MUST 按空白分成几个词，文章的标题、摘要、正文合起来包含全部词才算命中；每个词按连续片段匹配，不区分英文大小写，标点与符号按原样匹配；词内中文与字母、数字相接处，MUST 允许原文有空格。

#### Scenario: 中文一个字与两个字
- **GIVEN** 一篇正文含「缓存失效」的已发布文章
- **WHEN** 分别搜索「缓」「缓存」「存缓」
- **THEN** 前两个命中它，第三个不命中

#### Scenario: 英文与中英混合
- **GIVEN** 一篇正文含「用 React 开发」的已发布文章
- **WHEN** 分别搜索「react」「eac」「用react开发」「React 开发」「React Python」
- **THEN** 前四个命中它，最后一个不命中

### Requirement: 按读者看到的文字匹配
正文 MUST 按去掉 Markdown 记号后读者看到的文字匹配。代码块与行内代码的内容、链接文字、图片描述 MUST 能搜到；链接与图片的地址、HTML 标签、HTML 注释、脚本内容 MUST NOT 被搜到。

#### Scenario: 代码与描述能搜到
- **GIVEN** 正文含代码块里的 `List<String>`、链接 `[官方文档](https://example.com/zzz)`、图片 `![示例树林](/media/abc123.webp)`
- **WHEN** 分别搜索「List<String>」「官方文档」「示例树林」
- **THEN** 三次都命中该文章

#### Scenario: 地址与注释搜不到
- **GIVEN** 上述正文另含 `<!-- 内部备忘 -->`
- **WHEN** 分别搜索「zzz」「abc123」「内部备忘」
- **THEN** 三次都没有结果

### Requirement: 结果的排序与显示
结果 MUST 按命中位置排序：每个词命中标题计 10、摘要计 4、正文计 1，总分高者在前，同分按发布时间从新到旧。每项显示标题链接、发布日期（Asia/Shanghai，YYYY-MM-DD）与一小段文字，命中的字 MUST 标出。页面显示总篇数，最多列 20 篇。

#### Scenario: 标题命中排在前面
- **GIVEN** 较新的文章甲只在正文含「缓存」，较早的乙标题含「缓存」
- **WHEN** 读者搜索「缓存」
- **THEN** 依次是乙、甲，乙标题里的「缓存」与甲片段里的「缓存」带标记，上方写「找到 2 篇」

#### Scenario: 超过 20 篇
- **GIVEN** 25 篇已发布文章都含「示例」
- **WHEN** 读者搜索「示例」
- **THEN** 列出 20 篇，上方写「找到 25 篇，只显示前 20 篇」

#### Scenario: 正文很长时的片段
- **GIVEN** 「火星」出现在一篇正文第 3000 字处
- **WHEN** 读者搜索「火星」
- **THEN** 该项片段含「火星」，不超过 100 字，两端被截断处有「…」

### Requirement: 无法搜索的输入与空结果
只有空白的输入 MUST 只显示搜索框；不含任何文字或数字的输入 MUST 显示「请输入文字或数字」；去掉首尾空白后超过 50 个字符 MUST 显示「搜索词最多 50 个字」；没有命中 MUST 显示「没有找到相关的文章，换个词试试」。输入框保留原词。

#### Scenario: 空白与符号
- **WHEN** 分别打开 /search?q=%20%20 与 /search?q=%25%25
- **THEN** 前者只有搜索框、没有提示；后者显示「请输入文字或数字」

#### Scenario: 超长与无结果
- **WHEN** 分别搜索 51 个「长」字与一个没有任何文章包含的词
- **THEN** 依次显示「搜索词最多 50 个字」与「没有找到相关的文章，换个词试试」，状态码 200

### Requirement: 搜索入口与表单
首页一级标题旁与 /search 页面 MUST 各有一个带标签的搜索框和「搜索」按钮，页眉导航不增加入口。提交后地址为 /search?q=词，可分享、可后退。MUST 只在读者提交时搜索；手机键盘的回车键显示为搜索；没有脚本时同样可用。

#### Scenario: 从首页搜索并后退
- **GIVEN** 视口宽 360px
- **WHEN** 读者在首页搜索框输入「缓存」并按键盘上的「搜索」
- **THEN** 到达 /search?q=缓存（地址经过编码），框里仍是「缓存」；后退回到首页

#### Scenario: 打字途中不搜索
- **WHEN** 读者在搜索框里用拼音打字、尚未提交
- **THEN** 没有发出搜索请求，页面不变

#### Scenario: 关闭脚本
- **GIVEN** 浏览器关闭了脚本
- **WHEN** 读者在 /search 输入「缓存」并点「搜索」
- **THEN** 显示与开启脚本时相同的结果

### Requirement: 限流与搜索失败
全站搜索 MUST 限为每 60 秒 60 次，超出时接口返回 429 与 Retry-After，页面显示「搜索的人有点多，请一分钟后再试」。页面等接口最长 3 秒；读不到结果时 MUST 显示「搜索暂时用不了，请稍后重试」与指向当前地址的「重试」链接。

#### Scenario: 超过限流
- **GIVEN** 60 秒内已搜索 60 次
- **WHEN** 再搜一次
- **THEN** 接口返回 429 与 Retry-After，页面显示上述提示；60 秒过后恢复

#### Scenario: 接口不可用
- **GIVEN** 搜索接口不可用
- **WHEN** 读者打开 /search?q=a
- **THEN** 状态码 200，搜索框里是「a」，显示上述提示与「重试」链接

### Requirement: 搜索词不进服务日志
站点与后端的服务日志 MUST NOT 记录搜索词；博客的数据库 MUST NOT 保存搜索词。

#### Scenario: 正常搜索
- **WHEN** 读者搜索「绝密词甲」
- **THEN** 后端访问日志只记录路径，整个后端日志里没有这个词（原文与网址编码形式）

#### Scenario: 读取失败
- **GIVEN** 搜索接口不可用
- **WHEN** 读者搜索「绝密词甲」
- **THEN** 站点日志记录读取失败，但没有这个词

### Requirement: 搜索页不被收录
/search 页面（含任何查询参数）MUST 声明不收录、不跟踪链接，浏览器标题 MUST NOT 含搜索词。

#### Scenario: 带词的结果页
- **WHEN** 爬虫请求 /search?q=缓存
- **THEN** 页面带 robots noindex, nofollow，标题是「搜索 · curryxu」

#### Scenario: 不带词的搜索页
- **WHEN** 爬虫请求 /search
- **THEN** 页面带 robots noindex, nofollow

### Requirement: 相关文章
已发布文章不少于 3 篇时，文章页 MUST 在正文之后、上一篇与下一篇之前显示「相关文章」，按标题、摘要、正文的文字相似程度列出最多 3 篇其他已发布文章的标题链接与发布日期；MUST NOT 列出自身与毫无共同特征词的文章。

#### Scenario: 相似的排在前面
- **GIVEN** 甲、乙都讲「数据库索引」，丙、丁讲「做饭」
- **WHEN** 读者打开甲
- **THEN** 「相关文章」第一项是乙，列表里没有甲，项数不超过 3

#### Scenario: 没有共同内容
- **GIVEN** 三篇已发布文章的文字两两没有共同的词和相邻两字
- **WHEN** 读者打开其中一篇
- **THEN** 页面上没有「相关文章」

### Requirement: 相关文章的更新与缺省
已发布文章少于 3 篇，或相关文章在 1 秒内读不到时，文章页 MUST 照常显示正文且不显示「相关文章」区块。发布、更新、下线后，下一次打开文章页即按新内容计算。

#### Scenario: 只有两篇
- **GIVEN** 只有 2 篇已发布文章
- **WHEN** 读者打开其中一篇
- **THEN** 页面上没有「相关文章」

#### Scenario: 读取失败
- **GIVEN** 相关文章接口不可用，文章接口正常
- **WHEN** 读者打开文章
- **THEN** 状态码 200，正文与上一篇、下一篇照常，没有「相关文章」

#### Scenario: 下线后消失
- **GIVEN** 甲的相关文章里有乙
- **WHEN** 乙下线后读者刷新甲
- **THEN** 列表里没有乙

### Requirement: 搜索界面的语言与可访问性
本能力的界面文字 MUST 有中英两套并跟随界面语言；文章标题与片段保持原文并标为 zh-CN。/search 与带相关文章的文章页在 320px 宽时 MUST NOT 有页面级横向滚动条，浅色与深色下自动化无障碍检查 MUST 没有 serious 或 critical 问题。

#### Scenario: 英文界面
- **WHEN** 英文界面依次打开首页、有结果、超过 20 篇、无结果、只有符号、超长、被限流、读取失败的搜索页，以及一篇文章
- **THEN** 依次出现「Search posts」「Found: 2」「Showing the first 20 of 25」「No posts matched. Try another word.」「Enter some letters or numbers.」「Use 50 characters or fewer.」「Too many searches. Please try again in a minute.」「Search isn’t available right now. Please try again later.」「Related posts」，按钮是「Search」

#### Scenario: 窄屏与无障碍
- **GIVEN** 视口宽 320px，标题很长且含长英文串
- **WHEN** 打开搜索结果页与文章页
- **THEN** 没有横向滚动条，0 项 serious 或 critical
