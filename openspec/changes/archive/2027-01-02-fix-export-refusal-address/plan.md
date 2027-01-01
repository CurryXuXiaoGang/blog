# Export Refusal Address Implementation Plan

Spec: openspec/changes/fix-export-refusal-address/
Execution: superpowers:subagent-driven-development（本次不派实现子代理：改动在建 change 前已写好，任务单要求只复核）

**Goal:** 转回页面的网址不说明三个代码之外的被拒原因。

## Global Constraints

- arch.md §5：每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称
- 允许写出的代码：`export_busy`、`export_limit`、`export_spent`；其余 `refused`

## Tasks

### Task 1: 限定网址参数
- OpenSpec tasks: 1.1
- Proves: author-data / 直接打开下载地址被拒时回到页面 / 网址不说明别的原因、名额满时直接打开、下载程序照旧
- Files: `apps/api/app/content/author_data/router.py`、`apps/api/tests/integration/test_author_export.py`、`apps/web/src/features/author-data/DataPanel.test.tsx`
- Interfaces: `_back_to_page(refused: DomainError) -> Response`
- RED: 后端新断言在旧代码上失败（任务单记录 10 failed, 1 passed）；页面测试改前改后都通过
- GREEN: 303 到 `/write/data?refused=<代码或 refused>`
- Verify: `uv run pytest tests/integration/test_author_export.py`、`npx vitest run src/features/author-data/DataPanel.test.tsx src/app/write/data/page.test.tsx`

## Review Focus

无未覆盖项：代码缺失、未知代码、清单外代码都有测试。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
