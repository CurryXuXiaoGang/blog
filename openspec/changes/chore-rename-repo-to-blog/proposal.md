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
- 项目基线追加的条目：无

## Non-goals
不改 AWS 栈名与资源名、域名、页面站名、`tokens.css` 归属声明；不做网站拆分。
