# Implementation Plan: update-site-nav

> 给执行代理：用 superpowers:subagent-driven-development 按 Task 逐个执行；步骤用复选框记录。

Spec: openspec/changes/update-site-nav/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 页眉与 curryxu.com 主页一致，站名回主页。

**Architecture:** 页眉仍是服务端组件，两套导航用样式按 768px 切换；只有菜单开合是客户端组件。写作页离开提醒的逻辑不改。

**Tech Stack:** Next.js 16、React 19、CSS Modules、Vitest + Testing Library、Playwright。

## Global Constraints

- design.md 基线 §2.1：组件里「**禁止写死**色值、字号、间距、圆角，只能引用令牌。」
- design.md 基线 §7：「可点击元素至少 24 × 24 CSS px（WCAG 要求），移动端按 44 × 44 设计。」
- design.md 基线 §8：「最小支持宽度 320px：不出现横向滚动条」
- arch.md §3：「`components` 不得导入 `features`。」
- arch.md §4：「函数组件加 Hooks；服务端能做的事不放到客户端。」
- arch.md §2：「绿灯 = `make check` 通过。」
- sdd-standard §4：「每个 plan Task 都按 RED → GREEN → 重构推进」
- 测试不向 curryxu.com 发出请求（design.md D10）。
- 不加依赖。
- Task 6 依赖 owner 对 design.md D7 的决定；D6 若改为「直接排开」，先用 /openspec-update-change 改产物，不执行 Task 3。

下文路径省略前缀 `apps/web/`。端到端命令：`make e2e E2E_ARGS="e2e/文件名"`；单元命令：`pnpm --dir apps/web exec vitest run 文件路径`。

## Review Focus

- 根字号放大到 32px、视口 320px：页眉换行，不横向滚动、不重叠（Task 3）。
- 菜单展开后用 Tab 移到正文：菜单收起，不挡住焦点（Task 3）。
- 手机宽度、有未保存内容，从菜单点「博客」后取消：仍在编辑页，内容不变（Task 5）。
- 确认离开到主页后按浏览器后退：稿子还在或给出「恢复」（Task 5）。
- 菜单展开时把窗口拉宽到 768px 以上：面板与按钮都不显示，页眉只有一套导航（Task 3）。

## Tasks

### Task 1: 站名去处、「博客」入口、靠右

- OpenSpec tasks: 1.1, 1.3
- Proves: site-shell / 页眉站名回到 curryxu 主页（两个场景）、页眉博客入口（两个场景）、键盘焦点可见、链接可辨识
- Files: `src/components/SiteHeader.tsx`、`SiteHeader.module.css`、`SiteHeader.test.tsx`；`e2e/header.spec.ts`、`site-shell.spec.ts`、`keyboard.spec.ts`、`write-edit.spec.ts`、`write-backup.spec.ts`、`tap-target.spec.ts`
- Interfaces: Produces 站名是 `<a href="https://curryxu.com/">`；`nav[aria-label="主导航"]` 内依次为 `Link`「博客」(`/`)、`<a>`「账号」。
- [ ] RED：`SiteHeader.test.tsx` 断言 `screen.getByRole('link',{name:'curryxu'})` 的 `href` 是 `https://curryxu.com/` 且无 `target`；`nav` 里链接文字 `toEqual(['博客','账号'])`，「博客」`href="/"`；`queryByRole('link',{name:'首页'})` 为 null。运行该文件，预期因 `href="/"` 和文字「首页」失败。
- [ ] RED：`e2e/header.spec.ts` 加用例「页眉站名回到 curryxu 主页 / 各页的站名链接」：`signIn(context,'author')` 后依次打开 `/`、`seedPosts` 造的 `/posts/a/`、`/no-such-page`、`/write`、`/write/edit`，检查地址与无 `target`，结束 `clearPosts()`。加「页眉博客入口 / 宽屏上靠右」（1280px：「账号」右边缘与内容区右边缘差 ≤ 1px）和「点「博客」回博客首页」。
- [ ] GREEN：改 `SiteHeader.tsx`；样式 `.siteName { margin-inline-end: auto }`，`.inner { justify-content: flex-end }`。
- [ ] 把上列端到端文件里导航链接的名称「首页」换成「博客」（`write-edit.spec.ts` 第 94、108 行，`write-backup.spec.ts` 的 `home`）。页面标题或正文里指博客首页的字样不在本 Task 改。
- [ ] Verify：单元通过；`header`、`site-shell`、`keyboard`、`write-edit`、`write-backup` 端到端通过（`tap-target` 的尺寸断言到 Task 4 才更新）。提交 `feat: link the header name to curryxu.com and rename the blog entry`。

### Task 2: 尺寸、行高、深色底色

- OpenSpec tasks: 1.2
- Proves: site-shell / 页眉版式与主页一致（三个场景）、配色取值（两个场景）
- Files: `src/components/SiteHeader.module.css`；`e2e/site-shell.spec.ts`
- Interfaces: Consumes Task 1 的结构与类名 `.siteName`、`.navLink`、`.nav`、`.inner`。
- [ ] RED：1280×800 断言页眉高 65；站名 `font-size 20px`、`line-height 32px`、高 48；「博客」`15px`、`24px`、高 48；两项间距 32。深色页眉底色 `rgb(15, 16, 17)`。滚动：`seedPosts` 长文，`window.scrollTo(0, 400)` 后页眉 `not.toBeInViewport()`。首页两个导航链接的 `color` 与 `text-decoration-line` 相同。运行，预期高 57、底色 `rgb(25, 26, 27)`。
- [ ] GREEN：`.inner { flex-wrap: wrap; padding: var(--space-2) var(--page-gutter); column-gap: var(--space-3) }`；`.siteName { min-height: var(--space-12); font-size: var(--text-xl); line-height: 1.6 }`；`.nav { gap: var(--space-8) }`；`.navLink { min-height: var(--space-12); font-size: var(--text-base); line-height: 1.6 }`；`.navLink:focus-visible` 同悬停用 `var(--fg)`；`@media (prefers-color-scheme: dark) { .header { background-color: var(--bg) } }`。保留 `.header` 原有两条声明（`layout-container.test.ts` 依赖）。
- [ ] Verify：`site-shell`、`layout` 端到端与 `src/styles` 单元通过。提交 `feat: match the header size and colour of curryxu.com`。

### Task 3: 手机菜单

- OpenSpec tasks: 2.1, 2.2
- Proves: site-shell / 手机页眉的菜单（四个场景）
- Files: 新建 `src/components/SiteMenu.tsx`、`SiteMenu.test.tsx`；改 `SiteHeader.tsx`、`SiteHeader.module.css`、`src/styles/no-hardcoded-values.test.ts`；`e2e/header.spec.ts`
- Interfaces: Produces `export default function SiteMenu({ children }: { children: React.ReactNode }): React.JSX.Element`（`'use client'`）。渲染 `button[aria-label="菜单"][aria-expanded][aria-controls]` 与 `nav[aria-label="主导航"][hidden]`。`SiteHeader` 用同一段链接渲染两次，类名分别为 `styles.navLink` 和 `styles.sheetLink`。
- [ ] RED：`SiteMenu.test.tsx`：初始 `navigation` 查不到且 `aria-expanded="false"`；点按钮后可见；Esc 收起且按钮获得焦点；`pointerdown` 到外部收起；`focusin` 到外部收起；点面板里链接收起；`usePathname` 模拟值改变后收起。预期因模块不存在失败。
- [ ] RED：`e2e/header.spec.ts`：390×844 展开后依次「博客」「账号」，点「博客」到 `/` 且收起；320×640 的 Esc 与点别处；`test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 640 } })` 下两项可见、按钮不可见、无横向滚动；360px 收起与展开都无横向滚动；根字号 32px、320px 无横向滚动且站名与按钮盒子不相交；展开后拉到 1280px，可见的 `navigation` 恰好一个、按钮不可见。
- [ ] GREEN：开合状态放组件内；展开时监听 `keydown`(Escape)、`pointerdown`、`focusin`；`nav` 的 `onClick` 命中 `closest('a')` 时收起；外层以 `key={usePathname()}` 重置。样式写在 `SiteHeader.module.css`：`.menuButton` 48×48（`var(--space-12)`）、无边框无底、`var(--radius-md)`；`.menuIcon` 宽 `var(--space-6)` 高 `var(--space-3)`，上下 2px `currentcolor` 边线；`.sheet` 绝对定位 `top: 100%; inset-inline: 0; z-index: 10`，内边距 `var(--space-3) var(--page-gutter) var(--space-6)`，底色与下边线同 `.header`（含深色）；`.sheetLink` 弹性布局、`min-height: var(--space-12)`、`color: var(--fg)`、`var(--text-xl)`、600、`line-height: 1.6`、静止无下划线，`:hover` 与 `:focus-visible` 有。媒体查询顺序：`min-width: 768px` 隐藏按钮与面板；`max-width: 767.98px` 隐藏 `.nav`；最后 `(scripting: none)` 显示 `.nav`、隐藏按钮与面板。
- [ ] 在 `NO_UNDERLINE` 加 `'components/SiteHeader.module.css .sheetLink'`。
- [ ] Verify：`src/components`、`src/styles` 单元与 `header`、`site-shell` 端到端通过（含 axe）。提交 `feat: collapse the header links into a menu on phones`。

### Task 4: 点击范围

- OpenSpec tasks: 2.3
- Proves: site-shell / 页眉链接的点击范围（两个场景）
- Files: `e2e/tap-target.spec.ts`；必要时 `src/components/SiteHeader.module.css`
- Interfaces: Consumes 按钮名「菜单」。
- [ ] RED：按规格改用例：390×844、320×640 检查站名与按钮，展开后检查「博客」「账号」；844×390 检查页眉高 65、三者可见高 48、点击范围 ≥ 44×44 且不重叠；「扩大区域里点击生效」改在 844×390 点「博客」中心左右偏移 18px 处。命中测试的 `closest('a')` 改为 `closest('a, button')`。改前旧断言（57、「首页」）即失败证据。
- [ ] GREEN：站名与两个导航链接带 `tap-target` 类；样式通常不需再改。若新断言首次即通过，记录原因（Task 2、3 已给出尺寸）。
- [ ] Verify：`tap-target` 端到端通过，页脚用例不变。提交 `test: cover the tap areas of the new header`。

### Task 5: 离开提醒

- OpenSpec tasks: 3.1
- Proves: post-authoring / 离开前确认（四个场景）
- Files: `src/features/post-authoring/leaveGuard.test.ts`、`e2e/write-backup.spec.ts`
- Interfaces: Consumes `installLeaveGuard(isDirty)`（不改）。
- 本 Task 是给现有行为补证明，没有 RED（design.md D9）。替代验证：临时把 `leaves` 里跨协议判断改成只认同源，确认新单元用例失败，再还原。
- [ ] 单元：`<a href="https://curryxu.com/">curryxu</a>` 取消时不跟随；确认时跟随且紧接着的 `beforeunload` 不再询问。
- [ ] 端到端：`page.route('https://curryxu.com/**', r => r.fulfill({ contentType: 'text/html', body: '<p>占位页</p>' }))`。拦掉 `**/api/v1/admin/**` 使保存失败，标题填「路上写的」；点站名并 `dismiss`：地址与内容不变。再点并 `accept`：对话框总数为本次 1 个，到达占位页。放开接口，重新打开原地址，点「恢复」，标题为「路上写的」。
- [ ] 端到端：同样的未保存状态下 `page.goBack()`（确认离开之后），标题为「路上写的」或出现「恢复」且恢复后如此。
- [ ] 端到端：390×844 有未保存内容，展开菜单点「博客」并取消，地址与内容不变。
- [ ] Verify：单元与 `write-backup` 端到端通过。提交 `test: cover leaving the editor through the header name`。

### Task 6: 「博客首页」字样（待 owner 定）

- OpenSpec tasks: 3.2
- Proves: site-shell / 不存在的地址显示中文说明页
- Files: `src/app/not-found.tsx`；`src/features/post-authoring/AuthNotice.tsx`、`confirmText.ts` 及两者的测试；`e2e/not-found.spec.ts`、`write-edit.spec.ts`（第 292、305 行）
- Interfaces: 无。
- [ ] RED：测试里「回到首页」改「回到博客首页」；`confirmText.test.ts` 改为「任何人都能在博客首页和 /posts/my-post/ 看到它」和「博客首页、curryxu.com 和文章地址都看不到它」。运行预期文字不符。
- [ ] GREEN：按 design.md 对照表改四处字符串。「curryxu.com 首页的最近文章里也会出现」不改。
- [ ] Verify：相关单元与 `not-found`、`write-edit` 端到端通过。提交 `feat: say blog home where the text means it`。

### Task 7: 基线与全量检查

- OpenSpec tasks: 4.1, 4.2
- Proves: 全部
- Files: `docs/baseline/design.md`（仓库根目录）、`openspec/changes/update-site-nav/verification.md`
- Interfaces: 无。纯文档与检查，无 RED。
- [ ] 把 §5「顶部导航」要点改为：「站名（指向 curryxu.com 主页）、博客、账号，与 curryxu.com 页眉一致；视口 < 768px 折叠为菜单按钮。标签、订阅、工具入口做出来时另开 change 决定位置」。
- [ ] 运行 `make check` 与 `make e2e`。因页眉高 8px 而失败的用例，逐个说明原因后调整数值，不放宽断言含义。
- [ ] 把命令、结果摘要、commit 写入 `verification.md`。提交 `docs: describe the header in the design baseline`。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 1.3 | 1 |
| 2.1 | 3 |
| 2.2 | 3 |
| 2.3 | 4 |
| 3.1 | 5 |
| 3.2 | 6 |
| 4.1 | 7 |
| 4.2 | 7 |
