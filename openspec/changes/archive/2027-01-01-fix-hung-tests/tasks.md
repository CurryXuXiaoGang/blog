# Tasks

## 1. 卡住的测试按时停下并指出是哪一条

- [x] 1.1 设置超时与强退，加带出测试名的钩子（Req: 无（skip_specs）；Verify: 异步、同步、fixture 三种临时测试超时、名字可见、退出码非 0）
- [x] 1.2 核对强退后本次的测试容器被回收（Req: 无；Verify: 按本次会话标签查询，结果为空）
- [x] 1.3 跑后端整套与 lint、类型检查（Req: 无；Verify: pytest 全过，ruff 与 mypy 通过）

## 2. 作业有时限且两边机器相同

- [x] 2.1 在 assert_workflow.py 加时限与机器断言，先看失败（Req: 无；Verify: 两条新断言失败，已有断言通过）
- [x] 2.2 给每个作业设时限、固定 runs-on（Req: 无；Verify: 断言全过）

## Workflow follow-up

- 推送后看 PR 检查的用时与结果。
- 合并时会自动发布一次，时间由人定。
