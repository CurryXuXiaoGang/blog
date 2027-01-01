# 首页的「写文章」入口 Implementation Plan

Spec: openspec/changes/add-write-entry/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 登录的人在博客首页标题行右边看到「写文章」，点了到 /write；别的读者看到的页面不变。

**Architecture:** 独立客户端组件读 `useAccountEntry()`，只在 `signed-in` 时输出普通 `<a href="/write">`。首页把它放在 `h1` 与搜索框之间，用负外边距使标题行高度不变。

## Global Constraints

- arch.md §2：「**绿灯 = `make check` 通过。**」本机只跑相关测试；全量 `make check` 与整套 `make e2e` 由草稿 PR 的 CI 跑。
- arch.md §4：「`strict` 打开；禁止 `any`」「注释只写「为什么」，不解释「是什么」。」
- arch.md §5：「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称。」
- sdd-standard §4：先写失败测试并确认按预期失败，再写最小实现。
- design D3、D7、D8：只在 `signed-in` 时输出链接；普通 `<a>`，不用 `Link`；首页直接引 `@/features/post-authoring/WriteEntry`，不经 `index.ts`；不加依赖，不多发请求。
- design D4 至 D6：顺序是标题、写文章、搜索框；高 48px；透明底、`border-input` 边框、悬停 `surface-warm`、不加下划线。只用令牌。
- `make e2e` 一次只跑一份。命令要人点「允许」或被拒绝时停下来报告，不换写法重试。

## Tasks

顺序：Task 1 先改检查，在还没有入口的代码上看它失败；Task 2 实现后变绿。**Task 1 结束时有一条用例是红的，这是预期结果。**

### Task 1: 现有检查改为「登录时只有首页有一个入口」
- OpenSpec tasks: 1.3
- Proves: post-authoring / 写作页面外壳与收录 / 公开页面没有入口、登录后只有首页有一个入口
- Files: Modify `apps/web/e2e/write-access.spec.ts`
- Interfaces: 无新导出。用现有的 `signIn`、`headerLoginLinks`、`headerAccountLinks`；`beforeEach` 里 `e2e-public` 加 `tags: ['样例']`。
- RED:
  - 两条用例都走五个地址：`/`、`/posts/e2e-public/`、`/tags`、`/tags/${encodeURIComponent('样例')}`、`/archive`。每页先确认 `main` 的一级标题可见，再等页眉定下来，然后才数链接。
  - `写作页面外壳与收录 / 公开页面没有入口`：没登录，`headerLoginLinks` 为 2 个，`a[href*="/write"]` 为 0 个。
  - `写作页面外壳与收录 / 登录后只有首页有一个入口`：`signIn(context, 'author')`，`headerAccountLinks` 为 2 个；首页 `a[href*="/write"]` 恰好 1 个且 `main a[href="/write"]` 恰好 1 个；其余四页 0 个（页眉页脚随之为 0）。
  - 预期：「公开页面没有入口」通过；「登录后只有首页有一个入口」在首页断言处失败（期望 1，实得 0）。
- GREEN: 由 Task 2 提供，本 Task 不写产品代码。
- Verify: `make e2e E2E_ARGS="e2e/write-access.spec.ts"` → 只有「登录后只有首页有一个入口」失败，原因如上；把输出摘要记下作 RED 证据。
- Commit: `test: expect one entry to the writing page on the home page when signed in`

### Task 2: 入口组件、首页标题行与样式
- OpenSpec tasks: 1.1、1.2
- Proves: post-authoring / 首页的写文章入口（全部 Scenario）、写文章入口的版式（全部）；site-shell / 链接可辨识 / 首页的写文章
- Files:
  - Create: `apps/web/src/features/post-authoring/WriteEntry.tsx`、`WriteEntry.module.css`、`WriteEntry.test.tsx`
  - Create: `apps/web/e2e/write-entry.spec.ts`
  - Modify: `apps/web/src/app/page.tsx`（`.titleRow` 内 `h1` 与 `SearchForm` 之间）
  - Modify: `apps/web/src/features/post-listing/HomeLayout.module.css`
  - Modify: `apps/web/src/lib/i18n/messages.ts`
- Interfaces:
  - `export function WriteEntry({ className }: { className: string }): React.ReactElement | null`：`'use client'`；`entry !== 'signed-in'` 时返回 `null`；否则 `<a href="/write">`，类名是自身的 `.write` 加传入的 `className`，文字 `t('writeEntry')`。
  - 文案键 `writeEntry`：zh「写文章」，en `Write`。
- RED:
  - `WriteEntry.test.tsx`（mock `useAccountEntry`，写法照 `AccountLink.test.tsx`），describe「首页的写文章入口」：
    - `signed-in`：中文链接「写文章」、英文链接 `Write`，`href="/write"`，带传入的类名。
    - `pending`、`signed-out`：`container` 为空。
  - `write-entry.spec.ts`（`ASK = http://localhost:5175/api/auth/signed-in`；`beforeEach` 重置假登录服务并种一篇文章，`afterEach` 清掉）。describe 用 Requirement 名，test 用 Scenario 名。「链接」指 `main a[href="/write"]`。

| 用例 | 做法与断言 |
|---|---|
| 首页的写文章入口 / 登录后从首页到写作页 | zh 与 en（`blog_lang` Cookie）各一次：链接出现，`signedInCount()` 为 1、`refreshCount()` 为 0；点击后地址是 `/write` |
| … / 含分页 | 种 11 篇，登录后开 `/?page=2`，链接出现 |
| … / 没登录或问不到时不显示 | 没登录；`signIn(…, { session: 'down' })`（503）；`context.route(ASK)` 里 `abort('connectionrefused')`；`javaScriptEnabled: false`。前三种先等页眉出现两个登录链接；四种都是链接 0 个，且没有带文字的 `alert` |
| … / 答复很慢 | 登录，`setAccount({ delay: 3000 })`：页眉出现「登录」时链接 0 个，之后出现 |
| … / 没有写作权限的账号 | `signIn(context, 'stranger')`，点链接，见「这个账号没有写作权限」 |
| … / 登录状态变了以后回到首页 | 没登录打开（无）→ 登录后 `goto`（有）→ 清 `cx_` Cookie 后 `goto`（无）。后退缓存：按 `account.spec.ts` 手动派发 `pagehide`、`pageshow`（`persisted: true`），`delay: 1500`，派发后 500ms 仍是原样，答复到达后改变；登录与退出两个方向都做 |
| … / 初始页面与登录 Cookie 无关 | 带作者 Cookie 与不带各取 `/` 的 HTML，`expectSamePage`，且不含 `href="/write"` |
| 写文章入口的版式 / 出现时页面不动 | 宽 320、390、640、1280。`page.route(ASK)` 扣住答复；等页眉出现两个登录链接（过了 1 秒）；**断言链接 0 个**；量 `h1`、`main form`、`main > div > :not(:first-child)`（恰好 2 个：作者卡片、列表卡片）的 `boundingBox`；`route.continue()`；等链接可见；再量，`toEqual` |
| … / 没登录时没有空白 | 宽 390、1280，页眉「登录」后：标题行子元素只有 `h1` 与 `form`；390 时 `form.y - (h1.y + h1.height)` 与 16 相差 ≤ 1 |
| … / 各种宽度下不挤 | 宽 320、390、1280 × zh、en × light、dark：链接文字的 Range 只有 1 个矩形；与 `h1` 垂直中心差 ≤ 1；左边缘不小于 `h1` 右边缘；`expectNoOverlap` 对 `h1`、对 `form`；`expectTapTarget`；`scrollWidth <= clientWidth`；axe 0 项 serious / critical |
| 链接可辨识 / 首页的写文章 | light 与 dark，静止、悬停、键盘聚焦（先聚焦搜索框再按 `Shift+Tab`，焦点须落在链接上）：`text-decoration-line: none`。静止边框 `1px solid`，色 `rgb(128,134,143)` / `rgb(112,117,125)`；悬停底色 `rgb(243,244,245)` / `rgb(35,36,39)`；聚焦 outline `2px solid`，色 `rgb(79,106,240)` / `rgb(130,150,247)` |
| 写文章入口的版式 / 字号调大时下面不动 | 宽 640、1280，`html` 字号 32px，扣住再放行：两张卡片与 `h1` 位置不变，`form` 的 `y` 不变（宽度可变小） |

  - 预期失败：组件测试因模块不存在而失败；e2e 里要求链接出现的用例失败（找不到链接）。「没登录或问不到时不显示」「没登录时没有空白」「初始页面与登录 Cookie 无关」此时就通过，属于守住现状的用例。
- GREEN: 组件按 Interfaces。样式取值：
  - `WriteEntry.module.css` `.write`（外观）：`display: inline-flex`、`align-items: center`、`min-height: var(--space-12)`、`min-width: var(--space-12)`、`padding: 0 var(--space-4)`、`white-space: nowrap`、`color: var(--fg)`、`background-color: transparent`、`border: 1px solid var(--border-input)`、`border-radius: var(--radius-md)`、`font: inherit`（字重与写作页的次要按钮一样，不加粗）、`text-decoration: none`；`:hover` 底色 `var(--surface-warm)`。焦点环用全局的。
  - `HomeLayout.module.css` `.write`（位置，经 `className` 传入）：`flex: none`、`margin-inline-start: auto`、`margin-block: calc((var(--text-2xl) * var(--leading-tight) - var(--space-12)) / 2)`。
  - 同文件 `@media (min-width: 640px)`：`.titleRow { flex-wrap: nowrap }`、`.title { flex: none }`、`.titleRow form` 加 `min-width: 0`。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/features/post-authoring/WriteEntry.test.tsx src/styles/no-hardcoded-values.test.ts src/lib/i18n src/app/page.test.tsx` → 全部通过
  - `make e2e E2E_ARGS="e2e/write-entry.spec.ts"` → 全部通过
  - `make e2e E2E_ARGS="e2e/write-access.spec.ts"` → 全部通过（Task 1 的红变绿）
  - `pnpm --dir apps/web exec tsc --noEmit` → 退出 0
  - 全量 `make check` 与整套 `make e2e`：由草稿 PR 的 CI 跑
- Commit: `feat: link to the writing page from the blog home when signed in`

## Review Focus

1. 浏览器字号调大（640px 及以上）时按钮出现，应只让搜索框变窄，下面不动 —— Task 2「字号调大时下面不动」。
2. 停在分页 `/?page=2` 的登录读者同样应看到入口 —— Task 2「含分页」。
3. 后退缓存恢复时答复未到，按钮不应先消失再出现 —— Task 2「登录状态变了以后回到首页」。
4. 键盘用户从搜索框往回按 Tab 应落在「写文章」上，与看到的顺序一致 —— Task 2「首页的写文章」。
5. 扣住答复超过 1 秒后页眉变成「登录」，此时首页不应出现入口或空白 —— Task 2「出现时页面不动」。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 2 |
| 1.2 | Task 2 |
| 1.3 | Task 1 |
