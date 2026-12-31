# Spec Delta

## MODIFIED Requirements

### Requirement: 内容保持原文并标明语言
文章标题、摘要、正文、图片描述、目录项与上下篇标题 MUST NOT 翻译，并 MUST 标记为该文章的语言（中文 zh-CN，英文 en）；上下篇与各处列表里的每一项按它指向的那篇。标签名不随文章语言，仍标 zh-CN。`html` 的语言 MUST 是当前界面语言（zh-CN 或 en）；内容区域里的界面文字与读屏名称 MUST 标记为界面语言。

#### Scenario: 英文界面看中文文章
- **GIVEN** 英文界面
- **WHEN** 打开一篇语言为中文、含代码块的文章
- **THEN** `html` 的语言是 en；标题与正文所在元素的语言是 zh-CN；「Copy」按钮的语言是 en

#### Scenario: 切换后 html 语言跟着变
- **GIVEN** 中文界面的首页
- **WHEN** 点「English」
- **THEN** `html` 的语言由 zh-CN 变为 en，中文文章的标题仍是原文且语言为 zh-CN

#### Scenario: 中文界面看英文文章
- **GIVEN** 中文界面，一篇语言为英文、带标签「示例」、含 3 个二级标题、代码块、表格和一张带描述图片的已发布文章
- **WHEN** 打开它
- **THEN** 一级标题、正文、代码内容、表格、目录项与图片描述的语言是 en；标签「示例」、`html` 与「复制」按钮的语言是 zh-CN

#### Scenario: 各处列表中英混排
- **GIVEN** 按时间先后有中文文章甲、英文文章乙、中文文章丙，三篇带同一个标签、同一个月发布
- **WHEN** 打开首页、该标签页、归档页与乙的文章页
- **THEN** 三个列表里乙的标题与摘要语言是 en，甲、丙是 zh-CN；乙页的上一篇与下一篇标题语言是 zh-CN

### Requirement: 作者写的内容不翻译
标题、摘要、正文、地址与图片描述 MUST NOT 翻译；写作页面里显示或编辑它们的元素 MUST 标记为该内容所属文章的语言（中文 zh-CN，英文 en），语言未知时标 zh-CN。编辑页 MUST 按当前所选的文章语言标记，改选后立即跟着变。

#### Scenario: 英文界面编辑中文文章
- **GIVEN** 标题为「示例文章」、语言为中文的文章
- **WHEN** 英文界面打开列表与编辑页
- **THEN** 标题原样显示，各内容输入框与列表标题的语言是 zh-CN，`html` 的语言是 en

#### Scenario: 没有标题
- **GIVEN** 标题为空的草稿
- **WHEN** 英文界面打开 /write
- **THEN** 该行显示「Untitled」，它的语言是 en

#### Scenario: 改选后输入框跟着变
- **GIVEN** 中文界面的编辑页，文章语言为中文
- **WHEN** 作者选「English」
- **THEN** 标题、摘要、地址、正文和图片描述输入框的语言立即是 en，框里的文字不变

#### Scenario: 图片页
- **GIVEN** 一张在用图片的描述来自一篇英文文章
- **WHEN** 中文界面打开 /write/images
- **THEN** 该描述与这篇文章的标题语言是 en，「上传于」等界面文字是 zh-CN

## ADDED Requirements

### Requirement: 公开接口给出文章语言
公开的文章列表、详情（含上一篇、下一篇）、搜索结果与相关文章接口 MUST 为每篇文章给出 language 字段，值只能是 zh 或 en，取读者正在看到的已发布版本；更新后下一次请求即是新值。公开文章列表接口 MUST 接受可选参数 language（zh 或 en）：只列已发布版本是该语言的文章，total 与分页按筛选结果计，可与 tag、month 一起用且都满足才列；不带时结果与不支持该参数时相同；别的值或同一参数给两次 MUST 返回 400。

#### Scenario: 四处接口
- **GIVEN** 一篇含「缓存」的英文文章，它的上一篇是中文文章
- **WHEN** 匿名请求列表、该英文文章的详情、搜索「缓存」、另一篇相似文章的相关文章
- **THEN** 这篇的 language 处处是 en；列表里另一篇与详情的 previous.language 是 zh

#### Scenario: 没发布的改动看不到
- **GIVEN** 已发布的中文文章，作者把语言改为英文并保存，没有点「更新」
- **WHEN** 匿名请求详情接口与文章页
- **THEN** language 仍是 zh，正文所在元素的语言仍是 zh-CN

#### Scenario: 只改语言更新后立即生效
- **GIVEN** 读者已经搜到过这篇中文文章
- **WHEN** 作者只把语言改为英文并点「更新」，读者再搜一次
- **THEN** 该结果的 language 是 en

#### Scenario: 按语言筛列表
- **GIVEN** 已发布中文、英文文章各 3 篇，其中中英各有带同一标签、同一月发布的
- **WHEN** 匿名分别以 page_size 为 2 请求列表：language=zh、language=en、不带 language、language=en 加该 tag 与 month，再请求 language=fr、language=EN、空值与 language 给两次
- **THEN** 前两个各只列该语言、total 为 3、第二页 1 篇；不带的 total 为 6；组合的只列三个条件都满足的；后四个都返回 400 problem+json，detail 指出是 language（与 month 写错时一样，公开接口的 400 不带 errors 数组）

#### Scenario: 筛选只认已发布版本
- **GIVEN** 已发布的中文文章，作者把草稿语言改为英文并保存
- **WHEN** 匿名请求 language=en 的列表，作者点「更新」后再请求一次
- **THEN** 第一次没有这篇；第二次有，language=zh 的列表里没有了

#### Scenario: 原有文章算中文
- **GIVEN** 升级数据库之前就已发布的一篇文章
- **WHEN** 升级后请求它的详情接口
- **THEN** language 是 zh
