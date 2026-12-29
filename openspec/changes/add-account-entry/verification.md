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
- Task 8 第一次跑时 `write-access.spec.ts` 3 条旧用例失败：页眉按规格在写作页多了「登录」。经派发本实施会话的 worker 会话同意（它自己的判断，没有上报协调者）改为查页眉以外的链接，并另外断言页眉链接的个数与地址，原有断言不删不改。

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
