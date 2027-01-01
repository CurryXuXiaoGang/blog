# Verification: update-page-descriptions

## Implementation Evidence

记录时间：2027-01-01（+0800）。代码提交：Task 2 `bf85ea74`，Task 1 `ed0367e1`。

**还没有的证据**
- 全量检查 `make check` 与 `make e2e`：本机没有跑，等 GitHub 在 PR 上跑。
- 构建与构建产物的搜索（新模块不进浏览器脚本、首屏脚本体积）：由派活的人补。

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

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 固定文案随界面语言 | `页面标题与简介 / 固定文案随界面语言：首页 %s`、`…：标签页 %s`、`…：归档页 %s`、`…：列表读不出来时说明照给`；`页面标题与简介 / 订阅说明页、说明里不写是谁的博客 %s` |
| 说明里不写是谁的博客 | `页面标题与简介 / 说明里不写是谁的博客：首页 %s`（含 `/?page=2`）、`…：标签页 %s`、`…：归档页 %s`；`页面标题与简介 / 订阅说明页、说明里不写是谁的博客 %s` |
| 文章页的标题与简介 | 现有测试 `posts/[slug]/page.test.tsx`「页面标题与简介 / 文章页的标题与简介；canonical 是接口给的地址」，本 change 不改，本机没有跑，等 GitHub |

### 基线自检（design.md Baseline Compliance）

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md §2 | 本机只跑上面的测试文件与静态检查 | 全量检查待 GitHub |
| arch.md §3 前端目录 | 新文字表在 `apps/web/src/lib/` | 符合 |
| arch.md §4 lint | `eslint.config.mjs` 只加了 `'src/lib/page-descriptions.ts',` 一行（D4） | 符合 |
| arch.md §5 | 上表的测试名含「页面标题与简介」 | 符合 |
| arch.md §6 首屏脚本 | `grep -rn "page-descriptions" apps/web/src`：只有首页、标签页、归档页三个 `page.tsx` 引用 | 体积待构建产物检查 |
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

## Baseline Compliance

## Human Acceptance
