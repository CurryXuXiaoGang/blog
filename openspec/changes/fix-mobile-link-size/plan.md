# 页眉页脚链接点击范围 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development。步骤用复选框跟踪。

Spec: openspec/changes/fix-mobile-link-size/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 「首页」「账号」「用户协议」「隐私政策」的点击范围 ≥ 44×44，样子基本不变。

**Architecture:** 全局类 `tap-target` 用居中的透明 `::after` 扩大命中区域；链接盒子不变。

**Tech Stack:** Next.js 16、CSS Modules、Playwright。

## Global Constraints

- 「组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。」（docs/baseline/design.md §2.1）
- 「可点击元素至少 24 × 24 CSS px（WCAG 要求），移动端按 44 × 44 设计。」（docs/baseline/design.md §7）
- 「最小支持宽度 320px：不出现横向滚动条」（docs/baseline/design.md §8）
- 「绿灯 = `make check` 通过。」（docs/baseline/arch.md §2）
- e2e 从不点击进入外部站点（`e2e/header.spec.ts`、`e2e/footer.spec.ts` 的既有约定）。

## Review Focus

- 扩大区域里真的能点进去（不只是命中测试）→ Task 1 点击用例
- 320px 宽度出现横向滚动 → Task 1、2
- 大字号换行后上下两个范围重叠 → Task 2
- 扩大区域盖住页眉页脚以外的内容 → design.md D1：只伸进 16px 内边距，Task 1、2 量页眉页脚高度
- 手机横屏（宽度 > 640px）→ Task 1 加一个 844×390 视口

## Tasks

### Task 1: 页眉链接

- OpenSpec tasks: 1.1
- Proves: site-shell / 页眉链接的点击范围 / 手机宽度下页眉链接的点击范围、页眉外观不变
- Files:
  - Create: `apps/web/e2e/tap-target.spec.ts`
  - Modify: `apps/web/src/styles/tokens.css`（Layout 段）、`apps/web/src/app/globals.css`、`apps/web/src/components/SiteHeader.tsx`、`apps/web/src/components/SiteHeader.module.css`
- Interfaces:
  - Produces: 全局类 `tap-target`；令牌 `--tap-target`；测试辅助 `expectTapTarget(page, link)`
- RED: 测试文件里写 `expectTapTarget(page: Page, link: Locator)`：`link.scrollIntoViewIfNeeded()`，取 `boundingBox()` 中心 (cx, cy)；在 cx、cy 各偏移 {-21.5, 0, 21.5} 的 9 个点上用 `document.elementFromPoint` 断言 `closest('a')` 是该链接；再从中心向四个方向每次 0.25px 量出命中的宽高，断言都 ≥ 43.5，并 `console.log` 量到的值。用例名以 Scenario 名开头：
  - 「手机宽度下页眉链接的点击范围」：视口 390×844、320×640、844×390，对「首页」「账号」调用 `expectTapTarget`
  - 「页眉外观不变」：390×844；页眉（`banner`）高 57；两链接盒子高 24；`账号.x - (首页.x + 首页.width) === 20`；`scrollWidth <= clientWidth`
  - 「手机宽度下页眉链接的点击范围 / 扩大区域里点击生效」：390×844 打开 `/no-such-page`，在「首页」中心上方 18px 处 `page.mouse.click`，断言 URL 路径变为 `/`
  - 预期失败：实现前点击范围约 26×24，间距 16
- GREEN:
  - `tokens.css`: `--tap-target: 44px;`
  - `globals.css`: `.tap-target { position: relative }`；`.tap-target::after { content: ''; position: absolute; top: 50%; left: 50%; width: 100%; height: 100%; min-width: var(--tap-target); min-height: var(--tap-target); transform: translate(-50%, -50%) }`
  - `SiteHeader.tsx`: 两个导航链接 className 追加 `tap-target`
  - `SiteHeader.module.css`: `.nav` 的 `gap` 改 `var(--space-5)`
- Verify: `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e E2E_ARGS="e2e/tap-target.spec.ts"` 全部通过；提交 `fix: give the header links a 44px tap area`

### Task 2: 页脚链接

- OpenSpec tasks: 1.2
- Proves: site-shell / 页脚链接的点击范围 / 三个 Scenario
- Files:
  - Modify: `apps/web/e2e/tap-target.spec.ts`、`apps/web/src/components/SiteFooter.tsx`、`apps/web/src/components/SiteFooter.module.css`
- Interfaces:
  - Consumes: 全局类 `tap-target`、`expectTapTarget(page, link)`
- RED:
  - 「手机宽度下页脚链接的点击范围」：390×844、320×640，两链接调用 `expectTapTarget`
  - 「页脚链接换行时范围不重叠」：320×640，`addStyleTag('html { font-size: 48px; }')`；先断言两链接 y 不同（确实换行），再各调用 `expectTapTarget`；`scrollWidth <= clientWidth` 只针对页脚元素
  - 「页脚外观不变」：390×844；页脚（`contentinfo`）高 57；链接盒子高 24（此条实现前后都应通过，是回归守卫）
- GREEN: 两个链接 className 追加 `tap-target`；`.inner` 增加 `row-gap: var(--space-5)`
- Verify: 同 Task 1 命令全部通过；提交 `fix: give the footer links a 44px tap area`

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 2 |
