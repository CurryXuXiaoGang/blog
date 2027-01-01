# 首页左边放分类 Implementation Plan

Spec: openspec/changes/add-home-categories/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 首页与九个分类页用同一版式：左边分类、右边列表；首页不再有介绍与作者卡片。

**Architecture:** `features/post-listing` 提供共用框架 `ListingLayout`（标题行、分类导航、列表卡片），搜索框与列表内容由 `app/` 里的页面传入。分类页仍是 `/tags?name=`，由 `app/tags/page.tsx` 按 `categoryOf(name)` 分支。后端不改。

**Tech Stack:** Next.js、CSS Modules、Vitest、Playwright + axe。

## Global Constraints

- arch.md §2：「**绿灯 = `make check` 通过。**」本机只跑相关测试；全量 `make check` 与整套 `make e2e` 由 PR 的 CI 跑。`make e2e` 一次只跑一份。
- arch.md §3：「`features` 之间只能通过各自的 `index.ts` 互相引用」。`post-listing` 不引 `post-search`。
- arch.md §4：「`strict` 打开；禁止 `any`」「注释只写「为什么」，不解释「是什么」。」注释用英文，短。
- arch.md §5：「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称。」
- arch.md §6：文章页首屏 JS（gzip）≤ 153600 字节；本 change 改后不得比改前大。
- docs/baseline/design.md：颜色、字号、间距、圆角只用令牌；无阴影无动效；1024px 以下点击范围 ≥ 44×44；320px 无横向滚动。
- sdd-standard：先写失败测试并确认按预期失败，再写最小实现。
- 首页 `generateMetadata` 里的说明不改（归 `update-page-descriptions`）。
- 命令要人点「允许」或被拒绝时停下来报告，不换写法重试。

## Tasks

路径都相对仓库根目录；下文 `web/` 指 `apps/web/`。

### Task 1: 分类名单与分类导航
- OpenSpec tasks: 1.1、1.2、3.2（改前一次）
- Proves: taxonomy / 分类导航 / 英文界面、还没有的功能不出现；分类页 / 写法不同只有一个规范地址（对照部分）
- Files:
  - Create: `web/src/lib/categories.ts`、`categories.test.ts`
  - Create: `web/src/features/post-listing/categoryLabels.ts`、`CategoryNav.tsx`、`CategoryNav.module.css`、`CategoryName.tsx`、`CategoryNav.test.tsx`
  - Modify: `web/src/styles/no-hardcoded-values.test.ts`（`NO_UNDERLINE`）
- Interfaces（Produces）:
  - `lib/categories.ts`：`CATEGORIES`、`type Category`、`categoryOf(name: string): Category | undefined`，内容照 design D8 抄入，再用 Prettier 格式化（不手工改排版）。
  - `categoryLabels.ts`（不带 `'use client'`，服务端也要调）：`categoryLabel(lang: Lang, category: Category): string`；`NAV_TEXT: Record<Lang, { nav: string; all: string }>`（`分类`/`综合`，`Categories`/`All`）。英文名照 design。
  - `CategoryName.tsx`（`'use client'`）：`CategoryName({ category })` 输出当前语言的名字。
  - `CategoryNav.tsx`（`'use client'`，default export）：`CategoryNav({ current }: { current: Category | null })`，`null` 是「综合」。
  - 这些都**不进** `post-listing/index.ts`（该 index 被别的页面引用），只由 `ListingLayout` 与 `app/` 直接引文件。
- [ ] Step 0：改代码前运行 `make e2e E2E_ARGS="e2e/post-quality.spec.ts"`，记下输出里的 `post page scripts: N bytes`。
- RED:
  - `categories.test.ts`，describe「分类页」：`ai`、`ＡＩ`、` A I `、全角空格写法 → `'AI'`；`开发 工具` → `'开发工具'`；`AI 工具`、`示例`、`''` → `undefined`；`CATEGORIES` 依次是九个名字。
  - `CategoryNav.test.tsx`，describe「分类导航」：
    - 中文：`navigation` 名「分类」；链接文字与 `href` 依次为 综合 `/`、九个分类 `/tags?${new URLSearchParams({ name })}`、全部标签 `/tags`、归档 `/archive`。
    - 英文界面：名 `Categories`；文字 `All, AI, Software, Hardware, Embodied AI, Developer tools, Project management, Careers, Business, Life, All tags, Archive`；`href` 与中文相同。
    - `current='硬件'` 只有它带 `aria-current="page"`；`current={null}` 只有「综合」带。
    - 每个 `svg` 有 `aria-hidden="true"`。
    - 「还没有的功能不出现」：没有「排行榜」「最热」「喜欢」。
    - 手机上滚到当前项：用 stub 让 `ul` 的 `scrollWidth > clientWidth`、当前项在右侧外面，渲染后 `ul.scrollLeft > 0`；不溢出时保持 0；`scrollIntoView` 不被调用。
  - 预期：模块不存在而失败。
- GREEN:
  - `<nav aria-label={NAV_TEXT[lang].nav}><ul>`；链接用普通 `<a>`；「全部标签」「归档」用 `messages.ts` 的 `allTags`、`archive`；图标是自己画的行内线条 SVG（`currentColor`），不加依赖。
  - 滚动（D9）：`useEffect`（依赖 `current`、`lang`）只改这个 `ul` 的 `scrollLeft`，把当前项放到中间。
  - 样式有出入时以 design D17 为准（静止字色 `fg-2`；宽屏末两项并排一行、上有分隔线、字用 `accent-text`；窄屏按钮不带图标、当前项边线 `accent`、那一排向右伸到屏幕边）。
  - 样式：链接类名用 `.category`（不要带 `link`）。`display: flex`、`align-items: center`、`gap: var(--space-2)`、`min-height` 与 `min-width` 取 `var(--tap-target)`、`white-space: nowrap`、`color: var(--fg)`、静止 `text-decoration: none`，`:hover` 与 `:focus-visible` 下划线；当前项 `background: var(--accent-soft)`、`color: var(--accent-text)`、`font-weight: 600`。
  - 1024px 以下：`ul` 一行、`overflow-x: auto`、`gap: var(--space-2)`，`padding: var(--space-1)` 配 `margin: calc(-1 * var(--space-1))`（焦点环不被裁，左边缘仍对齐）；项 `flex: none`、`1px solid var(--border)`、`radius-pill`、底 `var(--surface)`（当前项用上面的底色）。
  - 1024px 及以上：`nav` 本身是卡片（`surface`、`1px solid var(--border)`、`radius-md`、`padding: var(--space-2)`），项竖排、`radius-sm`。
  - `nav` 设 `min-width: 0`。
  - `NO_UNDERLINE` 加 `'features/post-listing/CategoryNav.module.css .category'`。
- Verify: `pnpm --dir apps/web exec vitest run src/lib/categories.test.ts src/features/post-listing/CategoryNav.test.tsx src/styles` → 全部通过
- Commit: `feat: add the category list and its navigation`

### Task 2: 共用框架与首页新版式
- OpenSpec tasks: 1.3
- Proves: post-listing / 首页最新文章列表、首页版式、空状态与读取失败（全部 Scenario）；site-language / 英文界面的文字 / 首页、空状态与读取失败；taxonomy / 首页入口
- Files:
  - Create: `web/src/features/post-listing/ListingLayout.tsx`
  - Delete: `web/src/features/post-listing/AuthorCard.tsx`
  - Modify: `web/src/features/post-listing/index.ts`（去掉 `AuthorCard`）、`HomeLayout.module.css`
  - Modify: `web/src/app/page.tsx`、`page.test.tsx`、`web/src/lib/i18n/messages.ts`
  - Modify: `web/e2e/post-listing.spec.ts`、`authors.spec.ts`、`footer.spec.ts`、`post-browsing.spec.ts`
- Interfaces:
  - Consumes: Task 1 的 `CategoryNav`、`Category`。
  - Produces: `ListingLayout({ current, search, heading, children }: { current: Category | null; search: React.ReactNode; heading: React.ReactNode; children: React.ReactNode })`（default export，服务端组件）。根是一个 `div.home`，**恰好三个子元素**：标题行 `div.titleRow`（`h1`「博客」、`search`）、`CategoryNav`、`section.card.list`（`.listHead` 里 `h2#latest-posts` 放 `heading`，其后是 `children`）。
- RED:
  - `page.test.tsx`：
    - 删 `listAuthors` mock、`givenAuthors`、`givenNoAuthors`、`authorCard`、`INTRO`、整个 describe「首页作者列表」。
    - 所有直接用 `screen` 找 `listitem` 的断言改为在 `listCard(container)` 里找（分类导航也有 `li`）：按发布时间倒序、署名链接、没有资料的归属、英文首页、内容保持原文、没有文章。
    - 「英文界面的文字 / 首页」：介绍那条改为 `queryByText(/personal blog|Notes on technology/)` 为空。
    - 「首页版式 / 阅读顺序不随版式改变」：`h1`、`search`、`navigation`「分类」、`section` 依次相邻，`section` 里有 `h2`「最新文章」。
    - 新增「首页最新文章列表 / 没有介绍」：中英文下都没有「这是 curry 的个人博客」「这里记录技术思考与学习笔记」及其英文。
    - 「空状态与读取失败 / 没有文章」：列表卡片里没有任何链接。「文章数据读不到」：介绍那条改为不存在，分类导航 12 个链接都在。
    - describe「首页入口」：有文章、没有文章、读取失败三种下，导航末两项是 `['全部标签','/tags']`、`['归档','/archive']`；英文是 `All tags`、`Archive`。
  - `post-listing.spec.ts`（`authorCard` 换成 `categories = page.getByRole('navigation', { name: '分类' })`）：
    - 删常量 `INTRO`。
    - 「宽屏两栏」1280、1024：`h1.x`、导航 `x` 与站名差 ≤ 1；列表 `x` ≥ 导航右缘；两者 `y` 差 ≤ 1；标题底 ≤ 两张卡片顶。
    - 「窄屏单栏」1023、375：标题、导航、列表自上而下且左缘对齐；375 时搜索框在标题与导航之间。
    - 「卡片样式」两条：对象换成导航与列表卡片；第二条去掉简介颜色断言并改名（不带「简介」）。
    - 「阅读顺序不随版式改变」：1280 与 375 各取 `main` 里 `h1, form, nav[aria-label="分类"], h2, h3` 的结构顺序，依次正是这五样。
    - 「链接可辨识 / 列表标题键盘聚焦」：Tab 次数 14 → 23（9 搜索框、10 搜索、11 至 22 分类、23 标题），注释同改。
    - 「空状态与读取失败 / 没有文章」：`listCard` 里链接数 0。「文章数据读不到」：介绍改为 `toHaveCount(0)`，导航链接 12 个。
    - 新增 Review Focus 1：1280 宽、`html` 字号 32px，页面无横向滚动，导航与列表不重叠。
  - `authors.spec.ts`：
    - 删常量 `INTRO`、helper `authorCard`、用例「首页作者列表 / 只有站长」。
    - 「首页作者列表 / 从首页到作者主页再到文章」改名「首页最新文章列表 / 从署名到作者主页再到文章」：删卡片的三条断言，入口改 `listByline(page).click()`，其余保留。
    - 「首页作者列表 / 320px 宽没有横向滚动」改名「首页版式 / …」。
    - 「首页最新文章列表 / 触屏」：删遍历卡片链接的循环，用例名改为「署名链接不小于 44×44」。
  - `footer.spec.ts`：「页脚提供协议链接 / 小屏与键盘」会失败（`tabTo` 最多按 20 次，现在页脚链接是第 23 个以后），上限改 40。
  - `post-browsing.spec.ts`「首页入口__从首页进入」：链接名「标签」→「全部标签」（`/tags` 的 `h1` 仍是「标签」）。
  - 预期失败：首页仍是旧版式，找不到导航「分类」，仍有介绍。
- GREEN:
  - `page.tsx`：删 `readAuthors`、`listAuthors`、`AuthorCard`、两个入口链接；`<DocumentTitle k="homeTitle" />` 在框架外；`current={null}`、`search={<SearchForm />}`、`heading={<T k="latestPosts" />}`。`openHome`、`generateMetadata` 不动。
  - `HomeLayout.module.css`：删 `.name .intro .blogIntro .authorsTitle .authors .authorLink .count .entries .entry .author` 及 `.listHead` 的窄屏内边距覆盖；1024px 起 `grid-template-columns: calc(0.875 * var(--aside-width)) minmax(0, 1fr)`，只保留 `.titleRow { grid-column: 1 / -1 }`，其余按 DOM 顺序自动放置；文件头注释改为现在的顺序。
  - `messages.ts`：删 `blogIntro`（中英）。`authorIntro`：先 `grep -rn authorIntro apps/web/src`；`app/page.tsx` 的说明还在用（`update-page-descriptions` 未合）就**保留**，已不用就删中英两条。`authors`（作者主页）、`postCount`、`onePost` 保留。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/app/page.test.tsx src/features/post-listing src/styles src/lib/i18n` → 全部通过
  - `make e2e E2E_ARGS="e2e/post-listing.spec.ts e2e/authors.spec.ts e2e/footer.spec.ts e2e/post-browsing.spec.ts"` → 全部通过
  - `pnpm --dir apps/web exec tsc --noEmit` → 退出 0
- Commit: `feat: put the categories beside the post list on the home page`

### Task 3: 分类页
- OpenSpec tasks: 2.1、2.2
- Proves: taxonomy / 分类页（全部 Scenario）、分类导航（点分类再后退、手机上当前项看得见）、单个标签的文章、浏览页的语言与标题（含分类的标题随语言）
- Files:
  - Create: `web/src/features/post-listing/CategoryTitle.tsx`
  - Modify: `web/src/app/tags/page.tsx`、`page.test.tsx`、`web/e2e/post-browsing.spec.ts`
- Interfaces:
  - Consumes: `categoryOf`、`categoryLabel`、`CategoryName`、`ListingLayout`；`PostCardBody`（`@/features/post-browsing`）；`SearchForm`（直接引文件）；`HomeLayout.module.css` 的 `.notice .status .empty`。
  - Produces: `CategoryTitle({ category })`（`'use client'`）：`useDocumentTitle(`${categoryLabel(lang, category)} · curryxu`)`。分类名不进 `messages.ts`。
- RED:
  - `tags/page.test.tsx`，describe「分类页」：
    - 没有文章的分类：`listTags` 返回空，`name=硬件` 渲染 `h1`「博客」、`h2`「硬件」、导航当前项「硬件」、「还没有文章」，`listPosts` 未被调用，canonical 为 `…/tags?name=` 编码后的硬件；`page=2` 是 404。
    - 两次读取之间下线了：`total 0` 时分类页显示「还没有文章」而不是 404。
    - 写法不同：`ai`、`ＡＩ`、`AI` 的 `h2` 都是「AI」、canonical 都是 `https://blog.curryxu.com/tags?name=AI`（接口给的写法是 `ai`）。文章标题是 `h3`。
    - 第二页：`name=AI&page=2`，当前项「AI」，canonical 带 `&page=2`。
    - 读取失败（`FAILURES` 与仅 `listPosts` 失败）：导航在，提示与指向当前地址的「重试」，没有 canonical，标题仍是「AI · curryxu」。
    - Review Focus 4：`page=2` 读取失败时「重试」指向带 `page=2` 的地址。
    - Review Focus 3：`name=ａｉ`、`page=2` 时当前项「AI」，分页链接沿用请求里的写法。
    - Review Focus 5：`name=AI 工具` 仍是标签页（`h1`「标签：…」，没有导航「分类」，无文章时 404）。
    - 浏览页的语言与标题 / 分类的标题随语言：`软件` 中英文的 `metadata.title` 与 `document.title` 为「软件 · curryxu」「Software · curryxu」。
    - 还没有的功能不出现：分类页没有「排行榜」「最热」「喜欢」。
  - `post-browsing.spec.ts`（新用例，名字用 Requirement 与 Scenario）：
    - 点分类再后退（1280）：`/` 点「硬件」→ URL `addressOf('硬件')`、当前项只有「硬件」；后退回 `/`，当前项「综合」。
    - 手机上当前项看得见（320）：`/tags?name=商业` 与 `/tags?name=生活` 各打开一次，该链接整个在视口内（`toBeInViewport({ ratio: 1 })`）；各项 `boundingBox` ≥ 44×44；无横向滚动；逐个 Tab，焦点项在视口内。
    - Review Focus 2：320 下切到英文，`Business` 仍整个在视口内。
    - 没有文章的分类（真实数据库）：只有一篇草稿带「硬件」，`/tags?name=硬件` 是 200、显示「还没有文章」、没有草稿标题；`page=2` 是 404。
    - 分类导航 / 英文界面：带「软件」的文章页，英文界面下标签仍是「软件」。
    - 第二页：11 篇带 `AI`，点「下一页」，只剩最早一篇。
    - 分类的标题随语言：点语言按钮，标签标题来回换。
    - 没有脚本（`javaScriptEnabled: false`）：首页点「硬件」到达分类页。
    - 无障碍检查：浅色、深色 × 320、1280 × 有文章、没有文章，serious / critical 为 0。
    - 「浏览页的分页与读取失败__接口不可用」的地址表加 `addressOf('AI')`。
    - 「首页入口__从首页进入」已在 320 宽覆盖两个链接。
    - 草稿与下线不漏（design D18，真实数据库）：一个分类只有草稿、另一个只有下线文章；两页都是 200、「还没有文章」，整份 HTML 里没有它们的标题、摘要、正文与 slug，标签标题、说明、canonical 与空分类应有的完全一样；首页与「综合」也没有。
    - 带不带登录 Cookie 一样（design D19）：首页、有文章的分类、空的分类，分别不带 Cookie、带作者的有效登录 Cookie 请求，`expectSamePage`，都没有 `Set-Cookie`。
    - 版面不跳（design D20）：390 与 1280，首页与 `/tags?name=商业`，扣住 `/_next/static` 的脚本：分类 12 项都看得见、点得开；先把页面往下滚一点，放行后等当前项滚进来，标题行、导航、列表卡片的盒子与 `scrollY` 不变，`layout-shift` 合计为 0。
    - 空列表、读不出来、第二页：导航的 12 个链接都在。
  - 预期失败：空分类是 404，有文章的分类是标签版式。
- GREEN:
  - `openTags`：`const category = categoryOf(name)`，结果带 `category`。仍先 `readTags`。分类且标签为空：`page === 1` 时给空的 `PostPage`（`items: [], total: 0, page: 1, pageSize: 10`），否则 `null`，不问 `listPosts`。分类的页数上限是 `max(1, ceil(total / pageSize))`。非分类行为不变。
  - `generateMetadata` 分类分支：`title` 为「名 · curryxu」，`ogTitle` 为名，说明沿用标签页当时用的那句；读不到时只给 `title`、`description`；否则 canonical 用 `category`（`page > 1` 加 `page`）。
  - 页面分类分支：`CategoryTitle`；`ListingLayout current={category} heading={<CategoryName category={category} />} search={<SearchForm />}`；`total === 0` 显示与首页相同的「还没有文章」块，否则 `<PostCardBody posts heading="h3" page base here />`（`posts` 缺省时它自己显示读取失败）。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/app/tags/page.test.tsx` → 全部通过
  - `make e2e E2E_ARGS="e2e/post-browsing.spec.ts"` → 全部通过
  - `pnpm --dir apps/web exec tsc --noEmit` → 退出 0
- 反证（各改一处、跑应当失败的测试、再改回，写进 verification.md）：接口的 `_published()` 去掉「只要已发布」→「草稿与下线不漏」失败；滚动改成 `scrollIntoView` →「版面不跳」或单元测试失败；分类页的服务端输出读登录 Cookie 并显示出来 →「带不带登录 Cookie 一样」失败。
- Commit: `feat: open the nine categories in the home page layout`

### Task 4: 基线与体积
- OpenSpec tasks: 3.1、3.2（改后一次）
- Proves: taxonomy / 分类导航（基线记录）
- Files: Modify `docs/baseline/design.md`（§5 表）、`docs/baseline/prod.md`（§3 `taxonomy` 行）
- Interfaces: 无。
- RED: 文档改动，无失败测试。
- GREEN:
  - design.md §5 加一行：「分类导航 | 左栏，1024px 以下一排左右滑；当前项用 `accent-soft` 底、`accent-text` 字、字重 600」。
  - prod.md §3：`taxonomy` 一行说明改为「标签与按标签、按年月浏览；九个固定分类」。
- Verify:
  - `git diff docs/baseline` → 只有这两处
  - `make e2e E2E_ARGS="e2e/post-quality.spec.ts e2e/post-search.spec.ts e2e/site-shell.spec.ts e2e/language.spec.ts e2e/public-pages.spec.ts e2e/layout.spec.ts"` → 全部通过；`post page scripts: N bytes` 不大于 Task 1 Step 0 的值，两个数都记入 verification.md
  - `pnpm --dir apps/web exec eslint src e2e` 与 `pnpm --dir apps/web exec prettier --check src e2e` → 退出 0
- Commit: `docs: record the category navigation in the baselines`

## 与别的分支合并（后合的一方处理）

| 分支 | 后合的一方要做的 |
|---|---|
| feature/add-write-entry | `ListingLayout` 加可选 `action?: React.ReactNode`，放在 `h1` 与 `search` 之间；只有 `app/page.tsx` 传 `<WriteEntry className={styles.write} />`。保留它在 `HomeLayout.module.css` 的 `.write` 与 640px 规则，`NO_UNDERLINE` 两条都留。它的 `write-entry.spec.ts` 依赖 `main > div` 恰好是标题行加两块，本框架满足；合后跑它与 `write-access.spec.ts` |
| update-page-descriptions | `app/page.tsx`、`app/tags/page.tsx` 及两个测试两边都改：说明取它的新来源（分类分支与标签页用同一句），版式取本 change。`authorIntro`：它先合，本 change 删；本 change 先合，它移走说明后删 |
| feature/update-author-profiles | `authors.spec.ts`「作者名字的对齐与点击范围」里删 `authorCard`、`measureCard` 及两处 `card.getByRole('listitem')` 断言，其余保留 |
| feature/add-write-entry（基线） | `docs/baseline/design.md` §5 两边各改一行，都保留 |
| add-category-picker | `lib/categories.ts` 两边内容相同；若都建了 `lib/categories.test.ts`，合并两边用例 |

## Review Focus

1. 浏览器字号调到 200% 的宽屏：分类名在左栏内换行或撑开，都不应出现横向滚动或压住列表 —— Task 2。
2. 手机上切换语言，英文名更宽，当前项仍应看得见 —— Task 3。
3. 地址里是全角或小写写法时翻页，当前项与列表应保持一致 —— Task 3。
4. 分类第 2 页读取失败，「重试」应回到第 2 页 —— Task 3。
5. 名字里含分类名的普通标签（「AI 工具」）不应被当成分类 —— Task 1 对照、Task 3 页面。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 1 |
| 1.3 | Task 2 |
| 2.1 | Task 3 |
| 2.2 | Task 3 |
| 3.1 | Task 4 |
| 3.2 | Task 1（改前）、Task 4（改后） |
