# Verification: add-daily-view-counts

## Implementation Evidence

- 时间：2027-01-01；commit 130018e4。
- 本机负载高，按任务要求只跑受影响的测试，整套由 GitHub CI 跑（结果见 PR）。
- `uv run pytest tests/integration/test_post_views.py tests/integration/test_migrations.py tests/unit/test_view_dedupe.py tests/unit/test_layering.py` → 55 passed（随后 ruff format 折了一行测试，重跑该文件 30 passed）。
- `uv run mypy .`（207 个文件）、`uv run ruff check .`、`uv run ruff format --check .` → 通过。
- Scenario → 测试：五个 Scenario 对应 `tests/integration/test_post_views.py` 中以 `test_全站每天阅读总数__` 开头的测试；迁移升降级在 `test_migrations.py`。
- 基线自检：SQL 只在 repositories（test_layering 通过）；新表只有日期、次数和两个时间列；迁移只加表；没有改 `deploy/cfn`，开关仍默认关。
