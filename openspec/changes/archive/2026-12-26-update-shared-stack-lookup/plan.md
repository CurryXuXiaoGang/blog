# Implementation Plan: update-shared-stack-lookup

Spec: openspec/changes/update-shared-stack-lookup/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 部署脚本在现在的线上状态、方案步 7、步 9 之后都能用。
**Architecture:** 只改 `deploy/` 下的 bash；共用值按共用栈输出名读；监听器用完整快照在部署前后逐行对比。

## Global Constraints

- bash 兼容 macOS 自带的 3.2：不用关联数组、mapfile、`${var,,}`（`deploy/lib/common.sh` 头部）。
- 测试**不得访问真实的 AWS 资源**（arch.md §2）。任何人不得运行改动 AWS 的命令，不运行真实的 `infra.sh`。
- 监听器规则条件含回源密钥：只比较，不打印、不写文件（不用 here-string / heredoc 传它），测试里用假值 `FAKE-ORIGIN-SECRET`。
- 不改模板、`deploy/cfn/`、CI 角色、`.github/`、`openspec/specs/`。
- 脚本测试：`bash deploy/tests/run.sh`；绿灯 = `make check`（排队运行：`lockf -k -t 3600 /tmp/curryxu-full-check.lock make check`）。
- 提交用 Conventional Commits，邮箱用仓库现有的 noreply。

## Review Focus

1. 拍快照时某个 `describe-*` 失败：命令须失败，不能拿半份快照去比（bash 的 `$(...)` 不继承 `set -e`）→ Task 2。
2. 共用栈某个输出缺失（CLI 给出 `None`）：部署前就停止并说出缺哪个输出 → Task 1。
3. 部署替换了博客自己的规则（ARN 变了）：不能误报 → Task 2。
4. 部署后博客规则不存在：须失败 → Task 2。
5. 步 7 之后默认动作没有目标组：部署与状态照常 → Task 1、2。

## Tasks

### Task 1: 按输出名读共用栈，去掉秘书目标组

- OpenSpec tasks: 1.1、1.2
- Proves: site-deployment / 接入共用负载均衡不影响「我的秘书」/ 默认动作不指向任何站点时也能部署
- Files: Modify `deploy/lib/common.sh`、`deploy/infra.sh`、`deploy/status.sh`、`deploy/tests/run.sh`、`scripts/deploy-check.sh`；Create `deploy/tests/assert_queries.py`
- Interfaces:
  - `lookup_shared_alb`（无参）设置 `ALB_ARN LISTENER_ARN ALB_SG_ID ALB_DNS ALB_ZONE_ID VPC_ID ALB_SUBNETS ALB_FULL_NAME SECRETARY_CLUSTER SECRETARY_ALERT_TOPIC`；不再设置 `SECRETARY_TG_ARN`。
- RED:
  - `run.sh`：假响应改为 status + `HttpsListenerArn`、`AlbSecurityGroupId`、`ClusterName`、`AlertTopicArn` 四个输出（按此顺序的 `describe-stacks`），`describe-listeners --listener-arns <监听器>` 第 1 次返回 LB ARN；删掉 `describe-stack-resource`、`describe-target-health` 的假响应。删「默认目标组不一致」「秘书目标组没有健康目标」两个用例；新增用例「默认动作是固定 404 时也能部署和查看状态」（`infra.sh`、`status.sh` 退出 0）和「共用栈缺输出时停止且不部署」（某输出返回 `None`，退出非 0，输出含该输出名，`assert_not_called cloudformation deploy`）。
  - `assert_queries.py`：自带一个假 aws（临时目录里的可执行文件，用本解释器运行），按接近真实的 JSON 结构用 `jmespath.search` 执行脚本传来的 `--query`，按 AWS CLI text 格式输出（`None`→`None`，列表一行 Tab 分隔，列表套列表一行一条）；对 `deploy/infra.sh` 与 `deploy/status.sh` 在三种状态各跑一遍并断言退出 0、`cloudformation deploy` 收到的 `AlbListenerArn`、`AlbSecurityGroupId`、`ClusterName`、`AlertTopicArn`、`AlbSubnetIds`、`AlbFullName`、`VpcId` 取值正确、输出不含 `FAKE-ORIGIN-SECRET`：
    - `now`：默认动作 `forward` 秘书目标组，栈有 `TargetGroupArn` 输出；规则 100、110（含 `http-header` 条件，值为假密钥）、111、default。
    - `after-step7`：默认动作 `fixed-response` 404；另有规则 120。
    - `after-step9`：同上，且栈状态 `IMPORT_COMPLETE` 或 `UPDATE_COMPLETE`，输出里没有 `TargetGroupArn`。
    - 假 aws 遇到未建模的调用以 99 退出；`describe-stacks` 对不存在的栈报 `does not exist`。
  - 预期失败：现在的脚本调 `describe-stack-resource`。
- GREEN: `lookup_shared_alb` 用 `stack_output`；负载均衡 ARN 用 `aws elbv2 describe-listeners --listener-arns "$LISTENER_ARN" --query 'Listeners[0].LoadBalancerArn'`；任一值为空或 `None` 时 `die`。`infra.sh` 删默认目标组检查（`listeners_raw` 只取 `[ListenerArn,Port]`，保留 80 监听器 301 检查）和第 8 节；`status.sh` 删秘书目标组健康数；注释同步。`deploy-check.sh` 加 `uv run --with jmespath==1.1.0 python deploy/tests/assert_queries.py`。
- Verify: `bash deploy/tests/run.sh` 全过；`uv run --with jmespath==1.1.0 python deploy/tests/assert_queries.py` 退出 0。

### Task 2: 完整对比默认动作与规则，更新 README

- OpenSpec tasks: 2.1、2.2
- Proves: site-deployment / 接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变；已有配置被改动时部署失败且不泄露条件值
- Files: Modify `deploy/lib/common.sh`、`deploy/infra.sh`、`deploy/status.sh`、`deploy/tests/run.sh`、`deploy/tests/assert_queries.py`、`deploy/README.md`
- Interfaces:
  - `listener_snapshot`：多行。第 1 行 `default<TAB><to_string(Listeners[0].DefaultActions)>`，每张证书一行 `cert<TAB><ARN><TAB><IsDefault>`（评审后改），其余每条规则 `<RuleArn><TAB><to_string([Priority,Conditions,Actions,Transforms])>`。任一 `aws` 调用失败返回非 0。结果只放在 shell 变量里。
  - `listener_summary`：一行 `default=<类型>:<目标组 ARN 或状态码> certs=<n> rules=<m>`，供 `status.sh`。
- RED（`run.sh` 与 `assert_queries.py`）:
  - 部署后默认动作不同 → 退出非 0，含 `aws elbv2 delete-rule`。
  - 部署后规则 110 的条件值改了 → 退出非 0；输出不含新旧假密钥。
  - 部署后规则 110 的动作改了 → 退出非 0。
  - 部署后少了一条已有规则 → 退出非 0。
  - 部署后没有博客规则 → 退出非 0。
  - 已有栈、博客规则 ARN 换了而其余不变 → 退出 0。
  - 部署后 `describe-rules` 失败 → 退出非 0，含回退提示。
  - 部署前 `describe-rules` 失败 → 退出非 0 且不部署。
  - 成功路径与 `status.sh` 的输出不含假密钥；`status` 含 `default=`、`certs=`、`rules=`。
  - `assert_queries.py` 在三种状态下都覆盖「成功」与「改了规则 110 条件值则失败且不泄露」。
- GREEN: `infra.sh` 在 `prepare_stack` 之后、部署之前，若博客栈已就绪先取 `ListenerRuleArn`（旧值）；部署后取新值。对比时两份快照都去掉第 1 列等于旧值或新值的行（`awk -F'\t'`，经管道输入），去掉 `certs` 行后整串必须相等；另查新值在部署后快照里；证书数仍按首次 +1、重复不变。成功与失败的日志都不打印快照内容。回退提示保留现有文字。
- README：改掉所有「默认动作指向秘书目标组」的说法与「秘书目标组健康目标数」（执行流程、预期输出、状态说明、回退章节、删除顺序），写明默认动作指向哪里不限、部署前后整体对比、删掉博客规则后的请求走默认动作。保留现有章节标题与 `run.sh` 用例 49、50、52 要求的文字。
- Verify: `bash deploy/tests/run.sh` 全过；`assert_queries.py` 退出 0；`grep -n "默认动作\|目标组健康\|default_tg" deploy/README.md deploy/*.sh` 里没有旧说法。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 1 |
| 2.1 | Task 2 |
| 2.2 | Task 2 |
