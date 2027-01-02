# Implementation Plan: refactor-article-scripts

Spec: openspec/changes/refactor-article-scripts/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints

- 「所有后端调用经 `lib/` 里**生成的**接口客户端，不在组件里散落 `fetch`。」（arch.md §3）
- 「`strict` 打开；禁止 `any`」「注释只写「为什么」，不解释「是什么」。」（arch.md §4；注释用英文、短）
- 「文章页首屏 JS（gzip，含框架） | ≤ 150 KB」（arch.md §6），上限与量法不改
- 「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称。」（arch.md §5）
- 业务代码只改 `apps/web/src/features/post-views/ViewCount.tsx`；不加依赖、不升级框架
- `make check` 与整套端到端由 PR 的 CI 跑（arch.md §2）；本机不跑 `make e2e`、`make check`；Vitest 加 `--maxWorkers=2`

## Tasks

### Task 1: 看满 5 秒时才下载接口客户端

- OpenSpec tasks: 1.1、1.2
- Proves: post-views / 停留后计一次阅读 / 停留满 5 秒、不足 5 秒或页面不可见、计数失败
- Files:
  - Modify: `apps/web/src/features/post-views/ViewCount.tsx`
  - Modify: `apps/web/src/features/post-views/ViewCount.test.tsx`
  - Create: `apps/web/src/features/post-views/ViewCount.late.test.tsx`（晚到和失败要用 `vi.doMock`，不能与静态 mock 同文件）
  - Modify: `apps/web/e2e/post-views.spec.ts`
- Interfaces: `ViewCount({ slug, views })` 与 `countPostView({ path: { slug } })` 不变。
- RED:
  - 现有文件：加 `const settle = () => act(() => vi.dynamicImportSettled())`，每一处 `not.toHaveBeenCalled` 前 `await settle()`；计数的正向断言前同样等。断言本身不放宽。
  - 新文件：每例 `vi.resetModules()` 后 `vi.doMock('@/lib/api-client', factory)`，`ViewCount` 与 `LanguageProvider` 都在其后动态导入；`asked` 记 factory 被调用次数，`count` 是假的 `countPostView`。用例：
    - `停留后计一次阅读 / 停留满 5 秒：到时才下载`：4999ms 时 `asked === 0`；再 1ms 后 `count` 以 `{ path: { slug: 'a' } }` 调用一次。
    - `停留后计一次阅读 / 停留满 5 秒：下载途中隐藏再显示、再过 60 秒，仍只一次`：factory 等一个手动放行的 Promise；放行前 `count` 未被调用；放行后 `count` 一次、`asked === 1`。
    - `停留后计一次阅读 / 计数失败：客户端没下到，数字照旧、不重试`：factory 抛错；监听 `process` 的 `unhandledRejection`，结束时为空；60 秒加隐藏显示后 `asked === 1`、`count` 未调用，`1,234` 与 `阅读 1,234` 仍在。
  - e2e `停留后计一次阅读 / 停留满 5 秒：首屏不带接口客户端`：取 `/posts/a/` 的 HTML，`<script src>` 列出的文件（跳过 `nomodule`，算法同 post-quality.spec.ts）逐个取回，正文都不含 `/api/v1/admin/posts`；打开页面后 3 秒时没有 POST，计数回 204 后再等一会，POST 仍只有一个。
  - e2e `停留后计一次阅读 / 计数失败：客户端没下到，页面照旧`：`page.route` 对 `**/_next/static/**/*.js` 取回正文，不在 HTML 首屏名单里且含上述标记才 `abort()`；点赞按钮的脚本也会被拦，栏旁出现「暂时读不出来」是应有的，用例里写一句；等 7 秒；断言确实拦到过、`pageerror` 为空、POST 为空、`阅读 10` 与 `一段正文。` 可见、除文本以 `Failed to load resource` 开头的那行（浏览器自己写的）外没有 `console` error。
  - 预期：改前 Vitest 新用例失败（客户端随组件一起加载），e2e「首屏不带」失败。
- GREEN: effect 里的回调改为 `import('@/lib/api-client').then(({ countPostView }) => countPostView({ path: { slug } })).catch(() => {})`，删掉静态导入；注释写为什么晚下载。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/features/post-views --maxWorkers=2` → 全过
  - 临时把 `READ_MS` 改成 `1000` 再跑 → 「没有计数」的各用例失败；改回后全过
  - `API_INTERNAL_URL=http://127.0.0.1:8417 pnpm --dir apps/web build`，`sh .superpowers/t4/measure.sh post-views` → 除依赖 `/stats` 的旧用例外全过
  - 点赞开、关各量一次第 5 秒下载的文件（gzip 字节），并看点赞按钮的文件里有没有同一份；记进 design 的 Risks 与 verification.md
  - `node .superpowers/slim/list.cjs` → `/posts/p1/` 约 148990；`node .superpowers/slim/later.cjs` → 5 秒后一个脚本加一个 POST
  - `pnpm --dir apps/web typecheck`、`lint` → 无错误

### Task 2: 页面不变的守卫

- OpenSpec tasks: 2.1、2.2
- Proves: post-views / 文章页显示阅读量 / 关掉脚本、换语言
- Files:
  - Modify: `apps/web/e2e/post-views.spec.ts`
  - Create: `openspec/changes/refactor-article-scripts/verification.md`
- Interfaces: 无。
- RED: 这两条守的是现有行为，改动前后都应通过：
  - `文章页显示阅读量 / 关掉脚本也看得到`：`javaScriptEnabled: false`，`阅读 1,234` 与正文可见。
  - `文章页显示阅读量 / 中英两种：点语言按钮立刻换`：在 `window` 上做记号，点 `English` 出现 `1,234 views`，点 `中文` 回到 `阅读 1,234`，记号还在（没有重新载入）。
  - 看得到失败的办法：临时把种子数改成别的值跑一次，两条都失败，再改回。
- GREEN: 无业务代码。
- Verify: `sh .superpowers/t4/measure.sh post-views` → 两条通过；verification.md 记命令、结果、提交号、先失败后通过的输出、首屏字节改前改后，端到端写「由 PR 的 CI 跑，待补」。

## Review Focus

1. 站内换页时下载还没到：照计一次（design D4），无报错。
2. 发布后旧页面找不到旧文件：同「没下到」，Task 1 覆盖。
3. 别的首屏组件以后静态导入客户端：Task 1 的「首屏不带」守着。
4. 下载成功但发送时断网：同一个 `catch`，不重试；现有「计数失败」用例覆盖状态码一类。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 1 |
| 2.1 | Task 2 |
| 2.2 | Task 2 |
