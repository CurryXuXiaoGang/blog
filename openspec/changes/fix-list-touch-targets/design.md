# Design

## Context

见 proposal.md。五种列表共用标题链接的样式，翻页共用一个组件；两处在 1024px 以下只有高度、没有宽度。范围由协调者 2027-01-02 定。

## Goals / Non-Goals

**Goals:** 只改 `features/post-listing/PostList.module.css`。
**Non-Goals:** 不改组件与文字；排行榜已有的 `min-width` 不动。

## Decisions

- **D1 两处都用看不见的点击范围（`::after`），居中，宽 `max(100%, --tap-target)`、高同盒子，只在 1023.98px 以下** —— 备选：`min-width` —— 翻页是居中的一排，加宽盒子会把页码和另一个链接挤开；标题的盒子加宽会让短标题的键盘焦点框变宽（一个汉字约从 18px 到 44px） —— 扩大到 44×44、样子不变、相邻不重叠：人确认（协调者 2027-01-02）；两处都用看不见的范围这一做法：Agent 自定 —— docs/baseline/design.md §7。
- **D2 标题的点击范围向左伸进卡片内边距**（一个汉字约 13px，内边距 16px） —— 备选：左对齐、只向右伸 —— 与全站 `.tap-target` 一样居中，现有量法直接可用；左边没有别的可点元素 —— Agent 自定。
- **D3 不复用全局 `.tap-target` 类** —— 备选：在组件上加类名 —— 它在所有宽度生效，且要改两个组件 —— Agent 自定 —— arch.md §4。
- **D4 翻页组件的其他用处一起变大点击范围**：排行榜、「我的」收藏、写作页列表与图库、后台两个列表 —— 备选：只给读者列表 —— 同一个组件、同一条触摸要求；看得见的样子不变 —— Agent 自定。排行榜标题用同一样式，`::after` 与它已有的 44px 盒子重合，无变化。

- **D5 盒子宽度按「文字宽与 24px 的较大者」判定** —— 备选：按文字宽 —— 全站链接本来就有 24px 最小宽度，一个汉字和两个字母的标题改动前盒子就是 24px —— Agent 自定（实施时发现，规划批准后更正规格措辞） —— docs/baseline/design.md §7。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| docs/baseline/design.md §7 目标尺寸 | 移动端 44×44 | 否 |
| docs/baseline/design.md §7 焦点 | 焦点框样式与大小不变 | 否 |
| docs/baseline/design.md §8 320px | 伸出部分在卡片内，不出横向滚动条 | 否 |
| docs/baseline/design.md §10 只用令牌 | `--tap-target` | 否 |
| arch.md §2 | 本机跑相关测试与对假接口的端到端；`make check`、`make e2e` 由 PR 的 CI 跑 | 否 |
| arch.md §5 | 端到端测试名含 Requirement 名 | 否 |
| arch.md §6 首屏脚本 | 不改脚本 | 否 |
| prod.md §8 AC-1 至 AC-6 | 不改内容、登录、成本、个人数据 | 不适用 |
| prod.md §8 AC-7 | 没有新文字；中英文都量 | 否 |

## Risks / Trade-offs

- [看不见的范围以后可能压住新加的相邻链接] → 端到端查不重叠，根字号 32px、宽 320px 也查。

## Migration Plan

无。

## Test Strategy

| Scenario | 层 |
|---|---|
| 中文界面的短标题与翻页 | Playwright：`apps/web/e2e/list-tap-targets.spec.ts` |
| 英文界面的翻页 | 同上 |
| 样子不变 | 同上（盒子宽、左边缘、聚焦时焦点框在链接自己的盒子上）；另在本机做一次改前改后的文字盒子与位置比对，记入 verification.md |

## Open Questions

无。
