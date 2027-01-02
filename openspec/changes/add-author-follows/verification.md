# Verification: add-author-follows

## Implementation Evidence

### Task 1：表、迁移与测量（2027-01-02，在 `dac1caef` 加本任务改动上）

先失败（改代码前）：

- `uv run pytest tests/integration/test_migrations.py -k author_follows`：1 failed，`Can't locate revision identified by '0022'`。
- `uv run pytest tests/integration/test_migrations.py tests/integration/test_database_error_logs.py`：收集失败，`No module named 'app.content.follows'`。
- 加模型后、登记前，`uv run pytest tests/integration/test_author_leave.py -k 删除`：2 failed、19 passed，`owned_tables` 的表名集合断言。

后通过：

| 命令 | 结果 |
|---|---|
| `uv run pytest` 的 `test_migrations`、`test_database_error_logs`、`test_author_leave`、`test_author_export`、`test_account_events`、`test_reader_data`、`test_reader_erasure`、`test_credential_privacy`、`test_author_and_reader` | 251 passed |
| `uv run ruff check`、`ruff format --check`、`uv run mypy .` | 通过（248 个文件） |

### 「喜欢」测量

PostgreSQL 16.16 容器。200 位作者（含账号编号为空的站长）、5000 篇已发布、10 万条关注（其中一个读者关注全部 200 人），每篇有阅读数和 4 个赞，`ANALYZE` 之后量。语句是现有的 `list_published`（第 1 页 10 篇，带阅读数与点赞数）与 `count_published`，过滤条件加 Task 3 要写的 `EXISTS`（`author_follows` 连 `author_profiles`，归属用 `same_owner`）。这个 `EXISTS` 是用临时的 monkeypatch 注入 `_browsed` 的。耗时在应用侧计，含往返；第 1 次含语句编译。一次性测试文件量完即删。

单位毫秒，读者关注全部 200 人，总数 5000：

| 次 | 第 1 页 | 总数 |
|---|---|---|
| 1 | 15.0 | 7.6 |
| 2 | 4.8 | 3.8 |
| 3 | 2.8 | 3.1 |
| 4 | 2.5 | 3.0 |
| 5 | 2.8 | 3.1 |

- 对照（过滤确实生效）：关注一半作者的读者总数 2500，没有关注任何人的读者 0。
- 负载（`uptime` 的 1、5、15 分钟）：量之前 25.30 31.87 30.66，量之后 23.84 31.35 30.49。
- 同一天稍早不带对照的一轮：第 1 页 2.8 到 20.5，总数 3.1 到 8.9，负载 28.36 → 26.97。
- 结论：都低于 100 毫秒。

## OpenSpec Verify

## Baseline Compliance

## Human Acceptance
