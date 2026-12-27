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

### 协调者决定（不是 owner 决定；2026-12-27，见待办 79；G2 时请 owner 一并确认）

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

- 只跑了 `infra`、没跑 `ci-role` 时，发布在推完站点镜像后才因查后端仓库被拒，报错不提 `ci-role`。
- 栈停在 `REVIEW_IN_PROGRESS` 时，`prepare_stack` 空等 1 小时才失败。
- `status.sh` 不显示后端镜像标签。
- 应用数据库引擎没有显式连接超时；`DB_SSLMODE` 不限取值（任务定义不设它，由模板断言按完整集合保证）。
- `scripts/check-web-image.sh` 文件权限 100644，`make web-image-check` 报 Permission denied（改动前就如此）；经 `make deploy-check` 可运行。
- 「迁移任务没有退出码」的报错仍写「查日志」，README 说这种情况通常没有日志。
- 测试缺口：迁移栈部署失败、`run-task` 调用失败、`describe-tasks` 失败三条分支没有脚本用例；`dev.sh` 的导出没有测试。

### 还没验证（只能上线时确认）

- 任何真实 AWS 行为：CI 角色权限与条件键、`run-task` 与等待、`DependsOn` 与 180 秒宽限期。
- 对线上 RDS 的 `verify-full` 握手；库 `blog` 是否为空、`blog_app` 能否建表。
- `DbEndpoint` 输出是不带端口的主机名（假定）。
- 公网 `nc` 验证 3000、8000；发布期间 `/healthz` 无非 200。
