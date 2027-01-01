# Verification

## 第一段服务端（2027-01-02，实施阶段；OpenSpec Verify 与 Baseline Compliance 待做）

- 子 Agent 实现、另一个新上下文只读审查：无严重、无一般问题；留三处测试覆盖缺口（失败不记日志没覆盖 not_published 与 429；「通过先到、下线后到」没断言退回记录；两次恢复并发没有测试）。
- `uv run pytest`（tests/unit 全部，加 test_site_admin_posts、test_admin_access、test_review_privacy、test_review_read、test_owner_stats、test_account_places、test_request_bodies、test_migrations、test_author_and_reader）：1272 过，2 败。败的是 test_author_and_reader 里列出全部写作接口的名单没认 /admin/site，补上后该文件单独重跑通过。
- 审核相关其余文件在 5e298406 上随 677 项一起通过。
- `make api-contract`、`tsc --noEmit`（apps/web）通过；ruff、ruff format 通过，mypy 在 952529af 通过。
- 没跑：`make check`、`make e2e`（交给草稿 PR）。

## 第一段评审后的补充（2027-01-02）

- 补测试（4a5f1250）：三处缺口、不在名单的作者三处都不算、`changed` 与通过后读者看到的一致。超过 50 篇已有 test_总后台读等待审核的内容__超过50篇。没有测出代码错误。
- `uv run pytest tests/integration/test_site_admin_posts.py tests/integration/test_review_read.py`：80 过；ruff、ruff format、mypy 通过。
- `openspec validate add-blog-admin --strict` 通过。

## 第一段页面（2027-01-02，实施阶段；OpenSpec Verify 与 Baseline Compliance 待做）

在合入服务端 690f5164 与 main d5816895 的 c49b8619 上（其后只改了规划文档和一行测试说明）：

- `pnpm exec vitest run src/proxy.test.ts src/components src/app src/lib src/features/blog-admin src/features/post-reading src/features/post-authoring --maxWorkers=2`：83 个文件、3628 条通过。覆盖 tasks 2.1、2.2、3.1–3.7。
- `make e2e E2E_ARGS="e2e/admin-hidden.spec.ts e2e/blog-admin.spec.ts e2e/post-images.spec.ts <临时截图脚本>"`：29 条通过（其中 1 条只用来截图，脚本没有提交）。覆盖 tasks 2.1、4.1。
- `uv run pytest tests/unit` 加 test_author_and_reader、test_account_places、test_request_bodies、test_migrations、test_admin_access、test_site_admin_posts、test_review_read（`-v -o faulthandler_timeout=150`）：1204 条通过。含列出全部写作接口、接口清单、报错原因、数据库表的几类检查。
- `tsc --noEmit`、eslint、`make api-contract`、`openspec validate add-blog-admin --strict` 通过；`make api-client` 重新生成没有差异。

证明测试抓得住：

- 把审核页改成不套「别人的文章」规则、CSP 放开 `img-src *`，跑「脚本不运行，不向外站发请求」：失败（页面里应有 0 张外站图片，实有 4 张；记录到的外站请求与预期不符）。改回后通过。
- 外部图片链接的三处修改：先写测试，42 条失败；实现后通过。
- 连点两次只发一次：通过、退回、下线、恢复的测试先失败，加上拦截后通过。
- 待审核最后一页处理完：现有代码直接通过；临时关掉「超出页数回到最后一页」后失败，改回后通过。
- 429 `writer_leaving`、`review_busy` 的测试：现有代码已经如此，没有先看到功能上的失败（恢复的两条先因测试里英文按钮名写错而失败）。

没跑：整套 `make check` 与 `make e2e`（交给草稿 PR）；首屏脚本体积改前改后（本机没量，看 GitHub 端到端日志里的 `post page scripts`）；Safari、Firefox；线上负载均衡后面的表现。

## OpenSpec Verify

时间：2027-01-02 03:46 +0800。对象：cd3bad27（草稿 PR #58 头）。新上下文：是（复查者没参与实现）。本次只复查，不改实现与测试代码。

**复核范围只到 cd3bad27。** 实现方正在修 C1 与几处小问题，新头尚未复核，会另行派发；下面的结论（含 GitHub 检查结果）不代表之后的提交。

结论：**2 个 CRITICAL、4 个 WARNING、6 个 SUGGESTION。修好 CRITICAL 之前不能归档。**

| 维度 | 结果 |
|---|---|
| 完整性 | 任务 15/16；增量里 14 条 ADDED / MODIFIED 需求都有实现 |
| 正确性 | 实现与需求没发现不一致；「后台的中英文界面」两个场景只有一部分有测试 |
| 一致性 | 与 design.md 的决定一致；proposal 的「后台脚本只在后台加载」没做到（W3） |

### CRITICAL

- **C1 GitHub 端到端失败：文章页首屏脚本超预算。** `post-quality.spec.ts` 的「脚本体积」：158658 字节 > 153600（736 过、1 败、10 跳过）。main d5816895 上是 152231 字节、8 个文件，本 PR 是 9 个文件。原因：根 `apps/web/src/app/not-found.tsx` 引入 `RenewForAdmin`，它带上整个 `createAdminApi`，每个页面（含文章页、首页）都加载；本地生产构建里这个文件 18468 字节、gzip 6066，含 `admin-reopened` 与 `/api/v1/admin/site`，与 CI 多出的 6427 字节相当。建议：续期组件只在地址匹配 `/write/admin` 时动态导入接口客户端。
  处理：未处理，交实现方。
  实现方处理（2027-01-02）：续期组件在后台地址下才 `import()` 接口客户端，别的 404 地址不下载。文章页脚本本机 158658 → 153179 字节（上限 153600）。
- **C2 任务 4.3 未完成**（草稿 PR 上 `make check` 与 `make e2e` 通过）：`make check` 通过，`e2e` 失败（C1）。
  处理：未处理，随 C1。
  实现方处理（2027-01-02）：4.3 等这次推送后 GitHub 全过再勾。

### WARNING

- **W1 后台文字没有两种语言都测到。** 两套文字都齐（各 90 条，`messages.test.ts` 查 key、占位符、英文不含中文）。做法：在临时副本里把疑似没测的文字换成占位符，再跑 `src/features/blog-admin` 与 `PostTable.test.tsx`（311 条），只有中文的 `listSeparator`、`fieldTitle`、`imageNumber` 让测试失败。其余没有测试断言；端到端里也没有断言它们的措辞。
  - 中文 22 条：backToWriting reviewTitle address language noChanges languageEn fieldSlug fieldTags fieldLanguage mentionedImages preview previewLoading previewFailed approveUnsigned giveBackTitle giveBackExplained reasonForbidden notReturned returnUnsure returnFailed takeDownTitle restoreTitle。中文浏览器标题一个页面都没断言。
  - 英文 57 条：backToWriting sections loading failed nothingPending update backToPending gone summary address language changes languageZh languageEn fieldSummary fieldSlug fieldTags fieldLanguage fieldBody livePost mentionedImages imageNumber preview previewLoading previewFailed approveNew approveUpdate approveProfile cancel giveBackTitle giveBackExplained reason reasonRequired reasonTooLong reasonForbidden returned viewPost notApproved notReturned approveUnsure returnUnsure returnFailed noPosts isUnpublished takeDownNow takeDownWriter takeDownOwner takeDownAnonymous restoreTitle restoreNow takenDown restored alreadyDown postGone notRestorable takeDownFailed restoreFailed。

  处理：未处理，交实现方。
  实现方处理（2027-01-02）：加 `language.test.tsx`，后台各状态中英文各走一遍，和字表对照，三个页面各断言浏览器标题；末尾断言字表每一句都在页面上出现过，没有走不到的。
- **W2 审核页卡片文字仍贴上下边框（没改好）。** 生产构建 + Chromium，320px 与 1280px 下三张卡片的内边距都是 `0px 16px`。构建出的 CSS 里 `blog-admin.module.css` 的 `.panel { padding }` 排在 `write.module.css` 的 `.card { padding: 0 var(--space-4) }` 前面，优先级相同，被盖掉。建议：用 `.card.panel` 或等效写法，并加一条量内边距的端到端断言。
  处理：未处理，交实现方。
  实现方处理（2027-01-02）：改为 `.panel.panel`，首尾元素不另带外边距；端到端在生产构建上量内边距（两张卡片 16px；折叠的「正文原文」左右 16px、上下由 44px 的行高留出）和上下留白，截图重拍。
- **W3 打开 `/write` 的任何人都下载整个后台前端。** 生产构建实测，不带登录请求 `/write`，页面引用的一个脚本（27241 字节，gzip 9026）含审核页、全部文章、对话框和两套后台文字；`/`、`/no-such-page` 不引用。来源是 `write/page.tsx` 从 `@/features/blog-admin` 引 `AdminEntry`。后台地址仍是 404、接口仍有门，但与 proposal「后台脚本只在后台加载」、design.md 的「后台单独打包」、spec「其他作者 MUST NOT 为它多发请求」不符。建议：只在确认是站长后动态导入入口及它用的文字。
  处理：未处理，交实现方。
  实现方处理（2027-01-02）：`/write` 只引 `entry.tsx`，确认是站长后才取入口和它的两句话。端到端断言别的作者和站长的 `/write` 下载的脚本里都没有后台的句子、`/write/admin` 里有；单元测试断言不画入口时不导入。
- **W4 下线自己的或匿名的文章失败时，错误不通知读屏。** `AllPosts.tsx` 把原因放进 `ConfirmDialog` 的 `closing`，那是普通 `<p>`；写原因的对话框与恢复失败都用了 `role="alert"`。违反 docs/baseline/design.md §7「错误出现时通知读屏」。
  处理：未处理，交实现方。
  实现方处理（2027-01-02）：`ConfirmDialog` 里那句加 `role="alert"`，组件测试先失败后通过。

### SUGGESTION

- S1 不带登录请求 `/api/v1/admin/site` 回 401，不存在的接口回 404，能分出接口存在（结尾斜杠、HEAD、OPTIONS、错方法都是 404）。处理：design D15（协调者决定），与审核接口一致，记录不改。
- S2 在 `/write/admin` 的 404 页上，浏览器会多问一次 `/api/v1/admin/site`（401 时还会尝试续期），看网络记录能与别的 404 分开。处理：design D2 与 Risks 已接受。
- S3 场景「打开后台页面」的后端一侧（DEBUG 下带有效令牌请求 `/api/v1/admin/site`，日志无令牌）没有专门的测试；站点一侧 `proxy.test.ts` 有。
  实现方处理（2027-01-02）：在 `test_site_admin_posts.py` 补一条：DEBUG 级别、真服务器（含访问日志）下带有效令牌请求，日志里没有令牌。
- S4 「全部文章」翻页没有测试；「待审核」翻页的测试只查读第 2 页与「上一页」链接，没查「下一页」。
  实现方处理（2027-01-02）：补「全部文章」两头链接与「待审核」下一页。
- S5 下线、恢复确认框里引用的文章标题一律按中文标语言（列表接口不给语言）。
  实现方处理（2027-01-02）：记入 design 风险。
- S6 页眉 `SiteNav` 用 `next/link`；从后台页点它是客户端跳转，后台的 CSP（`img-src 'self'`）会留到刷新为止，站长自己文章里的外站图片可能暂时不显示。只读代码推断，没有实测。
  实现方处理（2027-01-02）：在生产构建上试过，没有问题（见 design 风险）。

### 五个重点

1. **别人看出后台、绕过代理**：没发现绕过。生产构建上用匿名与陌生人请求 `/site-admin`、`/write/admin` 的大小写、编码、`.rsc`、分段预取、内部请求头、HEAD / POST 等写法，都是 404（或先 308 去掉多余斜杠），没有 CSP 头、没有后台内容；站长对照为 200。能看出来的地方：W3、S1、S2，以及源码公开。
2. **陌生人内容消毒与外站请求**：没发现问题。审核页走 `guest` 规则，标题、标签、摘要、笔名、原文当纯文字。用 ping、srcset、`//` 与大写协议、background、input image、meta refresh、base、embed、audio、track、math、style url() 等写法实测，浏览器没有因提交内容向外站发请求（记录到的唯一外部请求是页眉问登录状态）；留下的外站地址只在链接 `href`、`longdesc`、`cite` 上，不会自动请求。
3. **下线后不经站长重新公开**：没发现。作者直接发布一律 `review_required`；下线换掉提交编号，旧审核页点通过得到 `review_gone`；提交只进待审核；作者退出时只有公开着的转匿名，下线的被删除；恢复只对匿名文章且只有站长能调；`discard` 只删退回记录，不改公开状态。
4. **中英文**：都有，没有都测（W1）。
5. **网址里读者或作者做了什么**：没有。页面地址只有提交编号和页码；原因在请求体；日志只记动作与文章编号。`/posts/{id}/unpublish` 是站长自己的操作。

### 两处小问题

- 审核页卡片文字贴边框：**没改好**（W2）。
- 待审核翻页缺单独测试：**已有**（`Pending.test.tsx`「待审核 / 超过一页时分页，地址里的页码照读」），缺口见 S4。

### 本次运行的命令

- `vitest run`（proxy、RenewForAdmin、blog-admin、guestContent、PostTable、Preview、admin-api，`--maxWorkers=2`）：11 个文件、603 条通过。
- `uv run pytest`（test_site_admin_posts、test_admin_access、test_review_read、test_owner_stats、test_review_privacy）：213 条通过。
- `openspec validate add-blog-admin --strict`：通过。
- 本机端到端**没跑**：`curryxu-e2e` 正被 `add-category-picker` 的工作区使用。端到端结果以 GitHub 为准。
- cd3bad27 的 GitHub 检查：make-check、sdd-check、security 通过，e2e 失败。

## Baseline Compliance

对照 cd3bad27。

### docs/baseline/arch.md

| 条款 | 结果 |
|---|---|
| §2 绿灯与端到端 | `make check` 通过；`make e2e` **失败**（C1） |
| §3 分层与依赖 | 符合：`content/site_admin/` 分层齐全，SQL 在 repositories；`features` 之间经 `index.ts`；接口经生成的客户端。站长列表不按账号过滤，design 已写明偏离 |
| §4 编码与日志 | 符合：代理调后端有超时；操作日志只有动作与文章编号；lint、类型检查随 `make check` 通过 |
| §5 测试 | 权限与隔离连真实 PostgreSQL；缺口见 W1、S3、S4 |
| §6 首屏脚本 ≤ 150 KB | **不符合**（C1） |
| §7 账号、权限、输入 | 符合：权限在服务端；Cookie 只多出代理转交一处，基线已同步改写 |
| §8、§10 | 无迁移、基础设施、依赖、任务与成本变化 |

### docs/baseline/design.md

| §10 走查项 | 结果 |
|---|---|
| 只用令牌、没有写死的值 | 符合（`blog-admin.module.css`） |
| 浅色与深色 | CI 端到端在两套下跑 axe，通过 |
| 链接与状态不只靠颜色 | 符合：状态有文字，当前栏有 `aria-current` |
| 只用键盘 | CI 端到端审核到通过，通过 |
| 320px 无横向滚动、axe | CI 端到端通过 |
| 200% 字号、`prefers-reduced-motion` | 没查 |
| 二次确认（§6） | 符合：通过、退回、下线、恢复 |
| 表单 `label`、错误关联与通知读屏 | 原因输入框符合；确认框里的失败提示**不符合**（W4） |
| 版面（卡片内边距） | **不符合**（W2） |
| 中英文都检查过 | **不完整**（W1） |

## 复查后的修改（2027-01-02，实现方）

- `pnpm exec vitest run src/proxy.test.ts src/components src/app src/lib src/features/{blog-admin,post-reading,post-authoring,post-listing} lint-rules --maxWorkers=2`：86 个文件、3709 条通过。
- `uv run pytest tests/integration/test_site_admin_posts.py -k 日志`：3 条通过；该文件 ruff、mypy 通过。
- `make e2e`，`admin-hidden`、`blog-admin`、`post-images`、`post-quality` 加临时截图脚本（没提交）：40 过、4 跳过。之后又改过 `blog-admin.spec.ts`，`admin-hidden`、`blog-admin`、`post-quality` 一起跑 28 过、1 败、4 跳过：败的是 390px 那条的 axe 超时，当时本机负载很高；`blog-admin.spec.ts` 单独重跑 17 条通过。
- 过程中另有两次端到端出现 `connect ECONNREFUSED 127.0.0.1:8100`（本机后端容器连不上），原因没有查明，重跑通过。
- 文章页首屏脚本（`post-quality.spec.ts`「脚本体积」，gzip）：改前 158658 字节（本机与 GitHub 在 cd3bad27 上相同），改后 153179 字节，9 个文件，上限 153600；main d5816895 在 GitHub 上是 152231 字节、8 个文件。
- 320px 长内容（最长的标题、摘要、地址、标签、笔名、长网址、长正文）：加端到端一条，通过，没有发现要改的。


## GitHub 检查与第二轮复查后的修改（2027-01-02，实现方）

19c96a2c 的 GitHub 检查全部通过：`make check`（后端 2813 条；网页 101 个文件、4016 条）、`make e2e`（760 过、10 跳过）、security、sdd-check。据此勾 4.3。首屏脚本体积（文章页，gzip）：main d5816895 152231 字节、8 个文件；改前 cd3bad27 158658 字节（超上限）；改后 19c96a2c 153179 字节、9 个文件；上限 153600。

第二轮复查的三处：

1. 已经不在等待审核时只说这一句、不说有没有做成（`noLongerWaiting`，原来的四句并成一句），给「全部文章」的链接；规格加场景「别的窗口已经通过」，通过、退回各两种语言的组件测试。
2. 作者写的标题和笔名在列表、审核页、确认框、结果提示里都用 `<bdi>` 隔开（`withAuthored.tsx`、`ConfirmDialog`）；`authored.test.tsx` 中英文各 4 条，改前 8 条全失败。
3. `/site-admin` 的 404 多出的 `x-middleware-rewrite` 不改，记入 design 风险。

本机（含上述修改）：相关 Vitest 87 个文件、3715 条通过；`make e2e`（`admin-hidden`、`blog-admin`、`post-quality`、`post-images`）39 过、4 跳过；类型检查、eslint、prettier、`openspec validate --strict` 通过。这些修改的整套 `make check`、`make e2e` 看 GitHub。

## 最后一轮（2027-01-02，实现方）

- 补测试：正文还在排版、排版失败时「通过并发布」是禁用的，中英文各一次（`language.test.tsx`）。把 `disabled={!shown}` 改成 `disabled={false}` 时该条两种语言都失败，改回后通过。
- `RenewForAdmin` 只留地址判断，其余移到 `components/reopenForAdmin.ts`，按地址导入。
- 文章页首屏脚本（`post-quality.spec.ts`「脚本体积」，gzip，上限 153600）：main d5816895 在 GitHub 上 152231；改前（fdee9913 一线）153179；改后本机 153063。比 main d5816895 多 832。
- 另用临时脚本量「页面不存在」那页的首屏脚本（本机生产构建，main 取 50f71ef2；和上一条不是同一个页面、同一套量法，只能彼此比）：main 145622；改前 146504；拆分后 146387；把续期组件从这页拿掉 146209（只比拆分后少 178）；再把 `guestContent`、公开文字表换回 main 的 146189（少 20）。`guestContent` 的代码没有在首屏脚本里找到。
- 剩下的差别：main 把一组框架与公共模块打成一个 12007 字节的分块，本分支打成 3513 与 9081 两块，合计多 587。**为什么分块不同没有查清**。逐项叠加改动的试验没有跑（命令被本机安全检查拦下），临时构建目录已删。
- 本机：相关 Vitest 87 个文件、3715 条通过；`make e2e`（`admin-hidden`、`blog-admin`、`post-quality`）29 过、4 跳过；类型检查、eslint、prettier 通过。整套看 GitHub。
- PR 52 还没进 main：合 main 时要把 `features/blog-admin/messages.ts` 与 `entryMessages.ts` 加进 `apps/web/src/message-tables.test.ts` 的 `TABLES`。

## OpenSpec Verify

时间：2027-01-02 06:50 +0800。对象：418ae9a9，以及合入 main 50f71ef2 后的 cf1a9160。新上下文：是（复查者没参与实现）。先在 5ca39b78 上把上一次复查没有实际试过的几条试完，再核对 5ca39b78 到 418ae9a9 的全部改动。这段改动里，`proxy.ts` 和后端的运行代码没有变，所以在 5ca39b78 上试过的身份、审核、下线与恢复的结论仍然有效。

结论：**CRITICAL 0、WARNING 0、SUGGESTION 2。可以归档。**

| 维度 | 结果 |
|---|---|
| 完整性 | 任务 16/16；增量规格的 ADDED 与 MODIFIED 都有实现 |
| 正确性 | 审核、下线、恢复在接口与浏览器里实际试过；没有发现和场景不符的 |
| 一致性 | 符合 design 的决定；接受的三处见下 |

### 之前提出的问题

| 问题 | 结果 |
|---|---|
| C1 文章页首屏脚本超上限 | 已改。153063 字节、9 个文件，上限 153600；GitHub 与本机（合入 main 后）量到的相同 |
| C2 任务 4.3 | 已完成。418ae9a9 的 GitHub 四项检查全部通过 |
| W1 两种语言没有都测到 | 已改。字表里每一句，中英文都在页面上断言过 |
| W2 卡片没有上下留白 | 已改。浏览器量到两张卡片 16px；折叠的那张上下由行高留出 |
| W3 `/write` 带上整个后台 | 已改。没登录、别的作者、站长打开 `/write`，下载的脚本里都没有后台页面的句子 |
| W4 下线失败不通知读屏 | 已改。有 `role="alert"` |
| 第二轮 1：别的窗口已经处理，却说「没有发布」 | 已改。两个窗口先后通过、通过后退回、回音丢了，中英文各试一遍，都说「已经不在等待审核了」，并给「全部文章」的链接 |
| 第二轮 2：标题里的方向字符打乱确认框 | 已改。用带 U+202E 的标题试过，通过和下线的确认框里只有标题自己受影响 |
| 第二轮 3：`/site-admin` 开头的 404 多一个响应头 | 不改，接受（见下） |
| 第二轮 4：正文显示之前不能通过，没有测试 | 已补。改坏后测试失败 |

### 接受的三处

- 没登录的人请求后台接口得到 401，不是 404（design D15）：协调者接受，2027-01-02。
- 直接请求 `/site-admin` 开头的地址，404 比别的不存在地址多一个 `x-middleware-rewrite` 响应头；正文一样，没有内容泄露，也没有身份能绕过去：协调者接受，2027-01-02。
- 文章页首屏脚本 153063 字节，比 main d5816895 多 832 字节，原因没有全部查清：协调者接受，2027-01-02。上限不放宽。

### SUGGESTION

- S1 首屏脚本离上限只剩 537 字节，以后给公开页面加代码，很容易再超。处理：记录，不在这里改。
- S2 引用或列表套很多层时，审核页会横向滚动。公开的文章页也一样，本次没有改正文样式。处理：协调者决定不在这里改。

### 实际试过的

- **别人看不出有后台**（5ca39b78；418ae9a9 的构建上又跑一遍，结果相同）：没登录、读者、作者、停用的作者、站长登录过期、伪造令牌、给别的服务用的站长令牌，配上各种地址写法、请求方法和伪造的框架请求头。没有一种进得去，也没有后台内容。`/write/admin` 一组地址，去掉页面里回显的地址和每次都变的编号后，与不存在的地址一致；`date`、`etag`、`content-length` 没有比。站长没过两步验证时得到页面外壳，接口回 403。
- **通过的就是看到的那一版**（5ca39b78）：撤回、改后重交、退出、注销、移出名单、换图，旧的那次都不能再通过。七种同时到达各试 8 或 12 轮，每次只有一种结果，没看过的内容从没公开。
- **投稿攻击审核页**（5ca39b78）：三份恶意投稿，Chromium 与 WebKit，320 与 1280 宽。没有脚本运行，没有向外站发请求，真按钮没有被盖住。
- **下线与恢复**（5ca39b78）：自己的、别人的、匿名的、等待审核的、已下线的都试了。公开的列表、搜索、订阅、站点地图、作者页、文章页与图片都清掉；恢复的是下线前那一版。日志里没有标题、笔名、原因和账号。
- **中文、英文各走一遍**（418ae9a9，生产构建，320 宽）：待审核、审核页、退回、通过、已不在等待、全部文章、下线。英文页面里除了作者写的字，没有中文。

### 改坏试验

- 5ca39b78：网页 11 处、接口 12 处，在副本里改。22 处有测试失败，包括派工点名的五种：放行所有人、不核对版本、下线不清公开出口、外站图片放过一处、去掉来源检查。没被发现的 1 处是「正文显示之前就能通过」，已补测试。
- 418ae9a9：和改动有关的 12 处，全部有测试失败。

### 检查

- GitHub，418ae9a9：`make check` 后端 2813 条、网页 102 个文件 4022 条；`make e2e` 760 过、10 跳过；security、sdd-check 通过。
- 本机，合入 main 后：生产构建、类型检查通过；相关目录的 eslint 通过；相关 Vitest 87 个文件、3776 条通过。整套以归档提交在 GitHub 上的结果为准。

### 没有验证的

真手机、真实的登录服务、线上环境、Firefox。没有在本机跑整套端到端。

## Baseline Compliance

| 基线 | 结果 |
|---|---|
| prod：未通过审核的内容不公开；站长看不到没提交的草稿 | 符合，实际试过 |
| prod BR-13、AC-7：中英文都有 | 符合，两种语言各走一遍 |
| arch：只有 `/api/v1/admin/` 与 `/api/v1/me/` 读登录 Cookie；写请求核对来源；站长要两步验证 | 符合 |
| arch：日志不含令牌与作者内容 | 符合，有测试，也搜过 DEBUG 日志 |
| arch：没有新依赖、没有数据库迁移 | 符合 |
| design.md §7：错误通知读屏、按钮高度、320px 不横向滚动 | 符合；很深的嵌套例外，见 S2 |

没有 design 里没写明的偏离。

## Human Acceptance

未做。

**主人的原话**（说明要什么、同意往下做，不是验收）：
- 2027-01-01：「他们写完只能等待我审核之后才能发布。可能要做一个只针对我有的界面，相当于博客后台吧」
- 2027-01-01：「只是发布必须经过我的审核才能让其他人看到」
- 2027-01-02：「有什么事情你们就先按照你们自己的推荐往下做，要快一点！能并行的就并行！晚上不要等我，自己合并，部署，归档，清理。」

可以在手机上这样试：
1. 登录后打开写作页，点「博客后台」。没有别人的投稿时，「待审核」是空的。
2. 有投稿时点「审核」，看正文、图片和「正文原文」。
3. 点「退回」并写原因，用作者的账号看得到原因。
4. 作者重新提交后点「通过并发布」，不登录也能打开文章。
5. 在「全部文章」里下线它，确认文章和图片都打不开。
6. 右上角切到 English，再看一遍这几页。
7. 退出登录，打开 `/write/admin`，看到的是普通的「页面不存在」。
