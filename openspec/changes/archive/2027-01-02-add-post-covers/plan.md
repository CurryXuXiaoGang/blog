# 列表右边放小图 Implementation Plan

Spec: openspec/changes/add-post-covers/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 640px 及以上时列表每项右边显示正文第一张本站图片的 360×240 小图，读者不下载原图。

**Architecture:** api 进程用 Pillow 现场缩图，只放内存；公开地址与原图同一路由、同一条公开规则。读列表时从正文里找候选，一页查一次 `media`。网页在固定大小的框里放装饰图。

**Tech Stack:** FastAPI、Pillow、Next.js、pytest、Vitest、Playwright。

## Global Constraints

- 前置：`add-list-details`（及它的前置 `add-home-categories`）已合入。本计划里的 `PostListItem`、`PostList` 以合入后的代码为准。
- arch.md §2：「**绿灯 = `make check` 通过。**」本机只跑相关测试；全量 `make check` 与 `make e2e` 由 PR 的 CI 跑。`make e2e` 一次只跑一份。
- arch.md §3：SQL 只在 `repositories.py`；读个人数据的 repository 方法必须接收并校验 `user_id`。
- arch.md §3「长任务与重计算经 SQS 交给 worker」：本 change 在 api 进程里生成，偏离已批准，见 design。
- arch.md §4：mypy strict；异步路径里不做阻塞调用；注释用英文，短，只写「为什么」。
- arch.md §5：测试名包含 Requirement 或 Scenario 的名称；数据库用容器里的真实 PostgreSQL。
- arch.md §6：文章页首屏 JS（gzip）≤ 153600 字节。
- docs/baseline/design.md：颜色、间距、圆角只用令牌；装饰图 `alt=""`、写明宽高、懒加载；320px 无横向滚动。
- 无数据库迁移。若实施中发现需要，迁移号接在合并时 main 最后一个后面。
- curryxu.com 首页也读文章列表接口：design 里列出的字段与参数不改名、不去掉，默认顺序不变。
- 命令要人点「允许」或被拒绝时停下来报告，不换写法重试。

## Tasks

路径相对仓库根目录；`api/` 指 `apps/api/`，`web/` 指 `apps/web/`。

### Task 1: 缩图与内存缓存
- OpenSpec tasks: 1.1
- Proves: media / 生成小图不拖垮站点（一起打开很多张、解不开的图片）；小图地址 / 读取（缩图部分）
- Files:
  - Modify: `api/pyproject.toml`、`api/uv.lock`（`cd apps/api && uv add pillow`；Pillow，MIT-CMU，约 7 MB）
  - Create: `api/app/content/media/thumbnails.py`、`api/tests/unit/test_thumbnails.py`
- Interfaces（Produces）:
  - `render_thumbnail(data: bytes) -> bytes`：同步；任何解不开都抛异常。
  - `class ThumbnailFailed(Exception)`
  - `class Thumbnails(*, max_bytes: int = 16 * 1024**2, wait_seconds: float = 10)`
    - `cached(key: uuid.UUID) -> bytes | None`
    - `async make(key: uuid.UUID, load: Callable[[], Awaitable[Reading | None]]) -> bytes | None`（`Reading` 来自 `media/service.py`，只在类型检查时导入，避免成环；`load` 返回 `None` 时结果为 `None`）
- RED（样本图在测试里用 Pillow 画）:
  - `test_小图地址__读取_四种格式都是360x240的JPEG`：1600×1200 PNG、600×2400 JPEG、两帧 GIF（红、蓝）、左半透明的 WebP → `format == "JPEG"`、`size == (360, 240)`、`len <= 60 * 1024`；GIF 中心是红；WebP 左侧近白。
  - `test_小图地址__噪点图也不超过60KB`：360×240 随机像素 PNG。
  - `test_小图地址__手机竖拍按EXIF方向摆正`：左红右蓝、Orientation=6 的 JPEG → 上红下蓝。
  - `test_生成小图不拖垮站点__画布超过800万像素不解码`：逻辑屏幕 10×10、首帧 4000×2100 的 GIF → 抛异常，且没有解码像素（给 Pillow 的 `ImageFile.load` 打桩，调用 0 次；这里说的不是 `make` 的参数 `load`）。另一例：画布 2000×2000、首帧 3001×2670，同样抛异常。
  - `test_生成小图不拖垮站点__同时只生成一张且不重复生成`：打桩 `render_thumbnail`（线程里 sleep 并记并发数），10 个 key 并发 → 最大并发 1；再要一遍，调用次数仍 10。同一 key 并发两次只生成一次。
  - `test_生成小图不拖垮站点__排队超时503`：`wait_seconds=0.05`，第一张卡住 → 第二张抛 `StorageUnavailable`，headers 有 `Cache-Control: no-store`。
  - `test_生成小图不拖垮站点__请求被取消时不放行第二张`：取消第一个 `make` 的 task，线程放行前第二个不开始；放行后第一张在缓存里。
  - `test_生成小图不拖垮站点__缓存满了丢最久没用的`：`max_bytes` 只够两张。
  - `test_生成小图不拖垮站点__解不开的不再解第二次`：打桩 `render_thumbnail` 抛异常 → 两次 `make` 都抛 `ThumbnailFailed`，`load` 与 `render_thumbnail` 各只调用一次；`load` 抛 `StorageUnavailable` 时不记，下一次照常生成；记的编号有上限，满了丢最早的。
  - `test_生成小图不拖垮站点__超过处理器时间就停`：时限设得很小 → 抛异常；正常的图在默认时限内。各种格式里最费时的合法文件也要测，都在时限附近停下或完成。
  - 预期：`ModuleNotFoundError: app.content.media.thumbnails`。
- GREEN:
  - `render_thumbnail`：`Image.open(..., formats=("JPEG","PNG","WEBP","GIF"))`；先比 `width * height > MAX_PIXELS`（`app.core.images`，8_000_000）就抛，再解码；JPEG 先 `draft("RGB", (360, 360))`；`ImageOps.exif_transpose`；只取第一帧；转 RGBA 叠到白底；`ImageOps.fit(..., (360, 240))` 居中裁切；JPEG quality 依次 80、65、50、35、20，取第一个不超过 60 KB 的。
  - `make`：先看缓存；在 `wait_seconds` 内等 `asyncio.Lock`，超时抛 `StorageUnavailable(headers={"Cache-Control": "no-store"})`；拿到锁后再看缓存；读源图与 `asyncio.to_thread(render_thumbnail, ...)` 放进独立 task，用 `asyncio.shield` 等，锁在 task 结束时才放；`Reading.release()` 在这个 task 自己的 `finally` 里，不在等它的请求里。
  - 只把 `render_thumbnail` 的异常转成 `ThumbnailFailed`；`load` 的异常原样抛出，不记。解不开的编号记进有上限的表，下次直接抛 `ThumbnailFailed`，不排队（design D12）。
  - 解码有处理器时间上限，按 `time.thread_time()` 算，超过就抛（design D17）；解码库一次调用里做多少事也要有界，只靠读文件时检查不够就另加上限。公开的代码、测试名与记录里只写限制是什么，不写怎么构造费时的文件。
- Verify:
  - `cd apps/api && uv run pytest tests/unit/test_thumbnails.py` → 全部通过
  - `cd apps/api && uv run mypy .`、`cd apps/api && uv run ruff check .` → 无错误
  - 一次性测量（临时脚本放 `.superpowers/`，不提交）：`docker build -t curryxu-api:thumb apps/api`，用 `docker run --rm --cpus 0.25 --memory 1g` 挂载脚本与源图跑。源图为 1600×5000 的 PNG 与 JPEG，在另一次运行里生成；记 `render_thumbnail` 的耗时与峰值常驻内存增量，写进 verification.md。**超过 2 秒或 120 MB 就停下报告。**
- Commit: `feat: make small JPEG thumbnails one at a time in memory`

### Task 2: 小图的公开地址
- OpenSpec tasks: 1.2
- Proves: media / 小图地址（读取、下线与删除、草稿里的图、小图只按自己的大小计流量）；生成小图不拖垮站点（一起打开很多张、解不开的图片）
- Files:
  - Modify: `api/app/content/media/service.py`、`router.py`、`api/app/main.py`（`app.state.thumbnails = Thumbnails()`）
  - Create: `api/tests/integration/test_media_thumbnails.py`（fixtures 照 `test_media_in_flight.py` 从 `test_media_serving.py` 导入）
- Interfaces:
  - Consumes: Task 1 的 `Thumbnails`、`ThumbnailFailed`。
  - Produces: `MediaService.find_public_thumbnail(name: str) -> Media`；`MediaService.read_thumbnail(media: Media, traffic: DailyByteCounter, thumbnails: Thumbnails) -> bytes`；地址 `GET /api/v1/media/{hex}-thumb.jpg`。
- RED:
  - `test_小图地址__读取`：四张真实样本经作者接口上传并发布 → 200、`image/jpeg`、360×240、`cache-control: no-cache`、`nosniff`、有 ETag、无 `set-cookie`；带该 ETag 再取是 304。
  - `test_小图地址__下线与删除`：下线、`_mark_deleted` 两种，带 `If-None-Match` → `_assert_not_found`。
  - `test_小图地址__草稿里的图`：匿名与带 `cx_access` 都 404；打桩确认 `render_thumbnail` 调用 0 次、桶读取 0 次。
  - `test_小图地址__超过800万像素404`：把已发布图片行的尺寸改成 4000×2100（地址不含尺寸）→ 404，不读桶。
  - `test_小图地址__小图只按自己的大小计流量`：桶里换成大对象，`DailyByteCounter(limit)` → 下载后 `_used` 增加 `len(response.content)`；用完后小图与原图都是 429、`no-store`，冷缓存时不生成。
  - `test_生成小图不拖垮站点__一起打开很多张`：10 张并发，其间 `GET /api/v1/posts` 是 200；最大并发 1；第二轮不再生成。
  - `test_生成小图不拖垮站点__解不开的图片`：IDAT 是垃圾字节的 PNG（`png_chunk` 拼）能上传能发布 → 404 且 `no-store`；另一张 200；再请求前者仍 404，桶读取次数不变；`caplog` 恰有一条 WARNING，含该图编号，不含异常文字。
  - `test_生成小图不拖垮站点__桶不可用是503`：打桩 `storage.get` 抛 `StorageUnavailable` → 503，不是 404。
  - 预期：小图地址现在都是 404（读取类断言失败）。
- GREEN:
  - `read_media` 里 `name.endswith("-thumb.jpg")` 走小图分支；不加路由、不加 docstring（OpenAPI 不变）。顺序：先 `find_public_thumbnail`，再比 ETag `"<hex>-thumb"` 回 304，最后 `read_thumbnail`；普通 `Response`，头同原图。
  - `find_public_thumbnail`：`fullmatch` `([0-9a-f]{32})-thumb\.jpg`；`repositories.find_public`；太大、不做小图的（design D24，和 `cover_urls`、`render_thumbnail` 用同一个判断）也算不存在；一律 `_public_not_found()`。
  - `read_thumbnail`：有缓存时 `traffic.fits(len)`、没有时 `fits(60 * 1024)`（小图的上限），不够就 429，不生成；`await self._session.close()` 后才排队（不占数据库连接）；`load` 用现有 `_read(media, object_key(media))`；`None` → 404；`ThumbnailFailed` → `logger.warning("thumbnail not made: %s", media.id.hex)` 后 404；最后 `traffic.allow(len(data))`。
- Verify: `cd apps/api && uv run pytest tests/integration/test_media_thumbnails.py tests/integration/test_media_serving.py tests/integration/test_media_in_flight.py` → 全部通过；`uv run mypy .` 无错误
- Commit: `feat: serve thumbnails of published images`

### Task 3: 列表接口给出 coverImageUrl
- OpenSpec tasks: 2.1
- Proves: post-listing / 列表里的小图（选第一张合格的、没有合格的、没更新的改动）；公开文章列表接口
- Files:
  - Modify: `api/app/content/media/service.py`、`media/repositories.py`、`api/app/content/services.py`
  - Create: `api/tests/unit/test_cover_candidates.py`、`api/tests/integration/test_post_covers.py`
- Interfaces（Produces）:
  - `media.service.cover_candidates(body: str) -> list[tuple[str, uuid.UUID]]`（相对地址与编号，按出现次序，去重，至多 5 个）
  - `media.service.cover_urls(session, posts: Sequence[tuple[str | None, str]], *, public_site_url: str) -> list[str | None]`（每项是归属账号与正文；结果同序）
  - `media.repositories.find_owned_in_use(session, wanted: set[tuple[uuid.UUID, str | None]]) -> Sequence[Media]`（每对 `id` 加 `owned_by(Media.user_id, owner)`，`deleted_at IS NULL`）
- RED:
  - `test_列表里的小图__只认图片写法`：`![a](/media/…)`、`<img src="/media/…">` 选中；普通链接、裸地址、`https://别处/media/…`、带本站域名的完整地址不选。
  - `test_列表里的小图__代码与注释里的不算`：``` 与 ~~~ 围栏（含未闭合）、行内反引号、缩进 4 格代码块、`<!-- -->` 都不选，其后正常的图仍选中。
  - `test_列表里的小图__选第一张合格的`：代码块里的本站地址、外站、已删除、A、B → `https://blog.curryxu.com/media/<A>-thumb.jpg`。
  - `test_列表里的小图__没有合格的`：甲只有外站图，乙写甲的图片地址 → 两项 `null`。另：超过 800 万像素、地址里尺寸与图不符 → 跳过，取下一张。
  - `test_列表里的小图__没更新的改动`：发布后编辑稿加图不点「更新」→ 不变。
  - `test_列表里的小图__等待审核的改动里的图`：受邀作者（照 `test_review_*` 的做法建）已发布文章无图，提交加图的一版、站长未处理 → `coverImageUrl is None`，匿名取该图小图 404。
  - `test_公开文章列表接口__带图时图片表只查一次`：10 篇与 50 篇（`page_size=50`）每篇带图，记下语句：条数相同，`FROM media` 恰 1 条；没有候选时 0 条。
  - `tests/integration/test_review_privacy.py` 会失败：列表里多了图的编号，`_SHOWN` 的「首页」「标签页」「按月归档」「按作者」（以及已合入时的「最热」「排行榜」）加 `"image"`；`_asks` 另问每张图的 `-thumb.jpg`，算进「图片地址」，没通过的图得到 404。
  - 预期：`ImportError: cover_candidates`；接口测试里 `coverImageUrl` 是 `None`。
- GREEN:
  - `cover_candidates`：从头到尾只扫一遍（design D25，很长的正文要有测试），去掉围栏、缩进代码块（空行或开头之后的 4 格 / Tab 行）、行内反引号、HTML 注释；再按位置取 Markdown 图片与 `<img>` 的 `src`，只认 `/media/<32 位小写十六进制>-宽x高.(jpg|png|webp|gif)`。
  - `cover_urls`：合并全页候选查一次（无候选不查）；取第一个满足 `media_url(media) == 地址`、归属相同、没有大到不做小图的（design D24）；返回 `f"{public_site_url}/media/{id.hex}-thumb.jpg"`。
  - `services.list_posts` 调一次 `cover_urls`，传给组装条目的函数（新参数默认 `None`）；`get_post` 不传，详情仍是 `null`。
  - 现有用例：`test_post_list_api.py`、`test_post_detail_api.py` 里的 `"coverImageUrl": None` 正文都没有本站图，不用改。
- Verify:
  - `cd apps/api && uv run pytest tests/unit/test_cover_candidates.py tests/unit/test_layering.py tests/integration/test_post_covers.py tests/integration/test_post_list_api.py tests/integration/test_post_detail_api.py tests/integration/test_review_privacy.py` → 全部通过
  - `make api-contract` → 退出 0，无改动
- Commit: `feat: give each listed post the thumbnail of its first image`

### Task 4: 列表每项显示小图
- OpenSpec tasks: 2.2
- Proves: post-listing / 列表里的小图（没有合格的、晚到或打不开都不跳、手机上没有小图、读屏与键盘、中文界面、英文界面）
- Files:
  - Create: `web/src/features/post-listing/Cover.tsx`、`PostList.test.tsx`（`add-list-details` 已建就追加）、`web/e2e/post-covers.spec.ts`
  - Modify: `web/src/features/post-listing/PostList.tsx`、`PostList.module.css`
- Interfaces:
  - Consumes: `post.coverImageUrl: string | null`。
  - Produces: `Cover({ src }: { src: string })`（`'use client'`，default export，不进 `index.ts`）；`PostList` 加可选 `withCovers?: boolean`（默认 true，false 时不渲染框和图，`add-author-follows` 用）。
- RED:
  - Vitest「列表里的小图」：有图时 `li` 里一个 `img`，`alt=""`、`width=360`、`height=240`、`loading="lazy"`、`src` 是路径 `/media/…-thumb.jpg`（不带域名），不在任何 `a` 里，`queryByRole('img')` 为空；`null` 时没有 `img` 和框；`withCovers={false}` 时有封面也没有 `img` 和框；`error` 事件后 `img` 消失、框还在。
  - `post-covers.spec.ts`（`signIn(context,'author')`，照 `write-image-library.spec.ts` 经 `page.request.put` 上传 `screenshot()` 的图，再 `seedPosts`；前后 `clearPosts()`、`clearMedia()`）:
    - 「列表里的小图 / 手机上没有小图」375：滚到底，`page.on('request')` 没有任何 `-thumb.jpg`，文字宽等于项宽；`javaScriptEnabled: false` 再走一遍。
    - 「列表里的小图 / 晚到或打不开都不跳」640 与 1280：拦 `**/media/*-thumb.jpg` 3 秒后放行，另一次 `fulfill` 429；各项标题、摘要、框的 `boundingBox` 前后相同；框为 120×80；429 后框内没有 `img`，底色是 `surface-warm`；无横向滚动。429 那次 `goto` 立即返回错误（覆盖水合前失败）。
    - 「列表里的小图 / 没有合格的」：正文只有 `https://elsewhere.invalid/a.png`，文字宽等于项宽，没有发往该主机的请求。
    - 「列表里的小图 / 中文界面」「列表里的小图 / 英文界面」1280：按规格量右边缘、不重叠、读屏文字与横向滚动；深色再看一遍，axe 0 项 serious 或 critical。另在 320px 各开一次，没有横向滚动。
    - 「列表里的小图 / 读屏与键盘」：逐个 Tab，焦点从不在 `img` 或框上；列表里 `getByRole('img')` 数为 0。
  - 预期：找不到 `img`。
- GREEN:
  - `Cover`：固定框 `div.cover` 里放 `next/image`（`unoptimized`、`alt=""`、`width={360}`、`height={240}`），`onError` 后不渲染图。外面包 `<picture>`，第一个子元素是 `<source media="(max-width: 639.98px)" srcSet="data:image/gif;base64,R0lGODlhAQABAAAAACw=">`，窄屏因此根本不选小图的网址（design D15）。用 `next/image` 是因为它会补发水合前的错误。
  - `PostList`：有图时 `li` 加类名成 flex，原内容包进 `div`（`flex: 1; min-width: 0`），`Cover` 在右；`src={new URL(post.coverImageUrl).pathname}`。无图时结构不变。
  - CSS：框 `flex: none`、120×80、`border-radius: var(--radius-sm)`、`background: var(--surface-warm)`、`overflow: hidden`；`img` 100% 宽高、`object-fit: cover`；`max-width: 639.98px` 时框 `display: none`；间距 `var(--space-3)`。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/features/post-listing src/app/page.test.tsx src/styles` → 全部通过
  - `pnpm --dir apps/web exec tsc --noEmit`、`pnpm --dir apps/web exec eslint src e2e`、`pnpm --dir apps/web exec prettier --check src e2e` → 退出 0
  - `make e2e E2E_ARGS="e2e/post-covers.spec.ts e2e/post-listing.spec.ts e2e/post-quality.spec.ts"` → 全部通过；`post page scripts: N bytes` ≤ 153600
- Commit: `feat: show a thumbnail beside posts in lists`

## 实施之外（tasks.md 的 Workflow follow-up）

- 部署后打开首页，看后端内存与 CPU 告警。
- `add-post-rankings` 也改 `services.list_posts` 与 `PostList`，后合的一方合并；排行榜不放小图。

## Review Focus

1. 手机竖拍、靠 EXIF 转向的照片：小图应是正的 —— Task 1。
2. 生成途中请求被取消：仍只许一张在生成 —— Task 1。
3. 图片地址写在缩进代码块或 HTML 注释里：不应被选中 —— Task 3。
4. 页面还没水合时小图就失败：仍应藏掉，不留破图标 —— Task 4。
5. GIF 首帧比逻辑屏幕大，记录的尺寸很小、解出来很大：应 404，不解码 —— Task 1。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 2 |
| 2.1 | Task 3 |
| 2.2 | Task 4 |
