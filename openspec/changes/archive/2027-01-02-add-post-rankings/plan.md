# 最热与排行榜 Implementation Plan

Spec: openspec/changes/add-post-rankings/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 首页与九个分类页有「最新」「最热」页签；新增带名次的 /ranking 和导航里的「排行榜」。

**Tech Stack:** FastAPI、SQLAlchemy、PostgreSQL 16、Next.js、CSS Modules、pytest、Vitest、Playwright + axe。

**Architecture:** 列表接口加 `sort` 参数与 `sorts` 字段；网页只按 `sorts` 决定有没有页签与「排行榜」，不另设开关。新界面文件放 `features/post-listing`，不经 `index.ts` 导出，由 `app/` 直接引。

**前置:** `add-home-categories`、`add-list-details` 已合入。`ListingLayout`、`CategoryNav` 以前者的 plan.md 为准；列表条目与数字写法以后者的 design.md 为准（D1、D2、D6、D8），名称以合入后的代码为准。

## Global Constraints

- arch.md §2：「**绿灯 = `make check` 通过。**」本机只跑相关测试；全量 `make check` 与整套 `make e2e` 由 PR 的 CI 跑。e2e 一次只跑一份。
- arch.md §3：`repositories` 是唯一发 SQL 的地方；业务规则在 `services`；改接口后 `make api-client`；错误用 `application/problem+json`；`features` 之间只经 `index.ts` 互引。
- arch.md §4：mypy strict、TS `strict`、禁止 `any`。注释用英文，短，只写「为什么」。
- arch.md §5：「不 mock 数据库」；「测试名包含 Requirement 或 Scenario 的名称。」
- arch.md §6：文章页首屏脚本（gzip）≤ 153600 字节，本 change 改后不得比改前大。新文字不进 `lib/i18n/messages.ts`。
- prod.md BR-13：新建的文字表写成 `Record<Lang, …>` 或 `Record<键, string>`，少写一种语言时类型检查就失败；并登记进 `eslint.config.mjs`「不写死中文」的名单（与已批准的 `categoryLabels.ts` 同一类），别的文件里不写中文。 本 change 登记 `sortText.ts`、`rankingText.ts`。
- docs/baseline/design.md：只用令牌；无阴影无动效；1024px 以下点击范围 ≥ 44×44；320px 无横向滚动；状态不只靠颜色。
- 没有数据库迁移。若合并后出现迁移需求，接在合并时 main 最后一个后面，并先停下报告。
- curryxu.com 首页也读文章列表接口：design 里列出的字段与参数不改名、不去掉，默认顺序不变。
- 命令要人点「允许」或被拒绝时停下报告，不换写法重试。

## Tasks

路径相对仓库根目录；`web/` 指 `apps/web/`，`api/` 指 `apps/api/`。

### Task 0: 开工对齐
- OpenSpec tasks: 0.1
- Proves: taxonomy / 分类导航（底稿是最新主规格）
- Files: Modify `openspec/changes/add-post-rankings/specs/`（只在主规格变了时）
- Interfaces: 无。
- RED: 无代码，无失败测试；替代验证是逐条对比主规格。
- GREEN: 对照 `origin/main`：`add-home-categories`、`add-list-details` 已归档；「分类导航」与主规格的差异只剩本 change 有意的改动。代码里 `ListingLayout`、`CategoryNav` 的属性以合入后的为准，与下面的 Interfaces 不同就按代码改写本计划。主规格或前置代码变了，用 /openspec-update-change 改本 change 再开工；再看基线在 `x-baseline-rev` 之后改了什么。
- Verify: `openspec validate add-post-rankings --strict` → valid
- Commit: 有改动才提交 `docs(spec): rebase add-post-rankings on the current specs`

### Task 1: 列表接口的排序
- OpenSpec tasks: 1.1、1.2
- Proves: post-listing / 列表接口的排序 / 三种排序、开关关着、不合法、下线的文章
- Files: Modify `api/app/content/{repositories,services,routers,schemas}.py`、`api/openapi.json`、`web/src/lib/api-client/`；Create `api/tests/integration/test_post_list_sort_api.py`
- Interfaces（Produces）:
  - `schemas.py`：`SortKey = Literal["latest", "likes", "views"]`；`PostPage.sorts: list[SortKey]`（必填）。
  - `repositories.count_published(..., sort: SortKey = "latest")`、`list_published(..., sort: SortKey = "latest")`。
  - `services.list_posts(..., sort: SortKey = "latest", likes_enabled: bool = False, views_enabled: bool = False) -> PostPage`（有默认值，现有直接调用的用例不用改）。
  - 接口：`GET /api/v1/posts?sort=latest|likes|views`；响应 `sorts` 顺序固定 latest、likes、views。
- RED: 函数名以 `test_列表接口的排序__` 开头，应用用 `build_app(url, reactions_enabled=…, view_count_enabled=…)`。
  - `三种排序`：照 Scenario 的甲乙丙；三次 slug 依次 `丙乙甲`、`乙甲丙`、`乙甲`；views 的 `total == 2`，且乙、甲的 `views` 字段是 9、5（证明取数字的子查询没有被外层连表带偏）；`sorts == ["latest","likes","views"]`。
  - `开关关着`：likes 404、views 200、不带 sort 200 且按时间；后两个 `sorts == ["latest","views"]`；反过来一组；两个都关时 `["latest"]`。
  - `不合法`：`sort=hot`、`sort=`、`sort=likes&sort=likes`、`sort=x&sort=views` 都是 400 problem+json。
  - `下线的文章`：读得最多的下线、另有带阅读量的草稿；两者都不在，`total` 相应减少。
  - `没人读过不上榜`：`post_view_counts` 里 `views=0` 的行与没有行的都不列。
  - `平手翻页不重不漏`：5 篇同时间同数字，`page_size=2`，likes 与 views 都按 id 倒序。
  - `tests/integration/test_review_privacy.py`：`_asks` 与 `_OUTLETS` 加「最热」（`sort=likes`）、「排行榜」（`sort=views`），`_SHOWN` 与「首页」相同，`look` 里的列表名单也加这两个。没通过的内容不出现在两种排序里，由它证明。
  - `与其他条件一起用`：likes、views 配 `tag`、`month`、`language`、`author` 各一例，`total` 与条目一致；`sort=likes` 时未知 `author` 仍带 `sorts`。
  - 预期失败：参数被忽略（顺序不对、200 而非 400/404）、没有 `sorts`。
- GREEN:
  - 排序键：`likes` 为 `coalesce(n, 0) desc`，`n` 来自按 `post_id` 分组的 `PostLike` 子查询（outer join）；`views` 为阅读量 desc；两者之后都接 `published_at desc, id desc`。
  - `views`：在 `_browsed` 里 inner join 并要求 `views > 0`（count 与 list 同一条件）。**必须 join `aliased(PostViewCount)`**，否则 `add-list-details` 取数字的标量子查询会关联到这张表。`content/repositories.py` 直接引 `interactions.models`。
  - service：`sorts` 按两个开关算；`sort` 不在其中抛 `NotFoundError("没有这种排序", headers={"Cache-Control": "no-store"})`；两处 `PostPage(...)` 都带 `sorts`。
  - router：参数 `sort: SortKey = "latest"`；`"sort"` 加进「只能给一次」的名单；传 `settings.reactions_enabled`、`settings.view_count_enabled`；`responses=problem_responses(400, 404)`。
- [ ] 测量（1.1）：临时写 `api/tests/integration/test_tmp_sort_perf.py`，用 `generate_series` 造 200 位作者、5000 篇、10 万个赞（约半数文章有阅读量），经 `services.list_posts` 对三种排序的首页与末页、以及一个分类的 likes 末页各量 5 次并打印；记下毫秒后删除该文件。任一超过 100 毫秒就停下报告（design D18）。结果写进 verification.md。
- Verify:
  - `cd apps/api && uv run pytest tests/integration/test_post_list_sort_api.py tests/integration/test_post_list_api.py tests/integration/test_post_browsing_api.py tests/integration/test_review_privacy.py` → 全部通过
  - `make api-client`、`pnpm --dir apps/web exec tsc --noEmit` → 退出 0；提交后 `make api-contract` → 通过
- Commit: `feat: sort the post list by likes or views`

### Task 2: 首页的「最新」「最热」
- OpenSpec tasks: 2.1（首页部分）
- Proves: post-listing / 最新与最热页签 / 关着、每份列表一个地址、英文界面与标签标题；seo-metadata / 排行榜与最热的元信息（首页的最热）
- Files: Create `web/src/lib/list-sort.ts`、`list-sort.test.ts`、`web/src/features/post-listing/{sortText.ts,SortTabs.tsx,SortTabs.module.css,ListingTitle.tsx}`；Modify `ListingLayout.tsx`、`HomeLayout.module.css`、`web/src/app/page.tsx`、`page.test.tsx`、`web/src/styles/no-hardcoded-values.test.ts`、`web/e2e/post-listing.spec.ts`、`web/e2e/seed.ts`
- Interfaces（Produces）:
  - `list-sort.ts`：`hotRequested(raw: string | string[] | undefined): boolean | null`（没有→false，`'hot'`→true，其余含 `''`、数组→null）；`sortsOf(data: { sorts?: readonly string[] } | undefined): readonly string[]`（没有就是 `[]`）。
  - `sortText.ts`（不带 `'use client'`）：`SORT_TEXT: Record<Lang, { nav; latest; hot; hotHeading; hotTitle }>` = `排序/最新/最热/最热文章/最热 · curryxu`、`Sort/Latest/Most liked/Most liked posts/Most liked · curryxu`。「最热」页只给读屏的 `h2` 用 `hotHeading`（分类页仍用分类名）。
  - `SortTabs({ base, hot }: { base: string; hot: boolean })`（client）：`base` 是「最新」的地址；「最热」是 `base` 加 `sort=hot`（`base` 有查询用 `&`，否则 `?`）。
  - `ListingTitle({ titles }: { titles: Record<Lang, string> })`（client）：`useDocumentTitle(titles[lang])`。
  - `ListingLayout` 加可选 `tabs?: React.ReactNode`、`quietHeading?: boolean`（true 时 `h2` 只给读屏）。
  - `seed.ts`：`seedLikes(slug: string, count: number): void`（`post_likes` 插 `count` 个不同的假 `user_id`）。
- RED:
  - `list-sort.test.ts`，describe「最新与最热页签」：上面各输入的返回值。
  - `page.test.tsx`（mock 的 `data` 带 `sorts`）：
    - `关着`：`sorts:['latest']` 时没有导航「排序」，`h2`「最新文章」可见；`/?sort=hot` 在接口回 404、或回 200 但没有 `sorts`（旧接口）时都是 404。
    - `每份列表一个地址`：`?sort=hot`、`&page=1`、`&page=2` 的 canonical 依 Scenario；`sort=latest`、`sort=x`、`sort=`、数组是 404 且不问接口；`listPosts` 的 query 为 `{ page, sort: 'likes' }`。
    - `页签`：开着时导航「排序」两个链接 `/`、`/?sort=hot`，只有当前项 `aria-current="page"`；`h2`「最新文章」仍在、带只给读屏的类；翻页链接 `/?sort=hot&page=2`。
    - `英文界面与标签标题`：照 Scenario 的文字与两种标题。
    - 读取失败（500、无响应）：`/?sort=hot&page=2` 是 200、没有页签、「重试」指向 `/?sort=hot&page=2`、没有 canonical、`h2` 只给读屏。
    - 超出范围：`/?sort=hot&page=99` 是 404。没有文章且 `sorts` 含 likes：页签在，显示「还没有文章」。
  - e2e：
    - 现有「空状态与读取失败 / 没有文章」会失败（e2e 开着点赞，列表卡片里多了两个页签链接）：链接断言改为 `toHaveText(['最新','最热'])`。
    - 两条「链接可辨识 / 列表标题键盘聚焦」会失败：Tab 23 → 25（多「最新」「最热」；以合入时代码里的数为准，各加 2），注释同改。
    - 新增「最新与最热页签 / 最热与翻页」：11 篇各赞数不同，点「最热」到 `/?sort=hot`、赞最多在前；下一页只有赞最少的；两个页签 ≥ 44×44（375 宽）、320 无横向滚动、浅深色 axe 无 serious / critical。
  - 预期失败：没有导航「排序」，`sort` 被忽略。
- GREEN:
  - `openHome`：`searchParams` 加 `sort`；`hotRequested` 为 null → null。`readPage(page, hot)`，hot 时带 `sort: 'likes'`；返回的 `response.status === 404` → null；有 `data` 但 hot 且 `sortsOf` 不含 `likes` → null。失败照旧 200。
  - 列表地址 `base = hot ? '/?sort=hot' : '/'`；`Pagination base={base}`；「重试」用当前地址（hot 时带请求里的 page；最新页照旧）。canonical：`base`，`page > 1` 接 `page`。hot 的 `title` 取 `hotTitle`，`ogTitle`「最热 / Most liked」，说明沿用首页当时的来源（PR 49 合入后是 `pageDescription(lang, 'home')`）。
  - 页面：`sorts` 含 likes 才传 `tabs`；`quietHeading = hot || tabs 存在`；hot 用 `ListingTitle`，否则 `DocumentTitle` 照旧。
  - 样式：一行链接，`min-height`/`min-width` 取 `var(--tap-target)`；当前项字重 600、`fg` 字、2px `accent` 下边线，别的 `muted` 字（design D17）；静止无下划线，悬停与聚焦出现。`'features/post-listing/SortTabs.module.css .tab'` 加进 `NO_UNDERLINE`。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/lib/list-sort.test.ts src/app/page.test.tsx src/styles` → 通过
  - `make e2e E2E_ARGS="e2e/post-listing.spec.ts"` → 通过
- Commit: `feat: add latest and most liked tabs to the home page`

### Task 3: 分类页的页签
- OpenSpec tasks: 2.1（分类页部分）
- Proves: post-listing / 最新与最热页签 / 在分类里看最热、没有文章的分类；seo-metadata / 排行榜与最热的元信息（分类页；`ogTitle` 是「AI · 最热」）
- Files: Modify `web/src/app/tags/page.tsx`、`page.test.tsx`、`web/e2e/post-browsing.spec.ts`
- Interfaces: Consumes Task 2 全部。分类页 hot 标题：`` `${categoryLabel(lang, category)} · ${SORT_TEXT[lang].hot} · curryxu` ``。
- RED:
  - `tags/page.test.tsx`：
    - `add-home-categories` 的「没有文章的分类…`listPosts` 未被调用」会失败：改为调用一次、`givenPosts([])`；它的 `page=2` 是 404 与「两次读取之间下线了」两条同样要给 `listPosts` mock。空分类 `sorts` 含 likes 时有页签。
    - 在分类里看最热：`name=ai&sort=hot&page=2` 的 query 为 `{ tag:'ai', page:2, sort:'likes' }`；canonical `…/tags?name=AI&sort=hot&page=2`；当前项「AI」与「最热」；翻页链接带 `name=ai&sort=hot`；标题「AI · 最热 · curryxu」与 `AI · Most liked · curryxu`。
    - 关着、`sort=latest`、`sort=x`：404。非分类标签带任何 `sort`：404。`/tags`（无 name）忽略 `sort`。
    - 标签接口或列表接口读不到：没有页签，「重试」带 `sort=hot` 与 `page`，没有 canonical。
    - 空分类的列表读取失败：显示读取失败，不显示「还没有文章」。
  - e2e「最新与最热页签 / 在分类里看最热」：照 Scenario（11 篇 `AI`，`seedLikes`；点「最热」、「下一页」、后退两次回到「最新」）。
  - 预期失败：分类页没有页签、`sort` 被忽略。
- GREEN:
  - `openTags`：`sort` 用 `hotRequested`，非法→null；非分类且 hot→null。`base` 与 `here` 在 `name` 后接 `sort=hot` 再接 `page`。
  - 分类不再因标签为空而跳过列表接口（D7）；页数上限 `max(1, ceil(total / pageSize))`。404 与缺 `sorts` 的处理同 Task 2；`readPosts` 在 hot 时带 `sort: 'likes'`。
  - canonical 按 `name`、`sort`、`page` 组 `URLSearchParams`。传给 `SortTabs` 的 `base` 是 `/tags?name=<请求里的写法>`（与翻页链接一致）。
- Verify: `pnpm --dir apps/web exec vitest run src/app/tags/page.test.tsx` → 通过；`make e2e E2E_ARGS="e2e/post-browsing.spec.ts"` → 通过
- Commit: `feat: add the most liked tab to the category pages`

### Task 4: 导航里的「排行榜」
- OpenSpec tasks: 3.2
- Proves: taxonomy / 分类导航 / 英文界面、阅读量关着、还没有的功能不出现
- Files: Modify `web/src/features/post-listing/{CategoryNav.tsx,CategoryNav.test.tsx,categoryLabels.ts,ListingLayout.tsx}`、`web/src/app/page.tsx`、`app/tags/page.tsx` 及两个测试、`web/e2e/post-listing.spec.ts`
- Interfaces（Produces）: `CategoryNav({ current, ranking }: { current: Category | 'ranking' | null; ranking?: boolean })`；`ListingLayout` 的 `current` 同此并透传 `ranking`；`NAV_TEXT` 加 `ranking`：`排行榜` / `Most read`。
- RED:
  - `CategoryNav.test.tsx`（describe「分类导航 / 中文界面、英文界面」）：`ranking` 为 true 时第一项「排行榜」（`/ranking`），英文 `Most read`，`current='ranking'` 只有它带 `aria-current`；不给 `ranking` 时第一项是「综合」。现有「还没有的功能不出现」去掉对「排行榜」的断言。
  - 两个页面测试：`sorts` 含 views 有「排行榜」，不含或读取失败没有。现有分类页「还没有的功能」用例改为只查「喜欢」（mock 不带 `sorts` 时也不会有另外两样）。
  - e2e：两条「列表标题键盘聚焦」Tab 25 → 26（多「排行榜」）。
  - 预期失败：没有「排行榜」链接。
- GREEN: 排在「综合」之前，同样式，行内线条 SVG 图标 `aria-hidden`；页面传 `ranking={sortsOf(data).includes('views')}`。
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-listing src/app/page.test.tsx src/app/tags/page.test.tsx` → 通过；`make e2e E2E_ARGS="e2e/post-listing.spec.ts"` → 通过
- Commit: `feat: link the ranking from the category navigation`

### Task 5: 排行榜页
- OpenSpec tasks: 3.1
- Proves: post-listing / 排行榜（全部 Scenario）；seo-metadata / 排行榜与最热的元信息（/ranking、读不到、英文的说明与分享标题、站点地图：`web/e2e/ranking.spec.ts` 取一次 /sitemap.xml）
- Files: Create `web/src/app/ranking/page.tsx`、`page.test.tsx`、`web/src/features/post-listing/{RankingList.tsx,RankingList.module.css,rankingText.ts}`、`web/e2e/ranking.spec.ts`；Modify `web/src/lib/read-failure.ts`（page 联合类型加 `'ranking'`）
- Interfaces:
  - Consumes: `ListingLayout`、`ListingTitle`、`sortsOf`、`Pagination`、`pageNumber`、`SearchForm`、`PostList.module.css` 的 `.titleLink`；`add-list-details` 的阅读量短写与读屏文字（开工先 `grep -rn "views" apps/web/src/features/post-listing` 找到它，复用，不另写）。
  - Produces: `RankingList({ posts, first }: { posts: PostPage['items']; first: number })`；`RANKING_TEXT: Record<Lang, { heading; empty; title }>` = `排行榜/还没有阅读记录/排行榜 · curryxu`、`Most read/No reads yet/Most read · curryxu`。
- RED:
  - `page.test.tsx`，describe「排行榜」：
    - 名次：第 2 页的名次是 11、12；每项有标题链接（`lang` 随文章）、署名、阅读量，没有摘要、标签、点赞数；`listPosts` 的 query 为 `{ page, sort: 'views' }`；分页链接 `/ranking?page=1`；导航当前项「排行榜」。
    - 还没人读过：显示提示、没有名次；`page=2` 404。
    - 开关关着：接口 404、或 `sorts` 不含 views，页面 404。`page=0`、`abc`、超出总页数 404。
    - 读取失败（500、无响应）：200、提示、「重试」指向当前地址（含 `page`）、没有 canonical、导航无「排行榜」。
    - 英文的说明与分享标题：英文界面下 `generateMetadata` 的 `description`、`openGraph.title` 照规格，没有中文（首页与分类页的最热在 Task 2、3 的测试里同样断言）。
    - 页头与英文：两种标题；canonical `…/ranking`、`page=2` 带 `?page=2`；没有 `robots`。
    - 署名：没有资料不显示；退出写作的写「已注销的作者」。
  - `ranking.spec.ts`：名次（12 篇 `setViews`，第 3、4 相同，较晚的是 3；点「下一页」到 `/ranking?page=2`，11、12）；还没人读过；320 与 1280 × 浅深色 × 中英文：无横向滚动（含 80 个无空格字符的标题）、axe 无 serious / critical、标题链接与署名链接 ≥ 44×44（窄屏）；键盘能走到标题链接。开关关着与读取失败由 Vitest 证明（e2e 固定开着开关）。
  - 预期失败：`/ranking` 不存在。
- GREEN:
  - `page.tsx`：`current="ranking"`，`h2`「排行榜」可见，版式同首页；`first = (page - 1) * pageSize + 1`；404 规则同 Task 2；`pageMetadata` 的 `ogTitle`「排行榜 / Most read」，说明沿用首页当时的来源；读不到时只给 `title`、`description`。
  - `RankingList`：`ol` 无默认记号，每项左侧名次数字，`名次 ≤ 3` 用 `accent-text`；标题 `h3`；下一行署名与阅读量。署名链接带 `tap-target`。不加进 `post-listing/index.ts`。
- Verify: `pnpm --dir apps/web exec vitest run src/app/ranking/page.test.tsx src/styles` → 通过；`make e2e E2E_ARGS="e2e/ranking.spec.ts"` → 通过；`pnpm --dir apps/web exec tsc --noEmit` → 退出 0
- Commit: `feat: add the most read ranking page`

### Task 6: 基线与脚本体积
- OpenSpec tasks: 3.3
- Proves: post-listing / 排行榜（基线记录与 arch.md §6）
- Files: Modify `docs/baseline/design.md` §5
- Interfaces: 无。
- RED: 文档改动，无失败测试。改前数值：在本分支第一个代码提交之前的提交上，取 verification.md 里 `add-list-details` 记下的 `post page scripts`；没有就在开工时先跑一次 `post-quality.spec.ts` 记下。
- GREEN: §5 加两行：「页签 | 一组链接，`aria-current` 标当前项；当前项字重 600、`fg` 字、`accent` 下边线」「排行榜 | 名次、标题链接、署名、阅读量；前三名数字用 `accent-text`；不写摘要、点赞数、标签」。
- Verify:
  - `git diff docs/baseline` → 只多这两行
  - `make e2e E2E_ARGS="e2e/post-quality.spec.ts e2e/footer.spec.ts e2e/authors.spec.ts"` → 通过；`post page scripts: N bytes` 不大于改前值且 ≤ 153600，两个数记入 verification.md
  - `pnpm --dir apps/web exec eslint src e2e`、`pnpm --dir apps/web exec prettier --check src e2e`、`cd apps/api && uv run ruff check . && uv run mypy .` → 退出 0
- Commit: `docs: record the tabs and the ranking in the design baseline`

## 与别的分支合并

PR 46 的「写文章」只在 `/`，加页签时保留在标题行。撞车总表见 `add-list-details/design.md`。

`add-post-covers` 同时改 `services.list_posts`：后合的一方两边都保留（`sort`/`sorts` 与小图地址），重新生成客户端。排行榜不放小图。

## Review Focus

1. 「最热」读取失败时：应是 200、「重试」回到带 `sort` 与 `page` 的当前地址，而不是回「最新」—— Task 2、3。
2. 阅读量表里有 0 的行：不应上榜 —— Task 1。
3. 网页先于后端换上（响应没有 `sorts`）：不显示页签与「排行榜」，`?sort=hot`、`/ranking` 是 404，其余照常 —— Task 2、5。
4. 空分类在列表接口读不到时：应说读不出来，而不是「还没有文章」—— Task 3。
5. 320px 下名次列加超长标题：不应出现横向滚动条 —— Task 5。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 0.1 | Task 0 |
| 1.1 | Task 1 |
| 1.2 | Task 1 |
| 2.1 | Task 2、Task 3 |
| 3.1 | Task 5 |
| 3.2 | Task 4 |
| 3.3 | Task 6 |
