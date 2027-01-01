# Proposal

## Why

一份后端测试自己锁住自己，一个半小时后才被发现；工作流的作业没设时限，默认等 6 小时。PR 检查与发布前 check 用的机器系统版本不同，PR 通过不代表发布能过。

## What Changes

- 单条后端测试超时后打印停在哪里和测试名，并以非 0 退出。
- 三个工作流的每个作业设 `timeout-minutes`。
- PR 检查与发布前 check 固定为同一个系统版本，并有断言守住。

## Capabilities

### New Capabilities

无（`skip_specs: true`）。

### Modified Capabilities

无。

## Impact

- 用户可见行为：无
- 数据与内容兼容：无
- 性能：无
- 安全与隐私：无
- 可访问性：无
- 可观测性：测试卡住时日志指出是哪一条
- 构建、部署与运维：卡住的测试与作业会提前失败；发布作业超时会中断等待
- 项目基线追加的条目：无

## Non-goals

不改产品代码，不加依赖，不改 `test_search_text.py`，不改 release 作业的机器。
