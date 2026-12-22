# Verification: add-account-deletion

## Implementation Evidence

记录时间：2026-12-22 12:2x（+08:00）｜实现代码所在 commit：`c157ff8`（`c157ff82522f6b79ab629c3a9a2af03292a830a5`，`fix(web): clear the delete account failure alert when the panel is reopened`）｜基线修订：`1a8c987`（`git diff --quiet 1a8c987 HEAD -- docs/baseline docs/sdd/sdd-standard.md` 在 apply 开始时退出码 0，基线未漂移）。本节随 `docs(spec): record implementation evidence for add-account-deletion` 提交，证据所指的代码以 `c157ff8` 为准。

### 命令与结果（均在 `c157ff8` 上，仓库根目录，worktree `.worktrees/add-account-deletion`）

| 命令 | 退出码 | 结果摘要 |
|---|---|---|
| `make check` | 0 | `api-contract` PASSED；`ruff check` 与 `ruff format --check`（48 files）通过；`eslint .` 无输出（0 warning）；`prettier --check .` 通过；`mypy .` 48 个源文件无问题；`tsc --noEmit` 通过；后端 `pytest` 77 passed；前端 `vitest run` 53 个文件、457 个用例全部通过；`next build` 成功，路由表里 `/` 仍是 `○`（静态），`/account` 是 `ƒ`；`docker build -t curryxu-api:local apps/api` 成功 |
| `make e2e` | 0 | Playwright 140 passed（57.9 s），含新增的注销用例与全部既有用例；日志里只有 `account_delete_succeeded` 与 `account_delete_failed {status, kind}`，没有令牌 |
| `openspec validate add-account-deletion --strict` | 0 | `Change 'add-account-deletion' is valid` |
| `.sdd/scripts/check.sh` | 0 | schema 校验通过；`validate --all --strict` 4 passed；`validate --archived` 5 passed |
| `pnpm --dir apps/web exec eslint .` | 0 | 无输出，0 warning、0 error |

过程中的环境事项：新 worktree 首次 `vitest run` 里 `src/lint-rules.test.ts` 因 ESLint 冷启动超时一次（40 s），单独重跑 6/6 通过（6.5 s），之后全量均通过；Colima 在网络中断期间停止，已执行 `colima start`。

### 提交与评审

| Task | 提交 | 评审 |
|---|---|---|
| 1 客户端 `deleteAccount` | `7efbf0c` | 通过 |
| 2 测试替身注销接口与 `delayNext` | `b05ed31` | 通过 |
| 3 `deleteAccountAction` 成功路径 | `aa280bb` | 通过 |
| 4 `DeleteAccountPanel` 与账号页入口 | `fb0fa8b` | 通过 |
| 5 首页 `AccountDeletedNotice` | `35ee5a9` | 通过 |
| 6 注销主路径 e2e | `31b971e` | 通过 |
| 7 失败与登录失效分支 | `6e3e791`，修复轮 `c19051d` | 1 个 Important（失败日志测试未断言令牌不在日志里），修复后复审通过 |
| 8 失败与失效 e2e | `505ad86` | 通过 |
| 9 键盘、焦点、读屏 e2e | `717390a` | 通过 |
| 10 对比度与 320px | `5e87e75` | 通过 |
| 整分支终审后的修复 | `c157ff8` | 终审 1 个 Important（失败后取消再打开，旧的失败提示仍显示），修复后复审通过 |

已知的过程瑕疵：`6e3e791` 把 tasks.md 的勾选（含控制端此前的 1.1 至 2.4）一并提交进了代码提交；勾选内容正确，未改写历史。

### Scenario → 测试覆盖表

| Requirement / Scenario | 自动化测试 |
|---|---|
| 账号页提供注销入口并要求二次确认 / 点击入口后出现确认说明 | `DeleteAccountPanel.test.tsx`「点击入口后出现确认说明」；`e2e/account-deletion.spec.ts` 同名用例 |
| …/ 取消后不注销 | `DeleteAccountPanel.test.tsx`「取消后不注销」；e2e 同名用例 |
| …/ 访客看不到注销入口 | `e2e/account-deletion.spec.ts` 同名用例；`app/account/page.test.tsx`「已登录显示注销入口」（正向对照） |
| 确认后注销账号并结束登录态 / 注销成功 | `delete-account.test.ts`「注销成功」；e2e「注销成功」（含刷新首页仍只有一条注销请求）与「注销只影响当事人」；`AccountDeletedNotice.test.tsx` |
| …/ 访问令牌过期时先续期再注销 | `delete-account.test.ts`「访问令牌过期时先续期再注销」「访问令牌 10 秒后到期也先续期」；e2e 同名用例 |
| …/ 连续点击只发一次注销请求 | `DeleteAccountPanel.test.tsx`「连续点击只发一次注销请求」；e2e 同名用例 |
| …/ 注销请求不带服务密钥与来源地址 | `lib/auth-api/client.test.ts`「注销请求不带服务密钥与来源地址」；e2e 同名用例 |
| …/ 注销过程的日志不含令牌 | `delete-account.test.ts`「注销过程的日志不含令牌」 |
| 注销失败时可重试 / 认证服务返回服务端错误 | `delete-account.test.ts`（含「响应格式不符按失败处理」，并断言日志不含令牌且只有 `status`、`kind`）；e2e 同名用例 |
| …/ 认证服务不可达后重试成功 | e2e 同名用例；`DeleteAccountPanel.test.tsx`「失败后面板仍在，可再次点击」与「失败后取消再打开不显示旧的失败提示」 |
| …/ 续期时网络失败不注销也不退出登录 | `delete-account.test.ts` 同名用例；e2e 同名用例 |
| 注销时登录已失效 / 点击时已没有会话 | `delete-account.test.ts`（`none` 与 `rejected` 两种）；e2e 同名用例 |
| …/ 认证服务拒绝访问令牌 | `delete-account.test.ts` 同名用例；e2e 同名用例 |
| 注销流程的可访问性与小屏表现 / 只用键盘完成注销 | `e2e/keyboard.spec.ts` 同名用例 |
| …/ 取消后焦点回到入口 | `e2e/keyboard.spec.ts` 同名用例；`DeleteAccountPanel.test.tsx` |
| …/ 失败提示会被读屏朗读 | `e2e/keyboard.spec.ts` 同名用例；`DeleteAccountPanel.test.tsx` |
| …/ 成功提示会被读屏朗读 | `e2e/keyboard.spec.ts` 同名用例；`AccountDeletedNotice.test.tsx` |
| …/ 浅色外观下的对比度、深色外观下的对比度 | `e2e/a11y.spec.ts` 两个 `describe` 里的「/account 注销确认与失败提示」 |
| …/ 320px 宽度下没有横向滚动条 | `e2e/responsive.spec.ts`「/account 注销确认与失败提示 — 320px 无横向滚动」 |
| 跨站写请求被拒绝 / 跨站注销账号请求 | `e2e/cross-site.spec.ts` 同名用例；`delete-account.test.ts`「跨站注销账号请求」 |
| （支撑）客户端、错误归一、替身 | `client.test.ts`、`errors.test.ts`、`testing/auth-stub/server.test.ts` |

### 基线自检（对照 design.md 的 Baseline Compliance 表）

| 基线条款 | 自检方式与结果 |
|---|---|
| prod.md BR-8 / AC-5（删除）、BR-9、BR-10 | e2e「注销成功」「注销失败时可重试」与日志用例通过；日志只含 `status`、`kind`；15 秒超时沿用既有客户端。符合 |
| prod.md BR-8 / AC-5（导出）、design.md §6「导出个人数据」「30 天删除期」 | 按 design.md 记录的偏离，owner 2026-12-21 已批准；本次不提供导出，文案写「立即停用」 |
| prod.md AC-2 | 「访客看不到注销入口」「点击时已没有会话」通过；「注销只影响当事人」e2e 通过。符合 |
| arch.md §3、§4（分层、strict、无 `any`、无散落 `fetch`、认证客户端手写） | `tsc --noEmit`、`eslint .`（0 warning）通过；`lib/auth-api/boundaries.test.ts` 通过。符合 |
| arch.md §3 / §10（不改 `apps/api`、迁移、契约、依赖） | `make api-contract` PASSED；`git diff --stat bb89047..c157ff8` 只涉及 `apps/web` 与本 change 目录。符合 |
| arch.md §5（测试分层、可追溯、不访问真实外部服务） | 上表；替身替代「我的秘书」。符合 |
| arch.md §7（HttpOnly Cookie、来源校验、服务密钥只在服务端） | `e2e/credentials.spec.ts`、`cross-site.spec.ts` 与新增的注销用例通过。符合 |
| design.md §2、§2.4（令牌与对比度） | `styles/no-hardcoded-values.test.ts`、`tokens.test.ts` 通过；axe 浅色与深色（面板展开加失败提示状态）0 项 serious/critical。符合 |
| design.md §5、§6、§7、§8、§9 | 就地面板与 `FormAlert`；二次确认、说明后果、确认与取消分开；键盘、焦点环 2px、`role="alert"`、320px 无横向滚动均有 e2e；文案无感叹号。新增「危险次要按钮」变体已记为对 design.md §5 的补充并经 owner 批准 |

截图（`.superpowers/reports/`，Playwright 连替身在 `c157ff8` 上生成，不入库）：`add-account-deletion-account-panel-light.png`、`add-account-deletion-account-panel-dark.png`、`add-account-deletion-home-notice.png`。

## OpenSpec Verify
<!-- 每次运行 /openspec-verify-change 追加一个小节：时间、commit、是否新上下文、CRITICAL / WARNING / SUGGESTION 逐条与处理结论 -->

## Baseline Compliance
<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 | -->

## Human Acceptance
<!-- 关键功能必填：验收人、时间、步骤、结论 -->
