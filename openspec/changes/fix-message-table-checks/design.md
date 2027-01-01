# Design

## Context

做法由协调者在 2027-01-02 的任务里给定；主人授权过夜进行，原话「要快一点！能并行的就并行！」。规划写完直接实施，没有单独停下等确认。`lib/page-descriptions.ts` 来自还没合并的 PR #49，本分支先合入了它。

## Goals / Non-Goals

**Goals:** 少写一种语言、英文里误填中文、留空，都会让检查失败。
**Non-Goals:** 不改文字，不做跨表的通用检查工具。

## Decisions

- **D1 `readMessages.ts` 拆成 `zh`、`en: Record<ReadKey, string>`，`readText = { zh, en }`** —— 写法照 `post-reactions/messages.ts` —— 协调者决定。
- **D2 每份表一条按 key 展开的测试** —— 备选：一个测试文件查所有表 —— 失败时直接看到是哪个 key；和现有两份同类测试写法一致 —— Agent 自定。
- **D3 `messages.ts` 的 `otherLanguage` 是唯一例外** —— 英文界面上的语言按钮就写「中文」；测试里断言它恰好是「中文」，不是整条跳过 —— Agent 自定。
- **D4 英文也查不是空的** —— 任务只要求查中文 —— 空的英文同样能通过「没有中文」 —— Agent 自定。
- **D5 `page-descriptions.ts` 导出它的表** —— 备选：测试里列三个页面名 —— 查全表，以后加页面不用改测试 —— Agent 自定。表里的 `en` 按 `zh` 定类型（`Record<PageKey, string>`），少写一种语言时类型检查失败 —— 依据任务「page-descriptions.ts 也一起」 —— Agent 自定。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2 绿灯 | 本机跑相关文件，`make check` 与 `make e2e` 由 PR 的 CI 跑 | 否 |
| arch.md §4 | `strict`，不用 `any` | 否 |
| arch.md §5 | `skip_specs`，没有 Scenario；测试名含 site-language 的需求名或所在能力 | 否 |
| arch.md §6 首屏脚本 | 只加类型，内容不变；看 CI 量的数 | 否 |

## Risks / Trade-offs

无

## Migration Plan

无

## Test Strategy

每一处先改坏、看现在的检查放过，再补检查、同样改坏、看它失败，再还原。

## Open Questions

无
