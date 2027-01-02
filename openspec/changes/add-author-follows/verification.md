# Verification: add-author-follows

## Implementation Evidence

### Task 1：表、迁移与测量（2027-01-02，在 `dac1caef` 加本任务改动上）

先失败（改代码前）：

- `uv run pytest tests/integration/test_migrations.py -k author_follows`：1 failed，`Can't locate revision identified by '0022'`。
- `uv run pytest tests/integration/test_migrations.py tests/integration/test_database_error_logs.py`：收集失败，`No module named 'app.content.follows'`。
- 加模型后、登记前，`uv run pytest tests/integration/test_author_leave.py -k 删除`：2 failed、19 passed，`owned_tables` 的表名集合断言。

后通过：

| 命令 | 结果 |
|---|---|
| `uv run pytest` 的 `test_migrations`、`test_database_error_logs`、`test_author_leave`、`test_author_export`、`test_account_events`、`test_reader_data`、`test_reader_erasure`、`test_credential_privacy`、`test_author_and_reader` | 251 passed |
| `uv run ruff check`、`ruff format --check`、`uv run mypy .` | 通过（248 个文件） |

### 「喜欢」测量

PostgreSQL 16.16 容器。200 位作者（含账号编号为空的站长）、5000 篇已发布、10 万条关注（其中一个读者关注全部 200 人），每篇有阅读数和 4 个赞，`ANALYZE` 之后量。语句是现有的 `list_published`（第 1 页 10 篇，带阅读数与点赞数）与 `count_published`，过滤条件加 Task 3 要写的 `EXISTS`（`author_follows` 连 `author_profiles`，归属用 `same_owner`）。这个 `EXISTS` 是用临时的 monkeypatch 注入 `_browsed` 的。耗时在应用侧计，含往返；第 1 次含语句编译。一次性测试文件量完即删。

单位毫秒，读者关注全部 200 人，总数 5000：

| 次 | 第 1 页 | 总数 |
|---|---|---|
| 1 | 15.0 | 7.6 |
| 2 | 4.8 | 3.8 |
| 3 | 2.8 | 3.1 |
| 4 | 2.5 | 3.0 |
| 5 | 2.8 | 3.1 |

- 对照（过滤确实生效）：关注一半作者的读者总数 2500，没有关注任何人的读者 0。
- 负载（`uptime` 的 1、5、15 分钟）：量之前 25.30 31.87 30.66，量之后 23.84 31.35 30.49。
- 同一天稍早不带对照的一轮：第 1 页 2.8 到 20.5，总数 3.1 到 8.9，负载 28.36 → 26.97。
- 结论：都低于 100 毫秒。

### Task 4：导出、删除、注销与作者离开（2027-01-02，在 `e6321de9` 加本任务改动上）

先失败（改生产代码前，新测试已写好）：`uv run pytest tests/integration/` 的 `test_follows`、`test_reader_data`、`test_reader_erasure`、`test_author_leave`、`test_credential_privacy`、`test_author_and_reader`：21 failed、196 passed。作者离开的用例当时就通过（级联与 `FOR KEY SHARE` 来自前面的任务），它们能不能失败看下面的去锁记录。

#### 去掉锁以后确实失败

改的都是 `apps/api/app/content/follows/service.py` 的 `set_following`。命令是 `uv run pytest tests/integration/test_reader_data.py tests/integration/test_reader_erasure.py tests/integration/test_author_leave.py -k 与关注同时到`（共 12 个用例）。

| 去掉的东西 | 结果 | 失败的用例 |
|---|---|---|
| `await begin_write(session, identity.sub)` | 4 failed、8 passed | 删除自己的数据两个顺序（关注记录没删掉；删除在前时留下了没有读者行的关注记录）、账号注销两个顺序（注销后留下关注记录；注销在前时关注得 200 而不是 401） |
| `FOR KEY SHARE`（`lock=True` 改为 `lock=False`） | 5 failed、7 passed | 作者离开：删除、保留匿名的两个顺序，以及「离开在前-注销」；都是关注接口 500，`ForeignKeyViolation`（`fk_author_follows_author_id_author_profiles`） |
| 同上，单跑 `test_作者离开以后__关注进行中账号注销` | 1 failed | 500，同一个 `ForeignKeyViolation` |

测不出失败的组合，以及原因：

- 导出与关注（两个顺序）：导出只读，两把锁去掉哪一把它都通过。这两个用例只证明并发时两边都不是 500。
- 「关注在前-注销（作者账号）」这个用表锁的用例：去掉 `FOR KEY SHARE` 仍通过。注销通知先删该账号自己的关注记录，在资料删掉之前就排在同一把表锁后面，关注提交后资料才删。所以另加了 `test_作者离开以后__关注进行中账号注销`：用读者自己那一行的行锁停住关注，通知就能走到删资料那一步。
- 作者离开与 `begin_write`：关注者和作者是两个账号，账号锁不相干。读者的删除、注销与 `FOR KEY SHARE`：资料行不会被删。

两处改动都已还原：`git diff --exit-code -- apps/api/app/content/follows/service.py` 无输出。

#### 逐对矩阵：关注与各种离开同时到

结果列是「关注、离开」两个请求的状态码。

| 事件 | 顺序 | 用例 | 结果 | 去掉什么会失败 |
|---|---|---|---|---|
| 导出 | 关注在前 | `test_导出自己的数据__与关注同时到` | 200、200 | 无（见下） |
| 导出 | 导出在前 | 同上 | 200、200 | 无（见下） |
| 读者删除自己的数据 | 关注在前 | `test_删除自己的数据__与关注同时到` | 200、204，零行 | `begin_write` |
| 读者删除自己的数据 | 删除在前 | 同上 | 200、204，关注与读者行各一 | `begin_write` |
| 读者账号注销 | 关注在前 | `test_账号注销后清除数据__与关注同时到_不留数据` | 200、204，零行 | `begin_write` |
| 读者账号注销 | 注销在前 | 同上 | 401、204，零行 | `begin_write` |
| 作者退出（删除） | 关注在前 | `test_作者离开以后__退出与关注同时到` | 200、204，零行 | `FOR KEY SHARE` |
| 作者退出（删除） | 退出在前 | 同上 | 404、204，零行 | `FOR KEY SHARE` |
| 作者退出（保留匿名） | 关注在前 | 同上 | 200、204，零行 | `FOR KEY SHARE` |
| 作者退出（保留匿名） | 退出在前 | 同上 | 404、204，零行 | `FOR KEY SHARE` |
| 作者账号注销 | 关注在前 | 同上 | 200、204，零行 | 这个用例去掉哪一把都通过（见下） |
| 作者账号注销 | 关注在前 | `test_作者离开以后__关注进行中账号注销` | 200、204，零行 | `FOR KEY SHARE` |
| 作者账号注销 | 注销在前 | `test_作者离开以后__退出与关注同时到` | 404、204，零行 | `FOR KEY SHARE` |

导出测不出失败：它只读，不取账号锁，也不碰作者资料行，去掉 `begin_write` 或 `FOR KEY SHARE` 都不改变它能看到的东西，也没有写入会和它冲突。这两个用例只证明并发时两边都不是 500。

#### 通过

| 命令 | 结果 |
|---|---|
| `uv run pytest` 的 `test_follows`、`test_reader_data`、`test_reader_erasure`、`test_author_leave`、`test_credential_privacy`、`test_author_and_reader`、`test_account_events` | 249 passed |
| `uv run pytest tests/unit` | 977 passed |
| `uv run ruff check`、`ruff format --check`、`uv run mypy .` | 通过（253 个文件） |
| `apps/web`：`tsc --noEmit`，`e2e/reader-data.spec.ts` 的 eslint 与 prettier | 通过 |

- 未跑：`e2e/reader-data.spec.ts`（只改了导出的期望值，加 `follows: []`）。

### Task 4b：互相关注的两位作者同时注销（2027-01-02，在 `765a2a35` 加本次改动上）

命令：`uv run pytest tests/integration/test_author_and_reader.py -k "互相关注 or 关注着对方"`。两条通知用 `deleted_accounts` 的表锁停住：它在删完自己的关注之后、删资料之前。

| 时点 | 结果 |
|---|---|
| 改代码前 | 1 failed、2 passed：`[204, 500]`，日志里是 `psycopg.errors.DeadlockDetected` |
| `run_account_cleanups` 加全局建议锁后（连同「互相点过赞」） | 4 passed |
| 去掉这把锁 | 1 failed、2 passed：`[500, 204]`，同一个 `DeadlockDetected`；已还原 |

其余组合不会成环：

- 甲注销与乙退出写作：两边只有「甲关注乙」这一行重合，退出只删关注自己的行，不持有通知要的任何行。两个顺序仍有用例（`关注着对方的作者同时退出`），改代码前就通过。
- 两人同时退出写作：各自只级联删关注自己的行，两组行不相交。
- 甲删除自己的数据与乙注销：两边只有「甲关注乙」这一行重合，甲删的其余行乙都不要。
- 甲关注乙的同时乙关注甲：各插自己的一行，对对方资料取的 `FOR KEY SHARE` 彼此相容。

加锁后「互相点过赞的两位作者同时注销」里的两条通知也变成先后执行，它不再让两边的清理交叠。

回归：账号通知、关注、点赞、读者数据、作者离开、审核相关的 12 个集成文件 407 passed；`tests/unit` 977 passed；ruff、format、mypy 通过。

### Task 6：「喜欢」页签与 /following（2027-01-02，代码是 `e614cd8b`）

先红：首页与分类页没有「喜欢」、`next.config` 名单少 `/following`、`followingOf` 不存在，7 failed、192 passed；`following/page.test.tsx` 与 `FollowingList.test.tsx` 因为页面和组件不存在而整份失败。端到端用例写在实现之后，没有先红。

| 命令 | 结果 |
|---|---|
| `vitest run src/app src/features/author-follows src/features/post-listing src/next-config.test.ts src/styles src/lib/list-sort.test.ts` | 27 个文件、560 passed |
| `tsc --noEmit`；改过文件的 eslint 与 prettier | 通过 |
| `make e2e E2E_ARGS="e2e/follows.spec.ts e2e/post-listing.spec.ts e2e/post-browsing.spec.ts"` | 150 passed（follows 30、post-listing 68、post-browsing 52） |

端到端前两次：

- 第一次 147 passed、3 failed：英文 320px 浅深两色，分页链接「Next」宽 31.8px，小于 44（改 `.pageStep`）；带与不带登录 Cookie 的文章页 HTML 不同，核对是同样的内容行、顺序不同（Next 按完成先后发送），用例改为按行排序后比较。
- 第二次 150 passed。之后看截图发现英文 320px 下三个页签折成两行，改页签间距并加断言「页签在同一行」（这条断言没有单独跑出过红）；上表是改完以后的第三次。

`e2e/follows.spec.ts` 在 Task 5 第三轮修复（`4fedab91`）之后没有单独重跑，本次这一份连同作者主页的用例全部通过，代码是 `e614cd8b`。

开关关着的 `/following` 只在 Vitest 证明（端到端的栈开关是开着的）：页面抛出与不存在地址相同的 404，元信息为空。响应头不同一处：`/following` 不论开关都带 `frame-ancestors 'none'`。

### Task 7：/me 的「我关注的人」（2027-01-02，代码是 `94110fe6`）

先红：

- Vitest（`src/features/author-follows`、`src/features/reader-data`、`src/app/me`）：4 failed、112 passed，另有 `MyFollows.test.tsx` 因为组件不存在而整份失败。4 条是 `/me` 没有「我关注的人」、恢复后读不到新名单、数据说明中英文都不提关注。
- 端到端（只改了用例，页面是 `10c7eae7` 的，`--grep` 选相关用例）：10 failed、3 passed。失败的是打开我的页两种宽度、网址里没有作者、管理关注的人中英文浅深四条、`reader-data.spec.ts` 里三条改了删除完成文字的；通过的 3 条里有打开喜欢两种宽度，即 `wander()` 新加的「Tab 走到过标题、署名、标签链接」断言。

| 命令 | 结果 |
|---|---|
| `vitest run src/features/author-follows src/features/reader-data src/app/me src/styles` | 8 个文件、163 passed |
| `tsc --noEmit`；改过文件的 eslint 与 prettier | 通过 |
| `make e2e E2E_ARGS="e2e/follows.spec.ts e2e/reader-data.spec.ts e2e/post-reactions.spec.ts"` | 62 passed |

`post-reactions.spec.ts` 也访问 `/me`，所以一起跑。`7f23ca01` 上先跑过一次，同样 62 passed；之后只改了空名单那一行的样式，重跑得到上表的结果。

开关关着时 `/me` 不变只在 Vitest 证明（端到端的栈开关是开着的）：接口 404 时二级标题只有「我的收藏」「我的数据」，「我的数据」的说明、删除确认与完成提示逐字相同。

## OpenSpec Verify

## Baseline Compliance

## Human Acceptance
