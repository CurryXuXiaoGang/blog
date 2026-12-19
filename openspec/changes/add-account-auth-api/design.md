# Design

## Context

动机与范围见 proposal.md；行为见 specs/account/spec.md。

**与来源 change 的关系**：本 change 从 `add-account-registration-login` 拆出（owner 2026-12-14 决定，来源 change 的规模超过 sdd-standard §2 的上限：tasks 20 条，超过 15 条），只含后端认证接口。界面（注册页、登录页、账号页、协议页、浏览器端会话与续期、退出、受保护页引导）留在 `add-account-registration-login`。顺序：`chore-bootstrap-site` → 本 change → `add-account-registration-login`（`chore-bootstrap-site` 已于 2026-12-18 合入 main，PR #1，merge commit `b9d4424`，change 已归档到 `openspec/changes/archive/2026-12-18-chore-bootstrap-site/`）。两者共用 `account` 能力：本 change 先归档并创建主规格（delta 带 `## Purpose`），界面 change 的 delta 不写 Purpose，归档前须合入最新的 main（sdd-standard §3.2、§6.10）。下文「原 D#」「原 Q#」指来源 change 的决策与问题编号，对照表见 Decisions 开头。

**骨架现状**：`chore-bootstrap-site` 已落地（2026-12-18），arch.md §2 的「落地状态」是「已落地」：`Makefile`、`apps/api/`（`create_app`、`api_v1`、`Base` 与 `TimestampMixin`、`get_session`、`setup_logging`、`Settings`、Alembic、pytest 与 testcontainers 的集成夹具）、`make api-client`、`make check` 都已存在。plan.md 开头有一张「骨架真实值」表，列出原来 12 个占位符各自的真实值，并记录该表与骨架交接表不一致的地方（交接表写脱敏过滤器已挂在 `setup_logging` 上，代码里没有，由本 change 创建并挂上，D12(e)）。验证码邮件不用邮件捕获工具：本地开发由后端把邮件打印到终端（owner 2026-12-15 决定，骨架 design.md D6），实现由本 change 负责（D12(a)）。`gate-apply` 要求 arch.md 的全量测试命令不是 TBD、plan.md 没有占位符，这两条现在都满足。

**基线变化（`x-baseline-rev` 由 `72f5cd4` 更新为 `c1a796d`，2026-12-18）**：按 `git diff 72f5cd4 c1a796d -- docs/baseline docs/sdd/sdd-standard.md` 对比，docs/sdd/sdd-standard.md 与 prod.md 没有变化；变化在 arch.md、docs/baseline/README.md 与 docs/baseline/design.md：

| 变化 | 对本 change 的影响 |
|---|---|
| arch.md §2 命令表改写：`make check` = `api-contract` + `lint` + `typecheck` + `test` + `build`；新增「单个测试的运行方式」与「本地环境前置」 | plan 的 Verify 用这些命令；因为 `api-contract` 先重新生成再比对，每个改路由的 Task 都要重新生成并提交 `openapi.json` 与客户端 |
| arch.md §2「落地状态」由「未落地」改为「已落地」 | 本 change 不再被骨架阻塞，G1 之后可以 apply |
| arch.md §2 测试约束一条删去 S3、SQS 的本地兼容实现 | 无影响：本 change 不用 S3、SQS |
| arch.md §2 `make dev` 行：写明验证码邮件由本 change 实现 `ConsoleEmailSender`、`MAIL_BACKEND` 与生产拒绝启动的守卫，并「同步改写本行」；不起邮件捕获工具 | 这是对基线文件的修改义务：plan Task 3 的最后一步改写该行；基线维护人（curry）已于 2026-12-18 同意，见 Baseline Compliance |
| arch.md §3 目录补 `app/main.py`、`router.py`、`models.py` 与 `scripts/` | plan 的落点按这些文件写 |
| README.md 状态说明；docs/baseline/design.md 的令牌文件已创建 | 与本 change 无关（没有界面） |

**要实现的认证接口契约**（来源：只读核对 `/Users/cxu160/curryxuxiaogang/mysecretary`，提交 b67f729，2026-12-14，文件为 `backend/src/auth/*`、`backend/src/legal/*`、`backend/src/users/users.controller.ts`、`backend/src/app.setup.ts`、`openspec/specs/auth/*`、`openspec/specs/legal/*`；拆分时复核：mysecretary 已前进到 c5d0e7e，上述路径在两个提交之间没有变化。owner 要求路径、方法、请求与响应字段、状态码、错误格式与中文提示、校验规则、令牌有效期、发码冷却、登录失败锁定等都以该实现为准，本后端照此实现，与它的差异全部列在 D9）：

| 项 | 契约 |
|---|---|
| 路径 | mysecretary 的前缀是 `/api`，本后端是 `/api/v1`（D8）；以下路径都是前缀之后的部分 |
| 发验证码 | `POST /auth/email/send-code` `{email, purpose: "register"｜"reset_password"}` → 200 `{resendAfterSeconds: 60}`；邮箱已注册 → 409「该邮箱已注册」；邮件发送失败 → 503「邮件发送失败，请稍后重试」。本 change 只支持 `register`（D8） |
| 注册 | `POST /auth/register` `{email, code, password}` → 201 `{accessToken, refreshToken, isNew: true, user}`；验证码不对、过期、已用、被取代或错满 5 次，一律 400「验证码错误或已过期」 |
| 登录 | `POST /auth/login` `{email, password}` → 200，响应同注册（`isNew: false`）；邮箱未注册、格式不合法、密码错误、账号不可用一律 401「邮箱或密码错误」；连续 5 次密码错误锁 15 分钟 → 429 `{message: "登录失败次数过多，账号已临时锁定，请 N 分钟后再试", retryAfterSeconds}`，锁定期间密码正确也被拒 |
| 续期 | `POST /auth/refresh` `{refreshToken}` → **201** `{accessToken, refreshToken}`（每次换发一对，旧令牌不吊销）；任何失败 → 401「refresh token 已过期，请重新登录」 |
| 退出 | `POST /auth/logout` → 200 `{success: true}`，服务端不做任何事 |
| 当前用户 | `GET /users/me`（Bearer）→ `{id, nickname, avatarUrl, timezone, createdAt}`（字段取舍见 D8），不含邮箱；缺少头 → 401「缺少 Authorization header」，令牌无效或过期 → 401「token 无效或已过期」 |
| 协议 | `GET /legal/terms`、`/legal/privacy` → `{version, html}`，没有生效文档 → 404；`GET /legal/version` → `{termsVersion, privacyVersion}`；`POST /legal/agree` `{version}`（Bearer）→ `{success: true}`，版本不是当前版本 → 400「Invalid or outdated version」 |
| 令牌 | JWT，载荷只有 `{sub, iat, exp}`；访问令牌 2 小时，刷新令牌 30 天（配置项）；`Authorization: Bearer`；后端不设 Cookie |
| 校验 | 邮箱 trim + 小写、≤ 254、合法（否则 400「邮箱格式不正确」；登录时不合法的邮箱按未知邮箱处理）；验证码 6 位数字、10 分钟有效、一次性、同邮箱同用途只有最新一封有效、60 秒冷却、每小时 5 次、错 5 次作废、邮件发送失败不占冷却与次数；密码 8–64 个字符含字母与数字，先于验证码被检查；请求体字段缺失或类型不对 → 400，`message` 是字符串数组 |
| 限流 | 发码、注册、登录共用「每个来源地址每 60 秒 10 次」（固定窗口）；`refresh`、`logout` 与其他接口不限 |
| 注册副作用 | 昵称取邮箱 `@` 前（≤ 64 个字符）；mysecretary 另外赠送新用户点数，本后端没有点数，不做 |
| 发信 | 主题与正文含站名（mysecretary 是「我的秘书」，本后端是「curryxu」，D7）、6 位验证码、「10 分钟内有效」 |

## Goals / Non-Goals

**Goals:**
- 契约一致的认证接口（发码、注册、登录、续期、退出、当前用户、协议文档与同意），账号库独立，博客账号与 mysecretary 账号不互通。
- 来源限流、统一的错误格式、完整声明的 OpenAPI，并通过 `make api-client` 与契约一致性检查，使界面 change 能用生成的客户端调用。
- 接口不依赖任何界面：任何能发 HTTP 请求的客户端都能使用。

**Non-Goals:**
- 不改 mysecretary（保持只读），不与它共用账号、令牌或数据库。
- 不做找回密码（含 `POST /auth/password/reset` 与 `reset_password` 用途，另开 `add-account-password-reset`）。
- 不做界面与浏览器端会话（Cookie、续期、退出、受保护页引导、转发访客来源地址），归 `add-account-registration-login`。
- 不做资料编辑、数据导出与注销、角色（作者）与 TOTP、协议升版后的复确认、令牌吊销。

## Decisions

**与来源 change 的编号对照**（每条决策标题里也写了「原 D#」）：

| 本 change | 来源 change | 说明 |
|---|---|---|
| D1 | 原 D1 | 整条搬来，Q3、Q5 的答案并入 |
| D2 | 原 D2 的后端部分 | 偏离已由 owner 批准；站点写 Cookie、Cookie 名与 `Max-Age`、站点转发来源地址留在界面 change |
| D3 | 原 D9 的后端部分 | 站点取版本、注册后记录、记录失败不回滚、渲染前消毒留在界面 change |
| D4 | 原 D10 的后端部分 | 计数存储按 owner 决定（原 Q1）定为 PostgreSQL 表；站点自建限流与转发来源地址留在界面 change |
| D5 | 原 D16 | 三张表变四张（加计数表） |
| D6 | 原 D17 | 逐字搬来 |
| D7 | 原 D18 | 站名按 owner 决定（原 Q4）定为「curryxu」；发信身份复用 `curryxu.com`（原 Q2 的答案）；本地开发改为控制台发信，不用邮件捕获工具（D12） |
| D8 | 原 D19 | 用户资料字段按 owner 决定（原 Q3）定案；(h) 并入原 D7 的后端部分（OpenAPI 声明与生成物） |
| D9 | 原 D20 | 13 项差异逐项搬来，owner 已全部确认（2026-12-15） |
| D10 | 无（拆分时新增） | 拆分搬运时的处理，owner 已接受 18 条 Requirement 与 (f) 对规格的修正 |
| D11 | 无（写 plan 时新增） | 可测试性的接缝、事务边界与测试命名，owner 2026-12-15 已确认 |
| D12 | 无（骨架落地后更新 plan 时新增） | 与骨架对接的决定：本地控制台发信、认证密钥解析、协议文档后台发布、脱敏过滤器挂载、迁移编号 |
| — | 原 D3–D8、D11–D15 | 全部是界面决策，留在界面 change（原 D7 的站点用法与原 D8 的错误归一也在其中） |

owner 2026-12-14 已确认：D2 的偏离（后端用 Bearer 令牌）、D10（18 条 Requirement）、D4 的「只存来源地址的 HMAC」、D7 复用 mysecretary 的 `curryxu.com` SES 域名身份与发件地址。owner 2026-12-15 又确认：D10(f) 对规格的一处修正、D11 的 (a) 到 (h)、D9 的全部 13 项差异。2026-12-18 骨架落地后更新 plan 时新增的 D12 已由 owner 全部确认（人确认，owner 2026-12-18）；其中本地控制台发信、生产拒绝启动与「控制台通道不算接口日志」早在 2026-12-15 就已确认（骨架 design.md D6）。基线维护人（curry）也在 2026-12-18 同意本 change 改写 docs/baseline/arch.md §2 的 `make dev` 行。规划阶段没有标注「待人确认」的决定；实施阶段新增的 D13 (a) 到 (k) 原是 Agent 自定，owner 已于 2026-12-18 在 Orca item 1 上全部接受（人确认，owner 2026-12-18）。其余「Agent 自定」的部分已在各条里标明，并已在对话汇报中逐条列出。

**D1（原 D1）认证后端在本仓库用 FastAPI 重做（`apps/api`），账号库独立，不使用 mysecretary 的线上实例** —— 备选：直接调用 mysecretary 的在线实例并共用账号 —— 理由：owner 决定。arch.md 的 FastAPI、argon2id、生成的接口客户端等条款因此都能满足；接口契约与 mysecretary 现有实现一致（见 Context 的契约表，差异见 D9），日后客户端可以互换后端；博客账号与 mysecretary 账号不互通，mysecretary 保持只读。`chore-bootstrap-site` 提供后端骨架（owner 2026-12-14 决定）—— 来源：人确认（owner 2026-12-14）+ Agent 自定（契约细节的取舍，见 D9）—— 依据：arch.md §1、§3、§4、§7。

**D2（原 D2 的后端部分）后端接口的令牌沿用响应体里的令牌与 `Authorization: Bearer`，后端不下发 Cookie，也不开放 CORS** —— 备选：(a) 后端同时下发 HttpOnly Cookie、双模式鉴权，浏览器直连后端；(b) 浏览器直连后端，令牌放 localStorage —— 理由：arch.md §7 要求的 Cookie 会话发生在浏览器与站点之间，契约要求的响应体令牌发生在站点服务端与后端之间，两者不冲突；浏览器端的 HttpOnly Cookie 会话由界面 change 的 D2 实现，浏览器从不直接调用后端的认证接口，后端因此不开放任何跨域来源。(a) 会让后端的每个写接口都要 CSRF 防护与 CORS 配置，契约里多出 Set-Cookie 行为，服务端组件仍得转发 Cookie；(b) 脚本可读的 30 天刷新令牌是 XSS 的高价值目标，服务端也读不到 —— 来源：人确认（owner 2026-12-14 批准这一偏离；方案由 Agent 提出）—— 依据：arch.md §3、§7；偏离基线：arch.md §7「会话用 Cookie」只在浏览器与站点之间成立，后端接口的会话载体是 Bearer 令牌，**已批准（owner，2026-12-14）**。

**D3（原 D9 的后端部分）协议文档由后端提供：文件随仓库，启动时按版本常量发布到协议文档表；同意接口记录账号同意的版本与时间** —— 备选：站点自己托管协议文本；在注册请求里直接带协议版本（会改契约）—— 理由：沿用 mysecretary 的机制与契约（`GET /legal/terms`、`/legal/privacy`、`/legal/version`、`POST /legal/agree`）。先原样拷贝 mysecretary 的两份 HTML（`backend/src/legal/seeds/terms.html` 与 `privacy.html`，版本 2026-12-03，不改字，owner 2026-12-14 决定），开放注册前再换成博客专用文本并升版，列入 tasks.md 的 Workflow follow-up 与 Risks。版本常量变更并重启后，只有新版本生效，旧版本记录保留但失效。同意接口只在请求的版本与当前生效的用户协议版本一致时才记录，否则 400。协议 HTML 对后端来说是仓库里的受控文件，原样返回；调用方渲染前必须消毒（prod.md BR-5，界面 change 的 D9）。注册后何时调用同意接口、记录失败是否回滚，是调用方的流程，在界面 change —— 来源：人确认（沿用 mysecretary 的文本，owner 2026-12-14）+ Agent 自定（发布机制与同意接口的规则取自契约）—— 依据：prod.md BR-5、arch.md §3、§4。

**D4（原 D10 的后端部分）来源限流放在后端：发验证码、注册、登录每个来源地址每 60 秒合计最多 10 次，计数存 PostgreSQL 的一张表** —— 备选：进程内存（多实例下不准，重启清零）；新增 Redis（多一项基础设施）；站点另做一层限流（来源 change 上一版的方案，当时后端是 mysecretary，看到的永远是站点的 IP）—— 理由：契约规定限流按来源地址计算；计数存 PostgreSQL 是 owner 决定（原 Q1）：不增加基础设施，多实例下准确，百级用户的写入量可忽略。做法：表 `auth_rate_limits`，列为来源标识、窗口起点、计数，按「来源标识 + 窗口起点」唯一；每次请求用一条原子的「插入或加一」语句计数并取回当前值，大于 10 即拒绝，因此并发请求与多个实例合计都不会超限。窗口起点由注入的时钟取整到 60 秒（固定窗口，与 mysecretary 一致），测试用假时钟推进。来源地址取可信代理追加的 `X-Forwarded-For` 的倒数第 N 项，N 是可信跳数，来自配置，默认 1（对应 ALB，即最后一项），忽略访客自带的转发头。表里不存来源地址原文，只存它的 HMAC-SHA256（输入带用途前缀，复用 D7 的验证码哈希密钥，不新增密钥），窗口结束超过 1 小时的行在每次计数时顺带删除（不新增定时任务）。原设计里「计数存储接口加内存实现」不再保留内存实现：涉及数据读写的测试必须连真实 PostgreSQL（arch.md §5）。站点把访客来源地址转发给后端，属于界面 change —— 来源：人确认（计数存 PostgreSQL 表；只存来源地址的 HMAC、不存原文，owner 2026-12-14）+ Agent 自定（限额参数沿用契约；表结构与清理方式；去掉内存实现）—— 依据：arch.md §3、§4、§5、§7，prod.md BR-9。

**D5（原 D16）后端的目录、分层与数据表** —— 备选：把认证放进 `content/` 或新建独立模块 —— 理由：arch.md §3 规定账号与鉴权属于 `core/`。目录：`apps/api/app/core/auth/`（`routers → services → repositories → models`，数据经 Pydantic schemas 进出边界）、`core/email/`（邮件适配）、`core/legal/`（协议文档与种子）、`core/config`。四张新表：`users`、`auth_verification_codes`、`legal_documents`、`auth_rate_limits`（D4）。约定：`snake_case`；时间 `timestamptz`（UTC）；每张表有 `created_at`、`updated_at`；`users.id` 用 UUID（arch.md §3 不暴露自增 id；mysecretary 是自增 bigint，接口里同为字符串）；邮箱存 trim + 小写后的值并建唯一索引。`users` 的列：`id`、`email`、`password_hash`、`nickname`（≤ 64）、`avatar_url`、`timezone`（默认 `Asia/Shanghai`）、`status`（1 正常、2 已注销、3 已封禁，同 mysecretary，本 change 只写入 1）、`failed_login_count`、`locked_until`、`terms_version`、`terms_agreed_at` 与时间戳；没有微信、点数、秘书设置相关的列，也没有角色列（作者角色留给 `post-authoring`）。验证码表同 mysecretary：`email`、`purpose`、`code_hash`、`expires_at`、`attempts`、`consumed_at`，超过 24 小时的记录在每次签发验证码时顺带删除（不新增定时任务与队列类型）。迁移用 Alembic，只新增表（扩展），旧代码不受影响，回滚靠应用回滚，不依赖回滚迁移 —— 来源：Agent 自定 —— 依据：arch.md §3、§4。偏离基线：arch.md §3「个人数据的强制规则」的登记制，见 Baseline Compliance 的 BR-8 一行。

**D6（原 D17）密码与令牌** —— 密码用 argon2id（`argon2-cffi`，取库的默认参数，即 RFC 9106 推荐的低内存档位）；哈希与校验是 CPU 密集操作，放进线程池执行，不阻塞事件循环（arch.md §4 禁止异步路径里的阻塞调用）；账号不存在时也做一次等价的哈希比较，避免从耗时判断邮箱是否已注册（沿用 mysecretary）。令牌用 PyJWT、HS256，载荷只有 `sub`、`iat`、`exp`（契约）；**访问令牌与刷新令牌用两把不同的密钥签发**，续期接口只用刷新密钥验证，受保护接口只用访问密钥验证，因此访问令牌不能续期、刷新令牌不能访问受保护接口。有效期 2 小时与 30 天、两把密钥、可信代理跳数都是配置项，只来自环境变量（`pydantic-settings` 校验），密钥由 Secrets Manager 注入。账号 `status` 不是 1 时，受保护请求与续期都返回 401。续期不吊销旧刷新令牌、退出不做服务端动作（契约，见 Risks）；「改密后旧令牌失效」的条件随找回密码的 change 加入 —— 备选：访问与刷新令牌共用一把密钥（mysecretary 的实现，访问令牌可以换到 30 天的刷新令牌）；在载荷里加令牌类型声明（改变契约规定的载荷）—— 来源：Agent 自定 —— 依据：arch.md §4、§7。

**D7（原 D18）验证码与邮件** —— 验证码用 `secrets` 生成 6 位数字，库里只存 HMAC-SHA256（密钥取自配置，绑定邮箱与用途），比对用常量时间；规则按契约表。**先发邮件、成功后再落库**，发送失败既不占冷却与次数，也不让上一封验证码失效；校验时先原子地占用一次尝试机会再比对，并发猜测也最多比对 5 次（均沿用 mysecretary）。邮件经 `core/email` 的适配器发送（arch.md §3 的集成适配层）：生产用 Amazon SES（arch.md §1 已定），boto3 在线程池里调用，设 10 秒超时（arch.md §4）；本地开发由控制台实现把邮件打印到终端（`MAIL_BACKEND=console`，见 D12(a)），不用邮件捕获工具，也不访问 SES；自动测试用假实现，同样不访问 SES、也不经过控制台实现（arch.md §2）。**发信身份复用 mysecretary 已验证的 SES 域名身份 `curryxu.com`**（owner 2026-12-14 确认）：该身份由 mysecretary 的 base 栈管理，DKIM 已开启，DMARC 记录在 Route 53 托管区，同一 AWS 账号、区域 ap-southeast-1；发件地址 `no-reply@curryxu.com`，是配置项，放 SSM Parameter Store。博客后端自己的任务角色单独授权 `ses:SendEmail`：Resource 限定为该身份，条件 `ses:FromAddress` 等于发件地址（mysecretary 的任务角色也是这样限定的），授权由基础设施 change 配置，博客不创建也不修改这个身份。SES 的生产发信权限（TRANSACTIONAL）是账号级的，mysecretary 用 `deploy/ses-access.sh` 申请（只提交一次），博客不重复申请；是否已获批准没有核对（要查 AWS 账号），账号仍在沙箱时，只有已在 SES 确认的收件邮箱收得到验证码。以上事实来自对 mysecretary 的只读核对（`deploy/cfn/base.yaml` 的 `SesIdentity`、`deploy/cfn/app.yaml` 的任务角色、`deploy/lib/common.sh`、`deploy/README.md` 的「SES 发信」一节，提交 bc36645）。邮件主题为「【curryxu】验证码」，正文为「您正在注册 curryxu 账号，验证码是 {code}，10 分钟内有效。如非本人操作，请忽略这封邮件。」（mysecretary 用「我的秘书」；站名用「curryxu」，owner 2026-12-14 决定，原 Q4）；日志不记录收件人邮箱与验证码（mysecretary 的错误日志含邮箱）；「接口日志不含凭据」只管 `logging` 的输出，不含开发专用的控制台邮件通道（它不经 `logging`、只在 `APP_ENV=local` 可用，生产拒绝启动，D12(b)）。任务角色授权与退信、投诉监控（arch.md §8）属于基础设施，归 `chore-bootstrap-infra`；复用身份带来的依赖与信誉共用问题见 Risks —— 备选：为博客另建一个 SES 域名身份或发件地址（多一份 DNS 与身份要维护）；用 SMTP 或第三方邮件服务（arch.md §1 已选 SES）；本地用 Mailpit 等邮件捕获工具（owner 2026-12-15 否决：它不兼容 SES，会要求再写一个 SMTP 适配器）—— 来源：人确认（站名「curryxu」；复用 `curryxu.com` 的 SES 域名身份与发件地址 `no-reply@curryxu.com`，owner 2026-12-14；本地控制台发信、不用邮件捕获工具，owner 2026-12-15）+ Agent 自定（其余）—— 依据：arch.md §1、§2、§3、§4、§8，prod.md BR-10。

**D8（原 D19，(h) 并入原 D7 的后端部分）接口外形：前缀、错误体、用户资料、用途** —— (a) 前缀是 `/api/v1`，前缀之后的路径与 mysecretary 一致，满足 arch.md §3 的 `/api/v1/` 约定，客户端只需改基础地址；(b) 所有错误用 `application/problem+json`（RFC 9457，arch.md §3），并带契约里的 `statusCode`、`message`、`error`，429 另带 `retryAfterSeconds`（同时设 `Retry-After` 头）作为扩展成员，按 mysecretary 契约解析的客户端不用改；输入校验失败返回 400（FastAPI 默认 422，要改），`message` 是字符串数组；未预期的错误返回 500，`message` 是「Internal server error」，不带内部细节；(c) 来源限流的 429 直接给中文「操作太频繁，请稍后再试」（mysecretary 给英文，由它的客户端翻译）；(d) 用户资料只含 `id`、`nickname`、`avatarUrl`、`timezone`（`GET /users/me` 另含 `createdAt`），不含 mysecretary 的语音回复、夜间总结、问候、睡眠与工作时间等秘书专用字段（owner 决定，原 Q3）；(e) 发验证码的 `purpose` 只接受 `register`，`reset_password` 属于找回密码，传入得到 400（mysecretary 对非法取值同样是 400）；(f) 含令牌与登录态的响应带 `Cache-Control: no-store`，协议文档的 GET 带 `Cache-Control: public, max-age=300` 与 `ETag`（arch.md §3）；(g) 后端不开放 CORS（arch.md §7 只允许本站域名，浏览器不直连后端，见 D2）；(h) OpenAPI 用 `response_model` 与 `responses` 声明成功与错误响应的类型，前端接口客户端由 `make api-client` 生成，生成物随本 change 提交，重新生成后工作区有改动则 `make check` 失败（arch.md §2、§3）；客户端在站点里如何使用（只在服务端、15 秒超时、错误归一）属于界面 change —— 备选：照搬 mysecretary 的错误体与前缀（违反 arch.md §3）；手写客户端（违反 arch.md §2、§3）—— 来源：人确认（(d) 用户资料字段，owner 2026-12-14）+ Agent 自定（其余）—— 依据：arch.md §2、§3、§7。

**D9（原 D20）与 mysecretary 现有实现的差异清单**（owner 要求契约一致；以下每一项都是有意做出的差异，owner 已逐项确认）—— 来源：人确认（owner，2026-12-15）

| # | 项 | mysecretary 现有实现 | 本后端 | 原因与对应决定 |
|---|---|---|---|---|
| 1 | 路径前缀 | `/api` | `/api/v1` | arch.md §3（D8a） |
| 2 | 错误体 | Nest 的 `{statusCode, message, error}`，`application/json` | `application/problem+json`，同时带这三个字段 | arch.md §3（D8b） |
| 3 | 来源限流的 429 | 英文 `ThrottlerException`，由客户端翻译 | 中文「操作太频繁，请稍后再试」，另带 `retryAfterSeconds` 与 `Retry-After` | 用户不会看到英文（D8c） |
| 4 | 令牌签发 | 访问与刷新令牌共用一把密钥，访问令牌可当刷新令牌用 | 两把密钥，载荷不变 | 安全（D6） |
| 5 | 用户资料字段 | 含 7 个秘书专用字段 | 只含 `id`、`nickname`、`avatarUrl`、`timezone`、`createdAt` | 本站没有这些功能；owner 已确认（D8d） |
| 6 | 发码用途 | `register`、`reset_password` | 只有 `register` | 找回密码不在范围（D8e） |
| 7 | 用户 id | 自增 bigint（接口里是字符串） | UUID（接口里是字符串） | arch.md §3（D5） |
| 8 | 注册副作用 | 赠送新用户点数 | 无 | 本站没有点数 |
| 9 | 验证码邮件文案 | 「我的秘书」 | 「curryxu」 | 站名；owner 已确认（D7） |
| 10 | 密码哈希 | scrypt | argon2id | arch.md §4（D6） |
| 11 | 验证码记录清理 | 每天凌晨 3 点的定时任务 | 签发时顺带清理 | 不新增任务类型（D5） |
| 12 | 日志 | 错误日志含收件人邮箱 | 不含邮箱 | BR-9（D7） |
| 13 | CORS | 允许任何来源 | 不开放 | arch.md §7（D2、D8g） |

**D10（无对应的原决定，拆分搬运时新增）搬运时对规格与任务的处理** —— (a) 来源规格的「凭据不外泄」一条同时管站点与后端，Requirement 名称在 `account` 内必须唯一，两个 change 不能各留一条同名的；所以把后端的那个场景（认证接口的日志不含凭据）独立成本 change 的 Requirement「接口日志不含凭据」，并补一个「失败请求的日志也不含凭据」场景以满足每条需求至少 2 个场景（sdd-standard §3.2），「凭据不外泄」的其余 4 个场景留在界面 change，因此本 change 是 18 条 Requirement，不是 17 条；(b) 为使 D4 的「多实例合计」可验证，在「接口来源限流」加一个「多个应用实例合计计数」场景；(c) 为使 D7 的站名与 D8d 的用户资料字段可验证，把邮件主题「【curryxu】验证码」写进「发送验证码接口」的发送成功场景，把 `user` 与 `/users/me` 的字段清单写进「注册接口」「登录接口」「当前用户接口」的主路径场景；(d) 来源 tasks 的验证里有几处依赖了后面任务才有的接口，调整为：「其他接口不计入限额」的验证从 1.1 移到 4.1（那时 refresh、logout、`/users/me`、协议接口都已存在）；「接口日志不含凭据」的完整流程（发码、注册、登录、续期）的验证放到 3.1，1.1 只证明脱敏过滤器；「接口来源限流」与「接口错误格式」里以登录触发的场景，1.1 用测试专用路由证明机制，2.2 再用真实登录接口复核；`users` 表的迁移提前到 1.2，因为「邮箱已注册」的 409 场景需要已有账号；(e) 除 (b)(c)(f) 所列，没有改动任何 Requirement 的正文与场景；另外 11 条 Requirement 与来源逐字相同；(f) 写 plan 时发现「验证码邮件发送失败」的第二个场景与「验证码校验规则」矛盾：邮件服务恢复后成功重发会签发新验证码，旧的 123456 随之失效（同一邮箱同一用途只有最新一封有效），所以「再次请求得到 200，随后用 123456 注册得到 201」不可能同时成立。改成两个场景：「失败不占冷却与次数」（过去 1 小时已成功发送 4 封，一次 503 之后，恢复后再请求仍得到 200，既证明不占冷却，也证明不占每小时次数）与「失败后旧验证码仍有效」（503 之后直接用旧验证码注册得到 201）；Requirement 正文不变 —— 来源：人确认（owner 2026-12-14 接受 18 条 Requirement；(f) 对规格的修正：人确认（owner，2026-12-15））+ Agent 自定（(a) 到 (e) 的其余搬运处理）—— 依据：sdd-standard §2、§3.2、§3.4。

**D11（无对应的原决定，写 plan 时新增）可测试性的接缝、事务边界与测试命名** —— (a) 时间由注入的 `Clock` 给出，所有比较都把时钟给的时间当参数传进 SQL，不用数据库的 `now()`；令牌的过期用时钟手工判断（关闭 PyJWT 自带的 `exp` 与 `iat` 检查），使假时钟能驱动令牌过期；(b) 邮件经 `EmailSender` 协议，生产实现 `SesEmailSender`，测试用 `FakeEmailSender`；(c) 失败路径上必须留下的写入（登录失败计数与锁定、验证码尝试次数）先提交再抛领域异常，来源限流的计数用独立会话与事务，都不随请求事务回滚；(d) 请求模型只检查类型与长度上限（email ≤ 320、code ≤ 16、password ≤ 256，同 mysecretary），邮箱格式与密码规则在 service 里检查，使 message 与规格逐字一致；`purpose` 用只含 `register` 的字面量类型，其他取值由校验得到 400；JSON 字段名用 camelCase（契约），Python 里用 snake_case 加别名；(e) 同一邮箱同一用途的发码，在事务里先取 `pg_advisory_xact_lock`（由邮箱与用途算出键）再检查冷却，使连点两次「获取验证码」只发一封邮件、不出现两封验证码互相取代（mysecretary 是先查后写，没有这一层）；(f) 密码里的「字母」与「数字」按 ASCII 判断（`[A-Za-z]`、`[0-9]`，同 mysecretary），长度按字符数；(g) 测试函数名用 `test_<需求名>__<场景名>`，需求名与场景名原样用中文，空格换成下划线，使每个 Scenario 与测试一一对应（arch.md §5 的可追溯）；(h) 访问令牌与刷新令牌的 `sub` 是用户 id 的字符串形式，`sub` 不是合法 UUID 的令牌一律按无效令牌处理（401），不报 500 —— 备选：先查后写、不加锁（与 mysecretary 一致，实现更简单）；用 PyJWT 自带的过期检查（假时钟无法驱动）—— 理由：连点验证码按钮是真实会发生的操作，加锁的代价只是发信那几秒占一个连接，百级用户下可接受；其余各条是让规格里的每个场景都能被自动化测试稳定证明 —— 来源：人确认（owner，2026-12-15）—— 依据：arch.md §3、§4、§5，prod.md BR-11。

**D12（无对应的原决定，骨架落地后更新 plan 时新增）与骨架对接的决定** —— (a) **本地发信：控制台实现。** `ConsoleEmailSender` 把每封邮件作为一个块，一次写入注入的文本流（缺省 `sys.stderr`），不经 `logging`；`MAIL_BACKEND`（`ses` 缺省 \| `console`）选择实现；`Settings` 的 `model_validator` 在 `APP_ENV=production` 且 `MAIL_BACKEND=console` 时抛 `ValueError`，进程拒绝启动；`docker-compose.yml` 的 `api` 服务与 `scripts/dev.sh` 默认 `MAIL_BACKEND=console`，`migrate` 服务不设。不再有 `ses_endpoint_url` 配置项，也不写 SMTP 适配器。块的格式：`[dev-mail] begin` 独占一行，接着 `To: 收件地址`、`Subject: 主题`、`Body:`，然后是原样的正文，最后 `[dev-mail] end` 独占一行；下游冒烟用例找最后一个收件地址等于目标邮箱的块，用 `验证码是 (\d{6})` 取验证码；(b) **控制台通道不算接口日志**：规格「接口日志不含凭据」只管 `logging` 的输出；控制台通道是开发专用的发送渠道，不经 `logging`、不经脱敏过滤器，所以不为它给过滤器开例外；测试证明开启它之后接口日志仍不含凭据；(c) **认证密钥在 lifespan 启动时解析，不是 `Settings` 的必填项**：`JWT_ACCESS_SECRET`、`JWT_REFRESH_SECRET`、`AUTH_HASH_SECRET` 在 `Settings` 里是可选字段；lifespan 里的 `resolve_auth_keys` 在生产缺任何一个、或访问与刷新密钥相同时抛 `RuntimeError`（uvicorn 启动失败），在 `APP_ENV=local` 缺省时各自随机生成 32 字节（进程内有效）；(d) **协议文档在 lifespan 里用后台任务发布**，启动不等它完成，失败只记异常类型名，不抛出；(e) **脱敏过滤器在 `setup_logging` 里挂到它创建的那个 JSON handler 上**；异常的堆栈文本脱敏后并入消息，不依赖 JSON 格式化器怎样处理 `exc_info`；(f) 迁移用顺序编号 0002、0003、0004（`--rev-id`），沿用基线迁移的 `0001`；既有的迁移测试从「版本号恰好是 0001」改为「等于迁移脚本目录的 head」 —— 备选：(c) 把三把密钥写成 `Settings` 的必填项（`alembic/env.py`、`scripts/export_openapi.py`、compose 的 `migrate` 服务都会构造 `Settings`，`make migrate` 与 `make api-client` 会因此要求密钥）；在 `create_app` 里解析密钥（既有的 `test_openapi` 用生产模式、没有密钥的设置调用 `create_app`，会失败）；(d) 在 lifespan 里 `await` 发布（既有的 `test_readyz` 要求数据库不可达或挂起时应用仍能启动，挂起的那个要求整个 lifespan 加 `/readyz` 在 3 秒内完成）；把协议文档放进迁移（规格与 D3 写的是启动时发布）；(a) 用 Mailpit 等捕获工具（owner 否决） —— 理由：(c)(d) 是被骨架里既有的代码与测试逼出来的；(a)(b) 是 owner 2026-12-15 的决定在本 change 里的落地；(e) 骨架交接表说过滤器已挂上，代码里没有，骨架 design.md D10 写明由本 change 挂载 —— 来源：人确认（owner 2026-12-18 接受 D12 的 (a) 到 (f) 全部各项；其中 (a) 的本地打印与生产拒绝启动、(b) 的界定早在 2026-12-15 由 owner 确认，骨架 design.md D6）；基线维护人（curry）2026-12-18 同意本 change 改写 docs/baseline/arch.md §2 的 `make dev` 行—— 依据：arch.md §2、§3、§4、§8，prod.md BR-9；骨架 design.md D6、D10 与「占位符交接表」。

**D13（无对应的原决定，实施阶段新增）实施时 Agent 替 owner 做的决定** —— 以下各项都是 apply 过程中遇到计划没写清、或计划与实际代码不一致时，由执行 Agent 当场裁定的，**来源：人确认（owner 2026-12-18 在 Orca item 1 上答复，接受 D13 的 (a) 到 (k) 全部各项；各项原由 Agent 在 apply 时裁定）**；每条后面写明出错的代价，对不上意图的就按这个返工。(a) 来源限流「多个应用实例合计计数」的集成测试给两个实例传同一个 `auth_hash_secret`：本地模式下每个进程默认随机生成验证码哈希密钥，不共用就无法合计，生产里各实例读同一份密钥；代价：只是测试装配，限流代码不受影响。(b) `apps/api/pyproject.toml` 为 `boto3.*`、`botocore.*` 加 mypy 的 `ignore_missing_imports`（botocore 不带类型桩，strict 下否则无法通过）；备选 `boto3-stubs` 会多一个开发依赖；代价：boto3 调用不受类型检查，适配器很薄且有 Stubber 测试覆盖。(c) 命名与计划不同：复用已有的 `UserRepository.find_by_email`（计划写 `get_by_email`），新方法叫 `UserRepository.find_by_id`（计划写 `get_by_id`），与既有 `find_by_*` 一致；代价：一次改名。(d) `register` 的 201 响应也带 `Cache-Control: no-store`：D8(f) 与 arch.md §3 要求含令牌的响应不可被共享缓存，规格只有登录的场景；代价：一个响应头，另有测试 `test_register__含令牌的响应带no_store`。(e) `GET /legal/version` 的 ETag 取 `sha256(f"{terms_version or ''}\n{privacy_version or ''}")` 的带引号十六进制，`If-None-Match` 相同或为 `*` 时返回 304（计划只定义了文档接口的 ETag 公式）；代价：换一种同样有效的校验值。(f) OpenAPI 去掉框架默认的 `422` 响应与 `HTTPValidationError`、`ValidationError` 两个组件，所有带请求体的操作声明 400 的 `ProblemDetails`（`refresh` 比计划多声明一个 400），新增测试 `test_openapi__不声明422`：运行时校验失败返回 400，文档里留着不会出现的 422 会让界面 change 的生成客户端带上误导的错误类型；代价：几行后处理代码与重新生成的客户端。(g) `apps/api/alembic/env.py` 的 `fileConfig` 加 `disable_existing_loggers=False`（计划文件清单之外的一行）：测试会话里 session 级夹具执行迁移时，默认会把已存在的 `app.*` logger 全部静默禁用，使日志类断言形同虚设；`alembic` 命令行为无其他变化；代价：一行改回即可。(h) 实施中自查发现 `publish_seed_documents` 在 service 里直接执行 SQL，违反 arch.md §3「repositories 是唯一发 SQL 的地方」，已移入 `LegalDocumentRepository.deactivate_active`（时间改由注入的时钟传参，`publish_seed_documents` 多一个可选的 `clock` 参数），并新增分层守卫测试 `test_layering__只有repositories发SQL`（AST 扫描，允许清单只有骨架的 `db/health.py` 与 `legal/models.py` 的部分索引谓词）；代价：一个小测试。(i) Python 标识符不能含全角顿号「、」，所以场景「令牌过期、被篡改或是刷新令牌」的测试名写成 `test_当前用户接口__令牌过期被篡改或是刷新令牌`（覆盖表按去掉标点后的名字匹配）。(j) 终审后的收尾修复：`TokenService.decode` 对类型不对的 `exp`、`iat`（含布尔、无穷）一律按无效令牌返回 401，不再 500；`consume_unconsummated` 改名为 `consume_unconsumed`；删除未使用的 `VerificationCodeRepository.find_by_id`；两条日志与限流测试补上正向对照；代价：几处小改动。(k) 过程类：tasks.md 的 1.1、1.2 各跨两个 plan Task，等两个 Task 都完成并评审通过后才勾选；新增依赖的用途、许可证、体积由 controller 写进 verification.md，不由子 Agent 写；迁移用的临时数据库是 compose 项目 `curryxu-authapi`（端口 5433），用完已拆除（`down -v`，只删它自己的卷）；代价：无。**已知遗留（Minor，不阻塞，已记入 apply 报告）**：`clear_login_failures` 的 `updated_at` 仍用数据库 `NOW()`；`register` 与 `login` 路由里重复构造 `AuthResponse`；日志脱敏正则的键名没有词边界（只会多脱敏）；分层守卫测试识别不到别名导入的 `text`。**未做**：界面、`make e2e`（本 change 没有界面，`make check` 也不含它）、协议文本换成博客专用版本（开放注册之前再做，见 Workflow follow-up）。

**D14（无对应的原决定，第 1 次 verify 之后新增）数据库异常的 500 日志不带绑定参数** —— verify 的警告 W1：写 `users` 的语句失败时，SQLAlchemy 的异常信息会附上 `[parameters: …]`，其中的 argon2id 哈希与昵称经 `logger.exception` 进入日志（邮箱已被脱敏过滤器遮住，哈希与昵称没有）。处理：(a) `create_async_engine` 加 `hide_parameters=True`，异常信息不再带绑定参数（根因）；(b) `log_redaction` 增加 `\$argon2[a-z]*\$\S+` 的兜底脱敏，替换为 `[hash]`，万一哈希从别的路径进入日志也被遮住；(c) 新增集成测试 `test_接口日志不含凭据__数据库异常的500日志也不含密码哈希与昵称`（用数据库触发器让写 `users` 的语句失败，断言 500 日志不含 `$argon2`、昵称与密码，并断言数据库错误本身确实进了日志）与单元测试 `test_接口日志不含凭据__脱敏过滤器遮住argon2哈希`；(d) 规格「接口日志不含凭据」的文字不改：它逐字列的是密码、验证码、令牌与邮箱，哈希不在其中，本条是对 arch.md §4 与 prod.md BR-9 意图的补强 —— 备选：不修，只登记到后续 change（owner 选择本 change 内修）；只加兜底脱敏而不改引擎（昵称等其他参数仍会泄露）—— 来源：人确认（owner 2026-12-19 决定本 change 内修 W1）+ Agent 自定（兜底脱敏的写法：正则与替换为 `[hash]`；用触发器制造失败；不改规格文字）—— 依据：arch.md §4、prod.md BR-9；代价：兜底正则的 `\S+` 会连同哈希后面紧跟的非空白字符一并遮住（只会多脱敏）；开了 `hide_parameters` 之后，数据库异常日志里没有绑定参数的值，排障只能靠异常类、数据库错误文字、SQL 文本与堆栈（owner 2026-12-19 在 Orca item 1 上决定补上这半句，不改代码）。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| prod.md BR-5 展示前消毒 | 协议 HTML 是仓库里的受控文件，后端原样返回、不渲染；展示前的白名单消毒由界面 change 负责（D3） | 否 |
| prod.md BR-6 / AC-2 需要登录 | `GET /users/me`、`POST /legal/agree` 缺令牌或令牌无效返回 401，响应不含受保护内容（规格「当前用户接口」「协议同意接口」） | 「已登录但无权」不适用：本 change 没有区分角色的接口，留给 `tool-hub` |
| prod.md BR-7 用户数据归属 | `GET /users/me` 只返回当前令牌对应用户自己的资料，有「用户 A 读不到用户 B」的接口测试（规格「当前用户接口」） | 否 |
| prod.md BR-8 / AC-5 导出与删除 | 本 change 新增保存邮箱的 `users` 表与 `auth_verification_codes` 表，但导出与注销流程还不存在，也没有注销接口 | **偏离基线：prod.md §4 BR-8、§8 AC-5，以及 arch.md §3 个人数据的登记制**；**已批准（owner，2026-12-14）**：账号表先上线，导出与注销以后做。仍建议在对外开放注册之前完成后续 change `add-account-data-controls`，并把这两张表登记进去 |
| prod.md BR-9 个人信息最小化 | 只收集邮箱、密码哈希与昵称；来源地址只存 HMAC，计数行至多保留约 1 小时，验证码记录最多保留 24 小时；密码、令牌、验证码、邮箱不进日志与 URL（规格「接口日志不含凭据」，D4、D5、D7）；开发专用的控制台邮件通道含收件邮箱与验证码，但它不是日志（不经 `logging`、只在 `APP_ENV=local`、生产拒绝启动），对 BR-9 与 arch.md §4「日志脱敏」的这一界定已由 owner 确认（2026-12-15，D12(b)） | 否 |
| prod.md BR-10 外部集成 | SES 经官方 SDK 接入；发信身份是 mysecretary 的 base 栈管理的 `curryxu.com` 域名身份，博客只是使用方，身份的归属与风险见 D7 与 Risks；凭据用 ECS 任务角色的 IAM 权限，不存密钥，权限最小化（只允许用该身份、以 `no-reply@curryxu.com` 发信，由基础设施 change 配置）；邮件失败时返回 503 与中文提示，调用方可立即重试，失败只影响账号相关接口（规格「验证码邮件发送失败」） | 否 |
| prod.md BR-11 / AC-4 用量上限 | 发邮件有成本：每邮箱每用途 60 秒冷却与每小时 5 封，每来源地址每 60 秒 10 次；超限时返回 429 与 `retryAfterSeconds`，即额度恢复的时间（规格「验证码发送频率限制」「接口来源限流」） | 否；这是认证专用的防滥用限流，不是 `core` 的 quota 机制（尚未存在），如 owner 要求邮件纳入 quota 另议 |
| prod.md BR-12 / AC-3 失败行为 | 邮件失败不占冷却与次数、不使旧验证码失效，可立即重试（规格「验证码邮件发送失败」） | 否 |
| prod.md AC-1 展示内容 | 本 change 不展示文章等内容 | 不适用 |
| prod.md AC-6 页面类需求 | 本 change 没有页面与列表 | 不适用 |
| arch.md §1 技术栈 | Python 3.14、FastAPI + Pydantic v2、SQLAlchemy 2 异步 + psycopg 3 + Alembic、PostgreSQL 18、uv；邮件：SES | 否 |
| arch.md §2 命令与落地状态 | 绿灯用 `make check`；落地状态已是「已落地」（`chore-bootstrap-site`，2026-12-18），后端骨架可用（D1）；plan 里的命令与路径都是骨架的真实值，没有占位符 | 否 |
| arch.md §2 / §3 生成的接口客户端 | OpenAPI 声明成功与错误类型，用 `make api-client` 生成，生成后有改动则检查失败（D8h） | 否 |
| arch.md §2 测试不得访问真实外部服务 | 邮件用假实现，数据库用容器里的真实 PostgreSQL；自动测试不经控制台发信实现（D7、D12(a)） | 否 |
| arch.md §2 `make dev` 行（验证码邮件） | 基线写明 `ConsoleEmailSender`、`MAIL_BACKEND` 与「生产模式拒绝启动」的守卫由本 change 实现，并同步改写该行；plan Task 3 的最后一步改写它（D12(a)） | 否；这是对基线文件的修改，基线维护人（curry）已于 2026-12-18 评审并同意（sdd-standard §1）。邮件捕获工具的偏离已由 owner 批准（2026-12-15，骨架 design.md D6） |
| arch.md §3 目录与依赖方向 | 后端：`core/auth`、`core/email`、`core/legal`，`routers → services → repositories → models`，只有 repository 发 SQL（D5） | 否 |
| arch.md §3 core 的统一机制 | 邮件走集成适配层，统一超时与失败表现（D7）；用量（quota）见 BR-11 一行；任务与队列：本 change 不新增任务类型 | 否 |
| arch.md §3 接口约定 | `/api/v1/` 前缀；错误用 problem+json；公开 GET 带 `Cache-Control` 与 `ETag`，带登录态的响应 `no-store`；没有列表接口与长任务接口，分页与 202 不适用（D8） | 否 |
| arch.md §3 数据库约定 | `snake_case`、`timestamptz`、`created_at` 与 `updated_at`、UUID、Alembic 只新增表（D5） | 否 |
| arch.md §3 个人数据的强制规则 | `users` 表就是个人数据的归属表；验证码表与计数表在注册前没有 `user_id`，按邮箱或来源标识存取 | 见 BR-8 一行（登记制偏离） |
| arch.md §4 Python | ruff 与 mypy strict；业务错误用领域异常，在统一处理里转成 problem+json；配置只来自环境变量；SES 调用 10 秒超时；argon2id；结构化 JSON 日志经脱敏过滤；哈希与 boto3 放线程池，不在 `routers` 里访问数据库；密钥只来自环境变量，本地缺省时每次启动随机生成（D12(c)）；脱敏过滤器挂在骨架的 JSON handler 上（D12(e)）（D6、D7） | 否 |
| arch.md §5 测试分层 | 见 Test Strategy；后端用 pytest 单元与连真实 PostgreSQL 的集成测试，含权限与数据隔离；规格里的每个 Scenario 至少一个自动化测试，测试名含需求或场景名 | 否 |
| arch.md §6 NFR | 容量假设（百级用户，并发低于 50）下，argon2id 的 CPU 开销与每次请求一次计数写入可接受；无长任务 | 否 |
| arch.md §7 账号与会话 | 邮箱验证后才可用；argon2id；注册、登录、发码限流（D4）；角色与 TOTP 不在范围 | **偏离基线：arch.md §7「会话用 Cookie」**：后端接口用 Bearer 令牌（D2），浏览器端的 Cookie 会话由界面 change 实现；**已批准（owner，2026-12-14）**；作者角色后端暂无，后续 `post-authoring` 需另行解决 |
| arch.md §7 CORS 与密钥 | 后端不开放 CORS；两把 JWT 密钥与验证码哈希密钥由 Secrets Manager 注入，SES 区域与发件地址由 SSM 注入，不进仓库与镜像 | 否 |
| arch.md §7 依赖 | 新增后端依赖 `argon2-cffi`、`PyJWT`、`email-validator`、`boto3`；选型时说明用途、许可证、体积（plan 里写） | 否 |
| arch.md §8 可观测性 | 认证事件输出结构化 JSON 日志，不含凭据与邮箱；`/healthz`、`/readyz`、SES 退信与投诉告警归 `chore-bootstrap-site` 与基础设施 change | 否 |
| arch.md §9 工具链排除目录 | 由 `chore-bootstrap-site` 配置，本 change 不新增 | 否 |
| docs/baseline/design.md 设计基线 | 本 change 没有界面 | 不适用 |

## Risks / Trade-offs

- [可信代理跳数配置错误：设小了会让所有访客共用一个限额，设大了会让限额可被伪造的转发头绕过] → 规格「接口来源限流」有「伪造的转发头不能绕过限额」场景；跳数默认 1，由基础设施 change 核对站点、ALB、后端之间的实际拓扑后设定。
- [界面 change 若不转发访客自己的来源地址，后端看到的永远是站点的地址，全站访客共用每 60 秒 10 次] → 界面 change 有对应需求「认证请求来源限流」；本 change 的限流规格只证明后端按请求里的来源地址计数。
- [账号枚举：发注册验证码时对已注册邮箱返回 409] → 这是契约行为，规格里写成「该邮箱已注册」；靠来源限流（D4）与验证码冷却降低批量探测。登录锁定的 429 同样会暴露邮箱已注册（只有已注册的邮箱会被锁定），也是 mysecretary 的契约行为，不改代码（verify S1，owner 2026-12-19 决定）。
- [退出什么都不做，续期不吊销旧刷新令牌，后端没有吊销机制] → 被窃取的刷新令牌最长 30 天内仍有效；缓解是两把密钥使访问令牌换不到刷新令牌、令牌不进日志；彻底解决要加令牌吊销（另开 change）。
- [登录失败锁定可被他人用来刻意锁住某个账号 15 分钟（契约行为）] → 来源限流限制了单个来源的尝试速度；找回密码与更细的防护另议。
- [固定窗口在窗口交界处可在很短时间内放行最多 20 次] → 与 mysecretary 的契约一致，百级用户下可接受；要收紧时改成滑动窗口，不改接口。
- [协议文本是另一个产品的文本：产品名是「智能日程助手」，并含点数计费、支付宝充值、日历写入、第三方大模型等与博客无关的条款；两份文本的「统一社会信用代码」是占位符，版本说明是 V1.2、2026 年 12 月 3 日生效] → owner 决定先沿用，开放注册前换成博客专用文本并升版（版本机制已支持），列入 tasks.md 的 Workflow follow-up，也是 prod.md 遗留事项「合规」的一部分。需要替换的位置（文本在 mysecretary 的 `backend/src/legal/seeds/terms.html` 与 `privacy.html`）：产品名「智能日程助手」共 8 处（用户协议第 7、8（2 处）、77 行，隐私政策第 7、8（2 处）、66 行，其中「智能日程助手工作室」在两份第 8 行各 1 处）；与博客无关的条款：用户协议第 13、30 行（本服务含对话、提醒、日历写入、点数计费）、第 34–41 行（第五条：点数、赠送 50 点、支付宝充值、退款、发票）、第 43–47 行（收集聊天内容与订单、DeepSeek 处理聊天内容、日历权限、敏感个人信息）、第 58、64 行（提醒服务、冻结点数），隐私政策第 16 行（日历信息）、第 21–22 行（DeepSeek、计费与交易）、第 30、36、39、40 行（AWS 新加坡、支付宝、Apple 内购）。两份文本里没有「我的秘书」字样，该字样只出现在 mysecretary 的验证码邮件里，本后端的邮件已改用「curryxu」（D7）。
- [博客账号与 mysecretary 账号不互通] → 已有 mysecretary 账号的人需要另行注册；两处用同一个邮箱互不影响。
- [后端与 mysecretary 的契约日后各自演进会发散] → 契约来源提交记在 Context，差异清单在 D9；两边不共用客户端时无影响。
- [argon2id 占用 CPU，登录与注册突发时线程池与 Fargate 规格可能不够] → 百级用户、并发低于 50（arch.md §6）下可接受，来源限流兜底；规格由基础设施 change 定。
- [每次发码、注册、登录多一次计数表写入] → 百级用户的写入量可忽略；过期行随写入顺带清理，表不会无限增长。
- [博客复用 mysecretary 的 base 栈管理的 `curryxu.com` SES 域名身份（人确认，owner 2026-12-14）：删除或改动那个栈会让博客也发不了信；两个应用共用同一身份与账号的发信信誉，博客的退信或投诉会影响 mysecretary，反过来也一样；SES 沙箱状态是账号级的，账号仍在沙箱时只有已确认的收件邮箱收得到验证码] → 动 mysecretary 的 base 栈之前先确认博客的依赖；博客自己的任务角色单独授权并限定身份与发件地址（D7）；退信与投诉监控（arch.md §8）归 `chore-bootstrap-infra`；开放注册之前确认账号已退出沙箱；开发与测试用假实现与邮件捕获工具，不受影响。
- [`users` 表没有角色列，作者角色无处存放] → 留给 `post-authoring` 与 `tool-hub`，它们用扩展迁移加列。
- [本地控制台发信把验证码与收件邮箱打印到开发者自己的终端与 `docker compose logs`] → 只在 `APP_ENV=local` 且 `MAIL_BACKEND=console` 时存在；生产模式在配置校验处拒绝启动（有测试）；它不经 `logging`，所以不绕过脱敏过滤器；owner 已确认这一界定（2026-12-15）。
- [认证密钥在本地缺省时每次启动随机生成：`make dev` 的 `--reload` 每次重载都会换，已签发的令牌与未用的验证码随之失效] → 只影响本地开发，重新登录、重新发码即可；生产缺任何一把密钥都拒绝启动，不会走随机分支（D12(c)）。
- [协议文档在 lifespan 里后台发布：启动时数据库不可达则不发布，`GET /legal/*` 返回 404，直到下次重启；`/readyz` 不覆盖这一点] → 既有的 `test_readyz` 要求数据库不可达时应用仍能启动，所以启动时不能等数据库；正常顺序是先 `make migrate`（数据库可达）再起应用，这个窗口很小；失败只记异常类型名到日志（D12(d)）。
- [本 change 要修改基线文件 arch.md §2 的 `make dev` 行] → 基线自己写明由本 change 同步改写；基线维护人（curry）已于 2026-12-18 同意，合并后基线修订号变化，下游 change 在 apply 前对比 `x-baseline-rev`。
- [与界面 change 共用 `account` 能力：Requirement 重名或归档顺序错误会让归档失败或静默丢内容] → 本 change 先归档并创建主规格；两个 change 的 Requirement 名称互不相同（D10a）；界面 change 归档前合入最新的 main，delta 不写 Purpose。

## Migration Plan

对外无破坏性变化：新增 `/api/v1/auth/*`、`/api/v1/users/me`、`/api/v1/legal/*`，不改既有 URL。数据库：新增 `users`、`auth_verification_codes`、`legal_documents`、`auth_rate_limits`，只扩展，用 `make migrate` 先于应用部署；迁移依次是 0002（`auth_rate_limits`）、0003（`users` 与 `auth_verification_codes`）、0004（`legal_documents`）；协议文档表在后端启动后由后台任务发布种子（D12(d)）。新增配置项（均只来自环境变量）：数据库连接、访问与刷新两把 JWT 密钥与验证码哈希密钥（Secrets Manager；生产缺任何一个都拒绝启动，`APP_ENV=local` 缺省时随机生成，D12(c)）、SES 区域与发件地址（SSM）、令牌有效期、可信代理跳数（默认 1）、`MAIL_BACKEND`（`ses` 缺省；`console` 只在 `APP_ENV=local` 可用）；基础设施 change 在生产要显式设 `APP_ENV=production`，`MAIL_BACKEND` 保持缺省的 `ses`。回滚：回退后端镜像到上一版本，新表保留不用，不回滚迁移；已建立的账号留在账号库，不受影响。

## Test Strategy

按 arch.md §5 的分层。每个 Scenario 至少一个自动化测试，测试名包含需求名或场景名。「后端单元」指 pytest 对 service 与纯函数，不连数据库，时钟用假时钟；「后端集成」指 pytest + testcontainers + httpx，连真实 PostgreSQL，邮件用假实现，用户间隔离与权限用例都在这一层；「任务与集成」指邮件适配器，用假的 SES 客户端，不访问真实 AWS；「产物检查」指 `make check` 里的接口契约一致性检查。测试夹具建在骨架已有的 `postgres_url`、`db_session` 与自动清表之上，命令用 arch.md §2 的「单个测试的运行方式」。本 change 没有界面，前端单元、端到端、可访问性、性能这几层不适用。

| 需求 | 后端单元 | 后端集成（真实 PostgreSQL） | 任务与集成 / 产物检查 |
|---|---|---|---|
| 发送验证码接口 | 邮箱规范化与校验函数；purpose 取值 | 发送成功（假邮件收到 6 位验证码，主题含「curryxu」，响应不含验证码）；已注册 409；格式错误 400；`reset_password` 400 | 无 |
| 验证码发送频率限制 | 冷却与每小时计算（假时钟） | 20 秒后 429 与剩余秒数；第 6 次 429；61 秒后可再发 | 无 |
| 验证码邮件发送失败 | 先发后存的顺序 | 假邮件拒绝时 503、不计数、旧验证码仍可用 | 适配器把假 SES 的拒绝与 10 秒超时映射为发送失败 |
| 验证码校验规则 | 过期、一次性、取代、5 次作废的判断（假时钟） | 过期、重放、取代、第 5 次错误后正确码被拒 | 无 |
| 注册接口 | 昵称截取 | 注册成功的响应结构与 `user` 字段清单；验证码错误不建账号；邮箱格式错误；并发注册只建一个账号 | 无 |
| 密码规则 | 规则函数的各边界（7、8、64、65 位；缺字母；缺数字） | 400 的原因文案；不合格时验证码未被消耗 | 无 |
| 密码存储 | 哈希与校验函数 | 账号库里没有明文且两个账号的值不同；响应不含密码与哈希 | 无 |
| 登录接口 | 邮箱规范化 | 登录成功与 `user` 字段清单；大小写与空格；`Cache-Control: no-store` | 无 |
| 登录失败响应统一 | 无 | 三种失败的响应逐字相同；账号不可用 | 无 |
| 登录失败锁定 | 失败计数与锁定判断（假时钟） | 第 5 次失败后 429 与 `retryAfterSeconds`；到期恢复；成功清零 | 无 |
| 令牌与续期接口 | 令牌签发与验证、两把密钥、有效期 | 续期换发；过期与篡改的 401；访问令牌不能续期；载荷与有效期 | 无 |
| 退出接口 | 无 | 无令牌 200；令牌仍可用 | 无 |
| 当前用户接口 | 无 | 只读自己的资料与五个字段（用户 A 读不到用户 B）；缺少、过期、篡改、刷新令牌的 401；账号不可用 401；`no-store` | 无 |
| 协议文档接口 | 版本常量与发布判断 | 读取三个接口；无生效文档 404；升版后只有新版本生效；缓存头与 304 | 无 |
| 协议同意接口 | 无 | 同意当前版本并记录时间；旧版本 400；未登录 401 | 无 |
| 接口来源限流 | 固定窗口计数、来源地址提取（假时钟） | 第 11 次 429；来源隔离；61 秒后恢复；其他接口不计入；伪造转发头无效；两个应用实例共用同一数据库时合计计数 | 无 |
| 接口错误格式 | 异常到 problem+json 的转换 | 业务错误、输入校验失败（400 与数组）、限流、500 不泄露细节 | `make api-client` 后工作区无改动，生成的类型含全部接口的成功与错误体 |
| 接口日志不含凭据 | 日志脱敏过滤器 | 完成发码、注册、登录、续期后捕获的日志不含凭据与邮箱；失败请求的日志同样不含 | 无 |

另有不属于任何 Requirement、但由 owner 的决定与骨架约束带来的守卫测试：生产模式拒绝控制台发信与 `MAIL_BACKEND` 的取值（`Settings` 校验，后端单元）、控制台发信的块格式与「不经 `logging`」（后端单元）、控制台通道开启时接口日志仍不含凭据（后端集成）、认证密钥的解析（后端单元）、协议文档发布失败不阻止启动（后端单元，另有既有的 `test_readyz` 做回归保护）。每个改路由的 Task 都重新生成并提交契约产物，`make check` 的 `api-contract` 是这一层的产物检查；另有 `make check` 的类型检查、lint 与构建。

## Open Questions

owner 已回答（2026-12-14）：认证后端自建、找回密码不做（Non-goals）、拆成两个 change 与实施顺序（Context）、计数存 PostgreSQL 表（原 Q1，D4）、用户资料字段（原 Q3，D8d）、协议文本先沿用并在开放注册前替换、邮件站名用「curryxu」（原 Q4，D3、D7）、`chore-bootstrap-site` 含后端骨架（原 Q5，Context）、规模拆分（原 Q7）、验证码邮件复用 mysecretary 的 `curryxu.com` SES 域名身份与发件地址 `no-reply@curryxu.com`（原 Q2，D7、Risks）、D2 的偏离（后端 Bearer）与 BR-8、AC-5、登记制的偏离获批（Baseline Compliance）、18 条 Requirement（D10）、限流表只存来源地址的 HMAC（D4）。2026-12-15 又回答：D10(f) 对「验证码邮件发送失败」场景的拆分、D11 的 (a) 到 (h)（含发码加数据库咨询锁）、D9 与 mysecretary 的全部 13 项差异（原 Q6）。2026-12-15（骨架 design.md D6）：本地不用邮件捕获工具，验证码邮件由后端打印到终端，只在 `APP_ENV=local` 可用、生产拒绝启动（原「邮件捕获工具选型」一条关闭）。2026-12-18：D12 全部接受；基线维护人同意本 change 改写 arch.md §2 的 `make dev` 行；owner 在 Orca item 1 上答复，D13 (a) 到 (k) 全部接受。

目前没有需要 owner 回答的问题。

可以延后、不改变规格与任务拆分的问题：
- add-account-registration-login 的交接表写「8 个认证操作」，本 change 生成 10 个（plan Task 9 列出清单与 SDK 函数名）：它用 `/openspec-update-change` 更新时对照该清单。
- 站点到后端的网络路径（经 ALB 或内部地址）与可信代理跳数的取值：由基础设施 change 核对后设定（Risks 第一条）。
- 协议升版后的复确认流程：另开 change。
- 找回密码：另开 `add-account-password-reset`（`POST /auth/password/reset`、`reset_password` 用途、改密后旧令牌失效）。
- 作者角色：`users` 表没有角色列，`post-authoring` 与 `tool-hub` 的 change 需要另行解决。
