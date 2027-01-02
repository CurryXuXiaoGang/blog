# Verification

时间：2027-01-02。代码：提交 `3833aa4c` 加同一次提交里 `apps/web/e2e/blog-admin.spec.ts` 停写提示匹配的一行。已含 `feature/add-blog-admin-web` 的 `4197622d`、`feature/add-open-writing` 的 `b3d3ea79`。

## 结果

| 检查 | 结果 |
|---|---|
| 后端 `ruff check app tests`、`mypy .`（在 `703d5bfe`，之后的合并没有改后端） | 通过；260 个源文件无问题 |
| 后端 `pytest`：单元，加后台、权限、审核、写作、开始写作、开放写作、作者与读者、退出、账号事件、站长统计等集成测试（同上） | 1956 passed |
| `make deploy-check`（同上） | 通过 134 / 失败 0 |
| `make api-contract`（`703d5bfe`，之后接口没有变） | 通过 |
| 网页 `tsc --noEmit`、`eslint .`、`prettier --check e2e src` | 通过 |
| 网页 `vitest run --maxWorkers=2` | 110 个文件，4278 passed |
| `make e2e E2E_ARGS="e2e/blog-admin.spec.ts e2e/admin-hidden.spec.ts"` | 31 passed |
| `.sdd/scripts/check.sh`、`openspec validate add-writer-controls --strict` | 58 passed, 0 failed；valid |

截图 12 张在 `.superpowers/shots/authors-*`（不入库，名字是编的）；看过中文 320、英文 390 确认框、英文 1280 三张，没有横向滚动和截断。

之后只改了「作者」一栏的两处间距（样式）：Writers 单元测试 17 passed，`eslint .`、`tsc --noEmit`、`prettier --check src` 通过；上表其余结果和截图是改之前的。

## 复查之后的修改（2027-01-02）

改了 W1、S1、S2、S3。上表和「OpenSpec Verify」里的数字都是修改之前的。

| 检查 | 结果 |
|---|---|
| 后端 `ruff check`、`ruff format --check`、`mypy .` | 通过；260 个源文件无问题 |
| 后端 `pytest`：原因登记、后台作者与文章、权限、审核忙、停写、开始写作、退出 | 383 passed |
| 网页 `vitest`：后台、`lib`、代理、样式、`app`、原因登记 | 46 个文件，1243 passed |
| 网页 `tsc --noEmit`、`eslint .`、`prettier --check src` | 通过 |
| `make api-contract`、`openspec validate --strict`、`.sdd/scripts/check.sh` | 通过 |
| 本机 `make e2e`（只跑 `blog-admin.spec.ts`） | 25 passed，**1 failed** |

先红后绿：后端 5 个用例、页面上分页与重读的用例先失败，实现后通过。S1 补的是测试，实现本来就成立。

本机失败的那一条是「审核页 / 通过」：第一个用例，超过 30 秒时限，「查看文章」链接还没有地址；当时 1 分钟负载约 46。这一条不经过作者页。原因**没有查实**。之后单独重跑时撞上另一个工作区正在用同一套端到端环境（两边排的不是同一把锁），`migrate` 没起来，用例没有运行。以 GitHub 在独立机器上的结果为准。

重拍了「作者」截图，看过中英文 390、1280 四张。

## 先红后绿

- 接口：先写的测试 19 个按预期失败（接口不存在），实现后通过。
- `writer_busy`：2 个新用例先失败（答的是旧代码），2 个对照用例通过；实现后全部通过。

## 过程中发现并处理

- 合入开放写作后，后台端到端里原有的 14 个用例因开关默认关着答 `writing_paused`；在该文件里开跑前打开、结束后关掉，断言没有放松。
- 两个合并带来的问题（限速计数缺字段、注销后留下停写记录）在 `add-open-writing` 上修好后合入。

## 没有验证

- 完整的 `make check` 与 `make e2e`（待 GitHub）。
- 阶段 4（新上下文的 `/openspec-verify-change`）与 Baseline Compliance 核对还没做。
- 传图卡住时停写最长约 30 秒是按超时设置算的，没有实测。

## OpenSpec Verify

时间：2027-01-02 08:19 CST。代码：`d3ca79ca`（PR #63 的头）。**新上下文**：是，复查会话没有参与实现，没有派子 Agent。范围：本 PR 自己的提交 `9d99a7cd`、`541977a9`、`56980286`、`8931b8a2`、`1dcd759a`、`d3ca79ca`。

### 概要

| 维度 | 结果 |
|---|---|
| Completeness | tasks 8/9；6 条需求（新增 2、修改 4）都有实现 |
| Correctness | 29 个场景都有实现和自动化测试，其中 1 个场景的最后一个结果没有测试直接证明（S1） |
| Coherence | 实现与 D1–D14 一致；分层、目录、命名沿用现有写法 |

### 证据

**本机**（本次复查，`d3ca79ca`）：

| 命令 | 结果 |
|---|---|
| `uv run pytest tests/unit` 加 `tests/integration/` 的 `test_site_admin_writers`、`test_site_admin_posts`、`test_admin_access`、`test_review_while_busy`、`test_writing_stops`、`test_writing_races`、`test_open_writing_access`、`test_start_writing`、`test_author_leave`、`test_credential_privacy` | 1550 passed |
| `uv run ruff check app tests`、`uv run mypy .` | All checks passed；260 个源文件无问题 |
| `pnpm exec vitest run --maxWorkers=2 src/features/blog-admin src/features/post-authoring/reasons.test.ts src/lib src/proxy.test.ts src/styles` | 28 个文件，906 passed |
| `pnpm exec tsc --noEmit`、`pnpm exec eslint src/features/blog-admin src/lib e2e` | 没有输出 |
| `openspec validate add-writer-controls --strict`、`.sdd/scripts/check.sh` | valid；58 passed, 0 failed |

本机没有跑端到端。

**GitHub**（`gh pr checks 63`，头 `d3ca79ca`，日志 `gh run view --job <id> --log`）：

| 检查 | 结果 |
|---|---|
| `make-check` | pass：pytest 3177 passed；vitest 110 个文件 4278 passed；deploy-check 通过 134 / 失败 0 |
| `e2e` | pass：817 passed，10 skipped |
| `check`、`security` | pass |

上面「没有验证」一节里的完整 `make check` 与 `make e2e`，以及阶段 4 与基线核对，至此已做。该节的结果表是合并时的记录，未改。

### 重点复查

- **只有主人能看名单、停写、恢复**：三个接口都在 `OwnerRoute` 上并带 `require_owner`，先判身份再读正文；别人得到与不存在相同的 404；写请求查来源；没过两步验证是 403。`test_admin_access.py` 的 `_SITE_OPERATIONS` 已含这三个。
- **停写后的写入口**：逐个查了写路由和后台任务。作者能改数据的入口是新建、保存、撤下、丢弃、删草稿、提交、撤回、改资料、上传、删图、恢复图，都在写入事务里调 `hold_membership`，先共享停写队列再查一次停写；`test_writing_stops.py` 对这 11 种按两种先后顺序对撞。开始写作在账号锁下查停写记录。发布只给站长。代收草稿只写站长自己的。退出与导出是停写后仍开放的，设计如此；读者的点赞、收藏、删数据与写作无关。停写前已提交的删图、恢复图，事后的后台清理只删多出来的对象副本。没有发现绕过。
- **已公开的文章与已提交的审核**：停写只插一行 `writing_stops`，不碰文章和审核。停写后通过、退回都成功（`停写的人的提交仍在待审核列表`、`停写与站长处理同时到达`）。
- **锁（D10）**：各路径次序是——停写：账号锁 → 停写队列（独占）→ 停写时间锁；写请求：（上传另有名额锁、图片编号锁）→ 名单行（共享）→ 停写队列（共享）→ 内容与篇数锁；站长通过或退回：名单行 → 停写队列（共享）→ 内容；退出、注销：账号锁 → 名单行（独占）→ 内容；恢复：账号锁 → 停写记录行；站长下线：名单行 → 内容。拿着停写队列的人不再去要账号锁或名单行独占，拿着名单行的写请求不要账号锁，停写不要名单行也不要内容锁，没有找到环。排在停写后面的写请求放行后重新读停写记录。两键建议锁的第一个键 1、2、3 各不相同。这是读代码的结论，加上上面对撞的测试；没有另做压力测试。
- **网址与日志**：停谁、恢复谁只在请求正文；网址只有 `page`、`page_size`。日志只有动作与资料编号，已退出的只有动作。响应没有账号编号和邮箱。
- **中英文**：新增文字两份表都有；`language.test.tsx` 的「每一句都在页面上见过」两种语言都过，含 `writerBusy`；规格引用的中英文两句与字表逐字一致。后端两句新的中文登记在 `serverReasons.json` 为 `null`，页面按代码显示自己的话。

### 问题与处理结论

**CRITICAL（1）**

- **C1 tasks 3.3 未勾选**：剩下的部分是「`make check` 与 `make e2e` 待 GitHub」。处理：GitHub 在 `d3ca79ca` 上两项都已通过（见上），实质已满足；复查会话没有代为勾选，归档前由实现方勾选。

**WARNING（1）**

- **W1 一处基线偏离没有维护人单独批准的记录**：「停写后退出的」整份返回、不分页（arch §3「列表接口分页」，D4，Agent 自定）。design.md 写明了偏离，同时写着各条取舍主人没有单独看过；索引要求偏离由基线维护人批准。处理：交主人决定（接受，或要求分页）。只有站长停过又退出的人进这一段，不影响现在使用。
  **已处理（2027-01-02，协调者决定）**：要求分页，已和名单并成一个分页列表（design D4），偏离取消。

**SUGGESTION（3）**

- **S1**：场景「停写后退出的人」的「甲能重新开始写作」没有测试直接证明：`test_site_admin_writers.py` 恢复后只查名单和库里的行，没有再请求 `POST /api/v1/me/writing`。按代码读（恢复删掉停写行，`start_service.py` 只按这一行拒绝）成立。处理：未改测试，建议补一步。
  **已处理**：`test_停掉与恢复写作__停写后退出的人` 恢复前请求开始写作得 403 `writing_stopped`，恢复后得 201。
- **S2**：停写或恢复遇到断网、超时、5xx 时，页面说「没有停掉」或「没有恢复成功」且不重读名单（`Writers.tsx` 的 `decide`），而服务器可能已经做完。再点一次不会出错（停写返回原时间；恢复答已经恢复过并重读）。处理：未改，建议这几类失败也重读一次。
  **已处理**：这几类先重读再说结果（design D15）。
- **S3**：`plan.md` 的锁次序和 Task 1 的 GREEN 仍是 D10、D7 之前的写法。处理：未改；以 design.md 为准。
  **已处理**：两处改成与 D10、D7 一致。

### 复查方的判断

- C1 按技能规则记为 CRITICAL，尽管 GitHub 的证据已经齐了；不代勾。
- W1 记 WARNING 而不是 CRITICAL：偏离已写明，影响很小。
- S1 记 SUGGESTION 而不是 WARNING：场景其余结果都有测试，缺的这一步代码上清楚。
- `writer_busy` 的中英文在主人看过之前仍是草稿（D7），不记为问题。
- 账号锁被读者的点赞、收藏占住超过 5 秒时停写会答「正在退出或注销」：D7 已写明并接受，不记为问题。
- 本机不跑端到端：GitHub 在同一提交上跑了完整的一套。
- 传图卡住时停写最长约 30 秒仍是按超时设置算的，没有实测。

结论：没有代码层面的阻塞问题。归档前处理 C1，W1 请主人决定。

### 增量复查 f38a580e（2027-01-02）

- 范围：只看 `e9c33507..f38a580e`（W1 的分页、S1–S3）。不是新上下文：由做过上一轮协调、没参与实现的会话做。
- **分页**：名单在前、停写后退出的在后，共用 `page`；`total` 数两种，`listed` 只数名单上的。页中换段、整页都是退出的人、名单为空、翻过末页，接口与页面都有测试。代码和规格、design D4 一致；旧字段 `left`、`DepartedWriter` 和「不分页」的说法没有残留。
- **权限与隐私**：路由没改，三个接口仍只给站长（`test_admin_access.py` 通过）。退出的人在响应里除 `stoppedAt` 外都是 null，没有账号编号。
- **没有得到明确回答时（D15）**：先重读再说结果。退出的人按停写时间判断，读到的范围盖不住原位置就按没办成说，不会误报成功。名单上的人只看当前页，别人退出使该行挪页时会说没办成；再点一次不会出错。
- **中英文**：没有新增或改动文字；沿用的句子在 `language.test.tsx` 里两种语言都过。重读后的几种结果只用中文断言，用的是同一批句子。
- **S1**：测试现在证明停写后退出的人开始写作得 403、恢复后得 201。**S3**：`plan.md` 两处已与 D10、D7 一致。

本机（`f38a580e`）：

| 命令 | 结果 |
|---|---|
| `uv run ruff check .`、`ruff format --check .`、`mypy .` | 通过；260 个源文件 |
| `uv run pytest`：后台作者与文章、权限、停写、开始写作、退出、原因登记 | 352 passed |
| `npx vitest run src/features/blog-admin src/lib src/styles` | 762 passed |
| `tsc --noEmit`、`eslint .`、`prettier --check src` | 通过 |
| `make api-contract` | Contract check PASSED |
| `openspec validate add-writer-controls --strict`、`.sdd/scripts/check.sh` | valid；58 passed, 0 failed |
| `make e2e E2E_ARGS="blog-admin.spec.ts"`（开跑前端口、容器、进程空闲 60 秒） | 26 passed |

上一节「复查之后的修改」里本机失败的「审核页 / 通过」这次通过；那次失败的原因仍没有查实。

GitHub：`e9c33507` 的 `ci` 与 `sdd-check` 通过。`f38a580e` **没有跑任何检查**：PR 与 `main` 冲突（`mergeable: CONFLICTING`）。本次没有解冲突。

结论：**CRITICAL 1、WARNING 0、SUGGESTION 0**。W1、S1–S3 已解决。C1 仍在：tasks 3.3 未勾选，且 `f38a580e` 之后还没有整套 `make check` 与 `make e2e` 的结果，解完冲突后以 GitHub 为准。

### C1 的处理与合入上游之后的检查（2027-01-02，实现方记录，不是新的独立复查）

**C1 已处理**：按协调者指示勾选 tasks 3.3。GitHub 在 `d3ca79ca` 上整套通过；合入上游（PR 62、64、55、65 与 `origin/main` 的 `ce43c7fb`）以后的整套，由归档后这次推送的检查来验证，没过就不合并。合入上游后没有再做新上下文的 verify。

| 本机检查（合入 `ce43c7fb` 之前的 `a755d3d0`） | 结果 |
|---|---|
| 后端 `ruff`、`ruff format --check`、`mypy .` | 通过；273 个源文件无问题 |
| 后端 `pytest`（单元，加后台、权限、审核、资料审核、作者资料、写作、开始写作、开放写作、退出等集成测试） | 2339 passed |
| 网页 `vitest` 整套、`tsc`、`eslint` | 119 个文件 4331 passed；通过 |
| `make api-contract` | 通过 |
| 迁移 | 一个 head（`0021`） |

合入 `ce43c7fb` 并给图标测试的作者种了一篇公开文章之后，只重跑了 `tsc`、`eslint`、`prettier --check` 与 `message-tables`（19 passed）。文章页首屏脚本本机**没有量到**（量的任务自己锁死，已停），由这次推送的检查量。浏览器测试本机没跑。

### 归档后复查 00e303ce：合并与加锁（2027-01-02）

- 范围：五次合并（362e9ed7、369531b3、341a2ac7、95821e6f、373fab1f）的取舍、45cc77f9、5f8b8f80。不是新上下文：由做过前两次复查、没参与实现的会话做。PR 62、64、55、65 的头和 `origin/main` 都已在 `00e303ce` 里。
- **加锁次序没有环**：文章与资料的通过、退回是名单行 → 停写队列 → 内容（资料再取笔名名额锁 → 资料行）；停写是账号锁 → 停写队列（独占）→ 停写时间锁，不取名单行、内容、笔名锁；退出、注销取账号锁 → 名单行独占 → 内容，不取停写队列。拿着停写队列的一方不会再去要账号锁或名单行独占。`lock_submission` 里重取的是本事务已持有的共享锁。上传在名单行之前取图片名额锁，没有别的路径反向取它。结论来自读代码和现有对撞测试，没有压力测试。
- **45cc77f9**：单独审资料与审文章走同一个 `hold_writer`；停写不挡处理，正在停写而等不到时答 429 `profile_busy`，两点都有测试。
- **合并取舍**：逐个看过冲突的解法，两边行为都保留（停写与资料审核的错误码和文字、后台三栏与「待审核」合并计数、开放写作入口的代理判断、`writer_busy` 的登记）。按键比对文字表，少掉的键都是某一边有意删改的；中英两套齐全，`message-tables.test.ts` 通过。
- **迁移与开关**：Alembic 单头 `0021`（0019 → 0020 → 0021）；`OPEN_WRITING_ENABLED` 在应用与 CloudFormation 里默认关。
- **5f8b8f80**：给图标测试的作者补一篇公开文章，与 `author-profile` 规格「站长以外没有公开文章的作者是 404」一致，原断言的内容没有减弱。

本机（`00e303ce`）：后端资料审核、停写、审核忙、原因登记 205 passed；网页 `vitest`（文字表、后台、开放写作、`lib`、代理）31 个文件 1030 passed，`tsc --noEmit` 通过；`openspec validate --specs --strict` 23 passed。本机没跑端到端和整套 `make check`。

结论：**CRITICAL 0、WARNING 0、SUGGESTION 0**。C1 已由实现方勾选。合并后的整套以 GitHub run 53253431551（`00e303ce`）为准；写这一节时 `security`、`check` 通过，`make-check`、`e2e` 还在跑。

补记（PR 63 合并后）：该 run 最后 `make-check`、`e2e`、`security` 三项通过，`sdd-check` 也通过；PR 63 以 `8a548ddc` 合入 `main`。

## Baseline Compliance

核对人与时间同上，代码 `d3ca79ca`。规划基线 `c49b8619` 之后 `docs/baseline/` 有变化（开放写作、分类导航、能力地图），与本设计没有冲突。

| 条款 | 结果 | 依据 |
|---|---|---|
| arch §3 分层与依赖 | 通过 | 路由只调服务，SQL 在 repositories，`core/writers` 不引 `content`；网页经 `lib/admin-api.ts` 与生成的客户端，跨 feature 只经 `index.ts` |
| arch §3 接口约定 | 通过 | 在 `/api/v1/admin/` 下；错误为 problem+json；分页默认 10 最大 50；只新增，`api-contract` 随 `make check` 通过 |
| arch §3 列表分页 | 通过 | `f38a580e` 起名单与停写后退出的人合成一个分页列表（W1 已解决） |
| arch §3 个人数据按 `user_id` | 偏离（沿用） | 后台看所有作者，同 `add-blog-admin`；design.md 已写 |
| arch §3 数据库与迁移 | 不适用 | 无迁移 |
| arch §4 编码 | 通过 | ruff、mypy strict、tsc、eslint；没有 `any`、散落的 `fetch`、拼接 SQL；日志不含账号编号 |
| arch §5 测试 | 通过 | 连真实 PostgreSQL，含权限与并发；测试名带 Requirement |
| arch §7 安全与隐私 | 通过 | 权限只在服务端判；输入经 Pydantic 且多余字段拒收 |
| arch §8、§10 | 通过 | 无新基础设施、依赖、任务与成本；部署手册补了两句 |
| design §2 令牌 | 通过 | 新样式只用 `--space-*`、`--text-lg`；`src/styles` 契约测试通过 |
| design §6 状态 | 通过 | 停写、恢复二次确认并写明后果；空、失败加重试；超过 1 秒才显示骨架屏 |
| design §7 可访问性 | 通过 | 端到端有键盘操作、axe、点按范围；当前栏 `aria-current`；结果用 `alert` / `status` 并移焦点；状态带文字 |
| design §8 响应式 | 通过 | 320、390、1280 无横向滚动（端到端） |
| design §9 文案 | 通过 | 中英两套，无感叹号，日期按上海时区 |
| prod BR-6、BR-7、BR-9 | 通过 | 只给站长；响应、页面、日志、网址没有账号编号和邮箱 |
| prod BR-13 / AC-7 | 通过 | 中英文各有场景和测试 |
| prod §3 能力地图与站长一栏 | 通过 | 已补停写与恢复 |

**没有核对**：design §10 的深色主题目视检查、浏览器字号放大到 200%。新样式只有间距和字号令牌，没有新颜色。
