# Verification

## Implementation Evidence

绿灯（整套 `make check`）与 e2e 由 PR 的 CI 跑，本机只跑相关测试。目前还没有推送和 PR，两样都没跑过。

**实施停在 Task 1 之后**：测量（1.1）超过 100 毫秒，按 design D18 与任务要求停下，没有改查询。Task 2 到 6 没有开始。

### Task 0

`openspec validate add-post-rankings --strict`：valid；另有一条 INFO「taxonomy MODIFIED … not found」，因为本分支叠在还没归档的 `add-home-categories`、`add-list-details` 上（D20），归档前要再核。

### Task 1（commit `c0adceb1`）

先失败：

- `uv run pytest tests/integration/test_post_list_sort_api.py`（改代码前）：20 failed、2 passed。原因是 `sort` 被忽略（顺序不对、200 而不是 400 / 404、没有 `sorts`）。
- 通过的 2 个是 likes、views 的「平手翻页」：时间和数字都相同时旧次序本来就满足。改完后做了变异检查：把 id 次序改成正序，两个都失败。
- `test_review_privacy.py` 加两个出口后、改代码前是 6 passed（`sort` 被忽略，两个出口返回的是首页）。它守的是实现，从没红过。

后通过（写代码的子代理跑过后，协调会话又跑了一遍）：

| 命令 | 结果 |
|---|---|
| `uv run pytest tests/integration/test_post_list_sort_api.py` | 22 passed |
| `uv run pytest tests/integration/test_post_list_api.py` | 48 passed |
| `uv run pytest tests/integration/test_post_browsing_api.py` | 37 passed |
| `uv run pytest tests/integration/test_review_privacy.py` | 6 passed |
| `uv run ruff check .`、`uv run mypy .` | 通过（245 个文件） |
| `make api-contract` | PASSED |
| `pnpm --dir apps/web exec tsc --noEmit` | 退出 0 |
| `vitest run src/app/tags/page.test.tsx --maxWorkers=2` | 61 passed |

红灯之外失败过的：用系统 `python3` 跑改文件脚本 TypeError（版本旧，没写入任何东西）；ruff 一次 I001（导入次序，已修）；tsc 一次 TS2741（`tags/page.tsx` 手写的空列表缺 `sorts`，已补）；测量脚本第一次 NotNullViolation（造数据的 SQL 写错，已修）。

任务评审（新上下文，只读）：规格符合；Critical、Important 无；Minor 1 条：`list_posts` 的 `likes_enabled` / `views_enabled` 与现有 `with_likes` / `with_views` 传的是同两个设置，按计划的接口保留。评审确认默认的 latest 查询（条件、连表、列、次序）没有变。

### 测量（1.1）

经 `services.list_posts`，每页 10 篇；200 位作者、5000 篇（正文约 2 KB）、10 万个赞（分布不均）、2500 篇有阅读量，已 ANALYZE，每种先热身一次不记。单位毫秒。临时测试文件已删，没有提交。

第一次（负载约 388）：

| 情形 | 5 次 |
|---|---|
| latest 第 1 页 | 9.3 8.0 6.1 6.5 6.6 |
| latest 末页（500） | **337.6** 60.0 59.7 58.0 43.4 |
| likes 第 1 页 | 23.1 20.5 20.3 20.2 21.2 |
| likes 末页（500） | 70.7 88.3 83.8 71.8 58.1 |
| views 第 1 页 | 13.3 13.8 11.5 10.3 10.0 |
| views 末页（250） | 42.7 44.1 43.9 45.4 30.1 |
| 分类 AI 的 likes 末页（56） | 20.0 19.8 20.5 20.3 21.8 |

第二次（为了参照另跑的，负载约 397）：

| 情形 | 5 次 |
|---|---|
| latest 第 1 页 | 6.8 6.9 8.8 8.7 14.5 |
| latest 末页（500） | **160.1** 61.1 60.4 **113.3** 83.7 |
| likes 第 1 页 | 36.1 38.1 27.9 28.8 23.8 |
| likes 末页（500） | 85.7 71.6 74.6 86.7 83.6 |
| views 第 1 页 | 9.4 9.3 9.4 9.3 11.7 |
| views 末页（250） | 53.5 47.8 50.1 62.5 67.0 |
| 分类 AI 的 likes 末页（56） | 48.7 28.4 27.0 23.8 26.2 |

超过 100 毫秒的是 337.6、160.1、113.3，都在 latest 末页。这个查询本 change 没有改它的条件和次序。likes、views 最高 88.3。慢的原因没有查（没跑 EXPLAIN）。
