# Proposal

## Why

冒烟检查的 http-redirect 误报失败：共用 ALB 的 80 监听器返回的 Location 带显式默认端口（`https://blog.curryxu.com:443/login?next=%2Faccount`），与期望地址只差 `:443`，两者等价，浏览器行为正常，脚本却按字符串全等比较。

## What Changes

- 比较明文重定向的 Location 时，把 https 默认端口 443 视为等价，其余部分仍须完全一致（人确认：owner 2026-12-24）
- 补离线测试，并同步 README 对该检查项的描述

## Capabilities

### New Capabilities

### Modified Capabilities
- `site-deployment`: 修改「发布后自动冒烟检查」与「站点经 HTTPS 在公开域名提供服务」两条需求

## Impact

- 用户可见行为、数据兼容、性能、可访问性、可观测性：无
- 安全与隐私：无；仅 `:443` 视为等价，其他端口、主机、路径、查询仍判失败
- 构建、部署与运维：只改 `deploy/smoke.sh` 的比较，不动 CloudFormation，也不动「我的秘书」的 ALB
- 数据库迁移、接口契约、基础设施与权限、成本、任务与队列、依赖：无

## Non-goals

- 不改「我的秘书」的 ALB，不放宽 account-redirect 与其他检查项
