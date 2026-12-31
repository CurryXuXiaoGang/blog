# Implementation Plan: add-post-search

Spec: openspec/changes/add-post-search/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 读者能用中英文搜到已发布文章，文章页下方显示相关文章。

**Architecture:** 后端进程缓存已发布文章的纯文字与特征，每次请求按当前已发布清单匹配和排序；站点服务端渲染结果，表单是原生 GET。不加迁移、扩展；加一个依赖 `markdown-it-py`（design D5，协调者定 2026-12-31，不是 owner 批准）。

## Global Constraints

- 「绿灯 = `make check` 通过。」不能只跑新测试文件（arch.md §2、sdd-standard §4）
- 「`repositories` 是**唯一**发 SQL 的地方。」`services` 不依赖 FastAPI；`content` 只依赖 `core`（arch.md §3）
- 「`features` 之间只能通过各自的 `index.ts` 互相引用」；后端调用经生成的接口客户端（arch.md §3）
- 「禁止：`print` 调试、字符串拼接 SQL、在异步路径里做阻塞调用」；TypeScript 禁止 `any`（arch.md §4）
- 「不 mock 数据库」；「测试名包含 Requirement 或 Scenario 的名称」（arch.md §5）
- 组件里禁止写死色值、字号、间距、圆角，只能引用令牌；最小宽度 320px 无横向滚动条；字重只用 400 与 600（docs/baseline/design.md §2.1、§3、§8）
- 中英文案逐字按 design.md D15；`apps/api/app/` 里不写中文字符串字面量（`test_reasons_registered.py`）
- 搜索词不写日志、不进数据库（specs）
- 每个 Task 走 TDD；提交用 `feat` / `test` / `docs`

## Tasks

### Task 1: 匹配与片段（先证明，再往下做）
- OpenSpec tasks: 1.1
- Proves: site-search / 匹配规则（两个 Scenario）；结果的排序与显示 / 正文很长时的片段
- Files: Create `apps/api/app/content/search/__init__.py`、`search/text.py`；Test `apps/api/tests/unit/test_search_text.py`
- Interfaces:
  - `term_patterns(query: str) -> list[re.Pattern[str]]`
  - `matches(patterns, *fields: str) -> bool`（全部词都在某个字段里）
  - `Segment(text: str, hit: bool)`（NamedTuple）；`mark(patterns, text) -> list[Segment]`（重叠区间合并）
  - `snippet(patterns, body: str, summary: str) -> list[Segment]`
- RED: 用 spec 两条「匹配规则」Scenario 的原文与期望值做参数化；另测 `C++`、`(`、`.*` 按原样匹配；`mark` 对 `abab` 与词 `aba`、`bab` 得到一个合并区间；第 3000 字处的「火星」片段总长 ≤ 100、首尾为「…」。预期失败：模块不存在
- GREEN: 每个词在中文与 ASCII 字母数字相接处切开，各段 `re.escape` 后用 `\s*` 连接，`re.IGNORECASE`。片段共取 96 字符，从正文首个命中前 30 字符起，另加「…」，总长不超过 100；正文没命中取摘要前 96 字符
- Verify: `cd apps/api && uv run pytest tests/unit/test_search_text.py` → 全过。任一匹配 Scenario 过不了就停下报告，不做后面的 Task

### Task 2: 正文转纯文字
- OpenSpec tasks: 1.2
- Proves: site-search / 按读者看到的文字匹配
- Files: Create `search/plain.py`、`search/budget.py`、`apps/web/src/features/post-reading/searchText.samples.json`；Modify `search/index.py`、`search/related.py`、`pyproject.toml`、`uv.lock`；Test `tests/unit/test_search_text.py`、`test_search_parity.py`、`test_search_index.py`、`tests/integration/test_search_first_build.py`、`post-reading/searchText.test.tsx`
- Interfaces: `plain_text(markdown: str, budget: CpuBudget) -> str`（空白合并为单个空格；超时抛 `OverBudgetError`）
- RED: spec 两条 Scenario；代码块内的 `<!-- x -->` 与 `<String>` 保留；`<script>甲</script>`、`[r]: https://example.com/zzz`、裸网址被去掉；与站点渲染的对照样例一致；刁钻输入每 100 KB 不超过 1.5 秒，且都能中途停下；超时那篇只搜标题和摘要、不重算、日志无正文（design D16）
- GREEN: `markdown-it-py`（嵌套上限 20）认出 Markdown，原始 HTML 交给 `html.parser`，按站点白名单的结果取字（design D5）；每篇 2 秒 CPU 上限（design D16）。首版的手写正则已删除
- Verify: 同 Task 1，外加 `tests/unit/test_reading_minutes.py` 仍全过

### Task 3: 缓存与搜索接口
- OpenSpec tasks: 2.1
- Proves: site-search / 搜索与推荐只含已发布内容；结果的排序与显示；无法搜索的输入与空结果（接口部分）
- Files: Create `search/index.py`、`search/service.py`、`search/router.py`、`search/schemas.py`；Modify `content/repositories.py`、`app/router.py`、`app/main.py`；Regenerate `apps/api/openapi.json`、`apps/web/src/lib/api-client/`；Test `tests/integration/test_search_api.py`
- Interfaces:
  - `repositories.list_published_versions(session)` → `(id, updated_at, published_at, slug)` 行；`repositories.list_contents(session, ids)` → `(id, title, summary, body_markdown)` 行，两者都只取已发布
  - `IndexedPost(id, slug, published_at, title, summary, body: str, features: Counter[str], tags: frozenset[str] = frozenset())`
  - `SearchIndex.snapshot(session) -> list[IndexedPost]`，挂 `app.state.search_index`
  - `GET /api/v1/search?q=&page=1&page_size=10` → `SearchPage{items: SearchHit{slug,title: Segment[],publishedAt,snippet: Segment[]}[], total, page, pageSize}`，operationId `searchPosts`
- RED: 用 `make_post` 建数据，覆盖 spec 三条需求的 Scenario；草稿另用 `post_working_copies` 行证明未发布改动搜不到；`q` 为 `"  "`、`"%%"`、51 个「长」分别得 400 `query_blank` / `query_no_text` / `query_too_long`；50 个字与含 NUL、表情的输入不是 500。预期失败：404
- GREEN: 先去首尾空白再判长度（码点数）；权重 10/4/1，键 `(-score, -published_at)`。`snapshot` 用 `asyncio.Lock`；只为 `(id, updated_at)` 变了的篇目取内容；`plain_text` 与匹配放 `asyncio.to_thread`；库里取不到内容的篇目跳过。响应用 `cached_json`
- Verify: `cd apps/api && uv run pytest tests/integration/test_search_api.py`；`make api-client` 后 `make api-contract` 通过

### Task 4: 限流与日志
- OpenSpec tasks: 2.2
- Proves: site-search / 限流与搜索失败 / 超过限流；搜索词不进服务日志（后端侧全部 Scenario）
- Files: Modify `core/quota/__init__.py`、`app/main.py`、`search/router.py`；Test `tests/unit/test_window_counter.py`、`tests/integration/test_search_api.py`
- Interfaces: `WindowCounter(limit: int, window_seconds: int).take(now: datetime) -> int`（0 表示放行，否则为还要等的秒数），挂 `app.state.search_rate = WindowCounter(60, 60)`
- RED: 第 61 次返回正数，过 60 秒返回 0；接口第 61 次 429、`code=search_busy`、带 `Retry-After`；无效输入不计数。日志测试仿 `test_credential_privacy.py` 捕获输出，搜「绝密词甲」后断言原文与百分号编码都不出现
- GREEN: 固定窗口；用 `app.state.clock`；超限抛 `TooManyRequestsError("Too many searches", seconds, extra={"code": "search_busy"})`
- Verify: 两个测试文件全过

### Task 5: 相关文章接口
- OpenSpec tasks: 3.1
- Proves: site-search / 相关文章；相关文章的更新与缺省（接口部分）
- Files: Create `search/related.py`；Modify `search/index.py`、`search/router.py`、`search/schemas.py`；Regenerate 客户端；Test `tests/unit/test_related.py`、`tests/integration/test_related_api.py`
- Interfaces:
  - `features(title: str, summary: str, body: str) -> Counter[str]`（design D12，留前 200）
  - `rank_related(current: IndexedPost, others: list[IndexedPost], limit: int = 3) -> list[IndexedPost]`
  - `GET /api/v1/posts/{slug}/related` → `RelatedPosts{items: {slug,title,publishedAt}[]}`，operationId `relatedPosts`
- RED: 两组题材的 4 篇，甲的第一名是乙；无共同特征得空；少于 3 篇得空；不含自身；草稿、下线、历史 slug 得 404；下线乙后列表无乙；两篇相似度相同时给其中一篇 `tags` 相同值，它排前（证明 D13）
- GREEN: `idf = log((N + 1) / df)`（共有词的权重不归零，只有三篇同题材时区块仍在），`score = cosine + 0.2 * jaccard(tags)`，只留 `score > 0`，键 `(-score, -published_at)`。计算放 `asyncio.to_thread`
- Verify: 两个测试文件全过；`make api-contract` 通过

### Task 6: 搜索表单、首页入口与 /search 页面
- OpenSpec tasks: 4.1、4.2
- Proves: site-search / 搜索入口与表单；结果的排序与显示；无法搜索的输入与空结果；限流与搜索失败 / 接口不可用；搜索词不进服务日志（站点侧全部 Scenario）；搜索页不被收录；搜索界面的语言与可访问性 / 英文界面
- Files: Create `apps/web/src/features/post-search/{index.ts,SearchForm.tsx,SearchResults.tsx,search.module.css}`、`app/search/page.tsx`；Modify `app/page.tsx`、`features/post-listing/HomeLayout.module.css`、`lib/i18n/messages.ts`、`lib/read-failure.ts`；Test `features/post-search/SearchForm.test.tsx`、`app/search/page.test.tsx`、`app/page.test.tsx`、`lib/logging` 相关断言
- Interfaces: `SearchForm({ defaultValue?: string })`（`'use client'`，为了切换语言时更新 `placeholder` 与标签）；`SearchResults({ page: SearchPage })`；`logReadFailure` 的页面名加 `'search' | 'related'`
- RED: 表单是 `role="search"`、`action="/search"`、`method="get"`，输入框 `name="q"`、`type="search"`、`enterKeyHint="search"`、`maxLength=50`、有标签、无 `autoFocus`、无 `onChange` 请求；页面对空白 `q` 不调接口；`q` 为数组取第一个；三种 400、429、网络失败分别显示 D15 的句子（中英各断言）；`hit` 段画 `<mark>`；标题与片段 `lang="zh-CN"`；`total>20` 显示上限句；`generateMetadata` 返回 `robots: {index:false, follow:false}` 且标题不含 `q`；站点日志不含 `q`（原文与网址编码），逐一覆盖：正常、没有结果、超长、只有符号、被限流、后端 500、连不上、等太久、中途断开、404、参数格式不对、渲染出错时 Next 自己打印的错误
- GREEN: 页面调 `searchPosts({...apiOptions(), query: {q, page_size: 20}})`；重试链接 `/search?q=${encodeURIComponent(q)}`。首页用 `.titleRow`（flex、换行、两端对齐）包住 `h1` 与表单，宽屏占整行。输入框 `font-size: var(--text-reading)`、`min-height: var(--tap-target)`、边框 `var(--border-input)`；按钮用主按钮样式；`mark` 用 `var(--accent-soft)` 底、`var(--fg)` 字
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-search src/app/search src/app/page.test.tsx` 全过

### Task 7: 文章页相关文章
- OpenSpec tasks: 4.3
- Proves: site-search / 相关文章的更新与缺省 / 只有两篇、读取失败
- Files: Create `features/post-search/RelatedPosts.tsx`；Modify `features/post-search/index.ts`、`features/post-reading/Article.tsx`、`app/posts/[slug]/page.tsx`；Test `app/posts/[slug]/page.test.tsx`、`features/post-search/RelatedPosts.test.tsx`
- Interfaces: `RelatedPosts({ posts: RelatedPost[] })`（空数组返回 `null`）；`Article` 新增可选 `related?: ReactNode`，渲染在 `PostNav` 之前（`features` 之间不互相引用，由页面传入）
- RED: 有 3 项时出现二级标题「相关文章」与链接，位置在上下篇之前；空、500、超时时没有区块且正文照常
- GREEN: 页面里 `Promise.all` 同时读文章与 `relatedPosts`，后者 `signal: AbortSignal.timeout(1000)`；失败记 `logReadFailure('related', …, slug)`
- Verify: `pnpm --dir apps/web exec vitest run "src/app/posts" src/features/post-search src/features/post-reading` 全过

### Task 8: 端到端、耗时与基线
- OpenSpec tasks: 5.1、5.2
- Proves: site-search / 搜索入口与表单（从首页搜索并后退、打字途中、关闭脚本）；搜索界面的语言与可访问性 / 窄屏与无障碍；相关文章的更新与缺省 / 下线后消失
- Files: Create `apps/web/e2e/post-search.spec.ts`；Modify `docs/baseline/prod.md`（`site-search` 行名字不变，说明补成「站内搜索与相关文章」）、本 change 的 `verification.md`
- Interfaces: 用 `e2e/seed.ts` 的 `seedPosts`；标题一律以「示例」开头
- RED: 360px 首页输入后回车到 `/search?q=…`，后退回首页；`javaScriptEnabled: false` 结果相同；只输入不提交时没有发往 `/search` 的请求；320px 无横向滚动、浅深色 axe 无 serious/critical；乙下线后甲页面无乙
- GREEN: 只修测试暴露的问题
- Verify: 本机 `make e2e E2E_ARGS="e2e/post-search.spec.ts"` 与 `make check` 通过；完整 `make e2e` 在 `make check` 通过后也在本机跑，分两片，一片完了再跑下一片（`E2E_ARGS=--shard=1/2`、`E2E_ARGS=--shard=2/2`；协调者定 2026-12-31，原因是 GitHub 暂时推不上去），推送后 GitHub 再跑一遍，合并前必须过。临时脚本在集成测试库插 300 篇各 1 万字示例文章，记首次与后续耗时（不提交脚本）；后续请求超过 300 ms 就停下报告

## Review Focus

1. 输入里的正则符号（`C++`、`(`、`*`）按原样匹配，不报错（Task 1 测）
2. 很长或畸形的正文（未闭合围栏、大量 `<`）不让请求卡住（Task 2 测）
3. 地址里 `q` 出现多次、含控制字符或表情，页面与接口不出 500（Task 3、6 测）
4. 清单查询与取内容之间文章被下线，不报错也不显示它（Task 3 代码处理，评审看）
5. 首页加了表单后，现有首页的版式与键盘顺序测试仍通过（Task 8 全量 e2e）

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 2.1 | 3 |
| 2.2 | 4 |
| 3.1 | 5 |
| 4.1、4.2 | 6 |
| 4.3 | 7 |
| 5.1、5.2 | 8 |
