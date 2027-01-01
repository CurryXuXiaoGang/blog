# 列表每项带作者、阅读量、点赞数和标签 Implementation Plan

Spec: openspec/changes/add-list-details/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 首页、标签页、归档页与作者主页的列表每项显示标题、一行摘要、署名、阅读量、点赞数和标签。

**Architecture:** 列表接口的条目换成 `PostListItem`，数字由列表那条 SQL 的标量子查询带出。`features/post-listing` 的 `PostList` 换内容，归档页经 `PostCardBody` 传 `withDate`。

**Tech Stack:** FastAPI、SQLAlchemy、PostgreSQL 16、Next.js、CSS Modules、pytest、Vitest、Playwright + axe。

**前置:** `add-home-categories` 已合入。开工时确认 `features/post-listing/ListingLayout.tsx` 存在，不在就停下报告。

## Global Constraints

- arch.md §2：「**绿灯 = `make check` 通过。**」本机只跑相关测试；全量 `make check` 与整套 `make e2e` 由 PR 的 CI 跑。`make e2e` 一次只跑一份。
- arch.md §3：SQL 只在 `repositories`；`features` 之间只经各自的 `index.ts`；后端调用经生成的客户端。
- arch.md §4：`strict`，禁止 `any`；注释用英文、短、只写为什么。
- prod.md BR-13：新建的文字表写成 `Record<Lang, …>` 或 `Record<键, string>`，少写一种语言时类型检查就失败；并登记进 `eslint.config.mjs`「不写死中文」的名单（与已批准的 `categoryLabels.ts` 同一类），别的文件里不写中文。
- arch.md §5：测试名含 Requirement 或 Scenario 名；涉及数据的测试连真实 PostgreSQL。
- arch.md §6：文章页首屏 JS（gzip）≤ 153600 字节；本 change 改后不得比改前大。
- docs/baseline/design.md：颜色、字号、间距、圆角只用令牌；无阴影无动效；1024px 以下点击范围 ≥ 44×44；320px 无横向滚动。
- 本 change 无数据库迁移。若执行中发现需要，停下报告；迁移号接在合并时 main 最后一个后面。
- curryxu.com 首页也读文章列表接口：design 里列出的字段与参数不改名、不去掉，默认顺序不变。
- 先写失败测试并确认按预期失败，再写最小实现。命令被拒绝或要人点「允许」就停下报告，不换写法。

## Tasks

路径相对仓库根目录；`api/` 指 `apps/api/`，`web/` 指 `apps/web/`。

### Task 0: 开工对齐
- OpenSpec tasks: 0.1
- Proves: site-shell / 链接可辨识（底稿是最新主规格）
- Files: Modify `openspec/changes/add-list-details/specs/{post-listing,site-language,site-shell}/spec.md`（只在主规格变了时）
- Interfaces: 无。
- RED: 无代码，无失败测试；替代验证是逐条对比主规格。
- GREEN: `git fetch` 后对照 `origin/main`：第一步已归档；三个 MODIFIED 需求与主规格的差异只剩本 change 有意改的句子和场景。PR 46 的「写文章」例外已抄进来；主规格又多了别的改动就用 /openspec-update-change 抄进本 change 的版本。再看基线在 `x-baseline-rev` 之后改了什么（已知：BR-13、AC-7，本规划已照它写）。
- Verify: `openspec validate add-list-details --strict` → valid
- Commit: 有改动才提交 `docs(spec): rebase add-list-details on the current specs`

### Task 1: 列表接口带上标签和数字
- OpenSpec tasks: 1.1、1.2
- Proves: post-listing / 公开文章列表接口（取最近三篇、标签与数字、开关关着、一次查出）
- Files:
  - Modify: `api/app/content/repositories.py`、`services.py`、`schemas.py`、`routers.py`
  - Modify: `api/tests/integration/{test_post_list_api,test_author_public_fields,test_review_privacy}.py`、`api/openapi.json`、`web/src/lib/api-client/`（生成）
  - Modify（只补类型要求的字段 `tags: []`、`views: null`、`likes: null`）：`web/src/app/page.test.tsx`、`archive/page.test.tsx`、`tags/page.test.tsx`、`authors/[handle]/page.test.tsx`
- Interfaces（Produces）:
  - `PostListItem(PostSummary)`：`tags: list[str]`、`views: int | None`、`likes: int | None`；`PostPage.items: list[PostListItem]`。`PostDetail` 不变。
  - `services.list_posts(..., with_views: bool, with_likes: bool)`；`repositories.list_published(...)` 同样两个参数，行的具名列为 `Post`、`slug`、`AuthorProfile`、`views`、`likes`。唯一调用方是 `services.list_posts`。
  - 生成的 TS 类型 `PostListItem`。
- [ ] Step 0：改代码前运行 `make e2e E2E_ARGS="e2e/post-quality.spec.ts"`，记下 `post page scripts: N bytes`（Task 4 对比）。
- RED（`test_post_list_api.py`；开两个开关照本文件用 `Settings` 起应用的 `_configured_client`）:
  - `test_公开文章列表接口__标签与数字`：甲标签 `["软件","树莓派"]`、阅读 1204、46 个赞，乙什么都没有 → 依次 `(["软件","树莓派"], 1204, 46)`、`([], 0, 0)`；甲另有 1 个收藏，响应里没有键 `favorites`，也没有任何账号编号。
  - `test_公开文章列表接口__开关关着`：参数化两种组合，关的字段是 `None`，开的是数字。
  - `test_公开文章列表接口__一次查出`：用 `before_cursor_execute` 记语句（写法见 `test_reader_data.py`），两个开关开着，10 篇与 50 篇（`page_size=50`）语句条数相同。
  - 会失败的现有用例：`test_公开文章列表接口__取最近三篇` 的整项相等，补 `"tags": [], "views": None, "likes": None`；`test_公开文章列表接口__数据库时区不是UTC时仍给UTC时间` 直接调 service，补 `with_views=False, with_likes=False`。
  - `test_author_public_fields.py`：列表条目的字段全集加 `tags`、`views`、`likes`（新常量 `_ITEM = _SUMMARY | {…}`，只用于列表；详情不变）。
  - `test_review_privacy.py`（逐字节比「没通过的内容不公开」，比法不许放宽）会失败两处：`_SHOWN` 里「首页」「标签页」「按月归档」「按作者」各加 `"tag"`；`review_changes_nothing` 先多看一遍再取 `before`，因为第一遍会记下一次阅读，列表里的阅读量随后才稳定。
  - 预期：前两个新用例因缺字段失败。「一次查出」现在就会过，它是防逐篇查询的回归护栏。
- GREEN:
  - 开着：`views` 是 `coalesce((SELECT views FROM post_view_counts WHERE post_id = posts.id), 0)`，`likes` 是 `post_likes` 按本篇 `count(*)` 的标量子查询；关着：`null()`，同一列名、不带子查询。
  - 直接引 `app.content.interactions.models`（design D3）。`tags` 取 `post.tags`。
  - router 传 `with_views=settings.view_count_enabled`、`with_likes=settings.reactions_enabled`。
  - `make api-client` 重新生成。
- 量一次（1.1）：临时测试文件（不提交）在测试容器里用 `generate_series` 造 200 位作者、5000 篇、10 万个赞，`ANALYZE` 后调 `list_published` 第 1 页 5 次记耗时；超过 50 毫秒就停下报告。结果写进 verification.md，然后删掉该文件。
- Verify:
  - `cd apps/api && uv run pytest tests/integration/test_post_list_api.py tests/integration/test_post_detail_api.py tests/integration/test_post_browsing_api.py tests/integration/test_author_public_fields.py tests/integration/test_review_privacy.py tests/unit/test_openapi.py tests/unit/test_layering.py` → 全部通过
  - `make api-client` 后提交生成物，`make api-contract` → 退出 0
  - `pnpm --dir apps/web exec tsc --noEmit` → 退出 0
- Commit: `feat: give the post list its tags, views and likes`

### Task 2: 数字的短写法与读屏文字
- OpenSpec tasks: 2.1
- Proves: post-listing / 列表每项的内容 / 大数字的写法、都关着、真的是 0；site-language / 英文界面的文字 / 首页（数字读法）
- Files:
  - Create: `web/src/lib/count.ts`、`count.test.ts`
  - Create: `web/src/features/post-listing/messages.ts`、`ItemStats.tsx`、`ItemStats.test.tsx`
  - Modify: `web/src/features/post-listing/PostList.module.css`
- Interfaces（Produces）:
  - `shortCount(n: number): string`（`lib/count.ts`，`add-article-rail` 以后也用）。
  - `ItemStats({ views, likes }: { views?: number | null; likes?: number | null })`，default export，`'use client'`；不进 `index.ts`。
- RED:
  - `count.test.ts`「列表每项的内容 / 大数字的写法」：`0→'0'`、`999→'999'`、`1000→'1k'`、`1999→'1.9k'`、`9999→'9.9k'`、`10000→'10k'`、`12345→'12k'`、`999999→'999k'`、`1000000→'1m'`、`1250000→'1.2m'`。
  - `ItemStats.test.tsx`，「列表每项的内容」：
    - 中文 `1204, 46`：可见 `1.2k`、`46`，读屏文字 `阅读 1,204`、`点赞 46`；短写法与 `svg` 都带 `aria-hidden="true"`。
    - 英文：`1,204 views`、`46 likes`；值为 1 时 `1 view`、`1 like`。
    - `null, null` 与 `undefined, undefined`：什么都不渲染。只关一个时没有它的图标。`0, 0`：两个 `0`。
  - 预期：模块不存在而失败。
- GREEN:
  - `shortCount`：<1000 照写；<10000 一位小数加 `k`；<1000000 整数 `k`；再大一位小数加 `m`；一律向下取（用整数运算），`.0` 不写。
  - `messages.ts`（只本 feature 用，design D8；登记进 `eslint.config.mjs` 的名单）：zh `阅读 {n}`、`点赞 {n}`；en `{n} view(s)`、`{n} like(s)` 分单复数；`{n}` 用 `toLocaleString('en-US')`。
  - 每个数字：一个 `span` 内含自绘线条 SVG（眼睛、拇指，`currentColor`）、`aria-hidden` 的短写法、`.srOnly` 的读屏文字。`.srOnly` 的声明照 `post-reading/post.module.css` 的 `.sr-only`。
- Verify: `pnpm --dir apps/web exec vitest run src/lib/count.test.ts src/features/post-listing/ItemStats.test.tsx src/styles` → 全部通过
- Commit: `feat: write view and like counts in short form`

### Task 3: 列表每项换成新内容，归档页保留日期
- OpenSpec tasks: 2.2
- Proves: post-listing / 列表每项的内容（都开着、都关着、真的是 0）、首页最新文章列表（按发布时间倒序、日期按上海时区、署名链接、没有资料的归属）；site-shell / 链接可辨识；site-language / 英文界面的文字 / 首页
- Files:
  - Modify: `web/src/features/post-listing/PostList.tsx`、`PostList.module.css`
  - Modify: `web/src/features/post-browsing/PostCardBody.tsx`、`Archive.tsx`、`web/src/styles/no-hardcoded-values.test.ts`
  - Modify: `web/src/app/page.test.tsx`、`archive/page.test.tsx`、`tags/page.test.tsx`、`authors/[handle]/page.test.tsx`
- Interfaces:
  - Consumes: `PostListItem`、`ItemStats`。
  - Produces: `PostList({ posts: PostListItem[]; heading?: 'h2' | 'h3'; withDate?: boolean })`；`PostCardBody` 加 `withDate?: boolean` 原样传下，只有 `Archive` 传。
- RED:
  - `page.test.tsx`（`add-home-categories` 之后这些断言在 `listCard(container)` 里找），会失败的现有用例与改法：
    - 「按发布时间倒序：…日期与阅读时长」：改名去掉这两样，断言改为没有 `time`、没有「分钟读完」。
    - 「署名链接」：`byline.parentElement` 不再是 `林一 · 2026-12-27 · 6 min read`，改为它里面没有日期和 `min read`。
    - 「没有资料的归属」两例：改为没有署名链接、没有 `time`、只剩标题这一个链接。
    - 「匿名文章的署名 / 各处署名」两例：`startsWith(name + ' · 2026-12-27')` 改为文字恰为 `name`，仍无链接。
    - 「英文界面的文字 / 首页」：`2026-12-27 · 1 min read` 改为给 1204、46 并断言 `1,204 views`、`46 likes`。
  - 新增（`page.test.tsx`）：
    - 「列表每项的内容 / 都开着」：有 `curry`、`1.2k`、`46`；标签链接 `软件`、`树莓派` 依作者顺序，`href` 为 `/tags?${new URLSearchParams({ name })}`，`lang="zh-CN"`。
    - 「都关着」：有标签的那项摘要后只有标签；没标签的那项摘要后没有任何元素；没有 `0`、没有 `svg`。
    - 「真的是 0」：两个 `0`。
    - 旧接口的回应（没有 `tags`、`views`、`likes`）照常渲染，什么数字都没有。
    - 一项里 `listitem` 仍只有它自己（标签不做嵌套列表）。
  - 标签名 `C# & .NET`：链接 `href` 为 `/tags?name=C%23+%26+.NET`。
  - `archive/page.test.tsx`「按月归档页」：现有日期断言保留，另加该项同时有 `1.2k` 与标签链接。
  - `tags/page.test.tsx`、`authors/[handle]/page.test.tsx`「列表每项的内容」各加一条：有标签链接、没有 `time`。
  - 预期失败：仍有日期与阅读时长，没有标签和数字。
- GREEN:
  - 每项：标题（不变）、`<p>` 摘要、一个 `div.meta`，内依次为署名、日期（仅 `withDate`）、`ItemStats`、标签组 `span.tags`（`margin-inline-start: auto`，内部 `flex-wrap`）。署名、日期、数字、标签全无时不输出 `div.meta`。去掉 ` · `，间距用 `gap`。
  - 标签是普通 `<a>`（用 `post.tags ?? []`）。署名与标签静止时 `text-decoration: none`，`:hover` 与 `:focus-visible` 出现下划线，字色不变（design D7）：署名 `.byline` 用 `var(--fg-2)`；标签 `.tag` 用 `var(--muted)`、`background: var(--surface-warm)`、`border-radius: var(--radius-sm)`。`no-hardcoded-values.test.ts` 的 `NO_UNDERLINE` 加 `'features/post-listing/PostList.module.css .byline'` 与 `'… .tag'`。
  - 样式：摘要 `white-space: nowrap`、`overflow: hidden`、`text-overflow: ellipsis`，其祖先需要时加 `min-width: 0`；`div.meta` 为可换行的 flex。
  - 1024px 以下署名与标签用实际盒子 `inline-flex`、`min-height` 与 `min-width` 取 `var(--tap-target)`，署名去掉 `tap-target` 类（伪元素会互相压住）且盒子里文字靠左（不写 `justify-content: center`，design D13；做法同 `post.module.css` 现有的 `.author`）；署名与标签在各种宽度都写 `overflow-wrap: anywhere`、`max-width: 100%`，`min-width` 不让它们撑宽信息行（30 字笔名、200% 字号）。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/app src/features src/styles` → 全部通过
  - `pnpm --dir apps/web exec tsc --noEmit` → 退出 0
- Commit: `feat: show the writer, counts and tags on each listed post`

### Task 4: 端到端、基线与体积
- OpenSpec tasks: 2.3
- Proves: post-listing / 列表每项的内容（都开着、中文界面、英文界面、手机与无障碍）、首页最新文章列表；site-shell / 链接可辨识 / 列表里的作者名与标签、文章页上的作者名不在例外内
- Files:
  - Modify: `web/e2e/post-listing.spec.ts`、`authors.spec.ts`、`seed.ts`、`docs/baseline/design.md`
- Interfaces: Produces（`seed.ts`）：`seedLikes(slug: string, count: number): void`，写 `post_likes`，账号编号用占位串。
- RED（实现已在 Task 3 完成，下列是浏览器层的验收用例，写好应直接通过；不通过就回去修实现）:
  - `post-listing.spec.ts` 会失败的现有用例：「按发布时间倒序，不含草稿与下线文章」删 `2026-12-27`、`约 1 分钟读完` 两条，改为断言没有 `time`；「日期按上海时区」改为首页没有日期、`/archive` 该项 `time` 为 `2026-12-27`。
  - 新增「列表每项的内容 / 都开着」：`setViews` 1204、`seedLikes` 46；`request.get('/')` 的 HTML 含 `1.2k`、`阅读 1,204`、`点赞 46` 与标签。
  - 新增「列表每项的内容 / 手机与无障碍」：5 个标签（含 30 个无空格字母）、30 字笔名；320px、根字号 16 与 32px、浅深色、中英文：无横向滚动；`expectTapTarget` 署名与每个标签；两两 `expectNoOverlap`；serious / critical 为 0；摘要高度是一行。
  - 新增「链接可辨识 / 列表里的作者名与标签」：浅、深色下静止无下划线、字色与底色照规格，悬停与键盘聚焦出现下划线、字色不变，聚焦有焦点环；「文章页上的作者名不在例外内」一条。
  - `authors.spec.ts`「署名链接」与「作者名字的对齐与点击范围」（首页、标签页、归档页，含一字与 30 字笔名）的量法不改，照新版式通过；首页作者卡片那几句由第一步删掉。
  - `post-listing.spec.ts` 新增「列表每项的内容 / 中文界面」「/ 英文界面」：照规格；量署名左边与标题左边、标签右边与文字栏右边，差 ≤ 1px。
- GREEN: design.md §5「文章卡片」一行改为：「标题（链接）、一行摘要、署名、阅读量、点赞数、标签；发布日期只在归档页」，其余文字保留；§5「链接」一行加「文章列表里的作者名与标签静止时不加下划线，悬停与键盘聚焦时出现；标签有浅底色」。发现版式问题回 Task 3 的文件修。
- Verify:
  - `make e2e E2E_ARGS="e2e/post-listing.spec.ts e2e/authors.spec.ts e2e/post-browsing.spec.ts e2e/post-language.spec.ts e2e/footer.spec.ts"` → 全部通过
  - `make e2e E2E_ARGS="e2e/post-quality.spec.ts"` → 通过，字节数不大于 Task 1 Step 0，两个数写进 verification.md
  - `pnpm --dir apps/web exec eslint src e2e` 与 `pnpm --dir apps/web exec prettier --check src e2e` → 退出 0
  - `git diff docs/baseline` → 只有这两行
- Commit: `test: check the list details in the browser and record the card contents`

## Review Focus

1. 阅读量到了 999999 或 999950：应写 `999k`，不出现 `1000k` —— Task 2。
2. 网页先于接口换上，回应缺 `tags`、`views`、`likes`：列表照常，不报错、不写 0 —— Task 3。
3. 摘要是 80 个无空格字符、320px：省略号结尾，不撑宽页面 —— Task 4（现有「320px 宽的长标题」）。
4. 开关全关时的匿名文章：仍写「已注销的作者」，元信息行只有它 —— Task 3（匿名文章的署名）。
5. 标签名含 `&`、`#`、空格：链接仍到同一个标签 —— Task 3。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 0.1 | Task 0 |
| 1.1 | Task 1 |
| 1.2 | Task 1 |
| 2.1 | Task 2 |
| 2.2 | Task 3 |
| 2.3 | Task 4 |
