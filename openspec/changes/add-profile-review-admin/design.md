# Design

## Context

原规划是 `add-blog-admin` 的一部分（提交 `6c7f81de`），2027-01-02 拆出（协调者决定）。主人同意的是笔名和简介要他通过、后台三栏；下面各条取舍主人没有单独看过。

**实施方式**（协调者决定，2027-01-02）：不等前几块合入 main，叠在 `add-profile-review`（`53e55094`）上实施，并合入 `add-blog-admin` 的分支（PR 58），之后合到 `add-profile-review` 的 `7b1fcf01`（含审核页与归档后的 `add-blog-admin`）；由一个会话自己做，不派实施子代理，与 plan 模板的执行方式不同。任务 3.1 的验收还要等 `add-open-writing` 合入；tasks 全部勾选才能归档。

**审核页归 `add-profile-review`**（它的 tasks 3.5，协调者决定，2027-01-02）：审核页显示「会一起公开的资料」、交回 `profileSeen`、处理 `profile_changed`、`profile_missing`（作者没有资料时通过文章得到 409）和 `name_taken`，本 change 不做。

**接口归 `add-profile-review`**：`GET /api/v1/admin/profile-reviews`、`POST /api/v1/admin/profile-reviews/approve`（`{profileId, seen}`）与 `/return`（`{profileId, seen, reason}`），`profileId` 在请求正文、网址不带对象，成功 204（协调者决定，2027-01-02）。

## Goals / Non-Goals

**Goals:** 站长看到什么就公开什么；文章和资料在一个列表里看到。
**Non-Goals:** 改审核接口；资料单独的详情页；审核页上的资料。

## Decisions

- **D1 资料修改直接在「待审核」的那一项里看对照、通过、退回**，不另开页面 —— 备选：`/write/admin/profile?id=`（地址带人，接口也没有单个读取）—— Agent 自定。
- **D2 两个列表在网页里合并**：第 p 页取两边各自最早的 p×10 项（每次最多 50），合起来按时间排，取第 p 段；总数相加。相同时间文章在前 —— 备选：服务端加合并接口（改两份现有契约）—— Agent 自定。作者上限 200，量很小。
- **D3 `GET /api/v1/admin/site` 加 `pendingProfiles`**，导航和写作页的数字是两者之和 —— 沿用 `6c7f81de` —— Agent 自定。
- **D4（取消）** 审核页与它的确认框归 `add-profile-review`。
- **D5 报错与结果的文字**（协调者决定，2027-01-02；主人看过之前都算草稿，集中放在后台的 `messages.ts`）：单独审资料得到 `review_gone`（作者又改了、别处已处理过、作者退出，接口分不出来），和决定没有回音、重读发现已经不在，都写「这份资料已经不在等待审核了：可能作者改过，也可能已经处理过。」/ “This profile is no longer waiting. The author may have changed it, or it may already have been handled.”，然后重读列表：同一个人还有一份在等就照新的显示，没有就消失；通过、退回一样，不说有没有做成。没有回音、重读后还在的：「没有通过成功，请重试。」/ “It wasn’t approved. Please try again.”，退回沿用「没有退回成功，请重试。」。429、`name_taken`、对照用的笔名、简介、「没有填」「现在公开的是……」照 `add-profile-review` design 的两张文字表。`profile_changed` 只在审核文章时有，归 `add-profile-review`。
- **D10 表里没有的几句**（协调者决定，2027-01-02）：标签「改了资料」/ “Profile changes”；按钮「通过」/ “Approve”；通过确认框「通过这份资料？」/ “Approve this profile?”，改了笔名写「读者会看到新的笔名和简介。」/ “Readers will see the new pen name and bio.”，只改简介写「读者会看到新的简介。」/ “Readers will see the new bio.”；退回确认框「退回这份资料？」/ “Return this profile?”，说明「作者会看到你写的原因，可以改好再提交。读者看到的内容不变。」/ “The author sees your reason and can change it and try again. What readers see stays as it is.”；成功「已通过。」/ “Approved.”，退回沿用「已退回。」。
- **D6 混用字母的提示只提示不拦**，文字用上表的「混用字母」一行 —— 协调者决定。
- **D7 通过与退回资料都弹确认框** —— design §6，Agent 自定。
- **D8 待办的 `profiles`**：字段照 curryxu 的约定（协调者决定）`penName`、`proposedPenName`（只改了简介就和现在的一样）、`submittedAt`；和后台列表同一个查询，最多 50 条；类型从字符串表改为这三个字段，名字不变 —— 协调者决定。
- **D9 邮件文字**照协调者给的原句，中文在前、英文接在同一条告警说明后面（协调者决定，2027-01-02；规矩是中英文一起写、一起测）：“Someone submitted a post or a profile for your review. This is not an outage. Open blog.curryxu.com/write/admin to see it.”。只改 `deploy/cfn/base.yaml` 的告警说明和部署手册；`base` 栈流水线不部署，站长自己运行一次 `deploy/deploy.sh infra`，夜里不做。没运行时邮件还是旧文字，别的不受影响。
- **D11 实施时补的细节** —— 协调者决定（2027-01-02 同意；先由 Agent 提出）：
  - 对照只对改过的那一项写「现在公开的是……」，主页地址不列（它改不了）。
  - 通过资料失败的说明写在那一项里（确认框关掉）；退回失败的留在对话框里，原因不丢。成功与「已经不在等待」写在列表上方，焦点落到这句上。
  - 决定没有回音时翻整个资料列表找这一份（同一个人且 `seen` 相同），不只看当前页；连这次也读不出来时什么结果都不说，由列表显示「读不出来」。
  - 后台概况里没有 `pendingProfiles`（旧接口）时按 0 算。
  - 别处引用的两个测试随合并调整：分页的两条改为按「取到第 p 页为止」的读法造数据；名单类两条补上资料审核的地址和 `profile_rate` 计数器。
- **D12 审核页和列表是同一套文字和样子**：两处的笔名、简介、「没有填」「现在公开的是……」、混用字母、重名各只留一份文字（键名用审核页的）；新旧对照用同一个组件 `ProfileField`；混用字母的提示框、对照小字的颜色照审核页；作者写的字在两处都保留换行 —— 一份只改一处，两处不会走样；「要一致、别写两份」是协调者决定，怎么合是 Agent 自定。
- **D13 合入上游后的两处跟进**（2027-01-02）：少见文字的笔名在「待审核」里和审核页一样提示，只提示一句、混用字母优先，两处共用一个判断 —— 提示与优先次序是协调者决定（`add-profile-review` design D33），两处一致是协调者决定（D12）。D5、D10 英文里的 writer 改为 author：上游的检查要求后台英文里写文章的人一律叫 author —— Agent 照现有规矩改，中文不变。

**锁、日志**：不新增。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §2、§5 | 待办接口连真实 PostgreSQL | 否 |
| arch §3 分层 | `owner_stats`、`site_admin` 复用 `authors` 的查询；网页在 `features/blog-admin/` | 否 |
| arch §3 列表分页 | D2 | 否 |
| arch §3、§7 权限 | 沿用现有两种 `OwnerRoute` | 否 |
| arch §4 日志 | 不加 | 否 |
| design §5–§8 | 二次确认、提示带文字、焦点、320px、44×44 | 否 |
| prod BR-1 / AC-1 | 四个窗口的端到端验收 | 否 |
| prod BR-5 | 笔名、简介只经 React 文本节点 | 否 |
| prod BR-6、BR-7、BR-9 | 响应、邮件没有账号编号、邮箱；待办不含简介 | 否 |
| prod BR-13 / AC-7 | 中英文场景 | 否 |
| prod §3 | 能力地图 `blog-admin` 一行补资料审核 | 否 |

## Risks / Trade-offs

- [本分支叠在 `add-profile-review` 和 PR 58 上] → 合入 main 的次序要让它们先到；本 change 的 3.1 验收另外还要等 `add-open-writing`。
- [`add-writer-controls` 也改「后台的栏目」这一条（加「作者」一栏）] → 谁后归档谁再并：按当时的主规格重抄，栏目是三个、总数是文章加资料，两边的场景都留着。
- [合并两个列表时，两次读取之间有变化] → 最多重复或漏一项，操作后重读。

## Migration Plan

无迁移。接口只加字段。回滚后资料修改仍在等待，接口仍在；邮件文字要回退得再运行一次基础设施更新。

## Test Strategy

| Scenario | 层 |
|---|---|
| 待办的资料、上限、凭证；概况的数字 | 后端集成 |
| 合并与分页、资料项的对照与报错、入口数字、中英文 | Vitest |
| 告警说明的原文 | `deploy/tests/assert_templates.py` |
| 从提交到公开（四个窗口）、资料通过与退回、320px、键盘、axe | Playwright |
| 邮件真的发出 | 站长运行基础设施更新后人工确认 |

## Open Questions

无。
