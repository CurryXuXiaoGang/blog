# Design

## Context

见 proposal.md。代码核对于 d826a87：

- `MediaService.upload(media_id, data)` 与 `AdminService.create(CreateInput)` 按编号幂等；upload 对已删除的编号返回 409，create 对已删草稿返回 410。配额锁、每日 50 张、总量 2 GB、`clean_image` 都在 upload 里。
- upload 遇到已有图片时不提交就返回，事务级配额锁随会话保留：每次调用须用独立会话。
- 图片桶私有、未开版本控制；任务角色对对象有读、写、删，没有 ListBucket。CI 角色不能改 base 栈。
- app 服务发布时新旧任务同时在跑。任务 0.25 vCPU、1 GB（24 小时内存最高 22%，CPU 平均 9%、短时 100%，2026-12-30 实测）。
- 服务端 `clean_image` 只检查并去附带信息，不解码、不缩小、不按方向摆正；缩小与摆正只在浏览器里。

## Goals / Non-Goals

**Goals:** 机器人一条命令得到一篇可直接发布的草稿；这条通道最多只能存草稿；重试不产生第二份。

**Non-Goals:** 见 proposal。另外不改错误响应结构、「今天已传满」的代码和 /write 页面（留给 `add-write-english`）。

## 通道的做法比较

| | **A api 每分钟查收件** | B owner 打开写作页时查 | C S3 事件启动命令写死的一次性任务 |
|---|---|---|---|
| 多久存好 | 约 1 分钟内 | owner 打开才存，机器人拿不到结果 | 约 1 分钟（任务冷启动） |
| 月费 | 约 0.22 美元（LIST） | 约 0 | 按次的 Fargate 费用，很低 |
| 拖慢读者 | 同进程处理，有大小上限 | 拖慢 owner 打开列表 | 不会 |
| 新旧任务并存 | 会同时处理，靠数据库锁与按内容编号 | 同 A | 事件可能重复投递，同样要幂等 |
| 权限与部署改动 | base 栈一次 `infra` | 同 A，另改读接口的行为 | 另加事件规则、任务定义、重试与死信，要改 CI 角色与发布脚本 |

直接让机器人启动博客的 ECS 任务不考虑：`ecs:RunTask` 没有能限制覆盖容器命令的条件键（[AWS Service Authorization Reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_ecs.html)）。

## Decisions

**D1 只给 owner 用：网站不加按钮或入口；要有本机 AWS 权限；只能存草稿，owner 登录后发布；不用 owner 的账号登录，不放宽 `require_author`；先出方案，同意后才写代码** —— 来源：人确认 —— prod BR-1、BR-6。

**D2 用 A：机器人向图片桶 `inbox/` 放对象，api 在 lifespan 里每 60 秒查一次** —— 备选 B、C 见上表 —— 部署改动最少、机器人能等到结果 —— Agent 自定 —— **偏离基线：arch.md §3「任务」**（长任务经 SQS 交给 worker；worker 尚未建，每包工作量有上限）。未配置图片存储时不启动；先等一个周期再查第一次；关停时取消。

**D3 投递包是一个 zip：`manifest.json`、`body.md`、图片，平铺** —— 备选：单个 JSON 带 base64（体积大三分之一）；多个对象（能读到传一半的） —— 单次 PUT 原子可见 —— Agent 自定。清单只有 `version`（=1）、`slug`、`title`、`summary`、`images`（占位名 → 文件名，一一对应）。上限：包 20 MB、解开 30 MB、图 20 张、单图 5 MB、`manifest.json` 16 KB、`body.md` 512 KB；读对象前先看大小，解压按实际字节截断；加密条目、目录、重名、多余文件一律拒绝。文件名 `[A-Za-z0-9][A-Za-z0-9._-]{0,99}`。

**D4 正文用 `{{占位名}}` 代表图片地址**（名字为小写字母、数字、`-`、`_`） —— 备选：按文件名匹配（第一批文件名与占位名不同） —— Agent 自定。限制：正文（含代码块）里字面写出的同形文字会被当成占位名而拒绝。

**D5 编号由内容推出** —— 文章编号 = uuid5(固定命名空间, 清单字段 + 正文 + 各占位名图片的 SHA-256 的规范 JSON)；图片编号 = uuid5(命名空间, 图片字节的 SHA-256) —— 备选：按包文件名（改名即重复）；图片编号带文章编号（两篇共用的图会存两份） —— Agent 自定。后果：两篇共用的图只存一份；改了内容即是新文章；owner 删过的图再次出现时拒绝，提示 30 天内可在图片页恢复，过期须换一张。

**D6 处理顺序：解包与检查 → 该编号的草稿已在（「已存在」）或已删（拒绝） → 地址占用 → 额度 → 逐张 upload → create** —— 地址占用指 `post_slugs` 里属于别的文章，或别的未删草稿用着它；拒绝，不改不覆盖 —— Agent 自定 —— prod BR-3。整个过程另开一个会话持有 `lock_quota(…, "agent-inbox")`，新旧任务轮流处理；upload、create 原样复用，每次调用独立会话。网页同时上传或改地址造成的竞争由现有配额锁与发布时的地址检查兜住。

**D7 包必须达到可发布的要求**（`check_fields` 加发布检查） —— 备选：像手写草稿那样允许半成品 —— owner 打开后应能直接发布；缺图片描述仍只在发布时提示 —— Agent 自定。

**D8 结果与保留** —— 收件键 `inbox/<32 位随机十六进制>.zip`，结果键 `inbox-results/<同名>.json`，每次投递一个新键，读不到旧结果。结果字段 `status`（saved / exists / rejected / failed）、`message`、`editUrl`、`errors[{field, code, message}]`。保存、已存在、拒绝：写结果后删包。存储或数据库暂时不可用：保留包、下一轮重试、不写结果。其他意外错误：写 failed 后删包（避免每分钟重复失败）。不合规的键直接删。两个前缀生命周期 7 天过期 —— Agent 自定 —— arch §4。

**D9 权限：base 栈桶策略授权调用方；身份 ARN 经 `deploy/deploy.local.env` 的 `AGENT_UPLOADER_ARN` 传入参数 `AgentUploaderArn`，不入库** —— 备选：在调用方身份上挂策略（owner 多一步，且不受仓库管理） —— `infra.sh` 每次显式传该参数（含空值），清空后重跑即关闭 —— Agent 自定 —— arch §7。收件放现有图片桶：单独的桶要多一组资源、环境变量和发布参数。

| 身份 | 多了什么 |
|---|---|
| 通道调用方（经桶策略） | `s3:PutObject` 于 `inbox/*`；`s3:GetObject` 于 `inbox-results/*` |
| api 任务角色 | `s3:ListBucket`，条件 `s3:prefix` = `inbox/`（对象读写删原已有） |
| CI 角色、执行角色 | 无 |

读不存在的对象时，适配器本来就把 NoSuchKey 与 AccessDenied 都当「没有」，加列举权限不影响读图。任务角色还没有列举权限时，查收件按「空」处理，所以合并与 `infra` 顺序颠倒也不出错。`release.sh`、`app.yaml` 不用改。是否专门建一个只能放文件的身份，见「要 owner 决定」。

**D10 工具 `apps/api/scripts/agent_draft.py`，一条命令** —— `uv run python -m scripts.agent_draft <文件夹> --profile <名> --expect-arn <ARN>`；`--dry-run` 只做本地检查。与 api 共用同一套解包与检查代码，依赖用现有锁文件，目录不进镜像 —— 备选：独立脚本另写检查（两套会走样） —— Agent 自定。不接受缺省或 `default` 配置名；先用 `sts:GetCallerIdentity` 核对身份（角色按角色名匹配会话 ARN），不符即停；桶名由该身份的账号编号拼出，不入库。退出码：0 已保存或已存在，1 检查不过、拒绝或失败，2 参数或身份错误，3 180 秒内没等到结果。用法写在 `docs/agent-drafts.md`。

**D11 带非正常 EXIF 方向的 JPEG、PNG、WebP 拒绝** —— 备选：服务端解码旋转（要加图像库并解码像素） —— 去掉 EXIF 后会歪 —— Agent 自定 —— arch §7。

**D12 工具不缩小图片，超限指出哪张、多大** —— 备选：工具里缩小（要加 Pillow，效果与浏览器不一致） —— Agent 自定，**与「与网页同一套缩小」有出入，见「要 owner 决定」**。第一批两篇 10 张图实测都在限内。

**D13 其余细节** —— 来源：Agent 自定：能力名 `agent-drafts`，并修改 `media` 里「只有作者能上传」一条（否则与通道矛盾）；工具最多等 180 秒、每 5 秒查一次结果；`manifest.json` 带 BOM 也接受；工具忽略点开头的文件、拒绝符号链接与子目录；地址、标题、摘要去掉首尾空白后保存；缺图、超限、占用等中文提示的措辞见 plan 与 specs。

## 费用

新加坡 S3 公开价（[价目表](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/ap-southeast-1/index.json)，2026-12-14 发布）：LIST/PUT 0.005 美元/千次，GET 0.0004 美元/千次，存储 0.025 美元/GB·月。每分钟一次 LIST ≈ 43 200 次/月 ≈ 0.22 美元；投递本身与 7 天暂存不足 0.01 美元；图片存储仍受 2 GB 上限（至多约 0.05 美元）。Fargate 规格不变。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §3 任务（SQS + worker） | 进程内定时处理，幂等，有大小上限 | **偏离基线：arch.md §3**（D2），需 G1 批准 |
| arch §3 分层 | `content/inbox/` 只依赖 content 与 core；SQL 只在 repositories | 无 |
| arch §3 用量 / prod BR-11 | 复用现有上限与配额锁 | 无 |
| arch §4 超时、日志、异常 | 存储客户端沿用超时；日志只记键名、状态、错误代码；处理循环是唯一的兜底捕获 | 无 |
| arch §5 测试 | 真实 PostgreSQL 加 moto，不访问 AWS | 无 |
| arch §7 输入与最小权限 | D3、D9 | 无 |
| arch §8 发布与回滚 | 无迁移，见 Migration Plan | 无 |
| arch §2、§3 目录；prod §3 能力地图 | 同分支在能力地图加 `agent-drafts`，在 arch §3 记下本偏离 | 无 |
| docs/baseline/design.md | 不改界面 | 不适用 |
| prod §8 AC-1、AC-3、AC-4 | 见 agent-drafts 的 Scenario | 无 |
| prod §8 AC-2 | 通道没有登录，对应「权限最多只能存草稿」与「身份不符」 | 无 |
| prod §8 AC-5、AC-6 | 只存作者自己的文章，不收读者数据；没有新增列表或页面 | 不适用 |

## Risks / Trade-offs

- [桶策略单独授权是否足够没有核实：账号内的权限边界或组织策略可能拦截] → 上线后用真实登录验收；被拦则回来改产物。
- [处理与读者请求同在 0.25 vCPU] → 包 20 MB 上限，解包与检查放线程，一次一个。
- [包让进程崩溃后每次重启又被处理] → 大小上限约束内存；7 天过期兜底。
- [半途失败留下没人用的图] → 读者看不到，计入额度；同一包重试复用。
- [`add-write-english`（待办 125）并行] → 本 change 不碰它要改的三处；后合并的一方先合 main 再重跑测试。
- [从不含本改动的旧分支运行 `infra`] → 授权与生命周期会被撤掉，重跑本分支或 main 的 `infra` 即恢复。

## Migration Plan

无数据库迁移。

1. owner 在 `deploy/deploy.local.env` 加一行 `AGENT_UPLOADER_ARN=…`。
2. owner 在本 worktree 用管理员登录运行 `DEPLOY_ENV_FILE=../../deploy/deploy.local.env deploy/deploy.sh infra`。线上旧版本照常运行。
3. 合并（合并即上线）。不用运行 `ci-role`。

回滚镜像后不再处理收件：工具报「还没处理」，包 7 天过期，已存的草稿照常可用。关掉通道：清空该行，重跑 `infra`。

## Test Strategy

| Requirement | 层 |
|---|---|
| 投递包必须完整且合格、图片按现有规则处理 | 后端单元 |
| 投递的文章存成草稿、地址被占用、重复投递、用量上限与半途失败 | 后端集成（PostgreSQL + moto），含公开接口 404 与发布 |
| 投递方得到结果、收件内容按期清除、收件处理不影响读者和写作 | 后端集成；过期由部署模板断言 |
| 投递工具只用指定的登录 | 后端单元（moto） |
| 通道权限最多只能存草稿 | 部署模板断言（`make deploy-check`）；真实权限在上线后人工验收 |
| media / 只有作者能上传和管理图片 | 现有集成测试 |

## Open Questions

需 owner 在 G1 批准：

- **偏离 arch.md §3（D2：api 进程内定时处理，不经 SQS 与 worker）**。不批准时：要另开 change 先建 SQS 和 worker，本 change 在此之后改产物再实施。

要 owner 决定（specs 按推荐项写；另选则先改产物）：

1. **超限图片**：a（推荐）拒绝并指出哪张，由写文章的机器人自己缩好；b 工具里缩小，多一个依赖，缩出来与网页上传的不完全一样。
2. **工具用哪个 AWS 登录**：a（推荐）机器人平时用身份的一个有名字的（非 `default`）登录：这台电脑上如已有，不多步骤；如没有，要先给该身份配一个有名字的登录（是否已有没有核实）。b 另建只有这两项权限的身份，owner 要多做创建身份和配置登录两步。无论选哪个，通道本身给出的权限相同。
3. **改稿后同一地址再投递，旧草稿还在**（D6）：任何选项都不改、不覆盖已有草稿。
   - a（推荐）拒绝：owner 每次改稿要先在写作页删掉旧草稿，再让机器人重传；列表里同一地址只有一篇。
   - b 另存一篇新草稿：owner 不用先删，但列表里会有两篇同地址的草稿，要自己分清新旧、删掉不要的；其中一篇发布后，发布另一篇会被挡。
