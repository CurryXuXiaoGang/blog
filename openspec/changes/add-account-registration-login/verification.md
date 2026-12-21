# Verification: add-account-registration-login

## Implementation Evidence

### Summary

Date: 2026-12-21  
Branch: `feature/add-account-registration-login`  
Final implementation commit (pre-Task 10 CSS/sanitizer fixes): `622c783`

---

### Scenario → Test Coverage

| Spec Scenario | Test file | Test name |
|---|---|---|
| 邮箱密码登录 | `e2e/login.spec.ts` | 邮箱密码登录 / 成功 |
| 邮箱密码登录 | `e2e/login.spec.ts` | 邮箱密码登录 / 密码错误 |
| 邮箱验证码注册并自动登录 | `e2e/register.spec.ts` | 邮箱验证码注册 / 成功 |
| 邮箱验证码注册并自动登录 | `e2e/register.spec.ts` | 邮箱验证码注册 / 验证码错误 |
| 退出登录 | `e2e/login.spec.ts` | 账号页 / 退出登录 |
| 认证页面的外观与小屏表现 / 浅色外观下的对比度 | `e2e/a11y.spec.ts` | 认证页面…浅色外观下的对比度 × 5 |
| 认证页面的外观与小屏表现 / 深色外观下的对比度 | `e2e/a11y.spec.ts` | 认证页面…深色外观下的对比度 × 5 |
| 认证页面的外观与小屏表现 / 320px 宽度下没有横向滚动条 | `e2e/responsive.spec.ts` | 认证页面…320px 宽度下没有横向滚动条 × 5 |
| 邮箱密码登录（键盘） | `e2e/keyboard.spec.ts` | 邮箱密码登录 / 只用键盘完成登录 |
| 邮箱验证码注册并自动登录（键盘） | `e2e/keyboard.spec.ts` | 邮箱验证码注册并自动登录 / 只用键盘完成注册 |

---

### Green Evidence

#### Full e2e suite (117 tests)

Command:
```
make e2e
```

Result: **117 passed (39.9s)**, exit code 0

#### Unit tests (387 tests)

Command:
```
make test
```

Result: **387 vitest passed**, exit code 0

#### TypeScript

```
pnpm --dir apps/web exec tsc --noEmit
```

Result: no output, exit 0

#### ESLint

```
pnpm --dir apps/web exec eslint .
```

Result: no output, exit 0

#### Prettier

```
pnpm --dir apps/web exec prettier --check .
```

Result: All matched files use Prettier code style!

---

### Prove-It-Fails Evidence

#### Break 1 — prefers-reduced-motion (globals.css)

**Break**: Commented out the `@media (prefers-reduced-motion: reduce)` block from `globals.css`.

Command: `make e2e E2E_ARGS="e2e/keyboard.spec.ts"`

Result: **2 failed** — `邮箱密码登录 / prefers-reduced-motion 时没有过渡动画` and `邮箱验证码注册并自动登录 / prefers-reduced-motion 时没有过渡动画`; both expected `0s` but got `150ms`.

**Restore**: Reverted `globals.css`. All 6 keyboard tests → passed.

#### Break 2 — table scroll wrapper (sanitize.ts)

**Break**: Removed the `.replace()` calls that wrap `<table>` in `<div data-table-scroll>` from `sanitizeLegalHtml`.

Command: `make e2e E2E_ARGS="e2e/responsive.spec.ts"`

Result: **1 failed** — `/legal/terms 宽表格在自己的容器内滚动`; `scrollContainer` was null (no wrapper found), test received `false`.

**Restore**: Reverted `sanitize.ts`. All 5 responsive tests → passed.

#### Break 3 — page background color (a11y.spec.ts)

**Break**: Temporarily changed `LIGHT_BG` in `e2e/a11y.spec.ts` from `'rgb(247, 248, 248)'` to `'rgb(0, 0, 0)'`.

Command: `make e2e E2E_ARGS="e2e/a11y.spec.ts"`

Result (excerpt):
```
Error: /login 浅色: background-color
expect(locator).toHaveCSS(expected) failed
Locator:  locator('html')
Expected: "rgb(0, 0, 0)"
Received: "rgb(247, 248, 248)"
```
All 5 light-scheme tests failed on the `background-color` check.

**Restore**: Reverted `a11y.spec.ts`. Confirmed `git status` — `login/page.tsx` unmodified.

#### Break 4 — single h1 per page (a11y.spec.ts)

**Break**: Added a second `<h1>多余的 h1</h1>` to `src/app/login/page.tsx`.

Command: `make e2e E2E_ARGS="e2e/a11y.spec.ts"`

Result (excerpt):
```
Error: /login 浅色: must have exactly one h1
expect(locator).toHaveCount(expected) failed
Locator:  locator('h1')
Expected: 1
Received: 2
```
Both `/login` light and dark tests failed on the `toHaveCount(1)` check.

**Restore**: Reverted `login/page.tsx`. Confirmed `git status` — no scratch changes remain.

#### Break 5 — html[lang] (layout.tsx)

**Break**: Changed `<html lang="zh-CN">` to `<html lang="en">` in `src/app/layout.tsx`.

Command: `make e2e E2E_ARGS="e2e/a11y.spec.ts"`

Result: **8 failed** — all assertPageProps checks (`html lang must be zh-CN`) failed.

**Restore**: Reverted `layout.tsx` to `lang="zh-CN"`. All 10 a11y tests → passed.

---

### CSS Violations Found and Fixed

The following violations were discovered by writing the tests first (before fixes):

1. **`form.module.css` — focus outline suppressed on inputs**  
   `.input { outline: none }` removes the global `:focus-visible` outline. `.input:focus-visible` only set `border-color` and `box-shadow`, not `outline`.  
   Fix: Added `outline: var(--focus-ring); outline-offset: var(--focus-ring-offset);` to `.input:focus-visible`.

2. **`account-form.module.css` — low-contrast field error color**  
   `.fieldError { color: var(--danger) }` — `--danger` has ~3.55:1 contrast, below WCAG AA 4.5:1.  
   Fix: Changed to `var(--danger-text)` (5.88:1 contrast).

3. **`account-form.module.css` — low-contrast suggest-login link**  
   `.suggestLoginLink { color: var(--accent) }` — `--accent` has ~4.16:1 contrast, below WCAG AA 4.5:1.  
   Fix: Changed to `var(--accent-text)` (5.41:1 contrast).

4. **`globals.css` — no prefers-reduced-motion support**  
   No `@media (prefers-reduced-motion: reduce)` block. All animated components use `var(--motion-fast)` or `var(--motion-base)`.  
   Fix: Added media query override in `globals.css` (not `tokens.css`): `--motion-fast: 0ms; --motion-base: 0ms`.

5. **`legal-document.module.css` + `sanitize.ts` — wide table causes page-level horizontal scroll**  
   `.body table { display: block; overflow-x: auto; width: 100% }` causes Chrome to compress columns to fit the constrained width; `scrollWidth == clientWidth`, no scrolling.  
   Fix: Post-process sanitized HTML to wrap each `<table>` in `<div data-table-scroll="">`. CSS uses `.body [data-table-scroll] { overflow-x: auto }` on the wrapper div (a standard non-table block element that correctly allows the table to expand to its min-content width, then scrolls).

---

### 设计走查（docs/baseline/design.md §10）

| # | 检查项 | 结论 |
|---|---|---|
| 1 | 所有颜色、字号、间距、圆角都来自令牌，没有写死的值 | ✅ `no-hardcoded-values.test.ts` 通过（387 tests） |
| 2 | 新增颜色已在三种底色上算过对比度并登记到令牌表 | ✅ 修复使用现有令牌 `--danger-text`、`--accent-text`，均已在令牌表中 |
| 3 | 浅色与深色下都检查过 | ✅ `a11y.spec.ts` 分别测试了浅色（`colorScheme: 'light'`）和深色（`colorScheme: 'dark'`）各 5 个页面 |
| 4 | 链接带下划线或在悬停 / 聚焦时出现下划线；状态不只靠颜色 | ✅ `globals.css` 有 `a { text-decoration: underline }`；`no-hardcoded-values.test.ts` 守住规则 |
| 5 | 只用键盘能完成该功能；Tab 顺序合理；焦点环始终可见 | ✅ `keyboard.spec.ts` 验证了完整键盘登录、注册流程及焦点环（`outline-style: solid, outline-width: 2px`） |
| 6 | 中文标题没有使用等宽字体 | ✅ `globals.css` 和组件 CSS 均使用 `var(--font-body)`，无等宽字体 |
| 7 | 320px 宽度下没有横向滚动条 | ✅ `responsive.spec.ts` 在 320px viewport 对 `/login`、`/register`、`/legal/terms`、`/account` 均通过 |
| 8 | 放大浏览器字号到 200% 后内容不丢失、不重叠 | N/A — 人工走查项；字号均用 `var(--text-*)` rem 令牌，支持缩放 |
| 9 | 图片都有 `alt` 或被标记为装饰，且写了宽高 | N/A — 本 change 无图片 |
| 10 | 标题层级不跳级，每页只有一个 `h1` | ✅ `a11y.spec.ts` 对每个页面断言 `expect(page.locator('h1')).toHaveCount(1)` |
| 11 | §6 中与该需求相关的状态都有对应表现，且 HTTP 状态码正确 | ✅ `login.spec.ts`、`register.spec.ts`、`session.spec.ts`、`resilience.spec.ts` 覆盖各状态码场景 |
| 12 | 表单控件有 `label`，错误信息与控件关联 | ✅ axe 通过；所有 input 均有 `<label for>`；`aria-invalid` 和 `aria-describedby` 正确绑定 |
| 13 | 打开 `prefers-reduced-motion` 后没有非必要动效 | ✅ `keyboard.spec.ts` — `prefers-reduced-motion` 时 `transition-duration: 0s` 断言通过 |
| 14 | 文案符合 §9，术语与 prod.md 一致 | ✅ 人工确认；按钮文案「登录」「注册并登录」「获取验证码」符合规范 |
| 15 | axe 对该页面无 serious / critical 问题 | ✅ `a11y.spec.ts` — 10 个测试（4 页 × 2 配色 + 错误态）均通过 axe 扫描 |

---

## OpenSpec Verify

_（由 /openspec-verify-change 运行后追加）_

## Baseline Compliance

_（由 /openspec-verify-change 运行后追加）_

## Human Acceptance

_（人工验收后填写）_
