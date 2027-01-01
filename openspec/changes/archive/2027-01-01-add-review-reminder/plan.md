# Implementation Plan: add-review-reminder

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。步骤用 RED → GREEN → Verify → Commit。

Spec: openspec/changes/add-review-reminder/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 有人提交，站长收到一封不带任何内容的提醒邮件。

**Architecture:** `deploy/cfn/base.yaml` 里加一个日志计数和一条告警。

**Tech Stack:** CloudFormation、pyyaml 断言脚本。零新依赖。

## Global Constraints

- 只改 `deploy/cfn/base.yaml`、`deploy/tests/`、`deploy/README.md`、`openspec/`。
- 不运行 aws 命令，不运行 `deploy/` 下会连线上的脚本；只跑离线检查。
- IAM、日志保留天数、现有 4 条告警一字不改；原有断言一条不删、不放宽。
- 仓库公开：不写邮箱、账号编号、本机路径、花费金额。
- 「**绿灯 = `make check` 通过。**」（arch.md §2）整套由 GitHub 在草稿 PR 上跑；本机跑 `make deploy-check` 的各项。

## Tasks

### Task 1: 日志计数与告警
- OpenSpec tasks: 1.1、1.2、1.3
- Proves: site-deployment / 有新提交时提醒站长（全部场景）；提醒不影响网站与发布（全部场景）
- Files: Modify `deploy/cfn/base.yaml`、`deploy/tests/assert_templates.py`
- Interfaces:
  - `ReviewSubmittedFilter`（`AWS::Logs::MetricFilter`）：`LogGroupName: !Ref ApiLogGroup`，`FilterPattern: '{ $.message = "review_submitted" }'`，一条 `MetricTransformations`：`MetricNamespace: curryxu-blog`，`MetricName: ReviewSubmitted`，`MetricValue: '1'`，`DefaultValue: 0`，无维度
  - `AlarmReviewWaiting`（`AWS::CloudWatch::Alarm`）：名称 `curryxu-blog-review-waiting`，说明为 design D5 原文，同一命名空间与指标，`Sum`，Period 60，EvaluationPeriods 3，DatapointsToAlarm 1，Threshold 1，`GreaterThanOrEqualToThreshold`，`notBreaching`，只有 `AlarmActions: [!Ref AlertTopicArn]`
- RED（用例名含 Requirement 与 Scenario 名，照现有 `@register` 写法）：
  - 有人提交：过滤式按 `{ $.字段 = "值" }` 解析后对约定日志行求值为真；告警的命名空间、指标名与计数的一致；动作恰为现有主题；说明含「审核」「不是网站故障」，没有 `@`、`http`、数字、占位或引用
  - 其他日志不触发：普通访问日志、网址里带这个词的访问日志、带这个词的报错堆栈、`logger` 是这个词、前后多字、大写、非 JSON，都求值为假
  - 几分钟后又有人提交 / 很短时间内连着提交 / 没有人提交：写一个小函数，从模板读周期、N、M、阈值，对逐分钟计数推算状态并数进入告警的次数。同一分钟 3 次 → 1；第 0、5 分钟各一次 → 2；第 0、2 分钟 → 1；全 0 → 0；24 小时每 4 分钟一次 → 360。没有 `OKActions`、`InsufficientDataActions`；`DefaultValue` 为 0
  - 日志约定：在 `apps/api/app/` 源码里找 `review_submitted` 与 `review submitted`；都没有就打印「add-post-review 未合入，跳过」，有则必须出现 `logger.info("review_submitted")` 且不出现带空格的写法；`app.yaml` 没有把 `LOG_LEVEL` 设成 INFO、DEBUG 以外的值
  - 提醒不影响网站与发布：`deploy/*.sh`、`deploy/lib/*.sh`、`app.yaml`、`migrate.yaml`、`.github/workflows/*` 里没有 `describe-alarms`、`rollback-configuration`、`monitoring-time`，ECS 服务的 `DeploymentConfiguration` 没有 `Alarms`，也不引用提醒的两个资源与指标名
  - 预期失败：没有 `ReviewSubmittedFilter` / `AlarmReviewWaiting`。最后两条是守护，一开始就通过，各临时改坏一次确认它会失败，再还原
- GREEN: 加两个资源；`test_cloudwatch_alarms` 先按名称取出提醒（必须恰有一条），再断言其余恰为原来 4 个名称，其后的断言不动
- Verify: `uvx cfn-lint==1.64.0 deploy/cfn/*.yaml`、`assert_templates.py`、`assert_workflow.py`、`assert_queries.py`、`deploy/tests/run.sh`（互不依赖，同时跑）
- Commit: `feat(deploy): remind the site owner of posts waiting for review`

### Task 2: 说明文档
- OpenSpec tasks: 1.4
- Proves: 有新提交时提醒站长
- Files: Modify `deploy/README.md`
- Interfaces: 无
- RED: 无（纯文档，用通读代替）
- GREEN: 新增一节「待审核提醒」并加进目录：收到 `curryxu-blog-review-waiting` 是有文章等审核，不是故障；怎么启用（合并前运行 `deploy/deploy.sh infra`，没运行就没有邮件，其他照常）；多久到、哪些会合成一封、一天最多几封；怎么验收；怎么关：临时用 `aws cloudwatch disable-alarm-actions` / `enable-alarm-actions`，永久则删掉两个资源再运行 infra。「部署基础设施」第 5 步的资源清单加上提醒；费用表「CloudWatch 告警 × 4」一行注明不含提醒，金额不动
- Verify: 通读；与 design D3、D5 的数字和文字一致
- Commit: `docs(deploy): explain the review reminder and how to turn it off`

## Review Focus

1. 别人能不能用请求地址触发邮件。
2. 邮件与指标里有没有内容或写作者信息。
3. 现有告警、权限有没有变化，原有检查有没有变松。
4. 有没有哪种提交时刻会一封都收不到。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1、1.2、1.3 | 1 |
| 1.4 | 2 |
