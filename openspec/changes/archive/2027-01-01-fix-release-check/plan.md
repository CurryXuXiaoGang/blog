# Implementation Plan: fix-release-check

Spec: openspec/changes/fix-release-check/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints

- 只改 `apps/api/tests/unit/test_search_text.py`、两个工作流文件和 `deploy/tests/assert_workflow.py`。要动产品代码才能做到就停下。
- 不写死 Python 小版本；已有断言不放松，make-check 作业里不加别的键。
- 不整个关掉 GC；尺子只用标准库、纯 Python，不调用被测代码。
- 不跑整套、不装前端依赖、不用 colima。不碰 tests/integration/。
- arch.md §5：「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称」——测试名不改。
- 仓库公开：代码与记录里不写邮箱、账号编号、本机路径、花费。

## Review Focus

- 尺子自身被 GC 或换核干扰，上限忽大忽小。
- 慢核上尺子与解析器的快慢比例不同，余量不足。
- 停下测试上限过松，去掉一处检查后抓不到。
- 测试失败或中断时 `gc.unfreeze()` 没执行。
- 尺子太短，受 `thread_time` 精度与噪声影响。

## Tasks

### Task 1: 两条计时测试按尺子换算上限并排除旧对象的回收

- OpenSpec tasks: 1.1、1.2（1.3、1.4 是实现后的证明，见 Task 2）
- Proves: 无（skip_specs）；保护 D16「任何输入能中途停下」
- Files: 改 `apps/api/tests/unit/test_search_text.py`
- Interfaces: `_ruler() -> float`（固定工作的 thread_time 秒数：小对象分配、方法调用、正则匹配；正常核约 0.02–0.08 秒）；
  fixture `old_objects_left_out() -> Iterator[None]`（`gc.freeze()`，`try/finally` 里 `gc.unfreeze()`）；常量 `_STOP_RULERS`（k1）、`_PARSE_RULERS`（k2）
- RED: 仓库外临时插件（`-p` 加载）在收集阶段保留约 400 万个受 GC 跟踪的对象；旧测试两条计时测试出现失败
- GREEN: 停下测试 `budget.used() < 0.1 + _STOP_RULERS * ruler`；刁钻测试 `spent < _PARSE_RULERS * ruler * max(1, len(body) / 100_000)`；
  `ruler` = 被测段前后两次 `_ruler()` 的平均。k1、k2 取值使本机性能核上 `k1*R ≤ 0.5`、`k2*R ≤ 1.5`
- Verify: `uv run pytest tests/unit/test_search_text.py` 全过（加插件也全过）；`ruff check`、`ruff format --check` 通过
- Commit: `test: time the search text tests against this machine's speed`

### Task 2: 反向证明与实跑记录

- OpenSpec tasks: 1.3、1.4
- Proves: 无（skip_specs）
- Files: 新建 `openspec/changes/fix-release-check/verification.md`；`plain.py` 只临时改、用编辑工具改回
- 内容: 逐处去掉 `_block_check`、`_inline_check`、`updatepos`、`_show`、`_show_line` 的 check，新旧各跑两条计时测试；
  `taskpolicy -b` 新旧各 5 次；CPython 3.14.11 与 3.14.4 跑新测试
- Verify: 旧测试在正常核抓到的每一处新测试也抓到；`git diff --stat apps/api/app` 为空

### Task 3: PR 检查与发布用 uv 下载的 Python

- OpenSpec tasks: 2.1
- Proves: 无（skip_specs）
- Files: 改 `.github/workflows/ci.yml`、`.github/workflows/deploy.yml`、`deploy/tests/assert_workflow.py`
- Interfaces: 两个工作流顶层 `env` 增加 `UV_MANAGED_PYTHON: "1"`
- RED: 新增 `@register('ci.yml 与 deploy.yml / 顶层 env 设 UV_MANAGED_PYTHON=1')`，断言两个文件解析后 `env['UV_MANAGED_PYTHON'] == '1'`；运行后只有这一条失败
- GREEN: 两个文件各加一行
- Verify: `uv run --with pyyaml==6.0.5 python deploy/tests/assert_workflow.py` 全部通过
- Commit: `fix: run the pull request checks on the same Python as the release`

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 1 |
| 1.3 | Task 2 |
| 1.4 | Task 2 |
| 2.1 | Task 3 |
