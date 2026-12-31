# Verification

## 规划评审

2026-12-31，基线提交 `be6521c`。两个新上下文只读子代理：A 评审本批（proposal / specs / design 第二部分 / tasks / plan，对照含语言改动的代码），B 评审路线图 R1–R11。回来后 `git status` 干净。下面的处理由主会话对照代码核实后决定；没有一条改变主人批准过的产品行为。

### A：第 1 批

| 编号 | 级别 | 内容 | 处理 |
|---|---|---|---|
| A-C1～C4 | CRITICAL | 计划漏列 `inbox/service.py` 与 `MediaService._remove` 里会被签名变化影响的调用 | 成立（会被 mypy 与测试挡下，但计划应写明）。plan Task 3、6、7 补齐 |
| A-W1 | WARNING | `room_for` 应用不分归属的 `exists` | 成立。plan Task 6；代存编号循环要跳过别人占用的编号，一并写明并加用例 |
| A-W2 | WARNING | `create` 的 410 `post_deleted` 可能被 409 盖掉 | 成立。plan Task 3 写明两条分支 |
| A-W3 | WARNING | post-authoring 主规格 Purpose 仍写「唯一的作者」 | 不改：G1 批准记录为 D12 按默认不动；留在 Workflow follow-up |
| A-W4 | WARNING | 归档时与语言 change 的增量需核对 | 成立。本批新改的需求避开语言 change 改过的那几条；plan Task 10 加核对 |
| A-S1 | SUGGESTION | 隔离登记测试注明代存路径另测 | 实施时在测试里写一行注释 |
| A-S2 | SUGGESTION | 用量提示加第 3 批 TODO | 不改：第 3 批范围已在 R10、R11 |

### 主会话核实时另外发现

| 编号 | 级别 | 内容 | 处理 |
|---|---|---|---|
| M-1 | CRITICAL | 公开读图按「已发布正文包含 `/media/<编号>`」判断，发布校验的正则放过绝对地址：别的作者可以让他人下线或未公开的图片重新公开 | 公开读图要求引用文章与图片同一归属；media 增量加场景，plan Task 7 加用例 |
| M-2 | WARNING | 「用过的标签只给作者」「从列表找回本机内容」「上传可安全重试」「只有已发布文章的图片对外」「地址被占用时不覆盖」仍是单作者措辞，与隔离冲突 | 前四条加 MODIFIED；agent-drafts 加一条总则 |
| M-3 | WARNING | D9 失败时用记住的账号区分值，换账号后可能把上一个账号的备份显示出来 | 记住的值只用于写；读取以本次 `me` 成功为前提 |
| M-4 | WARNING | 登记测试只核对名字，不保证用例真的跑过 | plan Task 7 改为可执行用例 |
| M-5 | SUGGESTION | 一个浏览器两个账号并存时旧标签页会用新账号保存 | 接受，记入 design Risks |

### B：路线图

| 编号 | 级别 | 内容 | 处理 |
|---|---|---|---|
| B-C1 | CRITICAL | 第 4 批的举报数据没有写明由谁在注销时清理 | 成立。R10 第 4 批写明在接收接口的处理列表登记 |
| B-C2 | CRITICAL | `authors` 表的注销登记拖到第 5 批、无时限 | 不改：第 6 批之前没有往表里加行的入口，表是空的；D13 已写明开门前必须完成 |
| B-C3 | CRITICAL | 政策里「数据库备份 7 天」无法从本仓库核实 | 加注：起草政策前核实实际保留天数。不改保存期限 |
| B-C4 | CRITICAL | 主站文件名无法核实 | R7 加注以对方代码为准 |
| B-W1 | WARNING | 第 2 批依赖漏写 `add-post-sharing` | R10 补上 |
| B-W2 | WARNING | 告警免费额度无法核实 | R9 已写 0–0.10 美元，不改 |
| B-W3 | WARNING | 停用作者后图片仍公开 | 不成立：图片只经应用读取且要求有已发布文章引用，下架即 404；停用保留已发布内容是 R7 的既定做法 |
| B-W4 | WARNING | 受邀作者草稿数不限 | 不成立：R6 表里受邀作者是 100 篇 |
| B-S1～S4 | SUGGESTION | 订阅源与结构化数据带作者、Purpose、部署说明 | 留给对应批次的提案，不改本批 |

## Implementation Evidence

记录时间 2026-12-31。被测提交 `c318e9d82a9aaee239ff2a97dbecc5569c5f6319`（已含 `origin/main` 的合并 `85e259c`）。之后只提交本 change 的文档。

### 全量测试

两条命令都由主会话运行（不是子代理转述），经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock` 排队；Docker 用 colima（`DOCKER_HOST`、`TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE`）。跑完后 `git status --short` 为空。

| 命令 | 退出码 | 结果 |
|---|---|---|
| `make check`（含 api-contract、lint、typecheck、test、build、deploy-check） | 0 | 后端 pytest 1632 passed；Web 67 个测试文件、2411 passed；ruff All checks passed；deploy-check 通过（131 通过 / 0 失败） |
| `make e2e` | 0 | 565 passed，10 skipped（13.6 分钟） |
| `.sdd/scripts/check.sh`（文档改完后再跑） | 0 | 规格校验 34 passed，0 failed |

没有跑到的部分：deploy-check 里的 actionlint 本机未安装（跳过；本 change 没有改 `.github/`）；e2e 跳过的用例中有按 `SCREENSHOTS=1` 才生成截图的用例。输出里有 `UV_NATIVE_TLS` 弃用提示和读接口失败场景的预期日志。

### Scenario → 测试

定位到用例（或用例分组）的首行；同一场景有多处时最多列两处。上表的全量运行覆盖这些文件。

| 能力 | Requirement | Scenario | 测试 |
|---|---|---|---|
| agent-drafts | 代存只涉及站长名下的内容 | 别的作者有同地址的草稿 | `test_agent_drafts.py:1294` |
| media | 上传可安全重试 | 响应丢失后重试 | `test_media_upload.py:224`、`test_admin_publish.py:425` |
| media | 上传可安全重试 | 存储不可用 | `test_media_upload.py:263`、`test_storage.py:121` |
| media | 只有已发布文章的图片对外 | 草稿与下线 | `test_media_serving.py:165` |
| media | 只有已发布文章的图片对外 | 两篇共用一张图 | `test_media_serving.py:195` |
| media | 只有已发布文章的图片对外 | 别人的文章提到我的图片地址 | `test_admin_publish.py:715` |
| media | 图片按账号隔离 | 别人的图片 | `test_media_library.py:750` |
| media | 图片按账号隔离 | 别人的草稿引用了我的图片 | `test_media_library.py:788` |
| media | 图片按账号隔离 | 用别人的编号上传 | `test_media_upload.py:478` |
| media | 发布只能引用自己的图片 | 引用别人未公开的图片 | `test_admin_publish.py:669` |
| media | 发布只能引用自己的图片 | 引用自己的图片 | `test_admin_publish.py:692` |
| post-authoring | 写作接口只对作者开放 | 作者通过两步验证 | `test_admin_access.py:83` |
| post-authoring | 写作接口只对作者开放 | 未登录或令牌无效 | `test_admin_access.py:101` |
| post-authoring | 写作接口只对作者开放 | 已登录但无权 | `test_admin_access.py:119` |
| post-authoring | 写作接口只对作者开放 | 拒绝时不泄露内容是否存在 | `test_admin_access.py:135` |
| post-authoring | 写作接口只对作者开放 | 名单里的作者 | `test_admin_access.py:165` |
| post-authoring | 文章管理列表 | 三种状态 | `PostTable.test.tsx:82`、`write-list.spec.ts:78` |
| post-authoring | 文章管理列表 | 超过一页 | `PostTable.test.tsx:126`、`write-list.spec.ts:105` |
| post-authoring | 文章管理列表 | 只列自己的 | `test_admin_ownership.py:57` |
| post-authoring | 用过的标签只给作者 | 含草稿里的标签 | `test_admin_posts.py:315` |
| post-authoring | 用过的标签只给作者 | 列表读不到 | `Editor.test.tsx:2190`、`TagField.test.tsx:463` |
| post-authoring | 未保存内容的本机备份 | 标签页被回收后恢复 | `backup.test.ts:198`、`write-backup.spec.ts:93` |
| post-authoring | 未保存内容的本机备份 | 恢复没建过的备份而服务器已有这篇 | `Editor.test.tsx:1298` |
| post-authoring | 未保存内容的本机备份 | 保存成功后清除 | `Editor.test.tsx:922`、`backup.test.ts:230` |
| post-authoring | 未保存内容的本机备份 | 本机存储不可用 | `Editor.test.tsx:947`、`backup.test.ts:113` |
| post-authoring | 未保存内容的本机备份 | 两个标签页编辑同一篇 | `Editor.test.tsx:742`、`PostTable.test.tsx:291` |
| post-authoring | 未保存内容的本机备份 | 另一页丢弃了这一页的备份 | `backup.test.ts:525`、`write-backup.spec.ts:280` |
| post-authoring | 未保存内容的本机备份 | 丢弃前确认 | `Editor.test.tsx:898`、`PostTable.test.tsx:335` |
| post-authoring | 未保存内容的本机备份 | 恢复标签 | `Editor.test.tsx:2054`、`backup.test.ts:613` |
| post-authoring | 未保存内容的本机备份 | 恢复文章语言 | `Editor.test.tsx:2359`、`backup.test.ts:685` |
| post-authoring | 未保存内容的本机备份 | 旧的本机备份 | `Editor.test.tsx:2349`、`backup.test.ts:702` |
| post-authoring | 未保存内容的本机备份 | 问不到账号时不提示已有备份 | `Editor.test.tsx:2840` |
| post-authoring | 从列表找回本机内容 | 没创建成功就关掉的新文章 | `Editor.test.tsx:934`、`saveController.test.ts:661` |
| post-authoring | 从列表找回本机内容 | 未登录 | `PostTable.test.tsx:365`、`write-backup.spec.ts:196` |
| post-authoring | 从列表找回本机内容 | 点哪一份就只问哪一份 | `Editor.test.tsx:841` |
| post-authoring | 别人的文章按不存在处理 | 读和改别人的草稿 | `test_admin_ownership.py:168` |
| post-authoring | 别人的文章按不存在处理 | 用别人的编号新建 | `test_admin_ownership.py:80` |
| post-authoring | 标签建议只来自自己的文章 | 各看各的 | `test_admin_ownership.py:107` |
| post-authoring | 标签建议只来自自己的文章 | 还没写过 | `test_admin_ownership.py:124` |
| post-authoring | 本机备份按账号分开 | 同一台浏览器换账号 | `Editor.test.tsx:2822`、`PostTable.test.tsx:606` |
| post-authoring | 本机备份按账号分开 | 旧备份 | `backup.test.ts:747` |

### 基线自检（按 design.md 的 Baseline Compliance 表）

| 条款 | 依据 |
|---|---|
| arch §1 零新依赖 | 对 `origin/main` 的 diff 里依赖清单与锁文件没有改动 |
| arch §2 绿灯 | 上表 `make check`、`make e2e` |
| arch §3 分层 | `apps/api/app/core/` 里没有从 `app.content`、`app.media` 的导入 |
| arch §3 个人数据、登记制 | 三表有 `user_id` 与索引，写作侧查询必传归属；偏离 D1（可空）、D13（导出与删除登记放第 5 批），G1 已批准 |
| arch §3 接口与迁移 | 新接口 `GET /api/v1/admin/me`；迁移 `0011` 的升级只加列、索引、表 |
| arch §4 日志不记账号编号 | diff 里 `apps/api/app` 没有新增日志或打印语句 |
| arch §5 隔离测试连真实 PostgreSQL | `test_admin_ownership.py` 等集成测试用 testcontainers |
| arch §7 一律要求两步验证、权限在服务端 | `test_admin_access.py`；判定改写已写进 arch.md §7 |
| arch §8、§10 | 先迁移后应用；本分支没有改 `deploy/`、`.github/`；影响清单见 proposal |
| design.md §6 他人数据与 404 同页 | 跨账号测试要求与不存在编号的响应一致 |
| prod BR-1、BR-7、BR-9、BR-11 | 草稿与未发布图片的隔离测试；401 / 403 沿用；只存账号编号；额度不变（D8） |
| prod BR-8 / AC-5 | **偏离**（D13），第 6 批开门前必须完成 |
| prod §9 | 本 change 改写（D11） |
| tasks 5.1 | prod.md §2（第 21、22 行）、§5（第 84、85 行）、§9（第 134 行）与 arch.md §7（第 209 行）对照 D11 一致 |

### 未做、未验证

- 人工验收项与部署后的站长登录确认没有做，也没有代填。
- 没有用真实的线上账号或登录服务跑过；账号与令牌在测试里是构造的。
- 新上下文的 `/openspec-verify-change`、归档、推送、PR、合并都没有做。
- design Risks 里 D9 的遗留问题（`me` 失败时按记住的账号写备份）第 6 批开门前要解决。
