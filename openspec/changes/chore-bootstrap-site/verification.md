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

## OpenSpec Verify
<!-- 每次运行 /openspec-verify-change 追加一个小节：时间、commit、是否新上下文、CRITICAL / WARNING / SUGGESTION 逐条与处理结论 -->

## Baseline Compliance
<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 | -->

## Human Acceptance
<!-- 关键功能必填：验收人、时间、步骤、结论 -->
