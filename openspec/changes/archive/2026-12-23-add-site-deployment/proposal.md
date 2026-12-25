# Proposal

## Why

站点只在本机运行。要用 CloudFormation 部署到 blog.curryxu.com，并尽量省钱。

## What Changes

- 新增 3 个 CloudFormation 栈与 `deploy/` 脚本：站点一个 Fargate 服务，共用「我的秘书」的 ALB（主机名规则、证书）与集群
- 新增站点镜像、`/healthz`、HSTS；可回滚
- GitHub Actions 批准后发布

## Capabilities

### New Capabilities
- `site-deployment`: HTTPS 地址、不影响「我的秘书」、发布回滚、密钥

### Modified Capabilities

## Impact

- 用户可见行为：站点上线，其余无
- 安全：任务无公网入站，密钥不进仓库
- 可观测性：新增告警
- 部署运维：新增 `deploy/`
- 成本：约 14 美元/月；预算 20（只算博客）
- 数据库迁移与回滚：无（不部署数据库）
- 接口契约：无变化（不改 OpenAPI）
- 基础设施与权限：新增 3 个栈与 CI 的 OIDC 角色（无 IAM 写）；cfn-lint 与模板断言见 design.md D3、D15、D22
- 任务与队列：无新增（不部署 worker、不建队列）
- 依赖与供应链：开发期工具版本写死，Actions 固定到提交 SHA；见 design.md D17

## Non-goals

- 后端、数据库、CloudFront、worker、自动扩缩
