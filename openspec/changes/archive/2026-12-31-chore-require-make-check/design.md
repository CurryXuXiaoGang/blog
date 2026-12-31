# Design

## Context

见 proposal.md - Why。2026-12-31 只读核实：
- ruleset 30668178 "main"：必过检查为 `e2e`、`security`（integration_id 15368），`strict_required_status_checks_policy=false`，`bypass_actors=[]`。
- `check` 作业出现在 `ci.yml`、`sdd-check.yml`、`deploy.yml`。deploy 的 `check` 在 smoke 模式下被 `if` 跳过，GitHub 把跳过的必过检查算作通过。
- 当时没有打开的 PR。

## Goals / Non-Goals

**Goals:** 让跑 make check 的 PR 作业有一个唯一、不会被跳过的检查名，并防止回退。

**Non-Goals:** 不改仓库设置（由主人执行，见 Migration Plan）。

实际执行（2026-12-31 补记）：主人同意合并并设为必过后，由协调者执行了设置。下文「主人执行」「需主人」是规划时的说法。

## Decisions

**D1 改 `ci.yml` 的作业 id 为 `make-check`，不加 `name:`** —— 备选：改 sdd-check 的作业名；两个都改 —— 一次消除与 sdd-check、deploy 两处的重名，且名字说明内容；sdd-check、deploy 不动 —— Agent 自定（任务书给出同一建议）—— arch.md §8。

**D2 断言写进 `deploy/tests/assert_workflow.py`** —— 备选：新增 pytest 单元测试；独立脚本 —— 该文件已在 `make check`（deploy-check）里跑，已解析全部工作流，pyyaml 版本已固定，不加依赖 —— Agent 自定 —— arch.md §2、§5「产物检查」。

**D3 断言内容** —— 备选：只断言名字唯一 —— 必过检查可能「静默通过」的写法都要挡住：`ci.yml` 的 `make-check` 作业存在且跑 `make check`；`pull_request` 触发且无任何过滤；作业无 `if`、`needs`、`strategy`、`name`、`continue-on-error`；`make check` 步骤无 `if`、`continue-on-error`；所有工作流里检查名（`name`，缺省为作业 id）为 `make-check` 的只有这一个 —— Agent 自定 —— 任务书「测试」。

**D4 先合入改名，再加必过项** —— 备选：先加必过项，再合入本 PR —— 后者会让所有不含改名的 PR 一直停在「Expected」；前者只是把现状多保持几分钟 —— Agent 自定 —— arch.md §8。

**D5 不改基线文档** —— 备选：在 arch.md §8 写上作业名 —— §8 的要求本身不变；改基线要另走评审 —— Agent 自定 —— docs/baseline/README.md 使用规则 4。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2 绿灯 = `make check` | 断言在 `deploy-check` 里运行；完成时跑全量 `make check` | 否 |
| arch.md §4 依赖锁版本、注释只写为什么 | 不加依赖；沿用固定的 pyyaml==6.0.5 | 否 |
| arch.md §5 产物检查；可追溯 | skip_specs，无 Scenario；断言名写明要守住的事 | 否 |
| arch.md §8 PR 必须通过 `make check` | 改名后可设为必过检查（主人执行） | 否；设置生效前仍未强制 |
| prod.md §8 AC-1 至 AC-6 | 不涉及展示、登录、外部服务、成本功能、个人数据 | 不适用 |

## Risks / Trade-offs

- [合并后忘了改设置] → 仍可带着失败的 make check 合并；DONE 报告与 tasks 的 Workflow follow-up 列出。
- [以后改名或给作业加条件] → D3 断言失败。改名时须同步改 ruleset。
- [本机没有 actionlint] → 不安装；由 PR 上 `security` 作业运行。
- [`strict=false`] → PR 不必追上 main 即可合并，合并后的结果可能未经 make check；维持现状，不在本次范围。

## Migration Plan

顺序：
1. 推送本分支、开 PR，确认检查列表里出现 `make-check`（通过）、`security`（含 actionlint）通过。
2. 合并。`ci.yml` 不在 deploy 的触发路径里；`deploy/tests/**` 也不在，故不发布。
3. 执行「加必过项」并核对。需要仓库管理员权限的 `gh` 登录。
4. 已开的 PR：没有 `make-check` 结果的会停在「Expected — Waiting for status」。合入最新 main 并推送，或关闭后重新打开，以触发新运行；「Re-run」沿用旧提交，不会产生新名字。有冲突的 PR 不会运行，先解决冲突。

### 加必过项

PUT 整体替换所给字段，因此请求体由当前 GET 结果生成。

```bash
R=repos/CurryXuXiaoGang/blog/rulesets/30668178
d=$(mktemp -d)
gh api "$R" > "$d/before.json" &&
jq '{name, target, enforcement, bypass_actors, conditions,
  rules: (.rules | map(if .type == "required_status_checks"
    then .parameters.required_status_checks |= (map(select(.context != "make-check")) + [{context: "make-check", integration_id: 15368}])
    else . end))}' "$d/before.json" > "$d/body.json" &&
diff <(jq -S '{name,target,enforcement,bypass_actors,conditions,rules}' "$d/before.json") <(jq -S . "$d/body.json")
```

`diff` 应只多出 `make-check` 一项。确认后：

```bash
gh api -X PUT "$R" --input "$d/body.json" > /dev/null
```

### 改后核对

```bash
gh api "$R" > "$d/after.json"
diff <(jq -S '{name,target,enforcement,bypass_actors,conditions,rules}' "$d/after.json") <(jq -S . "$d/body.json") && echo OK
gh api repos/CurryXuXiaoGang/blog/rules/branches/main --jq '.[] | select(.type=="required_status_checks") | .parameters.required_status_checks[].context'
```

应输出 `OK`，以及 `e2e`、`security`、`make-check`。

### 回退

只去掉 `make-check`，基于当时的 JSON。要撤销改名（revert 本 PR）时，**先**执行这一步，否则 PR 会一直等 `make-check`。

```bash
R=repos/CurryXuXiaoGang/blog/rulesets/30668178
d=$(mktemp -d)
gh api "$R" > "$d/now.json" &&
jq '{name, target, enforcement, bypass_actors, conditions,
  rules: (.rules | map(if .type == "required_status_checks"
    then .parameters.required_status_checks |= map(select(.context != "make-check"))
    else . end))}' "$d/now.json" > "$d/body.json" &&
gh api -X PUT "$R" --input "$d/body.json" > /dev/null &&
gh api "$R" --jq '.rules[] | select(.type=="required_status_checks") | .parameters.required_status_checks[].context'
```

应输出 `e2e`、`security`。

## Test Strategy

产物检查层（arch.md §5）：`deploy/tests/assert_workflow.py`，经 `make check` 运行。先在改名前看它失败，再改名变绿；另用临时改坏工作流的方式确认各项条件会让它失败。无 Scenario（skip_specs）。actionlint 在 CI 运行。

## Open Questions

无
