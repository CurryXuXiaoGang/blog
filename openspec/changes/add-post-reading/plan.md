# Implementation Plan: add-post-reading

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development。步骤用 `- [ ]` 跟踪。

**Goal:** 读者能浏览与阅读已发布文章；没有文章时首页显示空状态。

**Architecture:** `apps/api/app/content/` 提供两张表与两个匿名只读接口；站点服务端取数并渲染 Markdown；`proxy.ts` 负责 301、404、503 与斜杠。

**Tech Stack:** Next.js 16、React 19、FastAPI、SQLAlchemy 2 异步、Alembic、PostgreSQL 16、unified / remark / rehype。

Spec: openspec/changes/add-post-reading/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints

- 「绿灯 = `make check` 通过。」（arch.md §2）页面行为另跑 `make e2e`。
- 「`routers → services → repositories → models`」「`repositories` 是**唯一**发 SQL 的地方。」「`content` 与 `tools/*` 只能依赖 `core`」「`features` 之间只能通过各自的 `index.ts` 互相引用」「所有后端调用经 `lib/` 里**生成的**接口客户端」（arch.md §3）
- 「表与列用 `snake_case`，时间一律 `timestamptz`（UTC），每张表有 `created_at` 与 `updated_at`。」「外键要有显式索引。」「对外只暴露 slug 或不可猜测的标识」「**已应用的迁移文件不得修改**」（arch.md §3）
- 「所有外部调用（HTTP、AI、邮件）**必须设置超时**。」「禁止：组件内散落 `fetch`、在渲染路径里改全局状态、未经消毒的 `dangerouslySetInnerHTML`。」「依赖要锁版本」（arch.md §4）
- 「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」「测试数据由测试自己创建并清理」（arch.md §5）
- 「文章页首屏 JS（gzip，含框架） | ≤ 150 KB」（arch.md §6）
- 「组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。」「字重只用 400 与 600。」「最小支持宽度 320px」「日期用 `2026-12-11`」「零阴影零渐变」（docs/baseline/design.md）
- 页面正文左边缘与页眉站名对齐（site-shell 现有规格）。
- 跨域只放行配置的一个来源（线上 `https://curryxu.com`），不用 `*`、不带凭证；公开读接口 `Cache-Control: no-cache`（design D5、D16）。
- 「配置只来自环境变量，用 `pydantic-settings` 加载并校验」（arch.md §4）
- 每个 Task 走 RED → GREEN → 重构，提交用 Conventional Commits（sdd-standard §4、CLAUDE.md）。
- `site-shell` 只按本 change 的 delta 开「列表标题」这一个例外（design D19）；不修改 `site-deployment`、`integration-curryxu` 的规格，不手改 `openspec/specs/`。

## Review Focus

1. 标题、摘要含超长无空格字符串或 `<`、`&`：按纯文本换行显示，不撑破页面（Task 4、8）。
2. 两个同名标题、纯中文标题：锚点唯一，目录每项跳到各自位置（Task 6、7）。
3. GFM 脚注与页内锚点在消毒后仍能跳转（Task 6）。
4. 含 `%2F`、大写、下划线或超长的 slug：404，且不向接口发请求（Task 5）。
5. 两篇发布时间完全相同：分页与上下篇顺序稳定、不重不漏（Task 2、3）。

## Tasks

### Task 1: 前置核对与表结构

- OpenSpec tasks: 1.1
- Proves: post-content / 文章内容与状态、文章别名唯一且不复用、发布时间不可改

**Files:**
- Create: `apps/api/app/content/{__init__,models}.py`、`apps/api/alembic/versions/<当天日期>_0006_posts.py`
- Modify: `apps/api/app/models.py`、`apps/api/tests/integration/test_migrations.py`
- Test: `apps/api/tests/integration/test_post_schema.py`

**Interfaces:**
- Produces: `PostStatus(StrEnum)` = `draft | published | unpublished`；`Post(id: uuid, title, summary, body_markdown, status, published_at: datetime | None, created_at, updated_at)`；`PostSlug(slug: str pk, post_id: uuid, is_current: bool, created_at, updated_at)`。

- [ ] **Step 1: 核对前置。** 先把 main 合入本分支。Run: `git log main --oneline | grep -i backend-runtime; grep -n "api/v1" apps/web/next.config.ts; grep -n "没有任何以 /api/v1/auth" -r openspec/specs/integration-curryxu/; grep -n "APP_ENV" deploy/cfn/app.yaml; ls apps/api/alembic/versions`。Expected: 前四条都有输出（`app.yaml` 里已有 api 容器）、head 为 0005。任一不符就停下，用 `/openspec-update-change` 修订后再继续。
- [ ] **Step 2: RED。** 测试：`test_写入一篇完整的已发布文章`；`test_不合法的状态或缺失字段被拒绝`（`hidden`、空标题、空摘要、published 无 `published_at`，各抛 `IntegrityError`，`count(posts)==0`）；`test_换过slug后保留旧值`；`test_别的文章不能占用用过的slug`（`gone`、`older` 各抛错；删除与改名 slug 行也抛错）；`test_格式不合法被拒绝`（`Hello`、`a_b`、`a b`、`"a"*101`）；`test_修改正文只更新更新时间`；`test_改动首次发布时间被拒绝`（改为 T2、置 NULL）。Run: `cd apps/api && uv run pytest tests/integration/test_post_schema.py`。Expected: FAIL（`app.content` 不存在）。
- [ ] **Step 3: GREEN。** 模型用现有 `Base` 与 `TimestampMixin`。约束：`status in (...)`、`title <> ''`、`summary <> ''`、`status = 'draft' or published_at is not null`、`slug ~ '^[a-z0-9-]{1,100}$'`；`post_id` 索引；部分唯一索引 `(post_id) where is_current`；索引 `(published_at, id) where status='published'`。迁移里建两个 `BEFORE` 触发器：`posts` 拒绝改动非空 `published_at`；`post_slugs` 拒绝 DELETE 及改 `slug`、`post_id`。`downgrade` 删两表与函数。
- [ ] **Step 4: 改既有断言。** 迁移测试里断言「升级后只有 alembic_version」改为「四张账号表不存在」（若前置 change 已改则无需动）。
- [ ] **Step 5: Verify。** `make test`，Expected: 全部通过，含 `alembic check` 无差异。勾 1.1，提交 `feat: add post tables`。

### Task 2: 列表接口

- OpenSpec tasks: 1.2、1.4
- Proves: post-listing / 公开文章列表接口、列表接口缓存与下线即时生效、列表接口跨站读取

**Files:**
- Create: `apps/api/app/content/{repositories,services,schemas,routers,caching}.py`
- Modify: `apps/api/app/router.py`、`apps/api/app/core/config.py`、`deploy/cfn/app.yaml`、`deploy/tests/assert_templates.py`
- Test: `apps/api/tests/integration/{posts_factory.py,test_post_list_api.py}`、`apps/api/tests/unit/test_config.py`

**Interfaces:**
- Consumes: Task 1 模型。
- Produces: `posts_factory.make_post(session, slug, *, status="published", published_at, updated_at=None, title=None, summary="摘要", body="", old_slugs=()) -> Post`；`Settings.cors_allow_origin: str = "https://curryxu.com"`、`Settings.public_site_url: str = "https://blog.curryxu.com"`（两者须匹配 `^https?://[^/*\s]+$`）；`schemas.PostSummary(CamelModel)` = `slug, title, summary, cover_image_url: str | None, url: str, published_at, updated_at, reading_minutes: int`；`schemas.PostPage` = `items, page, page_size, total`；`caching.cached_json(request, payload: CamelModel, extra_headers: dict[str,str]) -> Response`；路由函数名 `list_posts`。

- [ ] **Step 1: RED。** `test_取最近三篇`（5 篇，`page_size=3` → 3 项、`total==5`、无 `bodyMarkdown`）；`test_参数超限`（`page_size=51`、`page=0` → 400 problem+json）；`test_内容未变返回304`（含 `W/` 前缀写法）；`test_下线后立即生效`；`test_curryxu_com可以读取`（200 与 304 都有 ACAO、`Vary` 含 `Origin`、无 `Allow-Credentials`）；`test_其他来源与其他接口不放行`；`test_发布时间相同时分页不重不漏`；`test_对外接口不能写入`（POST → 405）；`test_取最近三篇` 另断言 `url == "https://blog.curryxu.com/posts/<slug>/"`、`coverImageUrl is None`；`test_没有文章`（只有草稿 → `items == []`、`total == 0`）；`test_本地联调换一个来源`（配置 `http://localhost:5174`）；`test_带Cookie不改变结果`。单元 `test_通配来源被拒绝`（`*`、带路径、带结尾斜杠都使 `Settings` 校验失败，错误含 `cors_allow_origin`）。模板断言：api 容器环境含 `CORS_ALLOW_ORIGIN=https://curryxu.com`。Expected: 接口用例 FAIL 404，配置用例与模板断言 FAIL（字段与变量不存在）。
- [ ] **Step 2: GREEN。** 只查 `status='published'`，联 `is_current` slug，按 `published_at desc, id desc`。`page: ge=1`，`page_size: default 10, ge=1, le=50`。`cached_json`：ETag = `"` + 正文 SHA-256 + `"`，`Cache-Control: no-cache`，`If-None-Match` 按逗号拆分并去 `W/` 后匹配则 304。`url` = `public_site_url + "/posts/" + slug + "/"`，`cover_image_url` 恒 `None`（不加表字段）。`app.yaml` 的 api 容器 `Environment` 加字面值 `CORS_ALLOW_ORIGIN`（不设模板参数，`release.sh`、`rollback.sh` 不改）。CORS 头只在本路由按 `Origin == settings.cors_allow_origin` 加入 `extra_headers`，`Vary: Origin` 恒加；不用 `CORSMiddleware`。`reading_minutes` 本 Task 调 `services.reading_minutes`，先返回 1（Task 3 实现）。
- [ ] **Step 3: Verify。** `cd apps/api && uv run pytest tests/integration/test_post_list_api.py tests/unit/test_layering.py` 通过；`make api-client` 后 `make check`（含 `deploy-check`）通过。勾 1.2、1.4，提交。

### Task 3: 详情接口与阅读时长

- OpenSpec tasks: 1.3
- Proves: post-reading / 公开文章详情接口、阅读时长；post-content / 草稿与下线文章永不对外

**Files:**
- Modify: `apps/api/app/content/{repositories,services,schemas,routers}.py`、`apps/api/openapi.json`、`apps/web/src/lib/api-client/`（生成）、`apps/web/src/lib/api-client.test.ts`
- Test: `apps/api/tests/unit/test_reading_minutes.py`、`apps/api/tests/integration/test_post_detail_api.py`

**Interfaces:**
- Produces: `reading_minutes(markdown: str) -> int`；`PostLink(slug, title)`；`PostDetail(PostSummary)` 加 `body_markdown: str, previous: PostLink | None, next: PostLink | None`；路由函数名 `get_post`；客户端 `listPosts`、`getPost`。

- [ ] **Step 1: RED。** 单元：600 汉字 + 200 英文单词 → 3；10 汉字 → 1；空 → 1；链接地址与 HTML 标签不改变结果。集成：`test_读取与缓存`、`test_下线后立即生效`（404 problem+json、`no-store`）、`test_旧地址301`（a→c 一步，`Location: /api/v1/posts/c`）、`test_直接访问与旧地址都是404`（草稿与下线的当前、历史 slug，响应体与不存在的一致、无 `Location`）、`test_列表与上下篇里没有未公开文章`、`test_中间一篇与最新一篇`、`test_对外接口不能写入`（详情地址 PUT、DELETE → 405）。Expected: FAIL。
- [ ] **Step 2: GREEN。** 汉字按 `[\u4e00-\u9fff]` 逐个计，词按 `[A-Za-z0-9]+`；先去掉 `](...)` 里的地址、裸 URL 与 `<...>` 标签；`max(1, ceil(han/400 + words/200))`。`previous` = `(published_at,id)` 更小的最近一篇，`next` 反之。slug 查到但非 published → 404（与不存在同一异常与文案）；非当前 slug → 301 带 `no-cache`。`get_post` 声明 `responses=problem_responses(404)`。
- [ ] **Step 3:** `make api-client`，客户端测试加 `listPosts`、`getPost`。
- [ ] **Step 4: Verify。** `make check` 通过。勾 1.3，提交。

### Task 4: 首页列表

- OpenSpec tasks: 2.1、2.2、2.3
- Proves: post-listing / 首页最新文章列表、首页版式、首页分页、空状态与读取失败、首页手机宽度与可访问性；site-shell / 链接可辨识

**Files:**
- Create: `apps/web/src/features/post-listing/{index.ts,PostList.tsx,Pagination.tsx,AuthorCard.tsx,HomeLayout.module.css,PostList.module.css}`、`apps/web/src/lib/{api.ts,dates.ts}`、`apps/web/e2e/{seed.ts,post-listing.spec.ts}`
- Modify: `apps/web/src/styles/tokens.css`、`apps/web/src/app/page.tsx`、`page.test.tsx`、`e2e/public-pages.spec.ts`、`docs/baseline/design.md`（§5「文章卡片」行）、`scripts/e2e.sh`（给 `next start` 导出 `API_INTERNAL_URL`，若前置 change 未导出）

**Interfaces:**
- Consumes: `listPosts`。
- Produces: `lib/api.ts`: `apiOptions(): { baseUrl: string; cache: 'no-store'; signal: AbortSignal }`（`process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:8000'`，超时 3000 ms）；`lib/dates.ts`: `formatDate(iso: string): string`（Asia/Shanghai，`YYYY-MM-DD`）；`e2e/seed.ts`: `seedPosts(posts: SeedPost[]): void`、`clearPosts(): void`（经 `E2E_COMPOSE_*` 调 `docker compose exec -T postgres psql`，SQL 经 stdin 传入，字符串用 `psql -v` 变量与 `:'name'` 引用）。`clearPosts` 必须用 `TRUNCATE post_slugs, posts`：`DELETE` 会被禁删 slug 的触发器拒绝。每个插数据的用例结束时清库，其他 e2e 按空库断言。

- [ ] **Step 1: RED（Vitest）。** 项含唯一链接 `/posts/<slug>/`（普通 `<a>`，分页链接同样，不用 `next/link`）、摘要、`约 6 分钟读完`；`formatDate('2026-12-26T17:00:00Z') === '2026-12-27'`；`total=0` 显示「还没有文章」且无分页；取数失败显示「文章暂时读不出来，请稍后重试」与指向 `/` 的「重试」；分页链接 `/?page=2`。页面 DOM 顺序为 h1、作者卡片（名字不是 `<p>`，简介是第一个 `<p>`）、列表卡片；空状态与失败文案在列表卡片内。更新旧的 h1 测试为异步页面。
- [ ] **Step 2: RED（e2e）。** 倒序三篇且不含草稿与下线文章；11 篇时第二页 1 篇；`?page=3|0|abc` 状态 404；只有草稿显示空状态；320px 配 80 字符无空格标题与含 `<b>&` 的标题无横向滚动、按文本显示；axe 浅深两色、有无文章。读取失败场景：在 spec 里 `docker compose stop api`，结束后 `up -d --wait api`。版式按「首页版式」四个场景断言：1280 与 1024px 作者卡片在列表卡片右侧且上缘对齐，1023 与 375px 自上而下 h1、作者卡片、列表卡片；h1 与卡片左缘和站名相差 ≤1px；浅深色下卡片背景、边线、圆角、无阴影。标题链接按 `链接可辨识` 四个新场景断言（先 `page.mouse.move` 移开鼠标；浅深两色的静止 `text-decoration-line: none` 与颜色 `PALETTE.*.fg`、悬停与 Tab 聚焦为 `underline`、聚焦有 2px 焦点环；11 篇时「下一页」静止即带下划线、`accentText`）。375px 下标题 `font-weight: 600`、字号大于摘要、项间 1px 分隔线，`tap` 后到达文章地址。现有 `链接可辨识__正文链接始终带下划线` 用例原样通过（它往 `main` 注入段落链接，不受影响）。另有一条经站点域名的跨站用例：带 `Origin: https://curryxu.com` 请求站点的 `/api/v1/posts?page_size=3`，响应带同值的 `Access-Control-Allow-Origin` 与 ETag。
- [ ] **Step 3: GREEN。** `page.tsx` 为 async 服务端组件，读 `searchParams.page`，只接受 `^[1-9][0-9]*$`，超出 `ceil(total/10)`（total 为 0 时上限 1）调 `notFound()`；不加 `loading.js`。h1 与简介文字原样保留。一份标记，DOM 顺序：`h1`、作者卡片（`<div>` 名字「curry」加 `<p>` 简介）、列表卡片（`<section>` 含 `<h2>最新文章</h2>`、列表或状态文案、分页）。`tokens.css` 新增 `--aside-width: 16rem`；≥1024px 用网格 `minmax(0,1fr) var(--aside-width)`，h1 跨两列，作者卡片放第 2 列、列表第 1 列，同一行、顶端对齐；更窄单列按 DOM 顺序。卡片：`--surface` 底、`1px solid var(--border)`、`--radius-md`、无阴影；字重只用 400、600。标题链接在 `PostList.module.css` 里单独设样式：`color: var(--fg); text-decoration: none; font-size: var(--text-lg); font-weight: 600`，`:hover` 与 `:focus-visible` 为 `text-decoration: underline`；焦点环沿用全局 `:focus-visible`。只作用于标题的类名，分页链接与其他链接沿用全局样式。`docs/baseline/design.md` §5「文章卡片」行追加「列表里的标题链接用 `fg`，静止无下划线，悬停与键盘聚焦时出现下划线」。删去 `public-pages.spec.ts` 里对首页 `Cache-Control` 的两条断言（design D7）。`public-pages.spec.ts` 比较带与不带 Cookie 的整页文本：动态渲染后若只因框架生成的内容而不逐字节相同，改为比较正文文字与链接（与 `integration-curryxu` 场景一致），不得放宽 Cookie 断言。
- [ ] **Step 4: Verify。** `make check`；`make e2e E2E_ARGS="e2e/post-listing.spec.ts e2e/layout.spec.ts e2e/public-pages.spec.ts e2e/site-shell.spec.ts"` 全部通过。勾 2.1、2.2、2.3，提交（基线那一行单独用 `docs:`）。

### Task 5: proxy：301、404、503

- OpenSpec tasks: 3.1
- Proves: post-reading / 文章地址与旧地址跳转、不存在与未公开的文章返回 404、文章读取失败

**Files:**
- Create: `apps/web/src/proxy.ts`、`apps/web/src/proxy.test.ts`、`apps/web/src/app/posts/[slug]/page.tsx`（最小版：h1 与读取失败提示）、`apps/web/e2e/post-address.spec.ts`
- Modify: `apps/web/next.config.ts`

**Interfaces:**
- Consumes: `getPost`、`apiOptions()`。
- Produces: `proxy(request: NextRequest): Promise<NextResponse>`；`config.matcher = ['/((?!_next/|healthz$).*)']`；`next.config` 加 `skipTrailingSlashRedirect: true`。

- [ ] **Step 1: RED。** 单测按 design D6 逐分支断言状态与 `Location`，非法 slug（`A_B`、`a%2Fb`、101 字符）时 `getPost` 调用 0 次。e2e（`maxRedirects: 0`）：a→b→c 后 `/posts/a/?from=x` 301 到 `/posts/c/?from=x`、`/posts/b` 301；草稿、下线、不存在在浏览器与 `facebookexternalhit` UA 下都是 404 且 h1「页面不存在」、无 `Location`；文章地址的 301 带 `Cache-Control: no-cache`；`/healthz` 200；`/login/` 308 到 `/login`；`/api/v1/posts/` 的 `Location` 不含 `127.0.0.1`；停 api 时 503 带提示与指向当前地址的「重试」，启动后点击得 200。Expected: FAIL。
- [ ] **Step 2: GREEN。** 按 D6。`getPost({...apiOptions(), path:{slug}, redirect:'manual'})`。404：`NextResponse.rewrite(new URL('/_post-not-found', request.url), {status: 404})`；503：`NextResponse.rewrite(request.nextUrl, {status: 503})`。`Location` 由 `request.nextUrl` 构造，e2e 断言解析后主机等于请求主机。301 响应加 `Cache-Control: no-cache`。页面对 API 404 调 `notFound()`，其他错误就地显示提示。
- [ ] **Step 3:** 若 rewrite 的 `status` 实测不生效，改为 proxy 直接返回同文案的最小 HTML，并在 verification.md 记录。
- [ ] **Step 4: Verify。** `make check`；`make e2e E2E_ARGS="e2e/post-address.spec.ts e2e/public-pages.spec.ts e2e/not-found.spec.ts"` 通过。勾 3.1，提交。

### Task 6: Markdown 渲染器

- OpenSpec tasks: 3.2
- Proves: post-reading / Markdown 呈现、展示前消毒

**Files:**
- Create: `apps/web/src/features/post-reading/{index.ts,renderMarkdown.tsx,CodeBlock.tsx,renderMarkdown.test.tsx}`
- Modify: `apps/web/package.json`、`pnpm-lock.yaml`

**Interfaces:**
- Produces: `renderMarkdown(source: string): Promise<{ content: React.ReactNode; toc: TocItem[] }>`；`TocItem = { id: string; text: string; depth: 2 | 3 }`；`CodeBlock({ code, language, children })`（本 Task 不含按钮）。

- [ ] **Step 1:** 按 design D8 的表安装 9 个直接依赖。
- [ ] **Step 2: RED。** 表格、任务项（复选框 `disabled` 且名称「已完成」「未完成」）、删除线、`# 甲 ## 乙` → h2/h3 且无 h1；`script`、`onerror`、`iframe`、`style`、`form`、`javascript:` 链接均不在输出；`details`/`summary` 保留；两个同名中文标题 id 不同且 `toc` 对应；脚注引用的 `href` 指向存在的 `id`；`bash` 代码块带语言名与高亮类名，未知语言不报错；图片带 `loading="lazy"`。Expected: FAIL（模块不存在）。
- [ ] **Step 3: GREEN。** 管线与顺序见 D8；`remarkRehype` 开 `allowDangerousHtml`；降级与任务项名称是消毒之后的两个小 hast 插件；用 `toJsxRuntime` 的 `components` 把 `pre` 换成 `CodeBlock`、`table` 包一层可横向滚动且可聚焦的容器。脚注 id 前缀按测试调整 `clobberPrefix`，不得关闭对原始 HTML `id`/`name` 的前缀保护。
- [ ] **Step 4: Verify。** `pnpm --dir apps/web exec vitest run src/features/post-reading/renderMarkdown.test.tsx` 与 `make check` 通过。勾 3.2，提交。

### Task 7: 文章页

- OpenSpec tasks: 3.3
- Proves: post-reading / 文章页内容、代码高亮与复制、文章目录、上一篇与下一篇

**Files:**
- Create: `apps/web/src/features/post-reading/{Article.tsx,Toc.tsx,PostNav.tsx,CopyButton.tsx,post.module.css,Article.test.tsx,CopyButton.test.tsx}`、`apps/web/e2e/post-reading.spec.ts`
- Modify: Task 5 的 `page.tsx`、`CodeBlock.tsx`、`index.ts`、`apps/web/src/styles/tokens.css`

**Interfaces:**
- Consumes: `renderMarkdown`、`getPost`、`formatDate`。
- Produces: `Article({ post: PostDetail })`；`CopyButton({ code: string })`（唯一 `'use client'` 组件）。

- [ ] **Step 1: RED。** 头部文案「发布 …」「更新 …」仅当上海日期更晚；`generateMetadata` 标题含文章标题；`toc.length >= 3` 才渲染目录；上下篇两端文案；复制成功「已复制」（`aria-live`）、`writeText` 拒绝时「复制失败」。e2e：剪贴板内容等于原文两行；1280px 目录在正文右侧、375px 默认收起且点第 2 项跳到第 2 个标题；h1 与正文左边缘和站名相差 ≤1px，正文无背景与边框。
- [ ] **Step 2: GREEN。** `tokens.css` 新增 `--reading-max: 42rem`；目录宽用 Task 4 的 `--aside-width`，侧栏与 `<details>` 用卡片样式（`--surface`、`--border`、`--radius-md`），正文不加卡片底。 取数函数用 React `cache` 供页面与 `generateMetadata` 共用。目录两份标记（`<details>` 与侧栏 `nav`），1024px 断点 `display: none` 互斥。高亮类名映射到现有令牌（D8）；代码块 `overflow-x: auto`、不换行、`tabIndex=0`。文章链接用 `<a>`。
- [ ] **Step 3: Verify。** `make check`；`make e2e E2E_ARGS="e2e/post-reading.spec.ts"` 通过。勾 3.3，提交。

### Task 8: 手机宽度、无障碍、脚本体积与截图

- OpenSpec tasks: 3.4、4.3
- Proves: post-reading / 文章页手机宽度、可访问性与脚本体积

**Files:**
- Create: `apps/web/e2e/{post-quality.spec.ts,sample-post.md}`
- Modify: `apps/web/src/features/post-reading/post.module.css`（按失败结果）

- [ ] **Step 1: RED。** 示例文章含长代码行、8 列表格、200 字符链接、超长无空格标题、3 个代码块、3 个以上标题。断言：320px `scrollWidth <= clientWidth`；axe 浅深两色无 serious/critical；HTML 中全部非 `nomodule` 的 `script[src]` 逐个 `gzipSync` 求和 `<= 153600`。
- [ ] **Step 2: GREEN。** 只改样式与渲染器直到通过。脚本体积超标且来自框架本身时停下报告主人，不放宽阈值。
- [ ] **Step 3: 截图。** 同一 spec 在 `SCREENSHOTS=1` 时把首页（有文章、空状态）与文章页的 320px、375px、浅深色整页图写到 `test-results/screenshots/`。Run: `SCREENSHOTS=1 make e2e E2E_ARGS="e2e/post-quality.spec.ts"`。把图发给主人（手机查看），回复记入 verification.md；图不提交。
- [ ] **Step 4: Verify。** `make check`、`make e2e` 全部通过。勾 3.4、4.3，提交。

### Task 9: 基线两行与镜像检查

- OpenSpec tasks: 4.1、4.2
- Proves: post-reading / 文章地址与旧地址跳转

**Files:**
- Modify: `docs/baseline/arch.md`（§1 CloudFront 行、§7 CORS 行）、`scripts/check-web-image.sh`

- [ ] **Step 1: RED。** 镜像检查加一项：带 `Host: blog.curryxu.com` 请求 `/login/`，期望 308 且 `Location` 不含 `0.0.0.0`、`127.0.0.1`；`/posts/a/`（容器内无 api）期望 503。先把期望写反运行一次，确认该项会报「失败」。
- [ ] **Step 2: GREEN。** 改回正确期望。arch.md 前置 change 合入后的 §1 CloudFront 行改为「暂不前置；`add-post-reading` 评估后不引入（公开接口与页面每次回源，下线立即生效），性能指标不达标或访问量明显增长时另开 change」并注明 G1 批准日期；§7 CORS 行追加「例外：`GET /api/v1/posts` 允许一个配置的来源（`CORS_ALLOW_ORIGIN`，线上 `https://curryxu.com`）不带凭证读取」。
- [ ] **Step 3: Verify。** `scripts/check-web-image.sh` 各项「通过」；`git diff docs/baseline/arch.md` 只有两行；`make check` 通过。勾 4.1、4.2，提交 `test:` 与 `docs:`。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 1.3 | 3 |
| 1.4 | 2 |
| 2.1 | 4 |
| 2.2 | 4 |
| 2.3 | 4 |
| 3.1 | 5 |
| 3.2 | 6 |
| 3.3 | 7 |
| 3.4 | 8 |
| 4.1 | 9 |
| 4.2 | 9 |
| 4.3 | 8 |
