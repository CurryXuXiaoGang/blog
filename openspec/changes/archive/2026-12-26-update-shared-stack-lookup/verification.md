# Verification: update-shared-stack-lookup

## Implementation Evidence

时间：2026-12-26。被验证的代码 commit：`d4682a2`（其后只有本目录的文档提交）。分支 `feature/update-shared-stack-lookup`。

### 命令与结果

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` | 退出码 0：pytest 78 passed；Vitest 12 个文件 50 passed；脚本测试 73 通过 / 0 失败；`assert_queries.py` 三种状态全部通过；deploy-check 通过。actionlint 未安装、跳过 |
| `.sdd/scripts/check.sh` | 15 passed, 0 failed |

`make e2e` 没有跑（本次不改站点与接口；CI 会跑）。没有运行任何改动 AWS 的命令，没有对真实账号运行部署脚本。

### Scenario → 测试

| Scenario（site-deployment / 接入共用负载均衡不影响「我的秘书」） | 测试 |
|---|---|
| 接入后监听器的默认转发与已有配置不变 | `run.sh` 首次部署与重复部署用例、`assert_queries.py`；`assert_templates.py`（博客规则只匹配主机名） |
| 默认动作不指向任何站点时也能部署 | `run.sh`「默认动作是固定 404 时也能部署和查看状态」；`assert_queries.py` 步 7、步 9 状态 |
| 已有配置被改动时部署失败且不泄露条件值 | `assert_queries.py` 改条件、动作、默认动作、Transforms、证书 × 三种状态；`run.sh` 对应用例 |
| 接入后「我的秘书」仍可访问 | 线上行为，本 change 不部署；由方案的上线步骤核对 |
| 移除博客后「我的秘书」不受影响 | `assert_templates.py`；线上部分同上 |

### 基线自检

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md §2 绿灯、测试不访问真实 AWS | 上表；假 aws | 符合 |
| arch.md §1 CloudFormation + bash | 只改 bash 与测试 | 符合 |
| arch.md §7 最小权限 | 模板与 CI 角色未改 | 符合 |
| arch.md §8 发布与回滚 | `release.sh`、`rollback.sh`、工作流未改 | 符合 |

### 评审

Task 1 独立评审通过；整个分支另做一次评审，1 个 Important（测试证明不了真实查询抓得到默认动作与规则动作）和若干 Minor 已在 `f84bd92` 修复。

## OpenSpec Verify

时间：2026-12-26。commit `e87cac6`（代码 `f84bd92`）。新上下文：是（独立子代理，未参与实现）。另用假 aws 在 bash 3.2.57 上跑了 5 个 `infra.sh` 场景。

CRITICAL：0。

| 级别 | 内容 | 处理 |
|---|---|---|
| WARNING W1 | 读不到博客规则 ARN 时误报「规则缺失」并建议删栈 | 已修（`d8db953`、`d4682a2`），加了首次部署与重复部署两个用例 |
| WARNING W2 | 部分用例名不含 Scenario 名 | 已修（`d8db953`） |
| WARNING W3 | 两个线上 Scenario 没有完整自动化证明 | 不加代码；待方案上线步骤核对，未算通过 |
| SUGGESTION S1 | 规则对比依赖返回顺序 | 已修：对比前排序 |
| SUGGESTION S2 | 模板以后若换博客自己的证书，会误报 | 不改：现有模板的证书只跟域名走；记为已知限制 |
| SUGGESTION S3 | 没核对新增证书是不是博客的 | 不改：张数不符会失败，不会误放行 |
| SUGGESTION S4 | README 仍写「证书数」 | 已修 |
| SUGGESTION S5 | jmespath 缺体积说明 | 已补到 design.md D9 |

verify 之后的修复（`d8db953`、`d4682a2`）没有再做独立评审；`make check` 退出码 0（脚本测试 73/0），`.sdd/scripts/check.sh` 全过。

已知限制：首次部署时若部署后读不到 `ListenerRuleArn`，重跑以部署后的状态为基准，错误信息里要求人工核对。

## Baseline Compliance

规划后基线没有变化。没有界面改动，docs/baseline/design.md 不适用。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §1 CloudFormation + bash，脚本幂等 | 只改 bash、测试和 README；`deploy/cfn/` 无差异 | 符合 |
| arch.md §2 绿灯 = `make check`、测试不访问真实 AWS | 见上；两套测试都用假 aws | 符合 |
| arch.md §4 依赖锁版本、日志不记敏感值 | `jmespath==1.1.0`；测试断言输出不含假密钥 | 符合 |
| arch.md §5 Scenario 有自动化测试且测试名含其名称 | W2 已修；两个线上 Scenario 待上线核对 | 部分符合（线上部分） |
| arch.md §7 最小权限、新依赖说明 | 模板、CI 角色、工作流无差异；design.md D9 | 符合 |
| arch.md §8 发布与回滚 | `release.sh`、`rollback.sh`、工作流无差异，production 审批保留 | 符合 |

## Human Acceptance

- 验收人：主人（curry）
- 时间：2026-12-26
- 来源：主人在 item 73 上的回复「看过了，通过」，对应 PR #5 的代码审阅与人工验收（由 Orca 协调方转达）
- 验收时的版本：PR #5，commit `b7680c3`
- 结论：通过
- 不在本次结论内（尚未核对）：线上 Scenario「接入后『我的秘书』仍可访问」与「移除博客后『我的秘书』不受影响」的线上部分，仍待方案上线步骤核对
