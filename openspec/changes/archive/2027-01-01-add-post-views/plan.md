# Implementation Plan: add-post-views

Spec: openspec/changes/add-post-views/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 阅读量。
**Architecture:** 现有单体内加 `app/content/interactions/`；限流在后端进程内；不新增云资源。
**Tech Stack:** FastAPI、SQLAlchemy 异步、Alembic、PostgreSQL 16、Next.js 16、React 19。零新依赖。

> 由 add-post-interactions 按批拆出；Task 编号沿用拆分前。开工前确认 design.md 的上线门禁。

## Global Constraints

- arch.md §2：「**绿灯 = `make check` 通过。**」端到端另跑 `make e2e`。
- arch.md §3：「`routers → services → repositories → models`」；「`repositories` 是**唯一**发 SQL 的地方。」
- arch.md §3：「列表接口分页：`page` 与 `page_size`（默认 10，最大 50）。」「错误响应统一用 RFC 9457 `application/problem+json`。」
- arch.md §3：「时间一律 `timestamptz`（UTC），每张表有 `created_at` 与 `updated_at`。」「已应用的迁移文件不得修改。」
- arch.md §4：「不记录密码、令牌、手机号、证件号与完整请求体」；账号编号也不进日志（integration-curryxu）。
- arch.md §5：「测试名包含 Requirement 或 Scenario 的名称。」「**不 mock 数据库**」。
- arch.md §6：文章页首屏 JS（gzip，含框架）≤ 150 KB。
- docs/baseline/design.md §2.1：「组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。」
- docs/baseline/design.md §7、§8：WCAG 2.2 AA；移动端点击范围 44×44；320px 无横向滚动条。§9：中英两套，不用感叹号和表情符号。
- sdd-standard §4：每个 Task 先写失败测试并确认按预期失败。
- 阅读量开关 `VIEW_COUNT_ENABLED` 默认 `false`（design D30）；测试与 e2e 显式打开；`deploy/` 模板不设它。
- 迁移文件名日期与序号取实施当天和当时的单一迁移头（下文写作 `..._post_view_counts` 等后缀，序号不预定）。

所有后端命令在 `apps/api` 下执行。提交用 Conventional Commits。

## Review Focus

1. 文章改了 slug：旧 slug 页面跳转后，阅读量跟着文章走（Task 3）。

## Tasks

### Task 1: 证明后端取到读者地址
- OpenSpec tasks: 1.1
- Proves: post-views / 限制刷阅读量 / 单一地址超限（前提）
- Files: Create `apps/api/app/core/client_ip.py`、`apps/api/tests/unit/test_client_ip.py`
- Interfaces: `def client_ip(request: Request) -> str`（取 `request.client.host`，无则 `"unknown"`；IPv6 归到 /64 前缀，如 `2001:db8:1:2::/64`）
- RED: `test_限制刷阅读量__转发头最右一项即读者`：用 `ProxyHeadersMiddleware(app, trusted_hosts="127.0.0.1")`，对端 127.0.0.1、`X-Forwarded-For: 9.9.9.9, 203.0.113.7`，断言返回 `203.0.113.7`；对端非本机时返回对端地址；`test_限制刷阅读量__同一IPv6前缀算一个地址`。预期 FAIL（函数不存在）
- GREEN: 实现 `client_ip`
- Verify: `uv run pytest tests/unit/test_client_ip.py` → passed。再做一次链路证明：`make dev` 起服务，`curl -H 'X-Forwarded-For: 203.0.113.7' http://localhost:3000/api/readyz`，后端访问日志里的来源是 203.0.113.7（输出记入 verification.md）。**不成立就停下回到 design.md**

### Task 2: 按键限流计数器
- OpenSpec tasks: 1.2
- Proves: post-views / 限制刷阅读量
- Files: Modify `apps/api/app/core/quota/__init__.py`；Test `apps/api/tests/unit/test_window_counter.py`
- Interfaces: `class KeyedWindowCounter: __init__(self, limit: int, window_seconds: int, max_keys: int = 10_000)`；`take(self, key: str, now: datetime) -> int`（0 = 放行，否则剩余秒数）
- RED: `test_单一地址超限__第31次被拒`（30 次返回 0，第 31 次 >0 且 ≤60）、`test_过后恢复`、`test_键数超过上限淘汰最旧`（max_keys=2，第三个键进来后第一个键重新计数）
- GREEN: `OrderedDict[str, WindowCounter]`，复用现有 `WindowCounter`
- Verify: `uv run pytest tests/unit/test_window_counter.py` → passed

### Task 3: 阅读量接口
- OpenSpec tasks: 2.1
- Proves: post-views / 同一访问者当天只计一次、限制刷阅读量、文章页显示阅读量 / 下线文章的计数
- Files: Create `apps/api/app/content/interactions/{__init__,models,views_router,views_service,views_repository}.py`、`apps/api/alembic/versions/*_post_view_counts.py`、`tests/integration/test_post_views.py`、`tests/unit/test_view_dedupe.py`；Modify `app/models.py`、`app/router.py`、`app/main.py`、`openapi.json`、`apps/web/src/lib/api-client/`（生成）
- Interfaces: `GET /api/v1/posts/{slug}/stats -> {views: int}`（ETag，同 `cached_json`）；`POST /api/v1/posts/{slug}/views -> 204`；`class ViewDedupe(max_keys: int = 50_000): first_today(ip: str, user_agent: str, post_id: UUID, now: datetime) -> bool`
- RED: 单元 `test_当天重复打开__只记一次`、`test_次日再读__再记`（按 Asia/Shanghai）、`test_键满__不再计新访问者`；集成 `test_停留后计一次阅读__计数加一`、`test_爬虫不计`（UA 含 Googlebot，仍 204、数不变）、`test_跨站请求__403`、`test_单一地址超限__429带RetryAfter`（用 `ASGITransport(app, client=(ip, 1234))` 区分地址：测试不经 uvicorn，`X-Forwarded-For` 不生效）、`test_下线文章的计数__404`、`test_不留标识__无SetCookie且表里无地址`、改 slug 后计数不变、迁移往返、`test_默认关闭时的接口__404且不取地址不写库`；其余用例显式打开开关
- GREEN: 盐 `secrets.token_bytes(32)` 按天换，键 `hmac.sha256(salt, ip\0ua\0post_id)`；爬虫正则 `bot|spider|crawler|slurp`（不区分大小写）；计数用 `INSERT ... ON CONFLICT DO UPDATE`，不碰 `posts`；限流 IP 30/60s、全站 600/60s
- Verify: `uv run pytest tests/integration/test_post_views.py tests/unit/test_view_dedupe.py` → passed；`make api-contract` 通过

### Task 4: 文章页阅读量
- OpenSpec tasks: 2.2
- Proves: post-views / 文章页显示阅读量、停留后计一次阅读
- Files: Create `apps/web/src/features/post-views/{index.ts,ViewCount.tsx,ViewCount.test.tsx,views.module.css}`、`apps/web/e2e/post-views.spec.ts`；Modify `app/posts/[slug]/page.tsx` 及 test、`lib/i18n/messages.ts`
- Interfaces: `<ViewCount slug={string} />`（客户端组件）；page 里 `related={<><ViewCount slug={slug}/><RelatedPosts .../></>}`
- RED: Vitest `test_显示阅读量__中英两种`（`阅读 1,234`／`1,234 views`）、`test_计数读取失败__不显示数字`、`test_不足5秒或页面不可见__不发计数`（假定时器与 `visibilityState`，隐藏期间不累计）、`test_停留满5秒__只发一次`、`test_默认关闭时的页面__读取404则不显示不发计数`（读取成功前不发计数）。e2e 脚本里打开开关。e2e：停留 6 秒后重载数字 +1；`localStorage`、`sessionStorage` 为空
- GREEN: 累计可见时间到 5000ms 调一次生成客户端
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-views` → passed；`make e2e E2E_ARGS="e2e/post-views.spec.ts"` → passed；`make check`

### Task 5: 内存记录按时清除
- OpenSpec tasks: 3.1
- Proves: post-views / 内存里的记录按时清除
- Files: Modify `apps/api/app/core/quota/__init__.py`、`app/content/interactions/views_service.py`、`app/main.py`；Test 对应单元与集成测试
- Interfaces: `KeyedWindowCounter.expire(now) -> None`；`ViewDedupe.expire(now) -> None`；lifespan 里一个后台任务，睡 `min(60, seconds_to_next_day(now))` 后调两者，开关关闭时不启动
- RED: `test_内存里的记录按时清除__换日后无请求也清掉摘要和盐`、`__窗口过后删除地址记录`（窗口内的保留）、`__清除任务在应用启动后运行`
- Verify: `uv run pytest` passed

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 2.1 | 3 |
| 2.2 | 4 |
| 3.1 | 5 |
