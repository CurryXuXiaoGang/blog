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

## OpenSpec Verify

时间 2026-12-31 19:21；被测提交 `d03e5a84ab4f6231d02ab3b8afdfedafb049d648`；**新上下文**（复查会话没有参与规划与实施，没有采信上文自述）。`openspec validate add-post-ownership --strict` 通过。

| 维度 | 结果 |
|---|---|
| Completeness | 12/12 任务已勾选；13 条 ADDED / MODIFIED 需求都找到实现 |
| Correctness | 41 个场景：归属与隔离类按代码核对、抽读测试断言；其余沿用上文对应表，未逐条读测试。本机备份有两处边界问题（W1、W2） |
| Coherence | D1–D17 与代码一致；D17 晚于 G1（W1） |

### 本次自己跑的命令

| 命令 | 结果 |
|---|---|
| `make check`（排队锁，colima） | 退出 0：后端 1632 passed；Web 67 文件、2411 passed；mypy 147 文件无问题；deploy-check 131 通过 / 0 失败；actionlint 未安装，跳过 |
| `make e2e`（同上） | **退出 2：564 passed，1 failed，10 skipped**。失败用例 `write-backup.spec.ts:93`「标签页被回收后恢复」，原因见 W1 |
| 原用例重复 5 次 + 临时时序用例 2 组各 5 次 | 第一次 15 个全挂在种子清理（库里出现本分支与 main 都没有的 `post_view_counts` 表，推断是别的会话同时用了 compose 项目 `curryxu-e2e`），不算数；重跑 15 passed |
| 临时 Vitest 2 个用例 | 2 passed，复现 W2；被拒绝的账号不写备份 |
| `.sdd/scripts/check.sh` | 34 passed，0 failed |
| PR #26 在 `d03e5a8` 上的 CI | check、e2e、make-check、security 均 pass |

临时用例已删除，没有提交。

### CRITICAL

无。

### WARNING

| 编号 | 内容 | 处理结论 |
|---|---|---|
| W1 | **新文章页可能丢掉没保存的内容。** 浏览器从没记住过账号时，账号请求返回前就断网，这页一份备份都不写，只提示「本机备份不可用」，关掉标签页内容就没了（`apps/web/src/features/post-authoring/backup.ts:116`、`Editor.tsx:262`）。实测：账号请求延迟 2 秒时 5/5 没有备份；先问到账号再断网时 5/5 有备份。e2e `write-backup.spec.ts:93` 因此偶发失败。这是 design D17 ② 的做法，D17（`cf94ce4`）与规格里的例外条款（`c318e9d`）都写在 G1 批准（`66d48f0`）之后，批准记录里没有 | 只报告。要主人确认 D17 接受还是改；用例的时序也要改稳 |
| W2 | **账号请求失败时，别人写的内容会记到上一个账号名下**（`backup.ts:118`）。实测：记住的是甲，乙在账号请求失败时写的备份，甲回来后列得出。与规格「备份 MUST 只向写下它的账号显示和恢复」不符（同一规格另一条又允许这样写）。当前线上只有站长能保存 | 只报告。design Risks 已记为第 6 批开门前必须解决，改法要主人定 |
| W3 | **PR 与 `origin/main` 冲突**（PR #23 已合并）：`git merge-tree` 报 `apps/web/src/lib/api-client/index.ts`、`sdk.gen.ts` 冲突。上面的结果都是合并前的代码 | 只报告。合并 main 后用 `make api-client` 重新生成，重跑 `make check`、`make e2e` |

### SUGGESTION

| 编号 | 内容 | 处理结论 |
|---|---|---|
| S1 | 同一浏览器换账号后，原账号开着的旧页面保存已有文章会得 404，被当成「在别处删除了」（`saveController.ts:546`、`:787`）；点另存会在新账号名下建稿。只读代码得出，没有实测 | 留到第 6 批前，与 design Risks 的换账号一条一起处理 |
| S2 | `backupScope` 是账号编号的无盐 SHA-256 前 16 位（`apps/api/app/content/admin_router.py:50`），编号是最多 20 位数字，位数短时可以穷举反推；D9 想达到的「编号不进浏览器存储」打了折扣 | 可改为带服务端密钥的摘要；第 6 批前决定 |
| S3 | `update_post`、`set_current_slug` 等写函数不带归属参数，靠事先的 `_lock` 保证（`admin_service.py:311`–`:345`）；现有调用路径都先锁过。arch §3 要求读写方法接收并校验 `user_id` | 记录 |
| S4 | main 新合入的订阅源把每篇文章的作者写死为 `curry`（`apps/api/app/content/feeds/service.py` 的 `author_of`） | 第 2 批处理，补进 design R11 |
| S5 | 从名单移除的作者：已发布内容继续公开，站长在页面上下架不了；其图片占全站额度，用量数字各作者可见（D8） | 第 3、4 批范围，第 6 批前完成 |

### 安全复查结论

下列路径没有发现能读到、改到或重新公开他人草稿和图片的情况：文章列表、标签建议、读取、新建撞编号、保存、发布、下线、放弃、删除；图片列表、引用文章、上传撞编号、读取（含回收区）、删除、恢复；公开读图（要求引用它的已发布文章与图片同一归属，含完整地址与不带后缀的写法）；代存草稿与收件（固定站长，别人占用的编号只判断「已占」）。名单每次请求都查，移除即时 403；没配置站长时全部 403，公开读取照常；名单查询失败不放行。本批没有「停用」状态，只有从名单删行。写作页本机备份按账号分键，问到账号前不列出；例外是 W2。

**结论**：没有 CRITICAL；3 个 WARNING、5 个 SUGGESTION。归档前要处理 W3，W1、W2 要主人表态。

## Baseline Compliance

同一次复查，提交 `d03e5a8`。

| 条款 | 核对 | 结果 |
|---|---|---|
| arch §1 依赖 | 对 `origin/main` 的 diff 里没有依赖清单、锁文件改动 | 符合 |
| arch §2 绿灯 | `make check` 退出 0 | 符合（e2e 不在绿灯定义内，本次有 1 个失败，见 W1） |
| arch §3 分层 | `core` 里没有导入 `app.content`、`app.tools`；SQL 只在 repositories | 符合 |
| arch §3 个人数据 | 三表有 `user_id` 和索引；写作侧查询必传归属 | 偏离 D1（可空）已批准；写函数见 S3 |
| arch §3 登记制、BR-8 | `authors` 与归属列没有接导出、注销 | 偏离 D13，已批准；第 6 批开门前必须完成 |
| arch §3 接口与迁移 | 新接口在 `/api/v1/admin/`；迁移 `0011` 只加列、索引、表 | 符合 |
| arch §4 编码 | lint、mypy strict、tsc 随 `make check` 通过；diff 里没有新增日志 | 符合 |
| arch §5 测试 | 隔离测试连真实 PostgreSQL；写作路由逐条有跨账号用例 | 符合；e2e 有一个时序不稳的用例（W1） |
| arch §7 | 作者判定与改写后的条文一致，两步验证在服务端校验 | 符合 |
| docs/baseline/design.md | 没有新增界面元素；别人的内容与不存在同样处理（§6） | 符合 |
| prod BR-1、BR-7、BR-9、BR-11 | 见上面安全复查；浏览器里只存账号编号的摘要（S2）；额度不变（D8） | 符合 |
| prod §2、§5、§9 | 与 D11 一致 | 符合 |

没有核对：线上账号与登录服务、部署后的行为、Human Acceptance（不代填）。本机没有 gitleaks，本次没有做本地密钥扫描。

推送前补记：复查时本机没有 gitleaks，下载运行它被权限检查拦下，没有执行。推送前改为对尚未推送的记录提交做人工通读和常见密钥格式的正则匹配（无发现），并核对提交邮箱全是 noreply；这不等同于 gitleaks 扫描，完整扫描以推送后 CI 的 `security` 作业为准。

## 复查后的修复（W1、W2、W3）

2026-12-31，由实施会话修复，**尚未复核**。代码提交 `ebb6639`（含 `bb8f79d` 的修复，并已合入 `origin/main` `5f38ed0`）。

| 编号 | 处理 |
|---|---|
| W1、W2 | 账号没确认时写「未认领」备份，不记到任何账号名下，问到后转过去；不再记住上次的账号。做法为协调者决定（选项 A），待主人确认，见 design D17 |
| W3 | 合并 main 两次，接口客户端用 `make api-client` 重新生成，`make api-contract` 通过 |

- 先失败后实现：改用例后 14 个 Vitest 用例失败；账号被拒绝后保留未认领备份的用例单独先失败过一次。新增的 e2e 用例「账号问到前就断网关掉，内容仍能找回」只在实现之后跑过，没有在旧代码上跑出失败。
- `make check` 退出 0：后端 1693 passed，Web 2512 passed，deploy-check 132 通过 / 0 失败。
- `make e2e` 退出 0：584 passed，10 skipped。


## 修复复核（W1、W2）

时间 2026-12-31（约 21:15–22:00）；被测提交 `f71563015b82150392c47f5199b62b382499ac6b`；**新上下文**（复核会话没有参与实现，未采信上文自述）。没有改实现代码。

### 逐项结果

| 项 | 结果 | 证据 |
|---|---|---|
| 1 W1：账号问到前断网，内容不丢 | 通过 | 下面的端到端对照；`backup.ts` 在账号未到时写 `cx-write:backup-unclaimed:` |
| 2 W2：账号请求失败时不记到上一个账号名下 | 通过（另见 S1） | 代码里不再读写 `cx-write:scope`；Vitest「账号没确认（network / pending）」「新文章：写了之后问账号失败」随 `make check` 通过 |
| 3 未认领备份只给确认了身份的作者，可恢复或丢弃 | 列表符合；原编辑地址有一处不符合（W4） | `listBackups` 在账号未确认时返回空；列表与编辑页用例通过 |
| 4 没有引入丢内容或串号 | 没有发现串号或内容从浏览器里消失；发现 W4 | 临时 Vitest：认领时写入失败则未认领那份留着；另一页删掉未认领键后本页补写回来；从列表链接仍能恢复真内容。账号被拒绝、迟到、旧格式备份由现有用例覆盖 |
| 5 与 main 的合并 | 通过 | `git show --remerge-diff f94f192 ebb6639`：冲突只在生成的 `api-client/index.ts`、`sdk.gen.ts`；`git diff 5f38ed0 f715630` 只有本 change 的文件；`make check`（含 api-contract）退出 0 |
| 6 新端到端用例修复前失败、修复后通过 | 通过 | `git archive f94f192`（修复前）配 `f715630` 的 `write-backup.spec.ts`：1 failed，页面是空白新文章，没有「账号没确认时写下的」。`f715630`：该用例 5/5、原偶发失败的「标签页被回收后恢复」5/5 通过 |
| 6 附：新 Vitest 用例 | 通过 | 修复前源码配 `f715630` 的三个测试文件：15 failed / 319 passed |

### 本次自己跑的命令

都经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock` 排队。

| 命令 | 结果 |
|---|---|
| `make check` | 退出 0：后端 1693 passed；Web 71 文件、2512 passed；mypy 155 文件无问题；deploy-check 132 通过 / 0 失败 |
| `make e2e` | **退出 2：583 passed，1 failed，10 skipped**。失败的是 `write-access.spec.ts:153`「续期后仍 401」，见 W5 |
| 临时端到端用例：`me` 的 401 延迟 2 秒，重复 3 次 | 3 次续期次数都是 2（期望 1） |
| 临时端到端用例：W4，重复 5 次 | 5 次都失败（复现） |
| 临时 Vitest（W4 与边界情况） | 复现 W4；边界情况见第 4 项 |
| `gh pr checks 26`（`f715630`） | check、make-check、e2e、security 均 pass |

临时用例与临时目录已删除，没有提交。

### CRITICAL

无。

### WARNING

| 编号 | 内容 | 处理结论 |
|---|---|---|
| W4 | **文章已在别处删除、本机只有未认领备份时，会多写一份空白备份盖住它。** 修复新增了「先问、不自动套用」的分支（`Editor.tsx:213`），此时页面内容是空白，但删除状态下一直算「未保存」。还没选择就转后台、刷新或离开，`keeper.write()` 就在当前账号名下写一份空白备份（`backup.ts:233`）。再次打开原编辑地址时它最新、又不是未认领，被自动套用：页面空白，「账号没确认时写下的」不再提示。丢弃唯一的未认领备份后转后台，同样会留下空白备份。真内容没有丢：仍在浏览器里，`/write` 列表的链接能找回；列表里同时多一条「无标题」。与 D17、规格「未认领的备份 MUST 向之后确认了身份的作者显示（/write 列表与原编辑地址）」不符 | 只记录。建议：还在等作者选择、或删除状态下内容全空时不写备份，并补一个用例 |
| W5 | **`/write` 列表页可能续期两次，端到端用例偶发失败。** 列表页并发请求 `me` 和列表（`PostTable.tsx:140`，本 change 引入，不是这次修复引入的），续期只在进行中时合并（`apps/web/src/lib/login.ts:12`）；一个 401 在另一个续期完成后才到，就会再续期一次。本机 1 次全量里失败 1 次，CI 在同一提交上通过。用户可见影响只是多一个续期请求 | 只记录。要么接受并放宽用例，要么让两个请求共用一次续期结果 |

### SUGGESTION

| 编号 | 内容 | 处理结论 |
|---|---|---|
| S1 | 甲开着的旧页面，换乙登录后在里面继续写且存不上时，备份仍记在甲名下（页面载入时已确认为甲）。design Risks 的换账号一条只写了「自动保存会用新账号发出」。只读代码得出 | 第 6 批开门前与该条一起处理，并补进 Risks |
| S2 | 删除状态下本账号的备份比未认领的新时，自动套用自己的那份，这次载入不提示未认领的那份（`Editor.tsx:213`），它只在列表里。只读代码得出 | 可随 W4 一起改 |

### 基线对照

| 条款 | 结果 |
|---|---|
| arch §1 依赖 | 符合：与 main 的差异里没有依赖清单、锁文件 |
| arch §2 绿灯 | 符合：`make check` 退出 0。e2e 不在绿灯定义内，本次有 1 个失败（W5） |
| arch §3 分层、个人数据；§7 | 与上次复查一致；这次修复只改前端。D1、D13 的偏离仍在 |
| arch §4、§5 | lint、tsc 随 `make check` 通过；W4 的情形没有用例 |
| docs/baseline/design.md | 新增一行提示文字，中英文都有，沿用现有样式 |
| prod BR-9 | 未认领备份只含内容，不含账号信息 |

**结论**：原 W1、W2 已修复，合并没有改坏别处；没有 CRITICAL。新发现 W4（修复引入，建议归档前改）与 W5。D17 的做法仍待主人确认。没有做 Human Acceptance、线上账号与部署后验证。

## 合并前独立复查（bda6b51 之后）

时间 2027-01-01 01:28（系统时钟）；被测提交 `9be4e737edc10b1ddaf6f744f5d423099e0f64ec`；**新上下文**（没有参与实现，未采信实现方自述）。没有改实现代码。范围：W4、W5 的修复，合并 `origin/main`（`df78feb`，含 PR #28），规格与代码的一致性。

### 结果

| 项 | 结果 | 依据 |
|---|---|---|
| W4 空白备份 | 已修复，没有发现新的丢内容或串号 | 修复前源码配现在的用例：2 个 W4 用例失败；现在通过。临时用例 3 个通过：已删除且空白时后台、离开、关闭都不写；未删除而清空仍写；已删除页写后删光保留上一份（D18） |
| W5 续期两次 | 已修复；串号无关（续期结果不带账号内容） | 修复前源码配现在的用例：3 个续期用例失败；现在通过。续期之后才发出的请求照常续期有用例。唯一调用方是 `admin-api.ts:136`。边界见 S1 |
| 迁移 0012 | 通过 | `test_migrations.py`：单一头、从 0011 升级、旧行归属为空、回滚到 0011、再升级 |
| main 新增接口的归属隔离 | 没有发现能看到或改到别人内容的路径 | 阅读量两个接口只认已发布文章、默认关闭；搜索、相关文章、订阅源、sitemap 不读工作稿与图片表，响应不含归属列；注销通知接收只认登录服务签名，清理列表为空。写作列表不带阅读量 |
| 合并冲突处理 | 通过 | `git show --remerge-diff 9be4e73`：冲突只在生成的接口客户端，两边的符号都在；手工改动只有迁移改号、对应用例、D20 |
| 主规格会不会被 MODIFIED 覆盖 | 不会 | post-authoring、media 的每条 MODIFIED 与当前主规格逐行比较，只有本 change 要加改的行，没有删掉别的 change 归档进来的内容；其他在途 change 不改这两个能力和 agent-drafts |

### 本次自己跑的命令

都经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock` 排队。

| 命令 | 结果 |
|---|---|
| pytest：admin_ownership、admin_access、migrations、media_library、media_upload、admin_publish、agent_drafts 及阅读量、账号事件相关文件 | 360 passed |
| vitest：`features/post-authoring`、`lib/admin-api.test.ts`（含 3 个临时用例） | 30 文件、1816 passed |
| vitest：临时目录里用 `bda6b51` 的 `backup.ts`、`admin-api.ts`、`login.ts` 跑 `admin-api.test.ts`、`Editor.test.tsx` | 预期失败：5 failed / 261 passed |
| `openspec validate add-post-ownership --strict` | 通过 |
| `gh pr checks 26`（`9be4e73`） | check、make-check、e2e、security 均 pass；PR 为草稿、可合并 |

临时用例与临时目录已删除。没有重跑全量 `make check`、本机 `make e2e`。

### CRITICAL

| 编号 | 内容 | 处理结论 |
|---|---|---|
| C1 | **与主规格 integration-curryxu 冲突，本 change 没有对应增量。** 「登录凭据与账号编号不外泄」写着账号编号 MUST NOT 出现在博客的**数据库**（`openspec/specs/integration-curryxu/spec.md:139`）；本 change 把受邀作者的编号存进 `posts`、`post_working_copies`、`media`、`authors`。现有用例 `test_credential_privacy.py:126` 只用站长（存空值）和被拒绝的账号，所以仍通过。线上现在没有往名单加人的入口，实际没有编号入库；问题在规格，归档后主规格会与实现矛盾 | 只记录。归档前给本 change 加 integration-curryxu 的 MODIFIED：例外限于内容归属列与作者名单里受邀作者的编号（日志、错误响应、仓库、流水线仍禁止），并看一下同能力「博客数据库不保存账号数据」的措辞。在途的 `add-post-reactions` 也 MODIFIED 这两条（基于现在的原文，例外只写了读者数据），后归档的会覆盖先归档的，两边要对齐文字 |

### WARNING

| 编号 | 内容 | 处理结论 |
|---|---|---|
| W1 | D17（账号未知时记「未认领」备份，确认了身份的任何作者可见）仍标着「协调者决定，待主人确认」 | 归档或合并前请主人表态 |
| W2 | 本文件没有记录 W4、W5 的修复和合并 main 之后的全量结果。任务书称 `make check`（1736 + 2535）、`make e2e`（593 过、10 跳过）通过，本次没有重跑，不作为本次证据 | 由实现方按实际输出补记；本次可核实的是上表的 CI 结果 |

### SUGGESTION

| 编号 | 内容 | 处理结论 |
|---|---|---|
| S1 | `login.ts:20`：请求在某次续期完成前发出、却拖过一个访问令牌有效期才回 401 时，会沿用旧结果、不再续期，重发后报 `still_unauthenticated`。需要单个请求挂很久，下一次请求即恢复。只读代码得出 | 可接受 |
| S2 | design 的 Context 仍写「博客收不到注销事件」。main 已有接收接口和登记点 `app.state.account_cleanups`；D13 的延后仍成立（名单无法加人），但现在收到受邀作者的注销通知会回 204 而什么也不清 | 第 6 批开门前随第 5 批登记；顺手改 Context |
| S3 | 订阅源仍把每篇作者写成 `curry`（`feeds/service.py:62`）；上次复查说补进 design R11，没有看到 | 第 2 批处理 |
| S4 | 上次的 S1（换账号后旧页面）、S2（`backupScope` 无密钥摘要）、S3（写函数不带归属参数）和修复复核的 S2（已删除文章上自己的备份较新时不提示未认领那份，`Editor.tsx:213`）仍在 | 维持原处理 |

### 结论

W4、W5 已修好，合并没有发现问题；**1 个 CRITICAL（C1，规格缺增量，归档前必须补）**，2 个 WARNING。没有做 Human Acceptance、线上账号与部署后验证。

## Baseline Compliance

同一次复查，提交 `9be4e73`。

| 条款 | 结果 |
|---|---|
| arch §1 依赖 | 符合：与 `origin/main` 的差异里没有依赖清单、锁文件、`deploy/`、`.github/` |
| arch §2 绿灯 | 以 CI 的 make-check 通过为据；本次只跑了定向测试 |
| arch §3 分层、接口与迁移 | 符合：迁移只加列、索引、表，接在 0011 后 |
| arch §3 个人数据、登记制 | 偏离 D1（可空）、D13（登记延后），已批准；见 S2 |
| arch §4、§5 | 这次改动没有新增日志；隔离测试连真实 PostgreSQL；lint、类型检查以 CI 为据 |
| arch §7 | 符合：作者判定与两步验证在服务端 |
| docs/baseline/design.md §6 | 符合：别人的内容与不存在同样处理；这次改动没有新增界面元素 |
| prod BR-1、BR-7、BR-9 | 本次核对范围内符合；账号编号入库与主规格措辞的冲突见 C1 |

## 合并前修复：W4、W5、C1 与「确认身份后才能写」

2026-12-31 至 2027-01-01，实施会话记录。被测提交 `7719dcec`（已含 `origin/main` 的 `4bc7a93e`，含 PR #28、#29）。**下面的 D17 改动和 C1 尚未复核。**

| 项 | 处理 |
|---|---|
| W4、W5 | `cf49f90`、`88a2965`；经合并前独立复查确认已修好 |
| 迁移号 | 与阅读量的 `0011` 相撞，改为 `0012`（D20） |
| C1 | 补 `integration-curryxu` 增量与用例 `test_受邀作者的编号只在归属与名单里`（D21） |
| 复查 W1（D17 待主人确认） | 主人 2026-12-31 的答复是「没登录的话应该不让写的啊？」（待办 114 e3765，经协调者核对）。`1c492e3f`：问到账号后才给输入框，「未认领」备份与记住账号的做法删掉 |

- 先失败后实现：W4、W5 的 5 个单元用例和 2 个 e2e 用例在改前失败；「确认身份后才能写」的 14 个 Vitest 用例在改前失败。新的 e2e 用例「问到账号前没有输入框，问不到时可重试」只在实现之后跑过。
- `make check` 退出 0：后端 1737 passed；Web 2520 passed；deploy-check 132 通过 / 0 失败。
- `make e2e` 退出 0：592 passed，10 skipped。


## 复查：C1 增量与「确认身份后才能写」（D17）

时间 2027-01-01 04:20（系统时钟）；被测提交 `3431c5ad`（`origin/main` `4bc7a93e` 已全部合入）；**新上下文**（没有参与实现，未采信实现方自述）。没有改实现代码。范围：`3874ce9`（C1）、`1c492e3`、`7719dce`（D17）。

### 结果

| 项 | 结果 | 依据 |
|---|---|---|
| C1 主规格增量 | 已补，成立 | 两条 MODIFIED 保留了主规格原有场景，只放开「内容归属与作者名单里的受邀作者编号」，并写明站长编号不入库；新用例扫 public schema 全部表，断言含该编号的列恰为 `authors`、`posts`、`post_working_copies` 的 `user_id`，日志与响应里没有编号和令牌。`media.user_id` 属内容归属，该场景不传图片。`openspec validate add-post-ownership --strict` 通过 |
| D17 问到账号前不给输入框，超 1 秒「正在读取」 | 通过 | `Editor.tsx` 的 `start`、`open` 都先过 `confirmed` 才建控制器和备份；Vitest 与 e2e 有用例 |
| `me` 拒绝、问不到、404 | 通过 | 拒绝显示现有身份提示；网络、503、其他错误显示「暂时无法确认身份」和重试，无输入框、不写备份、不看以前记住的账号；404 按站长。`listBackups` 账号未知时返回空 |
| 确认后断网、登录过期不丢内容 | 通过 | 备份归属在建备份器时固定（`backup.ts` 的 `own`）；断网、回收页面、续期与登录链接的现有 Vitest 和 e2e 随全量通过 |
| 删除干净 | 通过 | 实现代码里没有 `unclaimed`、`cx-write:scope`、`rescope`、`isRefusal`、`unclaimedBackup`；剩下的是测试里「忽略旧键」的构造和 plan.md 里标明已取代的历史步骤 |
| 回归：打开已有文章、本机恢复、按账号隔离 | 没有发现 | 全量 `make check`、`make e2e` |
| 新用例确实抓得到旧行为 | 是（单元层） | 临时目录里用 `3874ce9` 的实现配现在的 `Editor.test.tsx`、`PostTable.test.tsx`：14 failed / 234 passed；已删除临时目录。新 e2e 用例没有在旧代码上跑 |
| 主规格有没有与 D17 冲突的条款 | 没有发现 | 查了 post-authoring 的新建与载入、备份、保存，integration-curryxu 的身份提示与续期各条 |

### 本次自己跑的命令

全量两条经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock` 排队。

| 命令 | 结果 |
|---|---|
| `make check` | 退出 0：后端 1737 passed；Web 72 文件、2520 passed；mypy 166 文件无问题；deploy-check 132 通过 / 0 失败；actionlint 未安装，跳过 |
| `make e2e` | 退出 0：592 passed，10 skipped |
| `.sdd/scripts/check.sh` | 37 passed，0 failed |
| `gh pr checks 26`（`3431c5ad`） | check、make-check、e2e、security 均 pass；PR 为草稿、可合并 |

### CRITICAL

无。

### WARNING

| 编号 | 内容 | 处理结论 |
|---|---|---|
| W1 | 在途的 `add-post-reactions` 也 MODIFIED「博客数据库不保存账号数据」「登录凭据与账号编号不外泄」，它的文字没有受邀作者这一例外（只许读者数据）。它在本 change 之后归档会把这次放开的内容覆盖掉，主规格又与实现矛盾。上次复查 C1 里提过「两边要对齐」，尚未对齐 | 只记录。不挡本 PR；`add-post-reactions` 实施或归档前把它的两条增量改成包含本例外 |

### SUGGESTION

| 编号 | 内容 | 处理结论 |
|---|---|---|
| S1 | 「确认账号前不能写」「问不到账号」「已删除的文章不写空白备份」三个场景放在「本机备份按账号分开」下，对应条文在「未保存内容的本机备份」里（后一个场景两条都没写到），归档后读起来错位 | 可在归档前挪到对应需求 |
| S2 | design 的 Test Strategy 表没有列 D17、D21 的新场景 | 可补 |
| S3 | `/write` 列表读出但 `me` 失败时，本机备份整块不显示，也没有说明；内容仍在浏览器里，刷新后问到即列出 | 可接受 |

以前各次的 SUGGESTION 仍按原处理。D17 所引主人原话（待办 114）本次无法独立核对，按 design.md 的记录。没有做 Human Acceptance、线上账号与部署后验证。

### Baseline Compliance

| 条款 | 结果 |
|---|---|
| arch §1 依赖 | 符合：与 `origin/main` 的差异里没有依赖清单、锁文件、`deploy/`、`.github/` |
| arch §2 绿灯 | 符合：`make check` 退出 0 |
| arch §3 个人数据、登记制 | 偏离 D1（可空）、D13（登记延后），已批准 |
| arch §4、§5 | lint、类型检查随 `make check` 通过；这三个提交没有新增日志；隐私用例连真实 PostgreSQL |
| arch §7 | 符合：权限仍在服务端判定，页面的门只决定给不给输入框 |
| docs/baseline/design.md §6 | 符合：超 1 秒显示「正在读取」，身份提示沿用现有样式与文案，去掉一行提示，没有新增界面元素 |
| prod BR-1、BR-7、BR-9 | 本次范围内符合 |

## 归档

2027-01-01。依据：主人 2027-01-01 过夜授权，协调者决定归档；复查（`d0a1fdb7`）CRITICAL 0；curryxu主页 政策核对通过（协调者转达）。

- **人工验收（Human Acceptance）与部署后的站长登录确认：未做，没有代填。**
- D12：post-authoring 主规格的 Purpose 仍写「唯一的作者」，按批准记录不动。
- 复查 S1（三个场景归错需求）：归档时已挪到「未保存内容的本机备份」。
- 复查 W1：归档后 `check.sh` 报 `add-post-reactions` 的增量漏掉新场景。协调者决定在本 PR 只改那个增量文件（补上受邀作者的例外与场景），改后 `check.sh` 38 passed、0 failed。该 change 的实施分支合 main 时需保留这几句。
- 归档后没有改代码（`d0a1fdb7` 之后只有 openspec/ 下的文档），没有重跑全量测试，以 PR 的 CI 为据。
