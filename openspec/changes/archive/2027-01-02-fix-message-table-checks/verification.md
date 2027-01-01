# Verification: fix-message-table-checks

## Implementation Evidence

时间：2027-01-02 00:48（+08:00）。代码提交：`3609f9c1`（Task 1）、`04a7ee7d`（Task 2）。下面的命令在 `apps/web` 下运行。

### 先失败（补检查之前与之后）

- Task 1：补类型前，只在 `en` 里临时加 `extra`，`pnpm run typecheck` 退出 0（放过了）。补类型后，只加在 `en` 里报 TS2353，只加在 `zh` 里报 TS2741，都退出 2；还原后退出 0。
- Task 2：补测试前做了 10 处改坏，typecheck 全部放过；当时跑的现有测试放过 3 处：`lib/i18n` 的 `en.noAuthorPosts` 填中文、`reader-data` 的 `en.eraseFailed` 填中文和 `zh.about` 留空。其余 7 处已被页面测试抓到，`app/subscribe` 与 `page-descriptions` 的改坏全在其中。`lib/i18n` 的中文留空试了三个 key，现有测试都能抓到。「放过」只指当时跑的那些测试文件，不是全量。
- Task 2：加了新测试后，改坏留在原处跑四个新测试文件：8 failed、98 passed，失败名指出 `tagTitle`、`noAuthorPosts`、`tags`、`archive`、`about`、`eraseFailed`、`feedAddress`、`openFeed`。改坏随后全部还原。

以上两段是实施子代理的记录；下面是协调会话在 `04a7ee7d` 上重新运行的结果。

### 通过

| 命令 | 结果 |
|---|---|
| `pnpm exec vitest run <四个新测试文件> src/features/reader-data/DataSection.test.tsx src/features/post-reactions/messages.test.ts --maxWorkers=2` | 168 passed，无超时、无重跑 |
| `pnpm run typecheck` | 退出 0 |
| `pnpm run lint` | 退出 0 |
| `pnpm run format:check` | 退出 0 |
| `git diff b585050a 04a7ee7d` | 字表文字未变；非测试代码只改了 `readMessages.ts` 的类型和 `page-descriptions.ts` 的 `export` |

整套检查（`make check`、`make e2e`，含全量测试、构建和首屏脚本体积）本机没有运行，等 PR 上 GitHub 的结果。

### 合并 main 以后（`b43f7c0c`，含 PR #46、#49）

合并没有冲突。四个新测试文件加订阅页、`reader-data`、`post-reactions/messages`、首页、标签页、归档页的测试：10 个文件、311 passed，没有超时。`typecheck`、`lint`、`format:check` 都退出 0。ESLint 登记的字表没有新增，没有漏查的。

### Scenario → 测试

本 change 为 `skip_specs`，没有 Scenario。

### 基线自检

| 基线条款 | 依据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 | 本机只跑了上表；`make check` 与 `make e2e` 由 CI 跑 | 待 CI |
| arch.md §4 | typecheck、lint、format:check 通过；改动里没有 `any` | 符合 |
| arch.md §5 | 没有 Scenario；新测试与源码同目录 | 符合 |
| arch.md §6 首屏脚本 | `readMessages.ts` 只改类型写法，文字不变；体积未在本机量 | 待 CI |

### 评审

每个 Task 评审一轮，均通过，无 Critical 和 Important。一条 Minor，已改（见下面「评审后的修改」）：`page-descriptions.ts` 的 `en` 原来没有按 `zh` 定类型，只在 `en` 里多写一个 key 不会被发现。按任务书不另做收尾评审。

### 评审后的修改：`page-descriptions.ts` 按 `zh` 定类型

代码提交：`310da7be`。命令在 `apps/web` 下运行，临时改坏已全部还原。

- 改之前：只在 `en` 里临时加 `extra`，`pnpm run typecheck` 退出 0（放过了）。
- 改之后：只加在 `en` 里报 TS2353，只加在 `zh` 里报 TS2741，都退出 2；还原后退出 0。
- `pnpm exec vitest run src/lib/page-descriptions.test.ts src/app/page.test.tsx src/app/tags/page.test.tsx src/app/archive/page.test.tsx --maxWorkers=2`：4 个文件、138 passed。
- `pnpm run typecheck`、`pnpm run lint`、`pnpm run format:check`：退出 0。
- 文字一字未改。上面「通过」表里说非测试代码对 `page-descriptions.ts` 只改了 `export`，是 `04a7ee7d` 时的情况。

### 独立复查以后补的（2027-01-02）

改动很小，由协调会话直接做，没有派子代理。下面的改坏都已还原。

先证明抓不到：`post-authoring/messages.ts`、`post-reactions/messages.ts`、`readMessages.ts` 各把一句英文、一句中文改成空格，再在 ESLint 名单里多登记一份 `src/lib/new-words.ts`。`typecheck` 退出 0；七个相关测试文件 841 passed，全部放过。

加 `src/message-tables.test.ts` 以后：

| 改坏 | 结果 |
|---|---|
| 上面那些 | 4 failed：三份表各列出留空的 key；名单那条指出 `src/lib/new-words.ts` 没查，并说明怎么加 |
| 名单里去掉 `app/subscribe/messages.ts`；`reader-data` 一句英文填中文；写作页少一句英文；`page-descriptions` 少一句中文；`otherLanguage` 的英文改掉 | 5 failed，每处都说出文件和 key |
| 放进 `add-home-categories` 的 `categoryLabels.ts` 和 `categories.ts`，把「职场」的英文改成中文 | 1 failed，只报「职场」；其他中文 key 没有误报 |
| `otherLanguage` 的中文界面那一格改错 | 新测试不查这一句写得对不对；页眉的现有测试 2 failed |

全部还原以后：新测试、`lint-rules.test.ts`、三处字表的测试，5 个文件、447 passed；`typecheck`、`lint`、`format:check` 退出 0。非测试代码相对 `cff3ea34` 没有改动。

删掉的重复检查：上文 `04a7ee7d` 新建的四个测试文件；`post-authoring/messages.test.ts` 的「key 相同」和「英文不含中文」；`post-reactions/messages.test.ts` 的「英文里没有中文」。新测试都覆盖了。整套检查等 GitHub。

## OpenSpec Verify

时间：2027-01-02 03:43（CST）。复查的提交：第一轮 `cff3ea34`，第二轮 `baec460d`（与 PR 52 的 head 一致，含 main `d5816895`）。新上下文：是（复查者没有参与规划和写代码）。

### 结论

| 维度 | 状态 |
|---|---|
| Completeness | 任务 4/4；`skip_specs`，没有规格要求 |
| Correctness | 不适用（没有规格要求）；三样检查逐句改坏都抓到 |
| Coherence | 设计决定 D1–D9 与代码一致 |

CRITICAL 0，WARNING 2（第一轮提出，都已改好），SUGGESTION 0。

### WARNING（第一轮，已关闭）

1. 写作页、点赞收藏与 `readMessages.ts` 三份表英文留空时没有检查失败。处理结论：**已改**，`src/message-tables.test.ts` 用同一段代码查全部 7 份。
2. 新字表登记了、但没写检查时，没有检查会发现。处理结论：**已改**，名单与查过的字表两个方向都核对。

### 改坏试验（`baec460d`，都已还原）

| 改坏的地方 | 结果 |
|---|---|
| 7 份表的每一句英文都留空（共 464 句） | 每一句都被点名，没有漏 |
| 7 份表的每一句中文都留空（共 464 句） | 同上 |
| 7 份表的每一句英文都换成中文 | 同上 |
| 每份表各删一句英文；各删一句中文 | 7 份都被点名 |
| 名单里去掉一份查过的；名单里多登记一份没查的；从 `TABLES` 里去掉一份 | 各有 1 条失败 |
| `lib/categories.ts` 有了文件但没登记；登记了但文件还没有 | 前者失败；后者通过，与 D8 一致 |
| 英文界面的语言按钮改成「中文版」 | 失败 |
| 中文界面的语言按钮不写「English」 | 新测试不查，页眉的测试 4 条失败 |

### 删掉的检查有没有少查

没有。删掉的是英文里有没有中文、留空、两边的 key 相同，新测试对每份表都查。占位符、逐字核对、感叹号、给其他作者的话，这几样还在原处。中文界面按钮上的「English」改由页眉的测试守着，试过能抓到。

### 机器慢的时候

- 慢的只有加载 eslint 的配置，它在 `beforeAll` 里，时限 300 秒，与 `lint-rules.test.ts` 相同。判断对错时不看时间。
- 本机 1 分钟负载约 90 时，第一次单独加载配置用了 94 秒，第二次 8.8 秒。GitHub 上整个测试文件 1.7 秒。
- 另外故意把优先级调到最低、旁边再开 6 个占满处理器的进程试了一次：Vitest 608 秒后退出，两个文件的测试一条都没有开始，原来就有的 `lint-rules.test.ts` 也一样。这次没有结果，不能说明时限够不够；没有存下当时的输出。

### 其他（第一轮查过，第二轮没有改到）

- 界面文字一句没改：`readMessages.ts` 与 `page-descriptions.ts` 的内容用脚本和 main 比过，完全相同。第二轮只改了测试和规划文件。
- 类型没有变松：写错页面名、key、语言，类型检查仍然拒绝。
- 文章页首屏脚本：GitHub 上 main 与 `baec460d` 都是 152231 字节，上限 153600。

### GitHub

提交 `baec460d`：`check`、`make-check`、`e2e`、`security` 四项通过。后端 2747 passed，网页 3265 passed，端到端 719 passed、10 skipped。网页的条数比 `cff3ea34` 少 424 条，因为每句一条改成了每份表一条。

## Baseline Compliance

核对提交 `baec460d`。

| 基线条款 | 依据 | 结论 |
|---|---|---|
| arch §2 绿灯 | GitHub 四项通过；本机没有跑整套 | 符合 |
| arch §4 编码 | 没有 `any`；lint、类型、格式随 `make-check` 通过 | 符合 |
| arch §5 测试 | 测试名带所在的检查；改坏都被抓到 | 符合 |
| arch §6 首屏脚本 | 与 main 相同 | 符合 |
| prod BR-13 中英文一起做 | 少一种、留空、填错都会失败；新字表忘了查也会失败 | 符合 |
| 安全 | 只改测试与类型，没有新的输入、接口、依赖 | 符合 |

## Human Acceptance

未做。没有新东西要看。合并会触发一次发布，上线后在手机上点一下语言按钮，中英文来回切换，文字应与以前一样。
