# Design

## Context

动机见 proposal.md。现状（a2ad476）：

- 数据库是与「我的秘书」共用的 RDS for PostgreSQL 16（arch.md §1；仓库里的 deploy/ 模板不含数据库定义，只引用共用栈的地址与密钥）。本地与测试用 `postgres:16.16`。
- 公开内容只在 `posts`（状态 `published`）；作者正在改的稿子在 `post_working_copies`。
- 站点与后端是同一个 0.25 vCPU / 1 GB 任务里的两个容器，页面由站点服务端经回环地址读接口。
- 后端访问日志已去掉查询串（`core/logging.py`）；站点只在 Next 的两类报错里裁掉查询串（`lib/logging/strip-query.ts`），平时不记请求。
- 现有限流只有内存计数器（`core/quota`）与数据库咨询锁。

## Goals / Non-Goals

**Goals：** 不加服务、不加扩展、不加依赖、不加迁移。
**Non-Goals：** 分词与词形还原、错字纠正、几千篇以上的规模。

## Decisions

**D1 按片段匹配** —— 备选：(a) 直接按片段匹配；(b) `pg_trgm`（RDS 16 有 1.6 版，受信任扩展）；(c) 自己切两字一组存库（或 RDS 的 `pg_bigm` 1.2） —— 几十到几百篇，(a) 实测够快且一个字、两个字都能搜。(b) 抽不出三元组的词（中文一两个字）会扫整个索引，中文能否抽取还取决于数据库的区域设置；(c) 要加列、迁移、回填、改发布路径，一个字仍要另外处理，`pg_bigm` 不在本地测试镜像里 —— Agent 自定 —— arch.md §1、§6。

**D2 在后端进程里匹配，不用 SQL LIKE** —— 备选：SQL `ILIKE` 查 Markdown 源文；加一列存纯文字 —— 源文会搜到图片地址和注释（BR-1 之外的意外公开）；纯文字列要迁移和回填，还要改与另两个 change 重叠的发布代码。进程内缓存每篇的纯文字，键是 (文章 id, `updated_at`)；每次请求先向库里取当前已发布清单，所以下线、发布即时生效；取完就结束读事务，建缓存、匹配、排序时不占数据库连接。搜索词因此不进数据库，也不会进数据库日志 —— Agent 自定 —— arch.md §3。

依据：`.superpowers/handover/match_proof.py`（不入库）在开发机上跑通 10 个匹配用例；300 篇各 1 万字时单次 2–23 ms。线上 CPU 小得多，实现时按 Test Strategy 再测。

**D3 各种输入的行为** —— Agent 自定

| 输入 | 行为 |
|---|---|
| 一个中文字「缓」 | 含这个字就命中，结果可能多 |
| 两个字「缓存」 | 连续出现才命中 |
| 英文单词「react」 | 不分大小写，也命中更长的词（「act」会命中「React」） |
| 「用react开发」 | 一个词；原文「用 React 开发」命中 |
| 「React 缓存」 | 两个词，都要有，可分别在标题和正文 |
| 全角字母、繁简 | 不互相匹配 |

**D4 范围与权重** —— 标题 10、摘要 4、正文 1，每个词每处只计一次；同分新的在前 —— 备选：按出现次数（长文占便宜） —— Agent 自定。

**D5 正文转纯文字** —— 代码保留原样（读者常搜命令与类名）；代码之外去掉注释、`script`/`style` 连内容、图片与链接地址（保留描述与文字）、引用定义行、HTML 标签、裸网址、Markdown 记号。用正则，不引入 Markdown 库 —— 备选：新增解析依赖 —— 少量边角记号残留只影响片段观感 —— Agent 自定 —— arch.md §7。

**D6 接口** —— `GET /api/v1/search?q=&page=&page_size=`（默认 10，最大 50）返回 `{items:[{slug,title,publishedAt,snippet}],total,page,pageSize}`，`title` 与 `snippet` 是 `[{text,hit}]`，页面据此画 `<mark>`，不传 HTML。`GET /api/v1/posts/{slug}/related` 返回 `{items:[{slug,title,publishedAt}]}`，单独接口，不改详情接口。两者 `Cache-Control: no-cache` + ETag。错误用 400 `query_blank` / `query_no_text` / `query_too_long`、429 `search_busy`，说明文字用英文，页面按 code 显示中英文案（避免改 `serverReasons.json`） —— Agent 自定 —— arch.md §3 接口约定。

**D7 页面只列前 20 篇，不做翻页** —— 备选：上一页/下一页 —— 这个量级换个词更快；接口仍按基线分页 —— Agent 自定。

**D8 入口两处都有** —— 首页标题旁（手机上在标题下一行）与 /search；备选：只要一处 —— 首页是读者起点，/search 是结果与分享地址 —— 导航栏不加：人确认（待办 112）；两处都有：Agent 自定。

**D9 原生表单，不做边打边搜** —— `<form role="search" action="/search" method="get">`，`input type="search" enterkeyhint="search"`，`maxlength=50`，字号 `--text-reading`（17px，iOS 聚焦时不放大页面），不自动聚焦。浏览器原生提交在拼音上屏前不会发生 —— 备选：脚本即时搜索 —— Agent 自定。

**D10 限流与时限** —— 全站每 60 秒 60 次的内存计数器，不按 IP（后端只看得到站点容器的回环地址；按 IP 还要改隐私政策里限流那句）；页面等搜索 3 秒（沿用 `apiOptions`）、等相关文章 1 秒；词长 50。代价：一个人刷满会让别人这一分钟搜不了，但文章阅读不受影响 —— Agent 自定 —— arch.md §3 用量、§4。

**D11 日志与隐私** —— 隐私政策要加一句（待办 133，e3047 定）。政策由另一个项目修改，不在本仓库 —— 备选：不改 —— 人确认：原句与版本 V3.5 的批准依据是待办 134，e3065。加在第（十一）项「访问日志仍会记录」后面，原句：

> 「博客提供搜索功能后，您搜索时输入的词会出现在网址里，和您的 IP 地址一起记在访问日志里，保留30天；博客的服务日志和数据库不记录您搜索的词。您在搜索结果页点「登录」时，这个网址会带到 curryxu.com 的登录页，只用来在登录后回到搜索结果页。」

V3.5 还没上线，合并前由协调者核对（见 Migration Plan）。

| 位置 | 记什么 |
|---|---|
| 后端容器 | 路径，不带查询串（现有过滤） |
| 站点容器 | 不记请求；报错时查询串被裁掉（现有过滤）；读取失败日志只记页面名与状态码 |
| 负载均衡器（共用） | ALB 访问日志的请求行原样含查询串（AWS 文档）；隐私政策写访问日志保留 30 天 |
| 页眉「登录」链接（现有） | 链接的 `next` 带当前网址，搜索词随它到 curryxu.com 的登录页，但不会再记一次：登录页是 CloudFront 从 S3 取的静态文件，请求不经过负载均衡器；CloudFront 与那个桶都没开访问日志；登录服务的日志不记网址、请求头和 `next`；负载均衡器的访问日志没有 Referer（另一个项目核对）。搜索词只由博客自己那次访问记下 |
| 数据库 | 不经手搜索词（D2） |
| 读者浏览器 | 历史记录里有网址 |

隐私政策第（十一）项「也不要求您填写任何内容」仍成立（搜索是读者自己选的），限流那句仍成立（本功能不按 IP）。搜索词进访问日志由新增的那一句写明。

**D12 相关文章算法** —— 特征：中文相邻两字、两个字符以上的英文单词与数字；标题计 3、摘要 2、正文 1；每篇留前 200 个；按 TF-IDF（`idf = log((N+1)/df)`，篇数很少时共有词仍有权重）余弦相似度取最多 3 篇，分数为 0 的不列，同分新的在前；已发布少于 3 篇返回空 —— 备选：`pg_trgm similarity`（中文依赖区域设置）、向量模型（花钱） —— Agent 自定 —— arch.md §1。

**D13 标签接口** —— 排序函数的输入带 `tags: frozenset[str]`（现在恒为空），分数 = 相似度 + 0.2 × 标签的 Jaccard 系数。标签等与 `updated_at` 无关的字段每次请求读，不进缓存 —— 备选：等标签上线再做 —— Agent 自定。

**D14 能力名 `site-search`** —— 沿用 prod.md §3 预留的名字（早先任务书里写的 `post-search` 是笔误）。该行说明原为「站内搜索」，同一 PR 补成「站内搜索与相关文章」，合并前在 PR 里写明请 owner 看到 —— 备选：改成新名字 —— 协调者定（2026-12-30）—— prod.md §3。代码目录仍为 `features/post-search`、`app/search`。

**D15 界面文字** —— Agent 自定

| 中文 | English |
|---|---|
| 搜索 | Search |
| 搜索文章 | Search posts |
| 找到 {n} 篇 | Found: {n} |
| 找到 {n} 篇，只显示前 20 篇 | Showing the first 20 of {n} |
| 没有找到相关的文章，换个词试试 | No posts matched. Try another word. |
| 请输入文字或数字 | Enter some letters or numbers. |
| 搜索词最多 50 个字 | Use 50 characters or fewer. |
| 搜索的人有点多，请一分钟后再试 | Too many searches. Please try again in a minute. |
| 搜索暂时用不了，请稍后重试 | Search isn’t available right now. Please try again later. |
| 搜索 · curryxu | Search · curryxu |
| 相关文章 | Related posts |

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §1、§9 | 现有技术栈，无新依赖 | 否 |
| arch §3 分层与目录 | `content/search/` 的 router → service；SQL 只在 `content/repositories.py`；前端 `features/post-search` | 否 |
| arch §3 接口约定 | `/api/v1/`、problem+json、分页参数、ETag | 否 |
| arch §3 用量 | 计数器放 `core/quota` | 否 |
| arch §4 | 参数化查询、无阻塞（匹配与建缓存放线程）、无 `any` | 否 |
| arch §5 | 单元、集成（真实 PostgreSQL）、Vitest、e2e 与 axe | 否 |
| arch §6 | 文章页不加客户端脚本；搜索 p95 用 300 篇示例数据测 | 否 |
| arch §7 输入与隐私 | 文本经 React 转义；不存词；无第三方 | 否 |
| arch §8 | 无基础设施变化，回滚换镜像 | 否 |
| prod BR-1、BR-5、AC-1、AC-3、AC-6 | 见 specs；AC-2、AC-4、AC-5 不适用（无需登录、无费用、不存个人数据） | 否 |
| prod §3 能力地图 | D14 | 改基线，需批准 |
| design 基线 §2–§8 | 只用现有令牌；输入框带标签与 `border-input`；主按钮每屏一个；320px 不横滚 | 否 |

## 和同时进行的 change 的关系

| 对方 | 碰到什么 | 假定 | 合并顺序的影响 |
|---|---|---|---|
| add-agent-drafts | `main.py`、`content/repositories.py`、prod.md 能力表 | 草稿只写 `post_working_copies`，所以搜不到 | 它先合并；本 change rebase，冲突是相邻行 |
| add-post-language | 公开接口 schema、`openapi.json` 与生成的客户端、`Article.tsx`、文章页、`messages.ts`；可能改 `repositories.py` | `posts` 多一个语言字段，搜索不按语言过滤 | 它先：结果与相关文章的 `lang` 改用该字段。本 change 先：由它补上 |
| add-post-tags | 首页 `page.tsx` 与版式、文章页头部、`messages.ts`、`repositories.py`、生成的客户端 | 标签可按文章批量读出 | 它先：本 change 在清单查询里填 `tags`。本 change 先：它填这一处（D13） |

生成的文件冲突时重新运行 `make api-client`，不手工合并。

## Risks / Trade-offs

- [进程重启后第一次请求要重建缓存，小 CPU 上可能超过 1 秒] → 放线程；相关文章超时只是这次不显示，下次就有
- [内存随文章增长] → 每篇只留纯文字和 200 个特征；几百篇约几十 MB
- [文章到几千篇后每次扫描变慢] → 那时另开 change 换索引
- [正则去记号不完美] → 只影响片段观感；地址与注释有测试守着
- [各浏览器输入法按回车的行为] → 上线后用真机核对

## Migration Plan

无迁移；照常发布，回滚换上一个镜像。

合并前提：隐私政策 V3.5 已上线，第（十一）项含下面的原句，由协调者核对过，本 PR 才能合并。现在还没上线。批准依据：待办 134，e3065。

> 「博客提供搜索功能后，您搜索时输入的词会出现在网址里，和您的 IP 地址一起记在访问日志里，保留30天；博客的服务日志和数据库不记录您搜索的词。您在搜索结果页点「登录」时，这个网址会带到 curryxu.com 的登录页，只用来在登录后回到搜索结果页。」

## Test Strategy

| 层 | 证明的 Scenario |
|---|---|
| 后端单元 | 匹配规则、按读者看到的文字匹配、片段、排序权重、相关排序与标签加分、限流计数 |
| 后端集成 | 只含已发布内容、改动与下线即时生效、超过 20 篇、400/429、日志不含搜索词、相关接口 |
| 前端 Vitest | 表单属性、各种提示与中英文、标记、noindex、相关区块缺省、站点日志不含词 |
| e2e | 首页搜索并后退、关闭脚本、打字途中不搜索、320px 与 axe、相关文章下线后消失 |

性能：集成环境插入 300 篇各 1 万字示例文章，记录搜索与相关接口耗时（首次与之后），写入 verification.md。
e2e 在哪里跑：本机只单独跑 `e2e/post-search.spec.ts`；完整的 `make e2e` 由草稿 PR 上的 GitHub 检查跑，因为本机一次只能跑一套完整测试，几个 change 同时在做 —— 协调者定（2026-12-30）。
示例验收：线上文章很少，本地 `make dev` 与 e2e 用标题以「示例」开头的文章验收；上线后相关区块要到第 3 篇发布才出现。
