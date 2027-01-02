# Design

## Context

见 proposal.md - Why。乙刚开通写作、没有任何文章；/write 的列表读到零条时显示「还没有文章」。

## Goals / Non-Goals

**Goals:** 否定断言只在列表读出来之后执行。

**Non-Goals:** 不改页面。

## Decisions

- **D1 以空状态作为「已读出」的信号** —— 备选：等列表接口响应 —— 空状态是用户看得到的结果，且作者窗口下不会出现 —— 协调者决定 —— arch.md 测试分层。
- **D2 同文件其余否定断言不改** —— 备选：一并加等待 —— 它们读的是服务端渲染页面或请求状态码，拿到时内容已完整 —— Agent 自定。
- **D3 走带 `skip_specs: true` 的 change，不单写 G1 停顿** —— 备选：不建 change —— sdd-standard 对纯工程改动的规定；改动只有一行，按派发任务直接实施 —— Agent 自定。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md 测试分层：端到端用 Playwright | 只改现有 e2e 用例 | 否 |

## Risks / Trade-offs

[空状态文案改动会让测试失败] → 失败是明显的，随文案一起改。

## Migration Plan

无。

## Test Strategy

临时把窗口换成作者本人：旧的两行通过、新的断言失败；换回乙后整个文件通过。

## Open Questions

无。
