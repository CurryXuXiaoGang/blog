# Design

## Context

原规划是 `add-blog-admin` 的一部分（提交 `6c7f81de`），2027-01-02 拆出（协调者决定）。主人同意的是后台三栏和能停掉某个人；下面各条取舍主人没有单独看过。

**实施次序**：原定等 `add-blog-admin` 归档、`add-open-writing` 合入 main 之后再做；2027-01-02 改为先叠在两者的分支上写，它们合入后再合一次 main（协调者决定）。停写的表、函数归 `add-open-writing`（`stop_writing`、`resume_writing`、`writing_stops`）；锁按 D10 改了一处。

## Goals / Non-Goals

**Goals:** 出了事能马上停掉一个人；停错了能恢复，退出了的也能。
**Non-Goals:** 改停写本身的效果；总开关按钮；在后台看别人的草稿。

## Decisions

- **D1 请求网址不带对象**：停写 `{profileId}`、恢复 `{stoppedAt}` 放请求正文 —— 备选：`6c7f81de` 的 `/writers/{profileId}/stop`，访问日志会记下停了谁 —— 协调者决定（本次要求）。
- **D2 恢复只有一个接口，按停写时间认**：停写时间全表唯一（`add-open-writing` D5），在名单里和已退出的同一条路 —— 备选：原规划分两个接口 —— Agent 自定。有资料的人在页面上仍显示笔名。
- **D3 人数和上限随作者列表一起返回**，不加进 `GET /api/v1/admin/site` —— 只有这一栏用 —— Agent 自定。
- **D4 作者列表分页**（arch §3：默认 10，最大 50），和停写后退出的人是同一个列表、同一个 `page`：先列还在名单上的（按开始时间从早到晚），接着列停写后退出的（按停写时间从早到晚）—— 协调者决定，2027-01-02（复查 W1）。响应里两种都在 `items`，退出的那种除 `stoppedAt` 外都是 null；`total` 数两种（分页用），`listed` 只数名单上的（「现在 N 人」用）—— Agent 自定。
- **D5 名单里有、没有资料行的**（手工加的）：写「未署名」，不给停写按钮；没有资料本来就写不了 —— Agent 自定。
- **D6 停写与恢复都弹确认框**，写明后果：对方马上不能保存、提交、上传；已公开的文章和已提交的审核不变 —— design §6 二次确认，文字 Agent 自定。
- **D7 等锁最多 5 秒，回 429，什么都不改**，按卡在哪把锁上分三种：账号锁（退出、注销等在用）`writer_leaving`，沿用现有句子；停写时写入队列（作者手上还有没做完的写入）`writer_busy`「还没有停掉：这位作者有操作没做完，请稍后再试」/ “Not stopped yet: this author still has something in progress. Try again in a moment.”；其他锁 `review_busy`「有别的操作正在处理，请稍后再试」，页面写「没有停掉」或「没有恢复成功」。分不清时不猜。页面上失败一律保持原状态，按钮能再点 —— 协调者决定，2027-01-02；`writer_busy` 的文字在主人看过之前算草稿。账号锁在读者自己的点赞、收藏时也会短暂持有，那时答 `writer_leaving` 可能不确切，只在这类请求卡住 5 秒以上时出现 —— Agent 自定。
- **D8 日志** `site_admin action=stop_writing|resume_writing [id=<资料编号>]` —— 协调者决定（记日志、内容限制）。
- **D9 被停写的人的文章照常能下线**：下线走 `lock_member`，不看停写，只补测试 —— 协调者决定。
- **D10 停写单独排队**：停写不再独占名单行，改拿自己的一把锁（`lock_stops`，按账号）；写请求在名单行之后共享它。站长通过或退回也在名单行之后排这个队，等不到答 `review_busy`；在名单行上等不到（只有退出、注销独占它）仍答 `writer_leaving`。两种情况由「等哪一把锁超时」分清，不用事后打听 —— 备选：超时后再试探有没有停写在进行（试探时它可能已经结束，会猜错）；把提示改成两种都说得通的一句（主规格要求分开）—— Agent 自定。改了 `add-open-writing` D8 的一处：停写对名单行不加锁；账号锁仍先拿，退出和注销被它挡住，所以名单行在停写期间不会消失。锁次序：账号锁 → 名单行 → 停写队列 → 内容。
- **D11 实施由接手的 worker 自己做，不派实施子代理** —— 协调者决定。
- **D12 停写时资料编号查不到账号、账号不在名单里，都答 404「作者不存在」**：用已登记的句子，页面只看状态码 —— Agent 自定。
- **D13 页面上的几处**：handle 只写成文字、不做链接；名单外的那一段标题写「停写后退出的」，每行只有停写时间；停写时间精确到秒（`lib/dates.ts` 的 `formatDateTimeSeconds`，与写作页停写提示的格式相同），两人同一分钟被停也分得开；页面文字除 D7 的三句外也都由 Agent 写 —— Agent 自定。
- **D15 停写、恢复没有得到明确回答（断网、超时、5xx）时先重读名单再说结果**：已是想要的样子就照成功说，否则说没有办成；名单读不出来照失败说，原列表保留。429、404 照旧 —— 协调者决定，2027-01-02（复查 S2）。停写看这一页里那个人有没有停写时间；恢复看那一行；已退出的人恢复后行会消失，所以要读到的范围盖住它原来的位置才算数（原是本页第一个时再读上一页），盖不住按没有办成说，再点一次会答已经恢复过 —— Agent 自定。
- **D14 规格增量按当时的主规格重抄**：`add-blog-admin` 归档后，MODIFIED 的条目保留原有全部场景，只改本次要改的句子 —— 协调者决定（重抄）。

**接口**（都用 `app.core.admin.OwnerRoute`）

| 接口 | 结果 |
|---|---|
| `GET /api/v1/admin/site/writers?page=&page_size=` | `{items: [{profileId, name, handle, since, posts, stoppedAt}], page, pageSize, total, listed, limit}`；`profileId`、`name`、`handle` 可为 null，`stoppedAt` 没停写时为 null；停写后退出的人只有 `stoppedAt` |
| `POST /api/v1/admin/site/writers/stop`，`{profileId}` | `{stoppedAt}`；已停写返回原时间；不在名单 404 `not_found` |
| `POST /api/v1/admin/site/writers/resume`，`{stoppedAt}` | 204；没有这个时间的记录 404 `not_found` |

**地址**：`/write/admin/authors`。

**锁的次序**见 D10。恢复时服务先拿账号锁，再查资料编号（记日志用），这样退出不会插在两步之间。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §2、§5 | 权限与并发连真实 PostgreSQL | 否 |
| arch §3 分层 | `content/site_admin/` 调 `core/writers`；网页在 `features/blog-admin/` | 否 |
| arch §3 个人数据按 `user_id` 过滤 | 作者列表看所有人 | **偏离**：同 `add-blog-admin`，后台就是看所有人 |
| arch §3 列表分页 | D4 | 否 |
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

- [作者的传图卡住时停写会失败] → 停写每次最多等 5 秒。传图拿到作者的锁之后最慢的一步是一次存储调用：连接 3 秒、读 10 秒、最多 2 次，约 30 秒（收请求体的 60 秒时限在拿锁之前）。停写等着的时候，这位作者新来的写入排在它后面，所以反复点「停写」能在这次传图结束时停掉；两次点击之间对方再开始一次卡住的传图，要再点。未改传图。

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
