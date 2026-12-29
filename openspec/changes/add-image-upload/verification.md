# Verification

## 实现证据

### Task 2：存储适配器与本地 S3（2026-12-29）

- 后端镜像大小（`docker image ls curryxu-api:local`，DISK USAGE / CONTENT SIZE）：加 boto3 前 370MB；`make build` 后 426MB / 97.1MB，增加 56MB。
- `make dev`（独立 compose 项目）：postgres 与 s3 健康，迁移通过，api `/readyz` 200，首页 200，本地桶 `curryxu-media-local` 已建；经适配器对替身做写、读、复制、删往返符合预期。
- compose 的 `api` 服务（`--profile full`）：健康，启动时经 `http://s3:5000` 建桶。
- `make check`（退出码 0）：后端 pytest 408 passed；前端 vitest 42 个文件、806 passed；ruff、mypy、eslint、prettier、tsc、build、deploy-check 通过。
- `make e2e` 本任务没有运行。
- 未验：「`make dev` 能上传」要等上传接口。

### 事件记录：一次很可能发到真实 S3 的请求（2026-12-29，Task 2）

- 经过：为验证一个用例，临时去掉了「非生产没设端点就当作没有配置存储」的规则，让该用例跑了一次。
- 影响：很可能有一个 `put_object` 发到了真实 S3（ap-southeast-1）：占位凭据 `local`、测试用桶名、键 `k`、空内容；没有用到任何真实凭据。
- 依据与局限：以上是按当时的代码推断的；没有抓包，也没有保留错误输出，S3 返回了什么不知道。没有为查明而重跑。
- 处置：测试进程、`make dev`、`make e2e` 的脚本和 compose 的 `api` 服务都设 `AWS_ENDPOINT_URL_S3=http://s3.invalid`，没给端点的客户端连不出去（有用例）。以后临时改坏「不许连出去」的规则前，先确认改坏后仍然连不出去。

### Task 10：「图片」页与整体验收（2026-12-29）

- 先失败：`npx vitest run ImageLibrary PostTable admin-api next-config`，4 个文件失败（`ImageLibrary` 模块不存在；删除与恢复接口、`/write/images` 的 frame-ancestors、写作页入口共 4 条用例不通过）；实现后通过。
- e2e 尺寸检查能否失败：临时把「图片」页按钮改成 400×20，`make e2e E2E_ARGS="e2e/write-image-library.spec.ts"` 中 320px 用例失败（页面宽 446 > 320，按钮小于 44×44）；还原后通过。无障碍检查没有单独做过改坏验证。
- `make check`：退出码 0；后端 pytest 587 passed；前端 vitest 48 个文件、1001 passed；`deploy-check` 与网站镜像检查通过。
- `make e2e`：退出码 0；320 passed、10 skipped（18.4 分钟，运行时本机负载很高，1 分钟负载曾到 74）；含 `write-image-library.spec.ts` 3 条。
- 评审修复第 1 轮（确认框先重读列表、已删除卡片补描述与尺寸大小）：改实现前 `npx vitest run ImageLibrary` 8 条失败、16 条通过；改后 `ImageLibrary`、`ConfirmDialog`、`PostTable` 60 passed，eslint、tsc、prettier 通过；`make e2e E2E_ARGS="e2e/write-image-library.spec.ts"` 3 passed。本轮之后没有重跑全量 `make check` 与 `make e2e`。
