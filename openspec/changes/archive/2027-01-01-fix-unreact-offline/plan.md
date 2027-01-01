# Implementation Plan: fix-unreact-offline

Spec: openspec/changes/fix-unreact-offline/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints

- `routers → services → repositories → models`；`repositories` 是唯一发 SQL 的地方（arch.md §3）。
- 读写个人数据表的 repository 方法「必须接收并校验 `user_id`，禁止裸查询」（arch.md §3）。
- 错误响应用 `application/problem+json`；列表分页 `page` 与 `page_size`（默认 10，最大 50）；带登录态的响应不可被共享缓存（arch.md §3）。
- 后端调用经 `lib/` 里生成的接口客户端（arch.md §3）。TypeScript 禁止 `any`；Python ruff + mypy strict（arch.md §4）。
- 不 mock 数据库（arch.md §5）。测试名包含 Requirement 或 Scenario 的名称。
- 样式只用 token，可点目标 ≥ 44px；状态变化可被读屏读到；客户端请求超过 1 秒才显示加载（design.md）。
- 页面与接口响应 MUST NOT 含下线文章的标题或地址。不加表、列、迁移；不打开开关。
- 本机负载高：只跑受影响的测试；整套由 CI 跑。

## Tasks

### Task 1: 下线记录的列表与取消接口
- OpenSpec tasks: 1.1、1.2、1.3
- Proves: post-reactions / 下线记录只有本人能读写 / 全部；下线文章的点赞收藏可单独取消 / 列出下线文章上的记录、单独取消一条、超过 10 条（接口部分）
- Files:
  - Modify: `apps/api/app/content/interactions/{repositories,reactions_service,reactions_router,schemas}.py`
  - Test: `apps/api/tests/integration/test_reactions.py`
  - 生成: `apps/api/openapi.json`、`apps/web/src/lib/api-client/`（`make api-client`）
- Interfaces（Produces）:
  - `GET /api/v1/me/offline-reactions?page&page_size` → `OfflineReactionPage{items: [OfflineReaction{postId: uuid, kind: "like"|"favorite", reactedAt: datetime(UTC)}], page, pageSize, total}`；按 reactedAt 倒序（同时刻按 postId、kind 定序）
  - `DELETE /api/v1/me/offline-reactions/{post_id}/like`、`…/favorite` → 204 无正文
  - 处理函数名 `list_my_offline_reactions`、`remove_offline_like`、`remove_offline_favorite`（决定生成客户端的 `listMyOfflineReactions`、`removeOfflineLike`、`removeOfflineFavorite`）
- RED（新增用例，沿用该文件的 `reader`、`make_post`、`_as`、`_rows` 夹具；预期失败：404，接口不存在）:
  - `test_列出下线文章上的记录__只有编号类型时间`：赞+收藏 `gone`（标题「下线的标题」）与 `a`，`gone` 改 UNPUBLISHED；`total == 2`，每项键集合 `{"postId","kind","reactedAt"}`，kind 集合 `{"like","favorite"}`，`reactedAt` 以 `Z` 结尾，`response.text` 不含 `gone` 与「下线的标题」，且带 `a` 的记录不在内
  - `test_单独取消一条__另一条仍在且重新发布后不计赞`：DELETE like → 204、正文空；列表只剩 favorite；改回 PUBLISHED 后 `/likes` 为 0
  - `test_超过10条__分页`：51 条下线记录；`page_size=50` 第 1 页 50 条、第 2 页 1 条、`total == 51`；`page=10**30` 空；`page_size=51` 400
  - `test_别人看不到也删不掉`：OTHER_READER 列表空、DELETE 204、甲的行仍在
  - `test_编号不存在__204`：`uuid.uuid4()`
  - `test_下线记录_未登录401且不删` / `test_下线记录_超过次数429记录仍在`（先用满 30 次/分钟）/ `test_下线记录_开关关闭404`
  - 取消后：昵称随写操作更新；从未有读者资料的账号 DELETE 不建 `readers` 行；已注销账号 401（各加进现有同类参数化用例或单列）
- GREEN:
  - `repositories.count_offline_reactions(session, user_id) -> int`、`repositories.list_offline_reactions(session, user_id, *, offset: int, limit: int) -> Sequence[Row[uuid.UUID, str, datetime]]`：`PostLike` 与 `PostFavorite` 两个 select 做 `union_all`，各带 `user_id` 条件并联接 `Post.status != PUBLISHED`。删除复用现有 `repositories.remove_reaction`
  - `reactions_service.list_offline(session, user_id, *, page, page_size) -> OfflineReactionPage`（超出末页不查，同 `list_favorites`）
  - `reactions_service.remove_offline(session, post_id: uuid.UUID, identity: Identity, kind: type[PostLike | PostFavorite]) -> None`：与 `remove_reaction` 相同的 `begin_write` → 已有读者才 `refresh_nickname` → 删 → commit；不查文章
  - router：两个 DELETE 带 `dependencies=_LIMITED`、`status_code=204`
- Verify: `cd apps/api && uv run pytest tests/integration/test_reactions.py` 全过；`uv run ruff check . && uv run ruff format --check . && uv run mypy .`；仓库根 `make api-client` 后 `git status` 仅有 openapi.json 与 api-client 变化。提交 `fix(api): cancel reactions on posts taken offline`

### Task 2: 「我的」页区块与收藏列表 404
- OpenSpec tasks: 2.1、2.2、2.3
- Proves: post-reactions / 下线文章的点赞收藏可单独取消 / 全部（页面部分）
- Files:
  - Create: `apps/web/src/features/post-reactions/OfflineReactions.tsx`、`OfflineReactions.test.tsx`
  - Modify: 同目录 `Favorites.tsx`、`Favorites.test.tsx`、`messages.ts`、`index.ts`；`apps/web/src/app/me/MySections.tsx`、`page.test.tsx`；`apps/web/e2e/post-reactions.spec.ts`；必要时 `reactions.module.css`
- Interfaces:
  - Consumes: Task 1 生成的 `listMyOfflineReactions`、`removeOfflineLike`、`removeOfflineFavorite`（`path: { post_id }`）
  - Produces: `export default function OfflineReactions({ onSignedOut }: { onSignedOut(): void })`；`Favorites` 新增必填 prop `onWentOffline(): void`
- 行为决定：
  - 用 `page_size: 50` 依次取页直到取满 `total`（或返回空页），一次性显示；任一页失败按读取失败处理
  - 结果为空、或失败类型 `not_found` / `login_required`：什么都不渲染（login_required 同时调 `onSignedOut`）；超过 1 秒未回显示「正在读取」
  - 每项：`li` 内「这篇文章已下线」、`favoritedOn`/`likedOn` 日期（`formatDate`），按钮文字「取消收藏」/「取消点赞」，`aria-describedby` 指向该项说明；无任何链接
  - 取消成功：移出该项，`role="status"` 区域显示「已取消收藏」/「已取消点赞」，焦点到区块标题；区块此时即使为空仍保留标题和提示
  - 失败：项保留，项内用 `Notice`（`other={t('notSaved')}`，可重试）；限额时按钮 `aria-disabled` 且 `aria-describedby` 指向提示；请求进行中不接第二次点击（写法同 `Favorites.remove`）
  - `Favorites.remove` 得到 `not_found`：移出该项并重读，**不**设 `removed`，调 `onWentOffline()`；焦点仍到标题
  - `MySections`：`OfflineReactions` 放在 `Favorites` 之后、`DataSection` 之前；`key={`${erased} ${moved}`}`，`moved` 由 `onWentOffline` 递增；只在 `reader === 'signed-in'` 时渲染
  - 文案（zh / en）：`offline` 已下线文章的点赞和收藏 / Likes and favorites on posts taken offline；`offlinePost` 这篇文章已下线 / This post has been taken offline；`likedOn` 点赞于 {date} / Liked on {date}；`unlike` 取消点赞 / Unlike；`unliked` 已取消点赞 / Like removed；`unfavoritedOffline` 已取消收藏 / Removed from favorites
- RED（Vitest，mock 写法同 `Favorites.test.tsx`；预期失败：模块不存在）:
  - `列出下线文章上的记录 / 两条，各有日期和取消按钮，没有链接`
  - `单独取消一条 / 该条消失并显示「已取消点赞」，另一条仍在，焦点在标题`
  - `超过 10 条 / 51 条分两页取完`（`listMyOfflineReactions` 调用 2 次，51 个 listitem）
  - `没有下线记录 / 不渲染任何内容`；`开关关闭 404 / 不渲染`；`未登录 / onSignedOut`
  - `取消失败 / 条目仍在，「没有保存成功」与「重试」，重试后消失`；`超过次数 / 「操作太频繁」且按钮不可用`；`读取失败 / 「暂时读不出来」与「重试」`
  - `英文 / 标题与按钮为英文`
  - Favorites：`取消时文章刚下线 / 不显示「已取消收藏」并调 onWentOffline`（替换现有把 404 当成功的断言）
  - e2e：`下线后在 /me 单独取消点赞和收藏`：种子收藏与点赞、`unpublish`，区块 2 条、页面不含标题、取消后消失；纳入现有 320px + axe 场景或在本用例内调 `expectSound`
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-reactions src/app/me src/styles`；`pnpm --dir apps/web typecheck`、`lint`；`make e2e E2E_ARGS="e2e/post-reactions.spec.ts"`（经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock`）。提交 `fix(web): list and cancel reactions on posts taken offline`

## 复查后的改动（design D1–D3）

接口不再返回 `postId`；`OfflineReaction{kind, reactedAt}`；`DELETE …/like|favorite?reacted_at=<带时区时间>`。上文 Task 1、2 里按编号的写法以本节为准。补 `test_重新发布后仍能取消`。

## Review Focus

- 同一篇既赞又收藏：两条的 React key 必须含 kind，取消一条不能带走另一条（Task 2「单独取消一条」覆盖）。
- 取消进行中数据被删除（`erased` 变化）导致组件重挂：旧请求的回应不得写进新实例。
- 读取中途离开或卸载：后续分页不再发请求（Task 2 用 `left` 标志，测试卸载后调用次数）。
- 列表打开后文章重新发布，再点取消：应成功删除（Task 1 加 `test_重新发布后仍能取消`）。
- 草稿状态（非 unpublished）的记录也按下线处理：查询用 `!= PUBLISHED`。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 1 |
| 1.3 | 1 |
| 2.1 | 2 |
| 2.2 | 2 |
| 2.3 | 2 |
