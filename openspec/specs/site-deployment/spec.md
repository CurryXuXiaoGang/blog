# site-deployment Specification

## Purpose

让站点以 https://blog.curryxu.com 稳定对外提供服务，并与「我的秘书」共用负载均衡而不影响它：访客只能经 HTTPS 访问，作者发布时新版本通过健康检查才接收流量、失败时保持旧版、需要时回滚。

## Requirements

### Requirement: 接入共用负载均衡不影响「我的秘书」
博客接入共用负载均衡后，访问 `mysecretary.curryxu.com` 的请求 MUST 与接入前一样处理：监听器的默认动作、已有证书与已有规则（条件与动作）MUST 保持不变；博客只新增一条仅匹配主机名 `blog.curryxu.com` 的规则和一张证书，且 MUST 能被单独移除。默认动作指向哪里不限。部署输出与日志 MUST NOT 包含规则条件的值。

#### Scenario: 接入后监听器的默认转发与已有配置不变
- **GIVEN** 接入前记录了监听器的默认动作、证书列表与规则列表
- **WHEN** 作者部署博客的基础设施
- **THEN** 监听器的默认动作与接入前完全一致；证书列表等于接入前的列表加博客的一张证书；规则列表等于接入前的列表加博客的一条规则，该规则的条件只有主机名 `blog.curryxu.com`

#### Scenario: 默认动作不指向任何站点时也能部署
- **GIVEN** 监听器的默认动作是固定返回 404，共用资源没有提供「我的秘书」的目标组
- **WHEN** 作者部署博客的基础设施或查看状态
- **THEN** 命令以 0 退出

#### Scenario: 已有配置被改动时部署失败且不泄露条件值
- **GIVEN** 某条已有规则的条件含一个密钥值
- **WHEN** 作者部署博客的基础设施，部署前后默认动作或任一其他规则的条件、动作不同
- **THEN** 命令以非 0 退出并给出回退办法，输出与日志里没有该密钥值

#### Scenario: 接入后「我的秘书」仍可访问
- **GIVEN** 博客已部署
- **WHEN** 访客 GET `https://mysecretary.curryxu.com/health`
- **THEN** 响应状态为 200，与接入前一致

#### Scenario: 移除博客后「我的秘书」不受影响
- **GIVEN** 博客已部署
- **WHEN** 作者删除博客的基础设施
- **THEN** 监听器的证书列表与规则列表恢复为接入前的内容，`https://mysecretary.curryxu.com/health` 仍返回 200，`blog.curryxu.com` 无法解析

### Requirement: 站点任务只接受来自负载均衡的连接
站点任务 MUST NOT 接受来自公网的直接连接；它的入站只允许共用负载均衡到站点端口。后端端口 MUST NOT 对公网与负载均衡开放。

#### Scenario: 公网直连站点任务失败
- **GIVEN** 站点任务已运行，且有公网地址 P
- **WHEN** 在公网的机器上用 `nc -w 10 P 3000` 连接
- **THEN** 10 秒内连接没有建立（超时或被拒绝）

#### Scenario: 经负载均衡访问正常
- **WHEN** 访客 GET `https://blog.curryxu.com/healthz`
- **THEN** 响应状态为 200

#### Scenario: 公网直连后端端口失败
- **GIVEN** 站点任务已运行，且有公网地址 P
- **WHEN** 在公网的机器上用 `nc -w 10 P 8000` 连接
- **THEN** 10 秒内连接没有建立（超时或被拒绝）

### Requirement: 发布时新版本通过健康检查才接收流量，失败时保持旧版本
作者发布新版本时，系统 MUST 只在新版本的站点与后端都通过健康检查后才让它接收流量；任一起不来时 MUST 继续由旧版本服务，且发布以失败结束；任一镜像构建失败时 MUST NOT 改动线上。

#### Scenario: 发布成功
- **GIVEN** 线上运行版本 A
- **WHEN** 作者发布版本 B
- **THEN** 站点最终运行版本 B；发布期间每 5 秒请求一次 `/healthz`，没有出现非 200 的响应

#### Scenario: 新版本起不来时自动保持旧版本
- **GIVEN** 版本 B 的站点进程启动后立即退出
- **WHEN** 作者发布版本 B
- **THEN** 发布以非 0 退出并提示新版本没有通过健康检查，站点继续运行版本 A，发布期间 `/healthz` 始终返回 200

#### Scenario: 后端起不来时保持旧版本
- **GIVEN** 版本 B 的后端进程启动后立即退出
- **WHEN** 作者发布版本 B
- **THEN** 发布以非 0 退出，站点继续运行版本 A，发布期间 `/healthz` 始终返回 200

#### Scenario: 镜像构建失败时不改线上
- **GIVEN** 版本 B 的站点镜像或后端镜像构建会失败
- **WHEN** 作者发布版本 B
- **THEN** 发布以非 0 退出，没有任何基础设施栈被更新，站点仍运行版本 A

### Requirement: 可回滚到仓库中保留的任一版本
作者 MUST 能把站点与后端回滚到镜像仓库中保留的任一版本，回滚不重新构建镜像，也不降级数据库。目标版本没有后端镜像时（接入后端之前的版本），MUST 只运行站点。

#### Scenario: 回滚到上一个版本
- **GIVEN** 线上运行版本 B，镜像仓库保留版本 A 的站点与后端镜像
- **WHEN** 作者对版本 A 执行回滚
- **THEN** 站点与后端都运行 A，没有执行镜像构建与数据库迁移，`/healthz` 与 `/api/readyz` 返回 200

#### Scenario: 目标版本不存在
- **WHEN** 作者回滚到一个镜像仓库里不存在的版本
- **THEN** 回滚以非 0 退出并提示该版本不存在，线上版本不变

#### Scenario: 回滚到接入后端之前的版本
- **GIVEN** 版本 Z 只有站点镜像
- **WHEN** 作者对版本 Z 执行回滚
- **THEN** 回滚以 0 退出并警告这个版本没有后端，线上只运行站点 Z，`/healthz` 返回 200

### Requirement: 发布后自动冒烟检查
每次发布后系统 MUST 自动运行匿名冒烟检查，全部通过才算发布成功；失败时 MUST 指出失败项。检查项为 healthz、home、http-redirect、hsts、account-link、login-gone、api-readyz 共 7 项。比较明文重定向的 `Location` 时，https 的默认端口 443 写不写都视为相同，其余部分 MUST 完全一致。

#### Scenario: 全部检查通过
- **GIVEN** 新版本已通过健康检查，首页含指向 `https://curryxu.com/account` 的链接，`/login` 返回 404，`/api/readyz` 返回 200
- **WHEN** 冒烟检查运行
- **THEN** 7 个检查项各输出一行「通过」，退出码为 0

#### Scenario: 某项检查失败
- **GIVEN** `/healthz` 返回 503
- **WHEN** 冒烟检查运行
- **THEN** 输出包含失败项名称 `healthz` 与实际状态码 503，退出码非 0，发布任务显示为失败

#### Scenario: 域名尚未解析时重试
- **GIVEN** `blog.curryxu.com` 暂时无法解析
- **WHEN** 冒烟检查运行
- **THEN** 每 15 秒重试一次，最多 5 分钟；仍无法解析则以非 0 退出，并在输出中说明是域名解析失败

#### Scenario: 明文重定向的地址带默认端口 443 时仍通过
- **GIVEN** 新版本已通过健康检查，`http://blog.curryxu.com/healthz?from=smoke` 返回 301，`Location` 为 `https://blog.curryxu.com:443/healthz?from=smoke`
- **WHEN** 冒烟检查运行
- **THEN** 输出 `通过 http-redirect`，7 个检查项各输出一行「通过」，退出码为 0

#### Scenario: 明文重定向的地址与期望不一致时失败
- **GIVEN** 新版本已通过健康检查，`http://blog.curryxu.com/healthz?from=smoke` 返回 301，`Location` 依次为：端口 8443、主机 `other.curryxu.com`、路径 `/other`、查询 `from=other`、协议 `http`（其余部分与期望一致）
- **WHEN** 冒烟检查对每一种 `Location` 各运行一次
- **THEN** 每次输出都包含 `失败 http-redirect` 与实际的 `Location` 值，其余 6 项仍输出「通过」，退出码非 0

#### Scenario: 后端未就绪时冒烟失败
- **GIVEN** `/api/readyz` 返回 503，其余检查都满足
- **WHEN** 冒烟检查运行
- **THEN** 输出包含 `失败 api-readyz` 与状态码 503，其余 6 项输出「通过」，退出码非 0

### Requirement: 站点监听所有网络接口
站点进程 MUST 监听容器的所有网络接口，包括回环地址 127.0.0.1 与容器的内网地址；该行为 MUST NOT 取决于运行环境给容器设置的主机名，因此容器自带的健康检查在站点启动后 MUST 通过。

#### Scenario: 任务运行配置显式要求监听所有接口
- **GIVEN** 站点的部署模板
- **WHEN** 作者检查站点任务的运行配置
- **THEN** 站点容器的环境变量 `HOSTNAME` 由任务定义直接给出，值为 `0.0.0.0`

#### Scenario: 容器自带的健康检查通过
- **GIVEN** 用站点镜像启动容器，容器主机名为 `cwi-host`，环境变量 `HOSTNAME` 为 `0.0.0.0`
- **WHEN** 在该容器内请求 `http://127.0.0.1:3000/healthz`
- **THEN** 响应状态为 200，正文是 `{"status":"ok"}`

#### Scenario: 经容器的内网地址也能连上
- **GIVEN** 与上一场景相同的容器，3000 端口映射到本机的某个端口 P
- **WHEN** 在容器外 GET `http://127.0.0.1:P/healthz`
- **THEN** 响应状态为 200

### Requirement: 站点经 HTTPS 提供服务
站点 MUST 在 https://blog.curryxu.com 提供服务；明文 HTTP 请求 MUST 被永久重定向到同一路径与查询的 HTTPS 地址（默认端口 443 写不写都算同一地址）；HTTPS 响应 MUST 带有效期不少于一年的 `Strict-Transport-Security` 头，且不含 includeSubDomains 与 preload。

#### Scenario: 访客用 HTTPS 打开首页
- **GIVEN** 站点已发布
- **WHEN** 访客 GET `https://blog.curryxu.com/`
- **THEN** 响应状态为 200，证书对 `blog.curryxu.com` 有效，`Strict-Transport-Security` 的 `max-age` 不小于 31536000，且不含 `includeSubDomains` 与 `preload`

#### Scenario: 明文请求被重定向
- **WHEN** 访客 GET `http://blog.curryxu.com/healthz?from=smoke`
- **THEN** 响应状态为 301，`Location` 是 `https://blog.curryxu.com/healthz?from=smoke`（写不写 `:443` 都符合）

### Requirement: 站点提供自足的健康检查
站点 MUST 提供 `GET /healthz`：无需登录，不依赖任何外部服务与认证配置，响应带 `Cache-Control: no-store`。

#### Scenario: 健康检查返回成功
- **WHEN** 请求 `GET /healthz`
- **THEN** 响应状态为 200，正文是 `{"status":"ok"}`，响应头 `Cache-Control` 为 `no-store`

#### Scenario: 没有认证配置也能启动
- **GIVEN** 启动站点镜像时不给任何认证相关环境变量与密钥
- **WHEN** 请求 `GET /healthz`
- **THEN** 响应状态为 200

### Requirement: 博客后端经站点域名访问
访客与注册用户 SHALL 能经 `https://blog.curryxu.com` 访问博客后端：`/api/v1/` 下的请求原样交给后端，`/api/readyz` 返回后端的就绪检查结果。后端的其他地址 MUST NOT 经站点域名暴露。

#### Scenario: 就绪检查经站点域名返回成功
- **GIVEN** 站点与后端都已运行，博客数据库可连
- **WHEN** 客户端 GET `https://blog.curryxu.com/api/readyz`
- **THEN** 响应状态为 200，正文是 `{"status":"ok"}`，响应头 `Cache-Control` 为 `no-store`

#### Scenario: 接口路径由后端应答
- **GIVEN** 站点与后端都已运行
- **WHEN** 客户端 GET `/api/v1/no-such-thing`
- **THEN** 响应状态为 404，`Content-Type` 以 `application/problem+json` 开头

#### Scenario: 后端的其他地址不暴露
- **WHEN** 客户端依次 GET `/api/healthz`、`/api/docs`、`/api/openapi.json`
- **THEN** 三个响应状态都是 404

#### Scenario: 后端连不上时首页仍返回 200
- **GIVEN** 站点已运行，后端进程连不上
- **WHEN** 客户端 GET `/` 与 `/api/readyz`
- **THEN** `/` 返回 200；`/api/readyz` 返回 5xx

### Requirement: 数据库故障时站点仍可访问
博客数据库不可用时，首页与健康检查 SHALL 仍返回 200，任务 MUST NOT 因此被判为不健康或被替换；就绪检查 MUST 返回 503。

#### Scenario: 就绪检查报告数据库不可用
- **GIVEN** 站点与后端都已运行，博客数据库不可连
- **WHEN** 客户端 GET `/api/readyz`
- **THEN** 响应状态为 503，`Content-Type` 以 `application/problem+json` 开头，正文不含数据库地址、账号与密码

#### Scenario: 首页与存活检查仍返回 200
- **GIVEN** 博客数据库不可连
- **WHEN** 客户端 GET 站点的 `/`、`/healthz`，并在任务内请求后端的 `/healthz`
- **THEN** 三个响应状态都是 200

### Requirement: 后端进程退出后原地恢复
后端已运行满 60 秒后进程退出时，系统 SHALL 只重新启动后端，MUST NOT 停止站点进程或替换任务。后端启动后不满 60 秒就退出，或进程仍在但健康检查判为不健康时，系统 MUST 按任务故障处理，替换整个任务。

#### Scenario: 运行中的后端退出后只重启后端
- **GIVEN** 任务运行中，后端已运行超过 60 秒
- **WHEN** 后端进程退出
- **THEN** 任务 ID 不变，期间 GET `/` 返回 200，后端重新启动后 `/api/readyz` 返回 200

#### Scenario: 刚启动就退出时整个任务停止
- **GIVEN** 新任务里的后端启动后不满 60 秒就退出
- **WHEN** 查看这个任务
- **THEN** 任务停止，后端没有被原地重启

#### Scenario: 后端卡死时替换整个任务
- **GIVEN** 后端进程仍在运行，但 `/healthz` 不应答
- **WHEN** 健康检查连续失败到判为不健康
- **THEN** 这个任务被停止，由新任务替换

### Requirement: 后端只经校验证书的加密连接访问线上数据库
线上的博客后端与迁移任务 MUST 经 TLS 连接博客数据库，并校验数据库证书链与主机名；校验不通过时 MUST NOT 退回明文或不校验的连接。数据库密码 MUST NOT 出现在部署模板的明文值、日志与错误信息里。

#### Scenario: 线上就绪检查经校验过的连接成功
- **GIVEN** 线上数据库强制 TLS
- **WHEN** 发布后 GET `https://blog.curryxu.com/api/readyz`
- **THEN** 响应状态为 200

#### Scenario: 数据库不支持 TLS 时拒绝连接
- **GIVEN** 按线上方式分项配置数据库连接，目标是一个没有启用 TLS 的 PostgreSQL
- **WHEN** 请求后端的 `/readyz`
- **THEN** 响应状态为 503

#### Scenario: 配置不全时的报错不含密码
- **GIVEN** 给了数据库密码，但缺少数据库名
- **WHEN** 启动后端
- **THEN** 启动失败，错误输出点名缺少的配置项，且不含密码的值

### Requirement: 数据库迁移先于应用发布
作者发布时，系统 SHALL 先用待发布版本把博客数据库升级到最新迁移，成功后才更新应用；迁移失败、任务起不来或超时，发布 MUST 以非 0 退出，应用 MUST NOT 被更新。

#### Scenario: 迁移成功后更新应用
- **GIVEN** 线上运行版本 A
- **WHEN** 作者发布版本 B
- **THEN** 发布输出里迁移成功在前、应用更新在后，最终运行版本 B

#### Scenario: 迁移失败时应用不动
- **GIVEN** 版本 B 的迁移任务以非 0 退出
- **WHEN** 作者发布版本 B
- **THEN** 发布以非 0 退出并给出退出码与查日志的命令，应用仍是版本 A

#### Scenario: 迁移任务没能启动
- **GIVEN** 迁移任务因为拉不到镜像或读不到密钥而停止，没有退出码
- **WHEN** 作者发布版本 B
- **THEN** 发布以非 0 退出并给出停止原因，应用仍是版本 A

### Requirement: 基础设施未就绪时发布不改动线上
发布前系统 MUST 先确认后端所需的基础设施已经建好；缺任何一项时 MUST 以非 0 退出，说明要管理员先部署基础设施，且 MUST NOT 推送镜像、更新任何栈或运行迁移。

#### Scenario: 管理员还没部署基础设施
- **GIVEN** 基础设施还是接入后端之前的版本
- **WHEN** 作者发布
- **THEN** 发布以非 0 退出，提示运行 `deploy/deploy.sh infra` 与 `deploy/deploy.sh ci-role`，没有推送镜像，没有任何栈被更新

#### Scenario: 基础设施已就绪
- **GIVEN** 管理员已部署基础设施与 CI 角色
- **WHEN** 作者发布
- **THEN** 发布继续进行，不提示缺少基础设施

### Requirement: 站点日志不记请求地址的查询串
站点转发请求或处理请求失败时，站点的日志 MUST NOT 含请求地址中问号及其后面的内容；日志 MUST 仍记下请求路径与失败原因。

#### Scenario: 后端连不上时访问带查询串的接口地址
- **GIVEN** 站点在运行，后端已停止
- **WHEN** 访客请求 `/api/v1/posts?probe=q91marker` 与 `/api/readyz?probe=q91marker`
- **THEN** 站点日志里有这两个请求的路径和连接失败原因
- **AND** 站点日志里没有 `q91marker`

#### Scenario: 查询串里含多个问号与编码字符
- **GIVEN** 站点在运行，后端已停止
- **WHEN** 访客请求 `/api/v1/posts?a=q91marker?b=%E4%B8%AD&c=q91tail`
- **THEN** 站点日志里没有 `q91marker` 与 `q91tail`

### Requirement: 后端容器里的进程不写编译缓存
后端容器里启动的 Python 进程（包括健康检查每次新起的进程）MUST NOT 尝试把编译结果写入文件系统。

#### Scenario: 容器里新起的进程不写编译缓存
- **GIVEN** 后端容器在运行
- **WHEN** 在容器里新起一个 Python 进程，读取它的 `sys.dont_write_bytecode`
- **THEN** 值为 `True`

#### Scenario: 不写编译缓存时健康检查仍通过
- **GIVEN** 后端容器按任务定义的启动命令运行（只监听回环地址）
- **WHEN** 在容器里新起进程请求 `/healthz`
- **THEN** 该进程以 0 退出

### Requirement: 有新提交时提醒站长
有人提交文章或资料后，系统 MUST 在 10 分钟内经现有告警通道给站长发一封邮件。与上一次提交相隔 5 分钟以上的 SHOULD 另发一封，两种例外 MAY 合成一封：计数晚到 2 分钟或更久；两次之间有几分钟完全没有日志。间隔更短的 MAY 合成一封。邮件 MUST 同时写中文和英文，中文在前：「有人提交了文章或资料，等你审核。这不是网站故障。请打开 blog.curryxu.com/write/admin 查看。」“Someone submitted a post or a profile for your review. This is not an outage. Open blog.curryxu.com/write/admin to see it.”。邮件 MUST NOT 含标题、正文、笔名、简介、文章编号和写作者的账号信息。没有人提交时和告警恢复时 MUST NOT 发信。

#### Scenario: 有人提交
- **GIVEN** 提醒告警处于正常状态
- **WHEN** 后端日志出现一行 `message` 恰为 `review_submitted` 的记录
- **THEN** 10 分钟内站长的告警邮箱收到一封邮件，说明是上面中英文两段话，没有提交内容和写作者的信息

#### Scenario: 几分钟后又有人提交
- **GIVEN** 5 分钟前有人提交过，邮件已经发出，其间没有别的提交，日志一直有并且按时送到
- **WHEN** 又有人提交
- **THEN** 站长收到第二封邮件

#### Scenario: 很短时间内连着提交
- **GIVEN** 提醒告警处于正常状态
- **WHEN** 同一分钟内有三次提交
- **THEN** 三次提交合计只有一封邮件

#### Scenario: 其他日志不触发
- **WHEN** 日志里出现访问记录、报错堆栈或其他记录，其中含 `review_submitted` 字样，但 `message` 不恰好等于它
- **THEN** 提醒告警保持正常，没有邮件

#### Scenario: 没有人提交
- **GIVEN** 提醒刚建好，或写日志的功能还没上线，或提醒告警刚恢复正常
- **WHEN** 一直没有人提交
- **THEN** 没有邮件

### Requirement: 提醒不影响网站与发布
提醒发不出去或正在响时，提交、网站访问、发布与回滚 MUST 照常进行。

#### Scenario: 提醒正在响时发布
- **GIVEN** 提醒告警处于告警状态
- **WHEN** 作者发布或回滚
- **THEN** 发布与回滚的结果不取决于任何告警的状态

#### Scenario: 提醒没有建好
- **GIVEN** 站长还没有运行基础设施部署
- **WHEN** 有人提交
- **THEN** 提交照常成功，只是没有邮件
