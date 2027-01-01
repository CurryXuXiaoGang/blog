# Design

## Context

见 proposal.md。pytest 9.2.0 的 faulthandler 超时覆盖一条测试的 setup、调用和 teardown；超时强退用 `_exit`，被捕获的输出全部丢失。异步测试卡住时，主线程堆栈里只有事件循环。

实测（本机 8 核，负载 3–7）：后端 2195 条共 441 秒，单条最长 7.5 秒，首个集成测试启动数据库 6.8 秒；最慢的 7 个文件用后台优先级（只跑在节能核上）重跑，单条最长 18 秒。GitHub 作业最长：make-check 662 秒、e2e 1331 秒、发布 check 579 秒、release 501 秒、security 30 秒、sdd-check 13 秒、smoke 10 秒。

## Goals / Non-Goals

**Goals:** 卡住的测试按时停下、名字可见、退出码非 0；作业有上限；两边 check 机器相同。

**Non-Goals:** 不拦「很多条测试都很慢」（由作业时限兜底）；不改测试内容。

## Decisions

- **D1 超时 300 秒** —— 备选：150 秒 —— 本机单条最长 7.5 秒、压到节能核上 18 秒，但负载更高时更慢，首次拉镜像也算在第一条里；误停的代价高于多等 2.5 分钟 —— Agent 自定 —— arch.md §5。
- **D2 用改名的旁路线程带出测试名** —— 备选：`-v`（日志多两千多行）；超时前由 Python 打印（正则类卡住时 GIL 不放，打不出）—— `tests/conftest.py` 里每条测试起一个线程，函数名换成测试 id，faulthandler 打印所有线程时一定带出；非 ASCII 字符显示为 `\u` 转义 —— Agent 自定。
- **D3 另打一行可读的中文名** —— 备选：只有转义名 —— 同一线程等到时限的 90% 仍未结束，就向捕获前复制的 stderr 写一行原文；GIL 不放时这行可能没有，此时靠 D2 —— Agent 自定。
- **D4 作业时限**：make-check 30、e2e 45、security 10、sdd-check 5、发布 check 30、smoke 15、release 60 分钟 —— 均不少于最近最长用时的 2 倍；smoke 自己会重试域名解析 300 秒 —— Agent 自定。
- **D5 release 取 60 分钟** —— 备选：20 分钟 —— 脚本内有多段等待（迁移任务、栈更新、服务稳定、300 秒确认、冒烟重试），断路器回滚时更久；作业被掐断时 CloudFormation 仍在服务端继续，但失败原因不会打印。OIDC 临时凭证默认 1 小时，再长也没有用 —— Agent 自定。
- **D6 所有非 release 作业固定 `ubuntu-24.04`** —— 备选：26.04；只改 make-check —— 24.04 是发布 check 现用且已验证的版本；e2e、security、sdd-check 一并固定，避免 `latest` 漂移 —— 版本：协调者建议；范围：Agent 自定。
- **D7 证明用测试不提交** —— 备选：提交一条起子进程的回归测试 —— 任务要求不提交 —— 协调者决定。
- **D8 测试容器靠 ryuk 回收** —— 备选：超时前自己删容器 —— 进程退出后与 ryuk 的连接断开，ryuk 按本次会话标签删除；用实跑核对 —— Agent 自定。
- **D9 规划确认（G1）由协调者代做，不停下等人** —— 协调者决定。
- **D10 测试失败后重新上闹钟** —— pytest 在任一测试异常时取消超时计时器，之后 teardown 卡住就停不下来；`pytest_exception_interact` 里重新设置（带 `--pdb` 时不设）—— Agent 自定（终审发现）。
- **D11 release 的 60 分钟不覆盖脚本各段等待上限之和** —— 单个栈等待上限就有 3600 秒，全部取上限超过 2 小时；取 60 分钟是因为约 7 倍于最近最长用时，且临时凭证默认只有 1 小时 —— Agent 自定。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | 由 PR 的 make-check 作业运行；本机按任务要求只跑受影响部分与后端整套 | 否（本机不装前端依赖，整套绿灯看 CI） |
| arch.md §4 依赖锁版本、注释只写为什么 | 不加依赖 | 否 |
| arch.md §5 每个 Scenario 有自动化测试 | 本 change 为 `skip_specs`，无 Scenario；工作流约束由 `assert_workflow.py` 守住 | 否 |
| arch.md §8 发布流程 | 发布步骤不变，只加时限 | 否 |

## Risks / Trade-offs

- [超时中断整次测试，后面的测试不跑，汇总也没有] → 卡住时本来就跑不完。
- [`--pdb` 之外的单步调试超过 300 秒会被强退] → 用 `-o faulthandler_timeout=0` 关掉。
- [测试起的子进程在强退后可能留下] → 记录为未处理。
- [关掉 ryuk 的环境容器会留下] → 本仓库与 CI 都没关。
- [release 超过 60 分钟被掐断] → 服务端的栈更新与断路器回滚照常，人工查栈状态。
- [掐断时正在迁移数据库] → 迁移任务在服务端继续跑，脚本里「确认停止后再重跑」的提示不会打印；任务号在等待前已写进日志，重跑前按它确认。
- [`-p no:faulthandler` 会让钩子报错] → 没人这样跑，不处理。

## Migration Plan

无

## Test Strategy

- 超时行为：临时测试（异步、同步、fixture、GIL 不放）实跑，看输出与退出码，记入 verification.md。
- 工作流：`deploy/tests/assert_workflow.py` 新断言，先失败后通过。
- 回归：后端整套。

## Open Questions

无
