# Verification: add-post-reactions

## 上线状态与门禁

- 开关 `REACTIONS_ENABLED` **默认关**，`deploy/` 模板不设它。打开条件见 `deploy/README.md`「点赞与收藏开关」。
- **隐私政策 V3.9 上线前本批不得合并**（design.md「合并门禁」）。本会话不合并。

## Implementation Evidence

时间：2027-01-01（+08:00）。分支 `feature/add-post-reactions`。下表是合并 PR #26 之前的记录，当时含 origin/main `4bc7a93`（PR #29）；最新结果见「归档状态」的最后一张表。

| 命令（均经 `lockf … /tmp/curryxu-full-check.lock`） | 提交 | 结果 |
|---|---|---|
| `make check` | `5d2b7975` | 退出 0：api pytest 1751 passed；web vitest 78 文件 2621 passed；接口契约、lint、类型检查、build、deploy-check 通过 |
| `make e2e` | `5d2b7975` | 退出 0：611 passed、10 skipped |
| `openspec validate add-post-reactions --strict` | 本提交 | valid |
| 文章页脚本体积（post-quality 端到端） | `5385aef` | 151882 / 153600 B（gzip） |

上面两次整套检查由本会话运行。各任务的 RED → GREEN 记录由实现子代理运行并报告，本会话未逐一复现。

### 归档状态

**未归档。** 协调方要求（任务书补充五、六）的归档前事项已做：PR #26（add-post-ownership）已并入（`34340b1c`）；PR #31 已并入，迁移最终为 `0014`、`0015`；五条 MODIFIED 增量（`integration-curryxu` 四条、`post-authoring` 一条）已与合并后的主规格逐行对照，受邀作者的例外与场景保留（取舍见 design.md「合并 PR #26」）。

合并后重跑（提交 `f6e53289`，2027-01-01，均经排队锁）：

| 命令 | 结果 |
|---|---|
| `make check` | 退出 0：api pytest 1862 passed；web vitest 78 文件 2656 passed；接口契约、lint、类型检查、build、deploy-check 通过 |
| `make e2e` | 退出 0：613 passed、10 skipped |
| `openspec validate add-post-reactions --strict` | valid |
| 文章页脚本体积（post-quality 端到端） | 151926 / 153600 B（gzip） |

合并后的代码（含 `2d573829`、`de25cece` 两处修复）在 `159607af` 做过独立评审和新的 OpenSpec Verify（由主控会话安排），发现项的处理见 design.md「归档前修正」。

归档前修正并并入 PR #31（add-author-profiles，合并提交 `376cc212`）后重跑（提交 `c3fcab65`，2027-01-01，均经排队锁）：

| 命令 | 结果 |
|---|---|
| `make check` | 退出 0：api pytest 1964 passed；web vitest 81 文件 2778 passed；接口契约、lint、类型检查、build、deploy-check 通过 |
| `make e2e` | 退出 0：627 passed、10 skipped |
| `openspec validate add-post-reactions --strict` | valid |
| 迁移往返与 `alembic check`（`test_migrations.py`，含在 pytest 内） | 通过；`0014`、`0015` 各往返两次 |
| 文章页脚本体积（post-quality 端到端） | 152134 / 153600 B（gzip） |

第三轮验证后修正日志（`356723b2`），再并入 PR #30（add-author-quotas，合并提交 `192799f1`）。**合并后没有在本地跑整套**（任务书「补充十一」），`make check` 与 `make e2e` 由 GitHub 在草稿 PR 上跑，结果以 PR 检查为准。2027-01-01 本地跑过的：

| 提交 | 命令 | 结果 |
|---|---|---|
| `356723b2`（未含 PR #30） | `make check`（经排队锁） | 退出 0：api pytest 1975 passed；web vitest 81 文件 2778 passed；接口契约、lint、类型检查、build、deploy-check 通过 |
| `356723b2` | `make e2e`（经排队锁） | **没有结果**：跑到约 271 / 637 时按协调方要求停掉 |
| `192799f1` | api pytest，只跑受影响的文件：admin、agent、media、account、author_profiles、credential_privacy、database / migration error logs、migrations（含往返与 `alembic check`）、reactions、reader、post_schema，以及 unit 的日志、分层、openapi、reasons | 835 passed |
| `192799f1` | vitest：`post-authoring`、`post-reactions`、`reader-data`、`src/lib` | 47 文件 2261 passed |
| `192799f1` | `make api-contract`（重新生成后无差异）、`make lint`、`make typecheck` | 退出 0 |
| `192799f1` | `openspec validate add-post-reactions --strict` | valid |

文章页脚本体积最近一次测得是 `c3fcab65` 的 152134 / 153600 B；之后的提交没有在本地测，由 GitHub 的 e2e 检查上限。

- 第三轮修正的 RED：修改前新增与改写的用例 24 failed、8 passed。其中正文写着 `[SQL: `、`The above exception was` 或异常链整句的三条，以及用真实 `alembic upgrade` 子进程跑失败迁移的四条，失败原因都是输出里有账号编号；其余是断言随新做法改变（不再留 `DETAIL: [redacted]`）。修改后连同日志、分层与迁移往返测试共 52 passed。
- 日志脱敏（任务书「补充九」）RED：修改前 `test_database_error_logs.py` 与 `test_log_redaction.py` 16 failed、3 passed，日志里确有 `DETAIL:  Key (user_id)=(…)`；修改后全部通过。测试用真实 PostgreSQL 触发冲突，经真实 uvicorn 与应用的日志配置输出。
- 「站长有已注销标记仍放行」固定的是已有行为，没有自然的 RED；临时让站长也查标记时它失败（401），随后已还原。
- `/me` 删除成功提示 RED：3 failed、38 passed；修改后 41 passed。

### 实施中的问题

- 归档前修正时有一次 `make check` 失败（pytest 1 failed、1878 passed）：「计算时不占数据库连接」数到了注销标记清理在启动时占用的连接，是本批带来的偶发失败，已修（`f7f58305`）。
- 本机 colima 虚拟机时钟约每 10 秒回拨约 140 ms（`colima ssh` 0.5 秒间隔采样，40 次里 2 次只走了 0.36–0.38 秒），间隔很近的两次写入 `created_at` 会倒序：导出 e2e 与收藏排序 pytest 各失败过一次。pytest 已改为赋确定时间；e2e 未改，本机仍可能偶发。
- Task 9 子代理头两次 e2e 没走排队锁，打断了 `add-author-profiles` 工作区约 00:38–00:42 的 e2e，已发消息请对方重跑。
- 评审发现并已修：重试可能不发请求（Task 8）；删除确认漏写备份、跨 feature 引样式（Task 9）；`prod.md` 漏写注销标记（Task 10）；开关关时读取失败会显示报错、收藏标题未标语言、缺 D20 处理日志（终审）。

### Scenario → 测试

pytest 文件在 `apps/api/tests/integration/`；Vitest 在 `features/post-reactions`、`features/reader-data`；e2e 在 `apps/web/e2e/`。

| Scenario | 测试 |
|---|---|
| 新库 / 旧库升级后没有账号表 | `test_migrations.py`「博客数据库不保存账号数据__…」两条 |
| 读者数据不含邮箱（评论部分属第 3 批） | `test_读者数据不含邮箱__点赞收藏后库里只有编号与昵称` |
| 作者带登录状态看文章；登录服务不可达时照常阅读 | `test_credential_privacy.py` 两条 |
| 读者接口不要求两步验证；响应不被缓存 | `test_读者接口不要求两步验证`、`test_读者接口的响应不被缓存` |
| 各种结果下的日志与数据库；读者操作的日志（评论部分属第 3 批） | `test_各种结果下的日志与数据库`、`test_读者操作的日志__无账号编号`、`test_重复通知__204且日志无账号编号` |
| 部署输出 | `deploy/tests/run.sh`「登录凭据与账号编号不外泄 / 部署输出」 |
| 接受后数据库与日志；拒绝后的日志 | `test_account_events.py`「处理通知不留账号信息__…」 |
| 点赞与取消；重复请求；保存失败 | `test_点赞与取消__总数3到4到3`、`test_重复请求__数不变`、Vitest「保存失败」；e2e「保存失败」 |
| 未登录点赞；直接调用接口；登录服务不可达 | Vitest「未登录点赞收藏时提示登录」；`test_直接调用接口__401且无写入且存在与否相同`；e2e 同名两条 |
| 收藏一篇；别人看不到 | Vitest「收藏一篇」；`test_别人看不到`；e2e「别人看不到」 |
| 有收藏；空状态；下线的文章；未登录；读取失败 | `test_有收藏__…`、`test_下线的文章__…`、Vitest「我的收藏列表」；e2e「有收藏与下线的文章」「未登录打开 /me」 |
| 超过每分钟次数；过后恢复 | `test_超过每分钟次数__429`、`test_过后恢复`、Vitest「过后恢复」 |
| 默认关闭；打开开关 | `test_默认关闭__404且不写库`、Vitest「点赞收藏默认关闭」；e2e「默认关闭」 |
| 公开接口的署名 | **第 3 批**（没有评论接口）|
| 只打开「我的」页；写操作之后（署名在评论上的部分属第 3 批） | `test_改昵称后_只打开我的页__署名不变`、`test_改昵称后_写操作之后__署名更新` |
| 导出；超过次数 | `test_导出__只含本人`、`test_超过次数__第6次429`；e2e 两条 |
| 确认删除（评论占位属第 3 批）；取消；删除失败 | `test_确认删除__赞数减一收藏为空`、Vitest「test_取消__不发请求」「test_删除失败__提示与重试」；e2e 三条 |
| 收到通知；重复通知；伪造或过期；旧凭据再写入 | `test_reader_erasure.py` 同名 |
| 名单里的作者注销后写作接口也拒绝（`post-authoring`） | `test_admin_access.py`「旧凭据再写入__名单里的作者注销后写作接口也拒绝」；站长不受影响：同文件「站长有已注销标记仍放行」 |
| `post-authoring`「写作接口只对作者开放」原有五条（未改） | `test_admin_access.py`「写作接口只对作者开放__…」同名 |
| 「登录凭据与账号编号不外泄」：数据库报错里的账号编号不进日志 | `test_database_error_logs.py`（六张表的键冲突、约束不符的整行与四种正文、不经应用引擎的连接、四个日志来源）；`test_migration_error_logs.py`（迁移失败的输出，四种写法）；`test_log_redaction.py`「数据库错误从DETAIL起全部去掉」 |
| 只打开页面；第一次写操作 | `test_只打开页面__…`、`test_第一次写操作__建一行` |
| 标记的内容；不满一天；超过一天 | `test_注销标记只存账号编号和时间__…`、`test_每日清理__只删超过一天的标记` |

### 没有验证

- 没有人工验收；界面只过了自动化的 axe、320px、键盘与 44px 检查。
- 线上注销链路（登录服务发通知到博客删除）没有端到端验证。
- 页面放大到 200% 字号的表现。
- 线上数据库的 `lc_messages` 没有查（日志兜底那一层依赖英文报错，见 design.md）。
- 迁移日志只在本机子进程里验证，没有跑线上的迁移任务。

## OpenSpec Verify

时间 2027-01-01（+08:00），提交 `90eb006c`，**新上下文**（独立子代理）。它运行了 `openspec validate --strict`（valid）、定向 pytest 145 passed、Vitest 169 passed。

结论：CRITICAL 0。

| 条目 | 内容 | 处理 |
|---|---|---|
| WARNING 1 | 被限流时没有日志；「读者操作的日志」场景没有用真实接口覆盖 | 已修（`5385aeff`）：新增用例跑到 429；proposal 改为限流只返回 429、不记业务日志 |
| WARNING 2 | 归档会把尚未实现的评论、举报要求写进主规格 | 接受（D27）：主规格暂时超前，由 `add-post-comments` 实现并举证；PR 说明写明 |
| WARNING 3 | 429 期间点赞、收藏按钮没有置为不可用（design §6） | 已修（`5385aeff`，/me 的取消收藏按钮 `5d2b7975`） |
| WARNING 4 | 备份保留 7 天未核对 | 已核对（只读查询 RDS，ap-southeast-1）：`mysecretary-db` 保留期 7 天，没有手动快照 |
| SUGGESTION 1 | /me 数据说明没提账号编号，且没有数据时也说「已保存」 | 已修（`5385aeff`） |
| SUGGESTION 2 | `admin-api.spec.ts` 仍用旧的需求名 | 已修（`5385aeff`） |
| SUGGESTION 3 | 主规格 integration-curryxu 的 Purpose 写「不保存任何账号信息」，归档后与实现矛盾 | 未改：主规格不手改；记为后续事项 |
| SUGGESTION 4 | 清除注销标记不带 `user_id`，没列进 arch §3 偏离 | 已修（`5385aeff`） |

修复后的限定复审（`90eb006c..5d2b7975`，静态阅读，未跑测试）：W1、W3、S1、S2、S4 均已解决，没有新的 Critical / Important。

### 第二轮

时间 2027-01-01（+08:00），提交 `159607af`（已并入 PR #26），**新上下文**。结论：CRITICAL 0、WARNING 3、SUGGESTION 4。

| 条目 | 内容 | 处理 |
|---|---|---|
| WARNING 1 | 增量里两处「账号编号可以存在哪里」漏了已注销标记 | 已修：两处都补上 |
| WARNING 2 | `prod.md` 能力表的那一行漏写受邀作者的编号 | 已修 |
| WARNING 3 | 「旧凭据不能再写入」的保证比代码严 | 已修：收窄为读者数据；写作数据留给 `add-author-data-rights` |
| SUGGESTION 1 | `/me` 删除成功的提示把删除范围说大了 | 已修：改为列出删了什么 |
| SUGGESTION 2 | 受邀作者注销后写作接口返回 401，没写进写作规格 | 已修：新增 `post-authoring` 增量 |
| SUGGESTION 3 | 迁移号与 PR #31 冲突 | 已修：并入 PR #31 后改为 `0014`、`0015` |
| SUGGESTION 4 | 有一句过时的文字 | 已删 |

### 第三轮

时间 2027-01-01（+08:00），提交 `82fa0a01`（已并入 PR #26 与 PR #31，未含 PR #30），**新上下文**。结论：CRITICAL 0、WARNING 2、SUGGESTION 3。

| 条目 | 内容 | 处理 |
|---|---|---|
| WARNING 1 | 第二轮的结论没有记录 | 已补：即本节与上一节 |
| WARNING 2 | Alembic 的输出进后端日志组，却不经过脱敏 | 已修（`356723b2`）：处理器装脱敏过滤，引擎设 `hide_parameters=True` 并去掉 DETAIL，未捕获异常的 traceback 也脱敏 |
| SUGGESTION 1 | 被引用的内容能让脱敏提前结束，漏出后面的编号 | 已修（`356723b2`）：在引擎处从报错里去掉 DETAIL；兜底的过滤一直去到文末 |
| SUGGESTION 2 | 异常组里会多去掉后面的异常 | 已修（`356723b2`）：经应用或 Alembic 引擎的报错不再多去；不经引擎的报错仍会去到文末，有意接受（宁可多去） |
| SUGGESTION 3 | 依赖数据库报错是英文（`DETAIL:`） | 已记入 design.md：只有兜底那一层依赖它；线上的设置没有查 |

第三轮的修正（`356723b2`）与 PR #30 的合并（`192799f1`）有测试，但还没有经过新上下文的复查。

## Baseline Compliance

首次核对提交 `90eb006c`，修复项按 `5d2b7975` 更新；三次合并（PR #26、#31、#30）与第三轮修正之后，由实施会话按 `192799f1` 更新日志、测试与首屏三项，其余各行沿用原结论。

| 基线条款 | 结论 |
|---|---|
| arch §1 技术栈、§2 绿灯 | 技术栈符合；整套最近一次在 `356723b2`（`make check`）与 `c3fcab65`（`make e2e`）通过，最终提交待 GitHub |
| arch §3 分层、个人数据、前端边界、接口约定、数据库 | 符合；偏离项见 design.md（已记录） |
| arch §4 编码、§7 账号、§8 发布 | 符合；日志不含账号编号，数据库报错与迁移任务的输出也在内（`356723b2`） |
| arch §5 测试 | 符合（原部分项 W1、W2、S2 处理见上；新增的日志用例用真实 PostgreSQL；最终提交的整套由 GitHub 跑） |
| arch §6 首屏与备份 | 首屏 152134 / 153600 B（`c3fcab65`，含 PR #26、#31）；含 PR #30 的最终提交待 GitHub 的 e2e 确认；RDS 备份保留 7 天 |
| design.md §2–§4、§8、§9 | 符合 |
| design.md §5 组件 | 基本符合：提示是纯文字，没有图标和浅色底（未改） |
| design.md §6 状态 | 符合（超限时按钮不可用已修） |
| design.md §7 可访问性 | 自动化检查符合；没有人工走查 |
| design.md §10 200% 字号 | 未验证 |

## Human Acceptance

未进行。
