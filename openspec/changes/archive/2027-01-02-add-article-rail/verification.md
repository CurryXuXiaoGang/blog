# Verification: add-article-rail

## Implementation Evidence

- 时间：2027-01-02；代码 commit：`d7266e55`（实施范围 `a42bc2a9..d7266e55`）。
- 执行方式：subagent-driven-development，每项先写失败测试；逐项评审，另做一次整分支终审与修复复审。
- **全量 `make check` 与整套端到端由 PR 的 CI 跑，本提交的结果待补。** 2027-01-02 协调者决定不在本机运行 `make e2e`。

### 本机命令与结果（commit d7266e55，本会话重跑）

| 命令 | 结果 |
|---|---|
| `pnpm --dir apps/web exec tsc --noEmit` | 退出 0 |
| `pnpm --dir apps/web exec eslint src e2e` | 退出 0 |
| `pnpm --dir apps/web exec prettier --check src e2e` | All matched files use Prettier code style! |
| `openspec validate add-article-rail --strict` | Change 'add-article-rail' is valid |
| `vitest run --maxWorkers=2 src/features src/app src/styles` | 75 files、3249 passed |
| `uv run pytest`（详情、列表、作者公开字段、审核隐私、openapi、分层） | 90 passed |
| `uv run ruff check .`、`uv run mypy app` | All checks passed；no issues in 109 source files |
| `make api-contract` | Contract check PASSED |
| 生产构建 | 退出 0 |

### 构建好的网站加假接口

在浏览器里跑仓库的 `post-reading`、`post-reactions`、`post-quality` 三个端到端文件：**91 passed、13 failed、4 skipped**。
13 条失败都停在假接口没有实现的功能上（列表分页与种子数据、`/me` 列表、`feed.xml`、compose / unpublish、登录服务不可达），评审逐条对过日志。
它们在失败点之后的步骤本机没有跑过，以 CI 为准。这个结果不算端到端通过。

- 「中间一篇的版式」：点赞开着、脚本和登录答复晚到，1280px 20/20，375px 20/20，晚到前后版面断言都过。
- 写作预览：320、375、1280px 目录链接 48×48，正文里的链接仍是 68×20，无横向滚动。
- 页眉菜单（320×640）：底边 372.5px，小于端到端里改用的点击处 y=450。
- 首屏脚本：**152134 字节**（改前 152054；停工线 152210；规格上限 153600）。算法同 `post-quality.spec.ts`。

### 先失败、后通过

| 内容 | 改前 | 改后 |
|---|---|---|
| 版面（Task 4，同一批用例对构建好的网站） | 22 failed、9 passed | 31 passed |
| 点赞满 1000 的读屏名字（axe `label-content-name-mismatch`） | 失败 | 通过 |
| 圆标不压卡片和图标（1024、1280 × 根字号 16、32px） | 4 条失败 | 通过 |
| 「底栏不挡东西」去掉 `scroll-padding-bottom` | 新加高度 4 条失败（zh 16px 480、en 16px 480、en 32px 480、en 32px 720） | 放回后通过 |

两次输出留在工作区的 `.superpowers/`（`c6-red-badge-and-bar.log`、`t4/c6-red.log`、`t4/c6-full.log`），不提交。

后端与多数 Vitest 用例先看到过失败。Task 2、3、5 里新加和改过的端到端用例是在实现之后写的，**没有先看到失败**。

### GitHub 第一次整套端到端（commit 211aabb5）

805 passed、7 failed、10 skipped；make-check 通过；首屏字节量到 152136。两个原因，都由本 change 引起：

1. `authors.spec.ts` 4 条：辅助函数等的是旧组名「点赞和收藏」。改为等「互动」且点赞按钮可用。
2. `post-images.spec.ts`「预览里『复制』与目录链接不小于 44×44」3 条：真回归。目录挪进新的容器后，`write.module.css` 只认 `article` 直接子元素的选择器失效，链接从 48px 掉到 24px。改了样式，没有改用例。

另：`header.spec.ts` 的点击处从 y=600 挪到 450，因为底栏现在占着 600 那里；断言不变。

### 改过的现有断言

- 读取移到服务器后，浏览器里拦读取接口的用例改由后端集成与 Vitest 证明（design D18）。
- 按钮没有文字后，`toHaveText('点赞 N')` 一类改为按可访问名断言，字不变；`post-reactions.spec.ts` 一处 `toHaveText('0')` 改为断言看得见的「0」，比原来略松（按钮里多出别的文字不会被发现）。
- `not.toHaveAccessibleDescription()` 改为 `not.toHaveAttribute('aria-describedby')`；page.test 的「没有 svg」把互动栏排除在外；返回后恢复时分享不再是 `aria-disabled`。
- 一份 HTML 快照多了两层外壳 `div`；「正文左对齐且不加卡片底」换成「文章页版面」的宽屏与手机两组。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| post-reactions / 打开时不跳、提示不推动内容、底栏不挡东西 | `post-reactions.spec.ts`「文章页互动栏 / …」 |
| 只有分享 | `ActionRail.test.tsx`「默认关闭」「只有分享」 |
| 名字、状态与点击范围（含 1204 个赞） | `post-reactions.spec.ts`；`ActionRail.test.tsx` |
| 中文界面、英文界面 | `post-reactions.spec.ts`；`ActionRail.test.tsx`「文章页互动栏」 |
| 按钮的脚本没下来 | `post-reactions.spec.ts`；`ActionRail.test.tsx` |
| post-reading / 发布后修改过、当天内没有另一天的更新 | `post-reading.spec.ts`「文章页标题区」；`Article.test.tsx`、`page.test.tsx` |
| 宽屏、手机、手机横过来、没有刘海的手机与别的页面 | `post-reading.spec.ts`「文章页版面 / …」；`page.test.tsx` |
| 电脑上复制、复制不了、手机上取消 | `ShareAction.test.tsx`；`post-reactions.spec.ts`「分享文章 / …」 |
| 读取与缓存、下线后立即生效、详情带署名、别人的文章带标记、详情带数字 | `test_post_detail_api.py` |
| post-views / 显示阅读量 | `ViewCount.test.tsx`、`page.test.tsx`、`post-views.spec.ts` |
| 计数读取失败 | `test_post_detail_api.py`「数字读失败」；`page.test.tsx` |
| 下线文章的计数 | 现有用例，未改 |

`打开时不跳`、`底栏不挡东西` 等浏览器用例本机只对假接口跑过。

### 基线自检

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | 本机只跑相关部分 | 待 CI |
| §3 分层与生成客户端 | `test_layering.py`、`make api-contract` | 过 |
| §4 类型与 lint | tsc、eslint、mypy、ruff | 过 |
| §6 首屏脚本 ≤ 153600 | 152134 | 过 |
| design.md 基线：只用令牌 | `src/styles` 守卫测试 | 过 |
| 点击范围 ≥ 44×44、320px 无横向滚动、深浅色 | 假接口上的浏览器用例 | 过，完整结果待 CI |
| §7 Tab 顺序 | 窄屏先到底栏：已批准（e4697）。宽屏与看到的一致（design D26） | 过 |
| 页眉 | 页眉组件与样式未改 | 过 |

### 还没做、没证明的

- CI 上的 `make check` 与整套端到端。失败的话 tasks.md 3.1、3.2 的勾要取消。
- 读屏名字只在 Chromium 的可访问性树和 axe 上核对过，没有用真的读屏软件。
- 安全区用 CDP 模拟；本次实施没有在 iPhone 模拟器里再看。
- 视口 1024 到约 1122px 且有目录时，正文列比写作预览窄（574 对 646px）。

### 合入 PR 52（cf722aa4）以后

它含 main ae956957 与 PR 56 至 61、58。下面各项在合并后的代码上跑，合并提交就是本文件所在的提交。**整套 `make check` 与端到端由 GitHub 跑，结果待补。**

- 冲突三处：`repositories.list_published` 保留「先取当页再数」，两列改用共用的 `_counts`；`readMessages.ts` 合成一份，`message-tables.test.ts` 照旧查它；接口客户端重新生成。
- MODIFIED 与 REMOVED 和新的主规格逐条比过，只差本次的改动。
- **查出一处合并带来的走样并改好**：博客后台的审核页也用 `ArticleView`，新卡片出现在它自己的卡片里。改前量得上边 50、左边 42（应为 17），正文下多 22.6；改后 320、1024、1280 三种宽度都是上 17、左 17，正文不超过 672。`blog-admin.spec.ts`「卡片里的字上下留白和左右一样」加了左边距与正文宽度两个断言，原断言不变。
- 前端 `src/features src/app src/styles` 与字表检查：85 files、3435 passed（改审核页样式之前）；改完以后 `src/styles`、`blog-admin`、`post-reading` 与字表检查：20 files、624 passed。中间一次 `no-hardcoded-values.test.ts` 失败 1 条：新变量没有在同一份样式里声明，改成先声明后通过。
- 后端详情、列表、作者公开字段、审核隐私、openapi、分层：90 passed；ruff、mypy、tsc、eslint、prettier 通过。
- 构建好的网站加假接口：文章页版面、目录、上下篇、互动栏、分享、预览与审核页 68 passed。整份跑 `post-reading`、`post-reactions`、`post-images` 与预览是 98 passed、12 failed，失败的都停在假接口没有做的功能上（`/me` 列表、`feed.xml`、下线、上传、别人的文章标记、登录服务不可达）。
- 之后又合了 PR 52 的 6b318fd6 与 main 的 cbd40484（PR 54，打开点赞收藏的线上开关）：`git diff 277f5307 HEAD -- apps` 为空，上面的结果不用重跑。
- 首屏脚本 **152978 字节**（合并前 152134；多出来的来自合进来的改动）。协调者 2027-01-02 定：合并后以规格上限 153600 为准，不再用 152210 的停工线。

### 一次波及别人的运行

2027-01-02 约 05:34，本 change 的一次 `make e2e` 在构建镜像期间撞上别人刚起的运行；本次失败后的清理删掉了对方的容器。那次运行需要重跑。

### GitHub 的结果（`32db5f9c`，run 53238912538 与 53238912528）

check、security 通过；make-check 通过（后端 2929 passed，网页 3930 passed）；端到端通过（878 passed，10 skipped），第一次就过，没有重跑。文章页首屏脚本 152978 字节，上限 153600。上面写「待补」「待 CI」的，以这里为准。

## OpenSpec Verify

2027-01-02 11:39，独立复查，没有参与写代码。先看 `211aabb5`（新上下文），再看到 `32db5f9c` 为止的改动，以 `32db5f9c` 为准。

| 维度 | 结果 |
|---|---|
| 完整性 | 任务 8/8；新增 4 条、修改 2 条需求都有实现，移除 1 条已由新的两条代替 |
| 正确性 | 场景都有测试；下面列的都实际试过 |
| 一致性 | D1–D30 与代码一致 |

**CRITICAL 0，WARNING 3（都已修），SUGGESTION 3（2 条已采纳，1 条已在合并时处理）。代码可以合并，要等主人看过并同意。**

**WARNING（在 `211aabb5` 上发现，都已修好并复查）**
- 写作预览的目录链接从 48px 变成 24px 高（`write.module.css`）。`3547af88` 改好：375、844px 重新量过，都不小于 44px，正文里作者自己写的折叠和链接没有变大。
- `authors.spec.ts` 还在等旧的组名，4 条失败。`7d753bb0` 改好，GitHub 上通过。
- 点赞满 1000 以后，自动检查报「看得见的字不在名字里」。`c517559c` 改好：999、1000、1204、12345、999999，手机与电脑都是 0 项。

**SUGGESTION**
- 点赞数的小牌子会压到卡片边。已改：各种位数、100% 与 200% 字号，离卡片都是 9px。
- 「底栏不挡东西」只测一种高度。已加 480 和 720 两种。
- 和 PR 61 在 `list_published` 有冲突。已解对，见下。

**合并怎么解的（`277f5307`，逐行看过 Git 自动合并之外的改动）**
- `list_published` 保留 PR 61 的「先取当页再数」，两列改用共用的 `_counts`，意思没变。
- `readMessages.ts` 留本分支这份，中英文都在。接口客户端是重新生成的。
- 博客后台的审核页：320、1024、1280px，和合并前比，卡片、标题、正文的左边和宽度都没变，没有卡片套卡片；竖着多出来的是小标题的新间距。

**实际试过的**（生产构建加复查者写的假接口，Chromium 与 WebKit；没注明的都在 `32db5f9c` 上）

| 内容 | 结果 |
|---|---|
| 页面不跳：同一个量法，改动前后各打开 30 次（`211aabb5`） | 改动前 30 次都跳，最多 127px；改动后 0 次 |
| 逐帧看标题、正文、图标、数字、相关文章、页脚：平常、已经赞过、脚本慢、脚本下不来、读不到数、点赞关着、数字很大。`211aabb5` 上 Chromium 156 次、WebKit 78 次，`32db5f9c` 上 Chromium 再 78 次 | 一个像素都没动 |
| 作者资料、阅读量、点赞收藏开、关、真的是 0，共 48 种 | 关着的没有按钮、数字、0 和空位，键盘走不到 |
| 点赞收藏：点、取消、刷新、后退、站内离开再回来、退出、换人、连点、没登录、登录回来、登录服务连不上、两种频率限制、服务器出错、断网 | 按没按下和数字都对；请求网址里没有文章；没有收藏数；提示中英文都有 |
| 分享：复制、被拒绝、没有剪贴板、系统分享、取消、失败，中英文 | 都是规范地址，不带参数；没有向第三方发请求 |
| 手机底栏：390、844 横屏、320、320 加 200% 字号、768，中英文，长标题与很大的数字 | 不挡正文末尾、关于作者、相关文章、页脚和键盘焦点；模拟的横条和刘海（Chromium）不挡按钮 |
| 1024、1280、1440px，深浅色，200% 字号 | 左边与站名对齐，正文一行不超过 42rem，没有横向滚动，axe 没有严重问题 |
| 其他 20 个网址（含排行榜与博客后台），登录与没登录，竖屏、横屏、电脑 | 改动前后逐像素相同，页眉也在内 |
| 接口（真实 PostgreSQL，`211aabb5`；合并后这部分代码没变）：8 种开关组合，草稿、下线、等待审核、被退回、改动在等审核 | 不公开的都是 404，与不存在的文章一样；公开的内容不受改动影响；数字与原来两个接口相同 |

**改坏试验**（30 处，已还原）：网页 23 处、后端 6 处都有测试失败；底栏改成 `fixed` 1 处，用「底栏不挡东西」同样的判断量，焦点和页脚链接都被挡，所以那条会失败（没有在本机跑那条用例本身）。包括：按钮、点赞数、阅读量晚到；关着也写 0；点赞网址写上文章；分享带参数；英文漏一句；名字放回 `aria-label`；返回后不重读；目录排回正文之前。

**安全**：没有新收集或新公开的数据；阅读量和点赞数本来就公开。不公开的文章不漏数字。分享不连第三方。失败日志只写异常的类名。

**没有验证**：真的 iPhone 和读屏软件。

**归档门禁**：「已包含最新的默认分支」这一项没有满足。归档时 main 是 `2add48d3`，比本分支只多 PR 69 的归档记录（`f4cf4a19`，只动 `openspec/`，改的需求与本 change 不重叠），没有代码。协调者 2027-01-02 定：只接 PR 62，不合 main。其余各项都满足。

## Baseline Compliance

2027-01-02 11:39，提交 `32db5f9c`。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch §2、§5 | GitHub 四项通过；后端测试连真实 PostgreSQL | 符合 |
| arch §3 | SQL 只在 repositories；只加两个可空字段；客户端已重新生成 | 符合 |
| arch §6 | 首屏脚本 152978，上限 153600；打开时不跳 | 符合 |
| docs/baseline/design.md §4、§5 | 同分支改「阅读栏」，加「互动栏」一行 | 符合，改基线要维护人同意（随本 PR） |
| docs/baseline/design.md §7、§8 | 44×44、320px、200% 字号、axe、键盘次序 | 符合；窄屏键盘先到底栏是偏离，主人已同意（e4697） |
| prod BR-1、AC-1 | 不公开的文章都是 404 | 符合 |
| prod BR-9、BR-10 | 不多存；读数字失败不影响文章 | 符合 |
| prod BR-13、AC-7 | 中英文各走一遍，含 320px | 符合 |

没有 design 里没写明的偏离。

## Human Acceptance

未做。合并前要先给主人看截图，由主人点名。

可以在手机上这样试：
1. 打开一篇文章：页面不跳；标题下面有阅读量；屏幕底部有点赞、收藏、分享，没有被手机底部的横条压住。横过来再看一遍。
2. 没登录时点「点赞」：旁边出来「登录后才能点赞和收藏」。登录以后回到这一篇，再点：图标变实心，数字加 1。
3. 点「收藏」，再点「查看我的收藏」。回到文章，收藏还是亮的。
4. 点「分享」，发给自己，打开看是不是这一篇。
5. 滚到最底：页脚的链接都点得到。
6. 右上角切到 English 再看一遍。
7. 在电脑上打开同一篇：三个图标在左边，往下滚一直都在。
