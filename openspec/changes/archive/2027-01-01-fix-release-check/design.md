# Design

## Context

见 proposal.md。受保护的是归档 add-post-search 的 design D16：每篇最多 2 秒处理器时间，任何输入能中途停下。
**PR 检查和网站、发布用的 Python 不一样，所以没有提前发现**：PR 的 make-check 用的是 ubuntu 镜像自带的 3.14.4，发布的 check 用 uv 下载的 3.14.11，网站镜像是 `python:3.14-slim`。
CPython 3.14.0–3.14.4 用增量回收，3.14.5 起退回分代回收；分代回收的完整回收耗时随进程里存活对象增长，且算进 `thread_time`。

回收停顿落在那两个输入上**已验证**（协调者实测，本机整套后端测试，见 verification.md）：旧停下测试只有这两个输入撞上完整回收，回收 0.456 / 0.469 秒，used 0.493 / 0.543 秒。本机这一次没超过 0.6 秒，CI 上超限本身没有在本机整套里复现；合并后的发布 check 是最终验证。

## Goals / Non-Goals

**Goals:** 不误报；旧测试在正常机器上抓得到的变慢，新测试仍抓得到；PR 检查与发布用同一种 Python。

**Non-Goals:** 不改产品代码与 D16。

## Decisions

- **D1 计时期间 `gc.freeze()`，结束后 `gc.unfreeze()`（fixture）** —— 备选：关掉 GC（被测代码自己的回收就不计了）、放大数字 —— 理由：只排除进程先前积累的对象。代价：调用前已存在的对象（含产品自己的模块级缓存）也不再计回收代价，线上这部分停顿算进 CpuBudget，测试不再覆盖 —— 协调者决定（依据：主人 2027-01-01 14:01「按推荐继续」）—— arch.md §5
- **D2 上限按尺子换算**：停下测试 `0.1 + k1 × 尺子`，刁钻测试 `k2 × 尺子 × max(1, len/100_000)`；尺子是同一进程、同一时钟量的固定纯标准库工作，不调用被测代码 —— 备选：写死更大的数 —— 协调者决定（同上依据）—— arch.md §5
- **D3 尺子取被测段前后两次的平均** —— 备选：取较大值（更松）、只量一次（跟不上中途换核） —— Agent 自定
- **D4 尺子的内容**：小对象分配、方法调用、正则匹配的混合，接近解析器的开销构成；正常核上几十毫秒 —— 备选：纯算术循环（不随内存快慢变） —— Agent 自定
- **D5 k1、k2 实测后定**，使上限在**本机性能核**上不超过旧的 0.6 秒与每 100 KB 1.5 秒；「不更松」只指这个基准。尺子超过 0.0625 秒（停下测试）或 0.05 秒（每 100 KB）的机器上，按秒数看比旧的松；取值见 verification.md —— Agent 自定
- **D6 在本 orca worktree 建 `feature/fix-timing-tests`，不用 `.worktrees/`** —— 协调者决定（任务书指定）；偏离 CLAUDE.md 硬性规则 4 的目录约定
- **D7 `ci.yml` 与 `deploy.yml` 顶层 `env` 加 `UV_MANAGED_PYTHON: "1"`，`assert_workflow.py` 断言两处都有；不写死小版本** —— 备选：写死 3.14.11（要手工跟进，与网站的 `3.14-slim` 脱节） —— 协调者决定（追加任务）—— arch.md §1、§8
- **D8 change 与分支改名为 `fix-release-check`** —— 原名 `fix-timing-tests` 盖不住 Python 一事；尚未推送 —— Agent 自定（追加任务要求名字盖住两件事）

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2 单个测试与 lint 命令 | `uv run pytest tests/unit/test_search_text.py`、`ruff check` / `format --check` | 否 |
| arch.md §2 全量测试 | 本机不跑，交给 PR 的 make check | 偏离基线：arch.md §2（任务书限制：本机负载高），由协调者决定 |
| arch.md §1 Python 3.14，版本以锁文件为准 | 仍是 3.14，不写死小版本 | 否 |
| arch.md §8 PR 必须通过 `make check` | 检查名与作业不变，只加顶层 env | 否 |
| arch.md §5 可追溯 | 测试名不变 | 否 |
| arch.md §5 不访问外部资源 | 只用标准库 | 否 |

## Risks / Trade-offs

- [尺子与解析器在某种核上快慢比例不同] → 慢核实跑，余量记入 verification.md
- [上限随尺子走，测试不再按绝对秒数守 D16 的 2 秒] → 接受：测试守的是相对本机速度的耗时与能中途停下；CI 的 x86 机器上尺子值没有量过
- [PR 的 make-check / e2e 在 ubuntu-latest（本次是 ubuntu-26.04），发布 check 在 ubuntu-24.04] → Python 对齐了，机器镜像没有，PR 全绿仍不完全等于发布能过；对齐要改 runs-on，超出本 change
- [`assert_workflow.py` 只看顶层 env，作业或步骤级覆盖成 "0" 抓不到] → 当前两个文件没有覆盖
- [停下测试只有整段解析超过上限（约 0.45 秒）的输入才暴露缺失的检查，旧的 0.6 秒有同样局限] → 抓不到的位置在 verification.md 照实列出
- [负载忽高忽低] → 前后各量一次；仍是计时测试，不能排除极端情况

- [PR 的 e2e 换了 Python 后出现新失败] → 推送后从 GitHub 日志核对版本与结果
- [整套里的验证只在本机 macOS 做过，CI 的 x86 机器上没有] → 推送后看日志

## Migration Plan

无

## Test Strategy

单元层（pytest）与部署断言（`assert_workflow.py`，先看它失败）。本改动不改产品代码，用反向证明代替新增用例：逐处去掉 `plain.py` 的超时检查，比较新旧测试抓到哪些；慢核与大量存活对象下比较新旧；3.14.4 与 3.14.11 各跑。

## Open Questions

无
