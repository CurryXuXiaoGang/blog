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

## OpenSpec Verify

- 时间：2027-01-01。复查的提交：`7586ee77`，基于 `origin/main` 的 `ae4e479c`。
- 是否新上下文：是。复查人没有参与写代码，在自己的工作区里做。
- 结论：CRITICAL 0，WARNING 1，SUGGESTION 2。**可以合并**，前提是站长先成功运行一次 `infra`；WARNING 只涉及文字，不拦合并。

| 维度 | 结果 |
|---|---|
| Completeness | 任务 4/4，需求 2/2 |
| Correctness | 需求 2/2，场景 7/7 有测试；邮件真的送达未验证，要等提交审核上线 |
| Coherence | 与 design D1–D7 一致；时间推算有一处说得过满，见 WARNING |

### 发现

**WARNING**

1. `openspec/changes/add-review-reminder/specs/site-deployment/spec.md:6`、`design.md:57`、`deploy/README.md:602`：「相隔 5 分钟以上的 MUST 另发一封」不是任何时候都成立。下面两种情况会合成一封：
   - 计数晚到 2 分钟或更久；
   - 两次提交之间有几分钟完全没有日志。AWS 文档写明，真实数据点够数时会往前取旧的真实点，缺数据的设置不起作用，所以告警一直停在响着的状态。

   重现：按文档的取点规则写推算脚本。第 0、5 分钟各一次提交，计数晚到 0–1 分钟时总是 2 封，晚到 0–2 分钟时可能只有 1 封；中间 4 分钟没有日志时也只有 1 封。线上 24 小时里每分钟都有日志，发布是滚动的，所以平时碰不到。第一封照样会到，后台清单不受影响。建议把「一定」改成「通常」，并写出这两种例外。处理：已改。协调者 2027-01-01 决定只改文字，做法和数值不变，见「复查后的修改」。

**SUGGESTION**

1. `deploy/README.md:594`：相对路径 `../../deploy/deploy.local.env` 只在 worktree 建在主仓库下面时才对。这次的 worktree 建在另一个工作区下面，那个位置没有这个文件。照抄会因为缺少 `BUDGET_EMAIL` 停下，不会改动线上。给站长的说明用的是完整路径，不受影响。建议注明「换成你的配置文件的实际位置」。处理：已改。
2. `deploy/tests/assert_templates.py` 的「日志约定」用例在后端没有这行日志时跳过。`add-post-review` 分支（`2a79d844`）还没有改 `deploy/`，它合入时要按 tasks.md 的后续事项改为必过。处理：本 change 不改，留给写 `add-post-review` 的人在那个 change 合并时改成必过，由协调者转告。

### 重点逐条

| 重点 | 结论 | 依据 |
|---|---|---|
| 1 线上会变什么 | 只多 `ReviewSubmittedFilter`、`AlarmReviewWaiting`；参数、条件、输出和原有 20 个资源没变。网站不重启 | 试：解析两份模板逐项比较。只读查询：线上模板与 main 相同（AWS 把中文存成问号，换算后哈希一致），从共用栈读的 7 个参数与线上一致，新告警的名称没有被占用。看代码：更新失败由 CloudFormation 退回；脚本可重跑 |
| 2 不影响发布 | 成立 | 看代码：脚本与工作流同 main 一字不差，没有查询告警。只读查询：两个栈没有回滚触发器，ECS 服务没有绑定告警 |
| 3 给站长的说明 | 路径都在，成功时的字与脚本一致，`AGENT_UPLOADER_USER` 为空时的说法正确 | 看代码，没有运行 `deploy.sh`。「最后一行不是部署完成就算没成功」已由协调者补进说明 |
| 4 该响时响 | 成立，例外见 WARNING 1 | AWS 文档与推算脚本，见下表 |
| 5 只认那一行 | 成立 | 试：CloudWatch Logs 的只读接口 `TestMetricFilter` 测 13 行，只命中约定的一行；改成按文字搜会命中 10 行。用 `add-post-review` 的日志格式器实际输出，`message` 逐字为 `review_submitted`；级别默认 INFO，应用模板没有改它，设成 WARNING 时这一行不输出 |
| 6 邮件内容 | 说明是固定文字，没有文章、笔名、账号、网址；恢复时不发信 | 看模板与测试。同一个栈里另一处中文说明在线上显示正常，所以中文不会变成问号；邮件里的样子仍要验收时看 |
| 7 另外 4 条告警 | 没有变松，只放行这一条 | 试：见改坏试验 |
| 8 公开仓库 | 没有邮箱、账号编号、密钥、本机路径、查询身份和新的金额；提交邮箱全是 noreply | 试：扫描新增行与提交说明 |

重点 4 的四种时刻（推算是简化模型，不是线上实测）：

| 时刻 | 会怎样 |
|---|---|
| 刚创建 | 过滤器不追溯旧日志；先是数据不足，再转正常，两者都不发信 |
| 日志晚到 | 单独一次提交，晚到 2 分钟以内仍有一封；晚到 3 分钟可能漏掉 |
| 整个服务几分钟没有日志 | 不会误响；正在响的会晚些恢复，其间的提交可能没有自己的邮件 |
| 恢复正常 | 不发信；之后再有提交会另发 |

### 改坏试验

在 `.superpowers/` 下的副本里改，仓库文件没有动过。未改的对照全部通过，下面每一处都有测试失败：

| 改了什么 | 抓到的用例 |
|---|---|
| 规则改成按文字搜；改成带通配符 | 有人提交；其他日志不触发 |
| 过滤器挂到 web 日志组 | 有人提交 |
| 去掉上报 0 | 没有人提交 |
| 加恢复通知；加数据不足通知 | 没有人提交 |
| 没有数据算告警 | 没有人提交 |
| 换一个通知主题；说明里加网址 | 有人提交 |
| 3 个里要 3 个；周期改 5 分钟 | 几分钟后又有人提交 |
| 去掉别的告警的恢复通知；多加一条告警；别的告警冒用名字 | 告警（原有 4 条的用例） |
| 日志文字改成带空格；api 容器的级别设成 WARNING | 有人提交__日志约定 |
| 发布脚本查询告警 | 提醒正在响时发布、提醒没有建好 |

### 检查结果

- 本机：`assert_templates.py` 退出 0；`cfn-lint` 1.64.0 退出 0；`openspec validate add-review-reminder --strict` 通过；`.sdd/scripts/check.sh` 42 项通过。
- GitHub 在 `7586ee77` 上：`make-check`、`e2e`、`security`、`check` 四项都通过。

### 没有验证的事

- 两个资源还没有建到线上（复查时），没有真实的告警与邮件。
- 没有运行 `deploy.sh`；失败后退回、重跑不重复，是看代码和 AWS 的行为得出的。

### 复查后的修改

时间：2027-01-01，由复查人按协调者的决定修改，只改文字：

- `spec.md`：相隔 5 分钟以上「MUST 另发一封」改为 SHOULD，写出两种例外；场景「几分钟后又有人提交」的前提加上日志一直有并且按时送到。10 分钟内发出邮件仍是 MUST。
- `design.md` 的 D3 表头与「会漏什么」、`deploy/README.md`「多久到、几封」：改为「通常」，写出同样的两种例外。
- `deploy/README.md`「启用」：注明相对路径要换成配置文件的实际位置。

| 命令 | 结果 |
|---|---|
| `git diff --stat 7586ee77 -- deploy` | 只有 `deploy/README.md`，2 行 |
| `git diff --quiet 7586ee77 -- deploy/cfn deploy/tests deploy/lib 'deploy/*.sh' deploy/deploy.example.env` | 退出 0：模板、测试、脚本与站长运行的那一版一字不差 |
| `assert_templates.py` | 退出 0，63 项通过，没有失败 |
| `openspec validate add-review-reminder --strict` | 通过 |
| `.sdd/scripts/check.sh` | 42 项通过，0 项失败 |

站长已运行完 `infra`（协调者转述）。复查人没有再查线上的结果。

## Baseline Compliance

复查人独立核对，提交 `7586ee77`。

| 条款 | 结论 |
|---|---|
| arch §1 邮件、基础设施即代码 | 符合：不启用 SES；用 CloudFormation |
| arch §2 绿灯 | 符合：GitHub 的 `make-check` 在这个提交上通过 |
| arch §3、§4 | 不适用：没有应用代码 |
| arch §5 可追溯 | 符合：7 个场景都有对应用例 |
| arch §8 日志、告警 | 符合：沿用现有主题；日志保留 14 天没变；原有 4 条告警没变 |
| prod BR-9 | 符合：指标没有维度，邮件说明是固定文字 |
| prod BR-10、AC-3 | 符合：提醒只靠日志相连，坏了不影响提交 |
| prod BR-11、AC-4 | 符合：邮件数有上限；每人的提交次数由 `add-post-review` 限制 |
| docs/baseline/design.md | 不适用：没有界面 |

安全：没有新增权限、收件人和密钥；别人在网址里写这个词不会触发邮件。

## Human Acceptance

**未做。** 要等提交审核的功能上线后，由站长在手机上试：

1. 用另一个账号（不是站长账号）登录博客，写一篇测试文章，点「提交审核」。
2. 10 分钟内看手机邮箱，应收到一封主题里带 `curryxu-blog-review-waiting` 的邮件。
3. 看说明是不是「有人提交了文章，等你审核。这不是网站故障。请打开博客的写作页，进博客后台查看。」，中文正常，没有文章标题、正文、笔名和写作者的账号。
4. 再等 10 分钟，不应收到「恢复正常」的邮件。
5. 再提交一次，应收到第二封。

结论与确认人：待填。
