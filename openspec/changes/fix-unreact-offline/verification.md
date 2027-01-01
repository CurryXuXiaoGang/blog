# Verification: fix-unreact-offline

## Implementation Evidence

2027-01-01，代码 commit `fa008979`（之后只有文档提交 `8b2dd472`）。

- `make lint typecheck api-contract`（HEAD `8b2dd472`）：ruff、ruff format（206 files）、ESLint、Prettier、mypy（206 source files）、tsc 通过；`Contract check PASSED`。
- 实现子 Agent 报告的受影响测试（本机负载高，未在本地跑整套；自述，以 CI 与下面的独立复查为准）：
  - `uv run pytest tests/integration/test_reactions.py tests/integration/test_reader_erasure.py`：68 passed
  - `vitest run src/features/post-reactions src/app/me src/styles`：144 passed
  - `make e2e`：`post-reactions.spec.ts` 12/12（首次 1 个失败：原分页用例数了整个 main 的条目，下线区块多 1 条；用例收窄到「我的收藏」区域后通过，产品代码未改），`reader-data.spec.ts` 10/10。这两次早于 `fa008979`。
- 整套测试与构建：见 PR 的 CI。
- gitleaks v8.30.1（`origin/main..8b2dd472`）：no leaks found。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 列出下线文章上的记录 / 单独取消一条 | test_reactions.py、OfflineReactions.test.tsx、post-reactions.spec.ts |
| 超过 10 条 | test_reactions.py（接口分页）、OfflineReactions.test.tsx（51 条） |
| 没有下线记录 / 取消失败 / 读取失败 | OfflineReactions.test.tsx |
| 列表里取消时文章刚下线 | Favorites.test.tsx、page.test.tsx |
| 别人看不到也删不掉 / 编号不存在 / 未登录 / 超过次数 / 开关关闭 | test_reactions.py |

### 基线自检

分层（SQL 只在 repositories）、新查询带 `user_id`、无迁移、`page`/`page_size`、生成客户端、样式 token：见上面的命令与测试；结论以「Baseline Compliance」的独立核对为准。
