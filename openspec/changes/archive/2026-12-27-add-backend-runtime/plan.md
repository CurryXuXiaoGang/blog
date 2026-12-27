# Implementation Plan: add-backend-runtime

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development。每个 Task 走 superpowers:test-driven-development；步骤用 `- [ ]` 跟踪。

Spec: openspec/changes/add-backend-runtime/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 博客后端与站点在同一个 Fargate 任务里上线，连共用 RDS 的 blog 库，发布先迁移再更新应用。

**Architecture:** 站点（Next.js）用 rewrites 把 `/api/v1/*`、`/api/readyz` 转到任务内回环地址的后端；发布脚本先部署迁移任务定义栈并 `run-task`，成功后更新应用栈；新值一律经栈参数传递。

**Tech Stack:** FastAPI、SQLAlchemy + psycopg 3、Alembic、Next.js 16、CloudFormation、bash 3.2、PostgreSQL 16。

## Global Constraints

- 绿灯 = `make check` 通过（arch.md §2）；不得只跑新测试文件（sdd-standard §4）。
- 每个 Scenario 至少由 1 个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称（sdd-standard §4）。
- 「不 mock 数据库：涉及数据读写的测试必须连真实 PostgreSQL」（arch.md §5）。
- 「测试不得访问真实的 AWS 资源、外部服务与 AI」（arch.md §2）。
- 「配置只来自环境变量，用 pydantic-settings 加载并校验；密钥不进代码与镜像」「所有外部调用必须设置超时」（arch.md §4）。
- 「依赖要锁版本；Docker 基础镜像不用 latest」（arch.md §4）。
- 「密钥放 Secrets Manager」「IAM 按最小权限」（arch.md §7）。
- 部署脚本兼容 macOS bash 3.2（deploy/lib/common.sh 文件头）。
- 仓库公开：不写邮箱、AWS 账号 ID、密钥。测试里用现有假账号号码。
- 固定名称：镜像仓库 `curryxu-blog-api`；日志组 `/ecs/curryxu-blog/api`（14 天）；迁移栈与任务定义族 `curryxu-blog-migrate`；库 `blog`；端口 8000；集群 `mysecretary`。
- PostgreSQL 镜像 `postgres:16.16`。任务规格 CPU `256`、内存 `1024`。
- 基础镜像：后端 `python:3.14-slim`（不改）、站点 `node:26-slim`，都取自 Docker Hub（design D19）；不给 CI 角色加 ECR Public 权限。
- 规格与基线：`openspec/specs/` 不手改；arch.md 只改 Task 1 与 Task 10 点名处。
- 不调用真实 AWS，不推送。

## Review Focus

- 数据库密码含 `@ : / %`：连接串仍解析出原密码（Task 2）。
- `run-task` 只返回 failures、没有任务 ARN：发布非 0 并打印原因，应用栈不动（Task 6）。
- 等迁移任务停止超时：非 0 并打印任务 ID，应用栈不动（Task 6）。
- `base` 输出查不到时 CLI 打印字面量 `None`：按缺失处理（Task 6、Task 8）。
- 非 GET 请求经站点到达后端：`POST /api/v1/auth/login` 得到后端的 404 problem+json（Task 3）。

## Tasks

### Task 1: PostgreSQL 16 与账号断言

- OpenSpec tasks: 1.1, 1.2
- Proves: integration-curryxu / 博客后端不提供账号接口 / 接口契约里只剩探针（断言已放宽为没有账号接口）；博客数据库不保存账号数据 / 新库升级后没有账号表、旧库升级后账号表被删除
- Files: `apps/api/tests/integration/postgres.py`、`docker-compose.yml`、`docs/baseline/arch.md`（§1 的三处「18」）、`apps/api/tests/unit/test_openapi.py`、`apps/api/tests/integration/test_migrations.py`、`apps/api/tests/unit/test_compose_consistency.py`
- Interfaces: Produces `POSTGRES_IMAGE = "postgres:16.16"`。
- [ ] RED：在 `test_compose_consistency.py` 加 `test_compose__postgres为16且数据卷挂在data目录`，断言 `POSTGRES_IMAGE == "postgres:16.16"`、compose 含 `pgdata16:/var/lib/postgresql/data`。
- [ ] 运行 `cd apps/api && uv run pytest tests/unit/test_compose_consistency.py`，预期新用例 FAIL（仍是 18.7）。
- [ ] GREEN：改夹具常量、compose 镜像与卷（卷名 `pgdata16`，删去 18 的注释）、arch.md §1 三处版本。
- [ ] 断言改写（测试自身的放宽，无 RED）：`test_博客后端不提供账号接口__接口契约里只剩探针` 名称保留（与场景名一致），改为断言无路径以 `/api/v1/auth`、`/api/v1/users`、`/api/v1/legal` 开头且含 `/healthz`、`/readyz`；新库迁移用例改为断言四张账号表不在表清单里，且 `alembic_version` 的值等于 `ScriptDirectory` 的 head。
- [ ] Verify：`make test` 全部通过（迁移在 16.16 空库上升级成功）。
- [ ] Commit：`test(api): 数据库统一到 PostgreSQL 16，账号断言只查账号接口与账号表`

### Task 2: 分项数据库配置与 TLS

- OpenSpec tasks: 2.1
- Proves: site-deployment / 后端只经校验证书的加密连接访问线上数据库 / 数据库不支持 TLS 时拒绝连接、配置不全时的报错不含密码
- Files: `apps/api/app/core/config.py`、`apps/api/app/core/db/session.py`、`apps/api/alembic/env.py`、`apps/api/Dockerfile`、新建 `apps/api/certs/rds-ap-southeast-1-bundle.pem`（来自 `https://truststore.pki.rds.amazonaws.com/ap-southeast-1/ap-southeast-1-bundle.pem`）、`apps/api/tests/unit/test_config.py`、`apps/api/tests/integration/test_readyz.py`
- Interfaces: Produces `Settings` 字段 `database_url: str | None`、`db_host: str | None`、`db_port: int = 5432`、`db_name: str | None`、`db_user: str | None`、`db_password: SecretStr | None`、`db_sslmode: str = "verify-full"`、`db_sslrootcert: str = "/app/certs/rds-ap-southeast-1-bundle.pem"`；`Settings.sqlalchemy_url() -> str`（含密码，驱动 `postgresql+psycopg`）。环境变量即大写字段名。
- [ ] RED（单元）：
  - `test_config__设了DB_HOST用分项并校验证书`：`make_url(s.sqlalchemy_url())` 的 host、port 5432、database、username、password 与输入一致，`query["sslmode"] == "verify-full"`，`query["sslrootcert"]` 为默认路径；同时给了 `DATABASE_URL` 时仍用分项。
  - `test_config__密码含特殊字符仍原样`：密码 `p@ss:/%w` 往返一致。
  - `test_config__只给DATABASE_URL时原样使用`。
  - `test_后端只经校验证书的加密连接访问线上数据库__配置不全时的报错不含密码`：缺 `db_name` 抛 `ValidationError`，`str(exc)` 含 `DB_NAME`、不含密码值；两种配置都没给时也报错。
- [ ] RED（集成）：`test_后端只经校验证书的加密连接访问线上数据库__数据库不支持TLS时拒绝连接`：用测试容器（无 TLS）的地址按分项建应用，`GET /readyz` 返回 503。`db_sslrootcert` 指向仓库里的证书包路径。
- [ ] 运行 `cd apps/api && uv run pytest tests/unit/test_config.py tests/integration/test_readyz.py`，预期 FAIL（无 `sqlalchemy_url`）。
- [ ] GREEN：用 `model_validator` 校验完整性，错误信息列出缺的变量名；`model_config` 加 `hide_input_in_errors=True`；URL 用 `sqlalchemy.URL.create` 拼后 `render_as_string(hide_password=False)`；`session.py` 与 `env.py` 改调 `sqlalchemy_url()`。
- [ ] 镜像：runtime 阶段加 `COPY certs/ ./certs/`；两个 `FROM python:3.14-slim` 不改。
- [ ] Verify：上述 pytest 通过；`docker build -t curryxu-api:local apps/api` 成功；`docker run --rm curryxu-api:local python -c "import ssl; ssl.create_default_context(cafile='/app/certs/rds-ap-southeast-1-bundle.pem')"` 退出码 0。
- [ ] Commit：`feat(api): 支持分项数据库配置并校验 RDS 证书`

### Task 3: 站点转发与本地联调

- OpenSpec tasks: 3.1, 3.2
- Proves: site-deployment / 博客后端经站点域名访问 / 四个场景；数据库故障时站点仍可访问 / 两个场景
- Files: `apps/web/next.config.ts`、`apps/web/src/next-config.test.ts`、`scripts/e2e.sh`、`scripts/dev.sh`、新建 `apps/web/e2e/api-proxy.spec.ts`、`scripts/check-web-image.sh`、`apps/web/Dockerfile`、`deploy/tests/assert_workflow.py`
- Interfaces: Produces 环境变量 `API_INTERNAL_URL`（缺省 `http://127.0.0.1:8000`）；rewrites 在 `next build` / `next dev` 启动时读取。
- [ ] RED（Vitest）：`博客后端经站点域名访问__缺省转给任务内的后端`：未设变量时 `await nextConfig.rewrites!()` 等于 `[{source:'/api/v1/:path*', destination:'http://127.0.0.1:8000/api/v1/:path*'}, {source:'/api/readyz', destination:'http://127.0.0.1:8000/readyz'}]`；另一条 `vi.stubEnv('API_INTERNAL_URL','http://127.0.0.1:8100')` 后目标换端口。预期 FAIL：`rewrites` 未定义。
- [ ] GREEN：`async rewrites()`，值如上。
- [ ] RED（e2e）：`api-proxy.spec.ts` 经站点 `baseURL`：`/api/readyz` 为 200、正文 `{"status":"ok"}`、`cache-control: no-store`；`GET /api/v1/no-such-thing` 与 `POST /api/v1/auth/login` 为 404 且 `content-type` 以 `application/problem+json` 开头；`/api/healthz`、`/api/docs`、`/api/openapi.json` 为 404。`make e2e E2E_ARGS="e2e/api-proxy.spec.ts"` 在改脚本前预期 readyz FAIL（目标是 8000）。
- [ ] GREEN：`e2e.sh` 在 build 之前 `export API_INTERNAL_URL="http://127.0.0.1:${API_PORT}"`；`dev.sh` 缺省同样按 `API_PORT` 导出。
- [ ] RED（基础镜像）：`assert_workflow.py` 加 `（支撑）基础镜像取自 Docker Hub`：`apps/web/Dockerfile` 的两个 `FROM` 镜像恰为 `node:26-slim`，`apps/api/Dockerfile` 的两个恰为 `python:3.14-slim`。运行 `make deploy-check`，预期 FAIL（站点仍是 `public.ecr.aws/…`）。GREEN：改 `apps/web/Dockerfile` 两个 `FROM`。
- [ ] 镜像检查 ⑥「转发」：脚本先 `docker build -t curryxu-api:local apps/api`；站点容器发布端口 `$((PORT+3))`，后端容器用 `--network container:<站点容器>`，启动命令带 `--host 127.0.0.1`，`DATABASE_URL` 指向 `127.0.0.1:1`。断言：`/api/readyz` 503 且 problem+json、正文不含 `127.0.0.1`；`/api/v1/x` 404 problem+json；`/`、站点 `/healthz` 200；`docker exec` 后端 `/healthz` 200；停掉后端容器后 `/` 200、`/api/readyz` 状态 ≥ 500。`cleanup` 删两个容器。
- [ ] Verify：`pnpm --dir apps/web exec vitest run src/next-config.test.ts`、`make e2e`、`make deploy-check` 通过，输出含 `通过 ⑥转发`。
- [ ] Commit：`feat(web): 站点把接口请求转给任务内的后端`

### Task 4: base 栈与 infra.sh

- OpenSpec tasks: 4.1
- Proves: site-deployment / 后端只经校验证书的加密连接访问线上数据库（密码只经密钥注入的前提）
- Files: `deploy/cfn/base.yaml`、`deploy/infra.sh`、`deploy/tests/assert_templates.py`、`deploy/tests/run.sh`（infra 用例补假响应）
- Interfaces: Produces `base` 输出 `ApiRepositoryUri`、`ApiLogGroupName`、`DbHost`、`DbSecretArn`（不 `Export`）。
- [ ] RED：模板断言新增：独立 `AWS::EC2::SecurityGroupIngress`，5432，`GroupId` 为 `!Ref DbSecurityGroupId`，源为 `WebTaskSecurityGroup`；执行角色唯一内联语句是对 `!Ref BlogDbSecretArn` 的 `secretsmanager:GetSecretValue`（替换原「没有任何密钥权限」用例）；仓库 `curryxu-blog-api`（IMMUTABLE、保留 10 个）；日志组 14 天；四个输出存在且无 `Export`；`WebTaskSecurityGroup.GroupDescription` 保持原字符串。脚本用例断言 `cloudformation deploy` 带 `DbEndpoint=`、`BlogDbSecretArn=`、`DbSecurityGroupId=`，读不到任一共用输出时非 0 且未 deploy。
- [ ] 运行 `make deploy-check`，预期上述断言 FAIL。
- [ ] GREEN：`base.yaml` 加参数 `DbEndpoint: String`、`BlogDbSecretArn: String`、`DbSecurityGroupId: AWS::EC2::SecurityGroup::Id` 与上述资源、输出；`infra.sh` 用 `shared_output` 读三个值（不放进 `lookup_shared_alb`，`status.sh` 不受影响）。
- [ ] Verify：`make deploy-check` 通过（含 cfn-lint）。
- [ ] Commit：`feat(deploy): base 栈增加后端的仓库、日志、密钥读取与数据库入站`

### Task 5: 应用栈双容器

- OpenSpec tasks: 4.2
- Proves: site-deployment / 发布时新版本通过健康检查才接收流量 / 后端起不来时保持旧版本；站点任务只接受来自负载均衡的连接 / 公网直连后端端口失败；后端进程退出后原地恢复 / 三个场景（平台行为，只能由模板断言证明）
- Files: `deploy/cfn/app.yaml`、`deploy/tests/assert_templates.py`、`deploy/tests/run.sh`（模板默认值用例改用 `2048`）
- Interfaces: Produces `app.yaml` 参数 `ApiImageTag`、`ApiRepositoryUri`、`ApiLogGroupName`、`DbHost`、`DbSecretArn`（默认均为 `''`）；条件 `HasApi` = `ApiImageTag` 非空；`WebMemory` 默认 `'1024'`。
- [ ] RED：模板断言：api 容器整体包在 `Fn::If [HasApi, …, AWS::NoValue]`；`Essential: true`；`Command` 为 `uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000`；无 `PortMappings`；环境 `APP_ENV=production`、`DB_HOST`、`DB_PORT='5432'`、`DB_NAME=blog`；`Secrets` 为 `DB_USER`←`${DbSecretArn}:username::`、`DB_PASSWORD`←`…:password::`；健康检查请求 `http://127.0.0.1:8000/healthz`（30/5/3/60），不含 `readyz`；web 环境恰为 `API_INTERNAL_URL=http://127.0.0.1:8000`、`HOSTNAME`、`NODE_ENV`；内存默认 1024。
- [ ] RED（重启策略）：用例 `后端进程退出后原地恢复__只给后端开容器重启策略`：api 容器 `RestartPolicy` 恰为 `{Enabled: true, RestartAttemptPeriod: 60}`、`Essential: true`、有 `HealthCheck`；web 容器没有 `RestartPolicy` 且 `Essential: true`。
- [ ] 运行 `make deploy-check`，预期 FAIL（只有 web 容器）。
- [ ] GREEN：按上述改模板；健康检查命令用 `python -c "import urllib.request; urllib.request.urlopen(...)"`；日志前缀 `api`。
- [ ] Verify：`make deploy-check` 通过。
- [ ] Commit：`feat(deploy): 站点任务增加后端容器，内存升到 1GB`

### Task 6: 迁移栈与发布脚本

- OpenSpec tasks: 5.1
- Proves: site-deployment / 数据库迁移先于应用发布 / 三个场景；基础设施未就绪时发布不改动线上 / 两个场景；发布时新版本… / 镜像构建失败时不改线上
- Files: 新建 `deploy/cfn/migrate.yaml`；`deploy/release.sh`、`deploy/lib/common.sh`、`deploy/tests/assert_templates.py`、`deploy/tests/assert_queries.py`（新 `--query`）、`deploy/tests/run.sh`
- Interfaces:
  - Consumes: Task 4 的四个输出与已有的 `ExecutionRoleArn`、`WebTaskSecurityGroupId`；Task 5 的参数名。
  - Produces: `common.sh` 里 `MIGRATE_STACK=curryxu-blog-migrate`、`API_LOG_GROUP=/ecs/curryxu-blog/api`；`run_migration <任务定义ARN> <子网CSV> <安全组ID>`（成功返回 0，否则 `die`）；`migrate.yaml` 参数 `RepositoryUri`、`ImageTag`、`ExecutionRoleArn`、`LogGroupName`、`DbHost`、`DbSecretArn`，输出 `TaskDefinitionArn`。
- [ ] RED（模板）：族 `curryxu-blog-migrate`、ARM64、256/512、命令 `alembic upgrade head`、无任务角色；环境 `APP_ENV=production`、`DB_HOST`、`DB_PORT`、`DB_NAME=blog`、`PGCONNECT_TIMEOUT='10'`、`PGOPTIONS='-c lock_timeout=30s -c statement_timeout=300s'`；`Secrets` 同 Task 5。
- [ ] RED（脚本，假 aws）：
  - `数据库迁移先于应用发布__迁移成功后更新应用`：顺序为两次 `docker push` → 迁移栈 deploy → `ecs run-task` → `ecs wait tasks-stopped` → `describe-tasks` → 应用栈 deploy；`run-task` 带 `--launch-type FARGATE`、`--propagate-tags TASK_DEFINITION`、两个子网、任务安全组、`assignPublicIp=ENABLED`；应用栈带 `ApiImageTag=<同 WebImageTag>` 与另外四个参数。
  - `…__迁移失败时应用不动`：退出码 `1` → 非 0，输出含退出码与 `aws logs tail /ecs/curryxu-blog/api`，无应用栈 deploy。
  - `…__迁移任务没能启动`：`exitCode` 为 `None` → 非 0，输出含 `stoppedReason`。
  - `…__run-task只返回failures`、`…__等待超时打印任务ID`：非 0，无应用栈 deploy。
  - `基础设施未就绪时发布不改动线上__管理员还没部署基础设施`：任一新输出为 `None` 或空 → 非 0，输出含 `deploy/deploy.sh infra` 与 `deploy/deploy.sh ci-role`；无 `docker`、`cloudformation deploy`、`delete-stack`、`run-task`。
  - 后端镜像构建失败：非 0，无任何 `cloudformation deploy`。
- [ ] 运行 `make deploy-check`，预期新用例 FAIL。
- [ ] GREEN：`release.sh` 顺序：preflight → 基础栈就绪 → 读并检查四个新输出 → 标签 → `push_image_if_needed` 两次（`apps/web`、`apps/api`）→ `prepare_stack` 与部署迁移栈 → `run_migration` → 原有应用栈流程。`run_migration` 用 `aws ecs run-task` 取 `[tasks[0].taskArn, failures[0].reason]`，`wait tasks-stopped`，再取 `[tasks[0].containers[0].exitCode, tasks[0].stoppedReason]`，只有 `0` 算成功。`report_failed_rollout` 增加后端日志命令。
- [ ] Verify：`make deploy-check` 通过。
- [ ] Commit：`feat(deploy): 发布时先迁移数据库再更新应用`

### Task 7: CI 角色权限

- OpenSpec tasks: 4.3
- Proves: site-deployment / 数据库迁移先于应用发布 / 迁移成功后更新应用（CI 能执行的前提）
- Files: `deploy/cfn/ci.yaml`、`deploy/tests/assert_templates.py`
- Interfaces: Consumes Task 6 实际调用的 AWS 命令（对照 design.md D13 表逐项核对）。
- [ ] RED：断言：ECR 资源含两个仓库；变更集与 Describe 语句资源含 `stack/curryxu-blog-migrate/*`；`cloudformation:DeleteStack` 只出现一次且资源只有迁移栈；`ecs:TagResource` 覆盖 `task-definition/curryxu-blog-migrate:*`；`ecs:RunTask` 资源只有 `task-definition/curryxu-blog-migrate:*` 且条件 `ArnEquals ecs:cluster` = 集群 ARN；`ecs:DescribeTasks` 资源 `task/mysecretary/*`、同一条件；对任务打标签的语句带 `StringEquals ecs:CreateAction: RunTask`；仍无 `ecs:StopTask`、`secretsmanager:*`、IAM 写动作。
- [ ] 运行 `make deploy-check`，预期 FAIL。
- [ ] GREEN：按断言改 `ci.yaml`；不新增任何 `!ImportValue`。
- [ ] Verify：`make deploy-check` 通过。
- [ ] Commit：`feat(deploy): CI 角色增加后端镜像与迁移任务所需权限`

### Task 8: 回滚

- OpenSpec tasks: 5.2
- Proves: site-deployment / 可回滚到仓库中保留的任一版本 / 三个场景
- Files: `deploy/rollback.sh`、`deploy/tests/run.sh`
- Interfaces: Consumes Task 4 输出、Task 5 参数。
- [ ] RED：
  - `…__回滚到上一个版本`：两个仓库都有 → 应用栈带 `ApiImageTag=<标签>` 与取自 `base` 输出的四个参数，`WebMemory` 沿用现值；无 `docker`、`run-task`。
  - `…__目标版本不存在`（现有用例保持）。
  - `…__回滚到接入后端之前的版本`：后端仓库无该标签 → 退出 0、带 `ApiImageTag=`（空）、输出警告「这个版本没有后端」。
  - `base` 输出 `ApiRepositoryUri` 为 `None`：不查后端仓库，同样只跑站点。
- [ ] 运行 `make deploy-check`，预期 FAIL。
- [ ] GREEN：按 design D15；`SubnetIds` 等其余参数沿用现栈。
- [ ] Verify：`make deploy-check` 通过。
- [ ] Commit：`feat(deploy): 回滚覆盖后端镜像`

### Task 9: 冒烟与流水线

- OpenSpec tasks: 5.3, 5.4
- Proves: site-deployment / 发布后自动冒烟检查 / 全部检查通过、后端未就绪时冒烟失败、明文重定向两个场景
- Files: `deploy/smoke.sh`、`deploy/deploy.sh`（帮助文字 7 项）、`deploy/lib/common.sh`、`.github/workflows/deploy.yml`、`deploy/tests/run.sh`、`deploy/tests/assert_workflow.py`
- Interfaces: Produces 检查项名 `api-readyz`（放在 `login-gone` 之后）；镜像输入目录 `apps/web apps/api`。
- [ ] RED：现有通过数断言改 7，假 curl 增加 `/api/readyz` 200；新增 `…__后端未就绪时冒烟失败`：503 → 输出 `失败 api-readyz：HTTP 503`，其余 6 项「通过」，退出非 0。新增「只改 `apps/api` 时标签带 `-dirty-`」用例。工作流断言：`paths` 含 `apps/api/**`、`deploy/cfn/migrate.yaml`；干净检查步骤含 `apps/api`。
- [ ] 运行 `make deploy-check`，预期 FAIL。
- [ ] GREEN：`smoke.sh` 加第 7 项（非 200 报 `HTTP <码>`）；`_IMAGE_INPUT_DIR` 改为两个目录；`deploy.yml` 改触发路径与 `git diff --quiet HEAD -- apps/web apps/api`。
- [ ] Verify：`make deploy-check` 通过。
- [ ] Commit：`feat(deploy): 冒烟与发布流水线覆盖后端`

### Task 10: 文档与基线说明

- OpenSpec tasks: 6.1
- Proves: site-deployment / 可回滚到仓库中保留的任一版本（操作说明）。纯文档，无 RED；以现有 README 用例与 `make check` 验证。
- Files: `deploy/README.md`、`docs/baseline/arch.md`（§1 计算行与 §2 表后说明里「只有 web」的现状、§8 发布与回滚）
- [ ] README：新增「启用博客后端的上线步骤」节（照 design.md Migration Plan，含停在各步的线上状态）；更新回滚（无后端版本）、冒烟 7 项、CI 权限、费用（任务 1 GB 约 10.6、合计约 15.8、预算口径约 11.8）、删除顺序（app、migrate、ci、base）、排错（迁移失败、`blog_app` 无建表权限、基础镜像下载失败时重跑工作流并重新批准、后端反复原地重启时查日志并回滚）。上线步骤里写明 `infra` 可能顺带新建博客预算。不要在同一行同时写 `app.yaml` 与 `deploy.sh infra`（run.sh 用例 50）。
- [ ] arch.md：写明 api 作为站点任务内第二个容器（偏离已于 G1 批准）、发布先跑迁移任务、worker 仍未建。
- [ ] Verify：`make check` 通过。
- [ ] Commit：`docs: 补充后端上线、回滚与费用说明`

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 1 |
| 2.1 | Task 2 |
| 3.1 | Task 3 |
| 3.2 | Task 3 |
| 4.1 | Task 4 |
| 4.2 | Task 5 |
| 4.3 | Task 7 |
| 5.1 | Task 6 |
| 5.2 | Task 8 |
| 5.3 | Task 9 |
| 5.4 | Task 9 |
| 6.1 | Task 10 |
