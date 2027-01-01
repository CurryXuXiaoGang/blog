# Design

## Context

点赞、收藏与取消现在是 `PUT`/`DELETE /api/v1/me/posts/{slug}/like`、`…/favorite`，没有正文；下线记录的取消是 `DELETE /api/v1/me/offline-reactions/like`、`…/favorite`，时间在查询参数里。负载均衡日志含完整网址（含查询参数）、IP 与状态码，不含请求头与正文。声明长度超过 16384 字节的请求由共用中间件先回 413，不看是谁；其余带正文的写请求由 `ReaderRoute` 统一接收：先认人，再收正文（同一上限、15 秒），再占写名额。

## Goals / Non-Goals

**Goals:** 这些请求的网址固定；其余行为不变。
**Non-Goals:** 不改读状态接口、按钮样子、提示文字、限额数值。

## Decisions

- **D1 `POST /api/v1/me/reactions`，正文 `{slug, kind: "like"|"favorite", on: true|false}`，返回 `{liked, favorited}`** —— 备选：每种操作一个网址（4 个，日志仍看得出是点赞还是收藏）。—— 一个接口顶四个；`on` 是要达到的状态，重复发送结果不变，页面的重试逻辑照旧。—— Agent 自定 —— arch.md §3 接口约定。
- **D2 `POST /api/v1/me/offline-reactions/cancel`，正文 `{kind, reactedAt}`，204** —— 备选：并进 D1（两种正文、两种响应混在一起）；时间留在网址里（操作时间能和日志里当时那一行对上，等于指出是哪一条）。—— Agent 自定 —— 同上。
- **D3 正文校验**：多出的字段拒绝；`on` 只收布尔；`reactedAt` 只收带时区的时间文字，数字不收；都回 400。`slug` 是任意文字，查不到一律 404，与原来网址里写任意内容相同，不另设长度错误；整个正文受现有 16384 字节上限，超过回 413。—— Agent 自定 —— arch.md §3。
- **D4 读状态的 `GET /api/v1/me/posts/{slug}` 不改** —— 备选：改成 `POST`。—— 已登录读者打开文章就发，与是否点赞无关，同一行日志旁边就是文章页自己的网址；未登录者点按钮时也会发，但得到 401，说明没有点成。改成 `POST` 会让每次打开文章都去占全站共 4 个的写名额、计入每分钟写次数，挤掉真正的保存。—— Agent 自定 —— arch.md §3 用量。
- **D5 带了正文，就按已有规则也占一个「接收正文」的名额（每账号 3、合计 16）** —— 备选：给它开例外（放宽现有限制）。—— 只有同一账号同时还有 3 个没传完的保存时才碰得到，得到现有的「操作太频繁」与 5 秒。—— Agent 自定 —— update-guest-limits D18。
- **D6 旧路由直接删除，不做跳转或兼容** —— 开关从未打开，没有人用过。—— 人确认（任务书）。
- **D7 「列出全部接口」的测试写成逐条列全，不用「至少几个」** —— 接口变少后原来的下限 8 不成立；改成完整清单比调低数字更严。点赞收藏的四种操作网址相同，对照各出口响应的测试把正文也算进键里，免得互相覆盖。—— Agent 自定 —— 任务书「不放宽比法」。
- **D8 声明长度超过 16384 字节的请求沿用共用中间件，先回 413，不看是谁** —— 备选：绕开中间件（放宽全站共用的检查，不采用）。—— 没声明长度的分块请求由 `ReaderRoute` 认人之后边收边数，超过同一上限才回 413。另：坏 JSON 在计每分钟次数之前就回 400，不计次数。—— Agent 自定（G1 之后补记，规格那一句随之改准）—— arch.md §3。
- **D9 端到端的写法**：记下的请求网址不做任何过滤；走查用例在第一次点击前先等页面自己的阅读量请求（网址含别名）发完；新用例各用单独的账号，不占原有账号的限额；两个用例文件共用的帮手放在 `apps/web/e2e/reactions.ts`（计划清单外）。—— 备选：过滤掉阅读量请求（会漏掉真正的问题）。—— Agent 自定 —— arch.md §5。

## 批准

G1：协调者批准，2027-01-01，打开点赞收藏之前必须做。D1–D5、D7 为 Agent 自定，随规划一并通过。无基线偏离。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §3 分层、个人数据 | router 只解析正文；service 与 repository 不变，仍按 `user_id` 读写 | 否 |
| arch.md §3 接口约定 | problem+json；`/me` 响应不可共享缓存；破坏性变更的迁移见下 | 否 |
| arch.md §4、prod.md BR-9 日志与网址 | 网址与日志不含文章、账号编号；不记正文 | 否 |
| arch.md §5 测试分层 | 见 Test Strategy；数据库不 mock | 否 |
| arch.md §6 首屏 ≤ 150 KB | 改前改后各量一次，不增加 | 否 |
| arch.md §7 隔离与来源检查 | 沿用 `ReaderRoute`；先认人再看正文（声明长度超限的先回 413，见 D8） | 否 |
| prod.md AC-2 | 401、403、404 各有场景 | 否 |
| prod.md AC-1、AC-5、AC-6 | 公开内容、导出与删除、列表的行为不变，原有场景仍在 | 否 |
| prod.md BR-13、AC-7 中英文一起做（PR 48，规划之后合入） | 没有新增或改动文字；中文、英文界面各有一条场景与端到端用例 | 否 |
| docs/baseline/design.md | 界面不变；中英文、深浅色、390、1280、320 宽各看一遍 | 否 |

## Risks / Trade-offs

- [负载均衡日志里，同一 IP 打开某篇文章后紧接着有一行固定网址的点赞收藏请求，仍能按先后猜是哪一篇] → 本次只去掉直接写明的部分；完全去掉要改负载均衡日志本身，不在范围内，报告里写明。
- [发布时已打开的旧页面会得到 404] → 开关关着，没有人看得到按钮。

## Migration Plan

前后端同一次发布，旧网址随之 404，无兼容期。回滚即回退代码，无数据变化。

| 操作 | 原来 | 现在 |
|---|---|---|
| 点赞 / 取消 | `PUT` / `DELETE /api/v1/me/posts/{slug}/like` | `POST /api/v1/me/reactions` |
| 收藏 / 取消 | `PUT` / `DELETE /api/v1/me/posts/{slug}/favorite` | 同上 |
| 取消下线文章上的点赞 | `DELETE /api/v1/me/offline-reactions/like?reacted_at=…` | `POST /api/v1/me/offline-reactions/cancel` |
| 取消下线文章上的收藏 | `DELETE /api/v1/me/offline-reactions/favorite?reacted_at=…` | 同上 |

## Test Strategy

- 后端集成：`test_reactions.py`（正文校验、404、413、旧网址、401 与 403 先于正文、开关、限额）、`test_credential_privacy.py`（真实服务的日志）、`test_request_bodies.py`（接收名额）、`test_reader_erasure.py` 与 `test_review_privacy.py`（接口清单与出口对照）。
- 前端组件（Vitest）：三个组件发出的正文，原有用例逐条保留。
- 端到端：`post-reactions.spec.ts` 中英文各走一遍并记下全部网址，「我的」页翻页、取消、导出、删除的网址；`reader-data.spec.ts` 随之更新；首屏体积由 `post-quality.spec.ts` 量。

## Open Questions

无
