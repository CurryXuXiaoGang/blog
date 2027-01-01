# Design

## Context

主人的原话与「样图」指什么，见 `openspec/changes/add-home-categories/design.md` 的 Context（归档后在 archive 下的同名目录）。只有那几句和样图记「人确认」。这句不包括合并上线，也不包括打开任何开关。

前置：`add-home-categories` 已合入并归档（本 change 的 MODIFIED 以它的规格为底）。

现状（2027-01-02 对照 `origin/main` 63ec394a 核对）：
- 投稿与审核（`add-post-review`）已合入。公开列表仍只读已发布的那一版，等待审核或被退回的改动不进列表；`/me` 没有变。线上受邀名单是空的，实际在写的只有站长；`add-open-writing` 打开后登录的人都能写。
- 作者资料开关线上已开（PR 45）。阅读量开关由 `update-enable-view-count` 打开中。点赞收藏关着，要等 `update-reaction-requests`（点赞收藏的网址里不写文章）先上线。
- PR 45 给主规格加了「作者名字的对齐与点击范围」，本 change 的列表版式要继续满足它（D13）。

## Goals / Non-Goals

**Goals:** 列表一次带齐标签和数字；开关怎么组合都不留空、不写假的 0。
**Non-Goals:** 不改搜索结果、相关文章、订阅源。

## Decisions

- **D1 列表接口的条目用新的 `PostListItem(PostSummary)`，多 `tags`、`views: int | null`、`likes: int | null`；开关关着给 null** —— 备选：加进 `PostSummary`（详情也会变，那是 `add-article-rail` 的事） —— Agent 自定 —— arch.md §3。
- **D2 在列表那一条 SQL 里用两个标量子查询带出数字，结果行用具名列，不再是三元组** —— 备选：拿到 id 再查两次；`PostViewCount` 连表加点赞分组（会先把全站点赞数一遍） —— 实测见下 —— Agent 自定 —— arch.md §6。开关关着时不带这个子查询。
- **D3 `content/repositories.py` 直接引 `interactions.models`** —— 备选：经 `interactions.repositories` —— `interactions` 的 service 已引 `content.services`，反向引 service 会成环；模型只依赖 core —— Agent 自定 —— arch.md §3。
- **D4 列表不写日期和阅读时长；归档页写日期** —— 样图与主人的参考图都没有；归档按月看，日期有用 —— 人确认（样图），归档保留：Agent 自定。
- **D5 数字在服务器写进 HTML** —— 备选：浏览器再取（会跳、每篇一个请求） —— 列表页本来每次都问服务器 —— Agent 自定。
- **D6 写法：不到 1000 照写；不到 1 万一位小数加 k；再大整数 k；100 万起一位小数加 m；都向下取，`.0` 不写** —— 向下取就不会把 999,999 写成 1000k —— 样图的 1.2k：人确认；边界 Agent 自定。
- **D7 列表里的作者名与标签静止时不带下划线，悬停与键盘聚焦时出现；作者名用 `fg-2`，标签用 `muted` 字加 `surface-warm` 底** —— 备选：照 site-shell 现有规定带下划线 —— 它们在信息行里，不混在句子中；标签靠底色认得出 —— 人确认（样图） —— 对比度：作者名在卡片色上 6.33（浅）、11.93（深），标签按 docs/baseline/design.md §2.4 最差 4.53、4.78。同分支改基线 §5「链接」一行。
- **D8 新文字放 `features/post-listing` 自己的文件** —— 公共文字表随文章页下载 —— Agent 自定 —— arch.md §6。
- **D10 信息行：署名、日期（只在归档页）、阅读量、点赞数靠左，标签靠右；放不下时标签整组换到下一行；用间距分开，不写「·」；标签是一组普通链接，不做嵌套列表** —— 列表套列表，读屏会多读一层 —— 次序与靠右：人确认（样图），其余 Agent 自定。
- **D11 1024px 以下署名与标签用真实的 44×44 盒子，不用全局的 `tap-target`** —— 换行以后，看不见的点击区会互相压住 —— Agent 自定 —— docs/baseline/design.md §7。
- **D13 署名排在信息行第一个，文字左边与标题对齐；1024px 以下的 44×44 盒子里文字靠左，不居中** —— 主规格 author-profile「作者名字的对齐与点击范围」（PR 45）要求相差不超过 1px、一字笔名也点得到 44px —— Agent 自定。
- **D12 短写法放 `lib/count.ts`** —— 文章页以后也用 —— Agent 自定。
- **D9 列表的 ETag 随数字变** —— 有人读过一篇，下一次请求就不是 304 —— 正文约 5 KB，接受 —— Agent 自定。

**实施中的决定（Task 1、Task 2，2027-01-02）**

- **D14 `test_review_privacy.py` 取 `before` 之前只对文字用例多发一次记阅读的请求，不把整套页面多看一遍** —— 整看一遍会让读者导出超过每小时次数上限（429）；逐字节比法不变 —— Agent 自定。
- **D15 `PostList.tsx` 在 Task 1 就把类型换成 `PostListItem`** —— 生成的客户端不再有 `PostSummary`，不换类型检查不过；只改类型 —— Agent 自定。
- **D16 `ItemStats` 不加外层元素；眼睛与拇指图标的线条、边长 1.3em、线宽 1.8 照样图，图标与数字的间距取最接近样图的令牌 `--space-1`；文字由 `listingText(lang, key, n)` 给出** —— 规划没写到这一层；图标还没接进页面、没在浏览器里看过 —— Agent 自定。

**实施中的决定（Task 3、Task 4，2027-01-02）**

- **D17 「已注销的作者」用署名位置的字色 `fg-2`，不再是 `muted`** —— 它占的是署名的位置；规划没写 —— Agent 自定。
- **D18 标签的底色画在链接里面的一个 `span` 上，只有一行字高；1024px 以下链接本身仍是 44×44 的直角盒子，标签靠右** —— 底色跟着 44×44 的盒子时，手机上是一个大方块，和样图差得最明显；备选：标签缩小、点击范围用看不见的伪元素（换行后会互相压住，D11） —— Agent 自定，照样图 —— docs/baseline/design.md §7。
- **D19 开关关着的页面层用例只重建本套 e2e 栈的 `api` 容器来关开关，跑完恢复** —— `scripts/e2e.sh` 写死全开，不改脚本 —— Agent 自定。
- **D20 浏览器用例不在本机跑，交给 GitHub；截图用自己起的站点加假数据服务** —— 协调者的补充 —— arch.md §2。

**和样图不一样的六处（协调者认可，2027-01-02；不是主人批准）：** 手机上信息行比样图高（44×44 的点击范围）；手机上短笔名后面空得多（同一原因）；320px 时两个标签放不下，整组换行靠右；摘要用次级文字色，比样图深；标签圆角与信息行 13px 取最接近的令牌；排行榜、最热、喜欢、小图属于后续 change。

**实测（2027-01-01，PostgreSQL 16 容器，热缓存，200 位作者、5000 篇、10 万个赞，5 次）：** 第 1 页带两个数字 0.47 到 0.77 毫秒。

**三个开关**

| 关着的 | 列表每项 |
|---|---|
| 作者资料 | 没有名字 |
| 阅读量 | 没有眼睛和数字 |
| 点赞收藏 | 没有拇指和数字 |
| 三个都关 | 只有标题、摘要、标签；保留匿名的文章仍写「已注销的作者」 |

**多公开了什么（curryxu主页 2027-01-01 已对照：现有政策盖得住，不用补）：** 每篇已发布文章的阅读量和点赞数，原来在文章页公开，现在列表页和 `GET /api/v1/posts` 也有，curryxu.com 能跨站读到。没有新收集，没有读者身份，没有收藏数。

**curryxu.com 首页也读文章列表接口（curryxu主页 2027-01-01 核实）：** 多出来的字段它会忽略，也不显示图片。下面这些 MUST NOT 改名或去掉：`items`，每篇的 `title`、`summary`、`url`、`publishedAt`、`language`、`author.handle`，参数 `language`、`page_size`、`author`；不带排序参数时，顺序保持按首次发布时间从新到旧。

**与别的分支：** `feature/add-write-entry`（PR 46）也改 site-shell「链接可辨识」，2027-01-02 已合入归档（main d5816895），它的「写文章」例外与场景已抄进本 change 的版本，两个例外都留。`authors.spec.ts` 里量首页列表名字对齐与点击范围的用例（PR 45）保留，照新版式跑过。

## 分批与撞车（六个后续 change 的总表）

第一步 `add-home-categories` 不在这六个里，它合入归档以后本 change 才开工。`add-write-entry`（PR 46）、`update-page-descriptions`（PR 49）已合入；`update-reaction-requests` 必须在 `add-article-rail` 开工前上线。

| 批次 | change | 依赖 | 能否并行 |
|---|---|---|---|
| 1 | `add-list-details` | `add-home-categories` | 单独做，后面三个都要它 |
| 2 | `add-post-rankings` | 批次 1 | 批次 2 的三个可以并行 |
| 2 | `add-post-covers` | 批次 1 | 同上 |
| 2 | `add-article-rail` | 批次 1、`update-reaction-requests` | 同上 |
| 3 | `add-article-sidebar` | `add-article-rail` | 单独做 |
| 4 | `add-author-follows` | 批次 2 的三个、批次 3 | 最后做；合并和打开开关分开 |

归档按批次顺序做；同一批里后归档的一方按最新主规格重写自己的 MODIFIED。

| 会撞的文件 | 谁会改 | 怎么处理 |
|---|---|---|
| `features/post-listing/PostList.tsx`、`.module.css` | 本 change、covers | 后合的一方两边都留 |
| `ListingLayout.tsx`、`CategoryNav.tsx`、`categoryLabels.ts`、`HomeLayout.module.css` | 第一步、PR 46、rankings、follows | 以第一步为底；「写文章」保留在标题行 |
| `app/page.tsx`、`app/tags/page.tsx` 及测试 | 第一步、PR 46、PR 49、rankings、follows | 说明文字用 PR 49 的 `pageDescription` |
| `api/app/content/{repositories,services,schemas,routers}.py` | 本 change、rankings、covers、rail、follows | 逐处合并 |
| `api/openapi.json`、`web/src/lib/api-client/` | 除纯样式外都改 | 不手工合并，合并后重新生成 |
| `features/post-reading/{Article,ArticleView}.tsx`、`post.module.css` | rail、sidebar、follows | 按批次顺序 |
| `features/post-reactions/` | `update-reaction-requests`、rail、follows | rail 在它之后开工 |
| `eslint.config.mjs` 忽略名单 | 第一步、category-picker、PR 49、本 change、rankings、follows | 名单取并集 |
| `e2e/post-listing.spec.ts` 里数 Tab 的两处 | 第一步、PR 46、rankings、follows | 以合并后的实际次数为准 |
| `docs/baseline/design.md` §5、`prod.md` §3 | 第一步、PR 46、open-writing、本组多个 | 逐行合并；本 change 只改 §5「文章卡片」「链接」两行 |
| `tests/integration/test_author_public_fields.py`（每个公开接口的字段全集） | 本 change、rail、sidebar、follows | 各加自己的字段，不放宽成「至少有」 |
| `tests/integration/test_review_privacy.py`（没通过的内容不公开，逐字节比） | `update-reaction-requests`、本 change、covers、follows | 各改自己的出口，比法不变 |
| 主规格 post-listing「首页作者列表」 | 第一步删掉它，`add-open-writing` 改它 | 第一步归档后，open-writing 去掉那一条 |
| 主规格 site-shell「链接可辨识」 | PR 46（已归档）、本 change | 已按 PR 46 归档后的版本重写 |
| 主规格 post-listing「公开文章列表接口」 | 本 change、covers | covers 在本 change 归档后归档 |
| 主规格 site-language「英文界面的文字」 | 第一步、本 change、sidebar | 按批次顺序，后归档的重写 |
| 主规格 taxonomy「分类导航」 | 第一步、rankings | rankings 以第一步归档后的为底 |
| 主规格 integration-curryxu | `add-open-writing`、follows | 后归档的重写 |
| 数据库迁移号 | `add-open-writing`、follows | 接在合并时 main 最后一个后面 |

## 单独上线

| 情形 | 结果 |
|---|---|
| 开关组合 | 见上表「三个开关」，任一组合都不留空 |
| 后端先换 | 旧网页忽略多出的字段 |
| 网页先换 | 缺的字段按 null，不显示数字和标签 |
| 回滚 | 换回旧镜像即可，无迁移 |

本 change 不新增收集的个人数据。

**中英文文字（BR-13）**

| 中文 | 英文 |
|---|---|
| 阅读 1,204（读屏） | 1,204 views；1 view |
| 点赞 46（读屏） | 46 likes；1 like |

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2、§5 | 后端连真实 PostgreSQL；全量由 PR 的 CI 跑 | 否 |
| arch.md §3 分层、接口 | SQL 只在 repositories；只加字段；重新生成客户端 | 否 |
| arch.md §6 | 见实测；文章页首屏脚本不变大 | 否 |
| docs/baseline/design.md §5 文章卡片 | 「发布日期」改为归档页才有，同分支改基线这一行 | 基线在本分支同改（样图） |
| docs/baseline/design.md §7、§8 | 图标 `aria-hidden`，读屏文字另给；44×44；320px | 否 |
| prod.md BR-1 / AC-1 | 只查已发布，数字不给草稿与下线文章 | 否 |
| prod.md BR-7 | 只有合计 | 否 |
| prod.md AC-6 | 空状态与读取失败沿用 | 否 |
| prod.md AC-2 至 AC-5 | 无登录、外部服务、成本、个人数据 | 不适用 |
| prod.md BR-13 / AC-7| 「中文界面」与「英文界面」各一条；「手机与无障碍」在 320px 走中英文 | 否 |

## Risks / Trade-offs

- [点赞收藏打开以前，列表没有点赞数] → 作者资料已开，阅读量正在打开，打开后自动补上。

## Migration Plan

无迁移。接口只加字段；网页比后端先换上时，缺的字段按 null 处理。

## Test Strategy

| Scenario | 层 |
|---|---|
| 标签与数字、开关关着、一次查出 | 后端集成（数语句条数） |
| 大数字的写法 | Vitest |
| 都开着、都关着、真的是 0、归档有日期 | Vitest：PostList 与各页面 |
| 中文界面、英文界面、手机与无障碍、链接可辨识、初始 HTML 里有数字 | Playwright + axe |

## Open Questions

无。

## 规划评审

2027-01-01 由没参与的新上下文只读评审一轮，后端与网页各一份，三个列表 change 一起看。必须改 1 条没有采纳：说 ETag 不随数字变，核对代码，它是对整个响应正文算的。下划线照协调者的决定改成样图那样。

2027-01-02 收进 `CurryXuXiaoGang/plan-home-next` 的复查（`9bfdf54d`）：标签靠右、作者名对齐、开工对齐、分批与撞车表、中英文场景。没收的：指向 `privacy.md` 的两处（没有这个文件）；「英文界面上没有中文」改成只看列表（页眉有「中文」按钮）。另补两个会失败而没点名的后端测试。

这次的改动由没参与的新上下文评审一轮：必须改 2 条（长笔名换行、200% 字号没有场景）、应该改 2 条（英文场景的前置、撞车表写明哪两行），都已改。
