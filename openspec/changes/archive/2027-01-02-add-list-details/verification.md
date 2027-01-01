# Verification: add-list-details

## Implementation Evidence

绿灯（整套 `make check`）与整套 `make e2e` 由 PR 的 CI 跑，本机没有跑。以下只是 Task 1、Task 2 的相关测试。

时间：2027-01-02。代码 commit：`0db55da8`（含 `3fb84915`、`f7165b10`）。本机负载高（1 分钟平均约 40 到 90）。

第一段范围：tasks.md 的 1.1、1.2、2.1。0.1 见下；2.2、2.3 见文末「第二段」。

### Task 0 开工对齐（2027-01-02）
第一步 `add-home-categories` 还没合入归档。协调者改了次序：先合它的分支（`66793f2b`），PR 叠在它上面，等它先合。对照的底是「`origin/main` d5816895 的主规格 + `add-home-categories` 的 MODIFIED」：四条 MODIFIED 需求与它只差本 change 有意改的句子和场景，没有重写。合并只有 `eslint.config.mjs` 名单一处冲突，两边都留。合并后 `tsc --noEmit`、`eslint` 退出 0，`openspec validate add-list-details --strict` 为 valid。

同日又合进 `add-home-categories` 归档后的 `18c69cb6`（含 `origin/main` 50f71ef2），没有冲突。对照归档后的主规格：四条 MODIFIED 仍只差本 change 有意改的内容。合并后 `openspec validate --all --strict` 24 项通过，`tsc`、`eslint src e2e`、`prettier --check src e2e` 退出 0，`vitest` 首页 57、标签页 61、`src/features/post-listing` 20 通过。

### 先失败（实现子代理的记录）
- Task 1：`test_post_list_api.py` 7 失败 41 通过（缺 `tags`、`views`、`likes` 字段与参数）；`test_author_public_fields.py` 1 失败；`test_review_privacy.py` 3 失败 3 通过。「一次查出」和 curryxu.com 字段名那条是护栏，改前即通过。
- Task 2：`count.test.ts`、`ItemStats.test.tsx` 因模块不存在而失败。

### 实现后重跑（协调会话自己跑，一次一份）

| 命令 | 结果 |
|---|---|
| `uv run pytest tests/integration/test_post_list_api.py` | 48 通过 |
| `uv run pytest tests/integration/test_post_detail_api.py` | 24 通过 |
| `uv run pytest tests/integration/test_post_browsing_api.py` | 37 通过 |
| `uv run pytest tests/integration/test_author_public_fields.py` | 1 通过 |
| `uv run pytest tests/integration/test_review_privacy.py` | 6 通过 |
| `uv run pytest tests/unit/test_openapi.py` | 6 通过 |
| `uv run pytest tests/unit/test_layering.py` | 1 通过 |
| `uv run ruff check app tests`、`ruff format --check app tests`、`mypy app` | 通过 |
| `make api-contract` | PASSED |
| `pnpm --dir apps/web exec tsc --noEmit` | 退出 0 |
| `vitest run src/lib/count.test.ts --maxWorkers=2`（下同） | 10 通过 |
| `vitest run src/features/post-listing/ItemStats.test.tsx` | 9 通过 |
| `vitest run src/styles/tokens.test.ts` | 20 通过 |
| `vitest run src/styles/no-hardcoded-values.test.ts` | 4 通过 |
| `vitest run src/styles/layout-container.test.ts` | 5 通过 |
| `vitest run src/app/page.test.tsx` | 第 1 次：没有跑起任何测试，60 秒后报 1 个错（输出被截断，原因未记下，推断是负载高导致超时）；负载降下后第 2 次 54 通过 |
| `vitest run src/app/archive/page.test.tsx` | 42 通过 |
| `vitest run src/app/tags/page.test.tsx` | 39 通过 |
| `vitest run "src/app/authors/[handle]/page.test.tsx"` | 20 通过 |
| `eslint`、`prettier --check`（改到的目录与 `eslint.config.mjs`） | 通过 |
| `openspec validate add-list-details --strict` | valid |

### 派发会话复跑（2027-01-02，图标改成样图画法之后）

| 命令 | 结果 |
|---|---|
| `uv run pytest -q tests/integration/test_review_privacy.py` | 6 通过 |
| `uv run pytest -q tests/integration/test_post_list_api.py` | 第 1 次（负载约 50）：48 条全部 ERROR，没有一条跑到断言，输出被截断，原因没有记下；第 2 次（负载 39）：48 通过 |
| `uv run pytest -q tests/integration/test_author_public_fields.py` | 1 通过 |
| `vitest run --maxWorkers=2 src/lib/count.test.ts src/features/post-listing/ItemStats.test.tsx` | 20 通过（`count.test.ts` 补了 999950） |
| `eslint`、`prettier --check`（改到的目录） | 通过 |

### 1.1 测量
临时测试文件（未提交，量完已删），testcontainers 的 PostgreSQL 16：201 位作者（含迁移带的 1 行）、5000 篇、10 万个赞、5000 行阅读量，`ANALYZE` 后调 `list_published` 第 1 页（10 篇，两个开关开）。

| 次 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| 协调会话（负载 86 到 91），毫秒 | 23.98 | 3.85 | 2.64 | 2.73 | 2.45 |
| 实现子代理（负载 46 到 61），毫秒 | 24.52 | 5.86 | 6.41 | 5.91 | 4.52 |

都低于 50 毫秒。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 公开文章列表接口 / 取最近三篇、标签与数字、开关关着、一次查出 | `test_post_list_api.py` 同名用例 |
| 没通过审核、草稿、下线的不出现（开关都开、都关） | `test_公开文章列表接口__没公开的标题标签与数字都不出现`；`test_review_privacy.py`（只在开关开着时） |
| curryxu.com 读的字段、参数与默认次序 | `test_公开文章列表接口__curryxu_com读的名字与默认次序`；`language` 另由 `按语言筛列表` 钉住 |
| 列表每项的内容 / 大数字的写法 | `count.test.ts` |
| 列表每项的内容 / 读屏文字、开关关着不显示、真的是 0 | `ItemStats.test.tsx`（组件层；接进列表是 2.2） |

### 评审
Task 1、Task 2 各由一个新上下文子代理评审：无 Critical / Important。留下的 Minor：curryxu.com 护栏用例里只有 `zh` 文章；`ItemStats.test.tsx` 用清 `innerHTML` 代替 `unmount()`。`count.test.ts` 缺的 999950 已补。

### 基线自检（只含本段）
SQL 只在 `repositories`（`test_layering.py`）；接口只加字段，客户端已重新生成（`api-contract`）；样式只用令牌（`src/styles` 三份）；新中文只在 `messages.ts` 并已登记（`eslint`）；无迁移、无新依赖。文章页脚本体积、版式、无障碍要到 2.3 才能验证。

### 第二段：Task 3、Task 4（2027-01-02）

代码 commit：`5e49a57e`、`2bb1dda7`、`f304093b`、`bd4a61ba`。范围：tasks.md 的 2.2、2.3。

**本机没有跑**：`make check`、`make test`、`make e2e`（协调者决定，由 GitHub 跑）。所以新写和改过的浏览器用例还没有对真实后端跑过，文章页脚本体积也没有量（改前：main `d5816895` 在 GitHub 上 152231 字节，上限 153600）。

**先失败**（实现子代理的记录）：`app/page.test.tsx` 13 失败、归档 / 标签 / 作者页各 1 失败（仍有日期和阅读时长，没有标签和数字）；`no-hardcoded-values.test.ts` 1 失败（清单里的 `.byline`、`.tag` 样式里还没有）。

**协调会话重跑**（一次一份，`--maxWorkers=2`）：

| 命令 | 结果 |
|---|---|
| `vitest run src/app/page.test.tsx` | 57 通过 |
| `vitest run src/app/archive/page.test.tsx` | 42 通过 |
| `vitest run src/app/tags/page.test.tsx` | 61 通过 |
| `vitest run "src/app/authors/[handle]/page.test.tsx"` | 21 通过 |
| `vitest run src/styles`（最后一个代码提交之后） | 29 通过 |
| `tsc --noEmit`、`eslint src e2e`、`prettier --check src e2e`（同上） | 退出 0 |
| `openspec validate add-list-details --strict` | valid |

`ItemStats.test.tsx` 9 通过是实现子代理跑的，组件在本段没改。

**浏览器（不是 `make e2e`）**：实现子代理用自己构建的站点加假数据服务跑了用例副本。第 1 轮 110 条，105 通过 5 失败：4 条是 16px 根字号下短标签圆角外点不中（`2bb1dda7` 修），1 条因本机没起假登录服务。修后去掉那一条，109 通过。隐私用例只跑过改编版（审核流程换成直接写假数据），只证明页面层断言和选择器写得对。之后 `bd4a61ba` 改过的用例和种子函数没有在任何地方运行过。

**截图**：16 张，在本机 `.superpowers/shots/`（不提交）。中英文、390 与 1280、三开关全开与只开作者资料、深色；320px 无横向滚动。与样图的差别：手机上每项的信息行仍有 44px 高，比样图松（D11）；短笔名后的间距较宽（D13）；两个标签放不下时整组换行（D10）；摘要用次级文字色（既有规格）；信息行 13px（最近的令牌）。排行榜、封面、页签属于后续 change。

**Scenario → 测试**（`post-listing.spec.ts` 由 GitHub 跑）

| Scenario | 测试 |
|---|---|
| 都开着、都关着、只开作者资料 | 页面 Vitest；`post-listing.spec.ts`「列表每项的内容 / …」 |
| 真的是 0、大数字的写法 | `count.test.ts`、`ItemStats.test.tsx`、页面 Vitest |
| 中文界面、英文界面、手机与无障碍 | `post-listing.spec.ts` 同名用例 |
| 按发布时间倒序、日期按上海时区、归档有日期 | `post-listing.spec.ts`、`archive/page.test.tsx` |
| 署名链接、作者名对齐与点击范围 | `authors.spec.ts`（量法未改） |
| 列表里的作者名与标签、文章页上的作者名不在例外内 | `post-listing.spec.ts`「链接可辨识 / …」 |
| 没公开的内容不上页面（开关都开、都关） | `post-listing.spec.ts`「没公开的内容不上列表页 / …」 |

**派发会话对照样图后的修改（2027-01-02）**：手机上标签的底色原来跟着 44×44 的盒子，是个大方块；改成一行字高的小块（D18），点击范围不变。先写用例「手机上的标签」并改「作者名与标签」量底色的元素，3 条按预期失败（没有这个元素）；第一版实现后，320px 的 8 条失败（两行标签的点击范围差 0.25px），行距改为 `--space-1` 后通过。

同样用自己构建的站点加假数据服务跑（不是 `make e2e`），共 32 条：27 通过，5 失败。4 条是搜索结果与相关文章的署名，假数据服务没有做这两个接口；1 条「署名链接到作者主页」排在第一条，上一轮通过，这一轮失败时页面上还是截图脚本留下的示例文章。这 5 条以 GitHub 的结果为准。截图 16 张已重拍；五个地址在 320px、根字号 16 与 32px、中英文下横向都不超出（20 次）。之后 `vitest` 首页 57、标签页 61、归档 42、作者页 21、`src/styles` 29 全部通过，`tsc`、`eslint src e2e`、`prettier --check src e2e` 退出 0。

**评审**：Task 3 一次、整段一次，均由新上下文子代理：无 Critical / Important。整段评审的 4 条 Minor 在 `bd4a61ba` 修了。

**基线自检**：样式只用令牌、静止无下划线的两处已列进 `no-hardcoded-values.test.ts`；新中文没有写进组件（`eslint`）；`docs/baseline/design.md` 只改了 §5「链接」「文章卡片」两行；无迁移、无新依赖；`authors.spec.ts` 未改。44×44、320px、axe 要以 GitHub 的结果为准。

### GitHub 上的检查（PR 60，`e44ca930`，2027-01-02）

| 检查 | 结果 |
|---|---|
| `make check` | 通过：后端 2754 条，前端 3709 条，接口契约一致 |
| `make e2e` | 通过：779 条通过，0 失败，10 条跳过（只在要截图时才跑的旧用例，main 与 PR 59 上同样是 10 条）。没有重跑 |
| `security`、`check` | 通过 |

前面写着「以 GitHub 的结果为准」的浏览器用例都在这一次里对真实后端跑过并通过，包括「没公开的内容不上列表页」、开关关着的两条、44×44、320px、axe，以及本机失败的 5 条署名用例。

文章页首屏脚本（gzip）：改前 152088 字节（PR 59 的 `18c69cb6`，同一项检查），改后 152088 字节，没有变大；上限 153600。

## OpenSpec Verify

2027-01-02 05:38，提交 `e44ca930`，独立复查，新上下文，没有参与写代码。只看本 PR 自己的改动（底是 PR 59 的 `18c69cb6`）。之后的 `26ca92fc`、`520bf25c` 只改记录，也看过。

和样图对过：不一样的都在 design 写明的六处里，没有别的。

| 维度 | 结果 |
|---|---|
| 完整性 | 任务 6/6；新增 1 条、修改 4 条需求都有实现 |
| 正确性 | 场景都有测试；下面列的都实际试过 |
| 一致性 | D1–D20 与代码一致 |

**CRITICAL 0，WARNING 0，SUGGESTION 2。代码可以合并，要等 PR 59 先合、主人看过截图并同意。**

**SUGGESTION（都不拦合并）**
- 翻到很后面的页会变慢：`content/repositories.py` 的 `list_published`，5000 篇、10 万个赞时，第 1 页最快 1.6 毫秒，第 500 页 50 到 125 毫秒（两个数字都不带时 6 到 9 毫秒）。跳过的那些篇也算了数字。现在文章少，碰不到；文章多了再改成先取这一页、再数。
- 手机上，信息行里没有链接的那几项（匿名保留、没有资料的作者，又没有标签）比别的矮，行距不齐。开关全开时也有（`PostList.module.css` 的 `.meta`）。

**实际试过的**

| 内容 | 结果 |
|---|---|
| 真实 PostgreSQL，三个开关 8 种组合：草稿、下线、新文章等待审核、新文章被退回、公开文章改了没提交、改动在等审核、改动被退回，各用 10 种参数请求列表 | 每一步的响应都和之前一样，没有它们的标题、标签、数字、退回原因和账号编号；改过标签的公开文章仍是旧标签，按新标签筛是空的 |
| 列表的阅读量、点赞数与文章页的两个接口比：站长的、有资料的作者、没有资料的作者、匿名保留的、没人看过的 | 全部相同；收藏不算进点赞；开关关着是 null |
| 查询条数 | 一次列表请求 2 条：总数一条，这一页连同两个数字一条 |
| curryxu.com 读的字段、参数、默认次序、跨站读取的响应头 | 都没变，只多 `tags`、`views`、`likes` |
| 页面，生产构建加复查者写的假接口，Chromium 与 WebKit：三个开关 8 种组合 | 关着的没有数字、图标，没有 0，没有空行，读屏也读不到；真的是 0 时写 0 |
| 999、1000、1099、1999、9999、10000、12345、999999、1000000、1250000 | 999、1k、1k、1.9k、9.9k、10k、12k、999k、1m、1.2m；读屏是完整的数，中英文都对 |
| 320、390、768、1280px，100% 与 200% 字号，深浅色，中英文，30 个字的笔名、5 个标签、30 个字的标签，每个浏览器 48 种 | 没有横向滚动；作者名与标题左边相差 0px，标签右边对齐；1024px 以下点击范围都不小于 44×44，互不重叠；axe（Chromium，不含 768px）没有严重问题 |
| 不执行脚本；归档页、标签页、作者主页 | 数字在 HTML 里；归档页有日期，另两页没有 |

`test_review_privacy.py` 没有放宽：四个列表出口多要求看到标签，逐字节的比法没变；只在第一次看之前先记一次阅读，免得数字自己变。

**改坏试验**（15 处，都抓得到，已还原）：列表不看已发布 5 项；标签取自工作稿 3 项；阅读量开关关着给 0 3 项；点赞数算上收藏 2 项；没人读过的给空 2 项；两个开关接反 2 项；网页在开关关着时写 0 5 项；真的是 0 也不显示 3 项；数字四舍五入 2 项；少了 m 一档 2 项；读屏读短写法 5 项；什么都没有也留空行 4 项；首页写日期 4 项；归档页不写日期 1 项；标签不换行：用 `post-listing.spec.ts`「手机与无障碍」里同样的断言量，标签只剩 1 行，那条要求多于 1 行，所以会失败（没有在本机跑那条用例本身）。

**GitHub**（`e44ca930`，与 `18c69cb6` 合并后的结果）：check、security 通过；make-check 通过（后端 2754 passed，网页 3709 passed）；e2e 通过（779 passed，10 skipped）。上面「没有对真实后端跑过」的浏览器用例在这里第一次跑，都通过。文章页首屏脚本 152088 B，与改前相同。

**安全**：只多公开每篇已发布文章的标签、阅读量和点赞数，这三样在文章页本来就公开；标签和笔名按普通文字输出。

**没有验证**：真的手机和读屏软件；`curryxu.com` 首页本身没有打开看过，只核对了接口。

## Baseline Compliance

2027-01-02 05:38，提交 `e44ca930`。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch §2、§5 | GitHub 四项通过；后端测试连真实 PostgreSQL | 符合 |
| arch §3 分层、接口 | SQL 只在 repositories；只加字段；客户端已重新生成 | 符合 |
| arch §6 | 第 1 页 1.6 毫秒起；文章页脚本没有变大 | 符合 |
| docs/baseline/design.md §5 | 「链接」「文章卡片」两行同分支改，照样图 | 符合，改基线要维护人同意（随本 PR） |
| docs/baseline/design.md §7、§8 | 44×44、320px、200% 字号、axe、图标不读 | 符合 |
| prod BR-1、AC-1 | 8 种开关组合逐步试过，改坏有测试失败 | 符合 |
| prod BR-7 | 只有合计，没有账号编号和收藏数 | 符合 |
| prod BR-13、AC-7 | 读屏文字中英都有；标签、笔名不翻译 | 符合 |

没有 design 里没写明的偏离。

## Human Acceptance

未做。合并前要先给主人看截图，由主人点名。

可以在手机上这样试：
1. 打开博客首页：每篇标题下面是一行摘要，再下面左边是作者、阅读量、点赞数，右边是标签。没打开的功能，对应的数字和图标都不出现。
2. 点作者名，到作者主页；点标签，到这个标签的文章。
3. 打开一篇文章，阅读量和列表上的对得上（1,204 在列表上写成 1.2k）。
4. 打开归档页：每篇还有发布日期。
5. 右上角切到 English 再看一遍：标签和文章名仍是原文。
