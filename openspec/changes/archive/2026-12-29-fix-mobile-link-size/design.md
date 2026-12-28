# Design

## Context

见 proposal.md。页眉链接为 `min-height/min-width: var(--space-6)`（24px），页脚链接 `min-height` 24px；页眉、页脚内边距各 16px，上下有 10px 余量。

## Goals / Non-Goals

**Goals:** 四个链接的点击范围 ≥ 44×44，外观基本不变。
**Non-Goals:** 不改站名、正文、列表与分页链接；不改配色与字号。

## Decisions

- **D1 用居中的透明伪元素扩大点击范围**（全局类 `tap-target` 的 `::after`，尺寸为 `100%` 且最小 `--tap-target`）—— 备选：加大链接盒子再用负外边距抵消 —— 伪元素不改盒子，文字、下划线、焦点环、页眉页脚高度都不动 —— Agent 自定 —— design.md §7、§8
- **D2 页眉导航间距由 `--space-4` 改为 `--space-5`** —— 备选：保持 16px，两个范围重叠 2px（「首页」实际不足 44 宽）；或让范围偏向一侧（不再以文字为中心）—— 代价是「账号」右移 4px —— Agent 自定 —— design.md §4、§7
- **D3 页脚不加行间距** —— 备选：原定把行间距设为 `--space-5` —— 320px 起的宽度下，链接要大到约 35px 字号才会换行，那时每个链接本身已高过 44px，伪元素在竖直方向不再外扩，两行不会重叠；加行间距是用不上的代码（任务评审发现后撤掉）—— Agent 自定 —— design.md §8
- **D4 所有视口宽度都生效，不按手机断点限定** —— 备选：只在 `< 640px` 生效 —— 手机横屏宽度超过 640px；伪元素不可见，只有 D2 的 4px 在宽屏上可见 —— Agent 自定 —— design.md §7、§8
- **D5 新增令牌 `--tap-target: 44px`** 写在 `tokens.css` —— 备选：`calc(var(--space-12) - var(--space-1))` —— 语义清楚；用 px 是因为它是手指尺寸，不随字号缩放 —— Agent 自定 —— design.md §2.1
- **D6 工作区沿用派发时的 Orca worktree，分支改为 `feature/fix-mobile-link-size`** —— 备选：另建 `.worktrees/fix-mobile-link-size` —— 会话根目录已是这个独立 worktree，换目录不会改变会话根目录；目录位置与 CLAUDE.md 硬性规则 4、12 不一致 —— Agent 自定
- **D7 G1 与合并由 owner 2026-12-28 的授权代替逐次确认**（任务派发说明原文：明早上班前有效，可自己开 PR 并合并，前提是没有泄漏密钥、密码等；需要主人批准规划或合并的关口按此处理，记在待办 103 上）。手机验收与代码人工审阅不在授权内，记「未做」—— 人确认

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| docs/baseline/arch.md §3 前端结构 | 只改 `components/`、`app/globals.css`、`styles/tokens.css` | 否 |
| docs/baseline/arch.md §4 TypeScript | 只加 className | 否 |
| docs/baseline/arch.md §5 测试分层 | 尺寸用 Playwright 量 | 否 |
| docs/baseline/design.md §2.1 令牌 | 尺寸与间距只引用令牌 | 否 |
| docs/baseline/design.md §5 链接 | 下划线与悬停行为不变 | 否 |
| docs/baseline/design.md §7 目标尺寸 | 移动端 44×44 | 否（站名链接不在本次范围） |
| docs/baseline/design.md §8 响应式 | 320px 无横向滚动 | 否 |

## Risks / Trade-offs

- [伪元素挡住邻近内容的点击] → 范围只伸进页眉页脚自己的 16px 内边距，e2e 查两两不重叠
- [悬停范围随之变大，下划线会更早出现] → 可接受
- [真机手指点按与桌面 Chromium 量法有差异] → 主人上线后在手机上查看

## Migration Plan

无。回滚用 `deploy/rollback.sh <上一个标签>`。

## Test Strategy

全部 Scenario 由端到端层证明（新文件 `apps/web/e2e/tap-target.spec.ts`）：用 `elementFromPoint` 在链接文字中心四周取点，量出实际命中的宽高；量可见盒子、页眉页脚高度与横向滚动。

## Open Questions

无
