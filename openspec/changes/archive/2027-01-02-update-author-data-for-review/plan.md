# Implementation Plan: update-author-data-for-review

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。步骤用 RED → GREEN → Verify → Commit。

Spec: openspec/changes/update-author-data-for-review/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 本组新增的个人数据都能带走，也都能清掉，留下的对不回账号。

**Architecture:** 改 `content/author_data/`、`content/media/repositories.py` 里一处统计，和退出页。

**Tech Stack:** FastAPI、SQLAlchemy 2 异步、pytest、Next.js 16 / React 19、Vitest。零新依赖，无迁移。

## 实施前置

| Task | 要先在分支里的 |
|---|---|
| 1–3、9 | `feature/add-profile-review` `8d5988b1`（已是起点） |
| 4、7 | 合进 `CurryXuXiaoGang/fix-export-iphone`（PR 47） |
| 5、6、8 | 合进已经合好 PR 62 的 `feature/add-open-writing`（PR 55），提交号由协调者给 |

没有的就停在那里，不要自己去合 PR 55 和 PR 62 的冲突。

## Global Constraints

- 归属为空（站长）的每一行在任何退出、注销里逐字段不变；清理语句不用 `owned_by`。
- 「`repositories` 是**唯一**发 SQL 的地方。」「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」
- 不记账号编号，不新增日志；ZIP 里没有账号编号、提交编号和别人的内容。
- ZIP 的内容只由数据决定，不能写进请求时间之类每次不同的值：PR 47 靠字节相同认出同一份。
- `writing_stops` 只在 `account_cleanup` 里删，`remove_author` 里不能删。
- 清理没提交不能回 2xx；做完要能重复执行。
- 网址里不写某个人做了什么。
- 界面文字中英文一起，用 design.md 表里的原文。
- 「**绿灯 = `make check` 通过。**」：整套由 GitHub 在草稿 PR 上跑，本机只跑相关的。

## Tasks

### Task 1: 删除时间只到天
- OpenSpec tasks: 1.1
- Proves: author-data / 离开时写下的时间对不回账号
- Files: Modify `apps/api/app/content/author_data/{repositories,service}.py`、`apps/api/app/content/media/repositories.py`；Test `apps/api/tests/integration/{test_author_leave,test_account_events,test_media_upload,author_content}.py`
- Interfaces: 删除语句写 `coalesce(deleted_at, date_trunc('day', now(), 'Asia/Shanghai'))`；`record_object_removed` 收到的是 `day_start(now)`；测试助手 `async def stored_times(session) -> list[tuple[str, str, datetime]]`，从数据库目录读出全部带时区与不带时区的时间列
- RED: 注销并移走图片后，`stored_times` 里没有一个与标记相差不到一分钟（恰为零点的除外，这样半夜跑也稳定）；两种退出写下的都是当天零点；23:00 离开，满 30 天前一小时不删原文件、满 31 天后删；全站上限在满 30 天前仍计入；平时删图的时间精确、29 天后能恢复。
- GREEN: `_move_away` 的门槛为 `RECOVERY + timedelta(days=1)`；`stored_bytes_guests` 对删除标记的行把 `deleted_after` 提前一天。
- Verify: `uv run pytest tests/integration/test_author_leave.py tests/integration/test_account_events.py tests/integration/test_media_upload.py`
- Commit: `fix(api): keep the time of leaving off what is left behind`

### Task 2: 没公开过的主页地址直接删
- OpenSpec tasks: 1.2
- Proves: author-data / 退出后只保留主页地址
- Files: Modify `apps/api/app/content/author_data/service.py`；Test `test_author_leave.py`、`test_account_events.py`
- Interfaces: 用现有的 `authors.repositories.has_been_published(session, user_id)`，在 `keep_published`、`remove_posts` 之前调用
- RED: 没公开过的，三种离开方式后 `retired_handles` 为空、别人能马上用同一地址建资料；公开中和已下线的都保留。现有测试里没有文章就断言保留地址的，补一篇公开过的文章，断言不放宽。
- GREEN: 公开过才调用 `retire_handle`。
- Verify: 同 Task 1 的前两个文件，加 `test_author_profiles.py`
- Commit: `fix(api): keep an address only if readers have seen it`

### Task 3: 一条不剩与同时到达
- OpenSpec tasks: 1.3、1.4
- Proves: author-data / 离开后审核记录一条不剩、离开与站长处理同时到达、保留并匿名、退出写作
- Files: Create `apps/api/tests/integration/test_author_gone.py`；Modify `author_content.py`；Test 同名
- Interfaces: `async def rows_mentioning(session, needles: Collection[str]) -> dict[str, int]`，表名从数据库目录读（只除去 `alembic_version`），整行转成文字后查找
- RED: 先断言准备的数据在每张有归属的表里都有甲的行，再断言三种离开方式后 `rows_mentioning` 对账号编号、笔名、新笔名、简介、新简介、原因、未公开正文标记词的结果等于 design.md 的表；站长与乙的每一行逐字段不变；逐步让 `remove_author` 里每个语句出错，注销通知都非 2xx、什么都没变，重发后 204，再发一次无变化。同时到达：离开 / 通过文章（补查主页地址）、注销 / 通过资料、退出（保留）/ 注销，两种先后各一次；已有的测试不重写，在文件头注明在哪里。
- 反证: 临时去掉删 `post_reviews` 的语句，确认总测试失败并存下输出，再恢复。
- GREEN: 只有测试发现漏删时才改代码。
- Verify: `uv run pytest tests/integration/test_author_gone.py`
- Commit: `test(api): prove that nothing of a writer who left is kept`

### Task 4: 导出审核状态与没通过的资料
- OpenSpec tasks: 3.1
- Proves: author-data / 导出自己的内容（导出审核中的内容、站长的导出不变）
- Files: 先合 PR 47（`main.py` 有一处冲突，两边都留）；Modify `apps/api/app/content/author_data/{export,repositories,service}.py`；Test `test_author_export.py`、`tests/unit/test_export_download.py`
- Interfaces: `export_reviews(session, owner_id) -> dict[uuid.UUID, PostReview]`，站长直接得空；文件头加 `reviewState`、`submittedAt`、`reviewReason`（没有审核记录时不写，等待时没有 `reviewReason`），位置见 D2；`profile.json` 加 `proposedName`、`proposedBio`、`proposedAt`、`proposalReason`
- RED: 规格场景；站长导出的文件逐字节与改动前相同；原因含换行、引号和 `---` 时文件头仍能解析；ZIP 里没有提交编号和账号编号。
- Verify: `uv run pytest tests/integration/test_author_export.py tests/unit/test_export_download.py tests/unit/test_export_memory.py`
- Commit: `feat(api): export where each post is in review`

### Task 5: 停写记录、守则版本进总测试
- OpenSpec tasks: 2.1
- Proves: author-data / 离开后审核记录一条不剩（被停写的人）、离开与站长处理同时到达（离开与停写、停写与通过）
- Files: Test `test_author_gone.py`、`author_content.py`
- 先做：合并后 9 条失败（测试应用没开开放写作；新表 `writing_stops` 没登记），原因已查清
- Interfaces: 用 PR 55 的 `stop_writing`、`forget_stop`、`WritingStop`，不改 `app/core/writers/`（PR 63 会改那里的锁）
- RED: 被停写的人退出后账号编号只在 `writing_stops`，那一行只有账号编号与停写时间；注销后没有；停写 / 通过文章、停写 / 通过资料两种先后都成功；离开 / 开始写作按 design.md 的表，两种先后各一次（`test_writing_races.py` 已有的不重写，只补有内容、有主页地址的情况）；停写时间与离开时写下的任何时间不相差不到一分钟。
- 反证: 临时去掉 `forget_stop`，确认失败并存下输出，再恢复。
- Verify: `uv run pytest tests/integration/test_author_gone.py tests/integration/test_writing_races.py`
- Commit: `test(api): count what a stopped writer leaves behind`

### Task 6: 退出页说明
- OpenSpec tasks: 2.2、2.3
- Proves: author-data / 退出页写清楚后果、退出写作
- Files: Modify `apps/api/app/content/author_data/{schemas,service,router}.py`、`apps/web/src/features/author-data/DataPanel.tsx`、`features/post-authoring/messages.ts` 与测试；`make api-client` 重新生成；e2e `apps/web/e2e/author-data.spec.ts`
- Interfaces: `MyData.stopped_at: datetime | None`、`MyData.open_writing: bool`
- RED: 开着、关着、停写且开着、停写且关着四种，中英文各一次，逐字比对；没被停写的看不到留下账号编号那句；两个选项的说明写明主页地址的条件；站长看不到退出区。PR 55 的「退出的回应丢了也认得出」全部照样通过，断言不改。
- Verify: `pnpm --dir apps/web exec vitest run --maxWorkers=2 src/features/author-data src/features/post-authoring`；`make api-contract`；截图 390 与 1280 宽中英文各一套放 `.superpowers/shots/`
- Commit: `feat(web): say what leaving really does`

### Task 7: 同一份请求五次仍只算一次
- OpenSpec tasks: 3.3
- Proves: author-data / 导出自己的内容（同一个文件被请求五次）
- Files: Test `test_author_export.py`；Modify `DataPanel.tsx`、`messages.ts` 与测试
- RED: 带审核状态、原因、没通过的笔名和图片的作者，连续请求五次，前两次中途断开：都不是 429，后三次逐字节相同、`testzip()` 为空、长度与 `Content-Length` 一致，还剩 2 次。反证：临时往 `profile.json` 写入请求时间，确认失败。下载说明作者多一句，站长没有，中英文。
- Verify: Task 4 的命令；Vitest 同 Task 6
- Commit: `test(api): keep one export of review data at one count`

### Task 8: 导出开始写作与停写，收尾
- OpenSpec tasks: 3.2、4.1、4.2
- Proves: author-data / 导出自己的内容
- Files: Modify `apps/api/app/content/author_data/{export,repositories,service}.py`；Test `test_author_export.py`；Create `openspec/changes/update-author-data-for-review/verification.md`；Modify `apps/web/src/features/post-authoring/messages.ts` 与 `DataPanel` 测试（下载说明补成 design.md 表里的全文：Task 7 只写到没通过的笔名和简介，Verify 加 Task 6 的 Vitest）
- Interfaces: `profile.json` 加 `startedAt`、`guidelinesVersion`、`stoppedAt`，只在作者的文件里
- RED: 被停写、没有两步验证标记的作者导出后三项都有值；没被停写的 `stoppedAt` 为 null；站长的没有这些键。
- Verify: Task 4 的命令；「列出全部」的几类测试（按账号计次的计数器、写作接口路由、接口清单、数据库的表）；`ruff check`、`ruff format --check`、`mypy`、`tsc`、`eslint`、`prettier`、`make api-contract`；草稿 PR 上的 `make check` 与 `make e2e`
- Commit: `feat(api): export when a writer started and was stopped`

### Task 9: 不再公开的内容时间只留到天
- OpenSpec tasks: 1.5（在 Task 5 之后、Task 6 之前做）
- Proves: author-data / 不再公开的内容时间只留到天
- Files: Modify `apps/api/app/content/author_data/repositories.py`；Test `apps/api/tests/integration/test_author_leave.py`、`test_author_gone.py`
- Interfaces: `_day_of(column)` 即 `date_trunc('day', column, 'Asia/Shanghai')`；`remove_posts` 截 `created_at`、`updated_at`，`published_at` 为 `coalesce(published_at, 截过的 created_at)`，并在改归属之前截这些文章的 `post_slugs` 两列；`remove_working_copies`、`remove_media` 截 `created_at`、`updated_at` 与已有的 `deleted_at`；`keep_published` 只截工作稿的 `created_at`、`updated_at`
- RED: 三条场景。第一条在一周前公开的文章上，用接口刚改过、刚存草稿、刚传图、刚删图，马上通知，再扫全部时间列；要先断言通知之前真的有这些不到一分钟的时间，且每种来源各有一个。第二条比对匿名文章、地址与图片的每个时间逐个不变。
- 现有断言：`test_退出后只保留主页地址__保留的地址对不上任何记录的时间` 与 `test_删除全部内容__归属写删除标记而不是置空`、`…只留列出的字段` 里「原有时间不变」的几处，不再公开的行改成「等于原值截到天」，匿名保留的行仍要求不变；别的断言不改。
- 反证: 去掉 `remove_media` 里截 `deleted_at` 的那一处，确认第一条场景失败并存下输出，再恢复。
- Verify: `uv run pytest tests/integration/test_author_leave.py tests/integration/test_author_gone.py tests/integration/test_account_events.py tests/integration/test_media_upload.py tests/integration/test_author_and_reader.py`
- Commit: `fix(api): keep only the day of what is no longer public`

## Review Focus

1. 有没有一种离开方式会留下说好要删的东西，或留下能对回账号的时间。
2. 站长的内容有没有被碰到。
3. 清理会不会提前删，或晚过一天。
4. 导出里有没有内部编号、别人的内容，或每次不同的值。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 1.3、1.4 | 3 |
| 1.5 | 9 |
| 2.1 | 5 |
| 2.2、2.3 | 6 |
| 3.1 | 4 |
| 3.2、4.1、4.2 | 8 |
| 3.3 | 7 |
