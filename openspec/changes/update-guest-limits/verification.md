# Verification: update-guest-limits

## Implementation Evidence

2027-01-01，macOS 本机，测试容器里的真实 PostgreSQL。代码提交到 `a18070e4` 为止；其后只有规划与记录（`0bb42e91`）。本分支合到 origin/main `ae4e479c`，之后的 main 变化没有合入、没有验证。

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
