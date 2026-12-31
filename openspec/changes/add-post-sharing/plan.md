# Implementation Plan: add-post-sharing

Spec: openspec/changes/add-post-sharing/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 让公开页面可被发现、分享出卡片、可订阅。
**Architecture:** 网页端用一个公共帮助函数生成每页 metadata；后端生成 sitemap 与 Atom，经 Next rewrite 暴露在站点根下；分享图从渲染后的正文里选。
**Tech Stack:** Next.js 16、FastAPI、标准库 XML、pytest、Vitest、Playwright。不加依赖。

**前置：** `add-post-language` 已合入 main，且本分支已合入 main（`Post.language`、接口字段 `language`、`renderMarkdown` 的 `language` 选项都在）。不满足就停下。

## Global Constraints
- 「绿灯 = `make check` 通过。」（arch §2）；e2e 是 `make e2e`；接口新增后 `make api-client`。
- 「`routers → services → repositories → models`」，「`repositories` 是**唯一**发 SQL 的地方」（arch §3）。
- 「公开 GET 要返回合理的 `Cache-Control` 与 `ETag`」（arch §3）。
- 「所有后端调用经 `lib/` 里**生成的**接口客户端」（arch §3）。
- 「`features` 之间只能通过各自的 `index.ts` 互相引用」（arch §3）。
- 「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称」「不 mock 数据库」（arch §5）。
- 「依赖要锁版本」：本 change 不加依赖；不加第三方脚本、Cookie（arch §7）。
- 界面文字中英两套，文章内容不翻译（prod §1）。
- 站点地址默认 `https://blog.curryxu.com`；仓库公开，不写邮箱、账号 ID、密钥、本机路径。

## Review Focus
1. 标题、摘要含引号、换行、`<`、`&`：页头、订阅源、JSON-LD 都原样可解析（测试在 Task 3、6）。
2. 标签名含空格、`&`、`+`、中文（如「C++ & 前端」）：canonical 正确编码且能打开同一页（Task 4）。
3. `?page=abc`、超出页数：404、noindex、无 canonical（Task 4）。
4. 正文里写绝对地址 `https://blog.curryxu.com/media/…` 或带 `?` 的图：按非本站图跳过、回落默认图，页面不报错（Task 6）。
5. 下线后阅读器带旧 ETag 再请求：得到 200 与不含该文的新内容，而不是 304（Task 2、3）。

## Tasks

### Task 1: 先证明，再往下做（页头与经站点的缓存语义）
任何一项证明不成立就停下，回到 design 改 D7 / D16，不继续 Task 2。
- OpenSpec tasks: 1.1、1.2
- Proves: seo-metadata / 元信息直接在页头 / 名单之外的抓取程序、状态码不变；两个能力的「缓存与限流」全部场景
- Files: Modify `apps/web/next.config.ts`、`apps/web/src/next-config.test.ts`、`apps/api/app/content/caching.py`、`apps/api/app/router.py`、`apps/api/app/main.py`、`apps/api/openapi.json`、`apps/web/src/lib/api-client/`（生成）；Create `apps/api/app/content/feeds/{__init__,router,service}.py`、`apps/api/tests/integration/test_feeds_api.py`、`apps/web/e2e/sharing.spec.ts`
- Interfaces:
  - `cached_bytes(request: Request, body: bytes, media_type: str, headers: dict[str, str]) -> Response`；`cached_json` 改为调用它
  - `feeds_router`：`GET`/`HEAD` `/sitemap.xml`、`/feed.xml`（挂在 `api_v1`；GET 进 OpenAPI，函数名 `read_sitemap`、`read_feed`；HEAD 用单独装饰器且 `include_in_schema=False`）
  - `sitemap_xml(session, *, public_site_url: str) -> bytes`、`feed_xml(session, *, public_site_url: str) -> bytes`（本 Task 只出空根元素 `urlset` / `feed`）
  - `app.state.feed_rate = WindowCounter(120, 60)`，两端点共用；超限抛 `TooManyRequestsError("Too many requests", seconds, headers={"Cache-Control": "no-store"}, extra={"code": "feed_busy"})`
  - 内容类型 `application/xml; charset=utf-8`、`application/atom+xml; charset=utf-8`
- RED:
  - `test_站点地图的缓存与限流__条件请求与HEAD`：200+ETag+`no-cache` → 304 → HEAD 200、同 ETag；订阅源同样一条。预期 404
  - `test_订阅源的缓存与限流__超过限额`：两地址合计 120 次（含 304），第 121 次 429，`1 <= int(Retry-After) <= 60`，`Cache-Control: no-store`
  - next-config：`rewrites()` 列表多 `{source:'/sitemap.xml', destination:`${api}/api/v1/sitemap.xml`}` 与 `/feed.xml` 同形两条；`htmlLimitedBots` 是能匹配 `UnknownBot/1.0` 的 RegExp
  - e2e `元信息直接在页头 / 名单之外的抓取程序`：`request.get('/posts/a/', {headers:{'User-Agent':'UnknownBot/1.0'}})`，`<title>` 出现在 `</head>` 之前
  - e2e `状态码不变`：不存在的文章 404；`compose(['stop','api'])` 后文章页 503、`/sitemap.xml` 与 `/feed.xml` 5xx；`finally` 里 `compose(['up','-d','--wait','api'])`
  - e2e `缓存与限流 经站点`：`/feed.xml` 的 ETag、304、HEAD；打满限额得 429 带 `Retry-After`，之后 `waitForTimeout(Retry-After 秒)` 再结束，避免影响后面的用例（`test.setTimeout(150_000)`）
- GREEN: `htmlLimitedBots: /.*/`；两条 rewrite；上述接口
- Verify: `cd apps/api && uv run pytest tests/integration/test_feeds_api.py`；`pnpm --dir apps/web exec vitest run src/next-config.test.ts`；`make api-client`；`make e2e E2E_ARGS="e2e/sharing.spec.ts"`，全部通过。把经站点得到的状态与头记进 verification.md
- Commit: `feat: serve feed and sitemap shells through the site`

### Task 2: 站点地图内容
- OpenSpec tasks: 2.1
- Proves: seo-metadata / 站点地图 全部场景
- Files: Modify `apps/api/app/content/repositories.py`、`feeds/service.py`、`tests/integration/test_feeds_api.py`
- Interfaces:
  - `list_published_addresses(session) -> Sequence[Row[str, datetime]]`（slug、updated_at；基于 `_published()` 只取两列）
  - `clean_xml(text: str) -> str`、`rfc3339(at: datetime) -> str`（UTC、秒精度、`Z` 结尾）供 Task 3 复用
- RED: `test_站点地图__已发布文章与首页`（3 条；首页 `…/` 的 lastmod 为 `2026-12-03T08:00:00Z`；无 priority、changefreq）、`__草稿下线与未更新的改动`、`__改地址与下线后`、`__没有文章`（1 条、无 lastmod）、`__读取数据失败`（依赖覆盖让会话抛错，用 `raise_app_exceptions=False`，断言状态 ≥500）、`__下线后旧ETag得到200`。预期：条目缺失
- GREEN: `sitemap_xml`，用 `xml.etree.ElementTree`，命名空间 `http://www.sitemaps.org/schemas/sitemap/0.9`，地址用 `services.public_url`
- Verify: `cd apps/api && uv run pytest tests/integration/test_feeds_api.py` 通过
- Commit: `feat(api): list published posts in the sitemap`

### Task 3: 订阅源内容
- OpenSpec tasks: 2.2
- Proves: feeds / 订阅源内容、条目语言、订阅源只含已发布内容、订阅源始终合法
- Files: Modify `repositories.py`、`feeds/service.py`、`tests/integration/test_feeds_api.py`；Create `apps/api/tests/unit/test_feeds_xml.py`
- Interfaces:
  - `list_feed_entries(session, *, limit: int) -> Sequence[Row]`（id、slug、title、summary、language、published_at、updated_at；`published_at desc, id desc`）
  - `author_of(post_id: uuid.UUID) -> str`，现恒返回 `"curry"`
- RED:
  - unit `test_订阅源始终合法__特殊字符`：`clean_xml("A<B\ufffe\uffff\x0b & C") == "A<B & C"`，保留 `\t\n` 与 emoji
  - integration：`条目字段`、`上限20篇`、`改地址不产生重复条目`、`中英混合`（`zh-CN`/`en`）、`与界面语言无关`、`草稿与未更新的改动`、`下线后消失`（含旧 ETag 得 200）、`特殊字符`（标题含引号、换行、`<`、`&`、U+FFFE）、`没有文章`（updated `1970-01-01T00:00:00Z`）、`读取数据失败`
- GREEN: Atom 命名空间 `http://www.w3.org/2005/Atom`；根带 `xml:lang="zh-CN"`、title `curryxu`、subtitle `curry 的博客`、id 与 alternate `{site}/`、self `{site}/feed.xml`、updated 取条目最大值；条目 id `urn:uuid:{id}`、`summary type="text"`、author、`xml:lang`
- Verify: `cd apps/api && uv run pytest tests/unit/test_feeds_xml.py tests/integration/test_feeds_api.py` 通过
- Commit: `feat(api): publish an Atom feed of summaries`

### Task 4: 页面简介、canonical、收录、发现链接
- OpenSpec tasks: 3.1
- Proves: seo-metadata / 页面标题与简介、规范地址与收录；feeds / 订阅发现与页脚链接（发现链接）
- Files: Create `apps/web/src/lib/page-metadata.ts`、`page-metadata.test.ts`；Modify `app/layout.tsx`、`app/page.tsx`、`app/tags/page.tsx`、`app/archive/page.tsx`、`app/posts/[slug]/page.tsx` 及各自 test、`lib/i18n/messages.ts`
- Interfaces:
  - `siteUrl(): string` = `process.env['PUBLIC_SITE_URL'] ?? 'https://blog.curryxu.com'`（请求时读取）
  - `feedAlternates(): { 'application/atom+xml': string }`
  - `pageMetadata(o: { title: string; ogTitle: string; description: string; url: string }): Metadata`（url 为绝对地址；输出 title、description、`alternates.canonical`、`alternates.types`）
  - `unindexed(title?: string): Metadata`（`robots: { index: false }`，无 canonical）
  - 根布局 `generateMetadata()`：title `curryxu`、`metadataBase`、`alternates.types`
  - 文案键 `tagsDescription`、`archiveDescription`（值见 spec「固定文案随界面语言」）；首页用 `authorIntro`
- RED: 测试名「规范地址与收录 / 各类页面的 canonical」等，按 spec 列出的地址与取值断言；另加：`page=1` 归到无参数（首页、标签、归档）；标签「C++ & 前端」的 canonical 为 `siteUrl() + '/tags?' + new URLSearchParams({name})`；`?page=abc` 与超页返回的 metadata 无 canonical；读取失败时首页、标签、归档不给 canonical 也不声明 noindex，文章页为 `unindexed`。预期：字段为 undefined
- GREEN: 上述签名；`/search` 与写作页不改
- Verify: `pnpm --dir apps/web exec vitest run src/app src/lib/page-metadata.test.ts` 通过
- Commit: `feat(web): describe pages and name their canonical address`

### Task 5: 分享卡片字段与默认图
- OpenSpec tasks: 3.2
- Proves: seo-metadata / 分享卡片字段；分享图的选择（默认图、匿名可读）
- Files: Modify `lib/page-metadata.ts` 及 test、四个页面及 test、`apps/web/Dockerfile`、`deploy/tests/run.sh`；Create `apps/web/public/og-default.png`
- Interfaces:
  - `type ShareImage = { url: string; width: number; height: number; alt: string }`
  - `defaultShareImage(): ShareImage` = `{siteUrl()}/og-default.png`, 1200, 630, `curryxu`
  - `pageMetadata` 增加入参 `lang: Lang`、`image?: ShareImage`、`article?: { publishedTime: string; modifiedTime: string }`
- RED: 「分享卡片字段 / 中文文章」「语言取值」：断言 `openGraph`（title 无后缀、url=canonical、siteName `curryxu`、type、locale `zh_CN`/`en_US`、images、时间）与 `twitter.card === 'summary_large_image'`；文章语言取 `post.language ?? 'zh'`。`deploy/tests/run.sh` 加断言：Dockerfile 含 `COPY --from=build /app/public ./public`
- GREEN: 默认图用一次性的 Playwright 脚本（放 `.superpowers/`，不入库）以浅色配色、1200×630 视口截图「curryxu」与「blog.curryxu.com」，系统无衬线字体；只提交 PNG
- Verify: 上一 Task 的 vitest 命令；`bash deploy/tests/run.sh` 通过
- Commit: `feat(web): add share card fields and a default image`

### Task 6: 文章分享图与 JSON-LD
- OpenSpec tasks: 3.3、3.4
- Proves: seo-metadata / 分享图的选择、文章结构化数据
- Files: Create `features/post-reading/{shareImage.ts,shareImage.test.ts,articleJsonLd.ts,articleJsonLd.test.ts,renderArticle.ts}`；Modify `renderMarkdown.tsx`、`Article.tsx`、`index.ts`、`app/posts/[slug]/page.tsx` 及 test
- Interfaces:
  - `pickShareImage(images: { src: string; alt: string }[]): { path: string; width: number; height: number; alt: string } | null`
  - `renderMarkdown(...)` 返回值增加 `shareImage`（同上类型；按正文顺序取 `img`）
  - `renderArticle = cache((source: string, language: Lang) => renderMarkdown(source, { language }))`，页面与 `Article` 共用
  - `articleJsonLd(post: PostDetail, canonical: string, image: ShareImage): string`；`authorName(post: PostDetail): string` 恒 `curry`
- RED: 「分享图的选择 / 取第一张合格的图」（spec 的六张序列）、「边界尺寸」（600×315 选中，599×315、600×314 不选，600×600 选中，600×601 不选）、绝对地址与带 `?` 的地址不选、空 alt 用文章标题；「文章结构化数据 / 字段取值」「标题含标记字符」：输出不含 `<`，`JSON.parse` 后 headline 等于原标题；读取失败时页面无 `application/ld+json`
- GREEN: 尺寸与格式从 `^/media/[0-9a-f]{32}-(\d+)x(\d+)\.(jpg|png)$` 读；`JSON.stringify(...).replace(/</g, '\\u003c')` 后用 `dangerouslySetInnerHTML` 输出，带说明理由的单行 lint 豁免
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-reading "src/app/posts"` 通过
- Commit: `feat(web): share an article with its own image and structured data`

### Task 7: robots.txt、订阅说明页与页脚订阅链接
robots.txt 是纯静态文件，无单元测试，由 e2e 证明。
- OpenSpec tasks: 4.1、4.2、4.3
- Proves: seo-metadata / 爬虫规则文件、页面标题与简介与规范地址（/subscribe）；feeds / 订阅发现与页脚链接、订阅说明页；site-shell / 页脚链接的点击范围
- Files: Create `apps/web/public/robots.txt`、`app/subscribe/page.tsx`、`app/subscribe/page.test.tsx`、`app/subscribe/subscribe.module.css`；Modify `components/SiteFooter.tsx` 及 test、`lib/i18n/messages.ts`、`features/post-reading/index.ts`（导出 `CopyButton`）、`e2e/{sharing,tap-target,footer,keyboard,language}.spec.ts`
- Interfaces:
  - 文案键 `subscribe` = `订阅` / `Subscribe`；`<a href="/subscribe">`，类名同另两个链接
  - 另加 `subscribeTitle`、`subscribeDescription`、`subscribeHelp`、`feedAddress`（`订阅地址` / `Feed address`）、`openFeed`（值见 spec「订阅说明页」与「固定文案随界面语言」）
  - `/subscribe`：`generateMetadata` 用 Task 4、5 的 `pageMetadata`（url `{siteUrl()}/subscribe`，默认图）；`DocumentTitle`、`T` 同标签页；地址为 `{siteUrl()}/feed.xml` 的纯文字（可换行），旁边 `<CopyButton code={地址} />`，外层在 `@media (scripting: none)` 下隐藏；`<a href="/feed.xml">` 打开订阅源；样式只用令牌
- RED（说明页）: Vitest「订阅说明页 / 中英文内容」「复制订阅地址」（含剪贴板不可用）与 metadata 字段；e2e「没有脚本」（`javaScriptEnabled: false`）、「窄屏与可访问性」（320px、axe 浅色深色）
- RED: Vitest「页脚链接的文字与顺序」中英各断言三个链接；e2e：`/robots.txt` 非空行等于三行；tap-target 的 `FOOTER_NAMES` 三项、两两不重叠、390×844 页脚高 57、可见高 24；`language.spec.ts` 的页脚断言改三项
- GREEN: robots.txt 三行：`User-agent: *`、`Disallow: /api/`、`Sitemap: https://blog.curryxu.com/sitemap.xml`
- Verify: `pnpm --dir apps/web exec vitest run src/components/SiteFooter.test.tsx src/app/subscribe`；`make e2e E2E_ARGS="e2e/tap-target.spec.ts"` 与 `make e2e E2E_ARGS="e2e/sharing.spec.ts"` 通过
- Commit: `feat(web): add a subscribe page, its footer link and robots.txt`

### Task 8: 整体验收
- OpenSpec tasks: 5.1、5.2
- Proves: 订阅发现链接、匿名取图、经站点的 XML 内容
- Files: Modify `apps/web/e2e/sharing.spec.ts`
- RED/GREEN: 只补端到端断言，实现已在前面；若失败按 systematic-debugging 处理。断言：七类页面（含 /subscribe）head 里恰有一个发现链接；文章 og:image 与默认图匿名 GET 得 200、`image/jpeg` 或 `image/png`（e2e 里地址前缀是 `http://localhost:3100`）；经站点的 sitemap、feed 含种下的已发布文章、不含草稿
- Verify: `make check` 与 `make e2e` 全部通过；命令、输出摘要、commit 写入 verification.md
- Commit: `test(web): check sharing and subscription end to end`

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1、1.2 | 1 |
| 2.1 | 2 |
| 2.2 | 3 |
| 3.1 | 4 |
| 3.2 | 5 |
| 3.3、3.4 | 6 |
| 4.1、4.2、4.3 | 7 |
| 5.1、5.2 | 8 |
