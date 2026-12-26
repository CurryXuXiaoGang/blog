# Implementation Plan: update-login-to-curryxu-com

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development，每个 Task 走 superpowers:test-driven-development。步骤用复选框（`- [ ]`）跟踪。

Spec: openspec/changes/update-login-to-curryxu-com/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 博客的账号功能整体下线，账号与协议交给 curryxu.com。

**Architecture:** 先加三个静态入口（页眉链接、页脚、404 页），再整块删除认证代码，最后收缩部署配置、冒烟、手册与基线。站点此后没有任何认证环境变量、密钥和写请求。

**Tech Stack:** Next.js 16（App Router）、React 19、Vitest + Testing Library、Playwright + axe、CloudFormation + bash。

## 开工前置（apply 之前逐条满足）

1. 改仓库名的 change **先合并进 main**，`ci-role.sh` 已重跑；本分支实施前合入最新 main。两边都改 `deploy/README.md` 与 `deploy/tests/run.sh`；下文引用的用例名与章节名按合并后的文件核对。
2. 实施在分支 `feature/update-login-to-curryxu-com` 的 linked worktree 中进行（CLAUDE.md 规则 4）。
3. proposal、specs、design、tasks、plan 已提交 `docs(spec): approve update-login-to-curryxu-com`，并随分支带过去。

**合并与发布门槛（不挡实施，挡合并）：** curryxu-Login模块 通知登录页已上线之后，才可以合并与批准发布；发布须早于秘书切换。步骤见 design.md 的 Migration Plan。

## Global Constraints

- 「**绿灯 = `make check` 通过。**」每个 Task 结束时跑一次（docs/baseline/arch.md §2）。
- 「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称。」（arch.md §5）
- 「`strict` 打开；禁止 `any`」；「禁止：组件内散落 `fetch`」；「注释只写「为什么」，不解释「是什么」。」（arch.md §4）
- 「组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。」（docs/baseline/design.md §2.1）
- 「页眉与导航链接静止时不加下划线」；正文内链接常驻下划线（docs/baseline/design.md §5）。页脚链接保留全局下划线。
- 「可点击元素至少 24 × 24 CSS px」；「关键页面 axe 无 serious / critical 问题」（docs/baseline/design.md §7）。
- 「最小支持宽度 320px：不出现横向滚动条」（docs/baseline/design.md §8）。
- 「简体中文，平实、简洁，像对一个读者说话；不用感叹号和表情符号。」（docs/baseline/design.md §9）
- 固定地址：`https://curryxu.com/account`、`https://curryxu.com/legal/terms`、`https://curryxu.com/legal/privacy`，都在当前标签页打开，写成常量，不读环境变量（design.md D2）。
- 不改 `apps/api`、`deploy/ci-role.sh`、`.gitignore`、`.gitleaks.toml`、`apps/web/src/lib/logging/logger.ts`、`apps/web/src/lib/api-client/`。
- 实施期间不部署、不调用写 AWS 的命令。
- 提交约定：Conventional Commits。
- **主人批准的例外（2026-12-25）：** `openspec/specs/` 平时只能经归档更新（CLAUDE.md 规则 5），本 change 允许直接改 `site-deployment` 主规格的 Purpose 一处，在 Task 6 里做；提交说明写明是主人批准的例外。主规格的其他内容仍禁止手改。

## Review Focus

1. 书签里的 `/login?next=%2Faccount`：应 404，不跳转（Task 4）。
2. 发布前就开着的旧登录页提交表单（`POST /login`）：应返回 4xx，不写 Cookie（Task 4）。
3. 冒烟抓到的首页正文很大：`account-link` 不得因管道提前关闭而误判失败（Task 5）。
4. 320px 且浏览器字号放大时的页脚与三项页眉：不出现横向滚动（Task 2）。
5. 带尾斜杠的旧地址 `/login/`：跟随框架的去斜杠跳转后仍是 404（Task 4）。

## Tasks

Task 1 到 Task 3 期间，旧的认证 e2e 用例会有失败，属预期；这三个 Task 只跑各自的 spec 文件，完整的 `make e2e` 在 Task 4 末尾恢复为绿。

### Task 1: 页眉账号链接

- OpenSpec tasks: 1.1
- Proves: integration-curryxu / 页眉账号入口指向 curryxu.com / 首页的账号链接
- Files:
  - Modify: `apps/web/src/components/SiteHeader.tsx`、`SiteHeader.test.tsx`、`apps/web/src/app/layout.tsx`
  - Rewrite: `apps/web/e2e/header.spec.ts`
- Interfaces:
  - Produces: `SiteHeader()` 无 props；删除 `children` 插槽与 `navLinkClassName` 导出。
- RED:
  - [ ] `SiteHeader.test.tsx`：删掉三个插槽与 `navLinkClassName` 用例；加「页眉账号入口指向 curryxu.com」：主导航链接依次为「首页」「账号」，「账号」的 `href` 是 `https://curryxu.com/account`，没有 `target` 属性。保留不导入 `@/features` 的守卫。
  - [ ] `header.spec.ts` 改用 `@playwright/test`，三个用例：首页与 `/no-such-page` 上「账号」的 `href`、无 `target`；点击目标宽高 ≥ 24。不点击链接（测试不访问外部站点）。
  - [ ] 运行 `pnpm --dir apps/web exec vitest run src/components/SiteHeader.test.tsx`，预期失败：找不到链接「账号」。
- GREEN:
  - [ ] `SiteHeader.tsx` 在「首页」后写 `<a href={ACCOUNT_URL} className={styles.navLink}>账号</a>`，`ACCOUNT_URL = 'https://curryxu.com/account'` 是模块内常量。
  - [ ] `layout.tsx` 去掉 `AccountEntry` 的导入与插槽注释。
- Verify:
  - [ ] 上面的 vitest 通过；`make e2e E2E_ARGS="e2e/header.spec.ts"` 通过；`make check` 通过。
  - [ ] 提交 `feat(web): 页眉账号链接指向 curryxu.com`

### Task 2: 页脚协议链接

- OpenSpec tasks: 1.2
- Proves: integration-curryxu / 页脚提供协议链接 / 首页页脚的两个链接、小屏与键盘
- Files:
  - Create: `apps/web/src/components/SiteFooter.tsx`、`SiteFooter.module.css`、`SiteFooter.test.tsx`、`apps/web/e2e/footer.spec.ts`
  - Modify: `apps/web/src/app/layout.tsx`、`layout.test.tsx`
- Interfaces:
  - Produces: `export default function SiteFooter()`，渲染 `<footer>`，含「用户协议」「隐私政策」两个普通 `<a>`。
- RED:
  - [ ] `SiteFooter.test.tsx`「页脚提供协议链接」：`contentinfo` 内两个链接的 `href` 分别是两个协议地址，没有 `target`。
  - [ ] `layout.test.tsx` 加一条：`<body>` 的最后一个子元素类型是 `SiteFooter`。
  - [ ] `footer.spec.ts`：①首页两个链接的 `href`；②视口 320×640，连续按 Tab，「用户协议」「隐私政策」依次获得焦点，各自 `outline-width` 为 `2px`、`text-decoration-line` 为 `underline`，高度 ≥ 24；`scrollWidth <= clientWidth`；③同一视口把根字号设为 `20px` 后仍无横向滚动；④浅色与深色下首页 axe 无 serious / critical。
  - [ ] 运行 `pnpm --dir apps/web exec vitest run src/components/SiteFooter.test.tsx`，预期失败：模块不存在。
- GREEN:
  - [ ] 样式照 `SiteHeader.module.css` 的写法：外层 `border-top: 1px solid var(--border)`；内层 `max-width: var(--container-max)`、居中、本文件内声明 `--page-gutter` 的三个断点（令牌守卫按文件检查）、`padding: var(--space-4) var(--page-gutter)`、`flex` 且可换行、`gap: var(--space-4)`、`font-size: var(--text-sm)`；链接 `inline-flex`、`min-height: var(--space-6)`。不写 `text-decoration: none`。
  - [ ] `layout.tsx` 在 `<main>` 之后放 `<SiteFooter />`。
- Verify:
  - [ ] vitest 通过；`make e2e E2E_ARGS="e2e/footer.spec.ts"` 通过；`make check` 通过。
  - [ ] 提交 `feat(web): 页脚加用户协议与隐私政策链接`

### Task 3: 中文 404 页

- OpenSpec tasks: 1.3
- Proves: site-shell / 不存在的地址显示中文说明页（两个 Scenario）、页面正文与页眉对齐（四个 Scenario）；integration-curryxu / 404 页上的账号链接
- Files:
  - Create: `apps/web/src/app/not-found.tsx`、`apps/web/e2e/not-found.spec.ts`
  - Rewrite: `apps/web/e2e/layout.spec.ts`
- Interfaces:
  - Produces: `export default function NotFound()`：`<h1>页面不存在</h1>` 与指向 `/`、文字「回到首页」的 `Link`，不加别的文案。
- RED:
  - [ ] `not-found.spec.ts`：「打开不存在的地址」：`/no-such-page` 状态 404、`h1` 恰好一个且为「页面不存在」、`main` 内「回到首页」指向 `/`、页脚存在；「两种外观下的可访问性」：`colorScheme` 分别为 light、dark，axe 无 serious / critical。
  - [ ] `layout.spec.ts` 改用 `@playwright/test`：保留首页 1280、768、320 三条（断言值不变）；「其他页面同样对齐」只剩 `/no-such-page`（1280，左边缘差 ≤ 1px）；删掉账号相关页面的用例。
  - [ ] 运行 `make e2e E2E_ARGS="e2e/not-found.spec.ts"`，预期失败：标题是框架默认的英文页。
- GREEN:
  - [ ] 按 Interfaces 写 `not-found.tsx`，不加样式文件，沿用 `main` 的边距。
- Verify:
  - [ ] `make e2e E2E_ARGS="e2e/not-found.spec.ts e2e/layout.spec.ts"` 通过；`make check` 通过。
  - [ ] 提交 `feat(web): 新增中文 404 页`

### Task 4: 删除认证代码

- OpenSpec tasks: 2.1、2.2、2.3、2.4
- Proves: integration-curryxu / 旧账号地址不存在（两个 Scenario）、公开页面不依赖登录状态（两个 Scenario）；site-deployment / 站点提供自足的健康检查（两个 Scenario）
- Files:
  - Delete（`apps/web/src/` 下）：`app/{login,register,forgot-password,account,legal,service-unavailable}/`、`features/account/`、`lib/{auth-api,session,security,config}/`、`testing/`、`components/form/`、`components/RetryLink{,.test}.tsx`、`lib/logging/server-logger{,.test}.ts`、`proxy.ts`、`proxy.test.ts`、`styles/form-style.test.ts`
  - Delete（`apps/web/e2e/` 下）：`a11y`、`account`、`account-deletion`、`credentials`、`cross-site`、`forgot-password`、`keyboard`、`legal`、`login`、`rate-limit-headers`、`register`、`resilience`、`responsive`、`session` 的 `.spec.ts`，以及 `support/`
  - Create: `apps/web/e2e/keyboard.spec.ts`（重写，只留一条公开页面用例）
  - Rewrite: `apps/web/e2e/public-pages.spec.ts`
  - Modify: `apps/web/src/app/page.tsx`、`page.test.tsx`、`app/healthz/route.ts`、`route.test.ts`、`next-config.test.ts`、`apps/web/playwright.config.ts`、`package.json`、`pnpm-lock.yaml`、`eslint.config.mjs`、`scripts/check-web-image.sh`
- Interfaces:
  - Consumes: Task 3 的 `not-found.tsx`（旧地址落到它）。
  - Produces: 站点启动不需要任何认证环境变量；Task 6 据此删任务定义里的配置。
- RED:
  - [ ] `public-pages.spec.ts` 改用 `@playwright/test`，保留 HSTS 与 `/healthz` 两条（测试名改为现需求名「站点经 HTTPS 提供服务」「站点提供自足的健康检查」），新增：
    - 「旧账号地址不存在 / 六个旧地址都返回 404」：`/login`、`/register`、`/forgot-password`、`/account`、`/legal/terms`、`/legal/privacy`，`maxRedirects: 0`，状态 404，无 `location` 头。
    - 同需求：`/login?next=%2Faccount` 状态 404、无 `location`；`POST /login` 状态 ≥ 400、无 `set-cookie`；`/login/` 跟随跳转后 404。
    - 「带着旧登录 Cookie 访问」：Cookie `cx_access_token=x; cx_refresh_token=y`，`GET /account` 为 404、无 `set-cookie`。
    - 「公开页面不依赖登录状态 / 带登录 Cookie 的请求得到相同页面」：`/` 带 `cx_access=anything` 与不带，状态都是 200、正文逐字相同、都无 `set-cookie`。（回归守卫，当前即通过。）
    - 「账号服务不可达时首页照常」：`GET /` 为 200（配合下面去掉 `webServer.env`）。
  - [ ] 运行 `make e2e E2E_ARGS="e2e/public-pages.spec.ts"`，预期失败：旧地址返回 200 或 3xx。
  - [ ] `check-web-image.sh`：三处 `docker run` 去掉 `AUTH_API_SERVICE_KEY`、`SITE_ORIGIN`、`AUTH_API_BASE_URL`；删 `K`、密钥检查与跳转检查；资源探测只请求 `/` 与 `/healthz`；新增检查 `/login` 返回 404。检查项重编号为 ①镜像构建 ②/healthz（没有认证配置也能启动）③旧地址 404 ④资源探测 ⑤监听所有接口，头部注释同步。
  - [ ] 运行 `bash scripts/check-web-image.sh`，预期失败：③实际返回 200。
- GREEN:
  - [ ] 按 Files 删除。`page.tsx` 只留 `<article>`；`page.test.tsx` 去掉 `next/navigation` 的 mock 与 alert 用例。
  - [ ] `keyboard.spec.ts`：首页上站名、「首页」「账号」、两个协议链接宽高都 ≥ 24。
  - [ ] `playwright.config.ts` 去掉 `E2E_SERVICE_KEY` 导入、`webServer.env` 与关于认证桩的注释（`workers: 1` 保留）。
  - [ ] `pnpm --dir apps/web remove sanitize-html @types/sanitize-html`；`package.json` 删 `stub:auth`；`eslint.config.mjs` 删 `src/testing/**` 的放行段。
  - [ ] `healthz/route.ts`、`route.test.ts`、`next-config.test.ts` 的需求名改为现名；`route.test.ts` 的第二条改名「没有认证配置也能启动」。
- Verify:
  - [ ] `git grep -nE "features/account|lib/(auth-api|session|security|config)|AUTH_API|SITE_ORIGIN|TRUSTED_PROXY|sanitize-html" -- apps/web scripts` 无结果。
  - [ ] `rm -rf apps/web/.next`（旧路由的类型残留会让 typecheck 误报），`make check` 通过。
  - [ ] `make e2e` 全部通过。
  - [ ] 提交 `feat(web)!: 账号功能下线，删除认证页面与会话代码`

### Task 5: 冒烟检查改为 6 项

- OpenSpec tasks: 3.1（冒烟部分）、3.4
- Proves: site-deployment / 发布后自动冒烟检查（五个 Scenario）
- Files:
  - Modify: `deploy/tests/run.sh`、`deploy/tests/fakes/curl`、`deploy/smoke.sh`、`deploy/deploy.sh`（用法里的「7 项」）
- Interfaces:
  - Produces: 检查名依次为 `healthz`、`home`、`http-redirect`、`hsts`、`account-link`、`login-gone`；Task 6 的手册按此写。
- RED:
  - [ ] `fakes/curl`：调用没带 `-o` 时，把响应文件里首个空行之后的内容作为正文写到 stdout；带 `-o` 时行为不变。
  - [ ] `_setup_smoke_responses <curl_dir> [healthz_status] [hsts_value] [login_status] [home_body]`：默认 `login_status=404`、`home_body` 含 `<a href="https://curryxu.com/account">账号</a>`；明文重定向的键改为 `http__blog_curryxu_com_healthz_from_smoke`，`Location: https://blog.curryxu.com/healthz?from=smoke`；删 account、register 响应。
  - [ ] 用例：通过数 7 改 6；「地址与期望不一致时失败」里其余通过数 6 改 5，`Location` 列表改为 `…:8443/healthz?from=smoke`、`https://other.curryxu.com/healthz?from=smoke`、`…/other?from=smoke`、`…/healthz?from=other`、`http://blog.curryxu.com:443/healthz?from=smoke`、`…:443/other?from=smoke`、`…/healthz?from=smoke:443`、空串；「带默认端口 443」与「非 301」两例换新路径。
  - [ ] 删两条 `account-redirect` 用例；新增：`account-link / 首页没有账号链接时判失败`、`login-gone / 登录页仍返回 200 时判失败`（各断言非 0 退出与 `失败 <名称>`）、`account-link / 首页正文很大时仍通过`（链接后接 ≥ 200 KB 正文）。
  - [ ] 运行 `bash deploy/tests/run.sh`，预期冒烟用例失败：通过数与检查名不符。
- GREEN:
  - [ ] `smoke.sh`：`http-redirect` 请求 `/healthz?from=smoke`；第 5 项 `account-link` 取首页正文（不带 `-o`）进变量，用 `grep -qF 'href="https://curryxu.com/account"' <<<"$body"`（脚本开着 `pipefail`，不用管道）；第 6 项 `login-gone`：`GET /login` 为 404，否则 `HTTP <码>（期望 404）`。删 `account-redirect`、`login-page`、`register-page`，文件头注释改 6 项。
- Verify:
  - [ ] `bash deploy/tests/run.sh` 全部通过；`make check` 通过。
  - [ ] 提交 `feat(deploy): 冒烟检查改为账号链接与旧登录页下线`

### Task 6: 部署配置、密钥权限与部署手册

- OpenSpec tasks: 3.1（模板与脚本部分）、3.2、3.3、4.1
- Proves: site-deployment / 站点经 HTTPS 提供服务（两个 Scenario，模板断言）、发布后自动冒烟检查（手册）
- Files:
  - Modify: `deploy/tests/run.sh`、`deploy/tests/assert_templates.py`、`deploy/cfn/{app,base,ci}.yaml`、`deploy/{release,rollback,deploy}.sh`、`deploy/lib/common.sh`、`deploy/deploy.example.env`、`deploy/README.md`、`openspec/specs/site-deployment/spec.md`（只改 Purpose）
  - Delete: `deploy/secrets.sh`
- Interfaces:
  - Consumes: Task 4（站点无认证配置也能跑）、Task 5 的检查名。
  - Produces: app 栈参数只剩 `ClusterName`、`SubnetIds`、`WebImageTag`、`WebDesiredCount`、`WebCpu`、`WebMemory`。
- RED:
  - [ ] `assert_templates.py`：
    - 执行角色用例改为：仍只有一个 `AWS::IAM::Role`，内联策略里没有任何 `secretsmanager:` 动作。
    - 删 `TrustedProxyHops` 用例。
    - 无密钥用例改为：没有 `Secrets`；环境变量名集合恰好是 `NODE_ENV`、`HOSTNAME`；参数里没有 `AuthServiceKeySecretArn`、`SiteOrigin`、`AuthApiBaseUrl`、`TrustedProxyHops`。
    - CI 角色用例改为：没有任何 `secretsmanager:` 动作。
  - [ ] `run.sh` 发布与回滚：删假响应里的 `secretsmanager__describe_secret`；「显式传入规格」用例只改 `WebMemory`，并断言没有 `describe-secret` 调用、日志里没有上述四个参数名；回滚的 `stack_parameter` 序列改为 `.2` ClusterName、`.3` SubnetIds、`.4` WebDesiredCount、`.5` WebCpu、`.6` WebMemory。
  - [ ] `run.sh` 其余：删全部 `secrets.sh` 用例（保留 `.gitignore` 那条）；两条 `deploy.sh all` 用例去掉密钥准备与断言，顺序改为 infra → release → status → smoke；`_valid49` 去掉 `secrets`。
  - [ ] `run.sh`「README 与脚本、站点、模板的实际行为一致」：删账号流程、秘书配密钥、`secrets.sh:已创建` 三组断言；加：验收清单含 `account-link`、`login-gone`；手册有「账号功能下线的上线步骤」一节，含 `trusted_client_ip_keys`、`delete-secret`、`恢复期`、`ci-role`。
  - [ ] 运行 `make deploy-check`，预期失败：模板断言报仍有 `Secrets` 与密钥权限。
- GREEN:
  - [ ] `app.yaml`：删四个参数、同名对应的三个环境变量与 `Secrets`。`base.yaml`：删 `secrets-read` 策略。`ci.yaml`：删 `DescribeAppSecret`。
  - [ ] `release.sh`：删三个 `app_default`、`describe-secret` 段与对应 `--parameter-overrides`。`rollback.sh`：删对应读取与传参，注释同步。`deploy.sh`：删 `secrets` 子命令及 `all` 里的调用。`common.sh`：删 `SECRET_NAME`。删 `secrets.sh`；`deploy.example.env` 删密钥文件段。
  - [ ] `README.md`：
    - 删认证配置、密钥生成与上传、与秘书配对和轮换、账号流程与限流验收各节，步骤重新编号。
    - 冒烟表改为 6 项；验收清单改为查账号链接、协议链接、`/login` 404。
    - 回滚一节写明限制：回滚到改动前的镜像时认证页不可用，公开页与 `/healthz` 不受影响。
    - CI 权限说明去掉 DescribeSecret；费用表去掉密钥一行，合计改为 13.2–14.2 美元。
    - 新增「账号功能下线的上线步骤」：前置（登录页已上线、改名已合并且 `ci-role.sh` 已重跑、三个 curryxu.com 地址可打开）与 design.md Migration Plan 的四步和回退，删除密钥用默认恢复期。
  - [ ] `openspec/specs/site-deployment/spec.md` 的 Purpose：删掉末尾的「，并且服务密钥不进入仓库、镜像与日志」，句子以「需要时回滚。」结束。现在不提前改，因为删密钥之前这句仍是现状。单独提交，说明为 `docs(spec): 修正 site-deployment 的 Purpose（主人批准的例外：直接改主规格）`。
- Verify:
  - [ ] `openspec validate --all --strict` 通过；`git diff main -- openspec/specs` 只有 Purpose 这一行。
  - [ ] `make deploy-check` 通过（含 cfn-lint 与模板断言，只核对不部署）。
  - [ ] `git grep -nE "AUTH_API|secrets\.sh" -- deploy/README.md` 无结果。
  - [ ] `git grep -nE "AUTH_API|AuthService|AuthApiBaseUrl|TrustedProxy|SiteOrigin|SECRET_NAME|secrets\.sh" -- deploy ':!deploy/tests'` 只允许手册回退说明里的文字，不得有脚本与模板命中。
  - [ ] `make check` 通过。
  - [ ] 提交 `feat(deploy)!: 去掉认证配置、服务密钥与密钥权限`

### Task 7: 更新基线

- OpenSpec tasks: 4.2
- Proves: integration-curryxu / 博客后端不提供账号接口、博客数据库不保存账号数据（已有 pytest）
- Files:
  - Modify: `docs/baseline/arch.md`、`docs/baseline/prod.md`
- Interfaces:
  - Consumes: Task 4、Task 6 完成后的实际状态。
- RED:
  - 纯文档，例外于 TDD（sdd-standard §4）；替代验证为下面的检索与维护人评审。
  - [ ] 运行 `git grep -nE "auth-api|auth-service-key" -- docs/baseline`，预期有结果。
- GREEN:
  - [ ] `arch.md`：§1 邮件行（账号邮件由 curryxu.com 发送）；§3 `core/` 说明、「user_id 指……账号的标识」改为 curryxu.com 账号、删认证客户端例外；§4 账号密码归属改为 curryxu.com；§7 账号条改为：账号、登录、会话与协议由 curryxu.com 提供，博客不接触密码、令牌与邮箱，后端需要识别用户时由首个需要它的 change 设计校验并回填；「已确认的默认值」与「遗留事项」里账号服务的归属同步改。文件头版本号加一档。
  - [ ] `prod.md` §3：`site-deployment` 行去掉密钥管理；`account` 行标注「已下线，由 curryxu.com 提供」；加一行 `integration-curryxu`（账号与协议交给 curryxu.com 后博客的行为）。§2 没有需要改的归属表述。
- Verify:
  - [ ] `git grep -nE "auth-api|auth-service-key" -- docs/baseline` 无结果。
  - [ ] `cd apps/api && uv run pytest tests/integration/test_account_removed.py tests/integration/test_migrations.py tests/unit/test_openapi.py` 通过；`make check` 通过。
  - [ ] 提交 `docs: 基线改为账号由 curryxu.com 提供`，留给基线维护人评审。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 2 |
| 1.3 | Task 3 |
| 2.1 | Task 4 |
| 2.2 | Task 4 |
| 2.3 | Task 4 |
| 2.4 | Task 4 |
| 3.1 | Task 5、Task 6（两处都见红后再勾选） |
| 3.2 | Task 6 |
| 3.3 | Task 6 |
| 3.4 | Task 5 |
| 4.1 | Task 6 |
| 4.2 | Task 7 |
