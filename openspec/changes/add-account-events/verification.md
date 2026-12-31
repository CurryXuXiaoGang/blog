# Verification: add-account-events

## Implementation Evidence

时间：2026-12-31。代码 commit：`c58fc7a`（实现 `541b747` + 合入 `origin/main` `6a9ceb1`，不变基）。测试用真实 PostgreSQL 容器与本地假登录服务，没有访问 AWS 与真实登录服务。

### 命令与结果（合并后的代码）

| 命令（均经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock`） | 结果 |
|---|---|
| `make check` | 退出码 0：接口契约、ruff、mypy、eslint、prettier、tsc、构建通过；pytest 1515 passed；vitest 2192 passed（65 个文件）；deploy-check 131 通过 / 0 失败 |
| `make e2e`（全量） | 退出码 0：562 passed，10 skipped，0 failed |
| `openspec validate add-account-events --strict` | 通过 |

TDD：实现前 `pytest tests/unit/test_auth.py tests/integration/test_account_events.py` 为 35 failed、37 passed（新用例因缺 `verify_event` 或 404 失败），实现后 72 passed（实现子代理的记录）。e2e 用例没有先看到失败。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 合格通知经站点地址送达 | `account-events.spec.ts`「接收账号注销通知__合格通知经站点地址送达」 |
| 同一通知重复到达 | `test_account_events.py`「…合格通知与同一通知重复到达」 |
| 伪造或不合格的令牌 | `test_auth.py`「…伪造或不合格的令牌」、`test_account_events.py`「…不执行清理」、e2e 不带令牌 |
| 拿访问令牌冒充 | `test_account_events.py`「…不执行清理」、e2e「拿访问令牌冒充」 |
| 连续的未知密钥编号 / 公钥取不到 | `test_account_events.py` 同名两条 |
| 全部成功 / 一项失败 | `test_account_events.py`「清理全部完成才确认送达__…」 |
| 接受后数据库与日志 / 拒绝后的日志 | `test_account_events.py`「处理通知不留账号信息__…」 |

### 基线自检

- 无新迁移（`git diff 6a9ceb1 HEAD -- apps/api/alembic` 为空）。
- `apps/api/app` 的 diff 里两行 `logger.` 是原有语句移进 `if log:`，没有新增日志语句。
- 分层与 SQL 位置由 `test_layering.py`（在 pytest 内）覆盖。
- 合入的 main 改了 `docs/baseline/design.md`（纯文本代码块换行），晚于本 change 的 `x-baseline-rev`（`106265f`）；本 change 不涉及界面，不受影响。
