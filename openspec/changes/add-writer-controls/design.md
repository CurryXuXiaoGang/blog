# Design

## Context

原规划是 `add-blog-admin` 的一部分（提交 `6c7f81de`），2027-01-02 拆出（协调者决定）。主人同意的是后台三栏和能停掉某个人；下面各条取舍主人没有单独看过。

**实施前置**：`add-blog-admin` 已归档、`add-open-writing` 已合入 main。停写的表、函数和锁归 `add-open-writing`（`stop_writing`、`resume_writing`、`writing_stops`）；开工时先按合入后的代码核对签名与锁。

## Goals / Non-Goals

**Goals:** 出了事能马上停掉一个人；停错了能恢复，退出了的也能。
**Non-Goals:** 改停写本身的效果；总开关按钮；在后台看别人的草稿。

## Decisions

- **D1 请求网址不带对象**：停写 `{profileId}`、恢复 `{stoppedAt}` 放请求正文 —— 备选：`6c7f81de` 的 `/writers/{profileId}/stop`，访问日志会记下停了谁 —— 协调者决定（本次要求）。
- **D2 恢复只有一个接口，按停写时间认**：停写时间全表唯一（`add-open-writing` D5），在名单里和已退出的同一条路 —— 备选：原规划分两个接口 —— Agent 自定。有资料的人在页面上仍显示笔名。
- **D3 人数和上限随作者列表一起返回**，不加进 `GET /api/v1/admin/site` —— 只有这一栏用 —— Agent 自定。
- **D4 作者列表分页**（arch §3：默认 10，最大 50），按开始时间从早到晚；「已退出」整份返回：只有站长停过的人才会进来，数量很小 —— Agent 自定。
- **D5 名单里有、没有资料行的**（手工加的）：写「未署名」，不给停写按钮；没有资料本来就写不了 —— Agent 自定。
- **D6 停写与恢复都弹确认框**，写明后果：对方马上不能保存、提交、上传；已公开的文章和已提交的审核不变 —— design §6 二次确认，文字 Agent 自定。
- **D7 等锁最多 5 秒**，回 429 `writer_leaving`，沿用现有句子 —— Agent 自定。
- **D8 日志** `site_admin action=stop_writing|resume_writing [id=<资料编号>]` —— 协调者决定（记日志、内容限制）。
- **D9 被停写的人的文章照常能下线**：下线走 `lock_member`，不看停写，只补测试 —— 协调者决定。

**接口**（都用 `app.core.admin.OwnerRoute`）

| 接口 | 结果 |
|---|---|
| `GET /api/v1/admin/site/writers?page=&page_size=` | `{items: [{profileId, name, handle, since, posts, stoppedAt}], page, pageSize, total, limit, left: [{stoppedAt}]}`；`profileId`、`name`、`handle` 可为 null，`stoppedAt` 没停写时为 null |
| `POST /api/v1/admin/site/writers/stop`，`{profileId}` | `{stoppedAt}`；已停写返回原时间；不在名单 404 `not_found` |
| `POST /api/v1/admin/site/writers/resume`，`{stoppedAt}` | 204；没有这个时间的记录 404 `not_found` |

**地址**：`/write/admin/authors`。

**锁的次序**沿用 `add-open-writing` D8。若合入的 `resume_writing` 自己不拿账号锁，由本 change 的服务先拿。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §2、§5 | 权限与并发连真实 PostgreSQL | 否 |
| arch §3 分层 | `content/site_admin/` 调 `core/writers`；网页在 `features/blog-admin/` | 否 |
| arch §3 个人数据按 `user_id` 过滤 | 作者列表看所有人 | **偏离**：同 `add-blog-admin`，后台就是看所有人 |
| arch §3 列表分页 | D4 | **偏离**：「已退出」不分页 |
| arch §3 受保护页面、§7 | 沿用 `add-blog-admin` 的代理判断与 `OwnerRoute` | 否 |
| arch §4 日志 | D8 | 否 |
| design §5–§8 | 二次确认、状态带文字、焦点、320px、44×44 | 否 |
| prod BR-6、BR-7、BR-9 | 响应、页面、日志没有账号编号和邮箱 | 否 |
| prod BR-13 / AC-7 | 中英文两条场景 | 否 |
| prod §3 | 能力地图 `blog-admin` 一行补停写 | 否 |

## Risks / Trade-offs

- [停错人] → 能恢复；确认框写笔名。
- [`add-open-writing` 合入时接口与本规划不同] → 开工先核对，以代码为准，回来改本规划。
- [`add-profile-review-admin` 也改「后台的栏目」这一条] → 后归档的一个先按当时的主规格重抄，把两边的内容并起来。

## Migration Plan

无迁移。回滚后后台少一栏，停写记录留着，仍然生效。

## Test Strategy

| Scenario | 层 |
|---|---|
| 停写与恢复、退出与注销、并发、权限、日志、下线被停写的人的文章 | 后端集成 |
| 作者一栏、确认框、空与失败、中英文 | Vitest |
| 停掉后对方保存被拒、恢复后能存；320px、键盘、axe；别人打开是 404 | Playwright |

## Open Questions

无。
