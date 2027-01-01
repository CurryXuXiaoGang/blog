# Verification: update-page-descriptions

## Implementation Evidence

记录时间：2027-01-01（+0800）。代码提交：Task 2 `bf85ea74`，Task 1 `ed0367e1`。

**还没有的证据**
- 全量检查 `make check` 与 `make e2e`：本机没有跑，等 GitHub 在 PR 上跑。

### Task 1：首页、标签页、归档页（`ed0367e1`）

命令（下称 V1）：`pnpm --dir apps/web exec vitest run src/app/page.test.tsx src/app/tags/page.test.tsx src/app/archive/page.test.tsx --maxWorkers=2`

| 步骤 | 结果 |
|---|---|
| 第一次 RED（只改测试） | V1：13 失败、122 通过（共 135）。失败的都是「页面标题与简介」新增或改过的用例：`toBe` 收到带「curry」的旧句子，`not.toMatch(/curry/i)` 不通过 |
| 第一次 GREEN | V1：135 通过 |
| lint 失败 | `pnpm --dir apps/web run lint` 退出码 1：`src/lib/page-descriptions.ts` 6:11、7:11、8:14「界面文字不写死中文」，共 3 个错误。规划没有提到这条规则，停下来问 |
| 批准 | 协调者批准把该文件加进文字表清单（design.md D4，提交 `71cc7312`） |
| 第二次 RED（补「生活」，规格 `f8de4be7`） | 只改 `page.test.tsx` 后跑 `vitest run src/app/page.test.tsx --maxWorkers=2`：3 失败、51 通过（共 54）。首页 zh-CN、首页 en-US、「列表读不出来时说明照给」收到八个分类的旧句子 |
| 第二次 GREEN | V1：3 个文件、135 通过 |

以上 RED / GREEN 是实现子代理的记录。提交后在 `ed0367e1` 上复跑 V1：`Test Files 3 passed (3)`、`Tests 135 passed (135)`。输出里有一行 `read-failed` 的 warn 日志（`page: home`），改代码前就有，用例全部通过。没有超时。

### Task 2：订阅说明页（`bf85ea74`）

命令（下称 V2）：`pnpm --dir apps/web exec vitest run src/app/subscribe/page.test.tsx --maxWorkers=2`

| 步骤 | 结果 |
|---|---|
| RED | V2：2 失败、5 通过（共 7）。zh 收到 `用订阅阅读器接收 curry 博客的新文章。`，en 收到 `Get new posts from curry's blog in a feed reader.` |
| GREEN | V2：7 通过 |
| 格式 | `format:check` 第一次退出码 1（只有 `subscribe/page.test.tsx`），对该文件运行 `prettier --write` 后 V2 仍是 7 通过，`format:check` 退出码 0 |

以上是实现子代理的记录。在 `ed0367e1` 上复跑 V2：`Test Files 1 passed (1)`、`Tests 7 passed (7)`。

### 静态检查（在 `ed0367e1` 上）

| 命令 | 结果 |
|---|---|
| `pnpm --dir apps/web run typecheck` | 退出码 0 |
| `pnpm --dir apps/web run lint` | 退出码 0 |
| `pnpm --dir apps/web run format:check` | 退出码 0，`All matched files use Prettier code style!` |
| `openspec validate update-page-descriptions --strict` | `Change 'update-page-descriptions' is valid` |

### 合并 main 以后（`fde65691`，含 PR #42 add-post-review）

合并没有冲突，主规格 `seo-metadata` 没有变，MODIFIED 不用重写。

| 命令 | 结果 |
|---|---|
| V1、V2 的四个文件加 `src/app/posts/[slug]/page.test.tsx`（`--maxWorkers=2`） | 5 个文件、179 通过，没有超时 |
| `pnpm --dir apps/web run typecheck`、`lint`、`format:check` | 退出码都是 0 |
| `pnpm --dir apps/web build` | 退出码 0 |

### 构建产物与页面（改前 `ea6f24dd` 的代码，改后 `fde65691`）

在 `.next/static`（浏览器会下载的全部 js、css、json、map、txt、html）里逐句搜，转义写法和两种撇号都算。数字是含这一句的文件数：

| 句子 | 中文：改前 → 改后 | 英文：改前 → 改后 |
|---|---|---|
| 首页新说明 | 0 → 0 | 0 → 0 |
| 标签页新说明 | 0 → 0 | 0 → 0 |
| 归档页新说明 | 0 → 0 | 0 → 0 |
| 标签页旧说明 | 1 → 0 | 1 → 0 |
| 归档页旧说明 | 1 → 0 | 1 → 0 |
| 订阅说明页旧说明 | 1 → 0 | 1 → 0 |
| 订阅说明页新说明 | 0 → 1 | 0 → 1 |
| 首页看得见的介绍 `authorIntro`（本次不删） | 1 → 1 | 1 → 1 |

订阅说明页的说明照 plan.md 原地改，没有移走，所以还在一个脚本里。只有 /subscribe 加载这个脚本，/、/tags、/archive 和文章页都不加载。

文章页首屏脚本（gzip，算法同 `post-quality.spec.ts`，示例文章）：改前 152257 字节、8 个文件；改后 152219 字节、8 个文件；上限 153600。改后的数含 PR #42 的代码。改前的数与 GitHub 在 `ea6f24dd` 上量到的相同。

用构建结果起站点，后面接只有示例文章的假接口，中英文各请求 /、/?page=2、/tags、/tags?name=示例、/archive、/subscribe：
- description 与规格逐字相同，og:description、twitter:description 与它相同，都不含「curry」；
- title、canonical、og:image 与改前相同。

首页、标签页、归档页、订阅说明页，中英文、深浅色、320 / 390 / 1280 宽共 48 张截图，与改前逐字节相同；320 宽没有横向滚动。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 固定文案随界面语言 | `页面标题与简介 / 固定文案随界面语言：首页 %s`、`…：标签页 %s`、`…：归档页 %s`、`…：列表读不出来时说明照给`；`页面标题与简介 / 订阅说明页、说明里不写是谁的博客 %s` |
| 说明里不写是谁的博客 | `页面标题与简介 / 说明里不写是谁的博客：首页 %s`（含 `/?page=2`）、`…：标签页 %s`、`…：归档页 %s`；`页面标题与简介 / 订阅说明页、说明里不写是谁的博客 %s` |
| 文章页的标题与简介 | 现有测试 `posts/[slug]/page.test.tsx`「页面标题与简介 / 文章页的标题与简介；canonical 是接口给的地址」，本 change 不改，合并 main 以后跑过 |

### 基线自检（design.md Baseline Compliance）

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md §2 | 本机只跑上面的测试文件与静态检查 | 全量检查待 GitHub |
| arch.md §3 前端目录 | 新文字表在 `apps/web/src/lib/` | 符合 |
| arch.md §4 lint | `eslint.config.mjs` 只加了 `'src/lib/page-descriptions.ts',` 一行（D4） | 符合 |
| arch.md §5 | 上表的测试名含「页面标题与简介」 | 符合 |
| arch.md §6 首屏脚本 | `grep -rn "page-descriptions" apps/web/src`：只有首页、标签页、归档页三个 `page.tsx` 引用 | 符合，152257 → 152219 字节，见「构建产物与页面」 |
| docs/baseline/design.md §9 | 中英两套，句子与 spec.md 一致，无感叹号和表情符号 | 符合 |
| prod.md §8 AC-1 至 AC-6 | 不改内容、登录、成本、个人数据、列表 | 不适用 |

依赖、`openapi.json`、`apps/api`、`apps/web/e2e`、`apps/web/src/features` 相对 `ea6f24dd` 没有改动（`git diff --stat` 无输出）。

### 评审

| 评审 | 结论 |
|---|---|
| Task 1（一轮） | 规格符合，Approved，没有问题 |
| Task 2（一轮） | 规格符合，Approved，没有问题 |
| 收尾（整个分支 `ea6f24dd..ed0367e1`） | 代码与测试没有 Critical / Important 问题。一条 Important：当时还没有本文件，且合并前要有 CI 结果并完成 verify 与归档 |

收尾评审的 Minor（都没有改）：
- design.md「规划评审」没有写明那轮评审在「生活」与 D4 之前。实际在它们之前：这两处是之后由协调者决定的。
- 标签页、归档页读不出数据时的说明没有单独用例；两页与正常分支用同一个变量。
- proposal.md 与 design.md 提到的 `add-home-categories`、`add-category-picker` 还不在本分支上。

## OpenSpec Verify

时间：2027-01-02 00:33（CST）。复查的提交：`117d8fe8`（与 PR 49 的 head 一致）。实测用的是它合入 main 以后的代码（`056df0d7`，含 PR 45 打开作者资料、PR 48 中英文一起做）。新上下文：是（复查者没有参与规划和写代码）。

### 结论

| 维度 | 状态 |
|---|---|
| Completeness | 任务 2/2；1 条 MODIFIED 要求找到实现 |
| Correctness | 3 个 Scenario 都有测试；实测与规格一字不差 |
| Coherence | 设计决定 D1–D4 与代码一致 |

CRITICAL 0，WARNING 0，SUGGESTION 1。没有必须改的。

### SUGGESTION

1. `apps/web/src/app/tags/page.tsx`、`apps/web/src/app/archive/page.tsx`：列表读不出来时说明照给，没有单独的测试（首页有）。本次让接口全部返回 500 实测过，两页的说明都还在。处理结论：不改，记在这里。

### 实测

把 main `412a92a8` 和合并以后的代码各构建一份，连同一个假接口，中英文各请求 10 个地址（/、/?page=2、/tags、单个标签、/archive、单个月份、/subscribe、文章页、搜索页、作者主页），逐项比较：

- 首页、标签页、归档页、订阅说明页的 description、og:description、twitter:description 三者相同，与规格逐字相同，都不含「curry」。
- 标题、规范地址、分享图和其余页面元信息与 main 相同。文章页、搜索页、作者主页的元信息全部没有变。
- 去掉脚本以后的页面正文 HTML 与 main 逐字相同，所以看得见的字没有变；首页那句介绍还在。
- 作者资料开着、关着各试一遍，接口全部读不出来也试一遍，说明都照给。
- 浏览器会下载的文件里：首页、标签页、归档页的新说明一句都没有，旧说明也没有了；订阅说明页那句在一个脚本里，首页、标签页、归档页、文章页都不加载它。
- 文章页首屏脚本（示例文章，同一算法）：151882 → 151814 字节，上限 153600。

和 PR 45 没有互相影响：两边没有改过同一个文件，合并没有冲突。

`eslint.config.mjs` 与 main 比只多登记新文件那一行。

### 改坏试验

改完都已还原。

| 改坏的地方 | 失败 | 抓到它的测试 |
|---|---|---|
| 首页中文说明换回旧句子 | 3 | 固定文案随界面语言：首页 zh-CN；说明里不写是谁的博客：首页 zh-CN；列表读不出来时说明照给 |
| 标签页英文、归档页中文换回旧句子 | 4 | 两页各自的「固定文案随界面语言」与「说明里不写是谁的博客」 |
| 首页列表读不出来时不给说明 | 1 | 列表读不出来时说明照给 |

### 检查

| 检查 | 结果 |
|---|---|
| vitest：首页、标签页、归档页、订阅说明页、文章页、根布局 | 191 passed |
| eslint（`src/app`、`src/lib`）、tsc、构建 | 通过 |
| GitHub，提交 `117d8fe8` | `check`、`make-check`、`e2e`、`security` 四项都通过 |

主规格：MODIFIED 的那一条与 main 逐字比过，只换了说明的字句，多了一个 Scenario，没有丢字。

### 批准

- 主人 2027-01-01（待办 191 的 e4697）：「可以，做好就直接上线」。问的原话见 design.md 的 Context。
- 协调者 2027-01-02 转来：主人也授权了过夜合并。合并由协调者做。

## Baseline Compliance

核对提交 `117d8fe8` 与合入 main 以后的代码。

| 基线条款 | 依据 | 结论 |
|---|---|---|
| arch §2 绿灯 | 见上面的 GitHub 结果；最后的提交由 PR 的检查再跑 | 符合 |
| arch §3、§4 目录与 lint | 新文字表在 `lib/`，只多登记一行 | 符合 |
| arch §5 测试 | 测试名带需求名；改坏都被抓到 | 符合 |
| arch §6 首屏脚本 | 比 main 小 68 字节，低于上限 | 符合 |
| design.md §9 文案 | 平实，无感叹号，中英两套 | 符合 |
| prod BR-13、AC-7 | 四个页面中英文逐字核对，没有漏翻和混用 | 符合 |
| 安全 | 只换固定文字，没有新的输入、接口、依赖和日志 | 符合 |

## Human Acceptance

未做。上线以后在手机上可以这样试：

1. 打开博客首页、标签页、归档页、订阅说明页，看得见的字应与以前一样。
2. 把首页网址发到会显示预览卡片的聊天软件，卡片上的说明应是「读 AI、软件、硬件、具身智能……方面的文章。」，没有「curry 的个人博客」。聊天软件可能还记着旧卡片，过一段时间才更新。
3. 过几天在搜索引擎里搜博客，说明会换成新的一句，时间由搜索引擎决定。
