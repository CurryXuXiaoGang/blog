# Proposal

## Why

arch.md §8 要求 PR 必须通过 `make check`，但 `main` 的必过检查没有它。三个工作流的作业都叫 `check`，无法直接设为必过。纯工程变更，无可观察行为变化（`skip_specs: true`）。

## What Changes

- `ci.yml` 的 `check` 作业改名为 `make-check`。
- 在 `make check` 里加防回退断言。
- 记录主人要改的仓库设置、命令与顺序。

## Capabilities

### New Capabilities
无

### Modified Capabilities
无

## Impact

- 用户可见行为、数据与内容兼容、性能、安全与隐私、可访问性：无
- 可观测性：PR 检查列表里 ci 的 `check` 显示为 `make-check`
- 构建、部署与运维：合并后需主人把 `make-check` 加为必过检查
- 数据库、接口契约、基础设施与权限、AWS 成本、任务与队列、依赖：无

## Non-goals

不改 ruleset / 分支保护；不改 sdd-check、deploy 的作业；不改 e2e、security。
