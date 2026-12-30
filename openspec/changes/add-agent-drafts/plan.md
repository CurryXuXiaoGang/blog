# Implementation Plan: add-agent-drafts

> REQUIRED SUB-SKILL: superpowers:subagent-driven-development；每个 Task 走 superpowers:test-driven-development。

Spec: openspec/changes/add-agent-drafts/
Execution: superpowers:subagent-driven-development（禁止 Native / executing-plans）
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 机器人一条命令把图文存成博客草稿。
**Architecture:** 工具向图片桶 `inbox/` 放一个 zip；api 每 60 秒处理一轮，复用 `MediaService.upload` 与 `AdminService.create`，结果写到 `inbox-results/`。
**Tech Stack:** 现有依赖（FastAPI、SQLAlchemy、boto3、moto、CloudFormation），不新增。

## Global Constraints

- 「绿灯 = `make check` 通过。」（arch §2）
- 「测试**不得访问真实的 AWS 资源、外部服务与 AI**」（arch §2）
- 「`repositories` 是**唯一**发 SQL 的地方。」「`services` 放业务规则，不依赖 FastAPI。」（arch §3）
- 「所有外部调用（HTTP、AI、邮件）**必须设置超时**。」「禁止：`print` 调试、字符串拼接 SQL、在异步路径里做阻塞调用」（arch §4）
- 「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」（arch §5）
- 「TDD：每个 plan Task 都按 RED → GREEN → 重构推进」（sdd-standard §4）
- 仓库公开：不写邮箱、AWS 账号 ID、密钥、本机路径，不写看起来像密钥的字符串；写「这条通道最多只能存草稿」。
- 不改错误响应结构、「今天已传满」的代码、/write 页面。不调用真实 AWS，不推送。
- 重命令一行一个、一次一个：`lockf -k -t 3600 /tmp/curryxu-full-check.lock make <目标>`（不删锁文件）。

下文路径省略 `apps/api/` 前缀的：`app/…`、`tests/…`、`scripts/…`。单测命令在 `apps/api` 下运行 `uv run pytest <文件>`，RED 预期为导入或断言失败，GREEN 预期全部通过。每个 Task 末尾提交一次（`feat:` / `test:` / `docs:`）。

## Review Focus

1. 文件夹里有 `.DS_Store` 等点文件 → 工具忽略，不当成多余图片（Task 8）。
2. `manifest.json` 带 BOM → 正常读取（Task 2）。
3. 清单字段类型不对（标题是数字、images 是数组）或 `body.md` 不是 UTF-8 → 「拒绝」，不是崩溃（Task 2）。
4. 两个占位名指向内容相同的两个文件 → 只存一份图片，两处都换成它（Task 3）。
5. 上传或读结果时网络失败 → 工具只打印错误代码，不打印堆栈与请求细节（Task 8）。

## Tasks

### Task 1: 图片的方向与尺寸读取
- OpenSpec tasks: 1.1
- Proves: agent-drafts / 图片按现有规则处理 / 带旋转标记的照片
- Files: Modify `app/core/images.py`；Test `tests/unit/test_images.py`、`tests/image_samples.py`
- Interfaces: Produces `read_image(data: bytes) -> CleanImage`（解析与清理，不查尺寸上限）、`exif_orientation(data: bytes) -> int`（无标记或读不出返回 1）；`clean_image` 行为不变。
- RED：
```python
@pytest.mark.parametrize("make", [jpeg_oriented, png_oriented, webp_oriented])
def test_图片按现有规则处理_读出拍摄方向(make):
    assert exif_orientation(make(6)) == 6
    assert exif_orientation(make(1)) == 1

def test_图片按现有规则处理_超宽图仍读得出尺寸():
    assert read_image(png(1601, 10)).width == 1601
```
（三个样本构造函数加在 `image_samples.py`。）
- GREEN：`clean_image` = `read_image` + 现有尺寸检查；方向读 JPEG APP1、PNG `eXIf`、WebP `EXIF` 里 TIFF 的 0x0112，两种字节序，每次读取限界。
- Verify：`uv run pytest tests/unit/test_images.py`

### Task 2: 投递包
- OpenSpec tasks: 1.2
- Proves: agent-drafts / 投递包必须完整且合格；图片按现有规则处理 / 超宽图片
- Files: Create `app/content/inbox/__init__.py`、`app/content/inbox/package.py`；Modify `app/content/admin_service.py`（`_check_publishable` 改名 `check_publishable`）；Test `tests/unit/test_draft_package.py`
- Interfaces: Produces
  - 常量 `MAX_PACKAGE_BYTES=20*1024**2`、`MAX_UNPACKED_BYTES=30*1024**2`、`MAX_IMAGES=20`、`MAX_MANIFEST_BYTES=16*1024`、`MAX_BODY_BYTES=512*1024`
  - `PackageImage(placeholder: str, file: str, data: bytes)`、`Package(slug: str, title: str, summary: str, body: str, images: tuple[PackageImage, ...])`（冻结 dataclass）
  - `PackageRejected(Exception)`，`.errors: list[dict[str, str]]`（键 `field`、`code`、`message`；图片的 field 为 `images/<文件名>`）
  - `read_package(data: bytes) -> Package`、`post_id(p: Package) -> uuid.UUID`、`media_id(data: bytes) -> uuid.UUID`、`render_body(body: str, urls: Mapping[str, str]) -> str`
- RED（辅助 `pack(manifest=…, body=…, files=…) -> bytes`）：
```python
def test_投递包必须完整且合格_合格包():
    p = read_package(pack())
    assert (p.slug, p.images[0].placeholder, p.images[0].file) == ("hello", "home", "home-zh.png")

@pytest.mark.parametrize(("data", "field"), [
    (缺文件, "images/home-zh.png"), (多一个文件, "extra.png"), (正文含未列占位名, "body"),
    (列了但正文没用的占位名, "images"), (清单多一个字段, "manifest"), (标题121字, "title"),
    (摘要为空, "summary"), (图21张, "images"), (文件名带目录, "package"), (重名条目, "package"),
    (不是zip, "package"), (超过20MB, "package"), (解开超过30MB, "package"),
    (标题是数字, "manifest"), (images是数组, "manifest"), (正文非UTF8, "body"),
])
def test_投递包必须完整且合格_拒绝(data, field):
    with pytest.raises(PackageRejected) as e:
        read_package(data)
    assert field in [x["field"] for x in e.value.errors]

def test_图片按现有规则处理_超宽逐张列出尺寸():  # 两张超宽图 → 两条，message 含 "1601×10"
def test_图片按现有规则处理_方向标记拒绝():      # code == "rotated"，message 含 "转正"
def test_投递包必须完整且合格_清单带BOM():       # 通过
def test_重复投递_编号只由内容决定():            # 换 zip 时间戳 id 相同；改正文 id 不同
```
- GREEN：
  - 清单键恰为 `version`(=1)、`slug`、`title`、`summary`、`images`；`utf-8-sig` 解码。
  - 占位名正则 `\{\{([a-z0-9_-]{1,40})\}\}`；文件名正则 `[A-Za-z0-9][A-Za-z0-9._-]{0,99}`；占位名与文件一一对应。
  - zip 只许 stored / deflated、无加密；逐条 `read(上限+1)`，不信声明大小。
  - 字段检查：用最长形式的图片地址替换占位名后跑 `check_fields` 与 `check_publishable`（短字段先 strip），错误转成 `PackageRejected`。
  - 每张图：原始与清理后都 ≤5 MB；`clean_image` 失败时超尺寸的 message 写出 `宽×高`，超大的写出 MB 数。
  - `NAMESPACE = uuid.uuid5(uuid.NAMESPACE_URL, "https://blog.curryxu.com/agent-drafts")`；`post_id` 取 slug、title、summary、body、{占位名: 图片 SHA-256} 的键排序 JSON。
- Verify：`uv run pytest tests/unit/test_draft_package.py`

### Task 3: 存成草稿
- OpenSpec tasks: 2.1
- Proves: agent-drafts / 投递的文章存成草稿、地址被占用时不覆盖、重复投递不产生第二份
- Files: Create `app/content/inbox/service.py`；Modify `app/content/repositories.py`；Test `tests/integration/test_agent_drafts.py`（moto 夹具沿用 `test_media_upload.py` 的写法）
- Interfaces:
  - Consumes: Task 2 的 `Package`、`post_id`、`media_id`、`render_body`
  - Produces: `Outcome(status: Literal["saved","exists","rejected","failed"], message: str, post_id: uuid.UUID | None = None, errors: list[dict[str, str]] = [])`；`DraftStore(sessions: async_sessionmaker[AsyncSession], storage: ObjectStorage, clock: Callable[[], datetime], memory: ByteBudget, public_site_url: str)`，`async store(package: Package) -> Outcome`；`repositories.find_draft_by_slug(session, slug) -> uuid.UUID | None`
- RED：
```python
async def test_投递的文章存成草稿_图文可发布():
    out = await store.store(pkg)
    assert out.status == "saved"
    # 草稿正文无 "{{"，含 media_url；发布前 /posts/hello、列表、/media 地址均 404 或不含它
    # 用作者客户端发布后两者 200
async def test_投递的文章存成草稿_收件对象名不是图片地址():
    # /media/ 后接收件键或结果键的名字 → 404
async def test_重复投递_同包两次():         # "exists"，post_id 相同；改过的标题保留；图片数不变
async def test_重复投递_草稿删掉后():       # "rejected"，errors[0]["code"] == "post_deleted"
async def test_重复投递_两个处理者并发():   # asyncio.gather 两次 → 一篇草稿、每图一行
async def test_重复投递_两个占位名同一内容(): # 一行图片，两处同一地址
@pytest.mark.parametrize("state", ["published", "unpublished", "old_address", "other_draft"])
async def test_地址被占用时不覆盖(state):   # "rejected"，code "slug_taken"，图片数与原文不变
async def test_地址被占用时不覆盖_删掉旧草稿后可存():  # "saved"
```
- GREEN：另开会话持有 `lock_quota(session, "agent-inbox")` 直到返回。顺序：`find_working_copy(post_id)`（已删 → rejected `post_deleted`，在 → exists）→ `find_slug_owner` 与 `find_draft_by_slug` → 逐张 `MediaService(新会话, …).upload(media_id(data), data)` → 新会话 `AdminService.create(CreateInput(id=post_id, …, body_markdown=render_body(…)))`。slug、title、summary 存 strip 后的值。占用的 message：已发布或下线「这个地址已被使用」，草稿「这个地址被另一篇草稿占用，先在写作页删掉它」。
- Verify：`uv run pytest tests/integration/test_agent_drafts.py`

### Task 4: 额度与半途失败
- OpenSpec tasks: 2.2
- Proves: agent-drafts / 用量上限与半途失败
- Files: Modify `app/content/media/service.py`、`app/content/inbox/service.py`；Test `tests/integration/test_agent_drafts.py`
- Interfaces: Produces `MediaService.room_for(sizes: Mapping[uuid.UUID, int]) -> None`（只计未存的编号；`TooManyRequestsError` 当天额度、`ConflictError(code="storage_full")` 总量、`ConflictError(code="id_in_use")` 图片已删）
- RED：
```python
async def test_用量上限_当天额度不够():   # 已有 45 张，投 10 张 → rejected "daily_limit"，
                                        # message 含 "还能传 5 张"、"本包要 10 张"、"00:00"；仍 45 张
async def test_用量上限_总量不够():       # rejected "storage_full"，没有新图
async def test_用量上限_删过的图片():     # rejected "image_deleted"，message 含 "恢复"，没有新图
async def test_半途失败_第三张写不进():   # store 抛 StorageUnavailable，库里 2 张、0 草稿、公开地址 404；
                                        # 恢复后再调 → saved，每图一行
```
- GREEN：`store` 在上传前调 `room_for`（大小取 `clean_image(data).data` 长度）；三种错误与 upload 抛出的同类错误转 rejected；`StorageUnavailable` 与数据库错误原样抛出。
- Verify：`uv run pytest tests/integration/test_agent_drafts.py`

### Task 5: 处理一轮收件
- OpenSpec tasks: 3.1、3.2
- Proves: agent-drafts / 投递方得到结果、收件内容按期清除、收件处理不影响读者和写作 / 损坏的包
- Files: Modify `app/core/storage.py`；Create `app/content/inbox/processor.py`；Test `tests/integration/test_storage.py`、`tests/integration/test_agent_inbox.py`
- Interfaces:
  - Consumes: `read_package`、`DraftStore.store`、`Outcome`
  - Produces: `ObjectStorage.list_keys(prefix: str, *, limit: int = 100) -> list[str]`（AccessDenied 返回 []）、`get_limited(key: str, limit: int) -> bytes | None`（超限抛 `ObjectTooLarge`）、`configured: bool`；`INBOX_PREFIX = "inbox/"`、`RESULT_PREFIX = "inbox-results/"`、`async process_inbox(storage, store: DraftStore) -> None`
- RED：
```python
async def test_storage_list_keys_无列举权限返回空()
async def test_storage_get_limited_超限不读内容()
async def test_收件内容按期清除_处理完即删():   # 收件空；结果 JSON status "saved"，
                                              # editUrl 以 "/write/edit?id=<post_id>" 结尾
async def test_投递方得到结果_意外错误():       # store 抛 RuntimeError("boom") → "failed"，
                                              # 结果里无 "boom"，包已删
async def test_投递方得到结果_暂时失败保留包(): # StorageUnavailable 与 OperationalError：包在、无结果
async def test_收件处理_损坏的包不挡后面的():   # 一个 "rejected"、一个 "saved"
async def test_收件处理_不合规的键直接删()
```
- GREEN：只处理 `inbox/[0-9a-f]{32}\.zip`；`read_package` 放 `asyncio.to_thread`；结果 `{"status","message","editUrl"?,"errors"}`（`application/json`）先写后删；超限对象记 rejected。日志只记键、状态、异常类型名。
- Verify：`uv run pytest tests/integration/test_storage.py tests/integration/test_agent_inbox.py`

### Task 6: 定时运行
- OpenSpec tasks: 3.3
- Proves: agent-drafts / 收件处理不影响读者和写作 / 收件处读不出来
- Files: Modify `app/content/inbox/processor.py`、`app/main.py`；Test `tests/integration/test_agent_inbox.py`
- Interfaces: Produces `async run_inbox(storage, store: DraftStore, *, interval: float = 60) -> None`
- RED：
```python
async def test_收件处理_列举出错后下一轮继续():  # 第一轮抛错、第二轮仍被调用；
                                             # 期间读公开文章与作者保存都 200
async def test_收件处理_lifespan启停():       # 有存储时任务存在，退出后已取消；无存储时不创建
```
- GREEN：循环先 sleep 后处理，捕获 `Exception` 记类型名后继续；lifespan 里 `storage.configured` 时创建任务，关停时取消并等待，早于释放数据库连接。`DraftStore` 的 memory 用 `app.state.reader_memory`。
- Verify：`uv run pytest tests/integration/test_agent_inbox.py`

### Task 7: 权限与部署
- OpenSpec tasks: 4.1、4.2
- Proves: agent-drafts / 通道权限最多只能存草稿；收件内容按期清除 / 过期兜底
- Files（仓库根）: Modify `deploy/cfn/base.yaml`、`deploy/infra.sh`、`deploy/lib/common.sh`、`deploy/deploy.example.env`、`deploy/README.md`；Test `deploy/tests/assert_templates.py`、`deploy/tests/run.sh`
- Interfaces: Produces 模板参数 `AgentUploaderArn`（默认空）、条件 `HasAgentUploader`、配置项 `AGENT_UPLOADER_ARN`
- RED：改现有 bucket、bucket policy、task role 三条断言为下列期望；`run.sh` 按现有 infra 用例加两条：设了值时传 `AgentUploaderArn=<值>`，没设时传 `AgentUploaderArn=`。
  - 桶策略在 TLS 拒绝之外恰多两条（都在 `!If HasAgentUploader` 下），Principal `{AWS: !Ref AgentUploaderArn}`：`s3:PutObject` 于 `${MediaBucket.Arn}/inbox/*`；`s3:GetObject` 于 `${MediaBucket.Arn}/inbox-results/*`
  - 生命周期多 `expire-inbox`（`inbox/`，7 天）与 `expire-inbox-results`（`inbox-results/`，7 天）
  - 任务角色多一条 `s3:ListBucket` 于 `!GetAtt MediaBucket.Arn`，条件 `StringEquals {s3:prefix: inbox/}`
- GREEN：按上列写模板；`common.sh` 加 `: "${AGENT_UPLOADER_ARN:=}"`；`infra.sh` 总是传参。示例配置留空值。README 写：怎么开、怎么关（清空后重跑 `infra`）、旧分支 `infra` 会撤掉授权。`release.sh`、`app.yaml`、`ci.yaml` 不改。
- Verify（仓库根）：
  - `lockf -k -t 3600 /tmp/curryxu-full-check.lock make deploy-check`

### Task 8: 投递命令
- OpenSpec tasks: 5.1
- Proves: agent-drafts / 投递工具只用指定的登录、投递方得到结果
- Files: Create `scripts/agent_draft.py`；Test `tests/unit/test_agent_draft_tool.py`（moto 同时替身 S3 与 STS）
- Interfaces:
  - Consumes: `read_package`、`PackageRejected`、`INBOX_PREFIX`、`RESULT_PREFIX`
  - Produces: `main(argv: Sequence[str], *, session_factory: Callable[[str], Any], sleep=time.sleep, monotonic=time.monotonic, out: TextIO) -> int`；参数 `folder`、`--profile`、`--expect-arn`、`--dry-run`
- RED：
```python
def test_投递工具_未给或default配置():     # 返回 2，session_factory 未被调用
def test_投递工具_身份不符():              # 返回 2，输出含 "身份不符"，桶里无对象
def test_投递工具_角色会话算同一身份()
def test_投递工具_试跑超宽图():            # 返回 1，输出含文件名与尺寸，session_factory 未被调用
def test_投递工具_忽略点文件():            # .DS_Store 存在仍通过
def test_投递方得到结果_成功():            # 返回 0，输出 editUrl；键匹配 inbox/[0-9a-f]{32}\.zip
def test_投递方得到结果_逐张拒绝():        # 返回 1，两张图各一行
def test_投递方得到结果_等不到():          # 假时钟过 180 秒 → 返回 3，输出 "还没处理"
def test_投递工具_网络错误只给代码():      # 返回 1，输出无 "Traceback"
```
- GREEN：文件夹里非点号的普通文件打成 zip（符号链接与子目录拒绝，读前看大小）→ `read_package` → `sts.get_caller_identity` 对 `--expect-arn`（role ARN 匹配 `assumed-role/<角色名>/`）→ 桶 `curryxu-blog-media-<账号>-ap-southeast-1` → `put_object` → 每 5 秒读结果（NoSuchKey / AccessDenied 视为未到）。客户端设连接与读取超时。用 `out.write`，不用 `print`。
- Verify：`uv run pytest tests/unit/test_agent_draft_tool.py`

### Task 9: 用法页、基线记录与全量检查
- OpenSpec tasks: 5.2
- Proves: agent-drafts / 投递的文章存成草稿（用法示例可试跑）
- Files（仓库根）: Create `docs/agent-drafts.md`、`apps/api/tests/unit/test_agent_draft_docs.py`；Modify `docs/baseline/arch.md`（§3 加本偏离一句）、`docs/baseline/prod.md`（§3 能力表加 `agent-drafts`）
- RED：`test_投递的文章存成草稿_用法页示例能通过检查`：取页里标了 `manifest.json` 与 `body.md` 的代码块，配样本图打包，`read_package` 通过。此项外的文档改动无测试。
- GREEN：页面写一条命令、文件夹格式、占位名、上限、不缩小、四种结果与退出码、改稿须先删旧草稿、做不到的事（改已有文章、发布、删除）。身份与配置名用 `<…>` 占位。
- Verify（仓库根，逐条运行，预期全部通过）：
  - `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check`
  - `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e`

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1 | 1 |
| 1.2 | 2 |
| 2.1 | 3 |
| 2.2 | 4 |
| 3.1 | 5 |
| 3.2 | 5 |
| 3.3 | 6 |
| 4.1 | 7 |
| 4.2 | 7 |
| 5.1 | 8 |
| 5.2 | 9 |
