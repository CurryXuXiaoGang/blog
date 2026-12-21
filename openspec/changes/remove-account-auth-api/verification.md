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

## Baseline Compliance

<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 | -->

## Human Acceptance

<!-- 关键功能必填：验收人、时间、步骤、结论 -->
