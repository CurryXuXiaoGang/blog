# Tasks

## 1. CI 角色的仓库名

- [x] 1.1 改用例 46、47 为仓库 `blog`、ID 1510359029 并见红（Req: 无，skip_specs；Verify: `bash deploy/tests/run.sh` 用例 46 失败；用例 47 只要求非 0 且不部署，改后仍通过）
- [x] 1.2 改 `deploy/ci-role.sh` 的仓库名与注释（Req: 无；Verify: `bash deploy/tests/run.sh` 全部通过）
- [x] 1.3 改 `deploy/README.md` 的仓库名与「改仓库名」说明（Req: 无；Verify: `git grep -nE 'CurryXuXiaoGang[^ ]*curryxu' -- deploy` 无结果）

## 2. 记录与许可

- [x] 2.1 按 design.md D5 补记人工验收，单独 `docs(spec)` 提交（Req: 无；Verify: `git show --stat` 只含该文件，diff 只含两处）
- [x] 2.2 按 design.md D6 添加 `LICENSES/`（Req: 无；Verify: 全文与 Apache 官方文本逐字一致，`apps/web` 无改动）

## Workflow follow-up
- 合并后由管理员运行 `bash deploy/deploy.sh ci-role`，只读核对 `sub`
