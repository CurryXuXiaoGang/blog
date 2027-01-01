# Verification: update-guest-limits

## Implementation Evidence

2027-01-01，macOS 本机，测试容器里的真实 PostgreSQL。下面到「基线自检」为止是 Task 1 至 5 的记录：代码提交到 `84c23420` 为止，其后只有规划与记录（`ae077d8b`），当时本分支合到 origin/main `ae4e479c`。之后合入 origin/main `804567f4`（`3284a827`），合并后的结果见末尾「合并 main 之后（Task 7）」。

### 命令与结果

| 命令 | 结果 |
|---|---|
| `uv run pytest tests/unit` 加 admin（access、posts、publish、unpublish/discard、ownership）、agent（drafts、inbox）、media（upload、library、in_flight）、author_profiles、reader_data 集成测试 | 1545 passed |
| `uv run ruff check .`、`ruff format --check .`、`mypy .` | 通过（195 个文件） |
| `pnpm --dir apps/web exec vitest run src/lib src/features/post-authoring` | 43 个文件，2220 passed |
| `tsc --noEmit`、`eslint src e2e`、`prettier --check src e2e` | 通过 |
| `make api-contract` | 通过 |
| `openspec validate update-guest-limits --strict` | 通过 |
| `make e2e E2E_ARGS="e2e/write-limits.spec.ts"` | 16 passed |
| 整套检查（`make check` 与整套 `make e2e`，含构建） | 由草稿 PR 上的 GitHub 跑 |

端到端里的 429 是拦截接口给出的，登录账号是测试用的站长替身；上限本身由接口测试证明。

### 场景与测试

后端在 `apps/api/tests/integration/`；页面测试与源码同目录，端到端是 `apps/web/e2e/write-limits.spec.ts`。

| Requirement / Scenario | 测试 |
|---|---|
| 上传上限 / 当天用完、总量满了、受邀作者的上限、受邀作者总量 | `test_media_upload.py`：`test_上传上限__当天用完时并发两个只成一个`、`__总量满了返回409并说明已用量`、`__受邀作者的上限`、`__受邀作者总量` |
| 上传上限 / 全站满了（两个池子、并发） | 同上：`__全站满了`、`__站长自己满了不影响别人`、`__全站仍计退出后留下的图和删除不到30天的`、`__全站差一张时两个账号并发只成一个`、`__别人的锁被占着时站长照常上传` |
| 用量上限与半途失败 / 当天额度不够、全站满了 | `test_agent_drafts.py`：`test_用量上限_当天额度不够`、`test_用量上限与半途失败__全站满了` |
| 用量上限与半途失败 / 中途存储不可用（本块不改） | 现有代存用例，随 `test_agent_drafts.py`、`test_agent_inbox.py` 一起跑过 |
| 只有作者能上传和管理图片 / 未登录与无权、其他来源 | `test_media_upload.py`、`test_media_library.py` 里的 `test_只有作者能上传和管理图片__*` |
| 别人传图不挡住站长 / 站长不排在别人后面 | `test_media_in_flight.py`：`test_别人传图不挡住站长__站长不排在别人后面`、`__站长同时传几张都不受限` |
| 别人传图不挡住站长 / 同一个人同时传两张 | 同上 `__同一个人同时传两张`、`__合计六个第七个立即429且不留账号编号`；页面与端到端的同名用例 |
| 别人传图不挡住站长 / 中途断开，名额归还 | 同上 `__中途断开`、`__存储报错或程序抛异常后归还名额`、`__任务被取消后归还名额`、`__一直没传完回408并归还名额` |
| 别人传图不挡住站长 / 传得太慢 | 同上 `__一直没传完回408并归还名额`；`ImagePanel.test.tsx` 两条（后端回 408、页面等满 60 秒） |
| 别人删图不挡住站长 / 存储卡住 | `test_media_in_flight.py`：`test_别人删图不挡住站长__存储卡住` |
| 别人删图不挡住站长 / 等太久就放弃 | 同上 `__等太久就放弃`、`__复制太慢就放弃以后也不生效`、`__时限从请求到达算起`、`__恢复没提交成也清掉多出来的原件`、`__任务被取消后不再生效并归还名额` |
| 别人删图不挡住站长 / 同一个人连着发 | 同上 `__同一个人连着发` |
| 每天新建草稿的上限 / 反复新建再删除 | `test_admin_posts.py`：`test_每天新建草稿的上限__反复新建再删除`、`__重复提交同一编号不计`、`__还差一篇时并发新建只成一篇`、`__排队跨过零点算新的一天`；页面与端到端的同名用例 |
| 每天新建草稿的上限 / 站长与代存 | `test_admin_posts.py` 的 `__站长不受限`；`test_agent_drafts.py` 的 `test_每天新建草稿的上限__站长与代存` |
| 写请求的频率上限 / 连续写 | `test_admin_access.py`：`test_写请求的频率上限__连续写`、`__一次请求只计一次且读不计`、`__被拒绝的请求不计`、`__每一个写路由都受限读路由都不受限`；页面与端到端的同名用例 |
| 写请求的频率上限 / 站长不受限 | `test_admin_access.py`：`test_写请求的频率上限__站长不受限` |

### 反证

在最终代码上各改一处、跑应当失败的测试、再 `git checkout` 改回；完后工作区干净。

| 改动 | 结果 |
|---|---|
| 两把锁改回同一个名字 | `1 failed`：`test_别人传图不挡住站长__站长不排在别人后面` |
| 去掉传图名额的归还（`slots.leave`） | `10 failed, 6 passed`：第七个 429、同一个人两张、各种出错与取消后归还、408、中途断开等 |
| 删除不排队，直接调用 | `1 failed`：`test_别人删图不挡住站长__存储卡住`（`assert 9 == 2`，占着的数据库连接数） |

各 Task 另做过的反证（计数过早、计两次、新建不加锁、时间取在锁前等）都按预期失败，之后已改回。

### 基线自检

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch §2、§5 | 并发测试连真实 PostgreSQL；整套由 GitHub 跑 | 本机部分通过，整套待 PR |
| arch §3 用量 | 并发用例（两个池子、每天新建）通过；进程内计数见 design D3、D5 | 通过 |
| arch §3 分层 | `tests/unit` 的分层测试在上面的运行里通过 | 通过 |
| arch §4 | 本块新增的日志只有两处，只记异常类型；拒绝上传的用例核对日志无账号编号 | 通过 |
| arch §4 依赖与迁移 | 相对 `ae4e479c`，依赖清单、锁文件、迁移目录无改动 | 通过 |
| design.md §6 | 页面用例与端到端：原因、恢复时间、输入保留；390 与 1280 宽、中英文无横向溢出 | 通过 |
| prod BR-11 / AC-4 | 上面的场景表 | 通过 |

### 合并 main 之后（Task 7：退出和注销不被排队挡住）

代码提交：`b6425a65`、`4a5a896b`（规划 `d3bd3fb5`）。下面的命令在 `4a5a896b` 上重跑。

| 命令 | 结果 |
|---|---|
| `uv run pytest tests/unit` 加 admin（access、posts、publish、unpublish/discard、ownership）、agent（drafts、inbox）、media（upload、library、in_flight、serving）、author（profiles、leave、export）、账号事件与下线接口、reader_data、`test_leave_while_busy.py` | 1743 passed |
| `uv run ruff check .`、`ruff format --check .`、`mypy .` | 通过（210 个文件） |
| `pnpm --dir apps/web exec vitest run src/lib src/features/post-authoring src/features/author-data` | 44 个文件，2320 passed |
| `tsc --noEmit`、`eslint src e2e`、`prettier --check src e2e` | 通过 |
| `make api-contract` | 通过 |
| `openspec validate update-guest-limits --strict` | 通过 |
| 端到端 | 未重跑：退出页的新提示由 `DataPanel.test.tsx` 证明 |

场景与测试（`test_leave_while_busy.py`，另注明的除外；「两秒」是本块自定的上限）：

| Requirement / Scenario | 测试 |
|---|---|
| 别人传图不挡住站长：名额全卡住时，没有在途请求的作者退出和注销 | `test_别人传图不挡住站长__名额全卡住时没有在途请求的作者两秒内退出和注销`（注销、退出） |
| 账号注销后处理作者内容、退出写作：图片还在等锁或排队时 | `…__图片还没轮到时两秒内完成之后什么都不存`（等锁、排队 × 注销 401、退出 403） |
| 注销时仍有写请求、退出时仍有写请求：本人的图正在存储 | `…__本人的图正在存储时先等它写完`（注销、退出） |
| 账号注销后处理作者内容 / 处理失败 | `…__清理中途出错什么都不改再发成功`（注销、退出） |
| 图片原文件移走：名额全占时的清扫 | `…__名额全占时提交后的清扫仍移走文件且不占名额`（注销、退出） |
| 注销提交后写请求计数里没有该账号 | `test_账号注销后处理作者内容__注销提交后写请求计数里没有该账号` |
| 写请求的频率上限：退出页 | `DataPanel.test.tsx`：`退出写作__写请求太快时写明多久后再试，保留重试`（中、英） |

先红后绿：按旧的加锁顺序，「正在等媒体锁」的两条失败（`2 failed, 11 passed`），改后 13 passed；页面两条改前失败。其余场景改前就成立，由反证说明它们能失败：让注销和退出先拿 `image_work`，两条「没有在途请求」的测试超时失败（`2 failed`），已改回。

独立复查（新的子代理，只读）：规格符合，质量通过，没有严重或一般问题。

基线自检：相对 `804567f4`，依赖清单、锁文件、迁移、部署目录和主规格没有改动；退出和注销没有加排队或时限。


### GitHub 检查的一次失败和修正

- **失败：** 草稿 PR 在 `1aa8c7c9` 上，`make-check` 1 failed、2277 passed：`test_author_and_reader.py` 的 `test_账号注销后处理作者内容__按账号计次的计数器都已登记且注销即忘`。不是偶发。`make check` 停在测试这一步，构建和 `deploy-check` 没有跑到。同一提交上 `e2e`、`security`、`check` 通过。
- **这条测试守什么：** 应用里每个按账号计次的计数器都要列进名单、登记进 `account_counters`，注销后只忘掉那个账号。新加计数器时必须有人看过，才能进名单。
- **原因：** 本块加的 `write_rate` 已登记、注销后也会清掉，只是没写进名单。
- **本机为什么没发现：** 这个文件随 main `804567f4` 合入，合并以后只挑相关的文件跑，漏了它；当时只改了 `test_window_counter.py` 里同类的清单，没有再找别的「列出全部」的测试。
- **修正（`28e74df7`）：** 名单加 `write_rate` 一项，比法不变，应用代码不变。
- **反证：** 去掉 `write_rate` 在 `account_counters` 里的登记，这条测试失败（多出一个没登记的计数器），已改回。

修正以后在本机跑的：

| 命令 | 结果 |
|---|---|
| `uv run pytest`：`tests/unit`、`test_author_and_reader.py` 整个文件、`test_admin_access.py`，以及之前本机没跑过的其余后端集成测试（共 26 个集成测试文件） | 1547 passed |
| `pnpm --dir apps/web exec vitest run`（网页整套） | 85 个文件，3057 passed |
| `ruff check .`、`ruff format --check .`、`mypy .` | 通过（210 个文件） |
| `make build`（网页生产构建、两个镜像） | 通过 |
| `make deploy-check` | 通过；部署脚本测试 133 通过、0 失败；本机没装 actionlint，这一项跳过，由 GitHub 的 `security` 跑 |

加上「合并 main 之后」那一次，后端每个测试文件都在合并后的代码上跑过；清单类的测试（接口、写作路由、计数器、带 `user_id` 的表、后端中文提示、分层）都在其中。修正以后整套 `make check` 和 `make e2e` 由 GitHub 在新提交上跑。

### 同时进行的写请求上限（Task 8，提交 `d345f981`）

独立复查之后加的，做法见 design D16、D17。之前在 `883cab49` 上，GitHub 的 `make-check`、`e2e`、`security`、`check` 都通过。

| 命令 | 结果 |
|---|---|
| `uv run pytest`（后端整套） | 2306 passed |
| `pnpm --dir apps/web exec vitest run`（网页整套） | 85 个文件，3063 passed |
| `ruff check .`、`ruff format --check .`、`mypy .` | 通过（213 个文件） |
| `tsc --noEmit`、`eslint`（改到的目录）、`prettier --check src e2e`、`make api-contract` | 通过 |
| 构建、`deploy-check`、端到端 | 本机没有重跑，由 GitHub 在新提交上跑 |

| Requirement / Scenario | 测试 |
|---|---|
| 同时进行的写请求上限 / 正常写作不受影响 | `test_account_places.py`：`__正常写作都不被挡`（5 人各两个窗口，60 次保存、5 次传图、点赞收藏） |
| 同时进行的写请求上限 / 别人同时发很多写请求 | 同上：`__有退出或注销在等时连着写`、`__有注销在等时读者连着写`（1 个和 3 个账号） |
| 同时进行的写请求上限 / 上一次退出还在处理 | 同上：`__每个账号同时只处理一个退出请求`；`DataPanel.test.tsx`：`退出写作__上一次还在处理时照实说，再试时已退出就显示已退出`（中、英） |
| 名额归还、站长与注销通知不受限、数字 | 同上：`__怎样结束都归还`（成功、被拒绝、出错、被取消）、`__站长和注销通知不受限`、`__应用里的数字`；`test_write_places.py` |
| 账号注销后处理作者内容 | 同上：`test_账号注销后处理作者内容__本人一直在传图和删图也轮得到` |

先红后绿：先写的 10 条在旧代码上都失败，改后通过。

反证（各改一处，之后改回）：放开名额，9 条失败；去掉先来先得，`本人一直在传图和删图也轮得到` 失败；去掉退出的名额，`每个账号同时只处理一个退出请求` 失败；不归还名额，22 条失败。

注销通知等多久（本机，测试容器，每分钟 120 次的上限照常）：本人 3 个写请求不停地保存，0.07 秒；本人不停地传图和删图、每次存储调用各 1 秒，0.6 至 0.7 秒。

基线自检：相对 `804567f4`，依赖、锁文件、迁移、部署目录和主规格没有改动；没有新表、新列、新日志。

### 请求体先收完再处理（Task 9，提交 `66bf3779`）

做法见 design D18。之前在 `e4826e6b` 上，GitHub 的 `make-check`、`e2e`、`security`、`check` 都通过。

| 命令 | 结果 |
|---|---|
| `uv run pytest`（后端整套） | 2328 passed |
| `pnpm --dir apps/web exec vitest run`（网页整套） | 85 个文件，3065 passed |
| `ruff check .`、`ruff format --check .`、`mypy .` | 通过（215 个文件） |
| `tsc --noEmit`、`eslint src/lib`、`prettier --check src e2e`、`make api-contract` | 通过 |
| 构建、`deploy-check`、端到端 | 本机没有重跑，由 GitHub 在新提交上跑 |

| Requirement / Scenario | 测试（`test_request_bodies.py`，另注明的除外） |
|---|---|
| 请求体先收完再处理 / 别人网速慢时照常保存 | `__四个人各用九秒传完时第五个人正常保存` |
| 请求体先收完再处理 / 15 秒没收完 | `__没收完的到时间回408别人照常`、`__真的连接上没传完时归还`；页面归类：`admin-api.test.ts`、`reader-api.test.ts` 的 408 各一条 |
| 请求体先收完再处理 / 不是作者的请求体有错 | `__不是作者的先说没有权限`、`__不查数据库就能拒绝的不读请求体` |
| 大小、个数、等待、归还 | `__没写长度的超过上限就停`、`__每个账号同时最多接收三个`、`__合计满了后来的先等着不读`、`__收完了在等名额的仍算在合计里`、`__等位置的时间算进时限`、`__任务被取消也归还`、`__应用里的数字` |
| 退出与注销不受影响 | `__退出和注销不受影响` |

先红后绿：前两条在旧代码上都失败，改后通过。

补上的三处测试：`test_account_places.py` 的 `__归还名额时已经放开连接` 和 `__等旧文件清理时什么都还没锁住`；`test_media_upload.py` 里退出后留下的图改用真正写进库的两个标记。

反证（各改一处，之后改回）：归还名额前不放开连接、清理时不先锁名单行、放开接收的个数、不计接收的个数、把退出也算进接收，对应的测试都失败。

拒绝的结果和 `e4826e6b` 逐字比对（状态码、正文、响应头）：全部写接口、8 种身份、3 种来源、9 种请求体，共 2259 种。2243 种完全相同；16 种不同的都是没写长度又超过 1 MB 的请求体，发送的人有权限，原来回 400，现在回 413。

内存：同时发 60 个 1 MB 的保存，量 3 次，后端最多多占 10、23、25 MB。
