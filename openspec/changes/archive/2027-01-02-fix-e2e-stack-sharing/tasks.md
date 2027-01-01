# Tasks

## 1. make e2e 排队，不删别人的容器

- [x] 1.1 写证明脚本并看它对现在的 e2e.sh 失败（Req: 无（skip_specs）；Verify: 排队、不碰别人容器的几条失败，信号与退出码的几条通过）
- [x] 1.2 给 e2e.sh 加锁、排队和「起过才删」（Req: 无；Verify: 证明脚本全过）
- [x] 1.3 在 arch.md 的 `make e2e` 一行补一句（Req: 无；Verify: 读文件）

## Workflow follow-up

- 推送后看 PR 的 e2e 作业，确认 `flock` 一路能跑。已确认：`8d7fe0cd` 上通过。
