# Verification: update-guest-post-display

## Implementation Evidence

时间：2027-01-01。代码所在提交：`ef3e68a2`（起点 `804567f4`）。

### 在 `ef3e68a2` 上复跑的命令

| 命令 | 结果 |
|---|---|
| `uv run pytest`（test_feeds_api、test_post_detail_api、test_post_list_api、test_author_profiles、test_search_api、test_related_api、test_post_browsing_api、test_ownership、test_byline_join、unit/test_reasons_registered） | 255 passed |
| `pnpm --dir apps/web exec vitest run src/features/post-reading src/app/posts --maxWorkers=2` | 285 passed |
| `make e2e E2E_ARGS="e2e/post-images.spec.ts e2e/post-quality.spec.ts --reporter=list"` | 17 passed，4 skipped（只在截图时运行） |
| `make lint` | 通过（ruff、ruff format、ESLint、Prettier） |
| `make typecheck` | 通过（mypy 208 个文件、tsc） |
| `make api-contract` | PASSED |
| `openspec validate update-guest-post-display --strict` | valid |

Vitest 第一次不限并发时，当时 1 分钟负载约 700，`articleJsonLd.test.ts` 的工作进程启动超时（8 个文件 267 passed、1 error）；限制并发重跑后 9 个文件全部通过。

### 没有在本机运行

`make check`、`make test`、整套 e2e、`make build`、`make deploy-check`：任务书要求不在本机跑全量，由草稿 PR 上的检查来跑（tasks.md 3.2）。

### PR 上的整套检查

提交 `195357d3`（与 `c5521386` 只差本文件）：`check`、`make-check`、`e2e`、`security` 四项都通过，第一次就通过，没有重跑。`make-check` 里后端 2214 passed、网页 3076 passed；`e2e` 647 passed、10 skipped。3.2 据此勾选。

### 先失败后通过

| Task | 改代码前 | 改代码后 |
|---|---|---|
| 1 订阅源 | 站长「不变」测试 35 passed；加新取值后 6 failed、37 passed（别人的条目写成 curry 或 curryxu） | 45 passed |
| 2 详情接口 | 2 failed、22 passed（KeyError: guest） | 详情接口 24 passed，Vitest 202 passed。网页侧只改注释，新的网页用例没有运行期的失败阶段 |
| 3 图片与链接 | 站长整页 HTML 快照先通过；Vitest 47 failed、28 passed；e2e 里别人的文章发出 4 个外站请求 | 通过，快照没有更新过 |
| 3 锚点修正 | 3 failed、73 passed | 通过 |
| 3 大写协议与前置空格 | 记录现有行为，直接通过 | 通过 |
| 4 连表 | 「结果不变」测试先通过；`same_owner` 不存在（ImportError） | 通过 |

### 连表耗时（Task 4）

200 位作者、5000 篇已发布文章，PostgreSQL 16.16 测试容器，Apple M2 16 GB，热缓存取 5 次中位数。改前四轮，改后一轮。系统很忙：打印的 1 分钟负载改前约 190–260，改后约 390。

| 查询 | 改前（毫秒） | 改后（毫秒） | 改后连表方式 |
|---|---|---|---|
| list_published_versions | 53.5–54.1 | 23.0 | Hash Left Join |
| list_feed_entries | 1.6–1.7 | 2.0 | Nested Loop（LIMIT 20） |
| list_published 第 1 页 | 2.3–2.8 | 3.4 | Nested Loop（LIMIT 10） |
| list_published 末页 | 33.8–34.8 | 6.7 | Hash Left Join |
| list_published_addresses | 37.9–43.7 | 10.1 | Hash Left Join |
| list_published_authors | 35.7–38.2 | 4.1 | Hash Right Join |
| find_author | 1.9–2.3 | 2.3 | Hash Right Join |

两个带小 LIMIT 的查询仍是嵌套循环，中位数比改前高 0.3–0.6 毫秒；推测是负载，没有证实。三条 D5 关心的查询都低于 50 毫秒。

`list_published_versions` 的执行计划：

- 改前：`Nested Loop Left Join`，`Join Filter: (NOT (posts.user_id IS DISTINCT FROM author_profiles.user_id))`，`Rows Removed by Join Filter: 995250`；数据库执行时间四轮 40.5–61.1 毫秒。
- 改后：`Hash Left Join`，`Hash Cond: (COALESCE(posts.user_id, '') = COALESCE(author_profiles.user_id, ''))`，原条件作 `Join Filter`；数据库执行时间 4.3 毫秒。

### 首屏脚本体积

文章页脚本（gzip）：改前 152210 字节、8 个文件；改后 152210 字节、8 个文件。上限 153600，未改。

### Scenario → 测试

| Requirement / Scenario | 测试 |
|---|---|
| feeds 订阅源内容：条目字段、上限 20 篇、改地址、别的作者、没有资料、开关关闭、笔名含标记字符、改笔名后 | `test_feeds_api.py` 同名的 `test_订阅源内容__*` |
| feeds 订阅源内容：匿名文章的条目、站长不变 | `test_订阅源内容__作者名`、`test_订阅源内容__站长的条目不变` |
| 公开文章详情接口：读取与缓存、下线后、详情带署名 | `test_post_detail_api.py` 同名用例 |
| 公开文章详情接口：别人的文章带标记 | `test_公开文章详情接口__别人的文章带标记`、`__站长的响应不变` |
| 文章结构化数据：七个 Scenario | `articleJsonLd.test.ts`、`test_文章结构化数据__*` |
| 别人文章里的外部图片：外部图片、各种写法 | `guestContent.test.tsx`；e2e `post-images.spec.ts`「各种写法」（同样正文归站长时记到外站请求） |
| 别人文章里的外部图片：正文相同的两篇 | `renderArticle.test.tsx` 两种先后 |
| 别人文章里的外部图片：站长的文章不变；外部图片照常显示 | `guestContent.test.tsx` 整页快照；`post-images.spec.ts`「很宽的外部图片」 |
| 别人文章里的链接标明来历：两个 Scenario | `guestContent.test.tsx`「别人文章里的链接标明来历」 |
| design D5、D6 连表结果不变 | `test_byline_join.py`、`test_ownership.py` |

### 基线自检（对照 design.md 的 Baseline Compliance）

| 条款 | 依据 | 结论 |
|---|---|---|
| arch §2、§5 测试 | 数据库测试连真实 PostgreSQL；整套检查待 PR | 部分：全量待 PR |
| arch §3 接口 | 只加可缺省的 `guest`；`make api-contract` 通过 | 符合 |
| arch §4 | 没有新增 `dangerouslySetInnerHTML`；消毒规则 `schema` 未改 | 符合 |
| arch §6 首屏脚本 | 152210 → 152210 | 符合 |
| docs/baseline/design.md §5、§7 | 图片描述成为链接文字，描述为空时用网址；截图看过 | 符合 |
| prod BR-5、BR-7、BR-9 | 改写在消毒之后；账号编号不进响应（接口测试断言）；打开别人的文章无外站请求（e2e） | 符合 |

### 审查

每个 Task 由新上下文审查通过；Task 3 修过一轮并复审。整分支复审：没有严重问题，代码无需改动即可合并，缺的是本文件与 PR 上的全量检查。没有处理的小项：

- 新网页配旧接口时（发布版本错开），匿名保留文章的外部图片仍按站长的显示：旧接口不给 `guest`。
- 链接里只有一张没写描述、也不是网址的图片时，链接没有文字（规格要求只显示描述）。
- 清空后的无地址锚点，它的 `title`、`lang`、`dir` 不再罩住移出的内容（D12）。
- `articleJsonLd.ts` 开头的注释有一句读起来别扭。
- 没有测 DNS 预解析；编辑预览的包多了一点代码，没有跑 `write-quality.spec.ts`。

截图（别人的文章中英文界面与站长的文章，宽 390 与 1280）在工作区 `.superpowers/shots/`，不提交。

## OpenSpec Verify

时间：2027-01-01 16:29（CST）。代码提交：`c5521386`（与 PR 39 的 head 一致）。新上下文：是（复查者没有参与规划和写代码）。

### 结论

| 维度 | 状态 |
|---|---|
| Completeness | 任务 6/6（复查时 5/6，3.2 后来完成）；增量里 6 条要求都找到实现 |
| Correctness | 6 条要求都有实现与测试；实测没有发现外站请求，也没有发现文章被写成站长写的 |
| Coherence | 设计决定 D1–D14 与代码一致 |

复查时：CRITICAL 1，WARNING 2，SUGGESTION 4。CRITICAL 是流程项，代码本身没有发现必须先改的问题。

归档前（2027-01-01，提交 `195357d3`）：CRITICAL 0，唯一一条已关闭；其余各条的归属见下面「没有在这里解决的」。

### CRITICAL

1. **已关闭。** `tasks.md:13` 任务 3.2 未完成：`c5521386` 在 GitHub 上的 `e2e` 失败（1 failed、646 passed、10 skipped），另外三项通过。失败的是 `apps/web/e2e/post-reading.spec.ts:433`「上一篇与下一篇 / 中间一篇的版式 — 1280px」，位置差 84 像素。原因：测试先后量两个段落的位置，点赞栏恰好在两次测量之间加载出来，把下面的内容推下去 84 像素。把点赞请求压住再放行，本提交与 main `804567f4` 都移动 84 像素，所以与本 PR 的改动无关。根源是 `apps/web/src/features/post-reactions/ReactionBar.tsx` 读到数据之前什么都不显示，也没有留位置。处理结论：`195357d3` 上四项都通过，3.2 已勾；这条会偶尔失败的测试**不在本 PR 修**（协调者决定），归点赞收藏那边。

### WARNING

1. 别人可以把笔名改成「curryxu」「站长」，或用形近字母写的「сurry」，接口都返回 200（`apps/api/app/content/authors/service.py:18` 的保留名只有「已注销的作者」与「former author」；站长笔名是「curry」，所以「curry」因重名被拒）。改名不经审核。改成「curryxu」后，订阅源与结构化数据里这篇文章的作者就是「curryxu」，与站长没有笔名时订阅源写的完全一样（`feeds/service.py:76`）。「未署名」也能当笔名。这是早先就有的行为，本 PR 没有改坏，但它绕过了本 change 要守的第一句话，开放写作前应补上保留名。处理结论：**归 `add-profile-review`**。
2. 作者资料开关关着时，网页上看不出哪篇是别人写的：首页、标签、归档、搜索与相关文章里，站长的和别人的文章都没有署名，首页卡片写着「curry」「这是 curry 的个人博客」（`apps/web/src/features/post-listing/AuthorCard.tsx:51,55`），标签页与归档页的描述写「浏览 curry 的博客文章」（`apps/web/src/lib/i18n/messages.ts:64,67`）。没有一处直接写成「作者 curry」，符合规格，但读者会以为都是站长写的。开关开着时，没有笔名的人也没有署名。修法：在 `add-open-writing` 里规定别人的文章公开前必须先打开作者资料开关且有笔名，或给别人的文章写「未署名」。处理结论：**归 `add-open-writing`**。

### SUGGESTION

1. `apps/web/src/features/post-reading/guestContent.ts:25`：链接里只有一张没写描述、又不是网址的图片时，链接没有文字，键盘能停上去但读屏读不出，axe 报 serious（link-name）。修法：这种情况用链接自己的网址作文字。处理结论：**归 `add-blog-admin`**。
2. 同处：换成的链接只有描述文字，看不出原来是图片；两张图紧挨着时两个链接连成「甲乙」。修法：加「（图片）」之类的字，或在守则里说明。处理结论：**归 `add-blog-admin`**。
3. 规格的例外只列了大写协议与地址前有空格。实测协议中间夹制表符或换行（`ht&#9;tps://`）、地址前有控制字符时，也只显示描述文字。不发请求，只是规格没写全。另外「不向本站以外的地址要任何内容」按字面不含登录服务，而每个页面都会问它是否已登录（原有行为）；建议写明。处理结论：**例外已在规格与 design D13 写全**，意思不变；登录服务那一句没有改。写全前用渲染代码逐种试过：协议大写与混合、前面有空格、制表符、换行或控制字符、协议中间夹制表符或换行，共 12 种都只剩描述；制表符夹在冒号之后、或不写协议的地址前有空格时，照常成为链接（6 种）。
4. 浏览器测试只用 Chromium，只测直接打开，没有 WebKit、站内跳转与预加载。本次手工补测过，没有问题。处理结论：**没有安排**，记在这里。

### 没有在这里解决的

由协调者指定归属，都要在对别人开放写作之前做完：

| 问题 | 归谁 | 怎么解决 |
|---|---|---|
| 冒用站长的笔名（WARNING 1） | `add-profile-review` | 笔名要站长通过才公开，再加上保留名和形近字母的限制 |
| 首页和页面说明里「curry 的博客」这类话（WARNING 2） | `add-open-writing` | 在那一块里改 |
| 链接没有文字、看不出原来是图片、两张图连在一起（SUGGESTION 1、2） | `add-blog-admin` | 它要用同一套显示规则，在那里一起改 |
| 会偶尔失败的版式测试 `post-reading.spec.ts:433`（CRITICAL 1） | 点赞收藏那边 | 改页面和测试 |

### 实测：打开别人的文章

自己写了一篇文章，含 89 种外站写法与 37 种本站地址写法，覆盖任务书列出的全部写法。浏览器的外站连接全部经过本机代理，记下后拒绝，没有真的发出。每次打开各用一个代理。

| 打开方式（Chromium 与 WebKit，未登录与站长登录，共 24 次） | 外站请求 | 正文引起的本站请求 |
|---|---|---|
| 直接打开、不运行脚本、首页点进去、站内路由预取后跳转、预加载后打开、刷新与后退 | 0 | 只有上传到本站的图片 |
| 对照：同样正文归站长，站长登录，4 次 | 28–70 | 26 |

- 本站地址：`/api/`、`/write`、`/me`、退出登录、刷新登录、`/media/../api/` 及转义写法，24 次里都没有发出。
- 域名查询：看 Chromium 自己的网络日志，别人的文章在 http 与 https 下都没有出现任何外站主机名（含鼠标停在链接上）；对照的站长文章出现 42 个。WebKit 没有查域名查询。
- 第一次试时各次共用一份代理记录，站长那篇迟到的请求混进了别人那篇；改成每次一个代理后重跑，上表是重跑的结果。

### 实测：署名

两个开关按「作者资料」与「阅读数、点赞」组合，四种组合 × 站长、有笔名、没笔名、已注销四种人，中英文各一遍。后一个开关不影响署名。

| 出口 | 作者资料开 | 作者资料关 |
|---|---|---|
| 文章页、首页、标签、归档、搜索、相关文章 | 笔名；没笔名的不写；已注销写「已注销的作者」 | 都不写；已注销写「已注销的作者」 |
| 订阅源 | 笔名；没笔名写「未署名」；已注销同上 | 站长「curry」；别人「未署名」；已注销同上 |
| 结构化数据 | 笔名；没笔名的省略；已注销同上 | 站长「curry」；别人省略；已注销同上 |
| 作者主页、站点地图 | 只列有资料的作者；文章都在 | 作者主页 404；文章都在 |
| 页面标题、分享卡片 | 标题是文章名；网站名与默认分享图是「curryxu」，没有作者字段 | 同左 |

没有发现账号编号外露。

### 实测：站长的文章不变

- 198 篇站长文章（版式示例、上面全部写法逐条、仓库里的文档等），与 main `804567f4` 逐篇比较：文章 HTML、页头、结构化数据、详情接口的响应都逐字相同；开关开、关各比一次。其中一篇第一次比较时相关文章读取超时，重新比较后相同。
- 首屏脚本：本机按同一算法，本提交与 main 都是 151806 字节、8 个文件；GitHub 上是 152210 字节。上限 153600。
- 渲染缓存：正文相同的两篇先后打开、80 个请求同时打开，各自的结果始终是自己的。

### 实测：连表

200 份资料、5000 篇已发布文章，含归属为空 1000 篇、空字符串编号 100 篇、已注销 100 篇、有归属没资料的文章与改过的笔名。8 个查询加按作者筛选，main 与本提交的结果逐字相同（约 1.1 MB）。

耗时（毫秒，三轮，每轮 8 次去掉前 3 次取中位数）。电脑当时较忙，1 分钟负载约 29–30：

| 查询 | main | 本提交 |
|---|---|---|
| list_published_versions | 54.7–61.7 | 20.1–21.0 |
| list_published_addresses | 38.5–42.6 | 9.7–13.0 |
| list_published 末页 | 37.7–41.3 | 13.9–16.7 |
| list_published_authors | 35.4–36.7 | 4.3–5.9 |
| list_feed_entries、list_published 第 1 页、find_author | 1.2–2.9 | 1.3–3.9 |

### 改坏试验

都在 `.superpowers/` 里的副本上改，没有动工作区的代码。每一处都有测试失败。

| 改坏的地方 | 失败 | 抓到它的测试（举一条） |
|---|---|---|
| 别人的文章走站长的渲染路径 | 4 | 正文相同的两篇 / 先打开站长的，再打开别人的 |
| 不调用图片与链接的改写 | 54 | 外部图片：成为指向该网址的链接 |
| 缓存的键去掉 guest | 2 | 正文相同的两篇，两种先后 |
| 没名字时订阅源写「curry」或「curryxu」 | 6 | `test_订阅源内容__开关关闭` |
| 链接去掉标记；只去掉 noreferrer | 各 16 | 外部图片：成为指向该网址的链接 |
| `/api/` 地址当图片显示 | 4 | 其余地址只显示描述文字：接口地址 |
| `//` 开头的图片当成本站显示 | 4 | 指向 http 或 https 的图片成为链接：不带协议 |
| `//` 开头的链接当成本站 | 1 | 指向其他站点：//example.com/ |
| 连表改写去掉后半句 | 1 | `test_作者公开资料__连表的归属比较与IS_NOT_DISTINCT_FROM相同` |
| 连表改成普通等号 | 2 | 同上，与四种归属的署名 |
| 留下 source；站长的文章也改写 | 6；4 | source 不留下；站长的文章不变 |
| 结构化数据写 curry；分享图不带 guest | 2；1 | 开关关闭时别人的文章；一次请求每篇只渲染一次 |
| 接口不给 guest；已注销的不算 guest；unsigned 只看开关 | 3；2；2 | `test_公开文章详情接口__别人的文章带标记` |

### 主规格

逐字比较 4 条 MODIFIED 与 main 的主规格：没有丢字，只多了别人文章的规定、两条新 Scenario，以及把泛指的文章改为站长的文章；三处「已注销的作者」条款都在。

归档同步以后，又用脚本把写好的主规格与 main `804567f4` 的主规格逐字比了一遍：

- 4 条 MODIFIED 与增量完全相同，没有少一个 Scenario；被换掉的字都是这次要改的作者规定。2 条新要求加在 `post-reading` 末尾。
- 其余没有提到的要求一个字没变，次序没变。
- 「已注销的作者」出现的次数不变：`feeds` 2、`post-reading` 3、`seo-metadata` 2。

### 读得懂

宽 320 与 1280、Chromium 与 WebKit 都没有横向滚动；很长的网址会折行，表格与代码块在自己的框里滚动。键盘能依次停到每个链接，焦点框看得见。axe 只报了 SUGGESTION 1 那一条。没有用真的读屏软件和真手机试。

### 本次运行的检查

| 命令 | 结果 |
|---|---|
| vitest：`src/features/post-reading`、`src/app/posts` | 285 passed |
| pytest：订阅源、详情、连表、归属比较、提示文字登记 | 71 passed |
| ruff、mypy、tsc、eslint（post-reading）、`.sdd/scripts/check.sh` | 通过 |
| GitHub，提交 `c5521386` | `check`、`make-check`、`security` 通过；`e2e` 失败，见 CRITICAL 1 |

整套检查没有在本机跑。

## Baseline Compliance

核对提交 `c5521386`。

| 基线条款 | 依据 | 结论 |
|---|---|---|
| arch §2 绿灯 | `195357d3` 上 `make-check` 与 `e2e` 都通过（`c5521386` 的 `e2e` 失败过一条，见 CRITICAL 1） | 符合 |
| arch §3 分层与接口 | SQL 只在 repositories；`core` 不依赖 `content`；只加可缺省字段，契约检查随 `make-check` 通过 | 符合 |
| arch §4 编码 | 消毒规则未改，改写在消毒之后；没有新增 `dangerouslySetInnerHTML`；类型与 lint 通过 | 符合 |
| arch §5 测试 | 连真实 PostgreSQL；每处改坏都有测试失败 | 符合 |
| arch §6 首屏脚本 | 与 main 相同，低于上限 | 符合 |
| design.md §5、§7 | 320 宽无横向滚动，键盘可用；空链接见 SUGGESTION 1 | 基本符合 |
| prod BR-5、BR-7、BR-9 | 没有外站请求，没有账号编号外露 | 符合 |
| 安全 | 脚本、样式、嵌入、预取、表单、本站接口地址都不能借别人的正文发出请求；链接带四个标记 | 符合 |

## Human Acceptance

未做。线上还没有别人的文章，以下第 2–5 步要等有了别人的文章再试。

1. 手机打开几篇自己的旧文章，图片、链接和版式应与以前一样。
2. 打开一篇别人的文章，里面引用别的网站的图片应显示成带下划线的文字，点了才去那个网站；上传到本站的图片照常显示。
3. 看这篇文章的开头与文末：有笔名的写笔名，已注销的写「已注销的作者」，不应写成你。
4. 在首页、标签、归档、搜索里找到这篇文章，看署名会不会让人以为是你写的。
5. 用订阅阅读器看这篇文章的作者，应是笔名、「未署名」或「已注销的作者」。
6. 定两件事：要不要禁止别人用「curryxu」「站长」这类笔名；别人的文章公开前，要不要先打开作者资料。
