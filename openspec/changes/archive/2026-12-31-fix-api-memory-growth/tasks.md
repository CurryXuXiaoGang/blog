# Tasks

## 1. 后端容器不写编译缓存

- [x] 1.1 在镜像检查第 ⑥ 项加用例，并在未改的后端镜像上确认它失败（Req: 后端容器里的进程不写编译缓存；Verify: `scripts/check-web-image.sh` 输出该用例「失败」）
- [x] 1.2 在后端镜像的 runtime 阶段设 `PYTHONDONTWRITEBYTECODE=1`（Req: 后端容器里的进程不写编译缓存；Verify: `scripts/check-web-image.sh` 全部「通过」，`make check` 退出 0）
- [x] 1.3 测量改前、改后各 120 次健康检查的 `slab_reclaimable` 增量，以及改前镜像在内存上限下的表现（Req: 后端容器里的进程不写编译缓存；Verify: verification.md 记有命令与数字）

## Workflow follow-up

- 上线后找一段 12 小时以上没有发布的时间看内存走势
- 后续可考虑构建时预编译标准库，让每次检查少用 CPU（镜像会变大）
