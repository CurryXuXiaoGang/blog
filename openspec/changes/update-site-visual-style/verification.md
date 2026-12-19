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

### 第 1 次 verify 之后的修复（2026-12-20）

owner 2026-12-20 在 Orca 要求：警告与建议 ②③ 都修，3 个新令牌与深色 `fg-reading` 接受，再快速 verify 一次（由另一个新会话补跑，本节不是 verify）。修复前 HEAD `e2e266f`；代码修复提交 `fd6996c`，工件与基线改动在随后的 `docs(spec)` 提交。

| 项 | 处理 | 证据 |
|---|---|---|
| WARNING 1（Agent 自定的决定没进 design.md） | design.md 新增 D18–D23（apply 的 6 条决定），来源写「Agent 自定，owner 2026-12-20 接受」；开头说明同步更新 | `grep -nE "^\*\*D(18\|19\|20\|21\|22\|23)" design.md` 6 行 |
| SUGGESTION 1（3 个新令牌与深色 `fg-reading`） | D8、D11、D12 的来源补「人确认（owner 2026-12-20）」，口径为接受，不改回 | design.md D8、D11、D12 |
| SUGGESTION 2（D 编号悬空与过时注释） | 基线 §2.3、§2.5 去掉 D 编号（来源列改为「改动：同名行」）；代码注释改为设计基线章节号；`site-shell.spec.ts` 去掉「Task 5–9」「design.md §16」与 `Scheme`、`PALETTE`、`openHome` 的 `export`；写法记为 D24（Agent 自定，待 owner 过目） | `grep -rnE "\bD[0-9]{1,2}\b" docs/baseline apps/web/src apps/web/e2e` 无输出；`grep -nE "Task 5\|§16\|^export" apps/web/e2e/site-shell.spec.ts` 无输出 |
| SUGGESTION 3（悬停变 `fg` 无断言） | 新增 e2e 用例 `链接可辨识__导航链接悬停时文字变为前景色`（静止 `fg-2`、悬停 `fg`，再切深色读 `fg`）；不新增 Scenario | 见下「TDD」 |

**TDD（SUGGESTION 3）**：先写用例，再把 `SiteHeader.module.css` 的 `.navLink:hover` 临时改为 `color: var(--fg-2)`，`pnpm --dir apps/web build` 后 `pnpm --dir apps/web exec playwright test e2e/site-shell.spec.ts --grep "悬停时文字变为前景色"`：红，`Expected: "rgb(15, 16, 17)"`、`Received: "rgb(91, 96, 104)"`，失败在悬停后的颜色断言。还原为 `var(--fg)`（`git diff --stat -- apps/web/src` 无输出），重新构建后同一命令：「1 passed」。

**命令与结果（HEAD `fd6996c`，工作区只多本文件与 design.md、基线的未提交改动）**：

| 命令 | 结果 |
|---|---|
| `make check`（不加环境变量） | 退出码 0：「Contract check PASSED」；ruff「All checks passed!」「95 files already formatted」；prettier「All matched files use Prettier code style!」；mypy「no issues found in 95 source files」；pytest「237 passed in 48.56s」；vitest「Test Files 7 passed (7)，Tests 33 passed (33)」；`next build`「Compiled successfully」；`docker build`「Successfully built de66d246596a」 |
| `make e2e` | 退出码 0：「Running 31 tests using 2 workers」「31 passed (5.1s)」（原 30 个加新用例；`site-shell.spec.ts` 现为 23 个）；没有端口冲突，未加 `POSTGRES_PORT` |
| `.sdd/bin/openspec validate update-site-visual-style --strict` | 「Change 'update-site-visual-style' is valid」 |
| `.sdd/scripts/check.sh` | 「规格校验全部通过」（Totals: 3 passed，archived 2 passed） |

**对补跑 verify 的提示**：基线 §2.3 取值表的来源列现在是「App」或「改动：…」，与 design.md D5 表（来源列写 D 编号）的来源列不再逐字相同，比对「令牌、浅色、深色」三列即可；其余取值未动（本次没有改 `tokens.css` 的任何值，改的只有注释）。

## OpenSpec Verify

### 第 1 次（2026-12-20 04:38 +08:00）

- commit：HEAD `6e113e1`（实现最后提交 `8caebaf`，证据提交 `6e113e1`），工作区干净。
- 新上下文：是。verify 由派发的独立会话执行，没有参与规划与实现；未采信实现报告的自述，下表命令均为本次重跑。
- 结论：**CRITICAL 0，WARNING 1，SUGGESTION 3**。没有 CRITICAL，WARNING 1 条待 owner 在 G2 处理或写明理由；人工验收项（见末尾）不在自动检查范围内，未验证。

#### 本次重跑的命令与结果

| 命令 | 结果 |
|---|---|
| `POSTGRES_PORT=5433 make check` | 退出码 0：「Contract check PASSED」；ruff「All checks passed!」「95 files already formatted」；prettier「All matched files use Prettier code style!」；mypy「no issues found in 95 source files」；pytest「237 passed in 46.95s」；vitest「Test Files 7 passed (7)，Tests 33 passed (33)」；`next build`「Compiled successfully」；`docker build`「Successfully built de66d246596a」 |
| `POSTGRES_PORT=5433 make e2e` | 退出码 0：「Running 30 tests using 2 workers」「30 passed (4.5s)」，其中 `site-shell.spec.ts` 22 个、`smoke.spec.ts` 8 个 |
| `.sdd/bin/openspec validate update-site-visual-style --strict` | 「Change 'update-site-visual-style' is valid」 |
| `.sdd/scripts/check.sh` | 「规格校验全部通过」（active 3 个与 archived 2 个全部 passed） |
| `.sdd/bin/openspec instructions apply --change update-site-visual-style --json` | `progress` 13/13，`state: all_done` |
| 令牌与 App 逐项比对（node 脚本读 `app_theme.dart` 的 `AppColors.light`、`AppColors.dark` 与 `tokens.css`，按基线 §2.2 的对应关系，带透明度的色值把 0x1A、0x29 折成 0.1、0.16） | 「compared=34 diff=0」：17 个令牌 × 浅色与深色，全部与 App 一致 |
| 对比度独立重算（自写 node 脚本，WCAG 2.x 公式，读 `tokens.css` 两套取值，三种底色取最差） | 与 design.md D5 全部一致：浅色 / 深色 `fg` 17.30 / 14.59、`fg-reading` 17.30 / 12.40、`fg-2` 5.75 / 10.63、`muted` 4.53 / 4.78、`accent-text` 5.41 / 5.66、`success-text` 4.98 / 8.07、`warn-text` 6.44 / 9.30、`danger-text` 5.88 / 5.61、`border-input` 3.33 / 3.35、`accent` 4.10 / 5.66、`danger` 3.42 / 5.61；`accent-on` 在 `accent` / `accent-hover` / `accent-active` 上 4.51 / 5.75 / 6.63（浅色）与 6.94 / 8.18 / 9.45（深色）；`*-text` 在 `*-soft` 上与 `fg`、`fg-2`、`accent-text` 在 `accent-soft` 上均 ≥ 4.5 |
| 基线令牌表、design.md D5、`tokens.css` 三方比对（node 脚本） | 基线 §2.3 取值表与 design.md D5 各 22 行逐行相同（「row diffs=0」）；基线表里 33 个不同的 hex 与 8 个 rgba 都在 `tokens.css` 中（missing 0） |
| 构建产物检查：`grep -oE` 读 `apps/web/.next/static/chunks/0eugcb9gid__v.css` | 含 `@media (prefers-color-scheme:dark){:root{--bg:#0f1011;--surface:#191a1b;…`，并含 `color-scheme:light dark`；e2e 在生产构建上用 `emulateMedia` 读计算样式，浅色、深色、未设置偏好、运行中切换四种情形均通过 |
| `grep -rnE "x-ai\|GeistMono\|暗色为默认\|仅暗色\|只做暗色\|add-light-theme"` 全仓（排除 node_modules、.next、.git、.worktrees、.superpowers、archive、.venv） | 只命中 `tokens.test.ts` 里两条「不应存在」断言与本 change 自己的产物；`docs/baseline`、`apps/web/src` 的样式无命中 |
| `grep -rnE "transition\|animation\|@keyframes\|box-shadow\|text-shadow\|gradient" apps/web/src --include="*.css"` | 无命中 |
| `git diff --stat main...HEAD` | 16 个文件：`docs/baseline/design.md`、`docs/baseline/prod.md`（1 行）、`apps/web` 的 3 个样式文件、3 个测试与辅助文件、`e2e/site-shell.spec.ts`、本 change 目录 7 个文件；`package.json`、`pnpm-lock.yaml`、`docs/baseline/arch.md`、`README.md`、mysecretary、其他 change 均无改动 |

#### 评分表

| 维度 | 状态 |
|---|---|
| Completeness | 13/13 tasks 勾选；7 条 ADDED 需求、22 个 Scenario 全部找到实现 |
| Correctness | 7/7 需求有实现；22/22 Scenario 各有至少 1 个自动化测试（e2e 21 个加单元 `色板组合的对比度契约：light`、`色板组合的对比度契约：dark`） |
| Coherence | design.md D1–D17 均被遵循，没有发现与设计相悖的实现；1 条 WARNING 与「决策透明」有关 |

#### 需求实现对照

| 需求 | 实现 | 证明 |
|---|---|---|
| 外观跟随系统偏好 | `tokens.css:106-136`（`@media (prefers-color-scheme: dark)` 里覆盖 `:root`）、`globals.css:12`（`color-scheme: light dark`）；页眉与页面没有任何切换入口 | e2e 5 个用例（`site-shell.spec.ts:48-84`） |
| 配色取值 | `SiteHeader.module.css:3-36`（`surface` 背景、`border` 下边线、站名 `fg`、导航 `fg-2`） | e2e `:88-112`；单元 `配色取值：浅色`、`配色取值：深色` |
| 文字与控件边界对比度 | `tokens.css` 两套取值 | e2e axe `color-contrast` 两个（`:116-128`）；单元 `tokens.test.ts:333-451` |
| 键盘焦点可见 | `globals.css:63-66`、`tokens.css:44-45`、`:134` | e2e 3 个（`:143-175`） |
| 链接可辨识 | `globals.css:51-60`、`SiteHeader.module.css:38-49` | e2e 3 个（`:179-226`）；单元 `no-hardcoded-values.test.ts:145-185` |
| 层级不靠阴影与渐变 | CSS 里没有 shadow、gradient 规则 | e2e 2 个（`:249-259`，遍历全部元素的计算样式） |
| 字号、字重与行高 | `globals.css:20-29`、`SiteHeader.module.css:12-21` | e2e 4 个加 320px 放大根字号 1 个（`:263-318`）；单元 `字号：text-* 令牌都是 rem` |

#### CRITICAL（0）

无。

#### WARNING（1）

1. **apply 阶段 Agent 自定的决定没有写进 design.md 的 Decisions（CLAUDE.md 硬性规则 9）。** apply 报告列了 6 项：令牌文件里 hex 取小写（基线与 D5 用大写，Prettier 会把 CSS 里的 hex 改小写，核对时大小写不敏感）、终审 7 条 Minor 全部不改、终审两处修正并进同一提交、不走合并或建 PR、保留 `.superpowers/sdd/plan/`、G1 前直接用 Edit 改工件。本次 verify 开始前，`grep -rnE "小写|大小写" openspec/changes/update-site-visual-style` 在 design.md 与 verification.md 中无命中（plan.md 只在核对循环里提到「hex 大小写不敏感」，不是决定记录）。其中 hex 小写会让 `tokens.css` 与基线表的写法不同，最需要留档。建议：用 `/openspec-update-change update-site-visual-style` 在 design.md Decisions 补一条「Agent 自定」的 hex 小写，其余几项并入 Open Questions 或本文件；也可以由 owner 在 G2 写明接受的理由。处理结论：**待 owner 决定**（verify 不改规划产物，故未改 design.md）。

#### SUGGESTION（3）

1. **有三项令牌在 App 里没有对应项，与「只有两处例外」的口径要对一下。** App 对应项的 34 个取值全部相同；两处例外与 owner 的说法一致：`border-input`（App 的输入框边框用 `border`，对比度 1.1–1.3）与浅色下的 `accent-text`、`success-text`、`warn-text`、`danger-text`（深色下与 App 原色相同）。另有三项不是「调深」而是 App 没有的新令牌：`accent-hover`、`accent-active`（D12）、`focus-ring`（D8），以及深色 `fg-reading` #E3E6EA（D11，与 App 的 `textPrimary` #F7F8F8 不同，目前没有组件使用它）。design.md 把它们都记为 owner 于 2026-12-19 确认、基线 §2.3 逐项列出，所以不算未批准的偏离。建议 owner 在 G2 确认接受；要严格一致，把深色 `fg-reading` 改回 #F7F8F8 即可，改动只在 `tokens.css`、基线 §2.3 与 `tokens.test.ts`。
2. **注释与基线引用了本 change 内部的编号，归档后会悬空；e2e 文件里还有几处不准确的注释。** `docs/baseline/design.md` 有 17 行含「D6」「D7」之类的编号，代码注释约 22 处（`tokens.css` 13 处、`globals.css` 与 `SiteHeader.module.css` 各 1 处、`site-shell.spec.ts` 4 处、`tokens.test.ts` 3 处）；`site-shell.spec.ts:4`「Task 5–9 import these verbatim」写的是实施过程，`:181` 的「design.md §16」不存在（应是 D16），文件里 `PALETTE`、`openHome`、`Scheme` 加了没人用的 `export`。建议归档前把基线里的编号换成基线自己的小节号或删除，e2e 里这几处顺手改掉（arch.md §4：注释只写「为什么」）。这些已在 apply 报告的 7 条 Minor 里部分出现，不影响正确性。
3. **D9 与基线 §5 写了「导航链接悬停时文字变 `fg`」，没有 Scenario 也没有测试断言它。** 实现在 `SiteHeader.module.css:47-49`。建议在 `链接可辨识__导航链接悬停时出现下划线` 里加一句颜色断言，或把这句从基线里去掉，避免日后被无声改掉。

#### 未验证项

- 人工验收的两项：浏览器字号放大到 200% 后内容不丢失、触摸设备下页眉链接静止无下划线（靠位置识别）；以及浅色与深色下首页的整体观感。需要人眼与真实设备，见 Human Acceptance。
- 非 Chromium 浏览器：`playwright.config.ts` 只配了 `chromium` 一个 project（既有状态，不是本 change 引入的），基线 §8 要求的 Firefox、Safari 没有自动化覆盖。`prefers-color-scheme` 与 `color-scheme` 是各浏览器都支持的标准特性，风险低，但没有实测。

## Baseline Compliance

核对时间 2026-12-20 04:38（+08:00），HEAD `6e113e1`。偏离项都已在 design.md 的 Baseline Compliance 标为「改基线」，并记为 owner 于 2026-12-19 批准（G1 提交 `ba8b650`）；我无法独立查证 Orca 里的批准对话，只确认了文件记录与 G1 提交存在。除这些之外没有发现未登记的偏离。

### docs/baseline/design.md

| 基线条款 | 证据 | 结论 |
|---|---|---|
| §1 设计原则 | 无阴影、渐变、动效规则（grep 无命中）；无新增字体与脚本（e2e `不请求字体文件` 通过，`package.json` 无改动）；组件只引用令牌（`no-hardcoded-values.test.ts` 通过） | 符合 |
| §2.1 来源与真源 | `tokens.css:1-5` 文件头含 open-design、Apache-2.0、`app_theme.dart`；`tokens.test.ts` 文件头用例通过；`样式引用的令牌都已定义` 通过 | 符合（来源改写属已批准的改基线） |
| §2.2 令牌契约 | `tokens.test.ts` `令牌：基线 §2.2 的令牌全部存在` 通过，且已删除的 7 个令牌确实不存在 | 符合 |
| §2.3 取值表与「相对 App 的改动」 | 与 App 比对 34/34 一致；基线表与 design.md D5 各 22 行相同；33 个 hex 与 8 个 rgba 都在 `tokens.css`。差异项见上方 SUGGESTION 1 | 符合；差异项已批准，待 owner 在 G2 确认口径 |
| §2.4 对比度契约 | 独立重算与表内数字全部相同（见上表）；`tokens.test.ts` 两套主题通过；axe `color-contrast` 浅色与深色各 0 项 | 符合；最小余量 `muted` 在 `surface-warm` 上 4.53、`accent-on` 在 `accent` 上 4.51，已在 design.md Risks 记录 |
| §2.5 主题跟随系统，无切换入口 | 构建产物含 `@media (prefers-color-scheme:dark)` 与 `color-scheme:light dark`；e2e 五个外观用例通过；没有切换入口 | 符合 |
| §3 字体与排版 | `font-body` 为系统无衬线栈，`font-mono` 无 GeistMono；e2e 15px / 22.5px、h1 32px / 600 / 38.4px、根字号 20px 时 18.75px、字体请求 0 个 | 符合 |
| §4 间距、形状、层级 | `radius-*` 为 8 / 12 / 20 / 999px；无阴影渐变 e2e 两个通过；间距与容器令牌未变 | 符合 |
| §5 组件与模式（链接） | 正文链接常驻下划线并用 `accent-text`，页眉链接悬停与聚焦出现下划线（e2e 3 个）；静态测试只放行页眉导航。「悬停变 `fg`」无测试（SUGGESTION 3） | 符合（放宽原规则属已批准的改基线） |
| §5 其余组件（按钮、输入框、卡片等） | 本 change 只备令牌与基线文字，没有新组件 | 不适用 |
| §6 交互与状态 | 没有新状态 | 不适用 |
| §7 可访问性 | 焦点环 2px、偏移 2px（e2e 3 个）；`min-height` 与 `min-width` 24px 规则保留（`globals.css:68-77`）；`lang`、单个 `h1`、跳到正文由既有 smoke 用例守着；axe smoke 用例通过 | 符合 |
| §8 响应式 | smoke `320px宽度无横向滚动` 通过，另有 `320px 宽放大根字号后无横向滚动` 通过；触摸设备不依赖 hover 一项需人工 | 符合（人工项见 Human Acceptance） |
| §9 文案 | 没有新增文案 | 不适用 |
| §10 走查清单 | 见下 | 见下 |

§10 走查清单（本次逐项核对；基线文件里的复选框是模板，没有改动）：

| 项 | 结果 |
|---|---|
| 颜色、字号、间距、圆角来自令牌 | 通过：静态测试通过；组件 CSS 只剩 `border-bottom: 1px`（`SiteHeader.module.css:9`）与 `text-decoration-thickness: 2px`（`globals.css:59`）两处字面像素，不属于色值、字号、间距、圆角 |
| 新增颜色已算对比度并登记 | 通过 |
| 浅色与深色下都检查过 | 通过：e2e 两套外观；已看 `.superpowers/reports` 的 `home-light-1280.png`、`home-dark-375.png`，配色与示意一致 |
| 链接带下划线或悬停、聚焦时出现 | 通过 |
| 只用键盘能完成；焦点环始终可见 | 通过：3 个 e2e |
| 中文标题没有使用等宽字体 | 通过 |
| 320px 无横向滚动 | 通过 |
| 放大浏览器字号到 200% 后内容不丢失 | **待人工**：自动用例只证明字号随根字号缩放与 320px 下无横向滚动 |
| 图片 `alt` 与宽高 | 不适用，没有图片 |
| 标题层级与单个 `h1` | 通过：smoke `只有一个h1` |
| §6 状态 | 不适用 |
| 表单 `label` | 不适用，没有表单 |
| `prefers-reduced-motion` | 通过：没有 transition 与 animation |
| 文案符合 §9 | 不适用，没有新文案 |
| axe 无 serious / critical | 通过：smoke 用例通过；`color-contrast` 在两套外观下各 0 项 |

### docs/baseline/prod.md

| 基线条款 | 证据 | 结论 |
|---|---|---|
| §3 能力地图 `site-shell` | `git diff main...HEAD -- docs/baseline/prod.md` 只有 1 行：`主题切换` 改为 `主题（跟随系统）`；`grep -n "主题切换" docs/baseline/prod.md` 无命中；capability 名取自能力地图 | 符合（已批准的改基线，1 行） |
| BR-1 至 BR-12、AC-1 至 AC-6 | 没有新增内容、登录、外部服务、有成本的功能、个人数据；纯 CSS 与测试 | 不适用 |

### docs/baseline/arch.md

| 基线条款 | 证据 | 结论 |
|---|---|---|
| §1 技术栈 | `package.json`、`pnpm-lock.yaml` 无改动，无新依赖 | 符合 |
| §2 绿灯命令 | `make check` 与 `make e2e` 本次重跑，退出码均为 0 | 符合 |
| §3 前端目录 | 样式在 `src/styles/`、`src/app/`、`src/components/`；e2e 在 `apps/web/e2e/`；无新增目录 | 符合 |
| §4 TypeScript 与注释 | `tsc --noEmit`、eslint、prettier 通过；改动的 TS 文件里无 `any`、`@ts-ignore`、`eslint-disable`；注释部分写了「是什么」或过程信息（SUGGESTION 2） | 基本符合，有一条建议 |
| §5 测试分层与可追溯 | 令牌与静态检查用 Vitest，外观用 Playwright 加 axe；22 个 Scenario 各有测试，测试名含需求或场景名 | 符合 |
| §6 NFR | 无新增 JS、字体、请求；构建产物只多一段 CSS 媒体查询 | 符合 |
| §7 安全与隐私 | 无新输入、依赖、外部调用 | 不适用 |
| §9 工具链排除项 | 未改工具链配置 | 符合 |

结论：Baseline Compliance 没有未批准的偏离；一处口径（SUGGESTION 1）与一处人工项（200% 字号）留给 owner 在 G2 确认。

## Human Acceptance

<!-- 关键功能必填：验收人、时间、步骤、结论 -->

- **验收人与 review 人**：owner（curryxu）
- **时间**：2026-12-20
- **依据**：owner 在 Orca item「博客前端换风格」上的答复（由 Agent 转录，Agent 没有代做人工验收）：
  - 「人工验收和文件 review 的结论是？」→「都通过」；
  - 「3 个新令牌和深色长文正文色 #E3E6EA 接受吗？」→「接受」；
  - 「警告和建议 ②③ 怎么处理？」→「都修，再快速 verify 一次」。
- **步骤**：验收范围按第 1 次 verify 报告（`.superpowers/reports/update-site-visual-style-verify-report.md`「人工验收步骤」）：外观跟随系统（浅色与深色切换、无切换入口）、整体观感（对照「我的秘书」App 与 `.superpowers/reports/` 下 4 张首页截图）、键盘（Tab 到「跳到正文」与「首页」，下划线与 2px 蓝色焦点环）、悬停、浏览器字号 200%、触摸设备下页眉链接。owner 的答复只给出结论，没有逐项记录做了哪几步。
- **结论**：
  - 关键功能人工验收**通过**，含两项只能由人判断的：浏览器字号放大到 200% 后内容不丢失；触摸设备下页眉「首页」链接静止无下划线、靠位置识别（D9）。
  - 关键文件 review **通过**，范围按验证报告列出的：`docs/baseline/design.md`、`docs/baseline/prod.md` 第 44 行、`apps/web/src/styles/tokens.css`、`globals.css`、`SiteHeader.module.css`、`e2e/site-shell.spec.ts`、`tokens.test.ts`、`no-hardcoded-values.test.ts`、`contrast.ts`。
  - 口径确认：接受三个 App 没有的新令牌（`accent-hover`、`accent-active`、`focus-ring`）与深色 `fg-reading` #E3E6EA，已记入 design.md D8、D11、D12。
  - 未列入本次验收：首页内容紧贴左边缘（既有状态、Non-goal，是否另开 change 与同步 `add-account-registration-login` 仍由 owner 另行决定）；Firefox 与 Safari（`playwright.config.ts` 只有 Chromium，既有状态）。
