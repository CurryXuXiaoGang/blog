# Verification: add-article-sidebar

## Implementation Evidence

2027-01-02。已合入 `feature/add-article-rail` 的最后提交 `4a4d989c`。整套 `make check` 与 `make e2e` 由 GitHub 在草稿 PR 68 上跑，结果见「GitHub 上的检查」。

### 先失败的测试

数字来自各 Task 实施时的记录。

| Task | 命令 | 先失败的结果与原因 |
|---|---|---|
| 1 | `pytest tests/integration -k "阅读总数 or 不带账号"` | 4 条失败：响应里没有 `views` |
| 2 | `vitest run Article.test.tsx` | 18 条失败：只有 1 个「关于作者」区域，没有首字和数字 |
| 3 | 同上 | 6 条失败：没有 `[data-toc]`，没有「收起」「展开」 |
| 3b | 本机假后端上量右端 | 6 项失败：1280、1440、1920 宽右端停在 1138、1218、1458 |
| 4 | `vitest run followSections.test.ts Article.test.tsx` | 空函数时 8 条失败：没有 `aria-current`，第 35 项在框外 |
| 5 | `vitest run Article.test.tsx Preview.test.tsx` | 11 条失败：那一行还带「 · 」，标签在下一行 |
| 照样图改四处、键盘次序 | 有关的 Vitest | 4 条失败：笔名仍带下划线，标签另写一套，右栏在正文之前，没扣掉标题行 |
| 目录滚到头、末尾短的一节 | `vitest run followSections.test.ts` | 5 条失败：页底没标最后一节，点的那一项没标，没有比框高的标记 |
| 目录框回顶 | 同上 | 框停在 969，应是 0 |
| 笔名与简介只当文字 | `vitest run Article.test.tsx` | 页面本来就对，测试一开始就通过；把笔名、简介分别改成直接插入 HTML，各失败 1 条，已改回 |
| 阅读总数读失败 | `pytest -k 读失败` | 接口返回 500，应是 200 |

### 合并以后在本机重跑

| 命令 | 结果 |
|---|---|
| `vitest run`（文章页、列表、互动栏、博客后台、预览、搜索、`src/app`、样式、文字表，`--maxWorkers=2`） | 51 个文件，1403 条通过 |
| `pytest`（作者资料、署名、公开字段、审核隐私、资料审核、OpenAPI、分层 7 个文件，连真实 PostgreSQL） | 第一次 125 条通过、1 条失败；改用例后，`test_author_profiles.py` 86 条全部通过 |
| `make api-contract` | 通过 |
| `ruff check`、`ruff format --check`、`mypy` | 通过 |
| `tsc --noEmit` | 通过 |
| `eslint`、`prettier --check`（改过的目录） | 通过 |
| `openspec validate add-article-sidebar --strict` | 通过，没有提示 |
| `gitleaks`（本分支比 `add-article-rail` 多出的提交） | 没有发现 |

那 1 条失败：PR 62 起，没有已发布文章的作者返回 404，而「只算已发布」的用例拿一位没有文章的作者验「没人读过是 0」。给他加一篇没人读过的已发布文章，断言不变。

### GitHub 上的检查

| 提交 | `make-check` | `security` | `e2e` |
|---|---|---|---|
| `1e2c185e` | 通过 | 通过 | 832 条通过，6 条失败 |
| 合入 `4a4d989c` 以后 | 见 PR 68 | 见 PR 68 | 见 PR 68 |

第一次的 6 条都是用例的问题，页面没有错，断言没有放宽：
- 「很长的目录」1 条：当前项已经把目录框滚下去，最后一项本来就看得见。改成先把框滚回顶上再断言。
- 「没有右栏」1 条：示例文章没写发布时间，数据库不收。补上。
- 相关文章的笔名 2 条：还在找旧的按钮组名字，`add-article-rail` 已改，照它改。
- 笔名左对齐 2 条：先找到了手机上藏着的右栏那份。右栏移到正文之后，第一个就是看得见的。

### 首屏脚本（gzip 字节，算法同 `post-quality.spec.ts`，本机构建加假后端）

| 时间 | 字节 |
|---|---|
| 开工前（`7354d710`） | 152137 |
| 本 change 做完，合入 `4a4d989c` 之前 | 152378（多 241） |
| 合入 `4a4d989c` 之后 | 153218（上限 153600，还剩 382；这次多的 840 来自合进来的改动） |

标出正在读的一节的代码是单独一个文件，打开以后才下载，不在这个数里。

### 右栏的宽度（1280px 起铺到页眉右端）

| 视口宽 | 右栏宽 | 右端，改前 → 改后 |
|---|---|---|
| 1024 | 256 | 1000，不变 |
| 1280 | 318 | 1138 → 1216 |
| 1440 | 318 | 1218 → 1296 |
| 1920 | 318 | 1458 → 1536 |

### Scenario → 测试

端到端用例都写在 `apps/web/e2e/`，没注明文件的在 `article-sidebar.spec.ts`。

| 需求 / Scenario | 测试 |
|---|---|
| 作者的阅读总数（三条）、作者公开资料 | `test_author_profiles.py`、`test_author_public_fields.py`、`test_profile_proposals.py` |
| 作者名字的对齐与点击范围 | `authors.spec.ts` |
| 作者卡片 | `Article.test.tsx`；端到端「作者卡片 / …」，键盘次序在「文章页右栏 / 键盘次序」 |
| 链接可辨识 | `no-hardcoded-values.test.ts`；端到端「链接可辨识 / …」 |
| 文章页署名（三条） | `Article.test.tsx` |
| 文章目录 / 宽屏与手机、英文界面、标题不足、收起 | `Article.test.tsx`；端到端「文章目录 / …」，收起含关闭脚本 |
| 文章目录 / 看到哪一节、末尾很短的一节、很长的目录 | `followSections.test.ts`；端到端同名 |
| 文章页右栏的宽度（两条） | 端到端同名；预览在 `write-preview.spec.ts` |
| 文章页标题区、文章页的标签、英文界面的文字 | `Article.test.tsx`；端到端「文章页标题区 / 次序与标签的位置」、`post-reading.spec.ts` |

### 和样图对照（示例文章，26 张截图，都没有横向滚动条，卡片和目录都最多看得到一份）

一样的：卡片的首字、笔名、简介和两个数字；笔名没有下划线，标签是灰底小块；目录的标题行、分隔线、缩进和当前项的竖线；右栏铺到页眉右端；标题下那一行的次序和图标；手机上目录收成一行写「展开」，卡片在文章末尾。

不一样的：

| 样图 | 现在 | 原因 |
|---|---|---|
| 卡片里有「关注」 | 没有，也不留空位 | 归 `add-author-follows` |
| 手机上没有时长和标签 | 有；标签单独占一行，靠左 | 时长是现有规定，标签是入口（D13） |
| 当前项的竖线盖住卡片边线 | 贴在边线里侧 | 差 1px |

### 基线自检

- `docs/baseline/arch.md` §3：SQL 只在 `repositories`；接口只加一个可空字段；没有迁移，没有新依赖。
- `docs/baseline/arch.md` §6：首屏脚本在上限以内。
- `docs/baseline/design.md` §5：本分支改了「目录」一行，加了「作者卡片」一行。
- `docs/baseline/prod.md` BR-1、BR-7：阅读总数只算已发布的文章，不出现账号编号。

### 过程中的事

实施 Task 5 时，一条命令（搜输出、lint、类型、构建、量字节）被 Claude Code 自带的删除检查拒绝，原因是读不懂命令里传文件名的写法。子代理按拒绝提示用普通写法重发。协调者看过原始记录，确认没有删除任何东西，算过。

### 还没验证

- 合入 `4a4d989c` 以后的整套 `make check` 与 `make e2e`；新改的端到端用例还没跑过。
- 只用 Chromium 看过；没有在 Safari、Firefox 和真机上看过。
- 读屏软件实际怎么念。
- 根字号放大到 200% 且视口不窄于 1280px 时，正文可能窄 16px。
- 滚轮只在脚本里模拟过，没有用触控板试过。
- 写作预览与审核页没有在真浏览器里看过，只有测试。

## OpenSpec Verify

<!-- 由独立复查填写 -->

## Baseline Compliance

<!-- 由独立复查填写 -->

## Human Acceptance

<!-- 主人看过截图后填写 -->
