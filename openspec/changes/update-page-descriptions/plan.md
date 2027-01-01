# Implementation Plan: update-page-descriptions

Spec: openspec/changes/update-page-descriptions/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 首页、标签页、归档页、订阅说明页的说明不再写是谁一个人的博客。
**Architecture:** 首页、标签页、归档页的说明放进只有服务端 `generateMetadata` 引用的新模块；订阅说明页的说明原地改。
**Tech Stack:** Next.js 16（App Router，TypeScript strict）、Vitest。

## Global Constraints

- 本机只跑相关测试；全量 `make check` 与 `make e2e` 由 PR 的 CI 跑，本机不跑（design.md Baseline Compliance，arch.md §2）。
- e2e 一次只跑一份（本 change 不在本机跑 e2e）。
- 「前端单元与组件（指定文件）：`pnpm --dir apps/web exec vitest run <文件路径>`」（arch.md §2）。
- 「测试名包含 Requirement 或 Scenario 的名称」（arch.md §5）。本 change 用「页面标题与简介」。
- 「注释只写「为什么」，不解释「是什么」」（arch.md §4）；注释用英文、短。
- 「`strict` 打开；禁止 `any`」（arch.md §4）。
- 「文章页首屏 JS（gzip，含框架） | ≤ 150 KB」（arch.md §6）：只减不增，新模块不得被客户端组件引用。
- 「界面文字中英两套，中文平实、简洁，像对一个读者说话；不用感叹号和表情符号」（design.md §9）。
- 只用令牌（design.md §10）；本 change 不动样式。
- 页面上看得见的文字不改：`authorIntro` 及其现有断言原样保留（design.md Non-Goals）。
- 订阅源副标题、README、产品基线不改（proposal.md Non-goals）。

## Tasks

### Task 1: 首页、标签页、归档页的说明

- OpenSpec tasks: 1.1
- Proves: seo-metadata / 页面标题与简介 / 固定文案随界面语言、说明里不写是谁的博客（/、/?page=2、/tags、/archive）
- Files:
  - Create: `apps/web/src/lib/page-descriptions.ts`
  - Modify: `apps/web/src/app/page.tsx`、`apps/web/src/app/tags/page.tsx`、`apps/web/src/app/archive/page.tsx`（各自的 `generateMetadata`）
  - Modify: `apps/web/src/lib/i18n/messages.ts`（zh、en 两张表删 `tagsDescription`、`archiveDescription`）
  - Modify: `apps/web/eslint.config.mjs`（文字表清单加 `src/lib/page-descriptions.ts` 一行，design.md D4）
  - Test: `apps/web/src/app/page.test.tsx`、`apps/web/src/app/tags/page.test.tsx`、`apps/web/src/app/archive/page.test.tsx`
- Interfaces:
  - Produces: `pageDescription(lang: Lang, page: 'home' | 'tags' | 'archive'): string`，`Lang` 来自 `@/lib/i18n/lang`。
- RED:
  - 改现有的 `页面标题与简介 / 固定文案随界面语言：首页 %s`、`…：标签页 %s`、`…：归档页 %s` 的期望值为下表。
  - 三个文件各加 `页面标题与简介 / 说明里不写是谁的博客：<首页|标签页|归档页> %s`（`zh-CN`、`en-US`）：`openGraph.description` 等于 `description`，且 `description` 不匹配 `/curry/i`。首页对 page 不给与 `'2'` 各断言一次（`givenPosts([post('a', '甲')], 11)`）。
  - 首页加 `页面标题与简介 / 固定文案随界面语言：列表读不出来时说明照给`：`listPosts` 失败（配 `captureLog()`），`zh-CN` 下 `description` 是下表首页中文。
  - 预期失败：`toBe` 收到带「curry」的旧句子；`not.toMatch(/curry/i)` 不通过。
- GREEN: 新模块按语言和页面返回下表（逐字），三个页面把 `translate(lang, …)` 的说明换成 `pageDescription`。模块顶部一行注释说明为什么不放 `messages.ts`：浏览器不显示，不该下载。`translate` 的其他用法不动。

| page | zh | en |
|---|---|---|
| home | 读 AI、软件、硬件、具身智能、开发工具、项目管理、职场、商业和生活方面的文章。 | Posts on AI, software, hardware, embodied AI, developer tools, project management, careers, business and life. |
| tags | 按标签浏览博客文章。 | Browse blog posts by tag. |
| archive | 按月份浏览博客文章。 | Browse blog posts by month. |

- Verify:
  - `pnpm --dir apps/web exec vitest run src/app/page.test.tsx src/app/tags/page.test.tsx src/app/archive/page.test.tsx` → 3 个文件全部通过，0 failed
  - `pnpm --dir apps/web run typecheck` → 退出码 0
  - `pnpm --dir apps/web run lint` → 退出码 0
  - `pnpm --dir apps/web run format:check` → 退出码 0
- Commit: `feat(web): describe the home, tag and archive pages without naming one author`

### Task 2: 订阅说明页的说明

- OpenSpec tasks: 1.2
- Proves: seo-metadata / 页面标题与简介 / 固定文案随界面语言（/subscribe）、说明里不写是谁的博客（/subscribe）
- Files:
  - Modify: `apps/web/src/app/subscribe/messages.ts`（zh、en 的 `subscribeDescription`）
  - Test: `apps/web/src/app/subscribe/page.test.tsx`
- Interfaces: 不变（`subscribeText(lang, 'subscribeDescription')`，`page.tsx` 不改）。
- RED:
  - 改现有 `页面标题与简介 / 订阅说明页 %s` 的两个说明期望值为下面两句。
  - 在同一个用例里加断言：`metadata.description` 不匹配 `/curry/i`（`openGraph.description` 相同已由现有 `toMatchObject` 证明）。用例名改为 `页面标题与简介 / 订阅说明页、说明里不写是谁的博客 %s`。
  - 预期失败：`description` 仍是带「curry」的旧句子。
- GREEN: zh「用订阅阅读器接收博客的新文章。」，en「Get new posts from the blog in a feed reader.」
- Verify:
  - `pnpm --dir apps/web exec vitest run src/app/subscribe/page.test.tsx` → 全部通过，0 failed
  - `pnpm --dir apps/web run format:check` → 退出码 0
- Commit: `feat(web): describe the subscribe page without naming one author`

## Review Focus

- 列表读不出来时页面仍返回 `{ title, description }`，走的是另一条分支：也应给新句子。首页由 Task 1 的新用例固定；标签页、归档页在分支之前取同一个 `description` 变量。
- 首页那句看得见的介绍与旧说明同源：它应保持原样。现有 `INTRO` 断言已固定，实现者不得改。

其余输入类（单个标签页、分页、英文界面）已由现有用例和上面的用例覆盖。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 2 |

Scenario「文章页的标题与简介」由现有测试证明，本 change 不改（design.md Test Strategy）。Workflow follow-up（部署后看首页源代码的 description）不属于实现任务。
