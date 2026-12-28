# Verification: add-backend-runtime

## Implementation Evidence

时间：2026-12-27。被验证的代码 commit：`ed5f7c6`（其后只有本文件的提交）。分支 `feature/add-backend-runtime`，未推送。

### 命令与结果

在 `ed5f7c6`、工作区干净时运行。

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check`（含 api-contract、lint、类型检查、测试、构建、deploy-check） | 退出码 0：ruff 通过，48 个文件格式正确；mypy 48 个源文件无问题；pytest 85 passed；Vitest 12 个文件 52 passed；后端与站点镜像构建成功；镜像检查 ⑥ 四行通过；部署脚本测试 98 通过 / 0 失败；`deploy-check 通过`。actionlint 未安装、跳过 |
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e` | 退出码 0：58 passed；compose 项目 `curryxu-e2e` 已拆 |
| `.sdd/scripts/check.sh` | 16 passed, 0 failed |
| `.sdd/bin/openspec validate add-backend-runtime --strict` | valid |

没有调用 AWS，没有运行 `deploy.sh` 的任何子命令，没有推送。

### 各 Task 的见红与通过

`make` 命令均带上面的锁。子代理在各自提交前运行；最终结果以上表为准。

| Task | 见红 | 通过 |
|---|---|---|
| 1 | `uv run pytest tests/unit/test_compose_consistency.py`：1 failed（`18.7` ≠ `16.16`）。两处断言放宽按 plan 没有 RED | `make test`：后端 79、前端 50 |
| 2 | `uv run pytest tests/unit/test_config.py tests/integration/test_readyz.py`：5 个新用例 failed | 同命令 16 passed；全量 84；`docker build` 与镜像内加载证书包退出码 0 |
| 3 | Vitest：2 failed（`rewrites is not a function`）；`make e2e E2E_ARGS="e2e/api-proxy.spec.ts"`：2 failed（代理到 8000 被拒）；`make deploy-check`：基础镜像断言 failed | Vitest 5；`make e2e` 58；`make deploy-check` |
| 4 | `make deploy-check`：5 项模板断言 failed；`bash deploy/tests/run.sh`：71/5 | `make deploy-check`，run.sh 76/0 |
| 5 | `make deploy-check`：7 项模板断言 failed；后补的日志组默认值断言先 failed（实际 `''`） | `make deploy-check`，run.sh 76/0 |
| 6 | 直接跑三个套件：模板 2 failed、查询 4 failed、run.sh 76/15 | `make deploy-check`，run.sh 91/0（第一次 89/2，是假响应写错） |
| 7 | `make deploy-check`：7 个新用例 failed。修复轮：8 种放宽 `ci.yaml` 的改法都让断言失败后还原 | `make deploy-check`，run.sh 91/0 |
| 8 | `make deploy-check`：90/3。修复轮：临时删掉守卫后 93/3 | `make deploy-check`，run.sh 96/0 |
| 9 | `make deploy-check`：2 项工作流断言 failed；run.sh 92/6 | `make deploy-check`，run.sh 98/0 |
| 10 | 纯文档，无 RED | `make check` 退出码 0 |
| 整分支修复 | 模板断言 2 failed（`DependsOn`、宽限期）；`test_readyz.py` 1 failed（503 ≠ 200）；run.sh 94/4 | `make deploy-check` 98/0；`make test`：pytest 85、Vitest 52 |

改动前就通过、因而没有见红的用例（防回归用途）：e2e「后端的其他地址不暴露」；模板「任务安全组描述不变」；run.sh「基础设施已就绪」（之后收紧为要求调用 `run-task`，收紧后的写法没有对旧脚本跑过）；镜像检查 ⑥ 停后端那步由 `>= 500` 收紧为 `= 500`，是收紧一个本来通过的检查。

### Scenario → 测试

「pytest」在 `apps/api/tests/`；「run.sh」「模板」分别是 `deploy/tests/run.sh`、`deploy/tests/assert_templates.py`；「⑥」是 `scripts/check-web-image.sh` 第 6 项。

| Requirement / Scenario | 自动化证明 |
|---|---|
| 账号接口 / 已删除的账号接口都返回 404 | pytest `test_博客后端不提供账号接口__已删除的账号接口都返回404` |
| 账号接口 / 接口契约里只剩探针 | pytest `test_博客后端不提供账号接口__接口契约里只剩探针` |
| 账号接口 / 探针不受影响 | pytest `test_healthz__…`、`test_readyz__真实数据库返回200` |
| 账号数据 / 新库、旧库两个场景 | pytest `test_博客数据库不保存账号数据__…` 两条（真实 PostgreSQL 16） |
| 经站点域名访问 / 就绪检查返回成功、接口路径由后端应答、其他地址不暴露 | e2e `api-proxy.spec.ts`；Vitest `next-config.test.ts`；⑥ |
| 经站点域名访问 / 后端连不上时首页仍返回 200 | ⑥ |
| 数据库故障 / 两个场景 | ⑥；pytest `test_readyz__数据库拒绝连接时返回503` |
| 原地恢复 / 三个场景 | 只有模板断言（重启策略、`Essential`、健康检查）加 AWS 文档 |
| 加密连接 / 线上就绪检查经校验过的连接成功 | 部分：单元测试证明连接串带 `verify-full` 与证书包；线上握手没有自动化证明，靠发布后冒烟 |
| 加密连接 / 无 TLS 时拒绝、报错不含密码 | pytest 集成与单元 |
| 迁移先于发布 / 三个场景 | run.sh；`assert_queries.py`；模板（迁移任务定义、CI 权限） |
| 基础设施未就绪 / 两个场景 | run.sh |
| 只接受负载均衡 / 公网直连 3000、8000 失败 | 模板断言；线上 `nc` 未做 |
| 只接受负载均衡 / 经负载均衡访问正常 | 部分：模板（目标组、监听器规则）与冒烟脚本测试；没有以该场景名命名的用例，本 change 之前就如此 |
| 发布 / 发布成功、两个起不来、构建失败 | 模板断言（`Essential`、断路器、站点依赖后端 `HEALTHY`）；run.sh。「发布期间无非 200」只能线上观察 |
| 回滚 / 三个场景 | run.sh |
| 冒烟 / 各场景 | run.sh（假 curl） |

### 基线自检

按 design.md 的 Baseline Compliance。

| 条款 | 依据 | 结论 |
|---|---|---|
| arch §1 数据库版本 16 | `postgres:16.16`（compose、testcontainers）；arch.md v1.4 | 基线修改，G1 批准 |
| arch §1 计算「web、api、worker 三个服务」 | api 是站点任务内的容器，无 worker | 偏离，G1 批准 |
| arch §1 密钥、IaC、CI/CD | 密码经任务定义 `Secrets`；CloudFormation；OIDC 与 `production` 审批未改 | 符合 |
| arch §2 绿灯、不访问真实 AWS | 上表；假 aws | 符合 |
| arch §3 分层与数据库约定 | 后端只改 `core/config`、`core/db`、`alembic/env.py`；无接口、表、迁移变更 | 符合 |
| arch §4 配置、超时、依赖 | pydantic-settings；迁移有 `PGCONNECT_TIMEOUT`、`lock_timeout`、`statement_timeout`；无新依赖；镜像不用 `latest` | 符合。应用引擎没有显式连接超时（本 change 前就如此，`/readyz` 有 2 秒上限），见遗留 |
| arch §5 测试分层 | 数据库测试连真实 PostgreSQL | 符合 |
| arch §6 成本 | README 费用节按 design 数字更新 | 符合 |
| arch §7 安全 | `verify-full`；CI 权限按 D13 且断言精确；后端只监听回环；新增行里只有假账号号码与 `test@example.com` | 符合 |
| arch §8 发布、回滚、日志、健康检查 | 迁移先于应用；镜像标签回滚；日志 14 天 | 符合 |
| docs/baseline/design.md | 不涉及界面 | 不适用 |

### 协调者决定（owner 2026-12-27 批准，见待办 79 的 e1808、e1810）

1. `deploy/tests/assert_queries.py` 不在 plan Task 4 的文件清单里：只给假共用栈加三条假数据，断言未改。
2. 后端镜像仓库保留 `EmptyOnDelete: true` 与 `ScanOnPush: true`（design D24）。
3. arch.md §1 数据库行备注改为「与线上共用 RDS 的主版本一致」，版本升 v1.4（D24）。
4. `ApiLogGroupName` 默认值改为 `/ecs/curryxu-blog/api`，偏离 plan「默认均为空串」：空默认值过不了 cfn-lint W1030，且不加忽略规则（D24）。
5. `web` 容器 `DependsOn` `api` `HEALTHY`（D26）。据此服务宽限期由 90 秒改为 180 秒；**由 AWS 文档推断，没有在线上试过**，首次发布要看任务启动用时。
6. 连接池开 `pool_pre_ping`，带集成测试（D27）。

实现中 Agent 自定的细节见 design D25。

### 评审

10 个 Task 各做一次独立评审；Task 7、8 各有一轮修复（断言不够严、守卫没有测试）。整分支评审 1 个 Important（新任务可能在后端健康前接流量），按决定 5 修复；限定范围复审通过，其中一条 Minor（D26 理由里负载均衡检查次数写错）已在 `ed5f7c6` 更正。

### 遗留问题（本 change 不做）

- 只跑了 `infra`、没跑 `ci-role` 时，发布在推完站点镜像后才因查后端仓库被拒，报错不提 `ci-role`。（verify 之后已修，见「verify 之后的修复」。）
- 栈停在 `REVIEW_IN_PROGRESS` 时，`prepare_stack` 空等 1 小时才失败。
- `status.sh` 不显示后端镜像标签。
- 应用数据库引擎没有显式连接超时；`DB_SSLMODE` 不限取值（任务定义不设它，由模板断言按完整集合保证）。
- `scripts/check-web-image.sh` 文件权限 100644，`make web-image-check` 报 Permission denied（改动前就如此）；经 `make deploy-check` 可运行。
- 「迁移任务没有退出码」的报错仍写「查日志」，README 说这种情况通常没有日志。
- 测试缺口：`dev.sh` 的导出没有测试。（迁移三条失败分支的脚本用例已由 `15a342b` 补上。）

### 还没验证（只能上线时确认）

- 任何真实 AWS 行为：CI 角色权限与条件键、`run-task` 与等待、`DependsOn` 与 180 秒宽限期。
- 对线上 RDS 的 `verify-full` 握手；库 `blog` 是否为空、`blog_app` 能否建表。
- `DbEndpoint` 输出是不带端口的主机名（假定）。
- 公网 `nc` 验证 3000、8000；发布期间 `/healthz` 无非 200。

## OpenSpec Verify

时间：2026-12-27 19:47（CST）起记录。被验证 commit：`14995c1`（与实现证据里的代码 commit `ed5f7c6` 只差 verification.md）。**新上下文：是**，verify 会话没有参与实施。`origin/main`（`a51beb9`）是 HEAD 的祖先；`main..HEAD` 各提交的作者与提交者都是 noreply 邮箱。

### Verification Report: add-backend-runtime

| Dimension    | Status |
|--------------|--------|
| Completeness | 13/13 tasks；12 个需求（6 ADDED、6 MODIFIED）都找到了实现 |
| Correctness  | 12/12 需求有实现；38 个场景都有对应的代码或配置，其中一部分只有静态证明或只能上线确认（见下） |
| Coherence    | 实现与 design D1–D27 未发现矛盾；代码风格与仓库现有写法一致 |

结论：**CRITICAL 0，WARNING 1，SUGGESTION 5**。没有跳过的检查；没有 CRITICAL，带着上述 WARNING 可以归档，建议归档与合并前先处理它。

本次只核对和记录，没有改代码。下列问题的处理结论一律是**待答复**。

### CRITICAL

无。

### WARNING

1. `deploy/cfn/ci.yaml:68-77`：CI 角色没有 `cloudformation:TagResource`，而所有部署都带 `--tags`（`deploy/lib/common.sh:188-194`），CI 会第一次新建带标签的迁移栈。AWS Service Authorization Reference（list_cloudformation.html 的 API 操作表）把它列在 `CreateChangeSet`、`ExecuteChangeSet` 会检查的动作里。**没有在真实 AWS 上验证过**：CI 现有的成功发布（`gh run list` 查到 4 次）是更新已有的应用栈，不能证明新建带标签的栈可以。若被拒：发布停在迁移栈，应用不更新，线上不变；若拒在执行变更集这一步，新栈可能停在 `REVIEW_IN_PROGRESS`，下次发布要空等 1 小时，并需要管理员删栈。design D13 没有列这一项。建议：合并前给 CI 角色加 `cloudformation:TagResource`，资源限迁移栈，并加模板断言。处理：待答复。

### SUGGESTION

1. 迁移栈部署失败、`run-task` 调用失败、`describe-tasks` 失败三条分支没有脚本用例（`deploy/release.sh:87-88`、`deploy/lib/common.sh:362-384`）。本次用假 aws 实跑，结果都对；建议补上用例，防以后改坏。处理：待答复。
2. 只跑了 `infra` 时的报错是 AWS 的英文 AccessDenied 原文加一句中文，不提 `ci-role`，且站点镜像此时已经推上去了（`deploy/release.sh:75-76`、`deploy/lib/common.sh:325`）。建议在报错里提示运行 `deploy/deploy.sh ci-role`。处理：待答复。
3. 宽限期 180 秒盖不住后端到第 4 次及以后的健康检查才通过的情形（`deploy/cfn/app.yaml:162`）。超出的后果是任务被替换或断路器回滚，线上仍是旧版本。建议首次发布时记录实际用时。处理：协调者同意不改。
4. 协调者决定第 1 项（`assert_queries.py` 不在 plan 文件清单里）只记在本文件，design.md 的 Decisions 里没有（`openspec/changes/add-backend-runtime/design.md:94-127`）。处理：待答复。
5. CI 角色里迁移栈的 `DescribeStackEvents`、`DescribeStackResources` 和迁移任务定义的 `UntagResource`、`ListTagsForResource`，脚本没有直接调用（`deploy/cfn/ci.yaml:87-96`、`137-146`）。都是读或标签类，可以保留。处理：协调者同意不改。

实施方已列的遗留问题本次没有发现需要升级的。

### 场景证明的强度

- 只有模板断言加 AWS 文档：后端进程退出后原地恢复的三个场景（design D23 已说明）。
- 只能部分证明：线上经校验证书的连接成功；经负载均衡访问正常；发布期间无非 200。
- 「数据库不支持 TLS 时拒绝连接」有集成测试（`apps/api/tests/integration/test_readyz.py:92`），本次另用后端镜像对不带 TLS 的 PostgreSQL 16.16 实跑过迁移，被拒绝。

### 重点核对

1. **失败时线上不变：成立。** 两个镜像都推完才动任何栈；迁移每一步失败都 `die`，脚本另有 `set -e`。用假 aws（`env -i`，PATH 只含假命令与系统目录，无真实凭证）实跑 7 种失败：迁移栈部署失败、`run-task` 失败、`describe-tasks` 失败、迁移栈没有任务定义输出、任务查不到、后端镜像推送失败、旧 CI 角色查后端仓库被拒，全部在应用栈部署前停下。例外情形（不属于三步）：迁移成功而应用部署失败时库已迁移、线上仍是旧版本（本 change 没有新迁移）；发布完成后冒烟失败时新版本在线。三条无测试分支建议补（SUGGESTION 1）。
2. **只跑了 infra、没跑 ci-role：线上不变。** 预检通过，站点镜像构建并推送，在查后端仓库时被 AccessDenied 拒绝，没有任何栈被改。报错懂技术的人能看懂，但不指向 `ci-role`（SUGGESTION 2）。
3. **回滚传空镜像标签：AWS CLI 接受。** 依据 AWS CLI 源码 `awscli/customizations/cloudformation/deploy.py`（tag 2.43.0 与本机依赖里的 1.32.49）：`参数名=` 按第一个 `=` 切开得到空字符串，作为 `ParameterValue` 传出，不会变成沿用旧值。模板里 `ApiImageTag` 默认就是空串。
4. **CI 权限：脚本里的调用都有对应权限。** `run-task` 传的是栈输出里带版本号的完整任务定义 ARN，与策略的 `task-definition/curryxu-blog-migrate:*` 匹配。多给的只有 SUGGESTION 5 那几项读与标签动作。可能漏给 `cloudformation:TagResource`（WARNING 1）。新建不存在的栈所需的变更集、查询动作已覆盖。
5. **密码不外泄：成立。** 用带特殊字符和记号的假密码实跑后端镜像：缺配置、端口非法、日志级别非法、不支持 TLS、主机解析不了、`sslmode` 非法、密码错误、就绪检查失败（DEBUG 级别），所有输出里记号出现 0 次；带特殊字符的正确密码能完成迁移。发布脚本只经手密钥 ARN。
6. **180 秒：够用，但依赖后端在前三次健康检查内通过。** 按模板数字（后端检查间隔 30、超时 5、重试 3、启动期 60；站点启动预算 30；负载均衡间隔 30）：后端第 1 次通过约 62 到 90 秒，第 2 次约 130 秒，第 3 次约 165 秒；第 4、5 次才通过的最慢情形约 180 到 210 秒。本机 `--cpus=0.25` 从外部请求测后端 12 到 15 秒可应答（不是 Fargate 的 CPU）。宽限期的起算点是文档推断（SUGGESTION 3）。
7. **转发范围：成立。** 在与任务一致的双容器环境里发了约 50 种路径（`//`、`%2F`、`..`、`%2e`、`%252e`、`%5c`、反斜杠、`;`、大小写、POST/OPTIONS/HEAD）。直连后端时 `/docs`、`/openapi.json`、`/healthz` 返回 200（对照）；经站点全部到不了，后端访问日志里只出现 `/api/v1…` 与 `/readyz`。`/api/v1/../../healthz` 得到的 200 是站点自己的 `/healthz`。
8. **改动前就通过的用例：改坏实现后都会失败，还原后工作区干净。**
   - e2e「后端的其他地址不暴露」：加一条 `/api/:path*` 转发后失败。
   - 模板「任务安全组描述不变」：改描述后失败。
   - 两处放宽的账号断言：加一个账号接口、让 0005 迁移不删 users 表后，5 个用例失败（含这两处）。
   - run.sh「基础设施已就绪」：跳过迁移后失败；把预检条件改错后失败。
   - 镜像检查停后端那步（`= 500`）：临时让后端停掉时返回 503，只有这一步失败。
9. **网站看起来不变：成立。** `apps/web/src/app` 没有改动；现有 e2e 与 Vitest 用例没有改，只有新增；站点 Dockerfile 只换基础镜像来源，标签仍是 `node:26-slim`。部署测试里被替换的断言都对应有意的改动（宽限期、内存、环境变量、执行角色改为精确权限断言），没有放宽。
10. **协调者决定：来源没有写成 owner。** design.md D24、D26、D27 和本文件都写的是协调者决定；第 1 项只在本文件（SUGGESTION 4）。

### 检查证据

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` | 一次通过，退出码 0：pytest 85 passed；Vitest 52 passed；部署脚本测试 98 通过 / 0 失败；`deploy-check 通过`；actionlint 未安装、跳过 |
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e` | 一次通过，退出码 0：58 passed |
| `openspec validate add-backend-runtime --strict` | valid |

### 协调者的只读查询结果

以下由协调者只读查过线上后转告，**不是本 verify 会话查的**：共用栈的 `DbEndpoint` 是不带端口的主机名，另两个输出也在；共用数据库强制 TLS，签发证书的 CA 是 RSA2048 G1，仓库里的证书包含它，且与 AWS 官网发布的文件一致；线上没有 `curryxu-blog-migrate` 栈和后端日志组，没有重名风险；博客服务的平台版本是 `LATEST`；线上任务现在是 0.25 vCPU、512 MB，只有站点一个容器。据此，实现证据里「`DbEndpoint` 是不带端口的主机名（假定）」一条已确认。

### 仍只能上线时确认

CI 角色权限与条件键；`run-task` 与等待；`DependsOn` 与宽限期；对线上数据库的 `verify-full` 握手；库 `blog` 是否为空、`blog_app` 能否建表；公网直连 3000、8000 失败；发布期间无非 200。

### verify 之后的修复（实施方记录，待 verify 会话复查）

| 项 | 提交 | 改动前失败 | 改动后 |
|---|---|---|---|
| WARNING 1：`cloudformation:TagResource` | `3a3c491` | `assert_templates.py`：「变更集只限应用栈与迁移栈」「动作集合恰为清单」2 项失败 | 模板断言退出码 0 |
| SUGGESTION 1：三条失败分支的用例 | `15a342b` | 新用例对现有实现直接通过（101/0）；逐条临时改坏实现（吞掉对应的 `die`）后各 100/1，失败的正是对应的新用例（期望退出码 1，实际 0），随后还原 | 101/0 |
| SUGGESTION 2：没跑 `ci-role` 的提示与提前检查 | `c5c50a6` | run.sh 101/1（缺提示语） | run.sh 102/0 |
| SUGGESTION 4：design.md 补决定 | 本次文档提交（design D28） | 纯文档 | — |

### 第 2 次（复查 verify 之后的修复）

时间：2026-12-27 21:16（CST）。被验证 commit：`e41dc53`。**新上下文：否**。本会话没有参与实施和这次修改，但派出过第 1 次 verify 会话，读过并抽查过它的报告；下列结论都重新做过，没有照抄实施方记录。`origin/main` 是 HEAD 的祖先；`edabe3d..e41dc53` 的作者与提交者都是 noreply 邮箱。范围：`3a3c491`、`15a342b`、`c5c50a6`、`e41dc53` 及其影响面。

结论：**CRITICAL 0，WARNING 0，SUGGESTION 2（新）**。`openspec validate add-backend-runtime --strict` 通过。

**第 1 次 WARNING 的事实更正（协调者核实后转告）：是确实缺，不是可能缺。** AWS 权限参考表把 `cloudformation:TagResource` 列在 `CreateChangeSet`、`ExecuteChangeSet` 之下（本会话也查过该表）；协调者在线上核对过，curryxu.com 的迁移栈由它的 CI 角色新建、带同样的标签，那个角色有这条权限，博客线上的角色没有（线上核对不是本会话做的）。

**第 1 次问题的处理**

| 项 | 处理结论 |
|---|---|
| WARNING 1（`TagResource`） | 已修（`3a3c491`）。线上要管理员重跑 `ci-role` 才生效，首次发布确认 |
| SUGGESTION 1（三条分支没有用例） | 已修（`15a342b`） |
| SUGGESTION 2（没跑 `ci-role` 的报错） | 已修（`c5c50a6`） |
| SUGGESTION 3、5 | 协调者同意不改 |
| SUGGESTION 4（决定未进 design） | 已修（design D28） |

**复查项**

1. **发布顺序、失败时线上不变、权限范围：成立。** `release.sh` 只在构建前多了一次只读的 `ecr describe-images`（`deploy/release.sh:73-75`），之后的镜像、迁移、应用顺序和各处 `die` 未改。`TagResource` 只加在应用栈与迁移栈的语句里（`deploy/cfn/ci.yaml:76-79`），资源未变，没有加 `UntagResource` 或别的动作；本流程的栈标签固定不变，不需要移除标签。
2. **提前检查：成立。** 位于第一次 `docker login`、构建、推送之前，只读。标签不存在时返回 1、被 `|| true` 放过，继续构建（假 aws 实跑走到了站点镜像构建）；其他错误仍停下，这类错误原先在后面查同一仓库时也会停。
3. **只跑了 infra、没跑 ci-role（假 aws 实跑，PATH 只含假命令与系统目录）：** 退出码 1，停在 `ecr describe-images curryxu-blog-api`；没有 `docker login/build/push`、没有 `cloudformation deploy`、没有 `run-task`。报错为 AWS 的 AccessDenied 原文，后接「CI 角色还没有后端仓库的权限，请管理员运行 deploy/deploy.sh ci-role 后重新发布。线上没有任何变化。」
4. **三条新用例能抓到错误：** 逐条把对应的 `die` 改成只告警继续，各 101 通过 / 1 失败，失败的正是对应用例（期望退出码 1，实际 0）；每次 `git restore` 还原，工作区干净。
5. **规格、设计、README 与代码一致：** 规格「基础设施未就绪时不推送镜像」现在对没跑 `ci-role` 的情形也成立；design D28、README 的停在哪一步表与权限说明与代码一致。两处遗漏见下。

**SUGGESTION**

1. `deploy/README.md:146-150` 的「脚本执行流程」没有写构建前先查一次后端仓库权限。处理：已补（归档前的文档提交）。
2. 本文件「遗留问题」里「三条分支没有脚本用例」（`verification.md:105`）已过时，`15a342b` 已补；其中 `dev.sh` 导出没有测试仍成立。处理：已改准确（同一提交）。

**检查证据**：`lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` 一次通过：pytest 85 passed；Vitest 52 passed；部署脚本测试 102 通过 / 0 失败；`deploy-check 通过`；actionlint 未安装、跳过。本轮没有改 `apps/`，`make e2e` 未重跑。

**基线**：本轮改动只涉及部署脚本、CI 模板、测试和文档；CI 权限仍是限定资源的最小授予且有精确断言（arch §7），下面第 1 次的核对结论不变。

## Baseline Compliance

对照 commit `14995c1`，逐节核对 `docs/baseline/arch.md`（v1.4）与 `docs/baseline/design.md`，未沿用实现证据里的自检结论。

| 条款 | 依据 | 结论 |
|---|---|---|
| arch §1 版本 | `postgres:16.16`（`docker-compose.yml:5`、`apps/api/tests/integration/postgres.py:6`） | 符合（基线改为 16，G1 批准） |
| arch §1 计算 | api 是站点任务内的第二个容器，无 worker | 已批准的偏离（G1），基线行内已注明 |
| arch §1 密钥、IaC、CI/CD | 密码经任务定义 `Secrets`；CloudFormation；OIDC 与 `production` 审批未改 | 符合 |
| arch §2 绿灯与测试不访问真实 AWS | `make check` 通过；部署测试用假 aws | 符合 |
| arch §3 分层、接口、数据库 | 后端只改 `core/config`、`core/db`、`alembic/env.py`、镜像与证书；无接口、表、迁移变更 | 符合 |
| arch §4 配置与密钥 | pydantic-settings；`SecretStr`，校验错误不回显输入 | 符合 |
| arch §4 超时 | 迁移有连接、锁、语句超时；应用引擎没有显式连接超时（改动前就如此，`/readyz` 有 2 秒上限） | 基本符合，遗留项 |
| arch §4 日志 | 应用日志沿用结构化 JSON 加脱敏（`apps/api/app/core/logging.py`）；本 change 未改；密码实测不出现。迁移任务用 Alembic 自带的文本格式（`apps/api/alembic.ini:39-40`，改动前就如此） | 符合（迁移日志非 JSON，记录在此） |
| arch §4 依赖与基础镜像 | 无新依赖；镜像带版本标签，不用 `latest` | 符合 |
| arch §5 测试分层与可追溯 | 数据库测试连真实 PostgreSQL；部分场景只有模板断言或只能上线确认（见上） | 符合，例外已列 |
| arch §6 成本 | `deploy/README.md` 费用节：博客预算内约 11.8 美元，上限 20 | 符合 |
| arch §7 安全 | `verify-full`；密钥只授权这一个；后端只监听回环、无端口映射；CI 权限有精确断言；同源访问不需要 CORS | 符合 |
| arch §8 发布、回滚、日志、健康检查 | 迁移先于应用；镜像标签回滚；后端日志保留 14 天；`/healthz`、`/readyz` | 符合 |
| arch §9 工具链排除、§10 影响清单 | 未新增工具目录；design.md 有迁移、权限、成本与回滚说明 | 符合 |
| docs/baseline/design.md | 页面代码无改动 | 不适用 |

## Human Acceptance

人工 review 与 G2：**owner 已看过代码**，2026-12-27，见待办 79 的事件 e1808（问题与代码位置）和 e1810（答复）。

- 「第一步的代码看过，那几件事也认可，可以通过验证关卡吗」→「通过，按建议做」
- 「归档后可以推送分支并开 PR 吗」→「可以，推送并开 PR」

认可的事项见 e1808，对应 design.md 的 D24、D26、D27、D28 与上面的协调者决定。线上验收要到首次发布后进行，尚未做。
