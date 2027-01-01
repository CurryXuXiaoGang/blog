# Implementation Plan: fix-e2e-stack-sharing

Spec: openspec/changes/fix-e2e-stack-sharing/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 同一台电脑的 `make e2e` 一份接一份跑，谁也不删别人的容器。

## Global Constraints

- 只改 `scripts/`、`docs/baseline/arch.md` 和本 change 目录。不碰 `apps/`、`deploy/`、Makefile、`.github/`。
- 兼容 macOS 自带的 bash 3.2 与 Linux；`set -euo pipefail`、`set -m` 保留。
- 现有信号处理、`_kill_step`、`_run`、退出码（130 / 143 / 步骤自己的退出码）和它们的注释不改；`down` 失败只警告、不改退出码。
- arch.md §4：「注释只写「为什么」，不解释「是什么」。」注释和输出用英文，照文件现有写法。
- 绝不运行真的 `docker compose`、`make e2e`：别的工作区正在用。证明脚本只用假的 `docker`、`pnpm`。
- 锁文件固定 `/tmp/curryxu-e2e.lock`，不加环境变量开关；证明脚本用 `sed` 在副本里换路径。

## Tasks

### Task 1: 锁、排队、起过才删

- OpenSpec tasks: 1.1、1.2、1.3
- Proves: 无（skip_specs）
- Files: Create `scripts/tests/e2e-lock.sh`；Modify `scripts/e2e.sh`、`docs/baseline/arch.md`（§2 表里 `make e2e` 一行）
- Interfaces（e2e.sh 内）：
  - `LOCK_FILE="/tmp/curryxu-e2e.lock"`；`exec 9>>"$LOCK_FILE"`；trap 都装好以后、`up` 之前取锁。
  - 取锁：有 `lockf` 用 `lockf -s -t <秒> 9`，占用返回 75；否则有 `flock` 用 `flock -w <秒> 9`，占用返回 1；都没有就说一句并直接跑。其他返回码是出错：报错退出，不硬跑。先试 0 秒，拿不到就说一句，再每轮 60 秒、每轮说一句，共 60 轮，仍拿不到以 1 退出。经 `_run` 等待，Ctrl-C 立刻生效。
  - 锁文件内容：空，或正在用容器的工作目录（`REPO_ROOT`）。拿到锁先读旧内容；`up` 前写自己；`down` 成功后清空，失败时留着。等待提示里带上它。
  - 拿到锁后查 `docker ps -a --filter label=com.docker.compose.project=<项目> --format '{{.Label "com.docker.compose.project.working_dir"}}'`：有不等于旧内容的目录 → 是不拿锁的旧脚本的，继续等（同一个 60 轮计数，每轮重查，提示里写目录和手动删除命令），到时以 1 退出；全等于旧内容 → 上一次被强杀留下的，先 `down -v --remove-orphans` 再 `up`；没有 → 直接 `up`。查询失败 → 原样显示 docker 的报错，说明查不到是谁的容器，以 1 退出，不 `up` 也不 `down`。
  - `_stack_started=false`；第一次 `down` 或 `up` 之前置 true；`_teardown` 在它为 false 时直接返回。
- RED：`scripts/tests/e2e-lock.sh [e2e.sh 路径]`，默认测 `scripts/e2e.sh`。先对没改的脚本跑：1、2、3、5、6 失败，7、8 通过。
  每条都在临时目录里搭两个假工作目录（各有 `scripts/e2e.sh` 副本和 `aws-local-env.sh`）、假 `docker`（记日志，用一个状态文件保存容器属于哪个目录，可设 `up` 失败）、假 `pnpm`（可设时长与退出码）：
  1. 同时起两份：后一份的 `up` 在前一份的 `down` 之后，前一份跑的时候容器一直在。
  2. 前一份 `kill -9`：它留下的步骤结束后，后一份清掉留下的容器并跑完，退出 0。
  3. 别人（不拿锁的）的容器在：不 `up` 也不 `down`；它消失后接着跑。一直在则满 60 轮以 1 退出、仍不碰。
  4. 端口被占，`up` 失败：退出码是 `up` 的，只删自己刚起的；之后锁可用。
  5. 等锁时收到 INT、TERM：几秒内以 130、143 退出，没有任何 `docker compose` 调用，前一份不受影响。
  6. 等满 60 轮：以 1 退出，没有 `docker compose` 调用，说了 60 句。
  7. 跑测试步骤时收到 INT、TERM：130、143，`down` 恰好一次；测试失败：退出码原样，`down` 一次；`down` 失败：有警告，退出码不变。
  8. 没有 `lockf` 和 `flock`：直接跑完。
  9. 锁被占着、docker 又用不了：不排队，马上以 1 退出，没有 `docker compose` 调用，前一份不受影响（design.md D15，独立复查后补）。
  注意：非交互 bash 的后台任务会忽略 SIGINT，被测脚本就收不到，证明脚本要 `set -m`；60 轮用假的 `lockf`、`sleep` 缩短每轮时间，内部仍调真的锁；整份在一分钟左右跑完；临时目录用 `mktemp -d`，退出时只清自己的目录和进程。
- GREEN: 改 e2e.sh，八条全过；arch.md 那一行末尾补「同一台电脑一次只跑一份，后来的自动排队」。
- Verify: `bash scripts/tests/e2e-lock.sh` 连跑两次都全过；`bash -n scripts/e2e.sh scripts/tests/e2e-lock.sh`；有 `shellcheck` 就跑。
- Commit: `fix(e2e): queue runs on one machine and leave other stacks alone`

## Review Focus

- 有没有任何一条退出路径会在没起过容器时执行 `down`。
- 收到信号时正好在取锁与 `up` 之间。
- `set -e` 下取锁失败的返回码会不会让脚本提前退出。
- 锁要在 `down` 做完以后才放开。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1、1.2、1.3 | Task 1 |
