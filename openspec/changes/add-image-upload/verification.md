# Verification

## 实现证据

### Task 2：存储适配器与本地 S3（2026-12-29）

- 后端镜像大小（`docker image ls curryxu-api:local`，DISK USAGE / CONTENT SIZE）：加 boto3 前 370MB；`make build` 后 426MB / 97.1MB，增加 56MB。
- `make dev`（独立 compose 项目）：postgres 与 s3 健康，迁移通过，api `/readyz` 200，首页 200，本地桶 `curryxu-media-local` 已建；经适配器对替身做写、读、复制、删往返符合预期。
- compose 的 `api` 服务（`--profile full`）：健康，启动时经 `http://s3:5000` 建桶。
- `make check`（退出码 0）：后端 pytest 408 passed；前端 vitest 42 个文件、806 passed；ruff、mypy、eslint、prettier、tsc、build、deploy-check 通过。
- `make e2e` 本任务没有运行。
- 未验：「`make dev` 能上传」要等上传接口。
