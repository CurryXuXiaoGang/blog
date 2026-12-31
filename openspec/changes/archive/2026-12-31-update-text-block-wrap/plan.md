# text 代码块自动换行 Implementation Plan

Spec: openspec/changes/update-text-block-wrap/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 语言标注为 `text` 的代码块换行显示，其他不变。

**Architecture:** `CodeBlock` 按语言名给 `pre` 加类并省去 `tabIndex`；一条 CSS 规则负责换行。渲染管线与复制逻辑不动。

**Tech Stack:** Next.js、CSS Modules、Vitest、Playwright。

## Global Constraints

- arch.md §2：绿灯 = `make check`。本 change 用 `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check`；e2e 只跑受影响的文件，用同一把锁。完整 `make e2e` 由 GitHub 在 PR 上跑。
- arch.md §4：「`strict` 打开；禁止 `any`」「注释只写「为什么」，不解释「是什么」。」
- arch.md §5：「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称。」
- sdd-standard §4：先写失败测试并确认按预期失败，再写最小实现。
- design.md §7：「自动化检查：关键页面 axe 无 serious / critical 问题」。§8：「最小支持宽度 320px：不出现横向滚动条」。
- 不加依赖；不减少、不放宽现有检查，不改测试里的上限；现有「长行在块内横向滚动」测试不改。

## Tasks

### Task 1: text 代码块换行
- OpenSpec tasks: 1.1、1.2
- Proves: post-reading / 代码高亮与复制 / text 代码块换行
- Files:
  - Modify: `apps/web/src/features/post-reading/CodeBlock.tsx`、`post.module.css`（`.codeBlock pre` 之后）
  - Test: `apps/web/src/features/post-reading/renderMarkdown.test.tsx`、`apps/web/e2e/post-reading.spec.ts`、`apps/web/e2e/write-preview.spec.ts`
  - Modify: `docs/baseline/design.md` §5「代码块」行
- Interfaces: `CodeBlock` 的 props 不变；`language === 'text'`（区分大小写）时 `pre` 带 `styles.wrap` 且没有 `tabindex`，否则与现在相同。
- RED（测试名都含「代码高亮与复制 / text 代码块换行」）：
  - 单元（`renderPost`）：`text` 围栏块与手写 `<pre><code class="language-text">` 的 `pre` 没有 `tabindex`，仍有 `role="group"`、`aria-label`、`lang`；未标语言、`bash`、`js`、`plaintext`、`txt`、`Text` 的 `pre` 为 `tabindex="0"`。预期失败：`text` 块有 `tabindex="0"`。
  - e2e 共用正文 `TEXT`：一句长中文、一句长英文（各 200 字符以上）、`https://example.com/` 加 200 个 `a`、一行以 4 个空格开头、两个连续空行。
  - `post-reading.spec.ts`，390 与 320 宽各一次：`text` 块 `white-space: pre-wrap`，`scrollWidth <= clientWidth`，页面无横向滚动，没有 `tabindex`；同页未标语言、`bash`、`js` 三个长行块 `white-space: pre`、`scrollWidth > clientWidth`、`tabindex="0"`。预期失败：`white-space` 是 `pre`。
  - 同文件（剪贴板权限）：点该块的「复制」，剪贴板 `toBe(TEXT)`。另一条：清空剪贴板，`getSelection().selectAllChildren(pre)` 后按 `ControlOrMeta+c`，剪贴板 `.replace(/\n$/, '')` `toBe(TEXT)`。两条是守护测试，改前改后都应通过。
  - 同文件，`light` 与 `dark`、320 宽：页面含 `text` 与 `bash` 块，`new AxeBuilder({ page }).analyze()` 的 serious / critical 为 `[]`。守护测试，改前应通过。
  - `write-preview.spec.ts`，390 与 320 宽：`write(page, …)` 后点「预览」，`text` 块 `scrollWidth <= clientWidth`、页面无横向滚动。预期失败：`scrollWidth > clientWidth`。
- GREEN:
  - `CodeBlock.tsx`：`const wrap = language === 'text'`；`className={wrap ? styles.wrap : undefined}`、`tabIndex={wrap ? undefined : 0}`；更新那行注释。
  - `post.module.css`：`.codeBlock pre.wrap { white-space: pre-wrap; overflow-wrap: anywhere; }`
  - 基线行「代码块」的要点改为 design D4 引的那句文字。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/features/post-reading` → 全部通过
  - `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e E2E_ARGS="post-reading.spec.ts write-preview.spec.ts post-quality.spec.ts keyboard.spec.ts"` → 全部通过
  - `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` → 退出 0
- Commit: `feat: wrap code blocks marked as text`；基线单独 `docs: let text code blocks wrap in the design baseline`

## Review Focus

1. `text` 块里行首空格与连续空行：换行后仍保留 —— 由 Task 1 的选中复制用例证明。
2. 不含空格的超长串（网址）：断开而不撑宽 —— 由 Task 1 的 320 宽用例证明。
3. `plaintext`、`txt`、`Text`：不受影响 —— 由 Task 1 的单元测试证明。
4. 手写 HTML 的 `language-text` 块：同样换行 —— 由 Task 1 的单元测试证明。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 1 |
