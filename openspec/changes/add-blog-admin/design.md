# Design

<!-- change 级技术设计，不是 docs/baseline/design.md。 -->

## Context

主人 2027-01-01 的原话、批准依据与各块先后见 `openspec/changes/add-post-review/design.md`；三栏、审核页、两个按钮、别人看到「页面不存在」都在主人看过的样图里。

**实施前置**：第一段要 `add-post-review`、`update-guest-post-display`（已合入）；第二段另要 `add-open-writing`、`add-profile-review`（协调者决定分两段，2027-01-02）。

主人 2027-01-02 凌晨的原话：「有什么事情你们就先按照你们自己的推荐往下做，要快一点！能并行的就并行！晚上不要等我，自己合并，部署，归档，清理。」

## Goals / Non-Goals

**Goals:** 站长在一个地方处理完所有事；别人感觉不到它存在；看陌生人的内容不伤到站长。
**Non-Goals:** 编辑别人的文章；实时刷新。

## Decisions

- **D1 页面的 404 由站点代理（`src/proxy.ts`）决定**：打开 `/write/admin…` 时把 `cx_access` 转给 `GET /api/v1/admin/site`，200 或 403 mfa_required 放行，其余一律回不存在页，包括后端连不上和登录服务故障（回 503 会让带着登录的别人看出这里有东西；站长此时也看到 404，原因记在站点日志里）—— 备选：页面先出来再由浏览器隐藏（状态码是 200，别人知道有这个页面）—— 人确认（看到的和不存在的网址一样），做法 Agent 自定 —— arch §3「受保护页面的权限检查在服务端做」。
- **D2 登录过期时靠不存在页自己续期一次**：所有不存在页都带同一段小脚本，只在地址以 `/write/admin` 开头时动作：用现有接口客户端问一次 `GET /api/v1/admin/site`（遇 401 它自己续期一次），只有回 200 或 mfa_required 才重新打开页面，并记一次标记防止反复；别人的页面不会重新载入 —— 备选：过期时单独给一个页面（别人也会看到，等于告诉他有后台）—— Agent 自定。
- **D3 看陌生人的内容，四道防线**：① 正文走和公开页同一套消毒与 `guest` 规则，标题、标签、原因、原文都当纯文字；② 外站图片只显示成链接，链接新标签打开、`noopener noreferrer`；③ 后台页面的 CSP 由代理在放行时加到响应上，不写进 `next.config.ts`：那里的响应头按请求地址加、先于代理执行（Next 文档「Execution order」），404 也会带上，等于告诉别人有后台。取值为 `frame-ancestors 'none'; img-src 'self'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'self'`，就算消毒漏了一处也不会自动连外站；④ 写操作都要本站 Origin —— `script-src` 不加：Next 的内联脚本要逐次发号，改动大，列为风险 —— Agent 自定 —— BR-5。
- **D4 下线别人的文章沿用审核记录**：状态改 `unpublished`，审核记录写成 `returned` 加原因 —— 备选：单独的下线表 —— 作者看到的和「需要修改」一样，再公开反正都要审核 —— 协调者决定（下线时一起撤回等待审核的修改），沿用记录 Agent 自定。从没提交过的文章，`submitted_at` 记下线时间。
- **D5 匿名保留的文章单独走一条锁**：没有名单行，不能用 `hold_membership`；下线不留原因，能恢复公开 —— 否则误下线无法挽回 —— Agent 自定。归属标记为 `removed` 的一律不列、不能动。下线别人的文章时名单行刚好没了，就重读一次归属：变成匿名的改走这条路，已删除的回 404 —— 站长点了下线，结果就不能还公开着。
- **D6 停写后退出的人用停写时间认**；有资料的人用资料编号 —— 协调者决定。
- **D7 操作日志**：`logger.info("site_admin action=%s id=%s")`，动作为 `take_down`、`restore`、`stop_writing`、`resume_writing` —— 协调者决定（停写、恢复、下线记日志）。没有告警依赖这一行。
- **D8 待审核的数字只在站长打开写作页和后台时读，不轮询** —— Agent 自定。
- **D9 通过前弹确认框** —— docs/baseline/design.md §6「后台发布 / 下线要二次确认」。

- **D10 第一段用现有的锁**（协调者决定用现有的 `hold_membership`，`by_owner=True` 由 `add-open-writing` 加）。实现上调用它里面的 `lock_member`（同一把账号锁、同一行名单行），但不因为名单上没有这个人而拒绝：手工从名单删掉的账号，公开的文章站长也得能下线；归属在锁内读工作稿时再认一次 —— Agent 自定。**合上 `add-open-writing` 以后**：被停写的人的文章站长也要能下线，补一条测试。 协调者决定（看过第一段服务端后同意，2027-01-02）。
- **D11 下线和恢复等锁最多 5 秒**，回 429 `writer_leaving` 或 `review_busy`，和通过、退回一样 —— Agent 自定。 协调者决定（看过第一段服务端后同意，2027-01-02）。
- **D12 总后台的待办**（协调者决定加接口）：和「待审核」同一个查询，最多 50 条；没有资料的笔名写「未署名」；不给账号编号、邮箱、正文、摘要、简介，不带 `commentsTotal`；`profiles`、`profilesTotal` 第一段固定空数组和 0。
- **D13 审核详情的 `changed`**（协调者决定加字段）：由服务端拿提交内容和 `posts` 行、当前地址比，取值 `title`、`summary`、`slug`、`tags`、`language`、`bodyMarkdown`；从没公开过的是空数组，下线的照样比 —— 取值的名字 Agent 自定。
- **D14 字段与报错**（Agent 自定；API 的中文句子登记在页面的 `serverReasons.json`，第一段不加新句子）：
  - 文章列表可带 `page_size`（1 到 50，默认 10），每条 `{id, title, penName, author, status, publishedAt, publicUrl}`。`author` 是 `owner`（不用写原因）、`writer`（要写）、`anonymous`（不用写、能恢复）；`penName` 可能是 null；`publicUrl` 只有公开着的有。
  - 下线：请求体 `{reason?}`（没有原因也要发 `{}`）；原因缺、超长或有不允许的字符是 400，`errors[].field` 为 `reason`；站长自己的与匿名的，给了原因也忽略。404 `not_found`（不存在、草稿、作者已删除）、409 `not_published`、429。
  - 恢复：404 `not_found`；409 `not_restorable`（不是匿名文章，或已经公开着）；429。
- **D15 没带登录的请求**（协调者决定）：`/api/v1/admin/site` 和审核接口一样，没有 `cx_access` 回 401，带什么别的头都一样（站长查询令牌也是）；登录了但不是站长的，回和不存在的接口一样的 404。下面「别人」指后者。
- **D16 下线与恢复的做法**（Agent 自定）：
  - 下线写成「需要修改」时换一个新的提交编号（开着的审核页得到「不在等待审核」），版本记作者之后看到的那个；原有审核记录的提交时间保留。
  - 别人的文章先查原因、再查状态：已下线又没写原因是 400，不是 409。
  - 恢复只锁工作稿，不加版本号。
- **D17 共用代码与比较**（Agent 自定）：原因清洗和 429 的两句话挪到共用处，通过、退回与下线同用一份；没有资料时的「未署名」订阅源和待办同用一个常量；`changed` 比的是公开后会显示的样子（短字段去首尾空白、标签整理过），凡公开过（有首次发布时间）都比。
- **D18 外部图片换成的链接写明是图片**（协调者决定，2027-01-02）：见 post-reading 增量。公开的文章页也跟着变；别人的文章现在一篇都还没有，读者看不到差别。

**锁的次序**沿用 `add-open-writing` D8：账号锁 → 名单行 → 工作稿 → 审核记录。

**接口**（`/api/v1/admin/site` 下的全部用 `app.core.admin.OwnerRoute`，别人得到的和不存在的接口相同）

| 接口 | 结果 |
|---|---|
| `GET /api/v1/admin/site` | 第一段 `{pendingPosts}`；第二段加 `pendingProfiles, writers, writersLimit` |
| `GET /api/v1/admin/site/posts?page=` | 公开过的文章，按首次发布从新到旧 |
| `POST /api/v1/admin/site/posts/{id}/unpublish`，`{reason?}` | 204 |
| `POST /api/v1/admin/site/posts/{id}/restore` | 204，只对匿名文章 |
| `GET /api/v1/admin/reviews/{id}`（已有） | 加 `changed`，见 D13 |
| `GET /api/v1/internal/owner/todo` | `{posts: [{id, title, penName, submittedAt, isUpdate}], postsTotal, profiles, profilesTotal}`，见 D12；用查询令牌的 `OwnerRoute`（`app.core.owner`），令牌不对 401 |
| `GET /api/v1/admin/site/writers`（第二段，下同） | `{items: [{profileId, name, handle, since, posts, stoppedAt}], left: [{stoppedAt}]}` |
| `POST /api/v1/admin/site/writers/{profileId}/stop`、`/resume` | `{stoppedAt}`、204 |
| `POST /api/v1/admin/site/left/resume`，`{stoppedAt}` | 204 |

**地址**：`/write/admin`（待审核）、`/write/admin/posts`、`/write/admin/authors`、`/write/admin/review?id=`。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §2、§5 | 整套由 GitHub 跑；权限与隔离连真实 PostgreSQL | 否 |
| prod BR-13 / AC-7 | 后台页面、确认框、下线与退回的原因提示、报错、浏览器标题、读屏文字、写作页入口、图片链接的前缀都有中英文两条场景；作者写的内容不翻译 | 否 |
| arch §3 分层 | 新目录 `content/site_admin/`；网页 `features/blog-admin/` | 否 |
| arch §3 个人数据 | 无新列 | **偏离**：站长的列表查询不带 `user_id`，后台就是看所有人 |
| arch §3 受保护页面 | D1 | 否 |
| arch §4 日志 | D7 | 否 |
| arch §6 首屏脚本 | 后台单独打包；不存在页多一小段 | 否，改前改后各量一次 |
| arch §7 | 站长仍要两步验证；令牌只转给本任务内的后端 | **偏离并改基线**：现文「只有 /api/v1/admin/ 与 /api/v1/me/ 读它」补上代理转交这一处 |
| docs/baseline/design.md §5–§8 | 二次确认、状态带文字、焦点、320px、44×44 | 否 |
| docs/baseline/prod.md BR-1 / AC-1 | 从提交到公开的端到端验收 | 否 |
| prod BR-5 | D3 | 否 |
| prod BR-6、BR-7 / AC-2 | D1；不显示邮箱、编号、草稿 | 否 |
| prod BR-9 | 日志只有内部编号 | 否 |
| prod AC-3、AC-6 | 失败可重试，空状态 | 否 |
| prod AC-4、AC-5、§3 | 无成本；无新个人数据；能力地图加 `blog-admin` | 否 |

## Risks / Trade-offs

- [不存在页的续期脚本只在后台地址下动作，懂技术的人从网络记录或公开源码能推断出后台] → 源码本来就公开；看不到任何内容，接受。代理多问一次后端带来的耗时差别同理。
- [消毒规则有漏洞] → D3 其余三道；没有 `script-src`，真漏了脚本仍会运行，靠现有消毒测试守住。
- [站长看完以后，链接指向的网页换了内容] → 防不住。
- [别人读开源代码知道后台地址] → 知道也只看到 404，真正的门在接口。

## Migration Plan

无迁移。回滚换镜像即可；回滚后没有后台，接口仍在。

## Test Strategy

| Scenario | 层 |
|---|---|
| 接口权限、列表不含草稿、下线、恢复、停写、日志、并发 | 后端集成 |
| 代理对各种身份和故障的回答、响应头 | Vitest（`proxy.test.ts`）；404 的状态、响应头与正文另在 Playwright 里和 /no-such-page 比 |
| 三栏、审核页、对话框、错误与空状态、中英文 | Vitest |
| 带脚本和外站图片的提交，记录全部请求 | Playwright |
| 通过的文章所有人都看得到（甲、乙、没登录、站长四个窗口） | Playwright |
| 320px、键盘、axe | Playwright |

## Open Questions

无。

## 规划评审与批准

2027-01-01 由没参与的新上下文只读评审两轮（`ae9298c4`、`4bd697f8`），都没有严重问题。两轮之间自己发现一处：CSP 写在 `next.config.ts` 会让别人从响应头看出后台，已改由代理放行时才加。第二轮的三条一般问题（结尾斜杠的次序、别人的页面多载入一次、下线与匿名退出同时到达）已改，改后没有再评审。

批准依据见 `openspec/changes/add-post-review/design.md` 的 Context：三栏、审核页、两个按钮、下线任何一篇、停掉某个人、别人看到「页面不存在」是主人同意的；标「协调者决定」「Agent 自定」的，主人没有单独看过。
