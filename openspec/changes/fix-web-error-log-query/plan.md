# 站点错误日志不记查询串 Implementation Plan

Spec: openspec/changes/fix-web-error-log-query/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** Next 自带的两句错误日志不再含请求地址的查询串。

**Architecture:** 纯函数处理单个日志参数；Next 启动钩子 `register()` 用它包一层 `console.error`。镜像检查在停掉后端后查容器日志。

## Global Constraints

- arch.md §4：「`strict` 打开；禁止 `any`（确需时用 `unknown` 加收窄，或写明理由）。」「注释只写「为什么」，不解释「是什么」。」
- arch.md §5：「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称。」
- arch.md §2：绿灯 = `make check`。跑全量检查与构建镜像须排队：`lockf -k -t 3600 /tmp/curryxu-full-check.lock <命令>`。
- sdd-standard §4：先写失败测试并确认按预期失败，再写最小实现。
- 不加依赖，不改 `next.config.ts` 的转发。
- design D6（终审后加）：`next.config.ts` 设 `images.unoptimized: true`；`next-config.test.ts` 与镜像检查各加一条。

## Tasks

### Task 1: 截掉两句 Next 错误日志里的查询串
- OpenSpec tasks: 1.1、1.2
- Proves: site-deployment / 站点日志不记请求地址的查询串 / 后端连不上时访问带查询串的接口地址、查询串里含多个问号与编码字符
- Files:
  - Create: `apps/web/src/lib/logging/strip-query.ts`、`apps/web/src/lib/logging/strip-query.test.ts`
  - Create: `apps/web/src/instrumentation.ts`、`apps/web/src/instrumentation.test.ts`
  - Modify: `scripts/check-web-image.sh`（第 ⑥ 项末尾「后端连不上时」之后、删除容器之前；头部注释 ⑥ 补一句）
- Interfaces:
  - `stripQuery(arg: unknown): unknown`：仅当 `arg` 是含 `Failed to proxy ` 或 `Failed to handle request for ` 的字符串时，返回该标记之后第一个 `?` 之前的部分（Next 的 `Log.error` 会在消息前拼上 `⨯ ` 前缀）；没有 `?` 或其他任何值原样返回。
  - `register(): void`：`instrumentation.ts` 的导出，把 `console.error` 换成「逐个参数过 `stripQuery` 后调原函数」。
- RED:
  - `strip-query.test.ts`（`// @vitest-environment node`，describe 名含「站点日志不记请求地址的查询串」）：
    - `Failed to proxy http://127.0.0.1:8000/api/v1/posts?probe=q91marker` → `Failed to proxy http://127.0.0.1:8000/api/v1/posts`
    - `Failed to handle request for /a?x=1` → `Failed to handle request for /a`
    - `Failed to proxy http://127.0.0.1:8000/api/v1/posts?a=q91marker?b=%E4%B8%AD&c=q91tail` → `Failed to proxy http://127.0.0.1:8000/api/v1/posts`
    - 不变：`Failed to proxy http://127.0.0.1:8000/api/readyz`、`读取失败?x=1`、一个 `Error` 对象（同一引用）、`undefined`
  - `instrumentation.test.ts`：spy 住 `console.error` 后调 `register()`，再 经 Next 自己的 `build/output/log` 的 `error()` 打 `Failed to handle request for /a?x=q91marker`，断言原函数收到的字符串在 `/a` 处结束；测试后还原 `console.error`。
  - `check-web-image.sh`：用例名 `⑥转发 站点日志不记请求地址的查询串 / 后端连不上时访问带查询串的接口地址`。后端已停时请求 `/api/v1/posts?probe=q91marker`、`/api/readyz?probe=q91marker`、`/api/v1/posts?a=q91marker?b=%E4%B8%AD&c=q91tail`，再取 `docker logs "$PROXY_CTR"`（含 stderr）。通过条件：有 `Failed to proxy http://127.0.0.1:8000/api/v1/posts`、`http://127.0.0.1:8000/readyz`（至少 2 行，`/api/readyz` 被改写成它）与 `ECONNREFUSED`（或实际的连接错误码），且没有 `q91marker`、`q91tail`。
  - 预期失败：单元测试因模块不存在而失败；镜像检查（用未修复代码构建的镜像）新用例「失败」，原因是日志含 `q91marker`。
- GREEN: 按 Interfaces 实现两个文件。
- Verify:
  - `pnpm --dir apps/web exec vitest run src/lib/logging/strip-query.test.ts src/instrumentation.test.ts` → 全部通过
  - `lockf -k -t 3600 /tmp/curryxu-full-check.lock sh -c 'docker build -t curryxu-web:local apps/web && scripts/check-web-image.sh'` → 全部「通过」
  - `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` → 退出 0
- Commit: `fix: keep query strings out of the site's error logs`

## Review Focus

1. 生产 standalone 服务里 `register()` 必须在第一个请求前生效 —— 由 Task 1 的镜像检查证明。
2. 原函数的其他调用（仓库日志、堆栈）不受影响 —— 由 Task 1 的「不变」用例证明。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 1 |
