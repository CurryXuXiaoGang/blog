# 文章页右栏：作者卡片与目录 Implementation Plan

Spec: openspec/changes/add-article-sidebar/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 文章页右边是作者卡片和目录；目录能收起、留在屏幕上、标出正在读的一节。

**Architecture:** 单个作者接口加 `views`。卡片与目录沿用「两份、按宽度只显示一份」，电脑端两样放在同一个右栏容器里，只有目录 sticky。当前一节由打开后下载的一小段代码标记。

**Tech Stack:** FastAPI、SQLAlchemy、PostgreSQL、Next.js、CSS Modules、pytest、Vitest、Playwright + axe。

**前置:** `add-home-categories`、`add-list-details`、`add-article-rail` 已合进本分支（叠着写，见 design 的 Context）。开工时确认 `apps/web/src/lib/count.ts`（`shortCount`）与 `apps/web/src/features/post-reactions/ActionRail.tsx` 存在，缺一个就停下报告。版面以 `add-article-rail` 的 plan.md 为准：`article.page > [rail, div.article]`，`div.article` 依次是 `div.sheet`、右栏、末尾的作者卡片、children（右栏原在 `div.sheet` 之前，Task 7 移到之后）。它的 `rail` 指左侧互动栏，本 change 的右栏容器叫 `.side`。

## Global Constraints

- arch.md §2：「**绿灯 = `make check` 通过。**」本机只跑相关测试；全量 `make check` 与整套 `make e2e` 由 PR 的 CI 跑。`make e2e` 一次只跑一份。
- arch.md §3：SQL 只在 `repositories`；`features` 之间只经各自的 `index.ts`；后端调用经生成的客户端；接口只加可空字段。
- arch.md §4：`strict`，禁止 `any`；注释用英文、短、只写为什么。
- arch.md §5：测试名含 Requirement 或 Scenario 名；涉及数据的测试连真实 PostgreSQL。
- arch.md §6：文章页首屏 JS（gzip）≤ 153600 字节。
- docs/baseline/design.md：颜色、字号、间距、圆角只用令牌；无阴影无动效；状态不只靠颜色；1024px 以下点击范围 ≥ 44×44；320px 无横向滚动。
- 本 change 无数据库迁移。若发现需要，停下报告；迁移号接在合并时 main 最后一个后面。
- 先写失败测试并确认按预期失败，再写最小实现。命令被拒绝或要人点「允许」就停下报告，不换写法。

## Tasks

路径相对仓库根目录；`api/` 指 `apps/api/`，`web/` 指 `apps/web/`。

### Task 0: 开工对齐

- OpenSpec tasks: 0.1
- Proves: author-profile / 作者名字的对齐与点击范围（底稿是最新主规格）
- Files: Modify `openspec/changes/add-article-sidebar/specs/`（只在主规格变了时）
- Interfaces: 无
- RED: 无代码，无失败测试。
- GREEN: 对照主规格叠上前面几块的改动（叠着写，`add-article-rail` 还没归档）：各 MODIFIED 的差异只剩有意的改动（「文章页标题区」来自 `add-article-rail`，「英文界面的文字」来自 `add-list-details`）。主规格或前置代码变了，用 /openspec-update-change 改本 change 再开工；再看基线在 `x-baseline-rev` 之后改了什么。
- Verify: `openspec validate add-article-sidebar --strict` → valid
- Commit: 有改动才提交 `docs(spec): rebase add-article-sidebar on the current specs`

### Task 1: 单个作者接口给阅读总数

- OpenSpec tasks: 1.1
- Proves: author-profile / 作者的阅读总数 / 只算已发布、开关关着；作者公开资料 / 公开接口不带账号信息
- Files:
  - Modify: `api/app/content/authors/{schemas,repositories,service,router}.py`、`api/tests/integration/test_author_profiles.py`
  - 生成: `api/openapi.json`、`web/src/lib/api-client/`
- Interfaces:
  - Produces: `PublicAuthorDetail(PublicAuthor)` 加 `views: int | None`（无默认值）；`GET /api/v1/authors/{handle}` 返回它，列表仍返回 `PublicAuthor`。生成的 `getAuthor` 数据带 `views: number | null`。
- RED:
  - `test_作者的阅读总数__只算已发布`（`view_count_enabled=True`）：甲两篇已发布读过 10、5，一篇下线 100，一篇草稿，站长一篇 7；甲 `views == 15`、站长 `7`；甲再下线读过 5 的那篇后下一次请求是 `10`。阅读量直接写 `PostViewCount` 行。
  - `test_作者的阅读总数__开关关着`：`views is None`，其余字段同上。
  - `tests/integration/test_author_public_fields.py`：单个作者的字段全集另立 `_AUTHOR_DETAIL = _AUTHOR | {"views"}`，列表仍是 `_AUTHOR`；`tests/integration/test_review_privacy.py` 应照旧通过。
  - 会失败的现有用例：`test_作者公开资料__公开接口不带账号信息` 的 `one.json()` 改为 `{**expected, "views": None}`，`listed` 不变。
  - 预期失败：响应里没有 `views`（KeyError）。
- GREEN:
  - `repositories.sum_views(session, user_id: str | None) -> int`：`coalesce(sum(PostViewCount.views), 0)`，连 `Post`，只算 `PUBLISHED`，归属用 `same_owner`（NULL 是站长）。直接引 `content.interactions.models`。
  - `service.get_author(session, handle, *, with_views: bool) -> PublicAuthorDetail`；关着时不查、给 None。router 传 `settings.view_count_enabled`。
  - 运行 `make api-client`。TS 测试里构造作者数据的地方若 `tsc` 报缺 `views`，补 `views: null`。
- Verify:
  - `cd apps/api && uv run pytest tests/integration/test_author_profiles.py tests/integration/test_byline_join.py tests/integration/test_author_public_fields.py tests/integration/test_review_privacy.py tests/unit/test_openapi.py tests/unit/test_layering.py` → 全部通过
  - 提交后 `make api-contract` → 通过
- Commit: `feat: give an author's total views`

### Task 2: 作者卡片代替「关于作者」

- OpenSpec tasks: 1.2、1.3
- Proves: post-reading / 作者卡片（全部 Scenario）、文章页署名（三个 Scenario）；author-profile / 作者名字的对齐与点击范围
- Files:
  - Create: `web/src/features/post-reading/AuthorCard.tsx`
  - Modify: 同目录 `Article.tsx`、`ArticleView.tsx`、`post.module.css`、`Article.test.tsx`；`web/src/lib/i18n/messages.ts`
  - Modify: `web/e2e/authors.spec.ts`
- Interfaces:
  - Consumes: Task 1 的 `views`；`shortCount(n: number): string`（`@/lib/count`）。
  - Produces: `CardAuthor = { name: string; handle: string | null; departed?: boolean; bio: string; initial?: string; postCount?: number | null; views?: number | null }`（`ArticleView` 的 `author` 类型）；`AuthorCard({ author, id, className }: { author: CardAuthor; id: string; className?: string })`，服务端组件。右栏容器 `div.side`，Task 3 的电脑端目录放在里面、卡片之后。
- RED（`Article.test.tsx`；jsdom 里两份卡片都在）:
  - 新增 `作者卡片 / 电脑与手机`：`postCount: 18, views: 12345`、笔名 `curry`、简介「写技术」；`getAllByRole('region', { name: '关于作者' })` 长度 2，内容相同，各含 `C`（`aria-hidden="true"`）、链接 `curry`、`写技术`、`18`「文章」、`12k`「阅读」；第一份在正文之前，第二份在正文之后、相关文章之前。
  - 新增 `作者卡片 / 缺一部分`：`views: null` → 没有「阅读」，有 `18`「文章」；`getAuthor` 返回 500 → 有首字与笔名链接，没有简介和任何数字。
  - 新增 `作者卡片 / 笔名以表情或长字开头`：`👨‍👩‍👧一家` 的首字是整个 `👨‍👩‍👧`；`林一` → `林`；`éa` → `É`。
  - 新增 `作者卡片 / 作者资料关着`：`author: null` 且 2 个二级标题 → 没有卡片、没有目录、没有 `.side`。
  - 会失败的现有用例与改法：`about()` 改为返回全部两份、断言逐份做；`关于作者` 的整段 `textContent` 断言改成上面的卡片内容；「简介为空」删 `toHaveLength(1)` 个 `p` 的断言，改为没有简介元素；`匿名文章的署名` 两例保留整段相等（只有标题和名字，无首字、无链接、无数字）；英文用例照规格「英文界面」：`About the author`、`1 Post`、`12k Views`，笔名与简介仍是原文。
  - 预期失败：找到 1 个 region，没有首字和数字。
- GREEN:
  - `Article.readAuthor` 给出 `bio`、`postCount: data?.postCount ?? null`、`views: data?.views ?? null`、`initial`。匿名作者不给 `initial` 与数字。
  - `initial`：`new Intl.Segmenter().segment(name)` 的第一个字素；匹配 `/\p{Script=Latin}/u` 时大写。只在 `Article.tsx`（服务器）算。
  - 卡片：`section` 用 `aria-labelledby`，id 由 `ArticleView` 经 `id: string` 属性传入，右栏与末尾两份各用一个，不用 `useId()`；`h2`「关于作者」只给读屏（`.srOnly`）；首字（`radius-pill`、`accent-soft` 底 `accent-text` 字，`var(--space-12)` 见方）、右边是笔名链接（沿用 `styles.author` 与 `author-target`）和简介、下面数字两格并排居中；只有一格时占满。卡片 `surface` 底、`1px solid var(--border)`、`radius-md`（design D12）。`null` 的项整格不渲染，不写 0。`overflow-wrap: anywhere`、`min-width: 0`。
  - 两个数字的格子在 1024px 以下 `display: none`（design D14）。
  - `messages.ts`：`authorPosts` 文章 / Posts、`authorPost` 文章 / Post，`authorViews` 阅读 / Views、`authorView` 阅读 / View（数字是 1 时用单数）。
  - `ArticleView`：`author` 为空且目录少于 3 项时不渲染 `.side`。版面：`.side` 在 `div.article` 里原目录侧栏的位置（`div.sheet` 之前）；1024px 以下 `display: none`，末尾那份在 1024px 及以上 `display: none`。≥1024px `.side` 在 `grid-column: 2; grid-row: 1`、`align-self: stretch`；`.article` 有 `.side` 时分出第二列（原来看 `.tocAside`）。
- e2e（`post-reading.spec.ts`）：`add-article-rail` 的「文章页版面 / 宽屏」里「无目录时 `.article` 单列」会失败（站长有资料，右栏有卡片），改为两列、右栏只有卡片。
- e2e（`authors.spec.ts` 新增）:
  - `作者卡片 / 电脑与手机`：甲 18 篇（`userId`），`setViews` 合计 12345；1280px 只见右栏那份且在目录上方，375px 只见正文后那份；页面上可见的卡片笔名链接恰好 1 个。
  - `作者卡片 / 英文界面`：1280、1024、320px，照规格的文字，无横向滚动，卡片里的文字都不被切掉。
  - `作者卡片 / 笔名以表情或长字开头`：320 与 1024px，30 个无空格英文字符无横向滚动，axe 0 项 serious / critical。
  - 现有「作者名字的对齐与点击范围」用例：「关于作者」改为量可见卡片的笔名对简介左边缘（390px）；桌面用例的 `toHaveCount(2)` 只数可见链接（加 `.filter({ visible: true })`）。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/features/post-reading src/app src/lib/i18n src/styles` → 全部通过
  - `make e2e E2E_ARGS="e2e/authors.spec.ts e2e/post-reading.spec.ts e2e/post-reactions.spec.ts"` → 全部通过
- Commit: `feat: show an author card beside the article`

### Task 3: 目录能收起、留在屏幕上

- OpenSpec tasks: 2.1
- Proves: post-reading / 文章目录 / 宽屏与手机、标题不足、很长的目录（高度部分）、收起
- Files:
  - Modify: `web/src/features/post-reading/{ArticleView.tsx,post.module.css,Article.test.tsx}`、`web/src/lib/i18n/messages.ts`
  - Modify: `web/e2e/{post-reading,post-quality,post-images}.spec.ts`
- Interfaces:
  - Produces: 两个 `<details>` 分别带 `data-toc="inline"`（默认收起）与 `data-toc="aside"`（`open`，在 `LabelledNav k="contents"` 里，nav 在 `.side` 末尾）。Task 4 靠 `[data-toc]` 找链接，靠 `[data-toc-scroll]`（电脑端滚动的框）滚动。
- RED:
  - `Article.test.tsx` `文章目录 / 收起`：aside 的 `details.open === true`，`summary` 含「目录」「收起」「展开」；英文含 `Hide`、`Show`。
  - `post-reading.spec.ts` `文章目录 / 收起`：1280px 鼠标点「收起」后链接不可见、再点「展开」可见；键盘（聚焦 summary 按 Enter）同样；正文 `boundingBox` 三次相同。另跑一遍 `javaScriptEnabled: false`。
  - `文章目录 / 很长的目录`：40 个二级标题、1280×800，滚到底部附近：目录框上沿 ≥ 0、下沿 ≤ 800，且 `scrollHeight > clientHeight`。
  - `文章目录 / 宽屏与手机`、`/ 英文界面的目录`：1280 与 320/375px，summary 里可见的词是「收起」/「展开」（Hide / Show）。
  - 预期失败：没有「收起」，目录随页面滚走。
  - 会失败的现有用例与改法：
    - `Article.test.tsx`：`querySelector('details')` → `details[data-toc="inline"]`（含两处 `querySelector('summary')`）；英文用例 `toc.querySelector('p')` → `summary > span` 第一个，文字 `Contents`。
    - `post-reading.spec.ts`：`inlineToc` → `page.locator('main details[data-toc="inline"]')`。
    - `post-quality.spec.ts`：`main summary`、`main details` → `main [data-toc="inline"] summary`、`main [data-toc="inline"]`。
    - `post-images.spec.ts`：`article summary` → `article [data-toc="inline"] summary`。
- GREEN:
  - 电脑端 `summary` 三个 `span`：`contents`、`.tocHide`、`.tocShow`；`details[open] .tocShow` 与 `details:not([open]) .tocHide` 为 `display: none`。手机端那份同样写两个词，放在标题行右边，并去掉默认三角（design D10）。两份都包在卡片样式里，标题行下有分隔线（D12）。
  - 新文字 `hideToc` 收起 / Hide，`showToc` 展开 / Show。
  - nav 带 `data-toc-scroll`：`position: sticky; top: var(--space-4); max-height: calc(100vh - 2 * var(--space-4)); overflow-y: auto`。卡片不固定。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/features/post-reading src/styles` → 全部通过
  - `make e2e E2E_ARGS="e2e/post-reading.spec.ts e2e/post-quality.spec.ts e2e/post-images.spec.ts e2e/post-language.spec.ts e2e/write-preview.spec.ts"` → 全部通过
- 写作预览：同一个 `ArticleView`，没有 `author`，所以没有卡片；标题够 3 个时右栏只有目录，能收起、能固定；不下载也不调用 Task 4 的代码，没有当前项。
- Commit: `feat: keep a collapsible table of contents on screen`

### Task 3b: 右栏铺到页眉右端

- OpenSpec tasks: 2.3
- Proves: post-reading / 文章页右栏的宽度 / 右边对齐、没有右栏与写作预览
- Files: Modify `web/src/features/post-reading/post.module.css`、`web/e2e/{article-sidebar,write-preview}.spec.ts`
- RED:
  - `article-sidebar.spec.ts` `文章页右栏的宽度 / 右边对齐`：中文与英文界面，1024、1280、1440、1920px。两张卡片右边与页眉内容右端（量出来，不写死）相差 ≤ 1px，左边与宽度相同；正文 ≤ 42rem；无横向滚动条；1024px 时右栏 256、卡片左右内边距 24，1280px 起 32。
  - `没有右栏、写作预览`：一列；`write-preview.spec.ts` 里预览的目录栏仍是 256。
  - 预期失败：1280px 时右栏停在 1138，页眉内容到 1216。
- GREEN:
  - 只写 `.page > .article:has(> .side)`：≥1024px 列为 `minmax(0, 正文卡片最大宽) minmax(var(--aside-width), 1fr)`；≥1280px 正文卡片最大宽改为 `reading-max + 2 * space-8 + 2px`，`.sheet` 左右内边距用单独的规则加到 `--space-8`。
- Verify: 端到端与别的一起跑；本机用假后端量四种宽度。
- 已知会失败的现有用例：`post-reading.spec.ts` `文章目录 / 宽屏与手机` 在 1280px 断言目录宽 256（`toc.width`），Task 5 里改。
- Commit: `feat: let the article's side column reach the header's right edge`

### Task 4: 标出正在读的一节

- OpenSpec tasks: 2.2
- Proves: post-reading / 文章目录 / 看到哪一节就标哪一节、很长的目录（第 35 项可见）
- Files:
  - Create: `web/src/features/post-reading/{followSections.ts,followSections.test.ts,TocFollow.tsx}`
  - Modify: 同目录 `Article.tsx`、`post.module.css`；`web/e2e/post-reading.spec.ts`
- Interfaces:
  - Consumes: Task 3 的 `[data-toc]`、`[data-toc-scroll]`。
  - Produces: `followSections(): () => void`（返回停止函数）；`TocFollow()`（`'use client'`，渲染 null），effect 里 `import('./followSections')` 后调用，卸载时停止，下载失败什么都不做。`Article.tsx` 在目录 ≥ 3 项时经 `ArticleView` 的 children 渲染它；预览不渲染。都不从 `index.ts` 导出。互动栏的分块在 `post-reactions`，不能引本 feature 的内部文件，所以单独一块。
- RED:
  - `followSections.test.ts`（桩 `getBoundingClientRect` 与 `requestAnimationFrame`），「文章目录 / 看到哪一节就标哪一节」：
    - 最后一个 `top < 96` 的标题，它在两份目录里的链接都有 `aria-current="location"`，别的都没有；都 ≥ 96 时没有任何 `aria-current`。
    - 调用时页面已在第 3 节（带 `#` 打开）：不用滚动就标第 3 项。
    - 末节很短、滚到底时它的 `top` 仍 ≥ 96：标的是上一节。
    - 中文标题：`href` 是百分号编码，照样对上。
    - 一帧内多次 `scroll` 只算一次；停止函数调用后再滚不再变。
  - `post-reading.spec.ts`：5 节滚到第 3 节再回顶，先只有第 3 项、后没有；前后正文与目录 `x`、`width` 不变；当前项左边框颜色不是透明。40 节滚到第 35 节：第 35 项在目录框内可见，`window.scrollY` 在两帧后不变。收起后滚动再展开，当前项仍正确。1280×500 下卡片滚走后目录完整可见。
  - 预期失败：模块不存在 / 没有 `aria-current`。
- GREEN:
  - 链接取 `[data-toc] a[href^="#"]`，id 用 `decodeURIComponent`。`scroll`（passive）与 `resize` 经 `requestAnimationFrame` 合并；当前项不变时什么都不改。
  - 当前项超出 `[data-toc-scroll]` 可视范围时只改它的 `scrollTop`（不用 `scrollIntoView`，否则带动页面）。参考 `.superpowers/probe/web/src/features/post-reading/followSections.ts`（未入库，没有也照本节写）。
  - 样式：`.tocItem` 常有 `2px solid transparent` 的左边框与 `padding-inline-start: var(--space-2)`；`[aria-current]` 时边框 `var(--accent)`、文字 `var(--accent-text)`。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/features/post-reading` → 全部通过
  - `make e2e E2E_ARGS="e2e/post-reading.spec.ts"` → 全部通过
- Commit: `feat: mark the section being read`

### Task 5: 标题下那一行照样图

- OpenSpec tasks: 3.1
- Proves: post-reading / 文章页标题区、文章页的标签；site-language / 英文界面的文字 / 文章页
- Files: Modify `web/src/features/post-reading/{ArticleView.tsx,post.module.css,Article.test.tsx}`、`web/src/features/post-authoring/Preview.test.tsx`、`web/e2e/{post-reading,write-preview}.spec.ts`
- Interfaces: 无新导出。`div.meta` 内依次是署名、`time`（前面有 `.srOnly`「发布」）、「更新」加 `time`、`stats`、时长、标签组 `.tags`（`margin-inline-start: auto`）。
- RED:
  - 新增「文章页标题区 / 次序与标签的位置」（Vitest 查结构次序，e2e 在 1280 与 320px、中英文量位置）。
  - 会失败的现有用例与改法：`Article.test.tsx` 里整段相等的几条（「Published … · Updated … · 3 min read」、「林一 · 发布 … · 约 3 分钟读完」、「发布 … · 约 3 分钟读完」、`list.previousElementSibling`）与 `Preview.test.tsx` 两条正则，去掉「 · 」、按新次序；`post-reading.spec.ts` 英文那条正则同改。只含「发布 2026-12-20」的断言不用改（读屏文字仍在）。
  - 预期失败：标签在下一行，次序不同。
- GREEN: `.meta` 是可换行的 flex，用 `gap`，不写「 · 」；时长前加时钟图标（`aria-hidden`）。署名仍用 `author-target`，文字左边与标题对齐。标签外观不变，窄屏仍是 44×44。没有标签、没有署名时不留空。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/features/post-reading src/features/post-authoring/Preview.test.tsx "src/app/posts" src/styles` → 全部通过
  - `make e2e E2E_ARGS="e2e/post-reading.spec.ts e2e/write-preview.spec.ts e2e/authors.spec.ts e2e/post-browsing.spec.ts e2e/post-language.spec.ts"` → 全部通过
- Commit: `feat: arrange the line under an article's title as in the mockup`

### Task 6: 量首屏脚本，改设计基线

- OpenSpec tasks: 4.1
- Proves: post-reading / 文章目录（arch.md §6 体积预算）
- Files: Modify `docs/baseline/design.md`；Create/Modify `openspec/changes/add-article-sidebar/verification.md`
- Interfaces: 无
- RED: 无新测试（预算断言已在 `post-quality.spec.ts`）。开工前（Task 1 之前）先跑一次同一命令记下基数。
- GREEN:
  - §5「目录」行补「能收起；电脑上留在屏幕上；正在读的一节除颜色外另有标记」。
  - §5 加一行「作者卡片：笔名首字、笔名、简介、文章篇数与阅读总数；≥ 1024px 在右栏最上，更窄在文章末尾」。
  - 超过 153600 就停下报告，不放宽上限。
- Verify: `make e2e E2E_ARGS="e2e/post-quality.spec.ts"` → 通过，`post page scripts: N bytes` 中 N ≤ 153600，前后两个数写进 verification.md。
- Commit: `docs: record the article sidebar in the design baseline`

### Task 7: 照样图改标签、笔名、目录标题行，加键盘次序

- OpenSpec tasks: 1.4、2.4、2.5、3.2
- Proves: site-shell / 链接可辨识 / 文章页标题下与卡片里的作者名；post-reading / 文章页标题区 / 次序与标签的位置、文章页的标签、文章目录 / 很长的目录、作者卡片 / 键盘次序
- Files:
  - Create: `web/src/features/post-listing/PostTag.tsx`
  - Modify: `web/src/features/post-listing/{PostList.tsx,PostList.module.css,index.ts}`、`web/src/features/post-reading/{Article.tsx,ArticleView.tsx,followSections.ts,post.module.css}` 与同目录测试、`web/src/features/post-authoring/Preview.tsx`、`web/src/app/posts/[slug]/page.tsx`、`web/src/styles/no-hardcoded-values.test.ts`、`web/e2e/{article-sidebar,post-listing}.spec.ts`、`docs/baseline/design.md`
- Interfaces:
  - Produces: `PostTag({ name, linked = true })`，从 `post-listing/index.ts` 导出；`Article` 与 `ArticleView` 多一个必填的 `Tag: typeof PostTag`，由文章页路由与预览传入（design D30）。
- RED:
  - Vitest：两份卡片都在正文之后；文章页与首页列表的标签 HTML 相同；`followSections` 里标题行下面才算看得见、键盘停在某一项上时不滚目录框；`NO_UNDERLINE` 多 `.author`。
  - `article-sidebar.spec.ts`：两种配色三种状态的下划线与字色、标签逐项相同；320、390px 标签另起一行且左边对齐标题；两个标签、五个长标签；标题行在 800 与 500px 高时都留在框顶、能点；Tab 与 Shift+Tab 走到的项不被盖住；1280px 中英文的 Tab 次序。
  - 会失败的现有用例：`post-listing.spec.ts` 的「文章页上的作者名不在例外内」移走，量标签底色的一行改量里面的灰底。
- GREEN:
  - `.side` 移到 `div.sheet` 之后、末尾卡片之前；网格位置已写明，看上去不变。
  - `.tocAside` 的标题行 `position: sticky; top: 0`，内边距从框移到标题行与列表；框加 `scroll-padding-top`；分隔线画在标题行的 `::after`。
  - 标签左对齐；640px 起由标签前面那一项的 `margin-inline-end: auto` 把它推到右边，换行后就从左边排起。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/features/post-reading src/features/post-listing src/features/post-authoring/Preview.test.tsx src/app src/styles --maxWorkers=2` → 全部通过
  - 首屏脚本 ≤ 152383 字节；端到端由 PR 的 CI 跑。
- Commit: `feat: show an article's tags, pen names and contents as in the mockup`

## Review Focus

- 文末一节很短、滚到底标题仍在 96px 以下：按 design D3，点了它就标它，直到读者再滚动；没点时页面滚到最底标最后一节，不报错、不闪动 —— `followSections.test.ts` 与 `article-sidebar.spec.ts`「末尾很短的一节」钉住这个行为。
- 目录滚到头时不带着页面滚，短目录与收起的目录上滚轮照样滚页面（design D32） —— 同两个文件。
- 带 `#小节` 打开或后退恢复到中段：不滚动就应标对（Task 4 单测）。
- 窗口拖过 1024px：两份目录都标同一项（Task 4 单测）。
- 收起目录时继续滚动：不报错、页面不跳，展开后标记正确（Task 4 e2e）。
- 矮屏幕（1280×500）：卡片滚走后目录完整可用（Task 4 e2e）。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 0.1 | Task 0 |
| 1.1 | Task 1 |
| 1.2 | Task 2 |
| 1.3 | Task 2 |
| 1.4 | Task 7 |
| 2.1 | Task 3 |
| 2.2 | Task 4 |
| 2.3 | Task 3b |
| 2.4 | Task 7 |
| 2.5 | Task 7 |
| 3.1 | Task 5 |
| 3.2 | Task 7 |
| 4.1 | Task 6 |
