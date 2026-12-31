# Design

<!-- change 级技术设计，不是 docs/baseline/design.md。 -->

## Context

第 3 批。`media/service.py` 里 `TOTAL_LIMIT_BYTES`、`DAILY_LIMIT` 是全站常量，`lock_quota("media")` 一把锁（提交前不放）。第 1 批 D8 有意保持全站。依赖只有第 1 批；与第 2、4 批可并行。本分支从依赖分支 `feature/add-post-ownership`（草稿 PR #26，f715630，已含 main 5f38ed0）切出，不等它合入 main；依赖合并后并入 main 再跑全套。撞车点：`media/{service,repositories}.py`（第 5 批）、`admin_service.py`（第 4、5 批）、写作列表页。

## Goals / Non-Goals

**Goals:** 一个作者用不掉别人的份；站长上限不变。
**Non-Goals:** 可配置额度、读者流量上限。

## Decisions

- **D1 上限数字取路线图 R6** —— Agent 自定（主人未单独确认数字）—— BR-11。
- **D2 图片仍用同一把全局锁 `media`** —— 备选：按账号锁 —— 全站 5 GB 需要全局串行；人数 ≤ 21 —— Agent 自定 —— arch.md §3 quota。
- **D3 「每天发布 5 篇」按首次发布计（`published_at` 落在当天且归属本人）** —— 备选：每次点发布都计（要新存发布流水）—— 不多存数据；更新不产生新公开页面 —— Agent 自定。
- **D4 草稿 = 有工作稿、无 `posts` 行、未删除** —— Agent 自定。
- **D5 发布与新建用按账号的咨询锁 `posts:<归属>`** —— 防并发超限；锁名不入日志 —— Agent 自定。
- **D6 限额常量放 `core/quota`，按「是否站长」取** —— Agent 自定 —— arch.md §3。
- **D7 新接口 `GET /api/v1/admin/quota`；`MediaUsage` 语义改为本账号** —— Agent 自定。
- **D8 计划生成前不停下** —— 任务书要求 —— 人确认（任务书）。
- **D9 不加功能开关，「默认关闭」靠作者名单为空** —— Agent 自定。依据：`authors` 表只有迁移建表与读取，应用里没有任何写入入口（手工改库除外）；名单为空时历史行归属全为空，站长「本人用量」等于原全站用量，且单人最多 2 GB，碰不到全站 5 GB；读者侧无改动。仓库没有通用开关框架，现有可选能力靠「配置缺失即关闭」，本批没有可缺省的配置。站长可见的唯一变化是图片页用量语义（当前值相同）。
- **D10 受邀作者的首次发布时间取应用时钟**（在拿到 `posts:` 锁之后取），站长仍用数据库时钟 —— Agent 自定。当天计数与写入用同一个时钟，跨 00:00 才可测；站长路径不变。
- **D11 上限写法按大小取单位**：整 GB 写「2 GB」，不足 1 GB 写「200 MB」；`storage_full` 的 `params` 加 `limitBytes`（缺省按 2 GB） —— Agent 自定。
- **D12 草稿上限：拿锁后先插入，确实新建且总数超过上限才回滚拒绝** —— Agent 自定。重发同一编号、别人的编号、已删编号都走原有分支。
- **D13 三个新限制的数值随错误 `params` 返回**（`limit`），前端不写死 —— Agent 自定。
- **D14 `draft_limit` 停止自动保存**，手动保存与发布仍可重试；`daily_publish_limit` 提示不被之后的自动保存清掉 —— Agent 自定。
- **D15 写作页用现有 `/admin/me` 判断站长**：只有 `isOwner === false` 才请求并显示额度 —— Agent 自定。额度接口失败或部署中的旧 API 不会让站长看到提示。
- **D16 八成提示只看本人四项**，不提示全站八成（会间接暴露他人用量）；`site_full` 是固定句子，不带用量与恢复时间（规格里写明例外） —— Agent 自定。
- **D17 草稿满额的页面写法**：放在现有「保存失败：」前缀之后（点发布时也是）；英文为 "You already have {n} drafts. Delete some before starting a new one"；响应缺 `params.limit` 时按通用服务器错误显示 —— Agent 自定。
- **D18 当天发布数只读 `posts`**（`user_id` 加 `published_at`），不连工作稿 —— Agent 自定。
- **D19 `daily_publish_limit` 提示手动保存也不清掉**，下一个发布类操作或版本冲突才清；跨过 00:00 仍开着的页面会停留旧提示 —— Agent 自定。
- **D20 发布内容、图片、地址的错误先于每日上限报出** —— Agent 自定。
- **D21 发布上限英文**："You’ve reached today’s limit of {n} published posts. Publishing resumes after 00:00 tomorrow"；缺 `params.limit` 按通用错误（同 D17） —— Agent 自定。
- **D22 额度卡放在列表上方、未保存备份区块下方**，读到结果才出内容，不另做加载文字 —— Agent 自定。
- **D23 读取失败处带「重试」按钮**，重试后焦点移到卡片标题 —— Agent 自定。
- **D24 接近提示写「{项}接近上限」，到顶写「{项}已达上限」**，每项一条，`role="status"` —— Agent 自定。
- **D25 当天类项目常显「明天 00:00 后重新计数」，图片总量注明含可恢复的图片**；不足 1 MB 写「不到 1 MB」 —— Agent 自定。
- **D26 接口对站长返回真实草稿数与当天发布数，上限为 `null`** —— Agent 自定。
- **D27 文案**：我的额度 / 图片总量 / 今天上传 / 草稿 / 今天发布，单位 张 / 篇 —— Agent 自定。
- **D28 页面开着时额度卡不自动刷新**（重新打开、列表重试、后退缓存恢复时重读） —— Agent 自定。
- **D29 为 e2e 给 `e2e/auth.ts` 与假登录服务加 `writer` 身份** —— Agent 自定。
- **D30 额度卡到顶或接近时另起一行写怎么腾出**（中文「删掉不用的图片，30 天后腾出空间」「删掉一些草稿再建」；英文 "Delete images you no longer use. The space is freed after 30 days"、"Delete some drafts before starting a new one"），放在同一个 `role="status"` 区域 —— Agent 自定。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §2 | `make check`、`make e2e` | 否 |
| arch §3 用量经 core | D2、D5、D6 | 否 |
| arch §3 个人数据 | 查询带归属；无新表 | 否（全站总量求和不带归属，只返回总数） |
| arch §3 接口 | admin 下，problem+json | 否 |
| arch §5 | 并发与隔离连真实 PostgreSQL | 否 |
| arch §7、§10 | 无权限变化、无迁移、成本 +0.07 | 否 |
| docs/baseline/design.md §5 用量显示、§6 超限与八成 | 文字加进度条，按钮不可用时说明原因 | 否 |
| prod BR-11 / AC-4 | 每项超限有提示与恢复时间（总量类写如何腾出） | 否 |
| prod AC-1、AC-2 | 额度只给本人；401/403 沿用 | 否 |
| prod AC-3 | 存储不可用沿用 | 否 |
| prod AC-5 | 不新增个人数据 | 不适用 |
| prod AC-6 | 额度读取失败有场景；无空状态（总有 0 值） | 否 |

## Risks / Trade-offs

- [删除已发布记录无法发生，但下线文章重发不计] → 接受。
- [各人上限之和可超过全站 5 GB（站长 2 GB 加 16 位以上作者各 200 MB），站长可能用不满自己的份] → 邀请功能（第 6 批）打开前再定。
- [全站已满时站长看到的也是「请联系站长」] → 规格写定的固定句子，第 6 批前可另给站长一句。
- [功能打开前的隐私核对] → 读者与作者功能打开（出现加人入口，第 6 批）之前，先由 curryxu主页 对照隐私政策核对。本批不新增存储、公开或日志。
- [当天计数随第 5 批退出而变化] → 退出后该账号不能再写，无影响。
- [部署角色与成本] → 不动基础设施。

## Migration Plan

无迁移。回滚换镜像即回到全站额度。

## Test Strategy

| Scenario | 层 |
|---|---|
| 图片各上限、并发、各看各的、代存计入站长 | 后端集成 |
| 草稿与发布上限、并发 | 后端集成 |
| 额度卡、提示、读取失败、超限文案、输入保留 | Vitest |
| 额度卡 320px 与 axe | Playwright |

## Open Questions

无。

## 批准状态

**G1 未经主人逐项批准。** 按主人 2027-01-01 过夜授权，协调者决定：规划按推荐确认，本 change 的取舍（含上限数字 D1）照此执行、归档，合并由协调者执行。可在新政策前合并。

## 规划评审

2026-12-31，规划阶段已有一轮只读评审（W6 代存通道不认 `site_full`、W7 前端错误分类，已写进计划）。

2026-12-31，实施前又一轮新上下文只读子代理评审（对照第 1 批、语言、分享代码；未改文件）。处理如下，改后未复审：

| 编号 | 结论 | 处理 |
|---|---|---|
| C1 上限格式写死 GB，200 MB 会显示错 | 采纳 | D11；media 规格与计划 Task 1 |
| C2 首次发布时间与计数时钟不同源 | 采纳 | D10；Task 3 |
| C3 新错误码仍显示「服务器出了问题」 | 采纳 | D13、D14；`SaveStatus.tsx` 进 Task 2、3 |
| W1 草稿锁与查重顺序 | 采纳 | D12；Task 2 |
| W2 新句子漏登记 | 采纳 | `serverReasons.json` 与登记单测进 Task 1–3 |
| W3 未提英文界面 | 采纳 | 计划的全局约束 |
| W4 不能靠额度接口判断站长 | 采纳 | D15；Task 4 |
| W5 e2e 无法造受邀作者 | 采纳 | `e2e/seed.ts` 进 Task 4 |
| W6 代存主规格过时 | 采纳 | 新增 `specs/agent-drafts` 增量 |
| S1 发布路由缺 429 声明 | 采纳 | Task 3 |
| S2 首次发布判定含直接写库的草稿行 | 采纳 | `post is None or post.published_at is None` |
| S3 提示被自动保存清掉 | 采纳 | D14 |
| S4 全站八成与 `site_full` 句子 | 采纳 | D16；media 规格 |
| S5 进度条样式用令牌 | 采纳 | Task 4 |
| S6 开关与隐私核对未写 | 采纳 | D9、Risks |
