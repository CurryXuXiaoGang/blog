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
