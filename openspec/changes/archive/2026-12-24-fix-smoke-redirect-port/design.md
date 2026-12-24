# Design

## Context

动机见 proposal.md。线上事实（2026-12-24，GitHub Actions 发布 run 51489218890，由协调者提供，本 change 不对 AWS 做任何调用）：

- 发布步骤成功；冒烟检查的 `healthz`、`home`、`hsts`、`account-redirect`、`login-page`、`register-page` 都通过，只有 `http-redirect` 失败：「Location 不符（期望 `https://blog.curryxu.com/login?next=%2Faccount`，实际 `https://blog.curryxu.com:443/login?next=%2Faccount`）」。
- 原因：HTTP 到 HTTPS 的 301 由共用的「我的秘书」ALB 的 80 监听器完成，它的重定向动作把端口 443 显式写进了 `Location`。两个地址按 RFC 3986 的按协议规范化是同一个地址，浏览器行为正常。
- 现状：`deploy/smoke.sh` 的 `http-redirect` 检查（第 74 至 93 行）把 `Location` 与 `${BASE_URL}/login?next=%2Faccount` 做字符串全等比较。
- 约束：共用 ALB 属于「我的秘书」，本 change 不改它。

## Goals / Non-Goals

**Goals:**
- `http-redirect` 比较 `Location` 时，把 https 的默认端口 443 视为等价，其余部分仍须完全一致。
- 用离线测试钉住两个方向：带 `:443` 通过；端口、主机、路径、查询、协议任一不同仍失败。

**Non-Goals:**
- 不改 `account-redirect`、`healthz`、`home`、`hsts`、`login-page`、`register-page` 等其他检查，不放宽状态码要求（仍须 301）。
- 不改 CloudFormation 模板、不改「我的秘书」的 ALB、不改 `deploy/tests/fakes/curl`。

## Decisions

G1（2026-12-24）：owner 在 Orca item「博客上线前准备」上批准了做法（原话：「冒烟检查改成带不带 :443 都算通过，开一个小 fix- change，可以吗? → 可以」），并同意这次修复的 G1，协调者据此指示规划写完直接提交批准并实施。D2 至 D6 是规划时 Agent 自定的实现细节，owner 批准时尚未逐条阅读，仍标「Agent 自定」，留给 verify 阶段与 owner 复核，其中 D5（同时放宽主规格里「明文请求被重定向」场景的措辞）请重点复核。没有偏离基线。verify 阶段（2026-12-24）已复核 D2 至 D6，CRITICAL 0、WARNING 0；owner 2026-12-24 批准本修复，D2 至 D6 的来源已据此标注为「Agent 自定，owner 2026-12-24 批准本修复」。

- **D1 在 `deploy/smoke.sh` 的 `http-redirect` 检查里，先对实际 `Location` 做「去掉 https 默认端口 443」的规范化，再与期望地址做字符串全等比较；期望地址不动** —— 备选：(a) 改共用 ALB 的重定向动作，不写端口；(b) 把期望值扩成带与不带 `:443` 两个候选做白名单；(c) 用正则放宽整段比较；(d) 对期望地址与实际 `Location` 两侧都规范化 —— 理由：(a) 超出本 change 的权限，ALB 属于「我的秘书」；(b) 要拼出第二个候选，多一份可能写错的字面量；(c) 容易顺手放过别的差异，不符合「其余部分必须完全一致」；(d) 基础地址带端口时 `account-redirect` 本来就必然失败（它禁止端口，既有行为），没有任何场景用得到期望侧的规范化，多出来的代码也没有测试能证明 —— 来源：人确认（owner 2026-12-24，「带不带 :443 都算通过」；做法由协调者任务指令给出） —— 依据：arch.md §1 基础设施即代码（脚本放 `deploy/`）。
- **D2 规范化只作用于以 `https://` 开头的地址，并且只去掉主机后紧跟的、恰为 `:443` 的端口；`:8443`、`:4430`、`http://…:443`、用户信息或路径与查询里出现的 `:443` 一律不动** —— 备选：任意端口都忽略 —— 理由：「其余部分必须完全一致」；只有 https 的默认端口才等价，`http://host:443` 是另一个协议加一个非默认端口 —— 来源：Agent 自定，owner 2026-12-24 批准本修复（把任务指令「其余部分必须完全一致」落成具体规则） —— 依据：arch.md §7 全程 HTTPS。
- **D3 规范化写成 `smoke.sh` 里的一个小函数 `_strip_https_default_port`，只被 `http-redirect` 使用；用 bash 参数展开实现，兼容 bash 3.2** —— 备选：内联在检查里；用 `sed` 或 `awk` —— 理由：函数名说明意图，便于单独理解；参数展开避免新增外部进程与转义问题；`make check` 的 shellcheck（若已安装）能直接检查；本机 macOS 自带 bash 3.2 —— 来源：Agent 自定，owner 2026-12-24 批准本修复 —— 依据：arch.md §2 `deploy-check`（shellcheck 有则运行）、`deploy/tests/run.sh` 头部「bash 3.2 兼容」的既有约定。
- **D4 失败信息保持原样：「Location 不符（期望 …，实际 …）」，仍显示未规范化的原始值** —— 备选：显示规范化后的值 —— 理由：排错时要看到服务器实际返回了什么；既有输出格式不变，已有依赖它的人与测试不受影响 —— 来源：Agent 自定，owner 2026-12-24 批准本修复 —— 依据：arch.md §8 可观测性。
- **D5 同时 MODIFIED 主规格里「站点经 HTTPS 在公开域名提供服务」的「明文请求被重定向」场景，写明 `:443` 写不写都符合** —— 备选：只改「发布后自动冒烟检查」需求，保留原场景的「`Location` 等于 …」—— 理由：线上共用 ALB 返回的就是带 `:443` 的地址，原场景的字面「等于」与线上事实不符；冒烟检查的 `http-redirect` 正是用来证明这个场景的，两处不一致会让场景与证明它的测试对不上。这是对站点行为需求的措辞放宽（语义等价），不是新行为；如果评审认为超出本次范围，删掉 spec.md 里的这一个 MODIFIED 块即可，不影响其余部分 —— 来源：Agent 自定，owner 2026-12-24 批准本修复（verify 已重点复核，结论保留，见 verification.md） —— 依据：sdd-standard §4 可追溯（每个 Scenario 至少一个自动化测试证明）。
- **D6 `deploy/README.md` 只改「冒烟检查」表里 `http-redirect` 那一行，写明 `:443` 视为等价；其余章节不动** —— 备选：同时改第 262 行的手工验收清单 —— 理由：第 262 行写的是「`Location` 指向 `https://blog.curryxu.com/`」，已经没有字面全等的要求；README 内容被 `deploy/tests/run.sh` 的用例 49、50、52 逐条钉住，改动越少越安全 —— 来源：Agent 自定，owner 2026-12-24 批准本修复 —— 依据：sdd-standard §2 单一目的。
- **D7 由派发的单个 worker 按 plan 的 Task 顺序亲自实施，不开子 Agent** —— 备选：按 sdd-standard §6 第 5 条用 superpowers:subagent-driven-development —— 理由：协调者的任务指令要求「no subagents or helper workers」；RED → GREEN 与证据要求不变，plan.md 头部保留 Execution 行并注明这一例外 —— 来源：人确认（协调者任务指令 2026-12-24） —— 依据：sdd-standard §4 TDD 与证据。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §1 基础设施即代码（CloudFormation + bash，脚本放 `deploy/`，幂等） | 只改 `deploy/smoke.sh` 的比较与 `deploy/tests/run.sh`、`deploy/README.md`；smoke 是只读检查，天然幂等 | 否 |
| arch.md §2 绿灯 = `make check` | 在最终树上跑，证据写入 verification.md | 否 |
| arch.md §2「测试不得访问真实的 AWS 资源、外部服务与 AI」 | 只用 `deploy/tests/fakes/curl` 的离线响应文件，不调用 AWS，也不访问真实站点 | 否 |
| arch.md §4 注释只写「为什么」 | 新增函数的注释只写为什么要把 `:443` 视为等价 | 否 |
| arch.md §5 测试分层与可追溯 | 见 Test Strategy，测试名含 Requirement 与 Scenario 名 | 否 |
| arch.md §7 全程 HTTPS | 仍要求 301 且 `Location` 是 https；`http://…:443` 判失败 | 否 |
| arch.md §8 可观测性 | 失败信息仍显示实际 `Location`（D4） | 否 |
| arch.md §9 工具链排除目录 | 不新增目录与工具 | 否 |
| arch.md §10 影响清单追加项 | 见 proposal.md Impact：无迁移、无接口契约、无基础设施与权限变化、无成本与依赖变化 | 否 |
| docs/baseline/design.md | 不涉及界面 | 不适用 |
| prod.md §8 AC-1 至 AC-6 | 不展示内容、不涉及登录、外部服务、成本与个人数据，不是列表页 | 不适用 |

## Risks / Trade-offs

- [线上返回的 `Location` 究竟是否就是带 `:443` 的形式，本 change 只能依据 run 51489218890 的日志，不能再去核对] → 两种写法都通过，所以即使共用 ALB 将来改成不带端口也不受影响；owner 决定重新发布后，看冒烟 7/7 通过（Workflow follow-up）。
- [规范化写错会放宽到别的端口] → D2 把规则收窄到「`https://` 开头、主机后紧跟恰为 `:443`」，测试覆盖 `:8443`、主机、路径、查询、协议五类反例。
- [D5 改动了站点行为需求的措辞] → 语义等价、可单独删除，已在 D5 标明请评审复核。

## Migration Plan

无。不涉及对外接口、数据格式与 URL；回滚就是还原 `deploy/smoke.sh`。

## Test Strategy

| Scenario | 测试层 | 证明方式 |
|---|---|---|
| 发布后自动冒烟检查 / 明文重定向的地址带默认端口 443 时仍通过 | 产物检查（脚本测试，随 `make check` 的 `deploy-check` 运行） | `deploy/tests/run.sh` 新增用例 42a：fake curl 返回 301 与带 `:443` 的 `Location`，断言退出码 0、7 项「通过」、含 `通过 http-redirect` |
| 发布后自动冒烟检查 / 明文重定向的地址与期望不一致时失败 | 同上 | 用例 42b：依次设 `:8443`、主机不同、路径不同、查询不同、`http://…:443` 五种 `Location`，外加带 `:443` 但路径不同、路径或查询里含 `:443`、`Location` 为空三种护栏，每种断言退出码非 0、含 `失败 http-redirect` 与实际值、其余 6 项「通过」 |
| 站点经 HTTPS 在公开域名提供服务 / 明文请求被重定向 | 同上 | 用例 36（不带 `:443`，既有）与用例 42a（带 `:443`）共同证明两种写法都符合；上线后的人工证明见 README 验收清单第 262 行 |
| 发布后自动冒烟检查 / 全部检查通过、某项检查失败、域名尚未解析时重试 | 同上（既有用例 36、37、38） | 不改动，在最终树上必须仍然通过 |

## Open Questions

无。
