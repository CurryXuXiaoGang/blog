# Implementation Plan: add-author-profiles

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。步骤用 RED → GREEN → Verify → Commit。

Spec: openspec/changes/add-author-profiles/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 读者看得到署名与作者主页。

**Architecture:** 新表 `author_profiles`（空归属 = 站长）；`content/authors/` 三层；公开查询左连接资料表带出 `{name, handle}`。

**Tech Stack:** FastAPI、SQLAlchemy 2 异步、Alembic、Next.js 16 / React 19、pytest、Vitest、Playwright。零新依赖。

## 实施前置与占位符

`add-post-ownership`、`add-post-language`、`add-post-sharing` 已合入 main。

路径与函数名按 2026-12-31 的 main、语言与分享分支和前序批次的计划写；apply 前用 `/openspec-update-change` 按合入后的代码核对。后端测试命令在 `apps/api` 下运行；测试账号沿用 `tests/integration/admin_client.py`（`AUTHOR` 站长、`STRANGER`，第 1 批加的 `WRITER`、`WRITER_B`、`add_writer`）。

| 占位符 | 含义 | 来源 |
|---|---|---|
| MIGRATION_REV | 本迁移的 revision | 0012 |
| MIGRATION_PREV | down_revision | 0011 |

占位符未替换不得 apply（gate-apply 会检查）。

**实施时的值**：迁移 0012，接 0011。

## Global Constraints

- 「**绿灯 = `make check` 通过。**」（arch.md §2）；端到端用 `make e2e`。全量命令排队执行：`lockf -k -t 3600 /tmp/curryxu-full-check.lock <命令>`。
- 「`repositories` 是**唯一**发 SQL 的地方。」「`core` 不得依赖 `content`」（arch.md §3）
- 「迁移必须向前兼容」「已应用的迁移文件不得修改」（arch.md §3）
- 「**不记录密码、令牌、手机号、证件号与完整请求体**」（arch.md §4）；本计划另外不记账号编号、不新增应用日志。
- 「strict」「禁止 `any`」；前端接口调用经生成客户端（arch.md §3、§4）
- 「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」（arch.md §5、sdd-standard §4）
- 「组件里**禁止写死**色值、字号、间距、圆角」；320px 无横向滚动；可点击元素移动端 44×44（docs/baseline/design.md §2.1、§7、§8）
- 每个 Task：先写失败测试并确认按预期失败，再写最小实现（sdd-standard §4）。

- 功能开关（design D12）默认关：后端 `Settings.author_profiles_enabled`（环境变量 `AUTHOR_PROFILES_ENABLED`）；关闭时的行为见规格「作者资料功能开关」，每个 Task 对开、关两种情况都要有测试。

## Review Focus

1. 笔名含 `<`、引号、表情或 30 个汉字：原样当文字显示，320px 不撑宽（Task 3、5）。
2. 两个请求同时把笔名改成同一个：一个成功一个得到字段错误，不是 500（Task 5）。
3. `/authors/linyi`（无斜杠）301/308 到带斜杠地址；大写或超长地址是 404 不是 500（Task 4）。
4. 作者列表接口超时：首页仍在 200 内给出文章列表（Task 4）。
5. 一篇文章归属账号没有资料：列表、详情、订阅不报错（Task 2）。

## Tasks

### Task 1: 资料表与公开作者接口
- OpenSpec tasks: 1.1、1.2
- Proves: author-profile / 作者公开资料、作者主页
- Files: Create `apps/api/alembic/versions/<日期>_0012_author_profiles.py`、`apps/api/app/content/authors/{__init__,models,repositories,service,router,schemas}.py`；Modify `app/router.py`、`app/models.py`；Test `tests/integration/test_migrations.py`、Create `tests/integration/test_author_profiles.py`
- Interfaces: `class AuthorProfile(TimestampMixin, Base)`：`author_profiles(id uuid pk, user_id text null, handle text, name text, bio text)`；`PublicAuthor{handle, name, bio, post_count}`；`GET /api/v1/authors -> {items: list[PublicAuthor]}`（只含 post_count≥1，站长第一，其余按最早 published_at）；`GET /api/v1/authors/{handle} -> PublicAuthor | 404`
- RED: `test_作者公开资料__站长的初始资料`（升级后有一行 `user_id IS NULL, handle="curry", name="curry", bio=""`）；`test_作者公开资料__公开接口不带账号信息`（扫描两接口正文不含 `WRITER`）；`test_作者主页__没有已发布文章`（详情 200、post_count 0、列表里没有）；`__不存在`（404）。预期失败：表与路由不存在。
- GREEN: 迁移：建表、`unique(handle)`、`unique(lower(name))`、`unique(user_id) NULLS NOT DISTINCT`、check `handle ~ '^[a-z0-9-]{2,30}$'`、插入站长行。公开接口走 `cached_json`。
- Verify: `uv run pytest tests/integration/test_migrations.py tests/integration/test_author_profiles.py tests/unit/test_layering.py`
- Commit: `feat(api): give every author a public profile`

- 评审补充（开关）: 本 Task 一并做 OpenSpec task 1.4：`core/config.py` 加开关，`deploy/cfn/app.yaml` 参数 `AuthorProfilesEnabled`（默认 `'false'`）与 api 容器环境变量，`deploy/release.sh` 显式传模板默认值，`deploy/tests` 断言；`docker-compose.yml` 与 `scripts/e2e.sh` 让 e2e 打开。

### Task 2: 列表与详情带署名
- OpenSpec tasks: 1.3
- Proves: post-listing / 首页最新文章列表（没有资料的归属）
- Files: Modify `app/content/{repositories,services,schemas,routers}.py`；生成 `apps/api/openapi.json`、`apps/web/src/lib/api-client/`（`make api-client`）；Test `tests/integration/test_post_list_api.py`、`test_post_detail_api.py`
- Interfaces: `class Byline(CamelModel): name: str; handle: str`；`PostSummary.author: Byline | None`；`GET /api/v1/posts?author=<handle>`（未知 handle 返回空列表）
- RED: `test_首页最新文章列表__署名`（甲文 `author == {"name": "林一", "handle": "linyi"}`，站长文为 curry）；`__没有资料的归属`（`author is None`）；`test_作者主页__只列本人已发布的文章`（`?author=linyi` total 2）。预期失败：缺字段。
- GREEN: `list_published`/`find_published` 左连接 `AuthorProfile`，条件 `Post.user_id.is_not_distinct_from(AuthorProfile.user_id)`；连接不得改变行数与排序。
- Verify: `uv run pytest tests/integration/test_post_list_api.py tests/integration/test_post_detail_api.py tests/integration/test_post_browsing_api.py && make -C ../.. api-contract`
- Commit: `feat(api): say who wrote each post`

### Task 3: 列表项与文章页署名
- OpenSpec tasks: 2.1、2.2
- Proves: post-listing / 署名链接；post-reading / 文章页署名
- Files: Modify `apps/web/src/features/post-listing/{PostList.tsx,PostList.module.css}`、`features/post-reading/{Article.tsx,ArticleView.tsx,post.module.css}`、`lib/i18n/messages.ts`；Test `app/page.test.tsx`、`features/post-reading/Article.test.tsx`
- Interfaces: `ArticleView` 加可选 `author?: {name: string; handle: string; bio: string} | null` 与 `linkAuthor?: boolean`；预览传 `linkAuthor={false}`
- RED: `首页最新文章列表 署名链接`：链接名「林一」，`href="/authors/linyi/"`；`author: null` 时无链接。`文章页署名 署名与关于作者`；`简介为空或没有资料`。预期失败：找不到链接。
- GREEN: 元信息行内放 `<a href={`/authors/${handle}/`}>`；「关于作者」在 `related` 之前，简介来自 `getAuthor(handle)`（读不到只显示笔名）。笔名不设 `lang`、不翻译。
- Verify: `pnpm --dir apps/web exec vitest run src/app/page.test.tsx src/features/post-reading`
- Commit: `feat(web): show bylines`

### Task 4: 作者主页与首页卡片
- OpenSpec tasks: 2.3、2.4
- Proves: author-profile / 作者主页；post-listing / 首页作者列表
- Files: Create `apps/web/src/app/authors/[handle]/{page.tsx,page.test.tsx}`、`features/author-profile/{index.ts,AuthorPage.tsx}`、`e2e/authors.spec.ts`；Modify `proxy.ts`、`proxy.test.ts`、`app/page.tsx`、`features/post-listing/AuthorCard.tsx`
- Interfaces: `AuthorCard({authors}: {authors: PublicAuthor[] | null})`：`null` 或长度 ≤ 1 → 现有内容（长度 1 时名字链到主页）
- RED: `作者主页 只列本人已发布的文章`、`还没有已发布文章`、`读取失败`；`首页作者列表` 三个场景；`proxy.test`：`/authors/nobody/` 404、`/authors/linyi` 308 或 301 到带斜杠、上游 500 时 503。
- GREEN: 页面仿 `app/page.tsx` 的分页与读取失败；代理仿文章分支：调 `getAuthor` 决定 200/404/503。首页卡片两位以上时简介用新文案「这里记录技术思考与学习笔记。」（英文 Notes on technology and things I’m learning.）加「作者」列表。
- Verify: `pnpm --dir apps/web exec vitest run src/app src/proxy.test.ts`；`make e2e E2E_ARGS="e2e/authors.spec.ts"`（含 320px、390px 点击区域、axe）
- Commit: `feat(web): add author pages`

### Task 5: 作者维护资料
- OpenSpec tasks: 3.1
- Proves: author-profile / 维护自己的资料
- Files: Modify `content/authors/{service,repositories,router,schemas}.py`、`app/content/admin_router.py`；生成 `apps/api/openapi.json`、`apps/web/src/lib/api-client/`（`make api-client`）；Test `tests/integration/test_author_profiles.py`、`test_admin_ownership.py`（`ISOLATION_CASES`）
- Interfaces: `GET /api/v1/admin/profile -> {handle, name, bio} | 404 profile_missing`；`PUT /api/v1/admin/profile {name, bio} -> 同上`；归属取 `current_writer(request).owner_id`；校验错误沿用 `ValidationFailed` 的 `errors[{field, code}]`，code：`name_length`、`name_taken`、`name_reserved`、`bio_length`
- RED: `test_维护自己的资料__改笔名`；`__重名与保留名`（`CURRY`、`已注销的作者`、`Former author`）；`__未登录与无权`（401/403）；并发改同名一成一败。
- GREEN: 去首尾空白；唯一性靠索引，捕获 `IntegrityError` 转 `name_taken`；保留名常量 `RESERVED_NAMES = {"已注销的作者", "former author"}`（小写比较）。
- 评审补充: 重名按约束名识别（不泛捕 IntegrityError）；没有资料时 PUT 得 404 profile_missing、不新建；关闭时 404 profiles_off。
- 评审补充: 笔名拒绝 Unicode 格式字符（Cf 类，含零宽字符），code `name_invalid`；用例用零宽字符仿冒「curry」。
- Verify: `uv run pytest tests/integration/test_author_profiles.py tests/integration/test_admin_ownership.py`
- Commit: `feat(api): let authors edit their public name`

### Task 6: 资料页与编辑页说明
- OpenSpec tasks: 3.2、3.3
- Proves: author-profile / 维护自己的资料、编辑页说明署名
- Files: Create `apps/web/src/app/write/profile/page.tsx`、`features/post-authoring/{ProfileForm.tsx,ProfileForm.test.tsx,BylineNote.tsx}`；Modify `Editor.tsx`、`PostTable.tsx`（入口「我的主页」）、`lib/admin-api.ts`、`next.config.ts`（`/write/profile` 加 `frame-ancestors`）、`next-config.test.ts`；Test `Editor.test.tsx`、`e2e/authors.spec.ts`
- Interfaces: `admin-api.ts`: `profile(): Promise<AdminResult<Profile>>`、`saveProfile({name, bio})`
- RED: `维护自己的资料 重名与保留名`（错误关联到笔名框、输入保留）；`编辑页说明署名 打开编辑页`、`资料读不出来`（自动保存测试照过）。
- GREEN: 说明文字逐字按规格；页面沿用写作页的续期与身份提示组件。
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring src/next-config.test.ts`；`make e2e E2E_ARGS="e2e/authors.spec.ts"`
- Commit: `feat(web): edit the public profile`

### Task 7: 能力地图与全量验证
- OpenSpec tasks: 4.1
- Proves: 全部
- Files: Modify `docs/baseline/prod.md` §3（加 `author-profile`）
- Interfaces: 无
- RED: 纯文档例外；替代验证为对照 design.md
- GREEN: 表格加一行。
- Verify: 仓库根 `make check` 与 `make e2e` 通过，命令、结果、SHA 写入 verification.md
- Commit: `docs: add author-profile to the capability map`

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1、1.2 | 1 |
| 1.3 | 2 |
| 2.1、2.2 | 3 |
| 2.3、2.4 | 4 |
| 3.1 | 5 |
| 3.2、3.3 | 6 |
| 4.1 | 7 |
