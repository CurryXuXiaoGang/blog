# Implementation Plan: fix-slow-machine-tests

Spec: openspec/changes/fix-slow-machine-tests/
Execution: superpowers:subagent-driven-development（本次由派活方要求自己做，见 design D5）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints

- 只改 `apps/api/tests/`，不改产品代码，不放宽测试守的行为。

## Tasks

### Task 1: 计时测试不拿墙上的钟和短上限比
- OpenSpec tasks: 1.1、1.2
- Proves: 无（skip_specs）
- Files: `tests/integration/{test_request_bodies,test_account_places,test_leave_while_busy,test_media_in_flight,test_review_while_busy,test_readyz,test_storage}.py`、`tests/unit/test_write_places.py`
- Interfaces: 无
- RED: 旧测试在随机停顿下失败
- GREEN: design D1 至 D4
- Verify: 上面的文件通过；ruff、mypy；反向证明与 30 次连跑记入 verification.md
- Commit: `test(api): do not fail the release when the machine is slow`

## Review Focus

- 放宽以后，去掉被守的行为是否仍会失败。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1、1.2 | 1 |
