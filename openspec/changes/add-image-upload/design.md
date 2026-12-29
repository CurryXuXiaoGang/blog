# Design

## Context

见 proposal.md。与方案有关的现状（代码核对于 80c5d04）：

- 网站（Next）与 api（FastAPI）在同一个 Fargate 任务里，0.25 vCPU、1 GB；浏览器的 `/api/v1/*` 经 Next 的 rewrites 转给 api。
- 任务没有任务角色；CI 角色的 `iam:PassRole` 只放行执行角色。
- 写作接口对请求体限 1 MB（按 `Content-Length`，`core/admin.py`）。经 Next 代理的请求体超过 10 MB 会被截断且不报错（协调者提供，实施时在 Task 4 复核）。
- 登录 Cookie `cx_access` 的 Domain 是 curryxu.com。隐私政策写明看文章时博客不读取它，打开写作后台时读取；并写明负载均衡器与服务器记录 IP、时间、路径（访问日志保留 30 天）。
- 合并到 `main` 就发布，没有审批。
- 编辑页的正文只经 `saveController.edit` 进入自动保存、本机备份与冲突处理。

## Goals / Non-Goals

**Goals:** 上传到读者看到的完整链路；草稿图片不对外；正文不丢；费用有上限；以后换 CDN 不用改旧文章。

**Non-Goals:** 见 proposal。另外不做：缩略图与多尺寸、去重、引用关系表、后台清理任务、版本化存储。

## 图片网址的三种做法

| | A 新子域 + CloudFront + 私有桶 | **B `blog.curryxu.com/media/…`，程序读桶** | C 同样网址，跳转到限时 S3 链接 |
|---|---|---|---|
| 每月费用 | CloudFront 按量有 1 TB、1000 万次请求免费，亚洲超出 0.12 美元/GB；固定价 Free 套餐 0 美元（100 GB、100 万次请求，须带 WAF） | 出网 0.12 美元/GB，全账号每月前 100 GB 免费 | 同 B |
| 速度 | 最快（边缘节点） | 从新加坡取，经站点任务 | 从新加坡取，多一次跳转；链接每次不同，浏览器缓存常失效 |
| owner 手动步骤 | us-east-1 新证书、新栈、DNS，另加 infra、ci-role | infra、ci-role | infra、ci-role |
| 草稿不公开 | 难：要靠猜不到的地址，或发布时复制对象、清缓存 | 每次请求查库，下线立即生效 | 下线后已签出的链接到期前仍可用 |
| 登录 Cookie | 浏览器会带给新子域 | 带到同一站点，公开路径不读 | S3 域名收不到 |
| 流量突然变大 | 站点不受影响 | 图片字节经 0.25 vCPU 任务，可能拖慢站点；有每日 3 GB 上限 | 站点只做跳转，不受影响 |
| 隐私政策 | 现文只说访问 curryxu.com 的请求经全球内容分发节点，博客图片走分发节点可能要改 | 不用改 | 读者浏览器直接连 S3（新加坡，仍是亚马逊云科技），不用改 |
| 基线 | 符合 arch §1 | 偏离 arch §1「经 CloudFront OAC 或预签名链接访问」 | 符合 |

推荐 B：不用新域名与证书，下线和删除立即生效，地址稳定。站点访问量小（arch §6 容量假设：并发低于 50）。以后要加 CDN，只需让 `/media/*` 经 CDN，文章里的地址不变。

## Decisions

**D1 图片经 `blog.curryxu.com/media/…` 由 api 从私有桶读出** —— 备选 A、C，见上表 —— 理由见上 —— owner 已决定（2026-12-29，待办 110 事件 e2578）：用 B —— 偏离基线：arch.md §1「桶私有，经 CloudFront OAC 或预签名链接访问」，维护人已在 G1 批准（e2578），arch.md §1「对象存储」一行随之改写。

**D2 地址为 `/media/<32 位十六进制编号>-<宽>x<高>.<jpg|png|webp|gif>`** —— 备选：宽高另存接口字段或写进 Markdown 的 HTML —— 理由：渲染时不查库就能写 `width`/`height`，预览与文章页同一套代码，旧文章不需改 —— Agent 自定 —— design.md 基线 §5「图片」。api 内部路由是 `GET /api/v1/media/{name}`，Next 加 `/media/:name` → 它的 rewrite（arch §3 公开读接口在 `/api/v1/`）。编号、宽高、扩展名任一与库里不符即 404。

**D3 可见性按当前公开正文现查，不建引用表** —— 备选：`media_refs` 表、发布时维护 —— 理由：文章只有几百量级，`EXISTS(published 且 body_markdown 含 /media/<编号>)` 一条查询，发布、下线、删除天然立即生效，无回填与不一致 —— Agent 自定。写在代码块里的地址也算引用，只有作者能写正文，可接受。

**D4 草稿与预览经 `/api/v1/admin/media/{id}/content`** —— 备选：公开路径里读 Cookie 放行作者 —— 理由：公开路径不许读 Cookie（隐私政策、`integration-curryxu`） —— Agent 自定。预览把本站图片地址换成这个接口；响应带 `Cross-Origin-Resource-Policy: same-origin`，由现有中间件带 `private, no-store`。访问令牌过期导致图片 401 时，页面续期一次后重新载入。

**D5 公开响应用 `Cache-Control: no-cache` 加 ETag** —— 备选：`max-age` 几分钟或长期缓存 —— 理由：下线与删除立即生效，与现有公开接口一致；复验只查库、不读桶、不传字节 —— Agent 自定 —— arch §3。

**D6 浏览器缩小并重新编码，服务器只核对与剔除，不解码像素** —— 备选：服务器用 Pillow 解码后重存 —— 理由：1 GB 内存的任务不解码手机原图；服务器按白名单保留 JPEG 段、PNG 与 WebP 块、GIF 扩展，其余一律丢掉，并从文件头读宽高，约百行、无新依赖；Pillow 默认可能把 PNG 的 EXIF 带到输出 —— Agent 自定 —— arch §7「输入」。只凭文件头判断，内容损坏的图会存进去但打不开；带 `nosniff` 与固定 `Content-Type`，不会被当页面执行。

**D7 处理参数：宽 ≤1600、总像素 ≤800 万；PNG 存 PNG（超 5 MB 改 JPEG 0.9，透明处填白），其余静态图存 JPEG 0.85；GIF 原样；动画 PNG/WebP 拒绝** —— 备选：最长边 1600（长截图文字会糊）；全部转 WebP（Safari 画布编码支持情况见「浏览器限制」） —— 理由：正文栏 672 像素，2 倍屏约 1344 —— owner 已决定（2026-12-29，待办 110 事件 e2578）：按推荐项。

**D8 上传是 `PUT /api/v1/admin/media/{id}`，请求体就是图片字节** —— 备选：multipart POST（要加 `python-multipart`）；浏览器直传 S3（要桶 CORS，且服务器查不到内容） —— 理由：编号由浏览器生成，重试天然幂等，且上传前就知道最终地址 —— Agent 自定。这条路由的请求体上限改为 5 MB，读取时按实际字节截断判断，其余写作接口仍是 1 MB。5 MB 小于 Next 代理的 10 MB。

**D9 先插入正文，再上传** —— 备选：占位文字上传完再替换（占位会被自动保存，关页面后留垃圾）；传完才插（插入位置不可预期） —— 理由：地址在上传前已定；插入走 `setRangeText` 加 `input` 事件，即现有粘贴的同一条路，自动保存、备份、冲突不用改 —— Agent 自定。插在「处理完那一刻的光标处」。插入时机、插入位置、一次至多 10 张，owner 已决定（2026-12-29，待办 110 事件 e2578）。失败或关页面会留下打不开的引用，由 D10 在发布时拦住。

**D10 发布与更新时核对正文里的本站图片都在** —— 备选：不核对 —— 理由：防止读者看到坏图 —— Agent 自定。返回现有的 400 `validation_failed`，字段 `bodyMarkdown`，code `missing_image`；保存不核对。缺图时拦住发布、缺描述只提示不拦（提示文字见 D22），owner 已决定（2026-12-29，待办 110 事件 e2578）。

**D11 删除：库里记删除时间，对象移到 `trash/` 前缀，桶生命周期 30 天后清掉；恢复时移回** —— 备选：桶版本控制（恢复要额外的版本权限）；只在库里记删、永不清除（敏感照片删不干净）；打标签过期（生命周期从创建时间起算，不是打标签时间） —— 理由：只要对象读、写、删三种权限 —— Agent 自定。顺序：锁行 → 复制到 `trash/` → 提交删除时间 → 删原对象（失败只记日志，库里已不可见）。生命周期按天执行，实际清除可能晚约一天。删除行为（立即打不开、30 天、在用时提示后仍可删、不自动清理）—— owner 已决定（2026-12-29，待办 110 事件 e2578）。

**D12 上限：单张 5 MB；每个 Asia/Shanghai 自然日新传 50 张；总量 2 GB（含 30 天内可恢复的）；读者侧每天发出 3 GB** —— owner 已决定（2026-12-29，待办 110 事件 e2578）：按推荐项 —— prod BR-11。张数与总量在事务里用 PostgreSQL 事务级建议锁做「查后插」，锁原语放 `core/quota.py`（arch §3「用量」，本库此前没有这个机制）；持锁期间写 S3，上传因此串行，单一作者可接受。读者流量是进程内计数，重启归零；只计实际发出的字节；超过返回 503 与 `Retry-After`。「图片」页的描述取自引用它的正文里的替代文字，不另存字段。

**D13 存储适配器 `core/storage.py` 用 `boto3`，阻塞调用放线程** —— 备选：`aioboto3`（多一层依赖）、手写 SigV4 —— 连接超时 3 秒、读取 10 秒、至多 2 次尝试；同时读桶的请求用信号量限 8 个，整张读进内存（至多 5 MB）再发 —— Agent 自定 —— arch §1、§3「集成适配层」、§4。凭据来自任务角色，不进环境变量。

**D14 本地与测试用 moto（Apache-2.0）** —— 备选：Adobe S3Mock（约 85 MB，Java）、VersityGW（约 37 MB，预签名支持未能核实）；MinIO 与 LocalStack 的开源仓库 2026 年已归档 —— 理由：pytest 用进程内 `mock_aws`，不起容器；`make dev` 与 `make e2e` 用 `motoserver/moto` 镜像（压缩约 107 MB，固定版本） —— Agent 自定 —— arch §2、§5「不访问真实 AWS」。同时把 arch.md §2 里的「MinIO」改成这个。

**D15 基础设施放在现有 `base.yaml`** —— 备选：单独的媒体栈 —— 理由：`infra.sh` 一次完成，不加脚本步骤 —— Agent 自定。桶名 `curryxu-blog-media-<账号>-<区域>`（模板内拼出），阻止全部公开访问、SSE-S3、`BucketOwnerEnforced`、拒绝非 TLS、`DeletionPolicy` 与 `UpdateReplacePolicy` 均为 `Retain`、`trash/` 30 天过期；任务角色只有对本桶对象的 `s3:GetObject`、`PutObject`、`DeleteObject`。没有 `ListBucket`，读不存在的对象得到 AccessDenied，适配器按「没有」处理。固定桶名的代价：删掉 base 栈后重建会因同名桶失败，须先按 README 用「导入资源」接回；这比悄悄换一个空桶安全。

**D16 `app.yaml` 的 `TaskRoleArn`、`MediaBucketName` 默认空** —— 空时不带任务角色，上传返回 503；`release.sh` 读不到 base 栈这两个输出就在构建前停下（与后端四项输出同样做法） —— Agent 自定。

**D17 进度按张显示状态，不显示百分比** —— 备选：改用 XHR 拿上传进度（绕开生成的客户端） —— 处理后通常几百 KB —— Agent 自定 —— design.md 基线 §6「步骤或百分比」、arch §3。上传超时 60 秒。多张依次处理、依次上传。不显示百分比，owner 已决定（2026-12-29，待办 110 事件 e2578）。

**D18 「图片」页 `/write/images`** —— 备选：在编辑页里管理 —— 理由：没被任何文章用到的图片只有全局列表能看到 —— owner 已决定（2026-12-29，待办 110 事件 e2578）（随 D11）。

**D19 两个小修本次做** —— 预览按钮尺寸只改编辑页预览的样式，不动文章页；焦点用现有 `heading.rescue()` —— Agent 自定。

**D21 写计划时补的细节** —— 插入会让正文超过 100 000 字时不插入，提示「正文太长，插不进图片」；用已删除图片的编号上传返回 409；本地 S3 替身占用 9100 端口（e2e 用 9200），版本固定 `5.2.7`；缺图、删除等中文提示的具体措辞见 plan 与 specs —— Agent 自定。

**D22 缺描述的提示只留一行「有 N 张图片没写描述」** —— 备选：本站图片与其他图片分两行 —— 理由：现有确认框已有「缺替代文字」一行，照原计划同一张图会出现两行；统计正文里所有图片（含外链图与 `img` 标签），沿用 `missingAltCount`，不另写 `countMissingAlt`；仍只提醒、不拦发布 —— 实施前核对时定（2026-12-29，协调者）。

**D23 SQL 放子包里的 `repositories.py`** —— `content/media/repositories.py` 与 `core/quota/repositories.py`，媒体模块的其他文件同在 `content/media/` —— 备选：放宽 `test_layering` —— 理由：现有检查只许名为 `repositories.py` 的文件发 SQL —— 实施前核对时定（2026-12-29，协调者）。

**D24 「图片」入口放在 `PostTable.tsx`** —— `app/write/page.tsx` 只是空壳 —— 实施前核对时定（2026-12-29，协调者）。

**D25 为带出接口的中文原因与续期地址，另改 `admin-api.ts`、`PreviewPane.tsx`、`Editor.tsx`** —— 接口原文只在已知错误码上显示，其他错误用通用提示；登录过期、冲突、离开提醒的现有测试照常通过 —— 实施前核对时定（2026-12-29，协调者）。

**D26 测试用解析不了的假端点 `s3.invalid`（配 `MOTO_S3_CUSTOM_ENDPOINTS`）** —— 备选：不设端点 —— 理由：非生产环境没设 `S3_ENDPOINT_URL` 时一律当作没有配置存储；假端点保证 mock 没生效时也连不出去，另有用例证明这一点且不读本机的 AWS 配置 —— 实施前核对时定（2026-12-29，协调者）。

**D27 上传接口实施时补的细节** —— 409 `storage_full` 的已用量放在错误体的 `usedBytes` 字段（`ProblemDetails` 加可选字段），中文原因照 specs 原文；`id_in_use` 的提示沿用文章接口的「该编号已被使用」；413 沿用「提交的内容过大」；429 带 `Retry-After`（到次日 00:00 的秒数），不设 `code` —— Agent 自定。

**记录：** `2026-12-29-add-write-pages` 归档的 design 里 D23、D32、D33、D34 仍标着「待 owner 确认」，owner 已在 2026-12-29（待办 79，e2422）认可。归档文件不改。

## 浏览器限制（iOS Safari）

以下只写官方或一手资料查到的内容，查不到的单列。

| 事项 | 查到的 | 本设计怎么用 | 来源 |
|---|---|---|---|
| HEIC | `accept` 不含 HEIC 时，Safari 把所选 HEIC 转成 JPEG；列了 HEIC 则原样给 | 选图框 `accept` 只写 JPEG、PNG、WebP、GIF | bugs.webkit.org/show_bug.cgi?id=237190 |
| 画布尺寸 | iOS 上约 4096×4096，超出时画图静默失败、不报错 | 输出总像素 ≤800 万；编码前写一个像素再读回，读不回就报错，避免传上一张空白图 | developer.mozilla.org 的 `<canvas>` 页 |
| 画布内存 | Safari 17 取消了画布单独的内存上限 | 仍逐张处理、用完释放 | webkit.org/blog/14390 |
| 拍摄方向 | 规范默认按 EXIF 方向；较老版本可能忽略 | 经 `<img>` 解码后画到画布，真机验收 | MDN `drawImage`；Safari 17.2 发布说明 |
| 画布输出的附带信息 | `toBlob` 的结果不含 EXIF 与位置 | 照片经画布即去掉；服务器仍再剔除一次 | MDN `toBlob` |
| 导出 WebP | Safari 不支持（会退回 PNG） | 只导出 JPEG 与 PNG | bugs.webkit.org/show_bug.cgi?id=226950 |
| 广色域 | 画到默认（sRGB）画布时，超出 sRGB 的颜色会被压缩 | 接受：少数 iPhone 照片颜色略淡（随 D7，e2578 已决定） | Safari 15.2 发布说明 |
| 动画 | 画布只画得出一帧 | GIF 不经画布；动画 PNG、WebP 在浏览器里先识别并拒绝 | html.spec.whatwg.org 的 canvas 章节 |
| 实况照片 | 网页选图只拿到静态照片 | 不另处理 | UIImagePickerController 文档（按它推断网页行为） |

**没查到、只能真机验收：** iOS 是否会从选中的照片里自行删掉位置信息；拍照这条路的 HEIC 行为是否与相册一致；打开相机或相册时页面会不会被系统回收（被回收时正文靠现有自动保存与本机备份，待传图片丢失）；高度超过 4096 像素的长截图能否处理。

**D20 浏览器端的取舍**：选图框不列 HEIC；SVG、动画 PNG、动画 WebP 在解码前按内容拒绝；画布用默认 sRGB —— 见上表 —— Agent 自定（颜色一项随 D7，e2578 已决定）。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §1 对象存储 | 私有桶、SSE | **偏离基线：arch.md §1**，由程序读桶（D1），已批准（e2578） |
| arch §1 IaC、Region | CloudFormation、ap-southeast-1 | 否 |
| arch §2 绿灯与本地兼容服务 | moto；测试不碰真实 AWS；`make check`、`make e2e` | 否；改写 §2 一行 |
| arch §3 分层与依赖 | 路由、服务、仓储在 `content`；存储、图片检查、配额原语在 `core` | 否 |
| arch §3 接口约定 | 公开读在 `/api/v1/`，作者接口在 `/api/v1/admin/`，problem+json，分页 | 否 |
| arch §3 数据库 | 只加表 `media`，带 `created_at`、`updated_at`、`timestamptz` | 否 |
| arch §3 个人数据 | 图片是作者发布的内容，与文章同样处理；位置信息剔除 | 否 |
| arch §4 | 外部调用有超时；异步路径无阻塞调用；组件里不散落 `fetch` | 否 |
| arch §5 | 见 Test Strategy | 否 |
| arch §6 成本 | 见「费用」，在每月 20 美元内 | 否 |
| arch §7 | 上传校验类型与大小、文件名为随机编号、最小权限、公开路径不读 Cookie | 否 |
| arch §8 | 发布与回滚流程不变 | 否 |
| arch §10 / prod §7 | 见 proposal Impact | 否 |
| prod BR-1 / AC-1 | D3、D4；specs「只有已发布文章的图片对外」 | 否 |
| prod BR-9 | 剔除 EXIF；日志无 Cookie | 否 |
| prod BR-10 / BR-12 / AC-3 | 超时、有限重试、失败保留正文、可重试 | 否 |
| prod BR-11 / AC-4 | D12 | 否 |
| prod AC-2 | specs「只有作者能上传和管理图片」 | 否 |
| prod AC-5 | 不适用：不新增用户个人数据 | 否 |
| prod AC-6 | 图片页空状态与错误状态 | 否 |
| design 基线 §2、§5、§6、§7、§8 | 只用令牌；图片有 alt 与宽高、懒加载；进度用 live region；44×44；320px 无横向滚动 | 否 |

## 费用

单价取自 AWS 公开价目文件（ap-southeast-1；S3 发布于 2026-12-14，数据传输 2026-12-16，ALB 2026-12-10）。

- 存储：0.023 美元/GB·月，2 GB 上限约 0.05 美元。
- 请求：PUT/COPY 0.005 美元/千次，GET 0.0004 美元/千次，DELETE 免费；每月不到 0.01 美元。
- S3 到同区任务免费；上传入网免费。
- 出网：0.12 美元/GB，全账号（含「我的秘书」）每月共享前 100 GB 免费。平时远低于此，**通常每月 0.05 到 0.5 美元**。
- 最坏情况：每天都打满 3 GB，约 93 GB/月；免费额度被别的服务用完时约 **11 美元/月**，否则约 0。另有共用 ALB 的处理字节约 1 美元以内。重启会让当天计数归零，所以这不是绝对上限。
- 上限只管图片；网页本身的流量不在内。S3 请求单价很低，刷 404 的请求不产生 S3 费用。

## Risks / Trade-offs

- [图片字节经站点任务，突发时拖慢网页] → 读桶并发限 8、每日 3 GB；现有 CPU、内存告警会响；以后加 CDN 不改文章。
- [单进程计数，发布时两个任务并存各计一份] → 接受。
- [持锁写 S3，S3 慢时上传排队] → 超时 10 秒；单一作者。
- [自写的元数据剔除有遗漏] → 白名单而不是黑名单；测试带 EXIF GPS、XMP、PNG 文本块、GIF 注释、尾部附加数据的样本。
- [iOS 大图解码内存不足] → 逐张处理、用后释放；失败时给「换一张或缩小后再传」；真机验收。
- [回滚到旧版本] → 旧版没有 `/media/`，含本站图片的文章显示描述文字；桶、表、正文都在，前滚即恢复。
- [手工直接删桶里的对象] → 公开读取 404，记错误日志。
- [撤回不了已经被别人下载的图] → 与网页内容相同。

## Migration Plan

顺序固定，前两步在合并**之前**由 owner 在自己的电脑上做（管理员凭据）：

1. 从本分支运行 `deploy/deploy.sh infra`：建桶、任务角色、输出。线上旧版本不受影响（旧 app 栈不引用它们）。
2. 运行 `deploy/deploy.sh ci-role`：CI 角色可以传递任务角色。必须在第 1 步之后（模板 `ImportValue` 它）。
3. 合并 PR。发布流水线：迁移（只加表 `media`，旧代码照常运行）→ app 栈带上任务角色与 `MEDIA_BUCKET`。

漏做第 1 步：`release.sh` 在构建前停下，线上不变。漏做第 2 步：app 栈更新因无权传递角色而失败并回滚，线上仍是旧版本。

回滚：`deploy/rollback.sh <旧标签>`，不降库、不动桶。影响见 Risks。

## Test Strategy

| 能力 / Requirement | 层 |
|---|---|
| media：只有作者能上传和管理 | 后端集成（真实 PostgreSQL + moto） |
| media：可接受的图片、去掉附带信息 | 后端单元（构造字节样本）+ 集成一条走通 |
| media：浏览器先处理 | Vitest（尺寸与格式决策的纯函数、组件）+ Playwright（真实画布：照片与截图） |
| media：可安全重试、地址稳定、只有已发布可见、公开读取不涉及登录、删除与恢复、上传上限、读者流量上限 | 后端集成；并发用现有 `overlap.py` 的手法；时间用可注入时钟 |
| media：图片页 | Vitest + Playwright（含 axe、320px） |
| media：保留图片 | `deploy/tests/assert_templates.py`；匿名直连 403 在上线后人工核对 |
| post-authoring | Vitest（插入、组字、进度、描述、焦点）+ Playwright（上传到发布的完整流程、预览、尺寸量测） |
| post-reading | Vitest（渲染加宽高、外部图不变）+ Playwright（拦截图片请求量布局、404） |

Playwright 用 Chromium；iPhone 相册、拍照、HEIC、实况照片只能真机验收（人工验收清单）。

## Open Questions

- （已关闭）S3 数据事件记录：按 B，只有本站程序访问 S3，即使记录开着也不含读者的 IP，不用再核对。
- `boto3` 装进镜像增加多少体积：Task 2 实测并记录。
