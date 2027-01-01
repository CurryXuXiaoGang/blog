# Implementation Plan: add-category-picker

Spec: openspec/changes/add-category-picker/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 编辑页标签区固定列出八个分类开关按钮，写法以分类为准。
**Architecture:** 名单与写法对照放 `apps/web/src/lib/categories.ts`；其余改动都在 `TagField`，添加仍只走 `sort()`。接口、保存与发布不动。
**Tech Stack:** React 19、TypeScript、CSS Modules、Vitest + Testing Library、Playwright + axe。

## Global Constraints
- 本机只跑相关测试；全量 `make check` 与 `make e2e` 由 PR 的 CI 跑（arch.md §2）。e2e 一次只跑一份。
- 组件里禁止写死色值、字号、间距、圆角，只用令牌（design 基线 §2.1）。
- 注释用英文、短，只写为什么（arch.md §4）。
- 测试名包含 Requirement 或 Scenario 的名称（arch.md §5）。本计划用「点选分类标签 / …」「编辑标签 / …」。
- 禁止 `any`；`features` 之间不互相深引用，共用名单放 `lib/`（arch.md §3、§4）。
- 状态不能只靠颜色；点击范围 44×44；320px 无横向滚动条（design 基线 §7、§8）。
- 界面文字中英两套（design 基线 §9）；分类按钮文字不翻译（design.md D9）。
- 不动输入法、转后台、确认框的现有处理（design.md Non-Goals）：`left`、`clicked`、`hidden`、`commit`、`composed` 一行不改。

## 本计划补的决定（Agent 自定）
| # | 决定 | 原因 |
|---|---|---|
| P1 | 顺序：「标签」与说明「最多 5 个」一行 → 分类组 → 带 × 的其他标签 → 输入框 | 主人看过的样图里分类在输入框上面 |
| P2 | 分类组不显示标题，用 `aria-label`「分类」/「Categories」 | 样图没有这行字 |
| P3 | 说明不进输入框的 `aria-describedby` | 现有用例要求描述只有服务器的错误 |
| P4 | 点分类（选上或取消）成功后，输入框里的字与它相同才清掉；被拒（已满）时保留 | D5；取消后不清会在离开标签区时又加回去 |
| P5 | 只读时已选分类保留底色和边框，字用 `--muted` | 看得出选了哪些，也看得出不能点 |
| P6 | 两处现有断言要改：占位灰字两条换成 D6 的文字；「随输入过滤」里 `queryByRole('group')` 改为按名称「用过的标签」查 | 分类组恒在、占位文字按 D6 改；其余现有断言不动 |
| P7 | 分类名单的测试写在 `TagField.test.tsx`，不新建 `lib/categories.test.ts` | 避免与 `add-home-categories` 新增同名文件冲突 |

## Tasks

路径相对 `apps/web/`；命令在仓库根目录跑。

### Task 1: 分类名单与写法对照
- OpenSpec tasks: 1.1、1.2（写法与「用过的标签」部分）
- Proves: post-authoring / 点选分类标签；编辑标签 / 输入与分类相同的文字
- Files: Create `src/lib/categories.ts`；Modify `src/features/post-authoring/TagField.tsx`（`sort`、`offered`）；Test `src/features/post-authoring/TagField.test.tsx`
- Interfaces: Produces `CATEGORIES: readonly ['AI','软件','硬件','具身智能','开发工具','项目管理','职场','商业']`、`type Category`、`categoryOf(name: string): Category | undefined`
- RED:
  - [ ] 「点选分类标签 / 大小写、全角与空白不同的是同一个分类」：`categoryOf` 对 `'ai'`、`'ＡＩ'`、`' a i '` 都得 `'AI'`，`'开发 工具'` 得 `'开发工具'`
  - [ ] 「点选分类标签 / 不是分类的名称」：`'人工智能'`、`'AI工具'`、`''` 得 `undefined`
  - [ ] 「编辑标签 / 输入与分类相同的文字」：`used: ['ai']`，输入 `ＡＩ` 回车 → `edits` 最后一次是 `['AI']`；`queryButton('ai')` 为 null
  - 预期失败：`@/lib/categories` 不存在，整个文件解析失败。
- GREEN:
  - [ ] `categories.ts` 取 design.md D8 的代码块，逐字抄后跑 `pnpm --dir apps/web exec prettier --write src/lib/categories.ts`。`CATEGORIES` 那行超过 100 列，格式化后会折行；提交格式化后的结果（`add-home-categories` 同样处理，两边仍相同）
  - [ ] `sort()` 取写法：`categoryOf(typed) ?? used?.find(...) ?? typed`
  - [ ] `offered` 先去掉 `categoryOf(tag)` 有值的，再按现有条件过滤、截 10 个
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring/TagField.test.tsx` → 全部 passed
- Commit: `feat(web): write a category tag the category's way`

### Task 2: 八个开关按钮
- OpenSpec tasks: 1.2
- Proves: post-authoring / 点选分类标签（点一下选上再点取消、已满 5 个、旧文章写法不同、与自己输入的一起用、英文界面、只读）
- Files: Modify `TagField.tsx`、`messages.ts`、`write.module.css`（均在 `src/features/post-authoring/`）；Test `TagField.test.tsx`
- Interfaces: Consumes `CATEGORIES`、`categoryOf`。Produces 名为「分类」的 `group`，内有 8 个带 `aria-pressed` 的按钮，可访问名即分类名
- RED（`describe('点选分类标签')`，每条名字以「点选分类标签 / 」开头）:
  - [ ] 固定列出：`used: null` 时组「分类」里 8 个按钮，顺序同 `CATEGORIES`，全部 `aria-pressed="false"`
  - [ ] 点一下选上，再点取消：点「软件」→ `edits` 得 `['软件']`、`aria-pressed="true"`、没有「删除标签 软件」、读出「已添加 软件」；再点 → `[]`、`false`、读出「已删除 软件」
  - [ ] 已满 5 个：点「商业」→ 仍 `false`，读出「最多 5 个标签」，`edits` 未调用
  - [ ] 旧文章写法不同：`tags: ['ai']` → 「AI」为 `true`，没有「删除标签 ai」，`edits` 未调用；点一次 → `[]`；再点 → `['AI']`
  - [ ] 与自己输入的一起用：输入「树莓派」、点「硬件」（输入值仍是「树莓派」）、点「添加」→ `['硬件','树莓派']`，有「删除标签 树莓派」
  - [ ] 指针按下不让输入框失焦：`fireEvent.pointerDown(button('软件'))` 为 `false`
  - [ ] 键盘取消后焦点留在按钮上：`tags: ['职场']`，输入「乙」，`focus` 再 `click`「职场」→ 它仍有焦点，输入值仍是「乙」，`edits` 只得 `[]`
  - [ ] 同一个词：输入 `ai` 后点「AI」→ 输入框清空，`['AI']`；输入 `ai` 后点已选的「AI」→ `[]`、输入框清空，再把焦点移到「别处」不再添加
  - [ ] 已满时同一个词留着：5 个标签，输入「商业」再点「商业」→ 输入值仍是「商业」
  - [ ] 组字中点同一个词：`compositionStart`、输入 `ai`、点「AI」→ `['AI']`、输入框清空；随后输入「示例，」照样添加
  - [ ] 只读：`readOnly` 时 8 个按钮全 `disabled`
  - [ ] 说明：页面有「最多 5 个」，输入框仍名为「标签」
  - [ ] 英文界面：组名「Categories」，按钮文字仍是「软件」且 `lang="zh-CN"`，说明「Up to 5」
  - [ ] 选中的样子不只靠颜色、悬停不盖掉：照「占位灰字」用例读 `write.module.css`，`.button.category[aria-pressed='true']` 规则含 `background-color: var(--accent-soft)`、`border-color: var(--accent)`、`color: var(--accent-text)`、`font-weight: 600`，且位置在 `.button…:hover` 规则之后
  - [ ] 按 P6 改两处现有断言
  - 预期失败：找不到名为「分类」的 group；占位文字仍是「输入标签」。
- GREEN:
  - [ ] `messages.ts` 中英各加：`tagCategories`「分类」/「Categories」、`tagAtMost`「最多 {n} 个」/「Up to {n}」；`tagPlaceholder` 改为「也可以自己输入别的标签」/「Or type another tag」
  - [ ] `function toggle(category: Category): void`：按 `tagKey` 判断 `current()` 里有没有。有 → `onEdit` 去掉所有同 key 的并 `setSaid(tagRemoved)`；没有 → `add([category])`，返回非空（被拒）就此结束。之后若 `tagKey(text) === tagKey(category)` 则 `setText('')`。不调用 `keepPlace`（按钮不消失）
  - [ ] 渲染按 P1、P2：按钮 `type="button"`、类 `button tag category`、`lang={CONTENT_LANG}`、`aria-pressed`（按 `tagKey` 对 `value`）、`disabled={readOnly}`、`onPointerDown={keepFocus}`。带 × 的列表只列 `categoryOf` 无值的，列空时不渲染 `ul`
  - [ ] CSS 放在 `.button…:hover` 之后：上面那条规则；`.button.category[aria-pressed='true']:disabled { color: var(--muted); }`（P5）
- Verify:
  - `pnpm --dir apps/web exec vitest run src/features/post-authoring` → 全部 passed（含 `Editor.test.tsx`、`messages.test.ts`）
  - `pnpm --dir apps/web exec tsc --noEmit`、`pnpm --dir apps/web exec eslint .`、`pnpm --dir apps/web exec prettier --check .` → 退出码 0
- Commit: `feat(web): pick a post's category with one tap`

### Task 3: 端到端
- OpenSpec tasks: 1.3
- Proves: post-authoring / 点选分类标签（点一下选上再点取消；手机、键盘与只读；axe）
- Files: Test `e2e/write-tags.spec.ts`（加 `describe('点选分类标签')`，复用 `open`、`tagInput`）
- Interfaces: Consumes 组「分类」与按钮的 `aria-pressed`；保存结果用 `page.request.get(`${POSTS}/{id}`)` 的 `tags`（`id` 取自地址栏），`expect.poll` 等自动保存
- RED: 不适用。行为已在 Task 1、2 由 Vitest 走过 RED，这里只做验收；替代验证是下面的 e2e 通过。
- GREEN（用例名以「点选分类标签 / 」开头）:
  - [ ] 点一下选上，再点取消：点「软件」→ `tags` 变 `['软件']`；reload 后 `aria-pressed="true"`；再点 → `false`，`tags` 变 `[]`
  - [ ] 320px：视口 320×640，8 个按钮的 `boundingBox` 宽高都 ≥ 44，`scrollWidth <= clientWidth`
  - [ ] 键盘：聚焦「项目管理」按 Tab → 「职场」有焦点；按空格 → `aria-pressed="true"` 且焦点不动
  - [ ] 只读：照 `write-quality.spec.ts` 的 `eachTrouble` 往 `localStorage` 写 `cx-write:backup:{id}:another-page`，reload 出现「恢复」后 8 个按钮都 `toBeDisabled()`
  - [ ] axe：选上一个后，浅色与深色下没有 serious / critical（写法照 `write-quality.spec.ts` 的 `expectAccessible`）
- Verify: `make e2e E2E_ARGS="e2e/write-tags.spec.ts e2e/write-quality.spec.ts"` → 全部 passed（后者量 320px 下编辑页所有点击范围）
- Commit: `test(web): walk the category buttons end to end`

## Review Focus
1. iPhone 上拼音字母正好是分类名（`ai`）时点「AI」：应只得到「AI」，字母不残留，之后输入照常（Task 2「组字中点同一个词」；真机的输入法行为测不到）。
2. 输入框里正打着同一个词时取消该分类：离开标签区不应又加回来（Task 2「同一个词」）。
3. 已满 5 个时点分类：打了一半的字不能丢（Task 2「已满时同一个词留着」）。
4. 鼠标停在刚选上的按钮上：仍应看得出已选（Task 2 样式用例）。
5. 旧文章里写法不同的分类：只打开不改，点掉时一次去干净（Task 2「旧文章写法不同」）。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 1、Task 2 |
| 1.3 | Task 3 |

Workflow follow-up「请主人给旧文章补上分类标签」不是代码任务，归档时转告主人。
