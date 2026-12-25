# Proposal

## Why
待办 5 的遗留问题：CI 修复记录缺在本仓库归档里；`uses:` 写错标签要到 GitHub 上才发现；本地数据库与接口端口对局域网开放；lint 规则测试在高负载时超时；注册页倒计时丢键盘焦点；`next` 不是文字时报错；6 份归档的人工验收仍写着待补记。

## What Changes
**例外：规范不许改归档，下面前两条都要改，请 owner 在 G1 批准。**
- 归档补记 CI 证据与 D20.23。内容写于 curryxu 仓库时期，链接与提交号按当时原样保留并加说明。
- 补记 6 份归档的人工验收（第 7 项）：依据由协调者转述；没有依据的分项写「没有单独结果」。单独提交，确切文字见 plan.md。
- 所有工作流的 `uses:` 固定到提交 SHA，离线检查强制。
- compose 端口只绑定 127.0.0.1（owner 在 G1 决定）。
- lint 规则测试把依赖加载与断言分开计时，检查内容不变。
- 注册页倒计时按钮保持键盘焦点。
- `next` 不是文字时按首页处理。

## Capabilities
### New Capabilities
无

### Modified Capabilities
- `account`：发送注册验证码、登录后的去向。

## Impact
通用清单：
- 用户可见行为：注册页焦点不丢；异常 `next` 回首页
- 数据与内容兼容：无
- 性能：线上无；lint 测试加载上限由 30 秒改为 300 秒，单个断言收紧到 5 秒
- 安全与隐私：action 固定版本；本地端口不对局域网开放
- 可访问性：修复焦点丢失
- 可观测性：无
- 构建、部署与运维：第 4～6 项改了 `apps/web`，合并到 main 会触发 deploy，停在 `production` 审批，由 owner 批准后才上线

arch.md §10：
- 数据库迁移与回滚：不改表，无迁移；回滚为还原提交
- 接口契约：OpenAPI 无变化
- 基础设施与权限：CloudFormation 与 IAM 无变化，无变更集；cfn-lint 随 `make check` 运行
- AWS 成本：无变化
- 任务与队列：无
- 依赖与供应链：无新增依赖

prod.md §7：
- URL / SEO：无
- 内容兼容：无
- 公开可见性：无
- 个人数据：不新增收集
- 外部依赖与成本：无新增

并行分支：`feature/update-login-to-curryxu-com`（已开始实施页眉链接，目前与本 change 无重叠文件）计划删除第 5、6 项的文件并整体下线 `account`。建议本 change 先合并；若它先合并，第 5、6 项与 delta 须撤掉。

## Non-goals
- 不做发布、不改 AWS 与 GitHub 设置、不升级任何 action 版本。
- 不给 Server Action 的其他入参加类型防护。
