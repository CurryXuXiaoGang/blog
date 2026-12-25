# Implementation Plan: fix-ci-compose-and-web-followups

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Spec: openspec/changes/fix-ci-compose-and-web-followups/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 处理待办 5 的七项遗留问题。

**Architecture:** 七个互不依赖的小改动，每个自带验证与提交。不新增依赖，不改线上配置。

**Tech Stack:** GitHub Actions、docker compose、Vitest、Playwright、pytest、Next.js 16 / React 19。

## Global Constraints

- **批准（G1）之后若出现任何新的、需要替 owner 做的决定：停下来问，不得自定后补记进 design.md。**
- 不运行 `ci-role`，不批准或取消任何发布，不改 AWS 和 GitHub 设置；不改 `feature/update-login-to-curryxu-com` 的分支与 worktree。不推送、开 PR、合并，除非 owner 另行要求。
- 本机全量检查、`make e2e`、构建镜像要排队：`lockf -k -t 3600 /tmp/curryxu-full-check.lock <命令>`；只跑几个测试文件不用排队。没有权限执行带锁命令时停下来问，不得去掉锁直接跑。
- 提交用仓库已配置的 noreply 邮箱；产物里不写邮箱、AWS 账号 ID、密钥，不放新旧提交号对照表。
- arch.md §2：「**绿灯 = `make check` 通过。**」
- arch.md §2：「测试**不得访问真实的 AWS 资源、外部服务与 AI**」
- arch.md §4：「`strict` 打开；禁止 `any`（确需时用 `unknown` 加收窄，或写明理由）。」「依赖要锁版本」「注释只写「为什么」，不解释「是什么」。」
- sdd-standard §4：「每个 plan Task 都按 RED → GREEN → 重构推进……纯配置、纯文档、纯样式微调可以例外，但必须在 plan 中写明原因和替代的验证方式。」
- docs/baseline/design.md §5：「焦点环始终可见（§2.3），不得用 `outline: none` 去掉而不替代。」
- 开工前：`git log --oneline main..HEAD` 之外确认 `main` 是否已含登录改造。若 `apps/web/src/features/account` 已不存在，停下来问（Task 5、6 与 delta 须撤掉）。

## Review Focus

1. 冷却期间用鼠标点倒计时按钮：不得再发一次验证码（Task 5 组件用例）。
2. 将来有人在任一工作流里写标签、漏版本注释或用作业级 `uses`：检查必须失败（Task 2）。
3. compose 新增带 `ports` 的服务却没写 `127.0.0.1`：检查必须失败（Task 3）。
4. lint 预热改完后，某条规则被关掉：对应用例仍必须失败（Task 4 反向验证）。
5. `next` 是数组（如 `['//evil.example']`）：返回 `/`，不抛错（Task 6）。

## Tasks

### Task 1: 归档补记
- OpenSpec tasks: 1.1
- Proves: 无规格（design.md D2）。前提：owner 已在 G1 批准归档例外。
- Files: `openspec/changes/archive/2026-12-18-chore-bootstrap-site/design.md`、`verification.md`
- Interfaces: 无
- RED: 纯文档，无失败测试；替代验证见 Verify。
- GREEN:
  - [ ] `git -C /Users/cxu160/curryxuxiaogang/curryxu diff '321c3c0^' 321c3c0 | git apply`（来源仓库不在或提交找不到时停下来问）。
  - [ ] 在 `verification.md` 的标题「### PR 上 CI 的第一次真实运行（2026-12-18，PR #1）」下面空一行插入：
    > 补记说明（change `fix-ci-compose-and-web-followups`）：本节、本文件顶部「2026-12-18（PR #1）更新」、「合并前修复」之后表格里 `ci.yml` 一行，以及 design.md D20.23，写于本项目还在 `CurryXuXiaoGang/curryxu` 仓库的时期。其中的链接指向该仓库；提交号 `c1a796d`、`2ac2e3b` 不在本仓库当前分支的历史里。文字按当时原样保留。
- Verify:
  - [ ] `git diff --stat` 只列出这两个归档文件；`git diff` 与来源 diff 相比只多说明段。
  - [ ] `bash .sdd/scripts/check.sh` 通过。
  - [ ] 单独提交：`git add openspec/changes/archive/2026-12-18-chore-bootstrap-site && git commit -m "docs(spec): 补记 chore-bootstrap-site 的 CI 证据与 D20.23"`

### Task 2: 工作流引用固定到 SHA
- OpenSpec tasks: 2.1、2.2
- Proves: 无规格（design.md D3、D4）
- Files: `deploy/tests/assert_workflow.py`、`.github/workflows/ci.yml`、`.github/workflows/sdd-check.yml`
- Interfaces: Produces：用例 `所有工作流 / 每个 uses 都固定到 40 位 SHA 并带版本注释`
- RED:
  - [ ] 在 `assert_workflow.py` 新增上述用例。遍历 `.github/workflows/` 下全部 `*.yml`、`*.yaml`（至少 3 个文件，少于则失败），两层检查：
    - 解析 YAML，收集步骤级与作业级的全部 `uses`，每个匹配 `^[^@\s]+@[0-9a-fA-F]{40}$`；
    - 按文本，每个匹配 `^\s*(-\s+)?uses:` 的行都匹配 `uses:\s+\S+@[0-9a-fA-F]{40}\s+#\s*v\d+(\.\d+){0,2}\s*$`。
    - 失败信息含文件名与引用原文。原有只查 `deploy.yml` 的用例 `test_all_uses_pinned_to_sha` 删除（被新用例完全覆盖）。
  - [ ] `uv run --with pyyaml==6.0.5 python deploy/tests/assert_workflow.py` → 退出码 1，失败信息指向 `ci.yml` 或 `sdd-check.yml`。
- GREEN:
  - [ ] 按下表替换两个文件里的全部引用（写成 `owner/repo@SHA # 版本`），`with:` 与步骤顺序不动；`deploy.yml` 不改。

    | 原 | SHA | 注释 |
    |---|---|---|
    | `actions/checkout@v7` | `3d3c42e5aac5ba805825da76410c181273ba90b1` | `# v7.0.1` |
    | `actions/setup-node@v7` | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` | `# v7.2.0` |
    | `pnpm/action-setup@v6` | `73e46992e05b19abd31f2f3c20e0e7370d762115` | `# v6.1.1` |
    | `astral-sh/setup-uv@v10.4.2` | `36300bab3f61b84e19f32b6bd26b7897f3c7e951` | `# v10.4.2` |
    | `actions/upload-artifact@v7` | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` | `# v7.0.2` |
- Verify:
  - [ ] 同一命令全部「通过」，退出码 0。
  - [ ] 反向验证：临时把一处改回 `actions/checkout@v7` → 失败；还原。
  - [ ] 提交 `fix(ci): 工作流引用固定到提交 SHA 并检查`
  - PR 上 `ci` 与 `sdd-check` 通过后才算验证完成（需 owner 要求开 PR 之后）。

### Task 3: compose 端口只绑定本机
- OpenSpec tasks: 3.1
- Proves: 无规格（design.md D5）。前提：owner 在 G1 对 Q2 选 A；选 B 则批准前删掉本 Task 与相应产物条目。
- Files: `apps/api/tests/unit/test_compose_consistency.py`、`docker-compose.yml`
- Interfaces: Produces：`test_compose__发布的端口只绑定本机() -> None`
- RED:
  - [ ] 新增该用例：取出 compose 文本里每个 `ports:` 键下的全部列表项；断言项数 ≥ 2，且每项以 `"127.0.0.1:` 开头。
  - [ ] `cd apps/api && uv run pytest tests/unit/test_compose_consistency.py` → 新用例失败，信息含 `${POSTGRES_PORT:-5432}:5432`。
- GREEN:
  - [ ] 两项改为 `"127.0.0.1:${POSTGRES_PORT:-5432}:5432"` 与 `"127.0.0.1:${API_PORT:-8000}:8000"`。
- Verify:
  - [ ] 同一 pytest 命令全部通过。
  - [ ] `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e` 通过（证明 `localhost` 访问仍可用）。失败且与绑定地址有关时停下来问。
  - [ ] 提交 `fix: compose 端口只绑定 127.0.0.1`

### Task 4: lint 规则测试分开计时
- OpenSpec tasks: 4.1
- Proves: 无规格（design.md D6、D7）
- Files: `apps/web/src/lint-rules.test.ts`
- Interfaces: 模块级 `let eslint: ESLint`，由 `beforeAll(fn, 300_000)` 赋值
- RED: 测试自身的结构改动，无法先写失败测试（sdd-standard §4 例外）。现象证据见 design.md Context 的测量表。改前先记录基线：`pnpm --dir apps/web exec vitest run src/lint-rules.test.ts --reporter=verbose` 的 6 个用例名与耗时。
- GREEN:
  - [ ] 删除 `vi.setConfig`、原注释与 `vi` 导入。
  - [ ] `beforeAll`：建实例 `new ESLint({ cwd: WEB_ROOT })`，依次对 `src/components/Warmup.ts`（内容 `const x: any = 1;\n`）与 `src/components/Warmup.tsx`（内容 `export function W() { void fetch('/x'); return <img src="x.png" dangerouslySetInnerHTML={{ __html: '' }} /> }\n`）调用 `lintText`。钩子超时 `300_000`，注释写明原因：首次加载约 2200 个依赖模块，实测冷时 127 秒。
  - [ ] 6 个用例删掉各自的 `new ESLint`，改用共享实例；名称、输入代码、路径、断言一字不改。
- Verify:
  - [ ] `rm -rf apps/web/node_modules && pnpm --dir apps/web install --frozen-lockfile`，紧接着跑上面的 vitest 命令 → 6 passed。记录耗时与当时 `uptime`。
  - [ ] 再跑一次 → 6 passed。
  - [ ] 反向验证：临时把 `eslint.config.mjs` 的 `'react/no-danger'` 改为 `'off'` → 「no-danger」用例失败；`git restore apps/web/eslint.config.mjs`。
  - [ ] 任一用例因默认 5 秒超时：停下来问，不得调大。
  - [ ] 提交 `test(web): lint 规则测试把依赖加载单独计时`

### Task 5: 注册页倒计时按钮保持焦点
- OpenSpec tasks: 5.1、5.2
- Proves: account / 发送注册验证码 / 发送成功进入冷却后焦点仍在按钮上、请求过于频繁进入冷却后焦点仍在按钮上、冷却期间按键不会重复发送
- Files: `apps/web/src/features/account/components/RegisterForm.test.tsx`、`apps/web/e2e/register.spec.ts`、`RegisterForm.tsx`（按钮在约第 253–262 行）
- Interfaces: 按钮属性与 `ResetPasswordForm.tsx:209-219` 一致
- RED:
  - [ ] 组件用例：`发送成功后进入冷却`（约第 371、377 行）与 `请求过于频繁`（约第 467 行）的三处 `toBeDisabled` 断言改为：冷却中 `toHaveAttribute('aria-disabled', 'true')` 且 `not.toBeDisabled()`；结束后 `not.toHaveAttribute('aria-disabled')`。
  - [ ] 组件新用例 `发送注册验证码 / 冷却期间点击不会重复发送`：成功发送后再 `user.click` 倒计时按钮，`expect(sendCodeAction).toHaveBeenCalledTimes(1)`，成功提示仍在。
  - [ ] e2e 新增三条，标题为 `发送注册验证码 / <上面三个场景名>`。步骤：打开 `/register`，填测试邮箱（沿用 `register.spec.ts` 现有用例的地址），勾选协议，对「获取验证码」`focus()` 后 `page.keyboard.press('Enter')`；断言 `getByRole('button', { name: /\d+ 秒后重发/ })` `toBeFocused()`。限速用例先 `stub.failNext('sendCode', { status: 429, body: { statusCode: 429, message: '发送太频繁，请 40 秒后再试', retryAfterSeconds: 40 } })`。重复发送用例再按 `Enter`、`Space`，`waitForTimeout(500)`，断言 `stub.requests` 里 `op === 'sendCode'` 恰 1 条（写法同 `forgot-password.spec.ts` 第 735 行起）。
  - [ ] `pnpm --dir apps/web exec vitest run src/features/account/components/RegisterForm.test.tsx` → 缺 `aria-disabled` 而失败。
  - [ ] `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e E2E_ARGS="e2e/register.spec.ts"` → 新用例在 `toBeFocused` 处失败。若未失败，说明用例没有复现问题，停下来查。
- GREEN:
  - [ ] 按钮去掉 `disabled`，加 `aria-disabled={secondsLeft > 0 || undefined}`；`onClick` 第一行 `if (secondsLeft > 0) return`；上方注释沿用重置页那一句（去掉 design D5 字样）。样式不改。
- Verify:
  - [ ] 上面两条命令通过；`lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e E2E_ARGS="e2e/keyboard.spec.ts e2e/a11y.spec.ts"` 通过。
  - [ ] 提交 `fix(web): 注册页倒计时按钮保持键盘焦点`

### Task 6: next 不是文字时回首页
- OpenSpec tasks: 6.1、6.2
- Proves: account / 登录后的去向 / 注册请求里的 next 不是文字
- Files: `apps/web/src/features/account/next-path.test.ts`、`actions/register.test.ts`、`next-path.ts`
- Interfaces: Produces：`sanitizeNextPath(raw: unknown): string`；`resetLoginPath` 签名不变
- RED:
  - [ ] `next-path.test.ts` 在 `登录后的去向 / sanitizeNextPath` 组内加 `it.each([123, true, {}, ['/account'], ['//evil.example']])`，名称 `next 不是文字（%j）返回 "/"`，断言 `sanitizeNextPath(value)` 为 `'/'`（测试里不用 `any`）。
  - [ ] `register.test.ts` 加 `describe('登录后的去向 / 注册请求里的 next 不是文字')`：按第 108 行用例准备 stub 与 jar，调用 `registerAction({ ...VALID_INPUT, next: 123 as unknown as string })`，断言 `redirect` 以 `'/'` 调用。
  - [ ] `pnpm --dir apps/web exec vitest run src/features/account/next-path.test.ts src/features/account/actions/register.test.ts` → `TypeError: raw.startsWith is not a function`。
- GREEN:
  - [ ] 参数类型改 `unknown`；首行改为 `if (typeof raw !== 'string' || !raw) return '/'`。
- Verify:
  - [ ] 同一命令通过；`pnpm --dir apps/web exec tsc --noEmit` 通过。
  - [ ] 提交 `fix(web): next 不是文字时回首页`

### Task 7: 归档里的人工验收补记
- OpenSpec tasks: 7.1
- Proves: 无规格（design.md D18～D20）。前提：owner 已在 G1 批准归档例外与下面的文字。
- Files: 6 份归档 `openspec/changes/archive/<目录>/verification.md`
- Interfaces: 无
- RED: 纯文档，无失败测试；替代验证见 Verify。
- GREEN: 逐处按下面的「原文」替换为「写入」，一字不差；「原文」对不上时停下来问。行号为规划时（`5d2b472`）所见。同一行里「原文」之外的文字保持不动。

**7-a `2026-12-22-add-account-deletion` 第 281 行**

原文：
```text
- 结果：待部署后填写（验收人、时间、结论）。
```
写入：
```text
- 结果：通过（整体）。验收人：owner；时间：2026-12-24 22:46 答复。依据：owner 在 curryxu-Login模块 的聊天里说「都测试过了」，当时问的是用测试账号在线上注销、用自己的账号在手机上走一遍忘记密码。上面联调步骤的各分项（含「无请求体的 DELETE 返回 200」）没有单独结果。补记（change fix-ci-compose-and-web-followups）：依据由协调者转述，补记时未独立核实。
```

**7-b `2026-12-24-add-password-reset` 第 328 行**

原文（该行开头）：
```text
- 状态：待做，不阻塞归档与 PR。
```
写入：
```text
- 状态：已验收，结果见下一条；本条其余文字是归档时的原定内容。
```
并在第 328 行之后插入一行：
```text
- 结果：通过（整体）。验收人：owner；时间：2026-12-24 22:46 答复。依据：owner 在 curryxu-Login模块 的聊天里说「都测试过了」，当时问的是用测试账号在线上注销、用自己的账号在手机上走一遍忘记密码。上一条所列分项（同屏、焦点与键盘重试、重置成功提示、新密码登录）没有单独结果。补记（change fix-ci-compose-and-web-followups）：依据由协调者转述，补记时未独立核实。
```

**7-c `2026-12-23-fix-register-nickname` 第 309、310 行**

第 309 行开头原文 `- 状态：待做。` 写入：
```text
- 状态：部分完成。
```
第 310 行原文：
```text
- 结果：发布后由 owner 补记（验收人、时间、步骤、结论）。
```
写入：
```text
- 结果：注册通过（2026-12-24 在手机上注册成功；这是转述，不是 owner 原话）。登录、退出、注销在这条记录里没有单独结果，本节整体不记为通过。补记（change fix-ci-compose-and-web-followups）：依据由协调者转述，补记时未独立核实。
```

**7-d `2026-12-23-fix-web-task-hostname` 第 190、191、197 行**

第 190 行原文 `- 验收人：owner（curry）` 写入：
```text
- 确认人：curryxu-Login模块（查日志），不是 owner 验收。
```
第 191 行原文 `- 时间：待补记（owner 合并并重新发布 `curryxu-blog-app` 之后）` 写入：
```text
- 时间：2026-12-25 20:03（北京时间）发布之后。
```
第 197 行开头原文 `- 结论：待补记。` 写入：
```text
- 结论：通过。容器日志为 `Network: http://0.0.0.0:3000`，负载均衡目标健康，冒烟 7 项全过。这次是由 GitHub 工作流发布的，不是照步骤 1 在本机运行 `bash deploy/deploy.sh release`。步骤 3 的 ECS 服务稳定与部署断路器没有单独结果。补记（change fix-ci-compose-and-web-followups）：依据由协调者转述，补记时未独立核实。
```

**7-e `2026-12-24-fix-smoke-redirect-port` 第 148 行**

行首原文 `- **待 owner 确认**：下次发布后，owner 确认` 写入：
```text
- **发布后确认**：原定下次发布后，owner 确认
```
行尾原文 `结论：待确认（验收人：owner；时间：下次发布后）。` 写入：
```text
结论：通过。`035a5bb`、`4ff13fe`、`b15b840` 三次发布的冒烟检查都是 7 项全过，含 `http-redirect`。确认人：协调者（核对过三次运行的日志）；owner 没有单独确认。补记（change fix-ci-compose-and-web-followups）：依据由协调者转述，补记时未独立核实。
```

**7-f `2026-12-23-add-site-deployment` 第 350 行**

原文：
```text
尚未执行（部署后补记：验收人、时间、步骤、结论）。
```
写入：
```text
部分有结果：只有冒烟检查覆盖的部分。`035a5bb`、`4ff13fe`、`b15b840` 三次发布的冒烟检查都是 7 项全过。确认人：协调者（核对过三次运行的日志），不是 owner 逐项验收。补记（change fix-ci-compose-and-web-followups）：依据由协调者转述，补记时未独立核实。

| 冒烟项 | 检查内容 | 结果 |
|---|---|---|
| healthz | `/healthz` 返回 200，`Cache-Control` 含 `no-store` | 通过 |
| home | 首页返回 200 | 通过 |
| http-redirect | 明文访问 `/login?next=%2Faccount` 得到 301，指向同一地址的 HTTPS | 通过 |
| hsts | `max-age` 不小于 31536000，不含 `includeSubDomains`、`preload` | 通过 |
| account-redirect | `/account` 返回 3xx，跳到登录页 | 通过 |
| login-page | `/login` 返回 200 | 通过 |
| register-page | `/register` 返回 200 | 通过 |

没有单独结果（不记为通过）：网络隔离、回滚演练、发布不中断、限流；新版本起不来时保持旧版本、「我的秘书」不受影响、账号流程；清单里超出上表检查内容的部分（页面显示与 JS 报错、浏览器里查看证书、明文访问首页的跳转）。
```

- Verify:
  - [ ] `git diff --stat` 只列出这 6 个文件；逐段看 `git diff`，只有上述位置变化。
  - [ ] `bash .sdd/scripts/check.sh` 通过。
  - [ ] 单独提交（不与 Task 1 合并）：`git commit -m "docs(spec): 补记归档里的人工验收"`，只 `git add` 这 6 个文件。

全部 Task 完成后按 lifecycle 记录证据：`lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` 与 `… make e2e`。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 2.1、2.2 | Task 2 |
| 3.1 | Task 3 |
| 4.1 | Task 4 |
| 5.1、5.2 | Task 5 |
| 6.1、6.2 | Task 6 |
| 7.1 | Task 7 |
