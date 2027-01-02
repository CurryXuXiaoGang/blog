# Verification: add-site-icons

## Implementation Evidence

- 时间：2027-01-01 22:32（+08:00）
- commit：实现 `8779cacd`；验证时 HEAD 为 `86b0f4d8`（其后合并了 origin/main，本 change 的图标与测试文件与 `8779cacd` 一致）

### 命令与结果

| 命令（在 apps/web，另注明者除外） | 结果 |
|---|---|
| `pnpm exec vitest run src/app/icons.test.ts` | 退出码 0，3 passed |
| `pnpm exec eslint .` | 退出码 0 |
| `pnpm exec prettier --check .` | 退出码 0 |
| `pnpm exec tsc --noEmit` | 退出码 0 |
| `pnpm build` | 退出码 0，路由含 /icon.svg、/apple-icon.png |
| 本机 e2e 子集（临时配置，端口 3457，不连 API） | 退出码 0，4 passed |
| 仓库根 `openspec validate add-site-icons --strict` | Change 'add-site-icons' is valid |
| 仓库根 `.sdd/scripts/check.sh` | 规格校验全部通过（50 passed, 0 failed） |

**没有跑的**：`make check`、`make e2e`（按协调者要求，整套与 e2e 交给 CI）。需要数据的两个 e2e 用例（文章页与作者主页、读不出来时）在本机没有运行过，首次运行在 CI。

### TDD：RED

实现子代理在放入图标前运行（记录自其报告）：Vitest 3 failed（三个文件均 ENOENT）；本机 e2e 子集 4 failed（头部图标标签数为 0，/favicon.ico 返回 404）。

### 换图后地址改变（tasks 1.3）

仓库外的临时副本给 `icon.svg` 追加一个换行后重新构建，页面里的 SVG 地址：

- 改前 `/icon.svg?icon.2a5mfwb9zynvm.svg`
- 改后 `/icon.svg?icon.31hkuf1x1--hn.svg`

临时副本已删除，自己起的进程已停，端口 3457 空闲。

### Scenario → 测试

| Scenario | 测试 | 本机 |
|---|---|---|
| 各页面声明三个图标 | e2e `页面带站点图标 / 首页、列表与写作页声明三个图标` | 通过 |
| 各页面声明三个图标 | e2e `页面带站点图标 / 文章页与作者主页声明三个图标` | 未运行，待 CI |
| 页面不存在与读不出来时 | e2e `页面带站点图标 / 页面不存在时` | 通过 |
| 页面不存在与读不出来时 | e2e `页面带站点图标 / 读不出来时` | 未运行，待 CI |
| 取图标文件 | e2e `页面带站点图标 / 取图标文件`；Vitest `页面带站点图标`（源文件哈希） | 通过 |
| 浏览器自己请求 /favicon.ico | e2e `页面带站点图标 / 浏览器自己请求 /favicon.ico` | 通过 |

### 基线自检（按 design.md 的 Baseline Compliance）

| 条款 | 依据 | 结论 |
|---|---|---|
| arch §2 绿灯 | 只跑了受影响部分，见上 | 待 CI 全绿 |
| arch §3 目录 | 三个图在 `apps/web/src/app/` 约定位置 | 符合 |
| arch §5 分层、可追溯 | 见 Scenario 表，测试名含需求名 | 符合（两个用例待 CI） |
| arch §5 权限与隔离 | 改动只有静态图与测试 | 不适用 |
| arch §6 性能预算 | 三个文件共 9564 字节，不进脚本包 | 符合 |
| design §1、§2、§5 | 没有改页面组件与样式 | 符合（渐变见 D6） |
| prod §8 AC-3、AC-4、AC-6 | 不依赖外部服务，无成本功能 | 符合 |
| 图不改 | 三个文件的 sha256 与选定的图一致 | 符合 |

### 评审

- 任务评审：通过，无 Critical / Important。
- 整分支终审（`8779cacd`）：无 Critical / Important 代码问题；一条 Minor 不改，见 design.md D7。
- 终审提示：站点镜像没有自动检查图标，发布后抽查 `/favicon.ico` 应为 200、`image/x-icon`。

### 复查 C1 的修复（2027-01-01 23:24，+08:00，commit `4dbb3a86`）

**根因**：run 53153669055 的失败差异里，两份页面的模块行与正文行内容相同、编号不同（`/`：`IconMark` 一次是 `1d`、一次是 `20`；文章页：正文行与 `IconMark` 在 `20`、`21` 间对调，正文里的路径引用 `$21:props:…` 跟着变）。原比较只给行排序，不处理编号。

**修法**：design D8、D9；只改 `apps/web/e2e/same-page.ts`，新增 `same-page.spec.ts`。

**TDD**（临时配置放仓库外，只跑这一个 spec，不起站点、不开浏览器）：

| 步骤 | 结果 |
|---|---|
| 旧实现 + 第一版用例 | 1 failed（同内容不同编号）、13 passed |
| 新实现第一版 | 14 passed；但真页面里 3 页解析报错（流的 `X`/`C` 行没有内容、同一编号多行） |
| 补流的两条用例，「不同」类断言收紧为必须是比较失败 | 2 failed → 实现后 16 passed |
| 补「路径引用中途经过另一个引用」 | 1 failed → 实现后 17 passed |
| 最终用例对旧实现再跑一次 | 3 failed、14 passed（旧实现还看不出同一编号内行的次序变化） |

**保存的真页面数据**：用现有构建（`13122630`，其后没有产品代码改动）起在 3461，后端换成只返回固定数据的小服务（3462），取首页、文章页、404 页、`/write` 各 15 次。同一页 15 次字节相同，本机没有复现次序变化，所以编号变化是脚本改出来的。一次性脚本（不进仓库）的结果，四页一致：

| 对原页面做的改动 | 新比较 |
|---|---|
| 不改 | 相同 |
| 除第 0 行外编号对调、各编号次序倒过来 | 相同（只排序行的旧办法：不同） |
| 数据里加 `/write` 链接（改不改编号） | 不同 |
| 标记里加 `/write` 链接 | 不同 |
| 删掉 `IconMark` 相关的一行 | 不同 |
| 改一处文字 | 不同 |

**其他**：`eslint`（两个文件）、`tsc --noEmit`、`prettier --check` 通过；`openspec validate add-site-icons --strict` 通过；`.sdd/scripts/check.sh` 50 passed。

**没有跑的**：`make check`、整套 e2e（本机负载高，交给 CI）；`admin-api.spec.ts`、`public-pages.spec.ts` 的调用用例因此还没有在新比较下运行过。没有重新构建。

**过程中**：一条读取 CI Playwright 报告的命令被权限检查拒绝，停下请示后不再看该报告。

### 第二轮复查 W1–W3 的修复（2027-01-02）

只改 `apps/web/e2e/same-page.ts` 与 `same-page.spec.ts`；做法见 design D9。

| 步骤 | 结果 |
|---|---|
| 加 W1（三个）、W2、W3、S3 的用例，对旧实现跑 | W1 两个、W2、W3、S3 缺失部分共 5 failed；末行没有换行的用例单独跑，20 秒全局超时未结束 |
| S3 共享行的第一版用例对旧实现就通过，换成两边行数相同的反例 | 1 failed |
| 新实现跑 `same-page.spec.ts` | 24 passed |

**真页面数据**：上次抓的页面没有留在磁盘上，用现有构建（未重新构建，早于合并 main）起在 3461、假后端起在 3462，重新抓了首页、文章、作者、归档、标签、搜索、订阅、`/write`、`/me`、404 共 10 页。一次性脚本（不进仓库）对每页：原样、以及除第 0 行外全部改编号并倒序，都判“相同”；数据里加一个 `/write` 链接判“不同”；10 passed。没有做同一页两次渲染次序不同的复现。

**静态检查**：`prettier --check .`、`tsc --noEmit` 通过；`eslint .`、`openspec validate add-site-icons --strict` 通过；`.sdd/scripts/check.sh` 51 passed。

**没有跑的**：构建、整套 e2e、`make check`（本机负载高，交给 CI）。S1、S2 未处理。

## OpenSpec Verify

### 2027-01-01 23:10（+08:00）· commit `13122630` · 新上下文（未参与规划与实施）

**结论：CRITICAL 1、WARNING 0、SUGGESTION 2。规格要求的图标行为全部符合；CI 的 e2e 因本 change 变红，修好前不应合并或归档。**

| 维度 | 结果 |
|---|---|
| Completeness | 任务 3/3；要求 1/1 有实现 |
| Correctness | Scenario 4/4 有实现与测试；site-icons 的 6 个用例在 CI 中运行并通过 |
| Coherence | D1–D7 与实现一致；现有 e2e 受影响，设计没有预见（见 C1） |

**CRITICAL**

- **C1 CI e2e 失败，由本 change 引起。** PR 44 在 `13122630` 的运行（53153669055）：668 passed、2 failed、10 skipped。失败的是 `e2e/admin-api.spec.ts:92`「作者带登录状态看文章 › 与不带时相同」的 `/` 与 `/posts/e2e-private/`。
  - 本分支前一次运行（53151924996，`86b0f4d8`）也红：653 passed、1 failed（只有文章页那条）。所以是时有时无，单纯重跑不能当作修好。main 最近 6 次 ci 全部成功。
  - 原因：页面有图标时，Next 16.5.2 在元数据里多输出一个客户端组件 `IconMark`（`metadata-elements.js` 的 `if (hasIcon)`）。它与正文引用的行编号按输出先后分配，先后不固定；`e2e/same-page.ts` 只对行排序，不处理编号。
  - 页面内容没有不同：三处失败差异去掉行编号与引用编号后逐行一致。登录 Cookie 不改变公开页面这一点仍成立。
  - `e2e/public-pages.spec.ts:73` 用同一个比较函数，推断有同样的偶发风险（这两次运行中未见失败）。
  - 建议：让 `same-page.ts` 的比较不依赖行编号（把引用换成被引用行的内容再比，不要只删编号），并在 design.md 与 plan.md 里补上这项影响。只改用 `metadata.icons` 不能避开，它同样输出 `IconMark`。
  - 处理结论：未处理（本次只报告，不改代码）。
  - 后续（`4dbb3a86`）：已按上述建议修改，证据见 Implementation Evidence「复查 C1 的修复」；CI e2e 未跑，待推送后确认。

**WARNING**：无。

**SUGGESTION**

- **S1** `读不出来时` 用例在停掉 api 后对 `/favicon.ico` 只断言状态码，规格该 Scenario 还要求类型与缓存头（design D7 已记）。本次在 api 不可达时实测三项都符合。处理结论：未处理。
- **S2** 「地址随图片内容变化」没有自动化测试，靠手工核对（design Test Strategy 已说明）。本次复核三张图各加一个字节后地址都变。处理结论：未处理。

**本次自己跑的**

| 命令或做法 | 结果 |
|---|---|
| `pnpm exec vitest run src/app/icons.test.ts` | 3 passed |
| `eslint .`、`prettier --check .`、`tsc --noEmit`、`pnpm build` | 退出码 0 |
| `openspec validate add-site-icons --strict`、`.sdd/scripts/check.sh` | 通过（50 passed, 0 failed） |
| e2e 子集（临时配置，端口 3461，api 不可达） | 4 passed |
| 临时副本删掉三张图后重跑 | Vitest 3 failed（ENOENT）；e2e 子集 4 failed（图标标签 0 个，`/favicon.ico` 404） |
| standalone 产物起在 3462，api 不可达 | `/`、`/write`、`/me`、404 页、503 的文章页与作者页头部都是同样三个标签；三个地址带与不带查询串均 200、类型正确、sha256 一致、`public, max-age=0, must-revalidate` |
| 临时副本三张图各加一个换行后构建 | 三个地址的哈希都改变 |
| `gh pr checks 44` 与日志、Playwright 报告 | check、make-check、security 通过；e2e 失败（见 C1）；site-icons 6 个用例全部通过，含本机没跑过的文章页与作者主页、读不出来时 |

临时配置与临时目录已删除，自己起的进程已停。

**没有核对的**：各浏览器实际选用 SVG 还是 ICO（design D2 已说明没有自动化验证）；本机没有构建站点镜像。

### 2027-01-01 23:55（+08:00）· commit `2eb7d914` · 新上下文（未参与规划、实施与 C1 修复）

**结论：CRITICAL 0、WARNING 3、SUGGESTION 3。C1 已解决，CI 全绿，可以归档（带下列改进项）。页面比较对构造出的少数畸形或罕见数据仍会判“相同”，没有做到“任何内容差异都判不同”。**

| 维度 | 结果 |
|---|---|
| Completeness | 任务 5/5；要求 1/1 有实现 |
| Correctness | Scenario 4/4 有实现与测试，CI 通过 |
| Coherence | D1–D8 与实现一致；D9「解析不了的数据直接报错」没有完全做到（W1） |

**CRITICAL**：无。上一轮 C1：`4dbb3a86` 只改 `same-page.ts` 并新增 `same-page.spec.ts`，`admin-api.spec.ts`、`public-pages.spec.ts` 未改；CI e2e 通过。

**WARNING**（均只报告，未处理；HTML 标记仍逐字比较，页面上看得见的差异不受影响）

- **W1 解析出错可能被吞。** `same-page.ts:43-47`：文本行的长度不是十六进制数时，解析就此停止，后面的行全部丢掉，两份后续行不同的数据判“相同”。另外，末行没有换行时 `same-page.ts:49-52` 不前进，15 秒内未结束（不会通过，但也不报错）。建议：找不到分隔符或长度不是数时抛错。
- **W2 长文本行被当作引用展开。** `same-page.ts:100`：文本行的值也走 `expand`。两份文本行分别是 `$2:甲`、`$2:乙`（第 2 行是对象）时判“相同”。建议：`tag === 'T'` 的值不展开。
- **W3 成环引用改指看不出。** `same-page.ts:94`：回到祖先一律记为 `'itself'`，不记是哪一个。第 2 行由指向第 1 行改为指向自己，判“相同”。建议：记下回到的是上面第几层。

W1–W3 的输入是手工构造的；本次取到的真页面数据里没有文本行，没有见到这些情况。

**SUGGESTION**

- **S1、S2**：同上一轮，未处理。
- **S3** 两个指向不同但都不存在的属性的路径引用判“相同”（`same-page.ts:83-89`）；“两处引用同一行”与“引用两个内容相同的行”判“相同”（内容一致，行数不同）。处理结论：未处理。

**本次自己跑的**

| 命令或做法 | 结果 |
|---|---|
| 反例脚本（不进仓库）：文字、链接地址、多/少一行、多一条资源提示、类型、行标签、引用改指、引用指向不存在的行、`$$` 转义 | 都判“不同” |
| 反例脚本：标记里或数据脚本之后多「写作」链接、带属性的脚本、formState 与二进制 chunk | 都判“不同” |
| 反例脚本：没有数据、没有第 0 行、坏 JSON | 抛错 |
| 反例脚本：上面 W1–W3、S3 | 判“相同”（末行无换行为超时） |
| 现有构建（合并 main 之前，未重新构建）起在 3461、api 不可达，取 `/`、`/write`、`/me`、`/subscribe`、404、503 文章页的真数据后改写 | 原样与改行编号判“相同”；数据或标记里加 `/write` 链接、多一行、删 `IconMark` 行、改一处文字判“不同” |
| `same-page.spec.ts` | 17 passed |
| `icons.test.ts`、`tsc --noEmit`、`eslint` 与 `prettier --check`（两个比较文件）、`.sdd/scripts/check.sh` | 3 passed；退出码 0；51 passed |
| `gh pr checks 44`（head `2eb7d914`，run 53158590610） | check、make-check、e2e、security 通过；e2e 687 passed、10 skipped、0 failed |

CI 日志是点号输出，不带用例名。按 `playwright test --list` 的 697 个用例与日志里 697 个点号按序对应：`admin-api` 8、`public-pages` 8、`site-icons` 6、`same-page` 17 全部通过、无跳过；10 个跳过全是截图用例。没有读取 Playwright 报告。

C1 原先时有时无，一次通过本身不能证明已修；依据是上面对真页面数据改编号的核对和 `same-page.spec.ts`。自己起的进程已停。

### 2027-01-02 00:41（+08:00）· commit `a3e24330` · 新上下文（未参与规划、实施与修复）· 第三轮，范围只限 W1–W3

**结论：未完成。代码阅读与 CI 没有发现 CRITICAL 或 WARNING；要求的自构造反例一条都没有执行，所以“不同一定判不同、坏输入一定报错且不死循环”本轮没有独立验证。**

**缺口**：反例与随机对照脚本写在一条命令里，被 Claude Code 内置安全检查拒绝（提示为无法确定命令里是否有危险删除；命令本身不删除文件）。按 `.superpowers/review.md` 停下写明，没有改写重发，等协调者决定是否补跑。

**代码阅读（未执行验证）**

- CRITICAL、WARNING：无。
- W1：长文本行缺逗号、长度不是十六进制、长度超出数据，以及普通行缺换行，都走 `check` 抛错。`parse` 每轮要么抛错要么前移，`walk` 每个编号只入队一次，没有看到不终止的路径。
- W2：`tag === 'T'` 的值不改写。
- W3：引用写成目标行的新编号，成环时改指会得到不同编号。
- **S1**（SUGGESTION，新）行的正则用 `.`，它不匹配 U+2028 / U+2029，而 `JSON.stringify` 不转义这两个字符：正文含它们时，相同的两页会报“读不懂”。会报错，不会误判相同。处理结论：只报告。
- **S2**（SUGGESTION，新）全大写、没有内容的行（如 `0:HELLO`）被当作只有标签的行接受，两份一样时判“相同”，不报错。处理结论：只报告。
- **S3**（SUGGESTION，新）第 0 行到不了的行各自单独列出，“引同一行”与“引两个内容相同的行”分不出。处理结论：只报告。

**CI**（`gh pr checks 44`，head `a3e24330`，run 53164375825）：check、make-check、e2e、security 通过；make-check 后端 2747 passed、前端 3574 passed；e2e 724 项，714 passed、10 skipped、0 failed。

e2e 日志只有总数，不带用例名（报告器是 html），没有读取 Playwright 报告。`site-icons.spec.ts` 跑过且通过是**推断**：CI 没有用 `E2E_ARGS` 过滤，该文件 6 个用例在 `playwright test --list` 里、没有跳过标记，整套 0 failed。本地列出 719 项，与 724 的差应来自 CI 试合并的 main（`412a92a8`，#45 改了 `authors.spec.ts`），没有逐条对应。

**合入 main 的影响**：`a3e24330` 合入 `45640519` 后，本 change 的代码与 `b8a148c2` 一致。CI 测的是与 `412a92a8` 的试合并。之后 main 又合入 #48（`63ec394a`，只改基线与规范文档），本地试合并无冲突，没有跑 CI。

**本次自己跑的**：`openspec validate add-site-icons --strict` 通过。没有构建、没有起站点、没有跑本机测试。

### 2027-01-02 00:47（+08:00）· commit `4c60b360` · 协调者决定（归档会话记录，不是新一轮复查）

- 第三轮复查的额外反例和随机对照**没有执行**，原因是命令被安全检查拒绝。协调者决定（2027-01-02）：不补跑，也不代跑。
- 结论依据：读代码、仓库里的比较测试（`same-page.spec.ts`）和 GitHub 结果（`a3e24330`：check、make-check、e2e、security 四项通过，e2e 714 passed、10 skipped、0 failed）。
- 结论：**CRITICAL 0、WARNING 0**。第三轮的 SUGGESTION S1–S3 记下，不处理。

## Baseline Compliance

核对时间与 commit 同上。规划基线 `7da48b92` 之后，`docs/baseline/` 与 `sdd-standard.md` 在 origin/main 上没有变化。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch §2 绿灯 `make check` | CI `make-check` 通过 | 符合 |
| arch §5 端到端、§8 发布 | CI `e2e` 2 failed | **不符合**（C1）；design 的「合并前 CI 须全绿」未满足 |
| arch §3 目录 | 三张图在 `apps/web/src/app/`，无现有源码改动 | 符合 |
| arch §5 分层、可追溯 | 4 个 Scenario 都有测试，测试名含需求名 | 符合 |
| arch §5 权限与隔离 | 只有静态图与测试 | 不适用 |
| arch §6 性能预算 | 三个静态图，不进脚本包 | 符合 |
| arch §4 编码规范 | eslint、prettier、tsc 通过 | 符合 |
| design §1、§2、§4、§5 零阴影零渐变与令牌 | 页面组件与样式未改；渐变只在图标文件内（design D6） | 符合 |
| design §7、§8 可访问性与响应式 | 页面正文无改动 | 不适用 |
| prod §8 AC-3、AC-4、AC-6 | api 不可达时图标仍可取，404 与 503 页带图标 | 符合 |
| 公开仓库 | diff 与提交中没有邮箱（提交邮箱为 noreply）、账号编号、本机路径、花费 | 符合 |

### 2027-01-01 23:55（+08:00）· commit `2eb7d914`

`docs/baseline/` 与 `sdd-standard.md` 与 origin/main（`ea6f24dd`）相同。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch §2 绿灯 `make check` | CI `make-check` 通过 | 符合 |
| arch §5 端到端、§8 发布 | CI `e2e` 687 passed、0 failed | 符合（上一轮的不符合已解决） |
| arch §4 编码规范 | CI `make-check` 通过；改动文件 eslint、prettier、tsc 通过 | 符合 |
| arch §5 分层、可追溯 | 图标 4 个 Scenario 有测试；比较函数有自己的用例（边角见 W1–W3） | 符合 |
| design（界面条款） | C1 修复只改测试代码，界面无改动 | 与上一轮相同 |
| 公开仓库 | diff 中未搜到邮箱、本机路径、账号编号 | 符合 |

### 2027-01-02 00:41（+08:00）· commit `a3e24330`

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch §2 绿灯 `make check` | CI `make-check` 通过 | 符合 |
| arch §5 端到端、§8 发布 | CI `e2e` 714 passed、10 skipped、0 failed | 符合 |
| arch §4 编码规范 | CI `make-check` 通过 | 符合 |
| design（界面条款） | `b8a148c2` 只改测试代码与记录 | 与上一轮相同 |
| design §9、prod BR-13 与 AC-7（#48 新增，尚未合入本分支） | 本 change 只加图标，没有新增用户看得到的文字 | 不适用 |

### 2027-01-02 00:47（+08:00）· commit `4c60b360`（归档前，已合入最新 origin/main）

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch §2 绿灯 `make check`、§5 端到端 | 协调者已把 origin/main（`5464bd03`）合入本分支；合并后的整套测试交给 GitHub。本机没有跑整套、没有构建，也没有再做一轮复查 | **待 GitHub**（合并前须全绿） |
| design §9、prod BR-13 与 AC-7（main 新增） | 本 change 没有界面文字。协调者告知：中英文页面都确认过三个图标标签在（本会话没有自己核对） | 符合（没有要翻译的文字） |

## Human Acceptance
