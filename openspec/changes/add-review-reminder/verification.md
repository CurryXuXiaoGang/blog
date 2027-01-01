# Verification: add-review-reminder

## Implementation Evidence

时间：2027-01-01。代码提交 `f7fac37c`（feat）、`a021ac4f`（test）；文档提交 `ab836c94`、`bfde84f2`。规划批准提交 `7f760866`。

### 先失败（改 base.yaml 之前）

`uv run --with pyyaml==6.0.5 python deploy/tests/assert_templates.py`，退出码 1，失败的恰是 5 个新用例，原因是资源缺失（实现子代理运行，输出存于它的临时文件）：

```
失败 有新提交时提醒站长 / 有人提交：没有 ReviewSubmittedFilter
失败 有新提交时提醒站长 / 其他日志不触发：没有 ReviewSubmittedFilter
失败 有新提交时提醒站长 / 几分钟后又有人提交：没有 AlarmReviewWaiting
失败 有新提交时提醒站长 / 很短时间内连着提交：没有 AlarmReviewWaiting
失败 有新提交时提醒站长 / 没有人提交：没有 AlarmReviewWaiting
```

### 两条守护临时改坏（只在内存里篡改输入，仓库文件未改；子代理运行）

| 守护 | 篡改 | 结果 |
|---|---|---|
| 日志约定 | 带空格写法；级别写法不是 info | 失败 `后端应以 logger.info("review_submitted") 记录提交` |
| 日志约定 | web 容器 `LOG_LEVEL=WARNING` | 失败 `LOG_LEVEL 高于 INFO 时这一行不输出` |
| 不影响发布 | 发布脚本里加 `describe-alarms` | 失败 `deploy/release.sh 里出现了 describe-alarms` |
| 不影响发布 | 工作流引用告警名；ECS 服务加部署告警 | 失败 |
| 各自还原后 | — | 通过 |

任务评审发现日志级别守护没有查到 api 容器（它包在 `!If` 里），上面第一轮证明只覆盖了 web。`a021ac4f` 修复：修复前 api 容器上的 5 种篡改全部「通过」（缺口复现），修复后（Environment、条件项、Secrets、条件 Secrets、容器缺失）全部失败，两个 DEBUG 对照通过。

### 五项检查

我（协调者）在 `bfde84f2`（另有 design.md、tasks.md 的文字改动未提交）上同时启动五项：

| 命令 | 我的结果 |
|---|---|
| `uvx cfn-lint==1.64.0 deploy/cfn/*.yaml` | 退出 0，无告警 |
| `uv run --with pyyaml==6.0.5 python deploy/tests/assert_templates.py` | 退出 0，全部通过；日志约定打印「add-post-review 未合入，跳过」 |
| `uv run --with pyyaml==6.0.5 python deploy/tests/assert_workflow.py` | 退出 0，全部通过 |
| `uv run --with jmespath==1.1.0 python deploy/tests/assert_queries.py` | **没有通过**：两次退出 1，脚本（第一次 infra.sh，单独重跑时 release.sh）超过测试内的 60 秒限时 |
| `bash deploy/tests/run.sh` | **没有跑完**：三次退出 143（被终止）。第一次到了我设的 600 秒上限；后两次原因未查明 |

当时 8 核机器的负载在 48–184 之间，交换区 6.5/7.2 GB 已用；占用最高的进程之一是一个不是本任务启动的 Android 模拟器。没有发现本 worktree 遗留的测试进程。

同一代码上较早的结果（子代理运行，不算我的证据）：修正子代理在 `bfde84f2` 提交后依次重跑，`assert_queries.py` 退出 0、`run.sh` 通过 133 / 失败 0，输出文件我看过结尾。这两项的最终结论以 GitHub 为准。

整套 `make check` 与 `make e2e`：由 GitHub 在草稿 PR 上跑（本机未跑，含 test、typecheck、lint、build）。

`openspec validate add-review-reminder --strict`：`Change 'add-review-reminder' is valid`。

### 合入 origin/main（`ae4e479c`）之后重跑

主会话在 `177b88bd` 上运行，合并无冲突：

| 命令 | 结果 |
|---|---|
| `cfn-lint`、`assert_templates.py`、`assert_workflow.py` | 退出 0 |
| `assert_queries.py` | 第一次退出 1：`release.sh` 超过测试内 60 秒限时，当时与脚本测试同时跑，机器负载约 100；随后单独重跑，退出 0。限时没有改 |
| `deploy/tests/run.sh` | 按用例拆成三份同时跑，三份都退出 0，133 个不同用例全部通过（3 个用例在每份里都跑了），失败 0。不是原样一次跑完；原样的一次由 GitHub 跑 |
| `.sdd/scripts/check.sh`、`openspec validate add-review-reminder --strict` | 通过 |
| gitleaks v8.30.1（`origin/main..HEAD` 的提交） | no leaks found |
| 提交邮箱 | 全部是 noreply |

### Scenario → 测试（`deploy/tests/assert_templates.py`）

| Scenario | 用例 |
|---|---|
| 有人提交 | 有新提交时提醒站长 / 有人提交；…__日志约定 |
| 几分钟后又有人提交 | 有新提交时提醒站长 / 几分钟后又有人提交 |
| 很短时间内连着提交 | 有新提交时提醒站长 / 很短时间内连着提交 |
| 其他日志不触发 | 有新提交时提醒站长 / 其他日志不触发 |
| 没有人提交 | 有新提交时提醒站长 / 没有人提交 |
| 提醒正在响时发布、提醒没有建好 | 提醒不影响网站与发布 / 提醒正在响时发布、提醒没有建好 |

邮件真的送达只能上线后人工验收。

### 基线自检（design.md 的 Baseline Compliance）

| 条款 | 依据 |
|---|---|
| arch §1 邮件（不启用 SES） | `git diff 5709cc9f HEAD -- deploy` 只加指标过滤器与告警 |
| arch §2 绿灯 | 见上；整套交给 GitHub |
| arch §5 可追溯 | 上表 |
| arch §8 告警、日志保留 | base.yaml 只有新增行；告警接现有主题 |
| 原有断言不放宽 | 测试 diff 删掉的只有 `len(alarms) == 4` 一行，换成「恰一条提醒，其余恰为原 4 个名称」 |
| prod BR-9 | 指标无维度、值恒为 1，说明是固定文字 |
| 仓库公开 | deploy 的新增行里扫描 12 位数字、邮箱、`/Users/`、`AKIA`，无命中 |
| prod BR-11、AC-4 | 邮件上限见 design D3；提交次数上限由 `add-post-review` 提供 |
| arch §3、§4，界面基线 | 不适用，无应用代码与界面 |

### 评审

两个 Task 各一次评审，整个分支一次终审（结论：可以合并，无 Critical / Important），两次限定复审均通过。

### 没做的事

- 没有运行任何 aws 命令或部署脚本；过滤器与告警还没建到线上。
- 没推送、没归档、没运行 openspec-verify-change。
- `actionlint` 本机没有（本 change 未改工作流）。
- 留着没改的小点：README「不到 3 分钟的一定合成一封」在日志延迟大时可能多发一封（只多不漏）；design Risks「其他写法」更准确的说法是「两个词都没出现时」；后端默认日志级别 INFO 没有守护；发布守护的禁用词按计划清单，较窄；日志约定检查在 `add-post-review` 合入前走跳过分支。
