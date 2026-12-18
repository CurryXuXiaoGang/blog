# Proposal

## Why

骨架未落地，「绿灯」无命令可跑，两个账号 change 被占位符卡住。纯工程，故 `skip_specs: true`。

## What Changes

- 新增 apps/web（Next.js 16）与 apps/api（FastAPI），含数据库、测试、lint
- 新增 Makefile、compose、接口客户端生成与契约检查、CI
- 新增设计令牌、页面外壳；回填 arch.md 落地状态
- 新增 `APP_ENV`：本地验证码邮件由后端打印，生产禁用

## Capabilities

### New Capabilities

### Modified Capabilities

## Impact

- 用户可见行为：仅占位首页。数据兼容、URL、个人数据、成本、队列：无。
- 性能：无。安全：CI 增依赖与密钥扫描。可访问性：首页过 axe。
- 可观测性：JSON 日志、探针。
- 构建部署：Makefile、compose、CI，不含 Terraform。
- 数据库与契约：空基线迁移；OpenAPI 增探针，非破坏。依赖：见 design.md。

## Non-goals

- 业务功能；worker、SQS、MinIO；亮色主题；基础设施。
