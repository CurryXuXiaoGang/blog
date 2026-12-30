# Verification: fix-api-memory-growth

## Implementation Evidence

时间 2026-12-30。代码提交 `68e7494`、`1ab7ceb`。本机为 colima，内核与 Fargate 不同。构建与启动容器的命令都在 `lockf -k -t 3600 /tmp/curryxu-full-check.lock` 之下。

### 新检查先失败后通过（`scripts/check-web-image.sh`）

改前（只加用例，Dockerfile 未改），退出 1，只有这一行失败：

```
失败 ⑥转发 后端容器里的进程不写编译缓存 / 容器里新起的进程不写编译缓存：sys.dont_write_bytecode=False，期望 True
```

加 `PYTHONDONTWRITEBYTECODE=1` 后退出 0，全部「通过」。第二个场景的用例（`1ab7ceb`）证明的是本来就成立的行为，没有单独的失败运行。

### 一次性测量（design D3）

容器用 `--no-healthcheck` 启动，一次检查 = `docker exec` 执行任务定义里后端的那条命令。改前镜像由 `3084b72` 的 Dockerfile 构建。

命令（`CHECK` = `import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz')`，数据库指向无人监听的端口）：

```
docker run -d --no-healthcheck -e DATABASE_URL=… <镜像> uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000
docker exec <容器> python -c "$CHECK"                       # 就绪后等 10 s，再连做 120 次
docker exec <容器> cat /sys/fs/cgroup/memory.stat           # 前后各读一次
docker update --memory <上限> --memory-swap <上限> <容器>    # 仅内存上限一项
docker exec -d <容器> sh -c 'while true; do python -c "<CHECK>" && echo >>/tmp/ok || echo >>/tmp/bad; done'
```

内存上限一项每 15 s 读一次 `memory.current`、`memory.stat`、`memory.events` 与成功、失败计数。

120 次检查前后（字节）：

| 镜像 | `slab_reclaimable` | `anon` | `memory.current` | 耗时 |
|---|---|---|---|---|
| 改前 | 1840808 → 5665160（+3824352，约 3.6 MiB） | 0 | +3866624 | 27 s |
| 改后 | 1631392 → 1634944（+3552） | +4096 | +8192 | 26 s |

`docker exec` 起的进程在改后镜像里读到 `PYTHONDONTWRITEBYTECODE=1`，即继承镜像 `ENV`。ECS 上的健康检查进程没有实测。

内存上限（改前镜像，上限 150343680 字节 = 启动后用量 + 40 MiB，容器内连续检查 180 s）：

| 时间 | 成功检查数 | `slab_reclaimable` | `memory.current` | `memory.events` |
|---|---|---|---|---|
| 15 s | 95 | 4925376 | 124559360 | max 0 |
| 120 s | 771 | 26460720 | 146886656 | max 0 |
| 135 s | 868 | 2411040 | 122777600 | max 1，oom 0 |
| 180 s | 1170 | 12028760 | 131592192 | max 1，oom 0，oom_kill 0 |

看到的是：顶到上限后内核自动回收 slab，容器没有被杀，检查失败 0 次。只代表本机内核、这个上限和这种压测节奏，线上 Fargate 是否同样回收没有测。

### 全量检查

`lockf -k -t 3600 /tmp/curryxu-full-check.lock make check`，代码在 `1ab7ceb`，跑 1 次，退出 0，失败 0 次：接口契约通过；ruff、eslint、prettier、mypy、tsc 通过；pytest 610 passed；vitest 1839 passed（57 个文件）；前端与两个镜像构建成功；`deploy-check` 通过（脚本测试 129 / 0，`check-web-image.sh` 各项「通过」）。actionlint 未安装，跳过。`make e2e` 没有在本机跑，由 PR 上的 CI 跑。

上面这次 `make check` 是在合入 `origin/main` 之前的提交上跑的。之后以普通 merge 合入 `19f4028`（无冲突），本机只重跑了 `lockf -k -t 3600 /tmp/curryxu-full-check.lock scripts/check-web-image.sh`：退出 0，各项「通过」（含上表两条）。合并后的完整 `make check` 与 `make e2e` 由 PR 上的 CI 跑。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 容器里新起的进程不写编译缓存 | `check-web-image.sh`「⑥转发 后端容器里的进程不写编译缓存 / 容器里新起的进程不写编译缓存」 |
| 不写编译缓存时健康检查仍通过 | 同脚本「⑥转发 后端容器里的进程不写编译缓存 / 不写编译缓存时健康检查仍通过」 |

### 基线自检

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 | 上面的 `make check` | 符合（e2e 待 CI） |
| arch.md §4 注释只写为什么 | Dockerfile 与脚本的两处注释都写原因 | 符合 |
| arch.md §5 可追溯 | 上表 | 符合 |
| arch.md §3、§8、§10 | 代码改动只有 `apps/api/Dockerfile` 与 `scripts/check-web-image.sh`；健康检查、目录、依赖、`deploy/` 不变 | 符合 |
| docs/baseline/design.md、prod.md §8 | 不涉及界面与数据 | 不适用 |

### 结论范围

这个改动消掉本机测到的这一处增长。线上涨幅约三成原因不明，上线后看走势。
