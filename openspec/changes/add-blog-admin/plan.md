# Implementation Plan: add-blog-admin

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。步骤用 RED → GREEN → Verify → Commit。

Spec: openspec/changes/add-blog-admin/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 站长在一个只有他打得开的地方审核、下线、停写。

**Architecture:** 后端 `content/site_admin/` 全走 `OwnerRoute`；网页 `features/blog-admin/`；页面能不能打开由 `src/proxy.ts` 问后端。

**Tech Stack:** FastAPI、SQLAlchemy 2 异步、Next.js 16 / React 19、pytest、Vitest、Playwright。零新依赖，无迁移。

## 实施前置

`add-post-review`、`update-guest-post-display`、`add-open-writing`、`add-profile-review` 已合入 main；开工前按合入后的代码核对函数名（`OwnerRoute`、`stop_writing`、`resume_writing`、`hold_membership(by_owner=)`、`renderMarkdown({ guest })`）。

第一段（现在做）：Task 1（含总后台待办与 `changed`）、页面的 Task 3 到 7 里不涉及停写、作者栏和资料审核的部分。Task 2、Task 8 和「从提交到公开」的验收是第二段。第一段的服务端在 `feature/add-blog-admin`，页面在 `feature/add-blog-admin-web` 同时写（协调者决定）。名单行用现有的 `lock_member`，见 design D10；下文的 `hold_membership(by_owner=True)` 以 D10 为准。

页面另做 tasks 3.7（外部图片的链接，见 post-reading 增量）与各页面的中英文场景（BR-13、AC-7）。

## Global Constraints

- 每个后台接口都用 `OwnerRoute`；别人得到的 404 与不存在的接口逐字节相同。
- 锁的次序：账号锁 → 名单行 → 工作稿 → 审核记录。
- 响应与页面里没有账号编号、邮箱、草稿；日志只有动作与内部编号。
- 来自作者的文字只经 React 文本节点或 `renderMarkdown` 显示；「禁止：…未经消毒的 `dangerouslySetInnerHTML`」（arch.md §4）。
- 访问令牌不写日志、不进错误信息；代理只把它发给 `API_INTERNAL_URL`。
- 「`features` 之间只能通过各自的 `index.ts` 互相引用」；接口调用经生成客户端；「禁止 `any`」；中英文一起加；组件里禁止写死色值、字号、间距。
- 「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」
- 「**绿灯 = `make check` 通过。**」：整套由 GitHub 在草稿 PR 上跑。

## Tasks

### Task 1: 概况与全部文章
- OpenSpec tasks: 1.1、1.2、1.4
- Proves: blog-admin / 下线任何一篇文章、恢复匿名文章、后台操作的日志
- Files: Create `apps/api/app/content/site_admin/{__init__,router,service,repositories,schemas}.py`、`tests/integration/test_site_admin_posts.py`；Modify `app/router.py`、`app/content/admin_service.py`、`app/content/review/repositories.py`、`tests/integration/test_admin_access.py`
- Interfaces: `SiteAdminService.overview()`、`list_posts(page, page_size)`、`take_down(post_id, reason: str | None)`、`restore(post_id)`；`AdminService.take_down(post_id, reason) -> None`；`review.repositories.put_returned(session, *, post_id, user_id, version, reason, at)`
- RED: 规格每个场景；下线与作者保存、提交、站长在另一窗口通过、作者退出（删除与保留各一次）同时到达，每种都断言最后不公开；匿名文章下线、恢复前后 `posts` 行除状态外逐列相同；归属为 `removed` 的不在列表且下线得 404；四种身份对每个路由；日志整行。
- GREEN: 先不加锁读归属。归属为空走现有 `unpublish`（版本取锁内的值）；`departed` 直接锁工作稿行；其余 `hold_membership(by_owner=True)` 后锁工作稿、删等待记录、写退回记录；名单行已不在时回滚，重读归属一次，`departed` 改走匿名那条路，否则 404。
- Verify: `uv run pytest tests/integration/test_site_admin_posts.py tests/integration/test_admin_access.py tests/integration/test_review_decide.py tests/unit/test_reasons_registered.py`
- Commit: `feat(api): let the site owner take any post offline`

### Task 2: 作者与停写
- OpenSpec tasks: 1.3、1.4
- Proves: blog-admin / 停掉与恢复写作、后台操作的日志
- Files: Modify `app/content/site_admin/*`；Create `tests/integration/test_site_admin_writers.py`
- Interfaces: `list_writers()`、`stop(profile_id)`、`resume(profile_id)`、`resume_left(stopped_at)`
- RED: 规格每个场景；停写与退出、与注销同时到达；日志整行；注销后「已退出」里也没有他；站长自己的资料编号停写得 404；响应里没有账号编号。
- GREEN: 由资料编号查出账号编号 → `lock_account` → 在锁内再查名单行，不在即 404 → `stop_writing`。
- Verify: `uv run pytest tests/integration/test_site_admin_writers.py tests/integration/test_writing_stops.py`
- Commit: `feat(api): let the site owner stop and resume a writer`

### Task 3: 谁能打开后台
- OpenSpec tasks: 2.1、2.2
- Proves: blog-admin / 别人打开后台是不存在、审核陌生人的内容不伤到站长（被嵌入）；integration-curryxu / 只在需要身份的接口读取登录 Cookie
- Files: Modify `apps/web/src/proxy.ts`、`src/app/not-found.tsx` 与各自测试；Create `src/components/RenewForAdmin.tsx` 与测试、`e2e/admin-hidden.spec.ts`；不改 `next.config.ts`
- Interfaces: `async function adminPage(request: NextRequest): Promise<NextResponse>`；`RenewForAdmin({ authUrl })`
- RED: 没有 Cookie、别人、站长没过两步验证、站长、后端故障五种回答；转发的请求只带 `cx_access` 一个 Cookie；失败日志里没有令牌；404 的正文与 `/no-such-page` 相同；`RenewForAdmin`：站长过期后重开恰一次；普通作者登录有效、登录过期、没登录三种都不重新载入；别的 404 地址一个请求都不发；大小写、结尾斜杠、`//write/admin`、编码写法都不能绕过；放行时 CSP 逐字等于 D3，其余回答都没有这个头；后端故障与超时都是 404。e2e：同一个登录分别请求 /write/admin 与 /no-such-page，比较状态、响应头名称和正文；带结尾斜杠、HEAD、`/write/%61dmin` 与对应的普通地址各比一次；再带 `RSC: 1` 比一次（代理里看不到这个头，只能在 e2e 测）。
- GREEN: 检查加在结尾斜杠的 308 之后，`/write/admin/` 先和别的地址一样跳转；匹配前把路径解码一次，解码后以 `/write/admin` 为首段的都算。没有 Cookie 时不问后端，直接 404。放行用 `NextResponse.next()` 再设响应头。进出后台的链接都用普通 `<a>`：客户端跳转不重新取文档，CSP 就不生效。
- Verify: `pnpm --dir apps/web exec vitest run src/proxy.test.ts src/components src/app`；`make e2e E2E_ARGS="e2e/admin-hidden.spec.ts"`
- Commit: `feat(web): hide the admin pages from everyone but the site owner`

### Task 4: 三栏与待审核
- OpenSpec tasks: 3.1、3.5
- Proves: blog-admin / 后台三栏；post-authoring / 从写作页进后台
- Files: Create `src/app/write/admin/{layout,page}.tsx`、`features/blog-admin/{index.ts,AdminNav.tsx,Pending.tsx,messages.ts,blog-admin.module.css}` 与测试；Modify `lib/admin-api.ts`、`features/post-authoring/PostTable.tsx`；生成接口客户端
- Interfaces: `createAdminApi().site`、`.reviews(page)`、`.profileReviews()`；两个列表合并后按时间排
- RED: 规格每个场景、中英文；当前栏 `aria-current="page"`；数字变化读屏能读到；别人的 `/write` 不发 `site` 请求。
- GREEN: 三栏是链接，不是页内切换。
- Verify: `pnpm --dir apps/web exec vitest run src/features/blog-admin src/features/post-authoring src/app/write`；`make api-contract`
- Commit: `feat(web): show the site owner what waits for them`

### Task 5: 审核页
- OpenSpec tasks: 3.2、3.3、3.6
- Proves: blog-admin / 审核页、审核陌生人的内容不伤到站长；post-authoring / 预览
- Files: Create `src/app/write/admin/review/page.tsx`、`features/blog-admin/{Review,Changes,ReturnDialog,ProfileReview}.tsx` 与测试；Modify `features/post-authoring/Preview.tsx`、`PreviewPane.tsx`
- Interfaces: `renderMarkdown(body, { guest: true, language, imageSrc })`，`imageSrc` 把 `/media/<编号>…` 换成 `/api/v1/admin/reviews/<提交编号>/images/<编号>`；`Preview` 接 `guest: boolean`
- RED: 规格每个场景；`review_gone`、`profile_changed`、`slug_taken`、`missing_image`、`name_taken` 各有中英文说明和下一步；通过的请求带 `profileSeen`；回音丢了时重读，已不在等待就照实说；原文按纯文字显示并标出换行；作者预览里外站图片是链接、站长预览不变。
- GREEN: 内容区复用 `ArticleView`，不带可点的作者链接。
- Verify: `pnpm --dir apps/web exec vitest run src/features/blog-admin src/features/post-authoring src/features/post-reading`
- Commit: `feat(web): review a post as readers will see it`

### Task 6: 全部文章与作者
- OpenSpec tasks: 3.4
- Proves: blog-admin / 下线任何一篇文章、恢复匿名文章、停掉与恢复写作
- Files: Create `src/app/write/admin/{posts,authors}/page.tsx`、`features/blog-admin/{AllPosts,Writers}.tsx` 与测试
- Interfaces: 用 Task 1、2 的接口；时间按 Asia/Shanghai，停写时间到秒
- RED: 规格每个场景的页面部分；每个操作二次确认并写明后果；失败保留已填的原因；「现在 N 人，上限 200」。
- GREEN: 复用 `ConfirmDialog`、`Pagination`。
- Verify: `pnpm --dir apps/web exec vitest run src/features/blog-admin src/app/write`
- Commit: `feat(web): take posts offline and stop writers from the admin pages`

### Task 7: 端到端
- OpenSpec tasks: 4.1、4.2
- Proves: blog-admin / 通过的文章所有人都看得到、审核陌生人的内容不伤到站长、审核页
- Files: Create `apps/web/e2e/{blog-admin,open-writing-acceptance}.spec.ts`；Modify `e2e/{auth,seed}.ts`
- Interfaces: 四个浏览器窗口：甲、乙、没登录、站长
- RED: 验收：甲开始写作、写、提交 → 乙和没登录的人在首页、标签、归档、搜索、订阅源、甲的主页都找不到 → 站长在后台通过 → 两人在首页都看到、写「林一」、点进去是甲公开的文章 → 乙的「我的文章」没有它。恶意内容：页面上没有脚本运行的痕迹，全部请求只有本站和登录服务。320px、键盘、axe。
- GREEN: 不过就修。
- Verify: `make e2e E2E_ARGS="e2e/blog-admin.spec.ts e2e/open-writing-acceptance.spec.ts"`
- Commit: `test(web): follow a post from submission to every reader`

### Task 8: 收尾
- OpenSpec tasks: 4.3
- Proves: 全部
- Files: Modify `docs/baseline/prod.md`（§3 加 `blog-admin`，§2 站长一栏写能做什么）、`docs/baseline/arch.md`（§7 代理转交）；Create `openspec/changes/add-blog-admin/verification.md`
- Interfaces: 无
- RED: 无（文档与验证）
- GREEN: 合最新 origin/main，重新生成接口客户端
- Verify: 草稿 PR 上的 `make check` 与 `make e2e`；首屏脚本体积改前改后各记一次
- Commit: `docs(spec): record the evidence of add-blog-admin`

## Review Focus

1. 别人有没有办法看出后台存在，或绕过代理看到页面内容。
2. 陌生人的内容有没有一处不经消毒就显示，或自动连外站。
3. 下线以后，有没有哪条路能不经站长重新公开。
4. 页面、响应、日志里有没有账号编号、邮箱、草稿。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1、1.2 | 1 |
| 1.3 | 2 |
| 1.4 | 1、2 |
| 2.1、2.2 | 3 |
| 3.1、3.5 | 4 |
| 3.2、3.3、3.6 | 5 |
| 3.4 | 6 |
| 4.1、4.2 | 7 |
| 4.3 | 8 |
