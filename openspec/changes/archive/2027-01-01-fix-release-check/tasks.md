# Tasks

## 1. 计时测试不误报且仍抓得到

- [x] 1.1 用大量存活对象复现旧测试失败（Req: 无（skip_specs）；Verify: 旧测试加临时插件运行，两条计时测试有失败）
- [x] 1.2 改两条计时测试：fixture 冻结回收、按尺子换算上限（Req: 无；Verify: 文件通过，加插件也通过；ruff 两项通过）
- [x] 1.3 逐处去掉 plain.py 的超时检查，比较新旧测试抓到哪些（Req: 无；Verify: verification.md 有对照表，且 plain.py 无改动）
- [x] 1.4 慢核与两个 CPython 小版本实跑（Req: 无；Verify: verification.md 记录新旧各次数字）

## 2. PR 检查与发布用同一种 Python

- [x] 2.1 两个工作流设 UV_MANAGED_PYTHON 并在 assert_workflow.py 断言（Req: 无；Verify: 断言先失败后通过，已有断言不变）

## Workflow follow-up

- 推送后从 GitHub 日志核对 make-check 与 e2e 用的是 CPython 3.14.11；make-check 再跑两次，记两条测试用时；e2e 不重复跑。
