# Verification: remove-account-auth-api

## Implementation Evidence

- 时间：2026-12-21
- 被验证的提交：`53a3b0e`（Task 9 的提交，Task 1–9 全部完成；之后只有 tasks.md 的勾选与本文件，不影响代码）
- 分支：`feature/remove-account-auth-api`，基线 `x-baseline-rev: 0106cd1`；G1 批准提交 `04e709f`（owner 2026-12-21 批准 D1–D14、arch.md v1.1 的 12 项修订、D5 与 D13 两处例外）
- 执行方式：superpowers:subagent-driven-development，每个 Task 由独立实现子 Agent 先红后绿（纯删除、依赖、文档类 Task 按 plan 写明的 TDD 例外，用替代验证），每个 Task 另有独立评审子 Agent 的 spec 与质量评审，全部通过；最后一次整分支评审（Ready to merge: Yes，无 Critical / Important）。子 Agent 的自述不作为证据，以下命令均由控制端在当前树上亲自运行。

### 提交

| Task | tasks.md | 提交 |
|---|---|---|
| 1 下线账号路由与应用接线 | 1.1、1.2 | `82a6abf refactor(api): take the account routes offline and pin the 404 contract` |
| 2 重新生成契约与客户端 | 1.3 | `8a70a1d refactor(api): regenerate the contract and client without account operations` |
| 3 删除账号、协议、邮件、时钟模块 | 2.1 | `bc9e601 refactor(api): remove the account, legal, email and clock modules` |
| 4 迁移 0005 与删除模型 | 2.2 | `95443e4 feat(api): drop the account tables with migration 0005 and remove their models` |
| 5 缩减配置 | 3.1 | `3287759 refactor(api): trim settings to the fields the skeleton uses` |
| 6 清理 compose 与 dev 脚本 | 3.2 | `6102003 chore(api): drop the mail backend variable from compose and the dev script` |
| 7 删除 4 个依赖 | 3.3 | `2b22d00 chore(api): remove boto3, email-validator, argon2-cffi and pyjwt` |
| 8 修订 arch.md 到 v1.1 | 4.1 | `480f2af docs(baseline): record that accounts and auth now come from the secretary service` |
| 9 Purpose 与文档核对 | 4.2、4.3 | `53a3b0e docs(spec): rewrite the account purpose for the shared secretary account` |
| 10 全量验证 | 5.1 | 无代码改动；本文件 |

### 命令与结果（在 `53a3b0e` 的树上，工作区除 tasks.md 勾选外干净）

| 命令 | 结果 |
|---|---|
| `make check`（不加环境变量前缀） | 退出码 0。依次：`api-contract` 通过（`Contract check PASSED: artifacts are up to date.`）；ruff check `All checks passed!`、ruff format --check 通过；eslint、prettier 通过；mypy `Success: no issues found in 48 source files`；`tsc --noEmit` 通过；后端 pytest `77 passed in 22.78s`；前端 vitest `Test Files 50 passed (50)`、`Tests 422 passed (422)`；`pnpm --dir apps/web build` 成功；`docker build -t curryxu-api:local apps/api` 成功（`Successfully tagged curryxu-api:local`） |
| `make e2e`（不加环境变量前缀，没有端口冲突） | 退出码 0。Playwright `119 passed (44.2s)`，含 `compose栈__readyz返回200`、`compose栈__能读到API容器的输出`；随后 `tearing down compose stack` |
| `make api-client`，随后 `git status --short` | 生成物没有任何变化（只剩 tasks.md 的勾选） |
| `make api-contract` | `==> Contract check PASSED: artifacts are up to date.` |
| `openspec validate remove-account-auth-api --strict` | `Change 'remove-account-auth-api' is valid` |
| `.sdd/scripts/check.sh` | schema、`validate --all --strict`（4 项）、`validate --archived`（4 项）全部通过，末行 `✓ 规格校验全部通过` |
| 后端 pytest 数量变化（仅供参考） | 实施前 237（控制端亲自运行）；之后各 Task 的 150、80、83、78、77 来自子 Agent 报告，最终的 77 已由上面 `make check` 复现 |

### Scenario → 测试覆盖

| Requirement / Scenario | 层 | 测试 |
|---|---|---|
| 博客后端不提供账号接口 / 已删除的账号接口都返回 404 | 后端集成（真实 PostgreSQL） | `tests/integration/test_account_removed.py::test_博客后端不提供账号接口__已删除的账号接口都返回404` |
| 博客后端不提供账号接口 / 接口契约里只剩探针 | 后端单元 + 产物检查 | `tests/unit/test_openapi.py::test_博客后端不提供账号接口__接口契约里只剩探针`；`make api-contract` |
| 博客后端不提供账号接口 / 探针不受影响 | 后端集成 + 单元（既有，未改） | `tests/integration/test_readyz.py`、`tests/unit/test_healthz.py` |
| 博客数据库不保存账号数据 / 新库升级后没有账号表 | 后端集成（迁移） | `tests/integration/test_migrations.py::test_博客数据库不保存账号数据__新库升级后没有账号表` |
| 博客数据库不保存账号数据 / 旧库升级后账号表被删除 | 后端集成（迁移） | `tests/integration/test_migrations.py::test_博客数据库不保存账号数据__旧库升级后账号表被删除` |
| 补充（非 Scenario） | 迁移回滚往返 | `test_migrations.py::test_迁移0005__回滚往返`；既有 `test_migrations__alembic_check无差异` 仍通过 |
| 补充 | 配置 | `tests/unit/test_config.py::test_settings__忽略已删除的账号环境变量` |
| 补充 | 通用错误响应 | `tests/unit/test_openapi.py::test_openapi__problem_responses声明problem加json且无422` |
| 补充 | compose 与脚本 | `tests/unit/test_compose_consistency.py::test_compose与dev脚本__不含MAIL_BACKEND` |

各新增测试的先红后绿证据（命令、失败输出、预期失败原因）在各 Task 的实现报告里，对应 `.superpowers/sdd/plan/task-N-report.md`（工作区草稿，未入库）；这些是子 Agent 的自述，由各 Task 的独立评审子 Agent 对照 diff 核对过，控制端没有逐条重放 RED 步骤，不把它们当作本节的直接证据。

### 基线自检（对照 design.md 的 Baseline Compliance 表）

| 基线条款 | 检查 | 结果 |
|---|---|---|
| arch.md §3 迁移：已应用的迁移文件不得修改 | `git diff --stat 010fa1b HEAD -- apps/api/alembic` | 只新增 `20261221_0005_drop_account_tables.py`（132 行），0001–0004 未动 |
| arch.md §3 迁移：分两次发布（**偏离**） | design.md D5 | 一次发布删表；4 张表从未部署；owner 2026-12-21 已批准；回滚 `alembic downgrade 0004` 由 `test_迁移0005__回滚往返` 证明 |
| arch.md §3 接口约定：problem+json 不变 | `test_error_format.py` 全部保留并通过 | 通过（含在 77 passed） |
| arch.md §4 ruff、mypy strict、配置来自环境变量 | `make check` 的 lint 与 typecheck 阶段 | 通过；`Settings` 只剩 3 个字段，遗留变量被忽略有单元测试 |
| arch.md §4 依赖要锁版本 | `git diff --numstat 010fa1b HEAD -- apps/api/uv.lock apps/api/pyproject.toml` | `0 8 pyproject.toml`、`0 198 uv.lock`：只有删除；`docker build` 成功 |
| arch.md §4 argon2id 条款、§7 账号条等 12 项修订 | `grep -nE "argon2\|MAIL_BACKEND" docs/baseline/arch.md` 无输出；`grep -n "v1.1" docs/baseline/arch.md` 命中文件头一行；Task 8 的独立评审逐条核对 12 行 | 通过 |
| arch.md §5 不 mock 数据库、可追溯 | 迁移与 404 测试连真实 PostgreSQL；测试名含 Requirement / Scenario 名 | 通过 |
| arch.md §8 发布：PR 过 `make check` | 本表第一行 | 通过 |
| D14 不改 `apps/web` 源码、`.gitleaks.toml`、CI、`Dockerfile`、其他基线 | `git diff --stat 010fa1b HEAD -- apps/web` 只有 `lib/api-client/` 下 3 个生成文件；对 `.gitleaks.toml`、`.github`、`apps/api/Dockerfile`、`README.md`、`docs/baseline/{README,prod,design}.md` 的 diff 为空 | 通过 |
| prod.md AC-2、AC-5 等 | 本 change 不新增需要登录的功能与个人数据 | 不适用，理由见 design.md |

### 控制端做的裁决（Rulings）与遗留 Minor

- Ruling：主规格 Purpose 的内层引号用「我的秘书」，不用 D13 里为避免嵌套而写的『我的秘书』——与 plan Task 9 和主规格其余文字一致；写错的代价是 Purpose 里一对括号的样式。
- Ruling：plan Task 9 与 tasks.md 4.3 的 grep 预期漏列了 `tests/integration/test_account_removed.py`（它合法地含 `/api/v1/auth/...` 路径）；按实际命中判定，未改 plan / tasks 文字。代价：产物里一处预期清单不全。
- Ruling：整分支评审提出 5 条 Minor，全部不修（`test_openapi.py` 新用例没复用 `_make_app_no_db`；`test_migrations.py` 一处断言与 `sorted()` 消息不对称、一处冗余列表推导、一处裸 `assert`；`config.py` 里多余的 `from __future__ import annotations`）。理由：均无行为影响，修改会让已通过的 `make check` / `make e2e` 证据对应不上最终提交，需要整套重跑。代价：留下 5 处测试与风格上的小瑕疵，日后可顺手处理。
- 记录：Task 7 实现报告里关于 tzdata 的说法有误（它仍留在锁文件里，psycopg 在 win32 上需要），代码与锁文件本身正确。
- 记录：arch.md 清单第 12 项的三条遗留事项标题用了与文件既有风格一致的粗体，而非 design.md 表里的反引号；第 9 项给代码类词加了反引号，措辞无变化。

## OpenSpec Verify

<!-- 每次运行 /openspec-verify-change 追加一个小节：时间、commit、是否新上下文、CRITICAL / WARNING / SUGGESTION 逐条与处理结论 -->

### 第 1 次 verify

- 时间：2026-12-21
- 被验证的 commit：`ebaf0ff`（分支 `feature/remove-account-auth-api`，验证开始时工作区干净）
- 是否新上下文：是。验证者没有参与规划与实现，只读 apply 报告、artifacts、代码与命令输出。
- 分支与主干：`git fetch origin` 后 `origin/main` = `010fa1b`，`git merge-base --is-ancestor origin/main HEAD` 退出码 0，本分支包含最新 `origin/main`。`x-baseline-rev` `0106cd1` 之后，`docs/` 下只有 `arch.md` 变化（本 change 的修订）。
- **结论：CRITICAL 0，WARNING 0，SUGGESTION 5。**

| Dimension | Status |
|---|---|
| Completeness | 12/12 tasks 已勾选；2 条 ADDED 需求；spec 增量只有 ADDED 与 REMOVED，没有 MODIFIED、RENAMED |
| Correctness | 2/2 条 ADDED 需求有实现与测试，5/5 个 Scenario 有自动化测试；18 条 REMOVED 均确认行为已不存在（其中「接口错误格式」「接口日志不含凭据」的通用部分按 D2、D3 有意保留） |
| Coherence | D1–D14 全部被遵循（D13 仅引号样式有出入，见 S2）；代码模式与项目一致 |

#### 本次亲自重跑的命令（在 `ebaf0ff` 的树上，没有加环境变量前缀）

| 命令 | 结果 |
|---|---|
| `make check` | 退出码 0。`api-contract` PASSED；ruff `All checks passed!`、`48 files already formatted`；eslint、prettier 通过；mypy `Success: no issues found in 48 source files`；`tsc --noEmit` 通过；pytest `77 passed in 29.94s`；vitest `Test Files 50 passed (50)`、`Tests 422 passed (422)`；`pnpm build` 成功；`docker build` `Successfully tagged curryxu-api:local` |
| `make e2e` | 退出码 0（没有端口冲突，不需要 `POSTGRES_PORT`）。`119 passed (1.9m)`，含 `compose栈__readyz返回200`、`compose栈__能读到API容器的输出`；随后 compose 栈已拆除 |
| `make api-client`，随后 `git status --short` | 无输出，生成物没有变化 |
| `make api-contract` | `==> Contract check PASSED: artifacts are up to date.` |
| `openspec validate remove-account-auth-api --strict` | `Change 'remove-account-auth-api' is valid` |
| `.sdd/scripts/check.sh` | schema 有效；`validate --all --strict` 4 项通过；`validate --archived` 4 项通过；末行 `✓ 规格校验全部通过` |

#### 迁移 0005 的独立核对（用临时 `postgres:18.7` 容器，与测试里的 testcontainers 无关；验证后已停止）

| 场景 | 命令与结果 |
|---|---|
| 空库从头升级 | `alembic upgrade head` 依次执行 0001→0005；`pg_tables` 只有 `alembic_version`，版本 `0005` |
| 旧库有数据时升级 | 先 `upgrade 0004`，四张账号表各插入 1 行（计数 1、1、1、1），再 `upgrade head` 无报错；只剩 `alembic_version`，版本 `0005` |
| 回滚后结构与 0004 一致 | 参照库（直接升到 0004）与往返库（升到 head 再 `downgrade 0004`）的列、索引、约束指纹相同：都是 79 项，md5 同为 `d46f18623714015ba1d5745bcc248586` |
| 回滚到底 | 往返库继续 `downgrade base`，0004→0003→0002→0001→空，无报错 |
| 模型与迁移无差异 | 对空库升级后的库运行 `alembic check`：`No new upgrade operations detected.` |

#### Spec Coverage：REMOVED（逐条对照主规格 `openspec/specs/account/spec.md` 里的原需求，搜索它的行为是否仍在）

| 被删需求 | 行为已不存在的证据 |
|---|---|
| 发送验证码接口 | `POST /api/v1/auth/email/send-code` 在 `test_account_removed.py` 里返回 404；`apps/api/app` 没有 `core/auth`、`core/email`；`openapi.json` 的 paths 只有 `/healthz`、`/readyz` |
| 验证码发送频率限制 | `auth_verification_codes` 表由 0005 删除（旧库升级核对）；代码里没有发送冷却与小时限额 |
| 验证码邮件发送失败 | `core/email` 与 `boto3` 已删；`grep` 找不到 `ses`、`MAIL_BACKEND`、`SES_` 的实现 |
| 验证码校验规则 | 没有验证码签发与校验代码，表已删 |
| 注册接口 | `POST /api/v1/auth/register` 返回 404；`users` 表已删 |
| 密码规则 | 没有接收密码的接口或模型 |
| 密码存储 | `argon2-cffi` 已从 `pyproject.toml` 与 `uv.lock` 删除；`users.password_hash` 随表删除。`log_redaction.py` 里留着的 argon2 哈希脱敏只是日志过滤，见 S1 与 D2 |
| 登录接口 | `POST /api/v1/auth/login` 返回 404 |
| 登录失败响应统一 | 登录代码已删 |
| 登录失败锁定 | `users.failed_login_count`、`locked_until` 随表删除 |
| 令牌与续期接口 | `POST /api/v1/auth/refresh` 返回 404；`pyjwt` 与 `jwt_*` 配置已删，`Settings` 只剩 3 个字段 |
| 退出接口 | `POST /api/v1/auth/logout` 返回 404 |
| 当前用户接口 | `GET /api/v1/users/me` 返回 404 |
| 协议文档接口 | `GET /api/v1/legal/terms`、`/privacy`、`/version` 返回 404；`legal_documents` 表与种子 HTML 已删 |
| 协议同意接口 | `POST /api/v1/legal/agree` 返回 404；`users.terms_version`、`terms_agreed_at` 随表删除 |
| 接口来源限流 | `auth_rate_limits` 表已删；`trusted_proxy_hops` 配置与来源地址解析代码已删（`grep -rnEi "trusted_proxy|X-Forwarded" apps/api/app` 无命中；`apps/api/tests` 里只剩 `test_config.py` 的遗留变量断言） |
| 接口错误格式 | 账号接口演示的场景已不存在；`errors.py`、`problem.py` 与 `test_error_format.py` 按 D2、D3 有意保留（通用约定，arch.md §3 约束），不是「仍在实现被删需求」 |
| 接口日志不含凭据 | 认证接口已删；`log_redaction.py` 与 `test_log_redaction.py` 按 D2、D3 有意保留（arch.md §4 约束） |

#### Spec Coverage / Correctness：ADDED

| 需求与 Scenario | 实现与测试 | 结论 |
|---|---|---|
| 博客后端不提供账号接口 / 已删除的账号接口都返回 404 | `app/router.py` 只有空的 `api_v1`；`test_account_removed.py` 对 10 个方法与路径逐个断言 404，另断言 `application/problem+json`（比场景更严） | 覆盖 |
| 博客后端不提供账号接口 / 接口契约里只剩探针 | `test_openapi.py::test_博客后端不提供账号接口__接口契约里只剩探针`；已提交的 `openapi.json` 只有 `healthz`、`readyz`；`make api-contract` 通过 | 覆盖 |
| 博客后端不提供账号接口 / 探针不受影响 | `test_healthz.py`（200、`{"status":"ok"}`、`no-store`）与 `test_readyz.py`（200、`ok`、`no-store`）；`make e2e` 的 compose 冒烟用例 | 覆盖 |
| 博客数据库不保存账号数据 / 新库升级后没有账号表 | `test_migrations.py::..新库升级后没有账号表`；我另用独立容器复现 | 覆盖 |
| 博客数据库不保存账号数据 / 旧库升级后账号表被删除 | `test_migrations.py::..旧库升级后账号表被删除`（升到 0004，四表各插一行，再升到 head）；我另用独立容器复现 | 覆盖 |

#### Design Adherence

D1、D2、D3（通用部分与测试保留）、D4（5 个场景各有测试，名称与 design.md 的 Test Strategy 一致）、D5（只新增 0005，`git diff --stat 010fa1b HEAD -- apps/api/alembic` 只有新增文件；`downgrade` 与 0002–0004 定义逐列一致）、D6（`pyproject.toml` `0 8`、`uv.lock` `0 198`，只有删除行）、D7（`Settings` 3 个字段，遗留变量被忽略有单元测试）、D8、D9（`router.py` 空 `api_v1`、`models.py` 只留 `Base`、lifespan 只建与释放会话工厂）、D10、D11、D12（对照 12 项逐条核对 `git diff 010fa1b HEAD -- docs/baseline/arch.md`，措辞与清单一致，第 9 项加了反引号、第 12 项标题用粗体，已在上面「记录」中说明）、D14（`apps/web` 只有 `lib/api-client/` 下 3 个生成文件变化；`.gitleaks.toml`、`.github/`、`Dockerfile`、其余基线文件无变化）。站点登录注册不受影响：`apps/web/src` 里生成客户端只被 `api-client.test.ts` 与 `boundaries.test.ts` 提到，认证全部走手写的 `lib/auth-api/`，经 `AUTH_API_BASE_URL` 调「我的秘书」；`docker-compose.yml`、`scripts/dev.sh` 不设置 `AUTH_API_BASE_URL`；`make e2e` 的 119 个用例（含登录、注册、会话、协议页）全部通过。

#### 问题清单

**CRITICAL：0。**

**WARNING：0。**

**SUGGESTION：5。**

| # | 问题 | 处理结论 |
|---|---|---|
| S1 | 保留的测试仍以被 REMOVED 的需求命名：`test_error_format.py` 5 个 `test_接口错误格式__*`，`test_log_redaction.py` 2 个 `test_接口日志不含凭据__*`。归档后主规格里没有这两条需求，arch.md §5「测试名含 Requirement 名」的追溯会指向不存在的需求。 | 不修。D2 明确写了「测试名不改」，且 REMOVED 的 Migration 已写明改由 arch.md §3、§4 约束。建议下一个动到这两个文件的 change 顺手改名。 |
| S2 | tasks.md 4.2 与 D13 要求 Purpose「逐字一致」，D13 内层引号是『我的秘书』，主规格 Purpose 用「我的秘书」。 | 不修。apply 的 Ruling 已记录，与主规格其余文字一致；仅引号样式不同。 |
| S3 | `test_迁移0005__回滚往返` 只断言四张表存在且为空，不断言列、索引与 0004 一致；D5 写的是「结构与 0004 完成时相同」。 | 不修。本次已用结构指纹人工核对（79 项、md5 一致），结论成立；若日后再写回滚测试，可以加结构比对。 |
| S4 | plan Task 9 与 tasks.md 4.3 的 grep 预期漏列了 `test_account_removed.py`（它合法地含 `/api/v1/auth/` 路径）。 | 不修。apply 的 Ruling 已记录，按实际命中判定。 |
| S5 | arch.md §3「前端」第一条写「所有后端调用经 `lib/` 里**生成的**接口客户端」，v1.1 的 §7 又写「认证客户端是手写的（`apps/web/src/lib/auth-api/`），不是生成的接口客户端」。二者并存，§3 没标例外。v1.0 时站点的认证客户端就是手写的，不是本 change 引入。 | 已处理：owner 2026-12-21 答复「补」，提交 `1a8c987` 在 arch.md §3 该条后补了「认证客户端（`lib/auth-api/`，调用「我的秘书」账号服务）除外，它是手写的，见 §7」，design.md 基线修订清单同步为第 13 项。 |

#### 对 apply 报告里 5 条 Minor 的看法

| Minor | 看法 |
|---|---|
| `test_openapi.py` 新用例没复用 `_make_app_no_db` | 不修。两处各重复 3 行 `Settings(...)`，无行为影响。 |
| `test_migrations.py` 断言与 `sorted()` 消息不对称 | 不修。列表只有 1 个元素时等价，只影响失败时的措辞。 |
| `test_migrations.py` 一处冗余列表推导（`tbl in [row for row in _list_tables(...)]`） | 不修。它还在循环里重复建连查询，但只多几次毫秒级往返。若要清，与上一条一起改，只需重跑 `make check`（e2e 不跑后端测试）。 |
| `test_migrations.py` 一处裸 `assert len(rows) == 1` | 不修。失败时 pytest 仍会打印 `rows`。 |
| `config.py` 多余的 `from __future__ import annotations` | 不修。它原本为 `-> Settings` 的前向引用而加，现在不需要，但仓库的其他后端模块都以它开头，保留反而一致；改它会改动镜像内容，要连 e2e 一起重跑。 |

#### 本次没有验证的

- 各 Task 的「先红」没有逐条重放：只读了实现报告（`.superpowers/sdd/plan/task-N-report.md`，子 Agent 自述，不作为证据）并对照 diff 推断红是合理的（路由与表、字段在删除之前都存在）。绿灯由上面亲自重跑的命令证明。
- 本地工作区里 `apps/api/app/core/{auth,email,legal}/__pycache__/` 还留着旧的 `.pyc`，它们被 gitignore，git 没有跟踪任何文件，新克隆不会有；Python 不会从没有源码的 `__pycache__` 导入，不影响测试结论。

**最终评估：0 个 CRITICAL，0 个 WARNING，5 个 SUGGESTION。verify 技能定义的检查都已运行（先红重放不在其内，见上）。没有阻止 G2 的问题；G2 还差下面「Human Acceptance」的人工验收与关键代码 review。**

## Baseline Compliance

<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 | -->

第 1 次 verify（2026-12-21，commit `ebaf0ff`，新上下文）。适用基线：`docs/baseline/arch.md`（代码规范、测试、数据库、安全）；`docs/baseline/prod.md` 只核对 AC 与 BR；`docs/baseline/design.md` 不适用（本 change 没有界面）。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 绿灯：`make check`、`make e2e` | 亲自重跑，退出码都是 0（pytest 77、vitest 422、Playwright 119）；`make api-contract` 通过 | 符合 |
| arch.md §2 接口契约一致性检查 | `make api-client` 后 `git status --short` 无输出；`make check` 内的 `api-contract` PASSED | 符合 |
| arch.md §3 迁移用 Alembic，已应用的迁移不得修改 | `git diff --stat 010fa1b HEAD -- apps/api/alembic` 只有新增 `20261221_0005_drop_account_tables.py` | 符合 |
| arch.md §3 迁移分两次发布，破坏性迁移须在 design.md 获批并注明回滚方式 | 偏离已写入 design.md D5 与 Baseline Compliance，G1 提交 `04e709f` 记录 owner 2026-12-21 批准；回滚方式写在 Migration Plan，并由 `test_迁移0005__回滚往返` 与本次独立容器核对（回滚结构指纹与 0004 相同、可降到 base） | 偏离已获批准，无未批准的偏离 |
| arch.md §3 接口约定：problem+json、OpenAPI 为契约、破坏性变更写明迁移方式 | `test_error_format.py`、`test_openapi.py` 通过；契约少 10 个接口，design.md Migration Plan 写明无调用方 | 符合 |
| arch.md §3 分层：`core` 不依赖 `content`、`tools`；routers 里不直接访问数据库 | `test_layering.py` 通过，放行项只剩 `core/db/health.py` | 符合 |
| arch.md §3 个人数据：保存个人数据的表要有 `user_id` | 本 change 删除保存个人数据的 `users` 表，不新增任何表 | 符合（更少个人数据） |
| arch.md §4 Python：ruff、mypy strict、配置只来自环境变量 | `make check` 的 lint 与 typecheck 通过；`Settings` 3 个字段，`env_file=None`，遗留变量被忽略有单元测试 | 符合 |
| arch.md §4 日志脱敏、不记录密码与令牌 | `log_redaction.py` 与 `test_log_redaction.py` 保留并通过 | 符合 |
| arch.md §4 依赖要锁版本 | `uv.lock` `0 198`、`pyproject.toml` `0 8`，只有删除行；`docker build` 与 `make e2e` 的镜像构建成功 | 符合 |
| arch.md §5 测试分层、可追溯、不 mock 数据库 | 5 个 Scenario 各有自动化测试，名称含 Requirement 与 Scenario；迁移与 404 测试连真实 PostgreSQL；保留测试名与被删需求的对应关系见 OpenSpec Verify 的 S1 | 符合（S1 为建议） |
| arch.md §5 测试不得访问真实 AWS 与外部服务 | `boto3` 已删，后端没有任何外部调用；`make e2e` 的站点端用 auth stub | 符合 |
| arch.md §8 发布：PR 过 `make check`；迁移先于应用部署 | 上面第一行；没有已部署环境 | 符合 |
| arch.md §10 proposal Impact 追加项 | proposal.md 的 Impact 逐项回答 | 符合 |
| arch.md v1.1 的 12 项修订与 design.md 清单一致 | 对照 `git diff 010fa1b HEAD -- docs/baseline/arch.md`：版本、SES 行、Region、`make dev` 行、测试要求、`core/` 说明、个人数据末句、argon2 条、§7 账号条、§8 告警、已确认的默认值、遗留事项三条，12 项措辞都与清单一致；`grep -nE "argon2\|MAIL_BACKEND" docs/baseline/arch.md` 无输出 | 符合；§3 第 133 行与 §7 的措辞（S5）已按 owner 答复补了例外，见 `1a8c987`，清单第 13 项 |
| 文档里没有残留对已删接口的说明 | 在 `apps/api`、`scripts`、`docs`、`README.md`、`docker-compose.yml`、`Makefile`、`.github` 搜 `argon2`、`MAIL_BACKEND`、`SES_`、`/auth/`、`/users/me`、`/legal/`、`password hash` 等，只剩：日志脱敏的 argon2 用例、`test_account_removed.py` 的 10 个 404 路径、`test_config.py` 与 `test_compose_consistency.py` 的遗留变量断言、0002–0005 迁移里的表名 | 符合 |
| prod.md §8 AC、BR-7 到 BR-9 | 本 change 不新增需要登录的功能与个人数据，只减少个人数据；prod.md 的「注册方式……落点见 arch.md §7」仍然成立 | 不适用 / 符合 |
| 主规格 `account` 的 Purpose 手改（D13，与 CLAUDE.md 规则 5 字面冲突） | `git diff 010fa1b HEAD -- openspec/specs` 只改 Purpose 一行；D13 与 G1 提交 `04e709f` 记录 owner 2026-12-21 批准；`openspec validate account --strict` 通过（含在 `check.sh` 里）；主规格里 18 条被删需求的原文与 delta 的 REMOVED 名称逐字一致，要等归档才会同步 | 例外已获批准，无未批准的偏离 |
| CLAUDE.md 规则 6：不改生成与内置文件；本仓库内不动其他 change | `git diff --stat 010fa1b HEAD -- .agents .sdd .claude .gitleaks.toml .github` 无输出；`openspec/` 下只有本 change 目录与主规格 Purpose | 符合 |

**结论：Baseline Compliance 没有未批准的偏离。** S5（arch.md §3 与 §7 对「手写认证客户端」的措辞）不构成偏离，已于 2026-12-21 按 owner 答复补进 §3（`1a8c987`）。

## Human Acceptance

<!-- 关键功能必填：验收人、时间、步骤、结论 -->

- 验收人与 review 人：owner（curryxu）
- 时间：2026-12-21
- 依据：owner 在 Orca item「博客上线前准备」上对 verify 结论的答复。问「review 和验收的结论是？」答「都通过，进 G3（归档、push、开 PR）」；问「S5：在 arch.md §3 那条后面补一句『认证客户端除外』吗？」答「补」。
- 步骤：owner 按 verify 汇报里的阅读顺序 review 关键文件——本文件的 OpenSpec Verify 与 Baseline Compliance、`docs/baseline/arch.md` 的 v1.1 修订、迁移 `20261221_0005_drop_account_tables.py`、delta 规格 `specs/account/spec.md`、主规格 `account` 的 Purpose、后端骨架（`main.py`、`router.py`、`models.py`、`core/config.py`）、新增的 Scenario 测试、依赖与脚本的小 diff。
- 结论：关键文件 review 与验收均通过，可进入 G3。S5 已按 owner 答复补进 arch.md（提交 `1a8c987`）。
- 部署后步骤：合并后在本地库执行 `make migrate`，确认升级到 0005、账号表消失；已留在 tasks.md 的 Workflow follow-up。
