# Verification: fix-ci-compose-and-web-followups

## Implementation Evidence

时间：2026-12-25（北京时间）。被验证的代码提交：`f5d4dbb`（本节的提交只增加本文件）。
执行方式：superpowers:subagent-driven-development，每个 Task 做评审，最后做整分支评审。

### 全量命令（`f5d4dbb`）

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` | 第一次即通过。接口契约一致；ruff、ESLint、Prettier、mypy、tsc 通过；pytest 78 passed；Vitest 59 个文件 728 passed；前端构建与两个镜像构建通过；deploy-check 通过（`run.sh` 63 / 0）。actionlint 本机未安装，跳过。结束于 22:16，之后 `uptime` 27.48 39.00 55.84 |
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e` | 第一次即通过：207 passed (1.4m)。结束于 22:23，之后 `uptime` 45.61 46.62 53.51。compose 项目已拆除 |

类型检查、lint、构建都包含在 `make check` 里。

### 各 Task：先失败，后通过

| Task（提交） | 失败 | 通过 |
|---|---|---|
| 1 归档补记（`3c2d727`） | 纯文档，无失败测试（plan 的替代验证） | 只改两个归档文件（+105 / −1）；与来源 diff 相比只多说明段和一个空行；`.sdd/scripts/check.sh` 通过（5/5、归档 13/13） |
| 2 SHA 固定（`1e8b4ab`） | `assert_workflow.py` 退出 1，列出 `ci.yml`、`sdd-check.yml` 的标签引用 | 全部「通过」，退出 0；临时改回 `actions/checkout@v7` 再次失败，已还原 |
| 3 端口绑定（`ddbc98a`、`a3e1d1b`） | 新用例失败：`端口未只绑定本机："${POSTGRES_PORT:-5432}:5432"`（1 failed, 4 passed）。评审后的修复：修前 12 种对外端口写法全部能通过检查 | 5 passed；`make e2e` 204 passed（第一次即通过，当时负载约 114～134）。修复后 12 种写法全部失败，真实文件通过；ruff、mypy 通过 |
| 4 lint 测试（`10312e0`） | 无法先写失败测试（sdd-standard §4 例外）。改前基线：6 passed，首个用例 22 641 ms | 见下表；关掉 `react/no-danger` 后只有 no-danger 用例失败，已还原 |
| 5 注册页焦点（`0e94541`） | 组件：2 failed / 44 passed（缺 `aria-disabled`）。e2e：见下 | 三条焦点用例重复 3 次 9/9 通过；`register.spec.ts` 24 passed；`keyboard` + `a11y` 30 passed；组件 46 passed；tsc、eslint、prettier 通过 |
| 6 next 类型（`21cbb41`） | 6 failed / 39 passed：`TypeError: raw.startsWith is not a function` | 45 passed；tsc、eslint、prettier 通过 |
| 7 验收补记（`8aa8591`） | 纯文档，无失败测试（plan 的替代验证） | 只改 6 个归档文件（+22 / −9）；评审在内存里套用 7-a～7-f，与提交后内容逐字符一致；`.sdd/scripts/check.sh` 通过 |
| 整分支评审后的修复（`f5d4dbb`） | 临时让按钮恒为 `aria-disabled`：6 failed / 40 passed | 还原后 46 passed |

#### lint 测试耗时（Task 4，`vitest run src/lint-rules.test.ts`）

| 运行 | 结果 | 总耗时 | `uptime` 负载，运行前 → 运行后 |
|---|---|---|---|
| 改前 | 6 passed | 39.89 s | 118.61 96.39 84.55 → 115.62 98.74 86.03 |
| 冷（删 `node_modules` 重装后首次） | 6 passed，单个用例 ≤12 ms | 68.82 s | 111.45 99.98 87.32 → 133.39 109.51 92.02 |
| 热 | 6 passed，单个用例 ≤19 ms | 25.03 s | 130.91 109.76 92.31 → 122.42 109.82 92.94 |

冷跑比 design.md 记录的 127 秒快：依赖全部来自 pnpm 本地缓存，系统文件缓存可能是半热的（推断，未核实）。

#### 端到端焦点用例（Task 5）

1. 第一次见红运行（21:27～21:34，`register.spec.ts`）：2 failed / 22 passed。「请求过于频繁进入冷却后焦点仍在按钮上」在组件未改时**通过了**，实施停下汇报。原因：Chromium 不在按钮刚变 `disabled` 时立即移走焦点（独立探针：下一个任务里焦点仍在，两个动画帧后移走）。
2. 三条用例改为倒计时按钮出现后等两个动画帧再断言。组件未改时，`--grep 冷却 --repeat-each=3`：9 failed，每次都在 `toBeFocused`。
3. 改组件后同一命令：9 passed。

### Scenario → 测试覆盖

| Scenario | 测试 |
|---|---|
| 发送注册验证码 / 发送成功后进入冷却 | `RegisterForm.test.tsx` 同名 `describe` |
| 发送注册验证码 / 昵称为空不影响获取验证码 | `RegisterForm.test.tsx` 同名 `describe` |
| 发送注册验证码 / 邮箱已注册 | `RegisterForm.test.tsx` 同名 `describe` |
| 发送注册验证码 / 请求过于频繁 | `RegisterForm.test.tsx` 同名 `describe` |
| 发送注册验证码 / 每小时发送次数用尽 | `RegisterForm.test.tsx` 同名 `describe` |
| 发送注册验证码 / 邮件发送失败时可立即重试 | `RegisterForm.test.tsx` 同名 `describe` |
| 发送注册验证码 / 发送成功进入冷却后焦点仍在按钮上 | `register.spec.ts` 同名用例 |
| 发送注册验证码 / 请求过于频繁进入冷却后焦点仍在按钮上 | `register.spec.ts` 同名用例 |
| 发送注册验证码 / 冷却期间按键不会重复发送 | `register.spec.ts` 同名用例；`RegisterForm.test.tsx`「冷却期间点击不会重复发送」 |
| 登录后的去向 / 回到来源页、站外地址被忽略、以双斜杠开头的地址被忽略 | `login.spec.ts` 同名用例 |
| 登录后的去向 / 已登录用户访问登录页 | `login.spec.ts`、`app/login/page.test.tsx` |
| 登录后的去向 / 已登录用户访问注册页 | `register.spec.ts`、`login.spec.ts`、`app/register/page.test.tsx` |
| 登录后的去向 / 注册请求里的 next 不是文字 | `actions/register.test.ts`、`next-path.test.ts` |

### 基线自检（design.md 的 Baseline Compliance）

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 = `make check`；第 3 项另跑 `make e2e` | 上面两条命令 | 符合 |
| arch.md §2 测试不访问外部服务 | 工作流检查只读本地文件；认证用替身 | 符合 |
| arch.md §3 分层 | 前端源码改动只在 `features/account` | 符合 |
| arch.md §4 不用 `any`、锁版本 | tsc 与 ESLint 通过；action 固定 SHA | 符合 |
| arch.md §5 测试分层与可追溯 | 上面的覆盖表 | 符合 |
| arch.md §7 账号与会话 | 未改会话与 Cookie；`next` 只收紧 | 符合 |
| arch.md §9 排除目录 | 未改 | 符合 |
| arch.md §10 | proposal 的 Impact 逐条回答 | 符合 |
| docs/baseline/design.md §2.3、§5 | 样式未改，焦点留在按钮上 | 符合 |
| prod.md §8 AC-3 | 认证服务失败的场景在 delta 中保留 | 符合 |
| sdd-standard §2、§5，config.yaml proposal 500 字 | design.md D1、D2、D12、D18 | 偏离，已在 design.md 记录 |

### 未验证

- PR 上 ci 与 sdd-check 通过：未验证，开 PR 后确认。
- `deploy.yml` 里固定的 SHA 未在本 change 中改动，也未在 GitHub 上运行。
- 没有从另一台设备确认本地数据库与接口端口已不可达。
- actionlint 本机未安装，`make check` 里跳过。

### 实施中的决定与偏差

以下前三条来源：协调者决定，2026-12-25，见待办 5（不是 owner 的决定）。

- Task 5 的三条端到端焦点用例在断言 `toBeFocused` 前先等两个动画帧；429 用例保留提示文字断言（证明这次确实走了 429）。plan 里没有这两点。
- tasks.md 2.2 保留勾选；其中「PR 上两个工作流通过」单独记为未验证。
- 保留提交 `a3e1d1b`：compose 端口检查改为遇到读不懂的写法就失败，属于 plan Review Focus 第 3 条。

以下是实施会话自己做的判断：

- tasks.md 的勾选单独提交，各 Task 的提交只含 plan 列出的文件。
- 实施与任务评审的子代理用 Sonnet，整分支评审用 Opus。
- 整分支评审发现 `not.toBeDisabled()` 对 `aria-disabled` 按钮不再能发现冷却，追加提交 `f5d4dbb`：在 5 处补 `not.toHaveAttribute('aria-disabled')`，原断言保留。

### 遗留的小问题（未修）

- `assert_workflow.py` 的版本注释检查按行匹配，流式 YAML 写法的 `uses` 漏了注释不会被发现；用标签仍会被解析层拦下。现有工作流没有这种写法。
- `deploy.yml` 里 `pnpm/action-setup` 的注释是 `# v6`，`ci.yml` 是 `# v6.1.1`，SHA 相同；plan 规定不改 `deploy.yml`。
- compose 端口检查不覆盖 `network_mode: host`、`extends`、`include`；现有文件未用到。
- `next-path.test.ts` 里数组用例的 `%j` 标题只显示首个元素，读起来像字符串；断言本身正确，标题是 plan 规定的。
- `account-form.module.css` 的注释仍说只有重置页用 `aria-disabled`；样式行为正确。
- `forgot-password.spec.ts` 约 718、732、746 行的焦点用例是同一种立即断言写法，可能假通过；本 change 不改（登录改造的计划会删掉这个文件）。
- Task 1 的说明段把 `ci.yml` 那行说成在「合并前修复」之后的表格里，实际在更靠后的标题下；是批准过的原文，保持不变。
- Task 7 保留的原句里，`fix-register-nickname` 第 310 行「在此之前……只有测试替身证明」接在新结论后面，读起来可能有歧义；`fix-web-task-hostname` 第 197 行的原备用处置接在「通过」后面。均为批准过的文字，保持不变。

## OpenSpec Verify

时间：2026-12-25 22:28～22:45（北京时间）。被验证的 commit：`18bb22e`。新上下文：是（独立派工的会话，未参与实施）。
说明：本会话没有 `superpowers:*` 技能，也没有按派工要求改用 `.sdd/scripts/claude.sh` 另开会话；本阶段 Superpowers 只用于修复时的调试与 TDD，本次只核对不改代码，因此没有用到。

### 结论

CRITICAL 0、WARNING 1、SUGGESTION 5，没有跳过的检查。

| 维度 | 结果 |
|---|---|
| Completeness | tasks 10/10；2 条 MODIFIED 需求 |
| Correctness | 2/2 需求有实现；15 个 Scenario 都有自动化测试 |
| Coherence | 实现与 D2～D11、D14、D18～D20 一致 |

### 逐条与处理结论

| 级别 | 内容 | 处理结论 |
|---|---|---|
| WARNING 1 | tasks 2.2 已勾选，但它的验证条件「PR 上两个工作流通过」还没有发生：固定后的 SHA 从未在 GitHub 上运行过 | owner 同意，PR 检查变绿之前不合并 |
| SUGGESTION 1 | 实施阶段的协调者决定与 Agent 自己的判断只记在本文件，没有写进 design.md 的 Decisions（CLAUDE.md 硬性规则 9） | 已处理：补进 design.md 的 D21～D26 |
| SUGGESTION 2 | `apps/web/e2e/forgot-password.spec.ts:718`、`:732`、`:746` 在按钮进入冷却后立即断言焦点，可能假通过（本 change 之前就有） | owner 同意不改。协调者说明：登录改造分支已删除那个文件（本会话未核对）；若登录改造取消，再另开 change |
| SUGGESTION 3 | `account-form.module.css:102` 注释仍说只有重置页用 `aria-disabled` | owner 同意不改 |
| SUGGESTION 4 | 同一个 SHA 的版本注释，`deploy.yml:41` 写 `# v6`，`ci.yml` 写 `# v6.1.1` | owner 同意不改（plan 规定不改 `deploy.yml`） |
| SUGGESTION 5 | 两个新检查有覆盖缺口：`assert_workflow.py` 查不出流式 YAML 写法的 `uses` 漏版本注释；compose 端口检查不看 `network_mode: host`、`extends`、`include`（现有文件都没用到） | owner 同意不改 |

### 独立核对

| 项 | 结果 |
|---|---|
| Task 1 归档改动与来源 diff（curryxu 仓库 `321c3c0`） | 逐行比较增删行：`design.md` 相同；`verification.md` 只多说明段和一个空行 |
| Task 7 归档改动与 plan.md | 把 7-a～7-f 套用到 `main` 版本后，6 个文件与 `HEAD` 全部逐字相同 |
| `openspec/changes/archive` 的其他改动 | 无：共 8 个文件，只来自提交 `3c2d727`、`8aa8591` |
| 焦点用例反向验证 | 把 `RegisterForm.tsx` 还原成 `disabled` 写法，`make e2e E2E_ARGS="e2e/register.spec.ts --grep 冷却"`：3 failed，都在 `toBeFocused`（Received: inactive）。之后 `git restore`，工作区干净 |
| compose 端口实测 | 项目 `curryxu-verify-g2`、端口 56432、只起 postgres：监听只在回环地址；回环连接得到 postgres 应答；本机局域网地址 `ConnectionRefusedError`；同一局域网地址上的临时监听可以连上（对照）。容器、卷、网络已删除。第一次探测取错网卡（默认路由是 VPN 接口，取到空地址），结果作废后重测。未覆盖：从另一台设备连接；api 端口未实测 |
| `lint-rules.test.ts` | 与 `main` 相比 6 个用例的名称、输入、路径、断言没有删改；删掉的只有每个用例里的 `new ESLint` |
| action SHA | `ci.yml`、`sdd-check.yml` 的 5 个 SHA 与版本注释和 plan.md 的表一致。SHA 与标签的对应关系由协调者在 GitHub 上核对过，本次未重复 |
| 决定来源与 `f5d4dbb` | 三条协调者决定都注明「不是 owner 的决定」（只核对了文字，待办 5 原文本会话读不到）；`f5d4dbb` 只新增 5 行断言 |
| 提交邮箱 | `main..18bb22e` 的作者与提交者邮箱全部是 noreply |

### 全量检查（`18bb22e`）

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` | 第一次即通过：pytest 78 passed；Vitest 59 个文件 728 passed；deploy-check 63 / 0；actionlint 未安装，跳过。22:31～22:36，1 分钟负载 29.85 → 27.79 |
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e` | 第一次即通过：207 passed。22:36～22:41，1 分钟负载 28.92 → 31.16 |
| `openspec validate fix-ci-compose-and-web-followups --strict` | 通过 |
| `.sdd/scripts/check.sh` | 通过（13 / 0） |

## Baseline Compliance

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md §2 绿灯、测试不访问外部服务 | 上面两条命令；认证用替身，工作流检查只读本地文件 | 符合 |
| arch.md §3 分层 | 前端源码改动只在 `features/account` | 符合 |
| arch.md §4 不用 `any`、锁版本、注释只写为什么 | tsc、ESLint、mypy、ruff 通过；action 固定 SHA；新增注释都是说明原因 | 符合 |
| arch.md §5 测试分层与可追溯 | 15 个 Scenario 的测试名含 Requirement 或 Scenario 名 | 符合 |
| arch.md §7、§9、§10 | 会话与 Cookie 未改；排除项未改；proposal 的 Impact 逐条回答 | 符合 |
| design.md（界面）§5、§7 键盘与焦点 | 焦点留在按钮上；`.getCodeButton:focus-visible` 与 `[aria-disabled='true']` 样式未改 | 符合 |
| design.md（界面）§10 走查清单 | 样式、令牌、文案、结构未改；axe 随 `make e2e` 通过 | 浅色 / 深色、320px、200% 字号未单独走查；读屏软件下焦点停在倒计时按钮上的朗读效果未验证 |
| sdd-standard §2、§5，config.yaml proposal 500 字 | design.md D1、D2、D12、D18 | 偏离已记录，随 G1 规划批准 |

没有发现未记录或未批准的偏离。

### owner 答复（2026-12-25，待办 5 事件 e1163，问题与说明在 e1161）

- 「代码看过、四处决定认可，可以通过验证关卡吗」→「通过，按建议做」
- 「归档后可以推送分支并开 PR 吗（临时用 gh 的账号）」→「可以，推送并开 PR」

e1161 写明这次答复同时算重新批准规划：G1 重新通过，G2 通过。

## Human Acceptance

- 代码 review：owner 已看过代码（e1163，2026-12-25）。
- 功能验收：注册页不做人工试用，owner 同意以真实浏览器的自动测试为准（`register.spec.ts` 三条焦点用例）。
