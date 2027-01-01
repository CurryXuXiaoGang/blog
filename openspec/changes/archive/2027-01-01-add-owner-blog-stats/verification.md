# Verification: add-owner-blog-stats

## Implementation Evidence

- 时间：2027-01-01；commit 5285f3f3。
- 本机负载高，只跑受影响的测试，整套由 GitHub CI 跑（结果见 PR）。
- `uv run pytest tests/integration/{test_owner_stats,test_account_events,test_admin_access,test_reader_auth}.py tests/unit` → 1136 passed。
- `uv run mypy .`（214 个文件）、`ruff check`、`ruff format --check`、`make api-contract`、`tsc --noEmit` → 通过。
- RED：实现前 `test_owner_stats.py` 59 个失败（接口 404）；补充 1 改 `since` 后先失败 1 个。「每个编号各有一项」的测试写出即通过（行为原本就有）。
- Scenario → 测试：`tests/integration/test_owner_stats.py`。
- 基线自检：SQL 只在 repositories（test_layering）；不读 Cookie；无迁移；未改 `deploy/cfn`。

## OpenSpec Verify

### 2027-01-01 · commit acd433de · 新上下文（独立子 Agent，同时做安全向代码复查）

CRITICAL 0。6/6 任务、6 条需求（5 新增 1 修改）均实现且场景有测试。复查自跑：129 passed（test_owner_stats、test_auth、test_layering、test_openapi）和三个临时探针，ruff 与 `validate --strict` 通过。

| 级别 | 条目 | 处理 |
|---|---|---|
| WARNING 1 | 整套 `make check` 本机未跑 | 按任务要求交给 GitHub；结果见 PR 的检查（make-check、e2e、security 通过后才算就绪） |
| SUGGESTION 1 | `aud` 为数组时也接受 | 不改：只有登录服务能签；改 `strict_aud` 会牵动现有访问令牌与注销通知的校验 |
| SUGGESTION 2 至 4 | 其他签名算法、500 路径日志、503 响应头缺测试 | 已补（04fcd224，该文件 64 passed） |
| SUGGESTION 5 | `pending` 依赖后续接入 | 已写进 tasks 的 Workflow follow-up |
| SUGGESTION 6 | 能力地图 `post-reactions` 一行没提例外 | 已改 prod.md |

## Baseline Compliance

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 | 本机受影响测试 1136 passed；整套见 PR 检查 | 见 PR 检查 |
| arch.md §3 分层与接口约定 | content/owner_stats 分层，SQL 只在 repositories（test_layering）；problem+json；OpenAPI 与客户端已生成，只新增接口 | 符合 |
| arch.md §4 | 参数化查询；日志无令牌、请求体、账号编号；ruff、mypy 通过 | 符合 |
| arch.md §5、§7 | 真实 PostgreSQL，含拒绝与隔离；不读 Cookie，专用受众与类型 | 符合 |
| prod.md BR-1、BR-9 | 标题、数量、时间只取公开文章；账号编号不进网址与日志，不返回邮箱 | 符合 |
| prod.md BR-7 | 只给点赞与收藏的合计 | 偏离，design D11，按主人授权 |
| docs/baseline/design.md | 无界面改动 | 不适用 |
