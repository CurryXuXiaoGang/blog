# Implementation Plan: update-site-nav

> 给执行代理：用 superpowers:subagent-driven-development 按 Task 逐个执行；步骤用复选框记录。

Spec: openspec/changes/update-site-nav/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 页眉和 curryxu.com 主页的导航栏一样，站名回主页。

**Architecture:** `SiteHeader` 仍是服务端组件，渲染站名与 `SiteNav`。`SiteNav` 是客户端组件（首屏仍由服务端渲染出全部链接），含宽屏导航与手机菜单两套，用样式按 768px 切换；开合逻辑照主页的 `useDisclosure`。写作页离开提醒的逻辑不改。

**Tech Stack:** Next.js 16、React 19、CSS Modules、Vitest + Testing Library、Playwright。

## Global Constraints

- design.md 基线 §2.1：组件里「**禁止写死**色值、字号、间距、圆角，只能引用令牌。」
- design.md 基线 §7：「可点击元素至少 24 × 24 CSS px（WCAG 要求），移动端按 44 × 44 设计。」
- design.md 基线 §8：「最小支持宽度 320px：不出现横向滚动条」
- arch.md §3：「`components` 不得导入 `features`。」
- arch.md §4：「函数组件加 Hooks；服务端能做的事不放到客户端。」
- arch.md §2：「绿灯 = `make check` 通过。」
- sdd-standard §4：「每个 plan Task 都按 RED → GREEN → 重构推进」
- 测试不向 curryxu.com、mysecretary.curryxu.com 发出请求（change design.md D12）。
- 不加依赖。文字与地址逐字照 specs。
- D1a、D7、D8、D9、D10 在 G1 由 owner 定；任一项改了，先用 /openspec-update-change 改产物再实施。

下文路径省略前缀 `apps/web/`。端到端命令 `make e2e E2E_ARGS="e2e/文件名"`；单元命令 `pnpm --dir apps/web exec vitest run 文件路径`。Task 1 到 Task 5 之间窄屏排版是过渡状态，`tap-target` 端到端到 Task 6 才更新。

## Review Focus

- 768px、根字号 32px：导航换行后下拉仍完整在视口内（Task 5）。
- 菜单展开后用 Tab 移到正文：菜单收起，不挡住焦点（Task 4）。
- 写作页有未保存内容时从下拉点链接并取消：面板收起，仍在编辑页，内容不变（Task 7）。
- 离开后按浏览器后退：面板不是展开的，稿子还在或给出「恢复」（Task 2、Task 7）。
- 横屏小手机 667×375 展开菜单：最下面的「我的秘书」能滚动到并点到（Task 4）。

## Tasks

### Task 1: 站名去处与导航链接

- OpenSpec tasks: 1.1
- Proves: site-shell / 页眉站名回到 curryxu 主页（两个场景）、页眉导航入口与主页一致（点「博客」回博客首页、已登录时名称不变）
- Files: Create `src/components/nav.ts`、`e2e/external.ts`；Modify `src/components/SiteHeader.tsx`、`SiteHeader.module.css`、`SiteHeader.test.tsx`、`e2e/header.spec.ts`
- Interfaces: Produces
  - `export type NavItem = { kind: 'link'; label: string; href: string } | { kind: 'group'; label: string; items: { label: string; description: string; href: string }[] }` 与 `export const NAV: NavItem[]`，五项顺序与地址照 change design.md「入口与去处」。
  - `export async function stubExternalSites(context: BrowserContext): Promise<void>`：`https://curryxu.com/**` 与 `https://mysecretary.curryxu.com/**` 回 `<p>占位页</p>`。
  - 站名是 `<a href="https://curryxu.com/">`；`nav[aria-label="主导航"] > ul > li`；「博客」用 `next/link`，其余是 `<a>`。
- [ ] RED：`SiteHeader.test.tsx` 断言站名 `href="https://curryxu.com/"` 且无 `target`；`nav` 里链接的 `[文字, href]` 依次为 `['博客','/']`、`['我的秘书','https://mysecretary.curryxu.com']`、`['每日 AI 新闻','https://curryxu.com/news']`、`['账号','https://curryxu.com/account']`；`queryByRole('link',{name:'首页'})` 为 null。运行该文件，预期因 `href="/"` 和链接数量失败。
- [ ] RED：`e2e/header.spec.ts`：`signIn(context,'author')` 后依次打开 `/`、`/posts/a/`（`seedPosts`，结束 `clearPosts()`）、`/no-such-page`、`/write`、`/write/edit` 查站名地址；文章页点导航里的「博客」到 `/`；带登录打开 `/`，页眉是「账号」，且记录到的请求全部发往本机。
- [ ] GREEN：改 `SiteHeader.tsx` 按 `NAV` 渲染链接项（`group` 项留给 Task 2）；`.siteName { margin-inline-end: auto }`，`.inner { justify-content: flex-end }`。
- [ ] Verify：单元与 `header` 端到端通过。提交 `feat: match the header links of curryxu.com`。

### Task 2: 「下载」下拉

- OpenSpec tasks: 1.2
- Proves: site-shell / 下载下拉（两个场景）、页眉导航入口与主页一致（宽屏上的顺序与地址）
- Files: Create `src/components/useDisclosure.ts`、`SiteNav.tsx`、`SiteNav.test.tsx`；Modify `SiteHeader.tsx`、`SiteHeader.module.css`、`src/styles/no-hardcoded-values.test.ts`、`e2e/header.spec.ts`
- Interfaces: Consumes `NAV`。Produces
  - `useDisclosure(): { open: boolean; toggle(): void; close(): void; buttonRef: RefObject<HTMLButtonElement | null>; panelRef: RefObject<HTMLElement | null> }`：展开时监听 `keydown`(Escape，收起并聚焦按钮)、`pointerdown`、`focusin`（目标在按钮与面板外就收起）；`pageshow` 且 `persisted` 时收起。
  - `export default function SiteNav(): React.JSX.Element`（`'use client'`）；外层以 `key={usePathname()}` 重置。类名取自 `./SiteHeader.module.css`。
- [ ] RED：`SiteNav.test.tsx`：按钮「下载」`aria-expanded="false"`，链接 `/下载|我的秘书.*AI 秘书/` 不可见；点开后有 `href="https://curryxu.com/download"`、文字含「我的秘书」「用说话就能管日程的 AI 秘书」；再点收起；Esc 收起且按钮获得焦点；外部 `pointerdown`、`focusin` 收起；点面板里链接收起；`pageshow`（`persisted: true`）收起；`usePathname` 模拟值改变后收起。预期因模块不存在失败。
- [ ] RED：`e2e/header.spec.ts`（1280px）：导航依次为 链接、链接、链接、按钮「下载」、链接；「账号」右边缘与内容区右边缘差 ≤ 1px；展开后面板宽 288，右边缘与按钮差 ≤ 1px；Esc、点正文、Tab 到「账号」三种收起。
- [ ] GREEN：结构照主页 `Header.tsx` 的 `DropdownGroup`。样式：`.group { position: relative }`；`.chevron` 宽高 `var(--space-2)`，右、下 2px `currentcolor`，`transform: translateY(-25%) rotate(45deg)`，`aria-hidden`；`.dropdown { position: absolute; z-index: 10; top: 100%; right: 0; width: calc(var(--space-12) * 6); margin: 0; padding: var(--space-2); background-color: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); list-style: none }`；`.dropdownLink` 纵向排、内边距 `var(--space-3) var(--space-4)`、`var(--radius-md)`、`var(--fg)`、静止无下划线，`:hover` 与 `:focus-visible` 底色 `var(--surface-warm)` 加下划线；`.itemLabel` 600；`.itemDescription` `var(--muted)`、`var(--text-sm)`。
- [ ] `NO_UNDERLINE` 加 `'components/SiteHeader.module.css .dropdownLink'`。
- [ ] Verify：`src/components`、`src/styles` 单元与 `header` 端到端通过。提交 `feat: add the download dropdown to the header`。

### Task 3: 尺寸、底色、换行

- OpenSpec tasks: 1.3
- Proves: site-shell / 页眉版式与主页一致（宽屏尺寸、滚动、在博客首页）、配色取值、键盘焦点可见、链接可辨识
- Files: `src/components/SiteHeader.module.css`；`e2e/site-shell.spec.ts`、`keyboard.spec.ts`、`write-edit.spec.ts`、`write-backup.spec.ts`
- Interfaces: Consumes 类名 `.siteName`、`.nav`、`.navLink`、`.dropdown`。
- [ ] RED：`site-shell.spec.ts` 1280×800：页眉高 65；站名 `20px`/`30px`/高 48；导航项 `15px`/`22.5px`/高 48；相邻项间距 32；深色页眉与展开的下拉底色 `rgb(15, 16, 17)`；长文 `window.scrollTo(0, 400)` 后页眉 `not.toBeInViewport()`；首页各导航项 `color`、`text-decoration-line` 相同。预期高 57、深色 `rgb(25, 26, 27)`。
- [ ] 上列端到端里导航链接名称「首页」改为「博客」，定位限定在 `navigation` 名「主导航」内（「回到博客首页」等链接名也含「博客」）。
- [ ] GREEN：`.header { position: relative }`（原两条声明保留，`layout-container.test.ts` 依赖）；`.inner { flex-wrap: wrap; justify-content: flex-end; column-gap: var(--space-3); padding: var(--space-2) var(--page-gutter) }`；`.siteName { min-height: var(--space-12); font-size: var(--text-xl) }`；`.list { display: flex; flex-wrap: wrap; column-gap: var(--space-8); margin: 0; padding: 0; list-style: none }`；`.navLink` 为链接与按钮共用：`min-height: var(--space-12); gap: var(--space-2); padding: 0; border: 0; background: none; font: inherit; color: var(--fg-2); cursor: pointer`，`:hover`、`:focus-visible` 用 `var(--fg)` 加下划线；不设行高；深色偏好下 `.header`、`.dropdown` 的 `background-color: var(--bg)`。
- [ ] Verify：`site-shell`、`keyboard`、`layout`、`header` 端到端与 `src/styles` 单元通过（`write-*` 到 Task 7、9 一起跑）。提交 `feat: match the header size and colour of curryxu.com`。

### Task 4: 手机菜单

- OpenSpec tasks: 2.1
- Proves: site-shell / 手机页眉的菜单（四个场景）
- Files: `src/components/SiteNav.tsx`、`SiteNav.test.tsx`、`SiteHeader.module.css`、`src/styles/no-hardcoded-values.test.ts`、`e2e/header.spec.ts`
- Interfaces: Consumes `useDisclosure`、`NAV`。Produces `button[aria-label="菜单"][aria-expanded][aria-controls]` 与 `nav[aria-label="主导航"].sheet[hidden]`。
- [ ] RED：`SiteNav.test.tsx`：点「菜单」后面板内链接文字依次 `['博客','我的秘书','每日 AI 新闻','账号','我的秘书']`；最后一个 `href="https://curryxu.com/download"`，所在 `ul` 的无障碍名称是「下载」且不含说明文字；Esc、外部 `pointerdown`/`focusin`、点链接都收起。
- [ ] RED：`e2e/header.spec.ts`：390×844 展开查顺序，点「博客」到 `/` 且收起；320×640 的 Esc、点别处、Tab 移到正文；320px 根字号 16 与 32 时收起展开都无横向滚动、站名与按钮盒子不相交；展开后拉到 1280px，可见 `navigation` 恰好一个、按钮不可见；667×375 展开后最后一个「我的秘书」`scrollIntoViewIfNeeded` 后 `toBeInViewport()`，点击到达占位页。
- [ ] GREEN：结构照主页 `MobileMenu`。`.menuButton` 48×48（`var(--space-12)`）、无边框无底、`var(--radius-md)`、`var(--fg)`；`.menuIcon` 宽 `var(--space-6)` 高 `var(--space-3)`，上下 2px `currentcolor`；`.sheet { position: absolute; z-index: 10; top: 100%; inset-inline: 0; padding: var(--space-3) var(--page-gutter) var(--space-6) }`，底色与下边线同 `.header`（含深色）；`.sheetLink` 弹性布局、`min-height: var(--space-12)`、`var(--fg)`、`var(--text-xl)`、600、静止无下划线、`:hover` 与 `:focus-visible` 有；`.groupTitle { margin: var(--space-3) 0 0; color: var(--muted); font-size: var(--text-sm) }`。`min-width: 768px` 隐藏按钮与面板，`max-width: 767.98px` 隐藏 `.nav`。
- [ ] `NO_UNDERLINE` 加 `'components/SiteHeader.module.css .sheetLink'`。
- [ ] Verify：`src/components`、`src/styles` 单元与 `header`、`site-shell` 端到端通过（含菜单与下拉展开状态的 axe，浅深各一次）。提交 `feat: collapse the header links into a menu on phones`。

### Task 5: 关闭脚本与放大字号

- OpenSpec tasks: 2.2
- Proves: site-shell / 关闭脚本时页眉入口仍可用（两个场景）、页眉版式与主页一致（放大字号时换行）
- Files: `src/components/SiteHeader.module.css`；`e2e/header.spec.ts`
- Interfaces: Consumes `.nav`、`.menuButton`、`.sheet`。
- [ ] RED：`test.use({ javaScriptEnabled: false })`，320×640 与 1280×800：可见链接为站名加 5 项、见「下载」标题，`button` 名「菜单」「下载」都不可见，无横向滚动；1280px 文章页 `main` 顶部 ≥ 页眉底部；每个链接 `click({ trial: true })` 通过。
- [ ] RED：768px、`html { font-size: 32px !important }`：无横向滚动；站名与导航盒子不相交；导航右边缘与内容区右边缘差 ≤ 1px；展开「下载」，面板 `x ≥ 0` 且 `x + width ≤ 768`。若首次即通过，记录原因（Task 3 的换行已覆盖）。
- [ ] GREEN：样式末尾 `@media (scripting: none) { .nav, .menuButton { display: none } .sheet { display: block; position: static; flex-basis: 100%; padding-inline: 0; border-bottom: 0 } }`（须排在宽度媒体查询之后，并盖过 `hidden`）。
- [ ] Verify：`header` 端到端通过。提交 `feat: keep every header link reachable without scripts`。

### Task 6: 点击范围

- OpenSpec tasks: 2.3
- Proves: site-shell / 页眉链接的点击范围（两个场景）
- Files: `e2e/tap-target.spec.ts`、`src/components/SiteHeader.tsx`、`SiteNav.tsx`
- Interfaces: Consumes 按钮名「下载」「菜单」。
- [ ] RED：390×844、320×640 检查站名与「菜单」，展开后检查 5 个链接；844×390 检查页眉高 65、站名与 5 个导航项高 48、点击范围 ≥ 44×44 且两两不重叠（含页眉不横向滚动）。命中测试的 `closest('a')` 改 `closest('a, button')`。「扩大区域里点击生效」改在 844×390 点「博客」中心左右偏移 18px 处。预期「博客」等窄项宽度不足。
- [ ] GREEN：站名与宽屏导航项加 `tap-target` 类。
- [ ] Verify：`tap-target` 端到端通过，页脚用例不变。提交 `test: cover the tap areas of the new header`。

### Task 7: 离开提醒

- OpenSpec tasks: 3.1
- Proves: post-authoring / 离开前确认（五个场景）
- Files: `src/features/post-authoring/leaveGuard.test.ts`、`e2e/write-backup.spec.ts`
- Interfaces: Consumes `installLeaveGuard(isDirty)`（不改）、`stubExternalSites`。
- 本 Task 给现有行为补证明，没有 RED（change design.md D11）。替代验证：临时把 `leaves` 里的协议判断改成只认同源，确认新单元用例失败，再还原。
- [ ] 单元：`<a href="https://curryxu.com/">curryxu</a>` 取消时不跟随；确认时跟随且紧接着的 `beforeunload` 不再询问。
- [ ] 端到端 1280px：拦掉 `**/api/v1/admin/**` 使保存失败，标题填「路上写的」；依次点「curryxu」「我的秘书」「每日 AI 新闻」「账号」、展开「下载」点「我的秘书」，每次 `dismiss`：询问一次、地址与内容不变、下拉已收起。
- [ ] 端到端 390×844：展开菜单，点「下载」分组下的「我的秘书」并取消。
- [ ] 端到端确认离开：点「curryxu」`accept`，只有一次对话框，到达占位页；`page.goBack()` 后没有展开的面板，标题为「路上写的」或给出「恢复」且恢复后如此；放开接口重开原地址，同样能恢复。
- [ ] Verify：单元与 `write-backup` 端到端通过。提交 `test: cover leaving the editor through the header`。

### Task 8: 博客首页的标题与标签

- OpenSpec tasks: 4.1
- Proves: post-listing / 首页的浏览器标签标题、首页最新文章列表、首页版式（阅读顺序）、空状态与读取失败；site-shell 里以标题「博客」为对象的场景
- Files: `src/app/page.tsx`、`page.test.tsx`、`e2e/post-listing.spec.ts`
- Interfaces: Produces `export const metadata: Metadata = { title: 'curryxu 的博客' }`（`app/page.tsx`）。`app/layout.tsx` 的默认标题不改。
- [ ] RED：`page.test.tsx` 两处 `name: 'curryxu'` 改「博客」，并断言 `metadata.title` 为「curryxu 的博客」。`post-listing.spec.ts` 第 82、273、322 行改「博客」；加用例 `/`、`/?page=2` 标题「curryxu 的博客」，文章页「甲」、`/no-such-page`「curryxu」、`/write`「写作」。预期文字不符。
- [ ] GREEN：`<h1>博客</h1>`，导出 `metadata`。
- [ ] Verify：单元与 `post-listing`、`layout`、`site-shell` 端到端通过。提交 `feat: call the home page the blog`。

### Task 9: 「博客首页」字样

- OpenSpec tasks: 4.2
- Proves: site-shell / 不存在的地址显示中文说明页
- Files: `src/app/not-found.tsx`；`src/features/post-authoring/AuthNotice.tsx`、`confirmText.ts` 及两者测试；`e2e/not-found.spec.ts`、`write-edit.spec.ts`（第 292、305 行）
- Interfaces: 无。
- [ ] RED：测试里「回到首页」改「回到博客首页」；`confirmText.test.ts` 改为「任何人都能在博客首页和 /posts/my-post/ 看到它」和「博客首页、curryxu.com 和文章地址都看不到它」。
- [ ] GREEN：按 change design.md 对照表改四处字符串。「curryxu.com 首页的最近文章里也会出现」不改。
- [ ] Verify：相关单元与 `not-found`、`write-edit` 端到端通过。提交 `feat: say blog home where the text means it`。

### Task 10: 基线与全量检查

- OpenSpec tasks: 5.1, 5.2
- Proves: 全部
- Files: `docs/baseline/design.md`（仓库根目录）、`openspec/changes/update-site-nav/verification.md`
- Interfaces: 无。纯文档与检查，无 RED。
- [ ] §5「顶部导航」要点改为：「与 curryxu.com 页眉一致：站名（指向 curryxu.com 主页）、博客、我的秘书、每日 AI 新闻、下载（下拉）、账号；视口 < 768px 折叠为菜单按钮，「下载」在菜单里单独分组。标签、订阅、工具入口做出来时另开 change 决定位置」。
- [ ] 运行 `make check` 与 `make e2e`。因页眉变高或新增链接而失败的用例，逐个说明原因后调整，不放宽断言含义。
- [ ] 把命令、结果摘要、commit 写入 `verification.md`。提交 `docs: describe the header in the design baseline`。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 1.3 | 3 |
| 2.1 | 4 |
| 2.2 | 5 |
| 2.3 | 6 |
| 3.1 | 7 |
| 4.1 | 8 |
| 4.2 | 9 |
| 5.1 | 10 |
| 5.2 | 10 |
