# Design

## Context

动机见 proposal.md。后端已有访问令牌校验器（JWKS 缓存 1 小时；两次拉取至少隔 30 秒，对全进程生效，包括未知 `kid`）。站点把 `/api/v1/:path*` 转给后端；来源检查只在写作接口上。博客没有任何读者数据。

## Goals / Non-Goals

**Goals:** 可在登录服务发布前单独上线的接收地址；批 2 与多作者第 5 批只需登记一个函数。

**Non-Goals:** 不建表、不加迁移。`deleted_accounts` 表、挡住注销后仍有效的访问令牌、每日清理、读者数据清理全部留给批 2（`add-post-reactions`）。

## 批准出处

主人 2026-12-31 批准互动功能的规划（「都照推荐做」，含 Q4 同意改登录服务；提交 `31c5c46`，`add-post-interactions` design D14 与 plan Task 10），本接口的地址、令牌格式与 204 语义出自那里。拆成单独小 PR 与本 PR 范围由派单方定。**本 change 的 proposal / specs / design / tasks / plan 主人没有逐个读过**，按派单方要求直接实施；下面的「Agent 自定」请在合并前评审。合并要先问主人。

## Decisions

- **D1 接口** `POST /api/v1/internal/account-events`，`Authorization: Bearer`，成功 204 —— 备选：旧地址 `/api/internal/account-events`（已作废）—— 两边写的地址一致 —— 人确认（D14、派单方）—— arch.md §3 接口约定。
- **D2 本 PR 范围**：只验签、调用已登记的清理处理（空）、返回 204；不建表、不加迁移、不存任何账号编号、不新增应用日志 —— 备选：按原 plan Task 10 一并做 `deleted_accounts` 与每日清理 —— 没有读者数据可删 —— Agent 自定（派单方定）—— BR-9。
- **D3 验签**：复用同一个 `TokenVerifier` 实例，新增 `verify_event(token) -> sub`；RS256、签发方、`aud=blog-events`、`type=account.deleted`、要求 `exp`/`iss`/`aud`/`sub`，时钟误差 30 秒 —— 备选：另建校验器 —— 复用实例才能共用公钥缓存与 30 秒限频，未知 `kid` 不会让公开接口频繁拉 JWKS —— Agent 自定 —— arch.md §7。
- **D4 不要求 `jti`，不限有效期长短**：不查 `jti` 也不要求它 —— 备选：记录 `jti` 去重 —— 清理本身幂等，记录它就要多存；5 分钟有效期由签发方保证，`exp` 在签名内 —— Agent 自定 —— BR-9。
- **D5 这条路径不写认证日志**：`verify_event` 拒绝时不写访问令牌路径上的那行 INFO/WARNING —— 备选：沿用那行（只含异常类名）—— 「不新增应用日志」，少记不需要批准；代价是排查时只能看访问日志里的状态码。取公钥失败的现有告警 `public keys not fetched` 保留（它说的是取公钥，不是某条通知）—— Agent 自定 —— BR-9、arch.md §4。
- **D6 清理登记**：`app.state.account_cleanups`（`create_app` 里建的空列表），元素类型 `async (session, account_id) -> None`；处理在同一会话里做、自己不提交，全部成功后统一提交，任一抛错则回滚、返回 500 —— 备选：模块级全局列表（测试间串扰）、事件总线（多余抽象）—— 两批直接 `append` 即可 —— Agent 自定 —— arch.md §3 分层。
- **D7 位置**：类型与执行函数在 `core/account_events.py`，路由在 `app/account_events.py`（同 `probes.py`，不属于 `content`）—— 备选：原 plan 的 `interactions/`（模块还不存在，且多作者的内容清理也要登记）—— Agent 自定 —— arch.md §3 依赖方向。
- **D8 接口列入 OpenAPI**，重新生成客户端 —— 备选：`include_in_schema=False` —— 契约应写全，仓库本就公开源码 —— Agent 自定 —— arch.md §2。
- **D9 基线文档不改**：`arch.md`、`prod.md` 里关于注销对接的文字留给批 2（它才保存个人数据）—— Agent 自定。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2 绿灯与契约检查 | `make check`、`make e2e`；生成物随接口更新 | 否 |
| arch.md §3 分层与依赖 | router 只解析与鉴权，执行在 core 服务函数；core 不依赖 content；无 SQL | 否 |
| arch.md §3 接口约定 | `/api/v1/` 前缀；错误为 problem+json | 否 |
| arch.md §4 编码与日志 | 不记令牌与账号编号；不吞异常 | 否 |
| arch.md §5 测试分层 | 单元测校验器，集成测接口（真实 PostgreSQL），e2e 测经站点 | 否 |
| arch.md §7 令牌与安全 | RS256 + JWKS；不读 Cookie；不入库 | 否 |
| prod BR-8 / BR-9 | 接收注销通知；不存任何账号数据 | 否 |
| prod AC-2 | 无令牌与不合格令牌均 401 | 否 |
| prod AC-3 | 公钥取不到 503，登录服务重试 | 否 |
| prod AC-1、AC-4、AC-5、AC-6 | 不适用：不展示内容、无成本功能、不保存个人数据、无页面 | — |

## Risks / Trade-offs

- [登录服务把 2xx 当送达、不重发] → 批 2 上线前收到的通知会被确认且丢弃；那时博客没有读者数据，无可删。批 2 上线前后短时间内注销的账号，其访问令牌最长还有约 15 分钟有效，由批 2 决定是否需要处理。
- [作者账号注销] → 文章是作者内容，本 PR 不处理（多作者第 5 批）。
- [公开接口被灌请求] → 只做一次验签；公钥拉取受 30 秒限频。垃圾 `kid` 会占用这 30 秒，换钥后的新公钥最多晚 30 秒生效，期间 401，登录服务重试。
- [以后的清理处理抛错] → 现有的 500 处理会记异常堆栈；批 2 登记时要保证异常信息不含账号编号。

## 给登记清理处理的后续批次（verify 的 W1、W2、S1）

- **回滚会静默丢通知**：批 2 上线后，回滚到本 PR 的镜像（或它滚动发布期间的旧任务）清理列表是空的，仍答 204，登录服务当作送达、不再重发。`add-post-interactions` design 里「回滚后返回 404、继续重试」的说法在本 PR 上线后不再成立；批 2 要改正它，并写明漏删怎么处理：登录服务**无法重发通知**（博客返回 2xx 即删除、不记是谁），漏删只能人工对照：博客库里有而登录库 `users` 表没有的账号编号；**此办法未演练**。（2026-12-31 订正：原文「漏掉的通知怎么补」像是通知可以补发；任务书「补充要求六」）
- **数据库错误会把账号编号带进日志**：`hide_parameters` 盖不住 PostgreSQL 的 DETAIL（如 `Key (user_id)=(…) already exists`）。重复通知写 `deleted_accounts` 要用 `ON CONFLICT DO NOTHING`，并测重复通知与日志内容。
- **清理处理不得自己提交，且要能重复执行**：现有不少 service 方法自带提交；对象存储删除与内存改动不会随事务回滚。

## Migration Plan

无数据迁移。本 PR 先合并上线，登录服务之后再把博客加进通知名单。回滚：回到上一个镜像，登录服务收到 404 后继续重试。

## Test Strategy

| Scenario | 层 |
|---|---|
| 合格通知经站点地址送达 | e2e |
| 同一通知重复到达 | 集成 |
| 伪造或不合格的令牌、拿访问令牌冒充 | 单元 + 集成（e2e 抽两例） |
| 连续的未知密钥编号、公钥取不到 | 集成 |
| 全部成功、一项失败 | 集成（真实 PostgreSQL） |
| 接受后数据库与日志、拒绝后的日志 | 集成 |

## Open Questions

无
