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

### 第 1 次：2026-12-19 11:00 +0800（`/openspec-verify-change add-account-auth-api`）

| 项 | 值 |
|---|---|
| 被验证的代码 | `958b573`（最终代码提交）。验证时的 HEAD 是 `08db2de`，`git diff --stat 958b573 HEAD` 只涉及 `openspec/changes/add-account-auth-api/` 下的 design.md、tasks.md、verification.md，没有代码变化 |
| 是否新上下文 | 是。由 Orca 另行分派的独立会话执行，未参与 apply；apply 阶段的子 Agent 与 controller 的结论只当线索，下表的命令都由本会话亲自运行并读到输出 |
| 前置处理 | owner 2026-12-18 在 Orca item 1 上答复，design.md D13 (a) 到 (k) 全部接受；D13 与概述段、Open Questions 的来源已改为「人确认（owner 2026-12-18）」，提交 `08db2de` |
| 范围 | schema `team-sdd`；proposal、specs（1 个能力 `account`，18 条 Requirement、64 个 Scenario）、design（D1–D13）、tasks（7 条）、plan 全部读过 |

#### 复核用的命令与结果

| 命令 | 结果 |
|---|---|
| `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock make check`（HEAD `08db2de`） | **退出码 0**：`Contract check PASSED`；`All checks passed!`（ruff）；`95 files already formatted`；`Success: no issues found in 95 source files`（mypy strict）；`235 passed in 52.97s`（后端，含连 PostgreSQL 18.7 的集成测试）；`Test Files 7 passed`、`Tests 24 passed`（前端）；`docker build` 为 `Successfully built 83fc4a993c4f`。输出里唯一的 warning 是本机环境变量 `UV_NATIVE_TLS` 已弃用。与 apply 阶段在 `958b573` 上的结果一致 |
| `.sdd/bin/openspec validate add-account-auth-api --strict`；`.sdd/scripts/check.sh` | `Change 'add-account-auth-api' is valid`；`规格校验全部通过` |
| `openspec status` / `openspec instructions apply --json` | 5 个产物（proposal、specs、design、tasks、plan）都是 done；`progress` 为 7/7，没有未勾选项，也没有 `unavailableTrackingFiles` |
| 自己写的脚本：解析 spec.md 的 `### Requirement:` 与 `#### Scenario:`，在 `apps/api/tests/**` 里找名字含 `<需求名><场景名>` 的测试（忽略标点） | 18 条 Requirement、64 个 Scenario，**缺口为 0**；测试函数共 212 个（参数化后 pytest 收集 235 个） |
| 自己写的脚本：用 `ast` 找没有任何 `assert`、`pytest.raises`、`pytest.warns` 的测试函数 | 212 个里有 4 个，均为合理的「不抛异常」型：`test_migrations__alembic_check无差异`（alembic check 本身失败即抛）、`test_ses_adapter__发信参数`、`test_settings__导入应用模块不读环境变量`、`test_passwords__burn_不抛异常`。没有 `skip`、`xfail`（只有 `importorskip("fastapi")`，fastapi 已安装） |
| `shasum -a 256` 对 mysecretary 的 `terms.html`、`privacy.html` 与 `apps/api/app/core/legal/seeds/` 的两份 | 两对都相同：terms `60b816c3…a990f2e`、privacy `116c9708…ff8072fb4` |
| 依赖许可证（安装后的 `*.dist-info/METADATA`） | boto3、botocore、s3transfer：Apache-2.0；jmespath：MIT；email-validator：Unlicense；dnspython：ISC；idna：BSD-3-Clause；argon2-cffi 与 argon2-cffi-bindings、PyJWT：MIT。与本文件「5. 新增依赖」一致 |
| `grep` 核对 apply 的自查结论 | `CORSMiddleware`、`allow_origins`：`apps/api/app` 里无输出；`fastapi` 在 `auth/{service,verification,tokens,passwords,keys,ratelimit}.py`、`legal/{service,repositories}.py`、`email/*.py` 里无输出；`print(`、字符串拼接 SQL（`text(f"…`）无输出；`apps/api/openapi.json` 里 `"422"` 为 0 处、`ProblemDetails` 29 处；`git diff 6c78728 HEAD` 没有动 `20261215_0001_baseline.py`、`.claude/`、`.sdd/`、`.agents/`、`openspec/specs/`、`openspec/schemas/`、`openspec/config.yaml` |
| `DOCKER_HOST=… make e2e`（HEAD `08db2de`；apply 阶段没跑，不属于 `make check`，这里补跑以确认骨架没有退化） | **退出码 0**，`8 passed (3.4s)`，compose 项目 `curryxu-e2e` 已自动拆除 |
| **真实容器冒烟**（apply 阶段只在进程内用假邮件测过）：`POSTGRES_PORT=5544 API_PORT=8144 docker compose -p curryxu-verify --profile full up -d --wait`，用 curl 走完整流程，结束后 `down -v --remove-orphans`（只删这个项目自己的卷与网络，已确认无残留） | 协议种子已由后台任务发布（`GET /legal/version` 为 `{"termsVersion":"2026-12-03","privacyVersion":"2026-12-03"}`，带 `Cache-Control: public, max-age=300` 与 `ETag`）；发码 200，验证码从容器 stderr 的 `[dev-mail]` 块里取得；弱密码得到 400「密码需要同时包含字母和数字」且验证码未被消耗；注册 201（`cache-control: no-store`，`user` 只有 id、nickname、avatarUrl、timezone）；`/users/me` 200 且 `no-store`；用刷新令牌访问 `/users/me` 得到 401 `application/problem+json`；用访问令牌续期得到 401；续期 201；同意接口 `{"success":true}`；换 5 个不同转发头各提交 1 次错误密码得到 5 个 401，之后正确密码得到 429、`retry-after: 900`、`retryAfterSeconds: 900`；同一最后一跳地址、首项不同的 12 次登录得到 10 个 401 后 2 个 429（伪造转发头无效）；同来源的 `/legal/terms` 200、`/users/me` 401（不计入限额）；缺字段的注册得到 400 且 `message` 是字符串数组。**容器日志（stdout 的 JSON 与 stderr）共 46 行**：`S3cret-pass1`、`wrong-pass1`、`abcdefgh`、`eyJ`（令牌）都是 0 次，邮箱只出现在 `[dev-mail]` 块的 `To:` 一行（符合 D12(b)） |
| 针对 W1 的复现（见下）：临时 `postgres:18.7` 容器（`docker run --rm`，用完 `docker stop`，已确认没有残留）加一个脚本，用真实的 `setup_logging` 与 `User` 模型，让 INSERT 的连接被 `pg_terminate_backend` 终止，再用与应用相同的方式 `logger.exception("unhandled error")` | 输出里有 `[parameters: {… 'email': '[email]', 'password_hash': '$argon2id$v=19$m=65536,t=3,p=4$…', 'nickname': 'bob', …}]`：邮箱被脱敏，但完整的 argon2id 哈希与昵称（邮箱 @ 之前的部分）原样进入日志 |

#### Summary Scorecard

| Dimension | Status |
|---|---|
| Completeness | 7/7 tasks 勾选；18 条 ADDED Requirement、64 个 Scenario 全部在代码里找到实现（对应关系见本文件「3. Scenario → 测试覆盖」，并按上面的脚本重算过）。没有 MODIFIED、REMOVED、RENAMED 条目 |
| Correctness | 18/18 Requirement 有实现，64/64 Scenario 有同名自动化测试且 `make check` 通过；关键场景另有真实容器冒烟佐证；有 1 处与规格意图的偏离风险（W1） |
| Coherence | design D1–D13 都已核对，没有与实现矛盾的决定；Baseline Compliance 没有未批准的偏离（见下一节）；有 W1 与 4 条 SUGGESTION |

#### CRITICAL（必须在归档前修）

无。

#### WARNING（应当修，或写明不修的理由）

- **W1　数据库异常时，500 的日志会带出完整的 argon2id 密码哈希与昵称。** 位置：`apps/api/app/core/db/session.py:18`（`create_async_engine(settings.database_url, echo=False)` 没有 `hide_parameters=True`）与 `apps/api/app/core/problem.py:115-118`（未预期错误一律 `logger.exception("unhandled error")`，SQLAlchemy 的异常文本带 `[SQL: …] [parameters: …]`）。`log_redaction.py` 只认邮箱、JWT 形态的令牌与 `password=`、`code=`、`token=` 这类键值对，认不出 `$argon2id$…` 与 `'password_hash': '…'`，也认不出昵称。场景：注册请求在写入 `users` 时遇到数据库连接中断、超时等异常，得到 500，CloudWatch 里留下完整的密码哈希（可离线破解）与邮箱 @ 之前的部分。这与规格「接口日志不含凭据」、arch.md §4「日志不记录密码、令牌……完整请求体」与 prod.md BR-9 的意图不符；规格正文逐字列出的是密码、验证码、令牌、邮箱，而哈希不在其中，邮箱又被正则遮住了，所以按字面算没有违反，定为 WARNING 而不是 CRITICAL。**现有测试发现不了**：`test_接口日志不含凭据__*` 是先打一条人为构造的、含全部敏感值的探针日志来证明脱敏过滤器有效，再断言应用在正常与四种失败请求里没输出这些值——它们证明了过滤器与「应用没主动写这些值」，没有走过 500 与数据库异常这条路径；`test_接口错误格式__未预期的服务端错误_登录接口复核` 用 monkeypatch 抛一个普通异常，不带 SQL 参数。建议修法：`create_async_engine(…, hide_parameters=True)`（一行），并加一个集成测试——让写 `users` 的语句因数据库错误失败，断言捕获的日志里没有 `$argon2` 与昵称；可再在 `log_redaction.py` 里加一条 `\$argon2[a-z]*\$\S+` 的兜底。**处理结论：待 owner 决定**（见下方「进入 G3 前要 owner 决定的事」）。G2 要求 WARNING 已处理或写明理由，所以这一条要么修掉并复核，要么由 owner 写明不修的理由。

#### SUGGESTION（不阻塞）

- **S1　登录锁定的 429 会暴露邮箱已注册。** 规格「登录失败响应统一」要求「不泄露邮箱是否已注册」，但连续 5 次错误后，已注册的邮箱得到 429（`service.py:155-161`），未注册的邮箱永远是 401。这是 mysecretary 契约的行为，发码的 409 本来也暴露同一件事（design Risks 第三条已列），所以只是同一风险的又一个出口。建议在 design.md Risks 的「账号枚举」一条里补上锁定的 429，不改代码。
- **S2　argon2id 默认参数每次哈希占 64 MiB 内存，未登录请求也会触发。** `m=65536,t=3,p=4` 来自实际哈希串；`PasswordHasher.burn` 对未知邮箱同样哈希一次，线程池并发时内存叠加。design Risks 只写了 CPU。Fargate 规格由基础设施 change 定，建议把「每个任务至少为并发哈希数 ×64 MiB 加余量」写进那个 change 的 design，或给哈希加一个并发上限。
- **S3　来源限流每次请求都先跑一条无索引的 DELETE。** `ratelimit.py:76` 的 `purge_before` 按 `window_start` 过滤，而唯一的索引是 `(source_key, window_start)` 主键，所以是全表扫描。表里最多约一小时的行，百级用户下可以忽略；用户量或来源数变大时改成按概率清理或加 `window_start` 索引。另外，design D4 写「窗口结束超过 1 小时的行删除」，代码是「窗口起点早于 1 小时」（早约 60 秒，已在本文件「7. 未做与已知遗留」记过，无正确性影响）。
- **S4　SES 超时时线程不会被取消。** `ses.py:48-51` 用 `asyncio.wait_for(asyncio.to_thread(…))`，超时只让等待方放弃，线程里的发送可能稍后成功：用户得到 503，却可能收到一封库里没有记录的验证码邮件（再请求一次即可）。boto3 自己的 10 秒连接与读取超时限制了窗口，影响很小，只需在 D7 里记一句。
- **S5　「多个应用实例合计计数」场景用的是测试专用路由。** 场景写的是登录，`test_接口来源限流__多个应用实例合计计数` 用 `/probe/limited`；「该次请求没有触发密码校验与失败计数」这半句由 `test_接口来源限流__超出限额_登录接口复核`（真实登录路由，用计数的 `PasswordHasher.verify` 证明）覆盖，两个测试加起来覆盖了场景，没有缺口。

#### 对 apply 阶段证据的复核结论

- **重跑并一致**：`make check` 退出码与各子项数字、Scenario 覆盖（0 缺口）、种子文件哈希、依赖许可证、各条 `grep` 自查、`openspec validate --strict`。
- **补做了 apply 没做的**：`make e2e`（8 passed）、真实容器的完整冒烟、日志脱敏的反向复现（得到 W1）。
- **没有复核或本机做不到**：真实 AWS SES（不允许访问，只有 Stubber 覆盖）；`pip-audit` 与 `gitleaks`（本机没有，CI 的 `ci.yml` 每个 PR 跑）；18 条 Requirement 的测试我只逐行读了来源限流、日志脱敏、并发注册、登录限流复核四处，其余按「名字匹配 + 无断言扫描 + 235 个全通过」认定，不等于逐个断言都读过；plan.md 与实现的文件清单没有逐项对照（D13 已登记计划外的 `alembic/env.py` 与分层守卫测试）。
- **apply 的自述与实际相符**：没有发现 verification.md「Implementation Evidence」与重跑结果不一致的地方。

#### Final Assessment

**0 条 CRITICAL，1 条 WARNING（W1），5 条 SUGGESTION（S1–S5）。** 在已运行的检查里没有阻止归档的问题；未运行的检查是 `pip-audit`、`gitleaks`（CI 跑）与真实 SES。**G2 还没有满足**：W1 待处理或写明理由；「Human Acceptance」一节仍是空的（关键功能的人工验收）；关键代码的人工 review 还没做（文件清单见 `.superpowers/reports/add-account-auth-api-verify-report.md`）。

### 第 2 次：2026-12-19 22:13 +0800（`/openspec-verify-change add-account-auth-api`，补跑）

| 项 | 值 |
|---|---|
| 被验证的代码 | HEAD `78db98a`（W1 修复 `d50c895`，文档 `78db98a`）。第 1 次验证时的 HEAD 是 `08db2de`；`git diff --stat 08db2de HEAD` 只涉及 `apps/api/app/core/db/session.py`、`apps/api/app/core/log_redaction.py`、`tests/integration/test_auth_logging.py`、`tests/unit/test_log_redaction.py`，以及 design.md、tasks.md、verification.md（第 1 次小节）；specs、proposal、plan 没有变化 |
| 是否新上下文 | 是。由 Orca 另行分派的独立会话执行，没有参与 apply，也没有参与 W1 的修复；第 1 次报告与 W1 修复报告只当线索，下表的命令都由本会话亲自运行并读到输出 |
| 前置决定 | owner 2026-12-19：W1 在本 change 内修，S1 补 design Risks，S2 记到 tasks.md 的 Workflow follow-up，S3–S5 不改。该答复在 Orca 里，本会话看不到原文，以 design.md D14 与修复报告的记录为准 |
| 范围 | 重点是复核 W1 是否真的消除、S1 与 S2 的文字是否落地、修复本身有没有引入新问题；schema `team-sdd`，18 条 Requirement、64 个 Scenario、tasks 7 条照常复核（结论见下） |

#### 复核用的命令与结果

| 命令 | 结果 |
|---|---|
| `make check`（HEAD `78db98a`，Docker 环境变量由本仓库本地设置注入） | **退出码 0**（后台任务的退出状态）：`Contract check PASSED`；`All checks passed!`（ruff）；`95 files already formatted`；`Success: no issues found in 95 source files`（mypy strict）；`237 passed in 46.74s`（第 1 次是 235，多出的 2 条是 W1 的新测试）；前端 `Test Files 7 passed (7)`、`Tests 24 passed (24)`；`docker build` 为 `Successfully built 6d3b0f29e8ba`。输出里唯一的 warning 仍是本机环境变量 `UV_NATIVE_TLS` 已弃用 |
| `openspec validate add-account-auth-api --strict`；`.sdd/scripts/check.sh` | `Change 'add-account-auth-api' is valid`；`✓ 规格校验全部通过`（schema `team-sdd` 有效，`validate --all --strict` 2 passed，`validate --archived` 1 passed） |
| `openspec status` / `openspec instructions apply --json` | 5 个产物都是 done；`progress` 为 7/7，没有未勾选项；新增的 Workflow follow-up 是普通条目，没有被当成任务 |
| 自己写的单行脚本，重新解析 spec.md 的 `### Requirement:` 与 `#### Scenario:`，在 `apps/api/tests/**` 的 `def test_…` 里按「去掉标点与下划线后以 `<需求名><场景名>` 开头」匹配 | 18 条 Requirement、64 个 Scenario、214 个测试函数（第 1 次是 212，多出 W1 的 2 条），**缺口为 0** |
| **W1 真实容器复现**（第 1 次的场景，这次对着修复后的代码）：`POSTGRES_PORT=5545 API_PORT=8145 docker compose -p curryxu-verify2 --profile full up -d --wait`，用 `docker exec … grep` 先确认容器里的 `session.py` 有 `hide_parameters=True`、`log_redaction.py` 有 `_ARGON2_HASH_RE`；发码后用 psql 在 `users` 上加触发器，再用 curl 调 `POST /api/v1/auth/register`（密码 `S3cret-pass1`，邮箱 `zorblax@example.com`，昵称因此是 `zorblax`） | **(A) 触发器 `RAISE EXCEPTION`**：500，`application/problem+json`，响应体只有 `Internal server error`；日志里 `app.core.problem` 与 `uvicorn.error` 两条记录都带着数据库错误（`users-insert-blocked-by-verify2` 出现 2 次，是正向对照），SQL 文本后面是 `[SQL parameters hidden due to hide_parameters=True]`。**(B) 触发器在 INSERT 里 `pg_terminate_backend` 自己的连接**（第 1 次用的就是连接中断）：500；`terminating connection` 出现 2 次，隐藏标记累计 4 次。整份日志里 `argon2` 为 0、`S3cret-pass1` 为 0，`zorblax` 只在 dev-mail 块的 `To:` 一行（符合 D12(b)）。**(C) 临时 `CHECK (false) NOT VALID`**：得到 409 而不是 500（`register` 把 `IntegrityError` 一律映射成「该邮箱已注册」，既有行为），不走 500 的日志路径，所以数据库服务端那句 `Failing row contains (…)` 不会经这条路径进日志。**(D) 去掉约束后回归**：同一个验证码注册成功（前几次失败都回滚了，验证码没被消耗；响应里 `user` 仍只有 `avatarUrl`、`id`、`nickname`、`timezone`）、登录 200、错误密码 401；整份容器日志 70 行，`argon2`、`S3cret-pass1`、`Wr0ng-pass1`、`eyJ` 都是 0，验证码与昵称各 1 次，都在 dev-mail 块。收尾 `docker compose -p curryxu-verify2 --profile full down -v --remove-orphans`，`docker ps -a`、卷、网络都没有残留 |
| **变异检查**（改完即还原）：只去掉 `hide_parameters=True` 跑 `pytest tests/integration/test_auth_logging.py -k 数据库异常`；再同时去掉 `log_redaction.py` 里的 `_ARGON2_HASH_RE.sub` 跑两条新测试 | 只去掉引擎参数：集成测试失败，`AssertionError: Nickname leaked into the 500 log`，且日志里的哈希已被兜底遮成 `[hash]`（两层各自有效）。两处都去掉（等于修复前）：集成测试失败于 `AssertionError: Password hash leaked into the 500 log`，单元测试失败于 `assert '$argon2' not in …`，`2 failed`。用 Edit 还原后 `git status`、`git diff --stat` 都为空，`pytest tests/integration/test_auth_logging.py tests/unit/test_log_redaction.py` 为 `6 passed` |
| 兜底正则的误伤探测：对 `redact()` 喂 `price is $5, total $1,000`、`uses $argon2id for hashing`、`cost $argon2 only`、`INSERT ... VALUES ($1, $2, $3)`、几种形态的哈希 | 前四条原样不变，没有误伤；哈希被遮成 `[hash]`；`password=<哈希>` 被后面的键值脱敏接着遮成 `password=[redacted]`；Python 字典形态 `{'password_hash': '<哈希>', 'nickname': 'bob'}` 得到 `{'password_hash': '[hash] 'nickname': 'bob'}`；紧凑 JSON（无空格）`{"password_hash":"<哈希>","nickname":"bob"}` 得到 `{"password_hash":"[hash]`，哈希之后到下一个空白之前的内容一并被遮（`\S+` 的取舍，D14 的代价里已写，只多不漏） |
| `grep -rn "sqlalchemy.engine" apps/api/app apps/api/alembic docker-compose.yml scripts`；`Settings.log_level` 默认；`python -c` 查 `logging.getLogger("sqlalchemy").level` | 应用没有开启 SQLAlchemy 的引擎日志（grep 为空）；`LOG_LEVEL` 默认 `INFO`，但 SQLAlchemy 2.1.10 在 `sqlalchemy` logger 上设了显式级别 30（WARN），`sqlalchemy.engine` 的有效级别也是 30，不随根 logger 的 INFO 变化，所以正常请求不产生 SQL 与参数日志，`hide_parameters` 只改变异常文字。「若有人把 `sqlalchemy.engine` 调到 INFO，参数也会被隐藏」是 SQLAlchemy 文档的说法，本次没有实测 |
| `git ls-remote origin main`；`git merge-base HEAD origin/main`；`git rev-list --count HEAD..origin/main`；`git diff c1a796d HEAD --stat -- docs/baseline docs/sdd/sdd-standard.md` | 远端 main 是 `b9d4424`，正是本分支与 main 的合并基点，`HEAD..origin/main` 为 0，没有新提交需要合入；基线相对 `x-baseline-rev`（`c1a796d`）仍然只有 `22b562c` 对 arch.md 的 1 行改动，W1 的修复没有碰基线文件。本地 `main` 分支停在 `72f5cd4`，落后 `origin/main` 53 个提交（见 Final Assessment） |

#### Summary Scorecard

| Dimension | Status |
|---|---|
| Completeness | 7/7 tasks 勾选；18 条 ADDED Requirement、64 个 Scenario 全部有实现与同名自动化测试（重算，缺口 0）。没有 MODIFIED、REMOVED、RENAMED 条目 |
| Correctness | 18/18 Requirement、64/64 Scenario 覆盖，`make check` 通过（237 passed）；W1 在真实容器与变异检查两个角度都确认已消除；修复没有改变任何接口行为（注册、登录与错误响应在容器里照常） |
| Coherence | design D1–D14 都核对过，D14 与实现一致（引擎参数、`[hash]` 兜底、两条新测试、规格文字不改，四处都对得上）；Baseline Compliance 没有未批准的偏离（见下一节）；4 条 SUGGESTION |

#### CRITICAL（必须在归档前修）

无。

#### WARNING（应当修，或写明不修的理由）

无。第 1 次的 W1 **已消除**，证据见上表的真实容器复现与变异检查：
- 根因：引擎加了 `hide_parameters=True`（`apps/api/app/core/db/session.py:19`），数据库异常的文字不再带 `[parameters: …]`，哈希、昵称、验证码哈希、来源地址哈希等绑定参数都不再进日志；
- 兜底：`apps/api/app/core/log_redaction.py:14,36` 的 `\$argon2[a-z]*\$\S+` 把万一从别的路径进来的哈希遮成 `[hash]`；
- 守卫：集成测试 `test_接口日志不含凭据__数据库异常的500日志也不含密码哈希与昵称`（用触发器让写 `users` 的语句失败，有「数据库错误确实进了日志」的正向对照）与单元测试 `test_接口日志不含凭据__脱敏过滤器遮住argon2哈希`；变异检查证明两条测试各守一层，去掉修复就会失败。

#### SUGGESTION（不阻塞）

已落地：
- **S1（已落地）**：design.md Risks「账号枚举」一条补了登录锁定的 429（`design.md:157`），不改代码。
- **S2（已落地）**：tasks.md Workflow follow-up 补了「基础设施 change 定 Fargate 规格时按并发哈希数估内存或给哈希加并发上限」（`tasks.md:26`）。

仍然成立（owner 2026-12-19 决定不改，不再展开，原文见第 1 次）：
- **S3**　来源限流每次请求先跑一条无索引的 DELETE，清理边界比 D4 的字面早约 60 秒。
- **S4**　SES 超时只让等待方放弃，线程里的发送可能稍后成功。
- **S5**　「多个应用实例合计计数」场景由测试专用路由与真实登录路由两个测试合起来覆盖。

新增：
- **S6　D14 的「代价」没写 `hide_parameters` 的取舍。** D14 只记了兜底正则 `\S+` 会多脱敏，没记 `hide_parameters=True` 之后数据库异常的日志里不再有绑定参数的值。本次实测 500 日志仍保留异常类、数据库服务端的错误文字（含 `CONTEXT` 行）、带占位符的 SQL 文本与完整堆栈，足以定位是哪条语句、哪个触发器或约束出错，只是看不到具体是哪一行数据；日志里也没有请求 ID，没法把一条 500 对回某个请求（后者是既有情况，不是这次修复引入的）。建议在 design.md D14 的「代价」里补半句，让后来排障的人知道参数是有意隐藏的，需要时在本地复现，而不是为了排障把它改回去。不改代码。**处理结论：待 owner 决定。**

#### 对修复本身的新问题检查

- **`hide_parameters` 对其他日志的影响**：只作用于 SQLAlchemy 异常文字（与引擎的 INFO 日志）。应用不开引擎日志，所以其他日志不受影响。应用代码里没有读取异常的 `.params`、`.orig` 的地方（`grep` 为空；唯二的 `except IntegrityError` 在 `auth/service.py:109` 与 `legal/service.py:63`，只看异常类型），237 个测试全部通过。
- **对排障的影响**：见 S6。
- **兜底正则是否误伤**：没有误伤（见上表探测）；只会在紧凑 JSON 里多遮哈希之后的一段，不会漏；`\$argon2[a-z]*\$\S+` 没有嵌套量词，不存在回溯爆炸；没有被遮住的路径只剩日志调用的 `extra=` 里键名不在敏感名单的字段，应用代码里没有带 `extra=` 的日志调用（`grep` 对 `logger.…(…extra=` 为空；`problem.py`、`errors.py` 里的 `extra` 是错误响应的字段，不是日志），与第 1 次一致。
- **残余泄露路径**：数据库服务端的 `DETAIL: Failing row contains (…)` 会引用整行（含哈希与昵称），不受 `hide_parameters` 控制；本表结构没有 CHECK 约束，唯一的唯一约束违反被 `register` 映射成 409 且不记日志（上表 (C)），所以现在不可达。以后给 `users` 加 CHECK 或改变这段异常映射时要重新看一眼；兜底正则能遮住哈希，遮不住昵称。
- **新测试的副作用**：集成测试在共享的测试库里临时建触发器与函数，`finally` 里回滚并删除；全量 237 个测试通过说明没有污染别的测试。

#### 对第 1 次与 W1 修复报告的复核结论

- **一致**：`make check` 的各项数字（237 = 235 + 2）、Scenario 覆盖、W1 修复报告里的 RED/GREEN 与变异结论（本次独立重做并得到同样结果）、S1 与 S2 的落点。
- **本次没有做**：`make e2e`（本次修复没有碰骨架、compose 与前端；真实容器的回归只重走了与修复相关的路径：发码、注册、登录、错误密码，没有再走续期、退出、协议、锁定与来源限流）；真实 AWS SES；`pip-audit` 与 `gitleaks`（本机没有，CI 每个 PR 跑）。新增的两条测试我逐行读过，其余测试仍按「名字匹配 + 全部通过」认定，和第 1 次的限度相同。

#### Final Assessment

**0 条 CRITICAL，0 条 WARNING，4 条 SUGGESTION**（S3–S5 按 owner 决定不改，S6 新增；S1、S2 已落地）。W1 已消除，没有发现修复引入的功能问题。**G2 还差两件人工的事**：关键功能人工验收（本文件「Human Acceptance」仍是空的）与关键代码人工 review（W1 修复涉及的 `core/db/session.py`、`core/log_redaction.py` 与两条新测试要看；文件清单与阅读顺序见 `.superpowers/reports/add-account-auth-api-verify2-report.md`）。S6 由 owner 决定补或不补。

进入 G3 前：远端 `origin/main`（`b9d4424`）没有新提交需要合入；但本地 `main` 分支落后 `origin/main` 53 个提交，若选「本地合并」，要先把本地 `main` 快进到 `origin/main`，走 PR 则不受影响；归档会创建 `account` 能力（`openspec/specs/` 目前是空的），界面 change `add-account-registration-login` 的 delta 与本 change 的 Requirement 没有重名，但它共用 `account`，本 change 先归档；合并后基线修订号会变，下游 change 在 apply 前要对比 `x-baseline-rev`。

## Baseline Compliance
<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 | -->

> 第 1 次 verify（2026-12-19，被验证的代码为 `958b573`，HEAD `08db2de`）。基线修订：`x-baseline-rev` 为 `c1a796d`；`git diff c1a796d HEAD -- docs/baseline docs/sdd/sdd-standard.md` 只有 `22b562c` 对 arch.md §2 `make dev` 行的一行改动（基线维护人 curry 2026-12-18 已同意，design.md 已记录）。「证据」列的命令都由本次 verify 会话亲自运行。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | HEAD `08db2de` 上退出码 0（`235 passed`，ruff、mypy strict、前端检查、`docker build` 全过，契约检查 `PASSED`） | 满足 |
| arch.md §2 `make e2e`（不在绿灯里） | 退出码 0，`8 passed` | 无退化 |
| arch.md §2 `make dev` 行改写（基线维护人已同意） | `git diff 6c78728 HEAD -- docs/baseline/arch.md` 只有该行；内容与实现一致：`MAIL_BACKEND=console` 在 `scripts/dev.sh` 与 compose 的 `api` 服务里默认；生产加 console 由 `Settings` 校验拒绝（`config.py:40-44`，有测试）；真实容器里邮件块打印到 stderr | 满足 |
| arch.md §2 测试不得访问真实外部服务 | 自动测试只用 `FakeEmailSender` 与 botocore `Stubber`，数据库是 testcontainers 的 PostgreSQL 18.7 | 满足 |
| arch.md §3 模块分层与依赖方向 | 代码在 `core/auth`、`core/email`、`core/legal`；没有 `content` 或 `tools` 的反向依赖（本 change 没有这两个目录） | 满足 |
| arch.md §3 `services` 不依赖 FastAPI | `grep fastapi` 对 service、verification、tokens、passwords、keys、ratelimit、`legal/service.py`、`legal/repositories.py`、`email/*.py` 无输出 | 满足 |
| arch.md §3 `repositories` 是唯一发 SQL 的地方 | `test_layering__只有repositories发SQL`（AST 扫描）通过；`grep` 无字符串拼接 SQL | 满足 |
| arch.md §3 `routers` 不写业务规则、不访问数据库 | routers 里没有 `execute`、`text`；`legal/routers.py:48-58` 的依赖工厂 `get_legal_service` 在路由模块里实例化 repository（只装配，`auth` 的同类工厂在 `deps.py`），位置不统一 | 满足（装配位置不一致，记为 Minor，与「7. 未做与已知遗留」一致，不另列 SUGGESTION） |
| arch.md §3 接口约定：`/api/v1/`、problem+json、公开 GET 的 `Cache-Control` 与 `ETag`、登录态响应不可被共享缓存 | 真实容器：错误响应 `application/problem+json`；`/legal/version` 带 `public, max-age=300` 与 ETag；注册、登录、续期、`/users/me` 带 `no-store`；`openapi.json` 里没有 `422` | 满足 |
| arch.md §3 数据库约定与迁移 | 迁移 0002–0004 只新增表；`0001` 未改（`git diff` 为空）；`snake_case`、`timestamptz`、每表有 `created_at` 与 `updated_at`、UUID 主键、没有外键；`test_migrations__alembic_check无差异` 通过 | 满足 |
| arch.md §3 个人数据的强制规则（登记制）与 prod.md BR-8、AC-5 | `users`、`auth_verification_codes` 保存邮箱，导出与注销流程尚不存在，也未登记 | **偏离，已批准**（owner 2026-12-14，design.md Baseline Compliance 的 BR-8 一行）；实施没有扩大偏离；开放注册前须完成 `add-account-data-controls` |
| arch.md §4 ruff 与 mypy strict；领域异常；不吞异常、不裸 `except` | `make check` 全过；领域异常经 `problem.py` 转 problem+json。唯一的 `except Exception` 在 `legal/service.py:80`，是 D12(d) 登记的「启动时发布失败只记异常类型名、不抛出」，带 `noqa` | 满足（唯一的例外已在 D12(d) 登记） |
| arch.md §4 配置只来自环境变量；密钥不进代码与镜像 | `Settings` 的 `env_file=None`；`grep` 没有硬编码密钥；生产缺任何一把密钥由 `resolve_auth_keys` 拒绝启动，访问与刷新密钥相同也拒绝（有测试） | 满足 |
| arch.md §4 外部调用必须设置超时 | `ses.py`：`asyncio.wait_for` 10 秒，boto3 的连接与读取超时也是 10 秒；有 SES 超时测试（S4 记了一个无影响的细节） | 满足 |
| arch.md §4 argon2id；不在异步路径里做阻塞调用 | 哈希串以 `$argon2id$v=19$m=65536,t=3,p=4$` 开头；argon2 与 boto3 经 `asyncio.to_thread`；`email_validator` 用 `check_deliverability=False`（不做 DNS） | 满足（S2：内存占用要在基础设施 change 里考虑） |
| arch.md §4 日志：结构化 JSON、统一脱敏、不记录密码、令牌与完整请求体（BR-9） | 过滤器挂在 `setup_logging` 的 JSON handler 上（`test_logging__脱敏过滤器挂在JSON_handler上`）；真实容器日志 46 行没有密码、令牌与邮箱（邮箱只在 dev-mail 块）；**但 500 与数据库异常的日志会带出完整的 argon2id 哈希与昵称** | **部分满足，见 W1**：哈希不在规格逐字列出的四类里，不算违反规格，但与 arch.md §4 与 BR-9 的意图不符；待 owner 决定修或写明理由 |
| arch.md §4 禁止项：`print`、字符串拼接 SQL | `grep "print("` 与 `text(f"` 都无输出；`pyproject.toml` 的 ruff `select` 含 `T20`（禁 print）与 `S608`（禁字符串拼接 SQL），`make check` 的 ruff 通过 | 满足 |
| arch.md §5 测试分层、可追溯、不 mock 数据库、权限与隔离必测 | 集成测试连真实 PostgreSQL；64 个 Scenario 全有同名测试（脚本重算，缺口 0）；「用户 A 读不到用户 B」由 `test_当前用户接口__读取自己的资料` 覆盖；唯一的 monkeypatch 是模拟故障（登录 500）与计数 `verify` 的调用次数 | 满足 |
| arch.md §7 账号：注册、登录、发码限流；邮箱验证后才可用；argon2id | `send_code`、`register`、`login` 带来源限流（真实容器里第 11 次得 429，转发头伪造无效）；注册必须有验证码 | 满足 |
| arch.md §7「会话用 Cookie」 | 后端用 Bearer 令牌，浏览器端 Cookie 会话留给界面 change | **偏离，已批准**（owner 2026-12-14，design.md D2）；实施没有扩大偏离 |
| arch.md §7 CORS 只允许本站域名 | 后端不开放 CORS（`grep CORSMiddleware` 无输出） | 满足 |
| arch.md §7 新增依赖要说明用途、许可证与体积 | 本文件「5. 新增依赖」；许可证按安装后的包元数据复核一致 | 满足 |
| arch.md §8 可观测性 | JSON 日志；`/healthz` 由 `test_healthz.py` 覆盖（在 235 个里通过），`/readyz` 由真实容器的 healthcheck 验证（`curryxu-verify-api-1 Healthy`），`make e2e` 通过 | 满足 |
| arch.md §9 工具链排除目录 | 本 change 没有改 tsconfig、runner、lint、格式化配置（`git diff --stat` 没有这些文件） | 不涉及 |
| prod.md BR-5、BR-6、BR-7、BR-9、BR-10、BR-11、BR-12 | 协议 HTML 原样返回、不渲染；`/users/me` 与同意接口缺令牌 401；`/users/me` 只返回自己的资料；来源地址只存 HMAC（`test_auth_rate_limits__不存来源地址原文`）；SES 经官方 SDK、失败 503 且不占额度；发码冷却、每小时上限与来源限流有测试 | 满足（BR-9 的日志一项见 W1） |
| docs/baseline/design.md 设计基线 | 本 change 没有界面；`apps/web` 里只有 `make api-client` 生成的客户端，由契约检查保证与后端一致 | 不适用 |
| **有无未批准的偏离** | 偏离只有两处，都已由 owner 批准（BR-8 登记制、Cookie 会话），实施没有扩大 | **没有未批准的偏离** |

> 第 2 次 verify（2026-12-19 22:13，HEAD `78db98a`）。基线修订不变：`git log --oneline c1a796d..HEAD -- docs/baseline docs/sdd/sdd-standard.md` 仍然只有 `22b562c`（arch.md §2 `make dev` 行，基线维护人 2026-12-18 已同意）；W1 的修复没有碰基线文件。下表只列第 2 次有变化或需要重新核对的条款，其中前两行**取代第 1 次里标了 W1 的两行**；其余条款的结论与第 1 次相同（修复只动了 4 个代码文件与 design.md、tasks.md，没有触及对应代码，`make check` 在 `78db98a` 上重新通过）。「证据」列的命令都由第 2 次 verify 会话亲自运行。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §4 日志：结构化 JSON、统一脱敏、不记录密码、令牌与完整请求体（BR-9） | 真实容器里让写 `users` 的 INSERT 失败（触发器报错、连接被中途终止两种），500 日志（`app.core.problem` 与 `uvicorn.error` 两条记录）不含 `$argon2`、密码与昵称，SQL 文本后是 `[SQL parameters hidden due to hide_parameters=True]`；整份 70 行日志里 `argon2`、`S3cret-pass1`、`Wr0ng-pass1`、`eyJ` 都是 0，邮箱、昵称与验证码只在 dev-mail 块；去掉修复后两条新测试失败（变异检查）。W1 的两个根因（引擎参数、哈希认不出）都已关闭，数据库服务端的 `Failing row contains` 当前不可达（见第 2 次小节的「残余泄露路径」） | **满足**（第 1 次为「部分满足，见 W1」，已关闭） |
| prod.md BR-9（日志不含凭据） | 同上一行 | **满足**（第 1 次备注「BR-9 的日志一项见 W1」，已关闭） |
| arch.md §2 绿灯 = `make check` | HEAD `78db98a` 上退出码 0：`237 passed`、ruff、mypy strict（95 个文件）、前端 `24 passed`、契约检查 `PASSED`、`docker build` 全过 | 满足 |
| arch.md §5 测试分层、不 mock 数据库、可追溯 | 新集成测试连真实 PostgreSQL，用触发器制造失败，不 mock；有「数据库错误确实进了日志」的正向对照；Scenario 覆盖重算仍是 18 条 Requirement、64 个 Scenario、缺口 0（新增 2 条是守卫测试，不对应新 Scenario，规格文字按 D14 不改） | 满足 |
| arch.md §3 `repositories` 是唯一发 SQL 的地方 | `test_layering__只有repositories发SQL` 在 237 个里通过；新测试里的 DDL（`CREATE FUNCTION`、`CREATE TRIGGER`）在 `tests/`，不在 `app/` | 满足 |
| arch.md §4 ruff 与 mypy strict；禁止项 | `make check` 通过；修复没有新增 `print` 或字符串拼接 SQL | 满足 |
| design.md 的决定登记（SDD 规则 9） | D14 写进 design.md Decisions，来源「人确认（owner 2026-12-19）+ Agent 自定（兜底脱敏的写法、触发器、不改规格文字）」，并写了备选与代价（S6：代价里还缺 `hide_parameters` 的取舍） | 满足 |
| **有无未批准的偏离** | 偏离仍然只有两处（BR-8 登记制、Cookie 会话），都已由 owner 批准；D14 是向 arch.md §4 与 BR-9 意图靠拢的补强，不是偏离 | **没有未批准的偏离** |

## Human Acceptance
<!-- 关键功能必填：验收人、时间、步骤、结论 -->

| 项 | 值 |
|---|---|
| 验收人 | owner（curryxu） |
| 代码 review 人 | owner（curryxu） |
| 时间 | 2026-12-19 |
| 被验收的代码 | HEAD `0564630`（第 2 次 verify 之后；W1 修复 `d50c895` 已包含） |
| 步骤 | 关键功能人工验收的建议步骤见 `.superpowers/reports/add-account-auth-api-verify-report.md` 的「关键功能人工验收」；关键代码 review 的文件清单与阅读顺序见 `.superpowers/reports/add-account-auth-api-verify2-report.md` 的「G2 还差什么」（W1 涉及的文件已标【W1】） |
| 结论 | **关键功能人工验收与关键代码 review 均通过** |
| 依据 | owner 2026-12-19 在 Orca item 1 上的答复：「人工验收和关键代码 review 的结论是? → 都通过，进 G3（归档、push、开 PR）」。原话在 Orca 里，本文件只记录这条答复与结论，没有逐步骤的验收截图或日志 |
| 同时确认 | S6（D14 补 `hide_parameters` 的取舍）：owner 同日答复「补」，已落在 design.md D14 的「代价」（提交 `docs(spec): design.md D14 的代价补 hide_parameters 的排障取舍（S6）`） |
