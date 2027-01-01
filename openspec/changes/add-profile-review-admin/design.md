# Design

## Context

原规划是 `add-blog-admin` 的一部分（提交 `6c7f81de`），2027-01-02 拆出（协调者决定）。主人同意的是笔名和简介要他通过、后台三栏；下面各条取舍主人没有单独看过。

**实施方式**（协调者决定，2027-01-02）：不等前几块合入 main，叠在 `add-profile-review`（`53e55094`）上实施，并合入 `add-blog-admin` 的分支（PR 58）；由一个会话自己做，不派实施子代理，与 plan 模板的执行方式不同。任务 3.1 的验收还要等 `add-open-writing` 合入；tasks 全部勾选才能归档。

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
- **D5 文字以 `add-profile-review` 的 design「界面文字」「审核页的文字」两张表为准**（协调者决定，2027-01-02；主人看过之前都算草稿，所以集中放在一处）：`profile_changed` 和资料的 `review_gone` 写「作者刚改了资料，请重新看一遍再决定」，随后重读；429 写「有别的操作正在处理这份资料，请稍后再试」；`name_taken` 写表里的「笔名被占用」一句；对照用表里的笔名、简介、「没有填」「现在公开的是……」。别处已经处理过时也是 `review_gone`，仍用这一句，重读后那一项消失。
- **D6 混用字母的提示只提示不拦**，文字用上表的「混用字母」一行 —— 协调者决定。
- **D7 通过与退回资料都弹确认框** —— design §6，Agent 自定。
- **D8 待办的 `profiles`**：字段照 curryxu 的约定（协调者决定）`penName`、`proposedPenName`（只改了简介就和现在的一样）、`submittedAt`；和后台列表同一个查询，最多 50 条；类型从字符串表改为这三个字段，名字不变 —— 协调者决定。
- **D9 邮件文字**照协调者给的原句（协调者决定）。只改 `deploy/cfn/base.yaml` 的告警说明和部署手册；`base` 栈流水线不部署，站长自己运行一次 `deploy/deploy.sh infra`，夜里不做。没运行时邮件还是旧文字，别的不受影响。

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

- [合入 `add-blog-admin` 后、`add-profile-review` 的 tasks 3.5 做完前，本分支的审核页通过不了任何文章（接口要 `profileSeen`）] → 3.5 归那个 change；合并次序要让它先到，本 change 的 3.1 验收也要等它。
- [`add-writer-controls` 也改「后台的栏目」这一条] → 后归档的一个先按当时的主规格重抄，把两边的内容并起来。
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
