# Design

## Context

见 proposal.md。以标签与归档分支（`feature/add-post-tags`，含代存草稿与搜索）合并后的代码为基础。相关现状：

- `posts` 是读者看到的版本，`post_working_copies` 是草稿；发布时把前者从后者抄出。迁移到 `0009`（标签）。
- 写作接口请求体是 `extra="forbid"`：旧后端收到新字段会整个拒绝（400）。
- 标签已经解决过同一个问题：请求里可省略、页面改过才发、回应里没有算「没说」（add-post-tags design D7、D21 至 D23）。
- 发布时先跑迁移、再滚动更新应用；几分钟内新旧任务并存。公开页面由同一任务里的 web 读 api，不会错配。
- 搜索把正文按 `(id, updated_at)` 缓存；只改标签或语言不动 `updated_at`，所以这类值要每次读。

### 现在写死 zh-CN 的每一处（路径在 `apps/web/src/` 下）

| 处 | 位置 | 改不改 |
|---|---|---|
| 首页、标签页、归档页列表的标题与摘要 | `features/post-listing/PostList.tsx`（三处共用） | 改 |
| 搜索结果的标题与片段 | `features/post-search/SearchResults.tsx` | 改 |
| 相关文章的标题 | `features/post-search/RelatedPosts.tsx` | 改 |
| 文章页 h1、正文容器（图片描述随正文） | `features/post-reading/ArticleView.tsx` | 改 |
| 目录 | `features/post-reading/Toc.tsx` | 改 |
| 上一篇、下一篇标题 | `features/post-reading/PostNav.tsx` | 改，各按指向的那篇 |
| 代码内容、表格 | `features/post-reading/renderMarkdown.tsx` | 改 |
| 标题、摘要、地址、正文输入框 | `features/post-authoring/Field.tsx` | 改，跟所选语言 |
| 图片描述输入框 | `features/post-authoring/ImagePanel.tsx` | 改 |
| 冲突面板两份内容 | `features/post-authoring/ConflictPanel.tsx` | 改，两边各按自己的；标签那项不改 |
| 确认框里引用的标题 | `features/post-authoring/ConfirmDialog.tsx` | 改 |
| 管理列表与本机备份的标题 | `features/post-authoring/PostTable.tsx` | 改 |
| 图片页的描述与引用标题 | `features/post-authoring/ImageLibrary.tsx` | 改 |
| 标签名：文章页、/tags、标签页标题、编辑页标签框 | `ArticleView.tsx`、`post-browsing/TagIndex.tsx`、`TagPosts.tsx`、`post-authoring/TagField.tsx` | 不改（D14） |
| `<html lang>`、语言按钮、代码块外壳、复制按钮、脚注与复选框读屏名、`html[lang='en']` 样式 | 多处 | 不改，属界面语言 |

站点没有 meta description、Open Graph、站点地图、结构化数据、订阅源、hreflang，本次不新增。

## Goals / Non-Goals

**Goals:** 每篇文章一个语言值，所有显示它内容的地方据此标注；上线与回滚期间不丢稿、不把没说当中文。

**Non-Goals:** 见 proposal.md；不按语言换字体或排版。

## Decisions

「人确认」指 owner 在待办 126 e3045 回答 e3043：「可以，都照这样做，排到后面」。其余是 Agent 自定。

- **D1 两张表各加 `language text not null default 'zh'`，带 check（zh、en）**，迁移 `0010`，`down_revision = "0009"` —— 备选：可空列、数据库枚举 —— 原有行和旧代码的插入都算中文；只加不删 —— Agent 自定 —— arch.md §3。
- **D2 只有 zh、en，默认 zh** —— 备选：任意 BCP 47 标签 —— 站点界面就这两种 —— Agent 自定；默认中文与两个选项为人确认。
- **D3 语言放请求体，可省略；页面只在与已知服务器值不同时发（新建时只在选 English 时发）** —— 备选：网址参数（本规划第一版：发布窗口内正文能存下，但和标签是两套做法）—— 协调者要求照标签做。代价：发布那几分钟里，改过语言的保存若落到旧后端会整个失败，内容留在页面与本机备份，之后重试 —— Agent 自定（按协调者要求）—— add-post-tags D7、D21。 旧后端对不认识的字段的真实回应是 400，errors 只有一项，field 为 `body`、code 为 `invalid_format`（2026-12-31 用 origin/main 的代码和真实 PostgreSQL 核对过）；页面认不出任何一项时显示「服务器出了问题」，单选旁的语言错误同样（协调者定，不是 owner 定）。
- **D4 回应里没有 `language` 是「没说」** —— 沿用本页已知的值；本页没见过时两个单选都不选中，作者没动过就用第一次见到的，动过先读一次，服务器是另一个非默认值按冲突处理 —— 同标签 D22。实现上把 `saveController` 里只给标签用的那套跟踪改成标签与语言共用，现有标签测试必须原样通过 —— Agent 自定。
- **D5 本机备份**：`language` 可缺；缺时比较与恢复沿用当前值；页面没确认过时不写；需要恢复时比对的沿用版本号 0 —— 同标签 D16、D23 —— Agent 自定。
- **D6 语言不进 `_as_published`**：与标签一样单独处理：`_has_unpublished_changes` 加一项比较，发布时单独抄，放弃修改抄回，`_empty` 复位为 zh —— 进了 `_as_published` 会让只改语言也刷新 `updated_at` —— Agent 自定。
- **D7 只改语言的更新不动 `updated_at`** —— 人确认。
- **D8 读接口只增字段**：`PostSummary`、`PostLink`、`SearchHit`、`RelatedPost`、`AdminPost(Summary)`、`AdminMediaPost` 加 `language`，`AdminMediaItem` 加 `altLanguage`（给出 alt 的那份正文的语言，alt 为空时 zh）。标签接口不加 —— Agent 自定 —— arch.md §3。
- **D9 搜索索引每次读 `posts.language`**（`list_published_versions`，与 `tag_keys` 同处），不进按 `updated_at` 缓存的正文 —— 否则只改语言后读到旧值 —— Agent 自定。
- **D10 控件是标题之上的两个单选按钮**：「文章语言 / Post language」，选项固定「中文」「English」并各带自己的 lang，说明「正文用什么语言就选什么，读屏软件按它朗读；不会翻译文章」—— 位置与选项为人确认；形式与说明为 Agent 自定 —— docs/baseline/design.md §5、§7。
- **D11 不符提醒放在发布、更新确认框里** —— 人确认；两个方向都查与阈值为 Agent 自定。语言未知时不提醒。
- **D12 全空的新文章只改语言不创建草稿**（标签会创建）—— 语言只是一个默认值的开关 —— Agent 自定。
- **D13 代存清单可选 `language`；稿件编号散列只在 `en` 时加入** —— 总是加入会让旧包算出新编号 —— Agent 自定。owner 改过语言的草稿版本号已大于 1，`--replace` 现有判断就会拒绝，不加新判断，只加测试。
- **D14 标签名不随文章语言，保持现在的 zh-CN** —— 一个标签被中英文章共用 —— 协调者「标签本身不标语言」；页面上保持现状是 Agent 自定。
- **D15 博客首页仍不按语言筛选；公开列表接口能筛** —— `GET /api/v1/posts` 加可选参数 `language`（zh、en），按已发布版本的列筛，可与 `tag`、`month` 一起用；别的值或给两次返回 400（写法同 `month`）；不带时与原来一样；ETag 与跨域来源不变。给 curryxu.com 主页按界面语言列文章准备；博客自己的页面不传它 —— 协调者 2026-12-31 定（不是 owner 批准）；首页不筛为 Agent 自定。
- **D16 涉及 4 个 capability，超过 sdd-standard §2 的 3 个** —— 备选：代存带语言另开 change —— `site-search` 只改一句（主规格写死了 zh-CN，不改就自相矛盾）；代存带语言是任务要求，拆开要多走一轮门禁 —— 协调者 2026-12-31 定 —— 偏离基线：docs/sdd/sdd-standard.md §2。
- **D17（本 change 不做）标签「只改标签后下一次就按新标签排」的测试缺口已在 add-post-tags 里补**，随 PR 20 合并；本分支不改那条标签测试。语言的同类测试照旧写：经 `repositories.update_post(touch_updated_at=False)` 只改语言，先看到它失败 —— 协调者要求。
- **D18 写作请求里显式的 `"language": null` 按「没带」处理**（200，保留原值；新建记 zh）—— 备选：返回 400 —— 与 `tags` 现在的行为一致，不丢数据 —— Agent 自定。
- **D19 语言未知时页面内部以 zh 占位并另记「未知」**：占位值不进请求、备份与比较；本机备份里的语言不是 zh、en 时只忽略这一项，文字照常恢复 —— Agent 自定。
- **D20 语言未知时作者点了任一选项（含「中文」）算未保存**，先读一次服务器：相同就不发，不同按 D4 处理；单选控件必须以 `controller.edit(fields, 'language')` 告知 —— Agent 自定。
- **D21 放弃修改的回应带来页面原先不知道的标签或语言时，不算输入框被改过**；放弃进行中作者另设的值仍保留；已经生效的发布不再发一次。同样的问题标签原来就有（放弃掉的文字会被自动保存写回草稿），一并修好，标签行为因此改变 —— Agent 自定。
- **D22 打开时回应没带的字段记为「没说」**：之后从本机备份恢复的标签或语言算本页设过，服务器另有值时出冲突面板，不再被服务器值静默盖掉（标签行为因此改变）—— Agent 自定。
- **D23 两处已知限制，接受**：后端还是旧版本时恢复带语言的备份，要等新后端生效、再改动或手动保存才能存上（内容一直在，标签同样）；语言从没读到过的已删文章「另存为新草稿」记中文（选项上看得见）—— Agent 自定。
- **D24 冲突面板只在本页知道自己的语言且两边不同时列出「文章语言」**；另一边回应里没有语言时写现有的「（空）」，不写成中文。备份提示未处理与删除进行中时单选不可点（同其他输入框只读）—— Agent 自定。
- **D25 不符提醒的细节**：英文界面文案为 "The body looks like English, but the post language is Chinese" 与 "The body looks like Chinese, but the post language is English"（现有测试不许英文文案里有汉字，所以写 Chinese 不写「中文」）；提醒放在确认框最后一行；图片描述与 HTML 标签之间的文字计入，代码块、行内代码、链接与图片地址、裸网址、HTML 标签与注释不计 —— Agent 自定。
- **D26 写作页语言未知时的标注**：接口回应缺语言、本机备份没存语言时标 zh-CN；编辑页「丢弃备份」确认框按备份的语言、没有则按文章的语言；确认框里随界面文字出现的地址不另标（地址是 ASCII）—— Agent 自定。读者页同样：接口回应里没有语言时（新页面连旧后端）和上线前一样标 zh-CN，只有 `en` 标 en —— 协调者 2026-12-31 定。

代存涉及的文件：`inbox/package.py`、`inbox/service.py`、`serverReasons.json`（提示句同步）、`docs/agent-drafts.md`。用法页在「清单只有这五项，可另加 `replace`」处改为可另加 `replace` 与 `language`（`"zh"` 或 `"en"`，不写是中文；英文文章请写 `"en"`）。

## 和其他 change 的关系

代存草稿、搜索、标签与归档都在本 change 之前合并，本规划已按它们合并后的代码与主规格写。apply 前：标签合进 main 后本分支再合一次 main，重跑校验，核对迁移头仍是 `0009`。归档时 MODIFIED 按当时的主规格再核对一遍。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §3 分层 | 规则在 service，SQL 只在 repositories 与迁移 | 否 |
| arch.md §3 迁移先扩展 | 只加列，旧代码可运行，回滚不降库 | 否 |
| arch.md §3 接口约定 | 只增字段与公开列表的一个可选参数（D15）；重新生成客户端；错误仍是 problem+json | 否 |
| arch.md §4 编码 | mypy strict、TS strict；不加依赖 | 否 |
| arch.md §5 测试分层 | 见 Test Strategy | 否 |
| arch.md §6 性能 | 多一列；搜索清单查询多读一列 | 否 |
| arch.md §7 安全 | 两值枚举；写接口只对作者；草稿语言不进公开接口 | 否 |
| docs/baseline/design.md §2、§4 | 单选组只用现有令牌 | 否 |
| docs/baseline/design.md §5、§7、§8 | 有 legend 与 label，选项 ≥ 44px，320px 不横滚，说明与控件关联 | 否 |
| docs/baseline/design.md §7 语言 | `html lang` 随界面，内容区域标内容语言 | 否 |
| docs/baseline/design.md §9 文案 | 中英两套 | 否 |
| prod.md AC-1 | 公开接口只给已发布版本的语言 | 否 |
| prod.md AC-2 | 不新增接口 | 否 |
| prod.md AC-3 | 保存失败时选择进本机备份 | 否 |
| prod.md AC-4 至 AC-6 | 不适用：无成本功能、无个人数据、无新页面 | 否 |
| sdd-standard §2 规模 | 4 个 capability | 偏离基线：docs/sdd/sdd-standard.md §2（D16） |

## Risks / Trade-offs

- [发布几分钟内改过语言的保存落到旧后端] → 整个保存失败；内容在页面与本机备份，下一次改动或手动保存时重试。没改语言的不受影响。
- [发布几分钟内由旧后端处理「更新」] → 页面显示已更新，但语言没有发布出去；新后端生效后显示还有未发布的修改，再点一次「更新」就好。首次「发布」落到旧后端时，已发布的语言记成中文，同样再「更新」一次。
- [同一时间旧任务处理带 `language` 的投递包] → 拒绝并说明清单多了字段；发布完重投。
- [回滚到旧版本] → 旧代码发布时不抄语言：已发布的值不动，期间首次发布的算中文；回到新版后「更新」一次。回滚前开着的新页面改了语言再保存会得到 400。
- [旧页面的本机备份规则不认语言] → 与服务器只差语言时，旧页面会把备份当相同内容删掉（标签同样）。只在回滚时出现。
- [把标签那套跟踪改成两个字段共用] → 这是最容易出错的一步；现有标签测试不改、全部通过才算。
- [浏览器翻译提示] → 不会因本改动变化：Chrome 读的是 `<html lang>`（[源码](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/exported/web_language_detection_details.cc)），它仍是界面语言。
- [拼写检查] → HTML 标准只说浏览器可以按元素语言选规则；不作验收项，只验收 `lang` 属性。
- [读屏实际读法] → 自动化只能验 `lang`；部署后人工听一次。

## Migration Plan

`0010`：两张表加列与约束；`downgrade` 删列。发布先迁移后换应用；回滚只换镜像。原有英文文章：打开、选「English」、点「更新」。

## Test Strategy

| 层 | 证明什么 |
|---|---|
| 后端单元 | 稿件包解析与散列；提示句登记 |
| 后端集成（真实 PostgreSQL） | 迁移往返与旧式插入默认 zh；保存、缺省保留、非法值、发布、放弃、删草稿、更新时间；四个公开接口与图片库；列表按语言筛（总数、分页、与标签月份组合、非法值、更新后即变）；只改语言更新后搜索即时生效；投递存稿与替换 |
| 前端 Vitest | 每处 `lang`；控件默认、改选、未知；空白不建稿；自动保存、冲突、备份、回应缺字段；提醒阈值 |
| 端到端 Playwright | 补选、更新、读者页 `lang`；320px 与键盘；axe |

验收用示例文章（owner 文章少）：「示例中文」「示例 English」「示例中英混合」，测试自建自清。线上只建「示例 English」草稿用预览检查：发布过的文章删不掉，地址会一直占着。

## Open Questions

无。

## 批准记录

- 功能范围：人确认（待办 126 e3045）：标题上面的「文章语言」、默认中文、已发布可改、发布时提醒、只改语言不动更新日期、排在标签和搜索后面。
- 上线前再问 owner 一次（协调者已答应）。
- G1：2026-12-31 协调者确认规划 cef13f7：4 个 capability 偏离 sdd-standard §2（D16，site-search 只改一句，不改就自相矛盾）；标签名保持 zh-CN（D14）；语言放请求内容里、照标签的做法（D3）；其余 Agent 自定的决定看过、同意。
- owner 的回答只认可上面的功能范围，不是对代码的认可；合并没有授权。
