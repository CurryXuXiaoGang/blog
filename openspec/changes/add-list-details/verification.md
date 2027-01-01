# Verification: add-list-details

## Implementation Evidence

绿灯（整套 `make check`）与整套 `make e2e` 由 PR 的 CI 跑，本机没有跑。以下只是 Task 1、Task 2 的相关测试。

时间：2027-01-02。代码 commit：`0db55da8`（含 `3fb84915`、`f7165b10`）。本机负载高（1 分钟平均约 40 到 90）。

范围：tasks.md 的 1.1、1.2、2.1。0.1、2.2、2.3 未做（首页的 change 还没合入，协调者决定先不做）。

### Task 0 开工对齐（2027-01-02）
第一步 `add-home-categories` 还没合入归档。协调者改了次序：先合它的分支（`66793f2b`），PR 叠在它上面，等它先合。对照的底是「`origin/main` d5816895 的主规格 + `add-home-categories` 的 MODIFIED」：四条 MODIFIED 需求与它只差本 change 有意改的句子和场景，没有重写。合并只有 `eslint.config.mjs` 名单一处冲突，两边都留。合并后 `tsc --noEmit`、`eslint` 退出 0，`openspec validate add-list-details --strict` 为 valid。

### 先失败（实现子代理的记录）
- Task 1：`test_post_list_api.py` 7 失败 41 通过（缺 `tags`、`views`、`likes` 字段与参数）；`test_author_public_fields.py` 1 失败；`test_review_privacy.py` 3 失败 3 通过。「一次查出」和 curryxu.com 字段名那条是护栏，改前即通过。
- Task 2：`count.test.ts`、`ItemStats.test.tsx` 因模块不存在而失败。

### 实现后重跑（协调会话自己跑，一次一份）

| 命令 | 结果 |
|---|---|
| `uv run pytest tests/integration/test_post_list_api.py` | 48 通过 |
| `uv run pytest tests/integration/test_post_detail_api.py` | 24 通过 |
| `uv run pytest tests/integration/test_post_browsing_api.py` | 37 通过 |
| `uv run pytest tests/integration/test_author_public_fields.py` | 1 通过 |
| `uv run pytest tests/integration/test_review_privacy.py` | 6 通过 |
| `uv run pytest tests/unit/test_openapi.py` | 6 通过 |
| `uv run pytest tests/unit/test_layering.py` | 1 通过 |
| `uv run ruff check app tests`、`ruff format --check app tests`、`mypy app` | 通过 |
| `make api-contract` | PASSED |
| `pnpm --dir apps/web exec tsc --noEmit` | 退出 0 |
| `vitest run src/lib/count.test.ts --maxWorkers=2`（下同） | 10 通过 |
| `vitest run src/features/post-listing/ItemStats.test.tsx` | 9 通过 |
| `vitest run src/styles/tokens.test.ts` | 20 通过 |
| `vitest run src/styles/no-hardcoded-values.test.ts` | 4 通过 |
| `vitest run src/styles/layout-container.test.ts` | 5 通过 |
| `vitest run src/app/page.test.tsx` | 第 1 次：没有跑起任何测试，60 秒后报 1 个错（输出被截断，原因未记下，推断是负载高导致超时）；负载降下后第 2 次 54 通过 |
| `vitest run src/app/archive/page.test.tsx` | 42 通过 |
| `vitest run src/app/tags/page.test.tsx` | 39 通过 |
| `vitest run "src/app/authors/[handle]/page.test.tsx"` | 20 通过 |
| `eslint`、`prettier --check`（改到的目录与 `eslint.config.mjs`） | 通过 |
| `openspec validate add-list-details --strict` | valid |

### 派发会话复跑（2027-01-02，图标改成样图画法之后）

| 命令 | 结果 |
|---|---|
| `uv run pytest -q tests/integration/test_review_privacy.py` | 6 通过 |
| `uv run pytest -q tests/integration/test_post_list_api.py` | 第 1 次（负载约 50）：48 条全部 ERROR，没有一条跑到断言，输出被截断，原因没有记下；第 2 次（负载 39）：48 通过 |
| `uv run pytest -q tests/integration/test_author_public_fields.py` | 1 通过 |
| `vitest run --maxWorkers=2 src/lib/count.test.ts src/features/post-listing/ItemStats.test.tsx` | 20 通过（`count.test.ts` 补了 999950） |
| `eslint`、`prettier --check`（改到的目录） | 通过 |

### 1.1 测量
临时测试文件（未提交，量完已删），testcontainers 的 PostgreSQL 16：201 位作者（含迁移带的 1 行）、5000 篇、10 万个赞、5000 行阅读量，`ANALYZE` 后调 `list_published` 第 1 页（10 篇，两个开关开）。

| 次 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| 协调会话（负载 86 到 91），毫秒 | 23.98 | 3.85 | 2.64 | 2.73 | 2.45 |
| 实现子代理（负载 46 到 61），毫秒 | 24.52 | 5.86 | 6.41 | 5.91 | 4.52 |

都低于 50 毫秒。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 公开文章列表接口 / 取最近三篇、标签与数字、开关关着、一次查出 | `test_post_list_api.py` 同名用例 |
| 没通过审核、草稿、下线的不出现（开关都开、都关） | `test_公开文章列表接口__没公开的标题标签与数字都不出现`；`test_review_privacy.py`（只在开关开着时） |
| curryxu.com 读的字段、参数与默认次序 | `test_公开文章列表接口__curryxu_com读的名字与默认次序`；`language` 另由 `按语言筛列表` 钉住 |
| 列表每项的内容 / 大数字的写法 | `count.test.ts` |
| 列表每项的内容 / 读屏文字、开关关着不显示、真的是 0 | `ItemStats.test.tsx`（组件层；接进列表是 2.2） |

### 评审
Task 1、Task 2 各由一个新上下文子代理评审：无 Critical / Important。留下的 Minor：curryxu.com 护栏用例里只有 `zh` 文章；`ItemStats.test.tsx` 用清 `innerHTML` 代替 `unmount()`。`count.test.ts` 缺的 999950 已补。

### 基线自检（只含本段）
SQL 只在 `repositories`（`test_layering.py`）；接口只加字段，客户端已重新生成（`api-contract`）；样式只用令牌（`src/styles` 三份）；新中文只在 `messages.ts` 并已登记（`eslint`）；无迁移、无新依赖。文章页脚本体积、版式、无障碍要到 2.3 才能验证。
