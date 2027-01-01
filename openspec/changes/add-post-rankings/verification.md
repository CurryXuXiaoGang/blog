# Verification

## Implementation Evidence

绿灯（整套 `make check`）与 e2e 由 PR 的 CI 跑，本机只跑相关测试。目前还没有推送和 PR，两样都没跑过。

**Task 0 到 6 与 1b 已做完。** 曾按 D18 停在 Task 1 之后，协调者批准 D22 后继续。

### Task 0

`openspec validate add-post-rankings --strict`：valid；另有一条 INFO「taxonomy MODIFIED … not found」，因为本分支叠在还没归档的 `add-home-categories`、`add-list-details` 上（D20），归档前要再核。

### Task 1（commit `c0adceb1`）

先失败：

- `uv run pytest tests/integration/test_post_list_sort_api.py`（改代码前）：20 failed、2 passed。原因是 `sort` 被忽略（顺序不对、200 而不是 400 / 404、没有 `sorts`）。
- 通过的 2 个是 likes、views 的「平手翻页」：时间和数字都相同时旧次序本来就满足。改完后做了变异检查：把 id 次序改成正序，两个都失败。
- `test_review_privacy.py` 加两个出口后、改代码前是 6 passed（`sort` 被忽略，两个出口返回的是首页）。它守的是实现，从没红过。

后通过（写代码的子代理跑过后，协调会话又跑了一遍）：

| 命令 | 结果 |
|---|---|
| `uv run pytest tests/integration/test_post_list_sort_api.py` | 22 passed |
| `uv run pytest tests/integration/test_post_list_api.py` | 48 passed |
| `uv run pytest tests/integration/test_post_browsing_api.py` | 37 passed |
| `uv run pytest tests/integration/test_review_privacy.py` | 6 passed |
| `uv run ruff check .`、`uv run mypy .` | 通过（245 个文件） |
| `make api-contract` | PASSED |
| `pnpm --dir apps/web exec tsc --noEmit` | 退出 0 |
| `vitest run src/app/tags/page.test.tsx --maxWorkers=2` | 61 passed |

红灯之外失败过的：用系统 `python3` 跑改文件脚本 TypeError（版本旧，没写入任何东西）；ruff 一次 I001（导入次序，已修）；tsc 一次 TS2741（`tags/page.tsx` 手写的空列表缺 `sorts`，已补）；测量脚本第一次 NotNullViolation（造数据的 SQL 写错，已修）。

任务评审（新上下文，只读）：规格符合；Critical、Important 无；Minor 1 条：`list_posts` 的 `likes_enabled` / `views_enabled` 与现有 `with_likes` / `with_views` 传的是同两个设置，按计划的接口保留。评审确认默认的 latest 查询（条件、连表、列、次序）没有变。

### 测量（1.1）

经 `services.list_posts`，每页 10 篇；200 位作者、5000 篇（正文约 2 KB）、10 万个赞（分布不均）、2500 篇有阅读量，已 ANALYZE，每种先热身一次不记。单位毫秒。临时测试文件已删，没有提交。

下面两次都在负载约 390 时量，不算数（协调者 2027-01-02），只留作记录；算数的见「重量与原因」。

第一次（负载约 388）：

| 情形 | 5 次 |
|---|---|
| latest 第 1 页 | 9.3 8.0 6.1 6.5 6.6 |
| latest 末页（500） | **337.6** 60.0 59.7 58.0 43.4 |
| likes 第 1 页 | 23.1 20.5 20.3 20.2 21.2 |
| likes 末页（500） | 70.7 88.3 83.8 71.8 58.1 |
| views 第 1 页 | 13.3 13.8 11.5 10.3 10.0 |
| views 末页（250） | 42.7 44.1 43.9 45.4 30.1 |
| 分类 AI 的 likes 末页（56） | 20.0 19.8 20.5 20.3 21.8 |

第二次（为了参照另跑的，负载约 397）：

| 情形 | 5 次 |
|---|---|
| latest 第 1 页 | 6.8 6.9 8.8 8.7 14.5 |
| latest 末页（500） | **160.1** 61.1 60.4 **113.3** 83.7 |
| likes 第 1 页 | 36.1 38.1 27.9 28.8 23.8 |
| likes 末页（500） | 85.7 71.6 74.6 86.7 83.6 |
| views 第 1 页 | 9.4 9.3 9.4 9.3 11.7 |
| views 末页（250） | 53.5 47.8 50.1 62.5 67.0 |
| 分类 AI 的 likes 末页（56） | 48.7 28.4 27.0 23.8 26.2 |

超过 100 毫秒的是 337.6、160.1、113.3，都在 latest 末页。这个查询本 change 没有改它的条件和次序。likes、views 最高 88.3。慢的原因没有查（没跑 EXPLAIN）。

### 重量与原因（派发会话，代码 `c0adceb1`，负载 26 到 29）

数据条数同上，作者、正文、标签是另造的。每种先热身一次不记，再量 10 次；「现在」与「先取 id」交替量两轮。「先取 id」是 D18 的备选，只在临时测试里试，没有改代码。单位毫秒，写最小到最大。临时测试文件已删。

| 情形 | 现在，第 1 轮 | 现在，第 2 轮 | 先取 id，第 1 轮 | 先取 id，第 2 轮 |
|---|---|---|---|---|
| latest 第 1 页 | 6.0 到 12.8 | 12.8 到 65.6 | 6.2 到 11.2 | 8.4 到 17.0 |
| latest 末页（500） | 36.9 到 86.9 | 35.0 到 56.5 | 9.3 到 16.1 | 12.7 到 24.7 |
| likes 第 1 页 | 23.2 到 33.9 | 24.4 到 56.7 | 21.6 到 29.9 | 21.8 到 32.2 |
| likes 末页（500） | 58.1 到 **114.5** | 53.6 到 79.9 | 28.4 到 70.6 | 24.1 到 41.3 |
| views 第 1 页 | 14.4 到 44.0 | 10.4 到 18.4 | 9.0 到 32.9 | 9.5 到 16.3 |
| views 末页（250） | 28.7 到 67.7 | 21.4 到 49.2 | 15.7 到 24.6 | 7.9 到 15.3 |
| 分类 AI 的 likes 末页（56） | 26.0 到 39.8 | 20.2 到 25.3 | 25.3 到 44.5 | 17.6 到 30.1 |

likes 末页第 1 轮 10 次里有 3 次超过 100（105.0、104.9、114.5）；此前单独量的一组 10 次里也有 1 次（106.1）。所以超线不只是负载造成的。

原因（EXPLAIN ANALYZE）：阅读量与点赞数的两个子查询对跳过的每一行也各跑一次，末页是 5000 次。这是 `add-list-details` 的写法带来的，latest 末页也一样。先取 id 时只对当页的篇数跑；两种写法返回的内容逐字段相同（七种情形各比了两次）。

### Task 1b：只给当页的文章数数（design D22，commit `50389aa1`）

先失败：`uv run pytest tests/integration/test_post_list_sort_api.py -k 不给跳过`，改代码前 3 failed（latest、likes、views）：`{'post_view_counts': 6, 'post_likes': 6} == {'post_view_counts': 2, 'post_likes': 2}`（6 篇、每页 2 篇）。测试看 `EXPLAIN (ANALYZE, FORMAT JSON)` 里两个子查询的执行次数，不量时间。次序断言另做变异检查：外层位次改倒序，3 个都失败。

后通过（子代理跑的；评审没有重跑）：sort 25、list 48（含「一次查出」）、browsing 37、review privacy 6、layering 1 全过；ruff、ruff format、mypy（245 个文件）通过。

返回内容：三种次序、不筛选与按分类、语言、作者筛选的全部 1817 页 `PostPage` JSON，改前改后逐字节相同（临时测试，已删）。

重新量（经 `services.list_posts`，数据条数同上，每种先热身一次，10 次；1 分钟负载 13），毫秒，最小到最大：latest 第 1 页 5.4 到 6.5，末页 11.6 到 12.8；likes 第 1 页 24.8 到 28.0，末页 19.5 到 23.3；views 第 1 页 8.5 到 28.8，末页 8.4 到 10.5；分类 AI 的 likes 末页 16.9 到 20.3。没有一种比 D22 的「改后」慢。逐次的数：

| 情形 | 10 次 |
|---|---|
| latest 第 1 页 | 5.4 5.6 5.4 6.5 5.8 5.7 5.7 5.7 5.5 6.1 |
| latest 末页（500） | 12.3 11.6 12.1 12.8 11.6 11.9 11.8 12.4 12.7 12.2 |
| likes 第 1 页 | 26.6 26.2 25.2 26.1 24.8 27.8 24.9 25.6 26.3 28.0 |
| likes 末页（500） | 21.7 21.1 19.5 22.2 22.7 23.1 21.7 21.7 22.0 23.3 |
| views 第 1 页 | 17.5 28.8 8.5 9.0 9.0 8.7 9.3 8.7 9.9 8.7 |
| views 末页（250） | 8.4 9.7 9.1 10.0 10.2 9.8 9.6 10.5 10.4 9.0 |
| 分类 AI 的 likes 末页（56） | 17.5 17.1 16.9 17.5 17.4 19.5 18.9 20.3 20.0 19.6 |

第一遍测量 latest 第 1 页那行被输出过滤丢掉，整遍重跑（上面是第二遍）；第一遍其余的数与之相近。失败过的：命令写错带起了另一个临时测试（KeyError，重跑通过）；mypy 一次 3 个类型错误、ruff 一次 E501，均已修。

### Task 2 到 6 与看过浏览器后的修改

| 内容 | commit | 改代码前（先失败） | 改后 |
|---|---|---|---|
| Task 2 首页页签 | `5a10edc0` | `list-sort.test.ts` 引不到模块；`app/page.test.tsx` 19 failed、59 passed（没有「排序」导航、sort 被忽略）；`no-hardcoded-values` 1 failed | 10、78、4 passed |
| Task 3 分类页页签 | `a8c4de41` | `tags/page.test.tsx` 21 failed、61 passed | 82 passed |
| Task 4 导航「排行榜」 | `9b08a475` | CategoryNav 3、首页 1、分类页 2 failed（其中 1 条是断言放错位置，已挪） | 15、82、86 passed |
| Task 5 排行榜页 | `bcd50ae9` | `ranking/page.test.tsx` 引不到 `./page`（整个文件失败，看不到逐条原因） | 23 passed |
| /ranking 去掉「写文章」 | `dd48ab51` | 已登录用例 1 failed、23 passed | 24 passed |
| Task 6 设计基线两行 | `ab1d2022` | 文档，无测试 | diff 只多两行 |
| 短标题宽度、用例里的站点地址 | `e81537ba` | 假数据站点：先 9 failed（写死线上域名），改用例后 4 failed（宽 42.5） | 12 passed，宽 44.5 |

每个 Task 由新上下文只读评审，Critical、Important 无；整支分支另有一次终审（commit `e81537ba`），结论是代码没有挡草稿 PR 的问题，要补记录。

失败过的还有：`no-hardcoded-values` 一次超时（5 秒，机器忙，负载降到约 35 重跑通过）；eslint 一次 5 个错误（`sortText.ts` 没登记进文字表名单，按计划登记）；`rankingText.ts` 同样登记。

### 协调会话重跑（commit `e81537ba`，负载 23 到 36，一条命令一个文件）

| 命令 | 结果 |
|---|---|
| `uv run pytest` test_post_list_sort_api / test_post_list_api / test_post_browsing_api / test_review_privacy / unit/test_layering | 25 / 48 / 37 / 6 / 1 passed |
| `uv run ruff check .`、`uv run mypy .` | 通过（245 个文件） |
| `vitest run --maxWorkers=2`：list-sort / app/page / tags/page / ranking/page / CategoryNav / read-failure / no-hardcoded-values | 10 / 82 / 86 / 24 / 15 / 5 / 4 passed |
| `tsc --noEmit`、`eslint src e2e`、`prettier --check src e2e eslint.config.mjs` | 退出 0 |
| `openspec validate add-post-rankings --strict` | valid，另有 D20 说的那条 INFO |

`make api-contract` 只在 Task 1 跑过（通过）；之后接口没有改。

### 浏览器（假数据站点，不是正式的 e2e 结果，代码 `ab1d2022`）

`next build` 加 `next start`，接口是本机的假数据服务，浏览器没有访问本机以外的地址。看过：两个开关都开时的首页与排行榜（390、1280，中英文，另有深色与「最新」）；320px 下首页、最热、排行榜、分类页无横向滚动；开关关着时没有页签或「排行榜」，直接打开是站内 404；接口 500 时是读取失败加「重试」。

副本用例 40 个：29 过、11 败（9 个是写死域名，已修；2 个是顺带匹到的旧用例，假接口缺归档和单篇接口）；`ranking.spec.ts` 在 `e81537ba` 上 12 过。

与样图一致：页签位置、分隔线、当前项、导航里「排行榜」的图标和次序、名次大小与前三名强调色、每项内容、换行。不同：有可见标题「排行榜」（规格）；/ranking 没有「写文章」（D24）；名次字重 600、色用 `accent-text`；标题到署名的间距更大（44px 点击范围）；电脑标题行里「写文章」在搜索框前、手机卡片不通栏等是之前的版式。 这些不同协调者已认可，2027-01-02（design D29）。

### 没验证，由 PR 的 CI 跑

- 整套 `make check` 与真后端的 e2e。「没公开的内容不上榜也不进最热」一次都没跑过（要真后端的投稿和审核）。
- 文章页首屏脚本：改前 152088 字节；改后没量。`post-quality.spec.ts` 只卡 153600，不变大要人工对比。


### 合并 origin/main 之后（派发会话，commit `85d95eef`，负载 19 到 28，一次一份）

合入 `origin/main` 50f71ef2，没有冲突。

| 检查 | 结果 |
|---|---|
| `vitest run --maxWorkers=2`：list-sort / app/page / tags/page / ranking/page / CategoryNav / no-hardcoded-values | 10 / 82 / 86 / 24 / 15 / 4 通过 |
| `pytest`：test_post_list_sort_api / test_post_list_api / test_post_browsing_api / test_review_privacy / unit/test_layering | 25 / 48 / 37 / 6 / 1 通过 |
| `tsc`、`eslint src e2e`、`prettier --check`、`ruff check`、`ruff format --check`、`mypy`、`make api-contract`、`.sdd/scripts/check.sh` | 退出 0 |
| gitleaks（本分支相对 main 的全部提交） | 没有发现 |
| 提交邮箱 | 全是 noreply |

list-sort 第 1 次没有跑起任何用例：`Timeout waiting for worker to respond`（机器忙）；重跑 10 通过。

叠着的两个 change 已在 `feature/add-list-details`（76a6f8b9）上归档。「分类导航」与那份主规格逐行对过，只差本 change 有意的改动。本分支还没有合它的新提交，试合没有冲突；归档前再核一次。

### GitHub 第一轮检查（PR 61，commit `ff27d82d`，run 53212222339）

- `make-check` 失败：后端 2778 通过、1 失败，`test_reasons_registered.py::test_服务器原因用界面语言__后端中文都已登记`。原因是本 change 新加的后端句子「没有这种排序」没有登记进 `serverReasons.json`；本机只跑了相关文件，漏了这一份。`make check` 停在这里，后面的前端测试、构建和 `deploy-check` 没有跑到。
- 已修（`8c5abea2`）：登记为 `null`，和「文章不存在」一样，写作页不会收到它。本机改前 1 failed、1 passed，改后 2 passed；`reasons.test.ts` 79 通过。
- 顺带在本机补跑、都通过：`test_openapi.py` 6；前端 ItemStats 9、read-failure 5、tokens 20、layout-container 5、lint-rules 22、archive/page 42、authors/[handle]/page 21、layout 12，以及 posts/[slug]/page、api-client、page-metadata、next-config。
- security、规格校验通过。e2e 写这一段时还在跑。

### 合并 PR 60 最新提交之后（派发会话，commit `e0769fa0`，负载 17 到 19，一次一份）

合入 `feature/add-list-details` 76a6f8b9（两个前置 change 已归档，含 origin/main 50f71ef2），没有冲突。`openspec validate add-post-rankings --strict` 为 valid，原来「分类导航 not found」那条 INFO 没有了。

| 检查 | 结果 |
|---|---|
| `vitest run --maxWorkers=2`：app/page / tags/page / ranking/page / archive/page / authors/[handle]/page / CategoryNav / ItemStats / reasons / no-hardcoded-values / layout-container | 82 / 86 / 24 / 42 / 21 / 15 / 9 / 79 / 4 / 5 通过 |
| `pytest`：test_reasons_registered / test_openapi / test_post_list_sort_api / test_post_list_api / test_review_privacy | 2 / 6 / 25 / 48 / 6 通过 |
| `tsc`、`eslint src e2e`、`prettier --check`、`make api-contract`、`.sdd/scripts/check.sh` | 退出 0 |
| gitleaks、提交邮箱 | 没有发现；全是 noreply |

整套 `make check` 与 e2e 由这次推送后的 GitHub 检查跑。
