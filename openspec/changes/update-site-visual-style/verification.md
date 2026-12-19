# Verification: update-site-visual-style

## Implementation Evidence

记录时间：2026-12-20 01:59（+08:00）｜分支 `feature/update-site-visual-style`｜实现提交的最后一个：`8caebaf`｜G1 批准提交：`ba8b650`（`docs(spec): approve update-site-visual-style`，owner 2026-12-19）｜执行方式：superpowers:subagent-driven-development，每个 Task 一个实现子 Agent 加一轮任务评审，终审一次。

### 提交与评审

| Task | tasks.md | 提交 | 评审结果 |
|---|---|---|---|
| 1 基线 design.md 与 prod.md | 1.1、1.2 | `2322d9c` | 通过 |
| 2 `readTokens` 支持深色 | 2.1 | `eddc50b`、`adf177d`（修：深色块须在 media 块的花括号内定位） | 修 1 轮后通过 |
| 3 令牌与对比度契约 | 2.2、2.3 | `811a227` | 通过 |
| 4 外观跟随系统 | 3.1 | `f895522` | 通过 |
| 5 页眉配色与令牌引用检查 | 3.2、3.3 | `e1d3291`、`4dea762`（修：`var(--x, 回退值)` 也要识别） | 修 1 轮后通过 |
| 6 首页对比度 | 3.4 | `577c8ee` | 通过 |
| 7 键盘焦点可见 | 4.1 | `ae1d7a0` | 通过 |
| 8 链接可辨识 | 4.2 | `b2dbe61` | 通过 |
| 9 无阴影渐变与字号字体 | 5.1、5.2 | `c5e596c`、`8caebaf`（终审修正：段落定位改 `main p`，跳到正文补 `outline-style`） | 通过；终审：Critical 无，Important 2 条（已修，再审通过），Minor 7 条全部 leave |

### 命令与结果（HEAD `8caebaf`）

| 命令 | 结果 |
|---|---|
| `POSTGRES_PORT=5433 make check` | 退出码 0：api-contract「Contract check PASSED」；ruff check「All checks passed!」、ruff format「95 files already formatted」；eslint 与 prettier「All matched files use Prettier code style!」；mypy「no issues found in 95 source files」；tsc 无输出；pytest「237 passed in 46.13s」；vitest「Test Files 7 passed (7)，Tests 33 passed (33)」；`next build` 成功；`docker build` 成功 |
| `make e2e` | 退出码 0：「30 passed (5.1s)」，其中既有 `smoke.spec.ts` 8 个（含首页状态码、单个 h1、lang、跳到正文、320px 无横向滚动、axe、compose 栈 2 个），新增 `site-shell.spec.ts` 22 个 |
| `.sdd/bin/openspec instructions apply --change update-site-visual-style --json` | `state: all_done`，13/13 |
| tokens 核对：对 design.md D5 的 33 个 hex 值逐个 `grep -qiF` 到 `apps/web/src/styles/tokens.css`，并 `grep -qF` 到 `docs/baseline/design.md` | 无任何 MISSING 输出 |
| `grep -rnE "x-ai\|GeistMono\|font-display" apps/web/src apps/web/e2e docs/baseline` | 只命中 `tokens.test.ts` 里三条「不应存在」断言（第 247、296、314 行）；`tokens.css` 与 `docs/baseline` 无命中 |
| `grep -rnE "transition\|animation" apps/web/src --include="*.css"` | 无命中（没有新增动效，不涉及 `prefers-reduced-motion`） |
| `git diff --stat main...HEAD` | 只涉及 `docs/baseline/design.md`、`docs/baseline/prod.md`（1 行）、`apps/web/src/styles/`、`apps/web/src/app/globals.css`、`apps/web/src/components/SiteHeader.module.css`、`apps/web/e2e/site-shell.spec.ts` 与本 change 目录；`package.json`、`pnpm-lock.yaml` 无改动，没有碰 mysecretary、arch.md、README.md、其他 change |

### TDD 证据摘要

红绿输出的完整原文在各 Task 的实现报告里（`.superpowers/sdd/plan/task-N-report.md`，不入库），这里记摘要：

- Task 2：新增 `readTokens：深色是浅色被深色块覆盖后的结果` 先红（`expected { a: '1', b: '2' } to deeply equal { a: '1', b: '3', … }`），实现后 15 个通过；修复轮先加 `readTokens：深色块里没有 :root 时不读它后面的 :root` 红（`expected { a: '1', z: '9' } to deeply equal { a: '1' }`），修后 16 个通过。
- Task 3：重写测试后 20 个中 7 个失败（旧 tokens.css 缺新令牌、取值旧、无深色块），重写 tokens.css 后 20 个全过；对比度计算复现了 design.md D5 的最差值（浅色 `muted` 在 `surface-warm` 上 4.534，`accent-on` 在 `accent` 上 4.517）。
- Task 4：先写 5 个用例，`color-scheme` 的两条断言红（`normal`），加 `color-scheme: light dark` 后 5 个过；变异检查：页眉加 `<button>深色</button>` 后「没有手动切换入口」变红，已还原。
- Task 5：静态用例红（`样式引用的令牌都已定义`：`--font-display` 未定义），页眉两个用例红（背景 `rgba(0, 0, 0, 0)`），改 CSS 后全过；修复轮先加回退值自检红（`expected [ 'y' ] to deeply equal [ 'x', 'p', 'y' ]`）。
- Task 6：两个对比度用例一开始就绿（回归守卫）；变异检查：`p { color: var(--meta) }` 后 2 个红（浅色 1.87:1、深色 3.3:1），已还原。
- Task 7：三个焦点用例一开始就绿；变异检查：`:focus-visible { outline: none }` 后恰好这 3 个红，已还原。
- Task 8：三个链接用例红（正文链接颜色是 `fg`，导航链接静止时就有下划线），改 CSS 后 15 个过；静态用例对真实文件起初就过，规则本身由 4 个自检样例证明。
- Task 9：字号与标题 3 个用例红（`16px` 对 `15px`，`700` 对 `600`、`48px` 对 `38.4px`，根字号缩放 `20px` 对 `18.75px`）；变异检查：`.header` 加 `box-shadow` 后两个无阴影用例红，已还原；改 CSS 后 22 个过。

### Scenario → 测试覆盖表

e2e 指 `apps/web/e2e/site-shell.spec.ts`（Playwright，Chromium，`next start` 跑生产构建）；单元指 `apps/web/src/styles/` 下的 Vitest。

| 需求 / Scenario | 测试 |
|---|---|
| 外观跟随系统偏好 / 系统为浅色时使用浅色配色 | e2e `外观跟随系统偏好__系统为浅色时使用浅色配色` |
| 同 / 系统为深色时使用深色配色 | e2e `外观跟随系统偏好__系统为深色时使用深色配色` |
| 同 / 未设置偏好时使用浅色 | e2e `外观跟随系统偏好__未设置偏好时使用浅色` |
| 同 / 页面打开后偏好改变 | e2e `外观跟随系统偏好__页面打开后偏好改变` |
| 同 / 没有手动切换入口 | e2e `外观跟随系统偏好__没有手动切换入口` |
| 配色取值 / 浅色下的页眉 | e2e `配色取值__浅色下的页眉`；单元 `配色取值：浅色` |
| 同 / 深色下的页眉 | e2e `配色取值__深色下的页眉`；单元 `配色取值：深色` |
| 文字与控件边界对比度 / 浅色首页的文字对比度达标 | e2e `文字与控件边界对比度__浅色首页的文字对比度达标`（axe `color-contrast`） |
| 同 / 深色首页的文字对比度达标 | e2e `文字与控件边界对比度__深色首页的文字对比度达标` |
| 同 / 色板组合的对比度契约 | 单元 `色板组合的对比度契约：light`、`色板组合的对比度契约：dark` |
| 键盘焦点可见 / 浅色下的焦点环 | e2e `键盘焦点可见__浅色下的焦点环` |
| 同 / 深色下的焦点环 | e2e `键盘焦点可见__深色下的焦点环` |
| 同 / 第一次按 Tab 键出现「跳到正文」 | e2e `键盘焦点可见__第一次按 Tab 键出现「跳到正文」` |
| 链接可辨识 / 正文链接始终带下划线 | e2e `链接可辨识__正文链接始终带下划线`；单元 `链接选择器不设 text-decoration: none（设计基线 §5）` |
| 同 / 导航链接悬停时出现下划线 | e2e `链接可辨识__导航链接悬停时出现下划线` |
| 同 / 导航链接键盘聚焦时出现下划线 | e2e `链接可辨识__导航链接键盘聚焦时出现下划线` |
| 层级不靠阴影与渐变 / 浅色首页没有阴影与渐变 | e2e `层级不靠阴影与渐变__浅色首页没有阴影与渐变` |
| 同 / 深色首页没有阴影与渐变 | e2e `层级不靠阴影与渐变__深色首页没有阴影与渐变` |
| 字号、字重与行高 / 界面正文的字号与行高 | e2e `字号、字重与行高__界面正文的字号与行高` |
| 同 / 标题与站名的字号与字体 | e2e `字号、字重与行高__标题与站名的字号与字体` |
| 同 / 字号随根字号缩放 | e2e `字号、字重与行高__字号随根字号缩放`；单元 `字号：text-* 令牌都是 rem` |
| 同 / 不请求字体文件 | e2e `字号、字重与行高__不请求字体文件` |

另有 Review Focus 的补充用例：`外观跟随系统偏好：深色块只改颜色令牌`、`样式引用的令牌都已定义`、`字号、字重与行高__320px 宽放大根字号后无横向滚动`、`readTokens` 的 4 个辅助用例。

### 基线自检（design.md「Baseline Compliance」逐条）

| 条款 | 自检结果 |
|---|---|
| design.md §2.1–§2.5、§3、§4、§5、§10（改基线） | `docs/baseline/design.md` 已按 D1–D17 改写，节号不变；上面的取值核对与残留检查通过；评审（任务评审与终审）逐值核对了 §2.2、§2.3、§2.4 |
| design.md §7、§8 | 焦点环、目标尺寸、动效、320px：e2e 的焦点环三个用例、`首页__320px宽度无横向滚动`、`320px 宽放大根字号后无横向滚动`、axe 通过；没有新增动效 |
| prod.md §3（改基线，1 行） | `git diff --stat` 为 1 行增 1 行删，`grep "主题" docs/baseline/prod.md` 只命中 `site-shell` 一行，含「主题（跟随系统）」 |
| arch.md §1 | 没有新增依赖，`package.json`、`pnpm-lock.yaml` 无改动 |
| arch.md §2 | 绿灯 `make check` 退出码 0；`make e2e` 退出码 0 |
| arch.md §3 | 样式留在 `src/styles/`、`src/app/`、`src/components/`；e2e 在 `apps/web/e2e/`；没有新增目录 |
| arch.md §4 | `tsc --noEmit` 无输出，eslint 与 prettier 通过；没有 `any` |
| arch.md §5 | 令牌与静态检查用 Vitest，外观用 Playwright 加 axe；测试名含需求或场景名（见覆盖表） |
| arch.md §6、§7、§9 | 无新增 JS、字体、请求、输入、依赖；工具链排除目录未改 |

## OpenSpec Verify

<!-- 每次运行 /openspec-verify-change 追加一个小节：时间、commit、是否新上下文、CRITICAL / WARNING / SUGGESTION 逐条与处理结论 -->

## Baseline Compliance

<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 | -->

## Human Acceptance

<!-- 关键功能必填：验收人、时间、步骤、结论 -->

待 owner 验收。可看的材料：`.superpowers/reports/` 下 4 张首页截图（`home-light-1280.png`、`home-dark-1280.png`、`home-light-375.png`、`home-dark-375.png`，生产构建、Playwright Chromium 截取）。人工走查清单（docs/baseline/design.md §10）里需要人眼确认的几项：浏览器字号放大到 200% 后内容不丢失、触摸设备下页眉链接静止无下划线靠位置识别（D9 已确认）、浅色与深色下首页的整体观感。
