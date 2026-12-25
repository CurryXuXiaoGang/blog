# site-deployment Specification

## Purpose

让站点以 https://blog.curryxu.com 稳定对外提供服务，并与「我的秘书」共用负载均衡而不影响它：访客只能经 HTTPS 访问，作者发布时新版本通过健康检查才接收流量、失败时保持旧版、需要时回滚，并且服务密钥不进入仓库、镜像与日志。

## Requirements

### Requirement: 站点经 HTTPS 在公开域名提供服务
站点 MUST 在 https://blog.curryxu.com 提供服务；明文 HTTP 请求 MUST 被永久重定向到同一路径的 HTTPS 地址（https 的默认端口 443 写不写都算同一地址）；HTTPS 响应 MUST 带有效期不少于一年的 `Strict-Transport-Security` 头，且不含 includeSubDomains 与 preload；站点生成的重定向地址 MUST 使用这个公开域名。

#### Scenario: 访客用 HTTPS 打开首页
- **GIVEN** 站点已发布
- **WHEN** 访客从任意网络 GET `https://blog.curryxu.com/`
- **THEN** 响应状态为 200，证书对 `blog.curryxu.com` 有效（主机名匹配、未过期、证书链可验证）

#### Scenario: 明文请求被重定向
- **WHEN** 访客 GET `http://blog.curryxu.com/login?next=%2Faccount`
- **THEN** 响应状态为 301，`Location` 指向 `https://blog.curryxu.com/login?next=%2Faccount`；地址里的默认端口 `:443` 写不写都符合，`https://blog.curryxu.com:443/login?next=%2Faccount` 同样符合

#### Scenario: 响应带 HSTS 头
- **WHEN** 访客 GET `https://blog.curryxu.com/`
- **THEN** 响应头 `Strict-Transport-Security` 的 `max-age` 不小于 31536000，且不含 `includeSubDomains` 与 `preload`

#### Scenario: 未登录访问账号页的跳转地址使用公开域名
- **GIVEN** 访客没有任何 Cookie
- **WHEN** 访客 GET `https://blog.curryxu.com/account`
- **THEN** 响应为重定向，`Location` 以 `https://blog.curryxu.com/login?next=%2Faccount` 开头，不含内网地址、`0.0.0.0` 或端口号

### Requirement: 站点提供不依赖外部服务的健康检查
站点 MUST 提供 `GET /healthz`：无需登录，不调用「我的秘书」，响应带 `Cache-Control: no-store`。

#### Scenario: 健康检查返回成功
- **WHEN** 请求 `GET /healthz`
- **THEN** 响应状态为 200，正文是 `{"status":"ok"}`，响应头 `Cache-Control` 为 `no-store`

#### Scenario: 「我的秘书」不可用时健康检查仍成功
- **GIVEN** 认证服务的地址无法连接
- **WHEN** 请求 `GET /healthz`
- **THEN** 响应状态为 200，站点没有向认证服务发出任何请求

### Requirement: 接入共用负载均衡不影响「我的秘书」
博客接入「我的秘书」的负载均衡后，访问 `mysecretary.curryxu.com` 的请求 MUST 仍转发到「我的秘书」的目标组，该监听器的默认动作、已有证书与已有规则 MUST 保持不变；博客只新增一条仅匹配主机名 `blog.curryxu.com` 的规则和一张证书，且 MUST 能被单独移除。

#### Scenario: 接入后监听器的默认转发与已有配置不变
- **GIVEN** 接入前记录了监听器的默认动作（目标组）、证书列表与规则列表
- **WHEN** 作者部署博客的基础设施
- **THEN** 监听器的默认动作转发到同一个目标组；证书列表等于接入前的列表加博客的一张证书；规则列表等于接入前的列表加博客的一条规则，该规则的条件只有主机名 `blog.curryxu.com`

#### Scenario: 接入后「我的秘书」仍可访问
- **GIVEN** 博客已部署
- **WHEN** 访客 GET `https://mysecretary.curryxu.com/health`
- **THEN** 响应状态为 200，与接入前一致

#### Scenario: 移除博客后「我的秘书」不受影响
- **GIVEN** 博客已部署
- **WHEN** 作者删除博客的基础设施
- **THEN** 监听器的证书列表与规则列表恢复为接入前的内容，`https://mysecretary.curryxu.com/health` 仍返回 200，`blog.curryxu.com` 无法解析

### Requirement: 站点任务只接受来自负载均衡的连接
站点任务 MUST NOT 接受来自公网的直接连接；它的入站只允许共用负载均衡到站点端口。

#### Scenario: 公网直连站点任务失败
- **GIVEN** 站点任务已运行，且有公网地址 P
- **WHEN** 在公网的机器上用 `nc -w 10 P 3000` 连接
- **THEN** 10 秒内连接没有建立（超时或被拒绝）

#### Scenario: 经负载均衡访问正常
- **WHEN** 访客 GET `https://blog.curryxu.com/healthz`
- **THEN** 响应状态为 200

### Requirement: 发布时新版本通过健康检查才接收流量，失败时保持旧版本
作者发布新版本时，系统 MUST 只在新版本通过健康检查后才让它接收流量；新版本起不来时 MUST 继续由旧版本服务，且发布以失败结束；镜像构建失败时 MUST NOT 改动线上。

#### Scenario: 发布成功
- **GIVEN** 线上运行版本 A
- **WHEN** 作者发布版本 B
- **THEN** 站点最终运行版本 B；发布期间每 5 秒请求一次 `/healthz`，没有出现非 200 的响应

#### Scenario: 新版本起不来时自动保持旧版本
- **GIVEN** 版本 B 的站点进程启动后立即退出
- **WHEN** 作者发布版本 B
- **THEN** 发布以非 0 退出并提示新版本没有通过健康检查，站点继续运行版本 A，发布期间 `/healthz` 始终返回 200

#### Scenario: 镜像构建失败时不改线上
- **GIVEN** 版本 B 的镜像构建会失败
- **WHEN** 作者发布版本 B
- **THEN** 发布以非 0 退出，没有任何基础设施栈被更新，站点仍运行版本 A

### Requirement: 可回滚到仓库中保留的任一版本
作者 MUST 能把站点回滚到镜像仓库中保留的任一版本，回滚不重新构建镜像。

#### Scenario: 回滚到上一个版本
- **GIVEN** 线上运行版本 B，镜像仓库保留版本 A
- **WHEN** 作者对版本 A 执行回滚
- **THEN** 站点运行 A，没有执行镜像构建，`/healthz` 返回 200

#### Scenario: 目标版本不存在
- **WHEN** 作者回滚到一个镜像仓库里不存在的版本
- **THEN** 回滚以非 0 退出并提示该版本不存在，线上版本不变

### Requirement: 密钥只存在于密钥服务与运行时
访问「我的秘书」的服务密钥 MUST NOT 出现在代码仓库、镜像、部署模板、脚本输出、发布日志，以及浏览器能收到的任何响应中。

#### Scenario: 仓库与模板里没有密钥
- **WHEN** 对仓库全部历史与部署模板运行密钥扫描
- **THEN** 扫描报告 0 条发现

#### Scenario: 镜像与浏览器响应里没有服务密钥
- **GIVEN** 用测试值 K 作为运行时的服务密钥启动站点镜像
- **WHEN** 检索镜像的文件系统，并抓取首页及其引用的全部静态资源
- **THEN** 镜像文件系统与所有抓取到的响应中都不含 K

#### Scenario: 上传密钥的脚本不打印密钥
- **GIVEN** 密钥文件内容为测试值 K
- **WHEN** 作者运行上传密钥的脚本
- **THEN** 脚本的标准输出与标准错误都不含 K

### Requirement: 发布后自动冒烟检查
每次发布后系统 MUST 自动运行匿名冒烟检查，全部通过才算发布成功；失败时 MUST 指出失败项。比较明文重定向的 `Location` 时，https 的默认端口 443 写不写都视为相同，地址的其余部分 MUST 完全一致。

#### Scenario: 全部检查通过
- **GIVEN** 新版本已通过健康检查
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
- **GIVEN** 新版本已通过健康检查，`http://blog.curryxu.com/login?next=%2Faccount` 返回 301，`Location` 为 `https://blog.curryxu.com:443/login?next=%2Faccount`
- **WHEN** 冒烟检查运行
- **THEN** 输出 `通过 http-redirect`，7 个检查项各输出一行「通过」，退出码为 0

#### Scenario: 明文重定向的地址与期望不一致时失败
- **GIVEN** 新版本已通过健康检查，`http://blog.curryxu.com/login?next=%2Faccount` 返回 301，`Location` 依次为：`https://blog.curryxu.com:8443/login?next=%2Faccount`（端口不是 443）、`https://other.curryxu.com/login?next=%2Faccount`（主机不同）、`https://blog.curryxu.com/account`（路径不同）、`https://blog.curryxu.com/login?next=%2Fother`（查询不同）、`http://blog.curryxu.com:443/login?next=%2Faccount`（协议不是 https）
- **WHEN** 冒烟检查对每一种 `Location` 各运行一次
- **THEN** 每次输出都包含 `失败 http-redirect` 与实际的 `Location` 值，其余 6 项仍输出「通过」，退出码非 0

### Requirement: 访客地址按实际代理层数解析
站点前每多一层代理，可信代理跳数 MUST 同步加一，使访客无法通过伪造 `X-Forwarded-For` 冒充他人地址。当前站点前只有一层负载均衡，跳数 MUST 为 1。

#### Scenario: 当前层数下跳数为 1
- **GIVEN** 站点前只有一层负载均衡
- **WHEN** 作者检查站点任务的运行配置
- **THEN** 可信代理跳数的值为 1

#### Scenario: 伪造的转发头不改变限流归属
- **GIVEN** 「我的秘书」已开启访客地址通道，访客用一个不存在的邮箱，从同一网络、一分钟内连发 11 次登录请求
- **WHEN** 每次请求都带不同的伪造 `X-Forwarded-For` 值
- **THEN** 前 10 次的登录页提示是「邮箱或密码错误」，第 11 次显示的是限流提示、不是「邮箱或密码错误」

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
