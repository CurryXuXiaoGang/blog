# Implementation Plan: fix-list-touch-targets

Spec: openspec/changes/fix-list-touch-targets/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 短标题与翻页链接的点击范围达到 44×44，样子不变。
**Architecture:** 只加样式；新增一个端到端文件。

## Global Constraints

- 「移动端按 44 × 44 设计」（docs/baseline/design.md §7）；只用令牌（§10）。
- 「测试名包含 Requirement 或 Scenario 的名称」（arch.md §5）。
- 注释用英文、短、只写为什么（arch.md §4）。
- 本机不跑 `make e2e`、`scripts/e2e.sh`，不起 curryxu-e2e 容器；端到端对构建好的网站加假接口跑（端口 3417、8417，先查占用，一次只构建一份）。全量 `make check`、`make e2e` 由 PR 的 CI 跑。
- 现有用例不放宽；页眉不改。
- 仓库公开：不写邮箱、账号、密钥、本机路径；临时文件只放 `.superpowers/`。

## Tasks

### Task 1: 点击范围

- OpenSpec tasks: 1.1、1.2
- Proves: post-listing / 列表标题与翻页链接的点击范围 / 三个场景
- Files:
  - Create: `apps/web/e2e/list-tap-targets.spec.ts`
  - Modify: `apps/web/src/features/post-listing/PostList.module.css`（只在 `max-width: 1023.98px` 段内）
  - 本机量法（不提交）：`.superpowers/fake-site.cjs` 补文章列表、标签、按月、作者主页；`.superpowers/t4/measure.sh` 的文件名单加新文件
- Interfaces:
  - Consumes: `e2e/tap.ts` 的 `expectTapTarget`、`expectNoOverlap`、`boxOf`；`e2e/seed.ts` 的 `seedPosts`、`clearPosts`。
- 改前基线：构建现有代码，在 320、390 × 中英文下，对五种列表页用 Range 量每个标题、署名、标签、摘要、页码、翻页链接的文字盒子及各 `li`、`nav` 的位置，存 `.superpowers/before.json`；`node .superpowers/slim/list.cjs` 记首屏字节。
- RED: 用例按「首页、分类页、普通标签页、归档页、作者主页、翻页」各一条，宽 320/390 × `zh-CN`/`en-US`。标题为一个汉字与两个字母的相邻两篇（带标签与署名）；数量超过两页，翻页在第 2 页查两个链接与页码（页码用 Range 的盒子）。排行榜与写作页的一个列表也各查一次两个翻页链接够大、不压页码；假接口撑不起的留给 CI，如实记录。各列表用例里另查根字号 32px、320 宽：不重叠、没有横向滚动。聚焦短标题与翻页链接时断言 `outline` 在链接自己的盒子上（`outline-style` 不是 `none`），且盒子宽等于文字宽与 24px 中的较大者。同一条里断言链接盒子宽等于文字宽与 24px 中的较大者、标题左边缘对齐摘要。预期失败：`点击范围宽度` 小于 43.5 或偏移点没有命中。
- GREEN: `.titleLink`、`.pageStep` 设 `position: relative`；两者共用一条 `::after`：`content: ''; position: absolute; inset-block: 0; left: 50%; width: 100%; min-width: var(--tap-target); transform: translateX(-50%)`。一行注释说明为什么不用 `min-width` 撑盒子。
- Verify:
  - `API_INTERNAL_URL=http://127.0.0.1:8417 pnpm --dir apps/web build` 后 `sh .superpowers/t4/measure.sh list-tap-targets.spec.ts`：改前失败、改后通过。
  - 改后再量 `after.json`，与 `before.json` 完全相同；短标题聚焦时焦点框与改前相同。
  - 改坏两次（`::after` 的选择器分别去掉 `.titleLink`、`.pageStep`），对应用例失败；输出存 `.superpowers/`；改回后重新构建、通过。
  - `node .superpowers/slim/list.cjs`：文章页仍为 148988，不变大。
  - `pnpm --dir apps/web exec vitest run src/styles --maxWorkers=2`、`pnpm --dir apps/web typecheck`、`pnpm --dir apps/web lint`。

## Review Focus

- `::after` 不能盖住同项的署名、标签、页码，也不能在 320px 造成横向滚动。
- 两行以上的长标题：点击范围仍等于盒子，不多不少。
- 用例必须在去掉任一选择器时失败。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 1 |
