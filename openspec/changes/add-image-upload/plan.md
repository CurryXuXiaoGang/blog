# Implementation Plan: add-image-upload

Spec: openspec/changes/add-image-upload/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 作者在写作页直接上传图片，只有已发布文章的图片对外。

**Architecture:** 浏览器缩小并重新编码后 `PUT` 给 api；api 剔除附带信息、存进私有桶；读者经 `/media/<名字>` 由 api 按当前公开正文放行。图片地址进正文，不建引用表。

**Tech Stack:** Next 16、FastAPI、SQLAlchemy 异步、PostgreSQL、boto3、moto、CloudFormation。

## Global Constraints

每个任务都隐含以下各条。出处见括号。

- 绿灯 = `make check` 通过；端到端 = `make e2e`（arch §2）。测试不得访问真实的 AWS 资源与外部服务（arch §2）。
- TDD：先写失败测试并确认按预期失败；纯配置、纯文档、纯样式可例外，须写明原因与替代验证（sdd-standard §4）。
- 每个 Scenario 至少一个自动化测试，测试名包含 Requirement 或 Scenario 的名称（arch §5）。不 mock 数据库（arch §5）。
- `content` 只能依赖 `core`；`routers → services → repositories → models`；SQL 只在 `repositories`（arch §3）。
- 前端后端调用经 `lib/` 里生成的接口客户端（arch §3）；`features` 之间只经 `index.ts`。
- 错误响应 `application/problem+json`；列表分页 `page`、`page_size`（默认 10，最大 50）（arch §3）。
- 表带 `created_at`、`updated_at`，时间 `timestamptz`；已应用的迁移不得修改（arch §3）。
- 所有外部调用必须设置超时；异步路径里不做阻塞调用；日志不含令牌与完整请求体（arch §4）。
- ruff、mypy strict、TS strict、禁止 `any`；注释只写「为什么」（arch §4）。
- 可点区域 44×44；320px 无横向滚动条；图片有 `alt`、写明宽高、懒加载；进度用 live region（design 基线）。
- 只有 `/api/v1/admin/` 读 `cx_access`（arch §7）。
- 依赖要锁版本；Docker 镜像不用 `latest`（arch §4）。
- 提交用 Conventional Commits；仓库公开，不写邮箱、账号 ID、密钥、本机路径。

数值（specs 与 design）：单张 ≤5 MB（5 × 1024 × 1024）；非 GIF 宽 ≤1600、总像素 ≤8 000 000；GIF 两边 ≤4096；原文件 ≤40 MB；一次 ≤10 张；每个 Asia/Shanghai 自然日新传 50 张；总量 2 GB（2 × 1024³，含可恢复的）；八成提示；公开读取每日 3 GB（3 × 1024³）；删除后 30 天内可恢复；其余写作接口请求体仍限 1 MB；JPEG 质量 0.85（超限 PNG 改 JPEG 用 0.9）。

## Review Focus

1. iOS 画布超限时静默画不出来：应报错，不传空白图（Task 7 测试）。
2. 上传还没完就离开这篇文章：结果不得插进另一篇（Task 8 测试）。
3. 插入会让正文超过 100 000 字符：不插入，提示「正文太长，插不进图片」（Task 8 测试）。
4. 上传中作者手动删掉了那段图片语法：完成后不重新插入，改描述无效果（Task 8 测试）。
5. 描述里输入 `]`、`[`、换行：剔除，图片语法不被弄坏（Task 8 测试）。

## Tasks

### Task 1: 部署模板与脚本
- OpenSpec tasks: 1.1
- Proves: media / 删除基础设施时保留图片 / 桶的设置
- Files: Modify `deploy/cfn/base.yaml`、`deploy/cfn/app.yaml`、`deploy/cfn/ci.yaml`、`deploy/release.sh`、`deploy/rollback.sh`、`deploy/tests/assert_templates.py`、`deploy/tests/run.sh` 覆盖到的脚本测试、`README.md`
- Interfaces:
  - base 输出 `MediaBucketName`、`TaskRoleArn`（导出名 `${ProjectName}-base-TaskRoleArn`）
  - app 参数 `TaskRoleArn`、`MediaBucketName`，默认 `''`；容器环境变量 `MEDIA_BUCKET`
- RED: `assert_templates.py` 加 `test_media_bucket_private_encrypted_retained`、`test_task_role_object_access_only`（动作集合恰为 `s3:GetObject`、`s3:PutObject`、`s3:DeleteObject`，资源只有本桶 `/*`）、`test_app_task_role_condition`、`test_ci_passrole_includes_task_role`；改写 `test_no_deletion_policy_retain`（只有图片桶可以且必须 `Retain`）、只允许一个 IAM 角色的断言、`test_app_api_environment_and_secrets_exact`。失败原因：资源不存在
- GREEN: 按 design D15、D16。桶名 `!Sub 'curryxu-blog-media-${AWS::AccountId}-${AWS::Region}'`；阻止四项公开访问、SSE-S3、`BucketOwnerEnforced`、拒绝 `aws:SecureTransport=false`、`DeletionPolicy` 与 `UpdateReplacePolicy` 为 `Retain`、前缀 `trash/` 30 天过期、标签与其他资源一致。`release.sh` 缺任一输出时用现有的 `die` 文案停在构建前；`rollback.sh` 同样传这两个参数
- Verify: `make deploy-check` → 通过

### Task 2: 存储适配器与本地 S3
- OpenSpec tasks: 1.2
- Proves: media / 上传可安全重试 / 存储不可用（适配器一层）
- Files: Create `apps/api/app/core/storage.py`、`apps/api/tests/integration/test_storage.py`；Modify `apps/api/app/core/config.py`、`apps/api/app/main.py`、`apps/api/pyproject.toml`、`apps/api/uv.lock`、`docker-compose.yml`、`scripts/dev.sh`、`scripts/e2e.sh`、`Makefile`（如需传端口）、`docs/baseline/arch.md`（§2 本地运行一行的「MinIO」改为 moto）
- Interfaces:
  - `Settings.media_bucket: str | None`、`Settings.s3_endpoint_url: str | None`、`Settings.aws_region: str = "ap-southeast-1"`
  - `class ObjectStorage(bucket: str | None, *, endpoint_url: str | None, region: str)`：`async put(key: str, data: bytes, content_type: str) -> None`、`async get(key: str) -> bytes | None`、`async copy(source: str, target: str) -> bool`、`async delete(key: str) -> None`、`async ensure_bucket() -> None`
  - `class StorageUnavailable(ServiceUnavailableError)`，消息「图片存储暂时不可用」，`extra={"code": "storage_unavailable"}`
  - `app.state.storage: ObjectStorage`
- RED: `test_storage.py`（进程内 `moto.mock_aws`，端点 `http://s3.invalid` 配 `MOTO_S3_CUSTOM_ENDPOINTS`，D26）：非生产没设端点时抛 `StorageUnavailable` 且不发请求；mock 没生效时请求连不出去；测试、`make dev`、`make e2e` 用假凭据，`AWS_CONFIG_FILE`、`AWS_SHARED_CREDENTIALS_FILE` 指到不存在的路径、清掉 `AWS_PROFILE`、`AWS_EC2_METADATA_DISABLED=true`（有用例）；往返一致；`get` 缺失键与 AccessDenied 都返回 `None`；`copy` 缺源返回 `False`；`bucket=None` 与端点连不上时抛 `StorageUnavailable`。失败原因：模块不存在
- GREEN: boto3 经 `asyncio.to_thread`；`connect_timeout=3`、`read_timeout=10`、总尝试 2 次；`get` 用信号量限 8 个并发。`ensure_bucket` 只在非生产且设了端点时于 lifespan 调用。运行依赖加 `boto3`（Apache-2.0），开发依赖加 `moto[s3]==5.2.7`；mypy 对 `boto3`、`botocore` 配 `ignore_missing_imports`。compose 加服务 `s3`（`motoserver/moto:5.2.7`，发布 `127.0.0.1:${S3_PORT:-9100}`，容器内端口 5000，带 healthcheck；不用宿主 5000，macOS 占用它）；api 服务与 `dev.sh` 设 `MEDIA_BUCKET`、`S3_ENDPOINT_URL` 和占位凭据（值 `local`）；`dev.sh` 一并启动 `s3`；`e2e.sh` 设 `S3_PORT=9200`
- Verify: `cd apps/api && uv run pytest tests/integration/test_storage.py` → 全过；`make dev` 启动无错；把镜像构建前后的大小记进 verification.md

### Task 3: 图片检查与剔除附带信息
- OpenSpec tasks: 2.1
- Proves: media / 可接受的图片 / 不合格内容；media / 去掉附带信息 / 带 GPS 的照片、动图保留动画
- Files: Create `apps/api/app/core/images.py`、`apps/api/tests/unit/test_images.py`、`apps/api/tests/image_samples.py`（用字节构造样本，不提交真实照片）
- Interfaces:
  - `@dataclass(frozen=True) class CleanImage: ext: Literal["jpg", "png", "webp", "gif"]; width: int; height: int; data: bytes`
  - `clean_image(data: bytes) -> CleanImage`，拒绝时抛 `ValidationFailed([...])`，`field="file"`，code 与消息：`unsupported_type`「只支持 JPEG、PNG、WebP、GIF」、`animated`「会动的图片只支持 GIF」、`too_large_dimensions`「图片尺寸超出限制」、`corrupt`「图片文件不完整」
  - `image_samples.py`：`jpeg(w, h, *, exif_gps=False, comment=False, trailing=b"")`、`png(w, h, *, text=False, exif=False, animated=False)`、`webp(w, h, *, exif=False, animated=False)`、`gif(w, h, *, frames=1, comment=False) -> bytes`
- RED: `test_可接受的图片_各类型读出宽高`、`test_可接受的图片_拒绝SVG文本动画与超尺寸`（含宽 1601 的 PNG、4097 的 GIF、800 万像素超 1）、`test_去掉附带信息_输出不含EXIF文本块注释和尾部数据`、`test_去掉附带信息_动图仍是3帧并循环`、`test_截断的文件_报corrupt而不是500`（逐个前缀长度喂入，只允许 `ValidationFailed` 或成功）
- GREEN: 白名单保留，其余丢弃；文件结束标记之后的字节丢弃。JPEG：APP0、APP2(ICC_PROFILE)、APP14、DQT、DHT、SOFn、DRI、SOS 与扫描数据。PNG：IHDR、PLTE、IDAT、IEND、tRNS、gAMA、cHRM、sRGB、iCCP、sBIT、pHYs、bKGD；见 acTL 即 `animated`。WebP：VP8、VP8L、VP8X、ALPH、ICCP，清 VP8X 的 EXIF、XMP 标志并重写 RIFF 长度；见 ANIM、ANMF 即 `animated`。GIF：图像块、图形控制扩展、NETSCAPE2.0 循环扩展
- Verify: `cd apps/api && uv run pytest tests/unit/test_images.py` → 全过

### Task 4: `media` 表、上传接口与上限
- OpenSpec tasks: 2.2
- Proves: media / 只有作者能上传和管理图片（上传部分）；media / 可接受的图片 / 合格图片；media / 上传可安全重试；media / 图片地址稳定 / 地址形式；media / 上传上限
- Files: Create `apps/api/app/content/media/{__init__,models,schemas,repositories,service,router}.py`、`apps/api/app/core/quota/{__init__,repositories}.py`（D23）、`apps/api/alembic/versions/20261229_0008_media.py`、`apps/api/tests/integration/test_media_upload.py`；Modify `apps/api/app/models.py`、`app/router.py`、`app/main.py`、`app/core/admin.py`；重生成 `apps/api/openapi.json` 与 `apps/web/src/lib/api-client/`
- Interfaces:
  - 表 `media`：`id uuid` 主键、`ext text`、`width int`、`height int`、`size_bytes int`、`deleted_at timestamptz null`、`created_at`、`updated_at`
  - `media_url(media) -> str` = `/media/{id.hex}-{width}x{height}.{ext}`
  - `PUT /api/v1/admin/media/{media_id}`，请求体为图片字节（`openapi_extra` 声明 `application/octet-stream` 二进制）→ 201 或 200 `AdminMedia{id, url, width, height, sizeBytes, usage}`；`MediaUsage{totalBytes, totalLimitBytes, todayCount, dailyLimit}`
  - `lock_quota(session: AsyncSession, name: str) -> None`（事务级建议锁）
  - `app.state.clock: Callable[[], datetime]`（UTC），测试替换它
- RED: `test_media_upload.py`（`build_app(..., media_bucket=...)` + `mock_aws` + `admin_client`）：未登录 401、非作者 403 `not_author`、错误 Origin 403 且条数不变；1600×1200 返回 201 与地址正则；同编号再传 200 且条数 1；存储故障 503 且无记录、恢复后成功；1.5 MB 图片能过、5 MB 加 1 字节 413（带与不带 `Content-Length` 各一）；其他写作接口 1 MB 加 1 仍 413；第 49 张后并发两个得到一个 201、一个 429「今天已传满 50 张，明天 00:00 后恢复」；总量不足 409 `storage_full`「删掉不用的图片，30 天后腾出空间」并带已用量；时钟拨到次日 00:00（Asia/Shanghai）可再传
- GREEN: 顺序：`lock_quota(session, "media")` → 同编号已在（未删除则 200，已删除则 409 `id_in_use`）→ 查张数与总量 → `clean_image` → `storage.put(f"media/{id.hex}.{ext}")` → 插入 → 提交。路由用 `request.stream()` 累计字节，超 5 MB 即 413。`core/admin.py` 的 `_AdminResponses` 仅对 `PUT /api/v1/admin/media/*` 把上限换成 5 MB。总量与当日张数不计删除超过 30 天的记录进总量
- 并发测试不能用 `overlap.py` 的表锁（锁错了表）：在测试里先用 `db_session` 拿同名建议锁，等 `pg_locks` 出现两个等待者再提交
- Verify: `cd apps/api && uv run pytest tests/integration/test_media_upload.py` → 全过；`make api-client` 后 `make api-contract` 通过

### Task 5: 读取、可见性、流量上限与发布核对
- OpenSpec tasks: 3.1、3.2
- Proves: media / 只有已发布文章的图片对外；公开读取不涉及登录；读者流量上限；post-authoring / 发布时图片必须在
- Files: Create `apps/api/tests/integration/test_media_serving.py`；Modify `content/media/{repositories,service,router}.py`、`app/router.py`、`app/content/admin_service.py`、`app/core/quota/__init__.py`、`apps/web/next.config.ts`
- Interfaces:
  - `GET /api/v1/media/{name}`（公开）、`GET /api/v1/admin/media/{media_id}/content`（作者）
  - `class DailyByteCounter(limit: int)`：`allow(size: int, now: datetime) -> bool`，按 Asia/Shanghai 日期归零
  - `local_media_ids(body: str) -> set[uuid.UUID]`
- RED: 草稿、下线、未「更新」的修改、不存在四种地址响应体相同且 404 `no-store`；两篇共用先后下线得 200、404；带有效 `cx_access` 访问草稿图 404，假公钥端点零请求，`caplog` 里无令牌；200 带 `ETag`、`Cache-Control: no-cache`、`X-Content-Type-Options: nosniff`；`If-None-Match` 得 304 且不读桶，下线后 404；名字里宽高或扩展名不符得 404；把计数器上限调小：超限 503 带 `Retry-After`、304 照常、次日 200；作者接口对草稿图 200、带 `Cross-Origin-Resource-Policy: same-origin` 与 `private, no-store`，未登录 401，非作者对存在与不存在两种编号响应相同；发布含缺失或已删除图片的正文得 400 `validation_failed`、字段 `bodyMarkdown`、code `missing_image`、消息「正文里有没传上去或已删除的图片」，保存同样正文成功，删掉引用后发布成功
- GREEN: 可见 = 未删除且 `EXISTS(Post.status='published' AND body_markdown 含 '/media/<hex>')`，查询在仓储层。304 不计数。`next.config.ts` 的 rewrites 加 `{ source: '/media/:name', destination: `${api}/api/v1/media/:name` }`。`publish()` 在 `_check_publishable` 之后异步核对
- Verify: `cd apps/api && uv run pytest tests/integration/test_media_serving.py` → 全过

### Task 6: 列表、删除、恢复接口
- OpenSpec tasks: 4.1
- Proves: media / 删除与恢复；media / 只有作者能上传和管理图片（其余接口）
- Files: Create `apps/api/tests/integration/test_media_library.py`；Modify `content/media/{schemas,repositories,service,router}.py`；重生成接口客户端
- Interfaces:
  - `GET /api/v1/admin/media?page&page_size` → `AdminMediaPage{items, page, pageSize, total, usage}`；项 `AdminMediaItem{id, url, width, height, sizeBytes, createdAt, deletedAt: datetime | None, alt: str, posts: list[{id, title, published: bool}]}`；分页字段名与现有 `AdminPostPage` 一致
  - `POST /api/v1/admin/media/{media_id}/delete` → 204；`POST /api/v1/admin/media/{media_id}/restore` → 200 `AdminMedia`
- RED: 按上传时间倒序与分页；`posts` 含草稿工作稿与公开正文的引用，`published` 只看公开正文；`alt` 取引用正文里第一个非空替代文字；删除后公开与作者读取都 404（例外：图片页带 `?deleted=true` 的作者读取，30 天内仍返回原图，见 design D39）；恢复后字节相同、文章未改；31 天前删除的恢复 410「这张图片已经找不回」且不在列表、不计总量；复制失败时删除返回 503 且记录未标删；删原对象失败仍 204 且读取 404；恢复时 `trash/` 里没有对象得 410；无人引用的图片不会被任何接口自动删除
- GREEN: 删除顺序：锁行 → `copy(media/…, trash/…)` → 提交 `deleted_at` → `delete(media/…)`（失败只记日志）。恢复：锁行 → 期限 → `copy(trash/…, media/…)` → 清 `deleted_at` → 删 `trash/` 对象
- Verify: `cd apps/api && uv run pytest tests/integration/test_media_library.py` → 全过；`make api-contract` 通过

### Task 7: 浏览器里处理图片
- OpenSpec tasks: 5.1
- Proves: media / 浏览器先处理再上传
- Files: Create `apps/web/src/features/post-authoring/processImage.ts`、`processImage.test.ts`；Create `apps/web/e2e/image-processing.spec.ts`（在 Task 8 接上界面后补真实画布断言）
- Interfaces:
  - `targetSize(width: number, height: number): { width: number; height: number }`
  - `sniff(bytes: Uint8Array): 'jpeg' | 'png' | 'webp' | 'gif' | 'animated' | 'svg' | 'other'`
  - `processImage(file: File): Promise<{ ok: true; blob: Blob; width: number; height: number; ext: 'jpg' | 'png' | 'gif' } | { ok: false; message: string }>`
  - `ACCEPT = 'image/jpeg,image/png,image/webp,image/gif'`
- RED: `targetSize(4032, 3024)` → 1600×1200；`(1179, 2556)` 不变；`(1600, 6000)` 缩到总像素 ≤8 000 000 且比例不变；SVG、APNG、动画 WebP 被拒且不解码；超过 40 MB 被拒；解码失败返回「这个浏览器读不了这种图片，请换成 JPG 或 PNG」；GIF 原字节返回，超 5 MB 拒绝；PNG 输出超 5 MB 时改 `image/jpeg` 0.9 并先铺白；画布读回探针失败时返回错误而不是 blob
- GREEN: `<img>` + `decode()` 后 `drawImage`（默认 sRGB）；编码前在右下角写一个像素并读回，再清掉；PNG 输入 → `image/png`，其余静态 → `image/jpeg` 0.85；`toBlob` 返回 `null` 视为失败；用完 `revokeObjectURL` 并把画布尺寸置 0
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring/processImage.test.ts` → 全过

### Task 8: 写作页插入与上传状态
- OpenSpec tasks: 5.2、5.3、6.2（焦点部分）
- Proves: post-authoring / 在写作页插入图片；上传进度与失败；填写描述文字；保存冲突后焦点不丢；media / 上传上限（八成提示，写作页）
- Files: Create `apps/web/src/features/post-authoring/{uploadQueue.ts,uploadQueue.test.ts,ImagePanel.tsx,ImagePanel.test.tsx,imageMarkdown.ts,imageMarkdown.test.ts}`、`apps/web/e2e/write-images.spec.ts`；Modify `Editor.tsx`、`Field.tsx`（加可选 `inputRef`）、`Actions.tsx`、`confirmText.ts`、`write.module.css`、`apps/web/src/lib/admin-api.ts`（带出已知错误码的中文原因，D25）
- Interfaces:
  - `createAdminApi().uploadImage(id: string, blob: Blob): Promise<AdminResult<AdminMedia>>`（超时 60 秒，不用现有 `options()` 的 10 秒）、`.images(page: number, pageSize?: number)`
  - `insertImage(input: HTMLTextAreaElement, url: string): boolean`、`setAlt(body: string, url: string, alt: string): string`、`removeImage(body: string, url: string): string`（缺描述张数沿用 `confirmText.ts` 的 `missingAltCount`，D22）
  - `createUploadQueue(deps)`：项 `{ id, name, status: 'processing' | 'waiting' | 'uploading' | 'done' | 'failed', message?, url? }`；`add(files: File[])`、`retry(id)`、`remove(id)`、`pending(): boolean`、`dispose()`
- RED:
  - `imageMarkdown.test.ts`：在光标处插入 `![](url)` 并独占一行；`setAlt` 剔除 `[`、`]`、换行；`removeImage` 只删那一段；超过 100 000 字符时 `insertImage` 返回 `false`
  - `uploadQueue.test.ts`：依次处理与上传；插入发生在上传请求之前；11 张一张不插、提示「一次最多 10 张」；`dispose()` 后回来的结果不插入；语法已被手动删掉时不重插
  - `ImagePanel.test.tsx`：状态项在 live region；失败项「重试」「从正文删掉」；`login_required` 显示新标签页登录链接并保留队列；组字期间不插、组字结束后插；`readOnly` 时按钮不可用；粘贴纯文字不发上传；用量 ≥80% 有提示
  - `Actions.test.tsx`：键盘保存遇到冲突后焦点在页面标题、`scrollY` 不变；返回前已点进正文则焦点不动
  - 发布确认框含「有 2 张图片没写描述」且没有「缺替代文字」（改 `confirmText.test.ts`、`write-publish.spec.ts` 的旧文字，D22）
  - `write-images.spec.ts`：多选两张后继续打字，自动保存内容与输入框一致；断网失败后重试，图片总数 1；插入后发布，读者页可见；离开页面有提示
- GREEN: 插入走 `setRangeText` 后 `dispatchEvent(new Event('input', { bubbles: true }))`。文件框 `accept={ACCEPT} multiple`，按钮文字「插入图片」，拖入与粘贴监听挂在正文框上。离开提示改现有那一处：`installLeaveGuard(() => opened.state.dirty || pendingUploads.current())`，不另装第二个守卫。冲突后调现有 `heading.rescue()`。错误文案：网络「没传上去」，429、409、413 与校验错误用接口返回的中文
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-authoring` 与 `make e2e E2E_ARGS="e2e/write-images.spec.ts e2e/image-processing.spec.ts"` → 全过
- 实施中由协调者定（2026-12-29），以 design D40、D41 为准：插入前后各一个空行，`insertImage` 返回插入结果或 `null`（放不下时），`removeImage` 连带收掉多出来的空行；拖到正文框外给提示
- 实施中由协调者定（2026-12-29），以 design D34 为准：按钮与状态在正文标签和正文框之间（`Field.tsx` 加 `tools`，新增 `KeepInPlace.tsx`）；「语法已被手动删掉时不重插」扩展为收起、回来再显示；「从正文删掉」与描述框作用于每一处

### Task 9: 阅读页宽高、预览与可点区域
- OpenSpec tasks: 6.1、6.2（可点区域部分）
- Proves: post-reading / 正文图片不让页面跳动、外部图片照常显示；post-authoring / 预览显示未发布的图片、预览里的可点区域
- Files: Modify `apps/web/src/features/post-reading/renderMarkdown.tsx`、`apps/web/src/features/post-authoring/Preview.tsx`、`PreviewPane.tsx`、`Editor.tsx`（传续期地址，D25）、`write.module.css`；Test `renderMarkdown` 现有测试文件、`Preview.test.tsx`；Create `apps/web/e2e/post-images.spec.ts`
- Interfaces: `renderMarkdown(source: string, options?: { imageSrc?: (src: string) => string })`
- RED: 本站地址得到 `width`、`height`、`loading="lazy"`；外部地址不加宽高、不改；`imageSrc` 只在预览把 `/media/<hex>-…` 换成 `/api/v1/admin/media/<uuid>/content`；预览图 401 时续期一次后重载，仍失败显示描述文字；e2e：拦图片 3 秒后放行，下方段落纵坐标差 0（375px），3000px 外部图在 320px 无横向滚动；404 时显示描述；草稿预览可见而公开地址 404；预览里「复制」与目录链接在 320、375、1280 均 ≥44×44；文章页「复制」高度与改动前一致
- GREEN: 在 `annotate()` 里按 `^/media/[0-9a-f]{32}-(\d+)x(\d+)\.(jpg|png|webp|gif)$` 写宽高；地址替换放 `components.img`。可点区域只在预览外层加样式（`write.module.css`），不改 `post.module.css`
- Verify: `pnpm --dir apps/web exec vitest run src/features/post-reading src/features/post-authoring/Preview.test.tsx` 与 `make e2e E2E_ARGS="e2e/post-images.spec.ts"` → 全过

### Task 10: 「图片」页与整体验收
- OpenSpec tasks: 4.2
- Proves: media / 图片页
- Files: Create `apps/web/src/app/write/images/page.tsx`、`apps/web/src/features/post-authoring/{ImageLibrary.tsx,ImageLibrary.test.tsx}`、`apps/web/e2e/write-image-library.spec.ts`；Modify `apps/web/src/features/post-authoring/PostTable.tsx`（入口链接，D24）、`apps/web/next.config.ts`（`/write/images` 加 `frame-ancestors 'none'`）、`features/post-authoring/index.ts`、`admin-api.ts`（`removeImage`、`restoreImage`）
- Interfaces: 用 Task 6 的接口；缩略图 `src` 为作者读取接口
- RED: 空状态「还没有图片」；失败「图片列表读不出来」与「重试」；删除确认列出文章名并写「读者马上看不到这张图」「30 天内可以恢复」，「先不删」不发请求；可恢复项有「恢复」；显示已用总量与八成提示；未登录与非作者走现有写作页的提示；e2e：320px 无横向滚动、按钮 ≥44×44、axe 无 serious / critical
- GREEN: 照 `app/write/page.tsx` 的结构与现有 `ConfirmDialog`，分页默认 10
- Verify: `make check` 与 `make e2e` → 全过；输出摘要写入 verification.md

## Coverage: tasks.md → Plan Task
| tasks.md | Plan Task |
|---|---|
| 1.1 | Task 1 |
| 1.2 | Task 2 |
| 2.1 | Task 3 |
| 2.2 | Task 4 |
| 3.1 | Task 5 |
| 3.2 | Task 5 |
| 4.1 | Task 6 |
| 4.2 | Task 10 |
| 5.1 | Task 7 |
| 5.2 | Task 8 |
| 5.3 | Task 8 |
| 6.1 | Task 9 |
| 6.2 | Task 8、Task 9 |
