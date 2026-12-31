# 后端容器不写编译缓存 Implementation Plan

Spec: openspec/changes/fix-api-memory-growth/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 后端容器里的 Python 进程（含每 30 秒一次的健康检查）不再尝试写字节码缓存。

**Architecture:** 后端镜像 runtime 阶段加一个环境变量；镜像检查第 ⑥ 项在后端容器里验证它生效。内存数字手工测一次记进 verification.md。

## Global Constraints

- arch.md §2：绿灯 = `make check`。构建镜像、启动容器的命令整条放在 `lockf -k -t 3600 /tmp/curryxu-full-check.lock <命令>` 后面。
- arch.md §4：「注释只写「为什么」，不解释「是什么」。」
- arch.md §5：「每个 Scenario 至少由一个自动化测试证明，测试名包含 Requirement 或 Scenario 的名称。」
- sdd-standard §4：先写失败测试并确认按预期失败，再写最小实现。
- design D1、D2：不改健康检查命令与 `deploy/cfn/`，不预编译标准库，不加依赖。
- 仓库公开：产物不写邮箱、账号编号、密钥、本机路径、花费。

## Tasks

### Task 1: 后端镜像设为不写字节码缓存
- OpenSpec tasks: 1.1、1.2
- Proves: site-deployment / 后端容器里的进程不写编译缓存 / 两个 Scenario
- Files:
  - Modify: `scripts/check-web-image.sh`（第 ⑥ 项就绪成功分支里、任何 `docker stop "$API_CTR"` 之前；头部注释 ⑥ 补一句）
  - Modify: `apps/api/Dockerfile`（runtime 阶段的 `ENV`）
- Interfaces:
  - 用例名 `⑥转发 后端容器里的进程不写编译缓存 / 容器里新起的进程不写编译缓存`
  - 通过条件：`docker exec "$API_CTR" python -c 'import sys; print(sys.dont_write_bytecode)'` 输出 `True`；失败信息带实际输出
  - 镜像环境变量 `PYTHONDONTWRITEBYTECODE=1`
- RED: 只加用例，跑 `scripts/check-web-image.sh`，预期该用例「失败」、实际值 `False`，其余「通过」。
- GREEN: runtime 阶段设 `PYTHONDONTWRITEBYTECODE=1`，注释写原因（非 root 写缓存必失败，每次健康检查都让内核可回收内存增长）。
- Verify:
  - `lockf -k -t 3600 /tmp/curryxu-full-check.lock scripts/check-web-image.sh` → 全部「通过」
- Commit: `fix: stop the api container from trying to write bytecode caches`

### Task 2: 一次性内存测量与全量检查
- OpenSpec tasks: 1.3
- Proves: 不新增自动化证明（design D3：手工测量；纯测量不做 TDD）
- Files: Create: `openspec/changes/fix-api-memory-growth/verification.md`；临时脚本放 `.superpowers/handover/`（不提交）
- Interfaces: 容器用 `--no-healthcheck`；一次健康检查 = `docker exec` 执行任务定义里后端的那条 `python -c` 命令；读 `/sys/fs/cgroup/memory.stat` 的 `slab_reclaimable` 与 `/sys/fs/cgroup/memory.events`。
- 步骤：
  - 改前镜像（去掉 Task 1 那行构建，另打标签）与改后镜像各 120 次健康检查，记前后差值。预期改前约 +3.6 MiB，改后基本不变。
  - 改前镜像设较小内存上限，持续做检查，记录是回收还是被杀；超过 3 分钟看不出来就停，照实写。
  - 每次占锁不超过 5 分钟。
- Verify: `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` → 退出 0；`make e2e` 由 PR 上的 CI 跑。
- Commit: `docs(spec): record the implementation evidence of fix-api-memory-growth`

## Review Focus

1. 后端主进程在任务定义覆盖启动命令时仍能启动并通过健康检查 —— Task 1 第 ⑥ 项既有用例（覆盖命令启动）。
2. 迁移任务用同一镜像：只是不写缓存，行为不变 —— 无新增测试，原来非 root 也写不成。
3. ECS 的健康检查进程继承镜像 `ENV` —— 本机只能用 `docker exec` 证明，线上以内存走势为准。

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 1 |
| 1.3 | Task 2 |
