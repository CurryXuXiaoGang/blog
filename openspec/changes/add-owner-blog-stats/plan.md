# Implementation Plan: add-owner-blog-stats

Spec: openspec/changes/add-owner-blog-stats/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints
- arch.md §3：`routers → services → repositories → models`；`repositories` 是唯一发 SQL 的地方；`content` 只依赖 `core`；错误用 `application/problem+json`。
- arch.md §4：ruff、mypy strict；不记录令牌与完整请求体。
- arch.md §5：连真实 PostgreSQL；测试名包含 Requirement 或 Scenario 的名称。
- 本机负载高：只跑受影响的测试；整套交给 GitHub。

## Tasks

### Task 1: 认证与三个接口
- OpenSpec tasks: 1.1, 1.2, 2.1, 2.2, 2.3, 3.1
- Proves: owner-stats 全部 Requirement；post-reactions / 收藏只有本人可见 / 站长只看到合计
- Files:
  - 改 `apps/api/app/core/auth.py`（`verify_owner_query`）、`core/problem.py`（私有路径含 `/api/v1/internal/owner/`）
  - 新增 `apps/api/app/core/owner.py`（守卫路由类，照 `core/admin.AuthorRoute`）
  - 新增 `apps/api/app/content/owner_stats/{__init__,router,service,repositories,schemas}.py`，在 `app/router.py` 挂上
  - 新增 `apps/api/tests/integration/test_owner_stats.py`
  - `make api-client` 生成 `apps/api/openapi.json` 与 `apps/web/src/lib/api-client/`；`docs/baseline/prod.md` §3 加 `owner-stats` 行
- Interfaces:
  - `TokenVerifier.verify_owner_query(token: str | None) -> str`（返回 sub；受众 `blog-owner`，`type` 必须 `owner.query`；不记日志内容）
  - `GET /internal/owner/overview?days:int=30` → `{daily:[{date,views}], since: date|null, views, topPosts:[{title,views}]}`（还没有每天记录时 since 为 null、daily 空、views 0、topPosts 照给）
  - `POST /internal/owner/users {ids: list[str] (1..50, 每个 1..128 字符、不含 NUL)}` → `{users:{id:{publishedPosts,likesAndFavorites}}}`
  - `POST /internal/owner/user {id}` → `{penName, publishedPosts, likesAndFavorites, published:[{at}], pending:[{at}]}`
  - 字段用 `CamelModel`
  - 站长判断与 `core/admin._writer` 一样用 `hmac.compare_digest`；站长内容是 `user_id IS NULL`，点赞收藏仍按账号编号数
- RED: `test_owner_stats.py` 按 spec 的每个 Scenario 写测试（令牌用 `tests/auth_keys` 与 `tests/integration/admin_client`），预期 404 而失败
- GREEN: 如上
- Verify: `cd apps/api && uv run pytest tests/integration/test_owner_stats.py tests/integration/test_account_events.py tests/integration/test_admin_access.py tests/integration/test_reader_auth.py tests/unit`；`uv run mypy .`；`uv run ruff check . && uv run ruff format --check .`；仓库根 `make api-contract`；`pnpm --dir apps/web exec tsc --noEmit`

## Review Focus
- 守卫是否在读请求体之前；401 / 403 / 503 的区分
- 站长编号与 `user_id IS NULL`
- 响应里是否漏出文章标识或账号编号

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1, 1.2, 2.1, 2.2, 2.3, 3.1 | 1 |
