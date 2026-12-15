# Implementation Plan: add-account-registration-login

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task（禁止 Native / executing-plans）。Steps use checkbox (`- [ ]`) syntax for tracking。

Spec: openspec/changes/add-account-registration-login/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 站点提供注册页、登录页、账号页、协议页，以及会话续期、退出、需登录页的引导和页眉「账号」入口；浏览器拿不到令牌。

**Architecture:** 全部在站点服务端完成：Server Action 调用 `add-account-auth-api` 生成的接口客户端，令牌放进站点域名下的 HttpOnly Cookie，续期与受保护页引导在拦截层完成（design.md D2、D3、D5、D6）；站点的故障与边界测试用内存里的认证服务替身，另有一组冒烟用例直连 compose 里的真实后端（D15）。

**Tech Stack:** Next.js 16（App Router）、React 19、TypeScript strict、Vitest + Testing Library、Playwright + axe、`sanitize-html`（见「Plan 阶段的决定」第 5 条）。

## 前置条件

本 change 的 apply 须等 `chore-bootstrap-site` 与 `add-account-auth-api` 合入。本计划假定它们提供下列东西；任一项不成立就停止，不要自己补建，用 `/openspec-update-change add-account-registration-login` 回改：

- `chore-bootstrap-site`：根目录 `Makefile`（`make test`、`make check`、`make e2e`、`make dev`、`make api-client` 可运行）；`apps/web`（Next.js 16、TypeScript strict、Vitest + Testing Library、Playwright + axe、ESLint 与 Prettier）；`apps/web/src/styles/tokens.css`；根布局 `apps/web/src/app/layout.tsx` 与首页 `/`；compose 里的邮件捕获工具。
- `add-account-auth-api`：运行在 compose 里的后端，以及 `make api-client` 生成的站点接口客户端。

## 占位符

基线缺口与后端 change 的生成物导致写不出真实路径或命令的地方，用下列大写尖括号占位符，不编造。占位符未替换前不得 apply（`gate-apply` 会检查）；替换时用 `/openspec-update-change` 并重新过 G1。

| 占位符 | 含义 | 来源与替换时机 |
|---|---|---|
| `<WEB_TEST_FILE_CMD>` | 只运行指定 Vitest 测试文件或目录的命令，RED 阶段用 | arch.md §2 只定义了全量的 `make test`；Makefile 与前端工具配置由 `chore-bootstrap-site` 创建，落地后回填 |
| `<E2E_SPEC_CMD>` | 只运行指定 Playwright 用例文件的命令 | 同上（`make e2e` 是全量） |
| `<PLAYWRIGHT_CONFIG>` | Playwright 配置文件路径，Task 9 要在里面加两个 project 与站点 webServer | `chore-bootstrap-site` |
| `<NEXT_INTERCEPT_FILE>` | Next.js 16 拦截层文件（`apps/web/src/proxy.ts` 或 `middleware.ts`） | design.md D3：以 apply 时官方文档为准 |
| `<HTTP_STATUS_MECHANISM>` | App Router 页面取不到后端时以 HTTP 503 响应的实现机制（页面没有直接设状态码的 API；候选：拦截层对失败分支 `rewrite` 并带 `status`，或改用 Route Handler 渲染失败页） | design.md D9 与 Risks 的 Next.js 16 条款：apply 的 Task 6 第一步对照官方文档确定，结果写进 verification.md；都做不到就用 `/openspec-update-change` 回改规格；这一处理方式已由 owner 确认（人确认（owner，2026-12-15）） |
| `<SITE_HEADER_FILE>` | 根布局里的页眉组件文件；`chore-bootstrap-site` 没提供页眉时，创建 `apps/web/src/components/SiteHeader.tsx` | design.md D11 |
| `<GENERATED_CLIENT_MODULE>` | 站点接口客户端的导入路径 | `add-account-auth-api` 的 `make api-client`（它的 design.md D8h），落地后核对 |
| `<GENERATED_CLIENT_OPS>` | 生成的客户端里 8 个操作（发送验证码、注册、登录、续期、当前用户、协议版本、协议文档、同意协议）的函数名、HTTP 方法与路径、请求与响应类型名 | 同上；认证替身的路由表也据此填写 |
| `<COMPOSE_API_BASE_URL>` | compose 里真实后端的地址（含 `/api/v1`），冒烟用例用 | `chore-bootstrap-site` 的 compose 与 `add-account-auth-api` |
| `<MAIL_CATCHER_API>` | 邮件捕获工具读取已捕获邮件的接口，以及从邮件正文取 6 位验证码的方法 | `chore-bootstrap-site` 选型（arch.md §2 只写「邮件捕获工具」） |

## Plan 阶段的决定

下面是 plan 里自己做的决定（design.md 没有写到）；owner 已读完 plan 并逐条接受，每条的来源都是「人确认（owner，2026-12-15）」：

1. Cookie 名：`cx_access_token`、`cx_refresh_token`。（人确认（owner，2026-12-15））
2. 环境变量：`AUTH_API_BASE_URL`（design.md 已定，必填，缺失即启动失败）、`SITE_ORIGIN`（默认 `http://localhost:3000`）、`TRUSTED_PROXY_HOPS`（默认 1，非法值按 1）。（人确认（owner，2026-12-15））
3. 跨站校验：非 GET、HEAD、OPTIONS 的请求，`Origin` 缺失或不等于 `SITE_ORIGIN` 一律 403；校验放在拦截层，动作里再兜底。（人确认（owner，2026-12-15））
4. 注册前取不到协议版本时，跳过协议记录、照常注册，只记一条日志。（人确认（owner，2026-12-15））
5. 消毒库选 `sanitize-html`（MIT，解包 86 640 字节，6 个直接依赖，2026-12-14 查到 2.18.2，版本以 pnpm-lock 为准；类型包 `@types/sanitize-html` MIT）。备选 `isomorphic-dompurify`：MIT，但依赖 jsdom（解包约 7 MB），站点只在服务端消毒，不值得。mysecretary 的协议文本是完整的 HTML 文档（含 `<head>`、`<title>`、`<style>`），且用 27 个 `<h1>` 做条款标题：只保留正文标签，丢弃 `style` 与 `title` 的内容，`h1` 一律降为 `h2`，页面自己只有一个 `h1`。（人确认（owner，2026-12-15））
6. 注册表单的视觉顺序与 Tab 顺序：邮箱、验证码（含「获取验证码」按钮）、密码、协议勾选、提交；校验顺序仍按规格（协议、邮箱、验证码、密码）。（人确认（owner，2026-12-15））
7. 只有验证码倒计时期间「获取验证码」带 `disabled`（规格要求不可点击）；其他情形按钮不置灰（D13）。（人确认（owner，2026-12-15））
8. 表单用受控输入，保留内容靠前端状态，密码不经由动作状态回传；密码不 trim，邮箱 trim。（人确认（owner，2026-12-15））
9. 测试辅助放 `apps/web/src/testing/auth-stub/`；Playwright 两个 project：`stub`（站点端口 3101，替身端口 4101）与 `smoke`（站点端口 3102，连 `<COMPOSE_API_BASE_URL>`）。（人确认（owner，2026-12-15））
10. `/account` 取不到后端（续期网络失败）时，页面显示「服务暂时不可用，请稍后重试」，状态码同样按 `<HTTP_STATUS_MECHANISM>` 返回 503。（人确认（owner，2026-12-15））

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
- arch.md §3：「所有后端调用经 `lib/` 里**生成的**接口客户端，不在组件里散落 `fetch`。」；「`features` 之间只能通过各自的 `index.ts` 互相引用，**工具之间不得互相引用**；`components` 不得导入 `features`。」；「受保护页面的权限检查在**服务端**做；前端隐藏按钮不算权限。」；「**带登录态的响应必须标记为不可被共享缓存**。」
- arch.md §4：「`strict` 打开；禁止 `any`（确需时用 `unknown` 加收窄，或写明理由）。」；「函数组件加 Hooks；服务端能做的事不放到客户端。」；「ESLint 带 `jsx-a11y`、`react-hooks`，Prettier 管格式。」；「禁止：组件内散落 `fetch`、在渲染路径里改全局状态、未经消毒的 `dangerouslySetInnerHTML`。」；「注释只写「为什么」，不解释「是什么」。」
- arch.md §5：前端单元与组件用 Vitest + Testing Library，「与源码同目录，`*.test.ts(x)`」；端到端用 Playwright，位置 `apps/web/e2e/`；可访问性：「关键页面无 serious / critical 问题」，axe（经 Playwright）。
- arch.md §7：「会话用 `HttpOnly`、`Secure`、`SameSite=Lax` 的 Cookie，写接口要有 CSRF 防护。」；「用户与工具产生的内容展示前必须经白名单消毒（BR-5）」；「新增依赖要说明用途、许可证与体积」。
- design.md（本 change）D2：两个 Cookie（访问令牌与刷新令牌），`Path=/`、`HttpOnly`、`SameSite=Lax`、生产环境 `Secure`，`Max-Age` 取各自 JWT 的 `exp`。D7：客户端只在服务端使用，所有请求带 15 秒超时。D10：访客地址取 `X-Forwarded-For` 倒数第 N 项，N 来自配置，忽略访客自带的转发头，站点不自建限流。
- docs/baseline/design.md §2.1：「组件里**禁止写死**色值、字号、间距、圆角，只能引用令牌。」；§2.5：「在亮色补齐之前，不提供主题切换入口。」
- docs/baseline/design.md §5：链接「**必须带下划线**」；输入框「**带边框**（`border-input`），方角，必须有显式的 `label`；错误信息与控件关联」；主要按钮「**每屏至多一个**」；提示条「就地显示，带图标与文字，不用弹窗；颜色用 `*-text` 令牌」。
- docs/baseline/design.md §6：「未登录访问受保护页 | 只显示「需要登录」与登录入口（登录后回到原页）；**不渲染受保护内容的任何部分**」；「404 / 5xx | …**HTTP 状态码必须与页面一致**」。
- docs/baseline/design.md §7：「目标：**WCAG 2.2 AA**。」；「**目标尺寸**：可点击元素至少 24 × 24 CSS px（WCAG 要求），移动端按 44 × 44 设计。」；「**表单**：控件有显式 `label`；错误信息与控件关联；错误出现时通知读屏。」；「**语言**：`<html lang="zh-CN">`。」
- docs/baseline/design.md §8：「最小支持宽度 320px：不出现横向滚动条（代码块与表格在自己的容器内滚动）。」
- docs/baseline/design.md §9：「简体中文，平实、简洁，像对一个读者说话；不用感叹号和表情符号。」；「中文与英文、数字之间加一个空格」；「错误文案先说发生了什么，再说怎么办」。

## Tasks

### Task 1: 认证服务接入层与认证服务替身

- OpenSpec tasks: 1.1
- Proves: account / 认证服务异常时的表现 / 登录时认证服务不可达、认证服务无响应时超时、注册时认证服务返回服务端错误；account / 认证请求来源限流 / 转发访客自己的来源地址（客户端一层）；design.md D7、D8、D15
- Files:
  - Create: `apps/web/src/lib/config/env.ts`、`env.test.ts`
  - Create: `apps/web/src/lib/auth-api/types.ts`、`errors.ts`、`errors.test.ts`、`client.ts`、`client.test.ts`、`server.ts`、`index.ts`
  - Create: `apps/web/src/testing/auth-stub/state.ts`、`server.ts`、`server.test.ts`
- Interfaces:
  - Consumes: `<GENERATED_CLIENT_MODULE>` 的 `<GENERATED_CLIENT_OPS>`。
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
  sendCode(input: { email: string }, ctx: CallContext): Promise<Result<{ resendAfterSeconds: number }>>;
  register(input: { email: string; code: string; password: string }, ctx: CallContext): Promise<Result<AuthSession>>;
  login(input: { email: string; password: string }, ctx: CallContext): Promise<Result<AuthSession>>;
  refresh(input: { refreshToken: string }, ctx: CallContext): Promise<Result<AuthTokens>>;
  me(accessToken: string, ctx: CallContext): Promise<Result<CurrentUser>>;
  legalVersion(ctx: CallContext): Promise<Result<{ termsVersion: string | null; privacyVersion: string | null }>>;
  legalDocument(kind: LegalKind, ctx: CallContext): Promise<Result<{ version: string; html: string }>>;
  agree(input: { version: string }, accessToken: string, ctx: CallContext): Promise<Result<{ success: true }>>;
}
// lib/auth-api/errors.ts
export const UNAVAILABLE_MESSAGE = "服务暂时不可用，请稍后重试";
export const INVALID_INPUT_MESSAGE = "请检查输入内容是否完整、格式是否正确";
export const THROTTLED_MESSAGE = "操作太频繁，请稍后再试";
export function normalizeError(input: { operation: AuthOperation; status: number | null; body: unknown; cause?: "timeout" | "network" }): ApiError;
// lib/auth-api/client.ts, server.ts
export function createAuthApi(options: { baseUrl: string; timeoutMs?: number; fetchImpl?: typeof fetch }): AuthApi; // timeoutMs 默认 15000；ctx.clientIp 非空时带 X-Forwarded-For
export function getAuthApi(): AuthApi; // 用 getServerConfig().authApiBaseUrl，进程内缓存
// lib/config/env.ts
export type ServerConfig = { authApiBaseUrl: string; siteOrigin: string; trustedProxyHops: number; secureCookies: boolean };
export function getServerConfig(env?: Record<string, string | undefined>): ServerConfig;
// testing/auth-stub
export type StubOp = "sendCode" | "register" | "login" | "refresh" | "me" | "legalVersion" | "legalTerms" | "legalPrivacy" | "agree";
export type StubFault = { status: number; body?: unknown } | { network: true } | { delayMs: number };
export type StubRequest = { op: StubOp; headers: Record<string, string>; body: unknown };
export type AuthStub = {
  baseUrl: string; // 含 /api/v1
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

- [ ] **RED**：先写测试，运行 `<WEB_TEST_FILE_CMD> apps/web/src/lib apps/web/src/testing`，预期失败原因是这些模块不存在。
  - `errors.test.ts` 逐行对应 D8：`(login, 401, {message:"邮箱或密码错误"})` → kind `business`，message 原样；`(register, 400, {message:["email must be an email"]})` → kind `validation`，message 等于 `INVALID_INPUT_MESSAGE`；`(login, 429, {message:"登录失败次数过多，账号已临时锁定，请 15 分钟后再试", retryAfterSeconds:900})` → kind `rate_limited`，message 原样，`retryAfterSeconds` 为 900；`(login, 429, {message:"ThrottlerException: Too Many Requests"})` → message 等于 `THROTTLED_MESSAGE`；`(sendCode, 503, {message:"邮件发送失败，请稍后重试"})` → 原样；`(register, 503, 同一 body)` → `UNAVAILABLE_MESSAGE`；`(login, 500)`、`(login, null, cause "timeout")`、`(login, null, cause "network")` → kind `unavailable`；`(me, 401)`、`(refresh, 401)` → kind `unauthorized`。
  - **[Review Focus 3]** `(login, 502, "<html><body>Bad Gateway</body></html>")` 与 `(login, 504, 空串)`：body 不是 JSON 也归一为 `UNAVAILABLE_MESSAGE`，不抛异常。
  - `client.test.ts`（连替身，假计时器）：`认证服务异常时的表现 / 认证服务无响应时超时`：替身对 `login` 延迟 20 000 ms，推进 15 000 ms 后 Promise 已 settle 为 `unavailable`；`登录时认证服务不可达`：替身已 `close()` → `unavailable`；`注册时认证服务返回服务端错误`：`failNext("register", {status:500})` → `unavailable`；2xx、400、401、409、429、503 各一例，`Result` 形状正确；`认证请求来源限流 / 转发访客自己的来源地址`：`login(input, {clientIp:"203.0.113.7"})` 后 `stub.requests[0].headers["x-forwarded-for"]` 等于 `"203.0.113.7"`，`clientIp: null` 时没有该头。
  - `env.test.ts`：缺 `AUTH_API_BASE_URL` 抛 `Error("AUTH_API_BASE_URL 未配置")`；`TRUSTED_PROXY_HOPS` 为 `"abc"`、`"0"`、缺省都得 1，`"2"` 得 2；`NODE_ENV=production` 时 `secureCookies` 为 true。
  - `server.test.ts`（替身自身）：按 `<GENERATED_CLIENT_OPS>` 的路径逐个调用，行为见 GREEN；`seedUser` 后用大小写与空格混合的邮箱登录成功。
- [ ] **GREEN**：按上面的 Interfaces 实现。要点：`createAuthApi` 用 `<GENERATED_CLIENT_MODULE>` 发请求，每次请求用 `AbortSignal.timeout(timeoutMs)`，把状态码、JSON 体（解析失败按 `null`）与失败原因交给 `normalizeError`；`normalizeError` 的判定顺序是 `cause` → 401 且操作是 `me`、`refresh`、`agree` → 429 且 message 含 `ThrottlerException` → 429 → 4xx 且 message 是字符串 → 4xx 且 message 是数组 → 其余一律 `unavailable`（`sendCode` 的 503 且 message 是字符串除外）。替身是真实的 HTTP 服务，路由表按 `<GENERATED_CLIENT_OPS>` 填：邮箱 trim 并转小写；`sendCode` 已注册返回 409「该邮箱已注册」，否则 200 `{resendAfterSeconds:60}`；`register` 验证码不符返回 400「验证码错误或已过期」，成功返回 201 与 `isNew: true`、昵称取邮箱 `@` 前；`login` 失败返回 401「邮箱或密码错误」；`refresh` 有效时返回 201 的新令牌对（旧令牌仍有效），无效返回 401「refresh token 已过期，请重新登录」；`me` 令牌有效返回 200，否则 401「token 无效或已过期」；协议文档默认版本 `"2026-12-03"`；`agree` 版本不符返回 400「Invalid or outdated version」；令牌是形如 `header.payload.stub` 的 JWT 外形，载荷只有 `sub`、`iat`、`exp`。每个请求记入 `requests`。
- [ ] **Verify**：`<WEB_TEST_FILE_CMD> apps/web/src/lib apps/web/src/testing` 全部通过、0 失败；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web/src/lib apps/web/src/testing && git commit -m "feat(account): add auth api layer and auth stub"`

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

- [ ] **RED**：运行 `<WEB_TEST_FILE_CMD> apps/web/src/lib/session`，预期失败原因是模块不存在。
  - `cookies.test.ts`：`凭据不外泄 / 会话 Cookie 的属性`：`writeSession` 后两个 Cookie 都 `httpOnly: true`、`sameSite: "lax"`、`path: "/"`，`secure: true` 时带 `secure`，`maxAge` 等于各自 `exp - now`；`jwtExp` 对替身签发的令牌返回载荷里的 `exp`。**[Review Focus 4]** `jwtExp("garbage")`、空串、`"a.b"` 返回 `null`；`cookieOptionsFor` 对已过期令牌返回 `null`，`writeSession` 不写负 `maxAge` 的 Cookie。
  - `renew.test.ts`（连替身）：`访问令牌过期后无感续期`：访问令牌已过期、刷新令牌有效 → `renewed`，Cookie 被改写；`续期时更换刷新令牌`：连续两次续期，`stub.requests` 里 `refresh` 请求的 body 依次是 R1、R2；`刷新令牌被拒绝`：`revokeAll()` 后 → `rejected`，两个 Cookie 被删除，再调一次返回 `none` 且 `stub.requests` 里没有新的 `refresh`；`续期时网络失败不退出登录`：`failAll("refresh", {network:true})` → `unavailable`，Cookie 原样，清除故障后再调 → `renewed`；并发：同一 R1 同时调两次，只发出 1 个 `refresh` 请求。
  - `resolve.test.ts`：已登录 → `authenticated` 且 `user.nickname` 为「alice」；`revokeAll()` 后 → `anonymous`；`failAll("me", {network:true})` → `unavailable`；没有 Cookie → `anonymous` 且 `stub.requests` 为空；**[Review Focus 4]** Cookie 值是 `"garbage"` → `anonymous`，不抛异常。
- [ ] **GREEN**：按 Interfaces 实现；`renewIfNeeded` 的判定与 `RenewOutcome` 语义见上面的注释；`createRecordingJar` 解析请求头里的 `Cookie` 串，`set` 与 `delete` 只记录到 `mutations`；注释只写「为什么」。
- [ ] **Verify**：`<WEB_TEST_FILE_CMD> apps/web/src/lib/session` 全部通过；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web/src/lib/session && git commit -m "feat(account): add session cookies, renewal and session resolution"`

### Task 3: 站点侧防护：跨站校验、来源地址与日志脱敏

- OpenSpec tasks: 1.3
- Proves: account / 跨站写请求被拒绝 / 跨站登录请求、跨站退出请求（拦截层与函数一层，端到端在 Task 9）；account / 认证请求来源限流 / 转发访客自己的来源地址、访客自带的转发头不被采信；account / 凭据不外泄 / 日志不含凭据；design.md D6、D10
- Files:
  - Create: `apps/web/src/lib/security/origin.ts`、`origin.test.ts`、`client-ip.ts`、`client-ip.test.ts`
  - Create: `apps/web/src/lib/logging/logger.ts`、`logger.test.ts`
  - Create: `<NEXT_INTERCEPT_FILE>`（只含跨站校验，Task 7 再加会话逻辑）、`apps/web/src/lib/security/gate.ts`、`gate.test.ts`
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
export function resolveClientIp(forwardedFor: string | null, trustedHops: number): string | null; // 取倒数第 trustedHops 项，去空白；不足、空值返回 null
// lib/logging/logger.ts
export type Logger = { info(event: string, fields?: Record<string, unknown>): void; warn(event: string, fields?: Record<string, unknown>): void; error(event: string, fields?: Record<string, unknown>): void };
export function redact(value: unknown): unknown; // 键名（不分大小写）为 password、code、accessToken、refreshToken、token、authorization、cookie、set-cookie、email 的值，以及字符串里形似 JWT 或邮箱的片段，替换为 "[REDACTED]"
export function createLogger(sink?: (line: string) => void): Logger; // 每条一行 JSON：level、time、event 与脱敏后的 fields；sink 缺省写标准输出
```

- [ ] **RED**：运行 `<WEB_TEST_FILE_CMD> apps/web/src/lib/security apps/web/src/lib/logging`，预期失败原因是模块不存在。
  - `origin.test.ts`：`跨站写请求被拒绝`：`Origin: https://evil.example` → `{ok:false,status:403}`；`Origin` 等于站点 → `{ok:true}`；缺 `Origin` → 403。
  - `gate.test.ts`：`POST` 带 evil Origin → 返回状态码 403 的 `Response`；`POST` 同源 → `null`；`GET` 带 evil Origin → `null`。
  - `client-ip.test.ts`：`认证请求来源限流 / 访客自带的转发头不被采信`：`"198.51.100.9, 203.0.113.7"`、跳数 1 → `"203.0.113.7"`；`"a, b, c"`、跳数 2 → `"b"`；单个值、跳数 1 → 该值；`null`、空串、跳数大于项数 → `null`。
  - `logger.test.ts`：`凭据不外泄 / 日志不含凭据`：记录 `{password:"S3cret-pass1", code:"123456", accessToken:"eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.stub", email:"alice@example.com", note:"login as alice@example.com"}`，捕获的整行文本不含这四个值，也不含 `alice@example.com`；每行能 `JSON.parse`，含 `level`、`time`、`event`。
- [ ] **GREEN**：按 Interfaces 实现；`<NEXT_INTERCEPT_FILE>` 导出拦截函数，调用 `originGate(request, getServerConfig().siteOrigin)`，命中即返回该 `Response`，否则放行，`config.matcher` 排除 `_next/static`、`_next/image` 与图标文件（按官方文档的写法）；动作里的兜底校验在 Task 4 接入。
- [ ] **Verify**：`<WEB_TEST_FILE_CMD> apps/web/src/lib/security apps/web/src/lib/logging` 全部通过；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web/src && git commit -m "feat(account): add origin gate, client ip resolution and redacting logger"`

### Task 4: 登录页与登录后的去向

- OpenSpec tasks: 2.1、2.2
- Proves: account / 邮箱密码登录 / 登录成功、邮箱大小写与空格不影响登录、显示与隐藏密码、输入为空时不发请求；account / 登录失败的提示 / 密码错误、邮箱未注册、账号被临时锁定；account / 登录后的去向 / 回到来源页、站外地址被忽略、以双斜杠开头的地址被忽略、已登录用户访问登录页；account / 认证请求来源限流 / 超出限额时的提示；account / 认证服务异常时的表现 / 登录时认证服务不可达；design.md D5、D13
- Files:
  - Create: `apps/web/src/features/account/types.ts`、`next-path.ts`、`next-path.test.ts`、`validation.ts`、`validation.test.ts`、`index.ts`
  - Create: `apps/web/src/features/account/actions/login.ts`、`login.test.ts`
  - Create: `apps/web/src/features/account/components/LoginForm.tsx`、`LoginForm.test.tsx`、`FormAlert.tsx`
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
export function getCallContext(): Promise<CallContext>; // clientIp 由 x-forwarded-for 与 getServerConfig().trustedProxyHops 得出
export function rejectIfCrossSite(): Promise<{ ok: true } | { ok: false; message: string }>; // 拦截层之外的兜底，message 为「请求来源不被允许，请刷新页面后重试」
// features/account/actions/login.ts
export type LoginState = FormFailure | null;
export function loginAction(prev: LoginState, formData: FormData): Promise<LoginState>; // 字段 email、password、next；成功时 writeSession 并 redirect(sanitizeNextPath(next))，不返回
// features/account/components/LoginForm.tsx
export function LoginForm(props: { next?: string; notice?: "login-required" }): JSX.Element;
```

- [ ] **RED**：运行 `<WEB_TEST_FILE_CMD> apps/web/src/features/account apps/web/src/app/login apps/web/src/lib/session/next.test.ts`，预期失败原因是模块不存在。
  - `next-path.test.ts`（`登录后的去向`）：`"/account"`、`"/account?x=1"` 原样；`"https://evil.example/"`、`"//evil.example"`、`"/\\evil.example"`、`null`、`undefined`、空串 → `"/"`；`"/a\nb"`、`"/a\u0000b"` → `"/"`；512 个字符保留，513 个字符 → `"/"`。
  - `validation.test.ts`：`validateLogin({email:"", password:"x"})` 与 `{email:"alice@", password:"x"}` 得到邮箱提示；`{email:"alice@example.com", password:""}` 得到「请输入密码」；`isValidEmail("  alice@example.com ")` 为真。
  - `login.test.ts`（连替身，`next/navigation` 的 `redirect` 与 `next/headers` 用测试替身）：`邮箱密码登录 / 登录成功`：写入两个 Cookie 且 `redirect` 以 `"/"` 调用；`邮箱大小写与空格不影响登录`：提交 `"  ALICE@Example.com "`，替身收到的邮箱是 `"ALICE@Example.com"`（只做 trim）且登录成功；`登录失败的提示`：密码错误与邮箱未注册得到完全相同的 `message`「邮箱或密码错误」；锁定（替身 429 与 `retryAfterSeconds`）→ message 原样；`认证请求来源限流 / 超出限额时的提示`：替身 429「操作太频繁，请稍后再试」→ message 等于该文案；`认证服务异常时的表现 / 登录时认证服务不可达` → `UNAVAILABLE_MESSAGE`；来源地址：请求头 `x-forwarded-for` 为 `"198.51.100.9, 203.0.113.7"`、跳数 1 时，替身收到的 `x-forwarded-for` 是 `"203.0.113.7"`；`next` 为 `"https://evil.example/"` 时 `redirect` 以 `"/"` 调用；跨站（`Origin` 不符）时不发任何替身请求、不写 Cookie。**[Review Focus 1]** 密码 `"  p@ss&w%rd 1 "`（首尾空格、`&`、`%`）原样到达替身，不被 trim 或编码。
  - `LoginForm.test.tsx`：`显示与隐藏密码`：粘贴 `abc12345` 后点「显示密码」，输入框 `type` 为 `text`、按钮文字变为「隐藏密码」，再点恢复 `password`；`输入为空时不发请求`：邮箱为空点「登录」→ 邮箱框下方出现「请输入正确的邮箱地址」、`aria-invalid="true"`、`aria-describedby` 指向该提示、焦点在邮箱框、动作未被调用；邮箱正确、密码为空 → 「请输入密码」；两个输入框都有 `label`，`autocomplete` 分别为 `email` 与 `current-password`；错误提示条 `role="alert"`；动作返回失败后两个输入框内容保留；`notice="login-required"` 时显示「需要登录后才能访问该页面」。**[Review Focus 2]** 慢响应下连点两次「登录」，动作只被调用 1 次。
  - `page.test.tsx`（`登录后的去向 / 已登录用户访问登录页`）：已登录且 `next` 为 `"/account"` → `redirect("/account")`；匿名且 `next="/account"` → 渲染带 `login-required` 提示的表单；页面 metadata 含 `robots: { index: false }`。
  - `next.test.ts`：`getCallContext` 用 `x-forwarded-for` 与跳数得出 `clientIp`；`rejectIfCrossSite` 对 evil Origin 返回 `ok: false`。
  - `e2e/login.spec.ts`（`<E2E_SPEC_CMD> apps/web/e2e/login.spec.ts`，`stub` project）：`登录成功`：登录后访问 `/account` 显示昵称「alice」；`回到来源页`：`/login?next=%2Faccount` 登录后地址为 `/account`；`站外地址被忽略`与`以双斜杠开头的地址被忽略`：登录后地址为本站 `/`，主机名不变；`已登录用户访问登录页`：地址变为 `/account` 且没有登录表单；`已登录用户访问注册页`在 Task 5 补；请求头 `X-Forwarded-For` 带 `"198.51.100.9, 203.0.113.7"` 时，`stub.requests` 里登录请求的 `x-forwarded-for` 是 `"203.0.113.7"`。
- [ ] **GREEN**：按 Interfaces 实现。`LoginForm` 是客户端组件，输入用受控状态，提交前先 `validateLogin`，不合格就不调用动作并把焦点移到第一个出错的输入框；动作先 `rejectIfCrossSite`，再 `validateLogin`（兜底），再 `getAuthApi().login`，成功后 `writeSession` 并 `redirect`；动作失败返回 `FormFailure`，文案来自 `ApiError.message`；提交进行中忽略重复点击，按钮不置灰；`app/login/page.tsx` 是服务端组件，用 `getSessionUser` 判定已登录（D3），已登录就 `redirect(sanitizeNextPath(next))`，`next` 合法且不是 `"/"` 时传 `notice="login-required"`；`features/account/index.ts` 导出 `LoginForm`、`loginAction`、`sanitizeNextPath`；样式只引用 `tokens.css` 的令牌，链接带下划线。
- [ ] **Verify**：`<WEB_TEST_FILE_CMD> apps/web/src/features/account apps/web/src/app/login apps/web/src/lib/session/next.test.ts` 全部通过；`<E2E_SPEC_CMD> apps/web/e2e/login.spec.ts` 通过；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web && git commit -m "feat(account): add login page, next path handling and login action"`

### Task 5: 注册页：验证码、输入校验与协议同意

- OpenSpec tasks: 3.1、3.2
- Proves: account / 邮箱验证码注册并自动登录 / 注册成功并自动登录、验证码错误时不创建账号；account / 发送注册验证码 / 发送成功后进入冷却、邮箱已注册、请求过于频繁、邮件发送失败时可立即重试；account / 注册输入校验 / 全部 6 个场景；account / 注册须同意协议 / 未勾选时请求验证码、未勾选时提交注册、注册成功后记录协议版本、记录失败不影响注册；account / 登录后的去向 / 已登录用户访问注册页；account / 认证服务异常时的表现 / 注册时认证服务返回服务端错误；design.md D8、D9、D13
- Files:
  - Modify: `apps/web/src/features/account/validation.ts`、`validation.test.ts`、`index.ts`
  - Create: `apps/web/src/features/account/actions/send-code.ts`、`send-code.test.ts`、`register.ts`、`register.test.ts`、`consent.ts`、`consent.test.ts`
  - Create: `apps/web/src/features/account/components/RegisterForm.tsx`、`RegisterForm.test.tsx`、`useCooldown.ts`、`useCooldown.test.ts`
  - Create: `apps/web/src/app/register/page.tsx`、`page.test.tsx`；`apps/web/e2e/register.spec.ts`
- Interfaces:
  - Consumes: Task 1 的 `AuthApi`、`ApiError`；Task 2 的 `writeSession`、`getSessionUser`；Task 3 的 `createLogger`；Task 4 的 `FormFailure`、`FieldName`、`isValidEmail`、`sanitizeNextPath`、`getNextCookieJar`、`getCallContext`、`rejectIfCrossSite`。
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
export function useCooldown(): { secondsLeft: number; label: string; start(seconds: number): void }; // label 为「获取验证码」或「{n} 秒后重发」
// features/account/components/RegisterForm.tsx
export function RegisterForm(props: { next?: string }): JSX.Element;
```

- [ ] **RED**：运行 `<WEB_TEST_FILE_CMD> apps/web/src/features/account apps/web/src/app/register`，预期失败原因是缺少新增的模块与导出。
  - `validation.test.ts`（`注册输入校验`）：`密码过短`（`abc1234`）、`密码缺少数字`（`abcdefgh`）、`密码超过 64 位`（65 个字符且含字母与数字）、`验证码不是 6 位数字`（`12345`）、`邮箱格式错误`（`alice@`）各返回对应字段与文案；`多个问题只提示第一个`：邮箱 `alice@`、验证码 `123`、密码 `abc` 只返回邮箱问题；未勾选协议且其余都错时返回 `agreed`。
  - `send-code.test.ts`（连替身）：`发送成功后进入冷却`：返回 `resendAfterSeconds` 为 60；`邮箱已注册`：409 → `field:"email"`、`suggestLogin:true`；`请求过于频繁`：替身 429「发送太频繁，请 40 秒后再试」与 `retryAfterSeconds:40` → 原样 message 与 40；`邮件发送失败时可立即重试`：替身 503「邮件发送失败，请稍后重试」→ message 原样，不带 `retryAfterSeconds`；`注册须同意协议 / 未勾选时请求验证码`：`agreed:false` → 失败、`stub.requests` 为空。
  - `register.test.ts`：`注册成功并自动登录`：两个 Cookie 写入、`redirect("/")`，`stub.requests` 的操作顺序是 `legalVersion`、`register`、`agree`；`注册成功后记录协议版本`：`agree` 请求的 body 是 `{version:"2026-12-03"}`、`Authorization` 带新的访问令牌；`记录失败不影响注册`：`failNext("agree", {status:400})` 后仍写 Cookie 并 `redirect`，日志里没有令牌；`legalVersion` 失败时跳过记录、仍注册成功；`验证码错误时不创建账号`：替身 400 → 失败 message「验证码错误或已过期」、不写 Cookie；`注册时认证服务返回服务端错误`：替身 500 → `UNAVAILABLE_MESSAGE`；`未勾选时提交注册`：不发任何替身请求。
  - `consent.test.ts`：`recorded`、`skipped`（`termsVersion` 为 null）、`failed`（替身 500）三种返回值。
  - `useCooldown.test.ts`（假计时器）：`start(60)` 后 `label` 为「60 秒后重发」，推进 1 秒变「59 秒后重发」，推进到 60 秒恢复「获取验证码」。
  - `RegisterForm.test.tsx`：Tab 顺序为邮箱、验证码、「获取验证码」、密码、协议勾选、「注册并登录」；每个输入框有 `label`，`autocomplete` 依次为 `email`、`one-time-code`、`new-password`；`未勾选时请求验证码`与`未勾选时提交注册`：出现「请先勾选同意《用户协议》和《隐私政策》」、焦点在勾选框、动作未调用、按钮没有 `disabled`；`密码过短`：提示挂在密码框下方，焦点在密码框，`aria-invalid="true"`；`发送成功后进入冷却`：出现「验证码已发送，请查收邮件（可能在垃圾邮件里）」，按钮文字「60 秒后重发」且带 `disabled`，倒数到 0 恢复；倒计时期间读屏通知区（live region）的内容只变化 2 次（开始与结束）；`邮箱已注册`：邮箱框下方出现「该邮箱已注册」与指向 `/login` 的链接「去登录」，按钮没有进入冷却；`请求过于频繁`：按钮「40 秒后重发」；`邮件发送失败时可立即重试`：表单上方出现该文案，三个输入框内容保留，按钮可再点；协议链接 `《用户协议》`、`《隐私政策》`用 `target="_blank"` 指向 `/legal/terms`、`/legal/privacy`。**[Review Focus 2]** 慢响应下连点「注册并登录」两次，`registerAction` 只被调用 1 次。**[Review Focus 5]** 带 `next="/account"` 时，「去登录」链接是 `/login?next=%2Faccount`，注册成功后 `redirect("/account")`。
  - `page.test.tsx`：已登录访问 → `redirect(sanitizeNextPath(next))`（`已登录用户访问注册页` → `"/"`）；metadata 含 `robots: { index: false }`。
  - `e2e/register.spec.ts`（`stub` project）：`注册成功并自动登录`：`issueCode` 后填写、勾选、点击，地址为 `/`，访问 `/account` 显示昵称「alice」；`验证码错误时不创建账号`：提示出现、三个输入框保留、随后访问 `/account` 被引导到 `/login`；`未勾选时请求验证码`提示；`注册成功后记录协议版本`：`stub.requests` 里有 `agree`，版本为 `2026-12-03`；`已登录用户访问注册页`：地址变为 `/`。
- [ ] **GREEN**：按 Interfaces 实现。`RegisterForm` 是客户端组件，受控输入，提交与点击「获取验证码」前先本地校验（`validateRegister`，点「获取验证码」只检查协议与邮箱），不合格就不调用动作、焦点移到第一个出错处；`sendCodeAction` 与 `registerAction` 都先 `rejectIfCrossSite`；`recordConsent` 在注册成功后用新访问令牌调 `agree`，用 `createLogger()` 记失败；倒计时期间「获取验证码」带 `disabled`，开始与结束时更新读屏通知区；`app/register/page.tsx` 与登录页同样用 `getSessionUser` 判定已登录。
- [ ] **Verify**：`<WEB_TEST_FILE_CMD> apps/web/src/features/account apps/web/src/app/register` 全部通过；`<E2E_SPEC_CMD> apps/web/e2e/register.spec.ts` 通过；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web && git commit -m "feat(account): add register page, code cooldown and terms consent"`

### Task 6: 协议页与 HTML 消毒

- OpenSpec tasks: 3.3
- Proves: account / 协议页面 / 从注册页打开协议、正文含脚本时被移除、协议内容无法加载；design.md D9；prod.md BR-5
- Files:
  - Modify: `apps/web/package.json`（新增 `sanitize-html`、`@types/sanitize-html`，`pnpm-lock.yaml` 随之更新）
  - Create: `apps/web/src/features/account/legal/sanitize.ts`、`sanitize.test.ts`
  - Create: `apps/web/src/features/account/components/LegalDocument.tsx`、`LegalDocument.test.tsx`
  - Create: `apps/web/src/app/legal/terms/page.tsx`、`apps/web/src/app/legal/privacy/page.tsx`；`apps/web/e2e/legal.spec.ts`
- Interfaces:
  - Consumes: Task 1 的 `getAuthApi`、`LegalKind`、`UNAVAILABLE_MESSAGE`；Task 4 的 `getCallContext`。
  - Produces：

```ts
// features/account/legal/sanitize.ts
export const ALLOWED_TAGS: readonly string[]; // h2 h3 p ul ol li strong em br a table thead tbody tr th td
export function sanitizeLegalHtml(html: string): string; // 只保留 ALLOWED_TAGS；a 只留 href 且协议限 http、https、mailto；不留 style、class、事件属性；h1 转 h2；丢弃 style、title、script 的内容
// features/account/components/LegalDocument.tsx
export function LegalDocument(props: { kind: LegalKind }): Promise<JSX.Element>; // 服务端组件：取文档、消毒、渲染版本号与正文；取不到时渲染失败说明与「重试」链接
```

- [ ] **RED**：运行 `<WEB_TEST_FILE_CMD> apps/web/src/features/account/legal apps/web/src/features/account/components/LegalDocument.test.tsx`，预期失败原因是模块不存在。
  - `sanitize.test.ts`（`协议页面 / 正文含脚本时被移除`）：输入含 `<script>alert(1)</script>`、`<img src=x onerror="alert(1)">` 与 `<p>普通段落</p>` → 输出不含 `script`、`onerror`、`alert`，保留 `<p>普通段落</p>`；`<a href="javascript:alert(1)">x</a>` 的 `href` 被去掉；`<style>p{color:#333}</style><title>用户协议</title>` 的文字内容整体消失；`<h1>第一条</h1>` 变成 `<h2>第一条</h2>`；表格标签与 `<strong>` 保留；输入是完整的 HTML 文档（`<!DOCTYPE html><html><head>…</head><body><p>正文</p></body></html>`）时只剩 `<p>正文</p>`。
  - `LegalDocument.test.tsx`（替身 + 假替身返回）：`从注册页打开协议`：渲染出版本号「2026-12-03」与正文，页面有且只有一个 `h1`（「用户协议」或「隐私政策」）；`协议内容无法加载`：替身 `failAll("legalTerms", {network:true})` → 渲染「协议内容暂时无法加载，请稍后重试」与「重试」链接（`href` 指回本页）。
  - `e2e/legal.spec.ts`：`从注册页打开协议`：在 `/register` 点击《用户协议》，新标签页打开 `/legal/terms`，显示版本号「2026-12-03」与正文，注册页已填写的内容保持不变；`正文含脚本时被移除`：`setLegal` 含脚本的正文，页面没有执行脚本（`window.__pwned` 未定义）、页面文本不含脚本内容、普通段落在；`协议内容无法加载`：`failAll("legalTerms", {network:true})` 后访问 `/legal/terms`，响应状态码为 503 且显示失败说明；320 px 宽度下表格在自己的容器内滚动，页面没有横向滚动条。
- [ ] **GREEN**：第一步先对照官方文档确定 `<HTTP_STATUS_MECHANISM>` 并记入 verification.md，再按它实现失败分支返回 503。`pnpm add sanitize-html` 与 `pnpm add -D @types/sanitize-html`（用途、许可证、体积见「Plan 阶段的决定」第 5 条，写入 verification.md）；`sanitizeLegalHtml` 用 `sanitize-html` 的 `allowedTags`、`allowedAttributes`、`allowedSchemes`、`transformTags: { h1: "h2" }`，并把 `nonTextTags` 在默认值上加 `title`，对完整文档先取 `<body>` 内容；页面标题 `h1` 由页面自己渲染，版本号以「版本 2026-12-03」显示；`.legal-body table` 用 `display:block; overflow-x:auto`；页面 metadata 含 `robots: { index: false }`；只引用令牌，不写死颜色。
- [ ] **Verify**：`<WEB_TEST_FILE_CMD> apps/web/src/features/account/legal apps/web/src/features/account/components/LegalDocument.test.tsx` 全部通过；`<E2E_SPEC_CMD> apps/web/e2e/legal.spec.ts` 通过；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web pnpm-lock.yaml && git commit -m "feat(account): add legal pages with html sanitizing"`

### Task 7: 受保护页引导、账号页与退出

- OpenSpec tasks: 4.1、4.3
- Proves: account / 受保护页面需要登录 / 未登录访问账号页、会话已被认证服务撤销、登录态页面不被共享缓存；account / 退出登录 / 退出成功、认证服务不可用时退出；account / 登录态保持与续期（拦截层一侧）；design.md D3、D5、D11
- Files:
  - Modify: `<NEXT_INTERCEPT_FILE>`（在 Task 3 的跨站校验之后加会话逻辑）
  - Create: `apps/web/src/lib/session/guard.ts`、`guard.test.ts`
  - Create: `apps/web/src/features/account/actions/logout.ts`、`logout.test.ts`
  - Create: `apps/web/src/features/account/components/LogoutButton.tsx`、`LogoutButton.test.tsx`
  - Create: `apps/web/src/app/account/page.tsx`、`page.test.tsx`；`apps/web/e2e/account.spec.ts`
- Interfaces:
  - Consumes: Task 2 的 `renewIfNeeded`、`createRecordingJar`、`CookieMutation`、`getSessionUser`、`clearSession`；Task 3 的 `originGate`；Task 4 的 `getNextCookieJar`、`getCallContext`、`rejectIfCrossSite`、`sanitizeNextPath`。
  - Produces：

```ts
// lib/session/guard.ts
export const PROTECTED_PATHS: readonly string[]; // ["/account"]
export function isProtectedPath(pathname: string): boolean; // 在路径段边界上前缀匹配："/account"、"/account/x" 为真，"/accountant" 为假
export type GuardResult =
  | { action: "continue"; mutations: CookieMutation[]; requestCookieHeader: string; sessionFlag?: "unavailable" }
  | { action: "redirect"; location: string; mutations: CookieMutation[] };
export function guardProtected(
  input: { pathname: string; search: string; cookieHeader: string; nowMs: number },
  deps: { api: AuthApi; ctx: CallContext; secure: boolean; coalesce: Coalescer },
): Promise<GuardResult>;
// renewIfNeeded 为 rejected 时返回 redirect，location 为 `/login?next=` + encodeURIComponent(pathname + search)；renewed 时 requestCookieHeader 是带新令牌的 Cookie 串；unavailable 时 continue 并带 sessionFlag
export const SESSION_FLAG_HEADER = "x-cx-session";
// features/account/actions/logout.ts
export function logoutAction(): Promise<void>; // 跨站兜底 → clearSession → redirect("/")，不调用认证服务
```

- [ ] **RED**：运行 `<WEB_TEST_FILE_CMD> apps/web/src/lib/session/guard.test.ts apps/web/src/features/account apps/web/src/app/account`，预期失败原因是模块不存在。
  - `guard.test.ts`（连替身）：`isProtectedPath` 四个例子；`受保护页面需要登录 / 未登录访问账号页`：没有 Cookie → `redirect`，`location` 为 `/login?next=%2Faccount`；`会话已被认证服务撤销`：`revokeAll()` 后带访问令牌已过期、刷新令牌有效的 Cookie → `redirect`；`访问令牌过期后无感续期`：→ `continue`，`mutations` 含新令牌，`requestCookieHeader` 含新访问令牌；`续期时网络失败不退出登录`：→ `continue` 且 `sessionFlag: "unavailable"`、`mutations` 为空。
  - `logout.test.ts`（`退出登录 / 退出成功`）：两个 Cookie 被删除、`redirect("/")`、`stub.requests` 为空；`认证服务不可用时退出`：替身 `close()` 后结果相同；**[Review Focus 4]** 删除 Cookie 时用与写入时相同的 `path`，浏览器端不残留；跨站时不删除 Cookie。
  - `LogoutButton.test.tsx`：文字「退出登录」，是表单里的按钮，可点区域不小于 24 × 24 CSS px（用令牌尺寸，测试断言类名或样式引用令牌）。
  - `page.test.tsx`：已登录 → 显示昵称与「退出登录」，`h1` 为「账号」；匿名 → `redirect("/login?next=%2Faccount")`；请求头带 `x-cx-session: unavailable` → 显示「服务暂时不可用，请稍后重试」；metadata 含 `robots: { index: false }`。
  - `e2e/account.spec.ts`（`stub` project）：`未登录访问账号页`：地址变为 `/login?next=%2Faccount`，页面显示「需要登录后才能访问该页面」、不含昵称，登录后地址为 `/account`；`会话已被认证服务撤销`：带 Cookie 但 `revokeAll()` 后访问 → 同样被引导；`登录态页面不被共享缓存`：已登录请求 `/account`，响应头 `Cache-Control` 含 `no-store`；已登录页面显示昵称「alice」与「退出登录」；`退出成功`：点击后地址为 `/`，再访问 `/account` 地址为 `/login?next=%2Faccount`；`认证服务不可用时退出`：替身 `failAll` 全部 `{network:true}` 后退出，结果相同。
- [ ] **GREEN**：`guardProtected` 用 `createRecordingJar(cookieHeader)` 调 `renewIfNeeded`，按结果组装 `GuardResult`；`<NEXT_INTERCEPT_FILE>` 先 `originGate`，再对 `isProtectedPath` 的请求调 `guardProtected`：先删掉请求里已有的 `x-cx-session` 头（防伪造），`redirect` 时 `NextResponse.redirect` 并应用 `mutations`，`continue` 时把 `requestCookieHeader` 与 `sessionFlag` 写进转发给页面的请求头、把 `mutations` 写进响应 Cookie，并给受保护路径的响应加 `Cache-Control: no-store`；转发新 Cookie 给页面的写法以官方文档为准（D3 风险条款）；`app/account/page.tsx` 设 `dynamic = "force-dynamic"`，用 `getSessionUser` 取用户，匿名时 `redirect("/login?next=%2Faccount")`，取不到后端时按 `<HTTP_STATUS_MECHANISM>` 返回 503；账号页只显示昵称与「退出登录」（D11）。
- [ ] **Verify**：`<WEB_TEST_FILE_CMD> apps/web/src/lib/session apps/web/src/features/account apps/web/src/app/account` 全部通过；`<E2E_SPEC_CMD> apps/web/e2e/account.spec.ts` 通过；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web && git commit -m "feat(account): add protected path guard, account page and logout"`

### Task 8: 页眉「账号」入口

- OpenSpec tasks: 4.2
- Proves: account / 账号入口与账号页 / 访客点击账号入口、已登录用户点击账号入口；design.md D4、D11
- Files:
  - Create: `apps/web/src/features/account/components/AccountEntry.tsx`、`AccountEntry.test.tsx`
  - Modify: `apps/web/src/features/account/index.ts`、`<SITE_HEADER_FILE>`、`apps/web/src/app/layout.tsx`（只在页眉还没挂载时改）
  - Create: `apps/web/e2e/header.spec.ts`
- Interfaces:
  - Consumes: Task 4 的 `features/account/index.ts`。
  - Produces：

```ts
// features/account/components/AccountEntry.tsx
export function AccountEntry(): JSX.Element; // 静态链接「账号」指向 /account；不读 Cookie、请求头，不用客户端脚本
```

- [ ] **RED**：运行 `<WEB_TEST_FILE_CMD> apps/web/src/features/account/components/AccountEntry.test.tsx`，预期失败原因是模块不存在。
  - `AccountEntry.test.tsx`：渲染出文字「账号」、`href` 为 `/account`、链接带下划线样式引用令牌；组件文件不含 `"use client"`，也不导入 `next/headers`（读源码断言）。
  - `e2e/header.spec.ts`：`访客点击账号入口`：首页点击页眉「账号」，地址变为 `/login?next=%2Faccount`；`已登录用户点击账号入口`：已登录用户点击后地址为 `/account`，页面显示昵称「alice」与「退出登录」按钮；点击目标不小于 24 × 24 CSS px。
- [ ] **GREEN**：实现 `AccountEntry` 并从 `features/account/index.ts` 导出；在 `<SITE_HEADER_FILE>` 里引用它。`chore-bootstrap-site` 已有页眉就只加入口；没有就创建最小页眉（站名 + 账号入口）并挂到 `app/layout.tsx`，完整导航仍归 `site-shell`（D11）。页眉与根布局不得读取 Cookie 或请求头，否则所有页面变成动态页。
- [ ] **Verify**：`<WEB_TEST_FILE_CMD> apps/web/src/features/account/components/AccountEntry.test.tsx` 通过；`<E2E_SPEC_CMD> apps/web/e2e/header.spec.ts` 通过；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web && git commit -m "feat(account): add header account entry"`

### Task 9: 跨切片的端到端与真实后端冒烟

- OpenSpec tasks: 5.1
- Proves: account / 认证服务异常时的表现 / 认证服务无响应时超时、公开页面不受影响；account / 登录态保持与续期 / 全部 4 个场景（端到端）；account / 凭据不外泄 / 页面脚本读不到令牌、地址栏不含凭据、会话 Cookie 的属性；account / 跨站写请求被拒绝 / 跨站登录请求、跨站退出请求；account / 账号入口与账号页 / 公开页面不随登录态变化；account / 认证请求来源限流 / 转发访客来源地址（端到端）
- Files:
  - Modify: `<PLAYWRIGHT_CONFIG>`（两个 project：`stub` 与 `smoke`，各自的站点 webServer 与环境变量）
  - Create: `apps/web/e2e/support/stub.ts`（启动与复位替身的 fixture）
  - Create: `apps/web/e2e/resilience.spec.ts`、`session.spec.ts`、`credentials.spec.ts`、`cross-site.spec.ts`、`public-pages.spec.ts`、`smoke-real-backend.spec.ts`
- Interfaces:
  - Consumes: Task 1 的 `startAuthStub`、`AuthStub`；Task 2 的 Cookie 名；`<COMPOSE_API_BASE_URL>`、`<MAIL_CATCHER_API>`。
  - Produces: 无新的运行时接口；`e2e/support/stub.ts` 导出 `test`（带 `stub` fixture 的 Playwright `test`）。
- [ ] **RED**：这个 Task 的产物是测试，用例先于修复写出，TDD 的例外与替代验证如下：先运行 `<E2E_SPEC_CMD> apps/web/e2e/resilience.spec.ts`（及其余新文件），预期首先失败于 fixture 与 project 尚未配置；配好后在前序 Task 的实现上跑一遍，凡失败的逐个归因，回到对应 Task 的代码修复并补一个回归单测；一开始就通过的用例，临时破坏对应行为（例如去掉 `HttpOnly`）确认它会失败，再还原，把这两次的命令与结果写进 verification.md。
  - `resilience.spec.ts`：`认证服务整体不可用`：`failAll` 全部操作 `{network:true}` 时打开首页，状态码 200，页面内容与替身正常时逐字相同；`认证服务无响应时超时`：`failAll("login", {delayMs:20000})`，点击「登录」后用 `performance.now()` 计时，15 到 17 秒之间出现「服务暂时不可用，请稍后重试」（测量条件：本地完整站点环境，Playwright 计时）。
  - `session.spec.ts`：用 `addCookies` 种入 `mintTokens` 的结果。`访问令牌过期后无感续期`（`accessSec: -60`）：访问 `/account` 显示昵称、地址仍是 `/account`；`续期时更换刷新令牌`：两次续期后 `stub.requests` 的 `refresh` body 依次是 R1、R2；`刷新令牌被拒绝`：`revokeAll()` 后访问 `/account` 地址变为 `/login?next=%2Faccount`，再访问一次仍被引导且 `stub.requests` 里没有新增 `refresh`；`续期时网络失败不退出登录`：`failAll("refresh", {network:true})` 时页面显示「服务暂时不可用，请稍后重试」、地址仍是 `/account`，清除故障后刷新页面显示昵称。
  - `credentials.spec.ts`：`页面脚本读不到令牌`：登录后在页面里读取 `document.cookie`、`localStorage`、`sessionStorage`，内容不含访问令牌与刷新令牌的任何连续 20 个字符；`会话 Cookie 的属性`：登录响应设置的两个 Cookie 都 `httpOnly`、`sameSite: "Lax"`；`地址栏不含凭据`：注册与登录全程出现过的所有页面地址都不含密码、验证码与令牌。
  - `cross-site.spec.ts`：`跨站登录请求`：带 `Origin: https://evil.example` 的 POST 得到 403、响应没有 `Set-Cookie`、`stub.requests` 为空；`跨站退出请求`：已登录时同样得到 403，随后访问 `/account` 仍显示昵称。
  - `public-pages.spec.ts`：`公开页面不随登录态变化`：分别以访客与已登录身份请求 `/`，两次响应正文逐字相同，都没有 `Set-Cookie`，`Cache-Control` 都不含 `private` 与 `no-store`。
  - `smoke-real-backend.spec.ts`（`smoke` project）：连 `<COMPOSE_API_BASE_URL>`：发送验证码，从 `<MAIL_CATCHER_API>` 取出邮件里的 6 位验证码，注册后访问 `/account` 显示昵称，退出，再登录，再访问 `/account`；用完的邮箱用随机地址，测试自己创建数据。
- [ ] **GREEN**：在 `<PLAYWRIGHT_CONFIG>` 加 project `stub`（站点端口 3101，替身端口 4101，环境变量 `AUTH_API_BASE_URL` 指向替身、`SITE_ORIGIN=http://localhost:3101`、`TRUSTED_PROXY_HOPS=1`）与 `smoke`（站点端口 3102，`AUTH_API_BASE_URL=<COMPOSE_API_BASE_URL>`、`SITE_ORIGIN=http://localhost:3102`）；`support/stub.ts` 在 worker 级别启动替身，每个用例前 `reset()`。这个 Task 只补配置与用例，缺陷在对应的前序 Task 里修，修完补一个回归用例。
- [ ] **Verify**：`<E2E_SPEC_CMD> apps/web/e2e/resilience.spec.ts`、`session.spec.ts`、`credentials.spec.ts`、`cross-site.spec.ts`、`public-pages.spec.ts` 在 `stub` project 通过；`smoke-real-backend.spec.ts` 在 `smoke` project 通过；`make e2e` 退出码 0；`make test` 退出码 0。
- [ ] **Commit**：`git add apps/web/e2e <PLAYWRIGHT_CONFIG> && git commit -m "test(account): add cross-slice e2e and real backend smoke"`

### Task 10: 可访问性、响应式、键盘与设计走查

- OpenSpec tasks: 5.2
- Proves: account / 邮箱密码登录、邮箱验证码注册并自动登录（通用验收：docs/baseline/design.md §7、§8、§10）；design.md D13
- Files:
  - Create: `apps/web/e2e/a11y.spec.ts`、`responsive.spec.ts`、`keyboard.spec.ts`
  - Modify: `openspec/changes/add-account-registration-login/verification.md`（不存在时按 sdd-standard §3.6 创建，写入「Implementation Evidence」）
- Interfaces:
  - Consumes: Task 4、5、7 的页面；`@axe-core/playwright`（`chore-bootstrap-site` 应已提供，没有就按 arch.md §7 加入：用途是端到端无障碍检查，MPL-2.0，解包 48 901 字节，2026-12-14 查到 4.14.1，版本以 pnpm-lock 为准）。
  - Produces: 无新的运行时接口。
- [ ] **RED**：这个 Task 的产物是检查用例，TDD 的例外与替代验证同 Task 9：先运行 `<E2E_SPEC_CMD> apps/web/e2e/a11y.spec.ts`（及其余新文件），预期失败原因是文件不存在；写好后在前序 Task 的页面上跑，有违规的用例按预期失败，回到对应组件修复；一开始就通过的用例，临时制造一处违规（例如去掉某个输入框的 `label`）确认它会失败，再还原，并把结果写进 verification.md。
  - `a11y.spec.ts`：对 `/login`、`/register`、`/account`（已登录）各跑一次 axe，`serious` 与 `critical` 的违规数为 0；`<html lang="zh-CN">`；每页恰好一个 `h1`。
  - `responsive.spec.ts`：视口宽度 320 px，三个页面 `document.documentElement.scrollWidth <= clientWidth`；`/legal/terms` 同样没有横向滚动条（表格在自己的容器内滚动）。
  - `keyboard.spec.ts`：只用键盘（`Tab`、`Space`、`Enter`）完成注册（邮箱、验证码、密码、勾选协议、提交）与登录；焦点环始终可见（聚焦元素的计算样式里 `outline-style` 不为 `none`）；`prefers-reduced-motion: reduce` 时没有过渡动画（`transition-duration` 为 0）。
- [ ] **GREEN**：只修让用例通过所需的最小改动，落在对应的组件与令牌引用上；不新增颜色，不写死色值、字号、间距。
- [ ] **Verify**：`<E2E_SPEC_CMD> apps/web/e2e/a11y.spec.ts`、`responsive.spec.ts`、`keyboard.spec.ts` 通过；`make e2e` 无 serious 与 critical 问题；`make check` 退出码 0（类型检查、lint、测试、构建、接口契约一致性）；把 docs/baseline/design.md §10 的 15 项清单逐项核对并勾选，命令、输出摘要、commit SHA 一并写入 verification.md 的「Implementation Evidence」（放大到 200% 字号与图片 `alt` 两项，没有可自动化的用例，用人工检查并写明做法与结果，本 change 没有图片则写「不适用」）。
- [ ] **Commit**：`git add apps/web openspec/changes/add-account-registration-login/verification.md && git commit -m "test(account): add a11y, responsive and keyboard checks"`

## Review Focus

spec 没有写到、但真人使用时最可能碰到的五类输入或失败，按可能性排序；每一条的测试已加进拥有该代码的 Task（上面标了 `[Review Focus n]`）：

1. 带特殊字符或首尾空格的密码（`&`、`%`、空格）：用户期望原样提交、登录得上；不 trim、不二次编码。测试在 Task 4 `login.test.ts`。
2. 慢网络下连点「登录」或「注册并登录」：用户期望只提交一次，不会重复请求或重复注册；按钮不置灰，靠提交中忽略重复点击。测试在 Task 4 `LoginForm.test.tsx` 与 Task 5 `RegisterForm.test.tsx`。
3. 后端前面的网关返回非 JSON 的错误页（502、504 的 HTML 或空体）：用户期望看到「服务暂时不可用，请稍后重试」，而不是白屏或乱码。测试在 Task 1 `errors.test.ts`。
4. 被篡改、不可解析或已过期的 Cookie 值，以及退出时删除不干净：用户期望被当成未登录，不报 500，退出后不残留。测试在 Task 2 `cookies.test.ts`、`resolve.test.ts` 与 Task 7 `logout.test.ts`。
5. 带 `next` 的登录页点到注册页（或反过来）：用户期望注册、登录成功后仍回到最初要去的页面，`next` 在两页之间不丢。测试在 Task 5 `RegisterForm.test.tsx`。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 用生成的接口客户端实现认证调用封装、错误归一与 15 秒超时，整理认证服务替身 | Task 1 |
| 1.2 实现会话：Cookie、续期、登录态判定 | Task 2 |
| 1.3 实现站点侧防护：Origin 校验、转发访客来源地址、结构化日志与脱敏 | Task 3 |
| 2.1 实现 /login 页与登录动作 | Task 4 |
| 2.2 实现 `next` 校验与登录、注册后的去向 | Task 4 |
| 3.1 实现 /register 页与注册动作 | Task 5 |
| 3.2 实现协议勾选拦截与注册后记录协议版本 | Task 5 |
| 3.3 实现 /legal/terms 与 /legal/privacy，引入 HTML 消毒库 | Task 6 |
| 4.1 实现需要登录的路径拦截与 /account 页 | Task 7 |
| 4.2 实现页眉「账号」入口 | Task 8 |
| 4.3 实现「退出登录」动作与按钮 | Task 7 |
| 5.1 补齐跨切片的端到端检查，加真实后端冒烟用例 | Task 9 |
| 5.2 运行三个页面的 axe、320 px 宽度、键盘流程与设计走查 | Task 10 |
