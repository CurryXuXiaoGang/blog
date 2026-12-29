# Verification: add-account-entry

## Task 1 实施前核对（2026-12-29）

结论：可以开工。

| 核对项 | 结果 |
|---|---|
| G1 批准提交 | 69b5b6c `docs(spec): approve add-account-entry`（owner e2653） |
| 前置 change | `update-site-nav` 已归档并在 origin/main。origin/main 还没有 `add-english-ui`，按协调者要求普通合并本地 `feature/add-english-ui`（6d268e7），合并提交 4e0558d；它进 main 后要再合一次。`git merge-base --is-ancestor origin/main HEAD` 退出码 0 |
| 实际代码 | `SiteNav` 不再以路径作 `key`，菜单由 `useDisclosure` 在路径变化时收起；账号项在 `nav.ts`，键 `account`；`lib/i18n` 有 `Lang`、`LANG_COOKIE`、`useI18n()`、`LanguageProvider initialLang`、`messages.ts`；`DocumentTitle` 已监看标题；`ReloadOnNewQuery` 让「页面不存在」页在查询串变化时整页重载；`lib/login.ts` 已有 `loginUrl` |
| `openspec validate add-account-entry --strict` | 改前报 site-shell 丢场景「已登录时名称不变」；另按场景名比对 `add-english-ui` 的 delta，发现「在打不开的分页地址点「博客」」缺失、「没点过就不记」被改名。补齐后 valid；仅剩一条提示 `site-language: target spec does not exist`，因为 `add-english-ui` 尚未归档 |
| 线上接口与政策 | 本机连不上 curryxu.com，plan 的三条 curl **没有运行**，以协调者给的结论代替（见下） |
| `add-image-upload` | 未合入 origin/main |
| 基线变化（af21331..HEAD） | `docs/baseline/design.md`、`prod.md`，来自前置 change，属预期；`arch.md`、`sdd-standard.md` 无变化 |

2026-12-30 补：`add-english-ui` 经 PR 13 进 main（47f0717）后，普通合并 origin/main，合并提交 d9c30a9；一处冲突在 `e2e/header.spec.ts`，用 main 更严的间距断言（相隔 28±1px），名称改「登录」。MODIFIED 按最新主规格逐条比对，只删掉已挪走的那一场景；`openspec validate add-account-entry --strict` 通过，归档提示已消失。

协调者给的结论（主页那边来信转述的线上读数，本会话未自行验证）：
- 两个接口与隐私政策 V3.4 于 2026-12-29 22:11（北京时间）上线。
- `GET /api/auth/signed-in` 没登录时 200、`{"signedIn":false,"language":null}`；来源为 https://blog.curryxu.com 时带跨域头与凭证许可，别的来源没有。
- `POST /api/auth/language` 对博客的预检 204，没登录时 401 且带跨域头。
- `/api/legal/privacy` 的 version 是 2026-12-29，与 V3.3 相同，只能靠正文里的「V3.4」与 `blog_lang` 分辨。

约定：curryxu 仓库 main 的 `docs/contracts/login.md` 第 7 版（用 `gh` 只读）。

## 隐私政策逐句核对

原文：协调者提供的线上 V3.4 中英文页面（日期处是占位符）。

| 政策里的话 | 本 change 的做法 | 结论 |
|---|---|---|
| `blog_lang` 不用于登录，只发给 blog.curryxu.com，网页脚本可读写 | 不设 `Domain`，页面脚本读写 | 一致 |
| 值为 zh 或 en，可带 account、unsaved 标记；无标记是在博客点选的，account 是账号里的，unsaved 是登录后点选、还没存进账号的 | design D10a、D10e；保存途中记 unsaved，成功后改 account | 一致 |
| 关掉浏览器删除，有的浏览器恢复标签页时一并恢复 | 会话 Cookie，不写 `Max-Age`、`Expires` | 一致 |
| 页面发现没有登录时删带标记的内容；已登录但账号没有语言时删带 account 的内容 | D10a 的表。「发现」指询问 signed-in 得到的答复；保存接口返回 401 时本页不删，下次载入问到未登录才删（已批准场景「会话已失效」） | 一致（按此理解；已向协调者列出） |
| cx_refresh 在博客页面询问是否已登录、保存界面语言时带上 | 两个请求都带凭证 | 一致 |
| 打开博客页面时询问是否已登录和账号语言，用来决定显示「登录」还是「账号」、用哪种语言 | 整页载入与后退缓存恢复时问；写作页固定中文 | 一致 |
| 不保存「是否已登录」，不发给博客服务器 | 只在内存 | 一致 |
| 账号语言记进 `blog_lang`，博客服务器能看到语言和标记 | 一致 | 一致 |
| 登录后在博客切换语言会保存到账号 | 只有点按钮且已登录时 POST | 一致 |
| 看文章时博客不读 cx_access | 现有行为，本 change 不改后端 | 一致 |
| 主要变化：用一个 Cookie 记语言，询问是否已登录 | 只有 `blog_lang` | 一致 |

另注：政策第一条第（二）项有一句通用的「网页还会用浏览器本地存储记住界面语言等偏好」；博客不用本地存储，做得比政策说的少。

## Implementation Evidence

时间 2026-12-30（北京时间）。代码与测试的提交号 6134705（之后只有本文件与 tasks.md）。

### 命令与结果

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` | 退出码 0：ruff 通过；mypy 78 个源文件无问题；后端 375 passed；前端 48 个文件 1000 passed；两个镜像构建成功；部署检查在内 |
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e` | 退出码 0：437 passed、10 skipped（只在截图时运行的用例），无失败、无重试 |
| `openspec validate add-account-entry --strict` | valid |
| 文章页首屏脚本（`post-quality` 输出） | 146038 字节（gzip，8 个文件），上限 153600；main（add-english-ui 归档记录 248a41e）144333，多 1705 |

类型检查、lint、构建都含在 `make check` 里。

### 跑重命令时出过的事

- 2026-12-30 零点锁文件被系统清理后重建，本 change 00:02 那次 e2e 与 add-image-upload 的 e2e 撞在一起：对方那次的容器、卷、网络被本次重建并删掉，对方需要重跑（已告知协调者）。本 change 00:02（端口被占，没跑用例）与 00:04（1 failed、35 passed，落在作废时段）两次不算数。之后按 touch、ps、lockf 三步。
- Task 8 第一次跑时 `write-access.spec.ts` 3 条旧用例失败：页眉按规格在写作页多了「登录」。当时经派发本实施会话的 worker 会话同意（没有先问协调者），协调者认可（2026-12-30）：改为查页眉以外的链接，并另外断言页眉链接的个数与地址，原有断言不删不改。

### 先失败后通过

| 部分 | 失败证据 | 通过 |
|---|---|---|
| 询问与保存请求（eca6f6c） | 模块不存在 | 单元 17 |
| 假登录服务（8bffe4a） | e2e 404 | header、write-access 36 |
| 语言记录（5ba7ea1、abddae6、3bcb3e9） | 47 failed；评审两处各 2 failed | i18n 76 |
| 账号状态上下文（c3fe0e0） | 空壳实现下 23 failed | 前端 979 |
| 页眉（0d8b091、da49d10） | 旧页眉下 e2e 19 failed；离开确认与「不向外发请求」改坏后失败 | 114、69 |
| 账号语言端到端（acfb708、be2fe2e） | 一次即过，15 条逐条改坏后失败 | 50 |
| 慢、不通、不外传（d3e782e、121c45d、f3d0b99） | 一次即过，改坏后失败；「没有第三方请求」与 blog_lang 属性两条断言没单独改坏 | 177 passed、6 skipped |
| 位置、窄屏、无障碍（e9a26f9） | 一次即过，改坏样式后 16 条失败；不重叠断言没单独改坏 | 89 passed、4 skipped；Linux 浏览器镜像里位置用例 18 passed |
| 评审小项（7491254、6a5c53c） | 组件与浏览器用例先失败；超时信号改坏后失败 | 49 |
| 评审三项决定（e634fe3、0db2c66） | 单元与组件 10 failed；e2e 6 failed（其中 4 条靠临时改坏） | 111；失败保存用例里「不发保存请求」一句没单独见红 |

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 一次整页载入只问一次、从后退缓存回来（含答复很慢）、答复形状不对 | `signedIn.test.ts`、`AccountEntryProvider.test.tsx`、`e2e/account.spec.ts` |
| 答复之前、超时后又收到答复、服务不通、关闭脚本 | `e2e/header.spec.ts`、`e2e/account.spec.ts`、组件测试（假时钟） |
| 登录状态不保存不回传（两条） | `e2e/account.spec.ts` |
| 账号链接四条（首页、404、已登录、站内换页后点登录） | `AccountLink.test.tsx`、`e2e/header.spec.ts` |
| 公开页面不依赖登录状态、只在写作接口读取 Cookie | `e2e/public-pages.spec.ts`、`e2e/admin-api.spec.ts`（未改） |
| site-language 账号语言、退出后忘掉、点过的语言记到账号 | `lang.test.ts`、`LanguageProvider.test.tsx`、`e2e/account.spec.ts` |
| site-language 决定顺序、记录保留、目标语言、中英文字 | `lang.test.ts`、`e2e/language.spec.ts` |
| site-shell 顺序与地址、占同样位置、手机菜单、窄屏 | `e2e/header.spec.ts`、`e2e/site-shell.spec.ts`、`e2e/language.spec.ts` |

### 基线自检（design.md 的 Baseline Compliance 表）

- 偏离项只有 arch.md §7 账号一条，已批准（D13、e2653），基线已改（2702ad1）。
- 依赖清单、`apps/api`、`deploy/`、`.github`、Makefile、compose、`next.config.ts`、Playwright 配置相对 main 没有改动。
- 新代码没有 localStorage、sessionStorage、console 调用；页眉样式没有写死色值。
- 分层、令牌守卫、类型由 `make check` 覆盖；320px、axe、脚本体积由 `make e2e` 覆盖。

### 没有验证的

线上登录服务与政策文字（本机连不上，用协调者给的结论）；真实的后退缓存（用例手动派发事件）；Safari；Linux 上的整套 e2e（只在浏览器镜像里跑过位置用例）。

协调者认可，2026-12-30：上面 `write-access.spec.ts` 3 条旧用例的改法、design D15–D18、两个词靠左对齐、其余测试写法。

## OpenSpec Verify

时间 2026-12-30（北京时间）。代码与测试的提交号 70fe654。新上下文（没有参与实施）。origin/main = 47f0717，是 HEAD 的祖先。

核对前按协调者 2026-12-30 的决定改了两处：70d1d63（site-language「点过的语言记到账号」写明进后退缓存的例外，design D22）、70fe654（「很快点两次就离开」写成用例；几行内修不了而不违反 D19、D20，记入 design 风险。这个时序在整页换页时就会发生，不只后退缓存）。

| 维度 | 结果 |
|---|---|
| Completeness | 14/14 任务；三份增量的需求都有实现 |
| Correctness | 场景有测试覆盖，一条场景少断言一句（S1）；MODIFIED 按原文比对，无丢场景 |
| Coherence | 实现按 D1–D22；主规格有一处增量没改到（W2） |

CRITICAL 1 条，WARNING 3 条，SUGGESTION 2 条。处理结论是协调者定的（2026-12-30），不是 owner 批准。

| 编号 | 问题 | 处理结论 |
|---|---|---|
| C1 | 政策两句在窄时序下不成立：「登录后在博客切换语言，会保存到您的账号」——答复到达前点、随即换页，或很快点两次就离开，这次点击不进账号；「带 account 标记的，是您账号里的语言」——后一种时序里记录 `zh.account` 而账号是 en，下次打开自动改正。其余各句对得上 | CRITICAL。接受，不改代码和政策；看过以后判定不挡合并，理由见表下。「答复到达前点了就换页」补了端到端用例钉住 |
| W1 | 两种窄时序会把上一个人点的语言写进下一个人的账号：同一页连点两下、第一次保存没回来时别的标签页换了人，排队的第二次带新人的登录发出（`lib/account/signedIn.ts:34-39`，实测账号 B 被写入 zh）；答复到达前点了语言、答复回来前换了人（`lib/i18n/LanguageProvider.tsx:116`，实测 B 被写入 en）。都要在几秒内换人登录且页面不换页 | 接受。条件、后果和不用几种缓解的理由记入 design 风险 |
| W2 | 主规格 `openspec/specs/site-shell/spec.md`「下载下拉」场景「Esc、点别处与移开焦点」仍写「Tab 把焦点移到「账号」」，没登录时是「登录」；增量没有改这条需求，归档后主规格与实现、用例（`e2e/header.spec.ts:155`）不一致 | 已改：增量加 MODIFIED「下载下拉」，只改这个词并写明没登录 |
| W3 | 增量 `specs/site-shell/spec.md`「手机页眉的菜单」场景「展开后的顺序与分组」删掉了原文「，地址与宽屏相同」，归档后主规格少一条要求 | 已改：加回「，地址与宽屏相同」 |
| S1 | 场景「一次整页载入只问一次」的「没有续期请求」没有断言（`e2e/account.spec.ts:96-131`） | 已补断言（续期次数为 0）；临时让页面多发一次续期，用例失败 |
| S2 | 没有带 `?next=` 参数网址的单元或组件用例：改坏成优先用网址里的 `next`，197 条全过（`components/AccountLink.test.tsx`）。浏览器实测现行为正确 | 已补用例；改坏成优先用网址里的 `next`，用例失败 |

C1 不挡合并的理由（协调者，2026-12-30）：
- 这几种时序里，只会少存一次，或者留一份马上会过期的副本。不会多存，也不会存到政策没写的地方。
- `zh.account` 写下的那一刻，登录服务答的就是 zh。这和「在主页改了语言，博客下次打开才跟上」是同一种情况，下次打开自动改正。
- 点击没存上，和断网、403 没存上的结果一样。

两条时序都有端到端用例（`e2e/account.spec.ts`），写明是已知的缺口。

### 实测（生产构建，探针用完即删，不入库）

网页前加一个去掉 `Cache-Control` 的本地代理，登录服务换成自写的双账号假服务（按账号记录每次写入），浏览器打开后退缓存（`pageshow.persisted` 为 true）。

| 项 | 结果 |
|---|---|
| A 点语言、退出、B 登录：开着的标签页、刷新、后退 | 只写过 A |
| 保存没回来就换人，再刷新或换页 | 只写过 A |
| 没登录点的，登录后刷新、后退 | 没有写入 |
| 后退缓存：排队的保存；恢复后才到的保存答复 | 不发出；记录不改 |
| 连点两下不换页就换人；答复前点了就换人 | 写进 B（W1） |
| 退出后后退：`.account`、`.unsaved`、不带标记 | 前两种删掉并换回浏览器语言，第三种保留 |
| 后退回来时登录服务 503；答复慢 3 秒 | 记录和语言不变；先保持「账号」再变「登录」 |
| 慢 3 秒、断开、503、HTML、形状不对、缺跨域头 | 列表与正文照常，无弹窗和页面错误，约 1 秒内显示「登录」，记录不变 |
| 首页、文章页、404、`/?page=2` 带与不带登录 Cookie | 状态和内容逐字节相同，无 Set-Cookie |
| `next`：带外站地址的查询与锚点、`//`、`/\`、`%2F%2F`、`@`、中文、目录锚点、只改查询或锚点后鼠标、键盘、`element.click()` | 每次都等于当前本站网址 |
| 320、375、768、1280，中英，浅深色，根字号 16/24/32，答复前后、登录与否 | 页眉各项与高度一个像素不动，无横向滚动，axe 无 serious/critical，点击范围不小于 44×44，占位时链接不可见、不可聚焦 |
| 写作页手机菜单点「登录」（有没存完的内容） | 先问；取消留在原页，确认后 `next` 是写作页网址 |
| 生产镜像首页 HTML | 有 2 处 `href="https://curryxu.com/account"` |
| Linux 浏览器（`playwright:v1.66.0-noble`）跑页眉、账号、语言、版式四个文件 | 141 passed |

登录约定：对照 curryxu main 的 `docs/contracts/login.md` 第 7 版（`gh` 只读）：两个请求带凭证、只加 `Content-Type`、博客保存后不续期、401/403 不提示不重试，一致。

上线影响：`deploy/`、`.github`、`apps/api`、依赖清单、compose、Makefile、`next.config.ts` 无改动，不需要 infra、迁移、环境变量、权限。回退旧镜像时，旧版不认带标记的 `blog_lang`，按浏览器语言显示，点按钮即覆盖。

密钥与隐私：gitleaks 8.30.1 扫全部 708 次提交，无发现；分支提交邮箱全是 noreply。

### 改坏验证

单元与组件（改一处、跑、`git restore`）：不丢排队保存 2 failed；不作废点击序号 1；未登录不清标记记录 8；1 秒改 5 秒 1；`next` 只给路径 5；没登录也保存 10；答复前点击不补存 6；任一次成功都改记 5；去掉 D19 2；不校验答复形状 2；询问不带凭证 1；`next` 听网址参数 0（S2）。
端到端：进后退缓存不丢排队保存（账号 B 被写入，2 条失败）；把登录状态写进 sessionStorage（「已登录读者看一圈之后」失败）。

## Baseline Compliance

| 条款 | 结果 | 依据 |
|---|---|---|
| arch.md §4 禁止 any、超时、组件内不散落 fetch | 符合 | 请求只在 `lib/account/signedIn.ts`，各 10 秒超时；`make check` 的 tsc、eslint 通过 |
| arch.md §4 渲染路径不改全局状态、注释只写为什么 | 符合 | `saving`、`drops` 只在事件与请求里改 |
| arch.md §5 每个 Scenario 有测试 | 基本符合 | 见 S1 |
| arch.md §6 文章页首屏 JS ≤ 150 KB | 符合 | 见下「命令」 |
| arch.md §7 账号 | 偏离已批准（e2653），基线已改 | D13 |
| design.md §2 令牌 | 符合 | 页眉样式没有写死色值、字号 |
| design.md §5 页眉「登录 / 账号」、§6 失败不弹窗、§7 可访问性与 44×44 | 符合 | 见实测表 |

### 命令与结果（提交号 70fe654）

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` | 退出码 0：ruff 通过；mypy 78 个源文件无问题；后端 375 passed；前端 48 个文件 1000 passed；构建与部署检查通过 |
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e` | 退出码 0：438 passed、10 skipped（只在截图时运行），无失败、无重试；文章页首屏脚本 146038 字节（gzip，8 个文件），上限 153600 |

### 按处理结论改完之后（提交号 259633c）

只改了测试与规格、设计文字；`apps/web/src` 相对 70fe654 只多了 `AccountLink.test.tsx` 的一条用例，产品代码没动，所以整套 `make e2e` 不重跑。`e2e/account.spec.ts` 34 passed。`make check` 结果见归档前后的记录。


归档门禁的例外（2026-12-30）：门禁要求最新一次 verify 的 CRITICAL 为 0，本次记 1 条（C1）。协调者看过以后判定不挡合并，并要求照 CRITICAL 记、接着归档；这是协调者定的，不是 owner 批准。门禁其余几项符合：tasks 14/14、基线无未批准的偏离、工作区干净、已包含 origin/main（47f0717）。
