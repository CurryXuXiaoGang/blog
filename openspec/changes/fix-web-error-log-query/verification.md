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
