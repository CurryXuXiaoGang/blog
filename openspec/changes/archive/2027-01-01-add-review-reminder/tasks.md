# Tasks

## 1. 提醒告警
- [x] 1.1 加日志计数与告警（Req: 有新提交时提醒站长；Verify: 模板断言与 cfn-lint）
- [x] 1.2 守住日志文字、级别与过滤式一致，原有 4 条告警的检查不变松（Req: 有新提交时提醒站长；Verify: 模板断言）
- [x] 1.3 守住发布与回滚不看告警、应用不引用提醒（Req: 提醒不影响网站与发布；Verify: 模板断言）
- [x] 1.4 在 deploy/README.md 写明含义、启用、验收与关掉的办法（Req: 有新提交时提醒站长；Verify: 通读，`make deploy-check`）

## Workflow follow-up
- 合并前站长运行一次 `deploy/deploy.sh infra`
- 总开关打开前，用测试账号提交一次，确认收到邮件
- `add-post-review` 合入时，把部署测试的日志约定检查改为必过
