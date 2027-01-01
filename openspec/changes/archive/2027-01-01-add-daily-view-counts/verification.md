# Verification: add-daily-view-counts

## Implementation Evidence

- 时间：2027-01-01；commit 130018e4。
- 本机负载高，按任务要求只跑受影响的测试，整套由 GitHub CI 跑（结果见 PR）。
- `uv run pytest tests/integration/test_post_views.py tests/integration/test_migrations.py tests/unit/test_view_dedupe.py tests/unit/test_layering.py` → 55 passed（随后 ruff format 折了一行测试，重跑该文件 30 passed）。
- `uv run mypy .`（207 个文件）、`uv run ruff check .`、`uv run ruff format --check .` → 通过。
- Scenario → 测试：六个 Scenario 对应 `tests/integration/test_post_views.py` 中以 `test_全站每天阅读总数__` 开头的测试；迁移升降级在 `test_migrations.py`。
- 基线自检：SQL 只在 repositories（test_layering 通过）；新表只有日期和次数两列（见下「修订」）；迁移只加表；没有改 `deploy/cfn`，开关仍默认关。

### 修订（2027-01-01，commit 94bf7501：按协调者补充 2 去掉两个时间列）

- RED：`test_全站每天阅读总数__记录只有日期和次数` 因表多出 `created_at`、`updated_at` 而失败。
- GREEN：`uv run pytest`（test_post_views、test_migrations、test_view_dedupe、test_layering、test_db_base）→ 59 passed；`mypy`（207 个文件）、`ruff check`、`ruff format --check` 通过。

## OpenSpec Verify

### 2027-01-01 · commit c8557ee6 · 新上下文（独立子 Agent，同时做代码复查）

CRITICAL 0。完整性 3/3 任务、1/1 需求、5/5 场景有测试。复查自跑：81 passed（含 test_post_views、test_migrations、test_author_and_reader、test_view_dedupe、test_layering），mypy、ruff 通过，`alembic heads` 只有 0018，`validate --strict` 通过。

| 级别 | 条目 | 处理 |
|---|---|---|
| WARNING 1 | add-post-review 也带迁移，CI 不要求分支最新，两边都绿时 main 可能出现两个 head | 不改代码。后合并的一方先合入 main、把 `down_revision` 接到对方、重跑 CI；写进 PR 说明、design Risks 与交付报告 |
| SUGGESTION 1 | D6 说时间戳不指向任何文章，不准确 | 随后按协调者补充 2 去掉两个时间列（D6 重写） |
| SUGGESTION 2 | 没有并发计数的测试 | 已补（40ce687c，该文件 31 passed） |
| SUGGESTION 3 | 当天总数写失败时该读者当天这篇不再计 | 与原行为一致，记入 design Risks |
| SUGGESTION 4 | 证据缺 RED 记录与 CI 结果 | RED：实现前新测试因表不存在而失败（见实现子 Agent 报告）；CI 结果见下 |

### 2027-01-01 · commit 94bf7501 · 新上下文（增量复查）

CRITICAL 0。代码、迁移、模型一致，没有别处读被去掉的列；`alembic heads` 只有 0018；test_post_views 与 test_migrations 48 passed；`validate --strict` 通过。

| 级别 | 条目 | 处理 |
|---|---|---|
| WARNING 1 至 3 | 本文件缺修订小节、缺改后的证据、场景数过时 | 已补（本次） |
| SUGGESTION 1 | 跑过旧 0018 的本地库会多两列 | 记入 design D4 |

## Baseline Compliance

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 | 本机只跑受影响测试；PR #36 的 make-check 与 e2e | 见 PR 检查 |
| arch.md §3 分层与数据库约定 | SQL 只在 repositories（test_layering）；snake_case；不带两个时间列 | 偏离，design D6，按主人授权 |
| arch.md §3 迁移 | 0018 只加表，升降级测试通过，单一 head | 符合 |
| arch.md §4 | ruff、mypy 通过；语句参数化；无新增日志 | 符合 |
| arch.md §5 | 真实 PostgreSQL；测试名含需求名 | 符合 |
| arch.md §7 隐私 | 只有日期和次数 | 符合 |
| docs/baseline/design.md | 无界面改动 | 不适用 |
