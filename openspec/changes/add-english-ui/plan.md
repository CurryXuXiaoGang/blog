# Implementation Plan: add-english-ui

> 给执行代理：用 superpowers:subagent-driven-development 按 Task 逐个执行；步骤用复选框记录。

Spec: openspec/changes/add-english-ui/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 博客公开页面可在中文与英文之间切换，选择长期记住，第一屏就是目标语言。

**Architecture:** `lib/i18n` 放文字表、取语言函数和语言上下文。外层版式按 Cookie 与 `Accept-Language` 定初始语言并交给上下文；会换的文字用客户端小组件 `<T>`，点按钮在浏览器里换字，经 `POST /ui-language` 由服务器写长期 Cookie `blog_lang`。`/write` 下强制中文。

**Tech Stack:** Next.js 16、React 19、CSS Modules、Vitest + Testing Library、Playwright。不加依赖。

## Global Constraints

- design.md 基线 §2.1：组件里「**禁止写死**色值、字号、间距、圆角，只能引用令牌。」
- design.md 基线 §7：「可点击元素至少 24 × 24 CSS px（WCAG 要求），移动端按 44 × 44 设计。」
- design.md 基线 §8：「最小支持宽度 320px：不出现横向滚动条」
- arch.md §3：「`components` 不得导入 `features`。」
- arch.md §4：「函数组件加 Hooks；服务端能做的事不放到客户端。」
- arch.md §6：「文章页首屏 JS（gzip，含框架）| ≤ 150 KB」
- arch.md §2：「绿灯 = `make check` 通过。」
- sdd-standard §4：「每个 plan Task 都按 RED → GREEN → 重构推进」
- 英文文字逐字照 change design.md「中英对照表」；撇号用 ’。
- Cookie：名 `blog_lang`，值 `zh`|`en`，`Path=/; Max-Age=34560000; SameSite=Lax`，https 下加 `Secure`，无 `Domain`、`HttpOnly`。只有服务器写。
- 组件测试里断言「写了 Cookie」处改为断言发出的请求。
- design.md Open Questions Q1 在 G1 由 owner 定；任一项改了，先用 /openspec-update-change 改产物再实施。

下文路径省略前缀 `apps/web/`。单元命令 `pnpm --dir apps/web exec vitest run 文件路径`；端到端命令 `make e2e E2E_ARGS="e2e/文件名"`。

## Review Focus

- `Accept-Language` 写成 `en-US;q=0.8, zh-CN` 或 `*`：按权重取第一项，`*` 与空按中文（Task 2）。
- 浏览器里换页（页眉「博客」）后语言与按钮状态一致，不半中半英（Task 4）。
- 英文下从 `/write` 点「博客」回首页变回英文，`html lang` 跟着变（Task 3、Task 8）。
- 代码块、表格的读屏名称换语言后，代码与表格内容仍标 `zh-CN`（Task 7）。
- 点过「English」后刷新 404 页：状态仍 404、文字是英文（Task 8）。

## Tasks

### Task 1: 实施前核对

- OpenSpec tasks: 1.1
- Proves: 实施前提（不改代码，TDD 例外；以命令输出为证据）
- Files: Create `openspec/changes/add-english-ui/verification.md`
- Interfaces: 产出「可以开工 / 停」的结论
- 任一项不满足就停下报告，不往下做：
  - [ ] G1 已过，Q1 的回答与 specs 一致。
  - [ ] `git fetch` 后 `ls openspec/changes/archive | grep update-site-nav` 有结果，`git merge-base --is-ancestor origin/main HEAD` 退出码 0；`src/components/SiteNav.tsx` 存在；对照 Task 4 的接口：2026-12-29 在 ed63a09 上 `NAV` 的项以中文 `label` 作 React key，账号项只是指向 /account 的普通链接，手机菜单尚未实现，以归档后的代码为准。
  - [ ] `openspec validate add-english-ui --strict` 不再有「Archive would refuse」提示；`openspec/specs/site-shell/spec.md` 里两条 MODIFIED 的原文与本 change 的差异只有语言按钮相关句子。
  - [ ] `curl -s https://curryxu.com/api/legal/privacy` 的 `html` 含 `blog_lang` 与「最长保存 400 天」（全文见 change design.md「浏览器里存什么与隐私政策」）。
  - [ ] `add-image-upload` 是否已合入：已合入则核对 `renderMarkdown.tsx` 的现状与 Task 7。
  - [ ] `git diff --quiet af21331 HEAD -- docs/baseline docs/sdd/sdd-standard.md`；有变化则列出（`add-image-upload` 改 arch.md §2 属预期）。

### Task 2: 取语言函数与文字表

- OpenSpec tasks: 1.2
- Proves: site-language / 界面语言的决定（三个场景）、搜索引擎看到的语言（爬虫请求）
- Files: Create `src/lib/i18n/lang.ts`、`messages.ts`、`lang.test.ts`
- Interfaces: Produces
  - `export type Lang = 'zh' | 'en'`；`export const LANG_COOKIE = 'blog_lang'`
  - `export function pickLang(cookie: string | undefined, acceptLanguage: string | null): Lang`
  - `export const htmlLang: (lang: Lang) => 'zh-CN' | 'en'`
  - `export const zh: {…}`、`export type MessageKey = keyof typeof zh`、`export const en: Record<MessageKey, string>`
  - `export function translate(lang: Lang, key: MessageKey, values?: Record<string, string | number>): string`，占位写 `{n}`
  - 键：`skipToContent blog secretary dailyNews download secretaryTagline account menu mainNav otherLanguage terms privacy authorIntro latestPosts noPosts readFailed retry readingMinutes previousPage nextPage pageNumber pagination published updated contents copy copied copyFailed code codeIn table previousPost nextPost noEarlier noNewer postNav done notDone footnotes backToReference notFound backHome homeTitle`
- [ ] RED：`lang.test.ts` 断言 `pickLang(undefined,'zh-TW')==='zh'`、`'en-US'→'en'`、`'fr'→'en'`、`null→'zh'`、`''→'zh'`、`'*'→'zh'`、`'en-US;q=0.8, zh-CN'→'zh'`；`pickLang('zh','en-US')==='zh'`；`pickLang('fr',null)==='zh'`；`translate('en','readingMinutes',{n:1})==='1 min read'`。预期因模块不存在失败。
- [ ] GREEN：实现；两张表逐字照对照表。
- [ ] Verify：该文件与 `make typecheck` 通过。提交 `feat: add interface language dictionaries`。

### Task 3: 语言上下文与 html 语言

- OpenSpec tasks: 1.3、2.3
- Proves: site-language / 选择长期记住（服务器写长期 Cookie、服务器保存失败、不认识的请求、没点过就不记）、打开时直接是目标语言、写作页面固定中文、内容保持原文并标明语言（切换后 html 语言跟着变）
- Files: Create `src/lib/i18n/server.ts`、`LanguageProvider.tsx`、`T.tsx`、`LanguageProvider.test.tsx`；Modify `src/app/layout.tsx`、`layout.test.tsx`、`src/proxy.ts`、`proxy.test.ts`；Create `src/app/ui-language/route.ts`、`route.test.ts`、`src/lib/i18n/remember.ts`、`remember.test.ts`
- Interfaces: Consumes `pickLang`、`translate`。Produces
  - `export async function requestLang(): Promise<Lang>`（`cookies()`、`headers()`）
  - `export function LanguageProvider(props: { initialLang: Lang; children: React.ReactNode })`
  - `export function useI18n(): { lang: Lang; fixed: boolean; t(key, values?): string; setLang(lang: Lang): void }`；没有 Provider 时返回中文（现有组件测试不用改）
  - `export function T(props: { k: MessageKey; v?: Record<string, string | number> })`
  - `export function remember(lang: Lang): void`（`remember.ts`）：把 `POST /ui-language`（`Content-Type: application/json`、`keepalive: true`、正文 `{"value"}`）排在上一个请求之后发；不写 `document.cookie`；从不抛错。`setLang` 调它；Provider 整页载入时若已有合法的 `blog_lang` 且不在写作页，按原值调一次
  - `export async function POST(request: Request): Promise<Response>`（`route.ts`）
  - 代理：路径为 `/write` 或以 `/write/` 开头时转发请求头 `x-ui-fixed: zh`
- [ ] RED：组件测试：`initialLang='en'` 时 `<T k="latestPosts"/>` 为「Latest posts」；`setLang('zh')` 后换字、`document.documentElement.lang==='zh-CN'`、发出 `POST /ui-language`（正文 `{"value":"zh"}`）、`document.cookie` 不变；`usePathname` 模拟 `/write` 时 `lang==='zh'`、`fixed===true`、不发请求；触发 `pageshow`（`persisted: true`）按当时 Cookie 换语言，没有 Cookie 时不变；`fetch` 抛错时仍换字。`proxy.test.ts` 断言 `/write/edit` 带该请求头、`/` 不带。`remember.test.ts`：调用后 `document.cookie` 没变；连点两次时第二个请求在第一个结束后才发，最后一次是后点的值；`fetch` 抛错不外抛。Provider 测试：有记录时载入发一次续期，没有记录或在 `/write` 时不发。`route.test.ts`：`{"value":"en"}` 得 204 与 `Set-Cookie`（属性同 Global Constraints，带 `x-forwarded-proto: https` 时有 `Secure`）；`fr` 得 400；表单编码得 415；都不读其他 Cookie。
- [ ] GREEN：按上述实现；`layout.tsx` 改为 async，`<html lang={fixed ? 'zh-CN' : htmlLang(lang)}>`；Provider 的有效语言 = 写作路径 ? `'zh'` : 偏好；`useLayoutEffect` 同步 `documentElement.lang`。
- [ ] Verify：上述单元通过。提交 `feat: pick the interface language per request`。

### Task 4: 页眉、页脚与语言按钮

- OpenSpec tasks: 2.1、2.2
- Proves: site-language / 语言按钮、选择长期记住（换页、刷新与重开浏览器）、回到旧页面时跟上选择、英文界面的文字（页眉与页脚）；site-shell 两条 MODIFIED；integration-curryxu / 点语言按钮只写一个 Cookie
- Files: Modify `src/components/nav.ts`、`SiteNav.tsx`、`SiteHeader.tsx`、`SiteHeader.module.css`、`SiteFooter.tsx` 及三者测试、`src/app/layout.tsx`、`playwright.config.ts`、`e2e/header.spec.ts`、`e2e/public-pages.spec.ts`；Create `e2e/language.spec.ts`
- Interfaces: Consumes `useI18n`、`T`。`NAV` 的 `label`、`description` 类型改为 `MessageKey`。按钮是宽屏导航与菜单按钮之间的并列子元素 `<button type="button" className={styles.language} lang={…另一种语言}>`
- [ ] 先在 `playwright.config.ts` 的 `use` 里固定 `locale: 'zh-CN'`。
- [ ] RED：组件测试中英各一遍断言对照表里页眉页脚的文字与按钮文字；`/write` 下没有按钮。`e2e/header.spec.ts`（1280px）：原「账号」右边缘贴内容区的断言改为：语言按钮在「账号」右侧，按钮右边缘与内容区右边缘差 ≤ 1px。`language.spec.ts`：长文中部点「English」后文字换、`scrollY` 不变、没有新的文档请求；Cookie 属性（`expires` 距现在 399 至 400 天、`domain` 为本机主机名、`sameSite` Lax）；`/ui-language` 的响应是 204 且带 `Set-Cookie`；拦掉该请求时当前页仍是英文且无提示；用 `storageState` 开新上下文仍是英文；刷新、点文章、新页面沿用；后退后首页是英文；没点过时 `context.cookies()` 为空。预期找不到「English」按钮。
- [ ] GREEN：样式照主页 `.language`：`min-height: calc(var(--space-12) - var(--space-1))`、`padding: var(--space-1) var(--space-4)`、`margin-inline-start: var(--space-4)`、`1px solid var(--border-input)`、`radius-pill`、`color: var(--fg)`，悬停 `var(--surface-warm)`；`@media (scripting: none)` 下 `display: none`。
- [ ] Verify：`src/components` 单元与 `language`、`header`、`public-pages`、`site-shell`、`tap-target`、`keyboard` 端到端通过；其中 768px、根字号 32px 的现有用例（导航右边缘贴内容区）不改断言即通过，失败就停下，按 design.md Risks 处理。提交 `feat: add the language button`。

### Task 5: 首页

- OpenSpec tasks: 3.1
- Proves: site-language / 英文界面的文字（首页、空状态与读取失败）、内容保持原文并标明语言
- Files: Modify `src/app/page.tsx`、`page.test.tsx`、`src/features/post-listing/{AuthorCard,Pagination,PostList}.tsx`、`e2e/post-listing.spec.ts`；Create `src/lib/i18n/DocumentTitle.tsx`
- Interfaces: Consumes `T`、`useI18n`、`requestLang`。Produces `export function DocumentTitle(props: { k: MessageKey })`（语言变化时设 `document.title`）
- [ ] RED：组件测试在 `initialLang='en'` 下断言对照表首页各条、`1 min read`、`Page 1`、`nav` 名 `Pagination`；文章标题与摘要所在元素 `lang="zh-CN"`。端到端：英文首页标签「Blog · curryxu」，点按钮后标签换。
- [ ] GREEN：`metadata` 改 `generateMetadata`，标题 `translate(await requestLang(), 'homeTitle')`；页内放 `<DocumentTitle k="homeTitle"/>`。
- [ ] Verify：单元与 `post-listing` 端到端通过。提交 `feat: translate the home page`。

### Task 6: 文章页外框

- OpenSpec tasks: 4.1
- Proves: site-language / 英文界面的文字（文章页、空状态与读取失败）、内容保持原文并标明语言（英文界面看中文文章）
- Files: Modify `src/features/post-reading/{ArticleView,PostNav,Toc}.tsx`、`Article.test.tsx`、`src/app/posts/[slug]/page.tsx`、`page.test.tsx`、`e2e/post-reading.spec.ts`
- Interfaces: Consumes `T`、`useI18n`。`aria-label` 需要字符串的元素抽成客户端组件
- [ ] RED：英文下断言「Published」「Updated」「N min read」「Contents」、上下篇四句与区域名；`h1`、正文容器、目录项、上下篇标题 `lang="zh-CN"`，界面文字元素不在其下或自带 `lang="en"`；读取失败页「This can’t be loaded…」「Try again」。
- [ ] GREEN：按上述改；现有 `·` 分隔保持不变；`<time>` 设 `white-space: nowrap`（英文较长，320px 时日期会在连字符处断开）。
- [ ] Verify：`src/features`、`src/app/posts` 单元与 `post-reading` 端到端通过（含写作预览单元：仍中文）。提交 `feat: translate the article frame`。

### Task 7: 正文里生成的控件

- OpenSpec tasks: 4.2
- Proves: site-language / 英文界面的文字（复制结果、读屏名称）、内容保持原文并标明语言
- Files: Modify `src/features/post-reading/{renderMarkdown,CodeBlock,CopyButton}.tsx` 及测试；Create `src/features/post-reading/MarkdownLabels.tsx`
- Interfaces: Produces 客户端组件 `TaskCheckbox`、`TableScroll`、`FootnoteHeading`、`FootnoteBackref`；`CodeBlock` 改为客户端组件，属性不变；`CopyButton` 的状态存 `'' | 'copied' | 'copyFailed'` 而不是文字
- [ ] RED：一段含代码块（有、无语言）、任务列表、表格、脚注的 Markdown，在中英两个 Provider 下渲染，断言对照表的可访问名称；英文下 `pre`、按钮、脚注标题、返回链接 `lang="en"`，`code` 与 `table` `lang="zh-CN"`；复制后换语言，状态文字跟着换。
- [ ] GREEN：在 `toJsxRuntime` 的 `components` 里换掉 `input`、`table`、`h2`（仅脚注标题）、`a`（仅 `data-footnote-backref`）；返回链接的序号从现有标签末尾取。
- [ ] Verify：`src/features` 单元、`post-reading`、`post-quality`（脚本体积 ≤ 153600 字节）端到端通过。提交 `feat: translate the controls inside posts`。

### Task 8: 找不到页面、首屏与爬虫

- OpenSpec tasks: 3.1、5.1
- Proves: site-language / 打开时直接是目标语言、写作页面固定中文、搜索引擎看到的语言、其他规格的中文文字
- Files: Modify `src/app/not-found.tsx`、`e2e/not-found.spec.ts`、`e2e/language.spec.ts`
- Interfaces: Consumes `T`
- [ ] RED：端到端：`request.get('/', { headers: { 'Accept-Language': 'en-US' } })` 的正文含「Latest posts」、`<html lang="en"`，不含「最新文章」；不带该头与 Cookie 时 `lang="zh-CN"`、无 `hreflang`；关闭脚本英文无按钮；带 `blog_lang=en` 打开 `/write`、`/write/edit` 全中文、`lang="zh-CN"`、无按钮，点「博客」后是英文；英文 `/no-such-page` 状态 404 与两句英文。
- [ ] GREEN：`not-found.tsx` 改用 `<T>`；其余缺口按失败补。
- [ ] Verify：`not-found`、`language`、`write-access`、`write-preview` 端到端通过。提交 `feat: translate the not-found page`。

### Task 9: 窄屏与无障碍

- OpenSpec tasks: 5.2
- Proves: site-language / 英文界面的窄屏与点击范围（两个场景）
- Files: Modify `e2e/language.spec.ts`；需要时改 `src/components/SiteHeader.module.css`、`SiteFooter.module.css`、`PostList.module.css`
- Interfaces: 无
- [ ] RED：按规格两个场景量 `scrollWidth <= clientWidth`、控件矩形两两不相交、按钮 44×44 命中、浅深色 axe。若一次即过，记为样式无需改动（纯样式任务的 TDD 例外，替代验证即这些用例）。
- [ ] GREEN：只用令牌调换行与间距。
- [ ] Verify：`language`、`layout`、`footer`、`post-quality` 端到端通过。提交 `test: cover the english interface on narrow screens`。

### Task 10: 基线与全量检查

- OpenSpec tasks: 5.3、5.4
- Proves: 全部
- Files: Modify `docs/baseline/prod.md`（§1、§3 能力地图、「已确认的默认值」）、`docs/baseline/design.md`（§7「语言」、§9）（仓库根目录）、`openspec/changes/add-english-ui/verification.md`
- Interfaces: 无
- [ ] 纯文档（TDD 例外，替代验证为阅读 diff）：prod.md §1 写「界面有中文与英文两套，文章以中文为主、不翻译（owner 2026-12-29）」，能力表加 `site-language`；design.md §7 写「`html lang` 随界面语言，内容区域标内容语言」，§9 首条改为「界面文字中英两套，中文平实简洁」。
- [ ] Verify：`make check`、`make e2e` 通过，输出摘要与提交号写入 verification.md。提交 `docs: allow an english interface in the baselines`。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 1.3、2.3 | 3 |
| 2.1、2.2 | 4 |
| 3.1 | 5、8 |
| 4.1 | 6 |
| 4.2 | 7 |
| 5.1 | 8 |
| 5.2 | 9 |
| 5.3、5.4 | 10 |
