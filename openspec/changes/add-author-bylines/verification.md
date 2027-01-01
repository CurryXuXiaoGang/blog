# Verification

## Implementation Evidence

2027-01-01。代码提交 b4a724ea、6bedc383、376593d5、1d99b45a；其间合入 origin/main 296d16a3（额度批），无冲突，`make api-client` 重新生成后工作区无差异。无数据库迁移（最后一个仍是 0013）。

### 命令与结果（主会话在 1d99b45a 的内容上重跑）

| 命令 | 结果 |
|---|---|
| `uv run pytest` 搜索、相关、订阅源、站点地图、详情的单元与集成测试（9 个文件） | 116 passed |
| `uv run ruff check .`、`ruff format --check .`、`mypy .` | 通过 |
| `pnpm exec vitest run`（前端全量） | 76 个文件、2734 passed |
| `tsc --noEmit`、`eslint .`、`prettier --check .` | 通过 |
| `make e2e E2E_ARGS="e2e/sharing.spec.ts e2e/authors.spec.ts e2e/post-search.spec.ts e2e/post-quality.spec.ts"`（排锁） | 51 passed、4 skipped |

后端全量测试、整套 `make check`、整套 `make e2e`：本机没跑，由 GitHub 在草稿 PR 上跑。

实施过程中各 Task 先看到失败再改（子代理记录，例如 Task 2 先红 7 条）。例外：开关关闭的「不变」测试与本来已有的作者页元信息测试一开始就通过；e2e 新测试写在实现之后，没看到过失败；「站长的文章」是补写的测试。

### 文章页首屏脚本（gzip，上限 153600 B）

改前（6dcf154）151226 B；改后（含合入的额度批）151235 B。没有新增客户端代码。

### Scenario → 测试

| Scenario | 开关开 | 开关关 |
|---|---|---|
| 搜索结果与相关文章署名 | 后端 `test_搜索结果与相关文章署名__*`；Vitest `SearchResults`（app/search/page.test）、`RelatedPosts.test`；e2e authors.spec | 后端 `__开关关闭`（搜索、相关各一）；Vitest 无署名两例 |
| 订阅源内容 | `test_订阅源内容__别的作者的条目`、`__归属账号没有资料`、`__笔名含标记字符`、`__改笔名后`；e2e sharing.spec | `__开关关闭`、`__条目字段` |
| 站点地图 | `test_站点地图__作者主页`、`__作者最后一篇下线后`；e2e sharing.spec | `__作者主页_开关关闭`、`__已发布文章与首页` |
| 文章结构化数据 | `test_文章结构化数据__归属账号没有资料`、`__有资料时不带无署名标记`；Vitest articleJsonLd、posts/[slug]；e2e authors.spec | `test_文章结构化数据__开关关闭`；Vitest「开关关闭」 |
| 作者主页的元信息 | Vitest authors/[handle] page.test | Vitest 与后端 404；e2e「不存在或关闭」只覆盖不存在的地址 |

### 基线自检

| 条款 | 依据 |
|---|---|
| arch §3 分层 | 新增 SQL 只在 `content/repositories.py` |
| arch §3 接口 | 只加可缺省字段；客户端由 `make api-client` 生成 |
| arch §6 | 见上「首屏脚本」 |
| arch §7、§10 | 测试断言账号编号不在响应里；无迁移、无新日志 |
| design.md §7 | 署名链接 44×44 与 320px 由 e2e 断言 |

### 未做与未验证

- 人工验收：未做。
- 开关关闭状态没有浏览器测试（测试栈开着开关），只有单元与集成测试。
- 「关闭时一字不差」：接口、订阅源、站点地图按响应内容；页面内联数据由元素树测试保证署名行不留空位，没有抓整页对比。
- 第 1 次本机 e2e 与另一个工作目录正在跑的测试共用了同名容器组，清理步骤删掉了对方的测试容器与卷（只是测试数据）。
- 终审建议「笔名含标记字符」页面测试补一条断言：未补（同一行为在 articleJsonLd 测试里已断言）。

## OpenSpec Verify

- 时间：2027-01-01 07:36 +0800
- commit：788fbd09（对照 origin/main 296d16a3，远端 main 同此）
- 新上下文：是。复查者未参与实现，结论以代码、测试和本次运行为准。
- 范围：只改本文件。没有运行整套 `make check`、`make e2e` 和任何 e2e。

### 摘要

| 维度 | 结果 |
|---|---|
| Completeness | tasks 6/7；增量规格 5 条需求都找到实现 |
| Correctness | 5/5 需求符合；各 Scenario 都有对应测试（e2e 部分本次未运行） |
| Coherence | 代码与 design D1–D18 未见矛盾；两处需 owner 确认（W1、W2） |

### 本次运行

| 命令 | 结果 |
|---|---|
| `uv run pytest tests/integration/test_feeds_api.py` | 29 passed |
| `uv run pytest`：search_index、search_service、search_api、related_api、search_privacy、search_first_build、post_detail_api | 81 passed |
| `pnpm --dir apps/web exec vitest run`：post-search、app/search、articleJsonLd、posts/[slug]、authors/[handle] | 7 个文件、120 passed |
| `ruff check`、`ruff format --check`、`mypy .`（apps/api） | 通过 |
| `tsc --noEmit`、`eslint src e2e`、`prettier --check src e2e`（apps/web） | 通过 |
| 一次性对比：origin/main 与 HEAD 各导出到临时目录，同一批数据、开关关闭，请求搜索、相关、两个文章详情、feed.xml、sitemap.xml | 6 个响应逐字节相同（订阅条目的随机 id 归一化后比较） |
| 一次性对比：用 Next 自带的 React 服务端序列化器，渲染署名行的最小结构（main 写法与本分支写法，无署名，开发构建） | 不同：本分支的 `children` 多一个 `"$undefined"` 占位（见 W1） |
| `gh pr checks 33`（草稿 PR，head 788fbd09） | `security`、`sdd-check` 通过；`make-check`、`e2e` 仍在运行 |

### 任务书重点

| 重点 | 结论 | 依据 |
|---|---|---|
| 关闭时与 main 一字不差 | 接口、订阅源、站点地图、JSON-LD 数据一致；页面可见标记无多出的字和链接；页面内联数据有差异（W1） | 上表对比；`articleJsonLd.ts` 在 `author` 为空且无 `unsigned` 时输出与原来相同的对象 |
| 每处关、开两组测试 | 搜索、相关、订阅源、站点地图、结构化数据都有；作者主页元信息见 S2 | test_search_api、test_related_api、test_feeds_api、test_post_detail_api 与对应 Vitest |
| 只公开笔名与主页地址 | 符合 | `Byline` 只有 name、handle；订阅源只给 name；测试断言账号编号不在响应里 |
| lang 标注与笔名语言标法 | 符合 | 原有 `lang` 未删；署名链接在带 `lang` 的元素之外、自身不设 `lang`，与作者主页 h1、列表署名一致 |
| 笔名含标记字符 | 符合 | 订阅源经 ElementTree 写出并过 `clean_xml`，清空后写「curryxu」；站点地图只用受数据库约束的 handle；JSON-LD 把 `<` 转义 |
| 不加客户端代码、不增查询 | 符合 | 改动的组件都是服务端组件，没有新增 `'use client'`；三处已有查询各外连一张表，没有逐条查库；依赖与迁移无变化 |

### CRITICAL

1. **tasks 3.3 未勾选**（全量检查与首屏脚本体积）。首屏脚本体积已由实施者记录（151235 B，本次未重测）；`make check` 与 `make e2e` 按任务书交给 GitHub，PR #33 上仍在运行。处理：待处理。两项变绿后把结果与 SHA 写进本文件并勾选，再归档。

### WARNING

1. **开关关闭时页面内联数据与 main 不同**：`SearchResults.tsx:42`、`RelatedPosts.tsx:25` 的 `{post.author && …}` 让 `children` 多一个占位。可见标记与 class 不变，增量规格（两处都没有署名、响应没有 author 字段）满足。design D15 写的是「推断，未实测」，本次在序列化器层面确认（未抓整页对比）。任务书要求「一字不差」，D15 是 Agent 自行收窄的。处理：待 owner 决定。要么接受 D15 并把「未实测」改为实测结论；要么改成三元表达式，无署名时只返回 `<time>`（该改法未验证）。
2. **G1 未批准**：design.md「批准状态」记为未批准，实现已完成。处理：待 owner 在 G2 一并确认 D1–D18，特别是收窄约束的 D15。

### SUGGESTION

1. 关闭状态的测试只比键集合和取值，没有常驻的逐字节比较。本次一次性比较通过；如果以后还会改这些出口，可以固定一份期望响应。
2. 「作者主页的元信息 / 不存在或关闭」的关闭分支：Vitest 里 `curry` 与 `nobody` 用同一个 404 假应答，e2e 只访问不存在的地址；noindex、无 canonical 没有在开关关闭的站点上验过。接口关闭时答 404 由 `test_作者资料功能开关__默认关闭` 覆盖。
3. 只由 U+FFFE 这类非字符组成的笔名能通过现有校验（`content/authors/service.py:22` 不拒绝 Cn 类）：订阅源会写「curryxu」，搜索与相关文章的署名链接则看不见字。属于作者资料的校验，不在本 change，可另行处理。
4. `posts/[slug]/page.test.tsx` 的「笔名含标记字符」里，「没有多出的元素」断言在客户端渲染下证明力很弱；实际保证来自 `articleJsonLd.test.ts` 断言输出不含 `<`。

### 结论

1 个 CRITICAL（任务未完成，等 CI），2 个 WARNING，4 个 SUGGESTION。归档前先处理 CRITICAL。

## OpenSpec Verify（第二次）

- 时间：2027-01-01
- commit：8721ec61
- 新上下文：是。本次由不同的 Agent 实例独立检查，未参与第一次 Verify 或实现。
- 范围：仅检查 8721ec61 修复的正确性、CI 状态（是否关闭 C1），以及开关关闭时页面内联数据是否还有与 origin/main 的差异。未重跑全量测试，仅运行 post-search 与 app/search 的 vitest 目录。

### 本次运行

| 命令 | 结果 |
|---|---|
| `pnpm --dir apps/web exec vitest run src/features/post-search src/app/search` | 5 个文件，58 passed |
| `gh pr checks 33`（head 8721ec61） | check、e2e、make-check、security 全部 pass |

### 代码检查：8721ec61 修复

`SearchResults.tsx:42–55` 与 `RelatedPosts.tsx:25–38`：均已将 `{post.author && (...)}` + 独立 `<time>` 改为三元表达式，无署名时 `<p>` 的唯一子节点就是 `<time>`，不留空位。有署名时的片段（author 链接、分隔符、时间）与修复前相同。未新增 `'use client'` 或客户端引用。

`byline.test.tsx` 两条测试：`metaLine()` 提取 `<p>` 的 `children`；旧代码 `children` 为 `[false, <time>]`（`toMatchObject({ type: 'time' })` 不通过），新代码 `children` 直接是 `<time>` 元素（通过）。测试能区分旧新代码，满足「新测试在旧代码上真的失败」的要求。

### 开关关闭时的内联数据

已检查所有与 origin/main 有差异的非测试源文件（5 个）：

- `SearchResults.tsx`、`RelatedPosts.tsx`：三元修复后，无 author 时输出结构与 origin/main 完全一致（单个 `<time>` 子节点）。
- `articleJsonLd.ts`：开关关闭（`author: null`，`unsigned` 为 falsy）时输出 `{ '@type': 'Person', name: 'curry' }`，与 origin/main 相同。
- `search.module.css`：仅样式，不影响内联数据。
- `types.gen.ts`：生成的类型文件，无渲染。

其余含 author 用法的文件（`ArticleView.tsx`、`PostList.tsx`、`app/page.tsx`、`app/posts/[slug]/page.tsx`、`app/authors/[handle]/page.tsx`）均未变动，与 origin/main 相同。

结论：8721ec61 后，开关关闭时页面内联数据与 origin/main 无差异。W1 已关闭。

### CRITICAL

无。C1（tasks 3.3 未勾选）已关闭：PR #33 的 check、e2e、make-check、security 在 commit 8721ec61 均为 pass。

### WARNING

无活跃。W1（开关关闭时页面内联数据多一个空位）已由 8721ec61 修复，本次代码检查与测试运行确认。W2（G1 未批准）未变更，留待 owner 确认，不在本次范围。

### SUGGESTION

无新发现。

### 结论

0 CRITICAL，0 WARNING（活跃），0 SUGGESTION（新）。C1 关闭，W1 关闭，W2 留待 owner 确认。可进入归档阶段。

## Baseline Compliance

对照 commit 788fbd09。

### docs/baseline/arch.md

| 条款 | 结果 | 依据 |
|---|---|---|
| §2 绿灯 `make check` | 未确认 | PR #33 的 `make-check` 仍在运行 |
| §3 分层 | 符合 | 新增查询只在 `content/repositories.py`；开关由 router 经 service 传入；`core` 未改 |
| §3 接口约定 | 符合 | 只加可缺省字段；`openapi.json` 与 `types.gen.ts` 一起更新（本次未重新生成比对，由 `make check` 检查）；缓存与限流未改 |
| §3 数据库 | 不适用 | 无表结构与迁移变化 |
| §4 编码规范 | 符合 | ruff、mypy、tsc、eslint、prettier 通过；无 `any`、无新日志 |
| §5 测试 | 符合 | 集成测试连真实 PostgreSQL；测试名含 Requirement 名称 |
| §6 首屏脚本 | 依实施者记录 | 151235 B ≤ 153600 B；本次只确认没有新增客户端代码 |
| §7、§10 | 符合 | 不公开账号编号；无新增个人数据、依赖、基础设施 |

### docs/baseline/design.md

| 条款 | 结果 | 依据 |
|---|---|---|
| §1、§2 一致与令牌 | 符合 | 署名写法同 `PostList.tsx`；新增样式只用 `--space-4` |
| §5 链接 | 符合 | 沿用全局链接样式（强调文字色、下划线） |
| §7 语言 | 符合 | 见上「lang 标注」 |
| §7 目标尺寸、§8 320px | 本次未验证 | e2e 有 44×44、不压标题、无横向滚动的断言，PR 上仍在运行 |
| §9 文案 | 符合 | 页面没有新增界面文案 |
| §10 深色、键盘、200% 字号、axe（带署名的页面） | 未核对 | 需要浏览器 |

### 复查结论的处理（2027-01-01，主会话）

| 条目 | 处理 |
|---|---|
| W1 页面内联数据多一个占位 | 已改代码：无署名时元信息行只有 `<time>`。先加 `features/post-search/byline.test.tsx`，两条按预期失败（children 是 `[undefined, time]`），改后通过；`vitest run src/features/post-search src/app/search src/app/posts` 93 passed，tsc、eslint、prettier 通过。这处改动没有再做独立复查 |
| W2 G1 未批准 | 保持如实记录，不代填批准。规划确认与 D1–D18 按主人 2027-01-01 过夜授权，协调者决定；随交付汇报给主人 |
| S1、S2、S4 | 不处理：一次性逐字节对比已通过；关闭态 404 与 JSON-LD 转义已有测试 |
| S3 只含非字符的笔名能通过校验 | 不在本 change，记为后续事项 |
| C1 tasks 3.3 | 见下方全量检查记录 |

### 全量检查（PR #33，commit 8721ec61）

| 检查 | 结果 |
|---|---|
| make-check | pass（8m53s） |
| e2e | pass，618 passed（第 3 次尝试） |
| security | pass |
| sdd-check（check） | pass |

e2e 前两次没过：第 1 次 617 passed、1 failed（`site-shell.spec.ts`「链接可辨识__正文链接始终带下划线」往首页插入的测试链接找不到；本分支没改首页与布局，同一用例在 788fbd09 与第 3 次都通过，判为偶发，原因未查清）；第 2 次拉取数据库镜像时 Docker Hub 返回 502，没有跑到测试。两次都只重跑失败的任务，没改代码。

首屏脚本体积沿用上文 151235 B；其后的修复只改服务端组件。

补记（归档前）：上表「§2 绿灯」与「§7 目标尺寸、§8 320px」在复查时尚未确认；8721ec61 上 `make-check` 与整套 e2e（含 44×44、320px 断言）已通过，见「全量检查」。深色、键盘、200% 字号仍未人工核对。
