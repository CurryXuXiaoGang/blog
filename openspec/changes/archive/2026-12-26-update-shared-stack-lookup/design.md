# Design

## Context

方案见 curryxu 仓库 `refactor-shared-infra-ownership`（提交 0a8607f）的 design.md 与 cross-repo-checklist.md 的 blog 一节（B1）。2026-12-26 用只读接口核对线上：`mysecretary-base` 已有 `HttpsListenerArn`、`AlbSecurityGroupId`、`ClusterName`、`AlertTopicArn` 4 个输出；默认动作仍转发秘书目标组；规则 100、110、111，110 的条件含回源密钥。`lookup_shared_alb` 与 `listener_snapshot` 只被 `infra.sh`、`status.sh` 使用。

## Goals / Non-Goals

**Goals:** 脚本在现在的线上状态、步 7、步 9 之后都能用。
**Non-Goals:** 不改模板、CI 角色、工作流。

## Decisions

- **D1 按输出名读共用栈；负载均衡 ARN 用 `describe-listeners --listener-arns` 反查** —— 备选：继续按逻辑 ID 读 —— 三个站读法一致 —— 人确认（owner 批准的方案）—— arch.md §1。
- **D2 快照：默认动作整体序列化；每条规则用 `to_string` 压成一行；对比时排除博客自己的规则（栈输出 `ListenerRuleArn`），其余必须逐行相同，且部署后博客规则存在；证书按 ARN 与是否默认证书逐张核对：部署前的都在，首次部署正好多一张（评审后由只比数量改来，对齐规格里「已有证书不变」）** —— 备选：连博客规则一起比（模板改了博客规则时会误报）—— Agent 自定。
- **D3 `status.sh` 只显示默认动作类型与目标、证书数、规则数** —— 备选：打印快照原文（含回源密钥，不可）—— Agent 自定。
- **D4 查询表达式用固定版本的 jmespath 库对着按线上结构做的样例测，密钥用假值** —— 备选：只靠假 aws（测不出查询写错）—— 人确认（任务要求），落地方式 Agent 自定。
- **D5 合并会触发发布，接受，不改工作流** —— 备选：把函数挪出 `deploy/lib/`（`common.sh` 仍要删旧代码，照样触发）；给触发路径加排除（削弱发布保护）—— Agent 自定。
- **D6 在 Orca 已建的 worktree 里开分支 `feature/update-shared-stack-lookup`，不另建 `.worktrees/`** —— Agent 自定。
- **D7 G1 按 owner 2026-12-26 批准整个方案处理；本目录的文件 owner 未逐个阅读** —— 人确认（任务说明）。
- **D8 `plan.md` 的 G1 确认按 D7 同一条批准处理，owner 未阅读** —— 人确认（任务说明）。
- **D9 jmespath 用 1.1.0，只在 `deploy-check` 里由 `uv run --with` 临时装，不进项目依赖（MIT，wheel 约 20 KB）** —— Agent 自定。
- **D10 快照连规则的 `Transforms` 一起比** —— 备选：只比条件与动作 —— 改写请求地址同样会改变秘书的访问 —— Agent 自定。
- **D11 部署后发现博客规则不在监听器上时，提示按删除顺序删掉博客三个栈后重建；不另写补规则的办法** —— 备选：漂移修复类变更集（未验证）—— 只在有人手工删过规则时出现，代价是博客下线、旧镜像丢失 —— Agent 自定。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §1 CloudFormation + bash | 只改 bash | 否 |
| arch.md §5 测试不访问真实 AWS | 假 aws 与本地样例 | 否 |
| arch.md §7 IAM 最小权限 | 不加权限 | 否 |
| arch.md §8 发布与回滚 | 发布脚本行为不变 | 否 |

## Risks / Trade-offs

- [AWS 返回字段顺序两次不同导致误报] → 只在部署前后几分钟内对比；误报时命令失败，不改线上。
- [比较用的内容含密钥] → 只放在 shell 变量里，不写文件、不打印；测试断言输出不含假密钥。

## Migration Plan

无对外接口变化。合并后发布流程停在 production 审批；B1 必须在方案步 7 之前合并。

## Test Strategy

脚本测试（`deploy/tests/run.sh`，假 aws）覆盖前三个 Scenario；查询表达式用 jmespath 样例测试。后两个 Scenario 是线上行为，本 change 不部署，由方案的上线步骤核对。

## Open Questions

无
