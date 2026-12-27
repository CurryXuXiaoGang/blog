## Why

博客后端只在本地运行，文章展示与写作后台需要线上的接口和数据库。

## What Changes

- 后端与站点同任务上线，连共用 RDS 的 blog 库
- 发布先迁移再更新服务；健康检查、冒烟、回滚覆盖后端
- PostgreSQL 统一为 16
- 后端进程退出时原地重启
- 站点基础镜像改回 Docker Hub

## Capabilities

### New Capabilities

无

### Modified Capabilities

- `site-deployment`：后端上线、迁移、回滚、冒烟
- `integration-curryxu`：两个场景只断言没有账号接口与账号表

## Impact

- 用户可见：本次上线页面不变；新增 `/api/v1/*`、`/api/readyz`
- 数据、内容兼容与公开可见性：无
- 性能：同任务多一个进程，内存 512MB→1GB
- 安全与隐私：后端端口不开放；数据库校验证书；不收集个人数据
- 可访问性、任务与队列：无
- 可观测性：后端日志保留 14 天
- 构建部署运维：管理员跑一次 `infra`、`ci-role`；基础镜像换源，推翻已确认的决定
- URL/SEO：仅上述接口，无 301、sitemap 影响
- 迁移与回滚：无新迁移；回滚不降库
- 接口契约：无变化
- 基础设施与权限：新增迁移栈、镜像仓库；CI 与执行角色增权；cfn-lint 实施时验证
- 成本与外部依赖：月增约 1.8 美元；用共用 RDS
- 依赖：仅 RDS 根证书

## Non-goals

文章功能、独立 api 服务、新 ALB 规则、worker
