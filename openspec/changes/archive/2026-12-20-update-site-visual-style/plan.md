# Implementation Plan: update-site-visual-style

Spec: openspec/changes/update-site-visual-style/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

> **For agentic workers:** REQUIRED SUB-SKILL: 用 superpowers:subagent-driven-development 逐个 Task 执行本计划，步骤用复选框（`- [ ]`）跟踪。

**Goal:** 把站点的令牌、全局样式、页眉与 docs/baseline/design.md 换成「我的秘书」App 的风格：浅色与深色两套，纯 CSS 跟随系统，不低于 WCAG 2.2 AA。

**Architecture:** `apps/web/src/styles/tokens.css` 仍是唯一真源：浅色在 `:root`，深色在 `@media (prefers-color-scheme: dark)` 里只覆盖颜色类令牌；`globals.css` 与 `SiteHeader.module.css` 只引用令牌。令牌的取值与对比度由 Vitest 守住（测试辅助 `readTokens` 扩展为能读深色），计算后的外观由 Playwright 在 Chromium 里用 `emulateMedia` 切换外观后读样式证明。

**Tech Stack:** Next.js 16、React 19、TypeScript strict、Vitest 5、Playwright + `@axe-core/playwright`（均已在 `apps/web/package.json`，不新增依赖）。

## 占位符

无。路径与命令都已由 `chore-bootstrap-site` 落地，plan 里没有大写尖括号占位符。

## 开工前提

e2e 用例要 `make e2e`（需要 Docker 运行时，见 docs/baseline/arch.md §2「本地环境前置」）。`docker info` 失败时停止并报告，不要把 e2e 用例改成跳过。不含 compose 的快速循环只用于红绿迭代：先 `pnpm --dir apps/web build`，再 `pnpm --dir apps/web exec playwright test e2e/site-shell.spec.ts`；写进 verification.md 的证据一律用 `make e2e` 的输出。

## Global Constraints

以下逐字摘自 sdd-standard、适用基线、CLAUDE.md 与本 change 的 design.md，每个 Task 的要求都隐含这一节。

- docs/sdd/sdd-standard.md §2：文件统一用 UTF-8 + LF。
- docs/sdd/sdd-standard.md §4：**TDD**：每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。纯配置、纯文档、纯样式微调可以例外，但必须在 plan 中写明原因和替代的验证方式。
- docs/sdd/sdd-standard.md §4：**绿灯**：以 docs/baseline/arch.md 定义的全量测试命令为准，没定义时先补进基线。不能只跑新测试文件。失败要逐个点名，包括不是你造成的。
- docs/sdd/sdd-standard.md §4：**可追溯**：每个 Scenario 至少由 1 个自动化测试证明；测试名包含 Requirement 或 Scenario 的名称。
- docs/sdd/sdd-standard.md §4：**证据**：命令 + 输出摘要 + commit SHA，写入 verification.md。子 Agent 的「已完成」自述、对话里的总结都不算证据。
- docs/baseline/arch.md §2：仓库根目录的 `Makefile` 是唯一入口，内部分别调用前后端的工具。**绿灯 = `make check` 通过。**
- docs/baseline/arch.md §2：前端单元与组件（指定文件）：`pnpm --dir apps/web exec vitest run <文件路径>`；端到端（指定 spec 文件）：`make e2e E2E_ARGS="e2e/<文件>.spec.ts"`。
- docs/baseline/arch.md §4：`strict` 打开；禁止 `any`（确需时用 `unknown` 加收窄，或写明理由）。注释只写「为什么」，不解释「是什么」。
- docs/baseline/arch.md §5：前端单元与组件：纯函数、组件的渲染与交互，Vitest + Testing Library，与源码同目录，`*.test.ts(x)`；可访问性：关键页面无 serious / critical 问题，axe（经 Playwright），`apps/web/e2e/`，`make e2e`。
- docs/baseline/design.md §2.1：组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。
- docs/baseline/design.md §3：字号一律用 `rem`，尊重用户的浏览器字号设置。
- docs/baseline/design.md §7：**焦点**：焦点环始终可见（§2.3），不得用 `outline: none` 去掉而不替代。**目标尺寸**：可点击元素至少 24 × 24 CSS px（WCAG 要求），移动端按 44 × 44 设计。**动效**：尊重 `prefers-reduced-motion`；不自动播放，不闪烁。
- docs/baseline/design.md §8：最小支持宽度 320px：不出现横向滚动条（代码块与表格在自己的容器内滚动）。
- CLAUDE.md 硬性规则 5：openspec/specs/ 只能经 /openspec-archive-change 更新，禁止手改。
- CLAUDE.md 提交约定：Conventional Commits：规划产物用 docs(spec)，归档用 chore(spec)，代码用 feat / fix / test / refactor。一个 change 对应一个分支、一个 PR。
- design.md（本 change）D5：令牌取值只以该表为准；tokens.css、基线 §2.3 的取值表、tokens.test.ts 的取值表是它的三份拷贝，必须逐项一致。
- design.md（本 change）Non-Goals：不做手动主题切换、不新增页面或组件、不调整页面布局；不改 mysecretary、arch.md、docs/baseline/README.md、其他 change；prod.md 只改 §3 `site-shell` 说明里的一处措辞。

## Review Focus

spec 隐含、但各 Task 的主测试没有直接覆盖的失败方式，每条都在对应 Task 里加了测试：

1. 深色块误改非颜色令牌（字号、圆角、间距在深色下变化）→ Task 3 加用例：深色与浅色的非颜色令牌逐项相等。
2. 删除令牌后，漏改的 `var(--font-display)` 之类引用静默失效 → Task 5 加静态用例：组件 CSS 引用的令牌都已定义。
3. 320px 宽、浏览器根字号放大后页眉横向溢出 → Task 9 加用例：320px 宽、根字号 20px 下没有横向滚动。
4. 悬停正文链接时颜色被旧规则降成三级文字色 → Task 8 的正文链接用例在悬停后再断言颜色不变、下划线加粗到 2px。
5. 深色媒体查询在生产构建里被丢弃或重排，源码看着对、产物不对 → Task 4 起所有外观用例都跑在 `next build` 的产物上（`make e2e` 用 `next start`），不得改用 `next dev`。

---

## 本计划的约定

- **测试命名**：Vitest 用 `it('<场景名或对象>：<情形>')`，Playwright 用 `<需求名>__<场景名>`，名称里的需求名与场景名与 specs/site-shell/spec.md 逐字一致。
- **TDD 的例外**：Task 1（纯文档）；替代验证是 grep 残留检查、取值逐项核对与 owner 评审。Task 10 只做收尾核对，不写代码。
- **一开始就绿的用例**：Task 6、7、9 的无阴影用例、Task 4 里除 `color-scheme` 外的断言，在前序 Task 完成后天然满足，属于回归守卫。按 sdd-standard §4 要证明它们能失败：**变异检查**，即临时破坏被测规则、确认用例变红、再还原；命令与红绿输出写入 verification.md。
- **计算值怎么读**：Playwright 用 `toHaveCSS('<kebab-case 属性名>', '<值>')`，颜色一律是 Chromium 的 `rgb(r, g, b)` 形式（逗号后一个空格），行高、字号带 `px`。
- **提交**：每个 Task 一个提交，前缀 `docs(baseline)`、`test(web)`、`feat(web)`、`refactor(web)` 之一，正文用中文。
- **证据**：每个 Task 的 Verify 命令与输出摘要留好，apply 完成时由 lifecycle 写入 verification.md 的「Implementation Evidence」。
- **x-baseline-rev**：本 change 自己改基线，`.openspec.yaml` 里的 `x-baseline-rev` 保持 `22b562c` 不变（它记录规划依据的版本）。

## Tasks

### Task 1: 改写设计基线 docs/baseline/design.md，并改 prod.md 一处措辞

- OpenSpec tasks: 1.1、1.2
- Proves: site-shell / 配色取值（基线一侧）、外观跟随系统偏好（prod.md 的措辞与「无切换入口」一致）；本 Task 不由自动化测试证明，TDD 例外（纯文档），替代验证见 Verify
- Files: Modify `docs/baseline/design.md`、`docs/baseline/prod.md`（只改 §3 能力地图 `site-shell` 一行的说明）
- Interfaces: Produces：基线 §2.2 的令牌契约表与 §2.3 的取值表（令牌 | 浅色 | 深色 | 来源），与 design.md（本 change）的 D4、D5 逐项一致；Task 3 的取值测试与 `tokens.css` 以它为准。节号保持不变（§1 至 §10），测试名与注释里引用的 §2.2、§2.3 才不会漂移。

- [ ] **Step 1: 按下表逐节改写**（取值与措辞以 design.md 的 D1–D17 为准，不自行增删令牌）

| 位置 | 改法 |
|---|---|
| 头部 | 版本 v1.0 改为 v1.1（2026-12-19）；第 7 行改成「视觉风格取自作者的「我的秘书」App（app_theme.dart）：浅色与深色跟随系统、系统字体、圆角、零阴影；具体令牌见 §2」 |
| §1 | 第 2 条「层级靠边框、背景透明度和留白」改为「层级靠边框、背景色阶和留白」 |
| §2.1 | 来源改为 App 的 `frontend/lib/theme/app_theme.dart`（2026-12-19 取用，只读参考）；删除「fork，不依赖」与「上游 DESIGN.md」的优先级；保留「唯一真源是 tokens.css」与「禁止写死」 |
| §2.2 | 令牌契约表按 D4（含新增、删除）；加「App 名称 → 令牌」对应表 |
| §2.3 | 改为「相对 App 的改动」：D6、D7、D8、D10–D13 各一行；并放入 D5 的完整取值表 |
| §2.4 | 底色改为 `bg`、`surface`、`surface-warm` 三种加专项组合，实测值取 D5 |
| §2.5 | 改为「主题：浅色与深色，跟随系统」，写明无切换入口、日后要切换另开 change（D2） |
| §3 | 删除 GeistMono、等宽标题、大写加字距的规则，等宽只用于代码；字号表按 D10；写明 `text-xs`（11px）不承载需要阅读的信息 |
| §4 | 圆角行改为 8 / 12 / 20 / 999px 与各自用途；层级行改为零阴影零渐变、悬停底用 `surface-warm` |
| §5 | 链接按 D9；主要按钮、次要按钮、输入框、卡片、提示条、标签按 D7、D8、D12、D13；「主题切换」一行改为「无入口，跟随系统，见 §2.5」 |
| §7 | 「焦点」一条保持引用 §2.3，不写色值 |
| §10 | 「暗色下检查过；亮色补齐后亮色也检查过」改为「浅色与深色下都检查过」 |
| 已确认的默认值 | 记 2026-12-19 owner 的两项决定（风格取 App、跟随系统）；保留 2026-12-11 的「长文正文 17px / 行高 1.8」与「工具页与内容站共用同一套令牌」；其余旧句删除，不再出现 x-ai |
| 遗留事项 | 删除「亮色令牌」「品牌相似度」「GeistMono 的许可证」；重写「令牌文件」一条（本 change 于 2026-12-19 重写，来源 App，两个契约测试仍守着它） |

- [ ] **Step 2: 残留检查**

Run: `grep -nE "x-ai|GeistMono|默认暗色|暗色为默认|品牌相似度|亮色待补|亮色令牌" docs/baseline/design.md`
Expected: 没有任何输出（退出码 1）

- [ ] **Step 3: 取值逐项核对**

Run: `for v in '#F7F8F8' '#0F1011' '#FFFFFF' '#191A1B' '#F3F4F5' '#232427' '#E3E6EA' '#5B6068' '#D0D6E0' '#6B7078' '#8A8F98' '#B4B8BF' '#62666D' '#E6E6E6' '#23252A' '#80868F' '#70757D' '#4F6AF0' '#8296F7' '#4259D8' '#94A5FA' '#3B50C8' '#A4B3FB' '#3F57D4' '#10B981' '#F59E0B' '#EF4444' '#34D399' '#FBBF24' '#F87171' '#047857' '#92400E' '#B91C1C'; do grep -qF "$v" docs/baseline/design.md || echo "MISSING $v"; done`
Expected: 没有任何输出

- [ ] **Step 4: 改 prod.md 的一处措辞**：§3 能力地图里 `site-shell` 一行，说明由「站点外壳：导航、页脚、主题切换、404 与错误页」改为「站点外壳：导航、页脚、主题（跟随系统）、404 与错误页」；版本号、其余条款与格式一概不动。

Run: `grep -n "主题" docs/baseline/prod.md` 与 `git diff --stat docs/baseline/prod.md`
Expected: grep 只命中 `site-shell` 那一行，且含「主题（跟随系统）」，prod.md 里不再有「主题切换」；diff 为 1 行增 1 行删

- [ ] **Step 5: 通读**：§2.2 契约表里的每个令牌在 §2.3 取值表里都有一行；§5 各条引用的令牌名都在 §2.2 里；`mysecretary` 目录没有任何改动（`git status` 只显示 `docs/baseline/design.md` 与 `docs/baseline/prod.md`）。

- [ ] **Step 6: Commit**

```bash
git add docs/baseline/design.md docs/baseline/prod.md
git commit -m "docs(baseline): 设计基线改用「我的秘书」风格，浅色与深色跟随系统"
```

### Task 2: 测试辅助 `readTokens` 支持深色

- OpenSpec tasks: 2.1
- Proves: site-shell / 外观跟随系统偏好（深色令牌能被读出，是后续取值与对比度用例的前提）
- Files: Modify `apps/web/src/styles/contrast.ts`；Test `apps/web/src/styles/tokens.test.ts`（新增 `describe('readTokens')`）
- Interfaces: Produces：`export type Scheme = 'light' | 'dark'`；`export function readTokens(css: string, scheme: Scheme = 'light'): Record<string, string>`。`'light'` 的行为与现在完全相同（第一个 `:root` 块）；`'dark'` 返回「浅色令牌被第一个 `@media (prefers-color-scheme: dark)` 里的 `:root` 块覆盖后」的结果；没有深色块时与浅色相同。空白与换行的归一化规则不变。

- [ ] **Step 1: 写失败用例**（`tokens.test.ts`，用内联 CSS 字符串，不碰 tokens.css）

```ts
const SAMPLE = `:root { --a: 1; --b: 2; }
@media (prefers-color-scheme: dark) { :root { --b: 3; --c: rgba(\n 1,\n 2,\n 3,\n 0.5\n); } }`
it('readTokens：浅色只读第一个 :root', () => {
  expect(readTokens(SAMPLE)).toEqual({ a: '1', b: '2' })
  expect(readTokens(SAMPLE, 'light')).toEqual({ a: '1', b: '2' })
})
it('readTokens：深色是浅色被深色块覆盖后的结果', () => {
  expect(readTokens(SAMPLE, 'dark')).toEqual({ a: '1', b: '3', c: 'rgba(1, 2, 3, 0.5)' })
})
it('readTokens：没有深色块时深色等于浅色', () => {
  expect(readTokens(':root { --a: 1; }', 'dark')).toEqual({ a: '1' })
})
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --dir apps/web exec vitest run src/styles/tokens.test.ts`
Expected: 「深色是浅色被深色块覆盖后的结果」FAIL（第二个参数被忽略，得到 `{ a: '1', b: '2' }`）；其余既有用例仍通过

- [ ] **Step 3: 实现**：在 `contrast.ts` 里把「解析一个块里的声明」抽成内部函数供两种取值共用；深色块用「`@media (prefers-color-scheme: dark)` 之后的第一个 `:root { ... }`」定位。不新增依赖，不改 `parseColor`、`over`、`contrastRatio`。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --dir apps/web exec vitest run src/styles/tokens.test.ts`
Expected: 全部 PASS（此时 tokens.css 还是旧的，既有的取值与对比度用例保持原样通过）

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/styles/contrast.ts apps/web/src/styles/tokens.test.ts
git commit -m "test(web): readTokens 支持读出深色主题的令牌"
```

### Task 3: 重写 tokens.css 与令牌契约测试（两套主题）

- OpenSpec tasks: 2.2、2.3
- Proves: site-shell / 配色取值（令牌取值）；site-shell / 文字与控件边界对比度 / 色板组合的对比度契约
- Files: Modify `apps/web/src/styles/tokens.css`、`apps/web/src/styles/tokens.test.ts`
- Interfaces: Consumes：Task 1 的取值表、Task 2 的 `readTokens(css, scheme)`。Produces：`tokens.css` 的令牌名与取值（design.md 的 D4、D5）；后续 Task 在 CSS 与 e2e 里引用 `--bg`、`--surface`、`--surface-warm`、`--fg`、`--fg-2`、`--border`、`--accent-text`、`--text-base`、`--text-2xl`、`--leading-tight`、`--focus-ring`、`--focus-ring-offset` 等。

- [ ] **Step 1: 改写 `tokens.test.ts`（保留「contrast helper（公式自检）」与 `readTokens` 两组不动）**

  - `令牌：基线 §2.2 的令牌全部存在`：必需清单按 D4 更新（去掉 `font-display`、`text-3xl`、`text-4xl`；加入 `accent-hover`、`accent-active`、`accent-text`、`accent-soft`、`success`、`warn`、`danger`、`success-soft`、`warn-soft`、`danger-soft`、`leading-snug`、`control-height`），并断言已删除的令牌不存在：`font-display`、`text-3xl`、`text-4xl`、`tracking-display`、`elev-flat`、`elev-ring`、`elev-raised`。
  - `配色取值：浅色`与`配色取值：深色`：用一张 `EXPECTED: Record<Scheme, Record<string, string>>`，逐项等于 design.md D5 的表（颜色类令牌：表里从 `bg` 到 `danger-soft` 的全部行，加 `focus-ring`，共 26 项；`focus-ring` 浅色 `2px solid #4F6AF0`、深色 `2px solid #8296F7`；hex 统一大写，`rgba` 写成 `rgba(79, 106, 240, 0.1)` 这种逗号后一个空格的形式）。
  - `配色取值：非颜色令牌的取值`：`radius-sm/md/lg/pill` 为 `8px/12px/20px/999px`；`text-xs/sm/base/lg/xl/2xl/reading` 为 `0.6875rem/0.8125rem/0.9375rem/1.0625rem/1.25rem/2rem/1.0625rem`；`leading-body/reading/tight/snug` 为 `1.5/1.8/1.2/1.3`；`control-height` 为 `3.25rem`；`focus-ring-offset` 为 `2px`；`font-body` 含 `sans-serif` 且不含 `universalSans`；`font-mono` 含 `monospace` 且不含 `GeistMono`。
  - `外观跟随系统偏好：深色块只改颜色令牌`（Review Focus 1）：对不属于上面 26 项颜色类令牌的每个令牌，`readTokens(css, 'dark')[name]` 等于 `readTokens(css)[name]`。
  - `文件头：含来源与归属`：`css` 含 `open-design`、`Apache-2.0`、`app_theme.dart`，不含 `design-systems/x-ai`。`meta：注释限定为禁用状态` 保持。
  - `字号：text-* 令牌都是 rem` 保持。
  - **对比度**（两套主题各跑一遍，名称含「色板组合的对比度契约」；backgrounds = `bg`、`surface`、`surface-warm`；带透明度的颜色先 `over` 到底色上再算；焦点环颜色从 `focus-ring` 的值里取出 `#rrggbb`）：
    - `fg`、`fg-reading`、`fg-2`、`muted`、`accent-text`、`success-text`、`warn-text`、`danger-text` 在三种底色上 ≥ 4.5；
    - `success-text`、`warn-text`、`danger-text` 在各自 `*-soft` 叠在 `bg` 与 `surface` 上的底色上 ≥ 4.5；`accent-text` 在 `accent-soft` 叠在 `bg` 与 `surface` 上 ≥ 4.5；`fg`、`fg-2` 在 `accent-soft` 叠在 `surface` 上 ≥ 4.5；
    - `accent-on` 在 `accent`、`accent-hover`、`accent-active` 上 ≥ 4.5；
    - `border-input`、`accent`、`danger`、焦点环颜色在三种底色上 ≥ 3。
    - `border` 与 `meta` 不进对比度断言，注释写明原因（装饰性分隔线与禁用状态不受要求）。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --dir apps/web exec vitest run src/styles/tokens.test.ts`
Expected: FAIL，原因是旧 tokens.css 缺少新令牌、取值是旧的、深色块不存在、文件头仍是 x-ai；「contrast helper」「readTokens」两组 PASS

- [ ] **Step 3: 重写 `tokens.css`**

  - 文件头一段注释：令牌名与分组沿用 open-design 的 token schema（`CurryXuXiaoGang/open-design`，Apache-2.0）；色值、字号、圆角取自 mysecretary 的 `frontend/lib/theme/app_theme.dart`；2026-12-19 重写，相对 App 的改动见基线 §2.3；注释只写原因。
  - `:root` 放浅色与全部非颜色令牌（间距、`section-y-*`、圆角、字体、字号、行高、动效、布局）；紧随其后一个 `@media (prefers-color-scheme: dark) { :root { ... } }`，只覆盖 D5 表里颜色类的令牌与 `focus-ring`。
  - `--meta` 那一行的注释写「仅限禁用状态」。`font-mono` 去掉 GeistMono。删除 D4 列出的令牌。
  - 令牌的值全部来自 Task 1 的取值表，不要凭记忆写。

- [ ] **Step 4: 运行确认通过，并过格式检查**

Run: `pnpm --dir apps/web exec vitest run src/styles/tokens.test.ts src/styles/no-hardcoded-values.test.ts` 然后 `pnpm --dir apps/web exec prettier --check src/styles`
Expected: 全部 PASS；prettier 无差异（有差异就 `prettier --write src/styles` 后再跑 `readTokens` 相关用例，它对换行有归一化）

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/styles/tokens.css apps/web/src/styles/tokens.test.ts
git commit -m "feat(web): 令牌改用「我的秘书」浅色与深色两套，并守住对比度契约"
```

### Task 4: 外观跟随系统偏好

- OpenSpec tasks: 3.1
- Proves: site-shell / 外观跟随系统偏好 / 系统为浅色时使用浅色配色、系统为深色时使用深色配色、未设置偏好时使用浅色、页面打开后偏好改变、没有手动切换入口
- Files: Create `apps/web/e2e/site-shell.spec.ts`；Modify `apps/web/src/app/globals.css`
- Interfaces: Produces（Task 5–9 在同一文件里复用）：`type Scheme = 'light' | 'dark'`；`PALETTE: Record<Scheme, { bg; fg; surface; border; fg2; accent; accentText }>`（值为 `rgb(...)` 字符串，见下）；`openHome(page: Page, scheme: Scheme | 'no-preference'): Promise<void>`，先 `page.emulateMedia({ colorScheme })` 再 `page.goto('/')`。

  PALETTE 的值（取自 design.md D5，Chromium 形式）：

  | | bg | fg | surface | border | fg2 | accent | accentText |
  |---|---|---|---|---|---|---|---|
  | light | rgb(247, 248, 248) | rgb(15, 16, 17) | rgb(255, 255, 255) | rgb(230, 230, 230) | rgb(91, 96, 104) | rgb(79, 106, 240) | rgb(63, 87, 212) |
  | dark | rgb(15, 16, 17) | rgb(247, 248, 248) | rgb(25, 26, 27) | rgb(35, 37, 42) | rgb(208, 214, 224) | rgb(130, 150, 247) | rgb(130, 150, 247) |

- [ ] **Step 1: 写五个用例**（名称 `外观跟随系统偏好__<场景名>`，场景名与 spec 逐字一致）

  - `系统为浅色时使用浅色配色`：`html` 的 `background-color` 为 `PALETTE.light.bg`，`h1` 的 `color` 为 `PALETTE.light.fg`，`html` 的 `color-scheme` 为 `light dark`。
  - `系统为深色时使用深色配色`：同上取 `PALETTE.dark`。
  - `未设置偏好时使用浅色`：`openHome(page, 'no-preference')` 后背景与标题色为浅色。
  - `页面打开后偏好改变`：先浅色打开；`page.emulateMedia({ colorScheme: 'dark' })` 后不刷新，`html` 背景与 `h1` 颜色变为深色（用 `toHaveCSS`，自带重试）。
  - `没有手动切换入口`：`getByRole('button' | 'switch' | 'link', { name: /主题|外观|浅色|深色/ })` 三种角色的数量都为 0。

- [ ] **Step 2: 运行确认失败**

Run: `make e2e E2E_ARGS="e2e/site-shell.spec.ts"`
Expected: 前两个用例里的 `color-scheme` 断言 FAIL（`html` 的 `color-scheme` 为 `normal`）；背景与标题色的断言已经满足，因为 Task 3 之后令牌已是两套，它们是对 Task 3 在浏览器里的端到端回归证明，第三、四个用例因此直接 PASS；`没有手动切换入口` PASS（回归守卫，做变异检查：临时给页眉加一个名为「深色」的按钮，确认用例变红，再还原）

- [ ] **Step 3: 实现**：`globals.css` 的 `html` 规则里加 `color-scheme: light dark;`，注释写原因（让滚动条与浏览器内置控件跟随）。

- [ ] **Step 4: 运行确认通过**

Run: `make e2e E2E_ARGS="e2e/site-shell.spec.ts"`
Expected: 五个用例全部 PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/e2e/site-shell.spec.ts apps/web/src/app/globals.css
git commit -m "feat(web): 页面外观跟随系统的浅色与深色偏好"
```

### Task 5: 页眉的配色，以及令牌引用检查

- OpenSpec tasks: 3.2、3.3
- Proves: site-shell / 配色取值 / 浅色下的页眉、深色下的页眉；site-shell / 字号、字重与行高（页眉不再依赖已删除的等宽字体令牌，Review Focus 2）
- Files: Modify `apps/web/src/components/SiteHeader.module.css`、`apps/web/src/styles/no-hardcoded-values.test.ts`、`apps/web/e2e/site-shell.spec.ts`
- Interfaces: Consumes：Task 3 的令牌，Task 4 的 `PALETTE`、`openHome`。Produces：`no-hardcoded-values.test.ts` 里的内部函数 `collectVarReferences(css: string): string[]`（返回 `var(--name)` 里出现的全部 `name`）。

- [ ] **Step 1: 写失败用例**

  - 静态用例 `样式引用的令牌都已定义`（`no-hardcoded-values.test.ts`）：遍历 `src` 下除 `tokens.css` 外的全部 `.css`，每个 `collectVarReferences` 的结果都必须出现在 `readTokens(tokensCss, 'dark')` 的键里，或在同一文件里以 `--name:` 声明过；失败信息写出文件与令牌名。先加自检：`collectVarReferences('a { color: var(--fg); margin: var(--space-2) var(--space-4); }')` 等于 `['fg', 'space-2', 'space-4']`。
  - e2e `配色取值__浅色下的页眉`、`配色取值__深色下的页眉`：`header` 的 `background-color` 为 `PALETTE[scheme].surface`；`border-bottom-width`/`-style`/`-color` 为 `1px`/`solid`/`PALETTE[scheme].border`；站名链接 `curryxu` 的 `color` 为 `PALETTE[scheme].fg`；导航里的「首页」链接 `color` 为 `PALETTE[scheme].fg2`。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --dir apps/web exec vitest run src/styles/no-hardcoded-values.test.ts` 与 `make e2e E2E_ARGS="e2e/site-shell.spec.ts"`
Expected: 静态用例 FAIL，信息指出 `SiteHeader.module.css` 引用了未定义的 `font-display`；两个页眉用例 FAIL（页眉背景是透明的）

- [ ] **Step 3: 实现**（`SiteHeader.module.css`）：`.header` 加 `background-color: var(--surface)`，保留 `border-bottom: 1px solid var(--border)`；`.siteName` 删除 `font-family: var(--font-display)`，加 `font-weight: 600`，颜色保持 `var(--fg)`；`.navLink` 颜色保持 `var(--fg-2)`，字号保持 `var(--text-sm)`。链接的下划线规则留给 Task 8，这里不动。

- [ ] **Step 4: 运行确认通过**

Run: 同 Step 2 的两条命令
Expected: 全部 PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/SiteHeader.module.css apps/web/src/styles/no-hardcoded-values.test.ts apps/web/e2e/site-shell.spec.ts
git commit -m "feat(web): 页眉改用卡片色背景与边线，并检查样式引用的令牌都已定义"
```

### Task 6: 首页文字对比度检查

- OpenSpec tasks: 3.4
- Proves: site-shell / 文字与控件边界对比度 / 浅色首页的文字对比度达标、深色首页的文字对比度达标
- Files: Modify `apps/web/e2e/site-shell.spec.ts`
- Interfaces: Consumes：`openHome`。无新增导出。

- [ ] **Step 1: 写用例**：`文字与控件边界对比度__浅色首页的文字对比度达标`、`文字与控件边界对比度__深色首页的文字对比度达标`：`openHome` 后 `new AxeBuilder({ page }).withRules(['color-contrast']).analyze()`，断言 `violations` 为空数组，失败信息列出违规节点的选择器。

- [ ] **Step 2: 运行**

Run: `make e2e E2E_ARGS="e2e/site-shell.spec.ts"`
Expected: 两个用例 PASS（回归守卫，没有可红的前提）。**变异检查**：临时在 `globals.css` 里给 `p` 加 `color: var(--meta)`，两个用例都必须 FAIL（浅色下 1.87:1），确认后还原；把红绿输出记下来。

- [ ] **Step 3: Commit**

```bash
git add apps/web/e2e/site-shell.spec.ts
git commit -m "test(web): 首页在浅色与深色下的文字对比度检查"
```

### Task 7: 键盘焦点可见

- OpenSpec tasks: 4.1
- Proves: site-shell / 键盘焦点可见 / 浅色下的焦点环、深色下的焦点环、第一次按 Tab 键出现「跳到正文」
- Files: Modify `apps/web/e2e/site-shell.spec.ts`
- Interfaces: Consumes：`PALETTE.<scheme>.accent`、`openHome`。无新增导出。

- [ ] **Step 1: 写三个用例**

  - `键盘焦点可见__浅色下的焦点环`、`键盘焦点可见__深色下的焦点环`：`openHome` 后用 `page.keyboard.press('Tab')` 最多 5 次，直到「首页」导航链接成为 `document.activeElement`；断言它的 `outline-style` 为 `solid`、`outline-width` 为 `2px`、`outline-offset` 为 `2px`、`outline-color` 为 `PALETTE[scheme].accent`。
  - `键盘焦点可见__第一次按 Tab 键出现「跳到正文」`：浅色，按一次 Tab，「跳到正文」链接 `toBeInViewport()`，且 `outline-width` 为 `2px`、`outline-color` 为 `PALETTE.light.accent`。

- [ ] **Step 2: 运行**

Run: `make e2e E2E_ARGS="e2e/site-shell.spec.ts"`
Expected: 三个用例 PASS（Task 3 之后 `--focus-ring` 已是主色，`globals.css` 的 `:focus-visible` 规则取自令牌，不需要改样式）。**变异检查**：临时把 `globals.css` 的 `:focus-visible` 规则改成 `outline: none`，三个用例必须 FAIL，确认后还原。

- [ ] **Step 3: Commit**

```bash
git add apps/web/e2e/site-shell.spec.ts
git commit -m "test(web): 键盘焦点环在浅色与深色下可见"
```

### Task 8: 链接可辨识

- OpenSpec tasks: 4.2
- Proves: site-shell / 链接可辨识 / 正文链接始终带下划线、导航链接悬停时出现下划线、导航链接键盘聚焦时出现下划线
- Files: Modify `apps/web/src/app/globals.css`、`apps/web/src/components/SiteHeader.module.css`、`apps/web/src/styles/no-hardcoded-values.test.ts`、`apps/web/e2e/site-shell.spec.ts`
- Interfaces: Consumes：`PALETTE.<scheme>.accentText`、`openHome`。Produces：`no-hardcoded-values.test.ts` 里的内部函数 `findLinkUnderlineViolations(file: string, content: string): string[]`，`file` 是相对 `src` 的路径，返回违规说明（空数组表示没有）。

- [ ] **Step 1: 写失败用例**

  - e2e `链接可辨识__正文链接始终带下划线`：浅色打开；用 `page.evaluate` 向 `main` 追加 `<p><a href="#probe">正文链接</a></p>`；该链接 `text-decoration-line` 为 `underline`、`color` 为 `PALETTE.light.accentText`；鼠标悬停后 `color` 不变、`text-decoration-thickness` 为 `2px`（Review Focus 4）；`emulateMedia` 切到深色后仍为 `underline`、颜色为 `PALETTE.dark.accentText`。
  - e2e `链接可辨识__导航链接悬停时出现下划线`：先 `page.mouse.move(0, 400)`；「首页」链接 `text-decoration-line` 为 `none`；`hover()` 之后为 `underline`。
  - e2e `链接可辨识__导航链接键盘聚焦时出现下划线`：聚焦前为 `none`；Tab 到该链接后为 `underline`，且 `outline-width` 为 `2px`。
  - 静态用例 `链接选择器不设 text-decoration: none（设计基线 §5）` 改为调用 `findLinkUnderlineViolations`，规则：① 只有 `components/SiteHeader.module.css` 可以对链接类选择器（`a`、`.siteName`、`.navLink`、含 `link` 的类名）写 `text-decoration: none`；② 该文件里每个这样的选择器，都要有同一选择器的 `:hover` 与 `:focus-visible` 规则（可以是分组选择器）写 `text-decoration: underline`；③ `app/globals.css` 里必须有 `a` 规则写 `text-decoration: underline`。自检样例：`a { text-decoration: none; }` 放在 `components/Other.module.css` → 有违规；页眉样例有 `:hover` 与 `:focus-visible` 下划线 → 无违规；只有 `:hover` 没有 `:focus-visible` → 有违规；`globals.css` 样例里 `a` 没有下划线 → 有违规。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --dir apps/web exec vitest run src/styles/no-hardcoded-values.test.ts` 与 `make e2e E2E_ARGS="e2e/site-shell.spec.ts"`
Expected: 静态用例 PASS（真实文件现在已满足规则，它的自检样例证明规则本身有效，所以这一项没有红的前提）；e2e 的三个链接用例 FAIL：正文链接颜色是 `fg` 而非 `accentText`，导航链接静止时就有下划线

- [ ] **Step 3: 实现**

  - `globals.css`：`a` 规则改为 `color: var(--accent-text); text-decoration: underline;`；`a:hover` 去掉降到 `--muted` 的颜色，只写 `text-decoration-thickness: 2px;`；注释写原因（正文链接要有非颜色的区分）。
  - `SiteHeader.module.css`：`.siteName` 与 `.navLink` 写 `text-decoration: none`；`.siteName:hover, .siteName:focus-visible, .navLink:hover, .navLink:focus-visible` 写 `text-decoration: underline`；`.navLink:hover` 的颜色改为 `var(--fg)`；`.navLink` 静态颜色保持 `var(--fg-2)`。

- [ ] **Step 4: 运行确认通过**

Run: 同 Step 2 的两条命令
Expected: 全部 PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/globals.css apps/web/src/components/SiteHeader.module.css apps/web/src/styles/no-hardcoded-values.test.ts apps/web/e2e/site-shell.spec.ts
git commit -m "feat(web): 正文链接常驻下划线，页眉链接悬停与聚焦时出现下划线"
```

### Task 9: 无阴影渐变，以及字号、字重、行高与字体

- OpenSpec tasks: 5.1、5.2
- Proves: site-shell / 层级不靠阴影与渐变 / 浅色首页没有阴影与渐变、深色首页没有阴影与渐变；site-shell / 字号、字重与行高 / 界面正文的字号与行高、标题与站名的字号与字体、字号随根字号缩放、不请求字体文件
- Files: Modify `apps/web/src/app/globals.css`、`apps/web/e2e/site-shell.spec.ts`
- Interfaces: Consumes：`openHome`。无新增导出。

- [ ] **Step 1: 写用例**（名称按需求名加场景名）

  - `层级不靠阴影与渐变__浅色首页没有阴影与渐变`、`__深色首页没有阴影与渐变`：`page.evaluate` 遍历 `document.querySelectorAll('*')`，收集 `box-shadow`、`text-shadow` 不是 `none`，或 `background-image` 不是 `none` 的元素标签与属性；断言结果为空数组。
  - `字号、字重与行高__界面正文的字号与行高`：首页 `p` 的 `font-size` 为 `15px`、`line-height` 为 `22.5px`、`font-weight` 为 `400`。
  - `字号、字重与行高__标题与站名的字号与字体`：`h1` 的 `font-size` 为 `32px`、`font-weight` 为 `600`、`line-height` 为 `38.4px`；`h1` 与站名链接的 `font-family` 含 `sans-serif` 且不含 `monospace`。
  - `字号、字重与行高__字号随根字号缩放`：`page.evaluate` 把 `document.documentElement.style.fontSize` 设为 `20px`，`p` 的 `font-size` 为 `18.75px`。
  - `字号、字重与行高__不请求字体文件`：`goto` 之前 `page.on('request')` 收集 `resourceType()` 为 `font` 的请求，断言为空。
  - `字号、字重与行高__320px 宽放大根字号后无横向滚动`（Review Focus 3）：视口 320 × 640，根字号 20px，`documentElement.scrollWidth <= clientWidth`。

- [ ] **Step 2: 运行确认失败**

Run: `make e2e E2E_ARGS="e2e/site-shell.spec.ts"`
Expected: `界面正文的字号与行高` FAIL（现为 `16px`/`24px`）；`标题与站名的字号与字体` FAIL（`h1` 字重现为 `700`、行高现为 `48px`）；`字号随根字号缩放` FAIL（现为 `20px`）；无阴影渐变、不请求字体文件、320px 三类 PASS（回归守卫）。**变异检查**：临时给 `SiteHeader.module.css` 的 `.header` 加 `box-shadow: 0 1px 2px var(--border)`，两个无阴影用例必须 FAIL，确认后还原。

- [ ] **Step 3: 实现**（`globals.css`）：`html` 保持 `font-size: 1rem`（rem 仍以浏览器根字号为准）；`body` 加 `font-size: var(--text-base)`；加 `h1 { font-size: var(--text-2xl); font-weight: 600; line-height: var(--leading-tight); }`。不写 h2、h3 与文章版式（design.md D10）。

- [ ] **Step 4: 运行确认通过**

Run: `make e2e E2E_ARGS="e2e/site-shell.spec.ts"`
Expected: 全部 PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/globals.css apps/web/e2e/site-shell.spec.ts
git commit -m "feat(web): 界面字号取 App 阶梯，h1 为 32px，并守住无阴影渐变与不请求字体"
```

### Task 10: 收尾核对（不写代码）

- OpenSpec tasks: 无（不对应 tasks.md 的条目；它为 apply 完成时的 verification.md 备好证据）
- Proves: 全部 Scenario 在全量检查下仍然成立，且改动没有越出范围
- Files: 无

- [ ] **Step 1: 全量检查**

Run: `make check`
Expected: 退出码 0；记下 `api-contract`、`lint`、`typecheck`、`test`、`build` 各段的尾行与测试总数

- [ ] **Step 2: 全量端到端**

Run: `make e2e`
Expected: 全部通过，包含既有的 `首页__*` 用例（状态码、单个 h1、lang、跳到正文、320px 无横向滚动、axe）与 `compose栈__*` 用例，以及 `site-shell.spec.ts` 的全部用例；失败要逐个点名

- [ ] **Step 3: 三份取值拷贝与残留**

Run: Task 1 Step 3 的循环，把文件换成 `apps/web/src/styles/tokens.css`（`grep -qiF`，hex 大小写不敏感）；再运行 `grep -rnE "x-ai|GeistMono|font-display" apps/web/src docs/baseline`
Expected: 循环没有输出；grep 只允许命中 `tokens.test.ts` 里「已删除的令牌不存在」「文件头不含 x-ai」「font-mono 不含 GeistMono」这几条断言，`tokens.css` 与 `docs/baseline` 里不得有任何命中

- [ ] **Step 4: 范围检查**

Run: `git diff --stat main...HEAD`
Expected: 只出现 `docs/baseline/design.md`、`docs/baseline/prod.md`（1 行改动）、`apps/web/src/styles/`、`apps/web/src/app/globals.css`、`apps/web/src/components/SiteHeader.module.css`、`apps/web/e2e/site-shell.spec.ts` 与 `openspec/changes/update-site-visual-style/`；没有 `mysecretary`、arch.md、README.md、其他 change，没有新依赖（`package.json`、`pnpm-lock.yaml` 无改动）

- [ ] **Step 5: 人工走查并记录**：`make dev`，在 http://localhost:3000 用 Chrome 开发者工具的 Rendering 面板分别模拟 `prefers-color-scheme: light` 与 `dark`，对照 docs/baseline/design.md §10 逐项勾选：键盘 Tab 走一遍、浏览器字号放大到 200%、320px 宽、减少动效（本 change 没有新增 transition 与 animation，`grep -rnE "transition|animation" apps/web/src --include=*.css` 应无命中）、触摸设备（开发者工具的设备模式）下页眉链接静止无下划线、靠位置识别。结果写进 verification.md 的「Human Acceptance」草稿，交 owner 验收。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 1 |
| 2.1 | Task 2 |
| 2.2 | Task 3 |
| 2.3 | Task 3 |
| 3.1 | Task 4 |
| 3.2 | Task 5 |
| 3.3 | Task 5 |
| 3.4 | Task 6 |
| 4.1 | Task 7 |
| 4.2 | Task 8 |
| 5.1 | Task 9 |
| 5.2 | Task 9 |
