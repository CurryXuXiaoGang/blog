# Implementation Plan: update-guest-post-display

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。步骤用 RED → GREEN → Verify → Commit。

Spec: openspec/changes/update-guest-post-display/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 别人的文章不会被当成站长写的，打开它不连外站。

**Architecture:** 后端按归属决定作者名；网页在消毒后的树上改写别人文章的图片与链接。

**Tech Stack:** FastAPI、SQLAlchemy 2 异步、Next.js 16 / React 19、pytest、Vitest、Playwright。零新依赖，无迁移。

## 实施前置

`add-author-data-rights` 已合入 main（`804567f4`），函数名已核对：`services._byline`、`services.FORMER_AUTHOR`、`core.writers.KEPT_OWNER`、`feeds.service.author_of`。匿名保留的判断已有，不改。

## Global Constraints

- 归属为空（站长）的文章：接口响应、订阅源、页面 HTML 与改动前逐字节相同，每处先写一条「不变」测试。
- 「`repositories` 是**唯一**发 SQL 的地方。」「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」
- 「禁止：…未经消毒的 `dangerouslySetInnerHTML`」（arch.md §4）；消毒规则 `schema` 不放宽。
- 改接口后 `make api-client`，不手改生成文件；「禁止 `any`」。
- 账号编号不进任何响应与日志。
- 「**绿灯 = `make check` 通过。**」：整套由 GitHub 在草稿 PR 上跑。

## Tasks

### Task 1: 订阅源的作者名
- OpenSpec tasks: 1.1
- Proves: feeds / 订阅源内容
- Files: Modify `apps/api/app/content/feeds/service.py`（`list_feed_entries` 已带归属，不动）、`apps/web/src/features/post-authoring/serverReasons.json`；Test `tests/integration/test_feeds_api.py`
- Interfaces: `def author_of(user_id: str | None, name: str | None, *, with_authors: bool) -> str`
- RED: 开关开、关 ×（站长、有笔名的甲、没有资料的账号、匿名保留）共 8 种取值；笔名只剩 XML 存不下的字符时写「未署名」。预期失败：甲在关着时是 curry。
- GREEN: 按这个次序判断，不能先看开关：匿名保留 → 「已注销的作者」；归属为空 → 关着 `curry`，开着 `clean_xml(name) or "curryxu"`；其余 → 开着且 `clean_xml(name)` 非空写笔名，否则「未署名」（登记进 `serverReasons.json`，值 null）。
- Verify: `uv run pytest tests/integration/test_feeds_api.py tests/unit/test_reasons_registered.py`
- Commit: `fix(api): never credit the site owner with a guest's post in the feed`

### Task 2: 详情接口与结构化数据
- OpenSpec tasks: 1.2
- Proves: seo-metadata / 文章结构化数据；post-reading / 公开文章详情接口
- Files: Modify `apps/api/app/content/{schemas,services}.py`、`apps/web/src/features/post-reading/articleJsonLd.ts` 与测试；生成客户端；Test `tests/integration/test_post_detail_api.py`
- Interfaces: `PostDetail.guest: bool = Field(default=False, exclude_if=lambda guest: not guest)`，值为 `post.user_id is not None`；`unsigned` 改为「`author` 为 None，且（开关开着或 guest）」
- RED: 关着时甲的文章响应有 `guest: true`、`unsigned: true`、`author: null`；站长的响应键集合不变；JSON-LD 没有 author 键。匿名保留的文章 `guest: true`、署名不变、没有 `unsigned`。
- GREEN: `articleJsonLd` 收整篇文章，现有 `unsigned` 分支即可覆盖：不加新分支，不改 `page.tsx` 的调用；匿名保留的判断仍在最前。
- Verify: `uv run pytest tests/integration/test_post_detail_api.py`；`pnpm --dir apps/web exec vitest run src/features/post-reading src/app/posts`；`make api-contract`
- Commit: `fix: name nobody in a guest's metadata rather than the site owner`

### Task 3: 外站图片与链接
- OpenSpec tasks: 2.1、2.2
- Proves: post-reading / 别人文章里的外部图片显示成链接、别人文章里的链接标明来历、外部图片照常显示
- Files: Modify `features/post-reading/{renderMarkdown.tsx,renderArticle.ts,Article.tsx}`、`src/app/posts/[slug]/page.tsx`；Create `features/post-reading/guestContent.ts`、`guestContent.test.tsx`、`hast.ts`（从 `renderMarkdown.tsx` 移出 `Root`、`Element`、`elements`、`SITE_IMAGE`，免得互相导入）；Modify `apps/web/e2e/post-images.spec.ts`、`e2e/seed.ts`
- Interfaces: `renderMarkdown(source, { imageSrc?, language?, guest?: boolean })`；`function guestContent(tree: Root): void`，在 `processor.run` 之后、`markPreContent` 之前调用；`renderArticle(source, language, guest)`（各处都传 `post.guest ?? false`，保住按请求的缓存）；`articleShareImage(post)` 传 `post.guest`
- RED: 规格全部写法；`<picture>` 里的 `source` 整个不在；对渲染后的 HTML 断言 `img[src]` 只匹配本站图片的写法，且没有 `srcset`、`poster`、`background`、`style`；大小写、转义、`/media/../api/`、`/\example.com`、夹制表符的 `//`；消毒本来就去掉的 srcset、video、audio、poster、style、svg image、link 也逐个断言；站长文章的 HTML 快照先在改动前写好并通过，改后不变。缓存：把 react 的 `cache` 换成按参数记忆的替身，同一正文先站长后别人、先别人后站长都各得各的，且一次请求每篇只渲染一次。e2e：甲的文章含全部写法，滚到底，记下的全部请求只有站点自己与登录服务两个来源，没有 `/api/` 的图片请求；同样正文归站长时记到 example.com（在浏览器里拦下，不真的发出），证明记录有效。
- GREEN: `img` 不匹配 `SITE_IMAGE` 时，写明 http(s) 或以 `//` 开头（按 `URL` 解析）的换成 `<a href>`，已在链接里的只留文字，其余换成描述文字；`source` 元素删除；先换图片再给外站 `a` 设 rel，换出来的链接也带标记。
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-reading src/app/posts`；`make e2e E2E_ARGS="e2e/post-images.spec.ts e2e/post-quality.spec.ts"`
- Commit: `feat(web): keep readers of a guest's post on this site`

### Task 4: 连表查询
- OpenSpec tasks: 3.1
- Proves: design D5（结果不变）
- Files: Modify `apps/api/app/core/db/ownership.py`、`apps/api/app/content/repositories.py`（`_with_profile`、`list_published_versions`、`list_published_addresses`、`list_feed_entries`）、`apps/api/app/content/authors/repositories.py`（`_with_post_counts`）；测量脚本在 `.superpowers/measure/`，不提交
- Interfaces: `def same_owner(left: SQLColumnExpression[str | None], right: SQLColumnExpression[str | None]) -> ColumnElement[bool]`（`core/db/ownership.py`），取值见 design D6
- RED: `same_owner` 对（空、空字符串、甲、乙）两两组合的真值与 `IS NOT DISTINCT FROM` 相同（函数不存在而失败）；「站长、甲、没有资料、匿名保留四种归属，每个公开列表的结果」先在改写前写好并通过，改写后不变。
- GREEN: 五处换成 `same_owner`，别处不动。
- Verify: 测量结果写进 verification.md；`uv run pytest tests/integration/test_post_list_api.py tests/integration/test_author_profiles.py tests/integration/test_search_api.py`
- Commit: `perf(api): let the byline join use a hash`

### Task 5: 收尾
- OpenSpec tasks: 3.2
- Proves: 全部
- Files: Create `openspec/changes/update-guest-post-display/verification.md`
- Interfaces: 无
- RED: 无新测试（验证任务）
- GREEN: 合最新 origin/main，重新生成接口客户端
- Verify: 草稿 PR 上的 `make check` 与 `make e2e`，首屏脚本体积改前改后各记一次
- Commit: `docs(spec): record the evidence of update-guest-post-display`

## Review Focus

1. 站长的文章、订阅源、结构化数据有没有任何变化。
2. 别人的文章里有没有还能让浏览器自动连外站或本站接口的写法。
3. 匿名保留的文章仍写「已注销的作者」。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 2.1、2.2 | 3 |
| 3.1 | 4 |
| 3.2 | 5 |
