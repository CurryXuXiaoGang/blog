# Design

## Context

动机见 proposal.md 的 Why。现状（提交 `010fa1b`）：

- `apps/api` 里 add-account-auth-api 做的账号模块：`app/core/auth/`、`app/core/legal/`（含种子 HTML）、`app/core/email/`（SES 与控制台两个发送器）、`app/core/clock.py`；`router.py` 挂着它们的 3 个路由组，`models.py` 导入它们的模型，`main.py` 的 lifespan 建令牌密钥、邮件发送器并在后台发布协议种子。
- 数据库迁移 0002、0003、0004 建了 4 张表：`auth_rate_limits`、`auth_verification_codes`、`users`、`legal_documents`。从未部署到任何环境。
- 配置里有只为账号服务的项：`trusted_proxy_hops`、`auth_hash_secret`、`jwt_*`、`mail_backend`、`ses_*`，以及 `mail_backend=console` 的生产环境守卫。
- 4 个只为账号模块引入的依赖：`boto3`、`email-validator`、`argon2-cffi`、`pyjwt`（已核对：它们只被 `core/auth/`、`core/email/` 导入）。
- 生成的接口客户端 `apps/web/src/lib/api-client/` 含 10 个账号相关操作，但站点源码没有任何地方导入它（只有 `api-client.test.ts` 引用 `healthz`、`readyz`），且 `boundaries.test.ts` 禁止界面目录导入它。站点的认证走手写的 `apps/web/src/lib/auth-api/`，调用「我的秘书」。
- 通用部分与账号无关：`errors.py`、`problem.py`、`openapi.py`、`schemas.py`、`log_redaction.py`、`logging.py`、`core/db/`、`probes.py`，其中 `test_error_format.py` 用自带的探针路由，已与账号接口解耦。

## Goals / Non-Goals

**Goals:**
- `apps/api` 只剩骨架：`/healthz`、`/readyz`、日志、数据库连接、统一错误格式、日志脱敏、空的 `api_v1` 路由组。
- 4 张账号表、4 个依赖、账号配置项与账号测试全部移除；`make check` 仍是绿灯，契约检查通过。
- 基线与文档如实反映「账号与鉴权由『我的秘书』负责」。

**Non-Goals:**
- 不改 `apps/web` 的任何源码（含 `boundaries.test.ts` 里提到「博客自己的账号接口」的措辞），只重新生成 `lib/api-client/`。
- 不设计后端如何校验「我的秘书」的令牌、不对接账号注销与数据导出（记入基线遗留事项）。
- 不简化通用错误格式、不升级其他依赖、不改 `.gitleaks.toml`、`.github/workflows/`、`Dockerfile`。

## Decisions

**D1 删除范围** —— 删除 `core/auth/`、`core/legal/`、`core/email/`、`core/clock.py` 及其路由、模型、种子与测试夹具；保留 `probes.py`、`core/db/`、缩减后的 `core/config.py`、`errors.py`、`problem.py`、`openapi.py`、`schemas.py`、`log_redaction.py`、`logging.py`。—— 备选：只摘掉路由、留着代码（留下无人调用的死代码与待维护的依赖）；连通用部分一起删（下一个后端 change 要重写，且 arch.md §3 要求统一错误格式、§4 要求日志脱敏）。—— 理由：账号部分无调用方且已决定不用；通用部分仍被基线要求。—— 来源：人确认（owner 2026-12-21，原为 Agent 自定）—— 依据：arch.md §3、§4。

**D2 通用部分原样保留，不顺手改行为** —— 保留 `statusCode`、`message`、`error` 兼容字段、`problem_responses` 辅助函数与「校验失败返回 400 而非 422」。—— 备选：改成纯 RFC 9457（删兼容字段）。—— 理由：本 change 只删账号；兼容字段是否保留是通用约定的问题，留给下一个后端 change 并记入 Open Questions。`test_error_format.py`、`test_log_redaction.py`、`test_logging.py`、`test_db_base.py` 一并保留，测试名不改；原来靠 `test_auth_openapi.py` 间接覆盖的通用部分（`problem+json` 引用、无 422），改为在 `test_openapi.py` 里用探针路由直接证明。—— 来源：人确认（owner 2026-12-21，原为 Agent 自定）—— 依据：arch.md §3「接口约定」、§4。

**D3 `error format` 与 `接口日志` 两条需求用 REMOVED，不改写成通用需求** —— 备选：MODIFIED 成不含账号的通用需求。—— 理由：改写后的场景只能靠测试专用的探针路由证明，不是用户或外部系统可观察的行为；通用约定本来就由 arch.md §3、§4 约束，代码与单元测试保留。—— 来源：人确认（owner 2026-12-21，原为 Agent 自定）—— 依据：sdd-standard §3.2「只写可观察的结果」。

**D4 新增两条需求，把「已删除」写成可判定的行为** —— 「博客后端不提供账号接口」「博客数据库不保存账号数据」，共 5 个场景。—— 备选：只写 REMOVED，不加 ADDED。—— 理由：只删不加，则「已删除」没有可追溯的验收标准，也挡不住日后有人在博客里重新做一套账号接口；有了它，每个场景都对应一个自动化测试。—— 来源：人确认（owner 2026-12-21，原为 Agent 自定）—— 依据：arch.md §5「可追溯」。

**D5 数据库：新增迁移 0005 删除 4 张表，不改 0002–0004** —— `downgrade` 重建与 0004 完成时结构相同的空表。—— 备选：(a) 删掉 0002–0004 并改写基线迁移（违反「已应用的迁移文件不得修改」，且已应用过 0004 的本地库会因找不到版本号而无法迁移）；(b) 留着表不删（孤儿表，且 `alembic check` 会因模型已删而报差异）；(c) 先停用、下一次发布再删（没有任何环境运行着依赖这些表的代码，两步没有意义）。—— 理由：新增迁移是唯一既不改历史、又让 `alembic check` 在 `head` 无差异的做法。—— 来源：人确认（owner 2026-12-21，原为 Agent 自定）—— **偏离基线：arch.md §3「数据库约定」的「迁移必须向前兼容，分两次发布」与「破坏性迁移要在 design.md 里获得批准」**：一次发布完成删表，理由是这 4 张表从未部署、没有真实数据；回滚方式见 Migration Plan。该偏离已于 2026-12-21 获 owner（基线维护人）批准。

**D6 依赖：从 `pyproject.toml` 删 `boto3`、`email-validator`、`argon2-cffi`、`pyjwt` 与 mypy 的 `boto3` 覆盖项，用 `uv lock` 更新 `uv.lock`** —— 备选：顺带升级其他依赖（扩大范围，增加锁文件评审量）。—— 理由：只删不升；锁文件的 diff 应只有删除行，没有任何版本上调（Verify 里检查）。—— 来源：人确认（owner 2026-12-21，原为 Agent 自定；已核对导入方）—— 依据：arch.md §4「依赖要锁版本」、§7「依赖」。

**D7 配置只留 `app_env`、`database_url`、`log_level`** —— 删 `trusted_proxy_hops`、`auth_hash_secret`、`jwt_*`、`mail_backend`、`ses_*` 与 `mail_backend=console` 的生产守卫。—— 备选：留着 `trusted_proxy_hops` 备用（现在没有使用方，日后需要时再加）。—— 理由：配置里的项必须有人读。环境里遗留的 `MAIL_BACKEND` 等变量不会让启动失败（未声明的环境变量被忽略），用一个单元测试证明。—— 来源：人确认（owner 2026-12-21，原为 Agent 自定）—— 依据：arch.md §4「配置只来自环境变量」。

**D8 删除 `clock.py` 及测试里的 `FakeClock`、`FakeEmailSender`、`helpers.py`、集成夹具 `clock`/`email_sender`/`make_app`/`app`/`api`** —— 备选：留着 `Clock` 抽象备用。—— 理由：删后没有任何使用方，需要注入时间的 change 再加（几行）。—— 来源：人确认（owner 2026-12-21，原为 Agent 自定）—— 依据：不为假想的需求设计。

**D9 骨架保留** —— `router.py` 保留空的 `api_v1` 路由组（前缀 `/api/v1`），`models.py` 只留 `Base` 的导入，`main.py` 的 lifespan 只建与释放会话工厂。—— 备选：连同 `router.py`、`models.py` 删掉。—— 理由：arch.md §3 约定下游 change 在这里挂路由、加模型，Alembic 也依赖 `app.models`。`core/db/session.py` 里提到「password hash」的注释顺带改成中性说法。—— 来源：人确认（owner 2026-12-21，原为 Agent 自定）—— 依据：arch.md §3 目录说明。

**D10 契约与客户端** —— 用 `make api-client` 重新生成 `apps/api/openapi.json` 与 `apps/web/src/lib/api-client/`，契约只剩 `/healthz`、`/readyz`；`make api-contract` 必须通过。—— 来源：人确认（owner 2026-12-21；任务书第 4 项）—— 依据：arch.md §2「接口契约一致性检查」。

**D11 部署与脚本** —— `docker-compose.yml` 的 `api` 服务删 `MAIL_BACKEND: console`；`scripts/dev.sh` 删 `MAIL_BACKEND` 默认值与导出；删 `test_dev_script_env.py`、`test_mail_backend_guard.py`；`test_compose_consistency.py` 只删「MAIL_BACKEND」用例，保留「不含邮件相关服务」「postgres 镜像」「APP_ENV」三个用例。`make e2e` 的 compose 栈仍起 `api`，冒烟用例不变。—— 来源：人确认（owner 2026-12-21；任务书第 7 项与具体删哪些用例）—— 依据：arch.md §2。

**D12 基线 arch.md 的修订**（版本 v1.0 → v1.1）—— 逐条清单见下面 Baseline Compliance 的「基线修订清单」。—— 备选：规划阶段就改基线文件（会让 `x-baseline-rev` 与 G1 批准提交产生漂移，`gate-apply` 会误报）。—— 理由：在 apply 阶段按清单修改，同一分支、由 curry 评审，清单让评审人在 G1 就能看到确切措辞。—— 来源：人确认（owner 2026-12-21；任务书第 6 项与 12 项清单措辞）—— 依据：docs/sdd/workflow.md「修改基线」。

**D13 主规格 Purpose 在 apply 阶段直接编辑** —— 新 Purpose：「账号（注册、登录、会话、退出）由『我的秘书』的线上账号服务提供，博客自己不存账号与密码；站点只负责注册、登录、账号与协议页面，以及登录态的保持、续期与保护，使需要登录的页面与工具能够识别并保护用户身份。」—— 备选：等归档后再改（task 勾选清单管不到，容易漏；G2 也看不到）。—— 理由：已有能力的 delta 不能带 Purpose（会被忽略），OpenSpec 的 specs 指令与 sdd-standard §3.2、§6 都要求直接编辑主规格。—— 来源：人确认（owner 2026-12-21，原为 Agent 自定）—— **与 CLAUDE.md 硬性规则 5「openspec/specs/ 只能经归档技能更新」字面冲突**：这是唯一一处手改主规格，仅限 Purpose 一段，已于 2026-12-21 获 owner 明确批准。

**D14 `.gitleaks.toml`、`.github/workflows/`、`Dockerfile`、`apps/web` 都不改** —— 理由：`.gitleaks.toml` 里放行的假令牌来自保留的 `test_log_redaction.py` 与站点测试；CI 与镜像不引用账号内容。—— 来源：人确认（owner 2026-12-21，原为 Agent 自定）。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §3 分层与依赖方向 | 删除 `core` 里的账号、协议、邮件模块；`core` 不依赖 `content`、`tools` 的规则不受影响 | 否 |
| arch.md §3 接口约定：错误响应统一 problem+json；OpenAPI 是契约，破坏性变更要写明迁移方式 | 通用错误格式不动（D2）；契约少 10 个接口，无调用方，迁移方式见 Migration Plan | 否 |
| arch.md §3 数据库约定：Alembic、已应用的迁移文件不得修改 | 只新增 0005，不改 0002–0004 | 否 |
| arch.md §3 数据库约定：迁移向前兼容，分两次发布；破坏性迁移要在 design.md 获批并注明回滚方式 | 一次发布删表；回滚方式写在 Migration Plan | **偏离基线：arch.md §3「数据库约定」**（D5）：4 张表从未部署、无真实数据；owner 2026-12-21 已批准 |
| arch.md §3 个人数据的强制规则（BR-7 到 BR-9） | 删除保存邮箱与密码哈希的 `users` 表，减少个人数据；`user_id` 的含义见下面清单第 7 条 | 否 |
| arch.md §4 Python：ruff、mypy strict、配置只来自环境变量、日志脱敏 | 删代码后仍通过 `make lint`、`make typecheck`；配置缩减（D7）；脱敏过滤器保留 | 否 |
| arch.md §4 Python：「密码用 argon2id 哈希」 | 博客后端不再存密码，该条改写（见清单第 8 条） | 基线修订，非偏离；owner 2026-12-21 已批准 |
| arch.md §4 通用：依赖要锁版本 | `uv lock` 更新 `uv.lock`，`uv sync --frozen` 与 Docker 构建仍可用（D6） | 否 |
| arch.md §5 测试分层与可追溯 | 5 个新 Scenario 各有自动化测试，测试名含 Requirement 名；见 Test Strategy | 否 |
| arch.md §5「不 mock 数据库」 | 迁移相关测试连真实 PostgreSQL（testcontainers） | 否 |
| arch.md §7 账号 | 条款改成现状（见清单第 9 条） | 基线修订，非偏离；owner 2026-12-21 已批准 |
| arch.md §7 依赖：新增依赖要说明用途 | 只删不加 | 否 |
| arch.md §8 发布：PR 过 `make check`；迁移先于应用部署 | 绿灯命令不变；没有已部署环境 | 否 |
| arch.md §10 追加项 | 已在 proposal.md 的 Impact 逐项回答 | 否 |
| prod.md §8 AC-2、AC-5 | 本 change 不新增需要登录的功能，也不新增个人数据，AC-2、AC-5 不适用；AC-1、AC-3、AC-4、AC-6 同样不适用 | 否 |
| prod.md BR-7 到 BR-9 | 只减少个人数据，不引入新的收集 | 否 |
| docs/baseline/design.md | 不涉及界面，不适用 | 否 |

### 基线修订清单（docs/baseline/arch.md，v1.0 → v1.1；第 1–12 项已于 2026-12-21 在 G1 获 owner 批准，第 13 项于同日 verify 之后获批，实际改动仍随 PR 评审）

apply 阶段按下表逐条修改；表中是确切的新措辞。

| # | 位置 | 原文要点 | 改为 |
|---|---|---|---|
| 1 | 文件头 | `版本：v1.0` | `版本：v1.1` |
| 2 | §1 AWS 表「邮件」行 | `Amazon SES｜注册验证、找回密码；退信与投诉要监控` | `Amazon SES｜暂无使用方：账号验证邮件由「我的秘书」发送，博客后端不发邮件；首个需要发邮件的 change 启用并改写本行，启用后退信与投诉要监控` |
| 3 | §1「Region」行 | `各服务（含 RDS 18、SES、SQS）` | `各服务（含 RDS 18、SQS；SES 启用时再核对）` |
| 4 | §2 `make dev` 行 | 含 `MAIL_BACKEND=console` 的整段说明（打印邮件块、生产守卫、缺省 `ses`） | 删去这一整段；末句改为「不起邮件捕获工具；邮件发送、SQS 本地模拟、MinIO、worker 由首个用到它们的 change 加入并同步改写本行」 |
| 5 | §2 测试要求 | `邮件用假实现，数据库用容器里的真实 PostgreSQL` | `外部服务用假实现，数据库用容器里的真实 PostgreSQL` |
| 6 | §3 `core/` 目录说明 | `账号与鉴权、用量（quota）、任务、集成适配层、AI 网关层、邮件、配置` | `用量（quota）、任务、集成适配层、AI 网关层、数据库、统一错误格式、日志与脱敏、配置（账号与鉴权由「我的秘书」负责，见 §7）` |
| 7 | §3「个人数据的强制规则」末尾 | 无 | 追加：`本库没有 users 表，user_id 指「我的秘书」账号的标识，不建外键。` |
| 8 | §4 Python | `密码用 argon2id 哈希。` | `博客后端不存密码、不做密码哈希；账号密码由「我的秘书」负责。` |
| 9 | §7「账号」条 | `注册用邮箱加密码，……密码用 argon2id；……限流……会话用 HttpOnly……Cookie，写接口要有 CSRF 防护` | `账号体系（邮箱加密码、邮箱验证码、登录失败锁定、发信与接口限流、协议文档与同意记录）由「我的秘书」的线上账号服务提供，博客后端不存账号与密码、不发验证邮件、不签发令牌。站点（apps/web）只做界面与会话：认证客户端是手写的（apps/web/src/lib/auth-api/），不是生成的接口客户端；令牌只放 HttpOnly、SameSite=Lax（生产环境加 Secure）的 Cookie，写请求校验来源以防 CSRF，服务密钥只在服务端；调用时转发访客自己的来源地址，让「我的秘书」按访客限流。后端日后如需识别登录用户，由首个需要它的 change 设计令牌校验并回填本节。` |
| 10 | §8 告警 | `SES 退信与投诉率` | `SES 退信与投诉率（启用 SES 后）` |
| 11 | 「已确认的默认值」 | `账号体系（邮箱加密码并验证邮箱）` | `账号体系（邮箱加密码并验证邮箱；2026-12-19 起由「我的秘书」账号服务提供，见 §7）` |
| 12 | 「遗留事项」追加三条 | 无 | `后端识别登录用户`：后端如何校验「我的秘书」签发的令牌，由首个需要后端鉴权的 change 决定并回填 §3、§7；`账号注销与数据导出的对接`：BR-8 要求注销后 30 天内删除个人数据，「我的秘书」注销账号后如何通知本站、本站如何导出与删除，由首个保存个人数据的 change 与对方确认；`作者角色与 TOTP`：§7 的作者账号由谁认证、TOTP 由谁提供，由首个需要作者后台的 change 决定 |
| 13 | §3 前端第一条 | `所有后端调用经 lib/ 里生成的接口客户端，不在组件里散落 fetch。` | 句末补：`认证客户端（lib/auth-api/，调用「我的秘书」账号服务）除外，它是手写的，见 §7。`（verify 的 S5；owner 2026-12-21 在 verify 之后批准，实际改动仍随 PR 评审） |

不改：docs/baseline/prod.md（注册方式「邮箱加密码并验证邮箱，落点见 arch.md §7」仍然成立）、docs/baseline/design.md、docs/baseline/README.md、根目录 README.md（核对过，没有提到这套接口）。

## Risks / Trade-offs

- [误删之后还要用的通用部分] → D1、D2 逐文件列出保留与删除；通用部分的原有测试全部保留并在 `make check` 中通过。
- [开发者本地库停在 0004、带着账号测试数据，升级即删表] → 数据只来自开发与测试，可接受；Migration Plan 写明。
- [`uv lock` 顺带升级其他依赖] → 只用 `uv lock`（不加 `--upgrade`）；Verify 检查锁文件 diff 只有删除行。
- [重新生成契约后与客户端不一致] → `make api-contract` 在 `make check` 里把关。
- [基线新措辞与「我的秘书」的实际能力不符] → 清单第 9 条的括号列表只列了站点界面规格里已出现的能力（验证码、锁定、限流、协议），owner 2026-12-21 已核对并接受。
- [基线措辞被日后的后端 change 当成已定的鉴权方案] → 清单第 9、12 条明确写「由首个需要它的 change 设计」。
- [D4 的 404 场景在日后博客又要做账号接口时必须改规格] → 这是预期：owner 已决定共用账号，要重新做须开新 change 改这两条需求。

## Migration Plan

- **对外接口**：`/api/v1/auth/*`、`/api/v1/users/me`、`/api/v1/legal/*` 共 10 个接口下线，没有调用方（站点只调「我的秘书」，`boundaries.test.ts` 与 apply 阶段的 `grep` 证据）；没有上线过，不需要过渡期。
- **数据库**：新增 0005，`DROP TABLE` 4 张表（`legal_documents` 的部分唯一索引随表删除）。没有已部署的环境；本地库执行 `make migrate` 即升级，账号表里的开发数据随之删除。
- **回滚**：`alembic downgrade 0004` 重建 4 张空表（结构与 0004 一致，数据不恢复，因为没有真实数据）。若要把应用回滚到带账号接口的版本，先降级数据库再换镜像。
- **配置**：`AUTH_HASH_SECRET`、`JWT_*`、`MAIL_BACKEND`、`SES_*`、`TRUSTED_PROXY_HOPS` 不再被后端读取；环境里留着也无害。`TRUSTED_PROXY_HOPS` 站点（`apps/web`）仍在读，那是站点自己的配置，不动。
- **依赖**：`uv.lock` 减少 `boto3` 等 4 个直接依赖及其只为它们存在的传递依赖。

## Test Strategy

按 arch.md §5 的分层。测试名包含 Requirement 名，便于追溯。

| Scenario | 层 | 测试（位置） |
|---|---|---|
| 已删除的账号接口都返回 404 | 后端集成（真实 PostgreSQL，`client` 夹具） | `tests/integration/test_account_removed.py`：`test_博客后端不提供账号接口__已删除的账号接口都返回404` |
| 接口契约里只剩探针 | 后端单元 + 产物检查 | `tests/unit/test_openapi.py`：`test_博客后端不提供账号接口__接口契约里只剩探针`；`make api-contract` 保证提交的 `openapi.json` 与客户端和代码一致 |
| 探针不受影响 | 后端集成 | 既有 `tests/integration/test_readyz.py`（200、`no-store`）与 `tests/unit/test_healthz.py`，保留不改 |
| 新库升级后没有账号表 | 后端集成（迁移） | `tests/integration/test_migrations.py`：`test_博客数据库不保存账号数据__新库升级后没有账号表` |
| 旧库升级后账号表被删除 | 后端集成（迁移） | `tests/integration/test_migrations.py`：`test_博客数据库不保存账号数据__旧库升级后账号表被删除`（单独建库，升到 0004、各插一行，再升到 `head`） |

非 Scenario 的补充测试：
- `test_migrations.py`：降级到 0004 后四张表以空表重建，再升级回 `head`（回滚往返）。
- `tests/unit/test_config.py`：`Settings` 忽略环境里遗留的 `MAIL_BACKEND`、`AUTH_HASH_SECRET` 等变量（D7）。
- `tests/unit/test_openapi.py`：用探针路由证明 `problem_responses` 声明的错误响应引用 `ProblemDetails`、契约里没有 422（接替 `test_auth_openapi.py` 里的通用部分，D2）。
- `apps/web`：`api-client.test.ts` 保持通过，证明重新生成后 `healthz`、`readyz` 仍在；`boundaries.test.ts` 不改。
- 保留的原有测试：`test_error_format.py`、`test_log_redaction.py`、`test_logging.py`、`test_layering.py`（只去掉 `core/legal/models.py` 的放行项）、`test_compose_consistency.py`（D11）、`test_db_base.py`、`test_gitleaks_config.py`、`test_export_openapi.py`、`test_openapi.py` 既有用例。
- 全量：`make check`（含 `api-contract`、lint、typecheck、test、build）与 `make e2e`。

被 REMOVED 的 18 条需求没有留存的 Scenario，对应的 21 个测试文件（unit 12、integration 9，见 plan.md）随需求一起删除。

## Open Questions

- 通用错误格式里的 `statusCode`、`message`、`error` 兼容字段与「400 代替 422」是为了与「我的秘书」账号接口对齐而设；后端不再提供账号接口后是否保留，由下一个新增后端接口的 change 决定。
- 后端日后如何校验「我的秘书」签发的令牌（共用密钥还是公钥、用户标识取哪个字段），见基线遗留事项，不影响本 change。
- `docs/baseline/prod.md` 的 `account` 能力描述里仍有「数据导出与注销」，其落地方式随遗留事项「账号注销与数据导出的对接」一并确定。
