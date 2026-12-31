# Verification: add-post-reactions

## 上线状态与门禁

- 开关 `REACTIONS_ENABLED` **默认关**，`deploy/` 模板不设它。打开条件见 `deploy/README.md`「点赞与收藏开关」。
- **隐私政策 V3.9 上线前本批不得合并**（design.md「合并门禁」）。本会话不合并。

## Implementation Evidence

时间：2027-01-01（+08:00）。分支 `feature/add-post-reactions`，含 origin/main `4bc7a93`（PR #29）。

| 命令（均经 `lockf … /tmp/curryxu-full-check.lock`） | 提交 | 结果 |
|---|---|---|
| `make check` | `7e22b7a8` | 退出 0：api pytest 1750 passed；web vitest 78 文件 2615 passed；接口契约、lint、类型检查、build、deploy-check 通过 |
| `make e2e` | `9761f01` | 退出 0：611 passed、10 skipped。其后只改了 api 的两个 pytest 文件 |
| `openspec validate add-post-reactions --strict` | `7e22b7a8` | valid |
| 文章页脚本体积（post-quality 端到端） | `b2a16e9` | 151883 / 153600 B（gzip） |

上面两次整套检查由本会话运行。各任务的 RED → GREEN 记录由实现子代理运行并报告，本会话未逐一复现。

### 实施中的问题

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
| 只打开页面；第一次写操作 | `test_只打开页面__…`、`test_第一次写操作__建一行` |
| 标记的内容；不满一天；超过一天 | `test_注销标记只存账号编号和时间__…`、`test_每日清理__只删超过一天的标记` |

### 没有验证

- 没有人工验收；界面只过了自动化的 axe、320px、键盘与 44px 检查。
- 线上注销链路（登录服务发通知到博客删除）没有端到端验证。
- 生产 RDS 备份保留是否正好 7 天没有核对（删除确认文案写的是 7 天）。
