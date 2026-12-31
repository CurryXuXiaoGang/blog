# Implementation Plan: add-post-tags

Spec: openspec/changes/add-post-tags/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 作者给文章加标签；读者按标签、按月份找文章。

**Architecture:** 标签存为 `posts` / `post_working_copies` 的数组列，随草稿与发布走；匹配键只在 api 计算。读者端是服务端渲染的 `/tags`、`/archive`，用查询参数定位。

**Tech Stack:** FastAPI、SQLAlchemy、Alembic、PostgreSQL 16；Next.js 16、React 19、Vitest、Playwright。不加依赖。

## Global Constraints

- 「**绿灯 = `make check` 通过。**」（arch §2）
- 「迁移必须向前兼容」「**已应用的迁移文件不得修改**」（arch §3）
- 「`repositories` 是**唯一**发 SQL 的地方」「`features` 之间只能通过各自的 `index.ts` 互相引用」（arch §3）
- 「公开 GET 要返回合理的 `Cache-Control` 与 `ETag`」（arch §3）
- 「`strict` 打开；禁止 `any`」「禁止：组件内散落 `fetch`」（arch §4）
- 「**不 mock 数据库**」「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称」（arch §5）
- 「组件里**禁止写死**色值、字号、间距、圆角」（docs/baseline/design.md §2.1）；触屏目标 44×44；320px 不横向滚动。
- 「每个 Task 走 TDD」（sdd-standard §4）；提交用 feat / fix / test。

## Review Focus

- 旧格式的本机备份（没有 `tags`）：恢复后不清掉标签，丢弃能删掉它 → Task 4。
- 只改标签后点「更新」：读者要看到新标签（不能被「没有变化」提前返回）→ Task 2。
- 标签里只有空白、或两个只差全半角：发布后不出现空标签和重复 → Task 2。
- `/tags?name=a&name=b`、`?month=` 重复给出：404 而不是 500 → Task 8、9。
- 中文输入法里按逗号、回车选词：不误加 → Task 5。

## Tasks

每个 Task 末尾提交一次（`git add` 列出的文件，Conventional Commits）。后端单测命令：`cd apps/api && uv run pytest <路径>`；前端：`pnpm --dir apps/web exec vitest run <路径>`。每个测试先跑到按预期失败，再实现到通过。

### Task 1: 迁移与模型列（先证明，再往下做）
- OpenSpec tasks: 1.1
- Proves: post-authoring / 标签随发布生效（旧版本兼容是它的前提）
- Files: 新增 `apps/api/alembic/versions/20261230_0009_post_tags.py`；改 `apps/api/app/content/models.py`；测试 `apps/api/tests/integration/test_migrations.py`
- Interfaces: `Post.tags`、`Post.tag_keys`、`PostWorkingCopy.tags`：`Mapped[list[str]]`，`ARRAY(Text)`（`sqlalchemy.dialects.postgresql`），`server_default="{}"`，NOT NULL
- RED: `test_标签随发布生效__旧版本的写法在新结构上仍可写`：升级到 head 后，用不含新列的原始 SQL 插入 `posts` 与 `post_working_copies` 各一行并更新，读回 `tags = '{}'`。失败原因：列不存在
- GREEN: `revision = "0009"`，`down_revision = "0008"`（`0009` 归本 change）；三次 `op.add_column`；downgrade 删列
- Verify: `uv run pytest tests/integration/test_migrations.py` 全过（含 `command.check`）。**不过就停下，回到 design D1。**

### Task 2: 标签规则与写作接口
- OpenSpec tasks: 1.2
- Proves: post-authoring / 标签的限制、标签随发布生效
- Files: 新增 `apps/api/app/content/tags.py`、`apps/api/tests/unit/test_tags.py`；改 `admin_schemas.py`、`admin_service.py`、`repositories.py`；改 `apps/web/src/features/post-authoring/serverReasons.json`、`messages.ts`（`tagLimit`：`最多 {n} 个标签` / `Up to {n} tags`）、`reasons.ts`；测试 `tests/integration/test_admin_save.py`、`test_admin_publish.py`、`test_admin_unpublish_discard.py`、`test_admin_posts.py`、`reasons.test.ts`
- Interfaces:
  - `tag_key(name: str) -> str`：`"".join(unicodedata.normalize("NFKC", name).split()).casefold()`
  - `clean_tags(raw: Sequence[str]) -> tuple[list[str], list[str]]`：返回（显示名，键），显示名为 `" ".join(name.split())`，丢掉键为空的，按键保留首个
  - `PostInput.tags: list[str] | None = None`；`AdminPostSummary.tags: list[str]`
- RED（名称与断言）:
  - `test_标签的限制__同一个标签的写法`：`clean_tags(["FastAPI", "ｆａｓｔ　api", " 机器  学习 ", "机器学习", "　"]) == (["FastAPI", "机器 学习"], ["fastapi", "机器学习"])`
  - 超限：6 个 → 400 `tags` / `too_many`；31 码点、原文超 150 码点 → `too_long`；含 `\n` → `invalid_format`；30 个汉字与 30 个 emoji → 200
  - 不带 `tags` 的保存保持原标签；不带 `tags` 的新建为 `[]`
  - 保存只改标签：`hasUnpublishedChanges` 为真，公开侧 `posts.tags` 不变
  - 只改标签后发布：`posts.tags`、`tag_keys` 更新，`updated_at` 不变；再发布一次版本号不变
  - 放弃修改回到线上标签；删除草稿后工作稿 `tags == []`
- GREEN: `check_fields` 里：`tags` 非 None 时 `len > 5` 报 `too_many`（message `最多 5 个标签`），每项原文过 `_NOT_IN_A_LINE`、原文 ≤150 且整理后 ≤30；句子里的数字用 f-string（`f"最多 {limit} 个标签"`），登记的是 `最多 {} 个标签`。`repositories.insert_working_copy` 丢掉值为 None 的键（代存草稿的 `replace_drafts` 也走它，`tags=None` 直接写会违反 NOT NULL），`save` 跳过 None 的 `tags`；`discard` 复制 `post.tags`，`delete_draft`（合并后是 `_empty`）清空 `tags`。`_has_unpublished_changes` 另比 `clean_tags(copy.tags)[0] != post.tags`；`publish` 里 `touch_updated_at` 只看原四项（把四项比较单独提成函数），提前返回看两者。`insert_post` / `update_post` 写 `tags`、`tag_keys`。整理不放进 `check_publishable` 的字段循环。前端：`TOO_LONG` 加 `tags` → `maxChars n=30`，code `too_many` → `tagLimit n=5`
- Verify: 上述 pytest 文件与 `test_reasons_registered.py`、`reasons.test.ts` 全过

### Task 3: 用过的标签、详情带标签、接口客户端
- OpenSpec tasks: 1.3、3.1（接口部分）
- Proves: post-authoring / 用过的标签只给作者；post-reading / 公开文章详情接口
- Files: 改 `admin_router.py`、`admin_service.py`、`admin_schemas.py`、`repositories.py`、`schemas.py`、`services.py`、`tests/integration/posts_factory.py`（`make_post(..., tags: Sequence[str] = ())`，同时写 `tag_keys`）；重新生成 `apps/api/openapi.json` 与 `apps/web/src/lib/api-client/`；改 `apps/web/src/lib/admin-api.ts`
- Interfaces: `GET /api/v1/admin/tags` → `AdminTags{items: list[str]}`；`PostDetail.tags: list[str]`；`AdminApi.tags(): Promise<AdminResult<{items: string[]}>>`
- RED: 作者得到含草稿与线上标签、按键合并、按篇数从多到少的列表，已删除草稿的不在内；未登录 401、非作者 403；详情接口返回按原顺序的 `tags`，无标签为 `[]`
- GREEN: service 读未删除工作稿与其 `posts` 行的标签，在内存里用 `clean_tags` 合并计数
- Verify: `uv run pytest tests/integration/test_admin_access.py tests/integration/test_admin_posts.py tests/integration/test_post_detail_api.py`；`make api-client` 后 `make api-contract` 通过

### Task 4: 标签进入保存流程
- OpenSpec tasks: 2.1
- Proves: post-authoring / 标签随发布生效 / 两台设备改标签；未保存内容的本机备份；编辑页的新建与载入；正在编辑的草稿已被删除
- Files: 改 `lib/admin-api.ts`、`features/post-authoring/{saveController.ts,backup.ts,Editor.tsx,ConflictPanel.tsx,SaveStatus.tsx,messages.ts}`；对应 `*.test.ts(x)`
- Interfaces: `PostFields.tags: string[]`；`BLANK.tags = []`；`Backup.tags?: string[]`；`FIELD_KEYS.tags = 'fieldTags'`（`标签` / `Tags`）
- RED: 只改 `tags` 即 dirty 并保存；`same` 比较内容而非引用；别处只改标签时出现冲突界面且列出两组（中文用「、」、英文用「, 」连接，空为「（空）」）；只有标签的新文章会创建；带 `tags` 的备份可恢复；**没有 `tags` 字段的旧备份**：与服务器其余相同则静默丢弃，恢复后沿用当前标签，`discardBackup` 能删掉它
- GREEN: `pick`、`same` 带上 `tags`；`parse` 接受缺省或字符串数组；`Editor` 的 `unsaved()` 把缺的 `tags` 补成 `post?.tags ?? []`；`discardBackup` 比较时缺省值取对方的
- Verify: `vitest run src/features/post-authoring` 全过

### Task 5: 标签输入
- OpenSpec tasks: 2.2
- Proves: post-authoring / 编辑标签、标签的限制 / 页面上到上限、用过的标签只给作者 / 列表读不到
- Files: 新增 `features/post-authoring/{TagField.tsx,TagField.test.tsx,tagKey.ts}`；改 `Editor.tsx`、`messages.ts`、`write.module.css`
- Interfaces: `tagKey(name: string): string`（`normalize('NFKC').replace(/\s/gu, '').toLowerCase()`）；`TagField({ value: string[], used: string[] | null, readOnly: boolean, error?: string, onEdit(tags: string[]): void })`（`used === null` 表示读不到）
- RED: 回车、`,` `，` `、`、「添加」、焦点离开标签区各能添加；`isComposing` 或 `keyCode 229` 的回车与组字中的逗号不添加；重复与超过 30 码点、第 6 个不添加并写出原因；输入与已用标签同键时用已用写法；点建议项添加且不触发失焦添加；删除按钮名「删除标签 X」；`role="status"` 读出已添加 / 已删除；英文界面文字
- GREEN: 组件放在摘要与地址之间；建议项按输入过滤、去掉已选、最多 10 个，`onPointerDown` 里 `preventDefault`。措辞见 design.md「界面措辞」。进编辑页时调一次 `api.tags()`
- Verify: `vitest run src/features/post-authoring/TagField.test.tsx`

### Task 6: 文章页与预览显示标签
- OpenSpec tasks: 3.1
- Proves: post-reading / 文章页的标签
- Files: 改 `features/post-reading/{Article.tsx,ArticleView.tsx,post.module.css,Article.test.tsx}`、`features/post-authoring/Preview.tsx`、`Preview.test.tsx`
- Interfaces: `ArticleView` 增 `tags: string[]`、`linkTags?: boolean`；链接 `` `/tags?${new URLSearchParams({ name })}` ``
- RED: 两个标签按序出现在日期下、是链接、`lang="zh-CN"`；无标签时没有列表元素；预览里是文字不是链接
- GREEN: `<ul>` 胶囊用 `--radius-sm`、`--border`、`--text-sm`；1024px 以下链接高 `--tap-target`
- Verify: `vitest run src/features/post-reading src/features/post-authoring/Preview.test.tsx`

### Task 7: 公开浏览接口
- OpenSpec tasks: 4.1
- Proves: taxonomy / 全部标签页、单个标签的文章、按月归档页（数据部分）
- Files: 改 `routers.py`、`services.py`、`repositories.py`、`schemas.py`、`app/router.py`（挂载）；新增 `tests/integration/test_post_browsing_api.py`；重新生成接口客户端
- Interfaces: `GET /api/v1/posts?tag=&month=`；`GET /api/v1/tags?name=` → `TagList{items:[{name,count}]}`；`GET /api/v1/months` → `MonthList{items:[{month,count}]}`
- RED: 只统计已发布；草稿与下线独有的标签不出现；写法取最新发布那篇；篇数降序、同数按键；`tag` 全半角与大小写命中；`tag=%00`、空串 → 0 篇、200；`2026-11-30T17:00:00Z` 归 `2026-12`；`month=2026-13` 400；304 可用
- GREEN: 过滤 `Post.tag_keys.contains([tag_key(tag)])`（含控制字符或键为空直接返回空）；标签统计用 `func.unnest(Post.tag_keys, Post.tags).table_valued("key","name").render_derived()`；月份先在子查询里算 `to_char(timezone('Asia/Shanghai', published_at), 'YYYY-MM')` 再分组；响应用 `cached_json`
- Verify: `uv run pytest tests/integration/test_post_browsing_api.py tests/integration/test_post_list_api.py`

### Task 8: /tags 页（先证明查询参数往返）
- OpenSpec tasks: 4.2、4.3
- Proves: taxonomy / 全部标签页、单个标签的文章、分页与读取失败、语言与标题
- Files: 新增 `app/tags/page.tsx`、`page.test.tsx`、`features/post-browsing/{index.ts,TagIndex.tsx,browse.module.css}`、`apps/web/e2e/post-browsing.spec.ts`；改 `features/post-listing/Pagination.tsx`、`lib/i18n/messages.ts`、`lib/i18n/DocumentTitle.tsx`
- Interfaces: `Pagination` 的 `base` 可带查询（含 `?` 时用 `&page=`，第 1 页同现状）；`DocumentTitle({ k, v? })`
- RED: 先写端到端用例 `单个标签的文章__带符号与中文的地址往返`：标签 `机器学习`、`C#`、`A/B`、`问&答`、`a+b`，从链接点进去与直接打开编码地址都是 200 且标题正确；再写页面测试：列表与篇数、空、`name` 为空 / 数组 / 无匹配 404、page 越界 404、读取失败 200 加重试、中英文标题
- GREEN: 照 `app/page.tsx` 的写法（`cache`、`notFound()`、`logReadFailure`）；先取 `tags?name=`，空则 404，再取 `posts?tag=`；标题里用接口给的写法
- Verify: `vitest run src/app/tags`；本机只单独跑 `make e2e E2E_ARGS="e2e/post-browsing.spec.ts"`。**往返用例不过就停下，回到 design D10。**

### Task 9: /archive 页与首页入口
- OpenSpec tasks: 4.4、4.5
- Proves: taxonomy / 按月归档页、分页与读取失败、首页入口、语言与标题
- Files: 新增 `app/archive/page.tsx`、`page.test.tsx`、`features/post-browsing/{MonthIndex.tsx,monthLabel.ts}`；改 `app/page.tsx`、`page.test.tsx`、`features/post-listing/HomeLayout.module.css`、`messages.ts`
- Interfaces: `monthLabel(lang: Lang, month: string): string`：zh `2026 年 12 月`，en `December 2026`
- RED: 默认最新月份；指定月份；不在月份列表里（`2000-01`、`2026-13`、`abc`、数组）404；没有文章与读取失败；首页两个链接在有文章、空、读取失败三种情况下都在；页眉入口不变
- GREEN: 先取 `months`，当前月取参数或首项，再取 `posts?month=`；版式按 design.md D11（当前月份链接带 `aria-current="page"`）；首页把 h2 与两个链接包进标题行，分隔线移到外层
- Verify: `vitest run src/app/archive src/app/page.test.tsx`

### Task 10: 端到端、能力地图与全量检查
- OpenSpec tasks: 5.1、5.2
- Proves: taxonomy / 手机宽度与可访问性、首页入口 / 从首页进入
- Files: 改 `apps/web/e2e/post-browsing.spec.ts`
- Interfaces: 无新增
- RED: 手机视口完整流程（加标签 → 发布 → 点标签 → 归档）；320px 宽、根字号 16px 与 32px 下，30 字符长标签在两页、文章页与编辑页换行且无横向滚动；两页有数据与空数据在深浅色下 axe 无 serious / critical；首页两链接 ≥ 44×44
- GREEN: 只修这些用例暴露的样式问题
- Verify: `make check` 通过，本机单独跑 `e2e/post-browsing.spec.ts`，结果写入 verification.md；完整 `make e2e` 由草稿 PR 上的 GitHub 检查跑（本机一次只能跑一套，几个 change 同时在做。实施时 GitHub 暂时推不上去，另在本机分两半跑过完整 e2e；GitHub 那次合并前仍要过）

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 1.3 | 3 |
| 2.1 | 4 |
| 2.2 | 5 |
| 3.1 | 3、6 |
| 4.1 | 7 |
| 4.2、4.3 | 8 |
| 4.4、4.5 | 9 |
| 5.1、5.2 | 10 |
