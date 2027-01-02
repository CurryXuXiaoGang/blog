# 文章页左侧互动栏 Implementation Plan

Spec: openspec/changes/add-article-rail/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 文章页左边（手机在底部）一列点赞、收藏、分享；阅读量移到标题下；两个数字随页面到；正文进卡片。

**Tech Stack:** FastAPI、SQLAlchemy、PostgreSQL 16、Next.js、CSS Modules、pytest、Vitest、Playwright + axe。

**Architecture:** 详情接口多给 `views`、`likes`，服务器写进 HTML。互动栏外壳由服务器画，按钮逻辑与分享各是一个打开后下载的分块，到了原地换掉外壳；外壳与真按钮用同一个展示组件。

**前置:** `add-home-categories`、`add-list-details`、`update-reaction-requests` 已合入。点赞收藏的写请求是 `setReaction({ body: { slug, kind, on } })`（`POST /api/v1/me/reactions`）；`getMyReactions`、`getPostLikes` 不变。与合入后的代码不同时以代码为准。开工时确认 `apps/web/src/lib/count.ts` 与 `repositories.list_published` 的阅读量、点赞子查询存在，不在就停下报告。

## Global Constraints

- arch.md §2：「**绿灯 = `make check` 通过。**」本机只跑相关测试；全量 `make check` 与整套 `make e2e` 由 PR 的 CI 跑。`make e2e` 一次只跑一份。
- arch.md §3：SQL 只在 `repositories`；`features` 之间只经各自的 `index.ts`；后端调用经生成的客户端；公开 GET 带 `Cache-Control` 与 `ETag`。
- arch.md §4：`strict`，禁止 `any`；注释用英文、短、只写为什么；日志不记敏感内容。
- arch.md §5：测试名含 Requirement 名；涉及数据的测试连真实 PostgreSQL。
- arch.md §6：文章页首屏脚本（gzip）≤ 153600 字节；本 change 另要求 ≤ 152210（tasks 3.1），超过就停下报告。
- docs/baseline/design.md：颜色、字号、间距、圆角只用令牌；无阴影；点击范围 ≥ 44×44；320px 无横向滚动；尊重 `prefers-reduced-motion`。
- 不改点赞收藏的接口、限流和 `reactions.ts`；不改 /me（含 `OfflineReactions`）。
- 无数据库迁移。若发现需要，停下报告；迁移号接在合并时 main 最后一个后面。
- 先写失败测试并确认按预期失败，再写最小实现。命令被拒绝或要人点「允许」就停下报告，不换写法。

## Tasks

`api/` 指 `apps/api/`，`web/` 指 `apps/web/`。

### Task 0: 开工对齐
- OpenSpec tasks: 0.1
- Proves: post-reactions / 文章页互动栏（前置与底稿）
- Files: Modify `openspec/changes/add-article-rail/`（只在主规格或前置代码变了时）
- Interfaces: 无。
- RED: 无代码，无失败测试。
- GREEN: 对照 `origin/main`：两个前置已合入；MODIFIED 与主规格的差异只剩有意的改动。读 `features/post-reactions/reactions.ts` 现在怎样读点赞数与本人状态，D7（恢复时重读）与 Task 3 的 mock 照它写；`grep -rn "getPostLikes\|getMyReactions" apps/web/src` 对不上下文就改写本计划。主规格或前置代码变了，用 /openspec-update-change 改本 change 再开工；再看基线在 `x-baseline-rev` 之后改了什么。
- Verify: `openspec validate add-article-rail --strict` → valid
- Commit: 有改动才提交 `docs(spec): rebase add-article-rail on the current specs`

### Task 1: 详情接口带阅读量与点赞数
- OpenSpec tasks: 1.1
- Proves: post-reading / 公开文章详情接口（详情带数字、读取与缓存）；post-views / 计数读取失败（接口一侧）
- Files: Modify `api/app/content/{schemas,repositories,services,routers}.py`、`api/tests/integration/test_post_detail_api.py`、`api/openapi.json`、`web/src/lib/api-client/`（生成）、需要补字段的 web 测试数据
- Interfaces（Produces）:
  - `PostDetail.views: int | None`、`PostDetail.likes: int | None`（无默认值，排在 `tags` 之后）；TS 同名字段。
  - `repositories.find_counts(session, post_id, *, with_views: bool, with_likes: bool)`，行的具名列 `views`、`likes`；两列表达式与 `list_published` 共用一个私有函数。
  - `services.get_post(..., with_views: bool, with_likes: bool)`。
- [ ] Step 0：改代码前运行 `make e2e E2E_ARGS="e2e/post-quality.spec.ts"`，记下 `post page scripts: N bytes`。
- RED（「公开文章详情接口」）:
  - `__详情带数字`：阅读开、点赞关、阅读 1204 → `views == 1204`、`likes is None`，响应无 `favorites`。反向组合：3 个赞 → `likes == 3`、`views is None`；开着且没有记录 → `0`。
  - `__数字读失败`：把 `find_counts` 换成在同一会话执行 `SELECT 1/0`；中间那篇文章 → 200、两个 `None`、`previous` 与 `next` 仍在；`caplog` 一条 warn，含异常类名，不含 SQL。
  - `tests/integration/test_author_public_fields.py`：详情的字段全集 `_DETAIL` 加 `views`、`likes`；`tests/integration/test_review_privacy.py`（逐字节比）应照旧通过，不通过就停下看，不改比法。
  - 会失败的现有用例：`__读取与缓存`、`__站长的响应不变` 的整体相等，在 `"tags"` 之后补 `"views": None, "likes": None`（后者按字节比，顺序要对）。
  - 预期：缺字段、缺 `find_counts` 而失败。
- GREEN:
  - 两个开关都关：不查。否则在 `async with session.begin_nested():` 里调 `find_counts`，外层捕 `SQLAlchemyError`，`logger.warning("post counts could not be read error=%s", type(error).__name__)`。**放在读上一篇、下一篇之前**，测试才能证明 savepoint 生效。
  - router 传 `with_views=settings.view_count_enabled`、`with_likes=settings.reactions_enabled`。`make api-client`。
- Verify: `cd apps/api && uv run pytest tests/integration/test_post_detail_api.py tests/integration/test_post_list_api.py tests/integration/test_author_public_fields.py tests/integration/test_review_privacy.py tests/unit/test_openapi.py tests/unit/test_layering.py` → 通过；提交生成物后 `make api-contract`、`pnpm --dir apps/web exec tsc --noEmit` → 退出 0
- Commit: `feat: send the view and like counts with a post`

### Task 2: 阅读量移到标题下
- OpenSpec tasks: 1.2
- Proves: post-views / 文章页显示阅读量；post-reading / 文章页标题区
- Files: Modify `web/src/features/post-views/{ViewCount.tsx,ViewCount.test.tsx,views.module.css}`、`web/src/features/post-reading/{Article.tsx,ArticleView.tsx,post.module.css,Article.test.tsx}`、`web/src/app/posts/[slug]/{page.tsx,page.test.tsx}`、`web/e2e/{post-views,post-reading}.spec.ts`
- Interfaces（Produces）: `ViewCount({ slug, views }: { slug: string; views: number })`；`Article` 与 `ArticleView` 加 `stats?: React.ReactNode`，放在日期那一行最后（前面有内容时加 ` · `）。页面只在 `data.views ?? null` 不是 `null` 时传 `<ViewCount key={slug} …/>`。
- RED:
  - `ViewCount.test.tsx`：改为传 `views`。可见 `1,234` 与眼睛 `svg` 带 `aria-hidden`；读屏文字 `阅读 1,234` / `1,234 views` / `1 view` / `阅读 0`；不调 `getPostStats`。「停留后计一次阅读」各例保留计时断言；「读取成功之前不计时」「读取回来之前就离开」两例删除；末例的 `toHaveTextContent(/^阅读 1,234$/)` 改断言两段文字仍在。「计数读取失败」的 it.each 删除（移到页面测试）。
  - `page.test.tsx`：`POST` 带 `views: 1234`。「在正文之后、相关文章之前」改为在 `header` 里、正文之前；「换到另一篇」改为新数字来自新数据；「只抓取页面」改为 HTML 含 `阅读 1,234`、`getPostStats` 与 `countPostView` 都没被调用；新增「计数读取失败」：`views: null` 与缺字段时没有阅读数字、没有 `svg`、不计数。
  - `Article.test.tsx` 与 `page.test.tsx` 的 describe「文章页内容」改名「文章页标题区」。
  - `post-views.spec.ts`：删「计数读取失败」（读取已在服务器，浏览器拦不到）；新增：`request.get('/posts/a/')` 的 HTML 含 `阅读 1,234`，打开页面没有对 `/stats` 的请求。其余用例不改应仍通过。
  - `post-reading.spec.ts`「内容保持原文并标明语言 / 英文界面看中文文章」里那行以 `min read` 结尾的正则会失败，`$` 前加 ` · \d+ views`。`toHaveText` 把看得见的数字和读屏文字连着读，0 次时读到的是 `00 views`，所以不写死数字。
  - 预期失败：数字仍在文末、由浏览器读。
- GREEN: `afterVisible` 原样保留，挂载即计时。读屏文字用现有 `views`/`oneView` 两键 + 本模块的 `.srOnly`（声明照 `.body :global(.sr-only)`）。数字与图标 `white-space: nowrap`。
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-views src/features/post-reading 'src/app/posts'` → 通过；`make e2e E2E_ARGS="e2e/post-views.spec.ts e2e/post-reading.spec.ts"` → 通过；`pnpm --dir apps/web exec tsc --noEmit` → 退出 0
- Commit: `feat: show the view count under the title`

### Task 3: 互动栏外壳与后下载的按钮
- OpenSpec tasks: 2.2
- Proves: post-reactions / 文章页互动栏（提示不推动内容、名字与状态、按钮的脚本没下来）；post-reactions 原有全部 Scenario
- Files:
  - Create: `web/src/features/post-reactions/{ActionRail,RailButton,RailTip}.tsx`、`rail.module.css`
  - Modify: `ReactionButtons.tsx`、`readMessages.ts`、`messages.ts`、`reactions.module.css`（删只有旧栏用的样式）
  - Delete: `ReactionBar.tsx`；`ReactionBar.test.tsx` 改名 `ActionRail.test.tsx`
  - Modify: `web/src/features/post-reading/{Article,ArticleView}.tsx`（加 `rail?: React.ReactNode`，`<article>` 的第一个子元素）、`web/src/app/posts/[slug]/{page.tsx,page.test.tsx}`、`web/e2e/{post-reactions,reader-data}.spec.ts`
- Interfaces（Produces）:
  - `ActionRail({ slug, likes, url, title }: { slug: string; likes: number | null; url: string; title: string })`，页面直接引文件，`key={slug}`。根是 `div[role=group]`，名「互动」/`Actions`。
  - `RailButton({ action: 'like'|'favorite'|'share'; label: string; count?: string; pressed?: boolean; waiting?: boolean; describedBy?: string; onClick?(): void })`：`aria-label`=`title`=`label`，`data-action`=`action`，`aria-disabled`=`waiting`。图标：拇指、星、分享箭头，`aria-hidden`。
  - `RailTip({ open, onClose, children, owner })`：`owner` 是本部分的外层元素 ref。
  - `readText` 加 `like`、`favorite`、`share`、`rail`、`close`（`关闭`/`Close`），并补上类型 `Record<Lang, Record<键, string>>`：现在它没有类型，只给英文加一句时检查不报错（prod.md BR-13）；`messages.ts` 里重复的键删掉，键 `reactions` 删掉。
- 决定:
  - 外壳：`likes !== null` 时点赞、收藏，再加分享；三个都 `waiting`，**不带** `aria-pressed`。点赞可见数字 `shortCount(likes)`，名字 `点赞 {toLocaleString('en-US')}`。
  - 替换：`likes !== null` 时 `import('./ReactionButtons')`；到了以后**在同一位置渲染它、不再渲染外壳**（任何时刻每个名字只有一个按钮）。换之前若焦点在外壳按钮上，换之后聚焦同 `data-action` 的新按钮。`likes === null` 不下载。
  - 同样大小（design D14）：按钮 `var(--space-12)` 见方。≥1024：`radius-pill`、`1px solid var(--border)`、`surface` 底，数字是绝对定位在右上角的圆角小牌（`text-sm`、`tabular-nums`、`muted` 底 `surface` 字），不占按钮内的位置。更窄：无边框，数字在图标右边，给固定最小宽。已赞：实心图标、`accent` 边线、数字牌 `accent` 底 `accent-on` 字；**不加粗**。
  - 下载失败：外壳与数字留着，提示「暂时读不出来」+「重试」，重试再 `import()`；若真实浏览器缓存了失败结果（e2e 仍失败），改为 `location.reload()` 并记入 verification.md。
  - 提示：常驻一个空的 `role="status"`；打开时绝对定位于栏旁（≥1024 在右，宽 `var(--aside-width)`；更窄在栏上方，左右贴栏），边框分层无阴影。不抢焦点。带「关闭」；Esc 等同关闭，焦点回到触发按钮；焦点或 pointerdown 落到 `owner` 之外也收起（不移焦点）。
  - **收起只是视觉隐藏**（内容与 `aria-describedby` 保留），不调 `store.dismiss`，否则会解除限流；点不可用的按钮重新打开。新的失败、限流到期照常更新。
  - 「查看我的收藏」只在本次点「收藏」保存成功后出现在提示里；打开页面时已收藏的不自动弹。
  - D7：`ReactionButtons` 内用 `useRestored`：恢复后回到外壳样子，`getPostLikes`（10 秒超时）成功后以新数字重建 store；404 → 点赞收藏消失；其他失败 → 「暂时读不出来」+「重试」。
- RED（`ActionRail.test.tsx`；`open()` 传 `likes={3}`，提示用 `const tip = () => screen.getAllByRole('status')[0]!`）:
  - 会失败的现有用例与改法：`expectLike` 与各处 `toHaveTextContent('点赞 N')`、`/^收藏$/` → `toHaveAccessibleName`；「打开开关 / 显示按钮」→ `getPostLikes` 未被调用；「读取 404」→ `likes={null}`：只有「分享」、无数字、按钮分块未取；「第一次读取遇到 500/网络错误」删除（已归 Task 1）；「按钮的脚本没有下载到」→ 点赞数仍在；两个「从后退缓存恢复」→ 读取期间三个按钮 `aria-disabled` 且无已赞；「恢复时已关闭」→ 只剩分享。
  - 新增「文章页互动栏」：服务端标记（`renderToStaticMarkup`）含组名、`点赞 46`、三个按钮依次；到货后每个名字只有一个；焦点在外壳「收藏」时到货 → 新「收藏」有焦点；`likes={1204}` 可见 `1.2k`、名 `点赞 1,204`；未登录点赞出提示，Esc 与「关闭」后焦点在「点赞」；限流时关掉提示，两键仍 `aria-disabled` 且仍有说明；打开时已收藏不出现链接。
  - 「文章页互动栏 / 英文界面」：组名与三个按钮名照规格；未登录点击后的提示是英文，互动栏与提示里没有中文。
  - `update-reaction-requests` 加的用例（正文逐项核对、「点赞收藏的请求网址不含文章」三条端到端）只换选择器，断言不动。
  - `page.test.tsx`：缺 `likes` 字段时只有「分享」。
  - `post-reactions.spec.ts`：`toHaveText('点赞 N')` 各处 → `toHaveAccessibleName`（`reader-data.spec.ts` 一处同改）；「默认关闭：读取 404 …」删除（改由 Vitest）；「只用键盘」先等 `aria-disabled="false"`；「320px 与无障碍」里预置收藏的那段，先点两次「收藏」再断言链接。
  - 预期：`ActionRail` 不存在而失败。
- GREEN: 页面删 `ReactionBar`，传 `likes={data.likes ?? null}`。本任务里分享只是外壳（Task 5 接上）。
- Verify: `pnpm --dir apps/web exec vitest run src/features src/app src/styles` → 通过；`make e2e E2E_ARGS="e2e/post-reactions.spec.ts e2e/reader-data.spec.ts"` → 通过；`pnpm --dir apps/web exec tsc --noEmit` → 退出 0
- Commit: `feat: draw the action rail with the page and load its buttons later`

### Task 4: 版面：卡片、左栏与底栏
- OpenSpec tasks: 2.1
- Proves: post-reading / 文章页版面（宽屏、手机、手机横过来、没有刘海的手机与别的页面）、文章页互动栏（打开时不跳、提示不推动内容、底栏不挡东西、名字状态与点击范围、中文界面、英文界面、脚本没下来）
- Files: Modify `web/src/app/posts/[slug]/{page.tsx,page.test.tsx}`（`viewport`）、`web/src/app/globals.css`、`web/src/features/post-reading/{ArticleView.tsx,post.module.css}`、`post-reactions/rail.module.css`、`web/e2e/{post-reading,post-reactions}.spec.ts`
- Interfaces: Consumes `rail`。结构固定为 `article.page > [rail, div.article]`；`div.article`（现有网格）依次是 `div.sheet`（header、折叠目录、正文）、目录侧栏、关于作者、children（design D26）。无 `rail`（预览）时只有 `div.article`。
- 决定:
  - 更窄：`.page` 是纵向 flex，栏 `order: 1`，`position: sticky; bottom: 0`。**包含块是 `article.page`**，它止于上下篇，所以读到末尾栏停在文章下面、盖不到页脚。横排、每个按钮等宽、底色 `var(--surface)`、上边线、用 `margin-inline: calc(-1 * var(--page-gutter))` 左右铺满（栏的祖先都不能设 `overflow: hidden/auto/scroll`，否则 `sticky` 不再跟着屏幕；有横向溢出就改宽度，不要裁掉）、`padding-bottom: env(safe-area-inset-bottom)`。
  - `:global(html):has(.rail)` 在 1023.98px 以下设 `scroll-padding-bottom`（栏高 + 安全区）。
  - ≥1024：`.page` 为 `auto minmax(0,1fr)` 两列；栏 `position: sticky; top: var(--space-4); align-self: start`，竖排。只有两个子元素，左列的格子与右列同高。
  - `.sheet` ≥1024：`surface`、`1px solid var(--border)`、`radius-md`、`padding: var(--space-6)`；更窄无底无边无内边距。正文仍 ≤ 42rem（列宽要算上内边距）。`.body h2` 下加 `1px solid var(--border)` 与 `padding-bottom: var(--space-2)`（design D20，预览同样）。
  - `.article` 只在有 `.tocAside` 时分出第二列；侧栏 `grid-column: 2; grid-row: 1`。
  - 安全区（design D21）：`page.tsx` 导出 `viewport = { viewportFit: 'cover' }`，只在文章页。`globals.css`：`body` 加 `padding-inline: env(safe-area-inset-left) env(safe-area-inset-right)`，`.skip-link` 的 `left` 加 `env(safe-area-inset-left)`；不改 `SiteHeader.module.css`。底栏左右的负边距再加上安全区，同样大小的内边距把按钮留在里面。
  - DOM 里栏在前：宽屏 Tab 顺序与视觉一致；手机上先到常驻底栏（design D13）。
- RED:
  - `post-reading.spec.ts`：「正文左对齐且不加卡片底」必然失败，换成「文章页版面 / 宽屏」（1440、1280、1024 × 浅深：栏左缘与站名差 ≤ 1、卡片底色/边线/12px/无阴影、h1 与正文同左缘、正文 ≤ 672、二级标题下有 1px 边线、无横向滚动；无目录时 `.article` 单列）与「/ 手机」（375、320：h1、正文与站名差 ≤ 1，无底色边框，栏底 = 视口高，栏左右贴屏幕边、底色是卡片色）。describe 与用例名「文章页内容」→「文章页标题区」。目录两例应仍通过。
  - `post-reactions.spec.ts` 新增「文章页互动栏 / …」（种 4 篇同标签以便有相关文章）:
    - 打开时不跳：320、390、1024、1280，已登录已赞；全部 `.js`、假登录服务与 `/api/v1/me/**` 延迟 3 秒，`goto` 用 `commit`；互动栏、h1、正文、相关文章的 `boundingBox` 放行前后（到 `aria-pressed=true`）全等，各按钮宽高全等。
    - 提示不推动内容：390、1280 未登录点赞；同样四个盒子不变，提示不与栏重叠且在视口内；Esc 与「关闭」后焦点在「点赞」。
    - 底栏不挡东西：320×640 × 根字号 16/32px × 中英文：逐个 Tab，焦点元素（栏内除外）不被栏完全盖住；滚到底页脚链接 `elementFromPoint` 命中自己、栏底 ≤ 页脚顶；无横向滚动。
    - 中文界面：320 与 1280，照规格的文字；1280 时数字牌的盒子在点赞按钮右上角，320 时在图标右边。
    - 英文界面：320 与 1280，未登录点「Like 46」，提示文字完整、在视口内、不盖住互动栏，无横向滚动。
    - 名字、状态与点击范围：46 个赞，浅深色：名字依次「点赞 46」「收藏」「分享」，`expectTapTarget`、两两 `expectNoOverlap`，axe 0 项。
    - 按钮的脚本没下来：先取页面 HTML 里的 `<script src>` 名单，拦掉名单以外的 `.js`；数字、「暂时读不出来」、「重试」在，正文在；`unroute` 后点「重试」能点赞。
  - 「文章页版面 / 手机横过来」与「/ 没有刘海的手机与别的页面」：874×402，CDP `Emulation.setSafeAreaInsetsOverride` 设左右 62、底部 20，中英文各一条；竖屏 390×844 设底部 34，按钮底边 ≤ 810。不设时文章页、首页、归档页的站名与内容左右边距等于 `--page-gutter`，只有文章页的 HTML 含 `viewport-fit=cover`。
- GREEN: 按决定写样式。
- Verify: `make e2e E2E_ARGS="e2e/post-reading.spec.ts e2e/post-reactions.spec.ts e2e/post-language.spec.ts e2e/language.spec.ts e2e/site-shell.spec.ts e2e/post-images.spec.ts e2e/post-browsing.spec.ts e2e/post-search.spec.ts e2e/author-data.spec.ts"` → 通过；`pnpm --dir apps/web exec vitest run src/features/post-reading src/styles` → 通过
- Commit: `feat: put the article in a card with the rail beside it`

### Task 5: 分享
- OpenSpec tasks: 2.3
- Proves: post-reading / 分享文章；文章页互动栏 / 只有分享
- Files: Create `web/src/features/post-reactions/ShareAction.tsx`、`ShareAction.test.tsx`；Modify `messages.ts`、`ActionRail.tsx`、`rail.module.css`、`ActionRail.test.tsx`、`web/e2e/post-reactions.spec.ts`
- Interfaces: `ShareAction({ url, title }: { url: string; title: string })`（default export，单独分块，不看任何开关与登录）。中英文案加进 `messages.ts`（已在 eslint 名单里，也是后下载的，不进首屏）：`链接已复制`/`Link copied`、`复制失败`/`Copying failed`。
- RED:
  - `ShareAction.test.tsx`「分享文章」：精细指针 → `writeText(url)`、状态「链接已复制」；`writeText` 拒绝 → 「复制失败」与地址文字；粗指针且有 `navigator.share` → 以 `{ url, title }` 调用；抛 `AbortError` → 无提示、不复制；抛别的错 → 「复制失败」与地址；粗指针没有 `share` → 复制。
  - 同文件英文界面：「Link copied」「Copying failed」，没有中文。
  - `ActionRail.test.tsx`「只有分享」：`likes={null}` → 组里只有「分享」，没有 `0`。分享分块到货前它是 `aria-disabled`。
  - e2e：带 `clipboard` 权限从 `/posts/p1/?from=x` 点「分享」→ 剪贴板是 `https://blog.curryxu.com/posts/p1/`，正文盒子不变；拒绝写入一例。
  - 预期：模块不存在而失败。
- GREEN: `url` 用接口给的 `data.url`（不用 `location`）。仅当 `matchMedia('(pointer: coarse)').matches` 且有 `navigator.share` 时走系统分享。结果放进 `RailTip`；失败时地址 `user-select: all`、`overflow-wrap: anywhere`。不连第三方。
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-reactions src/styles` → 通过；`make e2e E2E_ARGS="e2e/post-reactions.spec.ts"` → 通过
- Commit: `feat: share an article from the rail`

### Task 6: 体积、基线与预览核对
- OpenSpec tasks: 3.1、3.2
- Proves: post-reactions / 文章页互动栏（首屏体积）、文章页版面（基线记录、预览）
- Files: Modify `docs/baseline/design.md`、`web/e2e/write-preview.spec.ts`
- Interfaces: 无。
- RED: `write-preview.spec.ts` 现有对比里加断言：预览里没有名为「互动」的组、没有阅读量（应直接通过；与文章页的 `looks` 宽度不等就回 Task 4 修样式，不放宽断言）。
- GREEN: design.md §4 阅读栏「居中」→「靠左」；§5 加一行「互动栏 | 点赞、收藏、分享；1024px 及以上在左侧并随滚动停留，更窄在屏幕底部、读到文章末尾停住；点赞带数字；提示浮在栏旁，可关」。
- Verify:
  - `make e2e E2E_ARGS="e2e/post-quality.spec.ts"` → 通过且 `N ≤ 152210`；与 Task 1 Step 0 的数一起写进 verification.md。超过就停下报告。
  - `make e2e E2E_ARGS="e2e/write-preview.spec.ts e2e/write-focus.spec.ts e2e/footer.spec.ts e2e/layout.spec.ts"` → 通过
  - `pnpm --dir apps/web exec eslint src e2e` 与 `pnpm --dir apps/web exec prettier --check src e2e` → 退出 0；`git diff docs/baseline` → 只有这两处
- Commit: `docs: record the action rail in the design baseline`

与别的分支（后合的一方处理）：PR 42 改 `write.module.css`，合后再看一眼预览；`feature/update-author-profiles` 改作者链接，保留它的写法。`add-article-sidebar` 等本 change 合入。

## Review Focus

1. 后退缓存恢复时换了账号：不能带着上一个人的已赞、已收藏 —— Task 3。
2. 限流中关掉提示：按钮仍不可用，原因仍能读到 —— Task 3。
3. 键盘焦点停在外壳按钮上时分块到达：焦点不能掉回页首 —— Task 3。
4. 网页先于接口换上，缺 `views`、`likes`：只有「分享」，不报错、不写 0 —— Task 2、Task 3。
5. 点赞数上千、999 变 1k：栏宽不变，读屏仍是完整数字 —— Task 3、Task 4。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 0.1 | Task 0 |
| 1.1 | Task 1 |
| 1.2 | Task 2 |
| 2.1 | Task 4 |
| 2.2 | Task 3 |
| 2.3 | Task 5 |
| 3.1 | Task 6（改前值在 Task 1） |
| 3.2 | Task 6 |
