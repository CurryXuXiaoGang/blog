# Verification: fix-unreact-offline

## Implementation Evidence

2027-01-01。首版代码 `fa008979`；独立复查 W1 后的修复为 `344f8b68`（之后只有文档提交）。下面的本地静态检查跑于修复前，修复后的结果见「修复后」一段。

- `make lint typecheck api-contract`（HEAD `8b2dd472`）：ruff、ruff format（206 files）、ESLint、Prettier、mypy（206 source files）、tsc 通过；`Contract check PASSED`。
- 实现子 Agent 报告的受影响测试（本机负载高，未在本地跑整套；自述，以 CI 与下面的独立复查为准）：
  - `uv run pytest tests/integration/test_reactions.py tests/integration/test_reader_erasure.py`：68 passed
  - `vitest run src/features/post-reactions src/app/me src/styles`：144 passed
  - `make e2e`：`post-reactions.spec.ts` 12/12（首次 1 个失败：原分页用例数了整个 main 的条目，下线区块多 1 条；用例收窄到「我的收藏」区域后通过，产品代码未改），`reader-data.spec.ts` 10/10。这两次早于 `fa008979`。
- 整套测试与构建：见 PR 的 CI。
- gitleaks v8.30.1（`origin/main..8b2dd472`）：no leaks found。

### 修复后（`344f8b68`）

- 实现子 Agent：`pytest`（reactions、reader_erasure、reader_data）87 passed；vitest 144 passed；`make lint typecheck api-contract` 通过；`post-reactions.spec.ts` e2e 12/12。
- 独立复查（新上下文）：`pytest` 两个受影响文件 75 passed；vitest `post-reactions`、`app/me` 115 passed；e2e 12 passed。
- gitleaks v8.30.1（`origin/main..00fb44b6`）：no leaks found。

### CI

- `628a0110`：check、make-check、e2e、security 全部通过。
- `00fb44b6`：check、make-check、security 通过；e2e 646 passed、1 failed、10 skipped。失败的是 `site-shell.spec.ts:288`「正文链接始终带下划线」（注入首页的探针链接找不到），本 change 未改首页与该测试。本地 `--repeat-each=40` 通过，未能复现；根因未证实（推测是探针被页面重渲染移除）。最终结果见归档提交的 CI。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 列出下线文章上的记录 / 单独取消一条 | test_reactions.py、OfflineReactions.test.tsx、post-reactions.spec.ts |
| 超过 10 条 | test_reactions.py（接口分页）、OfflineReactions.test.tsx（51 条） |
| 没有下线记录 / 取消失败 / 读取失败 | OfflineReactions.test.tsx |
| 列表里取消时文章刚下线 | Favorites.test.tsx、page.test.tsx |
| 别人看不到也删不掉 / 没有对应的记录 / 未登录 / 超过次数 / 开关关闭 | test_reactions.py |

### 基线自检

分层（SQL 只在 repositories）、新查询带 `user_id`、无迁移、`page`/`page_size`、生成客户端、样式 token：见上面的命令与测试；结论以「Baseline Compliance」的独立核对为准。

## OpenSpec Verify

### 第 1 次（2027-01-01，commit `628a0110`，新上下文子 Agent：是）

任务 6/6，需求 2/2，Scenario 12/12。CRITICAL 0，WARNING 1，SUGGESTION 3。

- WARNING W1：接口返回的文章编号就是 Atom 订阅源的条目 id（旁边是标题和链接），读者对照旧订阅内容可认出下线文章。处理：已修（`344f8b68`），改用类型加操作时间指代记录，design D1–D3 改写。
- SUGGESTION S1：缺「重新发布后仍能取消」的测试。处理：已补。
- SUGGESTION S2：超过 50 条时取页中途记录减少会漏一条。处理：接受，记为 D12。
- SUGGESTION S3：读取失败后重试，等待期间没有「正在读取」（「我的收藏」原本如此）。处理：接受，本 change 不改。

### 第 2 次（2027-01-01，commit `00fb44b6`，新上下文子 Agent：是）

CRITICAL 0，WARNING 0，SUGGESTION 3。W1 已关闭（走真实流程：订阅源含该编号，下线后列表响应的正文与响应头不含编号、slug、标题），S1 已解决。

- S-A：tasks 1.2 仍写「按文章编号」。处理：已改。
- S-B：本文件证据早于修复。处理：已更新。
- S-C：D3「不会有相同时间」的理由不准确。处理：已改。

## Baseline Compliance

两次独立复查对照 arch.md 与 design.md（基线）的结论，证据见 Implementation Evidence。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §3 分层、前端经生成的客户端 | SQL 只在 repositories；无散落 `fetch` | 符合 |
| arch.md §3 个人数据强制规则 | 新方法都带 `user_id`；无新表 | 符合 |
| arch.md §3 接口约定、OpenAPI、时间 | problem+json、分页、`private, no-store`；契约与代码一致；UTC | 符合 |
| arch.md §3 对外标识 | 不返回任何文章标识 | 符合 |
| arch.md §4 代码规范与日志 | ruff、mypy、ESLint、Prettier、tsc 通过；查询串不进访问日志 | 符合 |
| arch.md §5 可追溯、不 mock 数据库、隔离必测 | Scenario 全部有测试；真实 PostgreSQL | 符合 |
| arch.md §7 鉴权与隔离 | 401、403、404、429 与甲乙隔离有测试 | 符合 |
| design.md §2、§5 令牌与组件 | 复用现有按钮与提示样式 | 符合 |
| design.md §6、§7、§8 状态、可访问性、320px | 组件测试与 e2e（44px、axe、无横向滚动） | 符合（重试时无加载提示，见 S3） |
| design.md §10 深色、200% 字号 | 只用令牌；未人工走查 | 未验证 |

无未批准的偏离。

## Human Acceptance

未做：功能开关默认关闭，线上读者看不到。打开开关前的核对由协调者与主人安排。
