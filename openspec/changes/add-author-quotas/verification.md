# Verification: add-author-quotas

## Implementation Evidence

时间：2027-01-01。分支 `feature/add-author-quotas`，切自 `feature/add-post-ownership` 的 `f715630`。代码最后一个提交 `957b0c6`。

### 命令与结果

| 命令 | 结果 | 版本 |
|---|---|---|
| `lockf … make check` | 退出码 0：后端 pytest 1722 passed；Vitest 72 个文件、2585 passed；lint、类型检查、接口契约、构建、`deploy-check`（132 / 0）通过 | 排队时 HEAD 是 `5a16af2`，排队期间提交了 `957b0c6`（只改一行 e2e 断言） |
| `lockf … make e2e`（第一次） | 586 passed、10 skipped、**1 failed**：`write-list.spec.ts` 「超过一页」第 2 页应是「第 1 篇」，实为「第 6 篇」 | 同上 |
| `lockf … make e2e E2E_ARGS="e2e/write-list.spec.ts e2e/write-quota.spec.ts --repeat-each=3"` | 30 passed | `957b0c6` |
| `lockf … make e2e`（第二次，整套） | 退出码 0：587 passed、10 skipped | `957b0c6` |

第一次的失败：该用例与站长的列表查询、站长新建路径本批都没有改；列表按 `updated_at`（数据库时钟）倒序，推测是高负载下虚拟机时钟回调造成乱序，**未证实**。

### RED → GREEN

| Task | RED | GREEN |
|---|---|---|
| 1 图片限额 | 后端 13 failed（甲第 21 张返回 201 等）；Web 7 failed | 后端 1704 passed；Vitest 2521 passed |
| 2 草稿上限 | 后端 3 failed（99 篇时并发两个都 201 等）；Web 7 failed | 后端 1709 passed；相关 Vitest 1826 passed |
| 3 发布上限 | 后端 5 failed（第六篇返回 200 等）；Web 5 failed | 任务评审方整套后端 1715 passed；Vitest 2539 passed |
| 4 额度接口与卡片 | 后端 6 failed（接口 404）；`QuotaCard` 不存在 | 相关 pytest 123 passed；Vitest 2088 passed；`write-quota` e2e 3 passed |
| 最终评审修复 | 「怎么腾出」的用例先失败；5 条补测覆盖已有行为，写完即过 | Vitest 2585 passed；相关 pytest 124 passed |

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 上传上限 / 当天用完 | `test_上传上限__当天用完时并发两个只成一个` |
| 上传上限 / 总量满了 | `test_上传上限__总量满了返回409并说明已用量` |
| 上传上限 / 受邀作者的上限 | `test_上传上限__受邀作者的上限` |
| 上传上限 / 受邀作者总量 | `test_上传上限__受邀作者总量` |
| 上传上限 / 全站满了 | `test_上传上限__全站满了`、`__全站仍计删除不到30天的`、`__全站差一张时两个账号并发只成一个` |
| 图片页只显示自己的用量 / 各看各的、代存计入站长 | `test_图片页只显示自己的用量__各看各的`、`__代存计入站长` |
| 用量上限与半途失败 / 当天额度不够 | `test_用量上限_当天额度不够` |
| 用量上限与半途失败 / 中途存储不可用 | `test_agent_drafts.py` 原有用例（本批未改行为） |
| 用量上限与半途失败 / 全站满了 | `test_用量上限与半途失败__全站满了` |
| 草稿数量上限 / 到达上限 | `test_草稿数量上限__到达上限`、`__到达上限时并发新建只成一篇`；`saveController.test.ts`「草稿数量上限 / …」 |
| 草稿数量上限 / 删一篇后与站长 | `test_草稿数量上限__删一篇后与站长` |
| 每日发布上限 / 第六篇 | `test_每日发布上限__第六篇`、`__零点前后` |
| 每日发布上限 / 更新不计数与并发 | `test_每日发布上限__更新不计数与并发` |
| 写作页显示我的额度 / 显示与提示 | `QuotaCard.test.tsx`、`PostTable.test.tsx`、`test_写作页显示我的额度__*`、`write-quota.spec.ts` |
| 写作页显示我的额度 / 额度读取失败 | `QuotaCard.test.tsx`、`PostTable.test.tsx`、`write-quota.spec.ts` |

「到达上限」场景里「重新打开 /write 能从本机内容找回」只验证到本机备份存在；列出备份靠现有的 `PostTable` 逻辑，没有针对本场景另写用例。

### 基线自检

| 条款 | 依据 |
|---|---|
| arch §2 绿灯 | 上表 `make check` |
| arch §3 分层、用量经 core | 限额在 `core/quota/limits.py`，SQL 只在 repositories；任务评审与最终评审核对过 |
| arch §3 个人数据 | 按账号的查询带归属；全站合计只返回总数；无新表、无迁移 |
| arch §3 接口契约 | `make check` 内 `api-contract` 通过；只新增接口与错误码 |
| arch §4 日志 | 未新增应用日志 |
| arch §5 连真实 PostgreSQL | 并发与隔离用例均为集成测试；额度接口已进 `ISOLATION_CASES` |
| docs/baseline/design.md §2.1、§5–§9 | 令牌契约测试通过；文字加 `<progress>`；`write-quota` e2e 查了 320px 与浅深色 axe；中英两套 |
| prod AC-4 / BR-11 | 每项超限有提示；当天类写恢复时间，总量类写怎么腾出 |

偏离与说明：额度读取超过 1 秒时没有骨架屏（`docs/baseline/design.md` §6「加载」），卡片只显示标题（D22），请 verify 与主人确认是否接受。

### 规划与代码评审

规划评审见 design.md「规划评审」。四个 Task 各过一次任务评审（均 Approved）；全分支最终评审结论「改后可合」，无 Critical、代码无 Important；修复后做了一次限定复审，查出一处 e2e 整串断言未跟着改，已在 `957b0c6` 修。

### 没有验证

- 生产环境与真实 S3：没有部署，没有运行任何改 AWS 的命令。
- 部署后站长图片页用量与之前一致（tasks.md Workflow follow-up）。
- 依赖分支在 `f715630` 之后的提交（并入含 `add-post-views` 的 main、迁移改号）没有合进本分支，也没有一起测。

## OpenSpec Verify

时间：2027-01-01。commit `a3656c1`。新上下文只读子代理，按 openspec-verify-change 步骤执行，未改文件。

结论：**CRITICAL 0，WARNING 2，SUGGESTION 2。**

| 条目 | 内容 | 处理 |
|---|---|---|
| W1 | 全量检查跑在 `957b0c6`，并入第 1 批新提交与 main 之后未重跑 | 由 PR #30 在合并后的代码上跑 GitHub 全部检查 |
| W2 | `replace_drafts` 不取账号锁、不查草稿上限 | 不改：只有代存通道调用，固定是站长，站长不限草稿 |
| S1 | 后端 `size_text` 对不足 1 MB 写「0 MB」，与 D25 不一致 | 不改：只用在总量接近上限的错误里，走不到 |
| S2 | 近限提示共用一个 `role="status"` 容器，D24 写「每项一条」 | 不改：读屏效果相同 |

两次合并的语义核对：迁移链 0010 → 0011（浏览量）→ 0012（归属）正确；额度查询沿用 `owned_by`；未见冲突。

另：e2e 第一次的 `write-list` 失败原因未证实。

## Baseline Compliance

同一次复查（commit `a3656c1`）。

| 基线条款 | 结论 |
|---|---|
| arch §2 全量检查 | 合并前代码通过；合并后以 PR #30 的 GitHub 检查为准 |
| arch §3 依赖方向、SQL 位置、用量经 core | 合规 |
| arch §3 个人数据按账号限定 | 合规（全站合计只返回总数） |
| arch §3 接口约定 | 合规（problem+json） |
| arch §5 连真实 PostgreSQL，含并发与隔离 | 合规 |
| design §5 用量显示、§6 超限与八成 | 合规 |
| design §6 加载超过 1 秒出骨架屏 | **偏离**（D22）。按主人 2027-01-01 过夜授权，协调者决定：接受 |
| design §7 无障碍 | 320px 与浅深色 axe 通过 |
| prod BR-11、AC-1、AC-2、AC-4、AC-6 | 合规 |

## Human Acceptance

未做。
