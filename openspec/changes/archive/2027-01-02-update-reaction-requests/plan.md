# Implementation Plan: update-reaction-requests

Spec: openspec/changes/update-reaction-requests/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints
- arch.md §3：`routers` 只做请求解析、鉴权、调用 service、返回；错误响应统一用 RFC 9457 `application/problem+json`；「带登录态的响应必须标记为不可被共享缓存」；「OpenAPI 是契约：破坏性变更必须在 change 的 design.md 里写明迁移方式。」
- arch.md §4：「不记录密码、令牌、手机号、证件号与完整请求体」；`strict`，禁止 `any`；注释只写「为什么」。
- arch.md §5：「不 mock 数据库」；「每个 Scenario 至少由一个自动化测试证明」。
- 任务书：不改页眉、样式、提示文字、限额数值，不加依赖，不动功能开关默认值；`apps/api/openapi.json` 与 `apps/web/src/lib/api-client/` 只用 `make api-client` 生成。
- 原有测试用例逐条保留原含义，只换请求方式；清单类断言改为与完整清单相等，不放宽任何检查。
- 一次只跑一份测试；Vitest 加 `--maxWorkers=2`；后端集成测试设 `DOCKER_HOST`（colima socket）与 `TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock`。
- 仓库公开：不写邮箱、账号编号、密钥、本机路径。

## Tasks

首屏脚本的「改前」字节数要在 Task 1 改动之前量（Task 1 重新生成客户端后页面暂时构建不过）：`make e2e E2E_ARGS="e2e/post-quality.spec.ts"`，记下 `post page scripts: N bytes`。

### Task 1: 固定网址的接口
- OpenSpec tasks: 1.1, 1.2, 1.3, 1.4, 1.5
- Proves: post-reactions / 点赞收藏的请求网址不含文章 / 旧网址、博客自己的日志；post-reactions / 请求内容不合要求时不保存 / 全部场景
- Files:
  - Modify: `apps/api/app/content/interactions/reactions_router.py`, `schemas.py`
  - Test: `apps/api/tests/integration/` 下 `test_reactions.py`, `test_credential_privacy.py`, `test_request_bodies.py`, `test_reader_erasure.py`, `test_review_privacy.py`, `test_author_and_reader.py`, `test_account_places.py`（后两个只换请求方式）
  - Generated: `apps/api/openapi.json`, `apps/web/src/lib/api-client/`
- Interfaces:
  - `POST /api/v1/me/reactions`，`set_reaction(body: ReactionRequest) -> ReactionState`（客户端 `setReaction`）；`ReactionRequest{slug: str, kind: Literal["like","favorite"], on: StrictBool}`
  - `POST /api/v1/me/offline-reactions/cancel`，204，`cancel_offline_reaction(body: OfflineReactionCancel)`（客户端 `cancelOfflineReaction`）；`OfflineReactionCancel{kind, reactedAt}`
  - 两个请求模型 `extra="forbid"`，且只认 `reactedAt` 这一种拼写（不能用带 `populate_by_name` 的 `CamelModel` 让 `reacted_at` 也通过）。`reactedAt` 只收带时区的日期时间文字：数字与纯数字文字（含 `"1735689600.5"`，Pydantic 默认都当时间戳）都拒绝：在 `AwareDatetime` 前加 `BeforeValidator`，只放行 `str` 且以 `YYYY-MM-DD` 加 `T` 开头的（不能用 `Field(strict=True)`，它把正常文字也拒掉）。`slug` 不设长度或格式限制。
  - 两个接口都带现有 `_LIMITED`，声明 `problem_responses(400, 401, 403, 404, 408, 413, 429, 503)`
  - service 与 repository 不改；旧的 6 条写路由删除
- RED（先改测试，跑出 404/405 一类的失败后再改代码）：
  - `test_reactions.py`：加请求帮手，全部原用例换成 POST，用例与断言数目不减（默认关闭仍 16 个请求、401 响应体完全相同等）。401 那条：每个别名都带合法正文发四种操作，另各发一个坏正文，响应仍全部相同。「时间缺失或不带时区」保留缺失、不带时区、`"x"`。
  - 新增 `test_请求内容不合要求时不保存__…`（两个接口）：空正文、坏 JSON、非 UTF-8、数组、每个字段各缺一次、多一个字段、多一个名字是 `"\ud800"` 的字段、`reacted_at` 拼写、`slug` 为数字/null/数组、`kind` 写错、`on` 为 `"true"`/1/null、`reactedAt` 为数字/纯数字文字/不带时区/非时间 → 400 problem+json，行数不变（库里预先有记录，`on:false` 也删不掉）。
  - `slug` 为 `"\ud800"`、含 `\u0000`、101 字符、不存在、草稿、下线 → 404 且响应体与 `/api/v1/posts/never-was/likes` 相同（孤立代理若被 Pydantic 判 400 则断言 400；不得 500），不写库。
  - 超过 16384 字节（带 Content-Length 与分块两种）→ 413，不写库。
  - 用坏正文（上限以内）和没声明长度的分块超大正文分别请求：未登录 401、别的来源 403、开关关闭 404，响应体与正文正确时相同；声明了长度的超大正文，三种情况都是 413；都不写库。
  - 旧网址（4 个点赞收藏 + 2 个带 `reacted_at` 的取消）：开关打开且已登录 → 404，预置的记录原样、无新增。
  - `test_credential_privacy.py`：现有两处用 `_LIKE`/`_FAVORITE` 的换成 POST；新增 `test_读者操作的日志__点赞收藏的网址固定且不含文章`：真实 uvicorn、DEBUG，依次点赞、取消、收藏、取消、下线取消、正文不合要求、被限流（预先填满计数器）；断言两个固定网址在日志里，文章别名（用 `qzv-marker-slug` 这类不会是别的词一部分的）、文章编号、读者编号、`reactedAt` 都不在（别名与时间用 `traces_of`）。这一段里不发公开读取与读状态请求。
  - `test_request_bodies.py`：「每个账号同时最多接收三个」里 `guests[0].put(_LIKE)` 换成仍不收正文的写请求（`DELETE /api/v1/me/data`），另断言同账号点赞 429 `too_fast`、别的账号点赞 200；408 那条的点赞换成 POST。
  - `test_reader_erasure.py`：`len(calls) >= 8` 与方法集合改为 `set(calls)` 与写全的 `(method, path)` 清单相等。
  - `test_review_privacy.py`：`_Ask` 加正文字段，键含正文（四种操作网址相同，否则互相覆盖）；`public_answers` 发请求时带 `json=ask.body`；`_statuses` 保留原有 `/posts/{slug}` 与 `/media/{image}` 两项，另把键里正文含该别名的请求也算上（否则写请求的状态码不再被检查）；`_OUTLETS`、`_NO_OUTLET`、`like_and_keep` 换新接口；`_cookie` 不变。加断言：每个 `_Ask` 对应一个独立的键（`len(answers) == len(_asks(...))`）。
- GREEN: 上述两个模型与两个路由函数；`set_reaction` 按 `kind` 取 `PostLike`/`PostFavorite`，按 `on` 调 `add_reaction`/`remove_reaction`。400 响应里回显的字段名含孤立代理字符时不得 500。然后 `make api-client`。
- Verify（逐份跑）: 上面 7 个测试文件各 `cd apps/api && uv run pytest tests/integration/<文件>`，全过；`make lint`、`cd apps/api && uv run mypy .`（按 Makefile）；`make api-contract`（提交后无改动）。
- Commit: `feat: 点赞收藏改用固定网址的接口`

### Task 2: 页面与 Vitest
- OpenSpec tasks: 2.1
- Proves: post-reactions / 点赞收藏的请求网址不含文章 / 页面发出的请求
- Files:
  - Modify: `apps/web/src/features/post-reactions/` 下 `reactions.ts`, `Favorites.tsx`, `OfflineReactions.tsx`
  - Test: 同目录 `ReactionBar.test.tsx`, `Favorites.test.tsx`, `OfflineReactions.test.tsx`；`apps/web/src/app/me/page.test.tsx`
- Interfaces: Consumes `setReaction({..., body: {slug, kind, on}})`、`cancelOfflineReaction({..., body: {kind, reactedAt}})`
- RED: 四个测试文件改为 mock 新函数，按正文区分原来的四个/两个函数；每条原用例与其调用次数断言保留（按 `kind`/`on` 过滤，不能只数总次数而丢掉「没发取消」这类含义）；至少各有一处 `toHaveBeenCalledExactlyOnceWith` 核对完整正文。失败原因：组件仍调用已不存在的函数。
- GREEN: 三处调用换成新函数；不改提示、样式、重试逻辑。
- Verify: `pnpm --dir apps/web exec vitest run --maxWorkers=2 src/features/post-reactions src/app/me/page.test.tsx` 全过；`make typecheck`、`make lint` 通过。
- Commit: `feat: 页面改用固定网址的点赞收藏接口`

### Task 3: 端到端与截图
- OpenSpec tasks: 2.2, 2.3
- Proves: post-reactions / 点赞收藏的请求网址不含文章 / 中文界面走一遍、英文界面走一遍、我的页列表里取消
- Files: Modify `apps/web/e2e/post-reactions.spec.ts`, `apps/web/e2e/reader-data.spec.ts`；临时截图用例（用完删除，不提交）
- Interfaces: Consumes 两个固定网址
- RED: 网页代码已在 Task 2 改完，失败原因用旧版用例证明：先在改用例前跑一次这两个文件，应因等不到 `PUT`/`DELETE` 而超时或失败。
- GREEN:
  - `written`、`react` 按网址路径匹配两个固定网址且 `ok()`（不能匹配任意 POST，阅读量也是 POST）；保存失败那条的 `page.route` 换成 `**/api/v1/me/reactions`；`erasures()` 记下发往 `/api/` 的任何非 GET/HEAD 请求。
  - 新增中文、英文两条完整流程（点赞、取消、收藏、取消、再点赞并收藏、下线、/me 取消点赞与收藏），按钮与提示文字逐个核对为该语言（文字取自 `features/post-reactions/messages.ts`）。
  - 新增「我的页列表里取消」：11 篇收藏、翻到第 2 页、取消一篇、导出、删除。
  - 三条都记下从第一次点击起浏览器的全部请求网址（`page.on('request')`，`decodeURIComponent`，含查询参数），断言非空、含固定网址、不含任何别名（够特别）与文章编号（取自 `/feed.xml`）。不做过滤；确有页面自身导航必须排除时，在用例里写明原因。
- 截图：`.superpowers/shots/`，文章页点赞栏与 `/me`，zh/en × light/dark × 390/1280；另查 320 宽无横向滚动。示例文章与假账号。
- Verify: `make e2e E2E_ARGS="e2e/post-reactions.spec.ts e2e/reader-data.spec.ts e2e/post-quality.spec.ts"` 全过；`post page scripts` 不大于改前。启动前确认没有别人的 e2e（进程、端口 3100/5532/8100/5175/9200、`curryxu-e2e` 容器，连续约一分钟空闲），`uptime` 负载不高于 60。
- Commit: `test: 端到端检查点赞收藏的请求网址`

## Review Focus
- 400 响应回显用户给的字段名：名字含孤立代理字符时会不会 500。
- `reactedAt` 的纯数字文字、`reacted_at` 拼写是否被默认的 Pydantic 行为放过。
- 出口对照测试里写请求的键与状态码是否仍逐个被检查。
- DEBUG 日志里有没有数据库参数或正文带出文章别名。
- `/me` 下线记录的取消在「时间往返」后仍精确到微秒（页面原样回传字符串）。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 1 |
| 1.3 | 1 |
| 1.4 | 1 |
| 1.5 | 1 |
| 2.1 | 2 |
| 2.2 | 3 |
| 2.3 | 3（改前字节数在 Task 1 之前量） |
