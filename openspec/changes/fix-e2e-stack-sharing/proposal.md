# Proposal

## Why

`make e2e` 在每个工作区都用同一个 compose 项目名，退出时不管容器是不是自己起的都会删。几个工作区同时跑时，一份会删掉另一份正在用的容器，一晚上发生了四次。只改工程脚本，没有可观察的产品行为，所以 `skip_specs: true`。

## What Changes

- `make e2e` 先拿一把这台电脑共用的锁，拿不到就排队，最多等 60 分钟，每分钟说一句。
- 没起过容器的那一次，退出时不再删容器。
- 发现不是自己这把锁管着的容器时也等，不动它。

## Capabilities

### New Capabilities

无（`skip_specs: true`）。

### Modified Capabilities

无。

## Impact

- 用户可见行为、数据与内容兼容、性能、安全与隐私、可访问性、可观测性：无
- 构建、部署与运维：本机同时跑的 `make e2e` 变成一份接一份；GitHub 上不变；合并不触发发布
- 数据库迁移、接口契约、基础设施与权限、AWS 成本、任务与队列、依赖与供应链：无

## Non-goals

不让两份同时跑（那要给端口和项目名分组）；不改 `apps/`、`deploy/`、Makefile 和 CI。
