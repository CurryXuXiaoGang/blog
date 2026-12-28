# Design

## Context

见 proposal.md。现状：`content` 模块不存在，`api_v1` 为空路由组；站点首页是静态的标题与简介；线上 api、`/api/v1` 转发、`API_INTERNAL_URL`、发布时迁移与 PostgreSQL 16 由 `add-backend-runtime` 提供（按它 2026-12-27 尚未批准的规划写）：转发是 `next.config.ts` 的 rewrites，目标在构建时固化；回滚不跑迁移、不降库；迁移停在 0005。

线上情况（协调方 2026-12-27 只读核对）：共用数据库是 PostgreSQL 16.16，连接数与存储余量充足，共用栈已有告警；`www.curryxu.com` 不提供服务，主站只绑 `curryxu.com`，无需处理 `www`；curryxu.com 现行内容安全策略的 `connect-src` 只允许同源，须放行博客地址（协调方转告对方）。博客库是否为空查不到，以首次迁移为准；账号能否建表同样由 `add-backend-runtime` 首次发布的迁移先行验证（它的迁移链会建表）。

Next.js 16 文档（2026-12-27 查阅）确认：`permanentRedirect` 只能给 308；流式响应一旦开始状态码固定为 200，要真 404 应在 `proxy.ts` 里先判断；`trailingSlash` 默认把带斜杠的地址跳走，`skipTrailingSlashRedirect` 可关掉后自己处理；动态渲染页面自带 `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate`。

## Goals / Non-Goals

**Goals:** 三个能力的最小实现；渲染器可被以后的写作后台预览复用；下线立即生效；给 curryxu.com 首页提供最近三篇。

**Non-Goals:** 见 proposal.md。另外不做写入接口、种子数据脚本、页面缓存、客户端路由预取。

## Decisions

**D1 `integration-curryxu` 不在本 change 改，依赖 `add-backend-runtime` 的 D22。** 现有两个场景（接口契约只剩探针、新库只有 alembic_version）与本次新增接口和表冲突；`add-backend-runtime` 的规划已把它们放宽为「没有账号接口与账号表」。实施前合入 main 后核对，未合入则暂停。——备选：本 change 也改它（能力数再加一个）——来源：Agent 自定——依据：sdd-standard §2。

**D2 表结构。** `posts(id, title, summary, body_markdown, status, published_at, created_at, updated_at)` 与 `post_slugs(slug 主键, post_id 外键带索引, is_current, created_at, updated_at)`，`post_id` 上有 `is_current` 的部分唯一索引。当前与历史 slug 同在一张表，一个主键就保证全站唯一不复用。约束：状态取值、标题与摘要非空、非草稿必须有 `published_at`、slug 匹配 `^[a-z0-9-]{1,100}$`。两个触发器：`published_at` 有值后不可改；`post_slugs` 不可删、不可改 `slug` 与 `post_id`。——备选：`posts.slug` 列加历史表（跨表唯一做不到单一约束）；只在服务层校验（本期没有写入服务）——理由：BR-3、BR-4 在库里落实——来源：Agent 自定（协调）：建历史、表结构落实；两表合一、触发器、100 字符上限为 Agent 自定——依据：BR-2、BR-3、BR-4、arch.md §3 数据库约定。

**D3 后端放 `app/content/`**（models、repositories、services、schemas、routers），只依赖 `core`；不加 CORS 中间件。——来源：Agent 自定——依据：arch.md §3。

**D4 公开接口与缓存。** `GET /api/v1/posts`、`GET /api/v1/posts/{slug}`。响应模型用 camelCase。ETag 为响应正文的 SHA-256；`If-None-Match` 比较忽略 `W/`。200 与旧 slug 的 301 带 `Cache-Control: no-cache`，404 带 `no-store`。详情的旧 slug 返回 301（相对 `Location`）。`previous` 是更早一篇、`next` 是更新一篇，排序键 `(published_at, id)`。——备选：`max-age=300`（见 D16）；`no-store`（没有 304）——理由：BR-1 立即生效——来源：Agent 自定（协调）：两个接口、ETag、problem+json；具体头值与 301 为 Agent 自定——依据：arch.md §3 接口约定。

**D5 跨站读取只放行列表接口，来源可配置。** 列表路由里判断请求的 `Origin` 与配置项 `CORS_ALLOW_ORIGIN` 完全相等时加 `Access-Control-Allow-Origin`（200 与 304），200 与 304 带 `Vary: Origin`；不带凭证、不处理预检。——备选：CORS 中间件（会放开全部接口）；curryxu 服务端代取（要改对方后端）；来源写死在代码里（本地联调用不了）——**偏离基线：arch.md §7「只允许本站域名」**——来源：Agent 自定（协调）：只放行 curryxu.com、可配置、不用 `*`、不带凭证；只在列表路由判断为 Agent 自定——依据：arch.md §4、§7；人确认（owner 2026-12-27）：允许 curryxu.com 读文章列表。

公开约定（curryxu 仓库按此实现）：
- 浏览器打开首页时请求 `GET https://blog.curryxu.com/api/v1/posts?page_size=3`，地址不带结尾斜杠；`credentials: 'omit'`；不加任何自定义请求头（含 `If-None-Match`，否则触发预检而失败；浏览器缓存自己发起的校验不受影响）。
- 返回 `{items:[{slug,title,summary,coverImageUrl,url,publishedAt,updatedAt,readingMinutes}],page,pageSize,total}`。
- `url` 是文章完整网址，直接用作链接。`coverImageUrl` 是字符串或 `null`，本期恒为 `null`，对方按没有封面处理。
- 时间为 ISO 8601 UTC，展示按 `Asia/Shanghai`。
- 没有文章时 `items` 为 `[]`；请求失败时对方自行隐藏该区块。
- 对方不要把结果另存（localStorage、Service Worker 等），否则下线的文章会超出 D16 的时间。
- 依赖（不在本 change 做）：curryxu 仓库的内容安全策略 `connect-src` 要放行 `https://blog.curryxu.com`，放行前浏览器会拦下请求。
- 本地联调：博客侧运行 `CORS_ALLOW_ORIGIN=http://localhost:5174 PUBLIC_SITE_URL=http://localhost:3000 make dev`，主页请求 `http://localhost:8000/api/v1/posts?page_size=3`。

**D6 地址、301 与 404 全部在 `proxy.ts`。** 开 `skipTrailingSlashRedirect`，proxy 匹配除 `_next/` 与 `/healthz` 外的路径：
- 非 `/posts/` 路径带结尾斜杠（根路径除外）→ 308 去掉斜杠，保持现有行为（也避免后端的斜杠跳转把内部地址带给访客）。
- `/posts/<slug>` 或 `/posts/<slug>/`：slug 不合法 → 404；否则经生成的客户端查详情接口（不跟随跳转，超时 3 秒）。
  - 200：缺斜杠则 301 到带斜杠地址，否则放行。
  - 301：直接 301 到 `/posts/<新 slug>/`。
  - 404：改写到不存在的路由并置状态 404（显示根 not-found 页）。
  - 其他或超时：改写回原地址并置状态 503，页面就地显示读取失败。
- 查询串原样保留；`Location` 必须指向本站，不得出现容器内部主机名。
——备选：页面里 `permanentRedirect` / `notFound`（只能 308；流式下可能 200）；`trailingSlash: true`（全站改地址，`/healthz` 也被跳转）；`next.config` 静态跳转（旧 slug 在库里）——代价：每次看文章查两次接口，流量下可忽略。若实测 `NextResponse.rewrite` 的 `status` 不生效，503 改为 proxy 直接返回一段同文案的 HTML，404 同理，须记入 verification.md——来源：Agent 自定（协调）：301、真 404、保留斜杠；proxy 方案、503 为 Agent 自定——依据：BR-1、BR-2、design.md §6。

**D7 页面动态渲染、不缓存。** 首页与文章页每次请求向接口取数（`cache: 'no-store'`），接受 Next 默认的 `no-store` 响应头。现有 e2e 断言「首页 Cache-Control 不含 private、no-store」随之删去（该断言不对应任何规格场景）。——备选：ISR（下线后有残留）——来源：Agent 自定——依据：BR-1、arch.md §1。

**D8 Markdown 渲染器放 `features/post-reading/`，经 `index.ts` 导出，只在服务端运行。** 管线：`remark-parse` → `remark-gfm` → `remark-rehype` → `rehype-raw` → `rehype-sanitize`（默认 GitHub 白名单）→ 标题降级 → `rehype-slug` → `rehype-highlight` → 转成 React 元素（不用 `dangerouslySetInnerHTML`）。正文出现一级标题时全部标题降一级；目录取降级后的二、三级。任务列表复选框加「已完成 / 未完成」的读屏名称。高亮颜色复用现有令牌（关键字 `accent-text`、字符串 `success-text`、数字 `warn-text`、注释 `muted`，底色 `surface-warm`），不新增颜色。唯一客户端组件是复制按钮。文章链接用普通 `<a>`。——备选：`shiki`（体积大、内联色值绕过令牌）；丢弃全部原始 HTML（CommonMark 不完整）；客户端渲染（超 JS 预算）——来源：Agent 自定（协调）：服务端渲染、可复用；库与管线为 Agent 自定——依据：BR-5、arch.md §4、§6。

新依赖（全部只在服务端，不进浏览器包；版本与解包体积取自 npm，2026-12-27）：

| 包 | 用途 | 版本 | 许可证 | 体积 |
|---|---|---|---|---|
| unified | 处理管线 | 11.0.5 | MIT | 146 KB |
| remark-parse | CommonMark 解析 | 11.0.0 | MIT | 19 KB |
| remark-gfm | 表格、任务列表、删除线 | 4.0.1 | MIT | 22 KB |
| remark-rehype | 转 HTML 语法树 | 11.1.2 | MIT | 48 KB |
| rehype-raw | 解析原始 HTML | 7.0.0 | MIT | 13 KB |
| rehype-sanitize | 白名单消毒 | 6.0.0 | MIT | 21 KB |
| rehype-slug | 标题锚点 | 6.0.0 | MIT | 12 KB |
| rehype-highlight | 代码高亮 | 7.0.2 | MIT | 26 KB |
| hast-util-to-jsx-runtime | 转 React 元素 | 2.3.7 | MIT | 57 KB |
| highlight.js（经 lowlight 3.3.0，MIT；它只接受 11.11.x） | 语法定义 | 11.11.2 | BSD-3-Clause | 5.7 MB |

后端无新依赖。

**D9 阅读时长由后端算**，规则见 post-reading spec，不入库。更新日期仅当它在上海时区晚于发布日期时显示。——来源：Agent 自定。

**D10 首页版式照样图。** 一级标题在左上角，与站名左对齐。视口 ≥1024px 两栏：左「最新文章」列表卡片，右作者卡片（名字加简介）；更窄单栏，依次为标题、作者卡片、列表卡片。只写一份标记，DOM 顺序为标题、作者卡片（简介）、列表，用网格把作者卡片放到右列。两张卡片用 `surface` 底、`border` 边线、`radius-md`，无阴影，左边缘与站名对齐；空状态与读取失败文案在列表卡片里。作者名字不用 `<p>`，简介仍是 `main` 里第一个 `<p>`。每页 10 篇。与 `site-shell` 现有规格无冲突（它只规定一级标题对齐与页面边距）。——备选：单栏通栏（本规划原方案）——来源：人确认（主人批准的样图，协调方转达）——依据：docs/baseline/design.md §4、§8。
实现细节（Agent 自定）：右列宽度用新令牌 `--aside-width: 16rem`，列表占其余宽度。
列表里的文章标题链接用 `--fg`（浅色 #0F1011、深色 #F7F8F8）、静止时无下划线，悬停与键盘聚焦时出现下划线，聚焦时照常有焦点环（见 D19）。手机没有悬停，读者靠版式辨认：标题是每项第一行、字重 600、字号比摘要大（`--text-lg` 对 `--text-base`），下面接摘要、日期与阅读时长，项与项之间有分隔线。——来源：人确认（owner 2026-12-27：黑色，鼠标移上去才有下划线）；字号与字重取值为 Agent 自定。

**D11 文章页左对齐而非居中。** 正文栏最宽 `42rem`（新增令牌 `--reading-max`），靠左与页眉站名对齐；正文不加卡片底；≥1024px 目录在其右侧的卡片里（宽 `--aside-width`），更窄用默认收起、带边框的 `<details>`（两份标记按断点隐藏其一，不用脚本）。——**偏离基线：docs/baseline/design.md §4「阅读栏居中」**：现有 `site-shell` 规格要求每个页面正文与页眉左对齐，样图也是左对齐。——来源：人确认（主人批准的样图，协调方转达）；人确认（owner 2026-12-27）：正文靠左。

**D12 正文里的图片不写宽高**：Markdown 不带尺寸，只加懒加载与 `max-width: 100%`，外链图片照常显示。——**偏离基线：docs/baseline/design.md §5「图片写明宽高」**，由以后的 `media` 能力解决；本期没有写入途径，线上无图。——来源：Agent 自定；人确认（owner 2026-12-27）：图片不写尺寸。

**D13 本期不引入 CloudFront，改 arch.md §1 那一行**（实施任务）。

| 项 | 这次引入 | 先不引入 |
|---|---|---|
| 证书 | 须在 us-east-1 另建 ACM 证书（多一个跨 Region 栈） | 无 |
| DNS | `blog.curryxu.com` 从 ALB 切到分发，切换有生效窗口 | 不动 |
| 源站保护 | ALB 与「我的秘书」共用，不能收紧安全组，只能靠规则校验秘密请求头 | 不动 |
| 下线与 BR-1 | 缓存残留，须靠 `no-cache` 或主动失效 | 天然立即生效 |
| CI 权限 | 部署角色要加 CloudFront、us-east-1 ACM 权限 | 不变 |
| 手动步骤 | 主人要重跑权限脚本并核对切换 | 无 |
| 费用 | 此流量约在免费额度内 | 0 |
| 收益 | 静态资源就近、源站减负 | 百级用户、并发低于 50，收益很小 |

推荐先不引入；出现性能指标不达标或访问量明显增长时另开 change。——来源：Agent 自定（协调）——**偏离基线：arch.md §1「首个有可缓存内容的 change 引入」**。人确认（owner 2026-12-27）：不加 CloudFront。

**D14 线上只能看到空状态。** 测试自己插数据；实施时用示例数据生成手机宽度截图给主人看（不入库、不进仓库）。——来源：Agent 自定（协调）。

**D15 首页 `page` 不合法或超范围返回 404**（首页在服务端直接 `notFound()`，该页没有 Suspense 与 `loading.js`）。——备选：跳回第 1 页——来源：Agent 自定。

**D16 下线后多久消失：用「不缓存、只用 ETag 校验」。** 时间从下线写入数据库起算。

| 看到文章的地方 | 短缓存（`max-age=300`） | 不缓存、只用 ETag 校验（`no-cache`，推荐） |
|---|---|---|
| curryxu.com 首页，重新加载或新打开 | 最长 5 分钟 | 下一次加载即消失 |
| 博客首页列表、文章页，重新加载或点链接进入 | 页面不缓存（D7），下一次请求即消失 | 同左 |
| 博客公开接口（短缓存只用于列表接口） | 列表最长 5 分钟，详情下一次请求即消失 | 下一次请求即消失 |
| 任何已经打开、没刷新的页面 | 直到刷新或关闭 | 同左 |

两个方案下，浏览器「后退」都可能直接显示之前的画面，直到刷新。文章页旧地址的 301 带 `Cache-Control: no-cache`，避免浏览器长期记住跳转。文章与分页链接用普通 `<a>`，不走客户端路由缓存。线上没有 CDN（D13），缓存只在浏览器里。

推荐 `no-cache`：符合 BR-1，不需偏离；代价是 curryxu.com 首页每次打开都向源站问一次（数据没变时回 304、不传正文，但仍查一次库），百级用户下可忽略。
主人可以换成短缓存：列表接口改 `Cache-Control: public, max-age=300`，5 分钟内的重复请求不再到源站；代价是下线的文章在 curryxu.com 首页最长再留 5 分钟，**偏离 prod.md §4 BR-1**，须主人批准，并改 post-listing 的缓存需求与场景。
——备选：见上表——来源：Agent 自定（协调方提出可缓存几分钟，并要求比较与推荐）——依据：prod.md §4 BR-1、arch.md §3；人确认（owner 2026-12-27）：下线立即消失，不做缓存。

**D17 给 curryxu.com 的字段放在现有列表接口上。** 列表与详情的条目加 `url`（`PUBLIC_SITE_URL` + `/posts/<slug>/`）与 `coverImageUrl`（本期恒为 `null`，不加表字段、不做上传，由以后的 `media` 能力填）。——备选：另开一个给 curryxu 用的接口（多一份契约）；让对方自己拼网址——来源：Agent 自定（协调）：完整链接、封面图地址恒空；复用列表接口、详情也带这两个字段为 Agent 自定——依据：arch.md §3。

**D18 两个配置项与线上注入。** `core/config` 新增 `CORS_ALLOW_ORIGIN`（默认 `https://curryxu.com`）与 `PUBLIC_SITE_URL`（默认 `https://blog.curryxu.com`），只接受 `http(s)://主机[:端口]`，拒绝 `*`、路径与结尾斜杠。线上在 `deploy/cfn/app.yaml` 的 api 容器 `Environment` 里写字面值 `CORS_ALLOW_ORIGIN=https://curryxu.com`；`PUBLIC_SITE_URL` 用默认值。`release.sh`、`rollback.sh` 不改、不多传参数。——备选：模板参数带默认值（更新已有栈时未传的参数沿用旧值，改默认值不生效）；SSM（要加权限）；只靠代码默认值（线上看不出放行了谁）——来源：Agent 自定（协调方要求可配置、尽量不让脚本多传参数）——依据：arch.md §1（非敏感值写任务定义环境变量，已批准偏离）、§4。
**D19 列表里的文章标题是链接样式的例外，本 change 因此改第 4 个能力 `site-shell`。** `site-shell`「链接可辨识」要求正文链接带下划线并用链接色；MODIFIED 该需求，只给首页文章列表里的标题链接开例外，原有场景全部保留。分页、上一篇与下一篇、目录、正文链接不变。`docs/baseline/design.md` §5「文章卡片」一行随实施修改。——备选：另开一个只改 `site-shell` 的小 change，排在本 change 之后实施，可守住 3 个能力；不选，理由：改动很小，单开一个 change 要多走一轮规划、验证和归档。沿用全局链接样式（不开例外）：owner 不要。——超出 sdd-standard §2 的 3 个能力上限（先例：`update-login-to-curryxu-com` D11）。**偏离：sdd-standard §2（已批准）。** 来源：人确认（owner 2026-12-27）：标题样式与超出 3 个能力的上限。

**D20 样式检查测试为 D19 开一个例外。** plan 的改动清单漏了 `apps/web/src/styles/no-hardcoded-values.test.ts`：它只许页眉样式给链接写 `text-decoration: none`，与 D19 冲突。只放行 `features/post-listing/PostList.module.css` 里的 `.titleLink`，仍要求它有 `:hover` 与 `:focus-visible` 下划线；原有断言不删，另加自检。实施时先提交后提问，今后放宽任何检查须先问。——备选：改类名让检查看不见它（绕过检查，不取）——来源：协调者决定，owner 2026-12-28 批准（待办 79 事件 e1980）——依据：owner 2026-12-27 批准的 D19 与 `site-shell` delta。

**D21 可横向滚动的表格容器与代码块可键盘聚焦，lint 规则按行关闭。** `jsx-a11y/no-noninteractive-tabindex` 与本规划要求的 `tabIndex=0` 冲突：只在 `renderMarkdown.tsx` 的表格容器和 `CodeBlock.tsx` 的 `pre` 两行加 `eslint-disable-next-line`（理由：可横向滚动的内容要能用键盘滚动，axe `scrollable-region-focusable` 要求），`eslint.config.mjs` 不改。两处都用 `role="group"`（不用 `region`：代码块多，会塞满读屏的地标列表）；表格名称「表格」，代码块名称「代码，<语言>」，没有语言时「代码」。——备选：给该规则的 `roles` 加 `region`（放开全仓库）——来源：协调者决定，owner 2026-12-28 批准（待办 79 事件 e1980）。

**D22 实施中的细节决定。** 均在规格之内，不改批准的做法与对外约定——来源：Agent 自定，G2 请过目。
- 接口：超出末页返回空 `items`；时间一律转 UTC；格式不合法的详情 slug 不查库直接 404；来源配置的格式按 D18 收紧（拒绝查询串、片段、用户名段与非法端口）。
- 首页：只有一页时不显示分页；`page` 超过可精确表示的整数返回 404；「重试」用 `next/link`（与 `not-found.tsx` 一致）。
- proxy：只有 `/posts/<一段>` 视作文章地址；接口 301 缺少合法 `Location` 时按读取失败 503；跳转目标折叠前导斜杠；503 页的「重试」保留查询串（编码可能被规范化）。
- 渲染器：标题锚点加 `user-content-` 前缀，空锚点用 `section`、重复加序号；`source` 不保留任何属性；`style` 内容整段丢弃；脚注区标题与返回链接用中文。
- 文章页：浏览器标题就是文章标题；目录两份都在正文之前（宽屏靠网格放右侧，键盘先经过目录）；脚注区标题视觉隐藏。
- 手机触控高度：复制按钮、目录、分页、重试、列表标题、上下篇链接在小于 1024px 时高度至少 44px（design.md §7）。

**D23 verify 之前的收尾。**——来源：协调者决定，2026-12-28，见待办 79。
- 读取失败留日志：proxy 回 503、首页读列表失败、文章页第二次读取失败时各记一条 `warn`（`lib/logging`）。只记事件名、页面、原因（状态码或异常类名）、通过校验的 slug；不记 Cookie、请求头、查询串、响应正文；404 不记。（协调者决定，owner 2026-12-28 批准）
- 手机上首页列表：标题链接改用上下内边距凑够 44px（不再用 `min-height`），同时减小条目上下内边距与摘要上边距，一行与两行标题的间距一致。
- 任务列表的复选框与正文左对齐；嵌套的任务列表仍缩进。
- 页面第二次读取失败时保留两次读取的做法，加 robots `noindex`（`post-reading` / 文章读取失败；该规格补充：协调者决定，owner 2026-12-28 批准）。

**D24 收尾中的实现细节。**——来源：Agent 自定。
- 日志辅助与 slug 格式放在 `lib/read-failure.ts`，proxy 与两个页面共用；事件名 `read-failed`，`page` 取 `proxy`、`home`、`article`。
- `reason` 是 HTTP 状态码，没有响应时是异常类名（超时记成 `DOMException`，看不出是超时）；200 但响应体解析不了时记 200。
- 404 一律不记，包括首页读列表时接口回 404。接口整个不可用时，一次文章请求会记两条（proxy 与页面）。
- 手机列表：标题链接上下内边距 `--space-3`，条目上内边距 `--space-1`、下内边距保持 `--space-4`（不让日期行贴着分隔线），摘要上边距 `--space-1`。任务书写「减小上下内边距」，下边距没有减。
- 嵌套任务列表缩进 `--space-6`；任务列表里混入的普通项同样缩进，避免圆点出栏。
- 404 页面的 `generateMetadata` 同样返回 `noindex`（Next 本来就对 404 加）。

**D25 按 owner 批准的样图对齐。** 摘要与作者简介用 `--fg-2`；「最新文章」下加 1px 分隔线；上一篇、下一篇在 640px 以上两栏、下一篇右对齐，标签单独一行、去冒号；任务列表去圆点。`plan.md` 不改。——来源：协调者决定，2026-12-28，见待办 79；依据 owner 2026-12-27 批准的样图。

实施中改写的两处既有断言：`renderMarkdown.test.tsx` 的代码块头部文本改为精确比对含「复制」按钮的完整文本，并断言只有一个按钮；`Article.test.tsx` 的上下篇文本去掉冒号。——来源：Agent 自定。

**D26 verify 之后的修改。**——来源：协调者决定，2026-12-28，见待办 79。
- 后端关掉 FastAPI 的 `redirect_slashes`：带斜杠的接口地址直接回 404 problem+json，不再 307 到任务内地址（D6「`Location` 必须指向本站」）。经站点访问时，`/api/v1/posts/` 仍由 proxy 以 308 去掉斜杠到本站的 `/api/v1/posts`；`/api/v1/posts%2F`、`/api/v1/posts/<slug>%2F` 是 404。后端直连时 `/healthz/`、`/readyz/` 也是 404。
- 后端访问日志只记路径，不记查询串；方法、状态码与脱敏处理不变。（协调者决定，e1977 已告知 owner，owner 2026-12-28 通过时没有提异议。告知时没说明只限后端，已在待办 79 事件 e2005 向 owner 更正。）这一条只对后端日志成立：网页容器连不上后端时，Next 自带的转发会把完整地址（含查询串，不含 Cookie）写进错误日志。第一步上线时就是这样，本次不改：不是本次引入，只在后端出故障时出现，公开接口的查询参数只有页码和每页条数，日志在 owner 自己的 AWS 账号里；要改就得改写全局 console 或换掉转发方式，风险大于收益。以后处理，见待办 91。
- 首页「还没有文章」居中、用 `--fg-2`，上 `--space-6`、下 `--space-3` 留白（样图 22px、12px 取最近的令牌）；读取失败的提示与「重试」同样居中、同样留白，颜色不变；翻页一行居中。只有一页时仍不显示翻页。（居中两处：协调者决定，e1977 已告知 owner，owner 2026-12-28 通过时没有提异议）

**D27 畸形嵌套的正文结构。** 消毒去掉 `math`、`svg` 等外层后，可能留下浏览器会改写的结构（如 `<p>` 里套表格），使文章页报 React 418。消毒之后再跑一次已有的 `rehype-raw`，按 HTML 规则重建树：按节点喂给解析器，不重新解析文本，不放宽消毒，不加依赖；解析器会吃掉 `<pre>` 之后的第一个换行（隔着 `<code>` 等开始标签也照吃），所以每次 `rehype-raw` 之前给每个 `pre` 无条件补一个换行供它吃；手写 `<pre>` 开头有空行又跟着行内标签时，把开头那段文字包进 `span`，避免服务端 HTML 里换行紧跟 `<pre>`。——来源：Agent 自定（协调者要求先试、改动小则改）；无条件补换行的做法由协调者给出（2026-12-28，见待办 79），`span` 包装为 Agent 自定。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §1 技术栈 | Next 16、FastAPI、SQLAlchemy 异步、Alembic | 否 |
| arch.md §1 CloudFront | 本期不引入并改该行 | **偏离**，D13（owner 2026-12-27 批准） |
| arch.md §2 绿灯 | 每个 Task 跑 `make check`，页面行为跑 `make e2e` | 否 |
| arch.md §3 分层与前端结构 | D3、D8；接口经生成客户端 | 否 |
| arch.md §3 接口与数据库约定 | 分页、problem+json、ETag、不暴露自增 id、外键索引、只扩展 | 否 |
| arch.md §4 编码规范 | 外部调用带超时；无 `dangerouslySetInnerHTML`；配置只来自环境变量并校验（D18） | 否 |
| prod.md §4 BR-1 | 下线后下一次请求即消失（D16） | 否；改用短缓存才偏离 |
| arch.md §5 测试 | 见 Test Strategy；数据库用真实 PostgreSQL | 否 |
| arch.md §6 JS 预算 | 仅复制按钮；e2e 量体积 | 否 |
| arch.md §6 Lighthouse、LCP | 服务端渲染、无字体与大脚本；仓库尚无 Lighthouse CI | 基线工具未落地，记入 Open Questions |
| arch.md §7 消毒 | D8 | 否 |
| arch.md §7 CORS | D5 | **偏离**，D5（owner 2026-12-27 批准） |
| design.md §2 令牌 | 不写死色值字号；仅增 `--reading-max`、`--aside-width` | 否 |
| sdd-standard §2 规模上限 | tasks 14 条、plan 9 个 Task、4 个能力 | **偏离**：4 个能力（D19），owner 2026-12-27 批准 |
| design.md §5 链接 | 列表里的文章标题按 D19 例外，其余链接不变 | 否（`site-shell` 规格同步开例外） |
| design.md §5 文章卡片 | 该行补充标题的颜色与下划线规则 | 基线修改，owner 2026-12-27 批准 |
| design.md §4 阅读栏 | 宽 42rem 但左对齐 | **偏离**，D11（owner 2026-12-27 批准） |
| design.md §4 圆角与层级 | 首页卡片与目录用 `surface`、`border`、`radius-md`，无阴影 | 否 |
| design.md §5 图片宽高 | 懒加载、限宽 | **偏离**，D12（owner 2026-12-27 批准） |
| design.md §5 目录、代码块、分页、卡片 | 按 specs；文章卡片无标签（二期） | 否 |
| design.md §6–§8 状态、可访问性、响应式 | 空、错误、404 状态码一致；axe；320px | 否 |
| design.md §9 文案 | 简体中文，日期 `YYYY-MM-DD` | 否 |
| prod.md AC-1、AC-6 | 已写场景 | 否 |
| prod.md AC-2 至 AC-5 | 不适用：无登录功能、无外部服务或长任务、无按用量计费、无个人数据 | 否 |

## Risks / Trade-offs

- [proxy 查到文章、页面二次取数失败时回 200 带读取失败提示，而不是 503] → D6 两次取数固有，时间窗很小；页面加 `noindex`，规格已补场景（D23），owner 2026-12-28 批准。
- [库只保证每篇至多一个当前 slug，规格要求恰有一个] → 本期没有写入入口；写作后台负责保证。
- [正文嵌套极深时渲染抛错；阅读时长在个别写法下少算、大量未闭合注释时变慢] → 只有作者能写正文；写作后台开放写入前处理。
- [文章页本期无法线上验收] → 本地 e2e 加截图；写作后台上线后补验收（写入 Workflow follow-up）。
- [框架自身脚本接近 150 KB 预算] → 实施第一个页面任务就量一次；超出则停下报告，不放宽阈值。
- [Next 改写状态码或相对 Location 行为与文档不符] → e2e 先写失败测试；退路见 D6。
- [`add-backend-runtime` 的实现与其规划不一致] → 实施第一步核对，不一致先更新本 change 的产物。
- [回滚到接入后端之前的版本时没有 api] → 那个版本的首页本来就是静态页，不受影响。
- [curryxu.com 放行内容安全策略之前读不到列表] → 协调方转告对方；不挡本 change 发布。
- [highlight.js 增大站点镜像、渲染占 CPU] → 现有镜像资源检查（512 MB）继续把关。
- [超长正文每次请求都渲染] → 单作者低流量，可接受。
- [外链图片向第三方暴露读者 IP] → 仅作者能写正文；`media` 能力落地后改为本站图片。

## Migration Plan

发布顺序由现有流程保证：先迁移（只加两张表），再发应用。回滚应用到上一镜像即可，表保留；不执行降级迁移。新增公开地址 `/posts/<slug>/`、`/?page=N`；现有地址行为不变。api 容器多一个环境变量（D18），回滚到旧镜像时它被忽略。主人无需新增手动步骤，只需照常批准 production。

发布出问题时用 `deploy/deploy.sh rollback` 换回旧镜像。不要整体 revert 合并提交：已经在线上执行过的迁移文件不能从仓库里删掉，否则下一次发布会卡在迁移这一步，线上仍是旧版本。确实要撤掉功能时，保留迁移文件，只撤其他代码。（协调者决定，e1977 已告知 owner，owner 2026-12-28 通过时没有提异议）

## Test Strategy

| 层 | 证明的场景 |
|---|---|
| 后端单元 | 阅读时长（中英混合、极短与空）；来源配置的校验（拒绝 `*`） |
| 后端集成（真实 PostgreSQL） | post-content 全部场景（对外页面部分见 e2e）；两个接口的字段（含 `url`、`coverImageUrl`）、分页、空列表、参数错误、缓存与 304、下线即时生效、CORS 头（含换来源、带 Cookie）、301 与 404、405；迁移升级与 `alembic check` |
| 前端单元与组件 | 列表项与日期时区、分页链接、空状态与读取失败文案、Markdown（GFM、标题降级、消毒）、目录数量、上下篇文案、复制成功与失败、proxy 的分支判断 |
| 端到端（库里插数据） | 首页版式（1280 与 1024px 两栏、1023 与 375px 单栏、对齐、卡片样式、阅读顺序）、首页排序与分页与 404、草稿下线不可见、301 与 404 状态码（含爬虫 UA）、`/healthz` 与 `/login/`、503 与重试、列表标题链接的颜色与下划线（静止、悬停、聚焦，浅深两色；分页链接仍带下划线）、目录断点、剪贴板、320px、axe 双主题、脚本体积、经站点转发的 CORS 头 |
| 产物检查 | `make api-contract`；模板断言 api 的 `CORS_ALLOW_ORIGIN`；站点镜像检查增加「跳转 Location 不含内部主机名」 |

测试名包含 Requirement 或 Scenario 名称。

## Open Questions

- 线上 ALB 是否原样传递 `Origin`、`If-None-Match`、`ETag`：上线后用冒烟请求确认。
- arch.md §5、§6 的 Lighthouse CI 尚未落地，由哪个 change 引入。
