# Design

## Context

动机见 proposal.md。本设计按两个前置 change 的规划写（2026-12-27）：

- `add-backend-runtime`（实施中）：api 是站点任务里的第二个容器，只监听回环；站点 `rewrites` 把 `/api/v1/*` 转过去；`base` 栈有执行角色与输出，新值由 `release.sh`、`rollback.sh` 读输出后作为参数传给应用栈；PostgreSQL 16.16。
- `add-post-reading`（已批准）：`posts`（标题、摘要非空，非草稿须有 `published_at`，`published_at` 不可改的触发器）与 `post_slugs`（不可删、slug 主键）；公开只读接口；`PUBLIC_SITE_URL`；`proxy.ts` 匹配除 `_next/`、`/healthz` 外的全部路径，`/api` 请求也经过它。
- 登录约定：curryxu 仓库 `docs/contracts/login.md` 第 3 版，加协调方 2026-12-27 给的 `amr` 约定。登录服务已经上线；还没上线的只有两步验证（`amr` 与 `?mfa=1`）和新的隐私政策。
- 线上现行隐私政策写着博客不读取也不保存 `cx_access`，这决定了发布顺序（D16）。

## Goals / Non-Goals

**Goals:** 写作接口与身份校验；上线后网站看起来不变；为 `add-write-pages` 定下接口约定。

**Non-Goals:** 见 proposal.md。另外不做限流、版本历史、服务端预览渲染（页面复用 `add-post-reading` 的渲染器）。

## Decisions

**D1 身份结果与顺序。** 写请求先查 `Origin`，再验令牌（401 / 503），再查 `mfa`（403 `mfa_required`），最后查作者（403 `not_author`），全部通过才碰文章。作者未配置等同于「没有人是作者」。——备选：非作者也返回 404（页面分不清原因）——来源：Agent 自定（协调）：各状态码、只读 Cookie、只在 admin 做、配置缺失拒绝；先后顺序与 code 取值为 Agent 自定——依据：BR-6、prod §8 AC-2、arch §3。

**D2 写请求必须带等于 `PUBLIC_SITE_URL` 的 `Origin`。** Cookie 的 Domain 是 curryxu.com，各子域发来的请求都带它，SameSite=Lax 挡不住同站子域。非 GET、HEAD、OPTIONS 都算写请求；不加 CORS 头。——来源：Agent 自定（协调）——依据：arch §7。

**D3 站点转发不改。** `/api` 请求经 `proxy.ts` 放行后走 `rewrites`，请求头（含 `Origin`、`Cookie`）原样到后端。有 proxy 时 Next 缓冲请求体，默认上限 10 MB，超出部分**静默截断**（nextjs.org `proxyClientMaxBodySize`，2026-12-27 查阅）；正文上限 10 万字符，JSON 最坏约 600 KB，够用。后端对 admin 请求 `Content-Length` 超 1 MB 返回 413。用 e2e 经站点实证（见 Test Strategy）。——备选：proxy matcher 排除 `/api`（要改前置 change 的行为）——来源：Agent 自定（协调要求核对）；1 MB 与 413 为 Agent 自定。

**D4 作者账号编号放 SSM SecureString `/curryxu-blog/author-account-id`（默认密钥 `aws/ssm`，标准级）。**

| 方案 | 主人手动步骤 | 月费 | 不足 |
|---|---|---|---|
| **SSM SecureString（选）** | 一次 `infra.sh`，提示时输入 | 0 | arch §1 把 SSM 定为非敏感配置 |
| Secrets Manager | 同上 | 约 0.4 美元 | 多费用 |
| GitHub Environment secret | 网页录入，改 workflow 与脚本传参 | 0 | 会以明文进任务定义与栈参数，日志只靠打码 |
| 任务定义明文参数 | 同 SSM 或更多 | 0 | 控制台、`describe` 输出可见 |

落法：
- `infra.sh`：参数不存在时提示输入（不回显），只接受纯数字；值经标准输入交给 `aws ssm put-parameter`，不放命令行参数，不覆盖已有值；直接回车则跳过并说明写作接口会全部拒绝。
- `base` 栈：执行角色只读这一个参数（只要 `ssm:GetParameters`；默认密钥的 SecureString 不需要 `kms:Decrypt`，AWS 文档已核实）；仅当参数存在时输出 `AuthorParameterArn`。
- `release.sh`、`rollback.sh` 读该输出（可为空）并总是显式传给应用栈；非空时 api 容器经 `Secrets` 注入 `AUTHOR_ACCOUNT_ID`。所以参数不存在时发布照常成功。
- CI 角色不改：它本来就能读 `base` 输出，没有 SSM 权限，读不到编号。
- 回滚到不认识该变量的旧镜像时变量被忽略。

——来源：Agent 自定（协调）：倾向 SSM、由 infra 提示写入；条件输出、数字校验、标准输入为 Agent 自定——**偏离基线：arch.md §1「密钥与配置」、§7「密钥放 Secrets Manager」**（已批准）。人确认（owner 2026-12-27）：作者账号编号放 SSM 加密参数。

主人查自己的编号：
1. 浏览器打开 `https://curryxu.com/login` 登录。
2. **在同一浏览器的地址栏直接输入** `https://curryxu.com/api/auth/session` 回车。
3. 页面显示的 JSON 里 `status` 是 `active`，`user.id` 即编号。内容含邮箱，不要截图外传。

协调方已核实：该接口不检查 `Origin`，读 `cx_refresh`，返回 `user`，步骤可行。要在地址栏直接打开：`cx_refresh` 是 `SameSite=Strict`，从别的站点点链接过去不会带（得到 `anonymous`）。地址栏这一步在主人做时确认。

**D5 未发布内容放新表 `post_working_copies`。** 字段：`id`（uuid 主键）、`slug`、`title`、`summary`、`body_markdown`（均为非空 text，默认空串）、`version`（int，默认 1）、`deleted_at`（可空）、`created_at`、`updated_at`（即保存时间）。每篇文章一行，行永久保留（删除草稿只打标记并清空内容，D19）；首次发布时用同一 `id` 建 `posts` 行。状态 = `posts.status`，没有 `posts` 行就是 `draft`。「有未发布修改」由两边比较得出（仅发布过的文章；标题、摘要、地址去首尾空白后比，正文逐字比），不存标志。迁移把已有 `posts` 行回填进来。不建到 `posts` 的外键（草稿没有 `posts` 行，反向外键会让直接插 `posts` 的现有测试失败），两表都不物理删行。——备选：放宽 `posts` 约束并加 `draft_*` 列（草稿混进公开查询的表，每个约束都要按状态改写）；`posts` 存版本链（超出范围）——理由：`posts`、`post_slugs` 的约束与触发器一条不改，草稿在结构上就进不了公开查询——来源：Agent 自定（协调）：工作稿方向；字段与关系为 Agent 自定——依据：BR-1、BR-4、arch §3。

**D6 发布与时间。** 发布在一个事务里：锁工作稿行 → 查版本 → 校验字段 → 写 `posts` 与 `post_slugs`。首次发布 `published_at = updated_at = now()`。之后只有公开内容或地址有变化才把 `updated_at` 设为 `now()`；下线、重新发布原内容时**显式写回原值**（模型的 `onupdate` 会自动刷新，须用带 `updated_at=posts.updated_at` 的 UPDATE 压住）。已发布且无变化的发布是空操作，版本号不变。换地址先把旧行 `is_current=false` 再插入或启用新行；改回自己用过的地址只翻 `is_current`。地址占用以主键冲突为准，转成 `slug_taken`。——来源：Agent 自定——依据：BR-2、BR-3、BR-4。

**D7 改地址不单设接口。** 地址是编辑内容的一个字段，保存进工作稿，发布时生效并开始 301。——备选：单独接口立即生效（与「点更新才生效」冲突）——来源：Agent 自定（协调补充要求）。

**D8 版本号与冲突。** 工作稿行 `SELECT … FOR UPDATE` 后比对；保存、发布、下线、放弃成功各加 1（空操作除外）。过期返回 409，`current: {version, savedAt, status}`。保存内容与现值完全相同时按成功处理，避免自动保存在丢响应后和自己冲突。——备选：`If-Match` 头（要多放行与解析请求头）——来源：Agent 自定（协调）：版本号与 409；行锁与相同内容例外为 Agent 自定。

**D9 长度与格式。** 保存只限长度与控制字符（标题 120、摘要 300、地址 200、正文 100000，按码点；正文允许换行与制表符；NUL 一律拒绝），不做首尾裁剪；发布时要求四项去首尾空白后非空（标题、摘要、地址裁剪后写入，正文原样写入，免得破坏开头缩进的代码块），地址匹配 `^[a-z0-9-]{1,100}$`。——理由：打到一半的内容自动保存不能失败——备选：保存时就校验地址格式——来源：Agent 自定。

**D10 错误体。** 在现有 problem+json 上加可选字段 `code`、`errors[{field,code,message}]`、`current`；`field` 用接口的 camelCase 名。请求体校验失败仍是 400，同样带 `errors`。地址占用也用 400（与版本冲突的 409 区分）。错误不回显输入值。——来源：Agent 自定（协调）：problem+json 带字段名——依据：arch §3。

**D11 令牌校验放 `app/core/auth.py`。** PyJWT 验签，算法写死 RS256，`aud=curryxu`，要求 `iss`、`aud`、`exp`、`sub`（非空字符串），leeway 30 秒。公钥用异步 httpx 取（超时 3 秒），按 `kid` 缓存 1 小时；遇到未知 `kid` 或过期再取，两次取之间至少 30 秒。取失败时：缓存里有该 `kid` 照用；没有则 503；最近一次取成功而仍没有该 `kid` 则 401。日志只记拒绝的 code 与异常类名。——备选：`PyJWKClient`（同步 urllib，阻塞事件循环）；python-jose（维护少）；自己实现验签——来源：Agent 自定——依据：arch §3 集成适配层、§4。

**D12 配置。** `AUTH_SERVICE_URL`（默认 `https://curryxu.com`，只接受 `http(s)://主机[:端口]`；生产环境要求 https），`iss` 就是它，公钥地址是它加 `/api/auth/jwks.json`。`AUTHOR_ACCOUNT_ID`（`SecretStr`，缺省或空即未配置，不因此启动失败）。线上两者都不需在模板写死默认值。本机联调：`AUTH_SERVICE_URL=http://localhost:5174 PUBLIC_SITE_URL=http://localhost:3001 AUTHOR_ACCOUNT_ID=<本地登录库里的编号>`，全部用 `localhost`，站点跑在 3001。——来源：Agent 自定（协调）：地址可配置；其余 Agent 自定——依据：arch §4、login.md §14。

**D13 依赖。** 版本与体积取自 PyPI（2026-12-27）。

| 包 | 用途 | 版本 | 许可证 | 体积 |
|---|---|---|---|---|
| PyJWT[crypto] | 解析与验证 JWT | 2.15.1 | MIT | wheel 34 KB |
| cryptography | RS256 验签 | 51.0.1 | Apache-2.0 OR BSD-3-Clause | aarch64 wheel 约 4.9 MB |
| httpx | 取公钥（由开发依赖转运行依赖） | 0.29.0 | BSD-3-Clause | wheel 74 KB |

传递依赖（cffi、pycparser、httpcore 等）的版本与许可证实施时从锁文件记入 verification.md。

**D14 不存作者编号。** 两张表与工作稿都没有 `user_id`：文章是站点内容，不是某个账号的个人数据，站点只有一位作者（prod §9）。——来源：Agent 自定（协调）——依据：BR-9、arch §3。

**D15 列表接口。** `page`、`page_size`（默认 10，最大 50），按工作稿 `updated_at` 倒序再按 `id`；条目不含正文。——来源：Agent 自定——依据：arch §3。

**D16 发布顺序：新隐私政策上线后才能合并；两步验证可以晚上线。** 本 change 可以先实施、开 PR，但合并前 MUST 确认新隐私政策已经上线：打开 `https://curryxu.com/legal/privacy`，看到「打开写作后台或在那里操作时，博客会读取它」的说明。现行政策写着博客不读取 `cx_access`，而接口一上线就会读。合并即触发发布，且发布前没有人工审批（D20）。归档收尾时只开 PR，不做本地合并。两步验证没上线时没有 `amr`，写作接口一律拒绝（403 `mfa_required`），公开页面不受影响，不需要开关。——备选：加功能开关先合并（多一个配置项和一次手动打开）——来源：人确认（协调方转达的发布顺序要求）——依据：隐私承诺、BR-9。 人确认（owner 2026-12-27）：新隐私政策上线后才合并。

**D18 新建带客户端编号。** `POST /posts` 必填 `id`（UUID，不合格 400）。首次 201；同一编号再发返回 200 与已有内容，不覆盖、不改版本号，所以新建不带 `version`。并发重复用 `INSERT … ON CONFLICT (id) DO NOTHING` 再读，两个请求一 201 一 200。编号空间只有文章：有 `posts` 行却没有工作稿（只可能是绕过接口写库）返回 409 `id_in_use`，不给它造工作稿；编号属于已删草稿返回 410。页面收到 200 时：内容与所发相同就继续；不同且版本为 1，用版本 1 `PUT` 本机内容；版本大于 1 按冲突处理。——备选：服务端生成编号加 `Idempotency-Key` 头（要另存键与过期规则）——来源：Agent 自定（协调要求带编号；细节 Agent 自定）——依据：arch §3。

**D19 只能删从未发布过的草稿。** `POST /posts/{id}/delete {version}` 返回 204，守卫、`Origin`、行锁与版本规则同其他写请求。有 `posts` 行（含已下线）返回 409 `not_draft`，地址永久保留。删除是打 `deleted_at` 并把四个内容字段清空，行保留：列表与读取当它不存在；之后的保存、发布、下线、放弃得 404；同编号 `POST` 得 410 `post_deleted`；重复删除得 204（响应丢失后重试安全）。所以迟到的自动保存或重试不能让它复活。「已删除」的判断要早于 D8 的「内容相同即成功」，否则四项全空的迟到保存会返回 200。——备选：物理删行（迟到的 `POST` 会把它重建）；另建删除记录表（多一张表）——来源：协调者建议；人确认（owner 2026-12-27）：可以删从未发布过的草稿，发布过的只能下线。

**D20 上线顺序：合并前先运行 `infra`。** owner 2026-12-28 去掉了 `production` 的必需审批人，environment 只剩「只有 `main` 能发布」；改到网站代码的 PR 合并进 `main`，`deploy` 工作流里的 `make check` 通过后直接上线，原来「合并后、批准前运行」的空档没有了。顺序改为：(1) PR 检查全过、G2 通过，主人看过线上隐私政策；(2) 合并前主人用管理员 AWS 登录，在本分支的 worktree 里运行 `deploy/deploy.sh infra` 并输入账号编号，配置文件在主检出，用 `DEPLOY_ENV_FILE` 指过去；(3) 主人合并 PR，自动迁移并上线；(4) 忘了第 2 步就合并：发布照常成功、写作接口全部拒绝，补运行 `infra` 再重跑一次 `deploy` 工作流。第 2 步不影响线上（按代码与模板核对）：`base` 栈的改动只新增一个参数、一条条件权限和一个条件输出，`main` 上现有的 `release.sh`、`rollback.sh` 按名字读输出、不读新输出。合并前若又从 `main` 运行 `infra`，新增部分会被撤掉，须从本分支重跑。——来源：人确认（协调会话转达的 owner 事件 e2073「以后只要 merge 到 main 了自动发布」、e2111「可以，合并前先运行」，2026-12-28）。

**D17 `post-content` 改三条需求。** 原文要求每篇文章标题摘要非空、恰有一个 slug、「对外接口不提供写入」，与部分草稿和写作接口冲突。它的主规格在 `add-post-reading` 归档后才存在，实施前须核对。——来源：Agent 自定。

**Agent 自定（实施与终审中补记）。** 下列决定由 Agent 在实施和终审时作出，D1–D20 未写明。标「人确认（owner 2026-12-28）」的是 owner 在 G2 认可的部分（待办 79 事件 e2196，清单见 e2183），同一条里另行注明的部分除外。

数据与迁移
- Agent 自定：回填的工作稿沿用 `posts.created_at`、`posts.updated_at`，不用迁移时间；没有当前地址的 `posts` 行也回填，地址为空串。
- Agent 自定：admin 的 SQL 放进现有的 `content/repositories.py`，不新建 `admin_repository.py`（分层测试按文件名放行，不放宽检查）。

身份校验与配置
- Agent 自定：守卫用自定义 `APIRoute`，早于请求体解析，坏 JSON 也先得 401 或 403。
- Agent 自定：返回 200 但不是 JSON 对象或被 PyJWT 整组拒绝、以及中途取消的取公钥，都算取失败（占用 30 秒窗口，旧公钥保留）；只含非 RSA 公钥的集合算取成功，之后得 401；取成功则整组替换，撤下的公钥最多 1 小时后失效。
- Agent 自定：只缓存 `kty=RSA` 且带 `kid` 的公钥；`kid` 或 `sub` 为空串得 401。
- Agent 自定：`AUTHOR_ACCOUNT_ID` 不去空白、不查格式；账号按 UTF-8 字节做常数时间比较。
- Agent 自定：认证日志只记 code 与原因或异常类名，401 为 info，503 为 warning。
- Agent 自定：e2e 经 compose 把 `AUTH_SERVICE_URL` 传给 api（默认 `https://curryxu.com`），并加 `host.docker.internal:host-gateway`。

接口行为与错误
- 人确认（owner 2026-12-28）：单行字段（标题、摘要、地址）拒绝 C0、DEL、C1 控制字符、U+2028、U+2029 和代理项。
- 人确认（owner 2026-12-28）；原为协调者决定（2026-12-28）：正文只拒绝 NUL 与代理项（D9），其余控制字符照存、逐字不变。实施时曾一并拒绝换页符、垂直制表符和 C1，已撤销。依据：含全部 C0（NUL 除外）、DEL、C1 的正文经公开接口逐字返回；渲染器的服务端 HTML 在 jsdom 里与客户端树一致，复制按钮内容不变（`renderMarkdown.test.tsx` 对照用例）；无头 Chromium 解析这些字符不改写（一次性探测）。没有哪一类需要拒绝。回车本来就允许：经接口存进来的单独 CR 在服务端 HTML 里会被解析成换行，与 React 树的文本不同，jsdom 探测与真实浏览器用例（`post-reading.spec.ts`「正文带控制字符」，含正文和代码块里的单独 CR）都没有 hydration 错误，不改。
- 人确认（owner 2026-12-28）；按 D8（原为协调者决定）：没有改动可放弃时（`hasUnpublishedChanges` 为 false，含只差首尾空白），`discard` 返回 200 和当前内容，版本号与 `savedAt` 不变、工作稿保持原样；仍先比版本、再看状态。
- 人确认（owner 2026-12-28）：`delete` 先看有无 `posts` 行，发布过的文章即使版本过期也得 409 `not_draft`，不是 `version_conflict`。
- Agent 自定：下线与放弃先比版本再看状态；发布的顺序是版本、字段校验、无变化空操作、地址占用。
- Agent 自定：404（不存在或已删）先于字段检查；新建时字段检查先于编号占用与重复新建。
- Agent 自定：`version` 按 pydantic 宽松 `int`（`"3"`、`true` 也接受）；大于当前值同样算冲突。
- Agent 自定：删除不加版本号。
- 人确认（owner 2026-12-28）：发布、下线、放弃会刷新工作稿的 `savedAt`，列表顺序随之变化。
- Agent 自定：发布只把裁剪后的值写进公开内容，工作稿原样保留。
- Agent 自定：`PostInput` 四个字段默认空串，`PUT` 要求全部给出；请求体拒绝多余字段；路径编号按 UUID 校验，不合格得 400（`postId`）。
- Agent 自定：列表同一保存时间按 `id` 升序；页码越界不查条目；下线文章仍返回 `publicSlug`、`publishedAt`、`publicUpdatedAt`，`publicUrl` 为 null。
- Agent 自定：保存、发布、下线、放弃的响应在事务内组装后再提交；新建先提交再读回。
- Agent 自定：直接写库才会出现的状态：`posts.status=draft` 且缺 `published_at` 按首次发布处理；该状态下放弃得 `not_published`、删除得 `not_draft`；已发布但没有当前地址时 `publicUrl` 为 null，放弃写空地址，再发布补上。
- 人确认（owner 2026-12-28）：错误的中文文案（401、403、404、409、410、413、503 与字段错误，以代码为准）。Agent 自定：每个字段只报一项，超长优先。
- Agent 自定：`errors[].code` 只把缺失映射为 `required`、超长映射为 `too_long`，其余为 `invalid_format`；`field` 取第一级字段名，多余字段、坏 JSON、整体错误记为 `body`；无法解码的请求体也补 `code` 与 `errors`；`slug_taken` 同时作顶层与字段的 code；413 不带 code。
- Agent 自定：契约里 admin 路由声明 400、401、403、413、503；重复新建的 200 与 201 同为 `AdminPost`。

部署脚本与模板
- Agent 自定（需 owner 认可）：`infra.sh` 的提示、告警与错误文案；输入非法直接停，不重问、不回显；首尾空白由 `read` 去掉，编号限 1 到 20 位数字。
- Agent 自定：「没有终端输入」按 `read` 读到 EOF 判断，不另查是不是终端，从管道喂数字也会写入。
- Agent 自定：`put-parameter` 的错误输出先遮掉编号再打印；提示放在只读检查之后、部署前快照之前。
- Agent 自定：读参数的权限是单独的条件内联策略 `read-author-parameter`；`rollback.sh` 回到没有后端的版本时也照样传 `AuthorParameterArn`。

测试
- 人确认（owner 2026-12-28）：经站点的大请求体用提前建的假登录服务证明，经站点的 503 用例换成 403 `not_author`（见 Test Strategy）。Agent 自定：它的签发接口只接受回环地址（挡得住别的机器；macOS 的 Docker Desktop 下容器的连接也可能是回环）。
- Agent 自定：e2e 用 SQL 清掉自己建的工作稿行（删除接口会保留行）。
- Agent 自定：部署测试里执行角色策略改为整个列表相等比较（比原来严），api 密钥断言与调用序号随新增项调整。
- Agent 自定：改接口的任务都用 `make api-client` 重新生成客户端并一并提交（`make check` 含契约检查）。
- Agent 自定：`verification.md` 的 OpenSpec Verify 与 Baseline Compliance 两节留给 `/openspec-verify-change`，终审时不写。

文档与发布
- 人确认（owner 2026-12-28）：改错的编号用 `put-parameter --overwrite` 覆盖，再 `restart`。Agent 自定：写入失败不重启；不用「删参数再跑 `infra`」；停用写作是把值改成 `0`。
- 人确认（owner 2026-12-28）：项目文档按现状改的几句（README；`arch.md` 的发布与账号部分：§7「账号」改为「不接触密码与邮箱」并写明令牌只在 admin 读取，§8 注明触发路径之外的合并不发布）。Agent 自定：`arch.md` 版本号不升。
- Agent 自定：终审修订 `deploy/README.md`（自动发布、账号确认、停在某步的两种情况、删参数命令、隐私政策引文按线上现行措辞；D16 与 Migration Plan 的引文未改，合并前提不变）。

规格补充（G2 前）
- 人确认（owner 2026-12-28）；原为协调者建议：`post-authoring` 写明删除发布过的文章不论版本号都得 `not_draft`，以及没有未发布修改时放弃修改不改版本号与保存时间。两句与现有实现一致。

## 给写作页面的接口约定

基址同源 `/api/v1/admin`。浏览器请求自动带 `cx_access`；写请求浏览器自动带 `Origin`。

| 方法与路径 | 请求体 | 成功 |
|---|---|---|
| `GET /posts?page&page_size` | — | 200 `{items,page,pageSize,total}` |
| `POST /posts` | 必填 `id`（页面生成的 UUID）；可选 `slug,title,summary,bodyMarkdown` | 201 `AdminPost`；重复 200（D18） |
| `GET /posts/{id}` | — | 200 `AdminPost` |
| `PUT /posts/{id}` | `version` 与四个字段（全量） | 200 `AdminPost` |
| `POST /posts/{id}/publish` | `{version}` | 200 `AdminPost` |
| `POST /posts/{id}/unpublish` | `{version}` | 200 `AdminPost` |
| `POST /posts/{id}/discard` | `{version}` | 200 `AdminPost` |
| `POST /posts/{id}/delete` | `{version}` | 204（仅从未发布的草稿） |

`AdminPost`：`id, status(draft|published|unpublished), version, slug, title, summary, bodyMarkdown, hasUnpublishedChanges, publishedAt|null, publicUpdatedAt|null, publicSlug|null, publicUrl|null(仅已发布), createdAt, savedAt, readingMinutes`。列表条目是它去掉 `bodyMarkdown` 与 `readingMinutes`。`readingMinutes` 是对当前编辑内容的正文调用 `add-post-reading` 的同一个函数（不另写一份，不入库），页面预览直接显示「约 N 分钟读完」，与发布后一致。时间为 ISO 8601 UTC，展示按 `Asia/Shanghai`。长度按码点计（JS 用 `[...s].length`）。

| 页面按钮 | 调用 | 读者看到 |
|---|---|---|
| 保存修改、自动保存 | `PUT` | 不变 |
| 预览 | 先保存，再用返回或 `GET` 的内容渲染 | 不变 |
| 发布 / 更新（二次确认） | 先保存，再 `publish` | 新内容；地址有变则旧地址 301 |
| 放弃修改（二次确认） | `discard` | 不变 |
| 下线（二次确认由页面定） | `unpublish` | 404 |
| 删除草稿（二次确认） | `delete` | 不变（本来就看不到） |

- 确认框的「发布时间从现在算起」只在 `publishedAt` 为 `null`（首次发布）时显示；下线后再发布沿用原时间。
- 同一篇的请求串行发出，每次用上一次响应的 `version`。

| 状态 | `code` | 页面应做 |
|---|---|---|
| 400 | `validation_failed`、`slug_taken` | 按 `errors[].field` 在按钮附近显示 `message`；`errors[].code` 为 `required`、`too_long`、`invalid_format`、`slug_taken` |
| 401 | `unauthenticated` | 续期，见下 |
| 403 | `mfa_required` | 不自动跳转，给链接 `https://curryxu.com/login?mfa=1&next=<当前网址>` |
| 403 | `not_author` | 说明该账号不能写作 |
| 403 | `origin_not_allowed` | 显示错误（配置问题） |
| 404 | `not_found` | 文章不存在 |
| 409 | `version_conflict` | 显示 `current`，让作者选择重新载入；不丢本地输入 |
| 409 | `not_published`、`not_draft` | 刷新状态 |
| 409 | `id_in_use` | 换一个编号重新新建 |
| 410 | `post_deleted` | 说明草稿已删除，不自动换编号重建 |
| 413 | — | 内容过大 |
| 503 | `auth_unavailable` | 保留输入，提示稍后重试 |

续期（页面直接调登录服务）：401 时 `POST https://curryxu.com/api/auth/refresh`，`credentials: 'include'`，不带请求体与自定义头、不带 `X-Client`（不触发预检；续期接口放行博客来源并允许带凭证，协调方已核实）。成功则重发原请求一次；续期返回 401 时页面显示登录链接 `https://curryxu.com/login?next=<当前完整网址>`，**不自动跳转**（以 `add-write-pages` 规格为准）；续期成功后重发仍 401，显示错误，不给登录链接。关闭两步验证后续期仍成功但不带 `amr`（得 `mfa_required`）；重置密码后续期 401；已发出的令牌最多再用 15 分 30 秒。开启两步验证前就登录着的会话要重新登录一次。

若页面在服务端取数，只能在写作后台页面把 `cx_access` 原样转给 api，首页与文章页不得读取。

## 更简单的备选（owner 2026-12-27 不采用）

「已发布文章保存即生效」：少 `discard` 接口、`hasUnpublishedChanges` 字段、「更新」与「放弃修改」两个按钮及其确认框，tasks 3.2 与 plan Task 7 缩小。**工作稿表省不掉**（部分字段的草稿仍需要），版本号也照旧。风险：自动保存会把写到一半的句子直接给读者；改地址打字过程中的值就可能成为永久占用的旧地址（slug 不可删）；「更新」日期随每次保存跳动；已发布文章的保存必须按发布标准校验，未写完就存不上。省得少、风险大，建议不采用。

人确认（owner 2026-12-27）：已发布的文章保存后不立即生效，点「更新」才给读者看；本备选不采用。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §1 技术栈 | FastAPI、SQLAlchemy 异步、Alembic | 否 |
| arch §1 密钥与配置、§7「密钥放 Secrets Manager」 | SSM SecureString | **偏离**，D4，owner 2026-12-27 批准 |
| arch §1 IaC、CI/CD | CloudFormation 与 `deploy/` 脚本，CI 角色不变 | 否 |
| arch §1 CI/CD 行与 §8「发布」的手动批准 | owner 已在 GitHub 去掉必需审批人，两处与 README 照现状改写（D20） | 基线修改，owner 2026-12-28（e2073、e2111） |
| arch §2 绿灯 | 每个 Task 跑 `make check`，链路跑 `make e2e` | 否 |
| arch §3 分层 | `content` 只依赖 `core`；身份在 `core`；SQL 只在 repository | 否 |
| arch §3「个人数据」user_id 规则 | 不适用：文章不是某账号的个人数据，不存账号编号（D14） | 否 |
| arch §3 接口约定 | admin 前缀、problem+json、分页、`private, no-store`、OpenAPI 只增 | 否 |
| arch §3 数据库约定 | 只扩展、`timestamptz`、uuid 对外；无新外键 | 否 |
| arch §4 编码 | 外部调用超时、配置经 pydantic-settings、不记令牌与请求体 | 否 |
| arch §5 测试 | 真实 PostgreSQL、假 JWKS 与自签密钥，不访问真实服务 | 否 |
| arch §6 | 公开读路径不变 | 否 |
| arch §7 账号与角色 | 权限只在服务端；作者须 TOTP（`amr` 含 `mfa`）；回填 §7 与遗留事项 | 基线修改，owner 2026-12-27 批准 |
| arch §7 输入、依赖、CORS | 参数化查询；展示消毒沿用 `add-post-reading`；D13；admin 不开 CORS | 否 |
| arch §8 发布与回滚 | 迁移先行、只扩展；回滚不降库 | 否 |
| arch §9 | 不新增工具目录 | 否 |
| docs/baseline/design.md | 不涉及界面 | 不适用 |
| prod §4 BR-1 至 BR-5、BR-9、BR-10 | D5、D6；消毒在展示端；凭据位置见 D4；登录服务故障不影响阅读 | 否 |
| prod §8 AC-1、AC-2、AC-3、AC-6 | 见三份 spec（AC-6：空列表、503 与 404） | 否 |
| prod §8 AC-4、AC-5 | 不适用：无按用量计费；不新增个人数据 | 否 |
| 隐私政策的对外承诺 | 新政策上线后才合并（D16）；只在写作接口读 `cx_access` | 否 |

## Risks / Trade-offs

- [隐私政策没上线就合并，博客读了它声明不读的 Cookie] → D16：合并前打开线上政策核对；PR 描述写明这一前提，没核对到不合并。
- [两步验证的实际实现与 `amr` 约定不一致] → 它还没上线，上线后按 Workflow follow-up 实测；校验严格，不一致只会拒绝。
- [参数被删除而栈仍引用它] → 新任务起不来（发布由断路器回滚；任务重启会失败）。README 写明不要删参数；要停用就改成 `0` 再 `restart`。
- [改了参数值] → 任务启动时才读，须 `deploy/deploy.sh restart`。
- [`--value file:///dev/stdin` 在本机 AWS CLI 上行为不同] → 脚本写入后核对参数存在；失败即停，不部署。
- [CI 角色能注册任务定义并传执行角色，理论上可借任务读到参数] → 与现有 `blog/db` 密钥风险同级。发布不再有人工审批（D20）。挡在前面的是两层：`production` 的部署分支限制（只有 `main` 能发布），以及 `main` 的保护规则（只能经 PR 合并，不能强推与删除，`e2e` 与 `security` 两项检查必须通过，无人可绕过，owner 2026-12-28 加，协调会话核对过已生效）。需要的审批人数是 0，所以合并进 `main` 的工作流改动不经第二个人确认就能使用 CI 角色。人确认（owner 2026-12-28）：接受这个风险。
- [手机与电脑冲突时页面处理不当丢输入] → 接口不覆盖；页面行为由 `add-write-pages` 保证。
- [删掉的草稿找不回内容] → 页面二次确认；数据库时间点恢复是最后手段。
- [`add-write-pages` 按旧接口规划（新建不带编号、没有删除）] → 它实施前按本节接口约定更新；`id` 必填，不带会得 400。
- [后端进程重启后首个请求要取公钥] → 3 秒超时，失败返回 503 可重试。

## Migration Plan

**合并前提（D16）：打开 `https://curryxu.com/legal/privacy`，看到「打开写作后台或在那里操作时，博客会读取它」的说明，才能合并 PR。** `add-write-pages` 同样。合并后沿用现有流程：迁移（加 `post_working_copies` 并回填）→ 应用。回滚换旧镜像即可，表保留。主人在合并前按 D20 从本分支的 worktree 运行 `deploy/deploy.sh infra`，按 D4 查到编号后输入。`ci-role` 不用重跑。当时跳过的话，以后重跑 `infra` 再重跑发布工作流。

## Test Strategy

| Scenario | 层 |
|---|---|
| integration-curryxu「令牌校验」全部、公钥缓存与限频 | 后端单元（自签 RSA、`MockTransport`） |
| post-authoring 全部；post-content 全部（对外页面部分沿用现有 e2e）；「只在写作接口读取」接口部分；日志与数据库不含令牌和编号；迁移与回填 | 后端集成（真实 PostgreSQL） |
| 「作者带登录状态看文章」页面部分 | e2e：带 Cookie 与不带比较首页和文章页 |
| 经站点的 `Origin`、`Cookie`、大请求体 | e2e：api 的 `AUTH_SERVICE_URL` 指向 Playwright 起的假公钥接口（`apps/web/e2e/fake-auth/server.mjs`，密钥启动时生成），`AUTHOR_ACCOUNT_ID=e2e-author`。经站点的拒绝响应证明 `Origin`、`Cookie` 到达后端：错误 `Origin` 得 403、无 Cookie 得 401、另一账号的有效令牌得 403 `not_author`（这三条在读请求体之前就返回，不证明请求体）；完整请求体由另一条用例证明：作者建文章、保存 10 万汉字正文、读回逐字相同。「取不到公钥返回 503」由后端集成测试覆盖。（协调者决定，2026-12-28，见待办 79） |
| 未配置时发布成功；部署输出不含编号 | 部署脚本测试（假 aws）与模板断言；线上人工核对 |
| 接口契约 | `make api-contract` |

测试名包含 Requirement 或 Scenario 名称。

## Open Questions

无。
