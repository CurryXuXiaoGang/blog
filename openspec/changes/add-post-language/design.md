# Design

## Context

见 proposal.md - Why。以 `feature/add-agent-drafts` 合并后的代码为基础。相关现状：

- `posts` 是读者看到的版本，`post_working_copies` 是草稿；发布时把后者抄进前者。
- 写作接口的请求体模型是 `extra="forbid"`：旧后端收到请求体里的新字段会整个拒绝，不认识的查询参数则忽略（2026-12-30 用同样配置的最小 FastAPI 应用实测：查询参数 200，请求体多字段 422；本应用把后者转成 400）。
- 发布时先跑迁移、再滚动更新应用；几分钟内新旧任务并存，浏览器的请求落到哪个版本不定，开着的旧页面还会更久。公开页面由同一任务里的 web 读 api，不会错配。

### 现在写死 zh-CN 的每一处（路径在 `apps/web/src/` 下）

| 处 | 位置 | 改不改 |
|---|---|---|
| 首页列表的标题、摘要 | `features/post-listing/PostList.tsx` | 改 |
| 文章页 h1、正文容器（图片描述随正文） | `features/post-reading/ArticleView.tsx` | 改 |
| 目录 | `features/post-reading/Toc.tsx` | 改 |
| 上一篇、下一篇标题 | `features/post-reading/PostNav.tsx` | 改，各按指向的那篇 |
| 代码内容、表格 | `features/post-reading/renderMarkdown.tsx`（`markPreContent`、`table`） | 改 |
| 标题、摘要、地址、正文输入框 | `features/post-authoring/Field.tsx` | 改，跟所选语言 |
| 图片描述输入框 | `features/post-authoring/ImagePanel.tsx` | 改 |
| 冲突面板两份内容 | `features/post-authoring/ConflictPanel.tsx` | 改，两边各按自己的 |
| 确认框里引用的标题 | `features/post-authoring/ConfirmDialog.tsx` | 改 |
| 管理列表与本机备份的标题 | `features/post-authoring/PostTable.tsx` | 改 |
| 图片页的描述与引用标题 | `features/post-authoring/ImageLibrary.tsx` | 改（接口要给出语言） |
| 常量 `CONTENT_LANG` | `lib/i18n/lang.ts` | 删，一律用 `htmlLang(language)` |
| 函数 `htmlLang` | 同上 | 不改（zh→zh-CN、en→en 正好复用） |
| `<html lang>`、语言按钮、代码块外壳、复制按钮、脚注与复选框读屏名 | `app/layout.tsx`、`components/SiteNav.tsx`、`CodeBlock.tsx`、`CopyButton.tsx`、`MarkdownLabels.tsx` | 不改，属界面语言 |
| 按 `html[lang='en']` 的样式 | `write.module.css` | 不改，属界面语言 |

下列各项站点目前**没有**，本次不新增：meta description、Open Graph、站点地图、结构化数据、订阅源、hreflang、Content-Language 头。`<title>` 只有文章标题，元素本身按 `html` 的语言，不改。

## Goals / Non-Goals

**Goals:** 每篇文章一个语言值，所有显示它内容的地方据此标注；上线与回滚期间不丢稿。

**Non-Goals:** 见 proposal.md；另外不按语言换字体或排版。

## Decisions

- **D1 两张表各加 `language text not null default 'zh'`，带 check（zh、en）** —— 备选：可空列、数据库枚举 —— 默认值让原有行和旧代码的插入都算中文；只加不删 —— Agent 自定 —— arch.md §3 迁移向前兼容。
- **D2 只有 zh、en 两个值，默认 zh** —— 备选：任意 BCP 47 标签 —— 任务要求 —— Agent 自定（按任务书第 1 条）—— prod.md §1。
- **D3 写入时语言走可选查询参数 `?language=`（新建、保存），不放请求体；缺省表示新建记中文、保存保留原值** —— 备选：(a) 放请求体：新页面配旧后端时整次保存失败；(b) 先发后端、再发页面，分两个 PR：违反一个 change 一个 PR，且回滚到更早版本时同样失败；(c) 页面只在非默认时放请求体：选英文时仍整次失败 —— 查询参数四种组合都能存下标题与正文。代价是写法不如请求体整齐 —— Agent 自定 —— arch.md §3「破坏性变更写明迁移方式」。
- **D4 响应体在 `AdminPost(Summary)`、`PostSummary`、`PostLink`、`AdminMediaPost` 上加 `language`，`AdminMediaItem` 加 `altLanguage`** —— 备选：页面另查 —— 只增字段；旧页面忽略；新页面读不到时当 zh。回应里**没有** `language`（旧后端）时，页面只拿另外四项判断「是不是我发的那份」，不能因此报冲突；语言仍算未保存，按现有节奏重试 —— Agent 自定 —— arch.md §3 接口约定。
- **D5 语言是草稿内容的一部分**：进 `_as_published`、`_has_unpublished_changes`、放弃修改、页面的 `pick` / `same`、冲突面板、本机备份 —— 备选：发布后即时生效的独立设置 —— 任务第 2 条要求跟标题正文一样 —— Agent 自定（按任务书要求）—— post-authoring。
- **D6 只改语言的更新不动 `updated_at`** —— 备选：动 —— 现有规格「更新时间只随公开内容变化」只列标题、摘要、正文、地址；读者看到的内容没变，补选旧文章不该冒出「更新」日期 —— Agent 自定 —— post-content。
- **D7 本机备份里没有语言时，恢复后沿用服务器上的语言** —— 备选：当中文 —— 不能让旧备份把英文改回中文 —— Agent 自定。
- **D8 全空的新文章只改语言不创建草稿**（「空白」判断与未保存判断在文章尚未创建时忽略语言）—— 备选：照常创建 —— 避免只点一下就多一篇空草稿 —— Agent 自定。
- **D9 控件是一组两个单选按钮，放在标题之上，两行内：标签「文章语言 / Post language」，选项固定写「中文」「English」并各带自己的 lang，下面一句说明「正文用什么语言就选什么，读屏软件按它朗读；不会翻译文章」** —— 备选：下拉框（少看到一个选项、多点一次）；放右侧按钮栏（手机上在页面底部，写完才看到）—— 先选语言再打字，拼写检查与读屏从头就对；页眉的语言按钮管界面，说明句把两者分开 —— Agent 自定 —— docs/baseline/design.md §5、§7。
- **D10 不符提醒放在发布、更新确认框里（和缺图片描述的提醒同处），两个方向都查，阈值见规格** —— 备选：打字时实时提示（新文章默认中文，写英文时会一直亮着）；不提醒 —— 只在要给读者看时说一次，不改选择 —— Agent 自定（待 owner 确认）。
- **D11 代存清单可选 `language`；稿件编号的散列只在 `en` 时加入语言** —— 备选：总是加入 —— 总是加入会让旧包算出新编号 —— Agent 自定 —— agent-drafts「重复投递不产生第二份」。
- **D12 首页不按界面语言筛选，但语言是列、列表接口每项带 `language`，以后加查询条件即可** —— 备选：现在做 —— 任务书第 7 条 —— Agent 自定。
- **D13 「English」文章按 `lang="en"` 标注后不另设字体** —— 备选：为英文换字体栈 —— 现有字体栈两种文字都覆盖，读者看到的内容不变 —— Agent 自定 —— docs/baseline/design.md §3。

改哪些代存文件：`apps/api/app/content/inbox/package.py`（清单字段、`Package.language`、散列、提示句）、`inbox/service.py`（把语言传给新建与替换）、`admin_service.py`（`create` / `replace_drafts` 收语言）、`features/post-authoring/serverReasons.json`（提示句改了要同步）、`docs/agent-drafts.md`。投递命令 `scripts/agent_draft.py` 复用同一套检查，不用改。

`docs/agent-drafts.md` 在「清单只有这五项，可另加 `replace`」处改为：可另加 `replace` 与 `language`（`"zh"` 或 `"en"`，不写是中文；英文文章请写 `"en"`，读屏软件按它朗读）。示例清单不动。

## 和同时进行的 change 的关系

| 碰到什么 | 假定对方怎么做 | 后合并的一方要改什么 |
|---|---|---|
| 迁移版本链 | 标签、搜索各自可能加 `0009` | 后合并的改编号与 `down_revision`，重跑迁移测试 |
| 文章模型与接口字段 | 标签也加到草稿与已发布两侧、`PostFields`、`pick` / `same`、备份 | 合并时两边字段都保留；备份解析对两者都容忍缺失 |
| 写作页布局 | 标签输入放在摘要或地址附近 | 语言在标题之上，不抢位置 |
| 列表项、搜索结果、相关文章、归档页 | 新页面列出标题与摘要 | 用该项的 `language` 标注；若本 change 后合并，由本 change 补 |
| 文案文件 `messages.ts` | 各加各的键 | 只有文本冲突 |
| `repositories.py`、`services.py` | 标签、搜索加查询 | 返回 `PostSummary` 的查询都要带 `language`（模型字段自带） |
| 代存草稿（先合并） | 见上 | 本 change 在它之上做；apply 前按归档后的 agent-drafts 主规格重新对一遍 MODIFIED |

建议合并顺序：代存草稿 → 本 change → 标签 → 搜索。本 change 最小，且另外两份的列表要用它的 `language`。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §3 分层 | 参数在 router，规则在 service，SQL 只在 repositories 与迁移 | 否 |
| arch.md §3 迁移先扩展 | 只加列，旧代码可运行，回滚不降库 | 否 |
| arch.md §3 接口约定 | 只增字段与可选参数；重新生成客户端；错误仍是 problem+json | 否 |
| arch.md §4 编码 | mypy strict、TS strict；不加依赖 | 否 |
| arch.md §5 测试分层 | 见 Test Strategy | 否 |
| arch.md §6 性能 | 多一列与几个字节；文章页脚本不因此增大（语言在服务端用） | 否 |
| arch.md §7 安全 | 语言是两值枚举；写接口仍只对作者；草稿语言不进公开接口 | 否 |
| docs/baseline/design.md §2、§4 | 单选组只用现有令牌 | 否 |
| docs/baseline/design.md §5、§7、§8 | 有 legend 与 label，选项 ≥ 44px，320px 不横滚，说明句与控件关联 | 否 |
| docs/baseline/design.md §7 语言 | `html lang` 随界面，内容区域标内容语言 | 否 |
| docs/baseline/design.md §9 文案 | 中英两套，平实无感叹号 | 否 |
| prod.md AC-1 | 公开接口只给已发布版本的语言（site-language「没发布的改动看不到」） | 否 |
| prod.md AC-2 | 不新增接口；写接口沿用现有鉴权与其测试 | 否 |
| prod.md AC-3 | 保存失败时选择进本机备份 | 否 |
| prod.md AC-4、AC-5 | 不适用：无成本功能、无个人数据 | 否 |
| prod.md AC-6 | 不适用：没有新列表或页面 | 否 |

## Risks / Trade-offs

- [上线几分钟内选了英文而请求落到旧后端] → 语言没存上，页面仍显示未保存；此时点发布会因内容对不上被要求重来，不会发出错的版本。下一次改动会重新保存。
- [上线几分钟内，旧任务处理了带 `language` 的投递包] → 被拒绝并说明清单多了字段；机器人在发布完成后重投即可。
- [回滚到旧版本] → 旧代码发布时不抄语言：已发布的值不动，期间首次发布的文章算中文；回到新版本后该篇显示有未发布修改，点「更新」即可。
- [搜索引擎] → Google 写明按可见文字判断语言，不看 `lang` 属性（[官方文档](https://developers.google.com/search/docs/specialty/international/managing-multi-regional-sites)）。本改动对 Google 的语言识别没有作用；收益在读屏软件与浏览器。其他搜索引擎怎么做没查。
- [拼写检查是否跟 `lang` 走] → 各浏览器做法不同，没有核实；不写成验收项，只验收 `lang` 属性。
- [读屏实际读法] → 自动化只能验 `lang` 属性；部署后人工用读屏听一次。
- [curryxu.com 主页读最近文章] → 那边在别的仓库；要让英文标题在那里也按英文读，需要它使用 `language` 字段。

## Migration Plan

`0009`：两张表加列与约束；`downgrade` 删列。发布流程先迁移后部署（现有顺序）。回滚只换镜像，不降库。接口变化全部向后兼容（D3、D4）。原有文章要补选英文时：打开、选「English」、点「更新」。

## Test Strategy

| 层 | 证明什么 |
|---|---|
| 后端单元 | 稿件包解析与散列（agent-drafts 全部场景里与语言有关的）；清单提示句登记 |
| 后端集成（真实 PostgreSQL） | 迁移往返与旧式插入默认 zh；保存、缺省保留、非法值、发布、放弃、更新时间；公开接口字段与草稿不外泄；投递带语言存稿与替换 |
| 前端 Vitest | 每处 `lang` 标注；控件默认与改选；空白不建稿；自动保存、冲突、备份；不符提醒阈值；响应缺 `language` 时的行为 |
| 端到端 Playwright | 补选 → 更新 → 读者页 `lang`；320px 与键盘；axe |

用示例文章验收（owner 发过的文章很少）：「示例中文」「示例 English」「示例中英混合」三篇，测试自己创建并清理；线上验收建一篇「示例 English」草稿，用预览检查，不必发布。

## Open Questions

无。D10 要 owner 确认；不确认就删掉对应需求与任务 3.3，其余不受影响。
