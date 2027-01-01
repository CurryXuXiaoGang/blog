# Implementation Plan: fix-message-table-checks

Spec: openspec/changes/fix-message-table-checks/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 字表少写一种语言、英文里误填中文、留空，检查都会失败。

## Global Constraints

- 不改任何一句文字。证明时的改坏都要还原，提交前用 `git diff` 确认。
- 注释只写「为什么」，英文、短；禁止 `any`（arch.md §4）。
- 本机只跑下面写的测试文件，一次一份，`--maxWorkers=2`；全量由 CI 跑。
- 「有中文」用现有同类测试的同一个式子：`/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/`。

## Tasks

### Task 1: readMessages.ts 的类型

- OpenSpec tasks: 1.1
- Files: Modify `apps/web/src/features/post-reactions/readMessages.ts`
- Interfaces: `const zh`、`type ReadKey = keyof typeof zh`、`const en: Record<ReadKey, string>`、`export const readText = { zh, en }`；用它的文件不改。
- RED: 只在 `en` 里临时加一句（如 `extra: 'Extra'`），`pnpm --dir apps/web run typecheck` 现在通过。记下来。
- GREEN: 改成上面的写法；同样加一句，typecheck 失败；只在 `zh` 里加一句也失败；还原后通过。
- Verify: `pnpm --dir apps/web run typecheck`；`vitest run src/features/post-reactions/messages.test.ts`
- Commit: `fix(web): fail the type check when a reading message lacks one language`

### Task 2: 四份表的整表测试

- OpenSpec tasks: 1.2
- Files:
  - Create: `apps/web/src/lib/i18n/messages.test.ts`、`apps/web/src/app/subscribe/messages.test.ts`、`apps/web/src/features/reader-data/messages.test.ts`、`apps/web/src/lib/page-descriptions.test.ts`
  - Modify: `apps/web/src/lib/page-descriptions.ts`（导出 `descriptions`）
- Interfaces: 每个测试 `it.each(keys)('<名> / %s：英文里没有中文，两边都不是空的', …)`，断言 `en[key]` 不含中文、`zh[key].trim()` 与 `en[key].trim()` 不是空串。`messages.ts` 的 `otherLanguage` 单独断言 `en` 恰好是 `中文`、`zh` 恰好是 `English`。
- RED: 每份表各做两次改坏：英文一格填中文、中文一格留空。选现有测试不会逐字比对的 key（`reader-data` 选页面测试碰不到的那几句）；先跑现有相关测试和 typecheck，记下它放过了哪几个。已经被别的测试抓到的如实写。
- GREEN: 加测试后，同样的改坏都失败并指出 key；还原后通过。
- Verify: 四个新测试文件；`src/features/reader-data/DataSection.test.tsx`；typecheck、lint、format:check
- Commit: `test(web): fail when an English message holds Chinese or a message is empty`

### Task 3: 集中检查，名单对得上（独立复查以后补）

- OpenSpec tasks: 1.3、1.4
- Files: Create `apps/web/src/message-tables.test.ts`；Delete Task 2 新建的四个测试文件；Modify `post-authoring/messages.test.ts`、`post-reactions/messages.test.ts`（删掉重复的检查，别的不动）
- RED: 三份表各留空一句英文、一句中文，名单里多登记一份不存在的文件：typecheck 与现有测试都通过。
- GREEN: 新测试在同样的改坏下失败，说出文件和 key；还原后通过。
- Verify: 新测试、`lint-rules.test.ts`、三处字表的测试；typecheck、lint、format:check
- Commit: `test(web): check every message table in one place and miss none`

## Review Focus

- 例外只有 `otherLanguage` 一个，且断言了它的值。
- 测试遍历的是整张表，不是手写的 key 列表。
- 改坏的都还原了，字表内容与合并前逐字相同。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 2（测试文件后来由 Task 3 换掉） |
| 1.3、1.4 | Task 3 |
