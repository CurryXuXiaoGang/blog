# Verification: chore-bootstrap-site

## Implementation Evidence
<!-- apply 完成时由 lifecycle 动作写入：时间、commit、命令与结果、Scenario → 测试覆盖表、基线自检结果 -->

裁决编号说明：任务证据里出现的 R1–R19 是控制者在 apply 期间使用的裁决标签（账本编号），与 design.md D20 的对应关系：R1→D20.1，R2→D20.2，R3→D20.3，R4→D20.4，R5→D20.5，R6→D20.6，R7（暂定：next-env.d.ts 入库）已被 R17 推翻→D20.7，R9 与 R10→D20.9，R11→D20.10，R12→D20.11，R13→D20.12，R14→D20.13，R15→D20.14，R16→D20.15，R17→D20.7 与 D20.8，R18→D20.17，R19→D20.20。R8（规格里写明的值无法满足时报告 BLOCKED、不调整取值）是对实现者的流程要求，不是决定，没有 D20 条目；D20.16、D20.18、D20.19 来自各 Task 的 Agent 决定清单，没有单独的 R 标签。

### 汇总（lifecycle：record-implementation-evidence）

时间：2026-12-17。分支：`feature/chore-bootstrap-site`，写入本节前的提交：`bc4119f`（工作区干净）。是否新上下文：否（这是 apply 会话，不是 verify）。

**2026-12-18（晚些时候）更新：基线维护人（owner，curry）评审通过本次对 `docs/baseline/` 的改动，tasks.md 7.1 已勾选，14 条全部勾选；评审里有意留下的 Minor 项 owner 决定不返工、留待以后（design.md D20.20）。见下面的「6. 基线维护人评审」与 `## Human Acceptance`。第 1 次 verify（G2）也已完成：0 个 CRITICAL、0 个 WARNING、3 个 SUGGESTION，结论与进入 G3 之前要 owner 决定的事见 `## OpenSpec Verify`。**

**2026-12-18（owner 答复之后）更新：verify 的两条合并前建议已修复（Makefile 的 Node/pnpm 版本检查、`.gitleaks.toml` 的过时注释；提交 `ceb11f6`、`071a32a`，design.md D20.22），`make check`（58 个 pytest、24 个 vitest）与 `make e2e`（8 个用例）在 `071a32a` 上重跑通过，原始输出见「合并前修复」一节。关键代码的人工 review 由 owner 在 PR 上做、合并前完成，目前尚未发生；归档、push、开 PR 是紧接着的下一步。**

**2026-12-18（PR #1）更新：`ci.yml` 在 GitHub 上第一次真实运行：第一次因 `astral-sh/setup-uv@v10` 标签不存在在「Set up job」失败，改成 `v10.4.2`（design.md D20.23）后 `check`、`e2e`、`security` 与 `sdd-check` 全部通过，见「PR 上 CI 的第一次真实运行」。关键代码的人工 review 仍由 owner 在 PR 上做。**

**2026-12-18 更新：Docker VM 已信任企业 CA，「待补跑清单」全部补跑通过（见「待补跑执行记录」），`make check`、`make e2e` 在最终提交 `9a4f8e2` 与干净克隆上都通过；tasks.md 14 条里 13 条已勾选，只有 7.1（基线维护人评审，人工）留给 owner。** 补跑中发现并修复了一个缺陷（`e2e.sh` 对 SIGTERM 留下孤儿 Web 服务）。下面的 §1–§5 是 2026-12-17 apply 结束时的快照，保留原样作历史记录。

本节是 apply 结束时的汇总；各 Task 的原始命令与输出在下面各小节。**结论先说清楚：tasks.md 14 条里 9 条已勾选（1.1、2.1、2.2、3.1、3.2、3.3、4.1、4.2、6.2），5 条有意不勾选（5.1、5.2、6.1、7.1、7.2）**，原因是 Docker VM 无法拉取镜像（企业 TLS 检查 CA 不被 VM 信任），涉及镜像构建与 `make e2e` 的验证项暂时无法完成，这些项集中记在本节末尾与「待补跑清单」。

#### 1. 最终树上的全量检查（`bc4119f`，本次新跑）

`make check` 的退出码是 2，原因只有一个：最后的 `docker build` 拉不到基础镜像。它之前的各项都通过。下面是从完整日志里原样摘出的行（节选，顺序即日志顺序）：

```
$ make check
==> Contract check PASSED: artifacts are up to date.
All checks passed!
34 files already formatted
Success: no issues found in 34 source files
============================== 30 passed in 6.73s ==============================
 Test Files  7 passed (7)
      Tests  24 passed (24)
✓ Generating static pages using 4 workers (3/3) in 62ms
docker build -t curryxu-api:local apps/api
failed to resolve reference "docker.io/library/python:3.14-slim": failed to authorize: failed to fetch anonymous token: Get "https://auth.docker.io/token?scope=repository%3Alibrary%2Fpython%3Apull&service=registry.docker.io": tls:
make: *** [build] Error 1
```

其余本次新跑的检查：

| 命令 | 结果 |
|---|---|
| `openspec validate chore-bootstrap-site --strict` | `Change 'chore-bootstrap-site' is valid`（`skip_specs` 说明为 INFO） |
| `bash .sdd/scripts/check.sh` | `规格校验全部通过` |
| `gitleaks dir . --config .gitleaks.toml --redact --no-banner` | `no leaks found`（扫描约 1.74 MB） |
| `gitleaks git . --config .gitleaks.toml --redact --no-banner` | `48 commits scanned.`，`no leaks found` |
| `pnpm --dir apps/web audit --audit-level=high` | `No known vulnerabilities found` |
| `uv export --frozen --no-dev --no-hashes` 后 `uv run pip-audit -r … --no-deps --disable-pip` | `No known vulnerabilities found` |
| `actionlint .github/workflows/ci.yml .github/workflows/sdd-check.yml` | 退出码 0，无输出 |
| `make --version`、`make -n check` | GNU Make 3.81；先 `scripts/check-api-contract.sh`，再 lint、typecheck、test，最后 `pnpm --dir apps/web build` 与 `docker build -t curryxu-api:local apps/api` |

整分支评审（最强模型）：0 个 Critical、0 个 Important，7 条 Minor；其中日志时间戳来源、Alembic 文件名模板、令牌测试循环、`grep -F` 四项在一轮修复里处理（`698e936`、`bc4119f`，见「最终评审修复轮（F1–F5）」），其余有意不改，理由与代价见 design.md D20.20。

#### 2. 提交与任务对照

| Task | tasks.md | 提交（实现 / 修复轮） | 勾选提交 |
|---|---|---|---|
| 1 后端工程与外壳 | 1.1 | `1667093` / `8f5bf3a` | `0900b65` |
| 2 数据库层、迁移、夹具、/readyz | 2.1、2.2 | `0259854` / `22d21bc` | `d394e04` |
| 3 站点工程与 ESLint 规则 | 3.1 | `6526f79` / `2694050` | `e6d4046` |
| 4 设计令牌与页面外壳 | 3.2、3.3 | `0f6f2e7` / `771ce88`、`af5e530` | `47afe2a` |
| 5 接口契约流水线 | 4.1、4.2 | `ef0859c` / `c64e600`、`513cbc4` | `6c8b815` |
| 9 CI 与密钥扫描（先于 6–8 执行） | 6.2 | `4512bb5` / `3e2d927`、`cb237c6` | `6a9607c` |
| 6 后端镜像与 compose | 5.1（未勾选） | `cf6155b` / `025f941` | — |
| 7 Makefile 与 dev 脚本 | 5.2（未勾选） | `9623d11`、`cad364a` / `ec0fc2a`、`b556b71`、`1eb915b` | — |
| 8 端到端冒烟与 make e2e | 6.1（未勾选） | `cf4e1e1` / `54b271d`、`28ec642`、`9790849` | — |
| 10 基线回填与占位符交接 | 7.1、7.2（未勾选） | `8224324` / `a11797e`、`a59b4fb` | — |
| 整分支评审修复轮 | — | `698e936`、`bc4119f` | — |

#### 3. 本 change 没有 Scenario（D1，`skip_specs`），改用「交付物 → 证明」覆盖表

| 交付物 | 证明它的测试或命令 | 状态 |
|---|---|---|
| `Settings`（缺 `DATABASE_URL` 失败、`APP_ENV` 缺省 `production`、非法值失败）、JSON 日志、`/healthz` | `apps/api/tests/unit/test_config.py`、`test_logging.py`、`test_healthz.py` | 已验证 |
| 约束命名与 `TimestampMixin`、无 Docker 时失败 | `apps/api/tests/unit/test_db_base.py`、`test_postgres_helper.py` | 已验证 |
| `/readyz` 200 与 503（含挂起 2 秒内）、会话不自动提交、清表夹具、迁移升级与 `alembic check` | `apps/api/tests/integration/test_readyz.py`、`test_session_dependency.py`、`test_cleanup_fixture.py`、`test_migrations.py`（缓存的 `postgres:18.7`） | 已验证 |
| operationId 等于路由函数名且唯一、导出稳定 | `apps/api/tests/unit/test_openapi.py`、`test_export_openapi.py`、`apps/web/src/lib/api-client.test.ts`；`scripts/check-api-contract.sh` 的 RED/GREEN 三次运行 | 已验证 |
| compose 与集成夹具镜像一致、无邮件服务、`api` 与 `migrate` 设 `APP_ENV=local` | `apps/api/tests/unit/test_compose_consistency.py`；`docker compose config` | 已验证（解析层面）；镜像构建与 `--profile full` 实起待补跑 |
| ESLint 规则（`any`、`fetch`、`no-danger`、`alt`）、排除目录 | `apps/web/src/lint-rules.test.ts` | 已验证 |
| 令牌齐全与对比度、字号 rem、不写死值、站名链接带下划线 | `apps/web/src/styles/tokens.test.ts`、`no-hardcoded-values.test.ts` | 已验证 |
| 页眉、布局、首页语义 | `apps/web/src/components/SiteHeader.test.tsx`、`apps/web/src/app/layout.test.tsx`、`page.test.tsx` | 已验证 |
| 首页 200、唯一 `h1`、`lang`、跳到正文、320px、axe | `apps/web/e2e/smoke.spec.ts` 的六个 `首页__…` 用例（不依赖 compose，实跑通过，含突变检查） | 已验证 |
| 栈内 `/readyz` 与读取 API 容器日志 | `apps/web/e2e/smoke.spec.ts` 的两个 `compose栈__…` 用例 | **待补跑**（需要能构建 API 镜像）；只有宿主侧替代验证 |
| Makefile 各目标、`scripts/dev.sh`、`scripts/e2e.sh` 的信号与拆栈 | 命令实跑；干净克隆；假 `docker`/`pnpm` 的信号演示 | 已验证，`make build` 的 docker 半段、`make check` 全程、`make e2e` 除外 |
| CI 工作流 | `actionlint` | 语法已验证；三个 job 在 PR 上的真实运行**待 PR** |
| 依赖漏洞与密钥泄漏 | `pnpm audit`、`pip-audit`、`gitleaks`（本节新跑） | 已验证（本地） |

#### 4. 基线自检（对照 design.md 的 Baseline Compliance 表）

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | `make -n check` 顺序正确；`make check` 实跑到 `docker build` 之前全部通过 | 部分：镜像构建待补跑 |
| arch.md §2 接口契约一致性检查 | `make api-contract`：`Contract check PASSED`；Task 5 的 RED/GREEN 三次运行 | 通过 |
| arch.md §2 `make dev` / `make e2e` 的两处批准偏离 | 实现按 D5、D6；基线文字按约定改写（D18） | 与批准一致，无新偏离 |
| arch.md §3 分层、数据库与接口约定 | 集成与单元测试；`/readyz` problem+json | 通过 |
| arch.md §4 编码规范 | ruff、mypy strict、eslint、prettier、tsc 全部通过（本节新跑） | 通过 |
| arch.md §5 测试分层、不 mock 数据库 | 集成测试连容器里的真实 PostgreSQL；无 Docker 时失败而不是跳过 | 通过 |
| arch.md §7、§8 依赖与密钥扫描、CI | `pnpm audit`、`pip-audit`、`gitleaks` 本地通过；`ci.yml` 的 `actionlint` 通过 | 本地通过；PR 上的运行待补 |
| arch.md §9 排除项 | Task 9 的逐工具核对表；gitleaks 排除五个目录 | 通过 |
| design.md 基线 §2、§3、§5、§7、§8 | 令牌契约测试、页面测试、六个首页 e2e 用例（含 axe、320px、跳到正文） | 通过 |
| 「落地状态」 | arch.md 写的是诚实的中间状态，没有改成「已落地」（D20.6、D20.14） | 符合设计批注 |

#### 5. 未完成项（2026-12-18 更新）

- tasks.md 的 5.1、5.2、6.1、7.2 已在补跑后勾选；7.1 已在 owner（基线维护人）2026-12-18 评审通过后勾选，见「6. 基线维护人评审」。
- `ci.yml` 三个 job 在 PR 上的真实运行；合并前取得。
- 2026-12-17 的快照里写的「5.1、5.2、6.1、7.1、7.2 未勾选」与「落地状态为中间状态」已不再成立，见上面的 2026-12-18 更新。

#### 6. 基线维护人评审（tasks 7.1，2026-12-18）

7.1 的验证条款里有一条「基线维护人评审通过」，这是人工项。结论由 owner 在 Orca item 3 上答复，协调者在派发任务时转述给我；我没有独立核实答复的原文，下面按转述如实记录。

- 评审人：owner。`docs/baseline/arch.md` 与 `docs/baseline/design.md` 的文件头都写着维护人为 curry，owner 即该基线的维护人。
- 时间：2026-12-18。
- 评审对象：本 change 对基线文档的改动，即 `docs/baseline/arch.md`（§2 命令表、「单个测试的运行方式」「本地环境前置」、§3 目录示例、「落地状态」）、`docs/baseline/design.md`（遗留事项）、`docs/baseline/README.md`（当前状态）。评审依据是这些改动本身（提交 `8224324`、`a11797e`，及之后 `d0339f7`、`696171b` 对「落地状态」与证据指针的修订）。
- 结论：通过。转述的原话：「基线文档的改动已看过，通过（作为基线维护人评审 7.1）。」
- 范围之外：这次答复只涉及基线文档。它不是对代码的人工 review，也不是对运行结果的人工验收；根 `README.md` 的「本地开发」小节没有被单独提到。
- 同一次答复的第二条：「评审里有意留下的 Minor 项不返工，以后再说。」已记入 design.md D20.20，那些 Minor 项（`e2e.sh` 里重复安装 Chromium、`.gitattributes` 只管 `*.sh`、CI 不加依赖缓存、`apps/web` 开发依赖的 `^` 范围、`z-index: 999`、浮动的 `python:3.14-slim`、`start_postgres` 的宽泛 `except`、`_service_block` 不去 CR）保持现状。
- 随之做的改动：tasks.md 勾选 7.1；`arch.md`「落地状态」与 `docs/baseline/README.md`「当前状态」里「评审仍待进行」改为「已于 2026-12-18 评审通过」。

### Task 1（tasks 1.1）

时间：2026-12-17

#### Verify 命令与结果

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `cd apps/api && uv run pytest tests/unit -q` | 0 | `10 passed in 1.85s` |
| `cd apps/api && uv run mypy .` | 0 | `Success: no issues found in 13 source files` |
| `cd apps/api && uv run ruff check .` | 0 | `All checks passed!` |
| `cd apps/api && uv run ruff format --check .` | 0 | `13 files already formatted` |

Fix round 1（2026-12-17）：移除 `[build-system]` / `[tool.hatch.build.targets.wheel]`，改为 `[tool.uv] package = false`；重新 `uv lock && uv sync`，uv.lock 不再记录本项目为可编辑包。重跑验证全部通过：`10 passed`，mypy/ruff 均 exit 0。

TDD 证据：

**RED（先写测试，收集失败）**

```
$ cd apps/api && uv run pytest tests/unit -q
ERROR tests/unit/test_config.py - ModuleNotFoundError: No module named 'app'
ERROR tests/unit/test_healthz.py - ModuleNotFoundError: No module named 'app'
ERROR tests/unit/test_logging.py - ModuleNotFoundError: No module named 'app'
```

预期原因：`app/` 目录尚不存在，收集阶段即失败。

**GREEN（实现后全部通过）**

```
$ cd apps/api && uv run pytest tests/unit -q
..........
10 passed in 1.85s
```

#### 依赖清单（arch.md §7）

| 依赖 | 版本 | 用途 | 许可证 | 安装体积（包目录，不含 pyc） |
|---|---|---|---|---|
| fastapi | 0.168.1 | 后端 Web 框架 | MIT | ~1064K |
| uvicorn[standard] | 0.58.0 | ASGI 服务器 | BSD-3-Clause | ~380K |
| pydantic-settings | 2.16.4 | 配置从环境变量加载并校验 | MIT | ~356K |
| sqlalchemy[asyncio] | 2.1.10 | 异步 ORM（Task 2 使用） | MIT | ~10476K |
| psycopg[binary] | 3.3.10 | PostgreSQL 驱动（Task 2 使用） | LGPL-3.0-only | ~908K |
| alembic | 1.20.1 | 数据库迁移（Task 2 使用） | MIT | ~1288K |
| python-json-logger | 4.2.0 | 结构化 JSON 日志 | BSD-2-Clause | ~56K |
| pytest | 9.2.0 | 单元测试框架 | MIT | ~12K |
| pytest-asyncio | 1.5.0 | 异步测试支持 | Apache-2.0 | ~44K |
| testcontainers[postgresql] | 4.15.0 | 集成测试用真实 PostgreSQL 容器（Task 2 使用） | Apache-2.0 | ~724K |
| httpx | 0.29.0 | 测试用 AsyncClient（ASGITransport） | BSD-3-Clause | ~328K |
| mypy | 2.5.0 | 类型检查（strict） | MIT | ~17180K（含 typeshed） |
| ruff | 0.17.7 | lint 与格式化 | MIT | 12K（Python 封装）+ 22MB（Rust 二进制） |
| pip-audit | 2.10.1 | 依赖漏洞扫描 | Apache-2.0 | ~192K |

### Task 2（tasks 2.1、2.2）

时间：2026-12-17

#### Verify 命令与结果

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `cd apps/api && uv run pytest -q` | 0 | `21 passed in 6.63s`（含 13 单元测试 + 8 集成测试，零警告） |
| `cd apps/api && DOCKER_HOST=unix:///nonexistent.sock uv run pytest tests/integration -q` | 1 | `8 errors in 0.89s`（全部 FAIL，包含「需要 Docker 运行时」，无 SKIP） |
| `cd apps/api && uv run mypy .` | 0 | `Success: no issues found in 28 source files` |
| `cd apps/api && uv run ruff check .` | 0 | `All checks passed!` |
| `cd apps/api && uv run ruff format --check .` | 0 | `28 files already formatted` |

TDD 证据：

**RED（先写测试，收集失败）**

```
$ cd apps/api && uv run pytest -q
ERROR tests/integration - ModuleNotFoundError: No module named 'app.core.db'
ERROR tests/unit/test_db_base.py - ModuleNotFoundError: No module named 'app.core.db'
1 warning, 2 errors in 9.44s
```

预期原因：`app/core/db/` 目录尚不存在，收集阶段即失败。

**GREEN（实现后全部通过）**

```
$ cd apps/api && uv run pytest -q
.....................
21 passed in 6.63s
```

**无 Docker 时失败不跳过：**

```
$ DOCKER_HOST=unix:///nonexistent.sock uv run pytest tests/integration -q
EEEEEEEE
...
E  Failed: 需要 Docker 运行时: Error while fetching server API version: ...
8 errors in 0.89s
```

8 个集成测试全部 FAIL（非 SKIP），信息含「需要 Docker 运行时」。

#### POSTGRES_IMAGE

选用 `postgres:18.7`（apply 时 Docker Hub 上存在的最新 `postgres:18.x` 具体小版本，2026-12-17 核实）。

验证命令：
```
$ docker pull postgres:18.7
Status: Downloaded newer image for postgres:18.7
docker.io/library/postgres:18.7
$ docker image inspect postgres:18.7 --format '{{.Architecture}}'
arm64
```

初始版本 Task 2 commit（0259854）使用了 `postgres:18.4`，经代码评审发现为规格偏差（18.5–18.7 未检查）；Fix round 1 修正为 `18.7`。

镜像许可说明：PostgreSQL 本身使用 PostgreSQL License（MIT 兼容），镜像中各操作系统组件按各自许可证（Debian 组件多为 GPL/LGPL），用作开发测试工具，符合 arch.md §1 和 §4 的要求（具体 tag，不用 latest）。

#### Fix round 1（2026-12-17，commit 见下）

**找到 1：dispose_session_factory 是否被执行的调查**

pytest-asyncio 1.5.0（已安装版本）通过 `__anext__()` 而非 `aclose()` 完成 async generator fixture 的 teardown。

源码证据（`.venv/lib/python3.14/site-packages/pytest_asyncio/plugin.py`，第 420–426 行）：
```python
async def async_finalizer() -> None:
    try:
        await gen_obj.__anext__()
    except StopAsyncIteration:
        pass
    else:
        raise ValueError("Async generator fixture didn't stop. Yield only once.")
```

经验性证明：在 `_probe_dispose.py` 中，于 `dispose_session_factory` 调用后写入临时标志文件，随后的测试断言该文件存在。结果：**2 passed**，标志文件存在，`dispose_session_factory` 确实被执行。结论：评审人关于"永远不会到达"的假设有误；但将 disposal 嵌套在内层 `finally` 中仍是正确做法（若 `rollback()` 或 `close()` 抛异常，外层 `finally` 结束后该行依然不会执行）。

**变更内容：**
1. `conftest.py` `db_session`：将 `dispose_session_factory` 嵌入内层 `try/finally`，保证即使 `rollback()` 或 `close()` 失败也必定执行
2. `postgres.py`：`POSTGRES_IMAGE` 从 `postgres:18.4` 更新为 `postgres:18.7`

**修复后 Verify 命令与结果：**

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `cd apps/api && uv run pytest -q` | 0 | `21 passed in 7.98s`，零警告 |
| `uv run mypy .` | 0 | `Success: no issues found in 28 source files` |
| `uv run ruff check .` | 0 | `All checks passed!` |
| `uv run ruff format --check .` | 0 | `28 files already formatted` |
| `docker ps -a` | 0 | 无输出（无残留容器） |

#### Docker 运行时环境说明

- Docker 守护进程：Colima，socket 位于 `$HOME/.colima/default/docker.sock`
- `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock`：docker CLI 与 docker-py 均指向 Colima
- `TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock`：Ryuk 资源清理器从宿主机挂载的 Docker socket，`/var/run/docker.sock` → `$HOME/.docker/run/docker.sock`（已验证连接可用）
- 测试结束后 `docker ps -a` 无残留容器（testcontainers + Ryuk 自动清理）

#### 实现决策（Agent 自定，记入 decisions）

| 决定 | 内容 | 原因 |
|---|---|---|
| `get_session` 返回类型 | `AsyncGenerator[AsyncSession]`（Python 3.14 下 `None` 是默认 SendType，ruff UP043 要求省略） | brief 写 `AsyncIterator`，Python 类型系统中 `AsyncGenerator` 是 `AsyncIterator` 的子类型，mypy 和 FastAPI 均兼容 |
| 测试用 `LocalBase` | `test_db_base.py` 中 `TimestampMixin` 测试使用本地 `DeclarativeBase`，不继承应用 `Base` | 避免测试模型污染 `Base.metadata`，导致 `alembic check` 报虚假差异 |
| `alembic.ini` 新增 `path_separator = os` | 消除 Alembic 1.20 的 DeprecationWarning | 保持测试输出零警告 |

### Task 3（tasks 3.1）

时间：2026-12-17

#### Verify 命令与结果

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `pnpm --dir apps/web exec vitest run` | 0 | `1 passed (1), 6 passed (6)` |
| `pnpm --dir apps/web exec tsc --noEmit` | 0 | 无输出（无错误） |
| `pnpm --dir apps/web exec eslint .` | 0 | 仅 Pages directory 告知（非错误；src/app 由 Task 4 创建） |
| `pnpm --dir apps/web exec prettier --check .` | 0 | `All matched files use Prettier code style!` |
| `cd apps/api && uv run pytest tests/unit -q` | 0 | `13 passed in 3.86s`（后端未受影响） |

#### TDD 证据

**RED（先写 lint-rules.test.ts，无 eslint.config.mjs，收集失败）**

```
$ pnpm --dir apps/web exec vitest run src/lint-rules.test.ts
 ❯ src/lint-rules.test.ts (6 tests | 6 failed)
 FAIL  src/lint-rules.test.ts > ESLint rules > any：src 下的 any 报错
Error: Could not find config file.
 FAIL  src/lint-rules.test.ts > ESLint rules > fetch：组件内直接 fetch 报错
Error: Could not find config file.
 FAIL  src/lint-rules.test.ts > ESLint rules > fetch：src/lib 内允许
Error: Could not find config file.
 FAIL  src/lint-rules.test.ts > ESLint rules > no-danger：dangerouslySetInnerHTML 报错
Error: Could not find config file.
 FAIL  src/lint-rules.test.ts > ESLint rules > jsx-a11y：缺 alt 的 img 报错
Error: Could not find config file.
 FAIL  src/lint-rules.test.ts > ESLint rules > 排除：src/lib/api-client 下的文件被忽略
Error: Could not find config file.
 Test Files  1 failed (1) | Tests  6 failed (6)
```

预期原因：`eslint.config.mjs` 不存在，`new ESLint({ cwd: WEB_ROOT }).lintText(...)` 在 `assertConfigurationExists` 处抛出 "Could not find config file."。

**GREEN（创建 eslint.config.mjs 与其余配置文件后）**

```
$ pnpm --dir apps/web exec vitest run src/lint-rules.test.ts
 ✓ src/lint-rules.test.ts > ESLint rules > any：src 下的 any 报错
 ✓ src/lint-rules.test.ts > ESLint rules > fetch：组件内直接 fetch 报错
 ✓ src/lint-rules.test.ts > ESLint rules > fetch：src/lib 内允许
 ✓ src/lint-rules.test.ts > ESLint rules > no-danger：dangerouslySetInnerHTML 报错
 ✓ src/lint-rules.test.ts > ESLint rules > jsx-a11y：缺 alt 的 img 报错
 ✓ src/lint-rules.test.ts > ESLint rules > 排除：src/lib/api-client 下的文件被忽略
 Test Files  1 passed (1) | Tests  6 passed (6)
```

#### lintText 输出（规则 ID 实际触发记录）

以下为 `ESLint.lintText` 对各代码片段的实测输出：

```
=== any：const x: any = 1 → filePath=src/components/Test.ts ===
  ruleId=@typescript-eslint/no-unused-vars  severity=1
  ruleId=@typescript-eslint/no-explicit-any severity=2  ← 目标规则

=== fetch：组件内直接 fetch → filePath=src/components/Bad.tsx ===
  ruleId=no-restricted-globals    severity=2  ← fetch('/x')
  ruleId=no-restricted-properties severity=2  ← window.fetch('/x')
  ruleId=no-restricted-properties severity=2  ← globalThis.fetch('/x')

=== fetch：src/lib 内 → filePath=src/lib/ok.ts ===
  messages: 0  ← 无违规，fetch 允许

=== no-danger：dangerouslySetInnerHTML → filePath=src/components/Danger.tsx ===
  ruleId=react/no-danger severity=2  ← 目标规则

=== jsx-a11y：<img> 无 alt → filePath=src/components/NoAlt.tsx ===
  ruleId=jsx-a11y/alt-text severity=2  ← 目标规则

=== 排除：src/lib/api-client/index.ts ===
  ESLint.isPathIgnored: true  ← 目标行为
```

#### 排除目录证据（R3）

`eslint.isPathIgnored()` 实测结果：

```
IGNORED: src/lib/api-client/index.ts
IGNORED: .worktrees/something/file.ts
IGNORED: .superpowers/file.ts
IGNORED: .sdd/file.ts
IGNORED: .claude/file.ts
IGNORED: .agents/file.ts
IGNORED: node_modules/react/index.js
IGNORED: .next/server/app-paths-manifest.json
ACTIVE : src/components/Good.tsx  ← 非排除目录正常扫描
```

ESLint 实际扫描的文件（`eslint . --format json` 文件列表）：
```
eslint.config.mjs
next.config.ts
src/lint-rules.test.ts
vitest.config.ts
vitest.setup.ts
```

Prettier `--list-different .` 在格式化后返回空列表（所有文件已符合）。

TypeScript `tsc --noEmit`（listFilesOnly，非 node_modules 且非 .d.ts）：
```
apps/web/src/lint-rules.test.ts
apps/web/next.config.ts
apps/web/vitest.config.ts
apps/web/vitest.setup.ts
```

Vitest `--reporter=verbose` 只扫描 `src/lint-rules.test.ts`，未进入 `e2e/`、`node_modules/`、`.next/`。

Vitest `test.exclude` 实测（`node --input-type=module` 导入 vitest.config.ts 读取配置）：
```
e2e/**
node_modules/**
.next/**
coverage/**
playwright-report/**
test-results/**
.worktrees/**
.superpowers/**
.sdd/**
.claude/**
.agents/**
```

#### pnpm 12 构建脚本批准说明

pnpm 12.29.0 安装 `next@16.5.2`、`vitest@5.1.2` 等时，所有需要平台特定二进制文件的包（`@next/swc-darwin-arm64`、`@img/sharp-darwin-arm64`、`@rolldown/binding-darwin-arm64`）均以预编译的 npm 包形式发布，**没有 `install`、`preinstall`、`postinstall` lifecycle scripts**，因此 pnpm 12 未发出任何「构建脚本需要批准」警告，无需配置 `pnpm.onlyBuiltDependencies`。

验证命令（确认无 install 脚本）：

脚本写入临时目录（`mktemp -d`，仓库外），从仓库根运行；遍历 `.pnpm/<slug>/node_modules/<pkg>/package.json`，报告含 `preinstall`/`install`/`postinstall` 或 `binding.gyp` 的包。

```
$ node $TMPDIR/scan_lifecycle.mjs apps/web/node_modules/.pnpm
packages scanned: 489
with install scripts or binding.gyp: 0
```

`pnpm ignored-builds` 结果（从 `apps/web` 运行，pnpm 12.29.0）：

```
$ cd apps/web && pnpm ignored-builds
Automatically ignored builds during installation:
  Cannot identify as no node_modules found
EXIT: 0
```

#### TypeScript 6.0 `baseUrl` 废弃处理

TypeScript 6.0 将 `paths` 与 `baseUrl` 组合时报错：`TS5101: Option 'baseUrl' is deprecated`。按 TypeScript 6.0 迁移指南，从 `tsconfig.json` 移除 `baseUrl`，改用不含 `baseUrl` 的 `paths`（路径相对于 tsconfig 文件），`tsc --noEmit` 随即通过。这是 Agent 自定决策（TypeScript 6.0 升级的直接后果，非 design.md 偏离）。

#### 依赖清单（arch.md §7）

体积测量方法：`du -skL apps/web/node_modules/<pkg>`，通过 pnpm 符号链接解析到虚拟存储；仅含该包自身，不含传递依赖。

| 依赖 | 版本 | 用途 | 许可证 | 安装体积（本包，不含传递） |
|---|---|---|---|---|
| next | 16.5.2 | Next.js 框架（App Router） | MIT | 218652K（含 SWC 编译二进制） |
| react | 19.3.1 | React UI 库 | MIT | 260K |
| react-dom | 19.3.1 | React DOM 渲染 | MIT | 7988K |
| typescript | 6.0.3 | TypeScript 编译器与类型检查 | Apache-2.0 | 24124K |
| eslint | 9.39.5 | Lint 工具 | MIT | 3880K |
| eslint-config-next | 16.5.2 | Next.js ESLint 配置（包含 react, react-hooks, jsx-a11y, typescript-eslint） | MIT | 80K |
| typescript-eslint | 8.76.0 | TypeScript ESLint 解析器与规则 | MIT | 100K |
| eslint-plugin-jsx-a11y | 6.10.2 | 可访问性 lint 规则（arch.md §4 要求） | MIT | 1328K |
| eslint-plugin-react-hooks | 7.1.1 | React Hooks lint 规则 | MIT | 4036K |
| prettier | 3.10.3 | 代码格式化（arch.md §4） | MIT | 11368K |
| vitest | 5.1.2 | 前端测试框架（arch.md §5） | MIT | 3132K |
| @vitejs/plugin-react | 6.3.1 | Vitest 中的 React/JSX 支持 | MIT | 80K |
| @testing-library/react | 16.3.3 | React 组件测试工具 | MIT | 384K |
| @testing-library/jest-dom | 8.0.0 | DOM 断言扩展（vitest.setup.ts 引入） | MIT | 440K |
| jsdom | 31.3.0 | Vitest 的浏览器环境模拟 | MIT | 8820K |
| @types/node | 26.6.12 | Node.js 类型声明 | MIT | 2728K |
| @types/react | 19.3.4 | React 类型声明 | MIT | 436K |
| @types/react-dom | 19.3.0 | ReactDOM 类型声明 | MIT | 80K |

apps/web/node_modules/ 总大小：751M（含所有依赖及平台预编译二进制）

#### Fix round 1（2026-12-17，评审后修复）

**修复内容：**
1. `vitest.config.ts` `exclude` 补入 `coverage/**`、`playwright-report/**`、`test-results/**`（D17 要求四个工具都显式排除，原始提交漏掉 Vitest 侧这三项）
2. 依赖清单体积列填入 `du -skL` 实测值；TypeScript 许可证确认为 `Apache-2.0`，`eslint-config-next` 确认为 `MIT`，移除"apply 时核对"标注

**Vitest `test.exclude` 实测（node one-liner）：**
```
$ cd apps/web && node --input-type=module << 'EOF'
const mod = await import('./vitest.config.ts');
(mod.default.test.exclude || []).forEach(e => console.log(' ', e));
EOF
  e2e/**
  node_modules/**
  .next/**
  coverage/**          ← 新增
  playwright-report/** ← 新增
  test-results/**      ← 新增
  .worktrees/**
  .superpowers/**
  .sdd/**
  .claude/**
  .agents/**
```

**修复后 Verify 命令与结果：**

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `pnpm --dir apps/web exec vitest run` | 0 | `1 passed (1), 6 passed (6)` |
| `pnpm --dir apps/web exec tsc --noEmit` | 0 | 无输出 |
| `pnpm --dir apps/web exec eslint .` | 0 | Pages directory 告知（非错误） |
| `pnpm --dir apps/web exec prettier --check .` | 0 | `All matched files use Prettier code style!` |
| `cd apps/api && uv run pytest tests/unit -q` | 0 | `13 passed in 0.81s` |

### Task 4（tasks 3.2、3.3）

时间：2026-12-17

#### Verify 命令与结果

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `pnpm --dir apps/web exec vitest run` | 0 | `6 passed (6), 23 passed (23)`（Fix round 1 后，新增 1 个 text-decoration 守卫测试） |
| `pnpm --dir apps/web exec tsc --noEmit` | 0 | 无输出（无错误） |
| `pnpm --dir apps/web exec eslint .` | 0 | 无输出（无错误）；Pages directory 告知已消失（src/app/ 存在） |
| `pnpm --dir apps/web exec prettier --check .` | 0 | `All matched files use Prettier code style!` |
| `pnpm --dir apps/web build` | 0 | `Route /: ○ Static, /_not-found: ○ Static`；构建成功 |
| 网络字体检查：`grep -r "fonts.googleapis\|fonts.gstatic" apps/web/.next/` | 1（无匹配） | 无输出，构建产物无网络字体请求 |
| `cd apps/api && uv run pytest tests/unit -q` | 0 | `13 passed in 0.76s`（后端未受影响） |

#### TDD 证据

**RED（先写 5 个测试文件，无实现，收集失败）**

```
$ pnpm --dir apps/web exec vitest run
  FAIL  src/styles/tokens.test.ts
Error: Failed to resolve import "./contrast" from "src/styles/tokens.test.ts". Does the file exist?
  FAIL  src/components/SiteHeader.test.tsx
Error: Failed to resolve import "./SiteHeader" from ...
  FAIL  src/app/page.test.tsx
Error: Failed to resolve import "./page" from ...
  FAIL  src/app/layout.test.tsx
Error: Failed to resolve import "./layout" from ...
  Test Files  4 failed | 2 passed (6) | Tests  7 passed (7)
```

预期原因：`contrast.ts`、`SiteHeader.tsx`、`page.tsx`、`layout.tsx` 均不存在，Vitest 在 import 解析阶段失败。`no-hardcoded-values.test.ts` 在此时通过（无 CSS 文件可检查，自检断言成立）。

**GREEN（实现后全部通过）**

```
$ pnpm --dir apps/web exec vitest run
 Test Files  6 passed (6)
      Tests  22 passed (22)
   Start at  11:35:15
```

对比度实测（tokens.test.ts 对比度测试，所有组合均通过 ≥ 4.5 / ≥ 3 阈值）：

| 令牌 | 最差底色（白 8%） | 比值 | 达标 |
|---|---|---|---|
| `--fg` | white 8% over bg | ≥ 12 | ✓ |
| `--fg-reading` | white 8% over bg | ≥ 10 | ✓ |
| `--fg-2` | white 8% over bg | ≥ 7 | ✓ |
| `--muted` | white 8% over bg | ≥ 4.5 | ✓ |
| `--success-text` | white 8% over bg | ≥ 5.4 | ✓ |
| `--warn-text` | white 8% over bg | ≥ 6.5 | ✓ |
| `--danger-text` | white 8% over bg | ≥ 4.5 | ✓ |
| `--accent-on` on `--accent` | — | ≥ 15 | ✓ |
| white on `--border-input` | white 8% over bg | ≥ 3.3 | ✓ |

#### next-env.d.ts 实验（Ruling R7 判定）

无 `.next` 目录（模拟干净检出）：

```
$ rm -rf apps/web/.next && pnpm --dir apps/web exec tsc --noEmit
```

exit 0，无输出。

无 `next-env.d.ts`：

```
$ mv apps/web/next-env.d.ts apps/web/next-env.d.ts.bak
$ pnpm --dir apps/web exec tsc --noEmit
$ mv apps/web/next-env.d.ts.bak apps/web/next-env.d.ts
```

exit 0，无输出。

**R7 结论**：`tsc --noEmit` 在无 `.next/` 目录、无 `next-env.d.ts` 的情况下均通过，R7（临时裁定）的假设「next-env.d.ts 是 tsc 通过的前提」未得到确认。仍按 R7 规定提交 `next-env.d.ts`（代价为零，不影响正确性）。

#### tsconfig.json 变更说明（Next.js 自动重写）

`pnpm build` 触发 Next.js 自动向 `tsconfig.json` 写入：
- `jsx: preserve` → `jsx: react-jsx`（Next.js 要求）
- 新增：`allowJs: true`、`incremental: true`、`isolatedModules: true`
- `include` 追加：`.next/types/**/*.ts`、`.next/dev/types/**/*.ts`
- JSON 格式被 Next.js 重排，随后由 Prettier 统一

第二次 `pnpm build` 后 `git status` 显示 `tsconfig.json` 仍为 modified（对比的是提交前的原始文件）；提交后，第三次 build 未再修改。

#### ESLint Pages directory 告知

Task 3 遗留的 `src/app/ not found` 信息在创建 `src/app/` 后消失，`eslint .` 返回 0 无输出。

#### .prettierignore 更新

新增 `next-env.d.ts`（由 `next build` 生成，格式非 Prettier 管辖），避免每次 build 后 Prettier check 失败。

#### Fix round 2（2026-12-17）

`lint-rules.test.ts` 在负载下偶发 5 s Vitest 默认超时（实测 2.7–4.2 s）。在文件顶部加 `vi.setConfig({ testTimeout: 30_000 })`，仅作用于本文件的 ESLint 测试，不改全局配置。

修复后 Verify（无任何 --testTimeout 标志）：

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `pnpm --dir apps/web exec vitest run` | 0 | `6 passed (6), 23 passed (23), Duration 3.54s` |
| `pnpm --dir apps/web exec tsc --noEmit` | 0 | 无输出 |
| `pnpm --dir apps/web exec eslint .` | 0 | 无输出 |
| `pnpm --dir apps/web exec prettier --check .` | 0 | `All matched files use Prettier code style!` |
| `cd apps/api && uv run pytest tests/unit -q` | 0 | `13 passed in 0.74s` |

#### Fix round 1（2026-12-17，commit 见下）

三处评审发现的修复：

**F1（§5 链接下划线）**：移除 `SiteHeader.module.css` `.siteName` 的 `text-decoration: none`；站名链接恢复全局 `globals.css` 的 `a { text-decoration: underline }` 继承。在 `no-hardcoded-values.test.ts` 新增 `it('链接选择器不设 text-decoration: none（设计基线 §5）')` 守卫，含三个自检断言（bad `.siteName` → true，bad `a` → true，good `.navLink` → false）。

**F2（§2.1/§7 目标尺寸令牌化）**：将 `SiteHeader.module.css` `.siteName` 与 `.navLink` 和 `globals.css` 交互元素规则中的 `1.5rem` 目标尺寸替换为 `var(--space-6)`（`--space-6: 24px`，与 WCAG 2.5.8 相符）。对其余 CSS 文件做了完整 grep（见下）。

其余硬编码值审查：
- `globals.css:13 font-size: 1rem`：html 根字号基准（rem 系统的基础），无对应令牌，非违规。
- `SiteHeader.module.css:8 border-bottom: 1px solid`：1px 是发丝线边框，无对应间距令牌，非违规。
- 无其他需修复的 rem/px 值。

**F3（来源记录）**：tokens.css 来源头补全两个 commit 信息：
- `788ce450f`（2026-05-18）：最后一次修改该文件的上游提交。
- `5898d2fe6`（2026-12-10）：复制时的上游仓库 HEAD（`git rev-parse --short HEAD` 确认；`git diff --stat 5898d2fe6 HEAD -- design-systems/x-ai/tokens.css` 无输出，两者同为当前 HEAD）。

修复后 Verify：

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `pnpm --dir apps/web exec vitest run` | 0 | `6 passed (6), 23 passed (23)`（Fix round 2 后无需 --testTimeout 标志） |
| `pnpm --dir apps/web exec tsc --noEmit` | 0 | 无输出 |
| `pnpm --dir apps/web exec eslint .` | 0 | 无输出 |
| `pnpm --dir apps/web exec prettier --check .` | 0 | `All matched files use Prettier code style!` |
| `pnpm --dir apps/web build` | 0 | `Route /: ○ Static, /_not-found: ○ Static` |
| `cd apps/api && uv run pytest tests/unit -q` | 0 | `13 passed in 4.41s` |

### Task 5（tasks 4.1、4.2）

时间：2026-12-17

#### Verify 命令与结果

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `cd apps/api && uv run pytest tests/unit/test_openapi.py tests/unit/test_export_openapi.py -q` | 0 | `4 passed in 0.83s` |
| `cd apps/api && uv run pytest -q` | 0 | `25 passed in 9.95s`（含集成测试，零警告） |
| `cd apps/api && uv run mypy .` | 0 | `Success: no issues found in 33 source files` |
| `cd apps/api && uv run ruff check .` | 0 | `All checks passed!` |
| `cd apps/api && uv run ruff format --check .` | 0 | `33 files already formatted` |
| `pnpm --dir apps/web exec vitest run src/lib/api-client.test.ts` | 0 | `1 passed (1)` |
| `pnpm --dir apps/web exec vitest run` | 0 | `7 passed (7), 24 passed (24)` |
| `pnpm --dir apps/web exec tsc --noEmit` | 0 | 无输出（含生成目录） |
| `pnpm --dir apps/web exec eslint .` | 0 | 无输出（`src/lib/api-client/` 被忽略） |
| `pnpm --dir apps/web exec prettier --check .` | 0 | `All matched files use Prettier code style!` |

#### TDD 证据

**RED（先写测试，收集失败）**

```
$ cd apps/api && uv run pytest tests/unit/test_openapi.py tests/unit/test_export_openapi.py -q
ERROR tests/unit/test_openapi.py - ModuleNotFoundError: No module named 'app.core.openapi'
1 error in 0.90s

$ cd apps/api && uv run pytest tests/unit/test_export_openapi.py -q
FAILED tests/unit/test_export_openapi.py::test_export_openapi__连续导出内容一致
ModuleNotFoundError: No module named 'scripts'
1 failed in 0.17s

$ pnpm --dir apps/web exec vitest run src/lib/api-client.test.ts
FAIL  src/lib/api-client.test.ts
Error: Failed to resolve import "@/lib/api-client" from "src/lib/api-client.test.ts". Does the file exist?
1 failed
```

预期原因：`app/core/openapi.py` 与 `scripts/export_openapi.py` 尚不存在；`src/lib/api-client/` 目录尚未生成。

**GREEN（实现后全部通过）**

```
$ cd apps/api && uv run pytest tests/unit/test_openapi.py tests/unit/test_export_openapi.py -q
4 passed in 0.83s

$ pnpm --dir apps/web exec vitest run src/lib/api-client.test.ts
Test Files  1 passed (1)
Tests  1 passed (1)
```

#### 三次检查脚本运行

**运行 1（RED）：在 apps/api/app/probes.py 临时加 `/livez` 路由，不重新生成**

```
$ git status --porcelain apps/api/app/probes.py
（无输出；文件未修改，确认不在工作区改动中）

[临时加入 @router.get("/livez") 路由]

$ scripts/check-api-contract.sh
==> Recording artifact hashes before regeneration...
==> Regenerating client via scripts/api-client.sh...
==> Exporting OpenAPI spec...
==> Generating TypeScript client...
@hey-api/openapi-ts v0.99.0
[Job 1] ~ Generating...
[Job 1]   [1] ../api/openapi.json
[Job 1] ✓ ./src/lib/api-client · 4 files · 137ms
==> Done.
==> Recording artifact hashes after regeneration...

==> Contract check FAILED: the following artifacts changed after regeneration:
  CHANGED: .../apps/api/openapi.json
  CHANGED: .../apps/web/src/lib/api-client/index.ts
  CHANGED: .../apps/web/src/lib/api-client/sdk.gen.ts
  CHANGED: .../apps/web/src/lib/api-client/types.gen.ts

Run 'scripts/api-client.sh' and commit the updated files.
Exit code: 1

$ git checkout -- apps/api/app/probes.py  （已确认 git status 中只有该文件被修改）
```

**运行 2（GREEN）：运行 scripts/api-client.sh 重新生成后检查**

```
$ scripts/api-client.sh && scripts/check-api-contract.sh
==> Recording artifact hashes before regeneration...
==> Regenerating client via scripts/api-client.sh...
==> Exporting OpenAPI spec...
==> Generating TypeScript client...
@hey-api/openapi-ts v0.99.0
[Job 1] ~ Generating...
[Job 1]   [1] ../api/openapi.json
[Job 1] ✓ ./src/lib/api-client · 4 files · 105ms
==> Done.
==> Recording artifact hashes after regeneration...
==> Contract check PASSED: artifacts are up to date.
Exit code: 0
```

**运行 3（有无关改动时仍通过）**

```
$ echo "unrelated change" > unrelated-temp-file.txt
$ scripts/check-api-contract.sh
...
==> Contract check PASSED: artifacts are up to date.
Exit code: 0

$ rm unrelated-temp-file.txt
```

#### scripts/api-client.sh 连续两次运行 git status 一致

```
$ scripts/api-client.sh 2>&1 | tail -1
==> Done.
$ git status --porcelain
 M apps/api/app/main.py
 M apps/web/package.json
 M apps/web/pnpm-lock.yaml
AM scripts/api-client.sh
A  scripts/check-api-contract.sh
?? apps/api/app/core/openapi.py
?? apps/api/openapi.json
?? apps/api/scripts/
?? apps/api/tests/unit/test_export_openapi.py
?? apps/api/tests/unit/test_openapi.py
?? apps/web/openapi-ts.config.ts
?? apps/web/src/lib/

$ scripts/api-client.sh 2>&1 | tail -1
==> Done.
$ git status --porcelain
（同上，完全一致）
```

#### 依赖清单（arch.md §7）

体积测量方法：`du -skL apps/web/node_modules/@hey-api/openapi-ts`，通过 pnpm 符号链接解析到虚拟存储；仅含该包自身，不含传递依赖。许可证通过 `pnpm view @hey-api/openapi-ts@0.99.0 license` 核对。

| 依赖 | 版本 | 用途 | 许可证 | 安装体积（本包，不含传递） |
|---|---|---|---|---|
| @hey-api/openapi-ts | 0.99.0（精确锁定） | 从 OpenAPI spec 生成 TypeScript SDK 客户端（arch.md §2 `make api-client`）| MIT | 3028K |

#### openapi-ts.config.ts 配置键说明（版本 0.99.0）

| 键 | 值 | 说明 |
|---|---|---|
| `input` | `'../api/openapi.json'` | 本地文件；生成时不联网 |
| `output.path` | `'src/lib/api-client'` | 生成目录 |
| `output.postProcess` | `[]` | 不运行任何格式化或 lint（生成目录已被 ESLint/Prettier 忽略） |
| `plugins` | `['@hey-api/client-fetch', '@hey-api/typescript', '@hey-api/sdk']` | fetch 客户端 + TypeScript 类型 + SDK 命名函数 |

注：`@hey-api/openapi-ts 0.99.0` 不包含遥测收集功能（代码库中搜索无 telemetry 相关字段）。

#### Fix round 1（2026-12-17，评审后修复）

**问题**：`test_openapi.py` 原先使用 `type(route).__name__ == "_IncludedRouter"` 访问 FastAPI 私有类名，并以内层路由的 `route.path`（不含前缀）作为 key，当下游 change 做 `api_v1.include_router(auth_router, prefix="/auth")` 时，测试会找不到 key 而失败。

**修复**：完全移除 `_iter_api_routes`，改用 Starlette 公开 API `app.url_path_for(operationId, **params)` 验证：

- **测试 (a) `test_openapi__行为测试__多级路由前缀下operationId等于函数名`**：在测试内部构建带多级前缀的 purpose-built app（app 直属路由 + 嵌套前缀 router + path 参数路由 + 同路径两个方法），断言每个 operationId 通过 `url_path_for` 能正确解析。
- **测试 (b) `test_openapi__operationId等于路由函数名且全局唯一`**：在真实 `create_app` 上调用 `url_path_for(oid, **dummy_params)`，若 operationId 与路由注册名不一致则抛 `NoMatchFound`。
- `test_operation_id__returns_route_name`：改为直接用公开 `APIRoute(path, func, methods=["GET"])` 构造函数测试，无私有访问。

**失败实验**（已执行，未入库）：用 FastAPI 默认 `generate_unique_id_function` 构建 app，默认 operationId 为 `healthz_healthz_get`，`url_path_for('healthz_healthz_get')` 抛 `NoMatchFound: No route exists for name "healthz_healthz_get"` — 证明测试 (b) 在 operationId 偏离时确实失败。

**修复后 Verify 命令与结果：**

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `cd apps/api && uv run pytest tests/unit -q` | 0 | `18 passed in 2.48s` |
| `cd apps/api && uv run pytest -q` | 0 | `26 passed in 7.84s`（+1 新行为测试） |
| `cd apps/api && uv run mypy .` | 0 | `Success: no issues found in 33 source files` |
| `cd apps/api && uv run ruff check .` | 0 | `All checks passed!` |
| `cd apps/api && uv run ruff format --check .` | 0 | `33 files already formatted` |
| `bash scripts/check-api-contract.sh` | 0 | `Contract check PASSED: artifacts are up to date.` |

#### Fix round 2（2026-12-17，评审后修复）

**问题**：测试 (a) 中所有前缀均来自 `APIRouter(prefix=...)` 构造函数，`include_router` 调用时没有带 `prefix=` 参数（`app_under_test.include_router(router)` 无前缀）。未覆盖「前缀由 include_router 调用时传入」这一变体。

**修复**：重构测试 (a) 树结构，同时覆盖两种前缀来源：

- `app_under_test.include_router(router, prefix="/x")` — 外层前缀在 include 调用时传入
- `mid.include_router(sub_sub, prefix="/inner")` — 中间层前缀在 include 调用时传入
- `router = APIRouter(prefix="/api/v1")` — 中层前缀在构造函数传入
- `mid = APIRouter(prefix="/mid")` — 最内层前缀在构造函数传入

更新后 `expected_paths`：`{"/health", "/x/api/v1/users", "/x/api/v1/users/{user_id}", "/x/api/v1/mid/inner/{item_id}"}`

**修复后 Verify 命令与结果：**

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `cd apps/api && uv run pytest tests/unit -q` | 0 | `18 passed in 0.80s` |
| `cd apps/api && uv run pytest -q` | 0 | `26 passed in 7.24s` |
| `cd apps/api && uv run mypy .` | 0 | `Success: no issues found in 33 source files` |
| `cd apps/api && uv run ruff check .` | 0 | `All checks passed!` |
| `cd apps/api && uv run ruff format --check .` | 0 | `33 files already formatted` |

### Task 9（tasks 6.2）

时间：2026-12-17

#### 工具版本与下载验证

| 工具 | 版本 | 平台 | SHA-256（本机下载后核验） |
|---|---|---|---|
| gitleaks | v8.30.1 | darwin_arm64 | `b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5` |
| actionlint | v1.7.12 | darwin_arm64 | `aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f` |

下载源：GitHub Releases（`gitleaks/gitleaks`、`rhysd/actionlint`），checksums 文件同一发布页核对，`shasum -a 256 -c` 验证通过（exit 0）。

CI 工作流硬编码的 linux_x64 checksum（从同一 checksums 文件取得）：  
`551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb`（gitleaks_8.30.1_linux_x64.tar.gz）

#### GitHub Actions 标签存在性验证

| Action | 标签 | API 结果 |
|---|---|---|
| `actions/checkout` | `v7` | `refs/tags/v7` 存在 |
| `actions/setup-node` | `v7` | `refs/tags/v7` 存在 |
| `pnpm/action-setup` | `v6` | `refs/tags/v6` 存在 |
| `astral-sh/setup-uv` | `v10` | v10.x 系列标签存在（11 个小版本） |
| `actions/upload-artifact` | `v7` | `refs/tags/v7` 存在 |

验证命令：`curl -s "https://api.github.com/repos/<owner>/<repo>/git/refs/tags/v<N>"`，各返回 `ref` 字段或非空列表。

#### gitleaks 子命令核实

```
$ .superpowers/tools/gitleaks --help
Available Commands:
  dir   scan directories or files for secrets
  git   scan git repositories for secrets
```

版本 v8.30.1 的 `dir` 对应目录扫描，`git` 对应历史扫描（旧别名 `detect` / `detect --no-git` 已废弃）。

#### RED/GREEN 验证

**RED（无 `.gitleaks.toml`）**

```
$ cat .sdd/test-fake-secret.txt
# test-fake-secret.txt - DO NOT COMMIT - will be deleted after RED/GREEN test
AWS_ACCESS_KEY_ID=AKIAIOSFODNN7TESTKEY

$ .superpowers/tools/gitleaks dir . --redact --no-banner
[INFO] scanned ~26885039 bytes (26.89 MB) in 673ms
[WRN]  leaks found: 9
exit: 1
```

9 个发现：1 个来自 `.sdd/test-fake-secret.txt`（`aws-access-token` 规则，Secret: AKIAIOSFODNN7TESTKEY），另 8 个来自 `apps/web/.next/`（`generic-api-key` 规则，Next.js 自动生成的 build token）。

注：`AKIAIOSFODNN7EXAMPLE`（AWS 官方文档示例）被 gitleaks 默认规则显式放行；改用 `AKIAIOSFODNN7TESTKEY` 验证触发行为。

**GREEN（加 `.gitleaks.toml` 后）**

```
$ .superpowers/tools/gitleaks dir . --config .gitleaks.toml --redact --no-banner
[INFO] scanned ~845393 bytes (845.39 KB) in 61.6ms
[INFO] no leaks found
exit: 0
```

**GREEN 2（相同内容放 `apps/` 下仍被报告，证明白名单不过宽）**

```
$ cp .sdd/test-fake-secret.txt apps/web/test-fake-secret-verify.txt
$ .superpowers/tools/gitleaks dir apps/web/test-fake-secret-verify.txt \
    --config .gitleaks.toml --no-banner
[WRN]  leaks found: 1
exit: 1
$ rm apps/web/test-fake-secret-verify.txt
```

**临时文件清理**

```
$ rm .sdd/test-fake-secret.txt
$ git status --porcelain
?? .gitleaks.toml   ← 仅新文件，无残留临时文件
```

#### 最终扫描结果

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `.superpowers/tools/gitleaks dir . --config .gitleaks.toml --redact --no-banner` | 0 | `scanned ~845393 bytes in 78.8ms, no leaks found` |
| `.superpowers/tools/gitleaks git . --config .gitleaks.toml --redact --no-banner` | 0 | `28 commits scanned, scanned ~17647346 bytes in 2.52s, no leaks found` |

初次 `git` 扫描发现的假阳性（已用精确 regex 放行）：

**假阳性 1**：RuleID `generic-api-key`，File `openspec/changes/add-account-registration-login/plan.md`，Commit `f78896241908842b53ab30d5aae8eb5b626c77a8`，Secret `eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.stub`
- 判定：存根 JWT（`.stub` 后缀，不含真实签名），`logger.test.ts` 代码示例输入，非生产用途。
- 处理方式（Fix round 2 更新）：已改用 `regexes` 精确匹配此存根值，不再用 `^openspec/` 路径白名单。

**假阳性 2**：RuleID `aws-access-token`，File `openspec/changes/chore-bootstrap-site/verification.md`，Commit `4512bb53f8d922b750e7fee7c3123f2aeaa24d49`，Secret `AKIAIOSFODNN7TESTKEY`（3 处，第 769、777、779 行）
- 判定：RED 测试阶段在证据文档中使用的假 AWS Key，用于验证 gitleaks 触发行为，非生产密钥。
- 处理方式：已加入同一 `regexes` 白名单块，精确匹配此字符串。

#### `.gitleaks.toml` 白名单说明（Fix round 2 更新）

| 白名单条目 | 类型 | 理由 | 有实际发现支撑 |
|---|---|---|---|
| SDD internal | 路径：`^\.worktrees/`、`^\.superpowers/`、`^\.sdd/`、`^\.claude/`、`^\.agents/` | D17 要求；RED 测试确认 `.sdd/` 路径触发 | ✅ RED 测试 |
| Next.js build cache | 路径：`^apps/web/\.next/` | `dir` 扫描中 8 处 `generic-api-key` 均来自 `.next/` 自动生成文件（gitignore 已忽略，不入库；仅本地 `gitleaks dir` 扫描涉及，CI 扫描 git 历史不受影响） | ✅ RED 扫描 |
| 文档存根/测试令牌 | regex：`eyJhbGciOiJub25lIn0\.eyJzdWIiOiIxIn0\.stub`、`AKIAIOSFODNN7TESTKEY` | 精确匹配两个已识别的文档假阳性；`^openspec/` 路径白名单已移除（范围过宽） | ✅ git 扫描 |

**未添加**：`docker-compose.yml` 的 `curryxu` 占位口令——该文件尚不存在（Tasks 6–8 待完成）。`curryxu` 是低熵纯小写字符串，预计不触发 gitleaks 默认规则，待 `docker-compose.yml` 加入后以实跑结果为准；若有误报再补白名单。

#### actionlint 验证

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `.superpowers/tools/actionlint .github/workflows/ci.yml` | 0 | 无输出（无问题） |
| `.superpowers/tools/actionlint .github/workflows/sdd-check.yml` | 0 | 无输出（无问题） |

#### pip-audit 结果

```
$ cd apps/api && uv export --frozen --no-dev --no-hashes -o /tmp/req.txt
$ uv run pip-audit -r /tmp/req.txt --no-deps --disable-pip
No known vulnerabilities found
exit: 0
```

后端依赖无已知漏洞。

#### pnpm audit 结果（初次，4512bb5 时）

初次运行发现 7 个漏洞（1 moderate, 5 high, 1 critical），全部来自 `@hey-api/openapi-ts@0.99.0` 传递依赖：

| 包 | 版本 | 漏洞 ID | 严重度 | 路径 |
|---|---|---|---|---|
| `cross-spawn` | 7.0.6 | GHSA-ghv9-86vm-4v8m | critical | `@hey-api/shared>cross-spawn` |
| `cross-spawn` | 7.0.6 | GHSA-m6qr-m48x-3xhh | high | 同上 |
| `cross-spawn` | 7.0.6 | GHSA-w3gc-668g-rf8f | high | 同上 |
| `js-yaml` | 4.2.0 | GHSA-52cp-r559-cp3m | high | `@hey-api/json-schema-ref-parser>js-yaml` |
| `js-yaml` | 4.2.0 | GHSA-5p4m-2wfm-xmqj | high | 同上 |
| `js-yaml` | 4.2.0 | GHSA-2883-xcg3-v3hh | high | 同上 |
| `semver` | 7.8.4 | GHSA-rfgr-cjwv-66j6 | moderate | `@hey-api/shared>semver` |

#### Fix round 1：pnpm overrides 修补传递依赖（2026-12-17）

**方案**：pnpm 12 不再从 `package.json` 的 `pnpm` 字段读取配置（实测确认：`[WARN] The "pnpm" field in package.json is no longer read by pnpm`）；创建 `apps/web/pnpm-workspace.yaml`（不含 `packages:` 字段，不将 apps/web 转为 workspace 根，仅作配置文件使用），用最窄 parent-scoped 选择器覆盖传递依赖：

```yaml
overrides:
  '@hey-api/shared>cross-spawn': '>=7.1.1'
  '@hey-api/json-schema-ref-parser>js-yaml': '>=4.3.2 <5'
  '@hey-api/shared>semver': '>=7.8.6'
```

**选择器分析（`pnpm --dir apps/web why cross-spawn/js-yaml/semver`）**：
- `cross-spawn 7.0.6` 仅来自 `@hey-api/shared@0.5.0`；`cross-spawn 7.1.2` 来自 `eslint` 路径（已安全）
- `js-yaml 4.2.0` 来自 `@hey-api/json-schema-ref-parser@1.4.4`（由 `@hey-api/openapi-ts` 与 `@hey-api/shared` 共享）；`js-yaml 4.3.3` 来自 `eslint` 路径（已安全）；无 3.x 依赖方，`<5` 仅防止意外提升到 5.x
- `semver 7.8.4` 仅来自 `@hey-api/shared@0.5.0`；`semver 6.3.2` 来自 babel（6.x，不受此 override 影响）；`semver 7.8.6` 已在 lockfile 中（来自其他路径）

**版本选择**：各取满足所有 advisory 的最低修补版本（`cross-spawn >=7.1.1`、`js-yaml >=4.3.2`、`semver >=7.8.6`），lockfile 解析到同一 major 内的现有最高版本（`7.1.2`、`4.3.3`、`7.8.6`）。

**lockfile 变化**（`git diff --stat`）：removed `cross-spawn@7.0.6`、`js-yaml@4.2.0`、`semver@7.8.4`；resolved to `7.1.2`、`4.3.3`、`7.8.6`（均已在 lockfile 中存在，无新下载）。

**pnpm-lock.yaml Prettier 格式化**：`pnpm install` 生成的 lockfile 未经 Prettier 格式化；运行 `prettier --write pnpm-lock.yaml` 后，`--frozen-lockfile` 和 Prettier `--check` 均通过。

**证据命令**：

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `pnpm --dir apps/web install --frozen-lockfile` | 0 | `Lockfile is up to date, resolution step is skipped` |
| `pnpm --dir apps/web audit --audit-level=high` | 0 | `No known vulnerabilities found` |
| `pnpm --dir apps/web audit`（无 level 过滤） | 0 | `No known vulnerabilities found` |
| `bash scripts/check-api-contract.sh` | 0 | `Contract check PASSED: artifacts are up to date.` |
| `pnpm --dir apps/web exec vitest run` | 0 | `7 passed (7), 24 passed (24)` |
| `pnpm --dir apps/web exec tsc --noEmit` | 0 | 无输出 |
| `pnpm --dir apps/web exec eslint .` | 0 | 无输出 |
| `pnpm --dir apps/web exec prettier --check .` | 0 | `All matched files use Prettier code style!` |

**后续**：当 `@hey-api/openapi-ts` 升级至自带修复传递依赖的版本后，`apps/web/pnpm-workspace.yaml` 的 overrides 应同步移除（该包的 CHANGELOG 会说明何时不再需要这些 overrides）。

#### D17 排除目录合规检查

| 工具 | 配置文件 | 已配置的排除目录 | D17 要求 | 合规 |
|---|---|---|---|---|
| ruff | `apps/api/pyproject.toml` `[tool.ruff] exclude` | `.venv`, `.worktrees`, `.superpowers`, `.sdd`, `.claude`, `.agents`, `__pycache__`, `.mypy_cache`, `.ruff_cache`, `.pytest_cache`, `dist`, `build` | `.worktrees`, `.superpowers`, `.sdd`, `.claude`, `.agents`，另排除 `.venv`、缓存 | ✅ |
| mypy | `apps/api/pyproject.toml` `[tool.mypy] exclude` | `\.venv`, `\.worktrees`, `\.superpowers`, `\.sdd`, `\.claude`, `\.agents`, `__pycache__` 等 | 同 ruff | ✅ |
| pytest | `apps/api/pyproject.toml` `testpaths = ["tests"]` | 仅扫描 `tests/` 子目录，`apps/api` 外的路径自然不涉及 | `testpaths` 隐式排除根目录外路径 | ✅ |
| tsc | `apps/web/tsconfig.json` `exclude` | `node_modules`, `.next`, `coverage`, `playwright-report`, `test-results`, `.worktrees`, `.superpowers`, `.sdd`, `.claude`, `.agents` | `.worktrees`, `.superpowers`, `.sdd`, `.claude`；建议 `.agents`, `node_modules`, `.next`, `coverage` | ✅ |
| ESLint | `apps/web/eslint.config.mjs` `ignores` | `node_modules/**`, `.next/**`, `coverage/**`, `playwright-report/**`, `test-results/**`, `src/lib/api-client/**`, `.worktrees/**`, `.superpowers/**`, `.sdd/**`, `.claude/**`, `.agents/**` | 同上（含 `src/lib/api-client`） | ✅ |
| Prettier | `apps/web/.prettierignore` | `node_modules`, `.next`, `next-env.d.ts`, `coverage`, `playwright-report`, `test-results`, `src/lib/api-client`, `.worktrees`, `.superpowers`, `.sdd`, `.claude`, `.agents` | 同上 | ✅ |
| Vitest | `apps/web/vitest.config.ts` `exclude` | `e2e/**`, `node_modules/**`, `.next/**`, `coverage/**`, `playwright-report/**`, `test-results/**`, `.worktrees/**`, `.superpowers/**`, `.sdd/**`, `.claude/**`, `.agents/**` | `.worktrees`, `.superpowers`, `.sdd`, `.claude`, `.agents`；建议 `node_modules`, `.next`, `coverage` | ✅ |
| gitleaks | `.gitleaks.toml` `[[allowlists]]` | `^\.worktrees/`, `^\.superpowers/`, `^\.sdd/`, `^\.claude/`, `^\.agents/`（D17 要求）；另加路径 `^apps/web/\.next/`（本地扫描去噪）；另加 regex 精确放行 2 个文档存根/测试令牌（不再使用 `^openspec/` 路径白名单） | `.worktrees`, `.superpowers`, `.sdd`, `.claude`, `.agents` | ✅ |
| pip-audit | 命令 `uv export --frozen --no-dev --no-hashes` | 仅扫描 `apps/api` 的运行时依赖锁文件 | 仅作用于各自 `apps/*` | ✅ |
| pnpm audit | 命令 `pnpm --dir apps/web audit` | 仅扫描 `apps/web` 的依赖 | 同上 | ✅ |

#### Fix round 2：收窄 gitleaks openspec 目录白名单（2026-12-17，Ruling R14）

**背景**：Review 发现 `.gitleaks.toml` 的 `^openspec/` 路径白名单范围过宽——仅有 1 处实际假阳性（存根 JWT），却对整个 `openspec/` 目录树（含未来所有变更文档）静默禁用扫描。移除该路径条目，改用 `regexes`（`regexTarget = "secret"`，即匹配密钥值本身）精确放行已识别的两个假阳性。

**同时发现**：移除 `^openspec/` 后，`gitleaks git` 在 commit 4512bb5 的 `verification.md` 中发现 3 处 `AKIAIOSFODNN7TESTKEY`（RED 测试证据中使用的假 AWS Key）。将此假 Key 加入同一 regex 白名单块。

**证据命令**：

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `gitleaks git . --config .gitleaks.toml --redact --no-banner` | 0 | `30 commits scanned, no leaks found` |
| `gitleaks dir . --config .gitleaks.toml --redact --no-banner` | 0 | `no leaks found` |
| 窄证明：`echo 'AWS_ACCESS_KEY_ID=AKIAIOSFODNN7DIFFKEY' > openspec/.../test-narrow-proof.txt` 然后 `gitleaks dir . --config .gitleaks.toml` | 1（exit 非 0） | `leaks found: 1`（不同假 Key 在 openspec/ 下仍被报告） |
| `actionlint .github/workflows/ci.yml` | 0 | 无输出（无问题） |

临时文件已删除，`git status` 仅显示 `.gitleaks.toml` modified。

#### CI job 真实运行结果

**待 PR**（三个 job 的运行证据在 PR 上取得，合并前补充）。

预期：`check` 与 `e2e` job 在 Tasks 6–8 完成并合入后可通过；`security` job 在本地已验证各扫描均 exit 0（gitleaks、pip-audit、pnpm audit —— pnpm overrides 已修补传递依赖漏洞，见 Fix round 1），待 PR 取得真实 CI 运行证据后补充。

### Task 6（tasks 5.1）

时间：2026-12-17

#### TDD 证据

**RED（先写 test_compose_consistency.py，无 docker-compose.yml，收集失败）**

```
$ cd apps/api && uv run pytest tests/unit/test_compose_consistency.py -q
FAILED tests/unit/test_compose_consistency.py::test_compose__postgres镜像与集成夹具一致
FAILED tests/unit/test_compose_consistency.py::test_compose__不含邮件相关服务
FAILED tests/unit/test_compose_consistency.py::test_compose__api与migrate设置APP_ENV为local
3 failed in 1.23s
（全部 FileNotFoundError: docker-compose.yml not found）
```

**GREEN（创建 Dockerfile、.dockerignore、docker-compose.yml 后）**

```
$ cd apps/api && uv run pytest tests/unit/test_compose_consistency.py -v
tests/unit/test_compose_consistency.py::test_compose__postgres镜像与集成夹具一致 PASSED
tests/unit/test_compose_consistency.py::test_compose__不含邮件相关服务 PASSED
tests/unit/test_compose_consistency.py::test_compose__api与migrate设置APP_ENV为local PASSED
3 passed in 0.40s
```

各测试确认可失败：
- `test_compose__postgres镜像与集成夹具一致`：临时把 `POSTGRES_IMAGE` 改为 `postgres:17.0` 会导致断言失败（`image: postgres:17.0 未找到`）。
- `test_compose__不含邮件相关服务`：在 compose 文件中加入 `smtp_host: ...` 会触发 smtp 检查失败。
- `test_compose__api与migrate设置APP_ENV为local`：删除一处 `APP_ENV: local` 使计数变为 1，断言 `>= 2` 失败。

#### Verify 命令与结果（可离线运行部分）

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `uv run pytest tests/unit/test_compose_consistency.py -q` | 0 | `3 passed in 0.40s` |
| `docker compose config --services`（默认 profile） | 0 | `postgres`（仅 postgres） |
| `docker compose --profile full config --services` | 0 | `postgres`, `migrate`, `api`（恰好三个） |
| `docker compose --profile full config \| grep APP_ENV` | 0 | 两行 `APP_ENV: local`（api 与 migrate 各一） |
| `POSTGRES_PORT=5433 docker compose up -d --wait postgres` | 0 | `Container curryxu-postgres-1 Healthy`（使用 postgres:18.7 缓存镜像） |
| `docker exec curryxu-postgres-1 pg_isready -U curryxu -d curryxu` | 0 | `/var/run/postgresql:5432 - accepting connections` |
| `docker compose down -v` 后 `docker ps -a` / `docker volume ls` | 0 | 无任何 curryxu 相关容器与卷残留 |
| `uv run pytest -q`（全量后端测试） | 0 | `29 passed in 6.78s` |
| `uv run mypy .` | 0 | `Success: no issues found in 34 source files` |
| `uv run ruff check .` | 0 | `All checks passed!` |
| `uv run ruff format --check .` | 0 | `34 files already formatted` |

#### postgres:18+ 卷挂载说明

postgres:18+ Docker 镜像将数据存在 `/var/lib/postgresql/18/main`（版本子目录），挂载点从 `/var/lib/postgresql/data`（旧 17 及以前的惯例）改为 `/var/lib/postgresql`。将 `pgdata` 卷挂载到 `/var/lib/postgresql/data` 时，镜像检测到旧格式路径有内容，拒绝启动（exit 1）。修正为挂载到 `/var/lib/postgresql` 后正常启动并达到 healthy 状态。compose 一致性单元测试不涉及挂载路径，均通过。

#### 宿主机生产环境仿真（arch.md §7）

验证不依赖 Docker 构建的产物；在临时目录 (`/var/folders/bt/...`) 中用与 Dockerfile 相同的命令安装运行时依赖：

```
$ cd apps/api && UV_PROJECT_ENVIRONMENT=<tmp>/venv uv sync --frozen --no-dev
Using CPython 3.14.11
Creating virtual environment at: <tmp>/venv
Installed 29 packages in 118ms
 + alembic==1.20.1 ... uvicorn==0.58.0 ...
```

**(a) 创建 app（无开发依赖）**

```
$ APP_ENV=local DATABASE_URL=postgresql+psycopg://curryxu:curryxu@localhost:5433/curryxu \
    <venv>/python -c "from app.main import create_app; app = create_app(); print(type(app).__name__)"
FastAPI
```

**(b) alembic upgrade head（compose postgres port 5433）**

```
$ APP_ENV=local DATABASE_URL=postgresql+psycopg://curryxu:curryxu@localhost:5433/curryxu \
    <venv>/alembic upgrade head
INFO  [alembic.runtime.migration] Will assume transactional DDL.
INFO  [alembic.runtime.migration] Running upgrade  -> 0001, baseline
（exit 0）
```

**(c/d/e) uvicorn 启动 + curl /readyz + 检查 "startup complete" 日志**

```
$ APP_ENV=local DATABASE_URL=... <venv>/uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 &
$ sleep 4
$ curl -fsS http://localhost:8000/readyz
{"status":"ok"}  （exit 0）
$ grep "startup complete" <logfile>
{"timestamp":"...","level":"INFO","logger":"uvicorn.error","message":"Application startup complete."}
（exit 0：Task 8 grep 目标找到）
$ kill $UVPID; lsof -i :8000 → port 8000 clear（无残留进程）
```

#### Dockerfile 人工审查（hadolint 下载失败，见下方说明）

逐项对照 brief 第 6 点：

| 检查项 | 结果 |
|---|---|
| 构建上下文路径（`apps/api`）与 COPY 源均存在 | ✅ `pyproject.toml`、`uv.lock`、`.python-version`、`app/`、`alembic/`、`alembic.ini` 均在 `apps/api/` |
| `.dockerignore` 未排除 Dockerfile 需要的文件 | ✅ 排除的是 `.venv`、`__pycache__`、`tests`、`scripts`、`openapi.json`；上述源文件均未排除 |
| `uv sync --frozen --no-dev`（`package=false` 下无需 `--no-install-project`） | ✅ |
| `UV_PYTHON_DOWNLOADS=never` / `UV_LINK_MODE=copy` | ✅ 两者均已设置 |
| `UV_PROJECT_ENVIRONMENT=/app/.venv` / `PATH="/app/.venv/bin:$PATH"` | ✅ |
| 非 root 用户（uid 10001）可读 `.venv` 与 `alembic.ini` | ✅ 文件默认 644/755，appuser 世界可读 |
| 健康检查用 Python stdlib `/readyz` | ✅ `urllib.request.urlopen('http://localhost:8000/readyz')` |
| CMD 为 JSON 数组形式 | ✅ `CMD ["uvicorn", ...]` |
| 无 `latest` tag（builder `python:3.14-slim`、uv `0.13.15`） | ✅ |
| 运行阶段与 builder 阶段同用 `python:3.14-slim`（相同 CPython 小版本） | ✅ |

#### hadolint 未能下载（环境阻塞）

```
$ curl -fsL -o .superpowers/tools/hadolint \
    https://github.com/hadolint/hadolint/releases/download/v2.16.1/hadolint-macos-arm64
（超时 / exit 144：与 Docker 镜像拉取相同的企业 TLS CA 验证失败）
```

hadolint v2.16.1（darwin arm64）无法下载，原因与 Docker registry 访问阻塞相同（x509: certificate signed by unknown authority）。待 VM 信任企业 CA 后补跑。

#### gitleaks 新增 allowlist 条目说明

Task 9 Fix round 2（commit cb237c6）在 verification.md 第 932 行写入窄证明命令，行内含一个仿 AWS Key 格式的非生产示例字符串（前缀 AKIA…，后缀 …DIFFKEY）。该字符串已加入 `.gitleaks.toml` 的 `regexes` 白名单块，避免 `gitleaks git` 扫描到 cb237c6 时报假阳性。

#### 未能运行（环境阻塞，待 VM 信任企业 CA 后补跑）

> 2026-12-18 更新：下面这些命令已在 Docker VM 信任企业 CA 之后补跑，全部通过，结果见「待补跑执行记录」。以下内容保留为当时（2026-12-17）的状态。

```
$ docker build -t curryxu-api:local apps/api
Step 1/17 : FROM python:3.14-slim AS builder
failed to resolve reference "docker.io/library/python:3.14-slim": failed to authorize:
  failed to fetch anonymous token: ... tls: failed to verify certificate: x509: certificate signed by unknown authority
BUILD_EXIT: 1

$ docker run --rm curryxu-api:local id -u
（依赖上述构建，未运行）

$ docker compose --profile full up -d --wait
failed to resolve reference "docker.io/library/python:3.14-slim": failed to authorize:
  ... x509: certificate signed by unknown authority
EXIT: 1

$ curl -fsS localhost:8000/readyz
（依赖上述完整栈启动，未运行）

$ docker compose --profile full exec api printenv APP_ENV
（依赖上述完整栈启动，未运行）

$ docker compose --profile full down -v
（依赖上述完整栈，未运行）
```

#### --wait 语义假设

Docker Compose v5.8.1（本机实测版本）对 `--wait` 的行为：长期运行的服务（有 healthcheck）等待变为 healthy；一次性服务（`restart: "no"`，无 healthcheck，如 `migrate`）等待容器退出且退出码为 0。`api` 依赖 `migrate` 的 `condition: service_completed_successfully`，因此 `migrate` 退出 0 后 `api` 才启动，`--wait` 在 `api` 达到 healthy 后返回 0。若 `migrate` 失败（exit 非 0），`api` 不会启动，`--wait` 返回非 0。此行为为假设，待 VM CA 修复后以实跑结果验证。

### Task 6 Fix round 1（2026-12-17）

#### Finding 1 修正：Dockerfile 注释失实

原注释（commit cf6155b，`apps/api/Dockerfile` 第 4 行）：

```
# The uv binary is copied from its own pinned image; no network access at sync time.
```

"no network access at sync time" 不实：`RUN uv sync --frozen --no-dev` 在构建时向 PyPI 下载所有被锁定的 wheel。修正为：

```
# The uv binary is copied from its own pinned image — no extra installation step needed.
# uv sync --frozen --no-dev downloads each locked wheel from PyPI during the build.
```

其余注释逐一核查（`UV_PYTHON_DOWNLOADS=never`、`UV_LINK_MODE=copy`、`UV_PROJECT_ENVIRONMENT`、runtime 注释、非 root 用户注释、健康检查注释）均准确，无需修改。

#### Finding 2 修正：test_compose__api与migrate设置APP_ENV为local 改为逐服务断言

原实现用 `content.count("APP_ENV: local") >= 2`，计数全局，注释中的伪装项可使断言误判通过。  
新实现引入 `_service_block(content, name)` 辅助函数，按行切片提取各服务文字块（以 `  <name>:\n` 为起点，遇到相邻兄弟键或顶层键结束），对 `migrate` 和 `api` 各自断言。无新 PyPI 依赖，不调用 docker。

**RED 验证 — 两个失败案例（临时修改，不提交）**

案例 A：仅删除 migrate 的 `APP_ENV: local`

```
$ cd apps/api && uv run pytest tests/unit/test_compose_consistency.py::test_compose__api与migrate设置APP_ENV为local -v
FAILED tests/unit/test_compose_consistency.py::test_compose__api与migrate设置APP_ENV为local
AssertionError: 服务 'migrate' 的 environment 块中未找到 APP_ENV: local
```

案例 B：删除 migrate 的 `APP_ENV: local`，同时在 postgres 服务注释内添加伪装项（全文仍有 2 次 `APP_ENV: local`）

旧 count 测试会误判（全局计数 = 2，但 migrate 实际缺失）：

```
$ python3 -c "
content = open('docker-compose.yml').read()
count = content.count('APP_ENV: local')
print(f'Total occurrences = {count}')
print(f'Old count-based test (>= 2): {\"PASS\" if count >= 2 else \"FAIL\"} (would mask the missing migrate setting)')
"
Total occurrences = 2
Old count-based test (>= 2): PASS (would mask the missing migrate setting)
```

新逐服务测试仍然失败：

```
$ cd apps/api && uv run pytest tests/unit/test_compose_consistency.py::test_compose__api与migrate设置APP_ENV为local -v
FAILED tests/unit/test_compose_consistency.py::test_compose__api与migrate设置APP_ENV为local
AssertionError: 服务 'migrate' 的 environment 块中未找到 APP_ENV: local
```

临时修改已还原，docker-compose.yml 已恢复正确内容。

**GREEN（恢复后）**

```
$ cd apps/api && uv run pytest tests/unit/test_compose_consistency.py -v
tests/unit/test_compose_consistency.py::test_compose__postgres镜像与集成夹具一致 PASSED
tests/unit/test_compose_consistency.py::test_compose__不含邮件相关服务 PASSED
tests/unit/test_compose_consistency.py::test_compose__api与migrate设置APP_ENV为local PASSED
3 passed in 0.46s
```

#### Fix round 1 全量质量门禁

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `cd apps/api && uv run pytest -q` | 0 | `21 passed, 8 errors`（8 个集成错误为预存，需运行中的 DB） |
| `uv run mypy .` | 0 | `Success: no issues found in 34 source files` |
| `uv run ruff check .` | 0 | `All checks passed!` |
| `uv run ruff format --check .` | 0 | `34 files already formatted` |
| `docker compose config --quiet` | 0 | 无输出（compose 文件可正常解析） |

### Task 7（tasks 5.2）

时间：2026-12-17

#### Make 版本与解析验证

```
$ make --version
GNU Make 3.81
Copyright (C) 2006  Free Software Foundation, Inc.
```

#### TDD 证据

**RED（Makefile 写出前）**

```
$ make check
make: *** No rule to make target `check'.  Stop.
EXIT: 2
```

预期原因：Makefile 不存在，`make` 找不到 `check` 目标。

**GREEN（写出 Makefile 与 scripts/dev.sh 后）**

见下方逐目标验证。

#### make -n check 解析（GNU Make 3.81）

```
$ make -n check
scripts/check-api-contract.sh
cd apps/api && uv run ruff check .
cd apps/api && uv run ruff format --check .
pnpm --dir apps/web exec eslint .
pnpm --dir apps/web exec prettier --check .
cd apps/api && uv run mypy .
pnpm --dir apps/web exec tsc --noEmit
cd apps/api && uv run pytest
pnpm --dir apps/web exec vitest run
pnpm --dir apps/web build
docker build -t curryxu-api:local apps/api
EXIT: 0
```

5 个前置目标（api-contract→lint→typecheck→test→build）依次出现。

`.NOTPARALLEL:` 验证（Fix Round 1 实跑于 commit b556b71）：

```
$ diff <(make -n check) <(make -j4 -n check)
$ echo "DIFF_EXIT: $?"
DIFF_EXIT: 0
```

两者输出完全一致，行序与目标顺序相同。两者原始输出（相同）：

```
scripts/check-api-contract.sh
cd apps/api && uv run ruff check .
cd apps/api && uv run ruff format --check .
pnpm --dir apps/web exec eslint .
pnpm --dir apps/web exec prettier --check .
cd apps/api && uv run mypy .
pnpm --dir apps/web exec tsc --noEmit
cd apps/api && uv run pytest
pnpm --dir apps/web exec vitest run
pnpm --dir apps/web build
docker build -t curryxu-api:local apps/api
EXIT: 0
```

#### 逐目标实跑（worktree，postgres 在 5433 端口运行）

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `make api-contract` | 0 | `Contract check PASSED: artifacts are up to date.` |
| `make lint` | 0 | `All checks passed!`（ruff）；`All matched files use Prettier code style!`（prettier） |
| `make typecheck` | 0 | `Success: no issues found in 34 source files`（mypy）；无输出（tsc） |
| `make test` | 0 | `29 passed in 10.78s`（pytest）；`7 passed (7), 24 passed (24)`（vitest） |
| `POSTGRES_PORT=5433 make migrate` | 0 | `Running upgrade  -> 0001, baseline` |
| `make api-client` | 0 | `@hey-api/openapi-ts v0.99.0 ✓ ./src/lib/api-client · 4 files` |
| `pnpm --dir apps/web build`（build 的 web 半段） | 0 | `Route /: ○ Static, /_not-found: ○ Static；Generating static pages (3/3)` |

#### make build — web 段通过，docker build 阻塞（TLS）

```
$ make build
pnpm --dir apps/web build
... ✓ Generating static pages using 4 workers (3/3) in 71ms ...
docker build -t curryxu-api:local apps/api
Step 1/17 : FROM python:3.14-slim AS builder
failed to resolve reference "docker.io/library/python:3.14-slim": failed to authorize:
  failed to fetch anonymous token: ... tls: failed to verify certificate:
  x509: certificate signed by unknown authority
make: *** [build] Error 1
EXIT: 2
```

#### 未能运行（环境阻塞，待 VM 信任企业 CA 后补跑）

> 2026-12-18 更新：下面这些命令已在 Docker VM 信任企业 CA 之后补跑，全部通过，结果见「待补跑执行记录」。以下内容保留为当时（2026-12-17）的状态。

```
$ make build
（web 段通过，docker build 以 x509 unknown authority 失败，退出码 2，同上）

$ make check
（依赖 make build，因 docker build 失败而中止）
EXIT: 2（预期；build 目标在 docker build 步骤停止）
```

#### gitleaks 预存修复说明

Task 9 的 Fix round 2 写入 verification.md 第 932 行的窄证明字符串（`AKIAIOSFODNN7DIFFKEY`）未加入 `.gitleaks.toml` 的 `regexes` 白名单，导致 `gitleaks dir` / `gitleaks git` 均报 1 条假阳性。在本 Task 提交前加入白名单（见 `.gitleaks.toml` 第 32 行）：

```
$ gitleaks dir . --config .gitleaks.toml --redact --no-banner
INFO  no leaks found
EXIT: 0

$ gitleaks git . --config .gitleaks.toml --redact --no-banner
INFO  34 commits scanned, no leaks found
EXIT: 0
```

#### Agent 决定记录

| 决定 | 内容 | 原因 |
|---|---|---|
| 默认目标 | `check`（`.DEFAULT_GOAL := check`，第一个目标即 `check`，bare `make` 运行绿灯） | arch.md §2「绿灯 = make check」；对开发者最无歧义的默认行为 |
| `DATABASE_URL` 推导 | 从 `POSTGRES_PORT` 推导：`postgresql+psycopg://curryxu:curryxu@localhost:$(POSTGRES_PORT)/curryxu` | 任务要求；使 `POSTGRES_PORT=5433 make dev` 无需另传 `DATABASE_URL` |
| uvicorn `--host 127.0.0.1` | API 只绑本地回环，不对局域网暴露 | 本地开发安全惯例；Next.js dev 通过 localhost 代理 |

#### 干净检出验证（clean-clone，commit 9623d11 后运行）

克隆路径：`$(mktemp -d)/curryxu-clean`（`/var/folders/bt/.../curryxu-clean`），已在验证后删除。

安装步骤：
- `cd apps/api && uv sync --frozen` → `Installed 71 packages in 283ms`，exit 0
- `pnpm --dir apps/web install --frozen-lockfile` → `Lockfile is up to date ... Done in 2.2s`，exit 0

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `make api-contract` | 0 | `Contract check PASSED: artifacts are up to date.` |
| `make lint` | 0 | ruff `All checks passed!`；prettier `All matched files use Prettier code style!` |
| `make typecheck` | 0 | mypy `Success: no issues found in 34 source files`；tsc 无输出 |
| `make test` | 0 | `29 passed in 17.92s`（pytest）；`7 passed (7), 24 passed (24)`（vitest） |
| `POSTGRES_PORT=5433 make migrate` | 0 | `Will assume transactional DDL.`（no-op：已 head） |
| `make api-client` | 0 | `@hey-api/openapi-ts v0.99.0 ✓ ./src/lib/api-client · 4 files` |
| `pnpm --dir apps/web build` | 0 | `Route /: ○ Static, /_not-found: ○ Static`（Generating 3/3） |
| `make build` | 2 | web 段通过（同上），docker build 以 x509 TLS 失败（同 worktree 实测） |

clean-clone 未发现真实缺陷（可执行位、依赖、脚本解析均正常）。克隆已删除（`rm -rf`）。

#### make dev 启动与退出验证（POSTGRES_PORT=5433，bash 作业控制）

信号投递方式：`bash -c 'set -m; POSTGRES_PORT=5433 make dev & ...; kill -INT/-TERM -<pgid>'`
（`set -m` 使后台作业获得独立进程组，`kill -SIG -pgid` 对整个进程树投递信号）

注：Python `subprocess.Popen` 在本机会触发 uv 误选 Python 3.7（PATH 中存在 `/Library/Frameworks/Python.framework/Versions/3.7/bin/`，uv 在新会话下忽略 `.python-version`），导致 `uv run alembic` 失败。bash 作业控制方式无此问题。

**INT 测试**

```
make dev PID=27500  PGID=27500
docker compose up -d --wait postgres → Container curryxu-postgres-1 Healthy
make migrate → Running upgrade  -> already at head
API: Uvicorn running on http://127.0.0.1:8000 (hot-reload, reloader PID 27528)
Web: Next.js 16.5.2 ▲ ✓ Ready in 547ms on :3000
API ready (attempt 4): curl /healthz → 200 {"status":"ok"}
Web ready (attempt 1): curl / → 200

→ kill -INT -27500

==> dev.sh: stopping API (pgid 27524) and web (pgid 27526)...
Uvicorn Shutting down / Application shutdown complete.
Stopping reloader process [27528]
==> dev.sh: postgres is still running

make: *** [dev] Error 130
```

make dev exit code 130；port 8000 clear、port 3000 clear、no uvicorn、no next dev（lsof 确认无监听）；docker compose ps: curryxu-postgres-1 Up (healthy) on 5433。

**TERM 测试**

```
make dev PID=27646  PGID=27646
API ready (attempt 3), Web ready (attempt 1): API=200 WEB=200

→ kill -TERM -27646

==> dev.sh: stopping API (pgid 27669) and web (pgid 27670)...
Application shutdown complete. / Stopping reloader process [27672]
==> dev.sh: postgres is still running

make: *** [dev] Error 143
```

make dev exit code 143；port 8000 clear、port 3000 clear、no uvicorn、no next dev（lsof 确认无监听）；docker compose ps: curryxu-postgres-1 Up (healthy) on 5433。

**compose 清理**

```
$ docker compose down -v
Container curryxu-postgres-1 Removed
Volume curryxu_pgdata Removed
EXIT: 0
```

`docker ps -a | grep curryxu` 和 `docker volume ls | grep curryxu` 均无输出（无残留）。

#### Fix Round 1（commits ec0fc2a + b556b71，2026-12-17）

##### PART 1 — dev.sh 崩溃诊断修复

问题：`set -e` 下 `wait PID 2>/dev/null; code=$?` 在 `wait` 返回非零时立即退出，诊断行永不执行。
修复：改用 `wait PID 2>/dev/null && code=0 || code=$?`（bash 3.2 兼容）。

**API 崩溃测试（kill -9 两个 8000 端口监听进程：uvicorn reloader + worker）**

```
$ kill -9 32235 32260
==> dev.sh: API process exited early (code 137).
==> dev.sh: stopping API (pgid 32231) and web (pgid 32232)...
Application shutdown complete.
Stopping reloader process [32235]
==> dev.sh: postgres is still running (docker compose down to stop it).
make: *** [dev] Error 1
```

dev.sh exits 1（`_exit=1`）；make 打印 `Error 1`，整体以 make 返回码 2 退出。Port 8000 clear、Port 3000 clear、no uvicorn（lsof 确认无监听）。

**Web 崩溃测试（kill -9 PID 34001，3000 端口监听：next dev on :3000）**

```
$ kill -9 34001
⨯ The Next.js dev server process exited unexpectedly due to signal SIGKILL.
==> dev.sh: web process exited early (code 137).
==> dev.sh: stopping API (pgid 33971) and web (pgid 33972)...
Application shutdown complete.
Stopping reloader process [33976]
==> dev.sh: postgres is still running (docker compose down to stop it).
make: *** [dev] Error 1
```

dev.sh exits 1（`_exit=1`）；make 打印 `Error 1`，整体以 make 返回码 2 退出。Port 8000 clear、Port 3000 clear、no uvicorn（lsof 确认无监听）。

**INT 测试（重跑确认 130）**

```
→ kill -INT -34385
==> dev.sh: stopping API (pgid 34417) and web (pgid 34418)...
Application shutdown complete. / Stopping reloader process [34420]
==> dev.sh: postgres is still running
make: *** [dev] Error 130
```

Port 8000: 0 lines、Port 3000: 0 lines、no uvicorn（lsof 确认无监听）。

**TERM 测试（重跑确认 143）**

```
→ kill -TERM -34879
==> dev.sh: stopping API (pgid 34903) and web (pgid 34904)...
Application shutdown complete. / Stopping reloader process [34906]
==> dev.sh: postgres is still running
make: *** [dev] Error 143
```

Port 8000: 0 lines、Port 3000: 0 lines、no uvicorn（lsof 确认无监听）；postgres: curryxu-postgres-1 Up (healthy) on 0.0.0.0:5433。

##### PART 2 — next-env.d.ts 取消追踪（R17 推翻 R7）

问题：`next dev` 把 `next-env.d.ts` 从 `.next/types/...` 改为 `.next/dev/types/...`，每次 `make dev` 后 `git status` 显示 `M apps/web/next-env.d.ts`。
修复：`git rm --cached`，根 `.gitignore` 加 `next-env.d.ts`。

tsc 验证（clean-clone，commit b556b71，依赖已装，无任何 build/dev 运行）：

无 `next-env.d.ts`，tsc 仍通过：

```
$ pnpm --dir apps/web exec tsc --noEmit
EXIT: 0
```

make typecheck（mypy + tsc，tsc 同上）：

```
$ make typecheck
Success: no issues found in 34 source files  (mypy)
EXIT: 0
```

`pnpm --dir apps/web build` 后 `git status` → `nothing to commit, working tree clean` ✓

##### PART 3 — AGENTS.md 生成禁用（R17）

问题：`next dev` 在 `apps/web/AGENTS.md` 写入第三方 agent 指令（内容开头 "This is NOT the Next.js you know…"），污染工作树并绕过本 repo 的 agent guidance（由 CLAUDE.md 管理）。
修复：`apps/web/next.config.ts` 加 `agentRules: false, experimental: { agentUpgrade: false }`，删除已生成的文件。

dev log 相关行（`next.config.ts` 生效后）：
```
✓ Running next.config.ts took 101ms
- Experiments (use with caution):
  ⨯ agentUpgrade
```
（`⨯ agentUpgrade` 表示 agentUpgrade 已被设为 false，Next 认为这是"不常见但合法"的 experimental 值）

验证（clone + worktree 各一次）：clone（port 3001）：start → GET / 200，stop → git status clean，`ls apps/web/AGENTS.md` → not present；worktree（port 3002）：start → GET / 200，stop → git status clean，`ls apps/web/AGENTS.md` → not present。

Agent 决定：禁用 `agentRules` 与 `experimental.agentUpgrade`。理由：本 repo 的 agent guidance 由 CLAUDE.md 单一管理；第三方生成的 agent 指令不应进入工作树（违反 repo 所有权原则，且持续污染 `git status`）。见 design.md D20.7、D20.8。

**compose 最终清理**

```
$ docker compose down -v
Container curryxu-postgres-1 Removed
Volume curryxu_pgdata Removed
Network curryxu_default Removed
EXIT: 0
```

### Task 8（tasks 6.1）

时间：2026-12-17

#### RED（先写 smoke.spec.ts，无 `e2e` Makefile 目标，`make e2e` 预期失败）

```
$ make e2e
make: *** No rule to make target `e2e'.  Stop.
EXIT: 2
```

预期原因：Makefile 还没有 `e2e` 目标。

#### GREEN（安装依赖、创建配置与脚本、添加 Makefile 目标后）

**六个首页测试（真实运行，webServer 以 `next start` 起）**

```
$ pnpm --dir apps/web exec playwright test --grep "首页__"
Running 6 tests using 1 worker
[1/6] [chromium] › e2e/smoke.spec.ts:7:1 › 首页__状态码200
[2/6] [chromium] › e2e/smoke.spec.ts:12:1 › 首页__只有一个h1
[3/6] [chromium] › e2e/smoke.spec.ts:18:1 › 首页__html的lang为zh-CN
[4/6] [chromium] › e2e/smoke.spec.ts:24:1 › 首页__第一次Tab聚焦跳到正文
[5/6] [chromium] › e2e/smoke.spec.ts:31:1 › 首页__320px宽度无横向滚动
[6/6] [chromium] › e2e/smoke.spec.ts:40:1 › 首页__axe无serious或critical
  6 passed (2.9s)
PLAYWRIGHT_EXIT: 0
```

#### 变异检查（确认用例会失败）

**变异 1：临时把 `layout.tsx` 的 `lang` 改成 `en`**

修改 `apps/web/src/app/layout.tsx`，`lang="zh-CN"` → `lang="en"`，重新 build，运行 lang 测试：

```
$ pnpm --dir apps/web exec playwright test --grep "首页__html的lang为zh-CN"
  1) [chromium] › e2e/smoke.spec.ts:18:1 › 首页__html的lang为zh-CN
    Error: expect(received).toBe(expected)
    Expected: "zh-CN"
    Received: "en"
  1 failed
PLAYWRIGHT_EXIT: 1
```

测试预期失败，验证通过。随后 `git checkout -- apps/web/src/app/layout.tsx` 还原（git status 确认无其他未提交改动）。

**变异 2：临时把 skip link 移到 SiteHeader 之后**

修改 `layout.tsx` 使跳过链接在 SiteHeader 后出现，重建，运行 Tab 测试：

```
$ pnpm --dir apps/web exec playwright test --grep "首页__第一次Tab聚焦跳到正文"
  1) [chromium] › e2e/smoke.spec.ts:24:1 › 首页__第一次Tab聚焦跳到正文
    Error: expect(received).toBe(expected)
    Expected: "跳到正文"
    Received: "curryxu"
  1 failed
PLAYWRIGHT_EXIT: 1
```

测试预期失败，验证通过。随后 `git checkout -- apps/web/src/app/layout.tsx` 还原。

#### compose 栈测试代用验证（环境阻塞，以代用方案证明管道正确）

代用说明：以下证明是在环境阻塞（Docker TLS）无法运行完整 compose 栈时采用的替代方案；真实 `make e2e` 运行结果仍标 PENDING。

**代用 1：`compose栈__readyz返回200` 测试逻辑（宿主机 API）**

用 `postgres:18.7` 缓存镜像起一个独立 compose 项目（端口 5533），在宿主机虚拟环境中运行迁移和 API，再跑测试：

```
$ POSTGRES_PORT=5533 docker compose -p curryxu-e2e-offline -f docker-compose.yml up -d --wait postgres
Container curryxu-e2e-offline-postgres-1 Healthy
EXIT: 0

$ cd apps/api && APP_ENV=local DATABASE_URL=postgresql+psycopg://curryxu:curryxu@localhost:5533/curryxu uv run alembic upgrade head
Running upgrade  -> 0001, baseline
EXIT: 0

$ APP_ENV=local DATABASE_URL=... uv run uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8100 &
Application startup complete.

$ curl -fsS http://localhost:8100/readyz
{"status":"ok"}
CURL_EXIT: 0

$ API_BASE_URL=http://localhost:8100/api/v1 pnpm --dir apps/web exec playwright test --grep "compose栈__readyz返回200"
Running 1 test using 1 worker
  1 passed (1.3s)
PLAYWRIGHT_EXIT: 0
```

代用说明：测试本身（`request.get(new URL('/readyz', API_BASE_URL))`）在真实 API 上通过。真实 `make e2e` 时 API 将由 compose 栈的 `api` 服务提供，逻辑完全相同。

**代用 2：`compose栈__能读到API容器的输出` 命令机制（临时实验，不入库）**

用同一个 offline 项目的 postgres 服务演示 `execFileSync('docker', ['compose', '-p', …, 'logs', '--no-color', '--no-log-prefix', <service>])` 命令形式，改用 "ready to accept connections" 作为预期子串：

```
$ # 临时 spec（logs-mech-temp.spec.ts）运行结果：
$ pnpm --dir apps/web exec playwright test --grep "logs_mech__postgres_logs_readable_via_docker_compose"
Running 1 test using 1 worker
  ✓  1 [chromium] › e2e/logs-mech-temp.spec.ts:4:1 › logs_mech__postgres_logs_readable_via_docker_compose (300ms)
  1 passed (1.6s)
PLAYWRIGHT_EXIT: 0
```

代用说明：命令形式（三个 env var 注入 + `execFileSync` argument array）与 smoke.spec.ts 中完全相同；临时测试文件已删除，不入库。真实 `make e2e` 时 API 服务会输出包含 "startup complete" 的日志。

offline compose 清理后确认无残留：

```
$ docker compose -p curryxu-e2e-offline -f docker-compose.yml down -v --remove-orphans
Container curryxu-e2e-offline-postgres-1 Removed
Volume curryxu-e2e-offline_pgdata Removed
EXIT: 0
```

#### `make e2e` 触发 TLS 失败与 trap 拆栈证明

以下是实际尝试 `make e2e` 的运行结果（compose build 在 TLS 步骤失败，trap 仍触发拆栈）：

```
$ make e2e
E2E_ARGS="" scripts/e2e.sh
==> e2e.sh: starting compose stack (project=curryxu-e2e, postgres=5532, api=8100)...
Step 1/18 : FROM python:3.14-slim AS builder
failed to resolve reference "docker.io/library/python:3.14-slim": failed to authorize: failed to fetch anonymous token: ... tls: failed to verify certificate: x509: certificate signed by unknown authority
==> e2e.sh: tearing down compose stack...
make: *** [e2e] Error 1
MAKE_E2E_EXIT: 2
```

拆栈后无残留：

```
$ docker compose -p curryxu-e2e ps -a
NAME      IMAGE     COMMAND   SERVICE   CREATED   STATUS    PORTS

$ docker volume ls | grep curryxu-e2e

$ lsof -i :5532 -i :8100 -i :3100
```

exit code 非零（2），trap 拆栈成功。

#### `make -n e2e` 解析（GNU Make 3.81）

```
$ make -n e2e
E2E_ARGS="" scripts/e2e.sh
EXIT: 0

$ make -n e2e E2E_ARGS="e2e/smoke.spec.ts"
E2E_ARGS="e2e/smoke.spec.ts" scripts/e2e.sh
EXIT: 0
```

#### `make check` 不含 `e2e` 确认

```
$ make -n check
scripts/check-api-contract.sh
cd apps/api && uv run ruff check .
cd apps/api && uv run ruff format --check .
pnpm --dir apps/web exec eslint .
pnpm --dir apps/web exec prettier --check .
cd apps/api && uv run mypy .
pnpm --dir apps/web exec tsc --noEmit
cd apps/api && uv run pytest
pnpm --dir apps/web exec vitest run
pnpm --dir apps/web build
docker build -t curryxu-api:local apps/api
EXIT: 0
```

#### 质量门禁（全量）

| 命令                                                          | 退出码 | 输出摘要                                     |
| ------------------------------------------------------------- | ------ | -------------------------------------------- |
| `pnpm --dir apps/web exec vitest run`                         | 0      | `7 passed (7), 24 passed (24)`               |
| `pnpm --dir apps/web exec tsc --noEmit`                       | 0      | 无输出（无错误）                             |
| `pnpm --dir apps/web exec eslint .`                           | 0      | 无输出                                       |
| `pnpm --dir apps/web exec prettier --check .`                 | 0      | `All matched files use Prettier code style!` |
| `pnpm --dir apps/web audit --audit-level=high`                | 0      | `No known vulnerabilities found`             |
| `cd apps/api && uv run pytest tests/unit -q`                  | 0      | `21 passed in 5.42s`                         |
| `gitleaks dir . --config .gitleaks.toml --redact --no-banner` | 0      | `no leaks found`                             |

#### 依赖清单（arch.md §7）

体积测量方法：`du -skL apps/web/node_modules/<pkg>`，通过 pnpm 符号链接解析到虚拟存储；仅含该包自身，不含传递依赖。许可证通过 `pnpm view @playwright/test@1.66.0 license` 和 `pnpm view @axe-core/playwright@4.14.1 license` 核对。

| 依赖                 | 版本   | 用途                                                         | 许可证     | 安装体积（本包，不含传递）                                           |
| -------------------- | ------ | ------------------------------------------------------------ | ---------- | -------------------------------------------------------------------- |
| @playwright/test     | 1.66.0 | 端到端测试框架（arch.md §5：Playwright）                     | Apache-2.0 | 68K（包壳；浏览器二进制独立下载到 `~/Library/Caches/ms-playwright`） |
| @axe-core/playwright | 4.14.1 | Playwright 专用 axe-core 可访问性检查封装（arch.md §5：axe） | MPL-2.0    | 72K                                                                  |

MPL-2.0 说明：axe-core 及其 Playwright 封装使用 MPL-2.0（Mozilla Public License 2.0）。MPL-2.0 是文件级 copyleft，仅要求分发 MPL 文件时公开该文件的源码变更；整个应用程序不受 copyleft 传染。作为开发依赖（不进生产镜像），符合 arch.md §7 要求。

#### pnpm audit 结果

```
$ pnpm --dir apps/web audit --audit-level=high
No known vulnerabilities found
EXIT: 0
```

新增两个依赖未引入新漏洞；既有 pnpm overrides（见 Task 9 Fix round 1）仍有效。

#### Agent 决定记录

| 决定                                         | 内容                                                                                                                                                                             | 原因                                                                           |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `playwright.config.ts` 不使用 `env` 顶级字段 | Playwright 1.66.0 类型声明不包含 `env` 属性（TypeScript 报 TS2769）；改为在配置文件加载时对 `process.env['API_BASE_URL']` 做 `??=` 赋值，测试文件读 `process.env` 即可得到默认值 | Playwright 1.66 API 限制；测试文件已用 `requireEnv` 读 `process.env`，行为等价 |
| `tsconfig.json` 新增 `playwright.config.ts`  | 加入 `include` 确保 `tsc --noEmit` 覆盖该文件                                                                                                                                    | arch.md §9 要求工具配置文件参与类型检查                                        |

#### 未能运行（环境阻塞，待 VM 信任企业 CA 后补跑）

> 2026-12-18 更新：下面这些命令已在 Docker VM 信任企业 CA 之后补跑，全部通过，结果见「待补跑执行记录」。以下内容保留为当时（2026-12-17）的状态。

以下命令均依赖 Docker 拉取 `python:3.14-slim` 构建 API 镜像，当前环境 TLS 验证失败（x509: certificate signed by unknown authority）。

`make e2e` 和 `make e2e E2E_ARGS="e2e/smoke.spec.ts"` 均以 TLS 错误退出（exit code 非零；`make e2e 退出码 0` 状态：PENDING）。实际输出与 trap 拆栈证明见上方"make e2e 触发 TLS 失败与 trap 拆栈证明"节。

完整套件结束后的 `docker compose -p curryxu-e2e ps -a` / `docker volume ls` 残留检查依赖真实套件完成运行（PENDING）；trap 拆栈已在 TLS 失败场景下验证。

`docker compose -p curryxu-e2e -f docker-compose.yml logs --no-color --no-log-prefix api` 依赖真实 compose 栈 api 服务启动（PENDING）；命令形式已在代用 2 中验证。

### Task 8 Fix round 1（2026-12-17）

#### 修复内容

四项评审 minor 修复（make NEW commits，不 amend）：

1. **信号语义**：`scripts/e2e.sh` 由 `trap _teardown EXIT INT TERM`（会双执行 teardown、返回错误退出码）改为 `trap '_teardown' EXIT; trap 'exit 130' INT; trap 'exit 143' TERM`，加 `_teardown_done=false` 守卫（与 `scripts/dev.sh` 同一模式）。
2. **拆栈失败可见**：移除 `docker compose down` 的 `2>/dev/null || true`，改为 `|| _down_rc=$?` + `if [ "${_down_rc}" -ne 0 ]; then ... echo WARNING >&2; fi`，拆栈失败时 stderr 可见、原始退出码保留。
3. **不复用旧站点**：`playwright.config.ts` `reuseExistingServer` 由 `!process.env['CI']`（本地可能静默测试旧服务器）改为 `false`，附 WHY 注释。
4. **证据整理**：verification.md Task 8 段内 `（...）` 中文括号 prose 注释及 `$ # ...` 注释命令行从代码块中移出，改为代码块外普通文本。

#### 信号语义证明（Python 3 子进程 + process group 方案）

命令：

```
python3 /tmp/e2e-signal-proof.py
```

四个场景全部通过：

```
Scenario A SIGINT
  exit code  : 130
  down count : 1
  pnpm called: False
Scenario A: PASS

Scenario B SIGTERM
  exit code  : 143
  down count : 1
  pnpm called: False
Scenario B: PASS

Scenario C normal-failure
  exit code  : 2
  down count : 1
  pnpm called: False
Scenario C: PASS

Scenario D teardown-failure
  exit code  : 2
  down count : 1
  stderr     : ==> e2e.sh: WARNING: compose down failed (exit 3); stack may need manual cleanup.
Scenario D: PASS

All signal-semantics scenarios PASSED.
```

各场景说明：

- A（SIGINT → 130）：进程组收到 SIGINT；`exit 130` 触发 EXIT trap；teardown 执行恰好一次；pnpm 未调用。
- B（SIGTERM → 143）：进程组收到 SIGTERM；`exit 143` 触发 EXIT trap；teardown 执行恰好一次；pnpm 未调用。
- C（正常失败，up exit 2）：`set -e` 导致脚本以 exit 2 退出；EXIT trap 触发 teardown 恰好一次；pnpm 未调用。
- D（拆栈失败，down exit 3）：WARNING 出现在 stderr；原始退出码（2）保留；teardown 执行恰好一次。

#### reuseExistingServer: false 证明

`reuseExistingServer: false` 下，Playwright 总是启动新 webServer；若 webServer 命令退出而未绑定端口，Playwright 给出明确错误（不会静默使用已有旧服务器）：

```
$ pnpm exec playwright test --config=/tmp/pw-port-conflict.config.ts \
    e2e/smoke.spec.ts --grep "状态码" --reporter=list
Error: Process from config.webServer exited early.
```

（`/tmp/pw-port-conflict.config.ts` 使用 `reuseExistingServer: false`，webServer command 为 `echo "server not starting"`，timeout 2000ms；Playwright 等待端口 3100 超时后报 `Process from config.webServer exited early.`，exit code 非零。）

旧值 `!process.env['CI']` 本地为 `true`，即本地会静默复用端口 3100 上的任何服务；改为 `false` 后本地也强制启动新服务器，确保测试结果确定性。

#### Fix round 1 质量门禁

| 命令                                          | 退出码 | 输出摘要                                     |
| --------------------------------------------- | ------ | -------------------------------------------- |
| `pnpm --dir apps/web exec vitest run`         | 0      | `7 passed (7), 24 passed (24)`               |
| `pnpm --dir apps/web exec tsc --noEmit`       | 0      | 无输出（无错误）                             |
| `pnpm --dir apps/web exec eslint .`           | 0      | 无输出                                       |
| `pnpm --dir apps/web exec prettier --check .` | 0      | `All matched files use Prettier code style!` |
| `make -n e2e`                                 | 0      | `E2E_ARGS="" scripts/e2e.sh`                 |

### Task 8 Fix round 2（2026-12-17）

#### 修复内容

四项评审遗留问题：

1. **信号证明补充成功路径**（small gap）：增加场景 E（全部步骤成功 → exit 0，teardown 一次，pnpm 步骤按序执行）。
2. **六个首页测试复跑**（OPEN 3a）：`pnpm --dir apps/web build` + 六个 `首页__` 测试全部通过。
3. **真实占用端口证明**（OPEN 3b）：用真实 `next start --port 3100` 占用端口，运行单测，展示 Playwright 的真实错误信息。
4. **还原非 Task 8 范围改动**（OPEN 4）：54b271d 对 verification.md 整体运行了 `apps/web/node_modules/.bin/prettier --write`，格式化了 Task 8 以外的全部段落。本次提交将 Task 8 以外的内容还原为 cf4e1e1 原始内容；Task 8 小节本身保留当前格式。

Prettier 范围确认：`.prettierignore` 位于 `apps/web/`，仅对在 `apps/web/` 目录下运行的 Prettier 生效。`openspec/` 下的文件不受其约束；以后不在仓库根目录对 `openspec/` 文件运行 Prettier。

#### 六个首页测试复跑（reuseExistingServer: false）

```
$ pnpm --dir apps/web build
✓ Generating static pages using 4 workers (3/3) in 61ms
Route (app)
┌ ○ /
└ ○ /_not-found
○  (Static)  prerendered as static content
EXIT: 0

$ pnpm --dir apps/web exec playwright test --grep "首页__" --reporter=list
[WebServer] ▲ Next.js 16.5.2
[WebServer] - Local:         http://localhost:3100
[WebServer] ✓ Ready in 241ms
Running 6 tests using 1 worker
  ✓  1 [chromium] › e2e/smoke.spec.ts:7:1 › 首页__状态码200 (301ms)
  ✓  2 [chromium] › e2e/smoke.spec.ts:12:1 › 首页__只有一个h1 (107ms)
  ✓  3 [chromium] › e2e/smoke.spec.ts:18:1 › 首页__html的lang为zh-CN (101ms)
  ✓  4 [chromium] › e2e/smoke.spec.ts:24:1 › 首页__第一次Tab聚焦跳到正文 (195ms)
  ✓  5 [chromium] › e2e/smoke.spec.ts:31:1 › 首页__320px宽度无横向滚动 (87ms)
  ✓  6 [chromium] › e2e/smoke.spec.ts:40:1 › 首页__axe无serious或critical (336ms)
  6 passed (2.9s)
EXIT: 0
```

Playwright 自动启动了新 webServer（`[WebServer]` 行可见），未复用任何旧服务器。

#### 真实占用端口证明

真实 `next start --port 3100` 进程占用端口后，`reuseExistingServer: false` 使 Playwright 以明确错误退出而不是静默使用旧服务器：

```
$ pnpm --dir apps/web exec next start --port 3100 &
STALE_PID=60674

$ lsof -nP -iTCP:3100 -sTCP:LISTEN
COMMAND   PID   USER   FD   TYPE             DEVICE SIZE/OFF NODE NAME
node    60696 cxu160   12u  IPv6 0x1e4a272d15adae25      0t0  TCP *:3100 (LISTEN)

$ pnpm --dir apps/web exec playwright test --grep "首页__状态码200" --reporter=list
Error: http://localhost:3100 is already used, make sure that nothing is running on the port/url or set reuseExistingServer:true in config.webServer.

$ kill -- -$(ps -o pgid= -p 60674 | tr -d ' ')
```

After killing the server process tree:

```
$ lsof -nP -iTCP:3100 -sTCP:LISTEN; echo "lsof exit: $?"
lsof exit: 1

$ git status --short; echo "git status exit: $?"
git status exit: 0

$ pgrep -fl "next start"; echo "pgrep exit: $?"
pgrep exit: 1
```

`Error: http://localhost:3100 is already used` 是 Playwright 在 `reuseExistingServer: false` 下检测到端口被真实进程占用时的实际错误；exit code 非零。杀死服务器后：`lsof exit: 1`（无监听器，lsof 无输出并以 1 退出）；`git status --short` 空输出（工作区干净）；`pgrep exit: 1`（无 `next start` 进程残留）。旧值 `!process.env['CI']` 本地为 `true`，会静默使用旧服务器。

#### 信号语义证明（5 个场景，含成功路径）

```
$ python3 /tmp/e2e-signal-proof-v2.py

Scenario A SIGINT
  exit code  : 130
  down count : 1
  pnpm called: False
Scenario A: PASS

Scenario B SIGTERM
  exit code  : 143
  down count : 1
  pnpm called: False
Scenario B: PASS

Scenario C normal-failure
  exit code  : 2
  down count : 1
  pnpm called: False
Scenario C: PASS

Scenario D teardown-failure
  exit code  : 2
  down count : 1
  stderr     : ==> e2e.sh: WARNING: compose down failed (exit 3); stack may need manual cleanup.
Scenario D: PASS

Scenario E success
  exit code  : 0
  down count : 1
  pnpm called: True
Scenario E: PASS

All signal-semantics scenarios PASSED.
```

场景 E（成功路径）：fake `up` 返回 0，fake `pnpm` 步骤（build / playwright install / playwright test）均返回 0，fake `down` 返回 0；exit code 0，teardown 执行恰好一次，step order 按日志验证为：`up → pnpm build → playwright install → playwright test → down`。

#### Fix round 2 质量门禁

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `pnpm --dir apps/web exec vitest run` | 0 | `7 passed (7), 24 passed (24)` |
| `pnpm --dir apps/web exec tsc --noEmit` | 0 | 无输出（无错误） |
| `pnpm --dir apps/web exec eslint .` | 0 | 无输出 |
| `pnpm --dir apps/web exec prettier --check .` | 0 | `All matched files use Prettier code style!` |
| `make -n e2e` | 0 | `E2E_ARGS="" scripts/e2e.sh` |

### Task 10（tasks 7.1、7.2）

时间：2026-12-17

#### RED 代用：回填前检查命令覆盖

在写入基线前，对每条拟写入命令检查 verification.md 是否已有本 change 的运行记录：

| 命令 | 已有记录 | 位置 |
|---|---|---|
| `make dev` | ✅ | Task 7 `make dev 启动与退出验证` |
| `make e2e` | ✅ | Task 8 `make e2e 触发 TLS 失败与 trap 拆栈证明`，`make -n e2e` exit 0 |
| `make migrate` | ✅ | Task 7 `逐目标实跑 → POSTGRES_PORT=5433 make migrate exit 0` |
| `make api-client` | ✅ | Task 7 `逐目标实跑 → make api-client exit 0`；Task 5 多次 |
| `make api-contract` | ✅ | Task 5 `三次检查脚本运行`；Task 7 `make api-contract exit 0` |
| `cd apps/api && uv run pytest <路径>` | ✅ | Task 1–5 均有 |
| `pnpm --dir apps/web exec vitest run <文件>` | ✅ | Task 3–5 均有 |
| `make e2e E2E_ARGS="e2e/<文件>.spec.ts"` | ✅（格式）；完整实跑 PENDING | Task 8 `make -n e2e E2E_ARGS="e2e/smoke.spec.ts"` exit 0；`make e2e` 完整实跑受 Docker TLS 阻塞 |
| `uv add --dev <包>` | 本 Task 新增（见下） | — |
| `pnpm --dir apps/web install --frozen-lockfile` | ✅ | Task 7 干净检出验证；Task 9 Fix round 1 |

缺失命令（`uv add`）在本 Task 补跑，见占位符 #10 证据。

#### 变更文件

| 文件 | 变更内容 |
|---|---|
| `docs/baseline/arch.md` | §2 重写 `make dev`、`make e2e` 两行；新增 `make api-contract` 行；更新 `make check` 包含内容；落地状态改为诚实中间状态；新增「单个测试的运行方式」与「本地环境前置」两小节；§3 目录示例补 `apps/api/app/main.py`、`router.py`、`models.py` 与 `scripts/` |
| `docs/baseline/design.md` | 遗留事项：「令牌文件尚未创建」改为已创建，记录来源提交与两个守卫测试 |
| `docs/baseline/README.md` | 「当前状态」段更新为现状（命令已定义、实测通过，落地状态待补跑确认） |
| `README.md` | 在 `<!-- SDD:END -->` 之外追加「本地开发」节 |
| `openspec/changes/chore-bootstrap-site/design.md` | 追加 D20（apply 阶段 Agent 自定决定，共 20 条，含 D20.1–D20.19）；apply 时订正 D14、D18；交接表修订说明 |

#### Verify 命令结果

```
$ openspec validate chore-bootstrap-site --strict
Change 'chore-bootstrap-site' is valid
```

```
$ .sdd/scripts/check.sh
openspec schema validate team-sdd → ✓ Schema 'team-sdd' is valid
openspec validate --all --strict → ✓ change/chore-bootstrap-site, ✓ config/lifecycle
openspec validate --archived → No archived changes found.
✓ 规格校验全部通过
```

#### 占位符交接

| # | 占位符 | 命令 | 实测结果 | 状态 |
|---|---|---|---|---|
| 1 | `API_TEST_CMD` | `cd apps/api && uv run pytest tests/unit/test_healthz.py::test_healthz__返回200且带no_store且不连数据库 -q` | 1 passed in 3.77s | ✅ |
| 2 | `API_APP_FACTORY` | `grep -n "def create_app" apps/api/app/main.py` → `16:def create_app(settings: Settings | None = None) -> FastAPI:`；`grep -n "api_v1" apps/api/app/router.py` → `6:api_v1 = APIRouter(prefix="/api/v1")`；`APP_ENV=local DATABASE_URL="postgresql+psycopg://fake:fake@localhost:5432/fake" uv run python -c "from app.main import create_app; print(type(create_app()).__name__)"` → `FastAPI` | 三条均通过 | ✅ |
| 3 | `DB_BASE_MODEL` | `grep -nE "class (Base|TimestampMixin)" apps/api/app/core/db/base.py` → `17:class Base(DeclarativeBase):`<br>`21:class TimestampMixin:`；`cat apps/api/app/models.py` → 含 `from app.core.db.base import Base` | 两条均通过 | ✅ |
| 4 | `DB_SESSION_DEP` | `grep -nE "def (get_session|create_session_factory)" apps/api/app/core/db/session.py` → `16:def create_session_factory(settings: Settings) -> async_sessionmaker[AsyncSession]:`<br>`27:async def get_session(request: Request) -> AsyncGenerator[AsyncSession]:`；`cd apps/api && uv run pytest tests/integration/test_session_dependency.py::test_会话依赖__不自动提交 -q` → `1 passed in 3.05s` | 两条均通过 | ✅ |
| 5 | `PG_TEST_FIXTURE` | `grep -nE "def (postgres_url|db_session|client)" apps/api/tests/integration/conftest.py` → `18:def postgres_url() -> Generator[str]:`<br>`70:async def db_session(postgres_url: str) -> AsyncGenerator[AsyncSession]:`<br>`87:async def client(postgres_url: str) -> AsyncGenerator[AsyncClient]:`；`DOCKER_HOST=unix:///nonexistent.sock uv run pytest tests/integration -q` → `8 errors (需要 Docker 运行时)` | 两条均通过（Task 2 记录） | ✅ |
| 6 | `ALEMBIC_REVISION_CMD` | `POSTGRES_PORT=5433 make migrate`（先升级），然后 `APP_ENV=local DATABASE_URL=postgresql+psycopg://curryxu:curryxu@localhost:5433/curryxu uv run alembic revision --autogenerate -m "probe"` → `Generating .../20261217_probe.py ... done`（已生成并立即删除） | 生成成功，文件已删除 | ✅ |
| 7 | `ALEMBIC_VERSIONS_DIR` | `ls apps/api/alembic/versions/` →（节选）`20261215_0001_baseline.py`（另有 `__pycache__/`；含基线迁移） | 目录含基线迁移 | ✅ |
| 8 | `SETTINGS_MODULE` | `grep -nE "app_env|database_url|log_level|def get_settings" apps/api/app/core/config.py` →（全部 5 行）`10:    app_env: Literal["local", "production"] = "production"`<br>`11:    database_url: str`<br>`12:    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"`<br>`19:        return self.app_env == "production"`<br>`23:def get_settings() -> Settings:` | 5 行完整输出 | ✅ |
| 9 | `LOGGING_SETUP` | `grep -n "def setup_logging" apps/api/app/core/logging.py` → `14:def setup_logging(settings: Settings) -> None:`；`cd apps/api && uv run pytest tests/unit/test_logging.py::test_logging__输出为单行JSON -q` → `1 passed` | 两条均通过 | ✅ |
| 10 | `API_ADD_DEP_CMD` | `cd apps/api && uv add --dev pytest-cov` → `Installed 2 packages in 27ms` (pytest-cov==7.1.0, coverage==7.18.0)；随后 `uv remove --dev pytest-cov` → `Uninstalled 2 packages` 还原 | 安装还原均成功 | ✅ |
| 11 | `API_CLIENT_DIR` | `ls apps/web/src/lib/api-client/` →（节选）`client`<br>`client.gen.ts`<br>`core`<br>`index.ts`<br>`sdk.gen.ts`<br>`types.gen.ts`；`ls apps/api/openapi.json` → 存在；`make api-client` → exit 0，`4 files · <ms>` | 三条均通过 | ✅ |
| 12 | `MAIL_CAPTURE_ENDPOINT` | `grep -n "app_env" apps/api/app/core/config.py` → `10:    app_env: Literal["local", "production"] = "production"`<br>`19:        return self.app_env == "production"`；`docker compose --profile full config \| grep APP_ENV` → 两行 `APP_ENV: local`（api 与 migrate 各一）。占位符作废：本地没有邮件捕获端点（D6）；`ConsoleEmailSender`、`MAIL_BACKEND`、生产守卫由 add-account-auth-api 实现 | ◐ 本 change 交付 APP_ENV 配置；其余由 add-account-auth-api 完成 | ◐ |
| 13 | `WEB_TEST_FILE_CMD` | `pnpm --dir apps/web exec vitest run src/components/SiteHeader.test.tsx` → `1 passed (1)` | 通过 | ✅ |
| 14 | `E2E_SPEC_CMD` | `make e2e E2E_ARGS="e2e/smoke.spec.ts"`：2026-12-18 在 `9a4f8e2` 上实跑，退出码 0，8 个用例通过，拆栈后无残留（见「待补跑执行记录」步骤 7、8、9） | 完整实跑已补 | ✅ |
| 15 | `PLAYWRIGHT_CONFIG` | `grep -nE "projects|webServer|3100" apps/web/playwright.config.ts` → `12:const WEB_PORT = 3100`<br>`23:  // projects is an array so downstream changes can append more (D15).`<br>`24:  projects: [`<br>`31:  // webServer is an array so downstream changes can add additional servers (D15).`<br>`33:  webServer: [`<br>`38:      // 3100 locally; always start fresh so test results are deterministic.`；`ls apps/web/e2e/` → `smoke.spec.ts` | 两条均通过 | ✅ |
| 16 | `NEXT_INTERCEPT_FILE` | `grep -n '"next"' apps/web/package.json` → `20: "next": "^16.5.2"`；文件 `apps/web/src/proxy.ts` 由 add-account-registration-login 创建，本 change 锁定 Next 16.x 但不创建该文件 | ◐ Next 16.x 已锁定；`proxy.ts` 由 add-account-registration-login 完成 | ◐ |
| 17 | `HTTP_STATUS_MECHANISM` | 不属于本 change；本 change 提供可断言 HTTP 状态码的 Playwright 环境（`首页__状态码200` 测试通过，Task 8），具体机制由 add-account-registration-login 的 Task 6 在 apply 时对照官方文档确定 | ✗ 由 add-account-registration-login 完成 | ✗ |
| 18 | `SITE_HEADER_FILE` | `ls apps/web/src/components/SiteHeader.tsx` → 存在；`grep -n "SiteHeader" apps/web/src/app/layout.tsx` → `4:import SiteHeader from '@/components/SiteHeader'`<br>`17:        <SiteHeader />` | 两条均通过 | ✅ |
| 19 | `GENERATED_CLIENT_MODULE` | `pnpm --dir apps/web exec vitest run src/lib/api-client.test.ts` → `1 passed (1)`；`ls apps/web/src/lib/api-client/index.ts` → 存在 | 两条均通过 | ✅ |
| 20 | `GENERATED_CLIENT_OPS` | `grep -n "export const" apps/web/src/lib/api-client/sdk.gen.ts` →（节选）`24:export const healthz = ...`<br>`29:export const readyz = ...`；8 个认证操作在 add-account-auth-api 合入并 `make api-client` 后才存在 | ◐ healthz/readyz 已生成；认证操作由 add-account-auth-api 完成 | ◐ |
| 21 | `COMPOSE_API_BASE_URL` | 开发 compose：`curl -fsS -i localhost:8000/readyz` → `HTTP/1.1 200 OK`、`{"status":"ok"}`（`POSTGRES_PORT=5433`，见「待补跑执行记录」步骤 4）；e2e：`scripts/e2e.sh` 中 `API_BASE_URL` 为 `http://localhost:${API_PORT}/api/v1`，`API_PORT=8100`，e2e 栈上 `curl -fsS -i localhost:8100/readyz` 同样返回 200（步骤 10） | 开发与 e2e 两处的 `/readyz` 都已实测 | ✅ |
| 22 | `MAIL_CATCHER_API` | 读取机制已实测：`docker compose -p "$E2E_COMPOSE_PROJECT" -f "$E2E_COMPOSE_FILE" logs --no-color --no-log-prefix "$E2E_API_SERVICE"`（三个变量取 `scripts/e2e.sh` 传给 Playwright 的值）输出含 `Application startup complete.`（步骤 10），`compose栈__能读到API容器的输出` 在 `make e2e` 中通过（步骤 7）。邮件块的格式与从正文取 6 位验证码的方法由 add-account-auth-api 的 `ConsoleEmailSender` 与邮件模板定义；占位符作废：没有读取邮件的接口（D6） | 读取机制 ✅；邮件格式与取码方法由 add-account-auth-api 完成 | ◐ |

### e2e.sh 信号修复验证（SIGTERM 孤儿缺陷）

时间：2026-12-18，commit aeee663，新上下文。

#### 背景与根本原因

- **根本原因**：Playwright 1.66 的 `launchProcess`（coreBundle.js:10448）以 `detached: true` 启动 Web 服务，给它独立进程组；`FixedNodeSIGINTHandler`（runner/index.js:6422）仅处理 SIGINT，SIGTERM 使 Node.js 直接退出而不清理 Web 服务。旧脚本将每一步以前台命令运行，bash 在前台命令执行期间推迟处理 SIGTERM trap；`pnpm exec playwright test` 被 SIGTERM 杀死后，`next start` 和 `next-server` 孤儿留在端口 3100，导致下一次 `make e2e` 失败（"http://localhost:3100 is already used"）。

#### RED（修复前）

用 Python shim（`/tmp/e2e-shim-test-*/shim_test.py`）注入三个场景：

| 场景 | 信号 | 修复前 | 预期 |
|---|---|---|---|
| (i) 正常完成 | — | exit 0 / 服务器已死 | PASS |
| (ii) SIGTERM 发给进程组 | `killpg(pgid, SIGTERM)` | 孤儿服务器存活 | FAIL（实测 RED） |
| (iii) SIGTERM 发给脚本 PID | `kill(pid, SIGTERM)` | 孤儿服务器存活 | FAIL（实测 RED） |

实跑真实栈 RED：SIGTERM 发给进程组后，`pnpm exec next start`（PID 53842）和 `next-server`（PID 53869）留在 3100 端口，`lsof -nP -iTCP:3100 -sTCP:LISTEN` 返回非空。

#### 修复内容（scripts/e2e.sh，commit aeee663）

1. 添加 `set -m`：每个 `&` 后台任务在独立进程组，bash 的 `wait` 被 INT/TERM 中断时 trap 立即触发。
2. 新增 `_step_pid` 状态变量，新增 `_kill_step()` 函数：向步骤进程组发送 SIGINT（非 SIGTERM，原因见上），等待最多 30 s，再 SIGKILL。
3. INT/TERM trap 改为先调用 `_kill_step` 再退出（`exit 130` / `exit 143`）。
4. 新增 `_run()` 辅助函数：以后台任务（`</dev/null &`，防 SIGTTIN）运行每一步，`wait … && rc=0 || rc=$?`（bash 3.2 兼容惯用法）。

#### GREEN（修复后）——shim 测试

命令：Python shim，三场景全部通过：

| 场景 | 信号 | 结果 | exit code | 孤儿 |
|---|---|---|---|---|
| (i) 正常完成 | — | PASS | 0 | 无 |
| (ii) SIGTERM 发给进程组 | `killpg(pgid, SIGTERM)` | PASS | 143 | 无 |
| (iii) SIGTERM 发给脚本 PID | `kill(pid, SIGTERM)` | PASS | 143 | 无 |

每个 PASS 均验证：孤儿 server 进程已死、`compose down` 正好被调用一次、无后续步骤启动。

#### GREEN（修复后）——真实栈信号测试

每个场景均验证：`lsof -nP -iTCP:3100 -sTCP:LISTEN` 无输出、`pgrep -fl "next start"` 无输出、`pgrep -fl "next-server"` 无输出、`docker compose -p curryxu-e2e ps -a` 无容器、`docker volume ls | grep curryxu-e2e` 无卷。

| 场景 | 信号 | exit code | 端口 3100 | orphans | compose | 结论 |
|---|---|---|---|---|---|---|
| SIGTERM 发给进程组 | `killpg(pgid, SIGTERM)` | 143 | clear | 无 | down/no vols | PASS |
| SIGINT 发给进程组 | `killpg(pgid, SIGINT)` | 130 | clear | 无 | down/no vols | PASS |
| SIGTERM 发给脚本 PID | `kill(pid, SIGTERM)` | 143 | clear | 无 | down/no vols | PASS |
| SIGINT 经 `make e2e`（Ctrl-C 模拟） | `killpg(make-pgid, SIGINT)` | -2（Python；shell 130） | clear | 无 | down/no vols | PASS |

#### GREEN（修复后）——正常路径

| 场景 | 命令 | 结果 |
|---|---|---|
| 全量 e2e（含 slow spec） | `make e2e` | 9 passed（8 smoke + 1 slow），exit 0，teardown clean |
| 单 spec | `make e2e E2E_ARGS="e2e/smoke.spec.ts"` | 8 passed，exit 0，teardown clean |
| 失败 spec 退非零 | `make e2e E2E_ARGS="e2e/zz-fail-temp.spec.ts"` | 1 failed，make exit 2，teardown clean |

### 待补跑清单（Docker VM 信任企业 CA 后）：已全部补跑

2026-12-18 按下面的顺序全部补跑通过，原始输出见「待补跑执行记录」。

| 步骤 | 命令 | 结果 |
|---|---|---|
| 1 | `docker pull python:3.14-slim` | 通过 |
| 2 | `docker build -t curryxu-api:local apps/api` | 通过，退出码 0 |
| 3 | `docker run --rm curryxu-api:local id -u` | 输出 `10001`（非 root） |
| 4 | `POSTGRES_PORT=5433 docker compose --profile full up -d --wait`；`curl -fsS localhost:8000/readyz`；`docker compose --profile full exec api printenv APP_ENV`；`docker compose --profile full down -v` | 栈健康，`/readyz` 返回 200 与 `{"status":"ok"}`，`APP_ENV` 为 `local`，拆除后无残留（占位符 #21） |
| 5 | `make build` | 通过，退出码 0 |
| 6 | `make check` | 通过，退出码 0（最终提交与干净克隆各一次） |
| 7 | `make e2e` | 通过，8 个用例（含两个 `compose栈__…`），退出码 0 |
| 8 | `make e2e E2E_ARGS="e2e/smoke.spec.ts"` | 通过，8 个用例，退出码 0（占位符 #14） |
| 9 | 拆栈验证：故意失败的用例、SIGINT、SIGTERM（含只发给脚本 PID）、经 `make` 的 SIGINT | 每种情况之后无残留；补跑中发现并修复了 SIGTERM 孤儿缺陷 |
| 10 | `docker compose -p "$E2E_COMPOSE_PROJECT" -f "$E2E_COMPOSE_FILE" logs --no-color --no-log-prefix "$E2E_API_SERVICE"` | 输出含 `Application startup complete.`（占位符 #22 的读取机制） |
| 11 | 占位符收尾 | #14、#21 改为 ✅，#22 的读取机制为 ✅（整行仍是 ◐，邮件块格式与取码方法由 add-account-auth-api 完成） |
| 12 | 落地状态与勾选 | arch.md「落地状态」改为已落地（验证提交 `9a4f8e2`）；tasks.md 勾选 5.1、5.2、6.1、7.2；7.1 经基线维护人评审通过后于 2026-12-18 勾选（见「6. 基线维护人评审」）；`gitleaks` 重跑见本节末尾 |

### 待补跑执行记录（2026-12-18，Docker VM 已信任企业 CA）

时间：2026-12-18。环境：Docker 29.5.2（Colima）、Compose 5.8.1；`docker buildx` 未安装，构建走 legacy builder（构建输出里的 DEPRECATED 提示即此）；开发栈用 `POSTGRES_PORT=5433`，e2e 用 5532、8100、3100；`DOCKER_HOST` 取自会话脚本 env.sh（见 D20.9）。被测提交：第 1–4、10 步在 `42f7909` 上跑；`42f7909` 到最终提交 `9a4f8e2` 之间只改了 `scripts/e2e.sh` 与本文件（`git diff --stat 42f7909 HEAD`），Dockerfile、compose、Makefile 都没变，所以这几步的结果对最终提交仍然成立；第 5–9 步和干净克隆在 `9a4f8e2` 上重跑。完整原始日志在 `.superpowers/sdd/plan/pending-run/`（只在本机，git 忽略）；下面各段按行原样摘出，摘出方式写在命令里（`grep -n` 的行号是完整日志里的行号）。保存下来的日志文件里，以 `$` 开头的标记行是我当时自己 `echo` 的简写，下面围栏里写的是实际执行的完整命令（例如 `docker run` 时带的 `-e DATABASE_URL=…`、`docker image inspect` 的 `--format` 参数）；输出里的 ANSI 颜色转义已去掉。形如 `exit: 0`、`up exit: 0`、`volume grep exit: 1`、`lsof exit: 1` 的行，是我在命令后追加的 `echo "… exit: $?"` 的输出；在这些检查里，`grep`、`lsof`、`pgrep` 退出码 1 表示「没有匹配」，即没有残留。

补跑中发现并修复了一个缺陷：`make e2e` 在 SIGTERM 下会留下孤儿 Web 服务，见上一节「e2e.sh 信号修复验证（SIGTERM 孤儿缺陷）」。该节里 `make e2e` 的「9 passed」是在临时的慢用例还没删除时跑的（8 个冒烟用例加 1 个临时用例，已删除、未提交），以本节在最终提交上重跑的结果为准。

#### 步骤 1：拉取基础镜像

`docker pull -q` 在步骤 1 里的真实输出就是下面两行镜像名（成功时 `-q` 只打印镜像引用）：

```
$ docker pull -q python:3.14-slim
docker.io/library/python:3.14-slim
$ docker pull -q ghcr.io/astral-sh/uv:0.13.15
ghcr.io/astral-sh/uv:0.13.15
```

#### 步骤 2：镜像构建（`42f7909`）

退出码 0。

```
$ docker build -t curryxu-api:local apps/api > step2-build.log 2>&1; grep -nE "^Step|^Successfully|^DEPRECATED" step2-build.log
1:DEPRECATED: The legacy builder is deprecated and will be removed in a future release.
6:Step 1/17 : FROM python:3.14-slim AS builder
8:Step 2/17 : COPY --from=ghcr.io/astral-sh/uv:0.13.15 /uv /usr/local/bin/uv
10:Step 3/17 : WORKDIR /app
14:Step 4/17 : ENV UV_PYTHON_DOWNLOADS=never     UV_LINK_MODE=copy     UV_PROJECT_ENVIRONMENT=/app/.venv
18:Step 5/17 : COPY pyproject.toml uv.lock .python-version ./
20:Step 6/17 : RUN uv sync --frozen --no-dev
65:Step 7/17 : FROM python:3.14-slim AS runtime
67:Step 8/17 : RUN useradd --uid 10001 --no-create-home --shell /sbin/nologin appuser
71:Step 9/17 : WORKDIR /app
75:Step 10/17 : COPY --from=builder /app/.venv /app/.venv
77:Step 11/17 : COPY app/ ./app/
79:Step 12/17 : COPY alembic/ ./alembic/
81:Step 13/17 : COPY alembic.ini ./
83:Step 14/17 : ENV PATH="/app/.venv/bin:$PATH"
87:Step 15/17 : USER appuser
91:Step 16/17 : HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3     CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/readyz')"
95:Step 17/17 : CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
99:Successfully built 8aeacbdc6f4a
100:Successfully tagged curryxu-api:local
```

#### 步骤 3：非 root 与镜像内检查（`42f7909`）

```
$ docker run --rm curryxu-api:local id -u; echo "exit: $?"
10001
exit: 0
$ docker run --rm curryxu-api:local python --version
Python 3.14.11
$ docker run --rm curryxu-api:local which python alembic uvicorn
/app/.venv/bin/python
/app/.venv/bin/alembic
/app/.venv/bin/uvicorn
$ docker run --rm -e DATABASE_URL=postgresql+psycopg://x:x@localhost:1/x curryxu-api:local alembic heads; echo "exit: $?"
0001 (head)
exit: 0
$ docker image inspect --format 'user={{.Config.User}} cmd={{json .Config.Cmd}} healthcheck={{json .Config.Healthcheck.Test}}' curryxu-api:local
user=appuser cmd=["uvicorn","app.main:create_app","--factory","--host","0.0.0.0","--port","8000"] healthcheck=["CMD-SHELL","python -c \"import urllib.request; urllib.request.urlopen('http://localhost:8000/readyz')\""]
$ docker run --rm -e DATABASE_URL=postgresql+psycopg://x:x@localhost:1/x curryxu-api:local python -c "from app.main import create_app; print('import ok')"
import ok
$ docker images curryxu-api:local --format '{{.Repository}}:{{.Tag}} {{.Size}}'
curryxu-api:local 347MB
```

#### 步骤 4：compose `--profile full` 实起与拆除（`42f7909`，`POSTGRES_PORT=5433`）

起栈与探测（`up --wait` 退出码 0；一次性的 `migrate` 退出 0 后 `up --wait` 仍然成功，Compose 5.8.1 上「一次性服务不让 `--wait` 失败」的假设得到验证）：

```
$ docker compose --profile full config --services
postgres
migrate
api
exit: 0
$ POSTGRES_PORT=5433 docker compose --profile full up -d --wait
 Volume curryxu_pgdata Creating 
 Network curryxu_default Creating 
 Volume curryxu_pgdata Created 
 Network curryxu_default Created 
 Container curryxu-postgres-1 Creating 
 Container curryxu-postgres-1 Created 
 Container curryxu-migrate-1 Creating 
 Container curryxu-migrate-1 Created 
 Container curryxu-api-1 Creating 
 Container curryxu-api-1 Created 
 Container curryxu-postgres-1 Starting 
 Container curryxu-postgres-1 Started 
 Container curryxu-postgres-1 Waiting 
 Container curryxu-postgres-1 Healthy 
 Container curryxu-migrate-1 Starting 
 Container curryxu-migrate-1 Started 
 Container curryxu-migrate-1 Waiting 
 Container curryxu-migrate-1 Exited 
 Container curryxu-api-1 Starting 
 Container curryxu-api-1 Started 
 Container curryxu-migrate-1 Waiting 
 Container curryxu-api-1 Waiting 
 Container curryxu-postgres-1 Waiting 
 Container curryxu-migrate-1 Exited 
 Container curryxu-postgres-1 Healthy 
 Container curryxu-api-1 Healthy 
up exit: 0
$ docker compose --profile full ps -a
NAME                 IMAGE               COMMAND                  SERVICE    CREATED          STATUS                     PORTS
curryxu-api-1        curryxu-api:local   "uvicorn app.main:cr…"   api        13 seconds ago   Up 5 seconds (healthy)     0.0.0.0:8000->8000/tcp, [::]:8000->8000/tcp
curryxu-migrate-1    curryxu-api:local   "alembic upgrade head"   migrate    13 seconds ago   Exited (0) 5 seconds ago   
curryxu-postgres-1   postgres:18.7       "docker-entrypoint.s…"   postgres   13 seconds ago   Up 13 seconds (healthy)    0.0.0.0:5433->5432/tcp, [::]:5433->5432/tcp
$ curl -fsS -i localhost:8000/readyz
HTTP/1.1 200 OK
date: Thu, 17 Dec 2026 23:22:46 GMT
server: uvicorn
cache-control: no-store
content-length: 15
content-type: application/json

{"status":"ok"}
curl exit: 0
$ curl -fsS -i localhost:8000/healthz
HTTP/1.1 200 OK
date: Thu, 17 Dec 2026 23:22:46 GMT
server: uvicorn
cache-control: no-store
content-length: 15
content-type: application/json

{"status":"ok"}
$ docker compose --profile full exec api printenv APP_ENV
local
$ docker compose --profile full exec api id -u
10001
$ docker compose --profile full logs --no-color --no-log-prefix api
{"level": "INFO", "logger": "uvicorn.error", "message": "Started server process [1]", "color_message": "Started server process [\u001b[36m%d\u001b[0m]", "timestamp": "2026-12-17T23:22:43.007855+00:00"}
{"level": "INFO", "logger": "uvicorn.error", "message": "Waiting for application startup.", "timestamp": "2026-12-17T23:22:43.008073+00:00"}
{"level": "INFO", "logger": "uvicorn.error", "message": "Application startup complete.", "timestamp": "2026-12-17T23:22:43.191586+00:00"}
{"level": "INFO", "logger": "uvicorn.error", "message": "Uvicorn running on http://0.0.0.0:8000 (Press CTRL+C to quit)", "color_message": "Uvicorn running on \u001b[1m%s://%s:%d\u001b[0m (Press CTRL+C to quit)", "timestamp": "2026-12-17T23:22:43.201670+00:00"}
{"level": "INFO", "logger": "uvicorn.access", "message": "127.0.0.1:41734 - \"GET /readyz HTTP/1.1\" 200", "timestamp": "2026-12-17T23:22:46.444342+00:00"}
{"level": "INFO", "logger": "uvicorn.access", "message": "172.18.0.1:39366 - \"GET /readyz HTTP/1.1\" 200", "timestamp": "2026-12-17T23:22:46.930716+00:00"}
{"level": "INFO", "logger": "uvicorn.access", "message": "172.18.0.1:39368 - \"GET /healthz HTTP/1.1\" 200", "timestamp": "2026-12-17T23:22:46.964576+00:00"}
$ docker compose --profile full logs --no-color --no-log-prefix migrate
INFO  [alembic.runtime.migration] Context impl PostgresqlImpl.
INFO  [alembic.runtime.migration] Will assume transactional DDL.
INFO  [alembic.runtime.migration] Running upgrade  -> 0001, baseline
```

拆除与残留检查：

```
$ docker compose --profile full down -v
 Container curryxu-api-1 Stopping 
 Container curryxu-api-1 Stopped 
 Container curryxu-api-1 Removing 
 Container curryxu-api-1 Removed 
 Container curryxu-migrate-1 Stopping 
 Container curryxu-migrate-1 Stopped 
 Container curryxu-migrate-1 Removing 
 Container curryxu-migrate-1 Removed 
 Container curryxu-postgres-1 Stopping 
 Container curryxu-postgres-1 Stopped 
 Container curryxu-postgres-1 Removing 
 Container curryxu-postgres-1 Removed 
 Volume curryxu_pgdata Removing 
 Network curryxu_default Removing 
 Volume curryxu_pgdata Removed 
 Network curryxu_default Removed 
exit: 0
$ docker ps -a
NAMES     IMAGE     STATUS
$ docker volume ls
DRIVER    VOLUME NAME
$ docker network ls --filter name=curryxu
NETWORK ID   NAME      DRIVER    SCOPE
$ lsof -nP -iTCP:8000 -iTCP:5433 -sTCP:LISTEN; echo "lsof exit: $?"
lsof exit: 1
```

#### 步骤 5、6：`make build`、`make check`（`9a4f8e2`）

`make build` 退出码 0：

```
$ make build > step5-make-build.log 2>&1; grep -nE "^Step 17|^Successfully" step5-make-build.log
76:Step 17/17 : CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
79:Successfully built 8aeacbdc6f4a
80:Successfully tagged curryxu-api:local
```

`make check` 退出码 0（命令行当时回显 `make check exit: 0`；耗时 56 秒）：

```
$ make check > final-make-check.log 2>&1; grep -nE "PASSED|All checks passed|files already formatted|Success: no issues|passed in|Test Files|Tests  |Generating static pages using 4 workers \(3/3\)|Successfully built|Successfully tagged" final-make-check.log
13:==> Contract check PASSED: artifacts are up to date.
15:All checks passed!
17:34 files already formatted
23:Success: no issues found in 34 source files
48:============================= 30 passed in 10.00s ==============================
54: Test Files  7 passed (7)
55:      Tests  24 passed (24)
72:✓ Generating static pages using 4 workers (3/3) in 58ms
137:Successfully built 8aeacbdc6f4a
138:Successfully tagged curryxu-api:local
```

#### 步骤 7、8、9：`make e2e`、单 spec、残留检查（`9a4f8e2`）

下面是整段终端输出，每次运行之后都检查了残留（容器、卷、监听端口、进程）：

```
$ ( time make e2e ) > final-e2e-full.log 2>&1; echo "make e2e exit: $?"; grep -nE "Running [0-9]+ tests|›|passed|failed|tearing down" final-e2e-full.log
make e2e exit: 0
182:Running 8 tests using 1 worker
184:[1/8] [chromium] › e2e/smoke.spec.ts:7:1 › 首页__状态码200
185:[2/8] [chromium] › e2e/smoke.spec.ts:12:1 › 首页__只有一个h1
186:[3/8] [chromium] › e2e/smoke.spec.ts:18:1 › 首页__html的lang为zh-CN
187:[4/8] [chromium] › e2e/smoke.spec.ts:24:1 › 首页__第一次Tab聚焦跳到正文
188:[5/8] [chromium] › e2e/smoke.spec.ts:31:1 › 首页__320px宽度无横向滚动
189:[6/8] [chromium] › e2e/smoke.spec.ts:40:1 › 首页__axe无serious或critical
190:[7/8] [chromium] › e2e/smoke.spec.ts:63:1 › compose栈__readyz返回200
191:[8/8] [chromium] › e2e/smoke.spec.ts:70:1 › compose栈__能读到API容器的输出
192:[chromium] › e2e/smoke.spec.ts:70:1 › compose栈__能读到API容器的输出
195:  8 passed (2.2s)
196:==> e2e.sh: tearing down compose stack...
$ docker compose -p curryxu-e2e ps -a; docker ps -a --format '{{.Names}}'; docker volume ls | grep curryxu-e2e; echo "volume grep exit: $?"; lsof -nP -iTCP:5532 -iTCP:8100 -iTCP:3100 -sTCP:LISTEN; echo "lsof exit: $?"; pgrep -fl "next start|next-server|playwright"; echo "pgrep exit: $?"
NAME      IMAGE     COMMAND   SERVICE   CREATED   STATUS    PORTS
volume grep exit: 1
lsof exit: 1
pgrep exit: 1

$ ( time make e2e E2E_ARGS="e2e/smoke.spec.ts" ) > final-e2e-single.log 2>&1; echo "single-spec exit: $?"; grep -nE "Running [0-9]+ tests|passed|failed|tearing down" final-e2e-single.log
single-spec exit: 0
182:Running 8 tests using 1 worker
195:  8 passed (2.2s)
196:==> e2e.sh: tearing down compose stack...
$ docker compose -p curryxu-e2e ps -a; docker ps -a --format '{{.Names}}'; docker volume ls | grep curryxu-e2e; echo "volume grep exit: $?"; lsof -nP -iTCP:5532 -iTCP:8100 -iTCP:3100 -sTCP:LISTEN; echo "lsof exit: $?"; pgrep -fl "next start|next-server|playwright"; echo "pgrep exit: $?"
NAME      IMAGE     COMMAND   SERVICE   CREATED   STATUS    PORTS
volume grep exit: 1
lsof exit: 1
pgrep exit: 1
```

故意失败的临时用例（`apps/web/e2e/zz-fail-temp.spec.ts`，已删除、未提交）之后栈仍被拆除；残留检查用的是上面同一组命令：

```
$ make e2e E2E_ARGS="e2e/zz-fail-temp.spec.ts" > fail.out 2>&1; echo "make exit: $?"; grep -nE "1 failed|tearing down|make: \*\*\*|Error: deliberate" fail.out
make exit: 2
187:    Error: deliberate failure to prove teardown
205:  1 failed
207:==> e2e.sh: tearing down compose stack...
224:make: *** [e2e] Error 1
NAME      IMAGE     COMMAND   SERVICE   CREATED   STATUS    PORTS
volume grep exit: 1
lsof exit: 1
pgrep exit: 1
```

#### 步骤 9 的信号部分：真实栈上的 SIGINT / SIGTERM

方法：一个临时的慢用例（`apps/web/e2e/zz-slow-temp.spec.ts`，睡 120 秒，已删除、未提交）占住 Playwright，等日志出现 `Running 1 test` 后，用下面的 Python 脚本向脚本所在的进程组或只向脚本 PID 发信号。脚本文本如下（临时文件，不入库）：

```
import os, signal, subprocess, sys, time
sig = getattr(signal, sys.argv[1])
mode = sys.argv[2]
cmd = sys.argv[3:]
out = open("/tmp/sig_real.out", "w")
p = subprocess.Popen(cmd, stdout=out, stderr=subprocess.STDOUT, start_new_session=True,
                     env=dict(os.environ, E2E_ARGS="e2e/zz-slow-temp.spec.ts"))
deadline = time.time() + 300
while time.time() < deadline:
    txt = open("/tmp/sig_real.out", errors="replace").read()
    if "Running 1 test" in txt or p.poll() is not None:
        break
    time.sleep(1)
print("playwright running:", "Running 1 test" in open("/tmp/sig_real.out", errors="replace").read())
time.sleep(2)
t0 = time.time()
if mode == "group":
    os.killpg(p.pid, sig)
else:
    os.kill(p.pid, sig)
try:
    rc = p.wait(timeout=120)
except subprocess.TimeoutExpired:
    rc = "TIMEOUT"
print("exit code:", rc, "after", round(time.time() - t0, 1), "s")
```

四个场景：SIGINT 发给进程组（等同于终端 Ctrl-C）、SIGTERM 发给进程组、SIGTERM 只发给脚本 PID、SIGINT 发给 `make e2e` 的进程组。`make` 场景里 Python 看到的返回码 -2 表示 `make` 自己被 SIGINT 终止；`make` 打印的 `Error 130` 是被中断的 recipe（`e2e.sh`）的退出码。每个场景先用 `grep -nE "tearing down|WARNING|Interrupt|make: \*\*\*"` 从脚本输出里摘出拆栈行，再跑与步骤 7 相同的残留检查命令（输出就是每段里 `NAME … STATUS` 表头及其后的几行）。

```
$ python3 sig_real.py SIGINT group bash scripts/e2e.sh
playwright running: True
exit code: 130 after 1.8 s
191:==> e2e.sh: tearing down compose stack...
NAME      IMAGE     COMMAND   SERVICE   CREATED   STATUS    PORTS
volume grep exit: 1
lsof exit: 1
pgrep exit: 1

$ python3 sig_real.py SIGTERM group bash scripts/e2e.sh
playwright running: True
exit code: 143 after 1.9 s
191:==> e2e.sh: tearing down compose stack...
NAME      IMAGE     COMMAND   SERVICE   CREATED   STATUS    PORTS
volume grep exit: 1
lsof exit: 1
pgrep exit: 1

$ python3 sig_real.py SIGTERM pid bash scripts/e2e.sh
playwright running: True
exit code: 143 after 1.7 s
191:==> e2e.sh: tearing down compose stack...
NAME      IMAGE     COMMAND   SERVICE   CREATED   STATUS    PORTS
volume grep exit: 1
lsof exit: 1
pgrep exit: 1

$ python3 sig_real.py SIGINT group make e2e
playwright running: True
exit code: -2 after 1.8 s
192:==> e2e.sh: tearing down compose stack...
209:make: *** [e2e] Error 130
NAME      IMAGE     COMMAND   SERVICE   CREATED   STATUS    PORTS
volume grep exit: 1
lsof exit: 1
pgrep exit: 1
```

#### 步骤 10：用三个环境变量读取 API 容器日志（`42f7909`）

```
$ docker compose -p "$E2E_COMPOSE_PROJECT" --profile full -f "$E2E_COMPOSE_FILE" up -d --build --wait 2>&1 | grep -E "Healthy|Exited|Started|Error|error" | head
 Container curryxu-e2e-postgres-1 Started 
 Container curryxu-e2e-postgres-1 Healthy 
 Container curryxu-e2e-migrate-1 Started 
 Container curryxu-e2e-migrate-1 Exited 
 Container curryxu-e2e-api-1 Started 
 Container curryxu-e2e-migrate-1 Exited 
 Container curryxu-e2e-postgres-1 Healthy 
 Container curryxu-e2e-api-1 Healthy 
$ curl -fsS -i localhost:8100/readyz
HTTP/1.1 200 OK
date: Thu, 17 Dec 2026 23:50:27 GMT
server: uvicorn
cache-control: no-store
content-length: 15
content-type: application/json

{"status":"ok"}
$ docker compose -p "$E2E_COMPOSE_PROJECT" -f "$E2E_COMPOSE_FILE" logs --no-color --no-log-prefix "$E2E_API_SERVICE"
{"level": "INFO", "logger": "uvicorn.error", "message": "Started server process [1]", "color_message": "Started server process [\u001b[36m%d\u001b[0m]", "timestamp": "2026-12-17T23:50:23.058320+00:00"}
{"level": "INFO", "logger": "uvicorn.error", "message": "Waiting for application startup.", "timestamp": "2026-12-17T23:50:23.058468+00:00"}
{"level": "INFO", "logger": "uvicorn.error", "message": "Application startup complete.", "timestamp": "2026-12-17T23:50:23.207600+00:00"}
{"level": "INFO", "logger": "uvicorn.error", "message": "Uvicorn running on http://0.0.0.0:8000 (Press CTRL+C to quit)", "color_message": "Uvicorn running on \u001b[1m%s://%s:%d\u001b[0m (Press CTRL+C to quit)", "timestamp": "2026-12-17T23:50:23.213315+00:00"}
{"level": "INFO", "logger": "uvicorn.access", "message": "127.0.0.1:43070 - \"GET /readyz HTTP/1.1\" 200", "timestamp": "2026-12-17T23:50:27.008725+00:00"}
{"level": "INFO", "logger": "uvicorn.access", "message": "172.18.0.1:40110 - \"GET /readyz HTTP/1.1\" 200", "timestamp": "2026-12-17T23:50:27.427798+00:00"}
logs exit: 0
$ docker compose -p "$E2E_COMPOSE_PROJECT" -f "$E2E_COMPOSE_FILE" logs --no-color --no-log-prefix "$E2E_API_SERVICE" | grep -c "Application startup complete."
1
$ docker compose -p "$E2E_COMPOSE_PROJECT" --profile full -f "$E2E_COMPOSE_FILE" down -v --remove-orphans 2>&1 | tail -3
 Network curryxu-e2e_default Removing 
 Volume curryxu-e2e_pgdata Removed 
 Network curryxu-e2e_default Removed 
$ docker ps -a --format '{{.Names}}'; docker volume ls | grep curryxu-e2e; echo "volume grep exit: $?"
volume grep exit: 1
```

#### 最终树上重跑 `make migrate`、`make api-client`、`make dev`（`d0339f7`，`POSTGRES_PORT=5433`）

这三条命令原先的证据在 Task 5、Task 7 的小节里（提交较早）。评审指出这些证据早于最终提交，所以在最终树上重跑一遍，全部通过。

`make migrate` 与 `make api-client`（`api-client` 之后工作区没有任何改动）：

```
$ docker compose up -d --wait postgres
 Container curryxu-postgres-1 Healthy 
$ make migrate
cd apps/api && uv run alembic upgrade head
INFO  [alembic.runtime.migration] Context impl PostgresqlImpl.
INFO  [alembic.runtime.migration] Will assume transactional DDL.
INFO  [alembic.runtime.migration] Running upgrade  -> 0001, baseline
migrate exit: 0
$ make api-client; git status --short; echo "tree entries after api-client: $(git status --short | wc -l | tr -d ' ')"
[Job 1]   [1] ../api/openapi.json
[Job 1] ✓ ./src/lib/api-client · 4 files · 137ms
==> Done.
tree entries after api-client: 0
```

`make dev`：用一个小的 Python 脚本在新会话里启动 `POSTGRES_PORT=5433 make dev`，等 `/healthz` 与站点首页都返回 200 后，向它的进程组发 SIGINT；脚本文本是临时文件、不入库，它启动 `make dev` 时从环境里去掉了 `__PYVENV_LAUNCHER__`。第一次尝试里 `make dev` 立刻退出、`/healthz` 没有响应：原因是本机系统 Python 3.7 会把 `__PYVENV_LAUNCHER__` 导出给子进程，让 `uv` 找错解释器（Task 7 的报告里也提到过同一现象），这是测试脚本造成的，不是仓库的问题，去掉该变量后即正常。`make` 返回码 -2 表示 `make` 本身被 SIGINT 终止，`Error 130` 是被中断的 recipe（`scripts/dev.sh`）的退出码。

```
$ python3 dev_sigint.py
healthz: 200  web /: 200
make dev exit code: -2 after 0.5 s
$ grep -nE "scripts/dev.sh|Running upgrade|dev.sh:|Application startup|Ready|Error|error" /tmp/dev_run.out
1:scripts/dev.sh
15:INFO  [alembic.runtime.migration] Running upgrade  -> 0001, baseline
22:✓ Ready in 483ms
24:{"level": "INFO", "logger": "uvicorn.error", "message": "Started server process [92742]", "color_message": "Started server process [\u001b[36m%d\u001b[0m]", "timestamp
25:{"level": "INFO", "logger": "uvicorn.error", "message": "Waiting for application startup.", "timestamp": "2026-12-18T01:27:18.516145+00:00"}
26:{"level": "INFO", "logger": "uvicorn.error", "message": "Application startup complete.", "timestamp": "2026-12-18T01:27:18.642251+00:00"}
33:==> dev.sh: stopping API (pgid 92715) and web (pgid 92716)...
34:{"level": "INFO", "logger": "uvicorn.error", "message": "Shutting down", "timestamp": "2026-12-18T01:27:22.478038+00:00"}
36:{"level": "INFO", "logger": "uvicorn.error", "message": "Waiting for application shutdown.", "timestamp": "2026-12-18T01:27:22.581007+00:00"}
37:{"level": "INFO", "logger": "uvicorn.error", "message": "Application shutdown complete.", "timestamp": "2026-12-18T01:27:22.582543+00:00"}
38:{"level": "INFO", "logger": "uvicorn.error", "message": "Finished server process [92742]", "color_message": "Finished server process [\u001b[36m%d\u001b[0m]", "timesta
40:==> dev.sh: postgres is still running (docker compose down to stop it).
41:make: *** [dev] Error 130
$ lsof -nP -iTCP:8000 -iTCP:3000 -sTCP:LISTEN; echo "lsof exit: $?"
lsof exit: 1
$ pgrep -fl "uvicorn app.main|next dev|next-server"; echo "pgrep exit: $?"
pgrep exit: 1
$ docker compose ps
NAME                 IMAGE           COMMAND                  SERVICE    CREATED          STATUS                    PORTS
curryxu-postgres-1   postgres:18.7   "docker-entrypoint.s…"   postgres   12 seconds ago   Up 12 seconds (healthy)   0.0.0.0:5433->5432/tcp, [::]:5433->5432/tcp
```

#### 步骤 11 前置：干净克隆上的 `make check` 与 `make e2e`（`9a4f8e2`）

方法：`git clone` 本 worktree 到临时目录，在克隆里 `uv sync --frozen`、`pnpm --dir apps/web install --frozen-lockfile`，再跑 `make check` 与 `make e2e`；两条命令退出码都是 0；克隆里没有 `apps/web/next-env.d.ts`（已不入库，D20.7），`tsc --noEmit` 照样通过；两条命令跑完后在克隆里执行：

```
$ git status --short | wc -l
       0
```

输出 0，即工作区没有任何改动；临时目录随后删除。

```
$ cd apps/api && uv sync --frozen
 + websockets==17.4
 + wrapt==2.5.2
$ pnpm --dir apps/web install --frozen-lockfile
✓ Lockfile passes supply-chain policies
· Lockfile is up to date, resolution step is skipped

Done in 2.1s using pnpm v12.29.0
```

```
$ make check > clean-clone-make-check.log 2>&1; grep -nE "PASSED|All checks passed|files already formatted|Success: no issues|passed in|Test Files|Tests  |Generating static pages using 4 workers \(3/3\)|Successfully built|Successfully tagged" clean-clone-make-check.log
13:==> Contract check PASSED: artifacts are up to date.
15:All checks passed!
17:34 files already formatted
23:Success: no issues found in 34 source files
48:============================= 30 passed in 16.60s ==============================
54: Test Files  7 passed (7)
55:      Tests  24 passed (24)
72:✓ Generating static pages using 4 workers (3/3) in 61ms
138:Successfully built 41ee9e3c4b20
139:Successfully tagged curryxu-api:local
```

```
$ make e2e > clean-clone-make-e2e.log 2>&1; grep -nE "Running [0-9]+ tests|passed|failed|tearing down" clean-clone-make-e2e.log
183:Running 8 tests using 1 worker
196:  8 passed (2.6s)
197:==> e2e.sh: tearing down compose stack...
```

### 最终评审修复轮（F1–F5）

时间：2026-12-17，commit 698e936，新上下文。

#### F1 — logging.py（JSON 格式器冗余路径）

原始原始行（修复前）：

```
{"timestamp": "2026-12-17T10:21:32.238691+00:00", "level": "INFO", "logger": "t", "message": "hello world"}
```

`"timestamp"` 计数 = 1；`timestamp=True` 以 ISO-8601 覆盖了 `asctime` rename，未实际重复。新增的强测试（单 key + timezone-aware ISO 断言）在修复前后均通过。最小改动：从 `fmt` 和 `rename_fields` 中去掉 `%(asctime)s`/`"asctime"` 路径，保留 `timestamp=True` 作为唯一来源。

修复后原始行：

```
{"level": "INFO", "logger": "t", "message": "hello world", "timestamp": "2026-12-17T10:23:56.030692+00:00"}
```

```
$ cd apps/api && uv run pytest tests/unit/test_logging.py -v
tests/unit/test_logging.py::test_logging__输出为单行JSON PASSED
tests/unit/test_logging.py::test_logging__timestamp字段唯一且为ISO8601 PASSED
tests/unit/test_logging.py::test_logging__重复调用不叠加handler PASSED
3 passed in 0.21s
```

#### F2 — alembic.ini（file_template 防碰撞）

探针修订生成的文件名：`20261217_11a2a5786447_probe_final_review.py`（含 rev）。探针文件已删除，`alembic heads` 仍输出 `0001 (head)`，基线迁移文件未修改。

```
$ cd apps/api && DATABASE_URL=postgresql+psycopg://x:x@localhost:1/x uv run alembic heads
0001 (head)
```

#### F3 — tokens.test.ts（accent-on 断言移出循环）

accent-on 断言移到 `for (const bgInfo of backgrounds)` 循环外；border-input 断言因依赖 `bgInfo.rgba` 保留在循环内。mutation 验证：将 `--accent-on` 临时改为 `#ffffff`，测试输出 `--accent-on on --accent: 1.00 < 4.5` 并失败（RED），还原后 12 passed（GREEN）。Prettier 检查通过。

```
$ cd apps/web && pnpm vitest run src/styles/tokens.test.ts
Test Files  1 passed (1)
Tests  12 passed (12)
```

#### F4 — conftest.py（ResourceWarning 核查）

```
$ cd apps/api && uv run pytest tests/integration -q -W error::ResourceWarning -p no:cacheprovider
8 passed in 6.98s
```

无 ResourceWarning，未作修改。

#### F5 — check-api-contract.sh（grep 固定字符串）

`grep "$p"` 改为 `grep -F -- "$p"`，bash 3.2 兼容。运行验证（exit 0）：

```
$ bash scripts/check-api-contract.sh
==> Contract check PASSED: artifacts are up to date.
```

RED 演示（添加探针路由后运行）：

```
==> Contract check FAILED: the following artifacts changed after regeneration:
  CHANGED: .../apps/api/openapi.json
  CHANGED: .../apps/web/src/lib/api-client/index.ts
  CHANGED: .../apps/web/src/lib/api-client/sdk.gen.ts
  CHANGED: .../apps/web/src/lib/api-client/types.gen.ts
```

探针路由还原后树干净，`api-client.sh` 重新生成后仅 `logging.py` 有修改记录。

#### 全量绿测

```
$ make lint
All checks passed!
34 files already formatted
All matched files use Prettier code style!
```

```
$ make typecheck
Success: no issues found in 34 source files
```

```
$ make test
30 passed in 10.33s
Test Files  7 passed (7)  Tests  24 passed (24)
```

```
$ make api-contract
==> Contract check PASSED: artifacts are up to date.
```

```
$ pnpm --dir apps/web build
✓ Compiled successfully in 1376ms
Generating static pages using 4 workers (3/3)
```

### 合并前修复：Node/pnpm 版本检查与 `.gitleaks.toml` 注释（2026-12-18，owner 答复之后）

时间：2026-12-18。分支 `feature/chore-bootstrap-site`。被验证提交：`071a32a`（代码提交 `ceb11f6` 与 `071a32a`；本节与 design.md D20.22 在它们之后以文档提交写入，只改文档）。是否新上下文：否（延续 apply 会话；这不是新的 `/openspec-verify-change` 运行，见 `## OpenSpec Verify` 末尾的补充）。环境：Node v26.15.0、pnpm 12.29.0、uv 0.13.16、GNU Make 3.81、`/bin/bash` 3.2.57、Docker（Colima）；`POSTGRES_PORT=5433`；`DOCKER_HOST` 等取自会话脚本 env.sh（D20.9）。

**起因**：owner 2026-12-18 对协调者的答复（由协调者转述，原文我没有独立核实）：1）关键代码的人工 review 由 owner 自己做；2）合并前修 verify 的两条 SUGGESTION：Makefile 加 Node/pnpm 版本检查（版本不对时给出清楚的报错并退出，不要拖到 `next build` 才失败）、更新 `.gitleaks.toml` 里放行字面量的过时注释（去掉过时行号，写清它为什么存在）；3）之后可以归档，并 push 分支、开 PR（归档提交放在同一个 PR）。协调者随后更新了指示（owner 在聊天里说「都按照你的推荐来，我来 review PR」）：**关键代码的人工 review 由 owner 在 PR 上做，合并前完成，不用等 review 再归档；合并由 owner 决定**。本节记录第 2 条的修复与重跑；归档、push、开 PR 是紧接着的下一步，不在本节。写入本节时人工 review 尚未发生。

做法与理由见 design.md D20.22（Agent 自定）。改动文件如下（两个代码提交都先写了会失败的测试；下面的命令输出都取自 `071a32a` 之后、写入本节之前的工作区）：

```
$ git log --oneline -3
071a32a fix(ci): 更新 .gitleaks.toml 放行字面量的过时注释
ceb11f6 fix(dev): make 在 Node/pnpm 版本不符时先报错退出
f68a02c docs(spec): 记录第 1 次 verify（G2）的结果与基线自检
$ git diff --stat f68a02c..HEAD
 .gitleaks.toml                              |  17 ++-
 Makefile                                    |  30 +++--
 README.md                                   |   2 +-
 apps/api/tests/unit/test_check_toolchain.py | 187 ++++++++++++++++++++++++++++
 apps/api/tests/unit/test_gitleaks_config.py |  53 ++++++++
 scripts/check-toolchain.sh                  |  78 ++++++++++++
 6 files changed, 351 insertions(+), 16 deletions(-)
$ git ls-files -s scripts/check-toolchain.sh
100755 426802f3066caf2d0cea57a574315a03899f06be 0	scripts/check-toolchain.sh
```

#### 1. 先红

在修复之前的提交 `f68a02c` 上重现（`git archive f68a02c` 导出到临时目录，放入两份新测试，用本仓库的虚拟环境运行；导出树里没有 `scripts/check-toolchain.sh`，Makefile 与 `.gitleaks.toml` 都是旧的）。27 个失败、1 个通过；唯一通过的是 `migrate` 不做 Node 检查的守卫用例，它本来就应该通过。

```
$ python -m pytest tests/unit/test_check_toolchain.py tests/unit/test_gitleaks_config.py -q -p no:cacheprovider > prereview-red.log 2>&1; echo "exit: $?"
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__Node主版本低于要求时报错退出
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__pnpm主版本不符时报错退出
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__pnpm主版本更高时同样报错退出
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__Node与pnpm都不符时一并报出
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__缺少命令时报错退出[node]
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__缺少命令时报错退出[pnpm]
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__版本符合时静默通过
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__更高的Node主版本也通过
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__Node要求取自node_version文件
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__pnpm要求取自packageManager字段
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__要求来源文件读不出版本时报错而不是放行
FAILED tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[check]
FAILED tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[test]
FAILED tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[typecheck]
FAILED tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[lint]
FAILED tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[build]
FAILED tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[dev]
FAILED tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[api-client]
FAILED tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[api-contract]
FAILED tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[e2e]
FAILED tests/unit/test_check_toolchain.py::test_makefile__check整体只做一次工具链检查
FAILED tests/unit/test_check_toolchain.py::test_makefile__版本不对时在运行任何工具前失败[check]
FAILED tests/unit/test_check_toolchain.py::test_makefile__版本不对时在运行任何工具前失败[typecheck]
FAILED tests/unit/test_check_toolchain.py::test_makefile__版本不对时在运行任何工具前失败[build]
FAILED tests/unit/test_check_toolchain.py::test_makefile__版本不对时在运行任何工具前失败[e2e]
FAILED tests/unit/test_gitleaks_config.py::test_gitleaks配置__注释不引用行号
FAILED tests/unit/test_gitleaks_config.py::test_gitleaks配置__每个放行字面量上方紧挨着说明注释
27 failed, 1 passed in 4.08s
exit: 1
```

失败原因按类归纳（`uniq -c` 左边是出现次数）：脚本不存在；每个目标的第一条命令是它自己的工具而不是检查；版本不对时 make 照样去启动 `uv`、`pnpm`、`docker`；`.gitleaks.toml` 的注释引用了行号，两个字面量上方没有注释。

```
$ grep -E "^E +(FileNotFoundError|AssertionError|第 )" prereview-red.log | sed -E 's/^E +//' | sed -E 's#/private/tmp/red-tree#<导出树>#' | sort | uniq -c
   1 第 30 行：'''eyJhbGciOiJub25lIn0\.eyJzdWIiOiIxIn0\.stub''',
   1 第 31 行：'''AKIAIOSFODNN7TESTKEY''',
   1 第 32 行：# Task 9 Fix round 2 narrow-proof key – appears in verification.md line 932 as evidence of non-whitelist detection
   2 AssertionError: 注释里不要写文件行号，它们会过时：
   1 AssertionError: assert 'v16.15.0' in '/bin/sh: uv: command not found\nmake: *** [typecheck] Error 127\n'
   1 AssertionError: assert 'v16.15.0' in 'make: docker: No such file or directory\nmake: *** [build] Error 1\n'
   1 AssertionError: assert 'v16.15.0' in 'scripts/check-api-contract.sh: line 22: mktemp: command not found\nmake: *** [api-contract] Error 127\n'
   1 AssertionError: make api-client 的第一条命令应是工具链检查：'scripts/api-client.sh'
   1 AssertionError: make api-contract 的第一条命令应是工具链检查：'scripts/check-api-contract.sh'
   1 AssertionError: make build 的第一条命令应是工具链检查：'pnpm --dir apps/web build'
   1 AssertionError: make check 的第一条命令应是工具链检查：'scripts/check-api-contract.sh'
   1 AssertionError: make dev 的第一条命令应是工具链检查：'scripts/dev.sh'
   1 AssertionError: make e2e 的第一条命令应是工具链检查：'E2E_ARGS="" scripts/e2e.sh'
   1 AssertionError: make lint 的第一条命令应是工具链检查：'cd apps/api && uv run ruff check .'
   1 AssertionError: make test 的第一条命令应是工具链检查：'cd apps/api && uv run pytest'
   1 AssertionError: make typecheck 的第一条命令应是工具链检查：'cd apps/api && uv run mypy .'
   1 AssertionError: scripts/check-api-contract.sh
  11 FileNotFoundError: [Errno 2] No such file or directory: '<导出树>/scripts/check-toolchain.sh'
```

说明：我第一次跑红时，测试辅助函数有个 bug（`mkdir` 没带 `parents=True`），一部分用例因为临时目录不存在而失败，不是因为功能缺失。修好辅助函数之后重跑，红才算数；上面是修好之后的红。

#### 2. 变绿

```
$ cd apps/api && uv run pytest tests/unit/test_check_toolchain.py tests/unit/test_gitleaks_config.py -v -p no:cacheprovider > prereview-green.log 2>&1; echo "exit: $?"
tests/unit/test_check_toolchain.py::test_check_toolchain脚本__Node主版本低于要求时报错退出 PASSED [  3%]
tests/unit/test_check_toolchain.py::test_check_toolchain脚本__pnpm主版本不符时报错退出 PASSED [  7%]
tests/unit/test_check_toolchain.py::test_check_toolchain脚本__pnpm主版本更高时同样报错退出 PASSED [ 10%]
tests/unit/test_check_toolchain.py::test_check_toolchain脚本__Node与pnpm都不符时一并报出 PASSED [ 14%]
tests/unit/test_check_toolchain.py::test_check_toolchain脚本__缺少命令时报错退出[node] PASSED [ 17%]
tests/unit/test_check_toolchain.py::test_check_toolchain脚本__缺少命令时报错退出[pnpm] PASSED [ 21%]
tests/unit/test_check_toolchain.py::test_check_toolchain脚本__版本符合时静默通过 PASSED [ 25%]
tests/unit/test_check_toolchain.py::test_check_toolchain脚本__更高的Node主版本也通过 PASSED [ 28%]
tests/unit/test_check_toolchain.py::test_check_toolchain脚本__Node要求取自node_version文件 PASSED [ 32%]
tests/unit/test_check_toolchain.py::test_check_toolchain脚本__pnpm要求取自packageManager字段 PASSED [ 35%]
tests/unit/test_check_toolchain.py::test_check_toolchain脚本__要求来源文件读不出版本时报错而不是放行 PASSED [ 39%]
tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[check] PASSED [ 42%]
tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[test] PASSED [ 46%]
tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[typecheck] PASSED [ 50%]
tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[lint] PASSED [ 53%]
tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[build] PASSED [ 57%]
tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[dev] PASSED [ 60%]
tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[api-client] PASSED [ 64%]
tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[api-contract] PASSED [ 67%]
tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[e2e] PASSED [ 71%]
tests/unit/test_check_toolchain.py::test_makefile__migrate只用uv所以不做Node检查 PASSED [ 75%]
tests/unit/test_check_toolchain.py::test_makefile__check整体只做一次工具链检查 PASSED [ 78%]
tests/unit/test_check_toolchain.py::test_makefile__版本不对时在运行任何工具前失败[check] PASSED [ 82%]
tests/unit/test_check_toolchain.py::test_makefile__版本不对时在运行任何工具前失败[typecheck] PASSED [ 85%]
tests/unit/test_check_toolchain.py::test_makefile__版本不对时在运行任何工具前失败[build] PASSED [ 89%]
tests/unit/test_check_toolchain.py::test_makefile__版本不对时在运行任何工具前失败[e2e] PASSED [ 92%]
tests/unit/test_gitleaks_config.py::test_gitleaks配置__注释不引用行号 PASSED [ 96%]
tests/unit/test_gitleaks_config.py::test_gitleaks配置__每个放行字面量上方紧挨着说明注释 PASSED [100%]
============================= 28 passed in 10.61s ==============================
exit: 0
```

#### 3. 变异检查（证明测试能抓到回归）

每一项都是：把代码改坏一处，只跑 `test_check_toolchain.py`，看哪些用例失败，再用 `git show HEAD:<文件>` 还原。每项先执行下面的 `sed`（或等价的改动），然后运行 `cd apps/api && uv run pytest tests/unit/test_check_toolchain.py -q -p no:cacheprovider | grep -E "^FAILED|passed|failed" | sed "s/ - .*//"`，围栏里在改动命令之后列的是这条运行命令的输出。四项都被抓到，还原之后 26 个用例全过，`git diff --stat` 为空，脚本权限仍是 100755。

**M1: 去掉 lint 目标上的 _toolchain 依赖**

```
$ sed -i "" "s/^lint: _toolchain$/lint:/" Makefile
FAILED tests/unit/test_check_toolchain.py::test_makefile__用到Node或pnpm的目标先做工具链检查[lint]
1 failed, 25 passed in 12.53s
```

**M2: Node 比较写成 -le（把恰好等于要求的主版本也拒绝）**

```
$ sed -i "" "s/-lt \"\$required_node_major\"/-le \"\$required_node_major\"/" scripts/check-toolchain.sh
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__版本符合时静默通过
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__Node要求取自node_version文件
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__pnpm要求取自packageManager字段
3 failed, 23 passed in 10.51s
```

**M3: pnpm 比较写成 -lt（放过更高的主版本）**

```
$ sed -i "" "s/-ne \"\$required_pnpm_major\"/-lt \"\$required_pnpm_major\"/" scripts/check-toolchain.sh
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__pnpm主版本更高时同样报错退出
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__pnpm要求取自packageManager字段
2 failed, 24 passed in 11.40s
```

**M4: 发现问题后不以非零退出码结束（把末尾的 exit 1 换成 exit 0）**

```
$ sed -i "" "\$d" scripts/check-toolchain.sh; sed -i "" "\$d" scripts/check-toolchain.sh; printf '  exit 0\nfi\n' >> scripts/check-toolchain.sh
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__Node主版本低于要求时报错退出
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__pnpm主版本不符时报错退出
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__pnpm主版本更高时同样报错退出
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__Node与pnpm都不符时一并报出
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__缺少命令时报错退出[node]
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__缺少命令时报错退出[pnpm]
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__Node要求取自node_version文件
FAILED tests/unit/test_check_toolchain.py::test_check_toolchain脚本__pnpm要求取自packageManager字段
FAILED tests/unit/test_check_toolchain.py::test_makefile__版本不对时在运行任何工具前失败[check]
FAILED tests/unit/test_check_toolchain.py::test_makefile__版本不对时在运行任何工具前失败[typecheck]
FAILED tests/unit/test_check_toolchain.py::test_makefile__版本不对时在运行任何工具前失败[build]
FAILED tests/unit/test_check_toolchain.py::test_makefile__版本不对时在运行任何工具前失败[e2e]
12 failed, 14 passed in 12.35s
```

**恢复后**

```
$ git diff --stat -- Makefile scripts/check-toolchain.sh; git status --short
 M openspec/changes/chore-bootstrap-site/design.md
$ cd apps/api && uv run pytest tests/unit/test_check_toolchain.py -q -p no:cacheprovider | grep -E "^FAILED|passed|failed" | sed "s/ - .*//"
26 passed in 11.31s
```

#### 4. 真实环境里的行为

默认 shell（没有切到 Node 26）就是验证者当时撞上的环境：Node 16.15.0、pnpm 6.11.0。现在直接运行脚本与 `make typecheck` 都在运行任何工具之前停下，报出两个问题和各自的修复办法，没有再留下 `.pnpm-debug.log`：

```
$ node -v; pnpm --version
v16.15.0
6.11.0
$ scripts/check-toolchain.sh; echo "exit: $?"
错误：本机工具链与仓库要求不符，已在运行任何步骤之前停止（否则要等到 next build 之类的步骤才以难懂的方式失败）：
  - Node 版本过低：当前 v16.15.0，需要 >= 26（见 .node-version）；可用 `nvm use 26` 切换（fnm、volta 同理）。
  - pnpm 主版本不符：当前 6.11.0，需要 12.x（见 apps/web/package.json 的 packageManager）；可用 `npm install -g pnpm@12` 安装。
exit: 1
$ make typecheck; echo "exit: $?"
scripts/check-toolchain.sh
错误：本机工具链与仓库要求不符，已在运行任何步骤之前停止（否则要等到 next build 之类的步骤才以难懂的方式失败）：
  - Node 版本过低：当前 v16.15.0，需要 >= 26（见 .node-version）；可用 `nvm use 26` 切换（fnm、volta 同理）。
  - pnpm 主版本不符：当前 6.11.0，需要 12.x（见 apps/web/package.json 的 packageManager）；可用 `npm install -g pnpm@12` 安装。
make: *** [_toolchain] Error 1
exit: 2
$ ls .pnpm-debug.log apps/web/pnpm-debug.log
ls: .pnpm-debug.log: No such file or directory
ls: apps/web/pnpm-debug.log: No such file or directory
```

切到正确的工具链（先 source 会话脚本 env.sh）后，脚本静默通过、退出码 0：

```
$ source .superpowers/sdd/plan/env.sh >/dev/null 2>&1; node -v; pnpm --version; scripts/check-toolchain.sh; echo "exit: $?"
v26.15.0
12.29.0
exit: 0
```

#### 5. 全量检查（`071a32a`）

`make check` 退出码 0。pytest 从 30 个变成 58 个（新增 28 个），vitest 仍是 24 个；日志里 `scripts/check-toolchain.sh` 只出现一次，证明 `make check` 整体只检查一次（日志的头两行是运行前写入的提交与工具版本，最后一行 `exit=` 是运行后写入的退出码）：

```
$ POSTGRES_PORT=5433 make check > prereview-make-check.log 2>&1; echo "exit: $?"
$ grep -nE "^HEAD=|^node=|^scripts/check-toolchain.sh$|PASSED|All checks passed|files already formatted|Success: no issues|passed in|Test Files|Tests  |Generating static pages using 4 workers \(3/3\)|Successfully built|Successfully tagged|^exit=" prereview-make-check.log
1:HEAD=071a32a
2:node=v26.15.0 pnpm=12.29.0 uv=uv 0.13.16 (8787597ab 2026-12-15 aarch64-apple-darwin) make=GNU Make 3.81
4:scripts/check-toolchain.sh
17:==> Contract check PASSED: artifacts are up to date.
19:All checks passed!
21:36 files already formatted
27:Success: no issues found in 36 source files
54:============================= 58 passed in 21.66s ==============================
60: Test Files  7 passed (7)
61:      Tests  24 passed (24)
78:✓ Generating static pages using 4 workers (3/3) in 66ms
143:Successfully built 8aeacbdc6f4a
144:Successfully tagged curryxu-api:local
145:exit=0
$ grep -c '^scripts/check-toolchain.sh$' prereview-make-check.log
1
```

`make e2e` 退出码 0（8 个用例）；运行之后没有残留容器、卷、监听端口和进程。`make e2e` 的第一条命令也是工具链检查：

```
$ POSTGRES_PORT=5433 make e2e > prereview-make-e2e.log 2>&1; echo "exit: $?"
$ grep -nE "^HEAD=|^node=|^scripts/check-toolchain.sh$|Running [0-9]+ tests|›|passed|failed|tearing down|^exit=" prereview-make-e2e.log
1:HEAD=071a32a
2:node=v26.15.0 pnpm=12.29.0
4:scripts/check-toolchain.sh
186:Running 8 tests using 1 worker
188:[1/8] [chromium] › e2e/smoke.spec.ts:7:1 › 首页__状态码200
189:[2/8] [chromium] › e2e/smoke.spec.ts:12:1 › 首页__只有一个h1
190:[3/8] [chromium] › e2e/smoke.spec.ts:18:1 › 首页__html的lang为zh-CN
191:[4/8] [chromium] › e2e/smoke.spec.ts:24:1 › 首页__第一次Tab聚焦跳到正文
192:[5/8] [chromium] › e2e/smoke.spec.ts:31:1 › 首页__320px宽度无横向滚动
193:[6/8] [chromium] › e2e/smoke.spec.ts:40:1 › 首页__axe无serious或critical
194:[7/8] [chromium] › e2e/smoke.spec.ts:63:1 › compose栈__readyz返回200
195:[8/8] [chromium] › e2e/smoke.spec.ts:70:1 › compose栈__能读到API容器的输出
196:[chromium] › e2e/smoke.spec.ts:70:1 › compose栈__能读到API容器的输出
199:  8 passed (3.5s)
200:==> e2e.sh: tearing down compose stack...
217:exit=0
$ docker compose -p curryxu-e2e ps -a; docker ps -a --format '{{.Names}}'; docker volume ls | grep curryxu-e2e; echo "volume grep exit: $?"; lsof -nP -iTCP:5532 -iTCP:8100 -iTCP:3100 -sTCP:LISTEN; echo "lsof exit: $?"; pgrep -fl "next start|next-server|playwright"; echo "pgrep exit: $?"
NAME      IMAGE     COMMAND   SERVICE   CREATED   STATUS    PORTS
volume grep exit: 1
lsof exit: 1
pgrep exit: 1
```

其余检查（工作区只有 design.md 一处待提交的修改时运行，它不影响这些检查的结果）：

```
$ openspec validate chore-bootstrap-site --strict
Change 'chore-bootstrap-site' is valid
ℹ [INFO] file: skip_specs is set in .openspec.yaml: change declares no spec-level behavior changes, zero deltas accepted
exit: 0
$ bash .sdd/scripts/check.sh

$ openspec schema validate team-sdd
Note: Schema commands are experimental and may change.
✓ Schema 'team-sdd' is valid

$ openspec validate --all --strict
✓ change/chore-bootstrap-site
  ℹ [INFO] file: skip_specs is set in .openspec.yaml: change declares no spec-level behavior changes, zero deltas accepted
✓ config/lifecycle
Totals: 2 passed, 0 failed (2 items)

$ openspec validate --archived
No archived changes found.

✓ 规格校验全部通过
exit: 0
$ gitleaks dir . --config .gitleaks.toml --no-banner --redact
10:52AM INF scanned ~1867483 bytes (1.87 MB) in 172ms
10:52AM INF no leaks found
exit: 0
$ gitleaks git . --config .gitleaks.toml --no-banner --redact
10:52AM INF 58 commits scanned.
10:52AM INF scanned ~17947468 bytes (17.95 MB) in 528ms
10:52AM INF no leaks found
exit: 0
$ actionlint .github/workflows/ci.yml .github/workflows/sdd-check.yml
exit: 0
$ shellcheck scripts/check-toolchain.sh
exit: 0
```

#### 6. 边界与没有验证的事

- `ci.yml` 里的 `check`、`e2e` 两个 job 现在会先跑 `scripts/check-toolchain.sh`；它们读的是同样的 `.node-version` 与 `packageManager`，预期通过，但还没有在 GitHub 的 Linux runner 上跑过（新测试里用 `/bin/bash` 与系统命令，预期在 ubuntu 上可用，同样未验证）。要等 PR 上的 CI。
- 只在这台 macOS 上运行过（`/bin/bash` 3.2.57、GNU Make 3.81）。
- 没有在装了其他主版本 pnpm 的机器上验证：若某个 pnpm 版本会按 `packageManager` 自动切换，本检查仍会拒绝主版本不同的安装（design.md D20.22 的「代价」）。
- 本节之前写下的证据文字里仍有「第 932 行」「第 32 行」之类的旧行号，它们描述的是当时的状态，没有回改；只改了 `.gitleaks.toml` 里的注释。
- 对关键代码的人工 review：尚未发生；由 owner 在 PR 上进行，合并前完成。
- 本地原始日志（git 忽略）：`.superpowers/sdd/plan/pending-run/prereview-{red,green,mutations,make-check,make-e2e,other-checks}.log`。

### PR 上 CI 的第一次真实运行（2026-12-18，PR #1）

> 补记说明（change `fix-ci-compose-and-web-followups`）：本节、本文件顶部「2026-12-18（PR #1）更新」、「合并前修复」之后表格里 `ci.yml` 一行，以及 design.md D20.23，写于本项目还在 `CurryXuXiaoGang/curryxu` 仓库的时期。其中的链接指向该仓库；提交号 `c1a796d`、`2ac2e3b` 不在本仓库当前分支的历史里。文字按当时原样保留。

PR：https://github.com/CurryXuXiaoGang/curryxu/pull/1（`feature/chore-bootstrap-site` → `main`）。这是 `ci.yml` 第一次在 GitHub 上真正运行，也是上面「Not verified」里一直没有证据的那一项。

**第一次运行失败（`c1a796d`，运行 50215694366）**：`check`、`e2e`、`security` 三个 job 都在「Set up job」就失败，每个只用了 2 到 3 秒，没有跑到任何测试。原因是 `astral-sh/setup-uv@v10` 这个标签不存在：setup-uv 只发布完整版本号的标签（`v10.4.2` 这样的），没有浮动的 `v10`。`actionlint` 只检查语法、不检查标签是否存在，所以本地的所有检查都没有发现。`sdd-check` 工作流同一时间通过，它不用 setup-uv。

```
$ gh run view 50215694366 --repo CurryXuXiaoGang/curryxu

X feature/chore-bootstrap-site ci CurryXuXiaoGang/curryxu#1 · 50215694366
Triggered via pull_request about 9 minutes ago

JOBS
X check in 2s (ID 154870745779)
  X Set up job
X security in 2s (ID 154870746107)
  X Set up job
X e2e in 3s (ID 154870746180)
  X Set up job

ANNOTATIONS
X Unable to resolve action `astral-sh/setup-uv@v10`, unable to find version `v10`
check: .github#31

X Unable to resolve action `astral-sh/setup-uv@v10`, unable to find version `v10`
security: .github#31

X Unable to resolve action `astral-sh/setup-uv@v10`, unable to find version `v10`
e2e: .github#31


To see what failed, try: gh run view 50215694366 --log-failed
View this run on GitHub: https://github.com/CurryXuXiaoGang/curryxu/actions/runs/50215694366
```

按 systematic-debugging 先确认根因再改：逐个核对工作流里每个 action 的标签是否存在。只有 `setup-uv@v10` 缺失，其余四个（`checkout@v7`、`setup-node@v7`、`pnpm/action-setup@v6`、`upload-artifact@v7`）都在。

```
$ chk() { if gh api "repos/$1/git/ref/tags/$2" -q .object.sha >/dev/null 2>&1; then echo "EXISTS   $1@$2"; else echo "MISSING  $1@$2"; fi; }; chk actions/checkout v7; chk actions/setup-node v7; chk pnpm/action-setup v6; chk astral-sh/setup-uv v10; chk astral-sh/setup-uv v10.4.2; chk actions/upload-artifact v7
EXISTS   actions/checkout@v7
EXISTS   actions/setup-node@v7
EXISTS   pnpm/action-setup@v6
MISSING  astral-sh/setup-uv@v10
EXISTS   astral-sh/setup-uv@v10.4.2
EXISTS   actions/upload-artifact@v7
```

修复提交 `2ac2e3b`：三处 `setup-uv@v10` 改成确实存在的 `v10.4.2`（决定见 design.md D20.23，Agent 自定）。

```
$ git diff c1a796d 2ac2e3b -- .github/workflows/ci.yml | grep -E '^[-+] '
-      - uses: astral-sh/setup-uv@v10
+      - uses: astral-sh/setup-uv@v10.4.2
-      - uses: astral-sh/setup-uv@v10
+      - uses: astral-sh/setup-uv@v10.4.2
-      - uses: astral-sh/setup-uv@v10
+      - uses: astral-sh/setup-uv@v10.4.2
```

**第二次运行（`2ac2e3b`，运行 50216121500）全部通过**。`check` 在 Linux runner（ubuntu）上执行了 `make check`，其中包含本 change 新增的 28 个测试，所以上面「合并前修复」第 6 部分里「新测试在 ubuntu 上是否可用」这一条现在有了证据；`e2e` 跑了 8 个用例；`security` 里 gitleaks 的下载校验、`pip-audit`、`pnpm audit` 都通过。表里的两个 `check` 一个是 `sdd-check` 工作流的，一个是 `ci` 的：

```
$ gh pr checks 1 --repo CurryXuXiaoGang/curryxu
check	pass	13s	https://github.com/CurryXuXiaoGang/curryxu/actions/runs/50216121471/job/154872144177	
check	pass	1m1s	https://github.com/CurryXuXiaoGang/curryxu/actions/runs/50216121500/job/154872144555	
e2e	pass	1m32s	https://github.com/CurryXuXiaoGang/curryxu/actions/runs/50216121500/job/154872144382	
security	pass	26s	https://github.com/CurryXuXiaoGang/curryxu/actions/runs/50216121500/job/154872144222	
$ gh run list --repo CurryXuXiaoGang/curryxu --branch feature/chore-bootstrap-site --limit 6 --json databaseId,workflowName,conclusion,headSha,event,status -q '.[] | "\(.databaseId) \(.workflowName) \(.event) \(.status)/\(.conclusion) \(.headSha[0:7])"'
50216121471 sdd-check pull_request completed/success 2ac2e3b
50216121500 ci pull_request completed/success 2ac2e3b
50215693531 sdd-check pull_request completed/success c1a796d
50215694366 ci pull_request completed/failure c1a796d
```

三个 job 的关键日志行（每行前面是 job 名、步骤名和时间戳）：

```
$ gh run view 50216121500 --repo CurryXuXiaoGang/curryxu --job 154872144555 --log | perl -CS -pe 's/\e\[[0-9;]*m//g; s/\^\[\[[0-9;]*m//g; s/\x{FEFF}//g' | grep -E "check-toolchain\.sh$|PASSED: artifacts|All checks passed|Success: no issues|passed in|Test Files" | cut -c1-200
check	make check	2026-12-18T03:18:52.4826332Z scripts/check-toolchain.sh
check	make check	2026-12-18T03:18:54.8470487Z ==> Contract check PASSED: artifacts are up to date.
check	make check	2026-12-18T03:18:54.8639579Z All checks passed!
check	make check	2026-12-18T03:19:02.1177374Z Success: no issues found in 36 source files
check	make check	2026-12-18T03:19:16.0326555Z ============================= 58 passed in 11.56s ==============================
check	make check	2026-12-18T03:19:18.8050658Z  Test Files  7 passed (7)
$ gh run view 50216121500 --repo CurryXuXiaoGang/curryxu --job 154872144382 --log | perl -CS -pe 's/\e\[[0-9;]*m//g; s/\^\[\[[0-9;]*m//g; s/\x{FEFF}//g' | grep -E "check-toolchain\.sh$|Running [0-9]+ tests| passed|tearing down" | cut -c1-200
e2e	make e2e	2026-12-18T03:19:09.0503878Z scripts/check-toolchain.sh
e2e	make e2e	2026-12-18T03:19:55.2994632Z Running 8 tests using 1 worker
e2e	make e2e	2026-12-18T03:19:57.4223952Z   8 passed (3.0s)
e2e	make e2e	2026-12-18T03:19:57.4513537Z ==> e2e.sh: tearing down compose stack...
$ gh run view 50216121500 --repo CurryXuXiaoGang/curryxu --job 154872144222 --log | perl -CS -pe 's/\e\[[0-9;]*m//g; s/\^\[\[[0-9;]*m//g; s/\x{FEFF}//g' | grep -E "No known vulnerabilities|gitleaks\.tar\.gz: OK|\./gitleaks git" | cut -c1-200
security	pip-audit（后端依赖漏洞扫描）	2026-12-18T03:18:59.0008805Z No known vulnerabilities found
security	pnpm audit（前端依赖漏洞扫描）	2026-12-18T03:18:59.1453274Z No known vulnerabilities found
security	下载并校验 gitleaks v8.30.1	2026-12-18T03:18:59.3313796Z gitleaks.tar.gz: OK
security	gitleaks（git 历史密钥扫描）	2026-12-18T03:18:59.4144507Z ##[group]Run ./gitleaks git . --config .gitleaks.toml --redact --no-banner
security	gitleaks（git 历史密钥扫描）	2026-12-18T03:18:59.4144899Z ./gitleaks git . --config .gitleaks.toml --redact --no-banner
```

这一节只证明 CI 的三个 job 与 `sdd-check` 在 `2ac2e3b` 上通过；PR 上还没有人工 review，关键代码的人工 review 仍然由 owner 在 PR 上做。

## OpenSpec Verify
<!-- 每次运行 /openspec-verify-change 追加一个小节：时间、commit、是否新上下文、CRITICAL / WARNING / SUGGESTION 逐条与处理结论 -->

### 2026-12-18 第 1 次 verify

- 时间：2026-12-18。
- 被验证提交：`98f5a9b`（`feature/chore-bootstrap-site` 的 HEAD；批准的规划提交 `f3898ee` 之后共 44 个提交，比 `main` 多 45 个提交）。
- 是否新上下文：**是**。验证由一个全新上下文、没有参与过实现与评审的子 Agent（最强模型）按 `openspec-verify-change` 的步骤执行。之后控制者（延续 apply 会话的上下文，所以不是新上下文）逐条复核了它的结论，并自己重跑关键命令：项目规则 8 规定子 Agent 的自述不算证据。下面区分「验证者发现」「控制者复核」。
- 变更与 schema：`chore-bootstrap-site`，`team-sdd`，`skip_specs: true`（status 里 specs 为 skipped）。`openspec instructions apply`：14/14 remaining=0 state=all_done。

#### Summary

| 维度 | 状态 |
|---|---|
| Completeness | 14/14 tasks 已勾选且各有证据；Spec Coverage 为 Not applicable（`skip_specs: true`，没有 spec 增量） |
| Correctness | Not applicable（没有 ADDED 或 MODIFIED requirement，也没有 Scenario）；代替它的是 design.md 的 Test Strategy 与本文件「交付物 → 证明」表，由下面新跑的 `make check`、`make e2e` 支撑 |
| Coherence | Design Adherence：D1–D19 与 D20.1–D20.21 均有落点，或是已记录且已批准的偏离，没有未记录的偏离；Code Pattern Consistency：本 change 之前仓库里没有应用代码，模式由 arch.md 规定，机械规则的抽查全部通过 |

#### CRITICAL

无。

#### WARNING

无。

#### SUGGESTION

1. **Makefile 没有工具链版本检查**（控制者在复核验证者的失败运行时发现）。验证者第一次在 Node 16 / pnpm 6.11 的默认 shell 下运行 `make e2e`，`next build` 以 `ELIFECYCLE` 失败，并在仓库根目录留下一个 `.pnpm-debug.log`（未入库，已删除）。`apps/web/package.json` 的 `engines.node >=26` 只让旧版 pnpm 给出警告；arch.md「本地环境前置」与 README 已写明 Node 26。建议（可选）：`Makefile` 开头在 Node 主版本低于 26 时给出清楚的报错。处理：**已修复**（owner 2026-12-18 答复要求合并前修；提交 `ceb11f6`，决定见 design.md D20.22）：新增 `scripts/check-toolchain.sh`，Makefile 里用到 Node 或 pnpm 的目标先做检查，在默认 shell（Node 16.15.0、pnpm 6.11.0）下立刻报错退出；测试、变异检查与 `make check`、`make e2e` 的重跑见「合并前修复」一节。
2. **`.gitleaks.toml` 里一条注释过时**（控制者复核时发现）。为 `AKIAIOSFODNN7DIFFKEY` 加的那条放行字面量，注释是英文，并写着「appears in verification.md line 932」；该行号早已不对（现在第 932 行是 `$ rm .sdd/test-fake-secret.txt`，这个字面量在本文件里出现 2 次）。建议改成不带行号的中文说明。放行本身仍然需要（历史提交 `cb237c6` 里有它）。处理：**已修复**（提交 `071a32a`，同上）：三个放行字面量各自带中文说明，没有行号，放行的字面量与范围不变；`gitleaks dir` 与 `gitleaks git` 仍无泄漏。
3. **Dockerfile 的基础镜像只有 tag、没有 sha256**（`python:3.14-slim`，`ghcr.io/astral-sh/uv:0.13.15`）。这是 plan 指定的做法，arch.md §4 只要求不用 `latest`；属于评审里有意留下的 Minor 项，**owner 2026-12-18 已决定不返工、留待以后**（design.md D20.20）。

#### 控制者对验证者报告的复核（更正）

验证者的结论（无 CRITICAL、无 WARNING）经复核成立，但它的报告里有几处不准确，这里更正，不照抄：

| 验证者的说法 | 复核结果 |
|---|---|
| `actionlint` 不在 PATH，只能记为 Not verified | 不对。`.superpowers/tools/actionlint` 在 PATH 上；控制者重跑 `actionlint .github/workflows/ci.yml .github/workflows/sdd-check.yml`，退出码 0。`ci.yml` 在 GitHub 上的真实运行仍然没有（见 Not verified） |
| Vitest 的 `.agents/` 排除「未确认」 | 不对。`apps/web/vitest.config.ts` 第 25 行有 `'.agents/**'`；`eslint.config.mjs` 第 27 行、`.prettierignore` 第 12 行、`tsconfig.json` 第 49 行也有 |
| 前端 `fetch` 禁令用的规则是 `no-restricted-syntax` | 不对。实际是 `no-restricted-globals` 与 `no-restricted-properties`（`eslint.config.mjs` 第 46、53 行），`src/lib/**` 下关闭（第 72、73 行） |
| 把 design.md 的「D20.21」当成独立的「D21」 | 不对。design.md 只有 D1–D19 和 D20（下含 D20.1–D20.21） |
| 「D20.x 全部在代码、配置、脚本中找到对应落点」 | 没有逐条证据。控制者逐条核对了能在代码里验证的那些（见下表） |
| 22 个占位符里 10 个只依赖交接表 | 控制者补做了与下游两个 plan 的比对：`add-account-auth-api` 的 plan 列出 12 个占位符、`add-account-registration-login` 的 plan 列出 10 个，名称与 design.md 交接表的 22 个一一对应，没有多也没有少 |
| 建议把 `pnpm-debug.log` 加入 `.gitignore` | 不采纳：那是验证者在错误的 Node 版本下运行造成的，正常工具链下不会产生；改为上面的 SUGGESTION 1 |

#### 控制者新跑的命令（`98f5a9b`，工作区干净）

| 命令 | 退出码 | 关键输出 |
|---|---|---|
| `make check` | 0 | `Contract check PASSED`；ruff `All checks passed!`、`34 files already formatted`；mypy `no issues found in 34 source files`；`30 passed in 6.17s`；vitest `7 passed`、`24 passed`；站点构建 `Generating static pages (3/3)`；`Successfully built 8aeacbdc6f4a` |
| `make e2e` | 0 | `Running 8 tests using 1 worker`，`8 passed (3.4s)`，`tearing down compose stack...`；之后 `docker compose -p curryxu-e2e ps -a` 为空、`lsof` 无监听、`git status --short` 为空 |
| `openspec validate chore-bootstrap-site --strict` | 0 | `Change 'chore-bootstrap-site' is valid` |
| `bash .sdd/scripts/check.sh` | 0 | `规格校验全部通过` |
| `gitleaks dir` 与 `gitleaks git`（仓库配置） | 0 | `no leaks found` |
| `actionlint` 对 `ci.yml`、`sdd-check.yml` | 0 | 无输出 |

验证者在同一提交上独立跑了同样的 `make check`（30 个 pytest、24 个 vitest）与 `make e2e`（8 个用例），结果一致。完整日志在 `.superpowers/sdd/plan/pending-run/verify-make-check.log`、`verify-make-e2e.log`（只在本机，git 忽略）。

#### 设计决定核对（Design Adherence）

D1–D19：验证者对照代码逐条确认「已落实」（D4 的 Makefile 目标与写法、D5/D6 的 compose 服务与 `APP_ENV: local`、D11 的 `@hey-api/openapi-ts` 精确锁 `0.99.0`、D12/D17 的规则与排除目录、D16 的三个 job 等），没有发现偏离。控制者本次自己复核了 D2（根目录没有 workspace，`apps/web/pnpm-workspace.yaml` 只含 `overrides`），并通过新跑的 `make check` 与 `make e2e` 再次覆盖了 D4、D9、D12、D13、D14、D15 的运行结果；其余几条依靠此前各 Task 的评审记录与补跑记录，本次没有逐条重新核对。D5、D6 的偏离是 owner 已批准的，不算缺陷。

D20.1–D20.21 里能在代码里验证的，控制者逐条核对：

| 决定 | 证据 | 结论 |
|---|---|---|
| D20.3 | `.worktrees` 出现在 `eslint.config.mjs`、`.prettierignore`、`vitest.config.ts`、`tsconfig.json` | 落实 |
| D20.4 | `vitest.config.ts` 第 29–32 行 `alias: { '@': resolve(__dirname, 'src') }` | 落实 |
| D20.7 | `git ls-files apps/web/next-env.d.ts` 为空；`.gitignore` 第 24 行有 `next-env.d.ts` | 落实 |
| D20.8 | `apps/web/next.config.ts`：`agentRules: false`，`experimental.agentUpgrade: false` | 落实 |
| D20.12 | `apps/web/pnpm-workspace.yaml` 没有 `packages:`，只有三条 `overrides` | 落实 |
| D20.13 | `.gitleaks.toml` 里只有三个确切字面量的 `regexes`，没有 `openspec/` 路径放行 | 落实（SUGGESTION 2 是它的注释） |
| D20.15 | `test_compose_consistency.py`、`test_openapi.py` 存在，`_IncludedRouter` 在代码里没有，只在说明文字里出现 1 次；`lint-rules.test.ts` 第 6 行 `vi.setConfig({ testTimeout: 30_000 })` | 落实 |
| D20.16 | `Makefile` 第 2 行 `.DEFAULT_GOAL := check`；`scripts/dev.sh` 的 `--host 127.0.0.1`、`set -m` | 落实 |
| D20.17 | `playwright.config.ts` 第 39 行 `reuseExistingServer: false`；`scripts/e2e.sh` 的 EXIT trap | 落实 |
| D20.18 | `docker-compose.yml` 第 5 行 `image: postgres:18.7`，`tests/integration/postgres.py` 的 `POSTGRES_IMAGE = "postgres:18.7"`，compose 第 1 行 `name: curryxu` | 落实 |
| D20.20 | `logging.py` 只有 `timestamp=True` 一个时间戳来源；`alembic.ini` 的 `file_template` 含 `%%(rev)s`；`check-api-contract.sh` 用 `grep -F --` | 落实 |
| D20.21 | `scripts/e2e.sh`：`set -m`、`_kill_step`（向进程组发 SIGINT，等 30 秒再 SIGKILL）、INT/TERM trap；四种信号场景在真实栈上的结果见「待补跑执行记录」 | 落实 |
| D20.2 | `Makefile` 第 19 行 `DATABASE_URL ?= …localhost:$(POSTGRES_PORT)/…` | 落实 |

D20.1、D20.5、D20.6、D20.9、D20.10、D20.11、D20.14、D20.19 是过程或环境方面的决定（证据放在提交里、会话脚本里、补跑记录里），不能靠看代码验证，这里不做「已核对」的声称。

#### 占位符交接

design.md 交接表的 22 个名称与两个下游 plan 的占位符表一一对应（12 + 10）。验证者直接核对了其中 12 个的值（例如 `from app.main import create_app`、`from app.core.db.session import get_session, create_session_factory`、`from app.core.db.base import Base, TimestampMixin`、`from app.core.config import Settings, get_settings`、`from app.core.logging import setup_logging` 一次导入全部成功；迁移目录、客户端目录、`SiteHeader.tsx`、`playwright.config.ts` 存在），其余的值由本文件「占位符交接」表里的实跑记录支撑。◐ 与 ✗ 的行（#12、#16、#20、#22 与 #17）对下游还要做什么的说明与 design.md 一致。

#### Not applicable

- Spec Coverage、Requirement Implementation Mapping、Scenario Coverage：`skip_specs: true`，没有 spec 增量。
- Correctness：同上。

#### Not verified

- `ci.yml` 三个 job（`check`、`e2e`、`security`）在 GitHub 上的真实运行：本地只有 `actionlint` 的语法检查；需要 PR。
- 对关键代码的人工 review：没有进行过。目前的 review 都是子 Agent 做的（逐 Task 评审、整分支评审、本次独立验证）。owner 2026-12-18 的评审只针对基线文档，见「6. 基线维护人评审」与 `## Human Acceptance`。
- 对运行结果的人工验收：没有进行过（这个 change 没有面向最终用户的功能，只有开发体验与占位首页）。

#### Final Assessment

在已执行的检查范围内没有发现 CRITICAL 问题，WARNING 为 0，SUGGESTION 为 3 条（其中 1 条 owner 已接受不返工）。**不声称「可以归档」**，因为上面的 Not verified 里有未做的项：`ci.yml` 在 GitHub 上的运行，以及 sdd-standard §5 的 G2 要求的「关键代码经过人工 review」。

G2 各条款的状态：最新一次 verify 的 CRITICAL = 0，满足；WARNING 均已处理或写明理由（0 条），满足；Baseline Compliance 没有未批准的偏离（见下一节），满足；关键功能的人工验收（本 change 没有）与关键代码的人工 review（没有做），**待 owner 决定**。

#### 进入 G3 之前需要 owner 决定的事

1. **G2 的人工 review 条款**：由 owner（或指定的人）人工 review 关键代码，还是接受「逐 Task 评审 + 整分支评审 + 独立验证」作为替代并记录下来。若要 review，建议范围（风险最集中的）：`apps/api/app/core/config.py`、`core/db/session.py`、`core/db/health.py`、`app/probes.py`、`scripts/e2e.sh`、`scripts/dev.sh`、`scripts/check-api-contract.sh`、`.github/workflows/ci.yml`、`.gitleaks.toml`、`docker-compose.yml`、`apps/api/Dockerfile`、`Makefile`。
2. **三条 SUGGESTION 是否要在合并前处理**（SUGGESTION 3 已决定不返工）。
3. **怎么合入**（finishing-a-development-branch）：仓库有 `origin`（`github.com/CurryXuXiaoGang/curryxu`），分支比 `main` 多 45 个提交。CLAUDE.md 约定一个 change 对应一个分支、一个 PR，`ci.yml` 也只在 PR 上跑，所以建议 push 分支并开 PR；这需要 owner 同意 push 与建 PR。其他选项是本地合并到 `main`、保留分支不动、丢弃。
4. **归档（G3）**：用 `/openspec-archive-change`（不要用 CLI）；本 change 没有 spec 增量，归档只移动 change 目录。要不要在 PR 里一起带上归档提交（`chore(spec)`），由 owner 定。
5. **合入之后**：在两个下游 worktree 里用 `/openspec-update-change` 替换占位符、改 D6 涉及的地方、对比 `x-baseline-rev`（基线文档变了）并重新过 G1；这是后续工作，不是本 change 的前置条件。


### 2026-12-18 owner 答复之后的补充（不是新的 verify 运行）

owner 的答复由协调者转述，原文未独立核实：关键代码的人工 review 由 owner 自己做；合并前修两条 SUGGESTION；之后可以归档、push、开 PR；随后又更新为「关键代码的人工 review 由 owner 在 PR 上做，合并前完成，不用等 review 再归档」。这里没有重新运行 `/openspec-verify-change`，只更新上面三条 SUGGESTION 的状态与 G2 条款的状态：

| 项 | 状态 | 证据 |
|---|---|---|
| SUGGESTION 1（Makefile 没有工具链版本检查） | 已修复（`ceb11f6`，D20.22） | 「合并前修复」一节第 1–5 部分 |
| SUGGESTION 2（`.gitleaks.toml` 注释过时） | 已修复（`071a32a`，D20.22） | 同上；`gitleaks dir`、`gitleaks git` 无泄漏 |
| SUGGESTION 3（Dockerfile 基础镜像无 sha256） | 不返工（owner 2026-12-18 已决定，D20.20） | — |
| G2「关键代码经过人工 review」 | **待 owner 在 PR 上做**（合并前完成）；尚未发生 | owner 答复；Human Acceptance 一节 |
| `ci.yml` 在 GitHub 上的真实运行 | 已有：PR #1 上第一次运行因 `setup-uv@v10` 标签不存在而失败，修复后全部通过 | 「PR 上 CI 的第一次真实运行」 |

「进入 G3 之前需要 owner 决定的事」已全部有答复：第 1 条，人工 review 由 owner 在 PR 上做、合并前完成；第 2 条，两条合并前建议要修（已修）；第 3 条，push 分支并开 PR；第 4 条，用 `/openspec-archive-change` 归档，归档提交放进同一个 PR；合并由 owner 决定。写入本补充时 push、PR、归档还没有动手，之后的状态以 PR 与归档提交为准。


## Baseline Compliance
<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 | -->

### 2026-12-18（`98f5a9b`，对应第 1 次 verify）

证据来源：「验证者」是全新上下文的验证子 Agent 的检查；「控制者」是我自己新跑或复核的；「运行记录」指本文件前面各 Task 与补跑小节里的真实输出。判断「无未批准偏离」时，已批准的偏离只有 design.md 里 owner 批准的 D5、D6（`make dev` 不起 SQS 模拟、MinIO、worker 与邮件捕获工具，验证码邮件由后端打印；`make e2e` 的站点由 Playwright `webServer` 起），以及 owner 确认的 D3（TypeScript 6.0、ESLint 9）。

#### docs/baseline/arch.md

| 基线条款 | 证据 | 结论 |
|---|---|---|
| §1 技术栈与版本 | 控制者：`.node-version` 为 26，`packageManager` 为 `pnpm@12.29.0`，`next ^16.5.2`、`react ^19.3.1`；`apps/api/.python-version` 为 3.14，`requires-python >=3.14,<3.15`；依赖有 `fastapi>=0.168.0`、`pydantic-settings`、`uvicorn`、`sqlalchemy[asyncio]>=2.1.0`、`psycopg[binary]>=3.3.0`、`alembic>=1.20.0`；compose 用 `postgres:18.7`；用 uv 与 pnpm 锁文件 | 符合；TypeScript `~6.0.3` 与 ESLint `^9` 是 owner 确认的取舍（D3） |
| §1 AWS 服务选型、Region | 本 change 不涉及 AWS；后端依赖里没有 AWS SDK | 不适用 |
| §2 命令与「绿灯 = `make check`」 | 控制者：`make check` 退出码 0（30 个 pytest、24 个 vitest、站点构建、镜像构建）；`make e2e` 退出码 0（8 个用例） | 符合 |
| §2 接口契约一致性检查 | 控制者：`make check` 输出 `Contract check PASSED: artifacts are up to date.` | 符合 |
| §2 测试不得访问真实 AWS 与外部服务 | 依赖里没有 AWS SDK；集成测试用 testcontainers 里的 PostgreSQL，e2e 用本地 compose；运行记录 | 符合 |
| §2 `make dev`、`make e2e` 两行 | 实现与 design.md D5、D6 一致；arch.md 的两行已按批准的偏离改写，邮件部分写成了约定（D18） | 与已批准的偏离一致，没有新偏离 |
| §2「落地状态」 | `已落地`，验证提交 `9a4f8e2`；控制者在 `98f5a9b` 上重跑 `make check`、`make e2e` 仍通过；owner 2026-12-18 评审通过 | 符合 |
| §3 分层与目录 | 控制者：`apps/api/app/` 下只有 `main.py`、`router.py`、`probes.py`、`models.py` 与 `core/`（`config.py`、`logging.py`、`openapi.py`、`db/{base,health,session}.py`），没有 `content/`、`tools/`；前端 `apps/web/src/{app,components,lib,styles}` | 符合（依赖方向暂无可违反处，自动检查是 design.md 的 Open Question） |
| §3 `routers` 不直接访问数据库 | 控制者：`probes.py` 只导入 `check_database`；应用代码里唯一的 SQL 是 `core/db/health.py:25` 的 `text("SELECT 1")` | 符合 |
| §3 所有后端调用经生成的客户端 | 控制者：`apps/web/src` 里除生成的 `lib/api-client/` 外没有 `fetch(`；ESLint 的 `no-restricted-globals`、`no-restricted-properties` 在 `src/lib/**` 以外生效 | 符合 |
| §3 接口约定 | 验证者与运行记录：`/healthz`、`/readyz` 在根路径；`/readyz` 失败返回 503、`application/problem+json`、`Cache-Control: no-store`；`/api/v1/` 路由器已建（`router.py`）；`apps/api/openapi.json` 入库并由契约检查守住 | 符合 |
| §3 数据库约定 | 运行记录与 `make check`：snake_case 命名约定与 `TimestampMixin`（timestamptz）有单元测试；Alembic 基线迁移 `0001`；`alembic check` 在集成测试里通过 | 符合；外键索引与个人数据规则不适用（没有业务表） |
| §4 Python 规范 | 控制者：`make check` 里 ruff 与 mypy strict 通过；`grep "print(" apps/api/app` 为 0；配置只来自环境变量（`Settings`，`app_env` 缺省 `production`）；`/readyz` 探测超时 2 秒；日志是 JSON；验证者：`/readyz` 只记录异常类型名、不记录连接串 | 符合；日志脱敏过滤器由 `add-account-auth-api` 提供，本 change 的日志不含请求体与凭据 |
| §4 TypeScript 与 React 规范 | 控制者：`make check` 里 eslint、prettier、`tsc --noEmit` 通过；`lint-rules.test.ts` 证明 `any`、组件内 `fetch`、`dangerouslySetInnerHTML`、缺 `alt` 的 `img` 各自报错；生产代码里没有真实命中（一个 `: any` 的命中是注释里的英文单词 any，不是代码） | 符合 |
| §4 通用 | 锁文件 `uv.lock`、`pnpm-lock.yaml`；compose 与 Dockerfile 里没有 `latest` 标签（`grep` 结果 0）；Dockerfile 用非 root 用户（uid 10001，`id -u` 输出 10001） | 符合 |
| §5 测试分层 | 后端单元与集成在 `apps/api/tests/{unit,integration}/`；前端测试与源码同目录；`apps/web/e2e/` 有 Playwright 与 axe；`scripts/check-api-contract.sh` 做产物检查；`pnpm audit`、`pip-audit`、`gitleaks` 在 CI 里 | 符合；Lighthouse 是「发布前」项，不在本 change |
| §5 不 mock 数据库 | 集成测试连 testcontainers 起的真实 PostgreSQL；没有 Docker 时失败而不是跳过（运行记录） | 符合 |
| §6 NFR | 没有内容页与业务接口，预算类检查随首个内容 change | 不适用 |
| §7 安全与隐私 | 控制者：`grep CORSMiddleware apps/api/app` 为 0（没有开放 CORS）；没有第三方统计脚本；依赖的用途、许可证与体积记录在各 Task 的证据里；compose 的口令 `curryxu` 只对应本地容器；`gitleaks dir` 与 `gitleaks git` 无泄漏；`pnpm audit`、`pip-audit` 无已知漏洞（运行记录） | 符合；CORS 的允许范围在首个业务接口 change 里配置 |
| §8 发布、日志、健康检查 | `ci.yml` 有 `check`（`make check`）、`e2e`、`security` 三个 job，`actionlint` 通过；JSON 日志；`/healthz`、`/readyz`；迁移是独立步骤（compose 的 `migrate` 服务、`make migrate`） | 符合；`ci.yml` 在 GitHub 上的真实运行待 PR（见 Not verified） |
| §9 工具链排除项 | 控制者：`.worktrees`、`.agents` 出现在 `eslint.config.mjs`、`.prettierignore`、`vitest.config.ts`、`tsconfig.json`；`.gitleaks.toml` 排除五个目录；后端 ruff、mypy、pytest 的排除写在 `pyproject.toml`（Task 1 与 Task 9 的核对表） | 符合 |
| §10 影响清单 | `proposal.md` 的 Impact 逐项回答了迁移（空基线）、契约（新增探针、非破坏）、基础设施（无）、成本与队列（无）、依赖（见 design.md） | 符合 |

#### docs/baseline/design.md（设计基线）

| 基线条款 | 证据 | 结论 |
|---|---|---|
| §2.1 令牌文件是唯一真源、保留来源与 Apache-2.0 归属头、组件里不写死 | 验证者：`apps/web/src/styles/tokens.css` 文件头含来源与许可证；控制者：`src/**/*.css` 里除 `tokens.css` 外没有十六进制色、`rgb(`、`hsl(`、px 字号（grep 结果 0）；`no-hardcoded-values.test.ts` 在 `make check` 里通过 | 符合 |
| §2.2–§2.4 令牌、覆盖项、对比度 | `tokens.test.ts` 在 `make check` 里通过（令牌齐全、覆盖值、四种底色上的对比度、字号为 rem） | 符合 |
| §2.5 主题 | 只有暗色，没有主题切换入口（D13） | 符合 |
| §3 字体与排版 | 字号令牌为 rem（测试断言）；不加载网络字体（Task 4 的构建输出核对） | 符合 |
| §5 组件：链接必须带下划线 | `globals.css` 全局下划线；`no-hardcoded-values.test.ts` 里有禁止 `text-decoration: none` 的守卫 | 符合 |
| §7、§8 可访问性与响应式 | 控制者新跑的 `make e2e`：`首页__只有一个h1`、`首页__html的lang为zh-CN`、`首页__第一次Tab聚焦跳到正文`、`首页__320px宽度无横向滚动`、`首页__axe无serious或critical` 全部通过；可点击目标最小尺寸用 `var(--space-6)`（24px） | 符合 |
| §9 文案 | 控制者：`page.tsx`、`SiteHeader.tsx` 里没有感叹号；文案是简体中文 | 符合 |

#### 其他基线

- `docs/baseline/prod.md`：本 change 没有产品行为，BR-1 至 BR-12、AC-1 至 AC-6 均不适用（design.md 的 Baseline Compliance 表已逐项说明）。
- 对 `docs/baseline/` 本身的修改：owner（基线维护人）2026-12-18 评审通过（tasks 7.1），见「6. 基线维护人评审」。

#### 结论

没有未经批准的偏离。已批准的偏离仍然只有 D5、D6 记录的那几处。


### 2026-12-18（`071a32a` 之后的补充，不是新的 verify）

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 命令表与「绿灯 = `make check`」 | Makefile 新增的 `_toolchain` 是内部前置目标，不是新命令；命令名与含义不变；`make check` 在 `071a32a` 上退出码 0 | 符合，没有新偏离 |
| arch.md §1、§2「本地环境前置」的 Node 26（LTS，见 `.node-version`）与 pnpm 12 | 检查的要求就取自 `.node-version` 与 `apps/web/package.json` 的 `packageManager`（Node 主版本 >=，与 `engines` 一致；pnpm 主版本相等），没有第二份拷贝；`docs/baseline/` 本轮没有改动 | 符合；Node 取「>=」是沿用 `engines`，没有比 arch.md 更严或更松的新规定 |
| arch.md §4 通用（脚本、注释） | 新脚本用 `set -euo pipefail`，`/bin/bash` 3.2 语法检查与 `shellcheck` 退出码 0；Python 测试通过 ruff、ruff format、mypy strict | 符合 |

没有未经批准的偏离。


## Human Acceptance
<!-- 关键功能必填：验收人、时间、步骤、结论 -->

本 change 是工程骨架，没有面向最终用户的功能；已经发生的人工环节只有基线维护人对基线文档改动的评审：

| 验收人 | 时间 | 步骤 | 结论 |
|---|---|---|---|
| owner（curry，`arch.md` 与 `design.md` 基线的维护人） | 2026-12-18 | 阅读本 change 对 `docs/baseline/arch.md`、`docs/baseline/design.md`、`docs/baseline/README.md` 的改动 | 通过（对应 tasks.md 7.1）。结论由协调者转述，原文未独立核实 |

没有发生的人工环节：对代码的人工 review，对运行结果（`make dev` 的界面、`make e2e` 等）的人工验收。需要时由 owner 在进入 G3 之前决定是否补做，见 OpenSpec Verify 小节的说明。


**2026-12-18（晚些时候）**：owner 答复（由协调者转述，原文未独立核实）：关键代码的人工 review 由 owner 自己做，并且在 PR 上进行、合并前完成。这一环节**还没有发生**；发生时请在上面的表里追加一行（验收人、时间、范围、结论）。建议的 review 范围与阅读顺序写在 PR 描述里。
