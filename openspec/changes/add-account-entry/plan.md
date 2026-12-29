# Implementation Plan: add-account-entry

> 给执行代理：用 superpowers:subagent-driven-development 按 Task 逐个执行；步骤用复选框记录。

Spec: openspec/changes/add-account-entry/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 页眉按登录状态显示「登录」或「账号」，账号里选的语言在博客生效，已登录时点的语言记进账号；账号语言记进 `blog_lang`，退出后清掉。

**Architecture:** 外层版式里的 `AccountEntryProvider` 由浏览器向登录服务问一次，页眉的 `AccountLink` 只读结果，答复经 `follow()` 交给语言上下文，由它决定界面语言并经 `POST /ui-language` 记下或删掉。已登录时点语言按钮，浏览器把所选语言 POST 给登录服务。博客服务器只看到语言记录；是否已登录只在内存里。

**Tech Stack:** Next.js 16、React 19、CSS Modules、Vitest + Testing Library、Playwright。不加依赖。

## Global Constraints

- arch.md §3：「所有后端调用经 `lib/` 里**生成的**接口客户端，不在组件里散落 `fetch`。」（本请求不是博客后端，见 change design.md D3、D10b）
- arch.md §3：「`features` 之间只能通过各自的 `index.ts` 互相引用，**工具之间不得互相引用**；`components` 不得导入 `features`。」
- arch.md §4：「`strict` 打开；禁止 `any`（确需时用 `unknown` 加收窄，或写明理由）。」
- arch.md §2：「绿灯 = `make check` 通过。」「测试**不得访问真实的 AWS 资源、外部服务与 AI**：外部服务用假实现」
- arch.md §6：「文章页首屏 JS（gzip，含框架）| ≤ 150 KB」
- design.md 基线 §2.1：组件里「**禁止写死**色值、字号、间距、圆角，只能引用令牌。」
- design.md 基线 §8：「最小支持宽度 320px：不出现横向滚动条」
- sdd-standard §4：「每个 plan Task 都按 RED → GREEN → 重构推进」
- 文字：`登录` / `Sign in`、`账号` / `Account`。
- 记录值：`zh`|`en`（自己点的）、`x.account`、`x.unsaved.y`（y 为 `zh`|`en`|`none`），只经 `POST /ui-language` 写删（change design.md D10a 至 D10e）。
- design.md Open Questions Q1 至 Q3 在 G1 由 owner 定；任一项改了，先用 /openspec-update-change 改产物再实施。
- Task 1 之外的接口名按 `add-english-ui`、`update-site-nav` 的计划写；Task 1 发现实际不同时，以实际代码为准并记录。

下文路径省略前缀 `apps/web/`。单元命令 `pnpm --dir apps/web exec vitest run 文件路径`；端到端命令 `make e2e E2E_ARGS="e2e/文件名"`。

## Review Focus

- 网址带查询、锚点和中文（`/posts/a/?x=1#部署`）：`next` 整段编码一次，登录后回到原处（Task 6）。
- 连续两次后退缓存恢复，旧请求的答复后到：被丢弃（Task 5）。
- 开发模式下副作用执行两次：仍只发一个请求（Task 5）。
- 答复的 `language` 是 `"fr"` 或缺失：仍算已登录，语言按没选过处理（Task 2）。
- 记录是 `en.unsaved.zh`、账号仍是 zh：刷新三次仍是英文，没有任何保存请求（Task 4、Task 7）。
- 问不到登录状态时，带后缀的记录一个字都不改（Task 4）。
- 账号语言 en 的人整页打开 `/write`，再点「博客」：写作页中文，首页英文（Task 4、Task 7）。

## Tasks

### Task 1: 实施前核对

- OpenSpec tasks: 1.1
- Proves: 实施前提（不改代码，TDD 例外；以命令输出为证据）
- Files: Create `openspec/changes/add-account-entry/verification.md`
- Interfaces: 产出「可以开工 / 停」的结论
- 任一项不满足就停下报告，不往下做：
  - [ ] G1 已过，Q1 至 Q3 的回答与 specs 一致。
  - [ ] `git fetch` 后 `ls openspec/changes/archive` 里有 `update-site-nav` 与 `add-english-ui`；`git merge-base --is-ancestor origin/main HEAD` 退出码 0。
  - [ ] 对照实际代码：`src/components/SiteNav.tsx`（账号项在哪里渲染、是否仍以路径作 `key`、条目标识是否为 `'account'`）；`src/lib/i18n/` 的 `Lang`、`LANG_COOKIE`、`useI18n()`、`LanguageProvider` 的 `initialLang`、`messages.ts`。
  - [ ] `openspec validate add-account-entry --strict` 不再有「Archive would refuse」提示；主规格里本 change 的 MODIFIED 原文与 delta 的差异只有账号相关句子。
  - [ ] `curl -si -H 'Origin: https://blog.curryxu.com' https://curryxu.com/api/auth/signed-in`：状态 200，`Access-Control-Allow-Origin: https://blog.curryxu.com`，`Access-Control-Allow-Credentials: true`，`Cache-Control: no-store`，没有 `Set-Cookie`，正文 `{"signedIn":false,"language":null}`；字段名与 curryxu 仓库 `docs/contracts/login.md`（只读）一致。
  - [ ] `curl -si -X OPTIONS -H 'Origin: https://blog.curryxu.com' -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type' https://curryxu.com/api/auth/language` 放行该来源、带凭证与 `Content-Type`。
  - [ ] `curl -s https://curryxu.com/api/legal/privacy` 的 `html` 版本 ≥ V3.4，含 `blog_lang`、`unsaved`、「是否已登录」、「保存到您的账号」和 `cx_refresh` 行的新写法（change design.md「浏览器里存什么与隐私政策」）。
  - [ ] `add-image-upload` 是否已合入；合入了就看它新增的端到端用例里有没有按「账号」查找的。
  - [ ] `git diff --quiet af21331 HEAD -- docs/baseline docs/sdd/sdd-standard.md`；有变化则列出（前置 change 的基线改动属预期）。

### Task 2: 询问登录状态的请求

- OpenSpec tasks: 1.2
- Proves: integration-curryxu / 浏览器向登录服务询问登录状态（答复形状不对）
- Files: Create `src/lib/account/signedIn.ts`、`signedIn.test.ts`
- Interfaces: Consumes `Lang`。Produces
  - `export type SignedIn = { signedIn: boolean; language: Lang | null }`
  - `export async function fetchSignedIn(authUrl: string): Promise<SignedIn | null>`（`null` 表示问不到；从不抛错）
  - `export async function saveLanguage(authUrl: string, language: Lang): Promise<boolean>`（存上了为 `true`；从不抛错）
- [ ] RED：桩掉 `fetch`，断言调用参数为 `` `${authUrl}/api/auth/signed-in` `` 与 `{ credentials: 'include', cache: 'no-store', signal: expect.any(AbortSignal) }`，没有 `headers`；`{"signedIn":true,"language":"en"}` 原样返回；`language` 为 `"fr"` 或缺失时返回 `language: null`；`signedIn` 缺失或为字符串、正文不是 JSON、状态 503、`fetch` 抛错，都返回 `null`。`saveLanguage` 以 `POST`、`credentials: 'include'`、`Content-Type: application/json`、只带 `Content-Type: application/json` 一个头、正文 `{"language":"en"}` 调 `/api/auth/language`，连点两次按先后发；200 返回 `true`，401、403、抛错返回 `false`。预期因模块不存在失败。
- [ ] GREEN：实现；超时用 `AbortSignal.timeout(10_000)`。
- [ ] Verify：该文件与 `make typecheck` 通过。提交 `feat: ask the login service whether the reader is signed in`。

### Task 3: 假登录服务

- OpenSpec tasks: 1.3
- Proves: integration-curryxu / 浏览器向登录服务询问登录状态（端到端的前提）
- Files: Modify `e2e/fake-auth/server.mjs`、`e2e/auth.ts`、`e2e/header.spec.ts`
- Interfaces: Produces
  - `GET /api/auth/signed-in`：`Origin` 是 `http://localhost:3100` 时带两个 CORS 头；总带 `Cache-Control: no-store`；不写 Cookie。`cx_refresh` 为 `author`、`no-mfa`、`stranger`、`stale` 时 `signedIn: true`；`down` 返回 503；其余 `{ signedIn: false, language: null }`
  - `OPTIONS` 与 `POST /api/auth/language`：预检允许 `Content-Type` 与带凭证；`cx_refresh` 有效时记下语言（之后 signed-in 返回它），开了 `terms` 时返回 403 不记，`stale` 返回 403，不认识返回 401
  - `POST /e2e/account?language=zh|en|none&delay=毫秒&terms=1`、`GET /e2e/signed-in-count`；`/e2e/reset` 清掉这三样。同样只认回环地址
  - `e2e/auth.ts`：`setAccount(opts: { language?: 'zh' | 'en' | null; delay?: number; terms?: boolean }): Promise<void>`、`signedInCount(): Promise<number>`
- [ ] RED：`header.spec.ts` 加用例：`signIn(context, 'author')` 后在首页 `page.evaluate` 带凭证请求 `http://localhost:5175/api/auth/signed-in`，得 `signedIn: true`。预期 404 失败。
- [ ] GREEN：按上述实现；语言只在已登录时返回。
- [ ] Verify：`header`、`write-access` 通过。提交 `test: answer the sign-in question in the fake login service`。

### Task 4: 语言记录与账号答复

- OpenSpec tasks: 3.1、3.3
- Proves: site-language / 账号语言的应用、退出登录后忘掉账号语言、点过的语言记到账号（要重新同意协议、存不进之后在别处改过）、界面语言的决定
- Files: Create `src/lib/i18n/record.ts`、`record.test.ts`；Modify `src/lib/i18n/lang.ts`、`lang.test.ts`、`remember.ts`、`remember.test.ts`、`LanguageProvider.tsx`、`LanguageProvider.test.tsx`、`src/app/ui-language/route.ts`、`route.test.ts`
- Interfaces: Consumes `LANG_COOKIE`、`pickLang`、`remember`。Produces
  - `export type Account = { signedIn: boolean; language: Lang | null }`
  - `export function parseRecord(value: string | undefined): { lang: Lang; from: 'here' } | { lang: Lang; from: 'account' } | { lang: Lang; from: 'unsaved'; was: Lang | 'none' } | null`
  - `export function settle(record: ReturnType<typeof parseRecord>, account: Account): { record: string | null; lang: Lang | null }`（`lang` 为 `null` 表示用浏览器语言）
  - `pickLang` 与 `POST /ui-language` 认上述全部值；`{"value": null}` 回 204 与 `Max-Age=0`；`remember(value: string | null)`
  - `useI18n()` 增加 `follow(account: Account): void`；`setLang(lang)` 记 `lang`，已登录时记 `lang.unsaved.<账号值>` 并返回需要保存；`saved(lang)` 把记录改为 `lang.account`；本页点过而登录状态当时未知的，`follow` 收到已登录时先把记录写成 `lang.unsaved.<账号值>` 并触发一次保存（不走 `settle`），收到未登录时记录保持不带后缀
- [ ] RED：`settle` 逐行断言：已登录且账号 `en`：记录空、`zh`、`zh.account` 都得 `en.account`/`en`；`en.unsaved.zh` 遇账号 `zh` 保持不变/`en`，遇账号 `en` 得 `en.account`；`en.unsaved.none` 遇账号 `null` 保持，遇 `zh` 得 `zh.account`。已登录账号 `null`：`en` 保持，`en.account` 与别人的 `en.unsaved.zh` 删除/浏览器语言。未登录：`en` 保持，带后缀的删除。路由与 `pickLang` 用例覆盖后缀值、`fr.account`（400 / 忽略）与删除。Provider：`follow` 换字不重载；本页点过后 `follow` 不改语言；`/write` 下记录照写、显示中文；答复前点 `en`、答复账号 `zh` 时记录为 `en.unsaved.zh` 且触发保存。
- [ ] GREEN：按上述实现；问不到时调用方不调 `follow`。
- [ ] Verify：上述单元与 `make typecheck` 通过。提交 `feat: let the account language lead and remember where it came from`。

### Task 5: 账号状态上下文

- OpenSpec tasks: 2.1、3.3
- Proves: integration-curryxu / 浏览器向登录服务询问登录状态（一次整页载入只问一次、从后退缓存回来）、查到登录状态之前与查不到时（超时后又收到答复）；site-language / 退出登录后忘掉账号语言（从后退缓存回来）、账号语言的应用（问不到时不动语言）
- Files: Create `src/lib/account/AccountEntryProvider.tsx`、`AccountEntryProvider.test.tsx`；Modify `src/app/layout.tsx`、`layout.test.tsx`
- Interfaces: Consumes `fetchSignedIn`、`saveLanguage`、`useI18n().follow`、`LanguageProvider` 的 `onPick`（经上下文订阅点击）。Produces
  - `export type AccountEntry = 'pending' | 'signed-in' | 'signed-out'`
  - `export function AccountEntryProvider(props: { authUrl: string; children: React.ReactNode })`
  - `export function useAccountEntry(): { entry: AccountEntry; authUrl: string }`；没有 Provider 时为 `{ entry: 'pending', authUrl: 'https://curryxu.com' }`
- [ ] RED（假时钟、桩掉 `fetchSignedIn`）：初值 `pending`；999ms 仍 `pending`，1000ms 为 `signed-out`，之后答复 `signedIn: true` 变 `signed-in` 并调 `follow(答复)`；答复 `null` 为 `signed-out` 且不调 `follow`；`signedIn: false` 也调 `follow`（交给它删带后缀的记录）；`<StrictMode>` 下只调用一次；`pageshow`（`persisted: true`）后再调一次，答复前保持原值；两次恢复后旧答复后到被丢弃；`persisted: false` 不重问；已登录时点语言调一次 `saveLanguage`，返回 `true` 时调 `saved`、`false` 时不调，没登录不调；答复前点了，答复为已登录后补调最后一次，且不被答复里的旧语言盖掉。`layout.test.tsx` 断言 `authUrl` 默认 `https://curryxu.com`、设了 `AUTH_SERVICE_URL` 用它。
- [ ] GREEN：照主页 `useAccountEntry` 的请求次数与作废写法；Provider 放在 `LanguageProvider` 里面、页眉外面，不随路径作 `key`。
- [ ] Verify：上述单元通过。提交 `feat: keep the sign-in state above the header`。

### Task 6: 页眉的「登录 / 账号」

- OpenSpec tasks: 2.2、2.3
- Proves: integration-curryxu / 页眉账号入口指向 curryxu.com（四个场景）、查到登录状态之前与查不到时（答复之前）；site-shell 两条 MODIFIED
- Files: Create `src/components/AccountLink.tsx`、`AccountLink.test.tsx`；Modify `src/components/SiteNav.tsx`、`SiteHeader.module.css`、`src/lib/i18n/messages.ts`、`src/styles/no-hardcoded-values.test.ts`（若新增的无下划线类需要登记）、`e2e/header.spec.ts`、`keyboard.spec.ts`、`tap-target.spec.ts`、`site-shell.spec.ts`
- Interfaces: Consumes `useAccountEntry`、`useI18n`。Produces `export function AccountLink(props: { className: string })`；文字表键 `signIn`（`登录` / `Sign in`）
- [ ] RED：组件测试：`signed-out` 时链接名「登录」，`href` 为 `` `${authUrl}/login?next=${encodeURIComponent(location.href)}` ``（地址取 `/posts/a/?x=1#部署`）；`signed-in` 时「账号」指向 `${authUrl}/account`；`pending` 时文字「账号」、指向 account、带类 `pending`；路径变化后、以及只改查询参数后触发 `pointerdown` 与 `focus`，`next` 是新地址；英文为「Sign in」「Account」；都没有 `target`。端到端：没登录与 `signIn` 后各一遍宽屏与手机菜单的文字与顺序；`setAccount({ delay: 500 })` 时答复前两个名字都找不到，答复前后其他项 `x` 不变。预期页眉只有「账号」。
- [ ] GREEN：两个词叠放（`data-other` 加 `::after { visibility: hidden }`，照主页 `.accountLabel`）；`.pending { visibility: hidden }`，`@media (scripting: none) { .pending { visibility: visible } }`；`next` 存状态，随 `usePathname()` 更新，`onPointerDown`、`onFocus` 再取。删掉 `header.spec.ts` 里「已登录时仍写「账号」，不向账号服务发请求」。其余按名称找「账号」的用例：没登录的改「登录」，量点击范围与对齐的两种都可。
- [ ] Verify：`src/components` 单元与 `header`、`keyboard`、`tap-target`、`site-shell`、`write-edit`、`write-backup` 端到端通过。提交 `feat: show sign in or account in the header`。

### Task 7: 账号语言端到端

- OpenSpec tasks: 3.2、3.3
- Proves: site-language / 账号语言的应用、退出登录后忘掉账号语言、点过的语言记到账号（全部场景）、打开时直接是目标语言（账号语言先后两次显示）
- Files: Create `e2e/account.spec.ts`；需要时改 `src/lib/i18n/DocumentTitle.tsx`
- Interfaces: Consumes `signIn`、`setAccount`、`signedInCount`
- [ ] RED：`locale: 'zh-CN'`、账号语言 en：直接请求首页 HTML 含「最新文章」；页面答复后为英文且只有一次文档请求；点文章、点页眉「Blog」回首页仍英文，`page.title()` 为「Blog · curryxu」，`signedInCount()` 为 1；`delay: 1000` 时先点「English」（账号语言 zh），答复后仍英文且账号记为 en；已登录点「English」后换一个 `zh-CN` 的浏览器上下文登录，显示英文；没登录点按钮没有 `/api/auth/language` 请求；`cx_refresh=stale` 点按钮只换本页、没有提示；账号语言 en 打开两次，第二次的首页 HTML 已是英文；`setAccount({ language: 'zh', terms: true })` 后点「English」，403、无提示、刷新仍英文，关掉 `terms` 再点账号变 en；记录 `en.account` 且未登录时打开，换回中文且记录消失；只有 `blog_lang=en` 且未登录时保持英文；打开 `/write` 全中文，点「博客」后首页英文。
- [ ] GREEN：前面的 Task 正确时多数应直接通过。标题若被服务器给的中文标题盖掉，让 `DocumentTitle` 在标题被换掉后重写（观察 `document.head` 的变化），语言不变时不动别的页面的标题。
- [ ] Verify：`account`、`language` 通过。提交 `test: follow the account language across pages`。

### Task 8: 慢、不通、关脚本与不外传

- OpenSpec tasks: 4.1、4.2
- Proves: integration-curryxu / 查到登录状态之前与查不到时（超时、不通、关闭脚本）、登录状态的答复不保存不回传（两个场景）、公开页面不依赖登录状态、只在写作接口读取登录 Cookie
- Files: Modify `e2e/account.spec.ts`、`e2e/public-pages.spec.ts`
- Interfaces: 同 Task 7
- [ ] RED：`delay: 3000` 且已登录：约 1 秒见「登录」，之后变「账号」；`cx_refresh=down`：列表与正文可见、入口「登录」、没有 `role="alert"`；`javaScriptEnabled: false`：链接「账号」可见；账号语言 en 看首页、文章、回首页后，`context.cookies('http://localhost:3100')` 除 `signIn` 放入的 `cx_access`（`cx_refresh` 的路径是 `/api/auth`）外只有值为 `en.account` 的 `blog_lang`，两个 storage 长度为 0；发往 3100 的请求地址与正文不含 `signedIn`；后退缓存恢复后重问（Chromium 不进缓存时用手动派发 `pageshow`，并在用例名里写明）。`public-pages` 现有四条不改仍通过。
- [ ] GREEN：按失败补缺口；一次即过的，记为由前面 Task 实现、此处只是守住。
- [ ] Verify：`account`、`public-pages`、`write-access` 通过。提交 `test: keep reading unaffected by the login service`。

### Task 9: 位置、窄屏与无障碍

- OpenSpec tasks: 4.3
- Proves: site-shell / 页眉导航入口与主页一致（「登录」与「账号」占同样的位置、宽屏上的顺序与地址）、手机页眉的菜单（窄屏不超宽）；site-language / 英文界面的文字、其他规格的中文文字
- Files: Modify `e2e/account.spec.ts`、`e2e/language.spec.ts`；需要时改 `SiteHeader.module.css`
- Interfaces: 无
- [ ] RED：1280px 中英各比较两种登录状态下页眉各项 `x`（差 ≤ 1px）；语言按钮右边缘贴内容区；320px 根字号 16 与 32px 展开菜单无横向滚动；两种状态、浅深色 axe 0 项 serious 或 critical。一次即过则记为样式无需改动（纯样式任务的 TDD 例外，替代验证即这些用例）。
- [ ] GREEN：只用令牌调整。
- [ ] Verify：`account`、`language`、`layout`、`post-quality`（脚本体积 ≤ 153600 字节）通过。提交 `test: cover the sign-in entry in both languages`。

### Task 10: 基线与全量检查

- OpenSpec tasks: 4.4、4.5
- Proves: 全部
- Files: Modify `docs/baseline/arch.md`（§7「账号」）、`docs/baseline/prod.md`（§3 `integration-curryxu` 一行）、`docs/baseline/design.md`（§5「顶部导航」一行若只写「账号」则改为「登录 / 账号」）（仓库根目录）、`openspec/changes/add-account-entry/verification.md`
- Interfaces: 无
- [ ] 纯文档（TDD 例外，替代验证为阅读 diff）：arch.md §7 账号加「公开页面由读者的浏览器向 curryxu.com 询问是否已登录与界面语言；博客服务器不调用它、不保存答复，只经语言 Cookie `blog_lang` 看到语言及是否来自账号；已登录读者点语言时，浏览器把所选语言记到账号」；prod.md §3 把该能力的说明改为「页眉按登录状态显示「登录」或「账号」、页脚协议链接、旧账号地址返回 404；博客服务器的公开页面不依赖登录状态，不保存账号信息」。
- [ ] Verify：`make check`（含 `deploy/tests` 的 account-link 用例）、`make e2e` 通过，输出摘要与提交号写入 verification.md。提交 `docs: let the public pages ask whether the reader is signed in`。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 1.3 | 3 |
| 2.1 | 5 |
| 2.2、2.3 | 6 |
| 3.1 | 4 |
| 3.2 | 7 |
| 3.3 | 4、5、7 |
| 4.1、4.2 | 8 |
| 4.3 | 9 |
| 4.4、4.5 | 10 |
