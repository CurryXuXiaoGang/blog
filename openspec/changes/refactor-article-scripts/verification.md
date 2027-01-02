# Verification: refactor-article-scripts

## Implementation Evidence

时间：2027-01-02。代码提交：`844c43c1`（改动）、`b1cd7bcb`（评审修复）、`3fa97d5b`（两条守卫）。下面的结果是主会话在 `3fa97d5b` 上自己跑的；之后的提交只改本 change 的文档。

### 单测与静态检查

| 命令 | 结果 |
|---|---|
| `pnpm --dir apps/web exec vitest run --maxWorkers=2` | 111 个文件、3933 条全过 |
| `pnpm --dir apps/web typecheck` / `lint` / `format:check` | 无错误 |
| `API_INTERNAL_URL=http://127.0.0.1:8417 pnpm --dir apps/web build` | 退出码 0 |

`make check`（含后端测试、接口契约、部署检查）与整套端到端：**由 PR 的 CI 跑，待补**。本机没有跑。

### 先失败后通过（`vitest run src/features/post-views`）

- 把组件换回 `32db5f9c` 的版本：3 failed / 9 passed。
  - 到时才下载：`expected 1 to be +0`（4999ms 时客户端已经加载）
  - 下载途中隐藏再显示：`Test timed out in 5000ms`（静态导入等着被扣住的模块）
  - 客户端没下到：`Caused by: Error: offline`（随组件一起加载就失败）
- `READ_MS` 改成 1000：4 failed / 8 passed（到时才下载、只发一次、隐藏期间不累计、不足 5 秒就离开）。「在后台打开后一直没切过去」仍通过：页面从未可见，时长多少都不计。
- 现在的代码：12 passed。

端到端的先失败（实施子 Agent 的记录，主会话看过日志、没有重做）：

- 改动前，「首屏不带」：`Expected substring: not "/api/v1/admin/posts"`；「没下到」：`blocked.length` 期望大于 0、实得 0。
- `READ_MS` 改成 1e9 后，「没下到」在等第 5 秒那个文件处失败。
- 两条守卫：种子阅读量改错时都失败；在点 English 后故意重新载入，记号检查失败。

### 端到端（构建好的网站 + 假接口，`sh .superpowers/t4/measure.sh post-views`）

- 假接口原样：**11 条全部失败**。假接口不保存阅读量、没有 `/stats`，页面上没有种子给的数字。开跑时一分钟负载 66.8，超过任务书的 60，当时没有等。
- 假接口临时加上存取阅读量（跑完已还原，`cmp` 一致）：11 passed。
- 真实环境（`scripts/e2e.sh`，点赞开）：由 PR 的 CI 跑，待补。「没下到」一条要求点赞开着。

### 首屏字节（`node .superpowers/slim/list.cjs`，gzip）

| 页面 | 改前 | 改后 |
|---|---|---|
| 文章页 | 152978 | 148988（少 3990） |
| 首页 | 150283 | 150283 |
| 404 页 | 146633 | 146633 |

### 第 5 秒的请求与重复下载（`node .superpowers/slim/later.cjs`）

点赞开、关都是：约 5.1 秒时下载一个脚本，随后一次 POST。

| 文件 | 何时 | gzip | 原始 |
|---|---|---|---|
| 接口客户端 | 第 5 秒 | 4266 | 13060 |
| 点赞按钮（含同一份客户端） | 页面打开后，仅点赞开时 | 8368 | 22833 |

两个文件都含客户端标记。实施子 Agent 按逗号分段粗比，约 4161 字节相同。所以点赞开着时，看满 5 秒的读者多下约 4.2 KB。

### 合入 PR 64 的最后提交（4a4d989c，已归档，接了 PR 62）以后

合并提交 `b5ca5436`，没有冲突；和 4a4d989c 相比只多本 change 的文件。在合并后的底上两种写法各构建一次：

| 页面 | 改前 | 改后 |
|---|---|---|
| 文章页 | 152978 | 148988（少 3990） |
| 首页 | 150283 | 150283 |
| 404 页 | 146633 | 146633 |

- 改前的数和合并前相同，核对过不是旧构建：PR 62 的新文字在产物里；它新加的三个接口还没有网页用到，所以没有被打包。
- 第 5 秒仍是一个脚本加一次 POST，点赞开关都一样。
- `tsc`、ESLint（改动的文件）、Prettier 通过；`vitest run` 的 `post-views`、`post-reactions`、`app/posts` 与字表检查：9 files、210 passed。
- 余量：上限 153600，还剩 4612。

### Scenario 与测试

| post-views 的要求 / Scenario | 测试 |
|---|---|
| 停留后计一次阅读 / 停留满 5 秒 | `ViewCount.test.tsx`、`ViewCount.late.test.tsx`、e2e「重新载入后加 1」「首屏不带」「客户端没下到」 |
| 停留后计一次阅读 / 不足 5 秒或页面不可见 | `ViewCount.test.tsx` 三条、e2e「不足 5 秒就离开」 |
| 停留后计一次阅读 / 只抓取页面 | e2e 同名 |
| 文章页显示阅读量 | `ViewCount.test.tsx`「中英两种」；e2e「初始 HTML」「关掉脚本」「点语言按钮」「320px 与无障碍」 |

### 基线自检

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md §3 生成的客户端、依赖方向 | 仍调 `countPostView`；无新增跨目录引用；lint 过 | 符合 |
| arch.md §4 strict、注释 | typecheck、lint 过；注释只写为什么 | 符合 |
| arch.md §5 分层与命名 | 见上表 | 符合 |
| arch.md §6 首屏 ≤ 150 KB | 148988 ≤ 153600 | 符合 |
| arch.md §7 依赖与隐私 | `package.json` 未改；请求内容不变 | 符合 |
| design.md | 标记与样式未改 | 符合 |

### 评审

两个 Task 各有任务评审；Task 1 修了一轮（「没下到」原来只靠点赞按钮的脚本被拦就能过）。整条分支的最终评审：无 Critical / Important，可合并，条件是 CI 通过。留下的小项：e2e 里「With likes on」那句注释读起来像可选条件；「没下到」要求点赞按钮的失败提示在第 5 秒前出现（余量约 4 秒）。
