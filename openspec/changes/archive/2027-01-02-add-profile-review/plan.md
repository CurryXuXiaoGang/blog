# Implementation Plan: add-profile-review

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。步骤用 RED → GREEN → Verify → Commit。

Spec: openspec/changes/add-profile-review/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 公开的笔名和简介一定是站长通过的，站长不多点一次，别人冒用不了站长的名字。

**Architecture:** 公开的两列不动，没通过的放新列；通过时在同一事务里搬过去。

**Tech Stack:** FastAPI、SQLAlchemy 2 异步、Alembic、Next.js 16 / React 19、pytest、Vitest、Playwright。零新依赖。

## 实施前置

2027-01-02 已按 main `5464bd03` 核对过函数名。测试里的作者用 `add_writer` 加 `posts_factory.make_profile`。

## Global Constraints

- 站长（归属为空）的资料：保存即公开，和现在一样，没有次数限制，不受保留名（已注销的作者、former author 除外）和形近比较限制。
- 锁的次序：名单行 → 工作稿 → 审核记录 → `pen-names` → 资料行。
- 公开查询只读 `name`、`bio`，不读 `proposed_*`；`PublicAuthor`、`Byline` 不加字段。
- 「`repositories` 是**唯一**发 SQL 的地方。」「**不 mock 数据库**」「已应用的迁移文件不得修改」「测试名包含 Requirement 或 Scenario 的名称。」
- 不记笔名、简介、原因和账号编号。网址里不放笔名和原因。
- 新文字中英文一起加，逐字照 design 的文字表；后端新提示登记进 `serverReasons.json`；改接口后 `make api-client`。
- 「**绿灯 = `make check` 通过。**」：整套由 GitHub 在草稿 PR 上跑，本机只跑相关的。
- 后端测试命令一律加 `-v -o faulthandler_timeout=150 -o faulthandler_exit_on_timeout=true`；Vitest 加 `--maxWorkers=2`。下面的 Verify 省略不写。

## Tasks

### Task 1: 存储与看不见的笔名
- OpenSpec tasks: 1.1、1.2
- Proves: author-profile / 维护自己的资料（看不见的笔名、常见的名字都能用）
- Files: Create `apps/api/alembic/versions/20270102_0020_profile_proposals.py`（接在 0019 后面）、`tests/unit/test_pen_names.py`；Modify `app/content/authors/{models,service}.py`；Test `tests/integration/{test_migrations,test_author_profiles}.py`
- Interfaces: 四列与约束 `proposal_shape` 见 design；`_refused_in_a_name(name: str) -> bool` 保留名字，改里面
- RED: 只有组合符号、D7 列的六个空白字符、私用区、未分配、韩文填充符都拒绝；中间或末尾夹一个看不见的字、数字或空格后面跟组合符号也拒绝；U+FE0F 跟在字母、数字、空格后面或连着两个都拒绝；「林一」「José」（两种写法）、「О'Нил」、泰文、印地文、带空格的名字、「🌸」「❤️」「👍🏽」「🇨🇳」通过。约束拒绝四种不成形的组合。升级再降级后表与原来相同。
- GREEN: NFC、合并空格之后逐字看类别：L、N、P、S 与 U+0020 通过；M 要求它前面最近的非 M 字符是 L；U+FE0F 只认紧挨着的前一个字符是 S 类；其余类别（含 Cn、Co）拒绝；`_UNSEEN_IN_A_NAME` 去掉 U+FE0F、加上六个空白字符。约束 `proposal_shape`：`(proposed_name IS NULL AND proposed_bio IS NULL AND proposed_at IS NULL AND proposal_reason IS NULL) OR (proposed_name IS NOT NULL AND proposed_bio IS NOT NULL AND (proposed_at IS NULL) <> (proposal_reason IS NULL))`。部分唯一索引 `uq_author_profiles_lower_proposed_name`：`lower(proposed_name)`，条件 `proposed_at IS NOT NULL`。
- Verify: `uv run pytest tests/unit/test_pen_names.py tests/integration/test_migrations.py tests/integration/test_author_profiles.py`
- Commit: `feat(api): refuse pen names that cannot be seen`

### Task 2: 保留名与形近字母
- OpenSpec tasks: 1.3
- Proves: author-profile / 不能冒用的笔名；post-review / 提示混用字母的笔名（判断函数）
- Files: Create `app/content/authors/{names,confusables}.py`、`LICENSES/Unicode-3.0.txt`；Modify `LICENSES/README.md`、`app/content/authors/{service,repositories}.py`；Test `tests/unit/test_pen_names.py`、`tests/integration/test_author_profiles.py`
- Interfaces: `names.alike(new: str, old: str) -> bool`；`names.is_reserved(name: str) -> bool`；`names.mixes_scripts(name: str) -> bool`；`confusables.CONFUSABLES: dict[str, str]`；`repositories.names_of_others(session, profile_id) -> Sequence[str]`（公开的，加等待中的 `proposed_name`，排除自己用资料编号，不能写 `user_id != …`：站长那一行是空值，会被漏掉）；`service.refuse_taken_name(session, profile_id, name) -> None`（先拿 `lock_quota("pen-names")`，抛 400 `name_taken`；`create_profile` 也会用）
- RED: 规格每个场景；`.superpowers/unicode/key4.py` 里的全部样本搬进单元测试（冒名的全拦，正常的全过且两两不撞）；站长现在的笔名 curry、另一个写法 curryxu 站长都能存；表里每一行都满足收录规则、行数 291；站长存「已注销的作者」仍被拒；站长与作者同时互换笔名，两个请求都有结果、没有 500。
- GREEN: 照 design D10–D14、D16。表的内容从 `.superpowers/unicode/confusables.txt` 生成，生成用的小脚本不提交，规则写在文件头。站长走原来的检查，笔名变了也先拿 `pen-names`；笔名没变时不拿也不比。
- Verify: `uv run pytest tests/unit/test_pen_names.py tests/unit/test_layering.py tests/integration/test_author_profiles.py`
- Commit: `feat(api): refuse pen names that pass for the site owner`

### Task 3: 没有已发布文章就没有主页
- OpenSpec tasks: 1.4
- Proves: author-profile / 作者主页
- Files: Modify `app/content/authors/repositories.py`；Test `tests/integration/test_author_profiles.py`、`apps/web/src/app/authors/[handle]/page.test.tsx`、`apps/web/e2e/authors.spec.ts`
- Interfaces: `find_author` 只返回 `user_id IS NULL` 或有已发布文章的资料
- RED: 乙的主页与不存在的地址，状态、正文、响应头逐字节相同；`/api/v1/posts?author=` 两者也相同；最后一篇下线后变 404；站长照旧 200。
- GREEN: `HAVING user_id IS NULL OR count(posts.id) > 0`，不要漏掉站长这一半。e2e 里给没有文章的作者写的两处（空主页、无障碍检查）改用站长。
- Verify: `uv run pytest tests/integration/test_author_profiles.py tests/integration/test_author_public_fields.py`；`pnpm --dir apps/web exec vitest run src/app/authors`
- Commit: `fix(api): open an author's page with their first published post`

### Task 4: 改资料先等待
- OpenSpec tasks: 1.5
- Proves: author-profile / 维护自己的资料、作者公开资料、不能冒用的笔名（和别的作者形近）；post-review / 资料修改的次数、单独审笔名和简介（提醒站长）
- Files: Modify `app/content/authors/{service,repositories,schemas}.py`、`app/content/admin_router.py`、`app/content/author_data/router.py`、`app/core/quota/limits.py`、`app/main.py`；Create `tests/integration/test_profile_proposals.py`；接口客户端
- Interfaces: `OwnProfile.proposal: Proposal | None`、`OwnProfile.is_public: bool`、`OwnProfile.awaits_first_post: bool`；`has_been_published(session, user_id) -> bool`；`DAILY_PROFILE_CHANGES = 10`；`app.state.profile_rate = KeyedWindowCounter(DAILY_PROFILE_CHANGES, 86400)`，加进 `account_counters`，退出时和 `submit_rate` 一起 `drop`；code `profile_limit`
- RED: 改名后逐个公开出口（沿用 `test_review_privacy.py` 的出口表：首页、标签、归档、按作者、文章页、搜索、相关文章、订阅源、站点地图、作者列表、作者主页，以及 `POST /internal/owner/user`）都是旧的，找不到新笔名和新简介，等待与被退回两个阶段各一遍；改成站长的笔名被拒；只改简介时不误报重名；改回公开的那一份时四列清空；再存同样内容不计数、`proposed_at` 不变；两人同时存同一个笔名（公开对等待、等待对等待、形近）恰有一个成功；退回后放开；第 11 次 429；没存成的不计次；日志只在开始等待时多一行且逐字相同；从未公开过的作者直接改公开列、不记日志。
- GREEN: 非站长：校验 → `hold_membership` → 笔名变了才 `refuse_taken_name` → 锁资料行（`populate_existing`）→ 拿到行锁之后才查是否公开过：没公开过直接写 `name`、`bio`，否则写 `proposed_*`、`proposed_at`、清原因；与公开的相同就四列清空 → 计数 → 提交（失败还回去）→ 记日志。先和已存的那一份（等待中的，否则公开的）比，相同就原样返回。
- Verify: `uv run pytest tests/integration/test_profile_proposals.py tests/integration/test_author_profiles.py tests/integration/test_review_privacy.py tests/integration/test_author_leave.py tests/unit/test_reasons_registered.py`；反证：临时让 `services._byline` 读 `proposed_name`，出口测试要失败，输出存进 `.superpowers/`，再改回来，`git diff` 为空
- Commit: `feat(api): hold a writer's new name and bio for the site owner`

### Task 5: 和文章一起通过
- OpenSpec tasks: 2.1
- Proves: post-review / 文章带着新笔名一起审、提示混用字母的笔名
- Files: Modify `app/content/review/{router,schemas,service}.py`、`app/content/admin_service.py`、`app/content/authors/{service,repositories}.py`、`tests/integration/admin_client.py`；Test `tests/integration/{test_review_decide,test_review_read,test_review_privacy}.py` 和其他调用通过接口的文件、`apps/web/e2e/{reviews.ts,write-review.spec.ts}`；接口客户端
- Interfaces: `ReviewedProfile`（字段见 design）；`authors.service.profile_to_publish(session, user_id) -> ReviewedProfile | None`；`authors.service.accept_profile(session, user_id, seen) -> None`（不提交；不符抛 409 `profile_changed`，没有资料行抛 409 `profile_missing`，重名抛 400 `name_taken`）；`ReviewService.approve(submission_id, profile_seen)`；`publish_reviewed(..., profile_seen)`
- RED: 第一篇通过后主页、署名同时出现；看的时候改了简介得到 409 且文章、资料都没公开；被退回的资料不随文章公开，详情里给的是公开的那一份；改资料与通过同时到达恰有一个结果且公开的就是看到的；笔名被占用（含形近）时 400 且文章没公开；没有资料行的作者得到 409 `profile_missing` 而不是 500；缺 `profileSeen` 是 400；响应里没有账号编号、邮箱、昵称；站长以外的人仍是 404。
- GREEN: 在 `publish_reviewed` 里，核对提交之后、`_publish_locked` 之前调 `accept_profile`，同一事务。`accept_profile`：笔名要变或第一次公开时先 `refuse_taken_name`，不论有没有变化都锁资料行再重算 `seen`；相符且无变化时不写。先不带锁读一次决定要不要拿 `pen-names`，拿到行锁后发现要拿却没拿就按 `profile_changed` 处理。`authors` 不导入 `review`。现有测试只补 `profileSeen` 和资料行，断言不放宽。
- Verify: `uv run pytest tests/integration/test_review_*.py tests/integration/test_admin_publish.py tests/integration/test_admin_ownership.py tests/integration/test_author_export.py tests/integration/test_author_leave.py tests/integration/test_owner_stats.py tests/integration/test_credential_privacy.py`（分组跑）
- Commit: `feat(api): accept a writer's name together with their post`

### Task 6: 单独审资料
- OpenSpec tasks: 2.2、2.3
- Proves: post-review / 单独审笔名和简介、退回笔名和简介、审核时不露账号、提示混用字母的笔名、退出与注销时删除没通过的资料
- Files: Create `app/content/review/{profiles_router,profiles_service}.py`、`tests/integration/test_profile_reviews.py`；Modify `app/content/authors/repositories.py`、`app/content/review/{schemas,service}.py`、`app/router.py`；Test `tests/integration/{test_admin_access,test_author_leave,test_account_events}.py`、`tests/integration/test_review_privacy.py` 的出口表；接口客户端
- Interfaces: 路由与字段见 design；`ProfileReviewService.list(page, page_size)`、`approve(profile_id, seen)`、`give_back(profile_id, seen, reason)`，`profileId` 放请求正文、不进网址（D23）；`_clean_reason` 与「等锁最多 5 秒」从 `review/service.py` 共用，不另写；code `profile_busy`
- RED: 规格每个场景；两个窗口一个通过一个退回恰有一个成功；从未公开过的作者、不在名单里的作者不在列表里；各种身份和用错请求方法对每个新路由的结果与文章审核相同；响应里没有账号编号；退出（两种方式）与注销后四列的内容在全库找不到，等待的笔名别人可以用；退出与通过同时到达两个请求都有结果。
- GREEN: 路由用 `OwnerRoute` 与 `require_owner`；`seen` 不符或不在等待 → 409 `review_gone`。先找行拿到账号，再锁名单行、（通过时）`pen-names`、资料行，拿到之后重新判断；行不在也是 `review_gone`。
- Verify: `uv run pytest tests/integration/test_profile_reviews.py tests/integration/test_admin_access.py tests/integration/test_review_privacy.py tests/integration/test_author_leave.py tests/integration/test_account_events.py tests/integration/test_review_while_busy.py`
- Commit: `feat(api): let the site owner review names and bios`

### Task 7: 资料页与编辑页
- OpenSpec tasks: 3.1、3.2
- Proves: author-profile / 资料页写明公开了没有、编辑页说明署名、作者公开资料；post-review / 资料修改的次数
- Files: Modify `features/post-authoring/{ProfileForm,BylineNote,SaveStatus}.tsx`、`messages.ts`、`reasons.ts`、`serverReasons.json`、`lib/admin-api.ts` 与测试；Create `apps/web/e2e/profile-review.spec.ts`
- Interfaces: `AdminFailure` 加 `{kind: 'profile_limit'; limit: number; until?: number}`，写法同 `submit_limit`；`penNameOf(profile)` 在等待时给 `proposal.name`
- RED: 文字表每一行，两种语言；退回时输入框里是自己填的；主页打不开时地址不是链接；站长页面的快照不变；接口不带新字段时（旧版后端）页面和现在一样。e2e：改名 → 匿名看仍是旧名 → 站长用接口通过 → 新名；中英文，390 与 1280 宽；320px 没有横向滚动；键盘能走完；axe 没有严重问题；截图存 `.superpowers/shots/`，用示例文章，中英文各一套（只在设了 `SCREENSHOTS` 时存）。
- GREEN: 输入框的初始值：有 `proposal` 用它，否则用公开的；「改过没有」和它比。状态文字放在表单最上面，存完以后变了读屏读得到。后端两句给站长的提示登记进 `messages.ts`，页面由后台那一块用。
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring src/lib src/app/write`；`tsc --noEmit`、`eslint`、`prettier --check`；`make e2e E2E_ARGS="e2e/profile-review.spec.ts e2e/authors.spec.ts e2e/write-review.spec.ts"`；`make api-contract`
- Commit: `feat(web): tell writers their new name waits for the site owner`

### Task 8: 收尾
- OpenSpec tasks: 3.3、3.4
- Proves: 全部
- Files: Modify `docs/baseline/prod.md`（能力地图 `post-review` 一行加「笔名和简介」）、`deploy/README.md`（待审核提醒：也可能是资料修改；一个人 24 小时最多 20 封）；Create `openspec/changes/add-profile-review/verification.md`
- Interfaces: 无
- RED: 无新测试（文档与验证任务）
- GREEN: 合最新 origin/main（普通 merge），迁移接到最后一个后面，重新生成接口客户端；`add-open-writing` 已合入时，在 `create_profile` 里调 `refuse_taken_name`（次序在名额锁 `writers` 之后）并加测试「开始写作时用别人等待通过的笔名」得 `name_taken`；它后合入则由它加
- Verify: 「列出全部」的几类测试（计数器、写作路由、接口清单、数据库的表）；草稿 PR 上的 `make check` 与 `make e2e`
- Commit: `docs(spec): record the evidence of add-profile-review`

### Task 9: 审核页交回看到的资料（先合 `origin/feature/add-blog-admin-web` 来做，PR 正文写明等 PR 58 先合）
- OpenSpec tasks: 3.5
- Proves: post-review / 审核页写明会一起公开的资料、文章带着新笔名一起审（看的时候资料变了）
- Files: Modify `apps/web/src/lib/admin-api.ts`、`apps/web/src/features/blog-admin/Review.tsx`、它的 `messages.ts` 与测试、`apps/web/e2e/` 里后台审核的用例
- Interfaces: `approve(id, profileSeen)`；`AdminFailure` 加 `profile_changed`，`failureKey` 加 `profile_changed`、`profile_missing`、`name_taken` 的说法；去掉确认框里「可以不署名通过」那句（`approveUnsigned`），没有资料时写 `profile_missing` 那一句、不给通过
- RED: 规格「审核页写明会一起公开的资料」每个场景，两种语言；通过的请求带着详情里的 `seen`；得到 `profile_changed` 时提示那一句、重新读一次、不说成已通过，再点一次带的是新的 `seen`；`name_taken`、`profile_missing` 各有说法；笔名和简介只当文字显示，不当代码。端到端：站长打开 → 作者改资料 → 站长点通过得到提示 → 再看一遍后通过，文章公开；390 与 1280 宽，中英文截图。
- GREEN: 资料那一块单独一个组件，放在文章信息下面；`profile.first || profile.changed` 才显示。文字照 design「审核页的文字」。重新读时页面上的文章留着，提示读屏读得到。
- Verify: `pnpm --dir apps/web exec vitest run src/features/blog-admin src/lib`；端到端在 GitHub 上跑
- Commit: `fix(web): send back the profile the site owner read`

## Review Focus

1. 有没有哪个公开出口会出现没通过的笔名、简介，或没有已发布文章的作者。
2. 站长看的时候资料变了，公开的是不是他看到的那一份。
3. 站长自己的资料行为有没有变化。
4. 两个人抢同一个笔名的每一种次序，以及锁的次序会不会成环。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1、1.2 | 1 |
| 1.3 | 2 |
| 1.4 | 3 |
| 1.5 | 4 |
| 2.1 | 5 |
| 2.2、2.3 | 6 |
| 3.1、3.2 | 7 |
| 3.3、3.4 | 8 |
| 3.5 | 9 |
