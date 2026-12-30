# Design: add-post-tags

## Context

见 proposal.md。现状（读代码所得）：

- 编辑内容在 `post_working_copies`，读者看到的在 `posts`；发布把前者整理后拷到后者（`admin_service.py`）。
- 文章页日期是首次发布时间按 Asia/Shanghai 的日期（`apps/web/src/lib/dates.ts`）。
- 发布时先跑迁移任务再换应用；回滚只换镜像，不跑迁移、不降库（`deploy/release.sh`、`deploy/rollback.sh`）。应用启动时不核对结构版本。
- 负载均衡只按 host 转发（`deploy/cfn/base.yaml`），`/api/v1/*` 由站点转给 api（`next.config.ts`）。
- 站点没有 sitemap、robots.txt、canonical 与页面 description；写作页 noindex，公开页可收录。

## Goals / Non-Goals

**Goals:** 只加列；旧版本在新结构上能启动和读写；不写死只有一个作者。
**Non-Goals:** 标签表、改名与合并、标签别名跳转、列表项里的标签。

## Decisions

除注明外来源均为「Agent 自定」。

- **D1 标签存为数组列**：迁移 `0009` 给 `posts` 加 `tags`、`tag_keys`，给 `post_working_copies` 加 `tags`，都是 `text[] NOT NULL DEFAULT '{}'`。备选：标签表加关联表。理由：草稿版与发布版天然分开；没有文章用的标签自动消失；旧版本插入时吃默认值、更新时不碰。依据 arch.md §3「扩展」。
- **D2 何为同一个标签**：匹配键 = NFKC 归一、`casefold`、去掉全部空白。`FastAPI`、`ｆａｓｔ　api` 同一个；`机器 学习` 与 `机器学习` 同一个；中英文不互译、不算同一个。显示保留作者写法（只去首尾、合并连续空白）。备选：保留词间空格的差别。键只在 api 计算并存 `tag_keys`，查询用 `tag_keys @> ARRAY[键]`；不建索引（文章量百级以内）。
- **D3 上限**：每篇 5 个、每个整理后 30 个码点（接口另拒收原文超过 150 码点的项）；30 个无空格字符在 320px 宽、根字号 32px 时换行显示。备选 10 个、20 字（放不下 `machine learning basics` 这类常见英文标签）。协调者 2026-12-30 定 30；人确认（待办 110 e3054）。`/write` 文章列表与发布确认框不显示标签。
- **D4 写法与改名**：没有改名功能。改名就是逐篇改标签再「更新」；旧地址没人用时 404，不跳转。几篇写法不同时，/tags 与标签页显示首次发布时间最新那篇的写法；文章页显示本篇写法。编辑页点选或输入到用过的标签时用已有写法。
- **D5 整理只在发布时做**：工作稿按发来的原样存（同标题）；发布时整理空白、按键去重，算 `tag_keys`。「有未发布修改」比较整理后的值。理由：服务端改写保存内容会让现有「回应与所发不同 = 冲突」的判断误报（`saveController.ts`）。
- **D6 只改标签不动更新时间**：`post-content`「更新时间只随公开内容变化」列的是标题、摘要、正文、地址，保持不变；`updated_at` 仍只看这四项。
- **D7 接口里 `tags` 可省略**：`PostInput.tags: list[str] | None = None`；保存时省略 = 保持，新建时省略 = 空（仓储层丢掉 None，让默认值生效）。理由：发布那一刻开着的旧页面照常能存；代存草稿的调用不用改。
- **D8 公开接口**：`PostDetail` 加 `tags`；`GET /api/v1/posts` 加可选 `tag`、`month`；新增 `GET /api/v1/tags`（`items: [{name, count}]`，带 `name=` 时只回匹配的那一个或空，标签页据此取显示写法与判断 404）与 `GET /api/v1/months`（`items: [{month, count}]`）。缓存同现有公开读（no-cache + ETag）。含控制字符的 `tag` 当作没有匹配（数据库不接受 NUL）。
- **D9 写作接口**：新增 `GET /api/v1/admin/tags`（`items: [string]`，按用过的篇数从多到少）。
- **D10 地址用查询参数**：`/tags`、`/tags?name=…`、`/archive`、`/archive?month=YYYY-MM`，翻页加 `page=N`。备选：`/tags/<名称>`。理由：与 `/?page=N` 一致；`/`、`#`、`?` 不会破坏路径；不依赖动态段对中文的编解码。链接一律用 `URLSearchParams` 生成。Next.js（`^16.5.2`）文档说 `searchParams` 是解析后的普通对象，但没写明解码规则（查不到），实施第一步先证明。
- **D11 两页而不是一页**：标签页是索引，归档页带文章列表。归档页默认显示最新有文章的月份，一两篇时也有内容。版式沿用首页：1024px 及以上文章列表在左、月份列表在右，更窄时月份列表在上；当前月份标 `aria-current`。
- **D12 月份**：首次发布时间在 Asia/Shanghai 的年月（`to_char(published_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM')`），与文章页「发布」日期一致。依据 prod.md BR-4。
- **D13 首页入口**：「最新文章」标题行右侧两个链接「标签」「归档」。备选：作者卡片下另放一张卡（手机上会把列表往下推）。导航栏不加：人确认（待办 112）。
- **D14 列表项不显示标签**：首页、标签页、归档页的列表项保持现状。偏离基线：docs/baseline/design.md §5「文章卡片」。理由：不改 `post-listing`，能力数守在 3 个；列为后续。
- **D15 标签输入**：放在摘要与地址之间；标签按钮带「删除标签 X」的名称；下面列「用过的标签」（随输入过滤，最多 10 个），手机上点选最省事。回车判断 `event.nativeEvent.isComposing || event.keyCode === 229` 时忽略（[MDN keydown](https://developer.mozilla.org/en-US/docs/Web/API/Element/keydown_event) 的 IME 写法）；点建议项时阻止输入框失焦；焦点移到标签区内别处不自动添加。
- **D16 本机备份**：`tags` 可缺。旧备份没有它时，比较与恢复都沿用这篇当前的标签，不会把标签清空。
- **D17 搜索引擎**：两页可收录，只给浏览器标签标题，不加 description、sitemap（与现有页面一致）。
- **D18 代存草稿带标签：这次不做**。建议后续单开小 change：稿件包清单加可选 `tags`，沿用 D3 校验。
- **D19 能力名 `taxonomy`**（协调者定）：docs/baseline/prod.md §3 已预留这个名字，不改基线。代码目录仍是 `features/post-browsing`。
- **D20 中英两套、标签不翻译**：人确认（待办 113、125）。
- **D21 页面何时发 `tags`**（Agent 自定）：与本页所知服务器上的标签相同就不发。理由：发布那几分钟新页面的请求可能落到旧接口，旧接口拒收未知字段；不发时旧新接口都能存，服务器保持原值（D7）。省略了 `tags` 的保存回来却是另一组标签时按冲突处理。
- **D22 回应里没有 `tags` 是「没说」，不是「没有」**（Agent 自定）：沿用本页已知的标签；本页没见过时，作者没动过标签就用第一次见到的，动过就先读一次，服务器有别的标签按冲突处理，仍读不到就不发、稍后再试（现有的失败文字）。别处改过版本而回应没带标签时，已知标签也按未确认处理。
- **D23 本机备份用版本号 0 表示「恢复时要先比对」**（Agent 自定）：页面没确认过服务器标签、或正停在只因标签而起的冲突上时这样写，不加新字段（规格限定备份内容）。
- **D24 冲突面板里标签排在摘要与地址之间**（Agent 自定），同编辑页顺序。
- **D25 「用过的标签」的写法与同篇数顺序**（Agent 自定，待人确认）：写法取带它的最新发布那篇（同 D4）；读者看不到的标签取最后保存那篇的写法；篇数相同按匹配键排。

界面措辞（中 / 英）：标签 / Tags；归档 / Archive；全部标签 / All tags；标签：{name} / Tag: {name}；{n} 篇 / {n} posts（1 篇时 1 post）；还没有标签 / No tags yet；添加 / Add；删除标签 {name} / Remove tag {name}；用过的标签 / Used before；已添加 {name} / Added {name}；已删除 {name} / Removed {name}；已经有这个标签 / Already added；最多 5 个标签 / Up to 5 tags；每个标签最多 30 个字符 / Each tag can have up to 30 characters；用过的标签读不出来 / Couldn’t load used tags。

## 和同时进行的 change 的关系

| change | 碰到什么 | 假定对方怎么做 | 谁先合并、另一边改什么 |
|---|---|---|---|
| add-agent-drafts（代存草稿，会先合并） | `admin_service.py`（`check_publishable`、`check_images` 改名，新增 `_empty`、`replace_drafts`）、`repositories.py`、`serverReasons.json` | 按分支现状 | 本 change 后合并：`_empty` 里多清 `tags`；标签整理不放进 `check_publishable` 的四字段循环；`serverReasons.json` 合并两边条目。D7 保证它的 `CreateInput` 不用改 |
| add-post-language | `models.py`、迁移编号、`admin_schemas.py`、`PostFields` / `BLANK` / `same`、`backup.ts`、`ConflictPanel`、`ArticleView` 标题区、`PostDetail`、post-authoring 与 post-reading 规格 | 同样加列、随草稿与发布走 | 后合并的一方：`0009` 归本 change，文章语言排在其后并接号（协调者定；两个 `0009` 会让迁移任务失败）；按最新主规格重写 MODIFIED；重新生成接口客户端。语言后合并时，还要给 /tags、/archive 和标签链接标内容语言 |
| add-post-search | 首页列表卡片标题行、`PostList`、`Pagination`、`GET /api/v1/posts`、`routers.py`、迁移编号、文章页、`messages.ts`、生成的接口客户端 | 搜索另开接口与页面，相关文章不依赖标签 | 后合并的一方解决标题行与 `Pagination` 的合并、迁移接号。相关文章若想用标签，读 `posts.tag_keys`，须排在本 change 之后 |

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §3 分层与依赖 | SQL 只在 repositories；`features/post-browsing` 经 `post-listing/index.ts` 用列表组件 | 否 |
| arch §3 接口约定 | problem+json、page / page_size、公开读带 ETag | 否；`/tags`、`/months` 条目数很少，不分页 |
| arch §3 数据库约定 | 只加列、已应用迁移不改 | 否 |
| arch §4、§7 | 标签作为文本渲染；参数化查询；`/admin/tags` 走现有作者校验 | 否 |
| arch §5 测试分层 | 见 Test Strategy | 否 |
| arch §6 脚本体积、移动端 | 标签链接与浏览页服务端渲染，不加依赖 | 否 |
| prod BR-1、AC-1 | 统计与列表只看 `published` | 否 |
| prod AC-2 | `/admin/tags` 的未登录与无权由现有要求覆盖并加测试 | 否 |
| prod AC-6 | 空状态、读取失败均有 Scenario | 否 |
| prod AC-3 到 AC-5 | 无外部服务与长任务、无按量成本、无个人数据 | 不适用 |
| prod §3 能力地图 | 用预留的 `taxonomy`（D19） | 否 |
| design §5 标签、分页 | 小号、`radius-sm`、链接；分页沿用现有组件 | 否 |
| design §5 文章卡片 | 列表项不带标签 | 偏离基线：docs/baseline/design.md §5（D14） |
| design §7、§8 | 44px 触屏目标、live region、320px | 否 |

## Risks / Trade-offs

- 用 `git revert` 撤掉本功能再发布，若连迁移文件删掉，迁移任务会因数据库停在 `0009` 而失败 → 撤功能时保留迁移文件；紧急时用 `rollback.sh`。
- 回滚后，回滚前就开着的新编辑页保存会得到 400（旧 api 拒绝未知字段）→ 刷新页面即可，本机备份还在。
- 旧版本运行期间发布文章不会带上标签改动，放弃修改也不还原标签 → 换回新版后再「更新」一次。
- 浏览器与 api 对匹配键的算法在个别字符上可能不同 → api 在发布时按键去重为准。
- 发布那几分钟（或回滚后）两台设备交错时仍有一条窄路会盖掉另一台的标签：两台存了一模一样的正文、另一台还改了标签、本页的回应来自旧接口，之后本页再改标签。正文不受影响；接受（需要同时满足这些条件）。同一时段冲突面板里「另一版本」的标签可能是本页最后知道的那组。
- 只改标签的更新不动更新时间，现有「放弃修改是否已完成」的判断在两台设备交错时可能把它当成已放弃 → 结果仍等于线上内容，接受。

## Migration Plan

发布：迁移任务跑 `0009`（加带常量默认值的列），再换应用。回滚：`deploy/rollback.sh <标签>`，不降库。

## Test Strategy

| 层 | 证明的 Scenario |
|---|---|
| 后端单元 | 匹配键与整理、上限 |
| 后端集成（真实 PostgreSQL） | 迁移与「不带新列也能写」；post-authoring 的限制、随发布生效、用过的标签；taxonomy 的统计、时区分月、分页与 404 的接口部分；详情接口 |
| 前端单元与组件 | 标签输入（组字回车、失焦、读屏、英文）、冲突与备份、浏览页各状态、文章页标签行 |
| 端到端与 axe | 中文与带符号标签的地址往返、状态码、首页入口、320px、深浅色、完整写作流程 |

本机只单独跑 `e2e/post-browsing.spec.ts`；完整的 `make e2e` 由草稿 PR 上的 GitHub 检查跑。原因：本机一次只能跑一套完整测试，几个 change 同时在做（协调者定）。

## 验收（示例文章）

1. 作者建三篇：「示例：第一篇」标签「示例」「FastAPI」；「示例：第二篇」标签「示例」「机器学习」；「示例：第三篇」不带标签。地址用 `sample-tags-1` 到 `-3`。先只发第一篇，看文章页、/tags、/archive 只有一篇时的样子。
2. 手机上用拼音加标签，回车不误加；点选「FastAPI」。
3. 发第二、三篇；点标签、点首页「归档」；把 /tags?name=机器学习 发到另一台设备打开。
4. 改第一篇标签并保存，确认读者不变；「更新」后变化、更新日期不出现。
5. 验收完下线三篇。发布过的文章不能删除，这三篇会以「已下线」留在写作列表，三个地址不能再给别的文章。

## Open Questions

无。

## 批准记录

- G1：人确认（待办 110 e3054，回答 e3049，2026-12-30，协调者转达）：「标签和归档照这样做，可以吗？」答「可以，都照这样做，先开草稿 PR」。
- owner 看到的是 e3049 的说明与三张样图：文章页标签行；首页「标签」「归档」两个链接、归档按月列出、导航栏不变；编辑页「摘要」下的标签框、可点选、拼音回车不误加；点「更新」后读者才看到；每篇 5 个、每个 30 个字，只差大小写或空格算同一个；没有改名；只改标签不动更新日期；首页列表不显示标签（D14，偏离设计规范）；代存稿件先不带标签。
- 其余决定是 Agent 或协调者定的，owner 没有逐条确认。
