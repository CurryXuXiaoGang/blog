# Tasks

## 1. 账号接口下线

- [x] 1.1 先写失败测试，再摘掉账号路由与 lifespan 里的账号接线（Req: 博客后端不提供账号接口；Verify: 新增 test_account_removed.py 与 test_openapi.py 的契约用例先红后绿，探针用例 test_readyz.py、test_healthz.py 仍通过）
- [x] 1.2 删除依赖账号接口与旧夹具的 9 个测试文件和 helpers.py，把通用的 OpenAPI 检查迁到 test_openapi.py（Req: 博客后端不提供账号接口；Verify: `cd apps/api && uv run pytest` 全绿，tests/ 下没有 make_app、Api 的引用）
- [x] 1.3 重新生成接口契约与前端客户端（Req: 博客后端不提供账号接口；Verify: `make api-contract` 通过，sdk.gen.ts 只含 healthz、readyz，`pnpm --dir apps/web exec vitest run src/lib/api-client.test.ts` 通过）

## 2. 账号表与代码清理

- [x] 2.1 删除 core/auth、core/legal、core/email、core/clock.py 的代码与种子，以及只测它们的 10 个测试文件和 tests/fakes.py，保留两个 models.py（Req: 博客后端不提供账号接口；Verify: pytest 全绿，`uv run ruff check .` 与 `uv run mypy .` 通过，grep 找不到对已删模块的引用）
- [x] 2.2 先写失败测试，再新增迁移 0005 删除 4 张表，删除两个 models.py 并让 app/models.py 只留 Base，test_layering.py 去掉 core/legal/models.py 的放行项（Req: 博客数据库不保存账号数据；Verify: test_migrations.py 的新库、旧库、回滚往返三个用例先红后绿，`alembic check` 无差异）

## 3. 配置、脚本与依赖

- [x] 3.1 先写失败测试，再缩减 Settings、删除 mail_backend 守卫与 test_mail_backend_guard.py（Req: 博客后端不提供账号接口；Verify: test_config.py 新增的「忽略遗留环境变量」用例先红后绿）
- [x] 3.2 删除 docker-compose.yml 与 scripts/dev.sh 里的 MAIL_BACKEND，以及 test_dev_script_env.py 和 test_compose_consistency.py 里对应的用例（Req: 博客后端不提供账号接口；Verify: test_compose_consistency.py 保留的三个用例通过，`grep -rn MAIL_BACKEND docker-compose.yml scripts` 无输出）
- [x] 3.3 删除 boto3、email-validator、argon2-cffi、pyjwt 与 mypy 的 boto3 覆盖项，更新 uv.lock（Req: 博客后端不提供账号接口；Verify: `uv sync --frozen` 后 pytest 全绿，`git diff uv.lock` 只有删除行，`docker build -t curryxu-api:local apps/api` 成功）

## 4. 基线、规格与文档同步

- [x] 4.1 按 design.md「基线修订清单」修改 docs/baseline/arch.md 并升版本到 v1.1（Req: 博客后端不提供账号接口；Verify: 对照清单逐条核对 12 项，`grep -nE "argon2|MAIL_BACKEND" docs/baseline/arch.md` 无输出，留待 curry 在 PR 中评审）
- [x] 4.2 直接编辑 openspec/specs/account/spec.md 的 Purpose，措辞与 design.md D13 逐字一致（Req: 博客后端不提供账号接口；Verify: `openspec validate account --type spec --strict` 通过，Purpose 文本与 D13 一致）
- [x] 4.3 核对其余文档与注释不再提到这套接口，并修正 core/db/session.py 里提到密码哈希的注释（Req: 博客后端不提供账号接口；Verify: 在 apps/api、scripts、docs、README.md、docker-compose.yml 中 `grep -rnE "argon2|/auth/|MAIL_BACKEND|password hash"` 只剩日志脱敏的 argon2 用例与 3.1、3.2 新增的「遗留变量」断言）

## 5. 整体验证

- [x] 5.1 运行全量检查与端到端，并把命令与输出摘要记入 verification.md（Req: 博客数据库不保存账号数据；Verify: `make check` 与 `make e2e` 退出码均为 0，`make e2e` 里 compose 栈的 readyz 冒烟用例通过）

## Workflow follow-up

- 归档用 /openspec-archive-change：主规格同步 18 条 REMOVED 与 2 条 ADDED。
- 合并后在本地库执行 `make migrate`，确认升级到 0005、账号表消失。
- arch.md v1.1 的 12 项修订与 4.2 的 Purpose 手改均已于 2026-12-21 获 owner 批准，第 13 项（§3 认证客户端例外，verify 的 S5）于 verify 之后同日获批；实际改动仍随 PR 评审。
