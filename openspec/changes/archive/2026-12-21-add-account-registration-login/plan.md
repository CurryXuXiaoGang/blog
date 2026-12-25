# Implementation Plan: add-account-registration-login

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task（禁止 Native / executing-plans）。Steps use checkbox (`- [ ]`) syntax for tracking。

Spec: openspec/changes/add-account-registration-login/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 站点提供注册页、登录页、账号页、协议页，以及会话续期、退出、需登录页的引导和页眉「账号」入口；认证走「我的秘书」线上账号服务，浏览器拿不到令牌与服务密钥；页面正文与页眉共用左右边距。

**Architecture:** 全部在站点服务端完成：Server Action 调用手写的认证服务客户端 `lib/auth-api/`，令牌放进博客域名下的 HttpOnly Cookie，续期、会话核对、503 判定与受保护页引导在拦截层 `proxy.ts` 完成（design.md D2、D3、D5、D6、D7、D17）；发验证码、注册、登录三个请求带服务密钥与访客真实 IP（D10）；站点的故障与边界测试用内存里的认证服务替身，替身与客户端共用取自「我的秘书」源码的契约样例（D15）。样式只引用已合并的新令牌（D13、D14）。

**Tech Stack:** Next.js 16.5（App Router、`proxy.ts`）、React 19、TypeScript strict、Vitest + Testing Library、Playwright + `@axe-core/playwright`（已是 devDependency）、`sanitize-html`（见「Plan 阶段的决定」第 5 条）。

## 前置条件

不再依赖 `add-account-auth-api`。已满足：`chore-bootstrap-site`（arch.md §2「已落地」）与 `update-site-visual-style`（主规格 `site-shell`、docs/baseline/design.md v1.1）已合入 main，本分支于 2026-12-20 合入 origin/main（5507ad5）后 `make check` 通过。apply 开始前先做两件事，任一不成立就停止，用 `/openspec-update-change add-account-registration-login` 回改：

- 对比 `.openspec.yaml` 的 `x-baseline-rev`（0106cd1）与 `git log -1 --format=%h -- docs/baseline`，不同则确认规划是否需要调整。
- 在 worktree 根目录运行 `make check`，确认起点全绿。

## 命令与路径

下表是骨架落地后的真实取值（原先的占位符已全部替换，`gate-apply` 的检查对象是本文件里没有未替换的占位符）：

| 项 | 取值 |
|---|---|
| 运行单个前端测试文件或目录（RED 阶段用） | `pnpm --dir apps/web exec vitest run <路径>`，路径相对 `apps/web`，例如 `src/lib/auth-api`（arch.md §2「单个测试的运行方式」） |
| 运行单个端到端用例文件 | `make e2e E2E_ARGS="e2e/<文件>.spec.ts"`（arch.md §2；需要 Docker，起 compose 项目 `curryxu-e2e`） |
| 绿灯 | `make check`；测试 `make test`；端到端 `make e2e` |
| Playwright 配置 | `apps/web/playwright.config.ts`：`testDir: ./e2e`，单个 `chromium` project，`webServer` 以 `next start --port 3100` 起站点、`reuseExistingServer: false`（既有，Task 4 修改） |
| 拦截层 | `apps/web/src/proxy.ts`（Next.js 16 的 proxy 文件约定，导出 `proxy` 函数与 `config`，Node.js 运行时；官方文档在 `apps/web/node_modules/next/dist/docs/app/api-reference/file-conventions/proxy.md`，目前不存在这个文件） |
| 页眉、根布局、全局样式 | `apps/web/src/components/SiteHeader.tsx` 与 `SiteHeader.module.css`、`apps/web/src/app/layout.tsx`、`apps/web/src/app/globals.css` |
| 令牌 | `apps/web/src/styles/tokens.css`（只读，不改、不新增令牌） |
| 既有的样式守卫 | `apps/web/src/styles/no-hardcoded-values.test.ts`、`tokens.test.ts`，须保持通过：组件 CSS 不写死颜色与像素字号；`text-decoration: none` 只允许出现在 `SiteHeader.module.css`，且须有 `:hover` 与 `:focus-visible` 的下划线对应规则 |
| 既有的 ESLint 规则 | `apps/web/eslint.config.mjs`：`src` 下禁 `any`、禁 `react/no-danger`、组件内禁 `fetch`（`src/lib/**` 放行） |
| 认证服务 | 生产基础地址 `https://mysecretary.curryxu.com/api`；测试替身 `http://127.0.0.1:4101/api`；8 个操作的路径、状态码与错误体见 design.md 的「我的秘书」认证契约表 |
| 站点服务端环境变量 | `AUTH_API_BASE_URL`、`AUTH_API_SERVICE_KEY`、`SITE_ORIGIN`、`TRUSTED_PROXY_HOPS`；e2e 的取值写在 `playwright.config.ts` 的 `webServer.env` |
| 邮件捕获工具与真实后端冒烟 | 不需要（design.md D19） |

## Plan 阶段的决定

下面是 plan 里自己做的决定（design.md 没有写到）。第 1、3、4、5、6、8 条与原文一致，owner 已于 2026-12-15 读完 plan 后逐条接受；第 2、7、9、10 条有改动，改动部分标「2026-12-20 更新」，第 11 至 16 条是新增；2026-12-20 的改动与新增条目 owner 已全部接受（Orca item「博客网站：注册登录界面」，「全部接受，开始实现」），来源都是「人确认（owner，2026-12-20）」：

1. Cookie 名：`cx_access_token`、`cx_refresh_token`。（人确认（owner，2026-12-15））
2. 环境变量：`AUTH_API_BASE_URL`（必填，缺失即启动失败，值含 `/api`，去掉末尾斜杠）、`SITE_ORIGIN`（默认 `http://localhost:3000`）、`TRUSTED_PROXY_HOPS`（默认 1，非法值按 1）。（人确认（owner，2026-12-15））2026-12-20 更新：新增 `AUTH_API_SERVICE_KEY`（可选，空白按未配置，只读这个名字，不读任何 `NEXT_PUBLIC_` 变量）。（人确认（owner，2026-12-20））
3. 跨站校验：非 GET、HEAD、OPTIONS 的请求，`Origin` 缺失或不等于 `SITE_ORIGIN` 一律 403；校验放在拦截层，动作里再兜底。（人确认（owner，2026-12-15））
4. 注册前取不到协议版本时，跳过协议记录、照常注册，只记一条日志。（人确认（owner，2026-12-15））
5. 消毒库选 `sanitize-html`（MIT，解包 86 640 字节，6 个直接依赖，2026-12-14 查到 2.18.2，版本以 pnpm-lock 为准；类型包 `@types/sanitize-html` MIT）。备选 `isomorphic-dompurify`：MIT，但依赖 jsdom（解包约 7 MB），站点只在服务端消毒，不值得。「我的秘书」的协议文本是完整的 HTML 文档（含 `<head>`、`<title>`、`<style>`），且用 27 个 `<h1>` 做条款标题：只保留正文标签，丢弃 `style` 与 `title` 的内容，`h1` 一律降为 `h2`，页面自己只有一个 `h1`。（人确认（owner，2026-12-15））
6. 注册表单的视觉顺序与 Tab 顺序：邮箱、验证码（含「获取验证码」按钮）、密码、协议勾选、提交；校验顺序仍按规格（协议、邮箱、验证码、密码）。（人确认（owner，2026-12-15））
7. 只有验证码倒计时期间「获取验证码」带 `disabled`（规格要求不可点击）；其他情形按钮不置灰（D13）。（人确认（owner，2026-12-15））2026-12-20 更新：认证服务要求等待超过 60 秒时不倒计时、不 `disabled`。（人确认（owner，2026-12-20））
8. 表单用受控输入，保留内容靠前端状态，密码不经由动作状态回传；密码不 trim，邮箱 trim。（人确认（owner，2026-12-15））
9. 测试辅助放 `apps/web/src/testing/auth-stub/`。（人确认（owner，2026-12-15））2026-12-20 更新：不再有 `stub` 与 `smoke` 两个 Playwright project 和两个站点端口；沿用既有的单个 `chromium` project 与站点端口 3100，认证服务环境变量写进既有的 `webServer.env`，替身在测试 worker 里起在端口 4101，配置 `workers: 1`（站点与替身都只有一个固定端口的实例，用例必须串行）。（人确认（owner，2026-12-20））
10. `/account` 取不到认证服务（续期或取当前用户的网络类失败）时，页面显示「服务暂时不可用，请稍后重试」，状态码 503。（人确认（owner，2026-12-15））2026-12-20 更新：机制改为 design.md D17（拦截层 `rewrite` 到 `/service-unavailable` 并带 `status: 503`）。（人确认（owner，2026-12-20））
11. 客户端对每个成功响应做形状守卫，形状不符按 `unavailable` 处理，只记「哪个操作」的日志，不记响应正文；契约样例放 `lib/auth-api/samples.ts`，注释写明取自 mysecretary 的哪个源文件，客户端测试与替身共用。（人确认（owner，2026-12-20））
12. 发验证码、注册、登录三个请求带 `X-Service-Key` 与 `X-Trusted-Client-IP`，其余请求都不带；没有密钥两个头都不带；访客地址不是合法的单个 IP 时只带密钥；生产环境缺密钥时创建客户端打一条不含值的警告日志（design.md D10 ①–⑥）。（人确认（owner，2026-12-20））
13. 表单件放通用的 `apps/web/src/components/form/`：`TextField`、`PasswordField`、`FormAlert` 与共用的 `form.module.css`，`components` 不导入 `features`。（人确认（owner，2026-12-20））
14. `SiteHeader` 接受子元素并渲染在主导航「首页」之后，导出导航链接的样式类名 `navLinkClassName`；`AccountEntry` 在 `features/account/`，由 `app/layout.tsx` 传入；入口链接 `prefetch={false}`（D4、D11）。（人确认（owner，2026-12-20））
15. 页面容器：`globals.css` 里局部变量 `--page-gutter`（640px 以下取手机边距，640 至 1023px 取平板边距，1024px 及以上取桌面边距），`main` 与页眉内层容器共用（D18）。（人确认（owner，2026-12-20））
16. 协议页唯一一处 `dangerouslySetInnerHTML` 在 `LegalDocument.tsx`，输入来自 `sanitizeLegalHtml`，用 `// eslint-disable-next-line react/no-danger -- 输入已经过 sanitizeLegalHtml 的白名单消毒（arch.md §4）` 豁免；一个测试断言 `src` 下只有这一个文件含 `dangerouslySetInnerHTML`。（人确认（owner，2026-12-20））

## Global Constraints

下列条目从 sdd-standard 与基线逐字摘录；每个 Task 的要求都隐含这一节。

- sdd-standard §4：「**TDD**：每个 plan Task 都按 RED → GREEN → 重构推进：先写失败测试，并确认它按预期失败；再写最小实现；最后重构。」
- sdd-standard §4：「**绿灯**：以 docs/baseline/arch.md 定义的全量测试命令为准，没定义时先补进基线。不能只跑新测试文件。失败要逐个点名，包括不是你造成的。」
- sdd-standard §4：「**可追溯**：每个 Scenario 至少由 1 个自动化测试证明；测试名包含 Requirement 或 Scenario 的名称。」
- sdd-standard §4：「**证据**：命令 + 输出摘要 + commit SHA，写入 verification.md。子 Agent 的「已完成」自述、对话里的总结都不算证据。」
- sdd-standard §6.9：「工具链排除目录：tsconfig、测试 runner、lint、构建、格式化都必须排除 `.worktrees/`、`.superpowers/`、`.sdd/`、`.claude/`。」
- CLAUDE.md：「Conventional Commits：规划产物用 docs(spec)，归档用 chore(spec)，代码用 feat / fix / test / refactor。一个 change 对应一个分支、一个 PR。」
- arch.md §1：Next.js（App Router，TypeScript strict）16；React 19；Node.js LTS 26；前端包管理 pnpm。
- arch.md §2：「**绿灯 = `make check` 通过。**」；「测试**不得访问真实的 AWS 资源、外部服务与 AI**」；「**接口契约一致性检查**：`make check` 里会重新生成接口客户端，生成后工作区有改动就失败。」
- arch.md §3：「所有后端调用经 `lib/` 里**生成的**接口客户端，不在组件里散落 `fetch`。」（本 change 对认证服务的偏离见 design.md D7，已批准（owner，2026-12-20）；组件内不散落 `fetch` 仍然适用）；「`features` 之间只能通过各自的 `index.ts` 互相引用，**工具之间不得互相引用**；`components` 不得导入 `features`。」；「受保护页面的权限检查在**服务端**做；前端隐藏按钮不算权限。」；「**带登录态的响应必须标记为不可被共享缓存**。」
- arch.md §4：「`strict` 打开；禁止 `any`（确需时用 `unknown` 加收窄，或写明理由）。」；「函数组件加 Hooks；服务端能做的事不放到客户端。」；「ESLint 带 `jsx-a11y`、`react-hooks`，Prettier 管格式。」；「禁止：组件内散落 `fetch`、在渲染路径里改全局状态、未经消毒的 `dangerouslySetInnerHTML`。」；「注释只写「为什么」，不解释「是什么」。」
- arch.md §5：前端单元与组件用 Vitest + Testing Library，「与源码同目录，`*.test.ts(x)`」；端到端用 Playwright，位置 `apps/web/e2e/`；可访问性：「关键页面无 serious / critical 问题」，axe（经 Playwright）。
- arch.md §7：「会话用 `HttpOnly`、`Secure`、`SameSite=Lax` 的 Cookie，写接口要有 CSRF 防护。」；「用户与工具产生的内容展示前必须经白名单消毒（BR-5）」；「密钥放 Secrets Manager，不进仓库与镜像」；「新增依赖要说明用途、许可证与体积」。
- design.md（本 change）D2：两个 Cookie（访问令牌与刷新令牌），`Path=/`、`HttpOnly`、`SameSite=Lax`、生产环境 `Secure`，`Max-Age` 取各自 JWT 的 `exp`。D7：客户端只在服务端使用，所有请求带 15 秒超时。D10：发验证码、注册、登录三个请求带服务密钥与访客来源地址，访客地址取 `X-Forwarded-For` 倒数第 N 项且须是单个合法 IP，密钥只放服务端运行时环境变量，绝不用 `NEXT_PUBLIC_` 前缀，站点不自建限流。
- docs/baseline/design.md §2.1：「组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。」；§2.5：「浅色为默认，深色通过 `@media (prefers-color-scheme: dark)` 覆盖；`html` 声明 `color-scheme: light dark`。」「**无手动切换入口**。」
- docs/baseline/design.md §4：「**容器**：最大 `1200px`；边距桌面 24px、平板 16px、手机 12px。」「**工具页用同一套令牌，只是更紧凑**：区块纵向间距取 `space-8` 到 `space-12`，不使用内容站的 `section-y-*`。」
- docs/baseline/design.md §5：链接「正文内链接常驻下划线，颜色用 `accent-text`；悬停时下划线加粗。页眉与导航链接静止时不加下划线，悬停与键盘聚焦时出现下划线，同时文字变 `fg`」；主要按钮「`accent` 底，`accent-on` 字，每屏至多一个；悬停 `accent-hover`，按下 `accent-active`；禁用时 `border` 底加 `muted` 文字」；输入框「**带边框**（`border-input`），圆角 `radius-md`，必须有显式的 `label`；聚焦时边框变 `accent`；错误时边框变 `danger`，错误信息与控件关联」；提示条「就地显示，带图标与文字，不用弹窗；颜色用 `*-text` 令牌，背景用 `*-soft`」。
- docs/baseline/design.md §6：「未登录访问受保护页 | 只显示「需要登录」与登录入口（登录后回到原页）；**不渲染受保护内容的任何部分**」；「404 / 5xx | 说明页面不存在或站点出了问题；**HTTP 状态码必须与页面一致**」。
- docs/baseline/design.md §7：「目标：**WCAG 2.2 AA**。」；「**目标尺寸**：可点击元素至少 24 × 24 CSS px（WCAG 要求），移动端按 44 × 44 设计。」；「**表单**：控件有显式 `label`；错误信息与控件关联；错误出现时通知读屏。」；「**语言**：`<html lang="zh-CN">`。」
- docs/baseline/design.md §8：「最小支持宽度 320px：不出现横向滚动条（代码块与表格在自己的容器内滚动）。」
- docs/baseline/design.md §9：「简体中文，平实、简洁，像对一个读者说话；不用感叹号和表情符号。」；「中文与英文、数字之间加一个空格」；「错误文案先说发生了什么，再说怎么办」。

## Tasks

### Task 1: 认证服务客户端、契约样例与认证服务替身

- OpenSpec tasks: 1.1
- Proves: account / 认证服务异常时的表现 / 登录时认证服务不可达、认证服务无响应时超时、注册时认证服务返回服务端错误；account / 认证请求来源限流 / 转发访客自己的来源地址、发送验证码与注册同样带上、取不到合法来源地址时只带服务密钥、没有配置服务密钥时两项都不带、续期与取当前用户不带服务密钥（客户端一层，端到端在 Task 9）；account / 凭据不外泄 / 页面与脚本里没有服务密钥（环境变量与导入守卫一层）；design.md D7、D8、D10、D15、D20
- Files:
  - Create: `apps/web/src/lib/config/env.ts`、`env.test.ts`
  - Create: `apps/web/src/lib/auth-api/types.ts`、`samples.ts`、`guards.ts`、`guards.test.ts`、`errors.ts`、`errors.test.ts`、`client.ts`、`client.test.ts`、`server.ts`、`server.test.ts`、`index.ts`、`boundaries.test.ts`
  - Create: `apps/web/src/testing/auth-stub/state.ts`、`server.ts`、`server.test.ts`
- Interfaces:
  - Consumes: design.md 的「我的秘书」认证契约表；`node:net` 的 `isIP`。
  - Produces（后面的 Task 都用）：

```ts
// lib/auth-api/types.ts
export type AuthUser = { id: string; nickname: string; avatarUrl: string | null; timezone: string };
export type CurrentUser = AuthUser & { createdAt: string };
export type AuthTokens = { accessToken: string; refreshToken: string };
export type AuthSession = AuthTokens & { isNew: boolean; user: AuthUser };
export type ApiErrorKind = "business" | "validation" | "rate_limited" | "unauthorized" | "unavailable";
export type ApiError = { kind: ApiErrorKind; status: number | null; message: string; retryAfterSeconds?: number };
export type Result<T> = { ok: true; value: T } | { ok: false; error: ApiError };
export type CallContext = { clientIp: string | null };
export type LegalKind = "terms" | "privacy";
export type AuthOperation = "sendCode" | "register" | "login" | "refresh" | "me" | "legalVersion" | "legalDocument" | "agree";
export interface AuthApi {
  sendCode(input: { email: string }, ctx: CallContext): Promise<Result<{ resendAfterSeconds: number }>>; // 请求体固定带 purpose: "register"
  register(input: { email: string; code: string; password: string }, ctx: CallContext): Promise<Result<AuthSession>>;
  login(input: { email: string; password: string }, ctx: CallContext): Promise<Result<AuthSession>>;
  refresh(input: { refreshToken: string }, ctx: CallContext): Promise<Result<AuthTokens>>;
  me(accessToken: string, ctx: CallContext): Promise<Result<CurrentUser>>;
  legalVersion(ctx: CallContext): Promise<Result<{ termsVersion: string | null; privacyVersion: string | null }>>;
  legalDocument(kind: LegalKind, ctx: CallContext): Promise<Result<{ version: string; html: string }>>;
  agree(input: { version: string }, accessToken: string, ctx: CallContext): Promise<Result<{ success: true }>>;
}
// lib/auth-api/guards.ts：对未知的响应体做形状守卫，不符返回 null
export function parseSendCode(body: unknown): { resendAfterSeconds: number } | null;
export function parseAuthSession(body: unknown): AuthSession | null; // 只取 id、nickname、avatarUrl、timezone，忽略 user 里的其他字段
export function parseTokens(body: unknown): AuthTokens | null;
export function parseCurrentUser(body: unknown): CurrentUser | null;
export function parseLegalVersion(body: unknown): { termsVersion: string | null; privacyVersion: string | null } | null;
export function parseLegalDocument(body: unknown): { version: string; html: string } | null;
export function parseSuccess(body: unknown): { success: true } | null;
// lib/auth-api/errors.ts
export const UNAVAILABLE_MESSAGE = "服务暂时不可用，请稍后重试";
export const INVALID_INPUT_MESSAGE = "请检查输入内容是否完整、格式是否正确";
export const THROTTLED_MESSAGE = "操作太频繁，请稍后再试";
export function normalizeError(input: { operation: AuthOperation; status: number | null; body: unknown; cause?: "timeout" | "network" }): ApiError;
// lib/auth-api/client.ts, server.ts
export function createAuthApi(options: { baseUrl: string; serviceKey?: string | null; timeoutMs?: number; fetchImpl?: typeof fetch; onContractMismatch?: (operation: AuthOperation) => void }): AuthApi; // timeoutMs 默认 15000
// 只有 sendCode、register、login：有 serviceKey 时带 X-Service-Key；ctx.clientIp 经 isIP 校验为单个地址时再带 X-Trusted-Client-IP。其余操作一律不带这两个头。me 与 agree 带 Authorization: Bearer
export function getAuthApi(): AuthApi; // 用 getServerConfig()，进程内缓存；生产环境缺密钥时创建时打一条不含值的警告日志
// lib/config/env.ts
export type ServerConfig = { authApiBaseUrl: string; authApiServiceKey: string | null; siteOrigin: string; trustedProxyHops: number; secureCookies: boolean };
export function getServerConfig(env?: Record<string, string | undefined>): ServerConfig;
// testing/auth-stub
export type StubOp = "sendCode" | "register" | "login" | "refresh" | "me" | "legalVersion" | "legalTerms" | "legalPrivacy" | "agree";
export type StubFault = { status: number; body?: unknown } | { network: true } | { delayMs: number };
export type StubRequest = { op: StubOp; headers: Record<string, string>; body: unknown }; // headers 的键小写
export type AuthStub = {
  baseUrl: string; // 含 /api，形如 http://127.0.0.1:4101/api
  requests: StubRequest[];
  seedUser(user: { email: string; password: string; nickname?: string }): void;
  issueCode(email: string, code: string): void;
  mintTokens(email: string, ttl?: { accessSec?: number; refreshSec?: number }): AuthTokens; // 默认 7200 与 2592000，负数表示已过期
  failNext(op: StubOp, fault: StubFault): void;
  failAll(op: StubOp, fault: StubFault | null): void; // null 清除
  revokeAll(): void; // 此前签发的令牌全部 401
  setLegal(v: { version: string; terms: string; privacy: string }): void;
  reset(): void;
  close(): Promise<void>;
};
export function startAuthStub(options?: { port?: number }): Promise<AuthStub>; // port 缺省为随机端口
```

- [ ] **RED**：先写测试，运行 `pnpm --dir apps/web exec vitest run src/lib src/testing`，预期失败原因是这些模块不存在。
  - `errors.test.ts` 逐行对应 D8：`(login, 401, {message:"邮箱或密码错误"})` → kind `business`，message 原样；`(register, 400, {message:["email must be an email"]})` → kind `validation`，message 等于 `INVALID_INPUT_MESSAGE`；`(login, 429, {message:"登录失败次数过多，账号已临时锁定，请 15 分钟后再试", retryAfterSeconds:900})` → kind `rate_limited`，message 原样，`retryAfterSeconds` 为 900；`(sendCode, 429, {message:"该邮箱发送验证码次数过多，请稍后再试", retryAfterSeconds:1800})` → 原样与 1800；`(login, 429, {statusCode:429, message:"ThrottlerException: Too Many Requests"})` → message 等于 `THROTTLED_MESSAGE`；`(sendCode, 503, {message:"邮件发送失败，请稍后重试"})` → 原样；`(register, 503, 同一 body)` → `UNAVAILABLE_MESSAGE`；`(login, 500)`、`(login, null, cause "timeout")`、`(login, null, cause "network")` → kind `unavailable`；`(me, 401)`、`(refresh, 401)` → kind `unauthorized`。
  - **[Review Focus 3]** `(login, 502, "<html><body>Bad Gateway</body></html>")` 与 `(login, 504, 空串)`：body 不是 JSON 也归一为 `UNAVAILABLE_MESSAGE`，不抛异常。
  - `guards.test.ts`：用 `samples.ts` 的契约样例，每个 `parse*` 对样例返回值、对缺字段、字段类型不对、`null`、数组都返回 `null` 且不抛异常；`parseAuthSession` 对带 `voiceReplyEnabled` 等额外字段的样例只保留 4 个字段。
  - `client.test.ts`（连替身，假计时器）：`认证服务异常时的表现 / 认证服务无响应时超时`：替身对 `login` 延迟 20 000 ms，推进 15 000 ms 后 Promise 已 settle 为 `unavailable`；`登录时认证服务不可达`：替身已 `close()` → `unavailable`；`注册时认证服务返回服务端错误`：`failNext("register", {status:500})` → `unavailable`；2xx、400、401、409、429、503 各一例，`Result` 形状正确；200 但响应体是 `{}` → `unavailable` 且 `onContractMismatch` 以该操作名被调用一次；`sendCode` 的请求体含 `purpose: "register"`。请求头（`认证请求来源限流`的各场景，查 `stub.requests[n].headers`）：配置密钥 `K` 且 `clientIp` 为 `"203.0.113.7"` 时 `login`、`register`、`sendCode` 都带 `x-service-key` 等于 `K` 与 `x-trusted-client-ip` 等于 `"203.0.113.7"`；`clientIp` 为 `null`、`"unknown"`、`"203.0.113.7, 10.0.0.1"` 时只带 `x-service-key`；没有配置密钥时两个头都没有；`refresh`、`me`、`legalVersion`、`legalDocument`、`agree` 即使配置了密钥与合法地址也都没有这两个头；`me` 与 `agree` 带 `authorization: Bearer <令牌>`；IPv6 地址 `"2001:db8::1"` 原样带上。
  - `env.test.ts`：缺 `AUTH_API_BASE_URL` 抛 `Error("AUTH_API_BASE_URL 未配置")`；末尾斜杠被去掉；`AUTH_API_SERVICE_KEY` 缺省、空串、空白都得 `null`，有值得到去空白后的值；只设 `NEXT_PUBLIC_AUTH_API_SERVICE_KEY` 时仍得 `null`；`TRUSTED_PROXY_HOPS` 为 `"abc"`、`"0"`、缺省都得 1，`"2"` 得 2；`NODE_ENV=production` 时 `secureCookies` 为 true。
  - `server.test.ts`：`getAuthApi()` 在 `NODE_ENV=production` 且没有密钥时记录一条警告日志（事件名与字段里不含任何值），有密钥或非生产环境时不记录，重复调用只记一次。
  - `boundaries.test.ts`（`凭据不外泄 / 页面与脚本里没有服务密钥`的静态一层，`认证页面`之外的界面不调用博客自己的账号接口，D20）：读取 `src` 下全部 `.ts`、`.tsx` 源文件，断言：`src/app`、`src/features`、`src/components`、`src/lib/{auth-api,session,security,logging,config}` 里没有对 `@/lib/api-client` 的导入；任何带 `"use client"` 的文件都不导入 `@/lib/auth-api`、`@/lib/config`、`@/lib/session`、`@/lib/security`、`@/lib/logging`；`src` 下没有 `NEXT_PUBLIC_` 字样（本测试文件自身除外）；`AUTH_API_SERVICE_KEY` 只出现在 `lib/config/env.ts` 与测试文件里。
  - `server.test.ts`（替身自身，`src/testing/auth-stub/`）：按契约表的路径、方法与状态码逐个调用：`register` 201、`login` 200、`refresh` 201、`agree` 201；邮箱 trim 并转小写，`seedUser` 后用大小写与空格混合的邮箱登录成功；`sendCode` 已注册返回 409「该邮箱已注册」，否则 200 `{resendAfterSeconds:60}`；`register` 验证码不符 400「验证码错误或已过期」、密码不合规 400 带规则文案；`login` 失败 401「邮箱或密码错误」；`refresh` 无效 401「refresh token 已过期，请重新登录」；`me` 令牌无效 401「token 无效或已过期」；`agree` 版本不符 400「Invalid or outdated version」；每个请求的头（键小写）记入 `requests`；响应体与 `samples.ts` 的样例同形。
- [ ] **GREEN**：按上面的 Interfaces 实现。要点：`createAuthApi` 用全局 `fetch`（`src/lib/**` 放行）发请求，每次请求用 `AbortSignal.timeout(timeoutMs)`，把状态码、JSON 体（解析失败按 `null`）与失败原因交给 `normalizeError`，成功响应交给对应的 `parse*`，返回 `null` 就走 `unavailable` 并调 `onContractMismatch`；`normalizeError` 的判定顺序是 `cause` → 401 且操作是 `me`、`refresh`、`agree` → 429 且 message 含 `ThrottlerException` → 429 → 4xx 且 message 是字符串 → 4xx 且 message 是数组 → 其余一律 `unavailable`（`sendCode` 的 503 且 message 是字符串除外）；`samples.ts` 里每个样例上方的注释写明取自 mysecretary 的哪个源文件（`auth/auth.controller.ts`、`auth/auth-response.ts`、`auth/verification-code.service.ts`、`auth/auth.service.ts`、`users/users.controller.ts`、`legal/legal.service.ts`）；替身是真实的 HTTP 服务，路由前缀 `/api`，冷却与锁定不在替身里计时，由 `failNext` 注入；令牌是形如 `header.payload.stub` 的 JWT 外形，载荷只有 `sub`、`iat`、`exp`；`server.ts` 的警告日志用 Task 3 的 `createLogger`，Task 3 之前先用一个只写标准输出的最小实现并在 Task 3 替换。
- [ ] **Verify**：`pnpm --dir apps/web exec vitest run src/lib src/testing` 全部通过、0 失败；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web/src/lib apps/web/src/testing && git commit -m "feat(account): add auth api client, contract samples and auth stub"`

### Task 2: 会话：Cookie、续期与登录态判定

- OpenSpec tasks: 1.2
- Proves: account / 登录态保持与续期 / 访问令牌过期后无感续期、续期时更换刷新令牌、刷新令牌被拒绝、续期时网络失败不退出登录；account / 凭据不外泄 / 会话 Cookie 的属性；design.md D2、D3
- Files:
  - Create: `apps/web/src/lib/session/cookies.ts`、`cookies.test.ts`、`renew.ts`、`renew.test.ts`、`resolve.ts`、`resolve.test.ts`、`index.ts`
- Interfaces:
  - Consumes: Task 1 的 `AuthApi`、`AuthTokens`、`AuthUser`、`CallContext`、`Result`，以及 `startAuthStub`。
  - Produces：

```ts
// lib/session/cookies.ts
export const ACCESS_COOKIE = "cx_access_token";
export const REFRESH_COOKIE = "cx_refresh_token";
export type CookieOptions = { httpOnly: true; sameSite: "lax"; secure: boolean; path: "/"; maxAge: number };
export type CookieJar = { get(name: string): string | undefined; set(name: string, value: string, options: CookieOptions): void; delete(name: string): void };
export type CookieMutation = { name: string; value: string; options: CookieOptions } | { name: string; delete: true };
export function jwtExp(token: string): number | null; // 秒，只解码载荷、不验签；无法解析返回 null
export function cookieOptionsFor(token: string, nowMs: number, secure: boolean): CookieOptions | null; // maxAge = exp - now（秒，向下取整）；已过期或不可解析返回 null
export function writeSession(jar: CookieJar, tokens: AuthTokens, env: { nowMs: number; secure: boolean }): void; // 过期的令牌不写，并删除同名 Cookie
export function clearSession(jar: CookieJar): void;
export function createRecordingJar(cookieHeader: string): { jar: CookieJar; mutations: CookieMutation[] };
// lib/session/renew.ts
export type Coalescer = (refreshToken: string, run: () => Promise<Result<AuthTokens>>) => Promise<Result<AuthTokens>>;
export function createRenewalCoalescer(): Coalescer; // 同一刷新令牌的并发调用共用一次 run
export const defaultCoalescer: Coalescer;
export type RenewOutcome = { kind: "none" } | { kind: "fresh" } | { kind: "renewed"; tokens: AuthTokens } | { kind: "rejected" } | { kind: "unavailable" };
export function renewIfNeeded(deps: { api: AuthApi; jar: CookieJar; ctx: CallContext; nowMs: number; secure: boolean; coalesce: Coalescer }): Promise<RenewOutcome>;
// 访问令牌缺失或 exp ≤ now+30 秒，且有刷新令牌：续期成功写会话并返回 renewed；401 清会话返回 rejected；网络类失败不动 Cookie 返回 unavailable；两个 Cookie 都没有返回 none；无需续期返回 fresh
// lib/session/resolve.ts
export type SessionResult = { status: "authenticated"; user: CurrentUser } | { status: "anonymous" } | { status: "unavailable" };
export function getSessionUser(deps: { api: AuthApi; jar: CookieJar; ctx: CallContext }): Promise<SessionResult>;
// 没有访问令牌 Cookie 返回 anonymous 且不发请求；me 成功 authenticated；401 anonymous（只读，不写 Cookie）；网络类失败 unavailable
```

- [ ] **RED**：运行 `pnpm --dir apps/web exec vitest run src/lib/session`，预期失败原因是模块不存在。
  - `cookies.test.ts`：`凭据不外泄 / 会话 Cookie 的属性`：`writeSession` 后两个 Cookie 都 `httpOnly: true`、`sameSite: "lax"`、`path: "/"`，`secure: true` 时带 `secure`，`maxAge` 等于各自 `exp - now`；`jwtExp` 对替身签发的令牌返回载荷里的 `exp`。**[Review Focus 4]** `jwtExp("garbage")`、空串、`"a.b"` 返回 `null`；`cookieOptionsFor` 对已过期令牌返回 `null`，`writeSession` 不写负 `maxAge` 的 Cookie。
  - `renew.test.ts`（连替身）：`访问令牌过期后无感续期`：访问令牌已过期、刷新令牌有效 → `renewed`，Cookie 被改写；`续期时更换刷新令牌`：连续两次续期，`stub.requests` 里 `refresh` 请求的 body 依次是 R1、R2；`刷新令牌被拒绝`：`revokeAll()` 后 → `rejected`，两个 Cookie 被删除，再调一次返回 `none` 且 `stub.requests` 里没有新的 `refresh`；`续期时网络失败不退出登录`：`failAll("refresh", {network:true})` → `unavailable`，Cookie 原样，清除故障后再调 → `renewed`；并发：同一 R1 同时调两次，只发出 1 个 `refresh` 请求；`认证请求来源限流 / 续期与取当前用户不带服务密钥`：客户端配置了密钥、`ctx.clientIp` 合法时，`refresh` 请求的头里没有 `x-service-key` 与 `x-trusted-client-ip`。
  - `resolve.test.ts`：已登录 → `authenticated` 且 `user.nickname` 为「alice」；`revokeAll()` 后 → `anonymous`；`failAll("me", {network:true})` → `unavailable`；没有 Cookie → `anonymous` 且 `stub.requests` 为空；**[Review Focus 4]** Cookie 值是 `"garbage"` → `anonymous`，不抛异常。
- [ ] **GREEN**：按 Interfaces 实现；`renewIfNeeded` 的判定与 `RenewOutcome` 语义见上面的注释；`createRecordingJar` 解析请求头里的 `Cookie` 串，`set` 与 `delete` 只记录到 `mutations`；注释只写「为什么」。
- [ ] **Verify**：`pnpm --dir apps/web exec vitest run src/lib/session` 全部通过；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web/src/lib/session && git commit -m "feat(account): add session cookies, renewal and session resolution"`

### Task 3: 站点侧防护：跨站校验、访客来源地址、日志脱敏与拦截层骨架

- OpenSpec tasks: 1.3
- Proves: account / 跨站写请求被拒绝 / 跨站登录请求、跨站退出请求（拦截层与函数一层，端到端在 Task 9）；account / 认证请求来源限流 / 转发访客自己的来源地址、访客自带的转发头不被采信、取不到合法来源地址时只带服务密钥（地址提取一层）；account / 凭据不外泄 / 日志不含凭据（含服务密钥）；design.md D6、D10
- Files:
  - Create: `apps/web/src/lib/security/origin.ts`、`origin.test.ts`、`client-ip.ts`、`client-ip.test.ts`、`gate.ts`、`gate.test.ts`
  - Create: `apps/web/src/lib/logging/logger.ts`、`logger.test.ts`
  - Create: `apps/web/src/proxy.ts`（只含跨站校验，Task 6、7 再加协议页与会话逻辑）
- Interfaces:
  - Consumes: Task 1 的 `getServerConfig`。
  - Produces：

```ts
// lib/security/origin.ts
export type HeaderReader = { get(name: string): string | null };
export function assertSameOrigin(headers: HeaderReader, siteOrigin: string): { ok: true } | { ok: false; status: 403 }; // Origin 缺失或不等于 siteOrigin 即拒绝
// lib/security/gate.ts
export function originGate(request: { method: string; headers: HeaderReader }, siteOrigin: string): Response | null; // GET、HEAD、OPTIONS 放行返回 null；其余跨站返回 403 的 Response
// lib/security/client-ip.ts
export function resolveClientIp(forwardedFor: string | null, trustedHops: number): string | null; // 取倒数第 trustedHops 项，去空白，必须通过 net.isIP 校验是单个地址；不足、空值、不合法返回 null
// lib/logging/logger.ts
export type Logger = { info(event: string, fields?: Record<string, unknown>): void; warn(event: string, fields?: Record<string, unknown>): void; error(event: string, fields?: Record<string, unknown>): void };
export function redact(value: unknown, secrets?: readonly string[]): unknown; // 键名（不分大小写）为 password、code、accessToken、refreshToken、token、authorization、cookie、set-cookie、email、serviceKey、x-service-key、clientIp、x-trusted-client-ip 的值，字符串里形似 JWT 或邮箱的片段，以及 secrets 里任何字符串的出现，都替换为 "[REDACTED]"
export function createLogger(options?: { sink?: (line: string) => void; secrets?: readonly string[] }): Logger; // 每条一行 JSON：level、time、event 与脱敏后的 fields；sink 缺省写标准输出
```

- [ ] **RED**：运行 `pnpm --dir apps/web exec vitest run src/lib/security src/lib/logging`，预期失败原因是模块不存在。
  - `origin.test.ts`：`跨站写请求被拒绝`：`Origin: https://evil.example` → `{ok:false,status:403}`；`Origin` 等于站点 → `{ok:true}`；缺 `Origin` → 403。
  - `gate.test.ts`：`POST` 带 evil Origin → 返回状态码 403 的 `Response`；`POST` 同源 → `null`；`GET` 带 evil Origin → `null`。
  - `client-ip.test.ts`：`认证请求来源限流 / 访客自带的转发头不被采信`：`"198.51.100.9, 203.0.113.7"`、跳数 1 → `"203.0.113.7"`；`"a, b, c"`（不合法）按 `null`；`"198.51.100.9, 203.0.113.7, 10.0.0.1"`、跳数 2 → `"203.0.113.7"`；单个值、跳数 1 → 该值；IPv6 `"2001:db8::1"` 原样返回；`null`、空串、跳数大于项数 → `null`；`取不到合法来源地址时只带服务密钥`：`"unknown"`、`"203.0.113.7:443"`、`"203.0.113.7, 10.0.0.1"` 作为倒数第 1 项取到整串或带端口时 → `null`。
  - `logger.test.ts`：`凭据不外泄 / 日志不含凭据`：记录 `{password:"S3cret-pass1", code:"123456", accessToken:"eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.stub", email:"alice@example.com", note:"login as alice@example.com", serviceKey:"k", clientIp:"203.0.113.7"}`，并以 `secrets: ["e2e-service-key-0123456789abcdef"]` 创建日志器后记一条 `{message:"call with e2e-service-key-0123456789abcdef"}`，捕获的整行文本不含这些值，也不含 `alice@example.com`；每行能 `JSON.parse`，含 `level`、`time`、`event`。
- [ ] **GREEN**：先读 `apps/web/node_modules/next/dist/docs/app/api-reference/file-conventions/proxy.md`，确认 `proxy.ts` 的导出（`proxy` 函数、`config.matcher`，matcher 必须是常量）与 `NextResponse` 的用法，与本计划不符就用 `/openspec-update-change` 回改；再按 Interfaces 实现。`apps/web/src/proxy.ts` 导出 `proxy`，调用 `originGate(request, getServerConfig().siteOrigin)`，命中即返回该 `Response`，否则 `NextResponse.next()`，`config.matcher` 排除 `_next/static`、`_next/image` 与静态资源扩展名；Server Function 是对所在页面路径的 POST，所以动作里的兜底校验在 Task 4 接入（官方文档要求每个 Server Function 自己校验）。
- [ ] **Verify**：`pnpm --dir apps/web exec vitest run src/lib/security src/lib/logging` 全部通过；`make test` 退出码 0；`pnpm --dir apps/web exec tsc --noEmit` 退出码 0。
- [ ] **Commit**：`git add apps/web/src && git commit -m "feat(account): add origin gate, client ip resolution, redacting logger and proxy skeleton"`

### Task 4: 登录页与登录后的去向

- OpenSpec tasks: 2.1、2.2、2.3（2.3 是 2026-12-21 第 1 次 verify 之后追加的，见本 Task 末尾的「2026-12-21 追加」）
- Proves: account / 邮箱密码登录 / 登录成功、邮箱大小写与空格不影响登录、显示与隐藏密码、输入为空时不发请求；account / 登录失败的提示 / 密码错误、邮箱未注册、账号被临时锁定；account / 登录后的去向 / 回到来源页、站外地址被忽略、以双斜杠开头的地址被忽略、已登录用户访问登录页；account / 认证请求来源限流 / 超出限额时的提示；account / 认证服务异常时的表现 / 登录时认证服务不可达；account / 登录页与注册页互通 / 登录页有注册入口、注册入口保留来源页、不合法的 next 不被带到注册页、邮箱已注册时的去登录链接保留来源页（2026-12-21 追加）；design.md D4、D5、D13
- Files:
  - Modify: `apps/web/playwright.config.ts`（`webServer.env` 加认证服务环境变量，`workers: 1`）
  - Create: `apps/web/e2e/support/stub.ts`（启动与复位替身的 fixture）
  - Create: `apps/web/src/components/form/TextField.tsx`、`TextField.test.tsx`、`PasswordField.tsx`、`PasswordField.test.tsx`、`FormAlert.tsx`、`FormAlert.test.tsx`、`form.module.css`
  - Create: `apps/web/src/features/account/types.ts`、`next-path.ts`、`next-path.test.ts`、`validation.ts`、`validation.test.ts`、`index.ts`
  - Create: `apps/web/src/features/account/actions/login.ts`、`login.test.ts`
  - Create: `apps/web/src/features/account/components/LoginForm.tsx`、`LoginForm.test.tsx`、`account-form.module.css`
  - Create: `apps/web/src/lib/session/next.ts`、`next.test.ts`
  - Create: `apps/web/src/app/login/page.tsx`、`page.test.tsx`；`apps/web/e2e/login.spec.ts`
- Interfaces:
  - Consumes: Task 1 的 `getAuthApi`、`ApiError.message`（已是面向用户的文案）；Task 2 的 `writeSession`、`getSessionUser`；Task 3 的 `assertSameOrigin`、`resolveClientIp`、`createLogger`。
  - Produces：

```ts
// features/account/types.ts
export type FieldName = "email" | "code" | "password" | "agreed";
export type FormFailure = { ok: false; message: string; field?: FieldName; retryAfterSeconds?: number };
// features/account/next-path.ts
export function sanitizeNextPath(raw: string | null | undefined): string; // 合法：以单个 "/" 开头、第二个字符不是 "/" 或 "\"、不含控制字符（U+0000–U+001F、U+007F）、长度 ≤ 512；否则返回 "/"
// features/account/validation.ts
export function isValidEmail(raw: string): boolean; // trim 后形如 name@host.tld
export function validateLogin(input: { email: string; password: string }): { email?: string; password?: string }; // "请输入正确的邮箱地址"、"请输入密码"
// lib/session/next.ts
export function getNextCookieJar(): Promise<CookieJar>; // 包装 next/headers 的 cookies()
export function getCallContext(): Promise<CallContext>; // clientIp 由 x-forwarded-for 与 getServerConfig().trustedProxyHops 经 resolveClientIp 得出
export function rejectIfCrossSite(): Promise<{ ok: true } | { ok: false; message: string }>; // 拦截层之外的兜底，message 为「请求来源不被允许，请刷新页面后重试」
// features/account/actions/login.ts
export type LoginState = FormFailure | null;
export function loginAction(prev: LoginState, formData: FormData): Promise<LoginState>; // 字段 email、password、next；成功时 writeSession 并 redirect(sanitizeNextPath(next))，不返回
// features/account/components/LoginForm.tsx
export function LoginForm(props: { next?: string; notice?: "login-required" }): JSX.Element;
// components/form
export function TextField(props: { id: string; label: string; type?: "text" | "email"; value: string; onChange(v: string): void; error?: string; autoComplete?: string; inputRef?: Ref<HTMLInputElement> }): JSX.Element; // 显式 label；有 error 时 aria-invalid 与 aria-describedby 指向错误文字
export function PasswordField(props: { id: string; label: string; value: string; onChange(v: string): void; error?: string; autoComplete: "current-password" | "new-password" }): JSX.Element; // 带「显示密码」「隐藏密码」按钮，可粘贴
export function FormAlert(props: { tone: "danger" | "success"; children: ReactNode }): JSX.Element; // role="alert"，图标加文字，背景 *-soft、文字 *-text
```

- [ ] **RED**：先写测试，运行 `pnpm --dir apps/web exec vitest run src/features/account src/components/form src/app/login src/lib/session/next.test.ts`，预期失败原因是模块不存在。
  - `next-path.test.ts`（`登录后的去向`）：`"/account"`、`"/account?x=1"` 原样；`"https://evil.example/"`、`"//evil.example"`、`"/\\evil.example"`、`null`、`undefined`、空串 → `"/"`；含换行的路径、含空字符（NUL）的路径（测试里用转义序列构造，源文件里不放真实的控制字符）→ `"/"`；512 个字符保留，513 个字符 → `"/"`。
  - `validation.test.ts`：`validateLogin({email:"", password:"x"})` 与 `{email:"alice@", password:"x"}` 得到邮箱提示；`{email:"alice@example.com", password:""}` 得到「请输入密码」；`isValidEmail("  alice@example.com ")` 为真。
  - `login.test.ts`（连替身，`next/navigation` 的 `redirect` 与 `next/headers` 用测试替身）：`邮箱密码登录 / 登录成功`：写入两个 Cookie 且 `redirect` 以 `"/"` 调用；`邮箱大小写与空格不影响登录`：提交 `"  ALICE@Example.com "`，替身收到的邮箱是 `"ALICE@Example.com"`（只做 trim，大小写由认证服务处理）且登录成功；`登录失败的提示`：密码错误与邮箱未注册得到完全相同的 `message`「邮箱或密码错误」；锁定（替身 429 与 `retryAfterSeconds`）→ message 原样；`认证请求来源限流 / 超出限额时的提示`：替身 429 `ThrottlerException` → message 等于「操作太频繁，请稍后再试」；`认证服务异常时的表现 / 登录时认证服务不可达` → `UNAVAILABLE_MESSAGE`；来源地址：请求头 `x-forwarded-for` 为 `"198.51.100.9, 203.0.113.7"`、跳数 1、配置了服务密钥时，替身收到的 `x-trusted-client-ip` 是 `"203.0.113.7"` 且 `x-service-key` 等于配置值；`next` 为 `"https://evil.example/"` 时 `redirect` 以 `"/"` 调用；跨站（`Origin` 不符）时不发任何替身请求、不写 Cookie。**[Review Focus 1]** 密码 `"  p@ss&w%rd 1 "`（首尾空格、`&`、`%`）原样到达替身，不被 trim 或编码。
  - `components/form/*.test.tsx`：`TextField` 的 `label` 与输入框用 `htmlFor` 关联；有 `error` 时 `aria-invalid="true"`、`aria-describedby` 指向错误文字的 `id`；`PasswordField` 点「显示密码」后 `type` 为 `text`、按钮文字变「隐藏密码」，再点恢复；`FormAlert` 带 `role="alert"`、含一个对读屏隐藏的图标元素与文字；样式文件 `form.module.css` 只引用令牌（既有的 `no-hardcoded-values.test.ts` 会扫描，须保持通过）。
  - `LoginForm.test.tsx`：`显示与隐藏密码`：粘贴 `abc12345` 后点「显示密码」，输入框 `type` 为 `text`、按钮文字变为「隐藏密码」，再点恢复 `password`；`输入为空时不发请求`：邮箱为空点「登录」→ 邮箱框下方出现「请输入正确的邮箱地址」、`aria-invalid="true"`、`aria-describedby` 指向该提示、焦点在邮箱框、动作未被调用；邮箱正确、密码为空 → 「请输入密码」；两个输入框都有 `label`，`autocomplete` 分别为 `email` 与 `current-password`；错误提示条 `role="alert"`；动作返回失败后两个输入框内容保留；`notice="login-required"` 时显示「需要登录后才能访问该页面」；页面里只有一个主要按钮「登录」。**[Review Focus 2]** 慢响应下连点两次「登录」，动作只被调用 1 次。
  - `page.test.tsx`（`登录后的去向 / 已登录用户访问登录页`）：已登录且 `next` 为 `"/account"` → `redirect("/account")`；匿名且 `next="/account"` → 渲染带 `login-required` 提示的表单；页面 metadata 含 `robots: { index: false }`；页面有且只有一个 `h1`。
  - `next.test.ts`：`getCallContext` 用 `x-forwarded-for` 与跳数得出 `clientIp`；`rejectIfCrossSite` 对 evil Origin 返回 `ok: false`。
  - `e2e/login.spec.ts`（`make e2e E2E_ARGS="e2e/login.spec.ts"`，用 `e2e/support/stub.ts` 的 `test`）：`登录成功`：登录后访问 `/account` 显示昵称「alice」（`/account` 在 Task 7 才存在，这条用例在 Task 7 完成后才能通过，先用 `test.fixme` 标出并在 Task 7 的 GREEN 里解除）；`回到来源页`：`/login?next=%2Faccount` 登录后地址为 `/account`（同上）；`站外地址被忽略`与`以双斜杠开头的地址被忽略`：登录后地址为本站 `/`，主机名不变；`认证请求来源限流 / 转发访客自己的来源地址`：请求头 `X-Forwarded-For` 带 `"198.51.100.9, 203.0.113.7"` 时，`stub.requests` 里登录请求的 `x-trusted-client-ip` 是 `"203.0.113.7"`，`x-service-key` 等于 `playwright.config.ts` 里配置的测试密钥；`超出限额时的提示`：`failNext("login", {status:429, body:{statusCode:429, message:"ThrottlerException: Too Many Requests"}})` 后出现「操作太频繁，请稍后再试」；`已登录用户访问登录页`与`已登录用户访问注册页`分别在 Task 7 与 Task 5 补。
- [ ] **GREEN**：按 Interfaces 实现。`playwright.config.ts`：在既有的 `webServer` 里加 `env`：`AUTH_API_BASE_URL` 为 `http://127.0.0.1:4101/api`、`AUTH_API_SERVICE_KEY` 为一个明显是测试用的 32 位以上字符串、`SITE_ORIGIN` 为 `http://localhost:3100`、`TRUSTED_PROXY_HOPS` 为 `1`，顶层加 `workers: 1`；若 gitleaks 报告这个测试密钥，按 `.gitleaks.toml` 现有写法加白名单并写明原因。`e2e/support/stub.ts` 导出 `test`：worker 级的自动 fixture 在端口 4101 起 `startAuthStub`，每个用例前 `reset()`，用例结束 worker 退出时 `close()`。`next start` 是生产模式，Cookie 带 `Secure`；第一个 e2e 用例要确认 Chromium 在 `http://localhost` 上接受带 `Secure` 的 Cookie，不接受就用 `/openspec-update-change` 回改。`LoginForm` 是客户端组件，输入用受控状态，提交前先 `validateLogin`，不合格就不调用动作并把焦点移到第一个出错的输入框；动作先 `rejectIfCrossSite`，再 `validateLogin`（兜底），再 `getAuthApi().login`，成功后 `writeSession` 并 `redirect`；动作失败返回 `FormFailure`，文案来自 `ApiError.message`；提交进行中忽略重复点击，按钮不置灰；`app/login/page.tsx` 是服务端组件，用 `getSessionUser` 判定已登录（D3），已登录就 `redirect(sanitizeNextPath(next))`，`next` 合法且不是 `"/"` 时传 `notice="login-required"`；`features/account/index.ts` 导出 `LoginForm`、`loginAction`、`sanitizeNextPath`；样式按 D13：输入框 `border-input` 边框、`radius-md`、`control-height`，主要按钮 `accent` 底，提示条 `*-soft` 底，单列窄栏用 `rem` 局部取值，只引用 `tokens.css` 的令牌，链接不设 `text-decoration: none`。
- [ ] **Verify**：`pnpm --dir apps/web exec vitest run src/features/account src/components/form src/app/login src/lib/session/next.test.ts` 全部通过；`make e2e E2E_ARGS="e2e/login.spec.ts"` 除标了 `test.fixme` 的以外通过；既有的 `make e2e E2E_ARGS="e2e/smoke.spec.ts e2e/site-shell.spec.ts"` 仍通过；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web && git commit -m "feat(account): add login page, form components and login action"`
- **2026-12-21 追加（第 1 次 verify 的 C1，tasks.md 2.3；owner 2026-12-21 答复「可以，补上」）**：
  - Files: Modify `apps/web/src/features/account/components/LoginForm.tsx`、`LoginForm.test.tsx`、`account-form.module.css`（入口的样式）、`apps/web/e2e/login.spec.ts`；`apps/web/src/features/account/components/RegisterForm.test.tsx` 补一条断言（「去登录」链接保留 `next`）。
  - RED：`LoginForm.test.tsx`（`登录页与注册页互通 / 登录页有注册入口`）渲染 `LoginForm` 不带 `next`，表单下方有文字「还没有账号？」与链接「去注册」，`href` 为 `/register`；`登录页与注册页互通 / 注册入口保留来源页`：`next="/account"` 时 `href` 为 `/register?next=%2Faccount`；`登录页与注册页互通 / 不合法的 next 不被带到注册页`：登录页组件拿到的 `next` 已经过 `sanitizeNextPath`，所以这条在 `app/login/page.test.tsx` 里测：`/login?next=https%3A%2F%2Fevil.example%2F` 渲染出的链接 `href` 为 `/register`；`RegisterForm.test.tsx`（`登录页与注册页互通 / 邮箱已注册时的去登录链接保留来源页`）：`next="/account"`、409 后「去登录」的 `href` 为 `/login?next=%2Faccount`。`e2e/login.spec.ts`：`登录页与注册页互通 / 注册入口保留来源页`：打开 `/login?next=%2Faccount`，点「去注册」，地址为 `/register?next=%2Faccount`，`issueCode` 后注册，地址为 `/account` 并显示昵称。
  - GREEN：`LoginForm` 在表单下方渲染 `<p>还没有账号？<a href=…>去注册</a></p>`（元素写法与注册页现有的「去登录」链接一致；有 `next` 时 `href` 为 `/register?next=` 加 `encodeURIComponent(next)` 的结果，没有时为 `/register`）；链接带下划线、只引用令牌，不设 `text-decoration: none`；不新增依赖。
  - Verify：`pnpm --dir apps/web exec vitest run src/features/account src/app/login src/app/register`；`make e2e E2E_ARGS="e2e/login.spec.ts e2e/register.spec.ts"`；`make test`。
  - Commit：`feat(account): add register entry on the login page`。

### Task 5: 注册页：验证码、输入校验与协议同意

- OpenSpec tasks: 3.1、3.2
- Proves: account / 邮箱验证码注册并自动登录 / 注册成功并自动登录、验证码错误时不创建账号；account / 发送注册验证码 / 发送成功后进入冷却、邮箱已注册、请求过于频繁、每小时发送次数用尽、邮件发送失败时可立即重试；account / 注册输入校验 / 全部 6 个场景；account / 注册须同意协议 / 未勾选时请求验证码、未勾选时提交注册、注册成功后记录协议版本、记录失败不影响注册；account / 登录后的去向 / 已登录用户访问注册页；account / 认证服务异常时的表现 / 注册时认证服务返回服务端错误；account / 认证请求来源限流 / 发送验证码与注册同样带上（端到端）；design.md D8、D9、D13
- Files:
  - Modify: `apps/web/src/features/account/validation.ts`、`validation.test.ts`、`index.ts`
  - Create: `apps/web/src/features/account/actions/send-code.ts`、`send-code.test.ts`、`register.ts`、`register.test.ts`、`consent.ts`、`consent.test.ts`
  - Create: `apps/web/src/features/account/components/RegisterForm.tsx`、`RegisterForm.test.tsx`、`useCooldown.ts`、`useCooldown.test.ts`
  - Create: `apps/web/src/app/register/page.tsx`、`page.test.tsx`；`apps/web/e2e/register.spec.ts`
- Interfaces:
  - Consumes: Task 1 的 `AuthApi`、`ApiError`；Task 2 的 `writeSession`、`getSessionUser`；Task 3 的 `createLogger`；Task 4 的 `FormFailure`、`FieldName`、`isValidEmail`、`sanitizeNextPath`、`getNextCookieJar`、`getCallContext`、`rejectIfCrossSite`，以及 `components/form`。
  - Produces：

```ts
// features/account/validation.ts（追加）
export function validateRegister(input: { agreed: boolean; email: string; code: string; password: string }): { field: FieldName; message: string } | null; // 顺序：协议、邮箱、验证码、密码，只返回第一个问题
// 文案：「请先勾选同意《用户协议》和《隐私政策》」「请输入正确的邮箱地址」「请输入邮箱收到的 6 位验证码」「密码至少需要 8 位」「密码最多 64 位」「密码需要同时包含字母和数字」（长度检查先于字母数字检查）
// features/account/actions/send-code.ts
export type SendCodeResult = { ok: true; resendAfterSeconds: number } | (FormFailure & { suggestLogin?: boolean });
export function sendCodeAction(input: { email: string; agreed: boolean }): Promise<SendCodeResult>; // 409 → field "email"、message「该邮箱已注册」、suggestLogin true
// features/account/actions/consent.ts
export function recordConsent(deps: { api: AuthApi; ctx: CallContext; accessToken: string; termsVersion: string | null; logger: Logger }): Promise<"recorded" | "skipped" | "failed">; // 从不抛异常，失败只记不含敏感信息的日志
// features/account/actions/register.ts
export type RegisterInput = { email: string; code: string; password: string; agreed: boolean; next?: string };
export function registerAction(input: RegisterInput): Promise<FormFailure>; // 成功时 redirect(sanitizeNextPath(next))，不返回
// 顺序：跨站兜底 → validateRegister → legalVersion → register → writeSession → recordConsent → redirect
// features/account/components/useCooldown.ts
export function useCooldown(): { secondsLeft: number; label: string; start(seconds: number): void }; // label 为「获取验证码」或「{n} 秒后重发」；start 只接受 1 至 60，超过 60 或小于 1 不进入倒计时
// features/account/components/RegisterForm.tsx
export function RegisterForm(props: { next?: string }): JSX.Element;
```

- [ ] **RED**：运行 `pnpm --dir apps/web exec vitest run src/features/account src/app/register`，预期失败原因是缺少新增的模块与导出。
  - `validation.test.ts`（`注册输入校验`）：`密码过短`（`abc1234`）、`密码缺少数字`（`abcdefgh`）、`密码超过 64 位`（65 个字符且含字母与数字）、`验证码不是 6 位数字`（`12345`）、`邮箱格式错误`（`alice@`）各返回对应字段与文案；`多个问题只提示第一个`：邮箱 `alice@`、验证码 `123`、密码 `abc` 只返回邮箱问题；未勾选协议且其余都错时返回 `agreed`。
  - `send-code.test.ts`（连替身）：`发送成功后进入冷却`：返回 `resendAfterSeconds` 为 60，替身收到的请求体含 `purpose: "register"`；`邮箱已注册`：409 → `field:"email"`、`suggestLogin:true`；`请求过于频繁`：替身 429「发送太频繁，请 40 秒后再试」与 `retryAfterSeconds:40` → 原样 message 与 40；`每小时发送次数用尽`：替身 429「该邮箱发送验证码次数过多，请稍后再试」与 `retryAfterSeconds:1800` → 原样 message 与 1800；`邮件发送失败时可立即重试`：替身 503「邮件发送失败，请稍后重试」→ message 原样，不带 `retryAfterSeconds`；`注册须同意协议 / 未勾选时请求验证码`：`agreed:false` → 失败、`stub.requests` 为空；`认证请求来源限流 / 发送验证码与注册同样带上`：请求头带合法访客地址时替身收到 `x-service-key` 与 `x-trusted-client-ip`。
  - `register.test.ts`：`注册成功并自动登录`：两个 Cookie 写入、`redirect("/")`，`stub.requests` 的操作顺序是 `legalVersion`、`register`、`agree`；`注册成功后记录协议版本`：`agree` 请求的 body 是 `{version:"2026-12-03"}`、`Authorization` 带新的访问令牌，且没有 `x-service-key`；`register` 请求带 `x-service-key` 与 `x-trusted-client-ip`；`记录失败不影响注册`：`failNext("agree", {status:400})` 后仍写 Cookie 并 `redirect`，日志里没有令牌；`legalVersion` 失败时跳过记录、仍注册成功；`验证码错误时不创建账号`：替身 400 → 失败 message「验证码错误或已过期」、不写 Cookie；`注册时认证服务返回服务端错误`：替身 500 → `UNAVAILABLE_MESSAGE`；`未勾选时提交注册`：不发任何替身请求。
  - `consent.test.ts`：`recorded`、`skipped`（`termsVersion` 为 null）、`failed`（替身 500）三种返回值。
  - `useCooldown.test.ts`（假计时器）：`start(60)` 后 `label` 为「60 秒后重发」，推进 1 秒变「59 秒后重发」，推进到 60 秒恢复「获取验证码」；`start(1800)` 不进入倒计时，`label` 仍为「获取验证码」。
  - `RegisterForm.test.tsx`：Tab 顺序为邮箱、验证码、「获取验证码」、密码、协议勾选、「注册并登录」；每个输入框有 `label`，`autocomplete` 依次为 `email`、`one-time-code`、`new-password`；`未勾选时请求验证码`与`未勾选时提交注册`：出现「请先勾选同意《用户协议》和《隐私政策》」、焦点在勾选框、动作未调用、按钮没有 `disabled`；`密码过短`：提示挂在密码框下方，焦点在密码框，`aria-invalid="true"`；`发送成功后进入冷却`：出现「验证码已发送，请查收邮件（可能在垃圾邮件里）」，按钮文字「60 秒后重发」且带 `disabled`，倒数到 0 恢复；倒计时期间读屏通知区（live region）的内容只变化 2 次（开始与结束）；`邮箱已注册`：邮箱框下方出现「该邮箱已注册」与指向 `/login` 的链接「去登录」，按钮没有进入冷却；`请求过于频繁`：按钮「40 秒后重发」；`每小时发送次数用尽`：显示该文案，按钮文字仍是「获取验证码」且没有 `disabled`，页面上没有倒计时数字；`邮件发送失败时可立即重试`：表单上方出现该文案，三个输入框内容保留，按钮可再点；协议链接《用户协议》《隐私政策》用 `target="_blank"` 指向 `/legal/terms`、`/legal/privacy`；页面里只有一个主要按钮「注册并登录」，「获取验证码」是次要按钮。**[Review Focus 2]** 慢响应下连点「注册并登录」两次，`registerAction` 只被调用 1 次。**[Review Focus 5]** 带 `next="/account"` 时，「去登录」链接是 `/login?next=%2Faccount`，注册成功后 `redirect("/account")`。
  - `page.test.tsx`：已登录访问 → `redirect(sanitizeNextPath(next))`（`已登录用户访问注册页` → `"/"`）；metadata 含 `robots: { index: false }`；有且只有一个 `h1`。
  - `e2e/register.spec.ts`：`注册成功并自动登录`：`issueCode` 后填写、勾选、点击，地址为 `/`（访问 `/account` 显示昵称「alice」在 Task 7 后解除 `test.fixme`）；`验证码错误时不创建账号`：提示出现、三个输入框保留、地址仍为 `/register`（随后访问 `/account` 被引导到 `/login`，同样在 Task 7 后解除）；`未勾选时请求验证码`提示；`注册成功后记录协议版本`：`stub.requests` 里有 `agree`，版本为 `2026-12-03`；`认证请求来源限流 / 发送验证码与注册同样带上`：带 `X-Forwarded-For` 时 `sendCode` 与 `register` 请求都带 `x-service-key` 与 `x-trusted-client-ip`；`已登录用户访问注册页`：先登录再访问 `/register`，地址变为 `/`。
- [ ] **GREEN**：按 Interfaces 实现。`RegisterForm` 是客户端组件，受控输入，提交与点击「获取验证码」前先本地校验（`validateRegister`，点「获取验证码」只检查协议与邮箱），不合格就不调用动作、焦点移到第一个出错处；`sendCodeAction` 与 `registerAction` 都先 `rejectIfCrossSite`；`recordConsent` 在注册成功后用新访问令牌调 `agree`，用 `createLogger()` 记失败；倒计时只在 `resendAfterSeconds`（或 429 的 `retryAfterSeconds`）为 1 至 60 时进入，期间「获取验证码」带 `disabled`，开始与结束时更新读屏通知区；`app/register/page.tsx` 与登录页同样用 `getSessionUser` 判定已登录；样式沿用 Task 4 的表单件与 `account-form.module.css`，「获取验证码」用次要按钮样式（透明底、`border-input` 描边、悬停 `surface-warm`），`disabled` 时文字用 `muted`。
- [ ] **Verify**：`pnpm --dir apps/web exec vitest run src/features/account src/app/register` 全部通过；`make e2e E2E_ARGS="e2e/register.spec.ts"` 除标了 `test.fixme` 的以外通过；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web && git commit -m "feat(account): add register page, code cooldown and terms consent"`

### Task 6: 协议页、HTML 消毒与 503 页面

- OpenSpec tasks: 3.3
- Proves: account / 协议页面 / 从注册页打开协议、正文含脚本时被移除、协议内容无法加载；design.md D9、D17；prod.md BR-5
- Files:
  - Modify: `apps/web/package.json`（新增 `sanitize-html`、`@types/sanitize-html`，`apps/web/pnpm-lock.yaml` 随之更新）
  - Modify: `apps/web/src/proxy.ts`（加协议页的文档判定）
  - Create: `apps/web/src/lib/auth-api/probe.ts`、`probe.test.ts`
  - Create: `apps/web/src/features/account/legal/sanitize.ts`、`sanitize.test.ts`
  - Create: `apps/web/src/features/account/components/LegalDocument.tsx`、`LegalDocument.test.tsx`
  - Create: `apps/web/src/components/RetryLink.tsx`、`RetryLink.test.tsx`
  - Create: `apps/web/src/app/legal/terms/page.tsx`、`apps/web/src/app/legal/privacy/page.tsx`、`apps/web/src/app/service-unavailable/page.tsx`；`apps/web/e2e/legal.spec.ts`
- Interfaces:
  - Consumes: Task 1 的 `getAuthApi`、`LegalKind`、`UNAVAILABLE_MESSAGE`；Task 3 的 `proxy.ts`；Task 4 的 `getCallContext`。
  - Produces：

```ts
// lib/auth-api/probe.ts
export function probeLegalDocument(api: AuthApi, kind: LegalKind, ctx: CallContext): Promise<"ok" | "unavailable">; // 取一次文档，成功 ok，任何失败 unavailable
// features/account/legal/sanitize.ts
export const ALLOWED_TAGS: readonly string[]; // h2 h3 p ul ol li strong em br a table thead tbody tr th td
export function sanitizeLegalHtml(html: string): string; // 只保留 ALLOWED_TAGS；a 只留 href 且协议限 http、https、mailto；不留 style、class、事件属性；h1 转 h2；丢弃 style、title、script 的内容
// features/account/components/LegalDocument.tsx
export function LegalDocument(props: { kind: LegalKind }): Promise<JSX.Element>; // 服务端组件：取文档、消毒、渲染版本号与正文；取不到时就地渲染失败说明与「重试」链接（状态码已在拦截层判定，这里是竞态时的兜底）
// components/RetryLink.tsx
export function RetryLink(): JSX.Element; // 客户端组件：「重试」链接，href 取浏览器当前的路径与查询串
```

- [ ] **RED**：运行 `pnpm --dir apps/web exec vitest run src/features/account/legal src/features/account/components/LegalDocument.test.tsx src/lib/auth-api/probe.test.ts src/components/RetryLink.test.tsx`，预期失败原因是模块不存在。
  - `sanitize.test.ts`（`协议页面 / 正文含脚本时被移除`）：输入含 `<script>alert(1)</script>`、`<img src=x onerror="alert(1)">` 与 `<p>普通段落</p>` → 输出不含 `script`、`onerror`、`alert`，保留 `<p>普通段落</p>`；`<a href="javascript:alert(1)">x</a>` 的 `href` 被去掉；`<style>p{color:#333}</style><title>用户协议</title>` 的文字内容整体消失；`<h1>第一条</h1>` 变成 `<h2>第一条</h2>`；表格标签与 `<strong>` 保留；输入是完整的 HTML 文档（`<!DOCTYPE html><html><head>…</head><body><p>正文</p></body></html>`）时只剩 `<p>正文</p>`。
  - `probe.test.ts`（连替身）：文档可取 → `"ok"`；`failAll("legalTerms", {network:true})`、500、延迟超时、404 都 → `"unavailable"`。
  - `LegalDocument.test.tsx`：`从注册页打开协议`：渲染出版本号「2026-12-03」与正文，页面有且只有一个 `h1`（「用户协议」或「隐私政策」）；`协议内容无法加载`（竞态兜底）：替身 `failAll("legalTerms", {network:true})` → 就地渲染「协议内容暂时无法加载，请稍后重试」与「重试」链接；一个扫描测试断言 `src` 下只有 `LegalDocument.tsx` 含 `dangerouslySetInnerHTML`，且该处有带理由的 `eslint-disable-next-line react/no-danger` 注释（Plan 决定 16）。
  - `RetryLink.test.tsx`：渲染「重试」，`href` 等于当前的路径加查询串。
  - `e2e/legal.spec.ts`：`从注册页打开协议`：在 `/register` 点击《用户协议》，新标签页打开 `/legal/terms`，显示版本号「2026-12-03」与正文，注册页已填写的内容保持不变；`正文含脚本时被移除`：`setLegal` 含脚本的正文，页面没有执行脚本（`window.__pwned` 未定义）、页面文本不含脚本内容、普通段落在；`协议内容无法加载`：`failAll("legalTerms", {network:true})` 后访问 `/legal/terms`，响应状态码为 503，页面显示「协议内容暂时无法加载，请稍后重试」或「服务暂时不可用，请稍后重试」与「重试」链接，地址仍是 `/legal/terms`；320 px 宽度下表格在自己的容器内滚动，页面没有横向滚动条。
- [ ] **GREEN**：**第一步**先实测 D17 的做法：在 `proxy.ts` 里对 `/legal/terms`、`/legal/privacy` 调 `probeLegalDocument`，失败时返回 `NextResponse.rewrite(new URL("/service-unavailable", request.url), { status: 503 })`，用 `pnpm --dir apps/web build` 加 `next start`、`curl -i` 取协议页在替身故障时的状态码与正文；状态码不是 503 就改用拦截层直接 `return new Response(最小的 HTML, { status: 503, headers: { "content-type": "text/html; charset=utf-8" } })`，把实测的命令与结果写进 verification.md；两种都不行就停止并汇报，不自行改规格（owner 2026-12-20 的指示）。再实现其余部分：`pnpm --dir apps/web add sanitize-html` 与 `pnpm --dir apps/web add -D @types/sanitize-html`（用途、许可证、体积见「Plan 阶段的决定」第 5 条，写入 verification.md）；`sanitizeLegalHtml` 用 `sanitize-html` 的 `allowedTags`、`allowedAttributes`、`allowedSchemes`、`transformTags: { h1: "h2" }`，并把 `nonTextTags` 在默认值上加 `title`，对完整文档先取 `<body>` 内容；页面标题 `h1` 由页面自己渲染，版本号以「版本 2026-12-03」显示；`.legal-body table` 用 `display:block; overflow-x:auto`；页面 metadata 含 `robots: { index: false }`；`/service-unavailable` 是静态页面，`h1`「服务暂时不可用」加「服务暂时不可用，请稍后重试」与 `RetryLink`；只引用令牌，不写死颜色。
- [ ] **Verify**：上面的 Vitest 命令全部通过；`make e2e E2E_ARGS="e2e/legal.spec.ts"` 通过；`pnpm --dir apps/web exec eslint .` 无报错；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web && git commit -m "feat(account): add legal pages, html sanitizing and 503 page"`

### Task 7: 受保护页引导、账号页与退出

- OpenSpec tasks: 4.1、4.3
- Proves: account / 受保护页面需要登录 / 未登录访问账号页、会话已被认证服务撤销、登录态页面不被共享缓存；account / 退出登录 / 退出成功、认证服务不可用时退出；account / 登录态保持与续期（拦截层一侧）；account / 登录后的去向 / 已登录用户访问登录页；design.md D3、D5、D11、D17
- Files:
  - Modify: `apps/web/src/proxy.ts`（在跨站校验与协议页判定之后加会话逻辑）
  - Create: `apps/web/src/lib/session/guard.ts`、`guard.test.ts`
  - Create: `apps/web/src/features/account/actions/logout.ts`、`logout.test.ts`
  - Create: `apps/web/src/features/account/components/LogoutButton.tsx`、`LogoutButton.test.tsx`
  - Create: `apps/web/src/app/account/page.tsx`、`page.test.tsx`；`apps/web/e2e/account.spec.ts`
  - Modify: `apps/web/e2e/login.spec.ts`、`register.spec.ts`（解除 `test.fixme`）
- Interfaces:
  - Consumes: Task 2 的 `renewIfNeeded`、`createRecordingJar`、`CookieMutation`、`getSessionUser`、`clearSession`；Task 3 的 `originGate`；Task 4 的 `getNextCookieJar`、`getCallContext`、`rejectIfCrossSite`、`sanitizeNextPath`。
  - Produces：

```ts
// lib/session/guard.ts
export const PROTECTED_PATHS: readonly string[]; // ["/account"]
export function isProtectedPath(pathname: string): boolean; // 在路径段边界上前缀匹配："/account"、"/account/x" 为真，"/accountant" 为假
export type GuardResult =
  | { action: "continue"; mutations: CookieMutation[]; requestCookieHeader: string }
  | { action: "redirect"; location: string; mutations: CookieMutation[] }
  | { action: "unavailable" };
export function guardProtected(
  input: { pathname: string; search: string; cookieHeader: string; nowMs: number },
  deps: { api: AuthApi; ctx: CallContext; secure: boolean; coalesce: Coalescer },
): Promise<GuardResult>;
// 顺序：renewIfNeeded → rejected 或 none 时 redirect（rejected 带删除 Cookie 的 mutations），location 为 `/login?next=` + encodeURIComponent(pathname + search)；unavailable 时返回 unavailable；renewed 或 fresh 时再用访问令牌调 me：成功 continue（renewed 时 requestCookieHeader 是带新令牌的 Cookie 串），401 redirect 并带删除 Cookie 的 mutations，网络类失败 unavailable
// features/account/actions/logout.ts
export function logoutAction(): Promise<void>; // 跨站兜底 → clearSession → redirect("/")，不调用认证服务
```

- [ ] **RED**：运行 `pnpm --dir apps/web exec vitest run src/lib/session/guard.test.ts src/features/account src/app/account`，预期失败原因是模块不存在。
  - `guard.test.ts`（连替身）：`isProtectedPath` 四个例子；`受保护页面需要登录 / 未登录访问账号页`：没有 Cookie → `redirect`，`location` 为 `/login?next=%2Faccount`；`会话已被认证服务撤销`：访问令牌未过期但 `revokeAll()` 后 → `me` 返回 401 → `redirect`，`mutations` 删除两个 Cookie；访问令牌已过期、刷新令牌有效且 `revokeAll()` 后 → 续期 401 → `redirect`；`访问令牌过期后无感续期`：→ `continue`，`mutations` 含新令牌，`requestCookieHeader` 含新访问令牌；`续期时网络失败不退出登录`：`failAll("refresh", {network:true})` → `unavailable`，没有 Cookie 变动；`failAll("me", {network:true})` 且访问令牌有效 → `unavailable`；`认证请求来源限流 / 续期与取当前用户不带服务密钥`：配置了密钥时，`refresh` 与 `me` 的请求头里没有 `x-service-key`。
  - `logout.test.ts`（`退出登录 / 退出成功`）：两个 Cookie 被删除、`redirect("/")`、`stub.requests` 为空；`认证服务不可用时退出`：替身 `close()` 后结果相同；**[Review Focus 4]** 删除 Cookie 时用与写入时相同的 `path`，浏览器端不残留；跨站时不删除 Cookie。
  - `LogoutButton.test.tsx`：文字「退出登录」，是表单里的按钮，可点区域不小于 24 × 24 CSS px（用令牌尺寸，测试断言类名或样式引用令牌）。
  - `page.test.tsx`：已登录 → 显示昵称与「退出登录」，`h1` 为「账号」；匿名 → `redirect("/login?next=%2Faccount")`；`getSessionUser` 返回 `unavailable`（拦截层与页面之间的竞态）→ 就地显示「服务暂时不可用，请稍后重试」与「重试」；metadata 含 `robots: { index: false }`。
  - `e2e/account.spec.ts`（`stub` fixture）：`未登录访问账号页`：地址变为 `/login?next=%2Faccount`，页面显示「需要登录后才能访问该页面」、不含昵称，登录后地址为 `/account`；`会话已被认证服务撤销`：带 Cookie 但 `revokeAll()` 后访问 → 同样被引导，且响应删除了两个会话 Cookie；`登录态页面不被共享缓存`：已登录请求 `/account`，响应头 `Cache-Control` 含 `no-store`；已登录页面显示昵称「alice」与「退出登录」；`退出成功`：点击后地址为 `/`，再访问 `/account` 地址为 `/login?next=%2Faccount`；`认证服务不可用时退出`：替身 `failAll` 全部 `{network:true}` 后退出，结果相同；`续期时网络失败不退出登录`（503 一层）：访问令牌已过期且 `failAll("refresh", {network:true})` 时访问 `/account`，响应状态码为 503、页面显示「服务暂时不可用，请稍后重试」、地址仍是 `/account`，清除故障后刷新页面显示昵称；`已登录用户访问登录页`：地址变为 `/account` 且没有登录表单。
- [ ] **GREEN**：`guardProtected` 用 `createRecordingJar(cookieHeader)` 调 `renewIfNeeded` 与 `getSessionUser`，按结果组装 `GuardResult`；`proxy.ts` 先 `originGate`，再对协议页做 Task 6 的判定，再对 `isProtectedPath` 的请求调 `guardProtected`：`redirect` 时 `NextResponse.redirect` 并应用 `mutations`，`unavailable` 时按 Task 6 实测确定的做法返回 503，`continue` 时把 `requestCookieHeader` 写进转发给页面的请求头（`NextResponse.next({ request: { headers } })`）、把 `mutations` 写进响应 Cookie，并给受保护路径的响应加 `Cache-Control: no-store`；转发新 Cookie 给页面的写法以官方文档为准（D3 风险条款）；`app/account/page.tsx` 设 `dynamic = "force-dynamic"`，用 `getSessionUser` 取用户（页面自己校验，不信任拦截层），匿名时 `redirect("/login?next=%2Faccount")`；账号页只显示昵称与「退出登录」（D11），样式按 D13 与工具页的紧凑间距；解除 Task 4、5 里 e2e 的 `test.fixme` 并确认通过。
- [ ] **Verify**：`pnpm --dir apps/web exec vitest run src/lib/session src/features/account src/app/account` 全部通过；`make e2e E2E_ARGS="e2e/account.spec.ts e2e/login.spec.ts e2e/register.spec.ts"` 通过且没有 `test.fixme`；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web && git commit -m "feat(account): add protected path guard, account page and logout"`

### Task 8: 页眉「账号」入口与页面容器

- OpenSpec tasks: 4.2、4.4
- Proves: account / 账号入口与账号页 / 访客点击账号入口、已登录用户点击账号入口；site-shell / 页面正文与页眉对齐 / 桌面宽度下正文不贴边、平板宽度下正文不贴边、手机宽度下正文不贴边、其他页面同样对齐；design.md D4、D11、D18
- Files:
  - Modify: `apps/web/src/components/SiteHeader.tsx`、`SiteHeader.module.css`、`SiteHeader.test.tsx`
  - Modify: `apps/web/src/app/globals.css`、`apps/web/src/app/layout.tsx`
  - Modify: `apps/web/src/features/account/index.ts`
  - Create: `apps/web/src/features/account/components/AccountEntry.tsx`、`AccountEntry.test.tsx`
  - Create: `apps/web/src/styles/layout-container.test.ts`
  - Create: `apps/web/e2e/header.spec.ts`、`apps/web/e2e/layout.spec.ts`
- Interfaces:
  - Consumes: Task 4 的 `features/account/index.ts`。
  - Produces：

```ts
// components/SiteHeader.tsx
export const navLinkClassName: string; // 导航链接的样式类名（CSS Modules 的 navLink）
export default function SiteHeader(props: { children?: ReactNode }): JSX.Element; // children 渲染在主导航里「首页」之后
// features/account/components/AccountEntry.tsx
export function AccountEntry(props: { className?: string }): JSX.Element; // 静态链接「账号」指向 /account，prefetch={false}；不读 Cookie、请求头，不用客户端脚本
```

- [ ] **RED**：运行 `pnpm --dir apps/web exec vitest run src/components src/features/account/components/AccountEntry.test.tsx src/styles/layout-container.test.ts`，预期失败原因是模块与导出不存在。
  - `AccountEntry.test.tsx`：渲染出文字「账号」、`href` 为 `/account`、带传入的 `className`；断言它不预取（`prefetch={false}`）；组件文件不含 `"use client"`，也不导入 `next/headers`（读源码断言）。
  - `SiteHeader.test.tsx`（改既有用例并保持原有断言通过）：传入子元素时渲染在主导航里「首页」之后；不传子元素时与原来一致；导出 `navLinkClassName`；`components/SiteHeader.tsx` 不导入 `@/features`（读源码断言，arch.md §3）。
  - `layout-container.test.ts`：读 `globals.css` 与 `SiteHeader.module.css`，断言 `main` 与页眉内层容器都有 `max-width: var(--container-max)`、`margin-inline: auto`、左右内边距引用 `--page-gutter`；`--page-gutter` 在 `:root` 默认取 `var(--container-gutter-phone)`，`@media (min-width: 640px)` 取平板边距，`@media (min-width: 1024px)` 取桌面边距；两个文件里没有写死的像素边距；页眉外层仍有 `background-color: var(--surface)` 与 `border-bottom`（`site-shell` 的「配色取值」）。
  - `e2e/header.spec.ts`：`访客点击账号入口`：首页点击页眉「账号」，地址变为 `/login?next=%2Faccount`；`已登录用户点击账号入口`：已登录用户点击后地址为 `/account`，页面显示昵称「alice」与「退出登录」按钮；点击目标不小于 24 × 24 CSS px；首页 HTML 里「账号」链接没有预取（页面没有对 `/account` 的预取请求）。
  - `e2e/layout.spec.ts`：`桌面宽度下正文不贴边`（视口 1280 × 800）、`平板宽度下正文不贴边`（768 × 1024）、`手机宽度下正文不贴边`（320 × 640）：打开首页，取标题「curryxu」与页眉站名「curryxu」的 `boundingBox().x`，相差不超过 1 px，且到视口左边缘分别不少于 24、等于 16、等于 12；320 px 下 `document.documentElement.scrollWidth <= clientWidth`；`其他页面同样对齐`：1280 × 800 打开 `/login`，标题与站名左边缘相差不超过 1 px。
- [ ] **GREEN**：`SiteHeader.module.css`：外层 `.header` 继续铺满并保留 `background-color: var(--surface)` 与 `border-bottom`，新增内层 `.inner` 承担 `max-width: var(--container-max)`、`margin-inline: auto`、`padding: var(--space-4) var(--page-gutter)` 与原来的 flex 布局；`globals.css` 在 `:root` 定义 `--page-gutter`（默认 `var(--container-gutter-phone)`，`@media (min-width: 640px)` 改 `var(--container-gutter-tablet)`，`@media (min-width: 1024px)` 改 `var(--container-gutter-desktop)`），并给 `main` 加 `max-width: var(--container-max)`、`margin-inline: auto`、`padding: var(--space-8) var(--page-gutter)`（`box-sizing: border-box` 已有）；不新增令牌、不写死像素；链接选择器的 `text-decoration: none` 仍只在 `SiteHeader.module.css`，且保留 `:hover` 与 `:focus-visible` 的下划线（`no-hardcoded-values.test.ts` 会检查）；`SiteHeader` 接受 `children` 并导出 `navLinkClassName`；`app/layout.tsx`（`app` 层可以导入 `features`）写成 `<SiteHeader><AccountEntry className={navLinkClassName} /></SiteHeader>`；`AccountEntry` 用 `next/link` 的 `Link` 且 `prefetch={false}`；页眉与根布局不得读取 Cookie 或请求头，否则所有页面变成动态页。
- [ ] **Verify**：`pnpm --dir apps/web exec vitest run src/components src/features/account src/styles` 全部通过（含既有的 `no-hardcoded-values.test.ts`、`tokens.test.ts`）；`make e2e E2E_ARGS="e2e/header.spec.ts e2e/layout.spec.ts e2e/site-shell.spec.ts e2e/smoke.spec.ts"` 通过；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web && git commit -m "feat(account): add header account entry and shared page container"`

### Task 9: 跨切片的端到端检查

- OpenSpec tasks: 5.1
- Proves: account / 认证服务异常时的表现 / 认证服务无响应时超时、公开页面不受影响；account / 登录态保持与续期 / 全部 4 个场景（端到端）；account / 凭据不外泄 / 页面脚本读不到令牌、页面与脚本里没有服务密钥、地址栏不含凭据、会话 Cookie 的属性、日志不含凭据（端到端）；account / 跨站写请求被拒绝 / 跨站登录请求、跨站退出请求；account / 账号入口与账号页 / 公开页面不随登录态变化；account / 认证请求来源限流 / 全部场景（端到端）
- Files:
  - Create: `apps/web/e2e/resilience.spec.ts`、`session.spec.ts`、`credentials.spec.ts`、`cross-site.spec.ts`、`public-pages.spec.ts`、`rate-limit-headers.spec.ts`
- Interfaces:
  - Consumes: Task 4 的 `e2e/support/stub.ts` 与 `playwright.config.ts` 里的站点环境变量；Task 1 的 `AuthStub`；Task 2 的 Cookie 名。
  - Produces: 无新的运行时接口。
- [ ] **RED**：这个 Task 的产物是测试，用例先于修复写出，TDD 的例外与替代验证如下：运行 `make e2e E2E_ARGS="e2e/resilience.spec.ts"`（及其余新文件），在前序 Task 的实现上跑一遍，凡失败的逐个归因，回到对应 Task 的代码修复并补一个回归单测；一开始就通过的用例，临时破坏对应行为（例如去掉 `HttpOnly`、让客户端对 `refresh` 也带上服务密钥）确认它会失败，再还原，把这两次的命令与结果写进 verification.md。
  - `resilience.spec.ts`：`公开页面不受影响`：`failAll` 全部操作 `{network:true}` 时打开首页，状态码 200，页面内容与替身正常时逐字相同；`认证服务无响应时超时`：`failAll("login", {delayMs:20000})`，点击「登录」后用 `performance.now()` 计时，15 到 17 秒之间出现「服务暂时不可用，请稍后重试」（测量条件：本地完整站点环境，Playwright 计时）。
  - `session.spec.ts`：用 `addCookies` 种入 `mintTokens` 的结果。`访问令牌过期后无感续期`（`accessSec: -60`）：访问 `/account` 显示昵称、地址仍是 `/account`；`续期时更换刷新令牌`：两次续期后 `stub.requests` 的 `refresh` body 依次是 R1、R2；`刷新令牌被拒绝`：`revokeAll()` 后访问 `/account` 地址变为 `/login?next=%2Faccount`，再访问一次仍被引导且 `stub.requests` 里没有新增 `refresh`；`续期时网络失败不退出登录`：`failAll("refresh", {network:true})` 时页面显示「服务暂时不可用，请稍后重试」、地址仍是 `/account`，清除故障后刷新页面显示昵称。
  - `credentials.spec.ts`：`页面脚本读不到令牌`：登录后在页面里读取 `document.cookie`、`localStorage`、`sessionStorage`，内容不含访问令牌与刷新令牌的任何连续 20 个字符；`会话 Cookie 的属性`：登录响应设置的两个 Cookie 都 `httpOnly`、`sameSite: "Lax"`、`secure`；`地址栏不含凭据`：注册与登录全程出现过的所有页面地址都不含密码、验证码与令牌；`页面与脚本里没有服务密钥`：请求首页、`/login`、`/register` 的 HTML，从中取出全部 `script` 的 `src` 与 `link rel="preload" as="script"` 的 `href` 并逐个请求，所有响应内容都不含 `playwright.config.ts` 配置的测试密钥。
  - `cross-site.spec.ts`：`跨站登录请求`：带 `Origin: https://evil.example` 的 POST 得到 403、响应没有 `Set-Cookie`、`stub.requests` 为空；`跨站退出请求`：已登录时同样得到 403，随后访问 `/account` 仍显示昵称。
  - `public-pages.spec.ts`：`公开页面不随登录态变化`：分别以访客与已登录身份请求 `/`，两次响应正文逐字相同，都没有 `Set-Cookie`，`Cache-Control` 都不含 `private` 与 `no-store`。
  - `rate-limit-headers.spec.ts`（`认证请求来源限流`的端到端）：请求头 `X-Forwarded-For` 为 `"198.51.100.9, 203.0.113.7"`（跳数 1）时，登录、发送验证码、注册三个请求在 `stub.requests` 里都带 `x-service-key`（等于测试密钥）与 `x-trusted-client-ip` 等于 `"203.0.113.7"`，不是 `198.51.100.9`；没有 `X-Forwarded-For` 或值为 `unknown` 时只带 `x-service-key`；续期与取当前用户的请求都没有这两个头；服务端日志（Playwright `webServer` 的输出）不含测试密钥、访客地址与密码。
- [ ] **GREEN**：这个 Task 只补用例；缺陷在对应的前序 Task 里修，修完补一个回归用例。
- [ ] **Verify**：`make e2e E2E_ARGS="e2e/resilience.spec.ts e2e/session.spec.ts e2e/credentials.spec.ts e2e/cross-site.spec.ts e2e/public-pages.spec.ts e2e/rate-limit-headers.spec.ts"` 通过；`make e2e` 退出码 0；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web/e2e && git commit -m "test(account): add cross-slice e2e checks"`

### Task 10: 可访问性、响应式、键盘与设计走查

- OpenSpec tasks: 5.2
- Proves: account / 认证页面的外观与小屏表现 / 浅色外观下的对比度、深色外观下的对比度、320px 宽度下没有横向滚动条；account / 邮箱密码登录、邮箱验证码注册并自动登录（通用验收：docs/baseline/design.md §7、§8、§10）；design.md D13、D14
- Files:
  - Create: `apps/web/e2e/a11y.spec.ts`、`responsive.spec.ts`、`keyboard.spec.ts`
  - Modify: `openspec/changes/add-account-registration-login/verification.md`（不存在时按 sdd-standard §3.6 创建，写入「Implementation Evidence」）
- Interfaces:
  - Consumes: Task 4、5、6、7 的页面；`@axe-core/playwright`（已是 `apps/web` 的 devDependency）。
  - Produces: 无新的运行时接口。
- [ ] **RED**：这个 Task 的产物是检查用例，TDD 的例外与替代验证同 Task 9：先运行 `make e2e E2E_ARGS="e2e/a11y.spec.ts"`（及其余新文件），写好后在前序 Task 的页面上跑，有违规的用例按预期失败，回到对应组件修复；一开始就通过的用例，临时制造一处违规（例如去掉某个输入框的 `label`，或把某处文字色改成 `meta`）确认它会失败，再还原，并把结果写进 verification.md。
  - `a11y.spec.ts`：对 `/login`、`/register`、`/legal/terms`（匿名）与 `/account`（已登录）各在浅色与深色下（`test.use({ colorScheme })`）跑一次 axe，`serious` 与 `critical` 的违规数为 0，页面背景色分别是 #F7F8F8 与 #0F1011；`<html lang="zh-CN">`；每页恰好一个 `h1`；登录页在出现错误提示条（`failNext` 注入 401）的状态下再跑一次。
  - `responsive.spec.ts`：视口宽度 320 px，四个页面 `document.documentElement.scrollWidth <= clientWidth`；`setLegal` 含宽表格的正文时 `/legal/terms` 的表格在自己的容器内滚动。
  - `keyboard.spec.ts`：只用键盘（`Tab`、`Space`、`Enter`）完成注册（邮箱、验证码、密码、勾选协议、提交）与登录；焦点环始终可见（聚焦元素的计算样式里 `outline-style` 不为 `none`）；`prefers-reduced-motion: reduce` 时没有过渡动画（`transition-duration` 为 0）；页眉与表单里的可点击元素不小于 24 × 24 CSS px。
- [ ] **GREEN**：只修让用例通过所需的最小改动，落在对应的组件与令牌引用上；不新增颜色与令牌，不写死色值、字号、间距。
- [ ] **Verify**：`make e2e E2E_ARGS="e2e/a11y.spec.ts e2e/responsive.spec.ts e2e/keyboard.spec.ts"` 通过；`make e2e` 无 serious 与 critical 问题；`make check` 退出码 0（类型检查、lint、测试、构建、接口契约一致性）；把 docs/baseline/design.md §10 的 15 项清单逐项核对并勾选，命令、输出摘要、commit SHA 一并写入 verification.md 的「Implementation Evidence」（放大到 200% 字号与图片 `alt` 两项，没有可自动化的用例，用人工检查并写明做法与结果，本 change 没有图片则写「不适用」）。
- [ ] **Commit**：`git add apps/web openspec/changes/add-account-registration-login/verification.md && git commit -m "test(account): add a11y, responsive and keyboard checks"`

## 2026-12-21 第 1 次 verify 之后的追加修复

owner 2026-12-21 在 Orca item「博客网站：注册登录界面」上的答复：C1 补规格并实现（见 Task 4 的追加）、4 条警告都修（含替身启动命令）、建议 S1、S3、S4、S6 顺手修、S2 验收时看、S5 以后再说。除 C1 外都是对已有 Task 产物的修正，没有新增 Task；每一条先写失败的测试再改代码：

- W1：`components/form/form.module.css` 的字段错误文字改用 `var(--text-sm)`（design.md D13，设计基线 §3）；S1：输入框聚焦态去掉 `box-shadow`，只留边框变 `accent` 与 `outline` 焦点环（设计基线 §4 零阴影）。测试：`no-hardcoded-values.test.ts` 同目录再加一个样式守卫，断言表单样式里没有 `box-shadow` 与 `font-size: var(--text-xs)`。
- W2：`lib/auth-api/server.ts` 的 `getAuthApi()` 创建客户端时接上 `onContractMismatch`，记 `auth_api_contract_mismatch`（字段只有操作名）；S3：站点服务端所有 `createLogger()` 调用改走一个把服务密钥值传给脱敏器的日志器工厂（`getLogger()`，放在 `lib/logging/`）。测试：`server.test.ts`（形状不符时有日志、日志里没有响应正文与密钥值）、`logger.test.ts`（工厂带上密钥值）。
- S4：生产环境没有配置 `SITE_ORIGIN` 时打一条不含值的警告日志（只打一次，D6）。测试：`env.test.ts` 或 `server.test.ts`。
- W3：新增开发依赖 `@testing-library/user-event`（`^14.6.15`）补登记：用途是组件测试里模拟真实的点击、Tab 与粘贴；许可证与体积写入 verification.md 的「新增依赖记录」（arch.md §7）。
- W4：`testing/auth-stub` 的密码规则改为 8 至 64 位且同时含字母与数字（与「我的秘书」的 `password-rules.ts` 一致）；在 `apps/web/package.json` 加脚本 `stub:auth`，独立启动替身（监听 `127.0.0.1:4101`，对任意邮箱发固定验证码 `123456`，把收到的请求头打印到终端）。不加 make 目标，所以 arch.md 的命令表不变；用法写进 design.md D15 与实施报告。测试：替身的单元测试（`abc12345` 可注册、纯字母与纯数字被拒绝、过长被拒绝），以及启动脚本的冒烟（起进程、发一次发码与注册请求、断言验证码 `123456` 能注册成功、进程能被停止）。
- S6：design.md 的 Test Strategy 表与实际测试保持一致（已改）。

## Review Focus

spec 没有写到、但真人使用时最可能碰到的五类输入或失败，按可能性排序；每一条的测试已加进拥有该代码的 Task（上面标了 `[Review Focus n]`）：

1. 带特殊字符或首尾空格的密码（`&`、`%`、空格）：用户期望原样提交、登录得上；不 trim、不二次编码。测试在 Task 4 `login.test.ts`。
2. 慢网络下连点「登录」或「注册并登录」：用户期望只提交一次，不会重复请求或重复注册；按钮不置灰，靠提交中忽略重复点击。测试在 Task 4 `LoginForm.test.tsx` 与 Task 5 `RegisterForm.test.tsx`。
3. 认证服务前面的网关返回非 JSON 的错误页（502、504 的 HTML 或空体）：用户期望看到「服务暂时不可用，请稍后重试」，而不是白屏或乱码。测试在 Task 1 `errors.test.ts`。
4. 被篡改、不可解析或已过期的 Cookie 值，以及退出时删除不干净：用户期望被当成未登录，不报 500，退出后不残留。测试在 Task 2 `cookies.test.ts`、`resolve.test.ts` 与 Task 7 `logout.test.ts`。
5. 带 `next` 的登录页点到注册页（或反过来）：用户期望注册、登录成功后仍回到最初要去的页面，`next` 在两页之间不丢。测试在 Task 5 `RegisterForm.test.tsx`。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 手写认证服务接口客户端、契约样例与认证服务替身 | Task 1 |
| 1.2 实现会话：Cookie、续期、登录态判定 | Task 2 |
| 1.3 实现站点侧防护：Origin 校验、访客来源地址提取、结构化日志与脱敏、拦截层的跨站校验 | Task 3 |
| 2.1 实现 /login 页与登录动作 | Task 4 |
| 2.2 实现 `next` 校验与登录、注册后的去向 | Task 4 |
| 2.3 在登录页加「还没有账号？去注册」入口并保留 `next` | Task 4（2026-12-21 追加） |
| 3.1 实现 /register 页与注册动作 | Task 5 |
| 3.2 实现协议勾选拦截与注册后记录协议版本 | Task 5 |
| 3.3 实现 /legal/terms 与 /legal/privacy、503 页面，引入 HTML 消毒库 | Task 6 |
| 4.1 实现需要登录的路径拦截与 /account 页 | Task 7 |
| 4.2 实现页眉「账号」入口 | Task 8 |
| 4.3 实现「退出登录」动作与按钮 | Task 7 |
| 4.4 修正页面容器：页眉与正文共用左右边距 | Task 8 |
| 5.1 补齐跨切片的端到端检查 | Task 9 |
| 5.2 运行四个页面在浅色与深色下的 axe、320 px 宽度、键盘流程与设计走查 | Task 10 |
