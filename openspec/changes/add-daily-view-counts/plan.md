# Implementation Plan: add-daily-view-counts

Spec: openspec/changes/add-daily-view-counts/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints
- arch.md §3：`repositories` 是唯一发 SQL 的地方；表与列用 `snake_case`，时间一律 `timestamptz`；`site_view_days` 不加 `created_at` / `updated_at`（design D6 偏离 §3）；已应用的迁移文件不得修改。
- arch.md §4：ruff、mypy strict；禁止字符串拼接 SQL。
- arch.md §5：涉及数据读写的测试必须连真实 PostgreSQL；测试名包含 Requirement 或 Scenario 的名称。
- 本机负载高：只跑受影响的测试；整套交给 GitHub。

## Tasks

### Task 1: 全站每天阅读总数
- OpenSpec tasks: 1.1, 1.2, 1.3
- Proves: post-views / 全站每天阅读总数 / 全部五个 Scenario
- Files:
  - 新增 `apps/api/alembic/versions/20270101_0018_site_view_days.py`（`revision="0018"`、`down_revision="0016"`）
  - 改 `apps/api/app/content/interactions/{models,repositories,views_service}.py`
  - 改 `apps/api/tests/integration/{test_post_views,test_migrations}.py`、`deploy/README.md`
- Interfaces: 模型 `SiteViewDay(day: date 主键, views: int BigInteger)` （不带 `TimestampMixin`，只有这两列），表 `site_view_days`；`repositories.add_site_view(session, day: date) -> None`（单语句 upsert，冲突时 views+1）
- RED: `test_post_views.py` 里按五个 Scenario 写测试（名称以 `test_全站每天阅读总数__` 开头），写入失败一例用替换 `repositories.add_site_view` 抛错来证明每篇总数不变；预期因表或函数不存在而失败。`test_migrations.py` 加 0016→0018 升级建表、降级删表的测试。
- GREEN: `record_view` 里只读一次 `now = clock()`，用于去重和 `day_start(now).date()`；顺序 `add_view`、`add_site_view`、`commit`。
- Verify: `cd apps/api && uv run pytest tests/integration/test_post_views.py tests/integration/test_migrations.py tests/unit/test_view_dedupe.py tests/unit/test_layering.py`；`uv run mypy .`；`uv run ruff check . && uv run ruff format --check .`

## Review Focus
- 跨零点时去重日期与记账日期是否一致
- 两条写入是否同一事务
- 现有测试里对表集合或迁移 head 的断言

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 1 |
| 1.3 | 1 |
