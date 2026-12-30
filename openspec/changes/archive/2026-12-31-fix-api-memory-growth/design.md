# Design

## Context

见 proposal.md - Why。查明的情况（待办 131 的排查任务）：

- 任务定义里后端的健康检查每 30 秒执行一次 `python -c "import urllib.request; …/healthz"`。它导入几十个没有 `.pyc` 的标准库模块，容器用非 root 用户，每次写缓存都 `PermissionError`。
- 涨的是内核可回收 slab（`slab_reclaimable`），进程内存不涨。「内核为每个临时文件名留一条不存在的目录项」是推断。
- 本机（colima，内核与 Fargate 不同）实测：120 次检查 +3.6 MiB；`python -B` 做 240 次增长 0。换算约 3.6 MiB/h，线上约 5.3 MiB/h，约 1.7 MiB/h（约三成）原因不明。

## Goals / Non-Goals

**Goals:** 后端容器里的 Python 进程不再尝试写字节码缓存。

**Non-Goals:** 不改健康检查命令；不改 `deploy/cfn/`；不预编译标准库；不解释剩下的约三成。

## Decisions

批准来源：owner 在待办 131 回答（事件 e3035 回答 e3033）：「可以，改好并通过测试和独立复查后，由你推送并合并上线」，「你」指协调者。e3033 给 owner 看的改法是「在后台程序的打包文件里加一行设置，让它不再留这种记录」。**owner 批准的只有这个改法**；下面的其他决定来自协调者或 Agent。owner 没有逐个阅读规划文件。

- **D1 在 `apps/api/Dockerfile` 的 runtime 阶段设 `PYTHONDONTWRITEBYTECODE=1`** —— 备选：(a) 健康检查命令加 `-B`（要改 `deploy/cfn/`，只管这一条命令）；(b) 构建时预编译标准库（每次检查少用 CPU，但镜像变大，列为后续） —— 理由：一行，管到容器里所有 Python 进程 —— 来源：改法经人确认（owner，e3035）；取环境变量这一写法、不取 (a)(b) 由协调者决定 —— 依据：arch.md §4（配置来自环境变量）。
- **D2 固定检查加在 `scripts/check-web-image.sh` 第 ⑥ 项**：后端容器在跑时 `docker exec` 新起的 Python 里 `sys.dont_write_bytecode` 为 `True` —— 备选：读 Dockerfile 文本 —— 理由：检查的是效果 —— 来源：协调者 —— 依据：arch.md §5。
- **D3 内存数字只测一次、记进 verification.md，不做固定检查** —— 备选：把 `slab_reclaimable` 增量做成检查 —— 理由：耗时几分钟，数值随内核变化 —— 来源：协调者。
- **D4 按新增需求写进 `site-deployment`** —— 备选：`skip_specs: true` —— 理由：容器里进程的行为变了，且有可判定的检查；需求只写「不写编译缓存」，不承诺内存不涨 —— 来源：Agent 自定 —— 依据：sdd-standard §3.2。
- **D5 规划后不停在 G1** —— 理由：任务指令要求接着实施 —— 来源：协调者。
- **D6 给第二个场景单独加一条带名称的用例** —— 备选：沿用既有的健康检查用例 —— 理由：任务评审指出场景没有同名用例 —— 来源：Agent 自定 —— 依据：arch.md §5。
- **D7 plan 的 Task 2（测量与全量检查）由主会话执行，不派实现子代理，也没有单独的任务评审** —— 备选：照常派子代理 —— 理由：没有代码要写，任务指令要求快；由整分支终审覆盖 —— 来源：Agent 自定 —— 偏离 CLAUDE.md 硬性规则 3 的逐 Task 子代理方式。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | 实施后全量运行；`make e2e` 由 PR 上的 CI 跑 | 否 |
| arch.md §4 配置来自环境变量、注释只写为什么 | 一行 `ENV`，注释写原因 | 否 |
| arch.md §5 测试分层与可追溯 | 见 Test Strategy，检查名含 Requirement 名 | 否 |
| arch.md §8 健康检查 | 检查端点与命令不变 | 否 |
| arch.md §3、§10 | 不新增目录与依赖；Impact 见 proposal | 否 |
| docs/baseline/design.md | 不涉及界面 | 不适用 |
| prod.md §8 AC-1 至 AC-6 | 不展示内容、不涉及登录、成本与个人数据 | 不适用 |

## Risks / Trade-offs

- [约三成增长原因不明，修好后内存可能仍上涨] → 上线后由协调者看走势，还在涨就继续查。告警线 80%。
- [本机内核与 Fargate 不同，线上效果可能与本机不一样] → 同上。
- [ECS 的健康检查进程是否继承镜像 `ENV`，本机只能用 `docker exec` 确认] → 任务定义没有覆盖该变量；线上以走势为准。
- [镜像里已有的依赖没有 `.pyc`，启动时现场编译] → 原来非 root 用户也写不进去，没有变化。

## Migration Plan

无。回滚用 `deploy/rollback.sh <上一标签>`。

## Test Strategy

| Scenario | 测试层 | 证明方式 |
|---|---|---|
| 容器里新起的进程不写编译缓存 | 产物检查 | `check-web-image.sh` 第 ⑥ 项新增用例 |
| 不写编译缓存时健康检查仍通过 | 产物检查 | 第 ⑥ 项新增的同名用例（任务评审要求，arch.md §5），另有既有的就绪等待 |

## Open Questions

无（剩下约三成的原因与方案、任务无关，上线后跟进）。
