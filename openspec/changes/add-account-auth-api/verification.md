# Verification: add-account-auth-api

## Implementation Evidence

> 本节的命令都由 controller（执行 apply 的主 Agent）亲自运行并读到输出；子 Agent 与评审 Agent 的报告只当线索，不当证据（CLAUDE.md 规则 8）。命令的完整输出、每个 Task 的子 Agent 报告与执行台账保存在 `.superpowers/reports/add-account-auth-api-apply-appendix/`（git 忽略，不入库）。

### 1. 基本信息

| 项 | 值 |
|---|---|
| 时间 | 2026-12-18 22:15 +0800（最终提交后复跑） |
| 分支 | `feature/add-account-auth-api` |
| apply 起点（G1 批准提交） | `6c78728` |
| 代码最终提交 | `958b573`（完整 SHA `958b573d0a70fbfe9fd049733fb3d1a108610f1e`） |
| 基线 | `x-baseline-rev` 为 `c1a796d`；apply 前 `git diff --quiet c1a796d HEAD -- docs/baseline docs/sdd/sdd-standard.md` 无差异。此后 `docs/baseline` 只被 `22b562c` 改动：arch.md §2 `make dev` 行的验证码邮件一句（计划 Task 3 最后一步，基线维护人 curry 已于 2026-12-18 同意，单独一个 docs(baseline) 提交，`git show --stat` 显示 1 个文件 1 行） |
| 环境 | Node v26.15.0；uv 0.13.16；GNU Make 3.81；Colima（`DOCKER_HOST=unix://$HOME/.colima/default/docker.sock`、`TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock`）；集成测试的数据库是 testcontainers 起的 `postgres:18.7` |

### 2. 命令与结果

| 命令 | 结果 |
|---|---|
| `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock make check`（HEAD `958b573`） | **退出码 0** |
| 其中 `api-contract` | `==> Contract check PASSED: artifacts are up to date.`（重新生成后 `apps/api/openapi.json` 与 `apps/web/src/lib/api-client/` 无改动） |
| 其中 `ruff check` / `ruff format --check` | `All checks passed!` / `95 files already formatted` |
| 其中 `mypy .`（strict） | `Success: no issues found in 95 source files` |
| 其中后端 `pytest`（`tests/unit` + `tests/integration`，含连真实 PostgreSQL 的集成测试） | `235 passed in 42.44s` |
| 其中前端 `eslint` / `prettier --check` / `tsc --noEmit` | 全部通过（`All matched files use Prettier code style!`，其余无输出） |
| 其中前端 `vitest run` | `Test Files 7 passed (7)`，`Tests 24 passed (24)` |
| 其中 `docker build -t curryxu-api:local apps/api` | `Successfully built 83fc4a993c4f`（镜像含协议种子文件与新增的运行时依赖） |
| `make check` 的输出里唯一的 warning | `UV_NATIVE_TLS` 环境变量已弃用——来自本机 shell 环境，与本 change 的代码无关 |
| `.sdd/bin/openspec validate add-account-auth-api --strict` | `Change 'add-account-auth-api' is valid`（在写入本文件与 design.md 的 D13 之后复跑） |
| `shasum -a 256` 对 mysecretary 的 `terms.html`、`privacy.html` 与拷贝到 `apps/api/app/core/legal/seeds/` 的两份 | 每对哈希相同：terms `60b816c30bb946d88643774ab032cf74c1c7b277d5b5d4ae201ecd101a990f2e`，privacy `116c97080dad1b6ef21cd1e4f03b8c3e24f54ba4afcb3004a0d66d9ff8072fb4`（Task 8 之后与最终提交后各复核一次；tasks.md 4.1 要求的一次性核对） |
| `git status --short`（`make check` 之后） | 只有 controller 自己的 `tasks.md`、`design.md`、`verification.md` 改动（代码无未提交内容） |

`make check` 在最终代码提交之前还跑过一次（HEAD `aacbd2e`，同样退出码 0，234 个 pytest 通过）；之后只增加了分层守卫测试与一处 SQL 的挪动（`958b573`），所以上表以 `958b573` 的一次为准。`make e2e` 没有运行：它不在 `make check` 里，且本 change 没有界面。

### 3. Scenario → 测试覆盖

18 条 Requirement、64 个 Scenario，**每个至少有 1 个自动化测试**，没有缺口。生成方式：脚本解析 spec.md 的 `### Requirement:` 与 `#### Scenario:`，再在 `apps/api/tests/**` 的 `def test_…` 里找以 `test_<需求名>__<场景名>` 开头的函数（比较时去掉标点：Python 标识符不能含「、」，所以场景「令牌过期、被篡改或是刷新令牌」的测试名是 `…令牌过期被篡改或是刷新令牌`）。脚本与输出在附录里。

| Requirement | Scenario | 测试（文件::函数） |
|---|---|---|
| 发送验证码接口 | 发送成功 | `integration/test_send_code.py::test_发送验证码接口__发送成功` |
| 发送验证码接口 | 邮箱已注册 | `integration/test_send_code.py::test_发送验证码接口__邮箱已注册` |
| 发送验证码接口 | 邮箱格式错误 | `integration/test_send_code.py::test_发送验证码接口__邮箱格式错误` |
| 发送验证码接口 | 不支持的用途 | `integration/test_send_code.py::test_发送验证码接口__不支持的用途` |
| 验证码发送频率限制 | 冷却期内再次请求 | `integration/test_send_code.py::test_验证码发送频率限制__冷却期内再次请求` |
| 验证码发送频率限制 | 一小时内第六次请求 | `integration/test_send_code.py::test_验证码发送频率限制__一小时内第六次请求` |
| 验证码发送频率限制 | 冷却期结束后可再次发送 | `integration/test_send_code.py::test_验证码发送频率限制__冷却期结束后可再次发送` |
| 验证码邮件发送失败 | 邮件服务拒绝发送 | `integration/test_send_code.py::test_验证码邮件发送失败__邮件服务拒绝发送` |
| 验证码邮件发送失败 | 失败不占冷却与次数 | `integration/test_send_code.py::test_验证码邮件发送失败__失败不占冷却与次数` |
| 验证码邮件发送失败 | 失败后旧验证码仍有效 | `integration/test_register.py::test_验证码邮件发送失败__失败后旧验证码仍有效` |
| 验证码校验规则 | 验证码已过期 | `integration/test_register.py::test_验证码校验规则__验证码已过期` |
| 验证码校验规则 | 验证码不能重复使用 | `integration/test_register.py::test_验证码校验规则__验证码不能重复使用` |
| 验证码校验规则 | 新验证码取代旧验证码 | `integration/test_register.py::test_验证码校验规则__新验证码取代旧验证码` |
| 验证码校验规则 | 第五次错误尝试使验证码作废 | `integration/test_register.py::test_验证码校验规则__第五次错误尝试使验证码作废` |
| 注册接口 | 注册成功 | `integration/test_register.py::test_注册接口__注册成功` |
| 注册接口 | 验证码错误时不创建账号 | `integration/test_login.py::test_注册接口__验证码错误时不创建账号_随后登录得到401`<br>`integration/test_register.py::test_注册接口__验证码错误时不创建账号` |
| 注册接口 | 邮箱格式错误 | `integration/test_register.py::test_注册接口__邮箱格式错误` |
| 注册接口 | 并发注册只创建一个账号 | `integration/test_register.py::test_注册接口__并发注册只创建一个账号` |
| 密码规则 | 密码过短 | `integration/test_register.py::test_密码规则__密码过短` |
| 密码规则 | 密码缺少数字 | `integration/test_register.py::test_密码规则__密码缺少数字` |
| 密码规则 | 密码超过 64 位 | `integration/test_register.py::test_密码规则__密码超过_64_位` |
| 密码规则 | 密码不合格时不消耗验证码 | `integration/test_register.py::test_密码规则__密码不合格时不消耗验证码` |
| 密码存储 | 账号库里没有明文密码 | `integration/test_register.py::test_密码存储__账号库里没有明文密码` |
| 密码存储 | 响应里没有密码与哈希 | `integration/test_register.py::test_密码存储__响应里没有密码与哈希`<br>`integration/test_tokens_and_me.py::test_密码存储__响应里没有密码与哈希_登录与当前用户` |
| 登录接口 | 登录成功 | `integration/test_login.py::test_登录接口__登录成功` |
| 登录接口 | 邮箱大小写与空格不影响登录 | `integration/test_login.py::test_登录接口__邮箱大小写与空格不影响登录` |
| 登录接口 | 含令牌的响应不被缓存 | `integration/test_login.py::test_登录接口__含令牌的响应不被缓存` |
| 登录失败响应统一 | 密码错误 | `integration/test_login.py::test_登录失败响应统一__密码错误` |
| 登录失败响应统一 | 邮箱未注册 | `integration/test_login.py::test_登录失败响应统一__邮箱未注册` |
| 登录失败响应统一 | 邮箱格式不合法 | `integration/test_login.py::test_登录失败响应统一__邮箱格式不合法` |
| 登录失败响应统一 | 账号不可用 | `integration/test_login.py::test_登录失败响应统一__账号不可用` |
| 登录失败锁定 | 第五次失败后被锁定 | `integration/test_login.py::test_登录失败锁定__第五次失败后被锁定` |
| 登录失败锁定 | 锁定到期后恢复 | `integration/test_login.py::test_登录失败锁定__锁定到期后恢复` |
| 登录失败锁定 | 登录成功使失败次数清零 | `integration/test_login.py::test_登录失败锁定__登录成功使失败次数清零` |
| 令牌与续期接口 | 续期成功 | `integration/test_tokens_and_me.py::test_令牌与续期接口__续期成功` |
| 令牌与续期接口 | 刷新令牌已过期或被篡改 | `integration/test_tokens_and_me.py::test_令牌与续期接口__刷新令牌已过期或被篡改` |
| 令牌与续期接口 | 访问令牌不能用来续期 | `integration/test_tokens_and_me.py::test_令牌与续期接口__访问令牌不能用来续期` |
| 令牌与续期接口 | 令牌载荷与有效期 | `integration/test_tokens_and_me.py::test_令牌与续期接口__令牌载荷与有效期` |
| 退出接口 | 未带令牌退出 | `integration/test_tokens_and_me.py::test_退出接口__未带令牌退出` |
| 退出接口 | 退出不使令牌失效 | `integration/test_tokens_and_me.py::test_退出接口__退出不使令牌失效` |
| 当前用户接口 | 读取自己的资料 | `integration/test_tokens_and_me.py::test_当前用户接口__读取自己的资料` |
| 当前用户接口 | 缺少令牌 | `integration/test_tokens_and_me.py::test_当前用户接口__缺少令牌` |
| 当前用户接口 | 令牌过期、被篡改或是刷新令牌 | `integration/test_tokens_and_me.py::test_当前用户接口__令牌过期被篡改或是刷新令牌` |
| 当前用户接口 | 账号状态不可用 | `integration/test_tokens_and_me.py::test_当前用户接口__账号状态不可用` |
| 当前用户接口 | 带登录态的响应不被缓存 | `integration/test_tokens_and_me.py::test_当前用户接口__带登录态的响应不被缓存` |
| 协议文档接口 | 获取当前协议 | `integration/test_legal.py::test_协议文档接口__获取当前协议` |
| 协议文档接口 | 公开文档可被共享缓存 | `integration/test_legal.py::test_协议文档接口__公开文档可被共享缓存` |
| 协议文档接口 | 没有生效文档 | `integration/test_legal.py::test_协议文档接口__没有生效文档` |
| 协议文档接口 | 版本升级后只有新版本生效 | `integration/test_legal.py::test_协议文档接口__版本升级后只有新版本生效` |
| 协议同意接口 | 同意当前版本 | `integration/test_legal.py::test_协议同意接口__同意当前版本` |
| 协议同意接口 | 版本不是当前版本 | `integration/test_legal.py::test_协议同意接口__版本不是当前版本` |
| 协议同意接口 | 未登录 | `integration/test_legal.py::test_协议同意接口__未登录` |
| 接口来源限流 | 超出限额 | `integration/test_login.py::test_接口来源限流__超出限额_登录接口复核`<br>`integration/test_source_rate_limit.py::test_接口来源限流__超出限额` |
| 接口来源限流 | 不同来源互不影响 | `integration/test_source_rate_limit.py::test_接口来源限流__不同来源互不影响` |
| 接口来源限流 | 窗口过后恢复 | `integration/test_source_rate_limit.py::test_接口来源限流__窗口过后恢复` |
| 接口来源限流 | 其他接口不计入限额 | `integration/test_legal.py::test_接口来源限流__其他接口不计入限额` |
| 接口来源限流 | 伪造的转发头不能绕过限额 | `integration/test_source_rate_limit.py::test_接口来源限流__伪造的转发头不能绕过限额` |
| 接口来源限流 | 多个应用实例合计计数 | `integration/test_source_rate_limit.py::test_接口来源限流__多个应用实例合计计数` |
| 接口错误格式 | 业务错误 | `integration/test_login.py::test_接口错误格式__业务错误_登录接口复核`<br>`unit/test_error_format.py::test_接口错误格式__业务错误` |
| 接口错误格式 | 输入校验失败 | `unit/test_error_format.py::test_接口错误格式__输入校验失败` |
| 接口错误格式 | 限流错误带重试秒数 | `integration/test_login.py::test_接口错误格式__限流错误带重试秒数_登录接口复核`<br>`unit/test_error_format.py::test_接口错误格式__限流错误带重试秒数` |
| 接口错误格式 | 未预期的服务端错误 | `integration/test_login.py::test_接口错误格式__未预期的服务端错误_登录接口复核`<br>`unit/test_error_format.py::test_接口错误格式__未预期的服务端错误` |
| 接口日志不含凭据 | 日志不含凭据 | `integration/test_auth_logging.py::test_接口日志不含凭据__日志不含凭据` |
| 接口日志不含凭据 | 失败请求的日志也不含凭据 | `integration/test_auth_logging.py::test_接口日志不含凭据__失败请求的日志也不含凭据` |

不对应 Scenario 的守卫与辅助测试（计划或评审要求）：`test_domain_error__*`（领域异常基类不可直接使用）、`test_mail_backend__*`（生产模式拒绝控制台发信等 6 个）、`test_console_email_sender__*`（块格式、原样不转义、不经 logging、缺省写 stderr）、`test_ses_adapter__发信参数`、`test_邮件发送方式__按MAIL_BACKEND选择`、`test_auth_keys` 与 `test_source_address` 系列、`test_tokens__*` 与 `test_当前用户接口__畸形令牌一律401`、`test_当前用户接口__签名有效但exp不是数字一律401`、`test_register__含令牌的响应带no_store`、`test_legal__版本接口带ETag且支持304`、`test_协议文档表__*`、`test_auth_rate_limits__*`、`test_passwords__*`、`test_openapi__*`、`test_layering__只有repositories发SQL`。

### 4. 基线自检（对照 design.md 的 Baseline Compliance 与 arch.md）

| 条款 | 检查 | 结论 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | 见 §2，最终提交上退出码 0 | 满足 |
| arch.md §2 测试不得访问真实 AWS：邮件用假实现，数据库用真实 PostgreSQL | 自动测试只用 `FakeEmailSender` 与 `botocore.stub.Stubber`；集成测试均连 testcontainers 的 PostgreSQL 18.7；`grep -rn "CORSMiddleware\|allow_origins" apps/api/app` 无输出（后端不开放 CORS） | 满足 |
| arch.md §2 `make dev` 行改写 | `22b562c` 单独提交，只改该行的验证码邮件一句 | 满足（基线维护人已同意） |
| arch.md §3 `services` 不依赖 FastAPI | `grep -ln fastapi` 对 `auth/{service,verification,tokens,passwords,keys,ratelimit}.py`、`legal/{service,repositories}.py`、`email/*.py` 无输出 | 满足 |
| arch.md §3 repositories 是唯一发 SQL 的地方 | **自查先发现一处违反**：`legal/service.py` 的 `publish_seed_documents` 在 service 里 `session.execute(text("UPDATE …"))`（前面三轮评审都没发现）；已在 `958b573` 移入 `LegalDocumentRepository.deactivate_active` 并新增 `test_layering__只有repositories发SQL`；现在 `grep -rn "\.execute(\|[^_a-z]text(" apps/api/app` 在 repositories.py 之外只剩骨架的 `db/health.py` 与 `legal/models.py` 的部分索引谓词 | 修复后满足 |
| arch.md §3 `routers` 不直接访问数据库 | routers 里没有 `execute`/`text`；`legal/routers.py` 的依赖工厂 `get_legal_service` 用 `Depends(get_session)` 注入会话并实例化 repository（只做装配，不执行 SQL） | 满足（装配方式记为 Minor） |
| arch.md §3 接口约定（problem+json、`/api/v1/`、公开 GET 的 `Cache-Control` 与 `ETag`、登录态响应 `no-store`） | `test_接口错误格式__*`、`test_openapi__全部业务路径带_api_v1_前缀`、`test_协议文档接口__公开文档可被共享缓存`、`test_legal__版本接口带ETag且支持304`、登录/续期/当前用户/注册的 `no-store` 测试，均在 235 个 pytest 里通过 | 满足 |
| arch.md §3 数据库约定与迁移 | 迁移 0002、0003、0004 只新增表（文件 `20261218_0002_auth_rate_limits.py`、`…_0003_users_and_verification_codes.py`、`…_0004_legal_documents.py`），`test_migrations__alembic_check无差异` 通过说明迁移与模型一致；列类型与索引由各 Task 评审逐个对照（评审不算证据，此处以 alembic check 为准） | 满足 |
| arch.md §4 ruff、mypy strict、不 `print` | `make check` 的 `ruff check`（含 `T20`）、`mypy .` 通过；`grep -rn "print(" apps/api/app` 无输出 | 满足 |
| arch.md §4 外部调用必须设置超时 | `core/email/ses.py`：`timeout_seconds=10.0`，boto3 `connect_timeout=10`、`read_timeout=10`；`test_验证码邮件发送失败__SES超时` 通过 | 满足 |
| arch.md §4 argon2id 且不阻塞事件循环 | `core/auth/passwords.py` 使用 `argon2.PasswordHasher`，三个方法都经 `asyncio.to_thread`；`test_密码存储__账号库里没有明文密码`（哈希以 `$argon2id$` 开头）通过 | 满足 |
| arch.md §4 日志脱敏，不记录密码、令牌、完整请求体（BR-9） | 脱敏过滤器挂在 `setup_logging` 的 JSON handler 上；`test_接口日志不含凭据__*`（含失败请求与控制台通道开启）通过；应用代码里的日志语句只有 `verification.py` 的固定短语、`ses.py` 的异常类型名、`legal/service.py` 的异常类型名、`problem.py` 的 `logger.exception("unhandled error")`（经过滤器） | 满足 |
| arch.md §5 不 mock 数据库；权限与隔离必测 | 唯一的 monkeypatch 是登录 500 路径让 repository 抛异常（计划要求，模拟故障）；`test_当前用户接口__读取自己的资料` 覆盖「用户 A 读不到用户 B」 | 满足 |
| arch.md §7 注册、登录、发送邮件的接口必须限流 | `send_code`、`register`、`login` 带 `enforce_source_rate_limit`；`refresh`、`logout`、`get_me`、协议接口不带（规格如此） | 满足 |
| arch.md §7 新增依赖要说明用途、许可证与体积 | 见 §5 | 满足 |
| arch.md §9 工具链排除目录 | 本 change 未改 tsconfig、runner、lint 配置 | 不涉及 |
| design.md 已批准的偏离（BR-8/AC-5 登记制；arch.md §7「会话用 Cookie」→ 后端用 Bearer） | 本次实施没有扩大这些偏离；新增的 `users`、`auth_verification_codes`、`auth_rate_limits` 仍未登记进导出与注销流程（流程尚不存在） | 偏离已批准，维持原状 |
| prod.md BR-5 / BR-9 / BR-10 / BR-11 / BR-12 | 协议 HTML 原样返回不渲染；来源地址只存 HMAC；SES 经官方 SDK；发码限流与失败不占额度；均有对应测试 | 满足 |
| docs/baseline/design.md | 本 change 没有界面 | 不适用 |

### 5. 新增依赖（arch.md §7：用途、许可证、体积）

许可证、版本取自 `uv.lock` 与安装后的包元数据（`.venv/.../*.dist-info/METADATA`），体积是本机 `du -sh` 的实测值；没有再逐个访问 PyPI 页面（子 Agent 在各自报告里记录过 PyPI 的查询结果，与本地元数据一致）。

| 依赖 | 用途 | 许可证 | 锁定版本 | 安装体积 |
|---|---|---|---|---|
| `boto3` | 调用 Amazon SES v2 发送验证码邮件（线程池里调用，10 秒超时） | Apache-2.0 | boto3 1.45.3；传递依赖 botocore 1.45.3（Apache-2.0）、s3transfer 0.19.4（Apache-2.0）、jmespath 1.1.0（MIT） | boto3 1.3 MB + botocore 28 MB + s3transfer 0.7 MB + jmespath 0.2 MB，合计约 30 MB（botocore 的全部 AWS 服务模型占大头；Docker 镜像相应变大） |
| `email-validator` | 邮箱格式校验（`check_deliverability=False`，不做 DNS 查询） | Unlicense（公共领域） | 2.4.0；传递依赖 dnspython 2.9.2（ISC）、idna 3.22（BSD-3-Clause） | email_validator 0.2 MB + dnspython 1.5 MB + idna 0.4 MB，合计约 2.1 MB |
| `argon2-cffi` | argon2id 密码哈希（库的默认参数） | MIT | 25.1.0；传递依赖 argon2-cffi-bindings 26.2.0（MIT） | 约 0.2 MB |
| `PyJWT` | 签发与解码 HS256 访问/刷新令牌 | MIT | 2.15.1 | 约 0.3 MB |

### 6. 提交清单（`git log --reverse 6c78728..958b573`）

| 提交 | 说明 |
|---|---|
| `a11963f` | feat：problem+json 错误格式与日志脱敏过滤器（Task 1） |
| `edb70d9`、`1a18233` | fix：`DomainError` 缺少 `status_code` 与直接实例化基类时报错（Task 1 评审的两轮修复） |
| `e47b564` | feat：来源限流（PostgreSQL 计数表，迁移 0002）与认证密钥解析（Task 2） |
| `740822f` | feat：邮件适配器（SES、控制台、假实现）与发信方式配置（Task 3） |
| `22b562c` | docs(baseline)：`make dev` 行补全验证码邮件的已实现描述（Task 3 最后一步，基线维护人已同意） |
| `b207cab` | feat：发送验证码接口与签发规则（迁移 0003，Task 4） |
| `c55deb6`、`aa8f3c5` | feat：注册接口、密码规则与验证码校验（Task 5）；refactor：`VerificationCodeService` 移到 `verification.py`（评审修复） |
| `38cb27e` | feat：登录接口、失败统一与锁定（Task 6） |
| `c1b56d5` | feat：续期、退出与当前用户接口（Task 7） |
| `37fbb79`、`71b7e2a`、`c52368f`、`2cb1851` | feat：协议文档表、种子与读取、同意接口（迁移 0004，Task 8）；其后三个修复：撤销误加进 Makefile 的 `TESTCONTAINERS_RYUK_DISABLED`；`alembic/env.py` 不再禁用已有 logger 并把警告测试改回 caplog；`/legal/version` 加 ETag 与 304、警告测试断言异常类型名 |
| `da983ed` | feat：声明 OpenAPI 的成功与错误响应，重新生成客户端（Task 9） |
| `4a06db8`、`13b9f09`、`aacbd2e` | 终审后的一次收尾修复：非数字的 `exp`/`iat` 返回 401；`consume_unconsumed` 改名并删除未使用的方法；日志与限流测试补正向对照 |
| `958b573` | refactor：协议文档发布的 SQL 移入 repository，并加分层守卫测试（controller 自查发现） |

另有 controller 的一个提交（本文件、design.md 的 D13 与 tasks.md 的最后一次勾选），提交说明为 `docs(spec): 记录 add-account-auth-api 的实施证据与 Agent 自定决定`。

### 7. 未做与已知遗留

- **没有做**：界面（归 `add-account-registration-login`）、`make e2e`、人工验收、协议文本换成博客专用版本与数据导出/注销（见 tasks.md 的 Workflow follow-up）。
- **Minor 遗留（不阻塞，详见 apply 报告）**：`clear_login_failures` 的 `updated_at` 仍用数据库 `NOW()`；`register` 与 `login` 路由重复构造 `AuthResponse`；脱敏正则键名没有词边界（只会多脱敏）；分层守卫测试识别不到别名导入的 `text`；`purge_before` 的截止时间比 design D4 的字面描述早一个窗口宽度（60 秒，无正确性影响）。

## OpenSpec Verify
<!-- 每次运行 /openspec-verify-change 追加一个小节：时间、commit、是否新上下文、CRITICAL / WARNING / SUGGESTION 逐条与处理结论 -->

## Baseline Compliance
<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 | -->

## Human Acceptance
<!-- 关键功能必填：验收人、时间、步骤、结论 -->
