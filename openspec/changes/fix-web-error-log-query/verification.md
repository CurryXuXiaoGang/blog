# Verification: fix-web-error-log-query

## Implementation Evidence

时间：2026-12-29 03:35（本机时间）；代码 commit `0cae47e`（之后只改本目录文档）。

### 修复前复现

`apps/web` 生产构建（standalone），后端端口无人监听，`curl 'http://localhost:3917/api/v1/posts?probe=SECRETQ'`（回 500），日志：
`Failed to proxy http://127.0.0.1:8000/api/v1/posts?probe=SECRETQ Error: connect ECONNREFUSED 127.0.0.1:8000`

### 主控会话在 `0cae47e` 上运行（排队锁 `/tmp/curryxu-full-check.lock`）

`make check && make e2e && scripts/check-web-image.sh curryxu-web:local`，退出码 0：
- pytest 375 passed；Vitest 21 files / 183 tests passed；部署脚本用例 通过 123 / 失败 0
- `make e2e`：140 passed，4 skipped
- 镜像检查（真实站点镜像 + 后端容器，先 `docker stop` 后端再请求）：
  `通过 ⑥转发 站点日志不记请求地址的查询串 / 后端连不上时访问带查询串的接口地址`、`… / 后端连不上时访问图片优化端点`，其余项通过

### RED → GREEN（实现子 Agent 记录，非本会话复跑）

单元测试先因模块不存在失败；镜像检查新用例在未修复镜像上失败（日志含 `q91marker`）；Next `Log.error` 前缀用例先失败；图片端点用例先失败（日志含 `q91image`）。

### 评审

- 任务评审：发现 `Failed to handle request for` 过滤因 `⨯ ` 前缀从不生效、测试照错误形状写（2 项 Critical）→ `93ef255` 修复。
- 全分支终审（含上述复审）：三项已解决；另发现 `/_next/image` 在后端停掉时记下 `url` 参数（Important）→ `0cae47e`（design D6）；复审通过。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 后端连不上时访问带查询串的接口地址 | `strip-query.test.ts`、`instrumentation.test.ts`、`check-web-image.sh` ⑥ |
| 查询串里含多个问号与编码字符 | `strip-query.test.ts`、`check-web-image.sh` ⑥ |

### 基线自检

绿灯 `make check` 通过（含 lint、类型检查、构建）；无新依赖；TypeScript 无 `any`；`next.config.ts` 的转发与响应头不变，只加 `images.unoptimized`。

## OpenSpec Verify

### 第 1 次

时间：2026-12-29；commit `3790312`；新上下文：是（独立子 Agent 调用 `/openspec-verify-change`，未继承实施会话的对话）。

该子 Agent 自己运行：`openspec validate --strict` 通过；`make check` 退出 0（部署脚本 123/0）；Vitest 183 passed；`check-web-image.sh` 退出 0；对照实验（把钩子换成空实现后，日志立刻出现查询串标记）；后端停掉与异常两类探测共二十余种请求，日志无查询串与正文标记（`%3F` 写法属于路径，design 已接受）。没有跑 e2e。

- CRITICAL：无。
- WARNING：无。
- S1 非法响应的错误对象带 `rawPacket`：已写进 design D3 并接受。
- S2 proposal 没写图片端点的变化：已补 What Changes 与 Impact。
- S3 分支落后于 `main`（PR #9）：归档前并入并重跑全量检查与 e2e，见下方「并入 main 之后」。

### 并入 main 之后

commit `a15f075`（并入 `origin/main` 的 `9567aea`，PR #9，无冲突）。`make check && make e2e && scripts/check-web-image.sh`，退出码 0：pytest 375 passed；Vitest 183 passed；部署脚本 123/0；e2e 149 passed、4 skipped；镜像检查两条新用例「通过」。
第一次跑时 `deploy/tests/assert_queries.py` 里 `deploy/infra.sh`（假 `aws`）超过 60 秒超时，退出码 2；当时本机 8 核负载约 56，本分支与 `main` 的新提交都没有改 `deploy/`；原样重跑通过。

## Baseline Compliance

verify 在 `3790312` 上核对；`docs/baseline/` 与 sdd-standard 自 `d9d7053` 起无变化。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 | `make check` 退出 0 | 符合 |
| arch.md §3 目录与接口约定 | 纯函数在 `lib/logging/`，钩子在 `src/instrumentation.ts`；`rewrites` 与响应头未改，契约检查通过 | 符合 |
| arch.md §4 编码与日志 | 无 `any`，`tsc`、ESLint、Prettier 通过；仓库日志模块未改，Next 的两句仍是纯文本（原有状态） | 符合 |
| arch.md §5 测试分层与可追溯 | 测试名含 Requirement 名 | 符合 |
| arch.md §7、§8 | 无新依赖、迁移、基础设施改动；差异无密钥与个人邮箱 | 符合 |
| arch.md §9、§10 | 工具链配置未改；Impact 已按 S2 补齐 | 符合 |
| docs/baseline/design.md | 无界面改动 | 不适用 |

## Human Acceptance

- owner 手机验收：**未做**。
- owner 代码人工审阅：**未做**。
- G1、G2 与合并的批准来源：owner 2026-12-28 授权（次日早上班前有效，协调者在任务指令中转达，记在待办 91），条件是没有泄漏密钥、密码等。不是 owner 逐项看过后的答复。
