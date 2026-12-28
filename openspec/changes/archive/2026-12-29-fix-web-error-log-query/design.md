# Design

## Context

`/api/v1/*` 与 `/api/readyz` 由 Next 的 `rewrites` 转发给后端。转发失败时 Next 16.5.2（`router-utils/proxy-request.js`）执行 ``console.error(`Failed to proxy ${target}`, err)``，`target` 含完整查询串；本仓库的日志模块不经手这一行。2026-12-28 本机实测复现（生产构建，后端端口无人监听）。同版本的 `lib/start-server.js` 还有 ``Failed to handle request for ${req.url}``，同样带查询串。见待办 91、`add-post-reading` design D26。

## Goals / Non-Goals

**Goals:** 这两句日志从第一个 `?` 起截掉；其他日志原样。

**Non-Goals:** 不改转发、响应、后端日志；不做通用日志过滤。

## Decisions

G1 批准来源：owner 2026-12-28 授权（次日早上班前有效，由协调者在任务指令中转达，记在待办 91）：需要 owner 批准规划或合并的关口按该授权处理。owner 本人没有逐个阅读这些产物。

- **D1 在 Next 的启动钩子 `src/instrumentation.ts` 里包一层 `console.error`** —— 备选：(a) 用自写的路由处理器替换 `rewrites`；(b) Dockerfile 里 `node --require` 预加载脚本；(c) 只靠日志侧过滤 —— 理由：Next 没有配置项控制这句日志；(a) 改变请求头、流式正文与超时行为，范围大；(b) 只在镜像里生效，本机与 e2e 走不到；(c) 查询串仍然写进 CloudWatch。D26 当时认为改写全局 console 风险大于收益，本次按任务要求处理，并用 D2 把影响限定在两句日志 —— 来源：Agent 自定 —— 依据：arch.md §4 日志。
- **D2 只处理含 `Failed to proxy ` 或 `Failed to handle request for ` 的字符串参数，从该标记之后的第一个 `?` 起整段截掉** —— 备选：用正则清洗所有日志参数里的网址 —— 理由：这两句的参数就是「固定文字 + 地址」，截断没有歧义；不能按开头匹配，因为 Next 的 `Log.error` 把图标前缀（开颜色时还有 ANSI 码）和消息拼成一个字符串（任务评审实测发现，2026-12-29）；通用清洗会误伤堆栈与其他信息 —— 来源：Agent 自定。
- **D3 不处理错误对象参数** —— 备选：递归清洗 —— 理由：实测连接失败、连接被重置、响应不合法与超时的错误对象只含地址、端口、错误码与堆栈（终审，2026-12-29）；例外是后端回不合法的 HTTP 响应时错误对象带 `rawPacket`（响应开头字节的十六进制），后端若在其中回显地址就会带出，本站后端（Uvicorn）不会，后端停掉时走不到，接受（verify S1） —— 来源：Agent 自定。
- **D4 回归靠单元测试加镜像检查** —— 备选：只做单元测试 —— 理由：Next 升级改了日志措辞时单元测试不会失败；`scripts/check-web-image.sh` 第 ⑥ 项本来就停掉后端，在那里查容器日志能发现 —— 来源：Agent 自定 —— 依据：arch.md §5。
- **D5 在协调者给的 Orca worktree 里开 `feature/fix-web-error-log-query`** —— 备选：`new-change.sh` 建 `.worktrees/` —— 理由：会话启动目录就是这个独立 worktree —— 来源：Agent 自定 —— 依据：CLAUDE.md 硬性规则 4、12（目录不在 `.worktrees/` 下，分支命名一致）。
- **D6 关掉没人用的图片优化端点（`next.config.ts` 设 `images.unoptimized: true`，`/_next/image` 回 404）** —— 备选：(a) 扩大过滤到图片优化器的日志；(b) 收窄规格、记为例外 —— 理由：终审实测，后端停掉时直接请求 `/_next/image?url=…` 会把 `url` 参数里的内容记进日志；它的地址是单独的参数，不含 `?`，过滤不了；站点源码不用 `next/image`，关掉端点最小 —— 来源：Agent 自定 —— 依据：arch.md §4 日志、§7。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | 合并前全量运行 | 否 |
| arch.md §3 前端目录 | 逻辑放 `lib/logging/`，钩子放 Next 约定的 `src/instrumentation.ts` | 否 |
| arch.md §4 日志（结构化 JSON、脱敏） | 本仓库日志模块不变；Next 自带的这两句仍是纯文本，只减内容 | 否（纯文本是原有状态） |
| arch.md §4 TypeScript strict、禁 `any` | 参数类型用 `unknown` | 否 |
| arch.md §5 测试分层与可追溯 | 见 Test Strategy，测试名含 Requirement 名 | 否 |
| arch.md §9、§10 | 不新增目录与依赖；Impact 见 proposal | 否 |
| docs/baseline/design.md | 不涉及界面 | 不适用 |
| prod.md §8 AC-1 至 AC-6 | 不展示内容、不涉及登录、成本与个人数据 | 不适用 |

## Risks / Trade-offs

- [Next 升级后换措辞或换输出方式，过滤静默失效] → 镜像检查停掉后端查容器日志，`make check` 失败。
- [路径本身写在问号前（含编码成 `%3F` 的字符），照旧记录] → 公开接口路径只含 slug，接受。
- [Next 内部路由循环时的报错带完整地址（`router-server.js`），只读到代码、没有触发过] → 不是后端连不上的路径，接受。
- [发布前已写入 CloudWatch 的旧日志不处理] → 按保留期过期。

## Migration Plan

无。回滚用 `deploy/rollback.sh <上一标签>`。

## Test Strategy

| Scenario | 测试层 | 证明方式 |
|---|---|---|
| 后端连不上时访问带查询串的接口地址 | 前端单元 + 产物检查 | `strip-query.test.ts`、`instrumentation.test.ts`；`check-web-image.sh` 第 ⑥ 项停掉后端后查 `docker logs` |
| 查询串里含多个问号与编码字符 | 前端单元 + 产物检查 | 同上 |

D6 由 `next-config.test.ts` 与 `check-web-image.sh`（`/_next/image` 回 404、日志无标记）证明。

## Open Questions

无。
