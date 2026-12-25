# Proposal

## Why
代码已迁到仓库 `CurryXuXiaoGang/blog`，部署脚本仍写死旧名 `curryxu`。OIDC `sub` 含仓库名与仓库 ID，不改则新仓库的发布扮演不了 AWS 角色。可观察行为不变，故 `skip_specs: true`。

## What Changes
- `ci-role.sh`、`deploy/README.md`、脚本测试里的仓库名改为 `blog`；更正 README「改仓库名不影响」一句。
- 补记归档 `fix-agreement-hint` 的人工验收（仅第 2 步提示可见），单独提交。
- 加 `LICENSES/`（Apache 2.0 全文，只适用于 `tokens.css`）；文档中的项目名 `curryxu` 不改。

## Capabilities
### New Capabilities
无
### Modified Capabilities
无

## Impact
- 用户可见行为：无
- 数据与内容兼容：无
- 性能：无
- 安全与隐私：重跑 `ci-role.sh` 后，角色改为信任 `blog`，旧仓库不能再发布
- 可访问性：无
- 可观测性：无
- 构建、部署与运维：合并不触发发布；须由管理员重跑 `ci-role.sh`
- 数据库迁移与回滚：无
- 接口契约：OpenAPI 无变化
- 基础设施与权限：**IAM 信任变更**。角色 `curryxu-blog-github-deploy` 信任策略的 `sub` 从仓库 `curryxu`（ID 1492134466）改为 `blog`（ID 1510359029），仍限 `production` Environment，合并后由管理员重跑 `ci-role` 才生效；权限策略与 `cfn/ci.yaml` 不变。cfn-lint 通过；变更集未生成（未运行 `ci-role`）
- AWS 成本：无变化
- 任务与队列：无
- 依赖与供应链：无新增依赖（`LICENSES/` 只是许可文本）
- 产品基线 §7（URL / SEO、内容兼容、公开可见性、个人数据、外部依赖与成本）：无

## Non-goals
不改 AWS 栈名与资源名、域名、页面站名、`tokens.css` 归属声明；不做网站拆分。
