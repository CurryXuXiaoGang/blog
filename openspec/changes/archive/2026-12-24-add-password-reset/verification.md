# Verification: add-password-reset

## Implementation Evidence

日期 2026-12-24。被验证的树：`e7dc275`（分支 `feature/add-password-reset`；这之后只有本文件与 tasks.md 的文档提交，代码没有变化）。执行方式：`superpowers:subagent-driven-development`，每个 Task 由独立实现者子代理做、独立评审者子代理评审；最后一轮整分支评审（opus）结论「With fixes」，修复一条后范围内复审通过。以下全部命令由控制器在最终树上重新运行，子代理的自述不作为证据。

### 命令与结果

| 命令 | 结果 |
|---|---|
| `make check` | exit 0。`api-contract` 通过（Contract check PASSED）；ruff、eslint、prettier、mypy、`tsc --noEmit` 无问题；pytest 77 passed；Vitest 59 个文件、698 个用例全部通过（起点 55 个文件、555 个用例）；`next build`、两个镜像构建、`deploy-check` 通过（61 通过 / 0 失败） |
| `make e2e` | exit 0。Playwright 201 passed（1.1 分钟），含 axe 检查；本 change 新增与补充的用例都在其中（`e2e/forgot-password.spec.ts` 29 条，另在 a11y、credentials、cross-site、keyboard、rate-limit-headers、register、resilience、responsive 里补了用例） |
| `docker run --rm -v <worktree>:<worktree>:ro -v <主仓库>/.git:<主仓库>/.git:ro -w <worktree> zricethezav/gitleaks:v8.30.1 git . --config .gitleaks.toml --redact --no-banner`（与 `.github/workflows/ci.yml:92` 同一调用，本机没有 gitleaks 二进制） | `325 commits scanned.`、`no leaks found` |
| `openspec validate add-password-reset --strict` | `Change 'add-password-reset' is valid` |
| `.sdd/scripts/check.sh` | schema 通过；`validate --all --strict` 5 项通过；`validate --archived` 10 项通过；`✓ 规格校验全部通过` |
| 起点对照：`make check`（`c4b2064`，实施前） | exit 0，pytest 77 passed，Vitest 55 个文件 / 555 个用例 |

四张 Playwright 截图（一次性脚本拍摄，脚本未提交）在本地 `.superpowers/reports/`（git 忽略）：`add-password-reset-01-login-forgot-link.png`、`add-password-reset-02-forgot-light.png`、`add-password-reset-03-forgot-375-code-prompt.png`、`add-password-reset-04-login-after-reset.png`。

### 提交

基线小改动 `e36e294`（prod.md §3 `account` 行补「重置密码」）；规划 `00a24b1`；G1 批准 `c4b2064`；实现 `e3acd83`（Task 1）、`65ab52d`（2）、`0add358`（3）、`945e89e` 与 `d519c64`（4）、`95e1360` 与 `0a835ff`（5）、`391d0d8` 与 `64f2a34`（6）、`a3ddf1a` 与 `3472297`（7）、`8e31a7d`（8）、`bcce9bf`（9）、`e7dc275`（最终评审修复）；规格措辞澄清 `a801f51`；其余 `docs(spec): tick …` 提交只勾选 tasks.md。

### TDD 证据（RED → GREEN，取自各 Task 报告，原始输出在每个子代理的报告里）

| Task | RED | GREEN |
|---|---|---|
| 1 客户端 | 10 个新用例失败（1 个请求体用途恒为 register，9 个 `api.resetPassword is not a function`），37 个既有通过 | 47/47 |
| 2 替身 | 13 个失败 / 45 通过（重置路由 404、重置用途对已注册邮箱返回 409 等） | 59/59 |
| 3 校验与验证码去空白 | 26 个失败（新函数未导出；注册校验与动作不去空白） | 99/99；`e2e/register.spec.ts` 21/21 |
| 4 入口与页面骨架 | 导入失败、找不到链接与页面 | 32 个新 Vitest 用例；e2e forgot-password 6/6、login 11/11、keyboard 11/11 |
| 4 修复轮 | 评审 Important（页面绕过索引导入） | 16 个相关用例、eslint、tsc、`make check` |
| 5 发码 | 模块不存在、按钮未接线 | Vitest 26/26、e2e 13/13、register 21/21 |
| 5 修复轮 | 新用例 1 failed / 17 passed（倒计时结束后状态播报未清空） | 18/18、e2e 13/13 |
| 6 重置与回登录页 | **没有保留原始 RED 终端输出**（实现者上下文溢出）；以五项变异检查代替并记录在报告里 | 692 个单元用例、e2e forgot-password 25/25、login 11/11；第二个提交 `64f2a34` 去掉了「为了测试 mock 而加的 null 守卫」 |
| 7 横切 e2e | TDD 例外（计划已写明）：行为已由 Task 1、5、6 实现，用例一次通过；替代验证为三项变异检查（去掉 `resetPassword` 的限流头、关闭来源校验、让替身对重置恒返回 200），各自使对应用例失败，已还原 | e2e 全量 191/191（当时） |
| 8 滚动入视野 | 组件用例 `scrollIntoView` 未被调用；e2e 的发码与更严的提交用例在没有滚动代码时失败（含 `按钮在视口下沿时` 这条） | 38 个组件用例（含 7 条新增）、e2e 29/29 |
| 9 a11y 回归 | TDD 例外：一次通过；替代验证为三项变异检查（新密码输入框与标签的关联、表单 `min-width: 400px`、按钮挪到验证码输入框之前），各自使对应用例失败，已还原 | e2e 201/201 |

### Scenario → 测试（按 Requirement 汇总；每个 Scenario 的名称都出现在下列测试的名称里，已用程序逐个核对 72 条 Scenario）

| Requirement | Scenario | 测试（相对 `apps/web`） |
|---|---|---|
| 登录页提供忘记密码入口 | 登录页有忘记密码入口、入口保留来源页、不合法的 next 不被带到重置页 | `src/features/account/components/LoginForm.test.tsx`、`e2e/forgot-password.spec.ts` |
| 忘记密码页的内容与访问 | 访客看到的重置表单、返回登录保留来源页、已登录用户访问重置页（含无 next） | `src/app/forgot-password/page.test.tsx`、`src/features/account/components/ResetPasswordForm.test.tsx`、`e2e/forgot-password.spec.ts` |
| 发送重置密码验证码 | 发送成功后进入冷却、邮箱格式错误、请求过于频繁、每小时发送次数用尽、邮件发送失败时可立即重试 | `src/features/account/actions/send-reset-code.test.ts`、`ResetPasswordForm.test.tsx`、`src/features/account/validation.test.ts`、`e2e/forgot-password.spec.ts` |
| 重置密码输入校验 | 验证码不是 6 位数字、新密码过短、缺少数字、超过 64 位、邮箱格式错误时提交、多个问题只提示第一个、恰好 8 位、恰好 64 位 | `validation.test.ts`、`ResetPasswordForm.test.tsx`、`src/features/account/actions/reset-password.test.ts` |
| 验证码前后的空白被去掉 | 注册页与重置页的前后空白被去掉、验证码中间的空白不合格、只有空白的验证码不合格 | `validation.test.ts`、`src/features/account/actions/register.test.ts`、`reset-password.test.ts`、`e2e/register.spec.ts`、`e2e/forgot-password.spec.ts` |
| 用验证码重置密码 | 提交的内容、新密码首尾空格原样提交、验证码错误时不改变登录态、连续点击只发一次重置请求 | `src/lib/auth-api/client.test.ts`、`reset-password.test.ts`、`ResetPasswordForm.test.tsx`、`e2e/forgot-password.spec.ts` |
| 重置成功后回到登录页 | 重置成功后回到登录页并提示、新密码生效且旧密码失效、重置成功后保留来源页、地址不含 reset=1 时不显示重置提示 | `src/testing/auth-stub/server.test.ts`、`src/app/login/page.test.tsx`、`LoginForm.test.tsx`、`e2e/forgot-password.spec.ts` |
| 重置流程不泄露邮箱是否已注册 | 未注册邮箱发送验证码的表现与已注册邮箱相同、未注册邮箱重置失败的提示与验证码错误相同、已注册邮箱发送验证码也不出现已注册提示 | `send-reset-code.test.ts`、`reset-password.test.ts`、`ResetPasswordForm.test.tsx`、`e2e/forgot-password.spec.ts` |
| 重置页的提示就近显示并在小屏可见 | 获取验证码的提示紧邻按钮所在行、重置失败的提示紧邻重置按钮、手机视口下获取验证码的提示可见、手机视口下重置失败时提示与按钮可见（第 1 次 verify 之后，规格 GIVEN 已收紧为按钮下边缘距视口下沿 8 像素，两条用例都等滚动停止后再断言，见 OpenSpec Verify 的处理记录）、减少动效偏好下滚动不带动画；另有不对应 Scenario 的支撑用例：提示出现后焦点仍在触发它的按钮上（design D5） | `ResetPasswordForm.test.tsx`、`e2e/forgot-password.spec.ts` |
| 重置页的可访问性与外观 | 浅色、深色外观下的对比度、重置成功提示在两种外观下的对比度、320px 宽度下没有横向滚动条、只用键盘完成重置 | `e2e/a11y.spec.ts`、`e2e/responsive.spec.ts`、`e2e/keyboard.spec.ts` |
| 跨站写请求被拒绝（MODIFIED） | 跨站重置密码请求（既有三条不变） | `e2e/cross-site.spec.ts`、`reset-password.test.ts` |
| 认证请求来源限流（MODIFIED） | 发送重置验证码与重置密码同样带上、重置页发送验证码超出限额时的提示、重置页提交超出限额时的提示（既有七条不变；「没有配置服务密钥时两项都不带」由 `client.test.ts` 里名为「没有配置服务密钥时两个头都没有」的既有用例证明） | `e2e/rate-limit-headers.spec.ts`、`client.test.ts` |
| 认证服务异常时的表现（MODIFIED） | 重置时认证服务返回服务端错误、发送重置验证码时认证服务不可达（既有四条不变） | `e2e/resilience.spec.ts` |
| 凭据不外泄（MODIFIED） | 重置密码的日志不含凭据、重置密码的地址栏不含凭据、页面与脚本里没有服务密钥（含 /forgot-password）（既有用例不变） | `reset-password.test.ts`（日志探针）、`e2e/credentials.spec.ts` |

### 基线自检（design.md 的 Baseline Compliance）

| 基线条款 | 自检方式与结果 |
|---|---|
| arch.md §1 不新增依赖 | `git diff 402327d HEAD -- apps/web/package.json apps/web/pnpm-lock.yaml apps/api deploy` 为空 ✓ |
| arch.md §2 绿灯、测试不访问外部 | `make check`、`make e2e` exit 0；所有用例用测试替身 ✓ |
| arch.md §3 前端结构、接口契约 | ESLint 边界规则与 `api-contract`（Contract check PASSED）在 `make check` 里通过 ✓ |
| arch.md §4 TypeScript、日志脱敏 | `tsc --noEmit` strict 与 eslint 通过；`reset-password.test.ts` 的日志探针证明新密码、验证码、服务密钥不出现在日志；两个新动作没有日志调用 ✓ |
| arch.md §5 可追溯 | 上表：72 条 Scenario 都有名称出现在测试名里的自动化测试 ✓ |
| arch.md §7 账号 | 跨站（`cross-site.spec.ts`）、来源限流头（`rate-limit-headers.spec.ts`）、会话 Cookie 不变 ✓ |
| arch.md §8、§9、§10 | 未发布；未新增目录与工具；无迁移、契约、设施、成本、队列、依赖变化 ✓ |
| design 基线 §2 令牌、§2.4 对比度 | `src/styles` 契约测试（no-hardcoded-values 等）在 `make check` 里通过；`e2e/a11y.spec.ts` 的 axe 检查通过（浅色与深色，含错误态与 `/login?reset=1`）✓ |
| design 基线 §5、§6、§7 | 键盘、焦点环、label 与错误关联、live region、`prefers-reduced-motion`：`e2e/keyboard.spec.ts`、组件用例与 e2e 覆盖 ✓ |
| design 基线 §8 响应式 | 320px 无横向滚动条（`e2e/responsive.spec.ts`）；375 × 320 视口提示与按钮同屏（`e2e/forgot-password.spec.ts`）✓ |
| design 基线 §9 文案 | 人工核对：简体中文、无感叹号与表情符号、「6 位」「64 位」数字前后有空格；发码提示按 D7 ✓ |
| prod.md §3 | `account` 行补「重置密码」（`e36e294`，基线小改动，维护人 owner 在 G1 接受）✓ |
| prod.md §4 BR-9、BR-10、BR-11；§8 AC | 站点不存邮箱、密码、验证码；失败时输入保留且可重试；用量上限由「我的秘书」实施；AC-3 由失败场景覆盖 ✓ |

### 实施阶段的裁决与偏差（全部已写入 `.superpowers/sdd/plan/progress.md` 的账本，这里列出供评审）

1. **规格措辞澄清（`a801f51`，行为不变）**：成功提示「如果该邮箱已注册，…」本身含「该邮箱已注册」五个字，而两条 Scenario 写的是「页面上没有『该邮箱已注册』」，自相矛盾。以 owner 已确认的 D7 文案为准，把 Scenario 改成「没有注册页那句独立的『该邮箱已注册』提示（成功提示除外）」，e2e 用 `main [role="alert"]` 范围断言。
2. **D6 视口假设实测（一次性探针，已删除）**：发码行下边缘在文档 y ≈ 365.3（估算 350–380），文档高 617，需要滚动 53 像素才能把按钮放到距视口下沿 8 像素，没有滚动代码时提示下沿 375.8 > 320，用例能先红，假设成立。偏差：提交场景在「页面滚到最底部」的前置下，提示（183.8–227.3）和按钮（247.3–299.3）因页面底部约 84 像素内边距本来就在 320 的视口内，规格字面的 GIVEN 在没有滚动代码时也会通过。裁决：不改规格，另加一条更严的用例「手机视口下重置失败时提示与按钮可见（按钮在视口下沿时）」，其前置把「重置密码」按钮下边缘放到距视口下沿 8 像素，该用例在没有滚动代码时先红。建议后续用 `/openspec-update-change` 把该 Scenario 的 GIVEN 收紧。
3. **Task 6 的 RED 证据缺失**：见上表；用五项变异检查代替，并补做了 e2e 与单元证据。
4. **Task 7、9 为 TDD 例外**：计划已写明，替代验证见上表。
5. **Task 10 由控制器自己做**，不派子代理；`finishing-a-development-branch` 未运行（不 push、不开 PR、不归档，verify 在新会话做）；SDD 工作区没有删除，因为各 Task 报告里保留着 RED/GREEN 原始输出。

### 已知缺口与延后的小项（最终评审已逐项分诊，除第 1 项外都决定保留）

1. （已修复，`e7dc275`）发码提示的 e2e 定位器依赖精确的「40 秒后重发」，滚动耗时较长时可能与倒计时竞争。
2. `handleSendCode` 没有捕获「浏览器到 Next.js 服务器的 Server Action 调用本身被拒绝」（按钮静默恢复可点）；注册页与登录页有同样的模式，属于已知缺口。
3. `noValidate` 只加在重置表单上（注册与登录表单没有），浏览器原生邮箱提示与自定义内联提示不一致。
4. `.forgotEntry` 样式类被「返回登录」链接复用，名字不准；`handleSubmit` 里重复计算了一次 `normalizeCode(code)`；两个滚动 effect 里重复读取 `matchMedia`；键盘 e2e 没有单独断言邮箱输入框的焦点环；没有成功提示后滚动的组件用例；`stubSetPassword` 对未注册邮箱静默不做事；`resetPasswordSample` 导出了但测试里写的是字面量。
5. 视觉观察（截图）：「忘记密码？」与「返回登录」链接紧贴在按钮下方，间距比表单字段之间小；沿用了登录页「去注册」一行的做法，没有改。

## OpenSpec Verify
<!-- 每次运行 /openspec-verify-change 追加一个小节：时间、commit、是否新上下文、CRITICAL / WARNING / SUGGESTION 逐条与处理结论 -->

### 第 1 次（2026-12-24 20:13 +0800）

- 被验证的树：`f529013`（`f5290135285ca889ab6318bd2d715ab260c3e3fb`），分支 `feature/add-password-reset`，工作区干净。
- 是否新上下文：是。独立会话，验证者没有参与规划与实现；没有对 AWS 做任何调用，没有改「我的秘书」，没有 push、没有开 PR、没有 archive；Human Acceptance 留给 owner。
- 结论：**CRITICAL 0，WARNING 2，SUGGESTION 4**。无 CRITICAL；两条 WARNING 待处理或写明理由后才能过 G2。

| 维度 | 状态 |
|---|---|
| Completeness | 12/12 tasks 勾选；14 条 Requirement（10 ADDED + 4 MODIFIED）、72 条 Scenario 全部在 specs 中 |
| Correctness | 14/14 条 Requirement 有实现且逐条读过代码；72/72 条 Scenario 有自动化测试（71 条名称原样出现在测试名里，1 条「没有配置服务密钥时两项都不带」是既有 Scenario，测试名为「没有配置服务密钥时两个头都没有」，但所在 describe 含 Requirement 名「认证请求来源限流」，满足 arch.md §5 的「Requirement 或 Scenario 的名称」） |
| Coherence | D1 至 D15 中 14 条与实现一致；D5 有一处与实现不符（WARNING 2）；不新增依赖、目录与共享组件的承诺成立 |

**验证者亲自重跑的命令（在 `f529013` 上）**

| 命令 | 结果 |
|---|---|
| `git fetch origin` | origin/main 由 `402327d` 前进到 `035a5bb`，见 WARNING 1 |
| `make check` | exit 0。`api-contract` PASSED；ruff、eslint、prettier、mypy、`tsc --noEmit` 无问题；pytest 77 passed；Vitest 59 个文件 698 个用例通过；`next build`、两个镜像构建通过；`deploy-check` 通过 61 / 失败 0（shellcheck 有则运行、actionlint 未安装跳过，与基线一致） |
| `make e2e` | exit 0，`201 passed (1.1m)`；带 `WebServer` 前缀的服务端输出共 20 行，对 `Newpass123`、`123456`、`000000`、`Abc12345`、`OldPass123`、`newPassword`、`eyJ` 搜索无命中 |
| `openspec validate add-password-reset --strict` | `Change 'add-password-reset' is valid` |
| `.sdd/scripts/check.sh` | schema 通过；`validate --all --strict` 5 项通过；`validate --archived` 10 项通过；`✓ 规格校验全部通过` |
| gitleaks（docker `zricethezav/gitleaks:v8.30.1 git . --config .gitleaks.toml --redact --no-banner`，与 `.github/workflows/ci.yml:92` 同一调用，本机没有二进制） | `327 commits scanned.`、`no leaks found`（实施阶段为 325，多出的来自 fetch 到的 origin/main 提交） |
| `git merge-base --is-ancestor origin/main HEAD` | exit 1，见 WARNING 1 |
| `git merge-tree --write-tree HEAD origin/main` | 无冲突，树 `56371ff` |
| Scenario 追溯（一次性脚本，已删除）：逐条取 specs 中的 Scenario 名，在 `apps/web/src` 与 `apps/web/e2e` 的测试文件里做字面搜索 | 72 条，71 条命中，1 条见上表说明 |
| Chromium 焦点探针（一次性 e2e，已删除，树恢复干净） | 见 WARNING 2 |

**重点核对（任务书逐项）**

| 核对项 | 证据 | 结论 |
|---|---|---|
| 发码用途与重置请求形状与「我的秘书」一致 | 只用 Read 读 `backend/src/auth`：`auth.controller.ts:12-18` 的 `SendCodeDto.purpose` 取 `register` 或 `reset_password`；`:42-51` 的 `ResetPasswordDto` 是 `{email, code, newPassword}`；`:92-99` 的 `POST /auth/password/reset` 返回 200 `{success: true}`、不签发令牌；`auth.service.ts:34-45` 用途为重置时未注册邮箱不发邮件但同样返回冷却；`:107-123` 先校验密码规则再校验验证码，用户不存在或停用统一抛 `INVALID_CODE_MESSAGE`；`verification-code.service.ts:92-114` 所有失败同一句「验证码错误或已过期」。博客侧 `client.ts:113-124`（`{email, purpose}`）、`:177-188`（路径 `/auth/password/reset`，体 `{email, code, newPassword}`）、`guards.ts:89-93` 的 `parseSuccess` 校验 `{success: true}`；测试替身 `server.ts` 与上述顺序和响应一致 | 一致 |
| 重置请求带限流头 | 头名 `x-service-key`、`x-trusted-client-ip`（`trusted-client-ip.ts:8-9`）与 `client.ts:54,58` 一致；`IP_KEYED_OPS` 含 `resetPassword`（`client.ts:17`）；续期、取当前用户仍不带；`client.test.ts`「发送重置验证码与重置密码同样带上」5 条；`e2e/rate-limit-headers.spec.ts` | 通过 |
| 页面不泄露邮箱是否注册过 | `ResetPasswordForm.tsx` 没有任何按邮箱区分的分支；发码成功提示固定为 `RESET_CODE_SENT_MESSAGE`；失败提示一律是认证服务原文；没有「去登录」「去注册」；e2e 对未注册邮箱发码与重置失败逐字对比；残余差异（邮件服务故障、发信耗时）来自「我的秘书」，design D8 已写明 | 通过 |
| 成功后回登录页并显示提示 | `reset-password.ts:49` `redirect(resetLoginPath(next))`（`next-path.ts:24-28`，经 `sanitizeNextPath`）；`app/login/page.tsx:32-40` 只认 `reset=1` 且优先于「需要登录」；`LoginForm.tsx:72-77` `role="status"`；e2e 地址、提示、无会话 Cookie、保留来源页、`reset=yes` 都有用例 | 通过 |
| 验证码前后空白自动去掉（注册页与重置页） | `validation.ts:3` `normalizeCode`；`register.ts:49` 与 `reset-password.ts:35` 提交去空白后的值；输入框没有 `maxLength` 或 `pattern`，粘贴带空白的验证码不会被截断；`e2e/register.spec.ts` 与 `forgot-password.spec.ts:495` 读替身 `requests`；中间空白与 6 个空格被拒绝 | 通过（非字符串入参见 SUGGESTION 3） |
| 提示紧挨触发按钮、375 宽手机视口下可见 | DOM：提示在 `codeRow` 之后、在「重置密码」按钮之前（`ResetPasswordForm.tsx:203-249`）；`scrollIntoView({block:'nearest', behavior})` 在 effect 里（`:56-70`），`.actionGroup` 带 `scroll-margin-block`；e2e 40px 判据两条、375 × 320 三条、减少动效一条均在 201 条里通过 | 通过（测试与规格字面的差距见 SUGGESTION 2；焦点见 WARNING 2） |
| 已登录用户访问被带走 | `app/forgot-password/page.tsx:28-30`；`page.test.tsx`；e2e 两种地址 | 通过 |
| 跨站写请求被拒 | 两个新动作都先 `rejectIfCrossSite()`（`reset-password.ts:16`、`send-reset-code.ts:11`），`proxy.ts:30-46` 对所有非安全方法再拦一道；`e2e/cross-site.spec.ts` 新增用例：403、替身没有收到请求、旧密码仍可登录 | 通过 |
| 日志不含凭据 | 新增的页面、动作、表单没有任何日志调用；`getAuthApi` 的唯一日志只写操作名（`server.ts` 的 `auth_api_contract_mismatch`）；`reset-password.test.ts`、`send-reset-code.test.ts` 的日志探针；上表 e2e 服务端日志搜索无命中；`credentials.spec.ts` 覆盖地址栏与 `/forgot-password` 页面脚本 | 通过 |
| 登录、注册、注销不受影响 | 既有测试文件只被改了签名（`sendCode` 加 `purpose: 'register'`、渲染函数加 `notice` 类型），`git diff 402327d HEAD` 没有删除任何断言；`make check` 与 `make e2e` 全绿，含 login、register、delete-account 既有用例 | 通过 |
| prod.md 的基线小改动与 design 一致 | `git diff 402327d HEAD -- docs/baseline/prod.md` 只改 §3 `account` 一行，补「重置密码」；与 design.md「Baseline Compliance」首行、Open Questions 及 `e36e294` 一致，没有别的基线文件被改 | 通过 |
| git fetch 后本分支包含最新 origin/main | 不包含 | **未通过，WARNING 1** |

**CRITICAL（0）**

无。

**WARNING（2）**

1. **本分支不含最新的 origin/main。** `git fetch origin` 后 origin/main 前进到 `035a5bb`（`fix(deploy): 冒烟检查把 https 默认端口 :443 视为等价 (#11)`，同时归档了 `fix-smoke-redirect-port`）；`git merge-base --is-ancestor origin/main HEAD` 为 exit 1，`git log HEAD..origin/main` 有 1 条，本分支基点仍是 `402327d`。`git merge-tree` 预演无冲突，两边改的文件互不相交（对方改 `deploy/README.md`、`deploy/smoke.sh`、`deploy/tests/run.sh`、`openspec/specs/site-deployment/spec.md` 与归档目录，本分支不碰 `deploy/` 与 `site-deployment`；sdd-standard §6.10 的「同一 capability 并行 change」不适用，对方是 `site-deployment`，本 change 是 `account`）。影响：上面的 `make check` 与 `make e2e` 跑的不是合并后的树，而 `make check` 含 `deploy-check`，对方新增了 deploy 测试。建议：PR 前把 origin/main 合入本分支，再跑 `make check` 与 `openspec validate add-password-reset --strict`，把结果补进本节。**处理结论：未处理。** verify 阶段不改分支历史，由 coordinator 或 owner 决定合并方式。
2. **design.md D5「焦点留在被点击的按钮上」与实现不符（Chromium 实测）。** 一次性 e2e 探针：点「重置密码」得到失败提示后，`document.activeElement` 是 `BODY`；点「获取验证码」得到 429 提示（按钮进入冷却被禁用）后同样是 `BODY`；对照组：邮件发送失败（按钮不禁用）后是 `BUTTON「获取验证码」`。原因是 `ResetPasswordForm.tsx:246` 提交期间 `disabled={isPending}`，被点击的按钮一旦禁用，焦点就落回页面起点。组件用例 `ResetPasswordForm.test.tsx:739` 断言了焦点在按钮上，但 jsdom 没有这个行为，证明不了真实浏览器。影响：键盘用户点「重置密码」失败后，要从页面开头重新 Tab 才回得到按钮（读屏仍能收到 `role="alert"`），与 D5 的理由「键盘用户可立即重试」和 `docs/baseline/design.md` §7 键盘不符；没有任何 Scenario 要求失败后的焦点，所以测试全绿。建议二选一：实现上提交期间改用 `aria-disabled` 并忽略点击（或失败后把焦点放回按钮），并补一条 e2e 断言 `document.activeElement`；或用 `/openspec-update-change` 把 D5 改成「焦点留在按钮上，按钮被禁用（冷却期、提交期间）时除外」。**处理结论：未处理，待 owner 选择。**

**SUGGESTION（4）**

1. `apps/web/src/lib/auth-api/client.ts:52` 的注释仍写「Service key + trusted IP only for sendCode/register/login」，漏了 `resetPassword`（`:16` 的注释已更新）。把它改成与 `IP_KEYED_OPS` 一致，或直接删掉这行。
2. 手机视口两条 Scenario 的测试与规格字面有差距：(a)「手机视口下获取验证码的提示可见」的 WHEN 要等页面滚动停止（500 毫秒内不变），`e2e/forgot-password.spec.ts:540-546` 改用 `toBeInViewport({ratio:1})` 重试，后者只证明某一刻同屏；(b)「手机视口下重置失败时提示与按钮可见」的 GIVEN「页面已滚动到最底部」在没有滚动代码时也成立（实施阶段裁决 2 已披露），已由加严用例「按钮在视口下沿时」补上。建议用 `/openspec-update-change` 把 (b) 的 GIVEN 改成与加严用例一致，并让 (a) 也先等滚动停止再断言。
3. 服务端动作对非字符串入参不设防：`validation.ts:3` 的 `normalizeCode` 直接 `raw.trim()`、`:8` 的 `validatePassword` 直接 `password.length`，`resetPasswordAction` 与 `registerAction` 把客户端传来的值直接交给它们，伪造的 Server Action 请求（缺 `code`、`newPassword` 不是字符串）会抛 TypeError 变成 500；`isValidEmail(raw: unknown)` 与 `validateNickname(raw: unknown)` 已按 unknown 处理，注册动作原先用 `/^\d{6}$/.test(input.code)`，对非字符串返回校验提示，现在改为抛错。这一条来自读代码，没有实跑；没有数据外泄，只是错误形态变差。建议把两个函数的入参改为 `unknown` 并当空值处理，各补一条用例。
4. 实施阶段已披露、已分诊的小项仍在：发码动作本身被拒绝（浏览器到 Next.js 的网络中断）时按钮静默恢复，注册页有同样的模式；`noValidate` 只加在重置表单上；`.forgotEntry` 样式类被「返回登录」复用；「忘记密码？」与「返回登录」紧贴按钮；`ResetPasswordForm.tsx:25`、`:44`、`:84` 等少量注释解释「是什么」，与 arch.md §4 的「只写为什么」不完全一致（注册页同样写法）。不阻塞，可随后续 change 一起收。

**未验证的项**

- 合并 origin/main 之后的树（见 WARNING 1）。
- `docs/baseline/design.md` §10「放大浏览器字号到 200% 后内容不丢失、不重叠」：没有自动化覆盖，本次也没有人工检查；320px 无横向滚动条已由 e2e 覆盖。
- iOS Safari 真机与软键盘弹出时的表现：属于 Human Acceptance，由 owner 用自己的账号验收，本次未填。

**最终评估**：无 CRITICAL。2 条 WARNING 未处理，在它们处理或由 owner 写明理由、并且合入 origin/main 后重跑 `make check` 之前，不宣称可以归档。另有 4 条建议。

### 第 1 次 verify 之后的处理（2026-12-24，实施会话做的修复，不是 verify；仍需新会话补跑 `/openspec-verify-change`）

owner 2026-12-24 在 Orca item「博客：忘记密码」上的答复：「都修（焦点不丢、非字符串按空值），合入最新 main，快速 verify 后开 PR」。以下逐条对应上面的 WARNING 与 SUGGESTION；上面第 1 次的原文不改，以本节为准。没有 push、没有开 PR、没有 archive，没有对 AWS 做调用，没有改「我的秘书」与其他 change。

| 条目 | 处理 | 提交 | 证据 |
|---|---|---|---|
| WARNING 1 本分支不含最新 origin/main | 已处理：`git fetch` 后合入 `origin/main`（`035a5bb`，`fix-smoke-redirect-port`），无冲突，合并提交单独成一个 | `43cad80` | 合入后 `make check` exit 0（pytest 77、Vitest 59 个文件 698 个用例、`deploy-check` 63 通过 / 0 失败，比之前多 2 条是对方新增的 deploy 测试）；`openspec validate add-password-reset --strict` 通过 |
| WARNING 2 焦点落回 BODY | 已处理，owner 选「焦点不丢」。做法（Agent 自定，已写入 design D5）：「获取验证码」冷却期与「重置密码」提交期间改用 `aria-disabled` 而不是 `disabled`，点击在处理函数里拦截；`handleSubmit` 的重复提交判断挪到最前面（`aria-disabled` 挡不住输入框里的 Enter）；`.getCodeButton` 增加 `[aria-disabled='true']` 的样式 | `cd39cc6` | RED（Chromium）：新增 4 条 e2e 在原实现上失败，`Expected: focused / Received: inactive`，DOM 为 `<button disabled …>`；组件用例 4 条失败（找不到 `aria-disabled`）。GREEN：`e2e/forgot-password.spec.ts` 33 passed；`ResetPasswordForm.test.tsx` 40 passed。变异检查：把重复提交判断放回校验之后，新增的「提交进行中改坏验证码后按 Enter」用例失败；去掉冷却期点击的拦截，「冷却期间点击不再调用动作」失败（动作被调用 2 次），均已还原 |
| WARNING 2 的对照：注册页与登录页 | 只记录，不在本 change 里改。一次性 Chromium 探针（已删除，树恢复干净）：注册页点「获取验证码」进入冷却后 `document.activeElement` 是 `BODY`（同样的问题，`RegisterForm.tsx` 的 `disabled={secondsLeft > 0}`）；登录页登录失败后焦点仍在「登录」按钮上（没有问题）。已写入 design D5 与 Risks，待另起 change | `ac38357` | 探针输出 `BODY:跳到正文curryxu首页账号注册验证码:disabled=false`（注册页）、`BUTTON:登录:disabled=false`（登录页） |
| SUGGESTION 1 `client.ts:52` 过期注释 | 已处理：直接删掉（`IP_KEYED_OPS` 上方的注释已准确） | `b406b46` | `make check` 通过 |
| SUGGESTION 2 两个 375 × 320 场景的测试与规格措辞一致 | 已处理，选择改规格措辞、让测试与之一致，而不是放宽测试（Agent 自定，owner 授权「改测试或改规格措辞，写明选择」）。(a) 获取验证码那条：测试改为点击后先等页面滚动停止（500 毫秒内不变）再断言，与规格 WHEN 一致，不改规格；(b) 重置失败那条：规格 GIVEN 的「页面已滚动到最底部」在没有滚动代码时也成立（实施阶段裁决 2），收紧为「页面已滚动到使『重置密码』按钮的下边缘距视口下沿 8 CSS 像素」，只保留原来的加严用例，删掉「滚到最底部」那条先红不了的用例；design D6、测试策略表、plan.md 同步 | `becae77`（测试）、`ac38357`（规格、design、plan） | `e2e/forgot-password.spec.ts` 32 passed；`openspec validate add-password-reset --strict` 通过 |
| SUGGESTION 3 非字符串入参 | 已处理（owner：非字符串按空值，与昵称修复同样做法）：`normalizeCode(raw: unknown)` 非字符串返回空串，`validatePassword(raw: unknown)` 非字符串当空串（提示「密码至少需要 8 位」）；design D15 同步 | `1edb9ce`、`ac38357` | RED：18 条新用例失败（`Cannot read properties of undefined (reading 'trim')`、`'length'`，数字与对象密码给出了「需要同时包含字母和数字」的错误提示）；GREEN：`src/features/account` 20 个文件 350 个用例通过。覆盖：`validation.test.ts`（`normalizeCode`、`validatePassword`、`validateReset`、`validateRegister`）、`reset-password.test.ts`（缺 code、code 为数字、缺 newPassword、newPassword 为数组、缺 email）、`register.test.ts`（缺 code、缺 password） |
| SUGGESTION 4 已披露的小项 | 见下面的逐项表 | | |

SUGGESTION 4 与实施阶段「已知缺口」的逐项处理：

| 小项 | 处理 | 理由 |
|---|---|---|
| 重置表单里少量解释「是什么」的注释（`:25`、`:44`、`:84` 等） | 已处理，`b406b46`（只改重置表单；注册页同样写法不动） | arch.md §4 只写为什么 |
| `handleSubmit` 重复计算 `normalizeCode(code)` | 已处理，`b406b46` | 提交时只规范化一次 |
| `resetPasswordSample` 导出了但用例写的是字面量 | 已处理，`5788316`（以它命名的用例改用样本） | 样本改动时测试会跟着变 |
| 发码动作本身被拒绝时（浏览器到 Next.js 的网络中断）按钮静默恢复 | 不改 | 注册页同样的模式；要给访客一句新文案，文案须 owner 确认（D7）；只改重置页会让两页行为不一致。建议另起 change 与注册页一起收 |
| `noValidate` 只加在重置表单 | 不改 | 重置表单有意用自定义的内联提示与焦点位置（规格要求），原生气泡会抢在前面；登录与注册表单是既有页面，改它们是行为变化，不属于本 change |
| `.forgotEntry` 被「返回登录」链接复用，名字不准 | 不改 | 只是类名不准，没有行为影响；改名要同时动登录页与重置页的样式引用，建议和下一条的视觉间距一起在后续 change 里收 |
| 「忘记密码？」与「返回登录」紧贴按钮 | 不改 | 沿用登录页「去注册」一行的既有做法；视觉调整需要 owner 看图决定 |
| 两个滚动 effect 里重复读取 `matchMedia` | 不改 | 两处各两行，抽函数的收益小于新增抽象的成本 |
| 键盘 e2e 没有单独断言邮箱输入框的焦点环 | 不改 | 邮箱与验证码输入框是同一个 `TextField` 组件，验证码输入框的焦点环已断言；登录页的 `keyboard.spec.ts` 已断言邮箱输入框的焦点环 |
| 没有成功提示后滚动的组件用例 | 不改 | 成功与失败共用同一个 `codePromptSeq` 与同一个 effect，失败路径的用例已钉住滚动调用；成功路径只多一行 `setCodePromptSeq` |
| `stubSetPassword` 对未注册邮箱静默不做事 | 不改 | 重置路由先校验验证码，而替身对未注册邮箱发重置验证码时不记码（`server.test.ts` 已钉住），正常路径到不了；只有测试里手工给未注册邮箱 `issueCode` 才会触发，真实服务在那种情况下的行为（统一 400）不被任何用例依赖 |

**最终门禁**（最终代码树：最后一次代码改动是 `becae77`，其后只有 `ac38357` 的规划产物提交；HEAD `ac38357`，2026-12-24 21:36–21:42 +0800 在本会话重跑）：

| 命令 | 结果 |
|---|---|
| `make check` | exit 0。`api-contract` 通过；ruff、eslint、prettier、mypy、`tsc --noEmit` 无问题；pytest 77 passed；Vitest 59 个文件 721 个用例通过（698 → 721，新增的是焦点、冷却点击、提交期间 Enter 与非字符串入参的用例）；`next build`、两个镜像构建通过；`deploy-check` 通过 63 / 失败 0 |
| `make e2e` | exit 0。Playwright 204 passed（1.2 分钟）：201 − 1（删掉先红不了的「滚到最底部」用例）+ 4（焦点 3 条与冷却期按键 1 条）；带 `WebServer` 前缀的服务端输出共 20 行，对 `Newpass123`、`123456`、`000000`、`Abc12345`、`OldPass123`、`newPassword`、`eyJ` 搜索无命中 |
| `openspec validate add-password-reset --strict` | `Change 'add-password-reset' is valid` |
| `.sdd/scripts/check.sh` | schema 通过；`validate --all --strict` 5 项通过；`validate --archived` 11 项通过；`✓ 规格校验全部通过` |

没有重跑 gitleaks（留给新会话的 verify）。

**提交**（本节涉及）：合并 `43cad80`；焦点 `cd39cc6`；非字符串入参 `1edb9ce`；注释与重复计算 `b406b46`；样本 `5788316`；手机视口测试 `becae77`；规格、design、plan `ac38357`。

**留给新会话 verify 的事**：重新核对 Baseline Compliance 里 docs/baseline/design.md §7 那一行（焦点）与 design D5；核对合入 main 之后的树；核对 D6 的收紧是否与规格、测试、plan 一致。

### 第 2 次（2026-12-24 21:53 +0800）

- 被验证的树：`04d677e`（`04d677e819e7e6b266cd6034cc1f32d48752d234`），分支 `feature/add-password-reset`，工作区干净。`git fetch origin` 后 origin/main 为 `035a5bb`，`git merge-base --is-ancestor origin/main HEAD` exit 0，本分支已包含最新主干（合并提交 `43cad80`）。
- 是否新上下文：是。独立会话，验证者没有参与规划、实现与第 1 次之后的修复；没有对 AWS 做任何调用，没有改「我的秘书」与其他 change。
- 结论：**CRITICAL 0，WARNING 0，SUGGESTION 3**。第 1 次的 2 条 WARNING 与 4 条 SUGGESTION 都已消除或按已写明的理由保留，没有发现新的 CRITICAL 或 WARNING。

| 维度 | 状态 |
|---|---|
| Completeness | 12/12 tasks 勾选；14 条 Requirement（10 ADDED + 4 MODIFIED）、72 条 Scenario 全部在 specs 中 |
| Correctness | 14/14 条 Requirement 有实现；72/72 条 Scenario 有自动化测试（71 条名称原样出现在测试名里，1 条既有 Scenario「没有配置服务密钥时两项都不带」对应 `client.test.ts` 里名为「没有配置服务密钥时两个头都没有」的用例，所在 describe 含 Requirement 名「认证请求来源限流」） |
| Coherence | D1 至 D15 与实现一致；D5（焦点）、D6（手机视口）、D15（非字符串按空值）经修复后与规格、测试、plan.md 一致；不新增依赖、目录与共享组件的承诺成立 |

**验证者亲自重跑的命令（在 `04d677e` 上）**

| 命令 | 结果 |
|---|---|
| `git fetch origin`；`git merge-base --is-ancestor origin/main HEAD` | origin/main `035a5bb`；exit 0（已包含） |
| `git diff origin/main HEAD --name-only -- .github docs openspec/specs openspec/changes/archive apps/web/package.json apps/web/pnpm-lock.yaml apps/api deploy` | 只有 `docs/baseline/prod.md`（`account` 一行补「重置密码」，已在 G1 获 owner 接受）；没有工作流、依赖、后端、deploy、主规格与归档目录的改动 |
| `make check` | exit 0。`api-contract` Contract check PASSED；ruff、eslint、prettier、mypy、`tsc --noEmit` 无问题；pytest 77 passed；Vitest 59 个文件 721 个用例通过；`next build`、两个镜像构建通过；`deploy-check` 通过 63 / 失败 0（含合入的 `fix-smoke-redirect-port` 新增的 deploy 测试） |
| `make e2e` | exit 0，`204 passed (1.2m)`；带 `WebServer` 前缀的服务端输出共 20 行，对 `Newpass123`、`123456`、`000000`、`Abc12345`、`OldPass123`、`newPassword`、`eyJ` 搜索 0 命中 |
| 焦点变异检查：把 `ResetPasswordForm.tsx` 里「重置密码」与「获取验证码」按钮的 `aria-disabled` 临时改回 `disabled`，`make e2e E2E_ARGS="e2e/forgot-password.spec.ts --grep 焦点"` | 4 条焦点用例全部失败：`Expected: focused / Received: inactive`，DOM 为 `<button disabled type="button" …>60 秒后重发</button>`（`forgot-password.spec.ts:682`、`:700`、`:721`、`:735`）。用 `git checkout --` 还原，`git status` 干净 |
| `openspec validate add-password-reset --strict` | `Change 'add-password-reset' is valid` |
| `.sdd/scripts/check.sh` | schema 通过；`validate --all --strict` 5 项通过；`validate --archived` 11 项通过；`✓ 规格校验全部通过` |
| gitleaks（docker `zricethezav/gitleaks:v8.30.1 git . --config .gitleaks.toml --redact --no-banner`，与 `.github/workflows/ci.yml` 同一调用） | `335 commits scanned.`、`no leaks found` |
| `pnpm --dir apps/web audit --audit-level=high`（CI 里另有的一步） | `No known vulnerabilities found` |
| Scenario 追溯（一次性脚本，已删除）：逐条取 specs 中的 Scenario 名，在 `apps/web/src` 与 `apps/web/e2e` 的测试文件里做字面搜索 | 72 条，71 条命中，1 条见上表说明 |
| `sanitizeNextPath` 对非字符串入参的行为（把函数逻辑原样贴进 `node -e` 复现） | 数字、数组、对象都抛 `TypeError: raw.startsWith is not a function`，见 SUGGESTION 1 |

**重点核对（任务书逐项）**

| 核对项 | 证据 | 结论 |
|---|---|---|
| 第 1 次 WARNING 1：本分支包含最新 origin/main | 见上表，合并提交 `43cad80`，`make check` 在合并后的树上 exit 0 | 已消除 |
| 第 1 次 WARNING 2：焦点留在被点击的按钮上 | 实现：冷却期的「获取验证码」与提交期间的「重置密码」用 `aria-disabled`、不用 `disabled`（`ResetPasswordForm.tsx:209-219`、`:241-247`），点击在 `onClick`（`:211-214`）与 `handleSubmit` 第一行（`:125`）拦截；e2e 在 Chromium 里用 `toBeFocused()`（Playwright 以元素是否为 `document.activeElement` 判定）断言重置失败、发码失败进入冷却、发码成功进入冷却后焦点仍在按钮上，并断言冷却期间在焦点所在的按钮上按 Enter 与空格不再发请求（`e2e/forgot-password.spec.ts:682-760`）；上表的变异检查证明这 4 条在回到 `disabled` 时失败；组件用例断言按钮有 `aria-disabled` 而没有 `disabled`、冷却期点击不再调用动作、提交期间在输入框按 Enter 不再调用动作也不弹校验提示（`ResetPasswordForm.test.tsx`）；`a11y.spec.ts` 的 axe 检查（含冷却态，浅色与深色）在 204 条里通过；CSS 为 `.getCodeButton[aria-disabled='true']` 补了禁用样式并排除悬停 | 已消除 |
| 非字符串入参不再 500 | `validation.ts:4-6` `normalizeCode(raw: unknown)` 非字符串返回空串；`:9-15` `validatePassword(raw: unknown)` 非字符串当空串（提示「密码至少需要 8 位」）；`isValidEmail` 与 `validateNickname` 原本就按 unknown 处理；`resetPasswordAction`（`reset-password.ts:21-39`）与 `registerAction`（`register.ts:29-32`）都先过校验，`.trim()` 只在校验通过之后才碰到字符串；用例：`reset-password.test.ts`（缺 code、code 为数字、缺 newPassword、newPassword 为数组、缺 email，均返回校验提示、替身没有收到请求）、`register.test.ts`（缺 code、缺 password）、`validation.test.ts`（`normalizeCode`、`validatePassword`、`validateReset`、`validateRegister`）。`next` 字段不在这次范围内，见 SUGGESTION 1 | 已消除（`code`、`newPassword`、`email`） |
| 第 1 次 SUGGESTION 1：`client.ts` 过期注释 | `grep` 无「sendCode/register/login」，`IP_KEYED_OPS`（`:17`）含 `resetPassword` | 已消除 |
| 第 1 次 SUGGESTION 2：两条 375 × 320 Scenario 与测试一致 | 规格 GIVEN 为「按钮下边缘距视口下沿 8 CSS 像素」，WHEN 含「等待页面滚动停止」；`e2e/forgot-password.spec.ts:516-578` 两条都先用辅助函数把按钮放到距视口下沿 8 像素，点击后 `waitForScrollStop`，再断言提示与按钮同屏；「滚到最底部」的用例已删，规格、design D6、测试策略表、plan.md 里没有残留（`grep` 只在 verification.md 的历史记录里出现） | 已消除 |
| 第 1 次 SUGGESTION 3 与 4 | 3 见上；4 的可修小项（重复 `normalizeCode`、`resetPasswordSample` 未被使用、解释「是什么」的注释）已处理，`resetPasswordSample` 现在被 `client.test.ts:488` 使用；其余按上面「第 1 次 verify 之后的处理」表里写明的理由保留 | 已消除或理由成立 |
| 登录、注册、注销不受影响 | `git diff f529013 HEAD` 里既有测试只改了签名与断言方式，没有删除既有 Scenario 的断言；`make check`、`make e2e` 全绿 | 通过 |

**CRITICAL（0）**

无。

**WARNING（0）**

无。

**SUGGESTION（3）**

1. **`resetPasswordAction` 成功后的 `next` 对非字符串不设防。** `reset-password.ts:49` 把 `input.next` 交给 `resetLoginPath`，后者调用 `sanitizeNextPath(raw: string | null | undefined)`（`next-path.ts:8-22`），对数字、数组、对象会在 `raw.startsWith` 处抛 `TypeError`；此时 `api.resetPassword` 已经成功，所以伪造请求得到 500，密码已被改掉。只有手工伪造 Server Action 请求且握有有效验证码的人才能触发，没有数据外泄，正常页面传来的 `next` 一定是字符串或缺失；`registerAction`（`register.ts:87`）与登录动作的 `redirect(sanitizeNextPath(input.next))` 早已是同样的形态，不是这次修复引入的。建议后续把 `sanitizeNextPath` 的入参改为 `unknown` 并当空值处理（与 `normalizeCode` 同样做法），三个动作一起受益，各补一条用例。不阻塞。
2. **修复报告里留给 owner 的两项**：把「提示出现后焦点仍在触发它的按钮上」升格为 Scenario（现在是 design D5 的决定，由 e2e 支撑用例钉住，不进归档后的主规格）；注册页「获取验证码」冷却后焦点同样落回 `BODY`（`RegisterForm.tsx:258` 的 `disabled`），登录页没有这个问题。这两项都不在本 change 范围内，建议另起 change 与下面的小项一起处理。
3. **已分诊并写明理由而保留的小项**：发码动作本身被拒绝时按钮静默恢复（注册页同样）、`noValidate` 只在重置表单、`.forgotEntry` 类名被「返回登录」复用、「忘记密码？」与「返回登录」紧贴按钮的视觉间距、两个滚动 effect 重复读取 `matchMedia`、`ResetPasswordForm.tsx:81`、`:179`、`:222` 的少量注释偏向描述「是什么」（arch.md §4 要求只写为什么；注册页同样写法）。

**未验证的项**

- `docs/baseline/design.md` §10「放大浏览器字号到 200% 后内容不丢失、不重叠」：重置页没有自动化覆盖，本次也没有人工检查（站点外壳的 e2e 只覆盖首页在 320px 宽放大根字号后无横向滚动）；320px 无横向滚动条已由 e2e 覆盖。与第 1 次相同，不作为本次的阻塞项。
- iOS Safari 真机与软键盘弹出时的表现：属于 Human Acceptance，由 owner 发布后用自己的账号验收（见「## Human Acceptance」），结果届时补记。

**最终评估**：无 CRITICAL，无 WARNING，3 条建议。已具备归档条件；发布后的 iPhone 验收由 owner 用自己的账号完成，不阻塞归档与 PR。

## Baseline Compliance
<!-- verify 阶段对照适用基线的核对结果：| 基线条款 | 证据 | 结论 | -->

第 1 次（2026-12-24 20:13 +0800，树 `f529013`，新上下文）。结论：没有未批准的偏离；1 处实现与 change 自己的 design.md D5 不符（OpenSpec Verify 的 WARNING 2），1 处分支未含最新主干（WARNING 1，不是对基线的偏离）。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §1 技术栈与版本 | `git diff 402327d HEAD --stat` 没有 `package.json`、`pnpm-lock.yaml`、`apps/api`、`deploy` 的改动 | 符合 |
| arch.md §2 绿灯与测试不访问外部 | `make check` exit 0；`make e2e` 201 passed；全部用例走测试替身，没有访问 AWS 与线上认证服务 | 符合 |
| arch.md §3 前端结构与依赖规则 | 页面在 `app/forgot-password/`，逻辑在 `features/account/`，页面只经 `@/features/account` 的索引导入；认证调用只经手写的 `lib/auth-api/`，没有散落 `fetch`；`components/` 与 `styles/` 无改动；ESLint 边界规则在 `make check` 通过 | 符合 |
| arch.md §3 接口约定、OpenAPI | `make check` 的 `api-contract` 输出 `Contract check PASSED`，博客后端无改动 | 符合 |
| arch.md §4 TypeScript | `tsc --noEmit` strict 通过；新增源文件 `grep` 无 `any`、`@ts-ignore`、`eslint-disable` | 符合 |
| arch.md §4 注释只写为什么 | `ResetPasswordForm.tsx:25`、`:44`、`:84` 等有少量解释「是什么」的注释，与既有注册页写法一致 | 轻微不符，不构成偏离（SUGGESTION 4） |
| arch.md §4 日志与脱敏（BR-9） | 新增的两个动作、表单、页面没有日志调用；日志探针单测与 e2e 服务端输出搜索都没有凭据 | 符合 |
| arch.md §5 测试分层与可追溯 | 72 条 Scenario 都有自动化测试，71 条名称原样出现在测试名，1 条（既有）靠 describe 里的 Requirement 名；e2e 含 axe | 符合 |
| arch.md §7 账号 | 重置不产生会话 Cookie（e2e 断言）；Origin 校验两道（`proxy.ts`、`rejectIfCrossSite`）；服务密钥只在服务端（`credentials.spec.ts` 含 `/forgot-password`）；转发访客自己的来源地址（`client.ts:53-60`） | 符合 |
| arch.md §8 发布与回滚 | 本 change 不发布；回滚方式在 design.md Migration Plan | 符合（未涉及） |
| arch.md §9 工具链排除目录 | 没有新增目录与工具；本次验证用的一次性文件已删除，`git status` 干净 | 符合 |
| arch.md §10 影响清单 | proposal Impact 逐项回答；无迁移、契约、设施、成本、队列、依赖变化，与 `git diff` 一致 | 符合 |
| docs/baseline/design.md §2 令牌与 §2.4 对比度 | 新增 CSS 只用 `var(--space-*)`、`--text-sm`、`--accent-text`；`src/styles` 契约测试（`no-hardcoded-values`、`tokens`）在 `make check` 通过；`e2e/a11y.spec.ts` 浅色与深色 axe 含错误态与 `/login?reset=1` 通过 | 符合 |
| docs/baseline/design.md §5 组件与模式 | 每屏一个主要按钮（「重置密码」），「获取验证码」为次要按钮；输入框有显式 label、错误经 `aria-describedby` 关联；提示条用既有 `FormAlert` 与 `.successNotice`；链接由全局 `a` 规则保持下划线 | 符合 |
| docs/baseline/design.md §6 交互与状态 | 外部服务失败、超限、验证码错误都就地提示，输入保留，可立即重试（`resilience.spec.ts`、`forgot-password.spec.ts`） | 符合 |
| docs/baseline/design.md §7 可访问性 | 键盘完成全部操作与 2px 焦点环（`keyboard.spec.ts`）；提示的 live region；`prefers-reduced-motion`（组件与 e2e 各一条）；状态不只靠颜色。焦点：提交失败与冷却后按钮被禁用，焦点落回页面起点（Chromium 探针） | 部分不符：D5 的「焦点留在按钮上」不成立，见 OpenSpec Verify 的 WARNING 2，待 owner 选择；不是对基线条款的明文偏离，但影响键盘重试 |
| docs/baseline/design.md §8 响应式 | 320px 无横向滚动条（`responsive.spec.ts`）；375 × 320 提示与按钮同屏（`forgot-password.spec.ts`） | 符合 |
| docs/baseline/design.md §9 文案 | 简体中文，无感叹号与表情符号，「6 位」「64 位」前后有空格；发码提示按 D7；按钮用动词 | 符合 |
| docs/baseline/design.md §10 走查清单 | 令牌、浅色与深色、键盘、320px、标题层级（每页一个 h1）、label、reduced-motion、axe 都有证据；**「放大浏览器字号到 200%」没有自动化与人工证据** | 一项未验证（200% 字号），其余符合 |
| prod.md §3 能力地图 | 只改 `account` 一行，补「重置密码」（`e36e294`），与 design.md 一致；`git diff` 没有别的基线文件变化 | 符合 |
| prod.md §4 BR-9 个人信息最小化 | 站点不存邮箱、密码、验证码；地址里只出现 `reset=1` 与 `next`（`credentials.spec.ts` 逐个检查流程中的全部地址） | 符合 |
| prod.md §4 BR-10 外部集成规则 | 沿用已批准的账号集成；凭据只在服务端；认证服务异常时其他页面不受影响（既有用例「公开页面不受影响」通过） | 符合 |
| prod.md §4 BR-11 用量上限 | 站点不设额度，转发访客来源地址使「我的秘书」的限额按访客计（e2e 与 `client.test.ts`） | 符合 |
| prod.md §8 AC-3 | 发码与重置的服务异常、超限、验证码错误场景覆盖「看到什么、输入保留、可重试」 | 符合 |
| prod.md §8 AC-1、AC-2、AC-4、AC-5、AC-6 | design.md 已写明不适用或部分不适用（重置页是公开页，不展示内容，无站点侧成本，不保存个人数据） | 不适用 |
| docs/sdd/sdd-standard.md 提交与流程约定 | 规划产物用 `docs(spec)`、基线小改动用 `docs(baseline)`、代码用 `feat`/`test`/`fix`/`refactor`；规格 delta 通过 `openspec validate --strict`；`openspec/specs/` 没有手改（`git diff 402327d HEAD -- openspec/specs` 为空）；没有写 `docs/superpowers/` | 符合 |

第 2 次（2026-12-24 21:53 +0800，树 `04d677e`，新上下文）。结论：没有未批准的偏离；第 1 次的两处不符都已消除。下表只列有变化的行，其余行与第 1 次一致，证据由本次重跑的 `make check`（exit 0）、`make e2e`（204 passed）、`openspec validate --strict` 与 `.sdd/scripts/check.sh` 继续支持。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| docs/baseline/design.md §7 可访问性（焦点） | 冷却期的「获取验证码」与提交期间的「重置密码」用 `aria-disabled`，焦点留在被点击的按钮上；Chromium e2e 用 `toBeFocused()` 断言 4 处（`forgot-password.spec.ts:682`、`:700`、`:721`、`:735`），把 `aria-disabled` 临时改回 `disabled` 后这 4 条失败（`Expected: focused / Received: inactive`）；键盘 e2e 与 axe（含冷却态、浅色与深色）通过 | 符合（第 1 次的「部分不符」已消除） |
| arch.md §4 注释只写为什么 | 第 1 次指出的 `:25`、`:44`、`:84` 处解释「是什么」的注释已删；`:81`、`:179`、`:222` 仍有少量偏描述的注释，与注册页写法一致（OpenSpec Verify 第 2 次的 SUGGESTION 3） | 轻微不符，不构成偏离 |
| arch.md §1 技术栈与版本 | `git diff origin/main HEAD --name-only` 在 `apps/web/package.json`、`apps/web/pnpm-lock.yaml`、`apps/api`、`deploy`、`.github` 下为空；`pnpm audit --audit-level=high` 无已知漏洞 | 符合 |
| arch.md §2 绿灯与测试不访问外部 | `make check` exit 0（Vitest 721 个用例，`deploy-check` 63 / 0）；`make e2e` 204 passed；全部用例走测试替身，没有访问 AWS 与线上认证服务 | 符合 |
| arch.md §5 测试分层与可追溯 | 72 条 Scenario 都有自动化测试，71 条名称原样出现在测试名，1 条（既有）靠 describe 里的 Requirement 名 | 符合 |
| arch.md §4 日志与脱敏（BR-9） | `make e2e` 服务端输出 20 行，对 7 个测试凭据字符串搜索 0 命中；gitleaks 335 个提交 no leaks found | 符合 |
| prod.md §3 能力地图 | 相对 origin/main 只改了 `docs/baseline/prod.md` 里 `account` 一行，补「重置密码」，与 design.md 一致 | 符合 |
| docs/sdd/sdd-standard.md 提交与流程约定 | `openspec/specs/` 相对 origin/main 无改动；没有写 `docs/superpowers/`；规格 delta 通过 `validate --strict` | 符合 |
| docs/baseline/design.md §10 走查清单（200% 字号） | 仍没有自动化与人工证据 | 一项未验证，其余符合（与第 1 次相同） |

## Human Acceptance
<!-- 关键功能必填：验收人、时间、步骤、结论 -->

### 关键代码 review

- 验收人：owner。时间：2026-12-24。出处：Orca item「博客：忘记密码」，问「关键代码 review 的结论是?」，owner 答复「通过」。
- 说明：owner 答复时对照的是第 1 次 verify 报告列出的关键文件（树 `f529013`）。这之后的修复提交（`cd39cc6`、`1edb9ce`、`b406b46`、`5788316`、`becae77`、`ac38357`）是在这个答复之后由实施会话做的，owner 是否复看由 owner 决定；本节不替 owner 声明它们已被 review。

### 线上验收（iPhone 真机）

- 状态：已验收，结果见下一条；本条其余文字是归档时的原定内容。由 owner 在发布（合并后自动发布）之后，用自己的账号在 iPhone 上验收，结果届时补记到这里（会真的发邮件、改密码，只用自己的账号），内容含：获取验证码的提示与按钮在软键盘弹出时是否同屏、重置失败的提示与按钮是否同屏、点击后焦点与键盘重试、重置成功后登录页的提示、用新密码登录。结果届时由 owner 或其授权的人补记到这里（验收人、时间、步骤、结论）。
- 结果：通过（整体）。验收人：owner；时间：2026-12-24 22:46 答复。依据：owner 在 curryxu-Login模块 的聊天里说「都测试过了」，当时问的是用测试账号在线上注销、用自己的账号在手机上走一遍忘记密码。上一条所列分项（同屏、焦点与键盘重试、重置成功提示、新密码登录）没有单独结果。补记（change fix-ci-compose-and-web-followups）：依据由协调者转述，补记时未独立核实。
