# Verification: fix-register-nickname

## Implementation Evidence

### 基本信息

- 时间：2026-12-23 21:38（+0800）
- 被验证的 commit：`e6d4c2b`（代码与测试的最后一个提交；下列全部命令都在这个提交上、工作区干净时由控制者亲自运行，不引用子 Agent 的自述）
- 分支 `feature/fix-register-nickname`，基线修订 `x-baseline-rev: 9dabdfc`（`git diff --quiet 9dabdfc HEAD -- docs/baseline docs/sdd/sdd-standard.md` 退出码 0，规划后基线没有变化）
- 实施方式：按 plan.md 的 5 个 Task，用 superpowers:subagent-driven-development（每个 Task 一个实现者、一个任务评审者，最后一次整分支评审加一次修复轮与范围评审），每个 Task 走 TDD；Task 5 由控制者亲自做
- 提交（`git log --oneline 406e80c..HEAD`）：
  - `69f3e76` docs(spec): plan fix-register-nickname
  - `9d0228d` docs(spec): approve fix-register-nickname
  - `82c47e4` fix(web): ask for a nickname on the register page and send it
  - `d105d89` fix(web): check the nickname's forbidden characters after trimming, like the service
  - `5207ce0` docs(spec): put the line separator inside the nickname in the long-and-newline scenario
  - `aed9902` fix(web): show the account service's nickname error under the nickname field
  - `737fb01` test(web): make the auth stub require and validate the nickname like the real service
  - `f11713c` test(web): fill the nickname in the register end-to-end flows
  - `7854e14` docs(deploy): mention the nickname in the manual account smoke steps
  - `e6d4c2b` test(web): close the final review's nickname retention gap and tidy the nickname tests

### 命令与结果

| 命令 | 结果 |
|---|---|
| 基线检查：`pnpm --dir apps/web exec vitest run`（动工前） | `Test Files 55 passed (55)`、`Tests 464 passed (464)` |
| `make check`（`e6d4c2b`，退出码 0） | `api-contract` 通过（`Contract check PASSED`）；ruff `All checks passed!`、`48 files already formatted`；eslint 与 `prettier --check` 无输出并 `All matched files use Prettier code style!`；mypy `Success: no issues found in 48 source files`；`tsc --noEmit` 无输出；pytest `77 passed`；Vitest `Test Files 55 passed (55)`、`Tests 526 passed (526)`；`pnpm build` 与两个 `docker build` 成功；`deploy-check` 通过（镜像检查 ①至⑦ 全部通过，`deploy/tests/run.sh` `通过 61 / 失败 0`） |
| `make e2e`（`e6d4c2b`，退出码 0） | `Running 148 tests using 1 worker`，`148 passed (48.9s)` |
| `docker run --rm -v <worktree> -v <主仓库>/.git ... zricethezav/gitleaks:v8.30.1 git . --config .gitleaks.toml --redact --no-banner`（与 CI 同一调用，本机没有 gitleaks，工作区是 worktree 所以挂载主仓库的 `.git`；扫描到 `e6d4c2b`，不含本文件的提交） | `263 commits scanned.`、`no leaks found` |
| 同一条 gitleaks 命令，在含本文件第一版的提交 `74c82ab` 之后重跑 | `264 commits scanned.`、`no leaks found`（不含记录这一行的提交） |
| `openspec validate fix-register-nickname --strict` | `Change 'fix-register-nickname' is valid` |
| `.sdd/scripts/check.sh` | `Totals: 5 passed, 0 failed (5 items)`（活动）、`Totals: 8 passed, 0 failed (8 items)`（归档）、`✓ 规格校验全部通过` |
| `git diff --stat 9d0228d..HEAD`（对照子 Agent 的自述核对改了哪些文件） | 22 个文件：`apps/web` 的 `e2e/`（5 个 spec）、`src/features/account/`、`src/lib/auth-api/`、`src/testing/auth-stub/`，加 `deploy/README.md` 一行，以及 plan.md、spec.md 的澄清各一处；没有 package 文件、样式文件、后端或 `openspec/specs/` 的改动 |

不访问 AWS：全部测试只用测试替身，没有任何 AWS 调用，也没有访问线上认证服务（arch.md §2）。

### TDD 的红灯证据（来自各 Task 实现者的报告；任务评审者逐个核对过报告里的 RED/GREEN 命令与输出，控制者本人完整读过 Task 1 的报告，其余以评审者的核对和最终树的绿灯为准，这些红灯数字属于子 Agent 自述，不当作最终证据）

| Task | 红灯（实现前） | 绿灯（实现后） |
|---|---|---|
| Task 1 A（规则） | `validation.test.ts`：20 failed / 18 passed，`validateNickname is not a function` | 38 passed |
| Task 1 B（请求） | `register.test.ts`、`client.test.ts`：2 failed（`expected undefined to be '小艾'`） | 46 passed |
| Task 1 C（注册页） | `RegisterForm.test.tsx`：11 failed，`Unable to find a label with the text of: 昵称` | `src/features/account`、`src/lib/auth-api` 285 passed；`make lint typecheck test` 退出码 0 |
| Task 1 修复轮 | 先改测试（U+2028 在中间；两端的 U+2028 被 `trim()` 去掉所以合格），再改代码 | 503 passed |
| Task 2 | `errors.test.ts`、`register.test.ts`、`RegisterForm.test.tsx` 共 7 条新用例失败 | 515 passed |
| Task 3 | `src/testing/auth-stub`：9 failed（缺昵称得到 201、昵称不修剪、顺序不对） | 44 passed |
| Task 4 | `make e2e E2E_ARGS="e2e/register.spec.ts"`：5 failed / 3 passed（页面提示「请输入昵称」） | register.spec.ts 14 passed；完整 `make e2e` 148 passed |

### Scenario → 测试覆盖表

测试名都含 Requirement 与 Scenario 名。「单元」是同目录的 Vitest，「e2e」是 `apps/web/e2e/` 的 Playwright。

| Requirement / Scenario | 证明它的测试 |
|---|---|
| 邮箱验证码注册并自动登录 / 注册成功并自动登录 | `actions/register.test.ts`「邮箱验证码注册并自动登录 / 注册成功并自动登录」；`e2e/register.spec.ts`「…/ 注册成功并自动登录」「…/ 注册成功后访问 /account 显示昵称」 |
| …/ 昵称首尾空白被去掉 | `actions/register.test.ts`「…/ 昵称首尾空白被去掉」；`e2e/register.spec.ts`「…/ 昵称首尾空白被去掉」 |
| …/ 昵称输入框位于验证码与密码之间 | `components/RegisterForm.test.tsx`「…/ 昵称输入框位于验证码与密码之间」（`input` 顺序、标签、`autocomplete`、无提示文字）；Tab 顺序用例 |
| …/ 验证码错误时不创建账号 | `actions/register.test.ts`、`RegisterForm.test.tsx`、`e2e/register.spec.ts`「…/ 验证码错误时不创建账号」「…/ 验证码错误后访问 /account 被引导到 /login」 |
| 发送注册验证码 / 昵称为空不影响获取验证码 | `RegisterForm.test.tsx`「发送注册验证码 / 昵称为空不影响获取验证码」 |
| 发送注册验证码 / 邮件发送失败时可立即重试（含昵称保留） | `RegisterForm.test.tsx`「发送注册验证码 / 邮件发送失败时可立即重试」（四个输入框保留，含昵称） |
| 发送注册验证码 / 其余四个 Scenario（既有） | `RegisterForm.test.tsx`、`actions/send-code.test.ts` 的既有用例，未改动且通过 |
| 注册输入校验 / 密码过短、密码缺少数字、密码超过 64 位、验证码不是 6 位数字、邮箱格式错误、多个问题只提示第一个 | `validation.test.ts`「注册输入校验」（既有用例补了合格昵称；「多个问题」补了昵称留空）；`RegisterForm.test.tsx`「注册输入校验 / 密码过短」 |
| 注册输入校验 / 昵称为空、昵称只有空格、昵称超过 20 个字符、恰好 20 个字符的昵称可以注册、表情按一个字符计算、昵称含换行类字符、昵称既含换行又超长时提示换行 | `validation.test.ts`「注册输入校验 / 昵称」（表驱动：空、全角空格与 NBSP、20 与 21 个汉字、20 与 21 个「😀」、U+2028、U+2029、U+0085、U+007F、`\n`、`\t`、两端的 U+2028 合格）；`actions/register.test.ts`「…/ 昵称内部空格保留」「…/ 昵称为空」「…/ 昵称含换行类字符」；`RegisterForm.test.tsx`「…/ 昵称为空」「…/ 昵称超过 20 个字符」；`e2e/register.spec.ts`「…/ 昵称为空」「…/ 昵称含换行类字符」「…/ 表情按一个字符计算」 |
| 注册输入校验 / 昵称先于密码检查 | `validation.test.ts`「注册输入校验 / validateRegister 含昵称」；`actions/register.test.ts`、`RegisterForm.test.tsx`「…/ 昵称先于密码检查」 |
| 认证服务异常时的表现 / 注册时认证服务返回服务端错误（含昵称保留） | `actions/register.test.ts`、`RegisterForm.test.tsx`「认证服务异常时的表现 / 注册时认证服务返回服务端错误」 |
| 认证服务拒绝昵称时就地提示 / 昵称被认证服务拒绝 | `lib/auth-api/errors.test.ts`（数组、字符串、英文、混有其他消息的数组都识别，`message` 为页面自己的文案，登录操作与其他 400 不带 `field`）；`actions/register.test.ts`（替身 400 数组）；`RegisterForm.test.tsx`（显示在昵称框下、聚焦、四个输入框保留）；`e2e/register.spec.ts`「认证服务拒绝昵称时就地提示 / 昵称被认证服务拒绝」（页面里没有「名字」二字） |
| 认证服务拒绝昵称时就地提示 / 改正昵称后重新提交 | `RegisterForm.test.tsx`（第二次调用 `registerAction`）；`e2e/register.spec.ts`「…/ 改正昵称后重新提交」 |
| 认证服务拒绝昵称时就地提示 / 其他原因的 400 不显示在昵称框下 | `errors.test.ts`、`register.test.ts`、`RegisterForm.test.tsx`；`e2e/register.spec.ts`「…/ 验证码错误时不创建账号」（昵称框无 `aria-invalid`） |
| 测试替身（非 Scenario） | `testing/auth-stub/server.test.ts`「认证服务替身契约 / 昵称规则与真实服务一致」；`cli.test.ts` 冒烟请求带昵称 |
| 其他注册 e2e 流程（非 Scenario） | `login.spec.ts`、`credentials.spec.ts`、`rate-limit-headers.spec.ts`、`keyboard.spec.ts` 里填写注册表单的步骤已补昵称，随 `make e2e` 通过 |

### 截图（协调者要求，存在被忽略的 `.superpowers/reports/`，不进仓库）

用一个临时 Playwright 用例（用后已删除，工作区干净）、浅色外观、640 × 820 视口、与 `make e2e` 同一套站点与替身截取：

- `fix-register-nickname-register-light.png`：注册页，含「昵称」框，位于验证码与密码之间，没有提示文字。
- `fix-register-nickname-nickname-error.png`：昵称框下出现「昵称最多 20 个字符」，框获得焦点。
- `fix-register-nickname-nickname-error-from-service.png`：替身以 400 数组消息拒绝昵称，框下显示页面自己的「昵称需要 1 到 20 个字符，不能包含换行」，边框为错误色。

### 过程中的决定与偏差

- **G1 之后的改动**：owner 2026-12-23 的答复把 D6 改为显示页面自己的文案，并接受 D1 至 D9；已写进 design.md、spec、tasks、plan，提交 `9d0228d`。
- **规格澄清**（提交 `5207ce0`）：规划里的测试用例「21 个汉字 + 末尾的 U+2028 → 提示换行」与服务端语义冲突——服务端先 `trim()` 再检查，`trim()` 会去掉两端的 U+2028，所以两端的 U+2028 是合格的。实现者最初为通过该用例改成检查未修剪的值，控制者裁定以服务端语义为准：规格场景与 plan 改为 U+2028 位于第 10 与第 11 个汉字之间，并加「两端的 U+2028 合格」用例，由 `d105d89` 修正代码。行为意图没有变。
- **测试里的不可见字符**写成 `String.fromCodePoint(0x....)`：创作工具会把 `\u` 转义改成不可见的字面字符。
- **整分支评审的发现**：1 条 Important（`RegisterForm.test.tsx`「邮件发送失败时可立即重试」没有断言昵称保留，Task 1 评审漏看）已在 `e6d4c2b` 修复，4 条 Minor 一并处理；修复轮的范围评审结论为全部解决。
- Task 1 到 Task 4 之间 `make e2e` 按计划为红，Task 4 之后恢复；上表是最终树的结果。

### 基线自检（design.md 的 Baseline Compliance 表）

| 基线条款 | 自检 | 结论 |
|---|---|---|
| arch.md §1 技术栈 | `git diff --stat` 没有 package.json、锁文件的改动 | 符合 |
| arch.md §2 绿灯与测试不访问线上服务 | `make check`、`make e2e` 退出码 0；测试只用替身 | 符合 |
| arch.md §3 前端结构、接口约定 | 改动在 `features/account/`、`lib/auth-api/`；`components/form/TextField` 原样复用；`make api-contract` 无差异 | 符合 |
| arch.md §4 TypeScript、日志 | `tsc --noEmit`、`eslint` 通过；代码审阅：新代码没有日志调用，昵称与请求体不写日志 | 符合 |
| arch.md §5 测试分层与可追溯 | 见 Scenario → 测试覆盖表 | 符合 |
| arch.md §7 账号与会话 | `registerAction` 先做来源校验的顺序未变；令牌与 Cookie 处理没有改动 | 符合 |
| arch.md §8 发布 | 没有部署，也没有调用 AWS；发布由 owner 决定 | 符合 |
| arch.md §9 工具链排除目录 | 没有新增目录与工具；临时截图用例已删除 | 符合 |
| docs/baseline/design.md §2、§5、§6、§7、§9 | 没有新增 CSS，`no-hardcoded-values` 契约测试在 `make check` 的 Vitest 里通过；截图可见带边框、显式标签、错误就地显示；`a11y.spec.ts` 对 /register 的 axe 检查在 `make e2e` 里通过；文案取自 App 与 owner 指定 | 符合 |
| prod.md §4 BR-8、BR-9、BR-10 | 昵称只发给「我的秘书」，博客不存不记日志；失败时用户看到原因并可重试 | 符合 |

### 第 1 次 verify 之后的修复（2026-12-23，回到实现处理 W1、S1、S2）

owner 2026-12-23 在 Orca item「博客上线前准备」上答复：「W1、S2 补文档，S1 也修（缺昵称当空值处理），快速 verify 后开 PR」。下面是对三条发现的处理；之后由另一个新会话补跑第 2 次 verify，本节不替代它。

| 发现 | 处理 | 提交 |
|---|---|---|
| W1 | design.md 补 D10（禁用字符检查对 `trim()` 之后的值做，规格场景里 U+2028 的位置，来源「Agent 自定，owner 2026-12-23 接受」） | 含本节的 docs(spec) 提交（`316c0b4` 之后的第一个提交，哈希见 `git log`） |
| S1 | 先写失败的测试，再改 `validateNickname`、`isValidEmail`（参数改为 `unknown`，非字符串当空值）；design.md 补 D11，Test Strategy 补一行 | `316c0b4` fix(web) |
| S2 | delta spec 补 MODIFIED 需求「注册须同意协议」（四个 Scenario 原文照抄，只在「未勾选时提交注册」的前提里补上「昵称」）；design.md Test Strategy 补一行；plan.md 的需求计数同步 | 含本节的 docs(spec) 提交（`316c0b4` 之后的第一个提交，哈希见 `git log`） |

**S1 的红灯与绿灯（本次由我亲自运行，不是子 Agent 自述）**

- 红灯（只有新增的测试、`validation.ts` 未改时）：`pnpm --dir apps/web exec vitest run src/features/account/validation.test.ts src/features/account/actions/register.test.ts` → `Test Files 2 failed (2)`、`Tests 15 failed | 55 passed (70)`；失败原因都是 `TypeError: Cannot read properties of undefined (reading 'trim')` 或 `raw.trim is not a function`（调用栈 `validateNickname` / `isValidEmail` ← `validateRegister` ← `registerAction`），不是拼写错误。15 条是：`validateNickname` 对 `undefined`、`null`、数字、数组、对象各一条；`isValidEmail` 对 `undefined`、`null`、数字、数组各一条；`validateRegister` 缺昵称、缺邮箱各一条；`validateLogin` 缺邮箱一条；`registerAction` 缺昵称、昵称为数字、缺邮箱各一条。
- 绿灯（改动 `validation.ts` 两处之后）：同一条命令 `Test Files 2 passed (2)`、`Tests 70 passed (70)`；`vitest run src/features/account` `Test Files 17 passed (17)`、`Tests 209 passed (209)`；`tsc --noEmit`、`eslint src/features/account`、`prettier --check src/features/account` 无输出或通过。
- 「昵称框下显示『请输入昵称』」：`registerAction` 对缺昵称返回 `{ ok: false, field: 'nickname', message: '请输入昵称' }`（`register.test.ts` 新用例，替身没有收到请求）；`RegisterForm` 把动作返回的 `field: 'nickname'` 显示在昵称框下并聚焦，由既有的 `RegisterForm.test.tsx`「认证服务拒绝昵称时就地提示」覆盖，没有新增组件用例。
- 不改的部分：`validateRegister` 里 `input.password.length` 对缺失的密码同样会抛错，本次没有修（D11 的备选 (d)）：新旧注册页都一直发送密码，没有现实的触发，owner 也没有要求。

**命令与结果**（在 `316c0b4` 之上、工作区含未提交的 design.md、spec.md、plan.md、verification.md 改动时运行；这些文件不参与 `make check` 与 `make e2e`）

| 命令 | 结果 |
|---|---|
| `make check`（退出码 0） | `Contract check PASSED`；ruff `All checks passed!`、`48 files already formatted`；eslint 与 `prettier --check` 通过；mypy `Success: no issues found in 48 source files`；`tsc --noEmit` 无输出；pytest `77 passed in 30.04s`；Vitest `Test Files 55 passed (55)`、`Tests 541 passed (541)`（比上次的 526 多 15 条，就是上面的 15 条新用例）；`next build` 与两个 `docker build` 成功；`deploy-check`：`check-web-image.sh` ①至⑦ 全部「通过」，`deploy/tests/run.sh` `通过 61 / 失败 0`，末行 `deploy-check 通过`（本机没有 actionlint，该步按设计跳过） |
| `make e2e`（退出码 0） | `Running 148 tests using 1 worker`，`148 passed (48.4s)`；`account_delete_failed` 日志行来自注销用例有意注入的失败 |
| `openspec validate fix-register-nickname --strict` | `Change 'fix-register-nickname' is valid` |
| `.sdd/scripts/check.sh` | `Totals: 5 passed, 0 failed (5 items)`、`Totals: 8 passed, 0 failed (8 items)`、`✓ 规格校验全部通过` |

没有重跑 gitleaks：本次只新增了测试与文档，没有新的密钥类内容；与 CI 同一调用的扫描留给第 2 次 verify。没有 AWS 调用，没有访问线上认证服务。

## OpenSpec Verify

### 第 1 次（2026-12-23 21:58 +0800，被验证的 commit e3abc49，新上下文：是）

验证者没有参与规划与实现；没有任何 AWS 调用，也没有访问线上认证服务（只用本机命令、本机 Docker，并用 Read 只读「我的秘书」工作区的 `backend/src`）。`git fetch origin` 后 `git merge-base --is-ancestor origin/main HEAD` 成立：`origin/main` 是 `406e80c`，分支领先 12 个提交、落后 0 个。`x-baseline-rev 9dabdfc` 之后 `docs/baseline`、`docs/sdd/sdd-standard.md` 没有变化（`git diff --stat 9dabdfc HEAD -- docs/baseline docs/sdd/sdd-standard.md` 无输出）。`e6d4c2b`（Implementation Evidence 的被验证提交）与 `e3abc49` 之间只有 `tasks.md` 的勾选与本文件，所以下面在 `e3abc49` 上的重跑覆盖了实现者记录的提交。工作区在全部命令跑完后仍然干净。

#### 总览

| 维度 | 状态 |
|---|---|
| Completeness | tasks 10/10 已勾选；`account` 的 4 条 MODIFIED 与 1 条 ADDED 需求、31 个 Scenario（其中 14 个新增）都有实现与自动化测试对应；4 条 MODIFIED 需求保留了基线里的全部 17 个原有 Scenario，没有丢失 |
| Correctness | 5/5 条需求有实现；新增与改动的 Scenario 都有测试；MODIFIED 块里没有基线文字之外的意外改动 |
| Coherence | 遵循 design.md D1 至 D9；代码风格与相邻文件一致；没有偏离基线 |

#### 亲自重跑的证据（commit e3abc49，工作区干净）

| 命令 | 结果 |
|---|---|
| `make check` | 退出码 0：`Contract check PASSED`；ruff `All checks passed!`、`48 files already formatted`；eslint 与 `prettier --check` 通过；mypy `Success: no issues found in 48 source files`；`tsc --noEmit` 无输出；pytest `77 passed in 32.62s`；Vitest `Test Files 55 passed (55)`、`Tests 526 passed (526)`；`next build` 与两个 `docker build` 成功；`deploy-check`：`check-web-image.sh` ①至⑦ 全部「通过」，`deploy/tests/run.sh` `通过 61 / 失败 0`，末行 `deploy-check 通过`（本机没有 actionlint，该步按设计跳过，CI 另行运行） |
| `make e2e` | 退出码 0，`Running 148 tests using 1 worker`，`148 passed (49.7s)`；`account_delete_failed` 日志行来自注销用例有意注入的失败 |
| `openspec validate fix-register-nickname --strict` | `Change 'fix-register-nickname' is valid` |
| `.sdd/scripts/check.sh` | `Totals: 5 passed, 0 failed (5 items)`、`Totals: 8 passed, 0 failed (8 items)`、`✓ 规格校验全部通过` |
| `bash deploy/tests/run.sh` | `--- 测试结果：通过 61 / 失败 0 ---` |
| `docker run --rm -v <worktree>:<worktree>:ro -v <主仓库>/.git:<主仓库>/.git:ro -w <worktree> zricethezav/gitleaks:v8.30.1 git . --config .gitleaks.toml --redact --no-banner`（与 `.github/workflows/ci.yml:92` 同一调用，本机没有 gitleaks） | `265 commits scanned.`、`no leaks found`（扫描到 e3abc49，不含本节的提交） |
| `git diff --check origin/main HEAD` | 无输出 |

#### 重点核对

- **注册请求带昵称**：`registerAction` 把 `normalizeNickname(input.nickname)`（`trim()`）放进 `api.register` 的入参（`apps/web/src/features/account/actions/register.ts:46-54`）；`AuthApi.register` 的入参类型加了 `nickname: string`（`lib/auth-api/types.ts`）；`client.ts` 未改，`call('register', { body: input })` 把整个入参对象作为请求体，所以昵称确实进入请求。测试：`register.test.ts`「昵称首尾空白被去掉」（替身收到的 `nickname` 为「小艾」）、`client.test.ts`（请求体含 `nickname: '小艾'`）、`e2e/register.spec.ts`「昵称首尾空白被去掉」（从 `stub.requests` 取请求体断言）。
- **前端规则与 `parseProfileName` 一致**（Read 了 `mysecretary/backend/src/users/profile-name.ts:5-19`）：服务端 `trim()` → 按码点计数 `[...name].length` 须为 1 至 20 → `/[\p{Cc}\p{Zl}\p{Zp}]/u` 不得命中（检查对象是去掉首尾空白后的 `name`）。站点 `validateNickname`（`validation.ts:27-34`）逐条相同：`raw.trim()`、`/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)`、`[...name].length > 20`；提示顺序为空、含禁用字符、超长。表驱动测试（`validation.test.ts:133-159`）覆盖 `'汉'.repeat(20)` 与 `'😀'.repeat(20)` 通过、21 个不通过、U+3000 与 U+00A0 视为空白、U+2028 / U+2029 / `\n` / `\t` / U+0085 / U+007F 提示换行、两端的 U+2028 被 `trim()` 去掉所以合格、「10 个汉字 + U+2028 + 11 个汉字」提示换行而不是超长。
- **校验顺序为协议、邮箱、验证码、昵称、密码**：`validateRegister`（`validation.ts:43-66`）依次检查 `agreed`、`isValidEmail`、验证码 `^\d{6}$`、`validateNickname`、密码长度与字母数字；`RegisterForm.tsx:129-135` 先查协议再调 `validateRegister`；`registerAction` 在 CSRF 之后用同一个函数再校验一次（`register.ts:28-32`）。测试：`validation.test.ts`「邮箱错误且昵称为空 → email」「验证码错误且昵称为空 → code」「昵称为空且密码 abc → nickname」、`RegisterForm.test.tsx`「注册输入校验 / 昵称先于密码检查」、`register.test.ts`「注册输入校验 / 昵称先于密码检查」。
- **服务端昵称错误显示页面自己的文案（owner 2026-12-23 的决定）**：`errors.ts:82-95` 在 `operation === 'register' && status === 400` 且消息（字符串，或数组中任一条）等于 `NICKNAME_INVALID_MESSAGES` 时返回 `field: 'nickname'`、`message: '昵称需要 1 到 20 个字符，不能包含换行'`。识别用的两条文案与服务端 `i18n/messages.ts:47-50` 的 `user.nameInvalid`（中文「名字需要 1 到 20 个字符，不能包含换行」、英文「Names must be 1 to 20 characters and can't contain line breaks」）逐字相同；`app.setup.ts:23-29` 的全局 `ValidationPipe` 没有自定义 `exceptionFactory`，所以 DTO 校验失败的 `message` 是数组，`errors.ts` 的数组、字符串、英文三种形态都认。`RegisterForm.tsx:174-178` 把 `field === 'nickname'` 的失败写进昵称框的错误并聚焦，其他失败仍走 `setFormError`。测试：`errors.test.ts`（数组、字符串、英文、混有邮箱错误的数组都识别，只含邮箱错误或验证码错误不识别，登录操作不识别）、`register.test.ts`、`RegisterForm.test.tsx:625-690`（描述文字经 `aria-describedby` 关联到昵称框、获焦、四个输入框保留）、`e2e/register.spec.ts`「昵称被认证服务拒绝」（页面里没有「名字」二字、焦点在昵称框、`/account` 被引导到 `/login?next=%2Faccount`）。截图 `.superpowers/reports/fix-register-nickname-nickname-error-from-service.png`（本地、不进仓库）显示文案在昵称框正下方，框为错误色边框并带焦点环。
- **替身规则与真实服务一致**：`testing/auth-stub/server.ts:44-53` 的 `parseProfileName` 是独立副本（不引用站点的 `validateNickname`），与服务端逐行相同；注册分支顺序为昵称、密码、验证码（`server.ts:190-218`），与真实服务一致（DTO 的 `@IsProfileName()` 先于 `AuthService.register` 里的 `assertValidPassword`、`parseProfileName`、`verificationCodes.verify`，见 `auth.controller.ts:19-31`、`auth.service.ts:47-52`）；不合格返回 400，`message` 为数组 `['名字需要 1 到 20 个字符，不能包含换行']`；账号昵称取自请求，不再取邮箱前缀（`state.ts:105` 的邮箱前缀只用于 `seedUser` 没给昵称时，与注册无关）。`server.test.ts:450-610` 覆盖缺失、空串、纯空格、21 个汉字、U+2028、`\n`、20 个表情、两端空格、末尾 U+2028、顺序两条。
- **登录、账号页、注销未受影响**：`git diff --name-only 406e80c HEAD -- apps/web/src` 只有注册相关的 14 个文件，没有登录、账号页、注销的源文件；`errors.ts` 的新分支只在注册操作的 400 上生效，`errors.test.ts` 有「login 400 含昵称拒绝文案 → 无 field」；`e2e` 里 `login.spec.ts`、`account.spec.ts`、`account-deletion.spec.ts`、`session.spec.ts` 全部在 148 条里通过（`login.spec.ts` 的改动只在「注册入口保留来源页」那条的注册步骤，其中一处断言从 `alice` 改为 `小艾`；其余登录、账号页、注销的用例未改动）。
- **`deploy/README.md` 冒烟步骤已补昵称**：账号流程第 2 步改为「把邮件里的验证码、自己取的昵称（1 至 20 个字符）和密码填进注册表单」（`deploy/README.md:311`）；README 其余提到注册的地方（266 行的 `GET /register` → 200、317 行的验收清单）与昵称无关；`deploy/smoke.sh:173`、`scripts/check-web-image.sh` 只 GET `/register`，不提交表单；`bash deploy/tests/run.sh` 仍 61 / 0。
- **分支含最新 `origin/main`**：见上。
- **没有新增日志、依赖与样式**：`register.ts`、`validation.ts`、`errors.ts` 里没有 `logger.` 或 `console.`；`git diff --stat 406e80c HEAD` 没有 package 文件、锁文件、CSS 与 `openspec/specs/` 的改动；`no-hardcoded-values` 契约测试在 Vitest 的 526 条里通过。

#### Design Adherence：D1 至 D9

| 决定 | 实现是否遵循 | 说明 |
|---|---|---|
| D1 昵称框在验证码与密码之间，无提示文字，`autoComplete="nickname"`，不设 `maxLength` | 是，`RegisterForm.tsx:248-255`，`TextField` 不支持 `maxLength`，也没有提示 | 截图可见顺序与标签；`RegisterForm.test.tsx:487`「昵称输入框位于验证码与密码之间」 |
| D2 规则与 `parseProfileName` 逐条一致 | 是 | 见「重点核对」；实现者发现「21 个汉字 + 末尾 U+2028」的规划用例与服务端语义冲突，改了规格场景与测试（见 W1） |
| D3 顺序与「获取验证码」不检查昵称 | 是，`handleSendCode` 只查协议 | `RegisterForm.test.tsx:558`「昵称为空不影响获取验证码」 |
| D4 文案取自 App | 是，三条文案与 design.md 一致 | 没有读 App 的 Dart 源码，文案来源以 design.md 记录为准（见「未核对的部分」） |
| D5 校验放 `validation.ts`，动作再校验，客户端入参加 `nickname` | 是 | 见 S1：动作端的校验对缺失字段会抛错而不是返回提示 |
| D6 就地显示服务端昵称错误，页面自己的文案 | 是 | 见「重点核对」 |
| D7 替身独立实现、顺序、数组形态 | 是 | 见「重点核对」 |
| D8 协议升版不影响博客 | 本 change 没有碰协议页与同意记录，与决定一致 | 对线上协议版本的核对没有重做（依赖 design.md 的记录，见「未核对的部分」） |
| D9 同步 `deploy/README.md` | 是 | `deploy/README.md:311` |

#### 未核对的部分（不是问题，只是本次验证的边界）

- 没有读「我的秘书」App 的 Dart 源码（任务只要求对照 `backend/src`），文案「请输入昵称」「昵称最多 20 个字符」「昵称不能包含换行」与 App 的一致性以 design.md Context 的记录为准。
- 没有访问线上认证服务，所以「线上返回的是数组形态的 400」仍是只读代码得出的推断（`app.setup.ts` 与 `profile-name.ts` 支持它）；`errors.ts` 同时认字符串形态，认不出时降级为通用提示，不会误挂。上线后的真实冒烟见 `deploy/README.md` 账号流程。
- 没有做变异检查（没有改动任何源文件）；测试有效性依据是实现者记录的先红后绿证据（子 Agent 自述，只作参考）加上本次对测试断言的阅读。
- 深色外观下的 `/register`：用 `e2e/a11y.spec.ts` 里 `/register` 的深色 axe 用例（已通过）作为依据，没有另外看深色截图。

#### 发现

**CRITICAL（0 条）**：无。

**WARNING（1 条）**

- **W1 实现中对已批准规格文字的一处修改，没有写进 design.md 的 Decisions**。提交 `5207ce0` 把 G1 已批准的 Scenario「昵称既含换行又超长时提示换行」里的 U+2028 从「末尾」改到「第 10 与第 11 个汉字之间」，`d105d89` 因此把禁用字符检查改为对 `trim()` 之后的值做。我自己核对了这个裁定是对的：ECMAScript 的 `String.prototype.trim()` 会去掉两端的 U+2028（行终止符），服务端 `parseProfileName` 先 `trim()` 再检查，所以「小艾 + 末尾 U+2028」在服务端合格；原规划用例会让页面比服务端更严。但 design.md 里 `U+2028` 只出现在 Test Strategy 表，Decisions 里没有这个决定（D2 只写了 `trim()`）；它只记在 apply 汇报和本文件「过程中的决定与偏差」里，违反 CLAUDE.md 硬性规则 9（Agent 替人做的决定要写进 design.md 的 Decisions 并标注「Agent 自定」）。行为意图没变，也不影响实现。建议：用 `/openspec-update-change fix-register-nickname` 在 design.md 里补一条（或并入 D2）「Agent 自定：禁用字符检查对 `trim()` 之后的值做；规格场景里的 U+2028 位置改为两字之间；两端的 U+2028 合格」，并请 owner 在 Human Acceptance 里明确接受；不补的话，至少要有 owner 的接受记录作为处理结论。

**SUGGESTION（2 条）**

- **S1 `validateNickname` 遇到缺失或非字符串的昵称会抛 `TypeError`，而 `parseProfileName` 对非字符串返回 null**。我用 `node -e` 直接调 `validateRegister({ agreed: true, email: 'a@b.co', code: '123456', password: 'abc12345' })`，输出 `THROWS TypeError Cannot read properties of undefined (reading 'trim')`。`registerAction` 是服务端动作，入参不受类型保护（design D5 自己说它是信任边界）；最现实的触发是：访客在发布前就打开了旧版注册页，发布后提交，旧页面发来的入参没有 `nickname`，得到 500 而不是「请输入昵称」。`isValidEmail` 对缺失的邮箱同样会抛（既有行为），所以这是沿用既有模式，不是新引入的缺陷；影响窗口很短。建议：`validateNickname` 开头加 `if (typeof raw !== 'string') return '请输入昵称'`（与 `parseProfileName` 的 `typeof raw !== 'string'` 一致），补一条测试；不阻塞。
- **S2 基线规格里未改动的 Scenario「注册须同意协议 / 未勾选时提交注册」写的是「邮箱、验证码、密码均已填写且合格」，没有提昵称**（`openspec/specs/account/spec.md:92`）。结果仍然成立（协议检查排在最前，页面照样提示请先勾选协议），但归档后这段描述与表单的实际字段不完全对应。建议：下次改这条需求时顺手补上「昵称」；不阻塞，不必为它改本 change。

#### 结论

没有 CRITICAL；1 条 WARNING（W1，待处理：补记 design.md 或由 owner 明确接受）；2 条 SUGGESTION。所有适用检查都已运行；唯一没有核对的是「未核对的部分」里列出的几项边界，它们不影响结论。可以进入 G2 评审；G2 还差：W1 的处理结论、关键功能的人工验收（Human Acceptance）与关键代码的人工 review，这两项由 owner 完成，本次没有填写。

### 第 2 次（2026-12-23 22:30 +0800，被验证的 commit f93b38c，新上下文：是）

补跑原因：第 1 次 verify 之后，owner 要求处理 W1、S1、S2 并「快速 verify 后开 PR」，修复在 `316c0b4`（fix）与 `f93b38c`（docs）。验证者没有参与规划、实现与修复；没有任何 AWS 调用，也没有访问线上认证服务。`git fetch origin` 后 `git merge-base --is-ancestor origin/main HEAD` 成立：`origin/main` 仍是 `406e80c`，分支领先 15 个提交（含第 1 次 verify 的记录与本次的修复）、落后 0 个；`git diff --stat 406e80c HEAD -- package.json pnpm-lock.yaml apps/web/package.json openspec/specs` 无输出（没有依赖变化，`openspec/specs/` 没有被手改）。命令开始时与全部命令跑完后，`git status --short` 都为空。

#### 总览

| 维度 | 状态 |
|---|---|
| Completeness | tasks 10/10 已勾选；`account` 的 5 条 MODIFIED 与 1 条 ADDED 需求都有实现与自动化测试对应；新增的 MODIFIED 需求「注册须同意协议」与基线原文逐字一致（4 个 Scenario 全部保留），只在「未勾选时提交注册」的前提里补了「昵称」，5 个 MODIFIED 需求名都在基线里存在 |
| Correctness | 6/6 条需求有实现；S1 的修复逻辑正确且有测试；没有新问题 |
| Coherence | 遵循 design.md D1 至 D11；新增的 D10、D11 都标了来源；代码风格一致；没有偏离基线 |

#### 亲自重跑的证据（commit f93b38c，工作区干净）

| 命令 | 结果 |
|---|---|
| `make check` | 退出码 0：`Contract check PASSED`；ruff `All checks passed!`、`48 files already formatted`；eslint 与 `prettier --check` 通过；mypy `Success: no issues found in 48 source files`；`tsc --noEmit` 无输出；pytest `77 passed in 39.78s`；Vitest `Test Files 55 passed (55)`、`Tests 541 passed (541)`；`next build` 与两个 `docker build` 成功；`deploy-check`：`check-web-image.sh` ①至⑦ 全部「通过」，`deploy/tests/run.sh` `通过 61 / 失败 0`，末行 `deploy-check 通过`（本机没有 actionlint，该步按设计跳过，CI 另行运行） |
| `make e2e` | 退出码 0，`Running 148 tests using 1 worker`，`148 passed (49.4s)`；`account_delete_failed` 日志行来自注销用例有意注入的失败 |
| `openspec validate fix-register-nickname --strict` | `Change 'fix-register-nickname' is valid` |
| `.sdd/scripts/check.sh` | `Totals: 5 passed, 0 failed (5 items)`、`Totals: 8 passed, 0 failed (8 items)`、`✓ 规格校验全部通过` |
| `deploy/tests/run.sh` | 没有单独重跑（单独重跑被拒绝，按提示引用上面 `make check` 的 deploy-check 步骤的输出）：`--- 测试结果：通过 61 / 失败 0 ---` |
| `docker run --rm -v <worktree>:<worktree>:ro -v <主仓库>/.git:<主仓库>/.git:ro -w <worktree> zricethezav/gitleaks:v8.30.1 git . --config .gitleaks.toml --redact --no-banner`（与 `.github/workflows/ci.yml:92` 同一调用，本机没有 gitleaks） | `268 commits scanned.`、`no leaks found`（扫描到 f93b38c，不含本节的提交） |
| `git diff --check origin/main HEAD` | 无输出 |
| 变异检查（第 1 次没做）：`git checkout e3abc49 -- apps/web/src/features/account/validation.ts` 把 `validation.ts` 临时换回修复前的版本，跑 `pnpm --dir apps/web exec vitest run src/features/account/validation.test.ts src/features/account/actions/register.test.ts` | `Test Files 2 failed (2)`、`Tests 15 failed | 55 passed (70)`；失败原因都是 `TypeError: Cannot read properties of undefined (reading 'trim')` 或 `raw.trim is not a function`（调用栈 `validateNickname` / `isValidEmail` ← `validateRegister` ← `registerAction`），15 条正是 S1 新增的那 15 条。之后 `git checkout HEAD -- apps/web/src/features/account/validation.ts` 恢复，`git status --short` 为空；后面的 `make check`、`make e2e` 都在恢复后的树上跑 |

#### 重点核对

- **W1 已消除**：design.md 的 D10（`design.md` Decisions 末尾第二条）记录了 `5207ce0`（规格场景里 U+2028 从末尾改到第 10 与第 11 个汉字之间）与 `d105d89`（禁用字符检查对 `trim()` 之后的值做，与服务端 `parseProfileName` 一致），备选、理由、来源齐全，来源写明「Agent 自定，owner 2026-12-23 接受」，符合 CLAUDE.md 硬性规则 9。D10 声称的用例都在：`validation.test.ts:153`（10 个汉字 + U+2028 + 11 个汉字 → 「昵称不能包含换行」）、`:154`、`:155`（昵称末尾或开头的 U+2028 被 `trim()` 去掉，合格）。
- **S1 已消除，修复逻辑正确**：`validation.ts:6-7` `isValidEmail(raw: unknown)` 先 `typeof raw !== 'string'` 返回 false；`validation.ts:29-30` `validateNickname(raw: unknown)` 对非字符串得到空串，返回「请输入昵称」，与服务端 `parseProfileName` 对非字符串的处理一致（第 1 次已对照服务端源码）。`registerAction`（`register.ts:29-32`）先 `validateRegister` 再取值，所以第 48、51 行的 `input.email.trim()`、`normalizeNickname(input.nickname)` 执行时两者必为字符串，没有新的异常路径。`isValidEmail` 的其他调用方（`validateLogin`、`send-code.ts:27`、`validateRegister`）行为一致，缺邮箱得到「请输入正确的邮箱地址」。没有 `any`、`@ts-ignore`、`eslint-disable`、日志调用（grep 无命中）。
- **S1 有测试且测试有效**：`validation.test.ts` 新增 `validateNickname` 对 undefined、null、数字、数组、对象，`isValidEmail` 对 undefined、null、数字、数组，`validateRegister` 缺昵称与缺邮箱，`validateLogin` 缺邮箱共 12 条；`register.test.ts` 新增动作缺 `nickname`、`nickname` 为数字、缺 `email` 共 3 条，都断言返回 `{ ok: false, field, message }` 且 `stub.requests` 长度为 0。上面的变异检查证明这 15 条在旧代码上全部变红，在修复版上全绿。
- **S2 已消除**：delta spec 新增 MODIFIED 需求「注册须同意协议」，对照 `openspec/specs/account/spec.md:83-104` 逐字一致（需求正文与 4 个 Scenario），只有「未勾选时提交注册」的前提从「邮箱、验证码、密码均已填写且合格」变为「邮箱、验证码、昵称、密码均已填写且合格」；`openspec/specs/` 没有被手改（见上，对 `406e80c` 无差异），归档时才会同步。plan.md 的需求计数（6 条，5 条 MODIFIED、1 条 ADDED）与 delta spec 实际一致（`grep` 出 5 个 MODIFIED 需求与 1 个 ADDED 需求）。design.md Test Strategy 补了对应两行（S2 的行为不变、S1 的非 Scenario 行）。
- **没有新问题**：`git diff --stat e3abc49 HEAD` 只有 7 个文件：`validation.ts`（5 增 4 减）、两个测试文件、design.md、plan.md、spec.md、verification.md；源码只改了 `validateNickname` 与 `isValidEmail` 的参数类型和一行判断。`RegisterForm` 没有改动，所以第 1 次 verify 的组件与 e2e 核对结论不变，148 条 e2e 在 f93b38c 上全部通过。
- **分支含最新 `origin/main`**：见上。
- **Human Acceptance**：owner 2026-12-23 的「关键代码 review 通过」已记入，范围写明是 `e3abc49`，S1 的修复（`316c0b4`）不在其中，请 owner 在 PR 评审时一并看；线上注册的人工验收标为发布后补记，本次没有填写。

#### 未核对的部分（不是问题，只是本次验证的边界）

- 第 1 次的三项边界仍然成立：没有读「我的秘书」App 的 Dart 源码，没有访问线上认证服务（「线上返回数组形态 400」仍是读代码的推断），深色外观只靠 axe 用例。
- `validateRegister` 里 `input.password.length` 对缺失的密码仍会抛 `TypeError`；`/^\d{6}$/.test(input.code)` 对数字 `123456` 会因类型转换而通过。这两处是既有行为，design.md D11 备选 (d) 已明确记录并不修（新旧注册页都一直发送密码，没有现实的触发，owner 也没有要求），所以不计为新发现。
- 没有单独重跑 `deploy/tests/run.sh`（见上），用 `make check` 的输出作为证据。

#### 发现

**CRITICAL（0 条）**：无。

**WARNING（0 条）**：无。第 1 次的 W1 已消除。

**SUGGESTION（0 条）**：无新增。第 1 次的 S1、S2 已消除。

#### 结论

CRITICAL 0、WARNING 0、SUGGESTION 0；第 1 次的 W1、S1、S2 都已消除，没有新问题。所有适用检查都已运行，没有跳过的检查（边界见上）。All checks passed. Ready for archive。归档与开 PR 由下一步执行；合并由 owner 决定，合并后需要重新发布站点，并按 `deploy/README.md` 账号流程用一次性测试邮箱在线上注册一次。

## Baseline Compliance

第 1 次 verify（2026-12-23，commit e3abc49）对照 `docs/baseline/README.md` 列出的基线逐条核对。没有未批准的偏离；一处流程条款（CLAUDE.md 硬性规则 9）有缺口，见最后一行与 OpenSpec Verify 的 W1。

第 2 次 verify（2026-12-23，commit f93b38c）：基线条款的核对结论没有变化，只有最后一行（CLAUDE.md 硬性规则 9）的缺口已消除，见下表该行与第 2 次的「重点核对」；`git diff --stat 9dabdfc HEAD -- docs/baseline docs/sdd/sdd-standard.md` 在 f93b38c 上仍无输出（基线没有变化）。新增的改动只在 `validation.ts`（参数类型放宽为 `unknown`）、两个测试文件和 change 的文档里：没有 `any`、没有日志、没有新依赖、没有 CSS，arch.md §1、§3、§4、§5 与 design.md 各条的结论不变；`make check` 541 条 Vitest（含 `no-hardcoded-values` 契约测试）与 148 条 e2e 都通过。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §1 技术栈与版本 | `git diff --stat 406e80c HEAD` 没有 `package.json`、锁文件的改动，没有新增依赖 | 符合 |
| arch.md §2 绿灯 = `make check`，另跑 `make e2e` | 在 e3abc49 上亲自重跑：`make check` 退出码 0（pytest 77 passed、Vitest 526 passed、`deploy/tests/run.sh` 61 / 0）；`make e2e` 退出码 0（148 passed） | 符合 |
| arch.md §2 测试不得访问真实的 AWS、外部服务 | 注册相关的测试都走本机的认证服务替身；本次验证没有 AWS 调用，也没有访问线上认证服务 | 符合 |
| arch.md §3 前端结构与依赖规则 | 改动只在 `features/account/`、`lib/auth-api/`（手写的认证客户端）、`testing/auth-stub/`；`components/form/TextField.tsx` 不在改动里（原样复用）；`components` 没有导入 `features`；没有新增 `fetch` | 符合 |
| arch.md §3 接口约定、OpenAPI | `make check` 的 `api-contract` 输出 `Contract check PASSED`；`apps/api` 没有改动 | 符合 |
| arch.md §4 TypeScript（strict、禁用 `any`） | `tsc --noEmit` 无输出、`eslint` 通过；对 7 个改动的源文件 grep `: any`、`as any`、`@ts-ignore`、`@ts-expect-error`、`eslint-disable` 无命中 | 符合 |
| arch.md §4 日志与脱敏（BR-9） | `register.ts`、`validation.ts`、`errors.ts` 里没有 `logger.` 或 `console.`，昵称与请求体不写日志；`e2e` 输出里的 `[WebServer]` 日志行只含操作名与状态 | 符合 |
| arch.md §4 注释只写「为什么」 | `validation.ts:27`（为什么按码点计数）、`errors.ts:7`、`errors.ts:13`（为什么认服务端文案、为什么显示页面自己的文案）、`server.ts:44-45`（为什么替身用独立副本）都是原因而不是复述 | 符合 |
| arch.md §5 测试分层与可追溯 | 31 个 Scenario 都有自动化测试，测试名含 Requirement 或 Scenario 名（部分 Scenario 由「注册输入校验 / 昵称」表驱动用例证明，名称含 Requirement 名，arch.md §5 允许）；Scenario → 测试覆盖表见 Implementation Evidence | 符合 |
| arch.md §7 账号与会话 | `registerAction` 仍先做来源校验（`register.ts:22-26`）再校验输入；会话、Cookie、令牌的源文件不在改动里；昵称不是凭据，只发给「我的秘书」 | 符合 |
| arch.md §8 发布与回滚 | 本 change 不发布；`deploy/tests/run.sh` 61 / 0；`deploy/README.md` 冒烟步骤已补昵称 | 符合 |
| arch.md §9 工具链排除目录 | 没有新增目录与工具；`.superpowers/reports/` 里的截图被忽略，`git status` 干净，`make check` 在它存在时通过 | 符合 |
| arch.md §10 影响清单追加项 | proposal.md Impact 逐项回答：接口契约不变、无迁移、无基础设施与成本变化、无新增依赖 | 符合 |
| docs/baseline/design.md §2 令牌 | 没有 CSS 改动，昵称框复用 `TextField` 的样式与令牌；`no-hardcoded-values` 契约测试在 Vitest 的 526 条里通过 | 符合 |
| docs/baseline/design.md §5 输入框 | 带边框、显式 `label`、错误信息经 `aria-describedby` 关联、`aria-invalid`（`TextField.tsx` 未改，`RegisterForm.test.tsx:517-536`、`:644`）；截图 `fix-register-nickname-register-light.png` 显示昵称框与邮箱、验证码、密码框外观一致，标签可见，没有提示文字 | 符合 |
| docs/baseline/design.md §6 错误、§7 表单 | 错误就地显示在昵称框下并聚焦、已输入内容保留（`RegisterForm.tsx:174-178`；`e2e/register.spec.ts`「昵称被认证服务拒绝」断言四个输入框的值与焦点）；其他失败仍在表单上方 | 符合 |
| docs/baseline/design.md §7 键盘与可访问性 | `keyboard.spec.ts`「只用键盘完成注册」通过（昵称为空时焦点落到昵称框，输入后 Tab 到密码框）；`RegisterForm.test.tsx`「Tab 顺序」含昵称；`a11y.spec.ts` 对 `/register` 的浅色与深色 axe 用例通过；`responsive.spec.ts`、`layout.spec.ts` 的 `/register` 320px 无横向滚动与对齐用例通过 | 符合 |
| docs/baseline/design.md §9 文案 | 文案「请输入昵称」「昵称最多 20 个字符」「昵称不能包含换行」「昵称需要 1 到 20 个字符，不能包含换行」；数字前后有空格；术语统一为「昵称」，服务端原文里的「名字」在页面上不出现（`e2e` 断言 `not.toContainText('名字')`）；`docs/baseline/prod.md` 没有「昵称」条目，与之不冲突 | 符合 |
| docs/baseline/design.md §10 走查清单 | 令牌、浅深色、键盘、320px、label 与错误关联、文案、axe 各项见上面几行；不涉及图片、标题层级、动效（`keyboard.spec.ts`「prefers-reduced-motion 时没有过渡动画」对 `/register` 仍通过）；深色下只靠 axe 用例，没有另看深色截图 | 符合 |
| docs/baseline/prod.md §4 BR-8、BR-9 | 昵称只发给「我的秘书」，博客不存、不写日志；注销入口早已存在（`add-account-deletion`） | 符合 |
| docs/baseline/prod.md §4 BR-10、§8 AC-3 | 认证服务拒绝或不可用时，用户在表单上方或昵称框下看到原因，输入保留，可立即重试（`注册时认证服务返回服务端错误`、`认证服务拒绝昵称时就地提示` 的测试） | 符合 |
| docs/baseline/prod.md §8 AC-1、AC-2、AC-4、AC-5、AC-6 | 注册页不展示内容、不受登录保护、没有成本、博客不保存个人数据、不是列表页（design.md Baseline Compliance 已写明） | 不适用 |
| docs/sdd/sdd-standard §2 格式、提交约定 | `git diff --check origin/main HEAD` 无输出；12 个提交的主题都是 `docs(spec)`、`fix(web)`、`test(web)`、`docs(deploy)` | 符合 |
| docs/sdd/sdd-standard §4 TDD、证据、可追溯 | Implementation Evidence 有先红后绿的记录（子 Agent 自述，只作参考）与命令、commit SHA；本次在最终树上重跑了全部命令 | 符合 |
| CLAUDE.md 硬性规则 9（决策透明） | 第 1 次：design.md D1 至 D9 都标了来源；但实现中对已批准规格文字的修改（提交 `5207ce0`）没有写进 design.md 的 Decisions。第 2 次（f93b38c）：design.md 已补 D10（`5207ce0`、`d105d89`）与 D11（S1 的处理），备选、理由、来源齐全，来源标注「Agent 自定，owner 2026-12-23 接受」 | 第 1 次有缺口（W1，不是对基线的偏离）；第 2 次已消除，符合 |
| docs/baseline/design.md §9 文案、prod.md BR-10（第 2 次补查 S1） | 缺昵称或昵称不是字符串的请求，注册操作返回 `{ ok: false, field: 'nickname', message: '请输入昵称' }` 而不是抛异常（`register.test.ts` 新增用例证明）；旧版注册页收到这个返回后具体怎么显示没有验证（旧页面不在仓库里）；文案没有新增，沿用既有的「请输入昵称」 | 符合 |

## Human Acceptance
<!-- 关键功能必填：验收人、时间、步骤、结论 -->

### 关键代码的人工 review

- 验收人：owner
- 时间：2026-12-23
- 方式：在 Orca item「博客上线前准备」上答复。问「关键代码 review 的结论是?」，答「通过」。
- 范围：owner 看的是第 1 次 verify 时的代码（`e3abc49`）。第 1 次 verify 之后新增的 S1 修复（提交 `316c0b4`：`validateNickname`、`isValidEmail` 对缺失或非字符串的值按空值处理）是 owner 答复同一条里要求的，但不在这次 review 的代码里；它只有自动化测试证明，请 owner 在 PR 评审时一并看。
- W1 的处理结论：owner 同日答复「W1、S2 补文档」，已按此补记 design.md D10；来源标注为「Agent 自定，owner 2026-12-23 接受」。

### 关键功能的人工验收（线上注册）

- 状态：部分完成。线上注册的人工验收放在发布之后，由 owner 按 `deploy/README.md` 的账号流程，用一次性测试邮箱在线上走一遍（填写昵称、注册、登录、注销；注销会同时注销该邮箱在「我的秘书」的账号）。
- 结果：注册通过（2026-12-24 在手机上注册成功；这是转述，不是 owner 原话）。登录、退出、注销在这条记录里没有单独结果，本节整体不记为通过。补记（change fix-ci-compose-and-web-followups）：依据由协调者转述，补记时未独立核实。在此之前，本 change 的线上行为只有测试替身证明，没有访问过线上认证服务。
