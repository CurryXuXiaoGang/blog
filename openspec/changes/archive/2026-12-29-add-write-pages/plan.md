# Implementation Plan: add-write-pages

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development。步骤用 `- [ ]` 跟踪。

**Goal:** 作者在电脑和手机上经 `/write` 写、预览、发布、下线，任何情况下不丢输入。

**Architecture:** 两个无内容的页面外壳；浏览器经生成客户端调 `/api/v1/admin/`，身份与续期归在 `lib/`；编辑逻辑在 `features/post-authoring/`（保存控制器与备份是纯模块）；预览按需加载 `post-reading` 的渲染器。

**Tech Stack:** Next.js 16、React 19、TypeScript、Vitest、Testing Library、Playwright。无新依赖。

Spec: openspec/changes/add-write-pages/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints

- 「绿灯 = `make check` 通过。」（arch.md §2）页面行为另跑 `make e2e`。
- 「`features` 之间只能通过各自的 `index.ts` 互相引用」「所有后端调用经 `lib/` 里**生成的**接口客户端，不在组件里散落 `fetch`。」（arch.md §3）
- 「`strict` 打开；禁止 `any`」「禁止：组件内散落 `fetch`、在渲染路径里改全局状态、未经消毒的 `dangerouslySetInnerHTML`。」「所有外部调用……**必须设置超时**」（arch.md §4；浏览器请求一律 `AbortSignal.timeout(10000)`）
- 「测试名包含 Requirement 或 Scenario 的名称。」测试不访问真实外部服务（arch.md §5）。
- 「组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。」「字重只用 400 与 600。」「移动端按 44 × 44 设计」「最小支持宽度 320px」「日期用 `2026-12-11`」「按钮用动词」（docs/baseline/design.md）
- Next 服务端与 `proxy.ts` 不读 `cx_access`；不改 `proxy.ts`、后端、`deploy/`（`deploy/README.md` 除外）、`SiteHeader`。
- **合并前提（design Migration Plan）**：打开 `https://curryxu.com/legal/privacy`，看到「打开写作后台或在那里操作时，博客会读取它」的说明，才能合并 PR；没看到就停下。合并即上线，没有人工审批；`main` 只能经 PR 合并，`e2e` 与 `security` 必须通过。收尾（finishing-a-development-branch）只开 PR，不做本地合并。PR 描述写明这一前提。不需要运行 `infra`。
- 新样式的行高取整数像素：`line-height: round(calc(var(--leading-…) * 1em), 1px)`（GitHub 检查在 Linux 上跑，字体取整与 macOS 不同）。
- 接口以 `apps/api/openapi.json` 与生成客户端为准；页面请求超时 10 秒，须长于后端取公钥的 3 秒。
- 本机备份只含四个内容字段、`baseVersion`、`changedAt`；每个打开的编辑页一份，随机串只在键里（design D32）。
- 仓库公开：不写邮箱、账号 ID、密钥、任何账号编号；测试作者用字符串 `e2e-author`。
- 每个 Task 走 RED → GREEN → 重构，提交用 Conventional Commits。不手改 `openspec/specs/`。

## Review Focus

1. 输入法组字中途到了自动保存时间：不保存拼音半成品（Task 4）。
2. 保存途中继续打字：返回后不覆盖输入框，随后再存一次（Task 4）。
3. 本机存储已满或被禁用：编辑与保存照常并说明（Task 5）。
4. 保存与载入同时 401：只续期一次（Task 2）。
5. 删除草稿时自动保存正在途中：删除等它结束，之后不再发任何写请求（Task 7）。

## Tasks

### Task 1: 前置核对、扩充假登录服务与联调配置

- OpenSpec tasks: 1.1
- Proves: integration-curryxu / 写作页面的登录服务地址可配置（测试基础）

**Files:**
- Create: `apps/web/e2e/auth.ts`、`apps/web/e2e/write-harness.spec.ts`
- Modify: `apps/web/e2e/fake-auth/server.mjs`、`apps/web/playwright.config.ts`、`scripts/e2e.sh`、`docker-compose.yml`、`apps/web/e2e/admin-api.spec.ts`、`deploy/README.md`

**Interfaces:**
- 已有（`add-author-api`，不重做）：假服务监听 `0.0.0.0:5175`，`GET /api/auth/jwks.json`、`GET /e2e/token?sub=`（只收回环，返回 `{ token }`，带两步验证，15 分钟）；`iss` 取它自己环境里的 `AUTH_SERVICE_URL`；`playwright.config.ts` 已启动它；`scripts/e2e.sh` 已导出 `AUTH_SERVICE_URL=http://host.docker.internal:5175`、`AUTHOR_ACCOUNT_ID=e2e-author`；compose 的 api 已传这两个变量、已有 `extra_hosts`。
- 假服务新增：`/e2e/token` 支持 `&mfa=0`、`&expired=1`；`POST /api/auth/refresh`（读 `cx_refresh` 值：`author`、`no-mfa`、`stranger` 签对应 `cx_access`；`stale` 返回 200 但签名无效的令牌；`expired` 401；`down` 503；缺失 401；作者的 `sub` 是 `e2e-author`）；`GET /e2e/refresh-count`、`POST /e2e/reset`。CORS 只回 `http://localhost:3100` 并带 `Access-Control-Allow-Credentials: true`，Cookie 属性照 login.md §6、§14（无 `Domain`、无 `Secure`）。
- `e2e/auth.ts`: `signIn(context, kind: 'author'|'no-mfa'|'stranger', opts?: { access?: 'valid'|'expired'|'none'; session?: string }): Promise<void>`、`refreshCount(): Promise<number>`、`resetFakeAuth(): Promise<void>`。
- 站点侧变量：`scripts/e2e.sh` 另导出 `PUBLIC_SITE_URL=http://localhost:3100`，compose 的 api 加 `PUBLIC_SITE_URL: ${PUBLIC_SITE_URL:-https://blog.curryxu.com}`；`playwright.config.ts` 站点那条 `webServer` 的 `env` 覆盖 `AUTH_SERVICE_URL=http://localhost:5175`（假服务仍继承 `host.docker.internal` 那个值，`iss` 与 api 一致）。

- [ ] **Step 1: 核对前置，任一不符就停下用 `/openspec-update-change` 修订。** 合入 main 后：`ls openspec/changes/archive` 含 `add-backend-runtime`、`add-post-reading`、`add-author-api`；`apps/web/src/lib/api-client/sdk.gen.ts` 有 `listAdminPosts`、`createAdminPost`、`getAdminPost`、`saveAdminPost`、`publishAdminPost`、`unpublishAdminPost`、`discardAdminPost`、`deleteAdminPost`；新建请求体类型里 `id` 必填；单篇类型含 `readingMinutes`；`features/post-reading/index.ts` 导出 `renderMarkdown` 与 `Article`，其依赖链无 `server-only`、`node:` 导入与 `process.env`。
- [ ] **Step 2: RED。** `write-harness.spec.ts`：`静默续期_假续期接口换发令牌` —— `signIn(author, { access: 'expired' })` 后在页面里带凭证 `POST http://localhost:5175/api/auth/refresh` 得 200，再 `GET /api/v1/admin/posts` 得 200；`浏览器写请求带本站 Origin` —— 页面内 `POST /api/v1/admin/posts`（`id` 为随机 UUID）得 201，用完 `deleteWorkingCopy`；`no-mfa` 得 403 `mfa_required`。Run: `make e2e E2E_ARGS="e2e/write-harness.spec.ts"`，Expected: FAIL（续期 404；写请求 403 `origin_not_allowed`）。
- [ ] **Step 3: GREEN。** 按 Interfaces 扩充假服务与变量。
- [ ] **Step 4:** `admin-api.spec.ts` 的 `SITE` 改为 `http://localhost:3100`，其余断言不改。（「另一账号得 403 `not_author`」那条在读请求体之前就返回，只证明 Cookie 与 `Origin` 到达；完整请求体由同文件的 10 万汉字保存用例证明。）列表类 e2e 开始前要清空工作稿：`e2e/seed.ts` 的 `clearPosts` 不清 `post_working_copies`，加 `clearWorkingCopies()`。
- [ ] **Step 5:** `deploy/README.md` 加「本机联调写作页面」：design D14 的命令与启动顺序。
- [ ] **Step 6: Verify。** `make check`、`make e2e` 全部通过。勾 1.1，提交 `test: add fake login service for write pages`。

### Task 2: 续期、登录链接与结果归类

- OpenSpec tasks: 1.2
- Proves: integration-curryxu / 静默续期、需要登录时给登录链接、未过两步验证时给链接、身份无法确认时可重试

**Files:**
- Create: `apps/web/src/lib/{login.ts,login.test.ts,admin-api.ts,admin-api.test.ts}`

**Interfaces:**
- `login.ts`: `loginUrl(authUrl: string, currentUrl: string, mfa?: boolean): string`；`renewSession(authUrl: string): Promise<'renewed'|'login_required'|'unavailable'>`。
- `admin-api.ts`: `type AdminFailure = { kind: 'login_required'|'mfa_required'|'not_author'|'still_unauthenticated'|'auth_unavailable'|'network'|'not_found'|'not_published'|'too_large' } | { kind: 'server'; status: number } | { kind: 'conflict'; version: number; savedAt: string; status: string } | { kind: 'validation'; errors: { field: string; code: string; message: string }[] }`；`type AdminResult<T> = { ok: true; data: T } | { ok: false; failure: AdminFailure }`；`createAdminApi(authUrl: string)` 返回 `list(page)`、`create(id, fields)`（成功带 `existing: boolean`，200 为真、201 为假）、`get(id)`、`save(id, version, fields)`、`publish(id, version)`、`unpublish(id, version)`、`discard(id, version)`、`remove(id, version)`（204），均返回 `Promise<AdminResult<…>>`；`AdminFailure.kind` 另含 `'id_in_use'|'deleted'|'not_draft'`；`PostFields = { title; summary; slug; bodyMarkdown }`。`list(page)` 传 `query: { page, page_size: 10 }`。`conflict` 取自响应的 `current: { version, savedAt, status }`；字段错误的 `field` 是接口名（`title`、`summary`、`slug`、`bodyMarkdown`）；400 的顶层 `code` 为 `validation_failed` 或 `slug_taken`，都归 `validation`；403 其他 code（`origin_not_allowed`）归 `server`。`server` 带 HTTP 状态码；503 只有 `code` 为 `auth_unavailable` 时归 `auth_unavailable`，其他 5xx（含转发失败的 500、502、503）归 `server`。

- [ ] **Step 1: RED。** `静默续期_成功后重发一次`；`静默续期_仍401返回still_unauthenticated且只续期一次`；`静默续期_两个并发401共用一次续期`；续期 401 → `login_required`；续期 503、超时、抛错 → `auth_unavailable`；续期请求恰为 `POST <authUrl>/api/auth/refresh`、`credentials: 'include'`、无 `body` 与 `headers`；403 两种 code、`origin_not_allowed` → `server`（403）、503 `auth_unavailable` 与无此 code 的 5xx → `server`、404、409 两种、400 带 `errors`（含 `slug_taken`）、413、网络错误各归一类；`create` 的 201 与 200 分出 `existing`、409 `id_in_use`、410 `post_deleted` → `deleted`；`remove` 的 204 为成功、409 `not_draft`；`loginUrl('https://curryxu.com', 'https://blog.curryxu.com/write/edit?id=x', true)` 得 `https://curryxu.com/login?mfa=1&next=` 加 `encodeURIComponent` 后的网址。Run: `pnpm --dir apps/web exec vitest run src/lib/admin-api.test.ts src/lib/login.test.ts`，Expected: FAIL。
- [ ] **Step 2: GREEN。** 单飞用模块级 `Promise`，结束后清空；生成客户端 `baseUrl: ''`、`signal: AbortSignal.timeout(10000)`。
- [ ] **Step 3: Verify。** `make check`。勾 1.2，提交 `feat: add admin api session handling`。

### Task 3: 页面外壳、身份提示与列表

- OpenSpec tasks: 2.1、2.2
- Proves: post-authoring / 写作页面外壳与收录、写作页面不许被嵌入、身份不够时的页面、文章管理列表、列表的空状态与读取失败；integration-curryxu 四条链接与提示需求

**Files:**
- Create: `apps/web/src/app/write/page.tsx`、`apps/web/src/features/post-authoring/{index.ts,AuthNotice.tsx,PostTable.tsx,AuthNotice.test.tsx,PostTable.test.tsx,write.module.css}`、`apps/web/e2e/{write-access.spec.ts,write-list.spec.ts}`
- Modify: `apps/web/src/lib/dates.ts`、`apps/web/next.config.ts`、`apps/web/src/next-config.test.ts`

**Interfaces:**
- `next.config.ts` 的 `headers()` 增两条，`source: '/write'` 与 `source: '/write/edit'`，头 `Content-Security-Policy: frame-ancestors 'none'`；现有 HSTS 条目不动。
- Consumes: `createAdminApi`、`loginUrl`。
- Produces: `AuthNotice({ failure: AdminFailure; authUrl: string; onRetry(): void })`；`PostTable({ authUrl })`；`formatDateTime(iso): string`（Asia/Shanghai，`YYYY-MM-DD HH:mm`）；页面读 `process.env.AUTH_SERVICE_URL ?? 'https://curryxu.com'`，`export const dynamic = 'force-dynamic'`，`metadata.robots = { index: false, follow: false }`。

- [ ] **Step 1: RED。** 组件：各 `failure` 的文案（「需要登录」「需要两步验证」加「如果刚开启，请重新登录一次」「这个账号没有写作权限」「登录状态无法确认」「暂时无法确认身份」），链接与重试按钮按 spec；列表状态文字、「无标题」、三种时间文案、「还没有文章」、「文章列表读不出来」、超过 1 秒才显示「正在读取」。e2e：integration-curryxu 中打开页面类场景、两个公开页面无 `/write` 链接、带与不带 Cookie 的 `/write` HTML 正文相同且含 noindex、11 篇分页；503 场景假服务造不出来，用 `page.route` 让写作接口返回 503 `auth_unavailable`。响应头：`写作页面不许被嵌入_两个写作页面带响应头`（`/write`、`/write/edit?id=<任意 uuid>`）与 `_其他页面不受影响`（首页、一篇文章页、`/api/v1/posts`），单元断言 `headers()` 里只有这两个 `source` 带该头。Expected: FAIL（404）。
- [ ] **Step 2: GREEN。** h1「写作」；「写新文章」链到 `/write/edit`；列表项链接用 `<a>`，草稿写「继续写」其余「编辑」；`pageshow` 且 `persisted` 时重新读取。
- [ ] **Step 3: Verify。** `make check`；`make e2e E2E_ARGS="e2e/write-access.spec.ts e2e/write-list.spec.ts"`。勾 2.1、2.2，提交 `feat: add write list page`。

### Task 4: 编辑页与保存控制器

- OpenSpec tasks: 3.1
- Proves: post-authoring / 编辑页的新建与载入、新建重试不产生重复草稿、自动保存与手动保存、保存状态与错误提示、输入内容里存不进去的字符

**Files:**
- Create: `apps/web/src/app/write/edit/page.tsx`、`apps/web/src/features/post-authoring/{saveController.ts,saveController.test.ts,Editor.tsx,Editor.test.tsx,SaveStatus.tsx,cleanText.ts,cleanText.test.ts}`、`apps/web/e2e/write-edit.spec.ts`
- Modify: `features/post-authoring/{index.ts,write.module.css}`

**Interfaces:**
- Produces: `createSaveController({ api, id: string, post: AdminPost | null, newId: () => string, onIdChange(oldId, newId), onChange(state) }): SaveController`（`post` 为 null 表示还没建，`id` 由页面给），方法 `edit(fields)`、`setComposing(on: boolean)`、`flush(): Promise<boolean>`、`dispose()`；所有写请求在控制器内排成一队；`state = { phase: 'unsaved'|'saving'|'saved'|'failed'; dirty: boolean; post: AdminPost | null; fields: PostFields; failure?: AdminFailure }`。`Editor({ authUrl, id: string | null, isNew: boolean })`（页面从 `?id=` 与 `?new=1` 读）。
- `cleanText.ts`: `cleanLine(text: string): string`（先把 `/\r\n|[\t\n\v\f\r\x85\u2028\u2029]/g` 换成一个空格，再删 `/[\x00-\x1f\x7f-\x9f]|\p{Surrogate}/gu`）；`cleanBody(text: string): string`（只删 `/\x00|\p{Surrogate}/gu`）。成对代理项（表情等）保留。

- [ ] **Step 0a: RED（清理）。** `cleanLine('甲\r\n乙\t丙\x07') === '甲 乙 丙'`；`cleanLine('a\u2028b') === 'a b'`；`cleanLine('😀\ud800') === '😀'`；`cleanBody('a\r\n\tb\x00\x0c\udc00') === 'a\r\n\tb\x0c'`。组件：`输入内容里存不进去的字符_组字期间不改输入框`（`compositionstart` 后的 `change` 原样保留，`compositionend` 后清理）；摘要框回车 `defaultPrevented`（组字中的回车不拦）；标题框粘贴两行得一个空格且光标停在插入内容之后；在中间键入控制字符被去掉后光标不跳到末尾。e2e：`_粘贴两行标题`、`_摘要框按回车`、`_正文保留换行与制表符`，都断言保存成功。
- [ ] **Step 0b: GREEN。** 单行三项在 `onPaste` 里发现 `cleanLine(t) !== t` 时 `preventDefault` 后 `setRangeText(cleanLine(t), start, end, 'end')`；`onChange` 与 `compositionend` 里再清一次并恢复选区；组字期间（`setComposing(true)`）不清。
- [ ] **Step 1: RED（假时钟）。** 停 3 秒存一次；持续输入 30 秒内至少一次；`自动保存_组字期间不保存`；`自动保存_返回不覆盖新输入且随后再存`（第二次用新版本号）；全空不调 `create`；首次保存调 `create` 一次、并发触发也只一次；`新建重试_网络失败后用同一编号`；`新建重试_200且内容相同则继续`；`新建重试_200版本1但不是本页发过的内容则进冲突`、`_第一份到了没回音、第二份内容不同：接着保存`、`_连着两份都没回音`（两种）（design D34）；`新建重试_200版本大于1进冲突状态`；`新建重试_id_in_use换编号再建一次且回调onIdChange`，再次失败则停；`network` 后下一次改动或 `online` 重试；`conflict`、`login_required`、`mfa_required`、`not_author` 后不再自动保存；`validation` 的字段错误挂到对应输入框（`aria-invalid`、`aria-describedby`）；状态在 `role="status"`。e2e：打开 `/write/edit` 后地址栏有 `id` 与 `new=1`，刷新编号不变；首次保存后 `new=1` 消失、刷新仍在、只多一篇；空着刷新与离开不新增；不带 `new=1` 的不存在 id 显示「文章不存在」；用 `page.route` 让首个 `POST` 到达服务器但丢掉响应，重试后只有一篇且内容是最后输入的；断网保存显示失败、恢复后自动存上。Expected: FAIL。
- [ ] **Step 2: GREEN。** 四个字段：`input`、`textarea`（摘要）、`input`（地址，`autocapitalize="none"`、`spellcheck={false}`）、`textarea`（正文，`font-mono`）。地址下写完整形式与「只用小写字母、数字和连字符」。无 `id` 时 `crypto.randomUUID()` 并立即 `history.replaceState(null, '', '/write/edit?id=' + id + '&new=1')`。带 `new=1` 载入先 `get(id)`：`not_found` 显示空白新文章，成功则按已有文章处理。建成后 `replaceState` 去掉 `new=1`；`onIdChange` 换地址栏编号。载入失败沿用 `AuthNotice`；编辑途中的失败显示在按钮旁且不卸载表单。长度提示用 `[...s].length`（上限：标题 120、摘要 300、地址 200、正文 100000；超限时保存返回 400 `too_long`）。`auth_unavailable` 与 `network` 一样在下一次改动、`online` 或点击时重试。
- [ ] **Step 3: Verify。** `make check`；`make e2e E2E_ARGS="e2e/write-edit.spec.ts"`。勾 3.1，提交 `feat: add post editor with autosave`。

### Task 5: 本机备份与离开确认

- OpenSpec tasks: 3.2
- Proves: post-authoring / 未保存内容的本机备份、从列表找回本机内容、离开前确认；integration-curryxu / 编辑途中会话失效

**Files:**
- Create: `apps/web/src/features/post-authoring/{backup.ts,backup.test.ts,leaveGuard.ts,leaveGuard.test.ts}`、`apps/web/e2e/write-backup.spec.ts`
- Modify: `features/post-authoring/{Editor.tsx,Editor.test.tsx,PostTable.tsx,PostTable.test.tsx}`

**Interfaces:**
- `backup.ts`（按 design D32 修订）: `type Backup = PostFields & { baseVersion: number | null; changedAt: string }`；`type StoredBackup = { id: string; copy: string; data: Backup }`；`writeBackup(stored: StoredBackup): boolean`；`discardBackup(stored: StoredBackup): void`（存着的与传入的相同才删）；`listBackups(): StoredBackup[]`（新的在前）；`backupsOf(id: string): StoredBackup[]`；`keepBackup({ id, read, onAvailable })` 返回 `changed`、`adopt(stored)`、`move(id)`、`close`；键 `cx-write:backup:${id}:${copy}`，`copy` 是每个编辑页打开时生成的随机串。列表链接带 `&copy=`。
- `leaveGuard.ts`: `installLeaveGuard(isDirty: () => boolean): () => void`（`beforeunload` 与 `window` 捕获 `click`，用 `confirm('有还没保存的内容，确定离开？')`）。
- 控制器加 `restore(data: Backup)`：以 `baseVersion` 作为下次保存的版本号；`baseVersion` 为 null 而服务器已有这篇且内容不同时，不论版本都进冲突状态（版本 1 与更大都要单测；design D34）。

- [ ] **Step 1: RED。** 备份对象的键恰为六个；`setItem` 抛错返回 `false`、页面显示「本机备份不可用」且照常保存；坏 JSON 当没有；停输 1 秒写、`visibilitychange` 为 hidden 与 `pagehide` 立即写；保存成功且内容一致后删；与服务器相同的备份静默删；不同则显示「恢复」「丢弃」，选择前输入框不可改、不自动保存；载入返回身份错误时不显示备份内容；两个编号的备份互不覆盖；`id_in_use` 换号时备份从旧键移到新键；列表读出后显示本机备份（「无标题」与时间、链接按 `baseVersion` 为 null 加 `&new=1`、可丢弃），没有备份不显示这一块，身份不够时不读备份。守卫：脏时点链接取消则 `defaultPrevented`，不脏不询问。e2e：断网输入 → 触发 hidden → 关页 → 重开恢复；页眉「首页」取消与确认两种；会话失效后点登录链接再回来能恢复；两个标签页断网写两篇新文章，联网后得两篇；没建成就关掉的新文章能从 `/write` 找回；未登录打开 `/write` 看不到备份内容。Expected: FAIL。
- [ ] **Step 2: GREEN。** 列表页的备份块放在列表上方，只在 `list` 成功后读 `localStorage`。
- [ ] **Step 3: Verify。** `make check`；`make e2e E2E_ARGS="e2e/write-backup.spec.ts"`。勾 3.2，提交 `feat: keep unsaved drafts locally`。

### Task 6: 版本冲突

- OpenSpec tasks: 3.3
- Proves: post-authoring / 两处修改的冲突处理、保存没收到回音

**Files:**
- Create: `apps/web/src/features/post-authoring/{ConflictPanel.tsx,ConflictPanel.test.tsx}`、`apps/web/e2e/write-conflict.spec.ts`
- Modify: `features/post-authoring/{saveController.ts,saveController.test.ts,Editor.tsx}`

**Interfaces:**
- 控制器加 `resolveMine(): Promise<boolean>`、`resolveTheirs(): void`；`state.conflict?: { theirs: AdminPost }`。
- `ConflictPanel({ mine: PostFields; theirs: AdminPost; onMine(); onTheirs() })`。
- 控制器在内存里记 `unanswered: { fields: PostFields; version: number } | null`（design D22）：`save` 得 `network` 或 `server`（status ≥500）时记下；不进本机备份。它非空时下一次写请求前先 `get`：失败就不写；四项与 `fields` 相同则用读到的版本号存当前内容（没有新内容直接 `saved`）；读到的版本号等于 `version` 则用它存当前内容；否则进冲突。这次保存得 409 再 `get` 比一次，相同接着存，否则冲突，只比这一次。结果确定后清空；接着发的保存又没回音则记新的那份。更新 `state.post`。`create` 不走这里（照 D4）。

- [ ] **Step 1: RED。** 冲突后调 `get` 一次并停自动保存；面板只列不同字段、含版本保存时间、`role="alert"`；`resolveMine` 用 `theirs.version` 保存；`resolveTheirs` 换输入框并删备份；本机无改动时的操作冲突只刷新并显示「内容已在别处改过，请确认后再操作」。e2e：两个浏览器上下文走两个场景，320px 下面板无横向滚动。`保存没收到回音_相同则接着保存`（假 `api`：第一次 `save` 返回 `network`，`get` 返回它所发内容与新版本号，断言下一次 `save` 用新版本号、无冲突、`state.post` 已刷新）、`_相同且没有新内容显示已保存不再发`、`_版本号未变则用原版本号存`、`_不相同进冲突`、`_回音丢失后两次重试断网再联网保存成功`（第一次 `save` 得 `network` 但假服务器已存；之后两次触发时 `get` 失败，断言没有再调 `save`；恢复后只用新版本号存最后内容、无冲突）、`_迟到的旧请求致409再比一次相同则接着存`、`_再比不同进冲突且不比第三次`、`_503auth_unavailable不记`、备份对象的键仍为六个。e2e：`page.route` 让一次 `PUT` 到达服务器后丢掉响应，接着两次让 `GET` 断网，恢复后保存成功、无冲突面板；另一上下文改过时出现面板。Expected: FAIL。
- [ ] **Step 2: GREEN。** 按上。
- [ ] **Step 3: Verify。** `make check`；`make e2e E2E_ARGS="e2e/write-conflict.spec.ts"`。勾 3.3，提交 `feat: resolve edit conflicts`。

### Task 7: 发布、更新、下线、放弃修改与删除草稿

- OpenSpec tasks: 4.1、4.2、4.3
- Proves: post-authoring / 发布、下线与放弃的响应丢失、按文章状态提供操作、发布与更新的确认、下线与放弃修改的确认、删除草稿的入口与确认、删除草稿的结果处理、正在编辑的草稿已被删除、保存状态与错误提示

**Files:**
- Create: `apps/web/src/features/post-authoring/{Actions.tsx,ConfirmDialog.tsx,confirmText.ts,confirmText.test.ts,Actions.test.tsx,DeletedPanel.tsx,DeletedPanel.test.tsx}`、`apps/web/e2e/{write-publish.spec.ts,write-delete.spec.ts}`
- Modify: `features/post-authoring/{Editor.tsx,saveController.ts,saveController.test.ts,write.module.css}`

**Interfaces:**
- `confirmText.ts`: `missingAltCount(markdown: string): number`；`publishConfirm(post: AdminPost | null, fields: PostFields): { title: string; lines: string[]; confirm: string; cancel: string }`；`unpublishConfirm()`、`discardConfirm()`、`deleteConfirm(title: string)` 同型。
- 控制器加 `remove(): Promise<AdminResult<void>>`（排空队列后带最新版本删除，成功即永久停用）与 `saveAsNew(): Promise<boolean>`、`abandon(): void`；`state.deleting: boolean`、`state.gone: boolean`。
- 控制器加 `act(kind: 'publish'|'unpublish'|'discard'): Promise<AdminResult<AdminPost>>`：发布与下线先 `flush()`，放弃取消待发保存；`network` 或 `server`（status ≥500）按 design D20 处理，`auth_unavailable` 与 403 `server` 不走；`state.unconfirmed: boolean`（没确认成功时为真：之后任何写请求前先 `get`，只取版本号与认出已成功，`get` 失败就不写；绝不自行调用 `publish`、`unpublish`、`discard`）。发布地址是否改变按 `fields.slug.trim() !== post.publicSlug` 判断。
- `DeletedPanel({ onSaveAsNew(); onAbandon() })`。
- `ConfirmDialog({ open, title, lines, confirm, cancel, busy, onConfirm, onCancel })`（原生 `<dialog>` 加 `showModal`）。

- [ ] **Step 1: RED。** 三种状态的按钮集合与禁用原因「没有未更新的修改」（`hasUnpublishedChanges` 为假且本机不脏时才禁用）；新文章四项全空点「发布」不调任何接口，提示「先写点内容再发布」。`publishConfirm` 文案：首次「发布这篇文章？」含 `/posts/<slug>/`、「任何人都能在首页和该地址看到它」「curryxu.com 首页的最近文章里也会出现」「发布时间从现在算起，之后不能改」；再发布含「发布时间仍是 YYYY-MM-DD」（Asia/Shanghai）且不含「从现在算起」；更新「更新给读者看？」含「读者看到修改后的标题、摘要和正文」「发布时间不变」，地址变时含「地址换成 /posts/<新>/，旧地址自动跳过来」；缺替代文字 `![](a.png)` 与 `<img src=b>` 计 2，「有 2 张图片缺替代文字」。下线含「立即生效」「首页、curryxu.com 和文章地址都看不到它」「内容保留，可以再发布」；放弃含「丢掉还没更新的修改」「读者看到的内容不变」。`发布_连点两次只发一次`；取消不发请求；保存失败不调 `publish`。e2e：经公开页面验证 200、301、404、保存后仍旧、放弃后回到线上内容、字段错误两项。

  响应丢失（假 `api`）：三种操作各测 `响应丢失_已是要的结果按成功处理`（不再发第二次）、`_没做成且内容未变则用最新版本号再做一次`、`_内容被别处改过进冲突且不重做`、`_再做得到409时重读判断`、`_读不到时显示「没确认成功，请重试」且下一次保存前先读`、`_没确认成功后自动保存不补发布`（发布得 `network`、`get` 失败；恢复后 `edit` 并推进时钟，断言只有 `get` 与 `save`，`publish` 总共调过一次；下线、放弃同样各一条）、`_没确认成功后再点须再确认`、`_放弃其实已成功且没有新输入则换成服务器内容`、`_有新输入则保留并保存`、`_500按先读处理`、`_503auth_unavailable按可重试且不读`、`_403origin_not_allowed不读`。没有可放弃改动时 `discard` 返回原版本号，页面照常用响应替换输入框。e2e：`page.route` 让发布、下线、放弃到达服务器后丢掉响应，页面显示成功状态、不出现冲突。e2e `发布没确认成功_之后自动保存不补发布`：`page.route` 让 `publish` 不到达服务器且随后的 `GET` 失败，看到「没确认成功，请重试」后恢复网络并打字，等自动保存成功；断言文章仍是草稿、`/posts/<slug>/` 返回 404。

  删除与已删除（假时钟）：只有 `draft` 且 `post` 非空时有「删除草稿」；确认文案「删除这篇草稿？」含标题与「删掉后找不回来」，按钮「先不删」「删除草稿」；`删除草稿_取消排队与定时器且等在途保存后删除`；`删除草稿_成功后推进35秒没有任何写请求也不写备份`；成功后删备份、解除离开确认、`location.replace('/write')`；409 冲突显示「内容已在别处改过」且草稿仍在；`not_draft` 显示「已经发布过，不能删除」并刷新状态；网络失败显示「没确认删掉，请重试」，下一次操作前不自动保存。保存或发布得 `not_found`、`create` 得 `deleted`、载入 `not_found` 且有备份且无 `new=1`：停自动保存、保留备份、显示「这篇草稿已经删除」「另存为新草稿」「丢弃本机内容」，不自动重建；另存用新编号，成功后删旧备份。e2e：两个上下文走删除的四个场景与已删除的三个场景。Expected: FAIL。
- [ ] **Step 2: GREEN。** 经控制器 `act` 串行：发布与下线先 `flush()`；放弃先取消待发的自动保存、不 `flush`，成功后用响应替换输入框并 `clearBackup`。删除中输入框 `readOnly`；按钮按样图用次要样式加 `--danger-text` 文字与 `--danger` 边框，位置在右侧卡片末尾。分两次提交：先发布与下线，后删除。
- [ ] **Step 3: Verify。** `make check`；`make e2e E2E_ARGS="e2e/write-publish.spec.ts e2e/write-delete.spec.ts"`。勾 4.1、4.2、4.3，提交 `feat: publish from write page`、`feat: delete never-published drafts`。

### Task 8: 预览

- OpenSpec tasks: 5.1、5.2
- Proves: post-authoring / 预览；post-reading / 代码高亮与复制

**Files:**
- Create: `apps/web/src/features/post-reading/ArticleView.tsx`、`apps/web/src/features/post-authoring/{Preview.tsx,Preview.test.tsx}`、`apps/web/e2e/write-preview.spec.ts`
- Modify: `features/post-reading/{Article.tsx,index.ts,renderMarkdown.tsx,renderMarkdown.test.tsx}`、`features/post-authoring/Editor.tsx`

**Interfaces:**
- `ArticleView({ title: string; publishedAt: string | null; updatedAt: string | null; readingMinutes: number | null; content: React.ReactNode; toc: TocItem[]; children?: React.ReactNode })`（同步、无取数；`children` 放在正文后）；`Article` 改为调用它并把 `PostNav` 作为 `children` 传入，输出不变。
- `Preview({ fields: PostFields; publishedAt: string | null; readingMinutes: number | null; unsaved: boolean })`，静态引用 `@/features/post-reading` 的 `ArticleView` 与 `renderMarkdown`；`Editor` 用 `await import('./Preview')` 按需加载它，`post-authoring/index.ts` 不导出 `Preview`（否则渲染器进首屏包）。预览时页面唯一的 h1 是文章标题，编辑页标题不渲染。

- [ ] **Step 0: 复制换行（先红后绿，单独提交）。** `renderMarkdown.test.tsx` 加 `代码高亮与复制_手写换行的代码块`：正文 `<pre>甲<br>乙</pre>` 点「复制」，`writeText` 收到 `'甲\n乙'`。先跑 `pnpm --dir apps/web exec vitest run src/features/post-reading/renderMarkdown.test.tsx`，Expected: FAIL（收到 `'甲乙'`）。再让 `renderMarkdown.tsx` 的 `textOf` 只在给复制按钮取代码文字时对 `br` 元素返回 `'\n'`（目录取标题文字不变），跑到 PASS。现有用例只改「手写 pre br 1..3」的复制期望值，各多一个开头换行，页面显示的期望值不变。原因：这三条的正文是 `<pre><br>…`，开头的 `<br>` 在页面上是一个换行，复制保留 br 换行后结果里就该有它——来源：协调者决定，2026-12-28，见待办 79。另加防回归用例：二级标题「甲<br>乙」的目录文字仍是「甲乙」。勾 5.2，提交 `fix: keep br line breaks when copying code`。
- [ ] **Step 1: RED。** 标题、时长、目录、正文；`readingMinutes` 为 null 时不显示时长且显示「尚未保存」；提示「这是预览，只有你看得到。样子和发布后一样。」；加载失败显示「预览加载失败」与「重试」；链接点击开新标签（`rel="noopener"`），页内锚点照常。e2e：同一份含表格、代码、任务列表、script、一级标题的正文，预览正文区的文字与元素序列等于发布后文章页；预览前没有请求到含渲染器的脚本，点后才有；断网预览。现有 `post-reading.spec.ts`、`post-quality.spec.ts`（含 150 KB）不改断言。Expected: FAIL。
- [ ] **Step 2: GREEN。** 编辑页用「编辑 / 预览」两个切换按钮（`aria-pressed`），切换不卸载表单；进入预览先 `flush()`。
- [ ] **Step 3: Verify。** `make check`；`make e2e E2E_ARGS="e2e/write-preview.spec.ts e2e/post-reading.spec.ts e2e/post-quality.spec.ts"`。勾 5.1，提交 `feat: preview drafts in the browser`。

### Task 9: 手机、无障碍、体积与截图

- OpenSpec tasks: 6.1
- Proves: post-authoring / 手机上的操作条、写作页面的手机与无障碍

**Files:**
- Create: `apps/web/src/features/post-authoring/useKeyboardInset.ts`、`apps/web/e2e/write-quality.spec.ts`
- Modify: `features/post-authoring/{Actions.tsx,write.module.css}`、`apps/web/src/app/write/edit/page.tsx`

**Interfaces:**
- `useKeyboardInset(): number`（`max(0, innerHeight - visualViewport.height - visualViewport.offsetTop)`）；编辑页 `export const viewport = { interactiveWidget: 'resizes-content' }`。

- [ ] **Step 1: RED。** e2e：列表、编辑、预览、确认框、身份提示在 320px 无横向滚动；所有 `a, button, input, textarea` 包围盒 ≥44×44（正文内联链接除外）；320×400 焦点在正文时发布与保存按钮在视口内且不盖住正文框光标行；375px 下保存状态与错误在两个按钮上方、两按钮并排，「删除草稿」「放弃修改」「下线」在正文下面且滚到底时不被操作条遮住，确认框居中；只用键盘走完 spec 场景，确认框关闭后焦点回原按钮；axe 浅深两色无 serious/critical。单元：inset 计算。Expected: FAIL。
- [ ] **Step 2: GREEN。** <1024px 主操作条 `position: fixed; bottom: <inset>px`，页面留等高内边距与 `scroll-padding-bottom`；≥1024px 右侧卡片（宽 `--aside-width`）。
- [ ] **Step 3: 记录。** 生产构建下量写作页首屏脚本与预览按需块的 gzip 合计，写入 verification.md。`SCREENSHOTS=1` 时把各屏 320px、375px、1280px 浅深色截图写到 `test-results/screenshots/`，发给主人；请主人在 iPhone 与 Android 真机走一遍中文输入与键盘弹出（本机联调或上线后），结果记入 Human Acceptance。图不提交。
- [ ] **Step 4: Verify。** `make check`、`make e2e` 全部通过。勾 6.1，提交 `feat: make write pages usable on phones`。

### Task 10: 实施后补定的行为（design D32、D33）

来源：协调者决定，2026-12-28，待 owner 确认。

- OpenSpec tasks: 4.2、7.1、7.2、7.3
- Proves: post-authoring / 未保存内容的本机备份、从列表找回本机内容、两处修改的冲突处理、发布成功后告诉作者、键盘焦点的去处、写作页面的手机与无障碍，以及「已下线」

**Files:**
- Create: `apps/web/src/features/post-authoring/{StatusBadge.tsx,DiscardButton.tsx,useHeading.ts,SaveStatus.test.tsx,Dock.test.tsx}`、`apps/web/e2e/write-focus.spec.ts`
- Modify: `features/post-authoring/` 的 `backup.ts`、`saveController.ts`、`Editor.tsx`、`PostTable.tsx`、`Actions.tsx`、`ConflictPanel.tsx`、`DeletedPanel.tsx`、`Preview.tsx`、`SaveStatus.tsx`、`Dock.tsx`、`confirmText.ts`、`write.module.css` 与各自的测试；`apps/web/e2e/{seed.ts,write-*.spec.ts}`

**Interfaces:**
- `SaveState.shown?: 'published' | 'updated'`；`dropConfirm(title: string)`；`useHeading(): [ref, { focus(): void; rescue(): void }]`；`setSavedAt(id, iso)`（`e2e/seed.ts`）。

- [x] **Step 1: RED。** 每一条先写单元测试与 e2e，确认因行为缺失而失败；`write-list`「三种状态」的保存时间用 SQL 写定；补齐 8 个只部分覆盖的场景。
- [x] **Step 2: GREEN。** 按 D32、D33；逐条提交。
- [x] **Step 3: Verify。** `make check`；`make e2e` 定向跑写作页面与 `post-reading`；重出截图。完整 `make e2e` 由 verify 时跑。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 2.1 | 3 |
| 2.2 | 3 |
| 3.1 | 4 |
| 3.2 | 5 |
| 3.3 | 6 |
| 4.1 | 7 |
| 4.2 | 7 |
| 4.3 | 7 |
| 5.1 | 8 |
| 5.2 | 8 |
| 6.1 | 9 |
| 4.2（「已下线」）、7.1–7.3 | 10 |
