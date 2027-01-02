# Implementation Plan: update-enable-open-writing

Spec: openspec/changes/update-enable-open-writing/
Execution: superpowers:subagent-driven-development（本次由派活对象本人改，见 design D6）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

## Global Constraints

- arch.md §2：绿灯 = `make check` 通过。
- arch.md §8：合并到 `main` 即发布；本 PR 不合并。
- 只改开关与守着它的检查和说明；不运行会改动 AWS 的命令。

## Tasks

### Task 1: 打开开关
- OpenSpec tasks: 1.1、1.2、1.3、1.4
- Proves: open-writing / 线上站点打开开放写作
- Files: `deploy/tests/{assert_templates.py,run.sh}`、`deploy/cfn/app.yaml`、`deploy/README.md`、`docs/baseline/prod.md`、`docker-compose.yml`、`trial.md`
- Interfaces: 应用栈参数 `OpenWritingEnabled` 的 `Default: 'true'`
- RED: 只改检查，`assert_templates.py` 报「参数 OpenWritingEnabled 不符」，`run.sh` 用例 26 报没有匹配 `OpenWritingEnabled=true`
- GREEN: 改默认值
- Verify: 两个脚本退出 0；草稿 PR 的检查

## Review Focus

1. 三处检查和默认值有没有漏一处；关掉时要改的三处，手册写得对不对。
2. 清单里写「已完成」的，是不是真的在线上。
3. `trial.md` 的按钮和提示，和页面上的字是不是一样。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1、1.2、1.3、1.4 | 1 |
