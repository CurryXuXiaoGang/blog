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

- 时间：2027-01-02。复查的提交：`66793f2b`；之后三个提交只改记录，又补了一处测试。
- 是否新上下文：是，复查的人没有参与写这一块。例外：`write-access.spec.ts` 里的两处（名单加一行分类页，种子文章多一个标签）由复查的人改，由写的人核对。
- 结论：CRITICAL 0，WARNING 0，SUGGESTION 2。查出的 1 条 WARNING 已改好。**可以合并。** 上线要等主人看过截图点头。

| 维度 | 结果 |
|---|---|
| 完整性 | 任务 7/7；规格差异里的 11 条需求都已实现，1 条移除的需求（首页作者列表）在代码里已经没有了 |
| 正确性 | 11 条需求的场景都有测试 |
| 一致性 | D1 至 D30 与代码一致 |

### 发现

| 级别 | 位置 | 情况 | 处理 |
|---|---|---|---|
| WARNING | `write-access.spec.ts` 的公开页面名单 | 分类页上多出「写文章」，没有任何测试抓到：名单里的标签页不是分类 | 已加一行分类页；同样改坏后 `公开页面没有入口`、`登录后只有首页有一个入口` 两条都失败，改回后通过 |
| SUGGESTION | `lib/categories.ts:16` | 标签里夹着看不见的字符时（如 `A<零宽空格>I`），页面走普通标签版式，规范地址也不是分类的那一个；列的文章一样，不泄漏。只有手工拼地址才会碰到 | 不拦合并，没有改。`add-category-picker` 已经合并，以后单独改一次就行 |
| SUGGESTION | `features/post-listing/CategoryNav.tsx:98` | 手机上，读者在脚本到之前就滑了那一排，脚本一到，那一排会回到当前项居中的位置。读代码得出；试的时候滑动没有生效，没有测成 | 不拦合并，没有改 |

### 重点逐条

「试」是在浏览器或真接口上实际跑的，「读」是看代码得出的。

1. **和样图对（试，看截图）：** 电脑与手机、中文与英文，次序、选中的样子、标题行都一致；排行榜、最热、喜欢、小图、数字都没有，也没有留空位置。不同的三处：电脑上「写文章」在搜索框左边（主人看过并同意），手机上保留搜索框（定好的），列表标题是「最新文章」而不是「最新」页签（页签归下一块）。
2. **没公开的不漏（试）：** 用真接口各做一篇草稿、别人的草稿、下线、等待审核、被退回的文章，加一篇已发布文章的未发布修改。读者、作者、站长三种身份，请求首页、九个分类页、第二页、全部标签、归档、站点地图、订阅、搜索，HTML 与随页数据里都没有它们的标题、摘要、正文、地址、标签和退回理由。分类里只有它们时是「还没有文章」，标题、说明、规范地址正常；空分类的第二页是 404。
3. **与登录无关（读，加 GitHub 上的测试）：** 两个页面的服务器代码都不读 Cookie；`post-browsing` 比对带与不带登录 Cookie 的初始 HTML，一样。
4. **版面不跳：** （试）320、390、768、1024、1280 五种宽度：「写文章」出现前后 137 个元素没有一个移动；切换语言时标题、搜索框、分类、列表都不动；当前分类都在可见范围内；分类页上没有「写文章」。慢网速下（390 与 1280 宽，首页、商业、生活）累计偏移为 0。例外见上面第二条 SUGGESTION。
5. **中英文（试）：** 十二项英文名与任务书一致；文章的标签和标题保持原文。
6. **写法不同的标签（试）：** `ai`、`ＡＩ`、`A I` 等五种写法的规范地址都是 `/tags?name=AI`，列的文章一样；不是分类的标签页与原来一样，不存在的仍是 404。
7. **作者卡片（试）：** 作者资料开启、两位作者时，首页只有标题行、分类、列表三块，没有那句介绍。
8. **请求与体积：** 打开首页，后端只收到一次请求（试）；文章页首屏脚本 152088 字节，改前 152257（GitHub 的输出与写的人改前的记录）。
9. **宽度、字号、键盘、读屏、颜色（试）：** 320 至 1440 共 15 种宽度、中英文、字号 100%、125%、200%、三个页面，270 种组合没有横向滚动、重叠、截断，点击范围最小 44px。Tab 依次走过写文章、搜索、十二项、文章，焦点环都在，焦点都在视口内。自动化无障碍检查（中英文、浅深色、两种宽度、三个页面）0 项。分类文字的对比度不低于 4.95。

### 改坏试验

每处改坏后跑相关测试，再还原。

| 改坏 | 结果 |
|---|---|
| 接口把草稿也列出来 | 失败：`草稿与下线的文章整页都不漏` |
| 去掉「写文章」提前抵掉的高度 | 失败：`出现时页面不动`（320 与 390 宽） |
| 脚本到了以后分类栏变高 | 失败：`版面不跳` 4 条 |
| 英文名漏一个（Life、All 各一次） | 失败：`英文界面：名称与各项是英文` |
| 规范地址用文章上的写法 | 失败：`写法不同只有一个规范地址` 3 条 |
| 空分类回 404；空分类有第二页 | 各有失败：`没有文章的分类` |
| 不标当前项 | 13 条失败 |
| 换两项的次序；不折叠全角 | 各有失败，3 条与 4 条 |
| 首页又去问作者 | 30 条失败 |
| 分类页放「写文章」 | 改之前**没有失败**；补了名单以后 `公开页面没有入口`、`登录后只有首页有一个入口` 两条都失败 |

### 检查结果

- GitHub：`66793f2b` 上 `make-check`、`e2e`（742 passed）、`security`、`check` 都通过，核对过跑的就是这个提交。之后改了一处测试和文档，以最后那个提交的检查结果为准。
- 合入最新 main（`50f71ef2`，含 add-category-picker），合并提交 `a0f15e46`，没有冲突：两边共用的 `categories.ts`、`category-labels.ts` 逐字相同；main 改过的规格需求和这一块的不重叠。
- 本机，合并后：`tsc` 退出 0；首页、标签页、归档页、`post-listing`、`categories`、`lib/i18n` 的单元测试 257 passed；改动文件的 `eslint`、`prettier` 通过；`openspec validate --strict` 通过。
- 本机，合并前：`write-access` 里改过的两条端到端测试通过。整套没有在本机跑。

### 没有验证的事

- 真手机没有试过。
- 现有文章大多没有九个分类的标签，上线时多数分类会是空的，要主人自己补标签。

## Baseline Compliance

| 条款 | 核对 | 结论 |
|---|---|---|
| arch §3、§4、§6 | 框架在 `features/post-listing`，由页面直接引；没有新依赖、新接口；文章页脚本没有变大 | 符合 |
| arch §5 | 测试名含需求名；改坏都有测试抓到 | 符合 |
| arch §7 | 服务器不读登录 Cookie；名称经编码放进地址，页面不输出未转义的内容 | 符合 |
| docs/baseline/design.md §2、§5、§7、§8 | 只用令牌；导航链接悬停与聚焦照基线；44px、焦点环、320 宽不横向滚动 | 符合 |
| prod BR-1 / AC-1、AC-6 | 见重点 2；空状态与读取失败都有 | 符合 |
| prod BR-13 / AC-7 | 新增的字都有中英文，文章的标签不翻译 | 符合 |

## Human Acceptance

未做。主人可以在手机上这样试：

1. 打开博客首页。最上面是「博客」和搜索框，下面一排分类按钮，再下面是文章；没有「这是 curry 的个人博客」。
2. 左右滑那一排按钮，应能滑到「生活」「全部标签」「归档」，整页不跟着左右动。
3. 点「AI」。「AI」变成选中的样子，下面只列 AI 的文章；没有文章时写「还没有文章」。
4. 按浏览器后退，回到首页，选中的是「综合」。
5. 点右上角「English」，分类变成英文，文章标题不变。
6. 登录后打开首页，标题右边有「写文章」；点进任一分类，没有这个按钮。
7. 在电脑上打开首页，分类在左边一栏，文章在右边。
