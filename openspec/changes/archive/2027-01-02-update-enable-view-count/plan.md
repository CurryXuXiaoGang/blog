# Implementation Plan: update-enable-view-count

Spec: openspec/changes/update-enable-view-count/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints

- arch.md §2：绿灯 = `make check` 通过。
- arch.md §8：合并到 `main` 即发布。
- 只做开关相关改动；不运行改 AWS 的命令；不推送含 `REACTIONS_ENABLED: true` 的提交。

## Tasks

### Task 1: 打开阅读量开关并改文档
- OpenSpec tasks: 1.1、1.2
- Proves: post-views / 线上站点打开阅读量
- Files: `deploy/tests/assert_templates.py`、`deploy/cfn/app.yaml`、`deploy/README.md`、`docs/baseline/prod.md`
- Interfaces: api 容器环境变量 `VIEW_COUNT_ENABLED='true'`
- RED: 在 `test_app_api_environment_and_secrets_exact` 的期望集合里加 `{'Name': 'VIEW_COUNT_ENABLED', 'Value': 'true'}`；运行 `make deploy-check`，预期「api 环境变量不符」
- GREEN: `- { Name: VIEW_COUNT_ENABLED, Value: 'true' }`
- Verify: `make deploy-check` 退出 0

### Task 2: 打开后的核对
- OpenSpec tasks: 2.1、2.2
- Proves: post-views / 发布后阅读量打开而点赞收藏仍关
- Files: `.superpowers/shots/`（不提交）
- Interfaces: 独立 compose 项目，阅读量开、点赞收藏关
- RED: 无（不改代码）
- GREEN: 无
- Verify: 截图逐张查看；`post-views.spec.ts`、`post-quality.spec.ts` 通过

## Review Focus

- 模板改动只多这一个环境变量；README 的回滚说明与 `rollback.sh` 一致。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1、1.2 | Task 1 |
| 2.1、2.2 | Task 2 |
