# Design

## Context

见 proposal.md。页面对次数类原因只取状态接口的当前回答，名额满的提示是固定文字，都不读网址里的秒数。

## Goals / Non-Goals

**Goals:** 网址不泄露三个代码之外的原因。**Non-Goals:** 改页面显示、接口响应或日志配置。

## Decisions

- **D1 允许清单：只写 `export_busy`、`export_limit`、`export_spent`，其余写 `refused`** —— 备选：屏蔽清单 —— 以后新增的代码默认不写出 —— 人确认（协调者决定）—— arch.md §4、§7
- **D2 去掉 `wait` 参数** —— 备选：保留 —— 页面不用它 —— 人确认（协调者决定）—— arch.md §7
- **D3 归档后另开本 change，同一分支、同一 PR** —— 备选：手改主规格 —— 主规格只能经归档更新 —— 人确认（协调者决定）—— sdd-standard
- **D4 沿用当前分支与目录，不用 `feature/<change-id>` worktree** —— 备选：新建 worktree —— 改动属于同一 PR —— 人确认（任务单指定）

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §3 分层 | 只改路由层的网址拼接 | 否 |
| arch.md §5 测试分层、可追溯 | 接口集成测试与页面单元测试，名称含需求名 | 否 |
| arch.md §7 安全与隐私 | 访问日志里少记个人相关原因 | 否 |
| design.md 界面规范 | 页面显示与文字不变，AC-7 沿用原有中英文测试 | 否 |
| prod.md AC-1 至 AC-6 | 不新增内容、功能或数据；AC-2 的拒绝原因仍由页面说明 | 否 |

## Risks / Trade-offs

- [排查时网址不再说明原因] → 看应用日志与接口响应

## Migration Plan

无。旧网址里的其他代码仍显示「没有导出成功」。

## Test Strategy

- 网址不说明别的原因、名额满时直接打开、下载程序照旧：后端集成 `test_author_export.py`
- 页面显示不变：`DataPanel.test.tsx`、write/data 页面测试
