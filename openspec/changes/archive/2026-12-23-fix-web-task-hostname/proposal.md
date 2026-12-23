# Proposal

## Why

首次发布失败：ECS 把 HOSTNAME 设成容器主机名，覆盖镜像里的 0.0.0.0，站点只监听内网地址，容器自检连不上 127.0.0.1，触发回滚。

## What Changes

- 任务定义环境变量显式设 `HOSTNAME=0.0.0.0`（人确认：owner 2026-12-23）
- 模板断言与镜像检查补上这一点

## Capabilities

### New Capabilities

### Modified Capabilities
- `site-deployment`: 新增「站点监听所有网络接口」需求

## Impact

- 用户可见行为：首次发布后站点可访问
- 数据兼容、性能、可访问性、可观测性：无
- 安全与隐私：任务入站仍只允许负载均衡
- 构建、部署与运维：app 栈重新发布一次
- 数据库迁移、接口契约、任务与队列、成本、依赖：无
- 基础设施与权限：app.yaml 一处环境变量，IAM 不变

## Non-goals

- 不改 Dockerfile、健康检查、断路器、mysecretary
