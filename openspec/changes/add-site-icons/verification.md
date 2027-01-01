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

## Human Acceptance
