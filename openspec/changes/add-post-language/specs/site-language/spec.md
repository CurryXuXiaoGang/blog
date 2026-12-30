# Spec Delta

## MODIFIED Requirements

### Requirement: 内容保持原文并标明语言
文章标题、摘要、正文、图片描述、目录项与上下篇标题 MUST NOT 翻译，并 MUST 标记为该文章的语言（中文 zh-CN，英文 en）；上下篇标题按它指向的那篇。`html` 的语言 MUST 是当前界面语言；内容区域里的界面文字与读屏名称 MUST 标记为界面语言。

#### Scenario: 英文界面看中文文章
- **GIVEN** 英文界面
- **WHEN** 打开一篇语言为中文、含代码块的文章
- **THEN** `html` 的语言是 en；标题与正文所在元素的语言是 zh-CN；「Copy」按钮的语言是 en

#### Scenario: 切换后 html 语言跟着变
- **GIVEN** 中文界面的首页
- **WHEN** 点「English」
- **THEN** `html` 的语言由 zh-CN 变为 en，中文文章的标题仍是原文且语言为 zh-CN

#### Scenario: 中文界面看英文文章
- **GIVEN** 中文界面，一篇语言为英文、含 3 个二级标题、代码块、表格和一张带描述图片的已发布文章
- **WHEN** 打开它
- **THEN** 一级标题、正文、代码内容、表格、目录项与图片描述的语言是 en；`html` 与「复制」按钮的语言是 zh-CN

#### Scenario: 列表与上下篇中英混排
- **GIVEN** 按时间先后有中文文章甲、英文文章乙、中文文章丙
- **WHEN** 打开首页与乙的文章页
- **THEN** 首页上乙的标题与摘要语言是 en，甲、丙是 zh-CN；乙页的上一篇与下一篇标题语言是 zh-CN

### Requirement: 作者写的内容不翻译
标题、摘要、正文、地址与图片描述 MUST NOT 翻译；写作页面里显示或编辑它们的元素 MUST 标记为该内容所属文章的语言（中文 zh-CN，英文 en）。编辑页 MUST 按当前所选的文章语言标记，改选后立即跟着变。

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
公开文章列表接口与详情接口 MUST 为每篇文章及详情里的上一篇、下一篇给出 language 字段，值只能是 zh 或 en，取读者正在看到的已发布版本。

#### Scenario: 列表与详情
- **GIVEN** 一篇英文文章的上一篇是中文文章
- **WHEN** 匿名请求列表接口与该英文文章的详情接口
- **THEN** 列表里两篇的 language 分别是 en、zh；详情的 language 是 en，previous.language 是 zh

#### Scenario: 没发布的改动看不到
- **GIVEN** 已发布的中文文章，作者把语言改为英文并保存，没有点「更新」
- **WHEN** 匿名请求详情接口与文章页
- **THEN** language 仍是 zh，正文所在元素的语言仍是 zh-CN

#### Scenario: 原有文章算中文
- **GIVEN** 升级数据库之前就已发布的一篇文章
- **WHEN** 升级后请求它的详情接口
- **THEN** language 是 zh
