# Design

## Context
七项互不相干的小事，按派工方任务说明放在一个 change 里。需求来源是待办 5；owner 在其上的答复只有「开始，注册页那两条也修」。第 7 项由协调者后续追加。

发布现状（协调者转述，未独立核实）：blog 的 deploy 运行 51750072989（`b15b840`）已由 owner 批准并成功，冒烟 7 项全过；curryxu 的 deploy 工作流已停用；AWS 发布角色现在信任 blog。

现状：

- `deploy.yml` 的 `uses:` 已全部固定到提交 SHA，`deploy/tests/assert_workflow.py` 只检查这一个文件。`ci.yml`（`checkout@v7`、`setup-node@v7`、`pnpm/action-setup@v6`、`setup-uv@v10.4.2`、`upload-artifact@v7`）与 `sdd-check.yml`（`checkout@v7`、`setup-node@v7`）仍用标签。出过 `astral-sh/setup-uv@v10` 不存在的事故，actionlint 不检查引用是否存在。
- `docker-compose.yml` 的 postgres（口令与用户名同为 `curryxu`）和 api 端口发布在所有网卡上。`make dev` 的 API 不走 compose，`scripts/dev.sh` 已只监听 127.0.0.1；`make dev` 的 postgres 在 Ctrl-C 后继续运行。
- `apps/web/src/lint-rules.test.ts` 上限 30 秒，每个用例各建一个 `ESLint` 实例，第一个用例承担全部插件加载。
- `RegisterForm.tsx` 的「获取验证码」按钮用 `disabled={secondsLeft > 0}`；`ResetPasswordForm.tsx` 已用 `aria-disabled` 加点击守卫。
- `sanitizeNextPath` 对非字符串调用 `startsWith` 抛错。页面与 `loginAction` 已做 `typeof` 判断；`registerAction`、`resetPasswordAction` 的 `input.next` 来自客户端提交，没有判断，抛错发生在账号已创建（或密码已重置）之后。

### 第 4 项的测量（2026-12-25，本机 8 核，Node v26.15.0）

「负载」是 `uptime` 的 1 分钟平均值。

经 Vitest 跑单个文件时第一个用例的耗时：

| 条件 | 环境 | 第一个用例 |
|---|---|---|
| 刚装完依赖后首次运行，负载约 70 | jsdom | 86 993 ms（超时失败） |
| 再次运行，负载约 81 | jsdom | 9 064 ms |
| 同上 | node | 2 993 ms |
| 再次运行，负载约 58 起 | jsdom | 8 923 ms |
| 随后 | node | 25 661 ms |
| 随后 | jsdom | 21 661 ms |
| 随后 | node | 9 414 ms |

同一批运行里其余 5 个用例在 1 ms 至 2.6 s 之间，其中耗时长的只有第一个解析 `.tsx` 的用例。

脱离 Vitest，用 Node 脚本分步计时。先删掉 `apps/web/node_modules` 重装（冷），紧接着再跑一次（热）：

| 步骤 | 冷：实际 / CPU | 热：实际 / CPU | 加载的 CJS 模块数 |
|---|---|---|---|
| require eslint | 8 447 / 201 ms | 430 / 133 ms | 187 |
| require typescript | 685 / 111 ms | 102 / 105 ms | 1 |
| require typescript-eslint | 16 356 / 363 ms | 1 917 / 209 ms | 342 |
| require eslint-config-next/core-web-vitals | 91 788 / 1 435 ms | 5 793 / 822 ms | 1 423 |
| next/typescript、jsx-a11y、react-hooks | 23 / 2 ms | 6 / 1 ms | 1 |
| 建实例并读 eslint.config.mjs | 4 918 / 241 ms | 309 / 137 ms | 158 |
| 首次 lintText（.ts） | 51 / 142 ms | 38 / 44 ms | 0 |
| 第二次 lintText（.ts，新实例） | 12 / 16 ms | 15 / 25 ms | 0 |
| 首次 lintText（.tsx） | 5 003 / 151 ms | 195 / 99 ms | 104 |
| 合计（约） | 127 s / 2.7 s | 8.8 s / 1.6 s | 约 2 200 |

结论：
- 时间几乎全部花在**首次加载依赖模块的等待**上，CPU 只占很小部分；lint 规则本身是毫秒级。
- 两种情况都会逼近或超过 30 秒：缓存是冷的（87 秒、127 秒），或缓存是热的但机器很忙（最高测到 25.7 秒）。
- jsdom 与 node 环境的差别淹没在波动里，不能据此下结论。

没有测到的：为什么首次读取这么慢（猜测与本机安全软件扫描新文件有关，未核实）；全量前端测试并发时的耗时（带 `lockf` 排队锁的命令在规划会话里没有执行权限，按约定不绕开锁去跑）；过去两次超时当时的负载与缓存状态没有记录。

测量脚本是 `.superpowers/measure/measure.cjs`（git 忽略，不入库）。

## Goals / Non-Goals
**Goals:** 七项各自可独立验收；不新增依赖；不减少任何检查。

**Non-Goals:** 不发布；不改 AWS、GitHub 设置；不升级 action 版本；不改前端开发服务器的监听地址；不给 Server Action 的其他入参加类型防护；不动 `feature/update-login-to-curryxu-com` 的分支与 worktree。

## Decisions

G1（2026-12-25）：owner 在待办 5 上对「按建议批准小修复的规划吗」答复「批准，按建议做」（事件 e1112）。Open Questions 的 Q1～Q5 均选 A；两处归档例外（D2、D18）已批准；Task 7 的文字按 plan.md 原样写入。下面标注「Agent 自定」的条目保留原标注，供 verify 阶段复核。

来源除「Agent 自定」外，写作「派工方要求」或「协调者追加」的，是任务说明里提出的要求，**不是 owner 的决定**，一并请 owner 在 G1 确认。

- **D1 七项合为一个 change** —— 备选：拆成多个 —— 任务说明指定范围 —— 派工方要求（第 7 项为协调者追加） —— 偏离基线：docs/sdd/sdd-standard.md §2「单一目的」。

- **D2 归档补记照原样应用 curryxu 仓库提交 `321c3c0` 的改动（只取 diff，不取提交），另在新增章节标题下加一段「补记说明」，单独一个 `docs(spec)` 提交** —— 备选：a. 不改归档，内容放进本 change 目录；b. 改写旧链接与提交号 —— 这段证据属于 `chore-bootstrap-site`，放别处以后找不到；改写链接等于改证据 —— 范围与单独提交是派工方要求；加说明段是 Agent 自定 —— 偏离基线：docs/sdd/sdd-standard.md §5「不修改已归档的产物」，**须 owner 在 G1 批准**。
  - 复核结果：diff 只改 `design.md`（+1 行）与 `verification.md`（+102 / −1 行）；按邮箱、12 位数字、AWS key、ARN、私钥、GitHub token 的模式匹配，命中 10 处，逐处查看都是 GitHub job 编号；`git apply --check` 通过。
  - 需要说明的内容：链接指向 `CurryXuXiaoGang/curryxu` 仓库（能否访问未核对）；其中的提交号 `c1a796d`、`2ac2e3b` 不在本仓库当前分支的历史里。

- **D3 所有工作流的 `uses:` 固定到 40 位提交 SHA 并带版本注释，用 `assert_workflow.py` 离线检查全部工作流文件（由 `make check` 运行）；不做联网检查** —— 比较见下表 —— 标签（无论是否存在）在推送前就被本地检查拦下；零依赖、离线；与 `deploy.yml` 现有做法一致，还能防标签被移动 —— Agent 自定（owner 可在 G1 改选，见 Open Questions Q3）—— arch.md §4「依赖要锁版本」。

  | 做法 | 能否挡住 `@v10` 这类错误 | 代价 |
  |---|---|---|
  | A. SHA 固定 + 离线格式检查（推荐） | 能：任何标签写法都不过检查。挡不住写错的 SHA | 升级时要手动查 SHA |
  | B. A 再加联网核对（`git ls-remote` 比对 SHA 与版本注释） | 能，并能发现错的 SHA | 不加依赖（用 git），但 CI 依赖 GitHub 可达性，会有偶发失败；多一个脚本和测试要维护；`make check` 按 arch.md §2 不应访问外部服务，只能放在 CI 单独步骤 |
  | C. 保留标签 + 联网核对 | 能（仅在联网时） | 同 B，且标签仍可被移动 |
  | D. Dependabot | 不能预防，只会提升级 PR | 多出 PR 要处理 |
  | E. 只靠 actionlint | 不能（已证实） | — |

  A 的剩余风险：SHA 写错时，`ci.yml`、`sdd-check.yml` 会在 PR 上的「Set up job」立即失败；只出现在 `deploy.yml` 里的 action（目前是 `configure-aws-credentials`）要到合并后才暴露，失败发生在任何发布动作之前。

- **D4 固定到各标签当前指向的同一份代码，不升级** —— 备选：顺便升到最新 —— 行为不变 —— Agent 自定。2026-12-25 用 `git ls-remote` 核对：

  | action | SHA | 版本 |
  |---|---|---|
  | actions/checkout | `3d3c42e5aac5ba805825da76410c181273ba90b1` | v7.0.1 |
  | actions/setup-node | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` | v7.2.0 |
  | pnpm/action-setup | `73e46992e05b19abd31f2f3c20e0e7370d762115` | v6.1.1 |
  | astral-sh/setup-uv | `36300bab3f61b84e19f32b6bd26b7897f3c7e951` | v10.4.2 |
  | actions/upload-artifact | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` | v7.0.2 |

  `deploy.yml` 不改。

- **D5 compose 两个端口改为 `127.0.0.1:` 前缀，并在 `apps/api/tests/unit/test_compose_consistency.py` 加检查** —— 备选：保持现状 —— 本机开发和 e2e 都只从本机访问，数据库口令是公开的默认值 —— Agent 推荐，**由 owner 在 G1 决定**（Q2）。改：同网段其他设备、局域网里的另一台机器连不上本地数据库与 compose 起的 API。不改：`make dev` / `make e2e` 起的库在运行期间可被同网段连接（是否真能连上还取决于系统防火墙与 Docker 运行时，未实测）。容器之间走 compose 内部网络，不受影响。

- **D6 lint 测试：一个共享 `ESLint` 实例，在 `beforeAll` 里对一段 `.ts` 和一段 `.tsx` 各 lint 一次完成加载，该钩子上限 300 秒；删掉 `vi.setConfig`，用例回到默认 5 秒；6 个用例及其断言一条不改** —— 备选：a. 只把 30 秒调大（派工方任务说明不允许）；b. 删用例或改成只读配置对象（减少检查内容）；c. 模块顶层 `await` 预热（没有任何上限，卡住要等整个 CI 作业超时）；d. 打开 Node 编译缓存（CPU 只占约 2%，无益）—— 加载是环境耗时，不是被检查的行为，应与断言分开计时 —— Agent 自定。
  - 如实说明：总等待时间不变；**加载阶段的上限确实从 30 秒提高到了 300 秒**（约为实测最慢 127 秒的 2.4 倍），同时每个断言的上限从 30 秒收紧到 5 秒。见 Q4。
  - 预热必须含 `.tsx`：首个 `.tsx` 会再加载 104 个模块，冷时约 5 秒。

- **D7 不把该测试改成 `node` 环境** —— 备选：加 `// @vitest-environment node` —— 测量看不出对用例耗时的稳定影响，不为没有证据的收益改动 —— Agent 自定。

- **D8 注册页按钮照重置页写法：`aria-disabled={secondsLeft > 0 || undefined}`，`onClick` 开头 `if (secondsLeft > 0) return`；样式不改** —— 备选：倒计时后用脚本把焦点抢回来 —— 与现有实现一致，`.getCodeButton[aria-disabled='true']` 样式已存在 —— Agent 自定 —— docs/baseline/design.md §5 键盘与焦点。现有 `RegisterForm.test.tsx` 里 3 处 `toBeDisabled()` 断言随之改为断言 `aria-disabled`。

- **D9 焦点行为用两层证明：Vitest 断言属性与不重复发送，Playwright 在真实 Chromium 里断言焦点** —— 备选：只写 Vitest —— jsdom 不会像浏览器那样让 `disabled` 按钮丢焦点 —— Agent 自定 —— arch.md §5。

- **D10 `sanitizeNextPath` 的参数类型改为 `unknown`，首行改为 `typeof raw !== 'string'` 时返回 `/`** —— 备选：在两个 Server Action 里各加判断 —— 一处修好所有入口 —— Agent 自定 —— arch.md §4「禁止 any，用 unknown 加收窄」。

- **D11 只为 `account` 写 delta（两个 MODIFIED 需求）；第 1～4 项没有用户可观察行为，不写规格** —— 备选：为 CI、本地环境另建能力 —— Agent 自定 —— sdd-standard §3.2。

- **D12 proposal 超过 500 字** —— 备选：合并 Impact 条目 —— 派工方要求 arch.md §10、prod.md §7 逐条回答，超字数是 Agent 自定 —— 偏离 openspec/config.yaml 的 proposal 规则。

- **D13 归档补记不依赖本 change 的代码，放在第一个任务单独提交** —— Agent 自定。

- **D14 `deploy.yml` 专用的旧 SHA 断言并入覆盖全部工作流的新断言（删旧用例）** —— 备选：两条并存 —— 新用例完全覆盖旧的 —— Agent 自定。

- **D15 第 4 项不按「先写失败测试」做，用改前基线、重装依赖后首次运行、关掉一条规则的反向验证代替** —— 改的是测试自身的结构 —— Agent 自定 —— sdd-standard §4 例外。

- **D16 建议本 change 先于 `feature/update-login-to-curryxu-com` 合并；若对方先合并，撤掉第 5、6 项与 `account` delta** —— 备选：现在就不做第 5、6 项 —— owner 答复过「注册页那两条也修」；对方已开始改代码（页眉链接），目前与本 change 无重叠文件；先合并时对方删除这些文件与需求即可 —— Agent 自定。

- **D17 plan 不在中途停下请 owner 确认前四个文件，与它们一起在 G1 交审** —— 备选：按 plan 产物指令先停 —— 任务说明要求一次交齐、本会话无人应答 —— 派工方要求（执行本任务的 worker 写在任务说明里，不是 owner 的决定）。

- **D18 归档验收补记只改待补记处，单独一个 `docs(spec)` 提交；各条注明依据由协调者转述；同一行里的原有内容保留，add-password-reset 另插一行结果，fix-web-task-hostname 的验收人行改为确认人** —— 备选：整节重写 —— 改动最小且不丢原定步骤 —— 范围、单独提交、注明转述是协调者追加；具体改法是 Agent 自定 —— 偏离基线：docs/sdd/sdd-standard.md §5，**须 owner 在 G1 批准**。

- **D19 只记依据实际覆盖到的范围**：fix-register-nickname 记「部分完成」，整节不记通过；add-site-deployment 按 `deploy/smoke.sh` 的实际检查内容逐项写，超出部分（含账号流程、「我的秘书」不受影响、新版本起不来）写「没有单独结果」；fix-web-task-hostname 步骤 3 的服务稳定与断路器写「没有单独结果」 —— 备选：按整节通过记 —— 冒烟只看状态码与个别响应头 —— Agent 自定（分项不得写成通过是协调者要求）。

- **D20 两处按冒烟结果确认的记录，确认人写「协调者（核对过运行日志）」，并写明不是 owner 确认**（fix-smoke-redirect-port、add-site-deployment）；add-site-deployment 引用同样那三次发布 —— 备选：写 owner —— 原文指定 owner 确认，但依据里没有 owner 的答复 —— Agent 自定。

D21 起是实施阶段的决定，规划时没有。2026-12-25 owner 在待办 5 上对「代码看过、四处决定认可，可以通过验证关卡吗」答复「通过，按建议做」（事件 e1163，问题与说明在 e1161，其中写明这次答复同时算重新批准规划）。D21～D24 是该问题列出的四处；D25、D26 不在其中。

- **D21 三条焦点端到端用例在断言 `toBeFocused` 前先等两个动画帧；429 用例保留提示文字断言** —— 备选：按 plan 立即断言 —— Chromium 不在按钮刚变 `disabled` 时移走焦点，立即断言时 429 用例在组件未改时也通过；提示文字断言证明这次确实走了 429 —— 协调者决定，owner 2026-12-25 批准。

- **D22 compose 端口检查遇到读不懂的 `ports` 写法就失败**（`a3e1d1b`） —— 备选：保留只认块列表、其它写法放过的初版 —— 属于 plan Review Focus 第 3 条 —— Agent 自定，owner 2026-12-25 批准。

- **D23 tasks 2.2 先勾选，「PR 上两个工作流通过」单独记为未验证，变绿之前不合并** —— 备选：保持未勾选直到开 PR —— 固定到 SHA 的改动已完成，剩下的只能在 PR 上确认 —— Agent 自定，owner 2026-12-25 批准。

- **D24 注册页组件测试补 5 条 `not.toHaveAttribute('aria-disabled')` 断言，原断言保留**（`f5d4dbb`） —— 备选：不补 —— 改用 `aria-disabled` 后，`not.toBeDisabled()` 不再能发现按钮处于冷却 —— Agent 自定，owner 2026-12-25 批准。

- **D25 tasks.md 的勾选单独提交，各 Task 的提交只含 plan 列出的文件** —— 备选：勾选并入各 Task 的提交 —— 提交内容与 plan 对得上 —— Agent 自定。

- **D26 实施与任务评审的子代理用 Sonnet，整分支评审用 Opus** —— 备选：全部用同一模型 —— 整分支评审范围最大 —— Agent 自定。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | 实施时排队运行；第 3 项另跑 `make e2e` | 否 |
| arch.md §2 测试不访问外部服务 | 工作流检查离线；认证用替身 | 否 |
| arch.md §3 分层 | 前端改动都在 `features/account` 内 | 否 |
| arch.md §4 编码规范、锁版本 | 不用 `any`；action 固定 SHA | 否 |
| arch.md §5 测试分层与可追溯 | 见 Test Strategy | 否 |
| arch.md §7 账号与会话 | 不改会话与 Cookie；`next` 只收紧 | 否 |
| arch.md §9 排除目录 | 不改 | 否 |
| arch.md §10 | proposal 的 Impact 逐条回答 | 否 |
| docs/baseline/design.md §2.3、§5 焦点与键盘 | 焦点留在按钮上，焦点环沿用现有样式 | 否 |
| prod.md §8 AC-1、AC-4、AC-5 | 不适用：不展示内容、无成本功能、不新增个人数据 | 否 |
| prod.md §8 AC-2 | 不适用：不新增需登录功能 | 否 |
| prod.md §8 AC-3 | 认证服务失败情形沿用现有场景（已在 delta 中完整保留） | 否 |
| prod.md §8 AC-6 | 不适用：无新页面或列表 | 否 |
| sdd-standard §2 单一目的 | D1 | 是，派工方要求；owner 已在 G1 批准规划（2026-12-25） |
| sdd-standard §5 不改归档 | D2、D18 | 是；owner 已在 G1 批准（2026-12-25） |
| openspec/config.yaml proposal 500 字 | D12 | 是 |

## Risks / Trade-offs
- [合并后 deploy 停在 `production` 审批] → 由 owner 批准后才上线；Agent 不批准也不取消。
- [验收补记的依据是转述] → 每条注明来源与未核实；G1 时 owner 看 plan.md 的确切文字，有出入就改。
- [`127.0.0.1` 绑定下用 `localhost` 访问时先试 IPv6] → 实施时用 `make e2e` 实测；失败则停下来问。
- [机器忙到加载超过 300 秒] → 钩子超时会明确报出是加载阶段。
- [机器很忙时单个断言超过 5 秒] → 加载后实测单次 lint 为 12～208 ms（脱离 Vitest）；若实施时出现超时，停下来问，不自行放宽。
- [登录改造分支先合并] → 第 5、6 项与 `account` delta 撤掉，用 /openspec-update-change 修订后重新过 G1。

## Migration Plan
无接口、数据、URL 变化。回滚为还原对应提交。已在运行的本地容器需重建（`docker compose up -d`）端口绑定才生效。

## Test Strategy

| 对象 | 层 | 证明方式 |
|---|---|---|
| 归档补记 | 产物检查 | `git diff` 与来源 diff 对照、`.sdd/scripts/check.sh` |
| 人工验收补记 | 产物检查 | `git diff` 与 plan 的确切文字对照、`.sdd/scripts/check.sh` |
| `uses:` 固定 | 部署脚本测试 | `assert_workflow.py` 新增用例，先见红 |
| compose 端口 | 后端单元 | `test_compose_consistency.py` 新增用例，先见红 |
| lint 规则测试 | 前端单元 | 原 6 个用例通过；重装依赖后首次运行通过 |
| 发送注册验证码：三个焦点场景 | 端到端 + 前端组件 | `register.spec.ts`、`RegisterForm.test.tsx` |
| 发送注册验证码：原有场景 | 前端组件、端到端 | 现有用例 |
| 登录后的去向：next 不是文字 | 前端单元 | `next-path.test.ts`、`register.test.ts` |
| 登录后的去向：原有场景 | 端到端 | 现有用例 |

## Open Questions

以下由 owner 在 G1 决定。

| # | 问题 | 选项与影响 | 推荐 |
|---|---|---|---|
| Q1 | 是否允许修改已归档的记录（第 1、7 项） | A 允许：记录完整地留在原处；B 不允许：两项的内容改存到本 change 目录，归档里仍写着待补记 | A |
| Q2 | 本地数据库和接口是否只让本机访问 | A 是：同一网络的其他设备连不上；B 否：保持现状，开发期间同网段的人可能用默认口令连上本地库 | A |
| Q3 | CI 引用外部组件的防错方式 | A 固定到精确版本号（SHA）+ 本地检查：免费、离线，升级时要多查一步；B 在 A 上再加联网核对：多挡一种手误，代价是 CI 偶尔会因网络失败、多一段脚本要维护 | A |
| Q4 | lint 测试的时间上限 | A 加载单独计时（上限 300 秒）、检查本身收紧到 5 秒；B 不改，接受忙时偶尔失败后重跑 | A |
| Q5 | 是否按 plan.md Task 7 的文字补记 6 份归档的人工验收 | A 照此写入：待补记的空白填上，没有依据的标「没有单独结果」；B 改几处后写入：说出哪条与实际不符；C 不补记：归档继续写着待补记 | A |
