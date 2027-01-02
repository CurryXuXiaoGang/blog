# 列表页的「写文章」 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** 分类页、排行榜和首页一样放「写文章」。

**Architecture:** 按钮挪到 `components/`，由 `ListingLayout` 画一处；开关读取提到 `lib/`，各页与列表并行读。

**Tech Stack:** Next.js、React、Vitest、Playwright。

Spec: openspec/changes/update-write-entry-pages/
Execution: superpowers:subagent-driven-development

## Global Constraints

- `features` 之间只能通过各自的 `index.ts` 互相引用；`components` 不得导入 `features`。
- 不加依赖；页眉不改；注释用英文、短、只写为什么。
- 界面文字走文字表，不写死中文。
- 可点区域不小于 44×44 CSS px；无横向滚动；文章页首屏脚本 gzip 不超过 153600 字节。
- Vitest 加 `--maxWorkers=2`；不在本机跑 `make e2e`、scripts/e2e.sh；不打开 `.env`、`*.local`。

## Review Focus

- 英文分类名与排行榜，320px 下带按钮：不横向滚动，按钮仍一行。
- 开关接口超时：页面照常返回，没登录的人没有按钮，日志带页名。
- 分类页 `?page=99`、`?sort=x`：仍是 404，没有按钮。
- 换账号或退出后后退恢复到分类页：按钮按新答复变化。
- 字号 200%：分类页、排行榜下方内容不移动。

---

### Task 1: 公共件与分类页、排行榜

OpenSpec: 1.1。证明：首页的写文章入口（分类页、排行榜、读不出来、其他页面）。

**Files:**
- Move: `apps/web/src/features/post-authoring/WriteEntry{.tsx,.module.css,.test.tsx}` → `apps/web/src/components/`
- Create: `apps/web/src/lib/writing-open.ts`
- Modify: `features/post-listing/ListingLayout.tsx`、`app/page.tsx`、`app/tags/page.tsx`、`app/ranking/page.tsx`、`styles/no-hardcoded-values.test.ts`（清单里的路径）
- Test: `app/tags/page.test.tsx`、`app/ranking/page.test.tsx`、`app/page.test.tsx`

**Interfaces:**
- Produces: `writingIsOpen(page: 'home' | 'tags' | 'ranking'): Promise<boolean>`（`@/lib/writing-open`）
- Produces: `WriteEntry({ className, open }: { className: string; open?: boolean })`（`@/components/WriteEntry`）
- Produces: `ListingLayout` 的必填属性 `writingOpen: boolean`，`action` 删除

- [ ] **Step 0: 改代码之前量基准**：构建一次，记下首页、分类页、排行榜、文章页的首屏字节与各页响应的 `cache-control`（`.superpowers/slim/list.cjs` 补上缺的页面）。
- [ ] **Step 1: 写失败测试**：分类页与排行榜单测里 mock `getOpenWriting` 与账号答复。
  - `开启时没登录也有写文章`：`getByRole('link', { name: '写文章' })` 的 href 含 `/login?next=`；英文界面名为 `Write`。
  - `关着时只给登录的人`：signed-in 时 href 为 `/write`；signed-out 时 `queryByRole` 为 null。
  - `列表读不出来、没有文章时照样有`。
  - `开关读不出来`：500 时记 `read-failed`（page 为 `tags`/`ranking`），404 不记。
  - `普通标签页与 /tags`：没有链接，`getOpenWriting` 没被调用。
  - 排行榜原用例「只在首页：登录后的排行榜没有」改为「登录后的排行榜有」，指向 `/write`。
- [ ] **Step 2: 跑** `pnpm --dir apps/web exec vitest run src/app --maxWorkers=2`，预期新用例 FAIL（找不到链接）。
- [ ] **Step 3: 实现** 按 Interfaces；页面里用 `Promise.all` 与列表并行读；`app/tags/page.tsx` 只有 `categoryOf(name)` 成立时才读。
- [ ] **Step 4: 跑** 同上命令与 `pnpm --dir apps/web typecheck`、`lint`，预期通过。
- [ ] **Step 5: 提交** `feat(web): put the write link on category and ranking pages`

### Task 2: 端到端与基线

OpenSpec: 2.1、2.2。证明：写文章入口的版式、写作页面外壳与收录、列表页写文章链接的样子。

**Files:**
- Modify: `apps/web/e2e/write-entry.spec.ts`、`open-writing.spec.ts`、`write-access.spec.ts`、`docs/baseline/design.md` §5

**Interfaces:**
- Consumes: Task 1 的三类页面

- [ ] **Step 1: 写测试**：页面清单参数化为 `/`、`/tags?name=软件`、`/tags?name=项目管理`（英文名最长，320 宽量一次）、`/ranking`，首页独有的用例不重复；开启时的放进 `open-writing.spec.ts` 已有组。
- [ ] **Step 2: 更新**「只有首页」的两处：首页、分类页、排行榜各恰好一个；普通标签页（`样例`）、文章、全部标签、归档、搜索、作者、订阅为 0。
- [ ] **Step 3: 构建并跑** `sh .superpowers/t4/measure.sh write-entry.spec.ts write-access.spec.ts`（名单补文件；假接口缺的临时补上并记录）。先在改动前的构建上跑一次新用例看到失败，再在改动后跑到通过。
- [ ] **Step 4: 量**改后首屏字节与缓存头；任何一页变大就停下写进 `.superpowers/questions.md`。
- [ ] **Step 5: 截图**六张到 `.superpowers/shots/`（分类页 390、1280 × 中英文；排行榜 390、1280 中文），逐张看过。
- [ ] **Step 6: 提交** `test(web): cover the write link on category and ranking pages`

## tasks.md → Plan Task

| tasks.md | Task |
|---|---|
| 1.1 | 1 |
| 2.1、2.2 | 2 |
