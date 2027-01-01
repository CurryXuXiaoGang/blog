# Implementation Plan: fix-hung-tests

Spec: openspec/changes/fix-hung-tests/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints

- 产品代码不动，不加依赖，不改 `tests/unit/test_search_text.py`。证明用的测试不提交。
- arch.md §4：「注释只写「为什么」，不解释「是什么」。」mypy strict、ruff 两项通过。
- `assert_workflow.py` 已有断言不放松；make-check 作业不加 name、if、needs、strategy、continue-on-error。
- 只按本次运行的会话标签查看容器，不停不删任何容器。
- 仓库公开：不写邮箱、账号编号、本机路径、花费。

## Review Focus

- GIL 不放的卡死：名字必须仍在堆栈里。
- 输出捕获开启时强退：名字不能随捕获内容丢掉。
- 关掉超时（`faulthandler_timeout=0`）时钩子不能让测试卡住或报错。
- fixture 的 setup 卡住（还没进测试函数）也要有名字。
- 发布作业时限短于脚本内各段等待之和而误掐。

## Tasks

### Task 1: 超时强退并带出测试名

- OpenSpec tasks: 1.1、1.2、1.3
- Proves: 无（skip_specs）
- Files: 改 `apps/api/pyproject.toml`（`faulthandler_timeout = 300`、`faulthandler_exit_on_timeout = true`）、`apps/api/tests/conftest.py`
- Interfaces: `pytest_configure` 里 `os.dup(2)` 存下捕获之外的 stderr；`pytest_runtest_protocol(item)` wrapper 起守护线程，线程函数的 `co_name` = `item.nodeid`；超过时限 90% 时向该 fd 写含原文 nodeid 的一行
- RED: 仓库内临时文件 `tests/unit/test_zz_hang_tmp.py`（异步 `await asyncio.sleep(3600)`、同步 `time.sleep`、fixture 里 sleep、灾难性正则），配置改前用 `-o faulthandler_timeout=5 -o faulthandler_exit_on_timeout=true` 逐条跑：异步那条输出里没有测试名
- GREEN: 同样命令，每条输出含测试名、退出码非 0
- Verify: 上述命令；删掉临时文件后后端整套（排锁）、`ruff check`、`ruff format --check`、`mypy .`
- Commit: `test: stop a hung backend test and name it`

### Task 2: 作业时限与统一机器

- OpenSpec tasks: 2.1、2.2
- Proves: 无（skip_specs）
- Files: 改 `deploy/tests/assert_workflow.py`、`.github/workflows/{ci,deploy,sdd-check}.yml`
- Interfaces: 新断言一：三个工作流每个作业的 `timeout-minutes` 是正整数；新断言二：ci.yml `make-check` 与 deploy.yml `check` 的 `runs-on` 相同且不以 `-latest` 结尾
- RED: `uv run --with pyyaml==6.0.5 python deploy/tests/assert_workflow.py` 两条新断言失败
- GREEN: make-check 30、e2e 45、security 10、sdd check 5、deploy check 30、smoke 15、release 60；非 release 作业 `ubuntu-24.04`
- Verify: 断言全过
- Commit: `fix: give every job a time limit and check on one runner image`

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1、1.2、1.3 | Task 1 |
| 2.1、2.2 | Task 2 |
