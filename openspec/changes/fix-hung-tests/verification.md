# Verification: fix-hung-tests

## Implementation Evidence

时间 2027-01-01；代码与断言的最终提交 `cc579034`，下列收尾命令在 `6c9b5c2e`（其后只有记录）上运行。本机 8 核，负载 3–7。

### 全量检查

| 命令 | 结果 |
|---|---|
| `uv run ruff check .`、`ruff format --check .`、`mypy .`（apps/api） | 通过；206 个源文件 |
| `uv run pytest -q`（apps/api，排锁） | 2195 passed，425 秒 |
| `python deploy/tests/assert_workflow.py` | 17 条全过 |
| `bash scripts/deploy-check.sh`（排锁，在 `2a273b50` 上） | 退出 0；`deploy/tests/run.sh` 133 通过 0 失败；shellcheck 通过，actionlint 未安装、跳过 |
| `openspec validate fix-hung-tests --strict` | 通过 |
| `make check` 整套 | 本机未跑（不装前端依赖），看 PR 的 make-check 作业 |

### 卡住的证明（临时测试，未提交，已删除）

`uv run pytest -q <测试> -o faulthandler_timeout=5`（强退设置取自 pyproject）：

| 情形 | 退出码 | 用时 | 输出里的名字 |
|---|---|---|---|
| 异步 `await asyncio.sleep` | 1 | 6 秒 | 提示行 + 堆栈中的改名线程 |
| 同步 `time.sleep` | 1 | 5 秒 | 同上，另有测试自身的帧 |
| fixture setup 里卡住 | 1 | 6 秒 | 提示行 + 改名线程 |
| 测试先失败、teardown 里卡住 | 1 | 5 秒 | 同上 |
| 灾难性正则（GIL 不放） | 1 | 6 秒 | 只有堆栈（改名线程与测试帧），无提示行 |

修改前（只加超时设置）：异步与 fixture 两种的输出里没有测试名；teardown 那种跑满 12 秒、不停。

### 测试容器

临时集成测试在启动数据库后卡住（时限 60 秒），只按本次会话标签查询：退出前有 `postgres:16.16` 与 `ryuk` 两个容器，强退 40 秒后两项查询都为空。没有手动停或删任何容器。

### 时限依据

- 单条测试：本机最长 7.5 秒（整套），节能核上最长 18 秒（最慢的 7 个文件）；GitHub 日志两行进度之间最长 28 秒（任务给出，本次未复查）。取 300 秒。
- 作业最近最长用时（`gh run view`）：make-check 662 秒、e2e 1331 秒、security 30 秒、发布 check 579 秒、release 501 秒、smoke 10 秒（仅 1 次）、sdd check 13 秒。

### 基线自检

design.md 的 Baseline Compliance 四条：未加依赖（`git diff` 不含 uv.lock 与依赖列表）；产品代码与 `test_search_text.py` 无改动；发布步骤只多了时限；绿灯的整套看 CI。

### 评审

任务复查一次（通过）；整分支终审一次：1 条 Important（测试失败后时限失效）与 1 条 Minor（runs-on 断言偏松）已在 `2a273b50` 修复；保留 `-p no:faulthandler` 会让钩子报错这一条。

## OpenSpec Verify

## Baseline Compliance

## Human Acceptance
