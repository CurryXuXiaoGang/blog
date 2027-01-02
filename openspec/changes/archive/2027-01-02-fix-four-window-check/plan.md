# Implementation Plan: fix-four-window-check

Spec: openspec/changes/fix-four-window-check/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints

- 「绿」以 docs/baseline/arch.md 定义的测试命令为准；本机只跑这一个 e2e 文件（协调者要求），整套由 GitHub 跑。
- 一行改动由派发的 worker 自己做，不派子 Agent（协调者要求）。

## Tasks

### Task 1: 等列表读出来再断言
- OpenSpec tasks: 1.1
- Proves: 无 spec 改动（skip_specs）
- Files: apps/web/e2e/open-writing-acceptance.spec.ts
- Interfaces: 无
- RED: 临时在作者窗口上先跑旧的两行、再跑新的两行；旧的通过，新的失败。
- GREEN: 换回乙的窗口。
- Verify: `E2E_ARGS="e2e/open-writing-acceptance.spec.ts" scripts/e2e.sh`

## Review Focus

- 空状态只在列表确实读到零条时出现。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
