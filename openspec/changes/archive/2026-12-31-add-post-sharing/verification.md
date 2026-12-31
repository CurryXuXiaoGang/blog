# Verification: add-post-sharing

## Implementation Evidence

时间：2026-12-31。代码 commit：`8ba9773`（含合并 `origin/main` 4b4f173）。下表标 `2a710d5` 的结果是复查小改之前跑的；小改只动测试名、测试断言和一处没人用的导出，改后重跑的结果单列在表后。GitHub 上跑的是 `2a710d5`，不含 `8ba9773`。测试用真实 PostgreSQL 容器与本地假服务，没有访问 AWS，没有向线上站点发请求。

### 命令与结果（本机）

| 命令 | 结果 |
|---|---|
| `pnpm --dir apps/web exec vitest run` | 71 个文件、2466 passed（`2a710d5`） |
| `uv run --directory apps/api pytest tests/unit tests/integration/test_feeds_api.py` | 920 passed（`2a710d5`） |
| `make lint` | 通过（`2a710d5`；ruff check / format，ESLint，Prettier） |
| `make typecheck` | 通过（`2a710d5`；mypy 146 个文件无问题，`tsc --noEmit`） |
| `.sdd/scripts/check.sh` | 通过（`2a710d5`；schema 有效，`validate --all --strict` 14/14，归档 34/34） |
| `make api-contract` | PASSED（`2a710d5`） |
| `bash deploy/tests/run.sh` | 通过 132 / 失败 0（`2a710d5`） |
| `uv run --directory apps/api pytest`、vitest（`make test` 全量） | Task 1 时在 `d39fd55` 通过（pytest 1528，Vitest 2258）；之后本机没有再跑后端全量 |
| `make check` | **本机没有跑**（协调者改的安排），由 GitHub 在该 PR 上跑，对应提交 `2a710d5`；结果本会话没有看到 |
| `make e2e`（完整） | **本机没有跑**，由 GitHub 在该 PR 上跑（`2a710d5`）；结果本会话没有看到 |

复查小改之后（`8ba9773`，本机重跑）：`vitest run` 71 个文件、2469 passed；`make lint`、`make typecheck` 通过；`.sdd/scripts/check.sh` 通过（14/14，归档 34/34）；`openspec validate add-post-sharing --strict` 通过。`htmlLimitedBots` 临时改窄时新增的 3 条 UA 用例失败，还原后通过。微信、飞书的 UA 是按其格式写的，不是从真机抓的。`sharing.spec.ts` 只改了测试名，改后没有重跑。

### 端到端（本机，只跑新增和改过的文件）

| 运行 | 结果 |
|---|---|
| Task 7：`sharing`、`tap-target`、`footer`、`keyboard`，实现撤下时（RED） | 12 failed（页脚、robots.txt、说明页、点击范围），按预期 |
| Task 7：上述加 `language`、`write-language`、`account`（`58a8e90`，含临时截图用例） | 130 passed |
| 评审后：`sharing`（`5ee5b64`） | 13 passed（含临时用例） |
| Task 8：`sharing`、`post-quality`、`post-language` 加临时记录用例（`2a710d5` 的内容） | 28 passed，4 skipped（截图用例） |

### 先证明的两件事（plan Task 1）

**页头**：UnknownBot/1.0 取文章页，title、description、canonical、og:title、og:image 都在 `</head>` 之前；不存在的文章 404，接口停掉时 503（e2e `元信息直接在页头`）。注意：改动之前，未开 `htmlLimitedBots` 时 title 就已经在 head 里（本站页面与元信息等的是同一次读取），所以这条 e2e 改前就通过；守住该配置的是 `next-config.test.ts`。

**经站点的缓存语义**（端口 3100，`d39fd55`）：

| 请求 | 状态 | 头 |
|---|---|---|
| GET /sitemap.xml、/feed.xml | 200 | etag，`cache-control: no-cache`，`application/xml`、`application/atom+xml; charset=utf-8` |
| 带 If-None-Match | 304 | 同一 etag |
| HEAD | 200，无正文 | 同一 etag、content-length |
| 超过限额 | 429 | `cache-control: no-store`，`retry-after: 60` |

`/api/v1/posts`（大于压缩阈值）经站点为 gzip，强 ETag 保留，304 有效。经 rewrite 转发的响应（含原有的 `/api/v1/*`）不带 `Strict-Transport-Security`：原来就如此，本次不改。

**各平台 User-Agent**（本机站点的文章页，`2a710d5`）：飞书、微信、Slack、X、Facebook 都是 200，title、description、canonical、og:title、og:image、twitter:card 均在 `</head>` 之前。这只说明页头读得到，不说明各平台会不会显示卡片。

### 首屏脚本与打开时间

**和 main 比的首屏脚本 gzip 总数与 0.25 核打开时间：本会话没有量成，由独立复查量**（协调者 2026-12-31 定）。本会话排锁的量测进程在轮到之前被终止（exit 143，原因不明），没有产出结果。

本会话已经量到的数字（口径各不相同，不能互相相减）：

| 对象 | 量法 | 结果 |
|---|---|---|
| 改动前 `03772a4`，文章页 | 仓库的网站与后端镜像，网站容器 0.25 核 / 512 MB，页面里的脚本逐个 gzip -9 后相加 | 8 个脚本，原始 483,666 字节，gzip 146,367 字节（gzip -6：146,671） |
| 改动前 `03772a4`，打开时间 | 同一容器，预热 20 次后 3 轮各 50 次 curl | TTFB p50 44.5 / 36.4 / 26.7 ms，p95 181.5 / 163.1 / 97.2 ms；首个请求 TTFB 875 ms；浏览器 DOMContentLoaded 中位 89 ms，load 207 ms |
| 分支（`2a710d5` 的内容），文章页 | e2e `post-quality` 自己的统计 | 8 个脚本，gzip 146,816 字节（预算 153,600） |

改动前的基点是 `03772a4`，不是现在的 main；分支一侧没有打开时间数字。

### 协调者定的几条（2026-12-31，不是 owner 定的）

- 测试排锁：后端单个或几个测试文件、vitest、lint、typecheck、`openspec validate` 不排锁；e2e、check、全量测试、限 CPU 测速仍排锁。每个 Task 提交前不再跑 `make test` 全量（与 CLAUDE.md「绿以全量测试命令为准」不同），全量由 GitHub 跑。
- `make check` 本机不跑，由 GitHub 在 PR 上跑。
- `post-authoring/serverReasons.json` 加一行 `"curry 的博客": null`（D26）。
- 能力数 5 个，超过 sdd-standard §2 的 3 个。
- ESLint「文字表可写中文」清单与 `lint-rules.test.ts` 加 `app/subscribe/messages.ts`（D27）。
- 期间合并了 `feature/add-post-language`（e9507e6）与 `origin/main`（4b4f173），无冲突。

### TDD

各 Task 先看到失败再改。没有先失败过的用例（只守住已有行为或补钉）：UnknownBot 页头 e2e、读取失败与打不开分页「没有 canonical」的几条、手机宽度复制按钮 ≥44px（原样式已是 48px）、缺语言时 og:locale 与 JSON-LD、`lint-rules.test.ts` 新增两条、Task 8 的端到端断言。

### 复查

Task 1 至 8 各自单独复查，发现并改掉：两个测试名不含 Requirement 名（`ad1146d`）。整分支复查按任务书不在本会话做。协调者转来独立复查第一步的结论：CRITICAL 0 / WARNING 0 / SUGGESTION 4，四条都按补充 9 改了（htmlLimitedBots 加微信、飞书的 UA；规格写明读取失败时不给 og 字段；删两个没人用的导出；两个场景的测试名对上场景名）。

记录在案的小问题（复查看过，认为不必现在改）：订阅源限额用例依赖真实时钟；`published_at` 相同时按 id 排序没有测试；`PUBLIC_SITE_URL` 为空串时页面会报错（后端启动时就拒绝该值）；标签页、归档页读取失败用例没有断言标题与简介仍在；按位置取列；说明页那条断言。

### 基线自检

| design.md Baseline Compliance 条款 | 依据 | 结论 |
|---|---|---|
| arch §1 技术栈 | 依赖清单与锁文件没有变化（`git diff origin/main...HEAD` 不含） | 符合 |
| arch §3 分层、公开 GET | SQL 只在 `repositories.py`（评审核对）；`make api-contract` PASSED；缓存与限流见上表 | 符合 |
| arch §3 迁移 | 没有迁移 | 符合 |
| arch §4 消毒 | JSON-LD 把 `<` 写成 `\u003c`，XML 由序列化器转义并去掉非法字符；`post-authoring` 只有 D26 那一行 | 符合 |
| arch §5 测试 | 下面的覆盖表 | 符合 |
| arch §6 首屏 JS | `post-quality` 146,816 字节 gzip，预算 153,600 | 预算内；和 main 比由独立复查量 |
| arch §7 输入与隐私 | 没有第三方脚本与 Cookie；参数化查询 | 符合 |
| 设计基线：链接与点击范围、移动端 44px | `tap-target`、`sharing` e2e；axe 浅色深色 | 符合 |
| prod BR-1 / AC-1、AC-6 | 草稿、下线、未更新改动不进 sitemap 与订阅源（pytest 集成、e2e）；空状态与读取失败有用例 | 符合 |
| 公开仓库 | 对分支各提交新增行（3277 行）按邮箱、AWS 密钥 ID、私钥、12 位账号号、本机路径、常见令牌、口令赋值、金额做模式匹配：只命中装饰器与 `Co-Authored-By` 的 noreply 地址。本机没有 gitleaks，CI 里另跑 | 符合 |

### Scenario → 测试

| capability / Requirement | Scenario | 测试 |
|---|---|---|
| seo / 标题与简介 | 文章页；固定文案随界面语言 | 各页 `page.test.tsx`、`subscribe/page.test.tsx` |
| seo / 规范地址与收录 | 各类页面的 canonical；不收录；读取失败 | 各页 `page.test.tsx`、`page-metadata.test.ts`；`/search`、写作页沿用原有用例 |
| seo / 元信息直接在页头 | 名单之外；状态码不变 | `sharing.spec.ts`、`next-config.test.ts` |
| seo / 分享卡片字段 | 中文文章；语言取值；读取失败时不给分享字段 | 各页 `page.test.tsx`、`page-metadata.test.ts` |
| seo / 分享图的选择 | 第一张合格的图；边界尺寸；匿名可读 | `shareImage.test.ts`、文章页用例、`sharing.spec.ts` |
| seo / 结构化数据 | 字段取值；标题含标记字符 | `articleJsonLd.test.ts`、文章页用例、`sharing.spec.ts` |
| seo / 爬虫规则文件 | 内容；不挡页面与图片（按三行内容判断） | `sharing.spec.ts` |
| seo / 站点地图及缓存限流 | 全部场景 | `test_feeds_api.py`、`test_feeds_xml.py`、`sharing.spec.ts` |
| feeds / 订阅源内容、语言、只含已发布、始终合法、缓存限流 | 全部场景 | `test_feeds_api.py`、`test_feeds_xml.py`、`sharing.spec.ts` |
| feeds / 发现与页脚链接 | 发现链接；文字与顺序 | `sharing.spec.ts`、`SiteFooter.test.tsx`、`footer`、`language` spec |
| feeds / 订阅说明页 | 中英文；复制；没有脚本；窄屏与可访问性 | `subscribe/page.test.tsx`、`sharing.spec.ts` |
| site-shell / 页脚点击范围 | 三个场景 | `tap-target.spec.ts` |
| site-language / 页眉与页脚 | 页脚三个链接 | `language.spec.ts`、`SiteFooter.test.tsx` |
| taxonomy / 首页入口 | 页脚不增加标签、归档入口 | 页脚链接全量断言（`SiteFooter.test.tsx`、`footer.spec.ts`） |

## OpenSpec Verify

时间：2026-12-31。commit：`7716ce1`。由没有参与写代码的独立会话做（新上下文）；第一步基于 `2a710d5`，之后只复核 `2a710d5..7716ce1`。

### 结果

| 维度 | 结果 |
|---|---|
| Completeness | 13/13 任务；增量需求 19 条都有实现 |
| Correctness | 19/19 需求与规格一致；场景都有测试 |
| Coherence | 实现与 design 的决定一致；代码写法与现有模式一致 |

- CRITICAL：0
- WARNING：0
- SUGGESTION：第一步提了 4 条，`8ba9773` 与 `7716ce1` 已全部处理，没有遗留。
  1. `htmlLimitedBots` 单测只验一个编造的 UA → 加了微信、飞书的 UA；把正则临时改成 `/bot/i`，新用例失败。
  2. 读取失败时首页、标签、归档没有分享字段，规格没写 → 规格、design 补了例外和场景，测试加了断言；临时让三页在读取失败时带 og 字段，各自的用例失败。规格与代码一致。
  3. 两个导出没人用 → 已删，`tsc` 通过。
  4. 两个场景没有同名测试 → 已改名。

### 复核 `2a710d5..7716ce1`

页面与组件代码没有改动（非测试文件只删了两个导出）；测试的改动只有新增断言、新增用例和改名，断言没有减少。

### 本机证据（`7716ce1`）

| 命令 | 结果 |
|---|---|
| `pnpm --dir apps/web exec vitest run` | 71 个文件、2469 passed |
| `pnpm --dir apps/web exec eslint .`、`prettier --check .`、`tsc --noEmit` | 通过 |
| `uv run pytest tests/unit tests/integration/test_feeds_api.py` | 920 passed |
| `uv run ruff check .`、`ruff format --check .`、`mypy .` | 通过 |
| `openspec validate add-post-sharing --strict` | 通过 |

GitHub PR 23 上 `2a710d5` 的 `check`、`make-check`、`e2e`、`security` 四项全部通过（任务 5.1、5.2 的全量证据）。`2a710d5` 之后的提交还没有推送，GitHub 没有跑过。

### 第一步的实测（`2a710d5`，本机只起数据库、后端、站点）

- 草稿、下线、未更新的改动：站点地图、订阅源、首页、标签、归档、文章页都没有；404 页的 head 只有站名、noindex 和订阅发现链接；下线后带旧 ETag 得 200。
- Googlebot、facebookexternalhit、Twitterbot、Slackbot、WhatsApp、微信、飞书、编造的 UA：字段都在 head，404 状态不变。
- 规范地址逐个对过规格；改地址的旧文章 301 并保留查询参数。
- 标题、摘要、标签含脚本结束标记、注释开头、引号、表情、非法 XML 字符：页面无注入，JSON-LD 与两个 XML 可解析。
- 经站点：304、HEAD、`no-cache` 保留；第 121 次请求 429，带 `Retry-After` 与 `no-store`。
- 临时改坏实现 16 处（覆盖外泄、收录、分享图、JSON-LD 与 XML 转义、缓存限流、条目 id），全部被测试抓到，已还原。

浏览器核对、首屏脚本、打开时间、新旧混跑、镜像构建的结果见 PR 23 正文。

## Baseline Compliance

对照 `docs/baseline/arch.md`、`docs/baseline/design.md`，commit `7716ce1`。

| 条款 | 结论 |
|---|---|
| arch §4 Python：ruff、mypy strict、SQL 不拼接、router 不访问数据库 | 符合 |
| arch §4 TypeScript：strict、不散落 fetch、`dangerouslySetInnerHTML` 经转义 | 符合（JSON-LD 一处，`<` 转义，带理由的 lint 豁免） |
| arch §5：每个场景有测试，测试名含需求或场景名；用真实 PostgreSQL | 符合 |
| arch §6：文章页首屏 JS ≤ 150 KB | GitHub 的 e2e 预算用例通过；和 main 比见 PR 23 正文 |
| arch §7：无第三方脚本、无新 Cookie、不多收数据；参数化查询；无新依赖 | 符合，隐私政策不用改 |
| design §2 令牌 | 说明页样式的颜色、字号、间距、圆角都用令牌 |
| design §5 页脚订阅链接 | 符合 |
| design §7、§8、§10：44px 点击范围、320px、浅色深色、字号 200%、axe | 现有 e2e 覆盖 320px、深浅色、axe 与点击范围；字号 200% 等完整组合见 PR 23 正文 |
| design §9 文案中英两套 | 符合；原有中文文字没有改动 |

没有偏离基线。
