# Design

<!-- 这是 change 级的技术设计，不是项目设计基线 docs/baseline/design.md。 -->

## Context

现状、目标与跨批共用的决定（D1–D3、D5、D6、D8、D9、D15、D17、D18、D20、D21）、限流上限表、「隐私政策要写的内容」、费用与冲突文件见 add-post-views 的 design.md（归档后在 openspec/changes/archive/ 下的同名目录）。

## 批准与上线门禁

**G1 批准**：主人 2026-12-31 对待办提问答复，互动功能「都照推荐做」（派单方转述）。Q1–Q4 按推荐定案，见「主人已决定」。其余标「Agent 自定」的条目仍是 Agent 定的，随规划一并通过；两处基线偏离（D1、D4）写在规划里，随 G1 记为批准。

本 change 由 add-post-interactions（提交 cdd0ec5 提案、31c5c46 批准）按批拆出，内容照搬移动。

**上线门禁（全部满足才合并）：批 0 已上线；批 0b（注销通知同时发给博客）已上线。** 合并到 `main` 即发布，新版隐私政策上线前本分支不得合并。

## 补充要求（派单方，2026-12-31）

- **D31 默认关闭**：点赞、收藏与阅读量一样，隐私政策 V3.7 上线前不能对读者打开；默认关、线上模板不设、打开要主人同意 —— 人确认（派单方要求，任务书「补充要求」，2026-12-31）。本批用一个后端配置项 `REACTIONS_ENABLED`（默认 `false`）管点赞与收藏；导出、删除与注销清理不受它控制（读者行使权利不应被关掉）—— 配置项划分：Agent 自定。
- **D32 注销通知接收接口不在本批建**：由 `add-account-events` 单独做（地址 `/api/v1/internal/account-events`、受众 `blog-events`、令牌 5 分钟）。本批只在已有接口上登记读者数据清理，并加 `deleted_accounts` 表、挡旧令牌、每日清理。D14 里接口本身的内容、D26 的「按自己建来写」作废 —— 人确认（派单方要求，任务书「补充要求」，2026-12-31）。本批开工前它必须已合并。
- 「伪造或过期的通知」等接口场景由 `add-account-events` 实现，本批只跑一遍确认。

## 与多作者现状的核对

2026-12-31 只读核对 `plan-multi-author`：已批准提交 33367bf（较拆分前对齐的 56ae2b9 只多「批准记录」一节），只批了第 1 批 `add-post-ownership`，尚未实施完、未进 main。

对本批的影响：

- **D25** 它的第 1 批新增 `app/core/writers/` 并改写 arch.md §7 的作者判定行；本批改「只有 /api/v1/admin/ 读它」那一行时基于当时最新的文件 —— Agent 自定。
- **D26** 注销通知接口与读者鉴权仍是「谁先实施谁建」；它的第 4、5 批未批准，本批按自己建来写 —— Agent 自定。

## Decisions

全部为 Agent 自定，除注明「任务书要求」或「人确认」者。

- **D4 读者鉴权单独一套**：`/api/v1/me/` 前缀读 `cx_access`，不要求两步验证；写请求要求 `Origin` 等于本站；响应 `private, no-store`；请求体上限 16 KB。公开接口照旧不读 Cookie —— 备选：所有接口读 Cookie 做个性化 —— 公开页面与接口保持与登录无关 —— Agent 自定 —— **偏离基线：arch.md §7「只有 /api/v1/admin/ 读它」**，批 2 同一 PR 改该行。
- **D7 昵称存一份快照**：每次 `/me` 请求时若令牌里的修改次数 ≥ 已存值就更新 —— 备选：评论各存各的昵称（改名后旧评论不变）；向登录服务查（它没有这个接口）—— Agent 自定。昵称不唯一，冒充靠「作者」标记（按账号编号判断）区分。
- **D13 删除与注销**：自己删和审核删都是真删行；有回复时留 `status=deleted`、清空正文与 `user_id` 的占位。注销删全部读者数据含封禁记录；`deleted_accounts` 留 1 天挡住还没过期的令牌，后端进程每天清理一次。读者自助「删除我的数据」保留封禁记录（否则删一下就解封）—— Agent 自定 —— BR-8。
- **D14 注销通知接口** `POST /api/v1/internal/account-events`，`Authorization: Bearer <事件令牌>`，验 RS256（同一套 JWKS）、签发方、受众 `blog-events`、类型 `account.deleted`、有效期；成功 204，幂等 —— 备选：博客定期向登录服务查账号是否还在（没有该接口，且要服务端凭据）；只靠读者自助删除（不满足 BR-8 的 30 天）—— 与「我的秘书」同一机制。需要登录服务改动，见下一节 —— Agent 自定；同意改登录服务是 Q4，人确认。
- **D16 `/me` 页入口只在文章页互动区**（「我的收藏」），不加进页眉和页脚 —— 页眉要与 curryxu.com 一致（docs/baseline/design.md §5），页脚正被第三期改 —— Agent 自定。
- **D27 `reader-data` 与 `integration-curryxu` 的要求原文照搬**，其中涉及评论与举报的句子和场景到第 3 批才能证明；本批只证明点赞与收藏部分，第 3 批 Task 12 补齐 —— Agent 自定。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §1 技术栈 | 现有栈，零新依赖 | 否 |
| arch §2 绿灯 | 每批 `make check`、`make e2e` | 否 |
| arch §3 分层与目录 | `content/interactions` 内 router → service → repository；`features/` 按能力 | 否 |
| arch §3 个人数据强制规则 | 读者表有 `user_id` 与索引；读者侧查询都带 `user_id`；导出与注销登记并带测试 | **偏离**：公开评论列表、计数与审核队列按文章查询、不带 `user_id`（公开与审核正是功能本身） |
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

