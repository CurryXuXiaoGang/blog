# Verification: update-author-profiles

## Implementation Evidence

时间：2027-01-01。代码提交：`05777d01`（对齐）、`11894ba2`（开关与公开内容核对）。环境：macOS arm64，数据库为容器里的 PostgreSQL。

**整套 `make check` 与 `make e2e`：交给 GitHub，结果待补。** 本机只跑相关测试与检查。

### 在 `11894ba2` 上跑的检查

| 命令 | 结果 |
|---|---|
| `uv run pytest`（apps/api）`tests/unit` 加 `test_author_public_fields`、`test_feed_owner_unchanged`、`test_author_profiles`、`test_feeds_api`、`test_migrations`、`test_admin_ownership`、`test_admin_access`、`test_reader_data`，带 `-v` 与 faulthandler 两项 | 1213 passed |
| `ruff check .`、`ruff format --check .`、`mypy .`（apps/api） | 通过；208 files；no issues |
| `eslint .`、`prettier --check .`、`tsc --noEmit`（apps/web） | 通过 |
| `vitest run src/features/post-search src/features/post-reading src/features/post-listing src/app` | 25 files、466 passed |
| `make e2e E2E_ARGS="e2e/authors.spec.ts"`（含 `next build` 与后端镜像构建） | 26 passed |
| `bash deploy/tests/run.sh` | 通过 133 / 失败 0 |
| `uv run --with pyyaml==6.0.5 python deploy/tests/assert_templates.py` | exit 0 |
| `uvx cfn-lint==1.64.0 deploy/cfn/*.yaml` | exit 0 |
| `openspec validate update-author-profiles --strict`、`.sdd/scripts/check.sh` | 通过；45 passed, 0 failed |

「列出全部」的几类（计数器、写作接口路由、接口清单、数据库表）都在上面第一行里。草稿与下线文章不对外的测试没有失败过。

### 合入最新 main 之后（合并提交 `aa09e6ea`，含 PR 36、37、39、40、43）

| 命令 | 结果 |
|---|---|
| `uv run pytest`：上表那些，加 `test_byline_join`、`test_post_detail_api`、`test_search_api`、`test_related_api` | 1302 passed |
| `ruff check .`、`ruff format --check .`、`mypy .` | 通过；218 files；no issues |
| `eslint .`、`prettier --check .`、`tsc --noEmit` | 通过 |
| `vitest run src/features src/app` | 64 files、2678 passed |
| `bash deploy/tests/run.sh`、`assert_templates.py`、`.sdd/scripts/check.sh` | 都是 exit 0 |
| `make api-client` | 重新生成后没有差异 |

端到端测试合入后没有在本机重跑，由 GitHub 跑整套。

给主人看的截图：真实构建、示例文章、本机替身登录服务，开关关和开各一套，共 22 张，不进仓库。截图用的代码是对齐与开关两个提交合入当时的 main（不含 PR 37、39、40）。

### 先失败

| 对象 | 改之前 |
|---|---|
| 对齐与点击范围（改样式前） | 文章页标题下名字左边 29.5px、关于作者 28.5px，应为 12px；一字笔名在搜索与相关文章能点到的宽度 40.5px |
| 部署断言（改模板前） | 模板断言 1 条失败；run.sh 132 过 / 1 失败 |
| 订阅源守护测试（临时改坏 `author_of`） | 响应体不再逐字节相同，失败；改回 |
| 公开字段守护测试（临时给署名加一个字段） | 键集合不符，失败；改回 |

页面上那两条新的端到端守护测试没有做改坏代码的证明。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 手机上与标题左对齐 | `authors.spec.ts`「作者名字的对齐与点击范围」两条手机用例（一字、30 字；逐行量文字左边） |
| 贴着屏幕左边的一字笔名 | 同上一字用例（elementFromPoint 量宽高、与标题和标签链接不重叠） |
| 发布 | `assert_templates.py` 开关断言；run.sh 发布用例与「改了模板默认值，发布时带上」 |
| 回滚 | run.sh「可回滚到仓库中保留的任一版本__回滚到上一个版本」（不传开关参数） |

### 公开出去的内容

打开后只应公开笔名、主页地址、简介和篇数。

F = `test_author_public_fields.py`（接口：键集合恰好相等，且没有账号编号）；U = `test_feed_owner_unchanged.py`；P = `authors.spec.ts`「公开接口不带账号信息：页面、订阅源与站点地图」（整份响应含公开内容、不含账号编号）。

| 出口 | 公开的作者字段 | 守护测试 |
|---|---|---|
| 首页 | 笔名、主页地址；两位及以上作者时加篇数。作者卡片里的介绍是站点自己的文字，不是作者简介 | P；已有「首页作者列表 / …」 |
| 标签页、归档页 | 笔名、主页地址 | P |
| 作者主页 | 笔名、简介、篇数、主页地址 | P；已有「作者主页 / …」 |
| 搜索页、相关文章 | 笔名、主页地址 | P |
| 文章页 | 笔名、主页地址、简介 | P |
| 页面 JSON-LD | `@type`、笔名、主页地址 | `authors.spec.ts`「…author 只有三项」 |
| 页面元信息 | 文章页不带作者字段；作者主页的标题、描述、og:title 用笔名与简介 | P（整份 HTML） |
| `/feed.xml` | 笔名 | P、U；`test_feeds_api.py`「订阅源内容__…」 |
| `/sitemap.xml` | 主页地址 | P、U；`test_站点地图__作者主页` |
| `/api/v1/posts`、`/api/v1/posts/{slug}` | author：handle、name、departed | F；已有列表与详情署名测试（写作者详情不含账号编号由 `test_post_detail_api.py` 守着） |
| `/api/v1/authors`、`/api/v1/authors/{handle}` | handle、name、bio、postCount | F；`test_作者公开资料__公开接口不带账号信息` |
| `/api/v1/search`、`/api/v1/posts/{slug}/related` | author：handle、name、departed | F；已有署名测试 |
| `/api/v1/tags`、`/api/v1/months` | 无作者字段 | F（只查账号编号） |
| `/api/v1/posts/{slug}/stats`、`/likes`、图片地址 | 无作者字段（计数与图片） | 本次没有加测试 |

局限：
- 邮箱与账号昵称没有种子数据，没按值查；接口靠键集合恰好相等保证不多出字段，页面只查账号编号。
- 「只有这些字段」由接口测试保证；页面测试只保证没有账号编号。
- 「文章页元信息不带作者字段」没有专门的断言，依据是代码。

站长的旧内容：站长笔名为 curry 时，同一批文章开关关和开，`/feed.xml` 的响应体与 ETag 逐字节相同，文章网址不变，站点地图原有条目与 lastmod 不变，只多出 `/authors/curry/`（U）。站长改了笔名，订阅源里的名字会跟着变。

站长简介为空：「关于作者」只写笔名，作者主页没有简介段落；本次没改文字和版面。

### 日志

作者主页的网址会进两种日志：博客的服务日志保留 14 天；负载均衡器的访问日志保留 30 天，里面还有 IP 地址。政策两种都写了。打开开关不新增日志种类。（来源：协调者转来的政策核对结论；14 天与 `deploy/cfn/base.yaml` 的日志组一致，负载均衡器的 30 天本次没有在仓库里核对。）

### 隐私政策与批准

- 隐私政策已核对：对得上，政策这边可以打开「作者资料」（2027-01-01 20:44，curryxu主页 对照线上的隐私政策和用户协议 V3.12，协议版本号 2027-01-01，博客代码是线上的 233a31d4；协调者转来）。
- **合并前必须完成：主人看过截图、单独同意「打开」。现在还没有。** 合并就会发布。

### 失败过的运行

1. 对齐的第一次先失败运行：新写的桌面用例定位到了多余的链接，收窄后重跑。
2. 对齐改完后第一次运行：原有用例「相关文章带笔名」量出 0×0（1 failed, 23 passed）。重跑一次通过后没有就此放过：单独重复跑，两轮分别 7/30、2/30 失败。
3. 原因：`expectTapTarget` 先量盒子、下一步才探点，两步之间阅读量与点赞栏在链接上方加载出来，链接下移（探针记录 y 从 414 到 458、498）。改样式前的产品代码上也复现（第 2 次即 0×0；另一轮 30 次全过）。修法：量之前等这两样出现；`expectTapTarget` 与阈值没改。修后同一用例重复 60 次全过。
4. 改前代码的 100 次那一轮跑到第 9 次后 postgres 停了，其后的失败作废；判断是另一个会话同时用了同名的 `curryxu-e2e`。
5. 修复后的第一次重复跑没跑成：端口 3100 被另一个分支（add-write-entry）的端到端占着。`scripts/e2e.sh` 退出时对共用项目执行 `down -v`，**很可能删掉了对方正在用的容器**，对方 2027-01-01 21:24 前后那一轮结果需要重跑。
6. 公开内容的端到端第一次 25 passed、1 failed：新断言要求两位作者时的首页卡片带简介（实际只有笔名与篇数），改断言后 26 passed。

### 基线自检

| 条款 | 结果 |
|---|---|
| arch §2 全量检查 | **偏离**：本机不跑整套，交给 GitHub（任务书限制，见 design） |
| arch §4 编码规范 | ruff、mypy、eslint、prettier、tsc 通过 |
| arch §5 测试名含需求名、不 mock 数据库 | 符合 |
| arch §7 隐私 | 见上面的出口清单与局限 |
| arch §10 影响清单 | 无迁移、接口、IAM、成本、任务、依赖变化（读 diff） |
| design §7 点击范围不小于 44×44 | 一字笔名实测通过 |

### 没有验证的

- 整套 `make check`、`make e2e`、GitHub 上的任何结果。
- `deploy-check` 里的镜像检查、`assert_workflow.py`、`assert_queries.py`（本次没改它们的对象）。
- 真机手机、WebKit / Firefox（端到端只用 Chromium）。
- 30 个字笔名的点击范围没单独量。
- `expectNoOverlap` 按居中的 `::after` 推算矩形，对左伸的区域横向差几像素；纵向正确，新用例另用实测比较。
- 线上环境：没有向线上发任何请求。
- 新上下文的 verify（另派人做）。
