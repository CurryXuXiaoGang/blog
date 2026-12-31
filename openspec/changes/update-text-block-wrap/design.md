# Design

## Context

见 proposal.md。所有代码块由同一个组件呈现，文章页与预览页共用；语言名取自 `language-*` 类名。现有样式对所有 `pre` 用 `white-space: pre` 加横向滚动，并给每个 `pre` 设 `tabIndex={0}` 供键盘滚动。「复制」用的是渲染前取出的原文，与版式无关。

## Goals / Non-Goals

**Goals:** 只改 `text` 代码块的显示与键盘停靠点。

**Non-Goals:** 不改渲染管线、复制逻辑和其他样式。

## Decisions

G1 批准来源：待办 144，owner 回答 e3325（2026-12-31）「可以，做好就上线」，对应问题 e3320「标成 text 的代码块自动换行，做好、复查和检查都通过后由我合并上线，可以吗？」（「我」指协调者）。owner 批准的只有 O 条；owner 没有逐个阅读这些产物，协调者授权在规划与 O 条一致且 `validate --strict` 通过时批准规划。

- **O1 只让标成 `text` 的代码块换行，其他代码照旧左右滑；复制内容不变；接受页面变长；已发布文章上线即生效** —— 来源：人确认（owner，e3325；说明附手机改前改后对比图）。
- **C1 只认 `text` 这一个标注**（不含未标语言、`plaintext`、`txt`；大小写沿用现有取语言名的写法）—— 来源：协调者定。
- **C2 `white-space: pre-wrap`，保留作者的换行与空格，长网址可从中间断开，不撑宽页面** —— 来源：协调者定。
- **C3 剪贴板内容逐字不变，选中复制也不多出换行** —— 来源：协调者定。
- **C4 换行的 `pre` 去掉 `tabIndex={0}`，`role`、`aria-label`、`lang` 不变** —— 理由：它不再滚动，停靠点没有用处；axe 的 `scrollable-region-focusable` 只管可滚动区域；键盘读者仍能 Tab 到「复制」—— 来源：协调者定。
- **C5 不改字号、行距、边框和顶部一行** —— 来源：协调者定。
- **C6 主规格用 MODIFIED 加一个 Scenario，设计基线 §5「代码块」一行直接改** —— 理由：基线写着「横向滚动不换行」，不改就与规格冲突 —— 来源：协调者定 —— 依据：sdd-standard §1（改基线在同一分支，由维护人评审）。
- **D1 代码块组件在语言名等于 `text` 时给 `pre` 加一个类，样式写在 `post.module.css`** —— 备选：按内层 `code.language-text` 写 CSS 选择器 —— 理由：去掉 `tabIndex` 本来就要在组件里判断，一处判断两处用；手写 HTML 的 `<code class="language-text">` 顶部同样显示「text」，一并换行 —— 来源：Agent 自定 —— 依据：arch.md §4。
- **D2 用 `overflow-wrap: anywhere`** —— 备选：`break-word` —— 理由：`break-word` 不缩小最小内容宽度，手写 HTML 表格里的长网址仍会撑宽；`anywhere` 会 —— 来源：Agent 自定。
- **D3 `overflow-x: auto` 保留不动** —— 备选：换行块改回 `visible` —— 理由：没有超宽内容时它不起作用；手写 HTML 塞进超宽元素时仍不撑宽页面 —— 来源：Agent 自定。
- **D4 设计基线那一行在实施阶段单独一个 `docs:` 提交** —— 备选：随规划提交 —— 理由：仓库惯例是基线与实现一起落地（如 b278bc3、2702ad1）—— 来源：Agent 自定。改后文字：「`text` 代码块自动换行，其余横向滚动不换行；右上角显示语言与「复制」按钮；复制后有文字反馈」。
- **D5 设计基线 §8「代码块与表格在自己的容器内滚动」不改** —— 理由：它讲的是超宽内容不撑宽页面，换行的块没有超宽内容 —— 来源：Agent 自定。
- **D6 无障碍检查写在 `post-reading.spec.ts`，单元测试并入 `renderMarkdown.test.tsx`** —— 备选：`post-quality.spec.ts`、新建组件测试文件 —— 理由：同一需求的测试放一处，现成的渲染辅助可用 —— 来源：Agent 自定 —— 依据：arch.md §5。
- **D7 选中后用键盘复制时，比对忽略末尾的一个换行** —— 备选：要求逐字相等 —— 理由：代码块内容本身以换行结尾，选中整块可能带上它，与换行显示无关；「复制」按钮仍要求逐字相等 —— 来源：Agent 自定。
- **D8 受影响的 e2e 文件为 `post-reading`、`write-preview`、`post-quality`、`keyboard`** —— 备选：只跑前两个 —— 理由：后两个覆盖文章页的无障碍与键盘操作 —— 来源：Agent 自定 —— 依据：arch.md §5。
- **D9 删掉 `pre` 上的 `eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex`** —— 理由：`tabIndex` 变成条件值后，ESLint 报这条指令没有被用到；不是放宽检查 —— 来源：Agent 自定。
- **D10 在 plan 之外加三类断言：鼠标拖选后复制、画面上的缩进与空行位置、Tab 顺序跳过换行块** —— 理由：前两类是协调者对实施阶段的要求；Tab 顺序直接证明 C4 —— 来源：前两类协调者定，Tab 顺序 Agent 自定。
- **D11 鼠标拖选用例把视口高度设为 1600，「点复制」与全选用例用 320 宽** —— 理由：整块可见，拖选中途不滚动；320 宽时各长行确实换行 —— 来源：Agent 自定。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | 实施完成时全量运行 | 否 |
| arch.md §3 目录 | 改动在 `features/post-reading/` | 否 |
| arch.md §4 TypeScript strict、注释写为什么 | 组件里一处布尔判断 | 否 |
| arch.md §5 分层与可追溯 | 见 Test Strategy，测试名含需求名 | 否 |
| arch.md §9、§10 | 无新目录与依赖；Impact 见 proposal | 否 |
| design.md §5 代码块「横向滚动不换行」 | 同一分支改这一行（C6、D4） | 偏离基线：design.md §5。理由见 O1；随 G1 按上述授权批准 |
| design.md §7 键盘、axe | 换行块无需滚动；深浅色各跑 axe | 否 |
| design.md §8 320px 无横向滚动条 | e2e 在 390 与 320 查 | 否 |
| design.md §10 令牌 | 不新增颜色、字号、间距 | 否 |
| prod.md §8 AC-1 至 AC-6 | 只改版式，不涉及可见范围、登录、外部服务、成本、个人数据与页面状态 | 不适用 |

## Risks / Trade-offs

- [`text` 块里放对齐的字符画或表格，换行后错位] → owner 只批准了换行这一种行为，作者可改用别的标注。
- [文章变长] → owner 已接受（O1）。

## Migration Plan

无。回滚用 `deploy/rollback.sh <上一标签>`。

## Test Strategy

| Scenario | 测试层 | 证明方式 |
|---|---|---|
| text 代码块换行 | 前端单元 | `renderMarkdown.test.tsx`：哪些块有 `tabindex` |
| text 代码块换行 | E2E | `post-reading.spec.ts`：两种宽度、两种复制、其他块仍滚动、深浅色 axe；`write-preview.spec.ts`：预览页换行 |
| 复制代码、剪贴板不可用、手写换行的代码块 | 现有测试 | 不改 |

## Open Questions

无。
