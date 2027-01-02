# Implementation Plan: update-enable-reactions

Spec: openspec/changes/update-enable-reactions/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints

- arch.md §2：绿灯 = `make check` 通过。
- arch.md §8：合并到 `main` 即发布；本 PR 不合并。
- 只做开关相关改动；不运行改 AWS 的命令。

## Tasks

### Task 1: 打开点赞收藏开关并改文档
- OpenSpec tasks: 1.1、1.2、1.3
- Proves: post-reactions / 线上站点打开点赞收藏
- Files: `deploy/tests/assert_templates.py`、`deploy/cfn/app.yaml`、`deploy/README.md`、`docs/baseline/prod.md`、`docker-compose.yml`
- Interfaces: api 容器环境变量 `REACTIONS_ENABLED='true'`
- RED: 期望集合加 `{'Name': 'REACTIONS_ENABLED', 'Value': 'true'}`，`make deploy-check` 报「api 环境变量不符」
- GREEN: `- { Name: REACTIONS_ENABLED, Value: 'true' }`
- Verify: `make deploy-check` 退出 0

### Task 2: 打开后的核对
- OpenSpec tasks: 2.1、2.2
- Proves: post-reactions / 发布后登录账号能用
- Files: `.superpowers/shots/`（不提交）
- Interfaces: 开关全开的本地环境
- RED: 无
- GREEN: 无
- Verify: 截图逐张查看；`post-reactions.spec.ts`、`post-quality.spec.ts` 通过

## Review Focus

- README 的关闭、回滚与合并条件说明与代码一致。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1、1.2、1.3 | Task 1 |
| 2.1、2.2 | Task 2 |
