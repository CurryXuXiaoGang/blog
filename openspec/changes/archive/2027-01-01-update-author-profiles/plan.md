# Implementation Plan: update-author-profiles

Spec: openspec/changes/update-author-profiles/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints

- 开关只改 `deploy/cfn/app.yaml` 的 `Default`；`apps/api/app/core/config.py` 与 docker-compose.yml 不动。
- 不改全局 `.tap-target`；不改 `expectTapTarget`、不放宽任何检查；不加依赖、不加权限。
- 不改 PR 39 改动的文件（含 `test_feeds_api.py`、`feeds/service.py`、`articleJsonLd.ts`）；改坏代码做反向证明后必须改回。
- 站长简介为空时不改文字和版面。
- 不动首页标题那一行的样式（`HomeLayout.module.css` 的 `.titleRow`、`.title` 及其内容）。
- e2e 只跑 `make e2e E2E_ARGS="e2e/authors.spec.ts"`；跑之前看 `docker ps`，有 curryxu-e2e 容器就等，不停它；一次只跑一份。不跑整套 make check / make e2e。
- 后端测试加 `-v -o faulthandler_timeout=150 -o faulthandler_exit_on_timeout=true`；DOCKER_HOST 见 arch.md §2。
- 「草稿和下线的文章不会出现在公开列表里」这类测试失败：完整输出存进 .superpowers/，停下上报，不重跑。
- 命令写成单条普通命令；被拒绝就停下上报，不换写法。不运行 orca、不推送、不动 AWS、不向 curryxu.com 及子域名发请求、不打开 .env 与 *.local；临时文件放 .superpowers/。
- 仓库公开：不写邮箱、账号编号、密钥、本机路径、花费。注释用英文，短。
- arch.md §5：「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称」。
- 提交信息末尾：`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`。

## Review Focus

- 30 个字的笔名换行：每一行都要靠左，页面不横向滚动。
- 一字笔名贴着屏幕左边：能点到的宽度。
- 桌面宽度：扩出去的区域不能压到标签链接。
- 英文界面与已注销作者（没有链接）版面不变。
- 开关打开前后，订阅者不会重新收到旧条目。

## Tasks

### Task 1: 作者名字对齐与点击范围

- OpenSpec tasks: 1.1
- Proves: author-profile / 作者名字的对齐与点击范围 / 两个 Scenario
- Files: `apps/web/e2e/authors.spec.ts`、`apps/web/src/app/globals.css`、`apps/web/src/features/post-reading/post.module.css`、`ArticleView.tsx`、`apps/web/src/features/post-search/SearchResults.tsx`、`RelatedPosts.tsx`
- Interfaces: 全局类 `author-target`（只用于作者链接）
- RED: `authors.spec.ts` 新增 390×844、hasTouch 的 describe「作者名字的对齐与点击范围」，笔名「一」与 `'名'.repeat(30)` 各跑一遍。
  - 左边：对链接里文字节点 `Range.getClientRects()` 的**每一行**，与对应标题文字左边相差 `<= 1`（不量链接盒子）。对应关系：首页列表、`/tags?name=`、`/archive?month=2026-11`、`/search?q=`、相关文章、作者主页列表——同一条目的标题链接；文章页标题下——h1；关于作者——它的 h2；作者卡片（只有一位作者有已发布文章、两位两种）——卡片里的简介；作者主页——h1 与篇数。
  - 每页断言 `scrollWidth <= clientWidth`。
  - 一字笔名：新辅助函数 `hitRect(page, link)` 滚到中间后从链接中心用 `elementFromPoint` 向四边按 0.25px 探到头，返回矩形；宽、高 `>= 43.5`；与同页标题链接、标签链接的 `boundingBox` 不相交。每个出现处都测。
  - 预期失败：文章页两处左边不齐；搜索与相关文章一字笔名宽度约 40。失败输出存 `.superpowers/red-alignment.txt`。若搜索与相关文章实际够 44，照实记录并不给它们换类。
- GREEN:
  - `globals.css` 加 `.author-target`（`position: relative`）与 `::after`：`left: calc(-1 * var(--page-gutter))`、`width: calc(100% + var(--page-gutter))`、`min-width: calc(var(--tap-target) + var(--space-4))`、`top: 50%`、`height: 100%`、`min-height: var(--tap-target)`、`transform: translateY(-50%)`。
  - `post.module.css` 1024px 以下 `.author` 去掉 `justify-content` 与 `min-width`；1024px 以上 `a.author::after { content: none; }`。
  - `ArticleView` 作者链接加 `author-target`；`SearchResults`、`RelatedPosts` 作者链接的 `tap-target` 换成 `author-target`。
- Verify: `authors.spec.ts` 全过；`pnpm --dir apps/web exec vitest run src/features/post-search src/features/post-reading`、eslint、prettier、tsc 通过。桌面宽度下文章页作者链接没有 `::after`。
- Commit: `fix(web): align the author's name with the title on a phone`

### Task 2: 打开线上开关

- OpenSpec tasks: 2.1、2.2
- Proves: author-profile / 线上保持开启作者资料 / 发布、回滚
- Files: `deploy/tests/assert_templates.py`、`deploy/tests/run.sh`、`deploy/cfn/app.yaml`、`deploy/README.md`
- RED: `test_app_author_profiles_switch` 期望 `'Default': 'true'`，注册名改为「线上保持开启作者资料 / 应用栈参数只取 true 或 false，默认开启」；run.sh 用例 26 断言 ` AuthorProfilesEnabled=true`。两者先失败。
  用例 29b2 改为把副本默认值设成 `false`、断言传 `false`（改模板默认值就传新值；这条改前改后都应通过）。回滚用例保留现有断言，注释补一句：`cloudformation deploy` 对没传的参数沿用栈里的值，所以回滚不会关掉开关，也不受模板新默认值影响。
- GREEN: `app.yaml` 里 `AuthorProfilesEnabled` 的 `Default: 'true'`，只改这一个值。README「作者资料功能开关」一节写：已经打开（以合并发布为准）；为什么一直开着（curryxu.com 首页靠文章列表的 author 分出哪篇是站长写的，关掉后是 null）；要关先告诉维护 curryxu.com 首页的「curryxu主页」和站长；怎么关（`Default` 改回 `'false'` 发 PR）；回滚不改它。README 里「打开前必须先对照隐私政策核对」改成已核对过（2027-01-01）；并加一条：打开「开放写作」之前「笔名审核」（add-profile-review）必须先上线，否则还没有公开文章的人作者主页也打得开，与政策「第一篇文章通过以后才公开」不符；来源写「协调者转来的政策核对结论」。「规格与期望任务数」一节的显式传参清单补上 `AuthorProfilesEnabled`。
- Verify: `bash deploy/tests/run.sh` 全过；模板断言全过（调用方式照 Makefile 的 deploy-check）。
- Commit: 与 Task 3 合为 `feat(deploy): switch author profiles on`

### Task 3: 核对公开的内容

- OpenSpec tasks: 3.1、3.2
- Proves: author-profile / 线上保持开启作者资料（打开后的公开内容）；作者公开资料 / 公开接口不带账号信息
- Files: 新建 `apps/api/tests/integration/test_feed_owner_unchanged.py`、`test_author_public_fields.py`；`apps/web/e2e/authors.spec.ts`
- 内容（守护测试，一写就过）：
  - 订阅源：站长笔名 curry、同一批文章，开关关与开时 `/api/v1/feed.xml` 的响应体与 ETag 逐字节相同；`/api/v1/posts` 的 url 相同；`/api/v1/sitemap.xml` 原有条目与 lastmod 不变，只多 `/authors/curry/`。临时改坏 `feeds/service.py` 的 `author_of` 看它失败，改回。
  - 接口：posts 列表与详情、authors 列表与详情、search、related、feed、sitemap 的响应里没有账号编号；`author` 对象的键恰为 `handle,name,departed`，作者对象恰为 `handle,name,bio,postCount`，条目的键是现有 schema 的全集。
  - 页面：经站点取首页、标签、归档、作者主页、搜索、文章页、`/feed.xml`、`/sitemap.xml`，含公开内容、不含种子账号编号；文章页 JSON-LD 的 `author` 恰为 `@type,name,url`。测试名带「公开接口不带账号信息」。
  - 报告里给出口清单：每个出口公开哪些字段、哪条测试守着。
- Verify: 两个后端文件通过；`authors.spec.ts` 通过；`ruff check`、`ruff format --check`、mypy 通过。
- Commit: `feat(deploy): …`（同 Task 2）

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 2.1 | Task 2 |
| 2.2 | Task 2 |
| 3.1 | Task 3 |
| 3.2 | Task 3 |
