# Design

## Context
登录服务的公钥校验已有（`core/auth.TokenVerifier`，访问令牌与注销通知）。站点把 `/api/v1/*` 转给后端，不用改转发。阅读量按篇在 `post_view_counts`，按天在 `site_view_days`。投稿审核还没进 main。

## Goals / Non-Goals
**Goals:** 约定 2.5 的三个接口与 0.3 的认证。
**Non-Goals:** 约定 1.3；页面；限流；新表。

## Decisions
- **D1 认证放 `core`：`TokenVerifier.verify_owner_query` 加一个在读请求体之前执行的路由守卫** —— 备选：依赖注入（请求体有错时会先回 400，暴露接口形状）—— 来源：Agent 自定 —— 依据：arch.md §3、§7。
- **D2 接口放 `content/owner_stats/`（router、service、repositories、schemas）** —— 备选：散到各模块 —— 一处即可审查给站长看了什么 —— 来源：Agent 自定 —— 依据：arch.md §3。
- **D3 顺序是令牌、站长、开关** —— 备选：先看开关（陌生人能知道开关状态）—— 来源：Agent 自定。
- **D4 响应头沿用私有接口的 `private, no-store`** —— 来源：Agent 自定 —— 依据：约定 0.3。
- **D5 还没有每天记录时 `since` 为 `null`，累计排行照给** —— 备选：取当天 —— 调用方（curryxu 主页）定的口径 —— 来源：人确认（协调者补充 1，2027-01-01）。
- **D6 `topPosts` 只列读过的公开文章** —— 备选：用 0 次的补满 5 篇 —— 来源：Agent 自定。
- **D7 `penName` 取作者资料里的笔名，不看 `author_profiles_enabled`** —— 备选：开关关时给 `null` —— 这是给站长看的，政策写明给站长看笔名 —— 来源：Agent 自定。
- **D8 `likesAndFavorites` 数全部记录，含已下线文章的** —— 约定写「记录数」—— 来源：Agent 自定。
- **D9 `pending` 固定空数组** —— `add-post-review` 未合并；它和本 change 后合并的一方接上 `post_reviews` 的 `submitted_at` —— 来源：Agent 自定。
- **D10 新能力 `owner-stats`，在 prod.md §3 能力地图加一行** —— 依据：prod.md §3 维护规则 —— 来源：Agent 自定。
- **D11 偏离基线：prod.md §4 BR-7** —— 站长能看到某账号的点赞与收藏合计条数，不是产生数据的那个功能 —— 主人同意的总后台约定 2.5，隐私政策 V3.12 已写明 —— 来源：人确认；本次规划与归档的批准按主人授权，协调者决定。

- **D12 403 用英文 `Not the site owner`、code `not_owner`** —— 这个接口没有页面，调用方只看状态码 —— 来源：Agent 自定。
- **D13 超过 1 MB 的请求体在认证之前回 413** —— 沿用私有接口的做法，不读进内存 —— 来源：Agent 自定。
- **D14 账号编号等于写作者离开后的占位标记时，文章、笔名、时间按没有处理** —— 标记不是任何账号 —— 来源：Agent 自定。
- **D15 `since` 早于所选范围时仍返回最早记录日期，`daily` 只含范围内的天** —— 约定「每天总数开始记的日期」—— 来源：Agent 自定。

## Baseline Compliance
| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §3 分层与依赖 | content 只依赖 core；SQL 只在 repositories；查询都带账号编号 | 否 |
| arch.md §3 接口约定 | problem+json；OpenAPI 与客户端重新生成 | 否 |
| arch.md §4 | 参数化查询、不记请求体与令牌 | 否 |
| arch.md §5 | 真实 PostgreSQL 的集成测试，含拒绝与隔离 | 否 |
| arch.md §7 | 不读 Cookie；只认专用受众的令牌 | 否 |
| prod.md BR-7 | 只给合计条数 | 是，见 D11 |
| prod.md BR-9 | 账号编号只在请求体与响应体，不进网址与日志 | 否 |
| prod.md §8 | AC-1、AC-2、AC-3（503）有场景；无成本功能、无新个人数据、无页面 | 否 |

## Risks / Trade-offs
- [开关中途关过，那几天显示 0 而不是未知] → 接受，约定没有区分。
- [查询令牌被截获] → 60 秒过期，只读。

## Migration Plan
无迁移。只新增接口。

## Test Strategy
全部 Scenario 由后端集成测试 `tests/integration/test_owner_stats.py` 证明。

## Open Questions
无
