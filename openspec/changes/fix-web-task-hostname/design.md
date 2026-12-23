# Design

## Context

动机见 proposal.md。线上事实（2026-12-23，协调者用只读 AWS 查询取得）：

- `curryxu-blog-app` 栈创建失败：站点服务触发 ECS 部署断路器；4 个停止的任务都是「Task failed container health checks」，退出码 143。
- 容器日志显示站点正常启动，监听 `http://ip-172-31-xx-xx.ap-southeast-1.compute.internal:3000`，不是 `0.0.0.0`。
- 容器健康检查是 `node fetch http://127.0.0.1:3000/healthz`（`deploy/cfn/app.yaml` 的 `HealthCheck`）。
- 根因：ECS 运行时把环境变量 `HOSTNAME` 设成容器主机名，盖过 `apps/web/Dockerfile` 里的 `ENV HOSTNAME=0.0.0.0`；Next.js standalone 只在 `HOSTNAME` 指向的地址上监听，127.0.0.1 连不上。

`add-site-deployment` 的镜像检查在本机 Docker 上通过，是因为 Docker 不会覆盖镜像里显式声明的 `HOSTNAME`；这一差异没有被任何离线检查覆盖。

## Goals / Non-Goals

**Goals:**
- 任务定义自己声明 `HOSTNAME=0.0.0.0`，不再依赖镜像默认值。
- 用自动化检查钉住这一点，防止回退。

**Non-Goals:**
- 不换站点监听方式、不改健康检查命令、不改断路器与宽限期。
- 不写 README 排错条目，不改 mysecretary 与其他 change。

## Decisions

G1（2026-12-23）：owner 在 Orca 聊天里批准了 D1（「在 deploy/cfn/app.yaml 的任务定义环境变量里显式设 HOSTNAME=0.0.0.0」）并同意这次修复的 G1，协调者据此指示规划写完直接提交批准。D2 至 D5 是规划时 Agent 自定的实现细节，owner 批准时尚未逐条阅读，仍标「Agent 自定」，留给 verify 阶段与 owner 复核；owner 于 2026-12-23 在 Orca item「博客上线前准备」上看过 verify 的结论，接受 D2 至 D5（原话：「这 4 点和三处改动都接受，归档、开 PR 吗? → 接受，开 PR」）；D6 来自协调者指令。没有偏离基线。

- **D1 在 `deploy/cfn/app.yaml` 的 web 容器 `Environment` 里加 `HOSTNAME=0.0.0.0`** —— 备选：(a) Dockerfile 的 `CMD` 改成 `sh -c 'HOSTNAME=0.0.0.0 exec node server.js'`；(b) 把容器健康检查改成访问主机名 —— 理由：owner 指定做法；改动只有一行，直接对准覆盖发生的地方，不动镜像，也不放松健康检查 —— 来源：人确认（owner 2026-12-23，Orca 聊天） —— 依据：arch.md §1 计算（ECS on Fargate）、§8 发布。
- **D2 值写成模板里的字面量 `0.0.0.0`，不做成参数** —— 备选：加参数 `WebListenHost` —— 理由：它不是部署时要调的旋钮；加参数就得同步改 `release.sh`、`rollback.sh` 的显式传参和 `deploy/tests/run.sh` 的响应序列，扩大改动面 —— 来源：Agent 自定，owner 2026-12-23 接受 —— 依据：arch.md §4「依赖要锁版本」同类的最小改动原则（无直接条款）。
- **D3 保留 Dockerfile 的 `ENV HOSTNAME=0.0.0.0` 与健康检查命令不变** —— 备选：删掉镜像里的 ENV —— 理由：本机运行、`make e2e`（`next start`）与镜像检查仍依赖镜像默认值；健康检查访问 127.0.0.1 是对的，错的是监听地址 —— 来源：Agent 自定，owner 2026-12-23 接受 —— 依据：arch.md §2。
- **D4 模板断言加「web 容器 Environment 含 `HOSTNAME=0.0.0.0`」，并在 `scripts/check-web-image.sh` 加第 ⑦ 项：以非 `0.0.0.0` 的容器主机名、`-e HOSTNAME=0.0.0.0` 启动镜像，容器内自检命令与容器外映射端口都返回 200** —— 备选：只靠 verification.md 里的手工 docker 证据 —— 理由：sdd-standard §4 要求每个 Scenario 至少一个自动化测试；Docker 已是 `make check` 的前置条件，新增约 10 秒。「主机名被覆盖时连不上」的反例只作为手工证据，不进自动检查，因为它钉的是 Next.js 的内部行为而不是本项目的行为 —— 来源：Agent 自定，owner 2026-12-23 接受 —— 依据：arch.md §5 可追溯、产物检查层。
- **D5 不新增 README 排错条目，不加告警** —— 备选：在 `deploy/README.md` 排错章节加一条「日志里监听地址不是 0.0.0.0」 —— 理由：紧急修复，README 内容被 `run.sh` 用例 49、50、52 逐条钉住，改它要同步改测试，超出本次范围；已有 `UnHealthyHostCount` 告警 —— 来源：Agent 自定，owner 2026-12-23 接受 —— 依据：sdd-standard §2 单一目的。

- **D6 由派发的单个 worker 按 plan 的 Task 顺序亲自实施，不开子 Agent** —— 备选：按 sdd-standard §6.5 用 superpowers:subagent-driven-development —— 理由：协调者的任务指令明确要求「no subagents or helper workers」；RED → GREEN 与证据要求不变，plan.md 头部保留 Execution 行并注明这一例外 —— 来源：人确认（协调者任务指令 2026-12-23） —— 依据：sdd-standard §4 TDD 与证据。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §1 基础设施即代码（CloudFormation，脚本放 `deploy/`） | 只改 `deploy/cfn/app.yaml` 一处环境变量 | 否 |
| arch.md §2 绿灯 = `make check`；`make e2e` | 全部在最终树上跑，证据写入 verification.md | 否 |
| arch.md §2「测试不得访问真实的 AWS 资源」 | 只用模板断言与本机 Docker，不调用 AWS | 否 |
| arch.md §4 密钥放 Secrets Manager，不进仓库与镜像 | 新增的是非敏感环境变量，不含 `KEY`、`PASSWORD`、`SECRET`，现有 `test_app_no_secrets_in_env` 继续通过 | 否 |
| arch.md §4 Docker 基础镜像不用 `latest` | 不改 Dockerfile | 否 |
| arch.md §5 测试分层与可追溯 | 见 Test Strategy，测试名含 Requirement 与 Scenario 名 | 否 |
| arch.md §7 任务只接受负载均衡入站 | 安全组不变，监听 `0.0.0.0` 只是容器内的绑定范围，入站仍只放行 ALB 安全组到 3000 | 否 |
| arch.md §9 工具链排除目录 | 不新增目录与工具 | 否 |
| arch.md §10 影响清单追加项 | 见 proposal.md Impact | 否 |
| docs/baseline/design.md | 不涉及界面 | 不适用 |
| prod.md §8 AC-1 至 AC-6 | 不展示内容、不涉及登录、外部服务、成本与个人数据、不是列表页 | 不适用 |

## Risks / Trade-offs

- [本机无法证明 ECS 里「任务定义的环境变量」盖过「ECS 运行时注入的 `HOSTNAME`」，这一点只能上线后验证] → 本机只能证明：监听地址跟随 `HOSTNAME`、取值 `0.0.0.0` 时自检通过。上线后看容器日志的监听地址与断路器结果；若仍是内网地址，改用 D1 的备选 (a)，另开 `fix-` change。
- [首次发布，没有旧版本可兜底] → 断路器仍会回滚，线上没有副作用；`blog.curryxu.com` 保持不可用，状态与现在相同。
- [监听 `0.0.0.0` 扩大了容器内的绑定范围] → 任务安全组入站只放行 ALB 到 3000（模板断言 `test_task_sg_ingress_only_from_alb` 已钉住），无公网入站。

## Migration Plan

无对外接口、数据格式与 URL 变化。重新发布时 `deploy/lib/common.sh` 的 `prepare_stack` 会先删除处于 `ROLLBACK_COMPLETE` 或 `CREATE_FAILED` 的 app 栈再重建；是否发布、何时发布由 owner 决定，不在本 change 内执行。回滚：`deploy/rollback.sh <标签>` 用现有模板重新部署，模板里的 `HOSTNAME` 随之保留。

## Test Strategy

| Scenario | 测试层 | 证明方式 |
|---|---|---|
| 任务运行配置显式要求监听所有接口 | 产物检查（模板断言） | `deploy/tests/assert_templates.py` 新增用例，名称含「站点监听所有网络接口 / 任务运行配置显式要求监听所有接口」 |
| 容器自带的健康检查通过 | 产物检查（镜像检查） | `scripts/check-web-image.sh` 第 ⑦ 项：容器主机名为 `cwi-host-<pid>`、`HOSTNAME=0.0.0.0`，`docker exec` 内跑 `node` 自检命令，退出码 0 |
| 经容器的内网地址也能连上 | 产物检查（镜像检查） | 同一第 ⑦ 项：宿主机 curl 映射端口 `/healthz` 得 200 |

两个 Docker 场景随 `make check`（`deploy-check`）运行。另做一次手工对照（`HOSTNAME` 为容器主机名时 127.0.0.1 连不上，设为 `0.0.0.0` 后返回 200），证据写入 verification.md。

## Open Questions

无。
