# Verification

命令在本机运行；代码基于 00e303ce。

## 改前能通过、改后能失败（RED）

临时把最后一项检查换到作者本人的窗口：先跑旧的两行，再跑加了等待的两行。
`E2E_ARGS="e2e/open-writing-acceptance.spec.ts" scripts/e2e.sh` → exit 1，1 failed / 3 passed。
旧的两行通过；新的停在 `expect(writer.getByRole('main').getByText('还没有文章')).toBeVisible()`（element(s) not found）。

## GREEN

换回乙的窗口，同一命令 → exit 0，4 passed (52.4s)。

## 静态与规格检查

- prettier --check、eslint（该文件），tsc --noEmit -p apps/web → 通过
- `openspec validate fix-four-window-check --strict` → valid；`.sdd/scripts/check.sh` → 74 passed, 0 failed

## 未做

整套测试没有在本机跑（只跑这一个文件）。

## OpenSpec Verify

2027-01-02 13:46（本机时间），commit 11098835。**不是独立复查**：由实现者在同一会话里自己核对，不是新上下文。

| 维度 | 结果 |
|---|---|
| Completeness | 任务 1/1；`skip_specs: true`，spec 覆盖不适用 |
| Correctness | Requirement 与 Scenario 不适用；改动本身由上面的 RED / GREEN 两次运行证明（运行之后代码未再改） |
| Coherence | D1、D2 与代码一致：只在 /write 的否定断言前加了一行等待；第 201、223、322 行的否定断言读的是请求返回的整页内容 |

- CRITICAL：0
- WARNING：1 —— 改动由 worker 直接做，没有按 CLAUDE.md 硬性规则 3 用 subagent-driven-development。处理：接受；协调者要求自己做、不派子 Agent，改动只有一行。
- SUGGESTION：0

## Baseline Compliance

| 条款 | 核对 | 结论 |
|---|---|---|
| arch.md §4 编码规范（TypeScript、注释只写为什么） | 该文件 prettier、eslint、tsc 通过；没有新增 any 或注释 | 符合 |
| arch.md §5 端到端：Playwright，位于 apps/web/e2e/ | 只改现有用例 | 符合 |
| design.md 界面规范 | 没有界面改动 | 不适用 |

没有偏离。
