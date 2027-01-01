# Verification: fix-e2e-stack-sharing

## Implementation Evidence

时间：2027-01-02。代码提交：`0464e881`（`fix(e2e): queue runs on one machine and leave other stacks alone`）。以下命令在该提交上重跑过一遍（macOS，bash 3.2）。`docker`、`pnpm` 全是假的，锁是真的，锁文件换到临时目录。

### 命令与结果

| 命令 | 结果 |
|---|---|
| RED：`bash scripts/tests/e2e-lock.sh <改动前的 e2e.sh>`（取自 `29bb278f`） | 退出 1，`5 case(s) failed`：1、2、3、5、6 失败，4、7、8 通过 |
| GREEN：`bash scripts/tests/e2e-lock.sh` | 实现子代理连跑两次、主会话再跑一次，三次都是 `0 case(s) failed`，退出 0 |
| `bash -n scripts/e2e.sh scripts/tests/e2e-lock.sh` | 退出 0 |
| `shellcheck scripts/e2e.sh scripts/tests/e2e-lock.sh` | 退出 1：只有一条 SC1091（info，没有跟进读 `aws-local-env.sh`），那一行本次没改 |
| `openspec validate fix-e2e-stack-sharing --strict` | 通过 |

RED 的失败摘要：
- 1：后一份的 `up` 没有排在前一份的 `down` 之后；前一份跑着时容器丢了。
- 2：没有等遗留步骤结束；`up` 前没有清掉遗留容器。
- 3：别人的容器在时照样 `up`、`down`；退出码 0（应为 1 / 143）；没有逐轮提示。
- 5：不排队；INT、TERM 时退出码 0（应为 130 / 143）。
- 6：不会超时退出（退出码 0）；没有逐轮提示。

任务书预期 7、8 通过、未提 4。4 在旧脚本上也通过：该场景里只有自己起的容器。

整套检查（`make check`、`make e2e`）本地没跑：这台机器上别的工作区正在用 docker。等 PR 在 GitHub 上跑；Linux 的 `flock` 一路也由 PR 的 e2e 作业验证，本地没跑过。类型检查、lint、构建命令针对 `apps/`，本次没有改动，未运行。

### 推送前补的三处（提交 `7ab0994c`）

时间：2027-01-02。`fix(e2e): stop when it cannot tell whose containers are there`。`docker ps` 查询失败时原样显示报错并以 1 退出，不 `up` 也不 `down`。以下是主会话在该提交上跑的（macOS，bash 3.2；`docker`、`pnpm` 仍是假的）。上面那张表是 `0464e881` 当时的结果。

| 命令 | 结果 |
|---|---|
| `bash scripts/tests/e2e-lock.sh`，连跑两次 | 两次都是 `0 case(s) failed`，退出 0 |
| 同一脚本测补之前的 `e2e.sh`（取自 `e29f57c7`） | `1 case(s) failed`：只有 3。查询失败时退出 0（应为 1），没有 docker 报错和说明，照样 `up` / `down`，别人的容器没了 |
| 同一脚本测改动前的 `e2e.sh`（取自 `29bb278f`） | `5 case(s) failed`：1、2、3、5、6 失败，4、7、8 通过 |
| `bash -n scripts/e2e.sh scripts/tests/e2e-lock.sh` | 退出 0 |

- 后两次运行的 stderr 各出现一次 `child setpgid …: Operation not permitted`，不影响结果。评审推断来自证明脚本自己的 shell 的作业控制，没有复现确认。
- 只有 `up b found=none` 证明不了「`down` 做完才放锁」：提前放锁时后一份会自己删掉遗留，照样看到 none。第 1 条另加了「日志里没有 `down b found=a`」；实现子代理用提前关掉描述符 9 的临时副本确认它会失败（子代理报告，主会话没有重跑这项）。
- 任务评审（一轮，只看这次差异）：规格符合、代码质量通过，没有 Critical、Important，也没有值得改的 Minor。
- `make check`、`make e2e` 仍没在本地跑，等 PR 的 CI。

### 独立复查以后补的（2027-01-02）

复查发现：有人在跑 e2e 时，别的工作区的 `make test` 会失败。`test_aws_isolation.py` 有两条测试真的执行 `scripts/e2e.sh`，用假的 docker，限时 30 秒；脚本在第一次调用 docker 之前先排队，锁被占着就等到超时。改法见 design.md D15。

占住真的 `/tmp/curryxu-e2e.lock`，跑 `uv run pytest -q tests/unit/test_aws_isolation.py -k e2e`：

| 步骤 | 结果 |
|---|---|
| 改之前 | 2 failed，都是 `TimeoutExpired`（30 秒） |
| 改之后 | 2 passed，跑了两次；测试结束时锁还占着 |
| 改之后、锁没被占，整个文件 | 9 passed |

`scripts/tests/e2e-lock.sh` 的改动：
- 新的第 9 条：锁被占着、docker 又用不了，马上以 1 退出。改之前失败（一直排队）。
- 第 3 条「一开始查询失败」现在由开头的检查拦下，断言改为 `docker is not available`；等待途中查询失败的断言不变。
- 第 1 条加一句：`down` 成功后锁文件里的记录已清空。去掉 `e2e.sh` 里清空的那一行，这一句失败。
- 第 6 条和第 3 条等满 60 轮的时限放宽到 150 秒，第一份占锁改为 180 秒：忙的机器上 60 轮要 31 到 45 秒，原来会误报。

结果：macOS 前台运行 9 条全过，Linux 容器（`flock`）9 条全过。放宽时限之前有一次把它放在后台运行（`&`），3、5、7 失败：非交互 shell 的后台任务忽略 SIGINT，被测脚本收不到；同样方式下改之前的 `e2e.sh` 也收不到。它要在前台运行。

### Scenario → 测试覆盖

`skip_specs: true`，没有 Scenario。行为与 `scripts/tests/e2e-lock.sh` 用例的对应：

| 行为 | 用例 |
|---|---|
| 排队，跑着的那份容器一直在 | 1 |
| 强杀后等遗留步骤结束，清掉遗留再跑 | 2 |
| 不动不拿锁者的容器，满 60 轮以 1 退出 | 3 |
| `up` 失败保留退出码，只删自己起的 | 4 |
| 排队时 INT / TERM | 5 |
| 排队超时 | 6 |
| 跑测试时的信号与退出码，`down` 一次 | 7 |
| 没有 `lockf` 和 `flock` | 8 |
| 锁被占着、docker 用不了，马上以 1 退出 | 9 |
| `docker ps` 失败（一开始或等待中）以 1 退出，不碰容器 | 3 |

### 基线自检

| 基线条款 | 依据 | 结论 |
|---|---|---|
| arch.md §2 端到端一行 | `git diff 29bb278f 0464e881 -- docs/baseline/arch.md`：只在该行末尾补一句 | 符合（按 design.md 修改基线） |
| arch.md §2 绿灯 | 见上，等 PR 的 CI | 未验证 |
| arch.md §4 注释只写为什么 | 评审指出少数注释在说明「是什么」（函数头用法说明一类） | 基本符合，见下 |
| arch.md §5 行为有测试 | 上表 | 符合 |
| plan 的改动范围 | `git diff --stat`：`scripts/`、`docs/baseline/arch.md`、本 change 目录 | 符合 |

### 任务评审（一轮，按协调者要求不另做收尾评审）

规格符合：通过。代码质量：通过。没有 Critical、Important。7 条 Minor 当轮不改；1、2、4 在推送前已改（`7ab0994c`）：

1. **已改。** 证明脚本没有核对 `sed` 确实换掉了锁路径；以后改了 `LOCK_FILE` 的写法，它会用到真的锁。
2. **已改。** 没有证明「`down` 做完才放锁」（假 `down` 瞬间返回）。评审读代码确认顺序正确。
3. **成功清空已补**（第 1 条）；`down` 失败保留记录仍没有测。
4. **已改。** `docker ps` 失败按没有容器处理（plan 如此）：等别人时遇到一次查询失败会结束等待。
5. 没有锁工具时，同一工作目录的第二份仍会删第一份的容器。
6. 少数注释说明的是「是什么」。
7. 证明脚本退出时对记过的全部 PID 发 TERM，含已结束的。

## OpenSpec Verify

## Baseline Compliance

## Human Acceptance
