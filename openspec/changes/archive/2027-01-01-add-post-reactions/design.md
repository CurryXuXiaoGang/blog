# Design

<!-- 这是 change 级的技术设计，不是项目设计基线 docs/baseline/design.md。 -->

## Context

现状、目标与跨批共用的决定（D1–D3、D5、D6、D8、D9、D15、D17、D18、D20、D21）、限流上限表、「隐私政策要写的内容」、费用与冲突文件见 add-post-views 的 design.md（归档后在 openspec/changes/archive/ 下的同名目录）。

## 批准与上线门禁

**G1 批准**：主人 2026-12-31 对待办提问答复，互动功能「都照推荐做」（派单方转述）。Q1–Q4 按推荐定案，见「主人已决定」。其余标「Agent 自定」的条目仍是 Agent 定的，随规划一并通过；两处基线偏离（D1、D4）写在规划里，随 G1 记为批准。

本 change 由 add-post-interactions（提交 cdd0ec5 提案、31c5c46 批准）按批拆出，内容照搬移动。

**上线门禁（全部满足才合并）：批 0 已上线；批 0a（博客注销接收接口 `add-account-events`）先上线，之后批 0b（登录服务向博客发注销通知）已发布。** 合并到 `main` 即发布，新版隐私政策上线前本分支不得合并。

## V3.7 上线后的门禁更新（派单方，2026-12-31，任务书「补充信息」）

- （合并条件已改，见「合并门禁：隐私政策 V3.9」）
- 隐私政策与用户协议 V3.7 已于 2026-12-31 13:54 上线（协议版本号 2026-12-31；curryxu 仓库 origin/main 9e654d8）。「政策上线前不得合并」这一条**已解除**，上文与此冲突的文字以本节为准。
- **开关仍默认关。** 每个读者功能打开前，先把分支、提交号、对应政策条款交派单方核对。合并仍要问主人。
- **点赞收藏要等登录服务发布注销通知后才能打开。**
- 对应条款：第一条（八）、（十一）「点赞、收藏、评论和举报」段、第三条保存期限表（读者资料、点赞和收藏、注销标记）与（四）注销、第四条（二）、第五条（八）自助途径。
- 打开前核对：只打开文章页不建读者资料；导出与删除范围；注销标记只存账号编号和时间、每天清理。政策保存期限表写注销标记「只含账号编号」，实现另有建立与更新时间列（判断「至少 1 天」要用），请派单方核对时确认。
- 按账号或地址的限流记录要接进 add-post-views 的定时清除（它的 D39），最长保留不超过 24 小时。

## 补充要求（派单方，2026-12-31）

- **D31 默认关闭**：点赞、收藏与阅读量一样，隐私政策 V3.7 上线前不能对读者打开；默认关、线上模板不设、打开要主人同意 —— 人确认（派单方要求，任务书「补充要求」，2026-12-31）。本批用一个后端配置项 `REACTIONS_ENABLED`（默认 `false`）管点赞与收藏；导出、删除与注销清理不受它控制（读者行使权利不应被关掉）—— 配置项划分：Agent 自定。
- **D32 注销通知接收接口不在本批建**：由 `add-account-events` 单独做（地址 `/api/v1/internal/account-events`、受众 `blog-events`、令牌 5 分钟）。本批只在已有接口上登记读者数据清理，并加 `deleted_accounts` 表、挡旧令牌、每日清理。D14 里接口本身的内容、D26 的「按自己建来写」作废 —— 人确认（派单方要求，任务书「补充要求」，2026-12-31）。本批开工前它必须已合并。
- 「伪造或过期的通知」等接口场景由 `add-account-events` 实现，本批只跑一遍确认。

## 协调者决定（V3.7 细节）

以下为 协调者决定（2026-12-31，任务书「补充要求二」；不是主人批准，主人看政策原文时复看）。

- **D33 读不建资料**：GET 请求一律不建 `readers` 行、不写库；只有点赞、收藏、评论、举报等写操作才建。昵称更新时机见 D7；取消点赞、取消收藏只更新已有的行、不新建（这一点 Agent 自定）。
- **D34 对文章的举报（多作者第 4 批）与本规划的评论举报分开**：进读者「导出我的数据」，只给举报人自己写的内容、时间、处理结果；「删除我的数据」不删它，处理完 180 天后删；注销时照多作者规划处理。评论举报仍是处理即删。`erase_reader` 只删本规划的表，MUST NOT 删文章举报。第 4 批上线时由后上线的一方接进导出。

## 注销标记表（V3.7 已写明）

- **D37** `deleted_accounts` 只有账号编号（`user_id` 主键）和时间列（arch.md §3 要求的 `created_at`、`updated_at`），不加别的列；至少保留 1 天，之后由每天一次的清理删除 —— 来源：隐私政策 V3.7 的写法，派单方转述（任务书「补充要求三」，2026-12-31）。

## 发布与回滚顺序

- **D38 先接收、后发送**：博客接收接口先上线，再发布登录服务；反过来通知会一直 404 并报警 —— 协调者决定（2026-12-31，任务书「补充要求五」；不是主人批准）。
- **接口的登记方式**（按 `add-account-events` 的 design D6，本批开工时以合并后的代码为准）：向 `app.state.account_cleanups` 追加 `async (session, account_id) -> None`；处理不自己提交、可重复执行；写 `deleted_accounts` 用 `ON CONFLICT DO NOTHING`；异常信息与日志里不得带账号编号。

## Migration Plan

只加表，原有数据不动；回滚换镜像、不降库。

**批 2 的回滚步骤（协调者决定（2026-12-31，任务书「补充要求五」；不是主人批准））**：回滚到只有接收接口、没有清理处理的版本后，接口照样答 204，通知算送达、**不会重发**，回滚期间注销账号的读者数据会留在库里。因此：

1. 优先向前修复。
2. 开关从未打开、库里没有读者数据时，回滚没有影响。
3. 功能打开后**不得回滚到没有清理处理的版本**（见下节）。关掉开关不等于回滚：清理处理不受开关控制。
4. 已经发生漏删时：登录服务**无法重发通知**（博客返回 2xx 即删除、不记是谁），漏删只能人工对照：博客库里有而登录库 `users` 表没有的账号编号；**此办法未演练**。

## 注销清理的三条（上线门禁）

派单方后续要求（任务书「补充要求六」，2026-12-31）；curryxu主页 在功能打开前会核对。注销接收接口已合并上线（PR #27，main `5f38ed01`）。本批存账号编号（读者资料、点赞、收藏）：

1. 带清理处理的版本先发布且功能关着，旧任务全部换掉后再打开。
2. 功能打开后不得回滚到没有清理处理的版本。
3. 登录服务**无法重发通知**（博客返回 2xx 即删除、不记是谁），漏删只能人工对照：博客库里有而登录库 `users` 表没有的账号编号；**此办法未演练**。

另外：**curryxu主页 确认 401 之前，本批存账号编号的功能不要打开。**

## 与多作者现状的核对

2026-12-31 只读核对 `plan-multi-author`：已批准提交 33367bf（较拆分前对齐的 56ae2b9 只多「批准记录」一节），只批了第 1 批 `add-post-ownership`，尚未实施完、未进 main。

对本批的影响：

- **D25** 它的第 1 批新增 `app/core/writers/` 并改写 arch.md §7 的作者判定行；本批改「只有 /api/v1/admin/ 读它」那一行时基于当时最新的文件 —— Agent 自定。
- **D26** 注销通知接口与读者鉴权仍是「谁先实施谁建」；它的第 4、5 批未批准，本批按自己建来写 —— Agent 自定。

## Decisions

全部为 Agent 自定，除注明「任务书要求」或「人确认」者。

- **D4 读者鉴权单独一套**：`/api/v1/me/` 前缀读 `cx_access`，不要求两步验证；写请求要求 `Origin` 等于本站；响应 `private, no-store`；请求体上限 16 KB。公开接口照旧不读 Cookie —— 备选：所有接口读 Cookie 做个性化 —— 公开页面与接口保持与登录无关 —— Agent 自定 —— **偏离基线：arch.md §7「只有 /api/v1/admin/ 读它」**，批 2 同一 PR 改该行。
- **D7 昵称存一份快照**：读者点赞、收藏、评论或举报时，若令牌里的修改次数 ≥ 已存值就更新已存昵称；GET 请求（含打开 /me）不更新 ——（更新时机：协调者决定，2026-12-31，任务书「补充要求四」，curryxu主页 复查 V3.7 正文后提出，上线前对照代码核对）—— 备选：评论各存各的昵称（改名后旧评论不变）；向登录服务查（它没有这个接口）—— Agent 自定。昵称不唯一，冒充靠「作者」标记（按账号编号判断）区分。
- **D13 删除与注销**：自己删和审核删都是真删行；有回复时留 `status=deleted`、清空正文与 `user_id` 的占位。注销删全部读者数据含封禁记录；`deleted_accounts` 留 1 天挡住还没过期的令牌，后端进程每天清理一次。读者自助「删除我的数据」保留封禁记录（否则删一下就解封）—— Agent 自定 —— BR-8。
- **D14 注销通知接口** `POST /api/v1/internal/account-events`，`Authorization: Bearer <事件令牌>`，验 RS256（同一套 JWKS）、签发方、受众 `blog-events`、类型 `account.deleted`、有效期；成功 204，幂等 —— 备选：博客定期向登录服务查账号是否还在（没有该接口，且要服务端凭据）；只靠读者自助删除（不满足 BR-8 的 30 天）—— 与「我的秘书」同一机制。需要登录服务改动，见下一节 —— Agent 自定；同意改登录服务是 Q4，人确认。
- **D16 `/me` 页入口只在文章页互动区**（「我的收藏」），不加进页眉和页脚 —— 页眉要与 curryxu.com 一致（docs/baseline/design.md §5），页脚正被第三期改 —— Agent 自定。
- **D27 `reader-data` 与 `integration-curryxu` 的要求原文照搬**，其中涉及评论与举报的句子和场景到第 3 批才能证明；本批只证明点赞与收藏部分，第 3 批 Task 12 补齐 —— Agent 自定。

## 依赖

本分支从本地 `feature/add-post-views`（24e6b51）切出，叠在它上面；`add-post-views` 尚未合并进 `main`。本批的 PR 在它合并前会带着它的提交。它有新提交或合并进 `main` 时，用 merge 并入后重跑全套，不改写历史。

## 规划评审（实施前，2026-12-31）

独立子代理对照当前代码与基线评审，另加本会话核对发现的 D47、D48、D50。下列取舍均为 **协调者决定（2026-12-31），待主人确认**；本节不代表主人批准了任何门禁。与上文或 plan.md 冲突时以本节为准。

| 评审意见 | 处理 |
|---|---|
| `app/models.py` 聚合导入未列入 Files（阻塞） | 采纳：新模型都在此导入 |
| `Identity` 加字段会打断现有构造点（阻塞） | 采纳：新字段带默认值 |
| 注销通知与进行中的写操作竞态（阻塞） | 采纳：D46 |
| 按账号限流计数未说明怎样定时清除 | 采纳：D49 |
| 清理“登记处”不存在 | 采纳：在 `main.py` 里 `account_cleanups.append` |
| `Outcome<T>` 来源未说明 | 采纳：`reader-api.ts` 自己定义同形类型 |
| 首屏脚本边界没有在任务里验证 | 采纳：D51；`post-quality` 端到端列入 Task 8 的验证 |
| 评论相关 Scenario 本批无法证明 | 按 D27 保持：verification.md 里逐条标“第 3 批”，不写跳过的占位测试 |
| 新迁移缺回滚往返测试 | 采纳：每个新迁移一条 |
| Task 9、10 改同一函数 | 采纳：串行实施 |

- **D46 同一账号的写与清除串行**：点赞收藏的写操作、自助删除、注销清理都先取 `pg_advisory_xact_lock`（`quota:reader:<账号>`，复用 `lock_quota`），写操作拿到锁后再查一次 `deleted_accounts`（已注销返回 401）。否则通知处理与进行中的写交错，会在清除之后又写出该账号的行。备选：只靠请求开头那次检查（有窗口）。协调者决定（2026-12-31），待主人确认。
- **D47 读者资料与注销标记放 `app/core/readers/`**（`models.py`、`repositories.py`、鉴权与服务），点赞收藏仍在 `content/interactions/`，SQL 只写在名为 `repositories.py` 的文件里 —— 计划写的 `reader_repository.py`、`reactions_repository.py` 会让分层测试失败；`core` 不能依赖 `content`。`readers`、`deleted_accounts` 一个迁移（`0014`），点赞收藏两张表一个迁移（`0015`）（原为 0012、0013；PR #26、PR #31 先合并并占用 0012、0013，合并时顺延）。协调者决定（2026-12-31），待主人确认。
- **D48 公开点赞数单独一个接口** `GET /api/v1/posts/{slug}/likes -> {likes}`，只受 `REACTIONS_ENABLED` 控制。原计划把 `likes` 加进 `stats`，而 `stats` 受阅读量开关控制：阅读量关、点赞开时访客看不到点赞数和按钮。备选：任一开关打开就提供 `stats`、字段可空（要改 post-views 的行为）。协调者决定（2026-12-31），待主人确认。
- **D49 点赞收藏与导出的限流记录单独一个每分钟清除循环**，不受任何开关控制（导出不受开关控制）；阅读量的清除循环与它的测试不动。窗口是固定窗口（同 D44），记录最多比 24 小时多留约 1 分钟（同 D41）。协调者决定（2026-12-31），待主人确认。
- **D50 文章页只在账号状态为“已登录”时读取本人的点赞收藏状态**（沿用页眉已有的 `useAccountEntry`）；未登录访客打开文章不请求 `/me`、不触发续期，点按钮时才走续期与登录提示。协调者决定（2026-12-31），待主人确认。
- **D51 互动区按需加载**：文章页首屏只带一个很小的外壳（读点赞数），读到了才动态加载按钮组件；互动文案放在 `features/` 自己的文件里，不加进首屏的 `lib/i18n/messages.ts`。协调者决定（2026-12-31），待主人确认。
- **D52 基线自 106265f 起的两处改动**（能力地图加 `post-views`、`text` 代码块换行）与本批无关，不修订规划。协调者决定（2026-12-31），待主人确认。

## 合并门禁：隐私政策 V3.9（协调方转来 curryxu主页 的核对结论，2026-12-31）

**本节是合并条件的现行版本；本文其他地方与它冲突的文字（包括「政策上线前不得合并」已解除、「合并到 `main` 即发布」前的旧门禁）以本节为准。**

- **隐私政策 V3.9 上线前，本批不得合并**（不只是不得打开开关）。原因：清理代码不受开关控制，发布后有人注销账号就会写注销标记表，而现行政策写的是「只含账号编号」。
- `deleted_accounts` 表除账号编号和 `created_at`、`updated_at` 外**不得再加列**（同 D37）。
- 重复的注销通知保持 `ON CONFLICT DO NOTHING`。
- 来源是任务书的补充一节（协调方转述），不是主人批准；打开开关的条件（见下文各节）不变。

## 实施中的决定（Agent 自定）

按主人 2027-01-01 过夜授权（协调方转述，任务书「补充二」），以下取舍按推荐做，不停下等人；均为 Agent 自定。

### Task 5：读者鉴权与读者表

1. `ensure_reader` also refreshes the nickname, so a write path cannot forget it.
2. Functions take `session` first; `find_reader` takes `user_id`, so export and erasure can use it without an Identity.
3. Nickname cleaning also drops lone surrogates (PostgreSQL cannot store them) and bidirectional controls (they reverse surrounding text). Zero-width joiners stay, because emoji need them.
4. A `nickname_rev` that is not an int in 0..2^31-1 counts as 0. A missing or wrong-typed `nickname` counts as unset, so with a new enough rev it clears the kept one.
5. `install_admin_middleware` -> `install_private_middleware`, `ADMIN_HEADERS` -> `PRIVATE_HEADERS`: they now cover both prefixes.
6. An announced oversized body gets 413 before authentication, as on admin paths; a chunked one after it.
7. Validation errors under /api/v1/me/ keep the public format, which can quote input. Relevant once comments take a body.

### Task 6：浏览器端客户端

1. 401 again after a successful renewal -> login_required (e.g. deleted account, D46).
2. 429 wait: body retryAfterSeconds, else Retry-After header, else 60 s.
3. Codes 'blocked' and 'nickname_required' map to the kinds of the same name; the batch 3 API must use these codes (not yet specified anywhere).
4. Any 404 -> not_found (including the switch being off). Other 4xx with a code -> refused; the rest -> server.
5. Request timeout 10 s, as admin-api.

### Task 7：点赞收藏接口

1. 429 code is `reactions_busy`.
2. Every PUT/DELETE of a signed-in reader counts towards the limits, including repeats and ones answered 404. A use the day refuses still counts in the minute.
3. A former slug works as the current one does, as for view counts.
4. A cancel on an unpublished post is 404 too, so such a favorite can be cancelled only once the post is published again.
5. A repeated favorite keeps its first time; cancelling and adding again makes it newest. Ties are ordered by post id.
6. The clearing loop is in `core/quota`, so it can serve counters outside `content`.
7. The published-post lookup moved from `views_service` to `content/services.published_id`. One view test (the midnight one) now patches that name; `run_expiry` and its tests are unchanged.

### Task 8：互动区与 /me

1. The article page imports ReactionBar by file, not through index.ts (size, above).
2. A click before the own state is known reads that state first, then sends only what differs. For a signed-in reader the button changes at once but the number waits; for others nothing changes until the login is confirmed.
3. If the own state cannot be read on opening the article, nothing is said; the buttons show as not pressed and a click reads it again.
4. A request without a usable answer (network, 5xx) whose button was clicked again is followed by the last intent, as it may have been carried out.
5. 429 shows a fixed wait (seconds, minutes or hours, rounded up), not a countdown, and disappears when it is over.
6. The label stays 点赞 / 收藏 when pressed; the state is `aria-pressed`, a filled icon and bold text.
7. After a back-forward restore, likes, own state and /me are read again: someone else may be signed in.
8. /me asks the api at once, without waiting for the header's sign-in answer, so an anonymous visit to /me does try one renewal. D50 covers article pages only.
9. Unfavoriting on /me waits for the answer (not optimistic), then reads the page again; 404 counts as removed. A page past the end goes to the last page.
10. /me is titled 我的 / My page. `useDocumentTitle(title)` was split out of `DocumentTitle`, so the title need not be in the public table.
11. `clearPosts` in e2e/seed.ts also empties post_likes, post_favorites and readers; the first two refer to posts, so TRUNCATE has to name them.

### Task 9：导出与删除

1. Unpublished posts: `slug` and `title` are null rather than left out, so every item has the same keys.
2. The exported nickname is the one kept here, not the token's. The account id is not in the file.
3. 429 code `export_busy`. Every export let in counts, also one that then fails. Erasing has no limit.
4. A barred reader's row keeps `id`, `user_id`, `blocked_at`, `created_at`, `updated_at`; `nickname_rev` goes back to 0.
5. The 需要登录 notice belongs to the page (`app/me/MySections.tsx`). Any request on /me that finds the login gone replaces all sections with it, and the focus moves there.
6. The data section appears after the favorites were answered, so a signed-out visitor never sees it. With the favorites switched off (404), the page asks the login service (`fetchSignedIn`); only a clear "not signed in" hides the section. `useAccountEntry` does not tell that from "no answer".
7. After erasing, the favorites are mounted anew. After a back-forward restore the whole page part is, so `useRestored` moved from Favorites to MySections.
8. `Notice` of post-reactions is reused (exported; takes texts instead of a key), so the waiting time and the sign-in link are said the same way.
9. The file is saved from the parsed answer, indented; the name comes from the client, not from the header.
10. While exporting must wait, its button is `aria-disabled` and described by the notice.

### Task 10：注销清理

1. The SQL of marker and purge is in `core/readers/repositories.py`, beside the table; the cleanup and its loop are in `content/interactions/cleanup.py`, because `core` must not import `content`.
2. `run_cleanup` also takes the clock (the plan's signature had only `sessions`), as the other loops do.
3. A failed purge is not retried before the next day or the next start, so a marker can stay longer than two days if passes keep failing. The only sign is the ERROR line.
4. `test_account_events.py`, 接受后数据库与日志: the expected difference is now exactly one `deleted_accounts` row instead of none.
5. prod.md names `reader-data` under 账号 and `post-reactions` under 内容站.

### 主控会话

- 删除确认文案写明「数据库备份里的副本会在 7 天后清除」（依本文 Baseline Compliance「立即删除、备份 7 天」）—— Agent 自定。
- `/me` 加 `frame-ancestors 'none'`（页上有删除按钮，同站子域不能套框点击）—— Agent 自定。
- 增量里补 `处理通知不留账号信息` 的 MODIFIED：本批为挡旧凭据要保存账号编号（已注销标记）。它要求 `add-account-events` 先归档（主规格里还没有这条要求）—— Agent 自定。
- 清除注销标记的循环失败后不提前重试，等下一天或下次启动（评审次要项，接受：不影响「至少 1 天」）—— Agent 自定。
- 主规格 `integration-curryxu` 的 Purpose 写着「不保存任何账号信息」，增量改不了 Purpose、主规格禁止手改；归档时由归档技能处理不了的话记为待办 —— Agent 自定。
- 「curryxu主页 确认 401」指线上注销接收接口对不带令牌的 `POST` 回 401（`add-account-events` verification.md S2；404 表示还没上线）—— Agent 自定。

### 终审修复（Agent 自定）

- 第一次读点赞数失败（任何原因）什么都不显示：开关关着时不能让读者看到一个还不存在的功能报错。代价：开关开着时首读失败，按钮要刷新页面才出现（基线 design.md §6 的就地重试只在已知功能开着之后给）。
- 读到 404 把「已知开着」清掉。
- 收藏接口带文章语言 `language`，缺省按中文；`aria-label`「取消收藏：标题」整体用界面语言。
- 收藏标题样式照 `PostList`（字号、字重、仅悬停与键盘焦点时下划线），样式测试的选择器白名单加一项。
- 注销处理日志（D20）为 INFO `reader: id=<readers.id> action=account_deleted`，只在有读者行时写；写在提交之前，回滚的清除也会留下一行。

### 验证修复（Agent 自定）

- 被限流时点赞与收藏两个按钮都不可用（基线 design.md §6；服务端的上限合计两者），等待期间点击不发请求；另一个按钮这时才失败的话，只回到点击前，提示仍是要等多久。`/me` 的「取消收藏」共用同一上限，被限时整页的这些按钮同样不可用。
- 「我的数据」说明写「点赞或收藏后才保存」并写出账号编号；导出的文件不含账号编号，所以另列能导出的三项。

### 合并 PR #26（add-post-ownership，Agent 自定）

- 迁移当时顺延为 `0013`、`0014`，合并 PR #31 后再顺延（见下文）；两者都没有上线过，改号不影响任何库。
- 增量「登录凭据与账号编号不外泄」把主规格的「站长的账号编号 MUST NOT 写进数据库」收窄为「MUST NOT 写进内容归属与作者名单」（`main` 的 849dc23b 已这样改）：站长也可以作为读者点赞收藏，那时编号在读者数据里。
- 名单里的作者账号注销后，写作接口也按已注销标记拒绝（401 `unauthenticated`），见 `post-authoring` 增量「写作接口只对作者开放」。站长不查标记：站长由配置指定、不查库。通知到达时已放行的写作请求不受 D46 的锁约束，仍可能写完；归属数据的清理与此窗口留给 `add-author-data-rights`（多作者第 5 批）。
- `reader-api.ts` 与写作接口一样传 `renewalMark()`：续期结束后才收到的 401 不再续期一次。

### 归档前修正（Agent 自定）

- 增量 `integration-curryxu` 两处「账号编号可以存在哪里」都补上已注销标记：每个注销的账号都会写它，同一增量的「处理通知不留账号信息」也允许它。
- `reader-data` 的「旧凭据不能再写入」只保证读者数据。写作数据不在内：受邀作者注销后的新请求由 `post-authoring` 拒绝；站长的写作，以及通知到达时已放行的写作请求，留给 `add-author-data-rights`。
- 「受邀作者注销后写作接口返回 401」写进 `post-authoring` 的 MODIFIED 增量，不只留在本文：它改变了写作接口的可观察行为。备选：只写在 `reader-data`，但那里管的是读者数据。
- 站长有已注销标记时仍能写作，这是有意的（理由见上一节），加一条测试固定下来。
- `/me` 删除成功的提示改为列出删了什么（点赞、收藏、昵称）：受邀作者的文章与名单记录还在，「你在博客的数据」说得过大。确认区的标题不改，它下面的说明已逐项列出。

### 日志不含数据库报错里的账号编号（任务书「补充九」；做法为 Agent 自定）

PostgreSQL 报错的 DETAIL 会引用冲突的键或整行，`hide_parameters` 只管 SQLAlchemy 的参数，管不到它。逐表核对：

| 表（含账号编号的键） | 应用里的写入 | 会不会冲突报错 |
|---|---|---|
| `readers`（`user_id` 唯一） | `add_reader` | 不会：`ON CONFLICT (user_id) DO NOTHING` |
| `deleted_accounts`（主键） | `add_deleted_account` | 不会：同上 |
| `post_likes`、`post_favorites`（`post_id`+`user_id` 主键） | `add_reaction` | 不会：两列键 `DO NOTHING`；外键报错只引用 `post_id` |
| `author_profiles`（`user_id` 唯一，PR #31） | 只改本人的笔名与简介，不插入、不改 `user_id` | 不会按编号冲突；笔名重复已接住。现在表里只有站长一行，编号为空 |
| `authors`（主键） | 应用不写，由人用 SQL 维护 | 应用里不会 |
| `posts`、`post_working_copies`、`media`（`user_id` 不是唯一键） | 普通写入 | 不会按编号冲突，但检查约束或非空约束不符时 DETAIL 是整行，含受邀作者编号 |

分两层去掉（第三轮验证后改；此前只有第二层，而且遇到 `[SQL: ` 行或异常链提示就停，被引用的正文里写着同样的字就会提前停下、漏出后面的编号）：

1. **源头**：`core/db/session.py` 的 `strip_error_detail` 挂在引擎的 `handle_error` 事件上，把驱动报错和 SQLAlchemy 包装后的报错都改成只剩主消息（取自 `diag.message_primary`，不靠匹配文字）。应用的引擎和 Alembic 的引擎都装了，所以这个报错无论由谁写出都不带 DETAIL。错误类型、约束名、SQL 语句（无参数）保留；HINT、CONTEXT 一起去掉；`diag` 的各字段仍可在代码里读。
2. **兜底**：`core/log_redaction.py` 从 `DETAIL:` 起一直去到这段文字的末尾，不再找结束位置，因为被引用的值可以是任何文字。只对不经过上述引擎的报错起作用（直接用驱动连接、回滚途中再出错等）。代价是这类报错后面的 traceback 也没了，宁可多去。

- 异常组：经引擎的报错没有 DETAIL，组里其他异常照常保留；只有走兜底的那种才会连同后面的异常一起去掉。
- Alembic：线上迁移任务与后端写同一个日志组。`alembic/env.py` 给它的日志处理器装上同一个脱敏过滤，引擎设 `hide_parameters=True` 并装上第 1 层；`sys.excepthook` 换成脱敏后再输出，因为迁移失败的 traceback 由 Python 直接打印，不经过日志。
- 前提：第 2 层认的是英文 `DETAIL:`，依赖数据库的 `lc_messages` 是英文（本地容器如此；线上没有查过，仓库的模板也没有设它）。换成别的语言时第 2 层失效，第 1 层不受影响。
- 备选：逐处接住 `IntegrityError` —— 管不到整行的那一类，也管不到以后新加的写入。
- 管不到的：数据库服务器自己的日志；人直接用 `psql` 时的输出；迁移文件里直接写在 SQL 文字中的值（`[SQL: ` 行会原样写出语句，所以迁移里不要写账号编号）；`env.py` 载入之前的报错（那时还没有连数据库）。

### 合并 PR #31（add-author-profiles，Agent 自定）

- 迁移再顺延为 `0014`（读者表，接 `0013`）、`0015`（点赞收藏）；都没有上线过。
- 主规格里被本 change 修改的五条没有因它变化，增量不用改。`author_profiles` 有账号编号列，但现在只有站长一行（空值），所以增量的存储清单不加它；以后往里加受邀作者的那一批要一并改这份清单。
- 读公开文章的查询现在带作者资料，点赞收藏只取其中的文章编号，行为不变。
- 不许被嵌入的页面取两边的并集：四个写作页面与 `/me`。
- `run_cleanup` 启动时的那一次会短暂占用一个数据库连接，「计算时不占数据库连接」测试因此偶发失败；该测试里停掉这个循环，只数请求占用的连接。

### 合并 PR #30（add-author-quotas，Agent 自定）

- 它没有新迁移，`0014`、`0015` 不变；本 change 修改的五条主规格也没有因它变化，增量不用改。
- 冲突只在 e2e 的登录身份（两边各加了几种，取并集）和生成的接口客户端（用 `make api-client` 重新生成）。
- 它的额度锁名是 `posts:<账号编号>` 与 `media`，与本批的 `reader:<账号编号>` 不同名，也没有一处同时取两种，不会互相等待。

### 合并前按政策核对修改（任务书「补充十三」）

- `readers.updated_at` 不随点赞收藏刷新：政策没有「最近操作时间」这一项。两处更新读者行的语句（昵称、删除时保留封禁行）显式写 `updated_at=Reader.updated_at`。以后给读者行加更新语句（第 3 批的通过审核、封禁）也要这样写。协调者转 curryxu主页 核对结论。
- `readers.trusted_at` 改为 `trusted`（非空布尔，默认 false）：政策写的是「是否有评论通过过审核」，不记时间。迁移 `0014` 尚未合并，直接改。协调者决定（按主人 2027-01-01 过夜授权）。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §1 技术栈 | 现有栈，零新依赖 | 否 |
| arch §2 绿灯 | 每批 `make check`、`make e2e` | 否 |
| arch §3 分层与目录 | `content/interactions` 内 router → service → repository；`features/` 按能力 | 否 |
| arch §3 个人数据强制规则 | 读者表有 `user_id` 与索引；读者侧查询都带 `user_id`；导出与注销登记并带测试 | **偏离**：公开评论列表、计数与审核队列按文章查询、不带 `user_id`（公开与审核正是功能本身）；`deleted_accounts` 的每日清除按时间删除到期的行、不带 `user_id`（清的是所有账号的到期标记） |
| arch §3 接口约定 | `/api/v1/me/` 需登录；审核在 `/api/v1/admin/`；problem+json；分页默认 10 最大 50；公开 GET 带 ETag | 否 |
| arch §3 数据库 | snake_case、timestamptz、外键索引、对外 uuid、只扩展 | 否 |
| arch §4 编码 | strict；结构化日志不含账号编号；无字符串拼 SQL | 否 |
| arch §5 测试 | 见 Test Strategy；权限与隔离必测 | 否 |
| arch §6 性能与容量 | 动态加载；首屏 JS ≤ 150 KB 有检查 | 否 |
| arch §7 账号 | `/api/v1/me/` 也读 `cx_access` | **偏离**（D4），批 2 改 arch.md |
| arch §7 输入、CORS | 纯文本渲染；写请求校验 Origin；不开新的跨域 | 否 |
| arch §8 发布与可观测 | 先迁移后应用；回滚不降库 | 否 |
| arch §10 影响清单 | 见 proposal Impact 与本文费用节 | 否 |
| docs/baseline/design.md §2、§4、§5 | 只用现有令牌；次要按钮、提示条、分页沿用；就地确认不弹窗 | 否 |
| docs/baseline/design.md §6 | 未登录、失败保留输入、空状态、二次确认都有 Scenario | **偏离**：「30 天删除期」写成立即删除、备份 7 天（如实；`add-account-deletion` 同样处理过） |
| docs/baseline/design.md §7–§9 | label、焦点、live region、44px、320px、中英两套文案 | 否 |
| prod BR-1 / AC-1 | 下线与草稿的计数、评论接口 404；收藏与导出不给标题地址 | 否 |
| prod BR-6 / AC-2 | 读者接口 401、审核接口 401/403，不泄露存在性 | 否 |
| prod BR-7 / BR-8 / AC-5 | 只本人可见可导出可删；注销通知（D14） | 否（评论公开是发表行为本身） |
| prod BR-9 | 不存邮箱；对外无账号编号 | 否 |
| prod BR-10 / AC-3 | 依赖登录服务：不可达时提示并保留输入，阅读不受影响 | 否 |
| prod BR-11 / AC-4 | 无付费调用；仍给限流与提示 | 否 |
| prod BR-12 | 无长任务 | 不适用 |
| prod AC-6 | 评论区、收藏、审核队列有空与错误状态 | 否 |
| prod §3 能力地图 | 新增五个能力，批 1–3 各自 PR 里补进表 | 否 |

## Test Strategy

| Scenario 所在 | 后端单元 | 后端集成（真实 PostgreSQL） | Vitest | Playwright |
|---|---|---|---|---|
| post-reactions | 限流窗口 | 幂等、隔离、401、收藏列表过滤下线 | 按钮状态、回滚、登录提示、/me 空与错 | 点赞收藏走通、320px、axe、键盘 |
| reader-data | 事件令牌校验 | 导出内容与隔离、删除、注销与旧令牌、昵称更新、账号编号不进日志 | 确认与取消、失败 | 导出下载、删除 |
| integration-curryxu 修改 | — | 读者接口免 MFA、no-store、库内容扫描 | — | — |

