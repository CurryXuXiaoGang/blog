# Verification: chore-bootstrap-site

## Implementation Evidence
<!-- apply 完成时由 lifecycle 动作写入：时间、commit、命令与结果、Scenario → 测试覆盖表、基线自检结果 -->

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

## OpenSpec Verify
<!-- 每次运行 /openspec-verify-change 追加一个小节：时间、commit、是否新上下文、CRITICAL / WARNING / SUGGESTION 逐条与处理结论 -->

## Baseline Compliance
<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 | -->

## Human Acceptance
<!-- 关键功能必填：验收人、时间、步骤、结论 -->
