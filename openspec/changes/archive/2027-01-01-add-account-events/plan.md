# Implementation Plan: add-account-events

Spec: openspec/changes/add-account-events/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 博客接收登录服务的账号注销通知并确认送达。

## Global Constraints

- 「绿灯 = `make check` 通过」（arch.md §2）；端到端 `make e2e`。两者都要排队：`lockf -k -t 3600 /tmp/curryxu-full-check.lock <命令>`。端口被占用 Makefile 端口变量，不停别人的进程。
- 「不记录密码、令牌、手机号、证件号与完整请求体」（arch.md §4）。本 change 另要求：不建表、不加迁移、不存任何账号编号、不新增应用日志。
- 「`core` 不得依赖 `content` 或 `tools`」；「`repositories` 是唯一发 SQL 的地方」（arch.md §3）。
- 「错误响应统一用 RFC 9457 `application/problem+json`」（arch.md §3）。
- ruff、mypy strict；注释只写「为什么」（arch.md §4）。
- 「不 mock 数据库」（arch.md §5）。测试不访问真实 AWS 与外部服务。

## Tasks

### Task 1: 注销通知接口
- OpenSpec tasks: 1.1, 1.2, 1.3
- Proves: integration-curryxu / 接收账号注销通知、拒绝不合格的注销通知、清理全部完成才确认送达、处理通知不留账号信息（全部 Scenario）
- Files:
  - Modify `apps/api/app/core/auth.py`、`apps/api/app/main.py`、`apps/api/app/router.py`
  - Create `apps/api/app/core/account_events.py`、`apps/api/app/account_events.py`
  - Test `apps/api/tests/unit/test_auth.py`、Create `apps/api/tests/integration/test_account_events.py`
  - Modify `apps/web/e2e/fake-auth/server.mjs`、Create `apps/web/e2e/account-events.spec.ts`
  - 生成物：`make api-client`（`apps/api/openapi.json`、`apps/web/src/lib/api-client/`）
- Interfaces:
  - `TokenVerifier.verify_event(self, token: str | None) -> str`（返回 `sub`）。`aud="blog-events"`、`type="account.deleted"`、`algorithms=["RS256"]`、`issuer=service_url`、`leeway=30`、require `exp iss aud sub`，空 `sub` 拒绝。拒绝抛 `UnauthorizedError`（`code="unauthenticated"`），公钥取不到抛 `ServiceUnavailableError`（`code="auth_unavailable"`）。这条路径不写 `authentication failed: …` 日志（`_key` 内那两处也一样）；`verify` 的行为与日志不变；两者共用同一实例的公钥缓存与限频。
  - `core/account_events.py`：`AccountCleanup = Callable[[AsyncSession, str], Awaitable[None]]`；`async def run_account_cleanups(session: AsyncSession, account_id: str, cleanups: Sequence[AccountCleanup]) -> None`（依次执行，最后 `commit` 一次；异常原样上抛，`get_session` 回滚）。
  - `create_app`：`app.state.account_cleanups: list[AccountCleanup] = []`。
  - `app/account_events.py`：`router = APIRouter(prefix="/internal")`，`POST /account-events`，`status_code=204`，`responses=problem_responses(401, 503)`，函数名 `receive_account_event`；`Authorization` 从 `request.headers` 读，scheme 不分大小写须为 `bearer`，否则按无令牌。不读请求体、不查 `Origin`、不读 Cookie。`api_v1.include_router`。
- RED（先跑并确认因缺少 `verify_event` / 返回 404 而失败）：
  - `test_auth.py`：`test_注销事件令牌__返回账号编号`；`test_拒绝不合格的注销通知__…` 参数化：HS256、RS512、别的私钥、签发方错、受众 curryxu、缺 aud、type 错、缺 type、过期 31 秒、缺 exp、缺 sub、sub 空串、无 kid、None、"abc"，均 401；`test_注销事件令牌__过期20秒通过`；`test_注销事件令牌__不写认证日志`（caplog 里 `app.core.auth` 无记录）。
  - `test_account_events.py`（用 `tests/integration/admin_client.py` 的 `build_app`、`KEY`、`JWK` 与 `tests/auth_keys.sign`；假 JWKS 换掉 `app.state.token_verifier.http`）：合格 204 空正文、重复仍 204（带 `Origin: https://evil.example` 也 204）；不合格与访问令牌 401 且登记的探针未被调用、problem+json；`Basic` 头 401；多个未知 kid 只拉一次公钥；公钥取不到 503；两项清理全成功→各收到 `sub` 且写入可见；第二项抛错→500 且第一项写入不存在（清理用 `session.execute` 建探针表，事务性 DDL，测试结束删掉）；DEBUG 级别下接受与过期两种情况日志中无 `sub`、`jti`、令牌，且 `app.` 下无记录；接受前后各表行数不变。
  - `account-events.spec.ts`：经站点 POST 合格事件令牌 → 204；不带令牌、访问令牌 → 401 problem+json。`server.mjs` 的 `/e2e/token` 增加可选 `aud`、`type` 查询参数。
- GREEN: 按 Interfaces 实现。
- Verify: `cd apps/api && uv run pytest tests/unit/test_auth.py tests/integration/test_account_events.py` 全过；`make api-client`；`lockf … make check`；`lockf … make e2e E2E_ARGS="e2e/account-events.spec.ts e2e/api-proxy.spec.ts"` 全过；提交 `feat(api): receive account deletion notices`。

## Review Focus

- `Authorization` 形状异常（`Bearer` 后为空、多个空格、非 ASCII）：401，不是 500。测试归 Task 1 的集成用例。
- 带大请求体的 POST：接口不读它，照常按令牌判断。
- 带尾斜杠的地址：不是约定地址，站点 308、后端 404，不需处理。
- `aud` 为包含 `blog-events` 的数组：接受（同访问令牌的现有行为）。
- 数据库不可用且清理列表为空：仍 204（没有可删的数据）。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 1 |
| 1.3 | 1 |
