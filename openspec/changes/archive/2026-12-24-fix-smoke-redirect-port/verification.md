# Verification: fix-smoke-redirect-port

## Implementation Evidence

记录时间：2026-12-24 13:55 +0800；代码树提交：`226b36e`（之后只有本文件与 tasks.md 的勾选）。执行者：协调者派发的单个 worker，未使用子 Agent（design.md D7）。全程没有对 AWS 做任何调用；`actionlint`、`gitleaks` 的镜像来自 Docker 镜像仓库。

### 提交

| 提交 | 内容 |
|---|---|
| `e752a51` | docs(spec): plan fix-smoke-redirect-port |
| `6a03ad1` | docs(spec): approve fix-smoke-redirect-port（G1，owner 2026-12-24 批准） |
| `faaed21` | test(deploy)：用例 42a、42b（红灯，仅测试） |
| `b045fc1` | fix(deploy)：`deploy/smoke.sh` 新增 `_strip_https_default_port` 并用于 `http-redirect` |
| `226b36e` | docs(deploy)：README 冒烟检查表的 `http-redirect` 一行 |

### TDD 过程（Task 1、Task 2）

| 步骤 | 命令 | 结果摘要 |
|---|---|---|
| RED（`faaed21`，`smoke.sh` 未改） | `bash deploy/tests/run.sh` | `失败 发布后自动冒烟检查 / 明文重定向的地址带默认端口 443 时仍通过：assert_exit: 期望退出码 0，实际 1`；`--- 测试结果：通过 62 / 失败 1 ---`，退出码 1。42b 此时已通过（护栏，旧脚本本来就判这 8 个值失败） |
| GREEN（加入 `_strip_https_default_port` 后） | `bash deploy/tests/run.sh` | `--- 测试结果：通过 63 / 失败 0 ---`，退出码 0 |
| 变异 (a)：把函数临时改成去掉任意数字端口 | `bash deploy/tests/run.sh` | `失败 …明文重定向的地址与期望不一致时失败：Location=「https://blog.curryxu.com:8443/login?next=%2Faccount」时 smoke 应以非 0 退出，实际退出码 0`；通过 62 / 失败 1；随后还原 |
| 变异 (b)：把函数临时改成不检查协议 | `bash deploy/tests/run.sh` | `失败 …Location=「http://blog.curryxu.com:443/login?next=%2Faccount」时 smoke 应以非 0 退出，实际退出码 0`；通过 62 / 失败 1；随后还原 |
| 还原核对 | `git diff deploy/smoke.sh` | 只含新增函数与 `elif` 条件一处改动，没有残留的变异 |
| 静态检查 | `shellcheck --shell=bash --severity=warning deploy/smoke.sh` | 无输出，退出码 0 |
| README 同步后（`226b36e`） | `bash deploy/tests/run.sh` | 通过 63 / 失败 0，含用例 49、50、52 |

### 全量与专项检查（最终代码树 `226b36e`）

| 命令 | 结果摘要 |
|---|---|
| `make check` | 退出码 0。契约检查 PASSED；ruff、eslint、prettier、mypy、`tsc --noEmit` 无问题；pytest `77 passed`；vitest `Test Files 55 passed (55)`、`Tests 555 passed (555)`；`pnpm build`、`docker build`（api、web）成功；`deploy-check`：cfn-lint 无输出、`assert_templates.py` 与 `assert_workflow.py` 全部通过、`check-web-image.sh` ①至⑦ 通过、`bash -n` 与 shellcheck 无输出、`deploy/tests/run.sh` 通过 63 / 失败 0、末行 `deploy-check 通过` |
| `docker run --rm -v <worktree>:/repo -w /repo rhysd/actionlint:1.7.12` | 无输出，退出码 0（`make check` 内的 actionlint 因本机未安装而跳过，这里用与 CI 相同版本补跑） |
| `docker run --rm -v <主仓库根>:<同一路径> -w <worktree> zricethezav/gitleaks:v8.30.1 git . --config .gitleaks.toml --redact --no-banner` | `294 commits scanned. … no leaks found`，退出码 0（与 CI 同一调用、同一版本） |
| `openspec validate fix-smoke-redirect-port --strict` | `Change 'fix-smoke-redirect-port' is valid` |
| `.sdd/scripts/check.sh` | `Totals: 5 passed, 0 failed`；归档项 `10 passed, 0 failed`；`✓ 规格校验全部通过` |

未运行 `make e2e`：任务指令列出的验证项不含它，本 change 不改站点代码。

### Scenario → 测试覆盖

| Scenario | 测试 | 证明 |
|---|---|---|
| 发布后自动冒烟检查 / 明文重定向的地址带默认端口 443 时仍通过 | `deploy/tests/run.sh` 用例 42a | RED（`faaed21`）→ GREEN（`b045fc1`） |
| 发布后自动冒烟检查 / 明文重定向的地址与期望不一致时失败 | 用例 42b（spec 的 5 个 `Location`，外加 3 个护栏：带 `:443` 但路径不同、路径或查询里含 `:443`、`Location` 为空） | 作为护栏先通过；两次变异检查都让它变红 |
| 站点经 HTTPS 在公开域名提供服务 / 明文请求被重定向 | 既有用例 36（不带 `:443`）与 42a（带 `:443`） | 离线证明冒烟检查两种写法都接受；线上实际返回由协调者提供的 run 51489218890 日志说明，本 change 未再核对 |
| 发布后自动冒烟检查 / 全部检查通过、某项检查失败、域名尚未解析时重试 | 既有用例 36、37、38 | 最终树上通过 63 / 失败 0 |

### 基线自检（对照 design.md Baseline Compliance）

| 基线条款 | 自检依据 | 结果 |
|---|---|---|
| arch.md §1 基础设施即代码（脚本放 `deploy/`，幂等） | 改动只在 `deploy/smoke.sh`、`deploy/tests/run.sh`、`deploy/README.md`；`git diff 402327d..226b36e --stat` 不含 `deploy/cfn/` | 满足 |
| arch.md §2 绿灯 = `make check` | 见上表，退出码 0 | 满足 |
| arch.md §2 测试不得访问真实 AWS 与外部服务 | 新用例只用 `deploy/tests/fakes/curl` 的离线响应文件；未调用 AWS | 满足 |
| arch.md §4 注释只写「为什么」 | `_strip_https_default_port` 上方只有一行说明为何放宽 `:443` | 满足 |
| arch.md §5 可追溯 | 测试名以 Requirement「发布后自动冒烟检查」与 Scenario 名开头 | 满足 |
| arch.md §7 全程 HTTPS | `http://…:443` 在 42b 中判失败 | 满足 |
| arch.md §8 可观测性 | 失败信息仍显示原始 `Location`（42b 逐个断言「实际 <值>）」） | 满足 |
| arch.md §9 工具链排除目录 | 未新增目录与工具；报告写在被 git 忽略的 `.superpowers/reports/` | 满足 |
| docs/baseline/design.md、prod.md §8 | 不涉及界面与内容 | 不适用 |

### 未覆盖与已知限制

- 线上共用 ALB 返回的 `Location` 是否带 `:443`，依据协调者提供的 2026-12-24 run 51489218890 日志；本 change 不对 AWS 或线上站点发请求，上线后的证明留给 tasks.md 的 Workflow follow-up（重新发布一次，看冒烟 7/7）。
- design.md D5（同时放宽主规格里「明文请求被重定向」场景的措辞）是 Agent 自定，请 verify 阶段与 owner 复核。

## OpenSpec Verify

### 第 1 次：2026-12-24 15:15 +0800

- **commit**：`a1f6d0a`（代码树与 `226b36e` 相同，之后只有本文件与 tasks.md）。
- **新上下文**：是。由协调者另派的 worker 执行，没有参与规划与实现；没有对 AWS 做任何调用。
- **分支基线**：`git fetch origin` 后 `origin/main` 为 `402327d`，`git merge-base --is-ancestor origin/main HEAD` 退出码 0，且 `git log HEAD..origin/main` 为空，本分支已包含最新的 origin/main（第一次 fetch 遇到网络连接被重置，重试成功）。

#### Summary

| Dimension | Status |
|---|---|
| Completeness | 4/4 tasks 勾选；2 条 MODIFIED 需求都有实现与测试 |
| Correctness | 2/2 条 MODIFIED 需求有实现证据；MODIFIED 块共 9 个 Scenario：新增 2 个由用例 42a、42b 直接覆盖，修改 1 个（明文请求被重定向）由用例 36 与 42a 离线覆盖，未改动的 6 个沿用既有覆盖且全部仍通过 |
| Coherence | design.md D1 至 D7 均被遵循；代码与既有 `deploy/smoke.sh`、`deploy/tests/run.sh` 的风格一致 |

#### 本次亲自重跑的证据

| 命令 | 结果摘要 |
|---|---|
| `make check` | 退出码 0。pytest `77 passed`；vitest `Test Files 55 passed (55)`、`Tests 555 passed (555)`；契约检查 PASSED；`deploy-check` 内 shellcheck 无输出、`run.sh` `通过 63 / 失败 0`、末行 `deploy-check 通过`；跑完后 `git status --short` 为空（没有生成物漂移） |
| `bash deploy/tests/run.sh` 与 `/bin/bash deploy/tests/run.sh`（bash 3.2.57） | 两次均 `通过 63 / 失败 0`，含 42a、42b 与用例 49、50、52 |
| `docker run --rm -v <worktree>:/repo -w /repo rhysd/actionlint:1.7.12` | 无输出，退出码 0（本机无 actionlint；镜像已在本地，与 CI 同版本） |
| `docker run --rm -v <主仓库根>:<同一路径> -w <worktree> zricethezav/gitleaks:v8.30.1 git . --config .gitleaks.toml --redact --no-banner` | `296 commits scanned … no leaks found`，退出码 0（与 CI 同一调用、同一版本） |
| `openspec validate fix-smoke-redirect-port --strict` | `Change 'fix-smoke-redirect-port' is valid` |
| `.sdd/scripts/check.sh` | `Totals: 5 passed, 0 failed`；归档项 `10 passed, 0 failed`；`✓ 规格校验全部通过` |

#### 重点核对

1. **只把 https 默认端口 443 视为等价**：读 `deploy/smoke.sh:26-39`，`_strip_https_default_port` 只在以 `https://` 开头时才处理，取 `https://` 之后到第一个 `/`、`?`、`#` 之前的主机部分，仅当它恰以 `:443` 结尾才去掉。另写了探针 `.superpowers/reports/probe-strip-port.sh`（被 git 忽略，不提交），从 `smoke.sh` 原样抽出该函数，在 bash 3.2.57 下试 18 个输入，全部符合预期：`https://h:443/p?q`、`https://h:443`、`…:443?x`、`…:443#f` 被规范化；`:8443`、`:4430`、`:44`、`:80`、`http://h:443/…`、`HTTPS://h:443/…`、`https://u:443@h/…`、路径或查询里的 `:443`、`:443:443`（只去一次）、空串、无协议地址都原样返回。加上用例 42b 对真实 `smoke.sh` 的 8 个反例（端口、主机、路径、查询、协议不同；带 `:443` 但路径不同；查询里含 `:443`；`Location` 为空），端口、主机、路径、查询、协议不同仍判失败，且失败信息保留原始 `Location`。
2. **其他冒烟检查没被放宽**：`git diff main...HEAD -- deploy/smoke.sh` 只有新增的函数与一行注释（`--numstat`：新增 16 行、替换 1 行，其中 1 行替换就是 `http-redirect` 的比较条件）；`healthz`、`home`、`hsts`、`account-redirect`、`login-page`、`register-page` 的代码未动，`http-redirect` 的 301 状态码要求与 `_expected_loc` 也未动。`git diff 402327d..HEAD --stat -- deploy/cfn deploy/tests/fakes .github apps docs/baseline openspec/specs` 无输出，没有改 CloudFormation、fake curl、工作流、站点代码、基线与主规格。
3. **D5 是否恰当：恰当，保留**。依据：(a) 主规格原文「`Location` 等于 `https://blog.curryxu.com/login?next=%2Faccount`」与线上事实（design.md 引用的 run 51489218890 日志：共用 ALB 的 80 监听器返回带 `:443` 的 `Location`；该日志本次未再核对，也没有访问线上；它与 `add-site-deployment` 的停止条件「80 监听器默认动作是 301 到 HTTPS 443」不矛盾）不符，不改的话规格场景与冒烟检查对不上；(b) 改法只是在需求句里加一个括号、在场景 THEN 里补一句「`:443` 写不写都符合」，语义等价（RFC 3986 按协议规范化），没有新增行为，且 `https://blog.curryxu.com:443/…` 是被明文点名的例子；(c) 它只涉及 ALB 的明文重定向，场景「未登录访问账号页的跳转地址使用公开域名」讲的是站点自己生成的重定向（仍不含端口号），与之不冲突；(d) 两个 MODIFIED 块都带齐了主规格的全部原有 Scenario（4 个与 3 个），归档时不会丢场景。
4. **TDD 红灯成立**：`git diff 402327d faaed21 --stat` 里 `deploy/smoke.sh` 未变，所以 42a 的红灯（62 通过 / 1 失败）确实是对旧脚本跑出的；`b045fc1` 才加实现。红灯与两次变异检查的输出沿用上面「Implementation Evidence」，本次未重放。

#### Issues

**CRITICAL（0）**：无。

**WARNING（0）**：无。

**SUGGESTION（1）**

- S1：主规格场景「站点经 HTTPS 在公开域名提供服务 / 明文请求被重定向」没有一个测试名包含它自己的名称（arch.md §5 可追溯的字面要求）。建议：不处理。理由：这个场景的真实证明是线上 80 监听器，离线只能间接证明；`add-site-deployment` 归档时已用同样的映射（该 change 的 design.md 第 248 行与 verification.md 第 35 行：用例 36 与 `http-redirect` 冒烟），本 change 没有削弱它，还多了 42a；上线后的证明留给 Human Acceptance（下次发布后冒烟 7/7）。

#### Agent 自定（verify 阶段）

- V1：S1 按 SUGGESTION 而不是 WARNING 处理（来源：Agent 自定；理由：该场景在改动前就是这样映射的，且离线无法覆盖真实 ALB，规格只改了措辞没有改行为）。
- V2：D5 的复核结论是「保留」，不删除 spec.md 里的那个 MODIFIED 块（来源：Agent 自定；依据见上面第 3 点）。

#### Final Assessment

CRITICAL 0、WARNING 0、SUGGESTION 1，没有跳过的检查。Ready for archive（S1 为已知的既有映射，不需要处理）。

## Baseline Compliance

核对时间：2026-12-24 15:15 +0800，commit `a1f6d0a`。基线之间没有冲突；没有偏离，所以没有需要维护人批准的偏离项。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §1 基础设施即代码（脚本放 `deploy/`，幂等） | `git diff main...HEAD --name-only`：业务文件只有 `deploy/README.md`、`deploy/smoke.sh`、`deploy/tests/run.sh`，其余是本 change 目录；`git diff 402327d..HEAD --stat -- deploy/cfn` 无输出；smoke 是只读检查 | 满足 |
| arch.md §2 绿灯 = `make check` | 本次亲自重跑，退出码 0（pytest 77、vitest 555、`deploy-check` 含 `run.sh` 63/0），跑完工作区无漂移 | 满足 |
| arch.md §2 测试不得访问真实 AWS 资源、外部服务与 AI | 新用例只用 `deploy/tests/fakes/curl` 的离线响应文件；`git diff` 显示 fakes 未改；本次 verify 没有对 AWS 做任何调用（actionlint、gitleaks 镜像为本地已有） | 满足 |
| arch.md §4 注释只写「为什么」 | `deploy/smoke.sh:26` 一行注释写为什么放宽 `:443`、为什么只放宽这一种，没有复述代码；`run.sh` 新用例头注释写原因 | 满足 |
| arch.md §4 通用：依赖要锁版本 | 没有新增依赖、镜像与工具 | 满足 |
| arch.md §5 可追溯：每个 Scenario 至少一个自动化测试，测试名含 Requirement 或 Scenario 名 | 用例 42a、42b 的名称以 Requirement「发布后自动冒烟检查」加各自的 Scenario 名开头；既有 Scenario 的用例 36、37、38 仍通过；「明文请求被重定向」无同名测试，沿用 `add-site-deployment` 的映射，见 OpenSpec Verify 的 S1 | 满足（S1 为 SUGGESTION） |
| arch.md §7 全程 HTTPS | `http-redirect` 仍要求 301 且规范化后的 `Location` 恰为 https 期望地址；`http://…:443` 在 42b 与探针里都判失败 | 满足 |
| arch.md §8 可观测性（失败要指出失败项与实际值） | 失败信息仍是「Location 不符（期望 …，实际 <原始值>）」；42b 逐个断言输出含 `实际 <值>）` | 满足 |
| arch.md §8 发布流程 | `git diff` 未改 `.github/workflows/deploy.yml` 与 `deploy/deploy.sh`；冒烟的调用方式与默认地址不变 | 满足 |
| arch.md §9 工具链排除 `.worktrees/`、`.superpowers/`、`.sdd/`、`.claude/` | 没有新增目录与工具；汇报与探针只写在被 git 忽略的 `.superpowers/`（`.gitignore:3`）；`git diff main...HEAD --name-only` 不含这些目录 | 满足 |
| arch.md §10 影响清单追加项 | proposal.md 的 Impact 逐项写明：无数据库迁移、无接口契约变化、无基础设施与权限变化、无成本变化、无任务与队列、无依赖 | 满足 |
| docs/sdd/sdd-standard.md §4 TDD 与证据 | 红灯提交 `faaed21` 只改 `deploy/tests/run.sh`（`git diff 402327d faaed21 --stat`），实现在 `b045fc1`；证据含命令、输出摘要与 commit SHA | 满足 |
| CLAUDE.md 提交约定与硬性规则 6 | 6 个提交都是 Conventional Commits（`docs(spec)`、`test(deploy)`、`fix(deploy)`、`docs(deploy)`）；没有改 `.claude/`、`.agents/`、`.sdd/` 与 `openspec/specs/` | 满足 |
| docs/baseline/design.md | 不涉及界面 | 不适用 |
| docs/baseline/prod.md §8 AC-1 至 AC-6 | 不展示内容、不涉及登录、外部服务、成本与个人数据，不是列表页 | 不适用 |

## Human Acceptance

- **范围**：本 change 只改发布后冒烟检查的比较逻辑，没有用户可见的站点行为变化；离线证据已由 `make check` 与上面的 OpenSpec Verify 给出。线上是否真的返回带 `:443` 的 `Location`、重新发布后冒烟是否 7/7，只有下次发布才能证明，本 change 不对 AWS 或线上站点发请求。
- **批准**：owner 2026-12-24 在 Orca item「博客上线前准备」上批准这个修复（「冒烟检查改成带不带 :443 都算通过，开一个小 fix- change，可以吗? → 可以」）。design.md 的 D2 至 D6（Agent 自定）因此标注为「Agent 自定，owner 2026-12-24 批准本修复」。
- **发布后确认**：原定下次发布后，owner 确认冒烟检查 7/7 通过（含 `http-redirect`）。步骤：触发一次发布（或手动运行 deploy 工作流的 smoke 模式），在运行日志里看到 7 行「通过 …」且含「通过 http-redirect」，退出码 0。结论：通过。`035a5bb`、`4ff13fe`、`b15b840` 三次发布的冒烟检查都是 7 项全过，含 `http-redirect`。确认人：协调者（核对过三次运行的日志）；owner 没有单独确认。补记（change fix-ci-compose-and-web-followups）：依据由协调者转述，补记时未独立核实。
