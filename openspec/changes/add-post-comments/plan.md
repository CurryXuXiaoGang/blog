# Implementation Plan: add-post-comments

Spec: openspec/changes/add-post-comments/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 评论、举报与审核。
**Architecture:** 现有单体内加 `app/content/interactions/`；限流在后端进程内；不新增云资源。
**Tech Stack:** FastAPI、SQLAlchemy 异步、Alembic、PostgreSQL 16、Next.js 16、React 19。零新依赖。

> 由 add-post-interactions 按批拆出；Task 编号沿用拆分前。开工前确认 design.md 的上线门禁。

## Global Constraints

- arch.md §2：「**绿灯 = `make check` 通过。**」端到端另跑 `make e2e`。
- arch.md §3：「`routers → services → repositories → models`」；「`repositories` 是**唯一**发 SQL 的地方。」
- arch.md §3：「列表接口分页：`page` 与 `page_size`（默认 10，最大 50）。」「错误响应统一用 RFC 9457 `application/problem+json`。」
- arch.md §3：「时间一律 `timestamptz`（UTC），每张表有 `created_at` 与 `updated_at`。」「已应用的迁移文件不得修改。」
- arch.md §4：「不记录密码、令牌、手机号、证件号与完整请求体」；账号编号也不进日志（integration-curryxu）。
- arch.md §5：「测试名包含 Requirement 或 Scenario 的名称。」「**不 mock 数据库**」。
- arch.md §6：文章页首屏 JS（gzip，含框架）≤ 150 KB。
- docs/baseline/design.md §2.1：「组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。」
- docs/baseline/design.md §7、§8：WCAG 2.2 AA；移动端点击范围 44×44；320px 无横向滚动条。§9：中英两套，不用感叹号和表情符号。
- sdd-standard §4：每个 Task 先写失败测试并确认按预期失败。
- 作者退出写作并保留文章时删其在这些文章下的评论（design D37）：Task 12 提供 `async def erase_author_comments(session, user_id, post_ids)`，测试两个场景；本批新增限流计数器登记进定时清除。
- 评论开关 `COMMENTS_ENABLED` 默认 `false`（design D33）：Task 11、13、14 各先写默认关闭的用例；其余测试与 e2e 显式打开；`deploy/` 模板不设它。
- 迁移文件名日期与序号取实施当天和当时的单一迁移头（下文写作 `..._post_view_counts` 等后缀，序号不预定）。

所有后端命令在 `apps/api` 下执行。提交用 Conventional Commits。

- 阅读量上线后文章页首屏脚本实测 150,870 B（gzip），上限 153,600，只余 2,730 B：本批新组件必须按需加载。

## Review Focus

1. 读者在登录过期时提交写了很久的评论：续期、跳登录再回来，文字还在（Task 13）。
2. 昵称为空、只含空格、含右向控制字符或超长：不能冒充「作者」标记、不撑破版面（Task 5、13）。
3. 文章改了 slug：旧 slug 页面跳转后，评论、点赞、阅读量跟着文章走（Task 3、11）。
4. 评论正文含超长无空格串或大量换行：320px 不横向滚动，不把页面撑成几十屏（Task 13）。

## Tasks

### Task 11: 评论读写接口
- OpenSpec tasks: 6.1
- Proves: post-comments / 所有人可读、只有登录读者能评论、回复只有一层、首条评论先审后发、删除自己的评论、评论按纯文本显示（长度）
- Files: Create `interactions/{comments_router,comments_service,comments_repository,authorship}.py`、迁移 `*_comments.py`、`tests/integration/test_comments.py`、`tests/unit/test_comment_rules.py`；Modify `models.py`、`router.py`、`views_service.py`（stats 增 `comments`）、生成物
- Interfaces: `GET /api/v1/posts/{slug}/comments?page -> {items:[{id,nickname,isPostAuthor,body,createdAt,state:'visible'|'hidden'|'deleted',replies:[...]}], page, pageSize, total}`（占位项 `nickname`、`body` 为 null）；`GET /api/v1/me/posts/{slug}` 增 `pending:[...]`、`ownIds:[...]`、`blocked`；`POST /api/v1/me/posts/{slug}/comments {body, replyTo?} -> 201`；`DELETE /api/v1/me/comments/{id} -> 204`；`def post_author_id(post) -> str | None`（带「保留并匿名」标记的文章返回 None，design D35；否则返回配置的站长账号；若 `posts.user_id` 列已存在（多作者第 1 批），非空时返回它）；`def needs_review(body: str, *, trusted: bool, is_privileged: bool) -> bool`
- RED: `test_首条评论先审后发__本人见别人不见`、`test_通过过一次之后__直接发布`、`test_含网址__待审`（`http://`、`https://`、`www.`、`x.example.com`）、`test_待审过多__409 pending_limit`、`test_回复一条回复__归到顶层`、`test_目标不可回复`、`test_回复已满__第101条409`、`test_删除有回复的评论__占位无昵称正文`、`test_没有昵称__409 nickname_required`、`test_删别人的__404`、`test_下线文章__404`、`test_匿名阅读__响应无账号编号`、`test_改昵称后_只打开我的页__评论署名不变`、`test_改昵称后_写操作之后__旧评论署名更新`（经评论列表接口核对，发评论与举报各一次）、`test_保留并匿名的文章__无人带作者标记`（多作者第 5 批未上线时只测 `post_author_id` 对带标记对象返回 None）、长度 0/1/1000/1001
- GREEN: 网址正则 `https?://|www\.|[a-z0-9-]+\.(com|cn|net|org|io|xyz|top|info|ru)\b`（不区分大小写）；错误码见上
- Verify: `uv run pytest tests/integration/test_comments.py tests/unit/test_comment_rules.py` passed

### Task 12: 评论限流与数据权利
- OpenSpec tasks: 6.2
- Proves: post-comments / 评论频率限制；reader-data / 导出、删除、注销
- Files: Modify `comments_service.py`、`data_service.py`、`reader_repository.py`、`tests/integration/test_comments.py`、`test_reader_data.py`、`test_account_events.py`
- Interfaces: 429 `code="rate_limited"`；409 `code="duplicate_comment"`
- RED: `test_发得太快__429带秒数`、`test_10分钟第6条`、`test_24小时第31条`、`test_同一地址多账号__第11条429`、`test_全站每小时101条`、`test_重复内容__409`、`test_导出含评论`、`test_删除__有回复留占位且清user_id`、`test_注销__署名不再出现`
- GREEN: 账号 1/20s、5/600s、30/86400s；IP 10/600s；全站 100/3600s；`erase_reader` 加评论与举报
- Verify: 上述三个测试文件 passed

### Task 13: 文章页评论区
- OpenSpec tasks: 6.3
- Proves: post-comments / 所有人可读、纯文本、只有登录读者能评论
- Files: Create `features/post-comments/{index.ts,Comments.tsx,LazyComments.tsx,CommentForm.tsx,draft.ts,*.test.tsx,comments.module.css}`、`e2e/post-comments.spec.ts`；Modify `app/posts/[slug]/page.tsx`、`messages.ts`
- Interfaces: `<LazyComments slug />`（接近视口才 `next/dynamic` 载入）；`draft.ts`：`saveDraft(slug, text)`、`takeDraft(slug): string`（`sessionStorage`，取出即删）
- RED: Vitest：`test_含标记的正文__原样文字无链接`、空/错状态、未登录链接、`test_登录过期__返回后内容还在`、各错误文案保留输入、`test_超长无空格串与昵称换行`。e2e：发表→审核中可见；320px、axe、键盘；沿用 post-reading 的脚本体积用例
- GREEN: 正文放文本节点，`white-space: pre-wrap; overflow-wrap: anywhere`；超过 10 行折叠为「展开」
- Verify: `make e2e E2E_ARGS="e2e/post-comments.spec.ts e2e/post-quality.spec.ts"` passed

### Task 14: 举报、审核与封禁接口
- OpenSpec tasks: 7.1
- Proves: comment-moderation / 全部五条
- Files: Create `interactions/{moderation_router,moderation_service,moderation_repository}.py`、`tests/integration/test_moderation.py`；Modify `comments_router.py`（举报）、`router.py`、生成物
- Interfaces: `POST /api/v1/me/comments/{id}/reports {reason:'spam'|'abuse'|'illegal'|'other'} -> 204`；`GET /api/v1/admin/comments?view=queue|hidden&page`；`POST /api/v1/admin/comments/{id}/{approve|hide|restore}`；`DELETE /api/v1/admin/comments/{id}`；`PUT /api/v1/admin/comments/{id}/author-block {hideAll: bool}`；`GET /api/v1/admin/blocked-readers`；`DELETE /api/v1/admin/blocked-readers/{readerId}`；审核范围取多作者第 1 批的 `current_writer(request)`（已上线时）：`is_owner` 看全部，否则队列与操作按 `posts.user_id == writer.owner_id` 过滤，别人的 404；`author-block` 与 `blocked-readers` 只放行 `is_owner`，否则 403。第 1 批未上线时 `AuthorRoute` 本身只放行站长（design D28）
- RED: `test_第三个举报__自动隐藏`、`test_同一账号重复举报只算一次`、`test_举报自己的评论__404`、`test_恢复后再被举报__保持公开`、`test_超过次数__第11次429`、`test_未登录401_普通读者403_响应无待审内容`、`test_通过__读者之后直发`、`test_隐藏带回复__占位`、`test_禁止并隐藏__再发403 commenting_blocked`、`test_解除__旧评论仍隐藏`、响应无账号编号
- GREEN: 审核路由沿用 `AuthorRoute` 并按 D28 收窄；处理即删该评论的举报行；记结构化日志（评论 id、动作）
- Verify: `uv run pytest tests/integration/test_moderation.py` passed

### Task 15: 审核页与整链路
- OpenSpec tasks: 7.2, 8.1
- Proves: comment-moderation / 审核队列只对有权者开放
- Files: Create `features/comment-moderation/{index.ts,Queue.tsx,Queue.test.tsx,moderation.module.css}`、`features/post-comments/ReportButton.tsx`、`app/write/comments/page.tsx`、`e2e/comment-moderation.spec.ts`；Modify `next.config.ts`（`frame-ancestors`）、写作页导航一个入口、`messages.ts`、`docs/baseline/prod.md` §3
- Interfaces: `<ModerationQueue />`
- RED: Vitest：空队列、读取失败、删除确认可取消、403/401 提示复用 `AuthNotice` 的文案、举报原因选择。e2e：读者发首条 → 主人在队列通过 → 匿名可见 → 另三人举报 → 隐藏 → 恢复
- GREEN: 受保护内容只在接口成功后渲染
- Verify: `make check && make e2e` → 全部通过，输出摘要记入 verification.md

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 6.1 | 11 |
| 6.2 | 12 |
| 6.3 | 13 |
| 7.1 | 14 |
| 7.2 | 15 |
| 8.1 | 15 |
