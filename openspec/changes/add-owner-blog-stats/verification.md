# Verification: add-owner-blog-stats

## Implementation Evidence

- 时间：2027-01-01；commit 5285f3f3。
- 本机负载高，只跑受影响的测试，整套由 GitHub CI 跑（结果见 PR）。
- `uv run pytest tests/integration/{test_owner_stats,test_account_events,test_admin_access,test_reader_auth}.py tests/unit` → 1136 passed。
- `uv run mypy .`（214 个文件）、`ruff check`、`ruff format --check`、`make api-contract`、`tsc --noEmit` → 通过。
- RED：实现前 `test_owner_stats.py` 59 个失败（接口 404）；补充 1 改 `since` 后先失败 1 个。「每个编号各有一项」的测试写出即通过（行为原本就有）。
- Scenario → 测试：`tests/integration/test_owner_stats.py`。
- 基线自检：SQL 只在 repositories（test_layering）；不读 Cookie；无迁移；未改 `deploy/cfn`。
