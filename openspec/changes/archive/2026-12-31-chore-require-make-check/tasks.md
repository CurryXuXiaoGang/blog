# Tasks

## 1. make check 的 PR 检查名唯一且不可跳过

- [x] 1.1 添加工作流断言并确认它在改名前失败（Req: 无（skip_specs）；Verify: `uv run --with pyyaml==6.0.5 python deploy/tests/assert_workflow.py` 退出 1，指出重名）
- [x] 1.2 把 `ci.yml` 的 `check` 作业改名为 `make-check`（Req: 无（skip_specs）；Verify: 同一命令退出 0；全量 `make check` 通过）
- [x] 1.3 核对 design.md Migration Plan 里的 jq 变换（Req: 无（skip_specs）；Verify: 只对 GET 结果离线执行，加项只多 `make-check`、去项复原、重复执行不变，不发 PUT）

## Workflow follow-up

- PR 上确认 `make-check` 与 `security`（actionlint）通过后合并。
- 按 design.md Migration Plan 把 `make-check` 加为必过检查并核对。原计划由主人执行；实际是主人同意后由协调者执行（2026-12-31，见 verification.md 补记）。
