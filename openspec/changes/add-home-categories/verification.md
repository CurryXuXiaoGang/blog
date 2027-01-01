# Verification: add-home-categories

## Implementation Evidence

2027-01-01 至 2027-01-02，macOS 本机；端到端用真实的 PostgreSQL。本分支起点是 main 的 `ea6f24dd`。下面到「整分支评审」为止是合 main 之前的记录，代码到 `19c1cd9a`；之后合入 main `d5816895`（`5ab8ccbe`），见「合并 main 之后」。

### 命令与结果

在 `19c1cd9a` 的代码上：

| 命令 | 结果 |
|---|---|
| `pnpm --dir apps/web exec vitest run src/app/page.test.tsx src/app/tags/page.test.tsx src/features/post-listing src/styles src/lib/categories.test.ts src/lib/i18n --maxWorkers=2` | 9 个文件，239 passed |
| `pnpm --dir apps/web exec tsc --noEmit` | 退出 0 |
| `pnpm --dir apps/web exec eslint src e2e` | 退出 0 |
| `pnpm --dir apps/web exec prettier --check src e2e` | 通过 |
| `openspec validate add-home-categories --strict` | 通过 |

端到端（`.superpowers/e2e.sh`），各在当时的提交上：

| 用例文件 | 时间点 | 结果 |
|---|---|---|
| 13 个文件（post-listing、authors、footer、post-browsing、site-shell、smoke、layout、keyboard、tap-target、post-search、post-language、language、public-pages）加一个临时探查 | Task 2 | 220 passed，3 failed |
| post-browsing、authors、post-listing、smoke | Task 2，修 CSS 后 | 98 passed |
| post-listing、authors、post-browsing、footer、tap-target | 加「生活」后 | 105 passed |
| post-browsing、post-listing | Task 3 | 89 passed |
| post-browsing | 收紧用例后 | 46 passed |
| post-quality | Task 4 | 7 passed，4 条截图用例跳过 |
| post-search、site-shell、language、public-pages、layout | Task 4 | 97 passed |

分类名字挪到 `lib/category-labels.ts`（`3560b05e`）之后没有再跑端到端。整套检查（`make check` 与整套 `make e2e`，含构建）本机没有跑，由草稿 PR 上的 GitHub 跑。

### 每个 Task 先失败的原因

| Task | 先失败 |
|---|---|
| 1 分类名单与导航 | 两个新测试文件因模块不存在而加载失败 |
| 2 首页新版式 | 首页测试 10 failed：仍有介绍、没有导航「分类」、两个入口还在卡片里。端到端对旧页面 4 failed：没有导航「分类」与链接「全部标签」，顺序不同 |
| 第九个分类「生活」 | 3 failed：名单缺「生活」、英文缺「Life」、链接 11 个而不是 12 个 |
| 3 分类页 | 标签页测试 15 failed：空分类是 404，有文章的分类是标签版式。键盘聚焦的新用例修之前 `expected +0 to be 200` |
| 4 基线与体积 | 只改文档，没有失败测试 |

分类页的端到端用例没有对旧页面跑过，靠对应的单元测试与下面的反证。Task 2 评审后补的两处标题文字断言、收尾时补的首页「还没有的功能不出现」描述的是现有行为，没有先失败过。

### 场景与测试

`page` 指 `apps/web/src/app/page.test.tsx`，`tags` 指 `apps/web/src/app/tags/page.test.tsx`，其余是 `apps/web/e2e/` 下的文件。

| Requirement / Scenario | 测试 |
|---|---|
| 首页最新文章列表 / 按发布时间倒序 | `page`；`post-listing`（不含草稿与下线文章） |
| 首页最新文章列表 / 不靠下划线也能辨认标题、日期按上海时区 | `post-listing` |
| 首页最新文章列表 / 署名链接、没有资料的归属 | `page`；`authors`「从署名到作者主页再到文章」 |
| 首页最新文章列表 / 没有介绍 | `page`；`post-listing` |
| 首页版式 / 宽屏两栏、窄屏单栏、卡片样式 | `post-listing` |
| 首页版式 / 阅读顺序不随版式改变 | `page`；`post-listing` |
| 空状态与读取失败 / 没有文章、文章数据读不到 | `page`；`post-listing` |
| 首页入口 / 从首页进入、导航不变 | `post-browsing`；`page`「英文界面：All tags 与 Archive」 |
| 英文界面的文字 / 首页、空状态与读取失败 | `page`；`language` |
| 英文界面的文字 / 其余场景（内容未改） | 现有 `language`、`site-shell` 用例，Task 4 一起跑过 |
| 分类导航 / 点分类再后退 | `post-browsing`；`CategoryNav.test.tsx` |
| 分类导航 / 手机上当前项看得见 | `post-browsing`（320px，商业与生活，中英文）；`CategoryNav.test.tsx` |
| 分类导航 / 英文界面 | `CategoryNav.test.tsx`；`post-browsing`「文章页上的标签仍是中文」 |
| 分类导航 / 还没有的功能不出现 | `page`、`tags`、`CategoryNav.test.tsx` |
| 分类导航 / 没有脚本时同样可用 | `post-browsing` |
| 分类页 / 没有文章的分类 | `tags`；`post-browsing`（含草稿与下线整页不漏） |
| 分类页 / 写法不同只有一个规范地址 | `tags`；`apps/web/src/lib/categories.test.ts` |
| 分类页 / 第二页、读取失败 | `tags`；`post-browsing` |
| 分类页 / 无障碍检查 | `post-browsing`（浅色、深色 × 320、1280） |
| 单个标签的文章 / 三个场景 | `tags`；`post-browsing`（「带符号的标签」在端到端里名为「带符号与中文的地址往返」） |
| 浏览页的语言与标题 / 英文界面、收录、分类的标题随语言 | `tags`；`post-browsing` |
| 带不带登录 Cookie 一样（D19） | `post-browsing` |
| 版面不跳、慢网速（D20） | `post-browsing`「版面不跳」 |

### 反证

各改一处、跑应当失败的测试、再改回；完后工作区干净，改动都没有提交。

| 改动 | 结果 |
|---|---|
| 滚动改用 `scrollIntoView`（单元） | 2 failed：`expected +0 to be 700`，以及键盘聚焦那条 |
| 接口的 `_published()` 去掉「只要已发布」 | 「草稿与下线的文章整页都不漏」失败：草稿的标题与摘要出现在分类页 HTML 里，首页与别的分类页也匹配到 |
| 分类页把登录 Cookie 印出来 | 「带不带登录 Cookie 一样」失败 |
| 滚动改用 `scrollIntoView`（端到端） | 「版面不跳」在 390px 失败（`scrollY` 40 变 227）；1280px 那一排不溢出，通过 |
| 去掉「只有键盘聚焦才滚」的判断 | 「指针带来的焦点不移动这一排」失败 |

后三条里的端到端改动是在同一次运行里一起做的，各让不同的用例失败。

### 基线自检

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2、§5 | 上面的命令；测试名含 Requirement 名 | 通过；`make check` 待 GitHub |
| arch.md §3 前端 | 框架在 `features/post-listing`，页面直接引文件；接口与依赖未改 | 通过 |
| arch.md §4 | `tsc` 通过，没有 `any`；评审看过注释 | 通过 |
| arch.md §6 | 文章页脚本 152257 → 152237 字节 | 通过 |
| docs/baseline/design.md §1、§2 | `src/styles` 两个契约测试通过；无阴影无动效 | 通过 |
| docs/baseline/design.md §5 链接 | 合并时改成每一项悬停与聚焦都变 `fg`（D22），`post-browsing` 加了「悬停时出现下划线，文字变正文色」 | 通过 |
| docs/baseline/design.md §5 其余 | 同分支加「分类导航」一行 | 通过 |
| docs/baseline/design.md §7、§8 | axe、44×44、320px 无横向滚动的端到端用例 | 通过 |
| prod.md BR-1 / AC-1 | 草稿与下线不漏的用例与反证 | 通过 |
| prod.md AC-6 | 「分类页」的场景 | 通过 |

D21、D25 的 ESLint 忽略名单：`src/lib/categories.ts`、`categoryLabels.ts`、`src/lib/category-labels.ts` 三行，协调者批准。

### 脚本体积

| | 文章页首屏脚本（gzip） |
|---|---|
| 改前（main `ea6f24dd`） | 152257 字节 |
| 改后（Task 4） | 152237 字节，8 个文件 |

挪动分类名字之后没有重量；文章页不引这两个文件。

### 失败与重跑

| 次数 | 情况 |
|---|---|
| 2 | 端到端没跑成用例：端口或容器被别的运行占着（Task 2 的第一次先失败与第一次验证），重跑 |
| 1 | `post-browsing`「从首页进入」：「归档」按钮四角点不中。真问题，CSS 修好（D28），检查没放宽，重跑通过 |
| 1 | `authors` 相关文章署名，390px 与 320px 各一条：下一次运行通过。评审读代码和日志认为是文章页原有的时序问题（阅读量与点赞晚到，把链接顶下去），与本改动无关；**没有复现证实**，不是超时 |
| 1 | `post-browsing`「手机上当前项看得见」：320px 下 Tab 到的项只露出约四成。真问题，已修（D27），重跑通过 |
| 1 | Vitest worker 启动超时（机器忙），重跑正常 |
| 1 | 协调者挪动分类名字后跑 7 个单元测试文件：153 passed、1 failed（`no-hardcoded-values` 超过 5 秒时限，当时 `tsc` 和 `eslint` 同时在跑）；单独重跑 4 条全过 |

另：`footer.spec.ts` 走到页脚的按键上限由 20 改为 40（批准过的 plan 里写明，断言未改），因为页脚链接现在排在 20 个 Tab 之后。

### 整分支评审

一个没参与实施的新上下文只读评审（到 `b5f802ce`，含当时未提交的挪动）：没有 Critical，首页与分类页行为没有缺陷。指出的事项里，本分支已处理：本文件、重号的决定、挪动的提交、首页缺的一条断言、偏离写进 design。留给合并或协调者的见下。

### 合并 main 之后

2027-01-02，合入 main `d5816895`（含 add-write-entry、update-author-profiles、add-post-review、update-page-descriptions、update-bilingual-baseline），合并提交 `5ab8ccbe`。

- `app/page.tsx`、`app/tags/page.tsx` 有冲突：版式取本分支，`ListingLayout` 加可选的 `action`，只有首页传「写文章」；说明取 `pageDescription`。`authorIntro` 没有人用了，中英两条删掉。
- `authors.spec.ts`「作者名字的对齐与点击范围」删掉量首页作者卡片的两处，其余保留；测试里标签页说明的旧文字改成新的。
- 悬停与聚焦的颜色改回照设计基线（D22），原来记的偏离没有了。
- 规格：`post-authoring`、`author-profile` 各改一处不再提作者卡片的措辞（D29）；「分类导航 / 英文界面」加一条较长英文不超出左栏（AC-7）。
- 新加两组端到端：悬停的样子（浅色、深色），英文界面 1280 与 1024 宽每项一行、不超出左栏。描述的是合并后的行为，没有先失败过。它们第一次有效的运行是在 GitHub 上，通过。

| 命令（合并后的树） | 结果 |
|---|---|
| `tsc --noEmit`；改动文件的 `eslint`、`prettier --check` | 退出 0 |
| `openspec validate add-home-categories --strict` | 通过 |
| 首页、标签页、归档页、`post-listing`、`WriteEntry`、`categories`、`lib/i18n` 的 Vitest | 225 passed；`lang.test.ts` 因测试进程启动超时没有跑成（机器忙） |
| `lib/i18n` 与 `src/styles` 重跑 | 113 passed |
| `pnpm build` | 退出 0 |
| GitHub，PR 59，`66793f2b`，第一次运行：`make check` | 通过；后端 2747 passed，前端 95 个文件 3620 passed |
| 同上：整套 `make e2e` | 通过；742 passed，10 skipped；文章页脚本 152088 字节 |
| 同上：`security`、`check` | 通过 |

首屏脚本（gzip，同一脚本量本机构建，接口不可用时的页面，引用的脚本相同）：

| 页面 | 改前 `ea6f24dd` | 合并后 |
|---|---|---|
| 文章页 | 152257 | 152088 |
| 首页 | 147141 | 148510 |
| 标签页 | 147192 | 148869 |

合并后的数里也含 main 上别的改动。首页与标签页多的主要是分类导航（图标、英文名、滚动）。

合并后在本机跑过一轮 `post-browsing`、`post-listing`、`write-entry`、`write-access`、`authors`，**不算数**：114 passed、54 failed。前 3 条失败（`authors` 的 320px 横向滚动、触屏署名、390px 搜索署名）都是用例超时，当时一条用例要一两分钟；从第 51 条起成片失败，是共用的数据库与接口容器被另一个工作区的脚本拆掉了。没有在本机重跑；同一批用例在 GitHub 上全部通过。

截图用示例文章与本机的替身接口拍，14 张，都没有横向滚动，不进仓库。

另有一处小事没改：`categories.ts` 的注释说接口「同样地」归并标签，实际 `tags.py` 还会去掉不可见字符，`A<零宽空格>I` 会走普通标签版式（不泄漏）。按 D8 两个分支要逐字相同，改要两边一起改。

## OpenSpec Verify

未运行（按任务书，本阶段不做）。
