# Design

## Context

做法由协调者在 2027-01-02 的任务里给定；主人授权过夜进行，原话「要快一点！能并行的就并行！」。规划写完直接实施，没有单独停下等确认。`lib/page-descriptions.ts` 来自还没合并的 PR #49，本分支先合入了它。

## Goals / Non-Goals

**Goals:** 少写一种语言、英文里误填中文、留空，都会让检查失败；新加的字表不会漏查。
**Non-Goals:** 不改文字。

## Decisions

- **D1 `readMessages.ts` 拆成 `zh`、`en: Record<ReadKey, string>`，`readText = { zh, en }`** —— 写法照 `post-reactions/messages.ts` —— 协调者决定。
- **D2 `src/message-tables.test.ts` 用同一段代码查所有字表，每份表一条用例，失败时列出有问题的 key** —— 备选：每份表一个测试文件（原来的做法，独立复查以后换掉，重复的已删） —— 三样检查只写一次，不会有的表查了、有的表漏一样 —— 独立复查提出，协调者决定。
- **D3 `messages.ts` 的 `otherLanguage` 是唯一例外** —— 英文界面上的语言按钮就写「中文」；测试里断言它恰好是「中文」，不是整条跳过；中文界面上的「English」由页眉的测试守着 —— Agent 自定。
- **D4 英文也查不是空的** —— 任务只要求查中文 —— 空的英文同样能通过「没有中文」 —— Agent 自定。
- **D5 `page-descriptions.ts` 导出它的表** —— 备选：测试里列三个页面名 —— 查全表，以后加页面不用改测试 —— Agent 自定。表里的 `en` 按 `zh` 定类型（`Record<PageKey, string>`），少写一种语言时类型检查失败 —— 依据任务「page-descriptions.ts 也一起」 —— Agent 自定。
- **D6 ESLint「界面文字不写死中文」的名单和查过的字表要对得上，两个方向都查** —— 名单里有、没查：失败，并说明加到 `TABLES` 还是 `NOT_TABLES`；查了、名单里没有：失败 —— 独立复查提出，协调者决定。
- **D7 名单直接从 `eslint.config.mjs` 读** —— 备选：在测试里抄一份 —— 抄的会过时。加载配置慢（忙的机器上约一分钟），放在 `beforeAll` 里单独计时，和 `lint-rules.test.ts` 一样 —— Agent 自定。
- **D8 例外 `lib/categories.ts` 先写进来，文件还不存在时不算对不上** —— 它由还没合并的 `add-category-picker`、`add-home-categories` 带来，先后顺序不定 —— 例外：协调者决定；先写：Agent 自定。
- **D9 只查值，不查 key** —— `add-home-categories` 的 `categoryLabels.ts` 的 key 本身是中文 —— 协调者决定。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2 绿灯 | 本机跑相关文件，`make check` 与 `make e2e` 由 PR 的 CI 跑 | 否 |
| arch.md §4 | `strict`，不用 `any` | 否 |
| arch.md §5 | `skip_specs`，没有 Scenario；测试名含 site-language 的需求名或所在能力 | 否 |
| arch.md §6 首屏脚本 | 只加类型，内容不变；看 CI 量的数 | 否 |

## Risks / Trade-offs

- [带新字表的分支合入本 change 以后，测试会失败，要加一行] → 这正是目的；失败信息说明怎么加。

## Migration Plan

无

## Test Strategy

每一处先改坏、看现在的检查放过，再补检查、同样改坏、看它失败，再还原。

## Open Questions

无
