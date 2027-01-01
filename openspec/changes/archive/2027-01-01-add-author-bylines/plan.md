# Implementation Plan: add-author-bylines

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。步骤用 RED → GREEN → Verify → Commit。

Spec: openspec/changes/add-author-bylines/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 开关开启时搜索、订阅源、SEO 带正确的作者；关闭时一字不差。

**Architecture:** 现有查询外连 `author_profiles`；开关值从 router 经 service 传入。

**Tech Stack:** FastAPI、SQLAlchemy 2 异步、Next.js 16 / React 19、pytest、Vitest、Playwright。零新依赖，无迁移。

## Global Constraints

- 开关是 `settings.author_profiles_enabled`。**关闭时**这五处的接口响应与页面和改动前逐字节相同；**每处开关关、开各有一组测试**。
- 只公开笔名与主页地址；账号编号不进任何响应、日志。不新增应用日志。
- 不加任何客户端代码（不新增 `'use client'`）。文章页首屏脚本 ≤ 153600 B。
- 不增加查询次数：只在已有查询上外连资料表，条件 `Post.user_id.is_not_distinct_from(AuthorProfile.user_id)`。
- 「`repositories` 是**唯一**发 SQL 的地方。」「`core` 不得依赖 `content`」「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」
- 前端接口调用经生成客户端；改接口后 `make api-client`，不手改生成文件。「禁止 `any`」。
- 组件里禁止写死色值、字号、间距；320px 无横向滚动；可点击元素移动端 44×44。
- 每个 Task：先写失败测试并确认按预期失败，再写最小实现。开关关闭的「不变」测试在改代码前就应通过，写明这一点即可。
- 后端测试在 `apps/api` 下跑；夹具：`client` 是关、`reader` 是开（`tests/integration/conftest.py`），造数据用 `posts_factory.make_post` / `make_profile`。

## Review Focus

1. 关闭时响应里不出现 `author`/`unsigned` 新键，订阅源与 JSON-LD 仍是 curry。
2. 笔名含 `&`、`<`、引号、表情、U+FFFE：订阅源合法，JSON-LD 不逃出脚本。
3. 改笔名后订阅源 ETag 变化、条目 id 不变；搜索缓存已建时下一次即新名。
4. 作者最后一篇下线后主页从站点地图消失。
5. 账号编号不出现在任何响应。

## Tasks

### Task 1: 搜索与相关文章署名
- OpenSpec tasks: 1.1、1.2
- Proves: site-search / 搜索结果与相关文章署名
- Files: Modify `apps/api/app/content/repositories.py`（`list_published_versions` 外连取 name、handle）、`content/search/{index,service,schemas,router}.py`、`apps/web/src/features/post-search/{SearchResults,RelatedPosts}.tsx`；生成 `apps/api/openapi.json`、`apps/web/src/lib/api-client/`；Test `tests/integration/test_search_api.py`、`test_related_api.py`、`features/post-search` 组件测试与 `app/search/page.test.tsx`；`tests/unit/test_search_index.py`（用定长元组伪造版本查询的行，须一起改）
- Interfaces: `IndexedPost.author: Byline | None`（来自版本查询，不进 `_Text` 缓存）；`SearchHit.author`、`RelatedPost.author`：`Byline | None = Field(default=None, exclude_if=...)`，为空时不序列化（`exclude_if`，已在本仓库的 pydantic 2.14.4 上试过可用）；`search_posts(..., with_authors: bool)`、`related_posts(..., with_authors: bool)`
- RED: `test_搜索结果与相关文章署名__结果带笔名`、`__相关文章带笔名`、`__搜笔名不命中`、`__改笔名后`、`__归属账号没有资料`、`__开关关闭`（断言 items 的键集合里没有 author）；组件：有 author 时显示链接 `/authors/linyi/` 且链接不在带 `lang` 的元素里，无 author 时不多任何链接与文字。
- GREEN: 署名放在元信息行、日期前，写法照 `post-listing/PostList.tsx`（`tap-target`、` · `，不设 lang）。检查链接 44×44 可点区域不与标题重叠。
- Verify: `uv run pytest tests/unit/test_search_index.py tests/unit/test_search_service.py tests/integration/test_search_api.py tests/integration/test_related_api.py tests/integration/test_search_privacy.py tests/integration/test_search_first_build.py`；`pnpm --dir apps/web exec vitest run src/features/post-search src/app/search`
- Commit: `feat: show bylines in search results and related posts`

### Task 2: 订阅源与站点地图
- OpenSpec tasks: 2.1、2.2
- Proves: feeds / 订阅源内容；seo-metadata / 站点地图
- Files: Modify `apps/api/app/content/feeds/{service,router}.py`、`content/repositories.py`（`list_feed_entries` 外连取 name；`list_published_addresses` 外连取 handle）；Test `tests/integration/test_feeds_api.py`
- Interfaces: `feed_xml(session, *, public_site_url, with_authors)`、`sitemap_xml(..., with_authors)`；删除 `author_of()`；`feeds/service.py` 里解包查询行的两处循环随列数一起改；现有 `test_订阅源内容__条目字段`（开关关、author 为 curry）保持不变并通过
- RED: 订阅源：别的作者的条目、归属账号没有资料、开关关闭、笔名含标记字符（含只由 U+FFFE 组成 → 「curryxu」）、改笔名后（ETag、id）；站点地图：作者主页、最后一篇下线后、关闭时条目与现在相同。关、开都断言账号编号不在正文。
- GREEN: 关闭 → "curry"；开启 → `clean_xml(name or "") or "curryxu"`。作者页 URL `{public_site_url}/authors/{handle}/`，在 service 里对查询结果按 handle 取最大 `updated_at`，排在文章之后。用 `ElementTree` 写文本。
- Verify: `uv run pytest tests/integration/test_feeds_api.py`
- Commit: `feat(api): name the real author in the feed and sitemap`

### Task 3: 页头
- OpenSpec tasks: 3.1、3.2
- Proves: seo-metadata / 文章结构化数据、作者主页的元信息
- Files: Modify `apps/api/app/content/{schemas,services}.py`、`apps/web/src/features/post-reading/articleJsonLd.ts` 与测试、`app/posts/[slug]/page.test.tsx`、`app/authors/[handle]/page.test.tsx`；生成客户端；Test `tests/integration/test_post_detail_api.py`、`apps/web/e2e/{sharing,authors}.spec.ts`
- Interfaces: `PostDetail.unsigned: bool`，仅当 `with_authors and profile is None` 时序列化（`exclude_if`）；`articleJsonLd` 的 author：`post.author` → `{'@type':'Person', name, url: `${siteUrl()}/authors/${handle}/`}`；`post.unsigned` → 省略键；否则 `{'@type':'Person', name:'curry'}`。删除 `authorName`，测试里对它的导入与断言一起去掉。
- RED: 集成：开启无资料 → `unsigned: true`；开启有资料、关闭 → 响应里没有该键。Vitest：三种 author、笔名 `</script>&"'😀`。作者页 `generateMetadata` 测试：标题、简介与空简介、canonical 第 1/2 页、不存在（这部分行为已有，测试预期直接通过，写明）。404 页的 noindex 由 Next 对 `notFound()` 自动加，`generateMetadata` 仍返回 `{}`，不改实现；用 e2e 断言页面里有 noindex、没有 canonical。
- e2e（开关开启）：站点地图含作者主页（`sharing.spec.ts` 里现有条目数断言按此更新）、订阅源作者、JSON-LD author.url、搜索与相关文章署名链接与触屏尺寸。
- Verify: `pnpm --dir apps/web exec vitest run src/app src/features/post-reading`；`uv run pytest tests/integration/test_post_detail_api.py`；`make e2e E2E_ARGS="e2e/sharing.spec.ts e2e/authors.spec.ts e2e/post-search.spec.ts e2e/post-quality.spec.ts"`
- Commit: `feat: describe the real author in article metadata`

### Task 4: 全量验证
- OpenSpec tasks: 3.3
- Proves: 全部
- Files: 无
- Interfaces: 无
- RED: 无新测试（验证任务）
- GREEN: —
- Verify: `make check` 与 `make e2e` 由 GitHub 在草稿 PR 上跑；本机跑的话排锁 `lockf -k -t 3600 /tmp/curryxu-full-check.lock <命令>`。首屏脚本体积：post-quality 打印的 `post page scripts: N bytes`，改前（main）与改后各记一次。结果、SHA 写入 verification.md。
- Commit: `docs(spec): record the evidence of add-author-bylines`

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1、1.2 | 1 |
| 2.1、2.2 | 2 |
| 3.1、3.2 | 3 |
| 3.3 | 4 |
