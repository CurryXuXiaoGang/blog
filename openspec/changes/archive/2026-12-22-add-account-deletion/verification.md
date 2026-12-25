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

### 第 1 次 verify 后的修复（2026-12-22）

处理对象：verify 报告（下面「OpenSpec Verify」第 1 次运行）的 WARNING 1 与 SUGGESTION 1 至 5。owner 2026-12-21 答复「按你建议修复」：修 W1、S1、S3、S4，S2、S5 不改。代码改动的 commit 是 `bdccd09`、`cba0383`、`0fe4b68`，下表的全量命令在 `0fe4b68` 上跑；verify 第 1 次运行的原文没有改动，修复后的复核由新会话的第 2 次 verify 完成。

| 条目 | 处理 | 提交 | 证据 |
|---|---|---|---|
| W1 续期网络失败导致注销失败时没有服务端日志 | 已修：`delete-account.ts` 的 `unavailable` 分支补一条 `account_delete_failed`，字段 `{ status: null, kind: 'unavailable' }`，与 D12 一致、不含令牌（续期结果不带状态码，所以 `status` 为 `null`） | `bdccd09` `fix(web): log a failure when renewal blocks account deletion` | 先在 `delete-account.test.ts` 的同名用例里断言恰好一条日志、字段集合为 `event, kind, level, status, time`、不含访问令牌与刷新令牌，运行得到红灯（`expected [] to have a length of 1`）；补代码后变绿。再做一次变异检查：临时让日志多带一个字段（访问令牌 Cookie），同一用例因字段集合不符失败，已还原（`git diff` 只剩那一行日志）。`make e2e` 输出里「续期时网络失败不注销也不退出登录」现在有一行 `{"status":null,"kind":"unavailable",…,"event":"account_delete_failed"}` |
| S1 日志用例的服务密钥是单字母 `'K'` | 已修：成功日志用例改用与 e2e 同形的长密钥（`.gitleaks.toml` 已精确放行的那个字面量），并把它放进进程配置；logger 不再传 `secrets`，泄漏不会被脱敏层遮住；断言每一行既不含整把密钥，也不含它的前 16 个字符 | `cba0383` `test(web): use a realistic service key in the delete account log test` | 纯测试加强，首次运行即通过；变异检查：临时让成功日志带上配置里的密钥，用例失败（`not to contain 'e2e-test-service-key-for-playwr…'`），已还原。gitleaks 本机未安装，未本地扫描；该字面量与 `.gitleaks.toml` 里放行的 e2e 密钥完全相同 |
| S3 面板间距 | 已修：`.heading`、`.body` 外边距清零，间距交给 flex 间距令牌（标题与说明 `space-3`，按钮行额外 `space-3`），入口与面板的间距 `space-4` 改为 `space-6`；只用设计基线的间距令牌 | `0fe4b68` `fix(web): tidy the delete account panel spacing, aria-controls and button styles` | 浏览器里实测（Playwright，1280 宽，px，修复前 → 修复后）：入口到面板 16 → 24；标题到说明 45 → 12；说明到按钮 31 → 24；面板顶部到标题 35 → 21（20 内边距加 1 边框）。按 sdd-standard §4，纯样式调整可不先写失败测试，替代验证是上面的实测、`src/styles` 契约测试（不写死值）、全量 axe 与 320px e2e 通过 |
| S4 `aria-controls` 悬空；入口与取消按钮 CSS 重复 | 已修：面板关闭时不再设置 `aria-controls`，展开后指向真实的面板 id；`.entryButton` 与 `.cancelButton` 合并为一组选择器 | `0fe4b68` | 先改 `DeleteAccountPanel.test.tsx`（关闭时 `not.toHaveAttribute('aria-controls')`，展开后等于 `region`「确认注销账号」的 id），运行得到 2 个红灯（`aria-controls="_r_0_"`），改 `aria-controls={open ? panelId : undefined}` 后变绿。CSS 合并后组件与样式契约测试 21 个文件 183 个用例通过 |
| S2 「跨站注销账号」e2e 与「跨站退出」是同一请求 | 不改：spec 的 Scenario 描述的就是站点边界对跨站 POST 返回 403 且认证服务零请求，这条 e2e 如实证明了；Action 内的 `rejectIfCrossSite` 有单元测试「跨站注销账号请求」兜底。要在 e2e 里直接触发 Action 需要伪造 Next 内部的 Server Action ID，脆弱且收益小 | — | — |
| S5 确认说明只列「聊天记录、任务和日历数据」 | 不改：文案与 App 的 `settingsDeleteWarning` 逐字一致是 owner 的要求（design.md D2）；只改站点会让两端说法不一致，要补充应与 App 同步另做 | — | — |

修复后的全量命令（`0fe4b68`，仓库根目录）：

| 命令 | 退出码 | 结果摘要 |
|---|---|---|
| `make check` | 0 | `api-contract` PASSED；ruff、`eslint .`（0 warning）、prettier、mypy、`tsc --noEmit` 通过；pytest 77 passed；vitest 53 个文件、457 个用例通过；`next build` 路由表里 `/` 仍是 `○`；`docker build` 成功 |
| `make e2e` | 0 | 140 passed（48.2 s），没有换端口 |

浅色面板截图已重拍：`.superpowers/reports/add-account-deletion-account-panel-light.png`（修复前的那张留作 `…-light-before.png`）。

## OpenSpec Verify
<!-- 每次运行 /openspec-verify-change 追加一个小节：时间、commit、是否新上下文、CRITICAL / WARNING / SUGGESTION 逐条与处理结论 -->

### 第 1 次运行：2026-12-22 12:33（+08:00）

验证对象：分支 `feature/add-account-deletion`，HEAD `7215314`（实现代码 `c157ff8`）｜新上下文：是（本会话没有参与规划与实现，只读产物、基线与代码，所有命令自己重跑，不采信实现会话的自述）｜`git fetch` 后 `git merge-base --is-ancestor origin/main HEAD` 退出码 0，`origin/main`（`0798bea`）已包含在本分支内｜`git diff --quiet 1a8c987 HEAD -- docs/baseline docs/sdd/sdd-standard.md` 退出码 0，基线未漂移｜工作区干净。

#### Summary

| Dimension | Status |
|---|---|
| Completeness | 10/10 tasks 已勾选（`openspec instructions apply` 的 progress：total 10、complete 10、remaining 0）；5 条 ADDED + 1 条 MODIFIED 需求全部有实现 |
| Correctness | 6/6 需求已实现；23/23 Scenario 有自动化测试（20 个新增 + 3 个跨站），`make e2e` 140 passed；与「我的秘书」源码核对一致（见下） |
| Coherence | D1 至 D13 逐条核对，D12 有一处缺口（WARNING 1）；代码结构与 `LogoutButton`、`logoutAction` 等既有模式一致 |

#### 自己重跑的命令（HEAD `7215314`，仓库根目录）

| 命令 | 退出码 | 结果摘要 |
|---|---|---|
| `make check` | 0 | `api-contract` PASSED；ruff（48 files）、`eslint .`（0 warning）、prettier、mypy（48 个源文件）、`tsc --noEmit` 通过；pytest 77 passed；vitest 53 个文件、457 个用例通过；`next build` 路由表里 `/` 仍是 `○`（静态）、`/account` 是 `ƒ`；`docker build` 成功 |
| `make e2e` | 0 | `140 passed (48.9s)`；没有换端口（无冲突）。整份输出里 `eyJ`、`e2e-test-service-key`、`cx_access_token`、`cx_refresh_token` 出现 0 次；站点服务端的 14 行结构化日志只有 `event`、`level`、`time`，失败行另有 `status`、`kind` |
| `openspec validate add-account-deletion --strict` | 0 | `Change 'add-account-deletion' is valid` |
| `.sdd/scripts/check.sh` | 0 | schema 校验通过；`validate --all --strict` 4 passed；`validate --archived` 5 passed |
| `grep -c "注销" apps/web/.next/server/app/index.html`（构建产物） | 不适用（输出匹配数 0） | 预渲染的首页 HTML 不含任何注销文案 |

#### 重点核对

| 核对项 | 证据 | 结论 |
|---|---|---|
| 请求与「我的秘书」源码一致 | `users.controller.ts:58-64`：`@Delete('me') @HttpCode(200)`，用户取自 Bearer（`@CurrentUser()`），不读服务密钥与来源地址，返回 `{ success: true, message }`；`client.ts:170-176`：`DELETE /users/me`，只带 `Authorization: Bearer`，无请求体；`guards.ts:89-93` 的 `parseSuccess` 只要求 `success === true`，与真实响应相容；`client.test.ts:358-379` 断言方法、路径、Bearer，并在配置了服务密钥 `K` 与来源地址时断言两项头都不带 | 一致。限制：全局鉴权守卫不在 `users/` 目录内，没有读到；同一个控制器的 `GET /users/me` 用同样的 Bearer 已在站点使用，按同一守卫推断 |
| 清除范围与文案如实 | `users.service.ts:73-75` 经 `account-purge.service.ts:20-25`：同一事务把用户置为已注销（`status = 2`）并立即清除；`:11` 的 9 张个人数据表整表删除（含聊天记录 `chat_messages`、任务 `tasks`、日历同步 `calendar_sync_acks`），`:59-65` 清空邮箱、密码哈希、昵称、头像、习惯、微信标识；订单仅清 `raw_receipt` 后保留，点数流水不在清单内，故保留 | 文案「账号立即停用……清除」「充值订单和点数流水会匿名保留」与源码一致，没有写 30 天 |
| 文案与 App 一致 | `app_zh.arb:296` `settingsDeleteWarning`、`:278` `settingsDeleteFailed`（「注销失败，请稍后重试」）；站点文案 `delete-account-copy.ts:1-7` 与 App 逐字相同，只有三处差异：「账户」改「账号」、开头加「这会同时注销你在「我的秘书」的账号。」、去掉结尾「确认注销吗？」（由按钮代替），均为 design.md D2 记录的决定 | 一致；如实说明会同时注销「我的秘书」账号、立即清除 |
| 成功后会话 Cookie 被清 | `delete-account.ts:67` 先 `clearSession(jar)`（删除 `cx_access_token` 与 `cx_refresh_token`）再 `redirect('/?notice=account-deleted')`；单元「注销成功」断言 `clearSession` 与跳转；e2e「注销成功」断言两个 Cookie 都不在，再访问 `/account` 跳 `/login?next=%2Faccount` | 通过 |
| 失败可重试、不透传服务端消息 | `delete-account.ts:44,63`：续期不可用与注销失败都只返回 `DELETE_FAILED_MESSAGE`；单元断言返回值是「注销失败，请稍后重试」、Cookie 不变、日志不含服务端消息；`DeleteAccountPanel.tsx:50` 面板内就地显示；e2e「服务端错误」「不可达后重试成功」通过 | 通过 |
| 跨站写请求被拒 | 两层：`proxy.ts:30-46` 的 `originGate` 与 `delete-account.ts:16-19` 的 `rejectIfCrossSite()`；e2e「跨站注销账号请求」得 403、替身 0 请求、会话仍在；单元「跨站注销账号请求」断言不调认证服务、不清会话 | 通过（见 SUGGESTION 2） |
| 日志里没有令牌 | `delete-account.ts:62,69`：只记 `status` 与 `kind`，成功不带字段；单元测试用真实 `createLogger` 的 sink 捕获；上表 e2e 输出 0 命中 | 通过（见 SUGGESTION 1） |
| 首页仍是静态、提示不破坏缓存 | `app/page.tsx:7-9` 把客户端组件 `AccountDeletedNotice`（`useSearchParams`）包在 `Suspense fallback={null}` 里；构建路由表 `/` 为 `○`；构建产物 `index.html` 含「注销」0 次；`app/page.test.tsx` 断言无参数时不渲染 alert；`?notice=` 只在客户端读取，不改变共享缓存的 HTML | 通过 |
| 样式与可访问性 | 见下方 Baseline Compliance；`a11y.spec.ts` 浅色与深色（面板展开加失败提示）axe 0 项 serious/critical 且 `color-contrast` 已运行；`keyboard.spec.ts` 4 个新用例；`responsive.spec.ts` 320px；三张截图（`.superpowers/reports/`）人工看过，版式正常 | 通过（间距见 SUGGESTION 3） |
| 两处 owner 已批准的偏离写清楚了 | design.md D2（立即清除，偏离 design.md §6「30 天删除期」）、D10（导出暂不做，偏离 prod.md §2、§8 AC-5 的导出项与 design.md §6「导出个人数据」）、Baseline Compliance 表对应三行，均标「已批准（owner，2026-12-21）」，并写明补做时点「博客自己开始保存个人数据（如评论）时」；proposal.md 的 Non-goals 与 Impact 同步写了「导出不做」「并注销「我的秘书」账号」 | 通过 |
| 规划产物自 G1 后未被改动；未越界 | `git diff bb89047 HEAD -- openspec/changes/add-account-deletion/tasks.md` 只有 10 处 `[ ]` 改 `[x]`；`bb89047..HEAD` 在 change 目录内只动了 `tasks.md` 与 `verification.md`；`git diff --stat origin/main HEAD -- apps/api scripts Makefile docker-compose.yml infra` 为空；`openspec/specs/` 未改；mysecretary 未改 | 通过 |

#### CRITICAL（0 条）

无。

#### WARNING（1 条）

1. **续期网络失败导致注销失败时没有服务端日志**（design.md D12：「注销失败需要可排查」，成功与失败各记一条）。`apps/web/src/features/account/actions/delete-account.ts:42-44` 的 `unavailable` 分支直接返回失败提示，不调用 logger；`make e2e` 里「续期时网络失败不注销也不退出登录」用例执行期间，服务端输出里没有 `account_delete_failed` 行。用户看到「注销失败」，运维看不到任何记录。建议：在该分支加 `logger.error('account_delete_failed', { status: null, kind: 'unavailable' })`（约 3 行，不含令牌），并在 `delete-account.test.ts` 的同名用例里断言一条日志。处理结论：**未处理，留给 owner 决定**（修复或接受为已知缺口，不影响功能与安全）。

#### SUGGESTION（5 条）

1. 日志用例的断言偏弱：`delete-account.test.ts:217,245` 把服务密钥设成单个字母 `'K'`，`not.toContain('K')` 近乎空断言；且只覆盖 Action 自己的 logger。建议改成与 e2e 同形的长密钥（如 `E2E_SERVICE_KEY`）。本次已用 e2e 全量输出 0 命中补足证据。处理结论：未处理，不阻塞。
2. `cross-site.spec.ts:64-87`「跨站注销账号请求」与「跨站退出请求」是同一个请求（`POST /account`、`Origin: https://evil.example`，不带 Server Action 头），实际证明的是 `proxy.ts` 的路径级来源闸门；Action 内部的 `rejectIfCrossSite` 由单元测试兜底。可接受；若日后收窄闸门，这条 e2e 不会报警。处理结论：未处理，不阻塞。
3. 版式间距：截图里说明段落与标题之间约 48px，偏松；「注销账号」入口与确认面板之间只有 `space-4`（16px），偏紧（`delete-account.module.css` 的 `.root` 间距与 `.heading`、`.body` 外边距）。纯样式，不影响对比度与功能。处理结论：未处理，由 owner 决定是否调。
4. 两处已登记的 Minor：`DeleteAccountPanel.tsx:81` 面板关闭时 `aria-controls` 指向不存在的节点（axe 通过）；`delete-account.module.css` 里 `.entryButton`（12-37 行）与 `.cancelButton`（90-114 行）几乎重复。处理结论：未处理，不阻塞。
5. 文案如实但不穷尽：确认说明只列「聊天记录、任务和日历数据」，源码实际还清除邮箱、昵称、头像、助手习惯、反馈、插件数据（`account-purge.service.ts:11,59-65`）。这与 App 文案一致（owner 要求一致），故不建议单改站点；如要补充，需与 App 同步。处理结论：仅告知 owner，不改。

#### 未验证（Not verified）

- 真实线上「我的秘书」的 `DELETE /users/me`：测试不得访问真实外部服务，只读源码核对。需 owner 用测试账号手动走一遍（tasks.md 的 Workflow follow-up；结果填 Human Acceptance，本次未填）。联调时顺带确认：真实服务对「无请求体但带 `Content-Type: application/json` 的 DELETE」返回 200（`GET /users/me` 同样带该头，已有先例）。
- 读屏器实机朗读 alert，与浏览器放大到 200% 后的版面（design.md §10 清单项）：没有自动化，放入人工验收步骤。
- 注销后「我的秘书」已签发的令牌是否立即失效：design.md 的 Open Questions 已记，站点不依赖它。

#### Final assessment

0 个 CRITICAL。1 个 WARNING（续期失败路径缺日志）、5 个 SUGGESTION 待 owner 知悉。没有被跳过的自动化检查；上列「未验证」三项需要人工，其中第一项（真实服务联调）是 G2 前必须补的 Human Acceptance。除此之外，可以归档（建议先决定 WARNING 1 是修还是接受）。

### 第 2 次运行：2026-12-22 13:55（+08:00）

验证对象：分支 `feature/add-account-deletion`，HEAD `5cb41a7`（代码 `0fe4b68`；自第 1 次的 `647d235` 起 `apps/` 下只改了 5 个文件，全是修复涉及的：`delete-account.ts`、`delete-account.test.ts`、`DeleteAccountPanel.tsx`、`DeleteAccountPanel.test.tsx`、`delete-account.module.css`）｜新上下文：是（本会话没有参与规划、实现与修复，只读产物、基线、两份汇报与代码，所有命令自己重跑，不采信修复会话的自述）｜`git fetch` 后 `origin/main` 仍是 `0798bea`，`git merge-base --is-ancestor origin/main HEAD` 退出码 0，已包含在本分支内｜`git diff --quiet 1a8c987 HEAD -- docs/baseline docs/sdd/sdd-standard.md` 退出码 0，基线未漂移｜开始时与结束时（含变异检查之后）`git status --short` 均为空。第 1 次运行的原文没有改动（`git diff --numstat 647d235 HEAD` 对本文件是 +32 / -0，只增不删）。

#### Summary

| Dimension | Status |
|---|---|
| Completeness | 10/10 tasks 已勾选（`openspec instructions apply` 的 progress：total 10、complete 10、remaining 0）；5 条 ADDED + 1 条 MODIFIED 需求全部有实现，规格与任务自第 1 次后无变化 |
| Correctness | 6/6 需求已实现；23/23 Scenario 有自动化测试；`make e2e` 140 passed；修复只多了一条日志、一个条件属性与样式间距，没有改变任何用户可见行为 |
| Coherence | D1 至 D13 复核：D12 的缺口已消除；D8（焦点）、D9（只用令牌）与修复一致；没有新的设计偏离 |

#### 自己重跑的命令（HEAD `5cb41a7`，仓库根目录）

| 命令 | 退出码 | 结果摘要 |
|---|---|---|
| `make check` | 0 | `api-contract` PASSED；ruff（48 files）、`eslint .`（0 warning）、prettier、mypy（48 个源文件）、`tsc --noEmit` 通过；pytest 77 passed；vitest 53 个文件、457 个用例通过；`next build` 路由表里 `/` 仍是 `○`（静态）、`/account` 是 `ƒ`；`docker build` 成功 |
| `make e2e` | 0 | `140 passed (46.4s)`；没有 flaky、skipped，没有换端口。整份输出里 `eyJ`、`e2e-test-service-key`、`cx_access_token`、`cx_refresh_token` 均出现 0 次；站点服务端的 15 行结构化日志（第 1 次是 14 行，多出的 1 行就是 W1 的新日志）：8 行 `account_delete_succeeded`，7 行 `account_delete_failed`（5 行 `status:500`，2 行 `status:null`），字段只有 `event`、`level`、`time`，失败行另有 `status`、`kind` |
| `openspec validate add-account-deletion --strict` | 0 | `Change 'add-account-deletion' is valid` |
| `.sdd/scripts/check.sh` | 0 | schema 校验通过；`validate --all --strict` 4 passed；`validate --archived` 5 passed |
| `grep -c "注销" apps/web/.next/server/app/index.html` | 不适用（输出匹配数 0） | 构建产物里的首页 HTML 不含任何注销文案，首页仍是静态 |
| 变异检查（自己做的）：临时删掉 `delete-account.ts:45` 的那行日志，运行 `pnpm --dir apps/web exec vitest run src/features/account/actions/delete-account.test.ts` | 1（预期失败） | `续期时网络失败不注销也不退出登录` 失败：`expected [] to have a length of 1 but got +0`（`delete-account.test.ts:395`），其余 10 个通过；已用 Edit 还原，`git status --short` 为空，`vitest run src/features/account` 17 个文件 151 个用例通过 |

#### 重点核对

| 核对项 | 证据 | 结论 |
|---|---|---|
| W1 已消除 | `delete-account.ts:45`：`unavailable` 分支现在记 `getServerLogger().error('account_delete_failed', { status: null, kind: 'unavailable' })`，之后仍返回失败提示、不改 Cookie、不调用 `deleteAccount`；`delete-account.test.ts:395-403` 断言恰好一条日志、字段集合为 `event, kind, level, status, time`、`status` 为 `null`、不含访问令牌与刷新令牌，logger 不带 `secrets`，脱敏层遮不住泄漏；上面的变异检查证明去掉代码用例会失败；e2e 输出里「续期时网络失败」用例现在有一行 `status:null` 的失败日志 | 已消除，没有引入新问题（见 SUGGESTION 1：同一字段集合也出现在注销接口网络失败时） |
| S1 已消除 | `delete-account.test.ts:216` 的服务密钥改为 `e2e-test-service-key-for-playwright-only-aaaa`，与 `apps/web/e2e/support/constants.ts` 同形，也是 `.gitleaks.toml:50` 精确放行的字面量；`:227` 把它放进进程配置（`getServerConfig()` 在 `delete-account.ts:24` 被调用，一次性返回值会被消耗，不会漏到别的用例）；`:257`、`:259` 断言整把密钥与前 16 个字符都不在日志里；真实 logger 不带 `secrets`；修复会话的变异检查（让成功日志带上配置里的密钥，用例失败）已写在上面「第 1 次 verify 后的修复」。本机没有 `gitleaks`（`which gitleaks` 退出码 1），我也没能扫描；`tests/unit/test_gitleaks_config.py` 在 pytest 77 个用例里通过 | 已消除；gitleaks 扫描留给 CI |
| S3 已消除 | `delete-account.module.css`：`.root` 间距 `var(--space-6)`（`:8`）、`.panel` 间距 `var(--space-3)`（`:55`）、`.heading`、`.body` 的 `margin: 0`（`:60`、`:79`）、`.actions` 的 `margin-block-start: var(--space-3)`（`:93`），令牌都在 `tokens.css:76-79`；读修复后的浅色截图：入口与面板之间、标题与说明、说明与按钮的节奏正常，之前标题与说明之间约 48px 的空洞没有了；`no-hardcoded-values.test.ts`、`tokens.test.ts` 通过；axe 浅色与深色、320px 的 e2e 通过。限制：具体 px 数值（16 → 24 等）我没有自己重新做浏览器测量，依据修复会话的实测与截图 | 已消除，没有引入新问题 |
| S4 已消除 | `DeleteAccountPanel.tsx:82`：`aria-controls={open ? panelId : undefined}`；`DeleteAccountPanel.test.tsx` 断言关闭时没有该属性、展开后等于「确认注销账号」面板的 id、取消后又没有；`delete-account.module.css` 里入口与取消按钮合并为一组选择器，悬停、按下、焦点环声明不变，`.entryButton` 仍单独保留 `align-self: flex-start`，确认按钮（危险色）没有并进去，范围与 owner 说的一致；`jsx-a11y` 在 `eslint .` 里 0 warning | 已消除，没有引入新问题 |
| S2、S5 的不改理由已写明 | verification.md 的「第 1 次 verify 后的修复」表里：S2：spec 的 Scenario 描述的就是站点边界对跨站 POST 返回 403 且认证服务零请求，e2e 如实证明，Action 内的 `rejectIfCrossSite` 有单元测试兜底；S5：文案与 App 逐字一致是 owner 要求（design.md D2），只改站点会两端不一致 | 理由写明且合理，按 owner 决定不改 |
| 线上联调改期的记录一致 | `tasks.md:27`（Workflow follow-up）、`verification.md`「Human Acceptance」的「线上联调：owner 的决定」、`design.md:91`（Risks）三处都写「owner 2026-12-21 决定不做合并前联调，改为部署后、开放注册前」，步骤口径相同；`grep -rn "上线前" openspec/changes/add-account-deletion` 无匹配；proposal.md、plan.md、specs 里没有旧说法。第 1 次运行里「G2 前必须补的 Human Acceptance」原文保留，Human Acceptance 一节写明由 owner 的决定取代。小差异：verification.md 多一条「顺带确认真实服务对无请求体但带 `Content-Type: application/json` 的 DELETE 返回 200」，tasks.md 没有，不矛盾（tasks.md 的「站点收到成功响应」已涵盖） | 一致 |
| design.md 里「上线前」改成新时点是否恰当 | 自 G1 的 `bb89047` 起，design.md 只改了这一行（`git diff --stat bb89047 HEAD` 是 1 行）：Risks 里的缓解措施由「上线前用测试账号手动走一遍」改为「部署后、开放注册前用测试账号对线上走一遍（owner 2026-12-21 决定不做合并前联调，见 tasks.md 的 Workflow follow-up）」。判断：恰当。旧句与 owner 的新决定矛盾，不改会让 tasks.md 与 design.md 互相打架；改动只动时点，不动任何 Decision（D1 至 D13）、规格、任务与基线偏离；新句注明了决定的来源与日期，并指向 tasks.md；修复汇报已披露它超出 owner 列的文件清单，改动只有一句，可单独回退。规格（specs）、proposal、plan 自 G1 起没有改动，tasks.md 只多了 10 处勾选与同一条 follow-up | 恰当 |
| 本分支包含最新 origin/main；未越界 | `git fetch origin` 后 `origin/main` 为 `0798bea`，`git merge-base --is-ancestor origin/main HEAD` 退出码 0；`git diff --stat origin/main HEAD -- apps/api scripts Makefile docker-compose.yml infra docs/baseline docs/sdd .sdd .claude openspec/specs` 为空；`git diff --stat bb89047 HEAD -- apps/web/package.json pnpm-lock.yaml` 为空；没有碰 mysecretary 和其他 change | 通过 |
| 「我的秘书」请求与文案 | 本次没有重读对端源码：`apps/web/src/lib` 与文案文件自第 1 次起没有改动（`apps/` 下变动的只有上面 5 个文件），第 1 次的核对结论沿用 | 沿用第 1 次 |

#### CRITICAL（0 条）

无。

#### WARNING（0 条）

无。第 1 次的 WARNING 1 已消除（见上）。

#### SUGGESTION（2 条，均为新增）

1. 续期失败与注销接口网络失败的日志无法区分：注销接口网络失败经 `errors.ts:36` 归一为 `{ kind: 'unavailable', status: null }`，与 W1 新增的 `{ status: null, kind: 'unavailable' }` 字段完全相同（e2e 输出里 `status:null` 的两行分别来自「续期时网络失败」与「不可达后重试成功」）。修复汇报已把它作为取舍披露（代价：日志分不出是续期还是注销接口）。两种情况的处置相同（认证服务不可达），不影响排查结论。处理结论：接受，不阻塞；若需要区分，再加字段或换事件名，那会改动 design.md D12「字段只有 `status` 与 `kind`」。
2. G2 第三项的字面要求与改期：sdd-standard §5 写「关键功能完成人工验收」，现在 Human Acceptance 里只有 owner 改期的决定，验收结果「待部署后填写」。建议 owner 填代码 review 结论时，顺手写一句「接受以部署后、开放注册前的线上联调作为本 change 的人工验收」，免得 G2 评审人按字面卡住。处理结论：留给 owner。

第 1 次遗留的 SUGGESTION 2、5 按 owner 决定不改，理由已写明（见上表），不再计数。

#### 未验证（Not verified）

- 真实线上「我的秘书」的 `DELETE /users/me`：本机连不上 curryxu.com，owner 决定改到部署后、开放注册前，用测试账号走一遍，结果填 Human Acceptance（还没有）。
- 读屏器实机朗读 alert，与浏览器放大到 200% 后的版面（design.md §10 清单项）：没有自动化。
- 注销后「我的秘书」已签发的令牌是否立即失效：design.md 的 Open Questions 已记，站点不依赖它。
- `gitleaks` 扫描：本机未安装，我没有运行；S1 的字面量与 `.gitleaks.toml:50` 放行的 e2e 密钥完全相同，预计 CI 无告警。
- S3 的具体 px 数值：没有自己重新做浏览器测量，只读了截图。

#### Final assessment

0 个 CRITICAL，0 个 WARNING，2 个新增 SUGGESTION（另有第 1 次的 S2、S5 按 owner 决定不改）。没有被跳过的自动化检查；上列「未验证」几项都需要人工或 CI。W1、S1、S3、S4 均已消除且没有引入新问题；S2、S5 的不改理由已写明；线上联调改期的记录三处一致；design.md 那一句改得恰当；本分支包含最新 `origin/main`。对照 sdd-standard §5 的 G2：最新一次 OpenSpec Verify 无 CRITICAL、WARNING 为 0；Baseline Compliance 没有未批准的偏离；第三项里线上联调按 owner 决定改期，代码 review 结论待 owner 填写（见 SUGGESTION 2）。除此之外没有阻塞归档的问题。

## Baseline Compliance
<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 | -->

核对时间 2026-12-22 12:33（+08:00），HEAD `7215314`，新上下文；基线修订 `1a8c987` 未漂移。依据 design.md 的 Baseline Compliance 表逐行复核，并补做 docs/baseline/design.md §10 走查清单。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| prod.md §4 BR-8 / §8 AC-5（删除） | 入口、二次确认、成功、失败重试的 Scenario 均有测试且 `make e2e` 通过；「我的秘书」在同一事务内立即清除（`account-purge.service.ts:20-25`），早于 30 天上限；博客不存个人数据 | 符合 |
| prod.md §2、§8 AC-5（导出）；design.md §6「导出个人数据」 | 本 change 不提供导出。design.md D10 与 Baseline Compliance 表写明偏离、owner 2026-12-21 已批准、补做时点「博客自己开始保存个人数据（如评论）时」；proposal.md Non-goals 同步 | 偏离，已批准且已写清楚 |
| design.md §6「删除个人数据 / 注销账号」的「30 天删除期」 | 文案如实写「账号立即停用……清除」，与源码一致（`account-purge.service.ts`）；偏离写入 design.md D2 与 Baseline Compliance 表，owner 已批准；建议归档后另开基线 PR 改措辞（design.md Open Questions） | 偏离，已批准且已写清楚；其余（二次确认、说明后果、确认与取消分开）符合 |
| prod.md §8 AC-2 | e2e「访客看不到注销入口」「点击时已没有会话」「注销只影响当事人」（bob 的令牌仍有效）通过；注销接口只作用于所持令牌的账号 | 符合 |
| prod.md §8 AC-3、BR-10 | e2e「服务端错误」「不可达后重试成功」「续期时网络失败」通过；失败文案统一、不透传服务端消息；沿用 15 秒超时；失败不改 Cookie | 符合 |
| prod.md §4 BR-9 | `delete-account.ts:62,69` 只记 `status`、`kind`；`make e2e` 全量输出 0 命中令牌与服务密钥；见 verify 报告 SUGGESTION 1 | 符合 |
| prod.md §8 AC-1、AC-4、AC-6 | 不展示他人内容、无成本、不是列表 | 不适用 |
| arch.md §2 绿灯 | `make check` 退出码 0；`make e2e` 退出码 0、140 passed | 符合 |
| arch.md §3 分层与前端依赖规则 | 代码在 `features/account/` 与 `lib/auth-api/`；`components/form/FormAlert` 不导入 `features`；`app/` 页面直接按路径导入组件，与既有 `LogoutButton` 写法一致；`lib/auth-api/boundaries.test.ts` 在 vitest 中通过 | 符合 |
| arch.md §3、§10（接口、迁移、契约、基础设施、依赖） | `make api-contract` PASSED；`git diff --stat origin/main HEAD -- apps/api scripts Makefile docker-compose.yml infra` 为空；`package.json` 无依赖改动（`bb89047..HEAD` 的文件清单里没有它） | 符合 |
| arch.md §4 TypeScript / React | `tsc --noEmit` 通过；`eslint .` 0 warning（含 `jsx-a11y`、`react-hooks`）；无 `any`；组件内无 `fetch`（走 `lib/auth-api/`）；外部调用沿用 15 秒超时；日志只含 `status`、`kind` | 符合 |
| arch.md §5 测试分层与可追溯 | 23 个 Scenario 全部有名称含 Requirement 或 Scenario 的自动化测试（对照 e2e 运行输出与 verification.md 的 Scenario → 测试覆盖表）；测试只连替身，不访问真实服务 | 符合 |
| arch.md §7 安全 | 令牌只在 `HttpOnly`、`SameSite=Lax` Cookie 与服务端；注销成功清两个 Cookie；跨站写请求在 `proxy.ts` 与 Action 内双层校验；注销请求不带服务密钥与来源地址（`client.test.ts:358-379`、e2e） | 符合 |
| design.md §2、§2.4 令牌与对比度 | `delete-account.module.css` 只引用 `var(--*)` 令牌；`no-hardcoded-values.test.ts`、`tokens.test.ts` 在 vitest 457 个用例中通过；`danger-text` 5.88/5.61、`danger` 边框 3.42/5.61、`danger-soft` 上文字 5.36/4.96 均已登记；axe 浅色、深色 0 项 serious/critical，`color-contrast` 已运行 | 符合 |
| design.md §5 组件 | 次要按钮样式（透明底、`border-input` 描边、悬停 `surface-warm`）；提示用 `FormAlert`（图标加文字、`role="alert"`）；新增「危险次要按钮」变体（`danger-text` 字、`danger` 边框、悬停 `danger-soft`），design.md D9 记为对 design.md §5 的补充，owner 已批准，未新增颜色 | 符合（补充已批准） |
| design.md §6「外部服务失败」「未登录访问受保护页」 | 失败就地提示加重试，用户停留在面板内；登录失效跳 `/login?next=%2Faccount` 并显示「需要登录后才能访问该页面」 | 符合 |
| design.md §7 可访问性 | `keyboard.spec.ts` 只用键盘完成注销、焦点先到标题、取消后回到入口、按钮焦点环 `2px solid`；失败与成功提示为 `role="alert"`；按钮高度 `control-height`（52px）；`.heading:focus:not(:focus-visible) { outline: none }` 只在非键盘聚焦时去掉，键盘聚焦仍显示焦点环；320px 无横向滚动（`responsive.spec.ts`） | 符合 |
| design.md §8 响应式与动效 | 320px 通过；悬停底色过渡用 `--motion-fast`，`globals.css:98-103` 在 `prefers-reduced-motion: reduce` 下把它置为 0ms；不依赖 hover | 符合 |
| design.md §9 文案 | 无感叹号与表情符号；术语统一用「账号」；按钮用动词；失败文案先说发生了什么再说怎么办（「注销失败，请稍后重试」） | 符合 |
| design.md §10 走查清单 | 令牌、对比度、浅色与深色、状态不只靠颜色（图标加文字）、键盘与焦点环、无等宽中文标题、320px、标题层级（h1「账号」→ h2「确认注销账号」）、无新增图片、`prefers-reduced-motion`、axe：均已核对。**「浏览器字号放大到 200%」没有自动化检查**，放入人工验收 | 符合；200% 缩放待人工 |

### 第 2 次复核（2026-12-22 13:55，HEAD `5cb41a7`，新上下文）

基线修订 `1a8c987` 仍未漂移。自第 1 次起只有下列行的证据变了，本小节取代上表对应行的证据（上表保留原文）；未列出的行证据与结论不变。没有新增偏离，三处已批准的偏离（design.md §6「30 天删除期」、prod.md §2 与 §8 AC-5 的导出项、design.md §6「导出个人数据」）没有变化。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 | HEAD `5cb41a7`：`make check` 退出码 0（vitest 53 个文件、457 个用例）；`make e2e` 退出码 0、140 passed（46.4 s） | 符合 |
| prod.md §4 BR-9；arch.md §4 日志 | 日志现在有三处，都只含 `status`、`kind`：`delete-account.ts:45`（续期失败，`status` 为 `null`）、`:64`（注销接口失败）、`:71`（成功，不带字段）；`delete-account.test.ts` 的两个用例用不带 `secrets` 的真实 logger 捕获，断言不含令牌，成功用例还断言不含整把服务密钥与它的前 16 个字符；`make e2e` 全量输出里 `eyJ`、`e2e-test-service-key`、`cx_access_token`、`cx_refresh_token` 均 0 次。取代上表 BR-9 一行里的 `:62,69` | 符合 |
| prod.md §8 AC-3、BR-10 | 「续期时网络失败不注销也不退出登录」现在有服务端日志；失败文案统一、不透传服务端消息、失败不改 Cookie，不变 | 符合 |
| design.md §2、§2.4 令牌与对比度；§5 组件 | `delete-account.module.css` 修复后仍只引用 `var(--*)`：间距用 `--space-3`、`--space-6`（`tokens.css:76,79`），外边距 `margin: 0`；`no-hardcoded-values.test.ts`、`tokens.test.ts` 在 457 个用例中通过；入口与取消按钮合并为一组选择器，悬停、按下、焦点环、过渡声明不变，确认按钮的危险色变体未动；没有新增颜色；axe 浅色与深色 0 项 serious/critical | 符合 |
| design.md §7 可访问性 | 新增：`DeleteAccountPanel.tsx:82` 的 `aria-controls` 只在展开时设置并指向真实面板 id，不再悬空（`DeleteAccountPanel.test.tsx` 断言关闭、展开、取消后三个状态）；其余（键盘、焦点环、`role="alert"`、320px）证据同第 1 次，`make e2e` 140 passed | 符合 |
| design.md §10 走查清单（间距一项） | 第 1 次 SUGGESTION 3 的间距问题已修；读了修复后的浅色截图，入口与面板、标题与说明、说明与按钮的节奏正常；「浏览器字号放大到 200%」仍没有自动化，待人工 | 符合；200% 缩放待人工 |

## Human Acceptance
<!-- 关键功能必填：验收人、时间、步骤、结论 -->

### 线上联调：owner 的决定（2026-12-21）

- 决定：owner 2026-12-21 在 Orca 聊天里答复：本机连不上 curryxu.com，不做合并前的线上联调（「直接上线看」）；改为**部署后、开放注册前**，用一个测试账号对线上「我的秘书」走一遍注销。这取代 verify 报告里「G2 前必须补线上联调」的要求。
- 联调步骤（部署后执行）：测试账号登录，在 /account 点「注销账号」再点「确认注销」；确认站点收到成功响应、两个会话 Cookie 被清、首页出现「账号已注销，「我的秘书」账号也已一并注销。」、随后用该邮箱无法登录、「我的秘书」App 里该账号已注销。顺带确认真实服务对「无请求体但带 `Content-Type: application/json` 的 DELETE」返回 200。
- 人工验收的口径：owner 接受以「部署后、开放注册前，用测试账号对线上「我的秘书」走一遍注销」作为本 change 线上部分的人工验收（本机连不上 curryxu.com，合并前无法做）；合并前的人工验收范围只有下面的代码 review。
- 结果：通过（整体）。验收人：owner；时间：2026-12-24 22:46 答复。依据：owner 在 curryxu-Login模块 的聊天里说「都测试过了」，当时问的是用测试账号在线上注销、用自己的账号在手机上走一遍忘记密码。上面联调步骤的各分项（含「无请求体的 DELETE 返回 200」）没有单独结果。补记（change fix-ci-compose-and-web-followups）：依据由协调者转述，补记时未独立核实。

### 代码 review 结论

- review 人：owner（curryxu）。
- 时间：2026-12-22（按 owner 在 Orca 上的答复日期记录）。
- 结论：关键代码 review 通过，进入 G3（归档、push、开 PR）。
- 依据：最新一次 OpenSpec Verify（第 2 次，HEAD `5cb41a7`）CRITICAL 0、WARNING 0；owner 在 Orca item「博客上线前准备」上的原话：「代码 review 的结论是? → 通过，进 G3（归档、push、开 PR）」。这条由协调端转述给执行 G3 的会话，本节由该会话据此记录，不是 owner 本人手写。
- 范围：owner 看过的关键文件清单见 `.superpowers/reports/add-account-deletion-verify-report.md` 与 `add-account-deletion-verify2-report.md` 末尾；合并由 owner 在 PR 上自行 review 后操作。
