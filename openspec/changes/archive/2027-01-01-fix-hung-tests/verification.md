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

### 2027-01-01 · commit `572f0679` · 新上下文（未参与实现）

| 维度 | 状态 |
|---|---|
| Completeness | 5/5 任务；规格项不适用（`skip_specs: true`） |
| Correctness | 不适用（无 delta specs）；按 proposal 的目标实跑核对 |
| Coherence | D1–D11 与代码一致 |

CRITICAL：0。

WARNING（1 条）：

- W1 测试通过但遗留一个阻塞的非守护线程时，pytest 在进程退出阶段一直等线程，时限已取消，输出里没有任何测试名，只能等作业时限。位置：`apps/api/tests/conftest.py`（保护只覆盖单条测试的协议内）。复现：测试里 `threading.Thread(target=time.sleep, args=(40,)).start()`，带 `-o faulthandler_timeout=5`，结果 `1 passed`，退出码 0，总用时 42 秒。design.md 的 Risks 未记。**处理结论（协调者决定）**：不改代码，接受；已写进 design.md 的 Risks。

SUGGESTION：

- S1 线程超过 100 个时 faulthandler 截断成 `...`，改名线程被丢掉。异步测试只剩 90% 提示行；灾难性正则（GIL 不放）加 120 个线程时输出里完全没有测试名（退出码仍为 1）。处理结论（协调者决定）：接受，已写进 Risks。
- S2 堆栈里的函数名超过 500 字符会被截断；现有 `tests/integration/test_reader_auth.py` 的 `test_昵称清洗` 有 id 达 545 字符。提示行是完整的，GIL 不放时会丢参数后半段。处理结论（协调者决定）：接受，已写进 Risks。
- S3 模块导入 / 收集阶段卡住不受时限保护（导入里 `sleep(40)`，时限 5 秒，跑满 40 秒、退出码 0）。不属于「单条测试」。处理结论（协调者决定）：接受，已写进 Risks。
- S4 `deploy/tests/assert_workflow.py` 不拦：e2e 等其他作业改回 `ubuntu-latest`（D6 固定了全部非 release 作业）；`timeout-minutes: 100000`。处理结论（协调者决定）：不加断言，缺口已写进 Risks。
- S5 e2e 作业被时限掐断时状态是 cancelled，`if: failure()` 的 Playwright 报告上传不会执行（依据 GitHub Actions 语义，未实跑）；45 分钟是最长用时 1331 秒的 2.03 倍，余量在各作业里最小。处理结论（协调者决定）：接受，已写进 Risks。

本次复查的证据（临时用例，未提交，已删除；均带 `-o faulthandler_timeout=5`，数据库一项 45 秒）：

| 情形 | 结果 |
|---|---|
| 异步、同步、fixture setup、teardown、先失败后 teardown、teardown 报错后再卡、xfail / skip 后 teardown | 退出 1，有提示行和名字 |
| 模块级、会话级 fixture teardown（含测试先失败、`-x`、`--maxfail=1`） | 退出 1，有名字 |
| 线程死锁、吞掉 `BaseException` 的循环、中文测试名、数据库 advisory lock 自锁 | 退出 1，有名字 |
| 灾难性正则 | 退出 1，名字只在堆栈里 |
| 4.7 秒的正常测试（时限 5 秒） | 通过，只多一行提示，未误停 |
| 数据库容器 | 强退后按本次会话标签与 ryuk 名称查询均为空 |

回归：`ruff check`、`ruff format --check`、`mypy .` 通过（206 个文件）；`pytest -q tests/unit` 956 passed；`faulthandler_timeout=0` 下抽两个文件 237 passed；`assert_workflow.py` 17 条全过；`openspec validate --strict` 通过。后端整套未在本机重跑：PR 的 make-check 作业（ubuntu-24.04）通过，日志为 2195 passed，413.97 秒。

断言反向验证（改后还原）：删 e2e / release 时限、值为 0 / 字符串 / 布尔、时限只写在步骤上、新增无时限的 `.yaml`、两边机器不一致或同为 `latest`，均失败。`git diff --numstat` 显示该文件只增 30 行、删 0 行。

作业用时（`gh run view`，各工作流最近 60 次运行以内的成功最长值）：make-check 700 秒、e2e 1331 秒、security 38 秒、sdd check 13 秒、发布 check 579 秒、release 501 秒、smoke 10 秒（仅 1 次）。

release 被掐断：代码阅读结论与 D5、D11 一致；脚本内单项等待上限可超过 60 分钟，掐断后冒烟不会运行。未实跑。

结论：无 CRITICAL；W1 写明处理结论后可归档。

## Baseline Compliance

2027-01-01，commit `572f0679`，新上下文。界面基线不适用（无界面改动）。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | PR 的 make-check 作业通过；本机未跑整套 | 符合 |
| arch.md §4 依赖锁版本、不加依赖 | `651e8c6b..HEAD` 不含 `uv.lock`、`package.json` 与依赖列表改动 | 符合 |
| arch.md §4 ruff、mypy strict | 本次重跑通过 | 符合 |
| arch.md §4 注释只写为什么 | 逐条读新增注释 | 符合 |
| arch.md §5 Scenario 有自动化测试 | `skip_specs`，无 Scenario；超时钩子没有提交回归测试（D7） | 不适用 |
| arch.md §8 发布流程 | `deploy.yml` 只加时限与注释 | 符合 |
| arch.md §10 影响清单逐项回答 | proposal 的 Impact 只写「项目基线追加的条目：无」，未逐项回答 | 文档小缺口；实际改动不涉及这些项。归档前已在 proposal 逐项补答（协调者决定） |
| 范围 | 产品代码、依赖、`test_search_text.py` 无改动 | 符合 |
| 公开仓库 | 提交信息与 diff 无个人邮箱（仅 noreply 地址）、账号编号、本机路径、花费 | 符合 |

## Human Acceptance
