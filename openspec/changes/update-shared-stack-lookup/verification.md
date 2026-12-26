# Verification: update-shared-stack-lookup

## Implementation Evidence

时间：2026-12-26。被验证的代码 commit：`f84bd92`（其后只有本目录的文档提交）。分支 `feature/update-shared-stack-lookup`。

### 命令与结果

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` | 退出码 0：pytest 78 passed；Vitest 12 个文件 50 passed；脚本测试 68 通过 / 0 失败；`assert_queries.py` 三种状态全部通过；deploy-check 通过。actionlint 未安装、跳过 |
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
