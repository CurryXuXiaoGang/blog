# Design

## Context

见 proposal.md - Why。现状：

- 根布局只有 title「curryxu」；全站无 description、canonical、Open Graph、metadataBase、sitemap、robots.txt、订阅源、JSON-LD。`apps/web` 没有 `public/`，`apps/web/Dockerfile` 也不拷它。
- 文章页 title 是文章标题；首页、归档、标签、搜索页是「X · curryxu」；搜索页与写作三页 noindex（不变）。
- 摘要发布时必填且有表约束，最长 300，标题最长 120；简介直接用摘要，无需兜底。`coverImageUrl` 恒为 null，本次不用。
- 旧 slug 301、下线 404 已在 `proxy.ts`。公开 GET 用 `content/caching.py`（`no-cache` + ETag + 304）；进程内限流有 `WindowCounter` 与 `TooManyRequestsError`。后端 GET 路由不自动接 HEAD。
- 图片地址 `/media/{id32}-{宽}x{高}.{ext}`，匿名可读，只对已发布正文引用的图；有每天 3 GB 的读者总流量上限。
- 界面语言由 `blog_lang` Cookie 或 `Accept-Language` 决定；抓取程序两者都不带时是中文。
- Next 默认只对名单内机器人把 metadata 放进 head。metadata 合并是浅合并：页面写 `openGraph`、`alternates` 会整个盖掉布局的。文件约定 `opengraph-image` 会盖过 `generateMetadata`；`sitemap.ts`、`robots.ts` 默认构建时生成（构建时没有接口）。
- `language`（zh|en）由 add-post-language 加入，它先合并，本 change 在其后实施；接口没给时按 zh。

## Goals / Non-Goals

**Goals:** 见 specs。不加依赖、不改表、不加基础设施。

**Non-Goals:** 见 proposal；另外不改 taxonomy（它已要求 /tags、/archive 可收录）。

## Decisions

「人确认」只用于 owner 明确说过的。owner 于 2026-12-31 在待办 147（e3440 回答 e3438）批准第三期照规划做；e3438 写明并经他同意的标「人确认」，其余仍是协调者或 Agent 定的。

- **D1 三样一起做（收录、分享卡片、订阅）** —— 分三个 change —— owner 待办 147 —— 人确认 —— prod §3。能力名用基线预留的 seo-metadata、feeds —— Agent 自定（任务书给定）。
- **D2 新增界面文字中英两套，文章不翻译** —— 只做中文 —— owner 要求 —— 人确认 —— prod §1。
- **D3 导航不加入口** —— 导航入口 —— owner 要求 —— 人确认。页脚放「订阅」（docs/baseline/design.md §5）、不做标签订阅源 —— Agent 自定。
- **D4 不多花钱** —— 第三方服务 —— owner 要求 —— 人确认。不加统计与第三方脚本 —— Agent 自定 —— arch §7。
- **D5 作者名按每篇给，现在恒为 curry** —— 源级固定作者 —— owner 提过首页将来可能推荐别人的文章（未定） —— Agent 自定。订阅源因此只在条目上写 author，后端与网页各用一处「按文章取作者名」。
- **D6 分享图用文章里第一张合适的横图，没有就用默认图** —— 按标题自动画图 —— 人确认（e3440；具体尺寸与格式规则见 D13，Agent 自定）。不自动画图的理由：要在 0.25 vCPU、与后端共用 1 GB 的任务上跑，中文字体要打进镜像，而 Next 文档 image-response.md 写打包上限 500KB、只支持 ttf/otf/woff。渲染耗时与内存未实测。
- **D7 `htmlLimitedBots: /.*/`** —— 维护机器人名单；保留默认 —— 飞书、微信不在默认名单里 —— Agent 自定。代价：响应要等 metadata 解析完（文章页本来就与页面共用一次读取）。不带 User-Agent 或长度超过 1024 的请求仍是流式（Next 16 `streaming-metadata.js`），规格只承诺非空且 ≤1024。
- **D8 站点地址** —— web 读环境变量 `PUBLIC_SITE_URL`（与后端、e2e 脚本同名），默认 https://blog.curryxu.com，作 metadataBase；后端用 `settings.public_site_url` —— 写死；新增任务环境变量 —— 线上不用改 CloudFormation —— Agent 自定 —— arch §4。
- **D9 canonical 与收录** —— 首页第 n 页自指（page=1 归到无参数，标签、归档同样）；文章页用接口的 `url`；`/tags?name=` 用接口给的规范拼写；搜索、写作、404 不收录且无 canonical；读取失败时都不给 canonical，只有文章页声明 noindex（taxonomy 要求 /tags、/archive 不带 noindex） —— 分页全指第 1 页 —— Google 建议分页各自 canonical —— Agent 自定。首页 canonical 被 Next 写成不带末尾 `/`，与带 `/` 是同一地址。 首页、标签页、归档页读取数据失败时不给 og 字段，和不给 canonical 一样（2026-12-31 协调者定，不是 owner 定）。
- **D10 公共帮助函数生成每页 metadata** —— 每页手写 —— 浅合并会丢订阅发现链接和 og 公共字段；根布局也带发现链接，给没写 alternates 的页面（搜索、写作、404）—— Agent 自定。
- **D11 简介文案** —— 首页用现有 `authorIntro`（中「这是 curry 的个人博客，记录技术思考与学习笔记。」/ 英 “curry’s personal blog, with notes on technology and things I’m learning.”）—— 另写「curry 的博客。」/ "curry's blog."：现有文案信息更多且页面上本来就显示 —— 标签页「按标签浏览 curry 的博客文章。」/ "Browse curry's blog posts by tag."；归档页「按月份浏览 curry 的博客文章。」/ "Browse curry's blog posts by month." —— Agent 自定。
- **D12 分享字段** —— og:title 不带站名后缀；og:url 等于 canonical；文章 og:locale 按文章语言，其他按界面语言；twitter:card 固定 summary_large_image —— Agent 自定。 首页、标签页、归档页读取数据失败时不给 og 字段，和不给 canonical 一样（2026-12-31 协调者定，不是 owner 定）。
- **D13 分享图规则** —— 第一张「本站 /media/、JPEG/PNG、宽≥600、高≥315、高≤宽」的图，尺寸读自文件名；否则 `public/og-default.png`（1200×630，一张，中英通用，非文章页也用）—— 取第一张不论格式尺寸；改接口返回 —— 读到的平台文档没写认不认 WebP，X、飞书、微信查不到，所以只用 JPEG、PNG；在网页端渲染结果上取（`renderMarkdown` 按请求缓存复用），接口不变 —— Agent 自定。默认图用现有的 Playwright 按站点配色截图生成后提交，只含拉丁字母「curryxu」与域名。
- **D14 JSON-LD 只在文章页**，`<` 写成 `\u003c` 后内联 —— 全站 Organization 等 —— Google：帮助理解页面，可能影响结果里的标题、图、日期，无必填项 —— Agent 自定 —— arch §4（`dangerouslySetInnerHTML` 的内容经转义，这一处用带理由的 lint 豁免）。
- **D15 robots.txt 是静态文件** —— Next 约定文件 —— 只含 `User-agent: *`、`Disallow: /api/`、Sitemap 行；不禁 /write、/search（禁了就读不到 noindex），不禁 /media/。只管 blog 子域名（robots.txt 只对所在主机名生效）—— Agent 自定。
- **D16 sitemap 由后端生成** `/api/v1/sitemap.xml`，Next rewrite 到 `/sitemap.xml`；首页 + 各文章当前地址，lastmod=updated_at；不写 priority/changefreq（Google 忽略）；不列标签、归档页；每次现查，只取需要的列 —— Next `sitemap.ts` —— 构建时没有接口 —— Agent 自定 —— arch §3。
- **D17 订阅只做 Atom** `/api/v1/feed.xml` → `/feed.xml` —— RSS 2.0（整个源只能标一种语言）—— 条目 id 为 `urn:uuid:<文章内部 id>`（改 slug 不重复；id 是随机 UUID，不是自增号）；20 篇；标准库生成，不加依赖；源根元素 `xml:lang="zh-CN"`，条目各标各的；无文章时 updated 固定 1970-01-01T00:00:00Z；去掉 XML 1.0 不允许的字符（现有输入校验不拦 U+FFFE 等）—— Agent 自定。
- **D18 订阅源只给摘要** —— 全文：阅读器里看得完，但正文要另做一套消毒与图片绝对地址，下线后流出的内容更多 —— 人确认（e3440）。
- **D19 页脚「订阅」打开中英文说明页 /subscribe** —— 直接指向 /feed.xml：不用阅读器的人只看到一页代码 —— 人确认（e3440：点「订阅」打开中英文说明页）。owner 看的样图没有画说明页，文字说明里有。页面含说明、订阅地址文字、复制按钮（复用 `post-reading` 的 `CopyButton`，经其 `index.ts` 导出）、打开 /feed.xml 的链接；收录规矩同标签页（可收录、canonical 指自身）；发现链接仍指 /feed.xml；写作页用同一个页脚，也会出现。无脚本时用 `@media (scripting: none)` 藏掉按钮。说明与简介文案、不列入 sitemap（同标签页）—— Agent 自定 —— arch §3、docs/baseline/design.md §5。
- **D20 只从已发布表取数** —— 不读工作副本 —— BR-1 —— Agent 自定。下线后下一次请求就没有；阅读器、聊天软件、Google 已抓走的收不回（Slack 官方写链接预览缓存约 30 分钟，其他查不到；Google 要等重新抓取，可在 Search Console 申请移除）。
- **D21 缓存与限流** —— 两个端点沿用 no-cache + ETag/304，支持 GET、HEAD；合计每分钟 120 次的进程内全局限流（304 也计），超出 429 + Retry-After + `Cache-Control: no-store`；不按 IP（经 Next 转发拿不到可靠的读者 IP，现有限流也都是全局的）—— Agent 自定 —— arch §6。
- **D22 两个接口进 OpenAPI**（GET 进，HEAD 不进，避免重复 operationId），跑 `make api-client` —— 不进契约 —— arch §3「OpenAPI 是契约」—— Agent 自定。
- **D23 隐私政策不改** —— 不加 Cookie、不收新数据，访问日志已在政策第（八）项内 —— Agent 自定 —— arch §7。
- **D24 不接微信 JS-SDK，不承诺微信、飞书显示卡片** —— 接 JS-SDK —— 本机打不开微信官方文档，飞书查不到官方说明；未经 JS-SDK 配置时卡片样式不由本站控制（未核实）—— Agent 自定 —— BR-10。
- **D25 Search Console 本次不做** —— 上线时一并验证 —— robots.txt 的 Sitemap 行是 Google 认可的提交方式之一；收录与排名不保证 —— Agent 自定。
- **D26 订阅源 subtitle 登记进写作页的原因清单** `post-authoring/serverReasons.json`，只加一行 `"curry 的博客": null`（null 表示这句不在写作页显示） —— 改现有检查 —— 现有检查要求后端每句中文都登记，任务书原本不让改写作页目录 —— 协调者 2026-12-31 同意，不是 owner 定的。
- **D27 订阅说明页的四句话放在 `app/subscribe/messages.ts`，ESLint「文字表可写中文」清单与 `lint-rules.test.ts` 加上它** —— 放进全站文字表 `lib/i18n/messages.ts` —— 全站文字表随每个页面下发，其他页面不该下载这几句；量过文章页脚本原始字节：改前 483,896，放全站表 484,646（+750），放说明页 484,107（+211）（本机构建，未压缩） —— 协调者 2026-12-31 同意保留，不是 owner 定的。
- **D28 默认分享图的版式** —— 浅色页面底、白色圆角卡片、系统无衬线字体，写「curryxu」与「blog.curryxu.com」 —— 规划只定了尺寸与地址 —— Agent 自定。
- **D29 订阅源限流挂在路由依赖上**（GET、HEAD 与 304 都计数）；twitter 元数据只写 card，其余由 Next 从 openGraph 补 —— 在处理函数里计数；逐项重复写 —— 少一份重复 —— Agent 自定。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §1 技术栈 | Next、FastAPI、标准库 XML | 否 |
| arch §2 绿灯 | `make check`、`make e2e`、`make api-client` | 否 |
| arch §3 分层 | SQL 只在 repositories；router → service；web 经 rewrite 暴露，不手写 fetch | 否 |
| arch §3 公开 GET | Cache-Control + ETag；错误用 problem+json | 否 |
| arch §3 迁移 | 不改表 | 否 |
| arch §4 消毒 | JSON-LD 转义；XML 由序列化器转义 | 否 |
| arch §5 测试 | 见 Test Strategy；产物检查（sitemap、订阅源有效性、草稿不泄漏）放在 pytest 集成与 e2e | 否 |
| arch §6 首屏 JS | 不加客户端代码 | 否 |
| arch §7 输入与隐私 | 不加第三方脚本与 Cookie；参数化查询 | 否 |
| arch §9 排除项 | 无新目录需要排除 | 否 |
| docs/baseline/design.md 链接与点击范围 | 页脚新链接沿用现有链接类与 `tap-target` | 否 |
| prod BR-1 / AC-1 | 只读已发布表；草稿、下线在 sitemap、订阅源、直接访问三处都有场景。站内无新列表与搜索；不涉及他人数据（无个人数据） | 否 |
| prod BR-2 | 不改 URL 规则，sitemap、订阅源给当前地址 | 否 |
| prod AC-6 | sitemap、订阅源各有空状态与读取失败场景；页面读取失败有场景 | 否 |
| prod AC-2、AC-5 | 不适用：没有需登录功能，不存个人数据 | — |
| prod AC-3、AC-4 | 不适用：无外部服务、长任务与付费调用。限流超限有场景 | — |
| prod BR-10、BR-11 | 不接外部系统，无费用调用 | 否 |

## 和同时进行的 change 的关系

- **add-post-language**（`feature/add-post-language`）先合并。它改 content 下的 models、schemas、services、repositories、routers、openapi.json、api-client 类型，以及 `renderMarkdown.tsx`（加了 `language` 选项）、`Article.tsx`。本 change apply 前先合入 main；api-client 重新生成，不手工解冲突。
- **update-text-block-wrap** 改 `CodeBlock.tsx`、`post.module.css`、`renderMarkdown.test.tsx`、docs/baseline/design.md、post-reading e2e。与本 change 大概率只在文章页相关文件相邻。
- 两处主规格措辞在本 change 里一起改（delta）：`site-language`「英文界面的文字 / 页眉与页脚」的页脚链接加「Subscribe」；`taxonomy`「首页入口」改为「MUST NOT 增加这两个入口」（指标签、归档）。这样本 change 涉及 5 个能力，超过 sdd-standard §2 的 3 个上限：协调者 2026-12-31 同意，不是 owner 定的。

## Risks / Trade-offs

- [默认图或文章图宽不足 900，iMessage 可能显示得小（苹果建议 ≥900）] → 默认图 1200；文章图下限 600，接受。
- [默认图、图片尺寸在 X 上的要求未核实：卡片官方页打不开] → 上线后人工看一眼。
- [图片每日流量用完时抓取程序拿不到分享图] → 沿用现有上限，接受。
- [全局限流可被一个来源占满，阅读器与 Google 暂时收到 429] → 阅读器会重试；不按 IP（D21）。
- [临时读取失败时文章页声明 noindex，恰逢抓取会暂时掉出索引] → 下次抓取恢复，接受。
- [`htmlLimitedBots` 让 metadata 阻塞响应] → 首页、标签、归档的读取本来就被页面等待。
- [下线后外部副本收不回] → D20。

## Migration Plan

只新增地址，合并即发布，无迁移；回滚用上一个镜像标签。站点镜像多了 `public/`。上线后可选的手动步骤（owner）：打开 search.google.com/search-console → 添加资源 → 网址前缀 `https://blog.curryxu.com/` → 选「HTML 标记」→ 把 meta 标记给协调者（公开值，不是密钥），上线一行改动后点「验证」→ 左侧「站点地图」填 `sitemap.xml` → 提交。另一种是网域资源 + DNS TXT 记录（不改代码，但记录要一直留着）。参考：https://support.google.com/webmasters/answer/9008080 。

## Test Strategy

| Requirement | 层 |
|---|---|
| seo-metadata：标题与简介、规范地址与收录、分享卡片字段 | Vitest（`generateMetadata`）；e2e 抽查实际 HTML |
| 元信息直接在页头 | e2e：只取 HTML，自定义 User-Agent，查 head 与 404/503（503 按现有做法临时停掉 e2e 的接口容器） |
| 分享图的选择 | Vitest（选择函数与文章页）；e2e 匿名取图 |
| 文章结构化数据 | Vitest；e2e 解析一次 |
| 爬虫规则文件 | e2e；`deploy/tests` 断言镜像拷 `public/` |
| 站点地图、订阅源内容与缓存限流 | pytest 集成（真实 PostgreSQL）：内容、发布状态、ETag/304/HEAD/429、读取失败 5xx；单元：XML 字符过滤；e2e 经 rewrite 复核 |
| 订阅发现与页脚链接 | Vitest（页脚、帮助函数）；e2e |
| 订阅说明页 | Vitest（页面与 metadata、复制与复制失败）；e2e（无脚本、320px、axe） |
| site-shell 页脚点击范围 | e2e（扩 `tap-target.spec.ts`） |

读取失败场景在页面上由 Vitest 证明，在两个 XML 端点上由 pytest 证明。

## Open Questions

无。微信、飞书是否显示卡片不保证（D24，owner 在 e3440 知情）。订阅源的 subtitle「curry 的博客」只有中文（阅读器不带界面语言），Agent 自定。
