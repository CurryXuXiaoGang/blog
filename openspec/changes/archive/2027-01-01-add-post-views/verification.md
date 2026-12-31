# Verification: add-post-views

## 上线状态与门禁

- 开关 `VIEW_COUNT_ENABLED` **默认关**，`deploy/` 模板不设它。打开是单独的动作，要主人同意。
- 打开前先把分支、提交号、对应政策条款交派单方核对。**合并仍要问主人**（合并到 main 就发布）。
- 「政策上线前不得合并」已解除：隐私政策 V3.7 已于 2026-12-31 13:54 上线（派单方告知；正文读自 curryxu 仓库 origin/main 9e654d8）。
- 未推送、未开 PR、未合并、未归档。

## Implementation Evidence

时间：2026-12-31（+08:00）。分支 `feature/add-post-views`，全套检查所在提交 `d9eafc9`（含 origin/main `4b4f173`，即 add-post-language 与 make-check 改名）。

### 通过

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` | 退出 0：api pytest 1567 passed；web vitest 68 文件 2398 passed；ruff、mypy（152 文件）、接口契约、eslint、prettier、tsc、build、deploy-check 通过 |
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e` | 退出 0：572 passed、10 skipped |
| `openspec validate <三个 change> --strict` | valid |
| 文章页脚本体积（post-quality 端到端） | 上限 153600 B（gzip）内通过；任务 4 时实测 150870 B |

### 先失败

| Task | 改前 |
|---|---|
| 1 读者地址 | `app.core.client_ip` 不存在 |
| 2 按键限流 | 实现前测试失败 |
| 3 接口 | 含 `test_迁移0011__回滚往返`（没有 post_view_counts 表）在内的用例失败 |
| 4 网页 | 空组件下 9 failed / 22 passed |
| 5 按时清除 | 5 failed / 34 passed |
| 评审修复 | 跨零点用例、换篇用例先失败；去掉卸载保护后「读取回来之前就离开」失败 |

由实现子代理运行并报告，主会话未逐一复现。

### 实施中的问题

- 合并 origin/main 后迁移出现两个头（`0010`、`0011` 都接 `0009`），`63d7770` 上 `alembic upgrade head` 失败；`d9eafc9` 改为接 `0010`。
- 一次网页全量运行 2209 条里失败 1 条，名字没有记下，紧接着重跑通过，当时机器负载高；之后 `make check` 全过。原因没有确认。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 显示阅读量 | Vitest「显示阅读量 / 中英两种」；e2e「显示阅读量：中英两种」 |
| 计数读取失败 | Vitest「计数读取失败」；e2e 同名 |
| 下线文章的计数 | `test_下线文章的计数__404` |
| 停留满 5 秒 | Vitest「只发一次」「读取成功之前不计时」；e2e「重新载入后加 1」 |
| 不足 5 秒或页面不可见 | Vitest 四条（离开、隐藏、后台、读取前离开）；e2e「不足 5 秒就离开」 |
| 只抓取页面 | e2e「只抓取页面」 |
| 当天重复打开、次日再读 | `test_当天重复打开__阅读量不变_次日再读再加一`、单元 `test_次日再读__再记` |
| 不留标识 | `test_不留标识__无SetCookie且表里无地址`；e2e 查 Cookie 与浏览器存储 |
| 爬虫不计 | `test_限制刷阅读量__爬虫不计` |
| 单一地址超限 | `test_限制刷阅读量__单一地址超限__429带RetryAfter`、单元四条；链路实测 |
| 跨站请求 | `test_限制刷阅读量__跨站请求__403` |
| 默认关闭时的接口 | `test_阅读量默认关闭__默认关闭时的接口__404且不取地址不写库`；链路实测 |
| 默认关闭时的页面 | Vitest「默认关闭时的页面：读取 404」 |
| 打开开关 | e2e 整套在开关打开下运行 |
| 夜里没有访问 | `test_内存里的记录按时清除__换日后无请求也清掉摘要和盐`、清除任务与跨零点用例 |
| 地址停止请求 | `test_内存里的记录按时清除__窗口过后删除地址记录` |

## OpenSpec Verify

时间：2026-12-31。被验证提交：`9d141d5`。**新上下文**子代理按 `openspec-verify-change` 执行，只读。它自己跑了 5 个后端测试文件（55 passed）、相关 Vitest（43 passed）和 `openspec validate --strict`；`make check`、`make e2e` 与链路实测它没有重跑。

结论：CRITICAL 0；5/5 任务，6/6 需求、17/17 场景有代码与测试。

| 级别 | 内容 | 处理 |
|---|---|---|
| WARNING W1 | 阅读数读取中、失败、429 时什么都不显示，未按 `docs/baseline/design.md` §6，且偏离未记录 | 已记为 design D45；**偏离尚未获批** |
| SUGGESTION S1 | 限流是固定窗口，交界处可接受近两倍 | 接受，记为 D44 |
| SUGGESTION S2 | 打开开关前的 ALB 核对只写在本文件 | 已加进 tasks.md「Workflow follow-up」与 `deploy/README.md` |
| SUGGESTION S3 | 没有按「打开开关」命名的测试 | e2e 用例改名（`6fb584b`） |
| SUGGESTION S4 | 阅读数插入一行可能造成布局偏移，未测量 | 未处理；列入打开开关前的核对项 |
| SUGGESTION S5 | proposal 与 Test Strategy 有过时或不准的文字 | 已改 |

## Baseline Compliance

同一次验证的核对结果（`9d141d5`）。

| 条款 | 核对方式 | 结果 |
|---|---|---|
| arch §1 技术栈 | 依赖清单与锁文件无改动 | 符合 |
| arch §2 绿灯 | 验证子代理未重跑；主会话结果见上 | 符合 |
| arch §3 分层、接口、数据库 | 读代码与迁移、跑测试：SQL 只在 repositories，problem+json，GET 带 ETag，只扩展的迁移 | 符合 |
| arch §3 个人数据 | 表里只有文章编号和总数 | 不适用 |
| arch §4 编码 | 配置走环境变量，日志不含地址 | 符合 |
| arch §5 测试 | 读并跑测试 | 符合（S3 已补） |
| arch §6 首屏 JS ≤ 150 KB | 端到端预算用例（任务 4 实测 150870 / 153600 B） | 符合 |
| arch §7、§8、§10 | 写请求查 Origin、无新跨域；只加表；proposal Impact | 符合 |
| design §2、§3、§4 | 只用现有令牌，同一阅读栏 | 符合 |
| design §6 加载与错误状态 | 读组件 | **偏离（D45），未批准** |
| design §7–§9 | 无控件；端到端 axe 与 320px；中英文案 | 符合 |
| design §10 200% 字号 | 只用 rem 令牌，没有测试 | 未验证 |

## Code Review

时间：2026-12-31。范围 `4b4f173..9d141d5`，**新上下文**子代理（Opus），只读，未跑测试。

结论：Critical 0，可以合并（开关保持关闭），没有合并前必须修的问题。

| 级别 | 内容 | 处理 |
|---|---|---|
| Important 1 | 线上 ALB 的 `X-Forwarded-For` 行为未验证 | 挡的是打开开关，不挡合并；列入打开开关前的核对项 |
| Minor 1 | 打开开关要改模板，没有说明 | 已写进 `deploy/README.md` |
| Minor 2 | 固定窗口 | D44 |
| Minor 3、4 | 读到数字后内容下移一行；短文章长目录的桌面页面可能有空隙（推断，未渲染） | 未处理；列入打开开关前的核对项 |
| Minor 5 | 首屏脚本只余约 2.7 KB | 已写进后两批计划 |
| 早先各任务留下的 6 条小项 | 测试写死 trusted_hosts；非 IP 主机名原样返回；写库前记为已计；关闭时错方法 405；查文章取整行；清除循环的 sleep 在 try 外 | 评审判定均可接受，不改 |

之后的改动只有 `6fb584b`、`3f3594f`（文档、规划、一个 e2e 用例标题）和 `2067917`（该用例的格式），没有再做代码评审。

## 最终提交上的检查

时间：2026-12-31。检查所在提交 `aec6a30`（已含 origin/main `5f38ed01`，即 add-post-sharing 与 add-account-events）。之后只改过本文件。

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` | 退出 0：api pytest 1628 passed；web vitest 72 文件 2486 passed；deploy-check 通过 |
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e` | 退出 0：590 passed、10 skipped |
| `openspec validate <add-post-views、add-post-reactions、add-post-comments> --strict` | valid |
| 文章页脚本体积（端到端实测） | 150974 / 153600 B（gzip），只余 2626 B |

过程中的一次失败：在 `0dd378c` 上 `make check` 通过（1593、2486），`make e2e` 1 failed、586 passed，失败的是 `write-conflict.spec.ts`「回音丢失后又断网重试」（5 秒内状态仍是「保存中」）。本分支没有改写作页代码，当时机器负载约 35–39；该条单独重复 10 次全过，在 `aec6a30` 的整套里也通过。原因推断是负载高，没有证实。

两次合并 main 的冲突解决**没有做代码评审**：

- `0dd378c`（7ac2cce）：`main.py`、`router.py`、`page.tsx`、生成的客户端；`page.test.tsx` 的取页面方式随之调整。
- `7eb70bb`（5f38ed01）：`main.py`、`router.py` 两边都保留，生成的客户端用 `make api-client` 重新生成。阅读量不存账号编号，不需要登记注销清理。

隐私政策现在的正文是 V3.8（curryxu 仓库 origin/main `b4a8b36`，只读）：与 V3.7（`9e654d8`）相比，含「阅读量、点赞、收藏、评论、举报、注销标记」的行只有两处差别，一处是发给模型服务商的聊天内容，一处删去了 V3.7 的更新说明；博客功能的条款没有变。是否已在线上生效没有核实。

## 读者 IP 与限流的链路实测

结论：本地生产镜像加生产环境的 uvicorn 命令下，伪造 `X-Forwarded-For` 前缀绕不过按地址限流（`d9eafc9`）。由子代理执行，下面是它的原始记录。

**没有验证的**：

- 线上 ALB。结论依赖它的 `routing.http.xff_header_processing.mode` 为 `append`（AWS 默认）；ALB 归 `mysecretary`，本次没有查线上配置。
- 客户端自带两行 `X-Forwarded-For` 时，真实 ALB 是否把地址追加在最后。本地的最右项是客户端自己写的，证明不了这一点。
- **打开开关前要做**：向线上发一个带两行伪造 `X-Forwarded-For` 的请求，看访问日志记的是不是发送者的真实地址。
- 本地用 arm64 镜像跑在 Docker 上，不是 Fargate awsvpc。

已知局限：同一地址更换 User-Agent 会被当成新读者，上限只有限流（每地址每分钟 30 次，全站 600 次）；地址多的人每个地址各有一份额度。

### Task 1 report: the backend gets the reader's address

Status: DONE_WITH_CONCERNS. Chain proof PASSED locally with production images; the real ALB is untested.

#### Code
- `apps/api/app/core/client_ip.py`: `client_ip(request)` returns `request.client.host`, `"unknown"` if missing, IPv6 as its /64. Reads no header.
- Added beyond the brief (Agent's own choice): an IPv4-mapped address (`::ffff:a.b.c.d`) is returned as the IPv4 address; by /64 all mapped addresses would share one bucket. A value that is not an IP is returned as is.
- `apps/api/tests/unit/test_client_ip.py`: 5 cases.

#### TDD
- RED: `uv run pytest tests/unit/test_client_ip.py` -> `ModuleNotFoundError: No module named 'app.core.client_ip'`, 1 error during collection.
- GREEN: same command -> `5 passed`.
- Before commit, in apps/api: `uv run pytest tests/unit` -> 888 passed; `uv run ruff check .` passed; `uv run ruff format --check .` 142 files formatted; `uv run mypy .` no issues in 142 files. `make check` not run.

#### Chain proof commands
    docker build -q -t pv-proof-api:t1 apps/api
    docker build -q -t pv-proof-web:t1 apps/web
    docker run -d --name pv-proof-pg -p 127.0.0.1::3000 -e POSTGRES_USER=curryxu -e POSTGRES_PASSWORD=curryxu -e POSTGRES_DB=curryxu postgres:16.16
    docker run -d --name pv-proof-api --network container:pv-proof-pg -e APP_ENV=production -e DATABASE_URL=postgresql+psycopg://curryxu:curryxu@127.0.0.1:5432/curryxu pv-proof-api:t1 uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000
    docker exec pv-proof-api alembic upgrade head
    docker run -d --name pv-proof-web --network container:pv-proof-pg -e NODE_ENV=production -e HOSTNAME=0.0.0.0 -e API_INTERNAL_URL=http://127.0.0.1:8000 pv-proof-web:t1
    P=$(docker port pv-proof-pg 3000 | sed 's/.*://')   # 32774
    sh cases.sh $P
    docker logs pv-proof-api | grep uvicorn.access

The three containers share one network namespace, as in the ECS task. The host's curl reaches Next through the published port, so Next sees peer 172.17.0.1 (bridge gateway), not 127.0.0.1; a reading of 127.0.0.1 or 172.17.0.1 is therefore distinguishable from the header's entry.

##### cases.sh
    #!/bin/sh
    # usage: cases.sh <port>
    B="http://127.0.0.1:$1/api/v1/posts"
    req() { name=$1; shift; printf '%s -> ' "$name"; curl -s -o /dev/null -w '%{http_code}\n' --max-time 20 "$@" "$B/$name"; }
    req a-none
    req b-single      -H 'X-Forwarded-For: 203.0.113.7'
    req c-forged      -H 'X-Forwarded-For: 9.9.9.9, 203.0.113.7'
    req d-loopjunk    -H 'X-Forwarded-For: 127.0.0.1, evil, 203.0.113.7'
    req e-twolines    -H 'X-Forwarded-For: 9.9.9.9' -H 'X-Forwarded-For: 203.0.113.7'
    req f-ipv6        -H 'X-Forwarded-For: 9.9.9.9, 2001:db8:1:2::abcd'
    printf 'g-post '; curl -s -o /dev/null -w '%{http_code}\n' -X POST -d '{}' -H 'Content-Type: application/json' -H 'X-Forwarded-For: 9.9.9.9, 203.0.113.7' "$B/g-post"
    printf 'g-post-none '; curl -s -o /dev/null -w '%{http_code}\n' -X POST -d '{}' -H 'Content-Type: application/json' "$B/g-post-none"
    req h-v4port      -H 'X-Forwarded-For: 9.9.9.9, 203.0.113.7:54321'
    req i-v6port      -H 'X-Forwarded-For: 9.9.9.9, [2001:db8::1]:443'
    req j-mwoverride  -H 'x-middleware-override-headers: x-forwarded-for' -H 'x-middleware-request-x-forwarded-for: 6.6.6.6' -H 'X-Forwarded-For: 203.0.113.7'
    req k-connection  -H 'Connection: X-Forwarded-For' -H 'X-Forwarded-For: 203.0.113.7'
    req l-forwarded   -H 'Forwarded: for=6.6.6.6' -H 'X-Real-IP: 6.6.6.6' -H 'X_Forwarded_For: 6.6.6.6' -H 'X-Forwarded-For: 203.0.113.7'
    req m-empty       -H 'X-Forwarded-For;'
    printf 'n-readyz '; curl -s -w ' %{http_code}\n' -H 'X-Forwarded-For: 203.0.113.7' "http://127.0.0.1:$1/api/readyz"

#### Observed uvicorn access log (source address : port, request, status)
    127.0.0.1:55230     GET /readyz 200                      (container HEALTHCHECK, not a case)
    172.17.0.1:0        GET /api/v1/posts/a-none 404         no XFF: Next's own peer
    203.0.113.7:0       GET /api/v1/posts/b-single 404
    203.0.113.7:0       GET /api/v1/posts/c-forged 404       "9.9.9.9, 203.0.113.7"
    203.0.113.7:0       GET /api/v1/posts/d-loopjunk 404     "127.0.0.1, evil, 203.0.113.7"
    203.0.113.7:0       GET /api/v1/posts/e-twolines 404     two header lines, forged first
    2001:db8:1:2::abcd:0 GET /api/v1/posts/f-ipv6 404
    203.0.113.7:0       POST /api/v1/posts/g-post 405
    172.17.0.1:0        POST /api/v1/posts/g-post-none 405
    203.0.113.7:54321   GET /api/v1/posts/h-v4port 404       port split off the address
    2001:db8::1:443     GET /api/v1/posts/i-v6port 404       host 2001:db8::1, port 443
    203.0.113.7:0       GET /api/v1/posts/j-mwoverride 404   forged x-middleware-* headers ignored
    203.0.113.7:0       GET /api/v1/posts/k-connection 404   "Connection: X-Forwarded-For" does not strip it
    203.0.113.7:0       GET /api/v1/posts/l-forwarded 404    Forwarded, X-Real-IP, X_Forwarded_For ignored
    127.0.0.1:55238     GET /api/v1/posts/m-empty 404        empty XFF: see concern 3
    203.0.113.7:0       GET /readyz 200                      via /api/readyz

Lines are JSON in the real log, e.g. `{"level": "INFO", "logger": "uvicorn.access", "message": "203.0.113.7:0 - \"GET /api/v1/posts/c-forged HTTP/1.1\" 404", ...}`. The 404/405 statuses are expected (no such post / no POST route).

Server-side fetch (`curl -H 'X-Forwarded-For: 203.0.113.7' http://127.0.0.1:$P/posts/ssr-case/`):

    127.0.0.1:42158     GET /api/v1/posts/ssr-case 404       proxy.ts's own fetch: no reader address

#### What Next does to the header
Checked by replacing the API container with an echo server on 127.0.0.1:8000 that printed the headers, and re-running cases.sh:
- XFF absent: Next sends `x-forwarded-for: 172.17.0.1` (its socket peer). Source: `next/dist/server/base-server.js` (16.5.2), `req.headers['x-forwarded-for'] ??= socket.remoteAddress`, which runs when the middleware (proxy.ts) is invoked.
- XFF present: passed verbatim, nothing appended or replaced (`9.9.9.9, 203.0.113.7` arrives unchanged, as does the empty value). The rewrite proxy (`router-utils/proxy-request.js`, httpxy) does not set `xfwd`.
- Two header lines: Node joins them in order into `9.9.9.9, 203.0.113.7`.

uvicorn 0.58.0 (`middleware/proxy_headers.py`): proxy_headers on by default; trusted `127.0.0.1,::1` when FORWARDED_ALLOW_IPS is unset; takes the rightmost untrusted entry and strips a port.

#### Not testable locally / deploy findings
- The real ALB. The chain needs `routing.http.xff_header_processing.mode` = `append` (the AWS default). With `preserve`, a client chooses its own address; with `remove`, every reader becomes the same address. The ALB belongs to `mysecretary`; nothing in `deploy/` sets or checks this attribute (nor `routing.http.xff_client_port.enabled`; a port is handled either way). Live configuration not queried.
- The site task has a public IP, but `deploy/cfn/base.yaml` admits port 3000 only from the ALB's security group, so the ALB cannot be bypassed (by the template; live state not queried).
- Test used local arm64 images under Docker, not Fargate awsvpc.

#### Concerns
1. ALB append mode is unverified. Suggest a read-only `describe-load-balancer-attributes` before release, or check one access-log line after deploy.
2. The site's server-side fetches (page render, proxy.ts) reach the API as 127.0.0.1. Views/limits must be counted only on requests the browser sends to `/api/...`; a per-address limit on an endpoint the site also calls server-side would put all readers in one bucket.
3. An empty XFF with no ALB in front gives 127.0.0.1. Behind an appending ALB this cannot happen.
4. An invalid rightmost entry would be returned as is; an appending ALB never produces one.
5. tasks.md was not ticked and verification.md not written (left to the coordinator).

#### Cleanup
Containers pv-proof-pg/api/web/echo (with volumes) and images pv-proof-api:t1, pv-proof-web:t1 removed. Nothing else touched; no AWS calls; not pushed.

#### Re-run against the finished feature: rate limit and forged X-Forwarded-For (commit d9eafc9)

Verdict: PASSED. No forged prefix or header variation got past the per-address limit (30 POSTs per 60 s); with the switch unset both endpoints answer 404 through the site. The real ALB is still untested (see above).

Code under test: `git archive d9eafc9` into a fresh temp directory. A first export of the merge commit 63d7770 failed at `alembic upgrade head` with "Multiple head revisions" (0010_post_language and 0011_post_view_counts both had down_revision 0009); d9eafc9, already on the branch by then, fixes it, and everything below was run on d9eafc9 (0009 -> 0010 -> 0011 applied cleanly). Tracked files were not edited.

Build:

    git archive d9eafc9 | tar -x -C /tmp/pv2.3Ictqi/src
    docker build -q -t pv2-proof-api:d9eafc9 /tmp/pv2.3Ictqi/src/apps/api
    docker build -q -t pv2-proof-web:d9eafc9 /tmp/pv2.3Ictqi/src/apps/web
    bash run.sh /tmp/pv2.3Ictqi/work

API: APP_ENV=production, VIEW_COUNT_ENABLED=true, production uvicorn command, no extra proxy flags. Site and API share one network namespace; the site port is published on a random host port.

##### run.sh

    #!/bin/bash
    # usage: run.sh <work dir>   (images pv2-proof-{api,web}:d9eafc9 already built)
    set -eu
    W=$1; T=d9eafc9
    NET=container:pv2-proof-pg
    DBU=postgresql+psycopg://curryxu:curryxu@127.0.0.1:5432/curryxu
    api() { docker run -d --name pv2-proof-api --network $NET -e APP_ENV=production -e DATABASE_URL=$DBU "$@" \
      pv2-proof-api:$T uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 >/dev/null; }
    sql() { docker exec pv2-proof-pg psql -U curryxu -d curryxu -v ON_ERROR_STOP=1 -Atc "$1"; }
    ready() { for i in $(seq 60); do curl -sf -o /dev/null "http://127.0.0.1:$P/api/readyz" && return 0; sleep 0.5; done; return 1; }
    
    docker run -d --name pv2-proof-pg -p 127.0.0.1::3000 -e POSTGRES_USER=curryxu -e POSTGRES_PASSWORD=curryxu -e POSTGRES_DB=curryxu postgres:16.16 >/dev/null
    for i in $(seq 60); do docker exec pv2-proof-pg pg_isready -h 127.0.0.1 -U curryxu >/dev/null 2>&1 && break; sleep 1; done
    api -e VIEW_COUNT_ENABLED=true
    docker exec pv2-proof-api alembic upgrade head 2>&1 | tail -2
    for n in 1 2 3 4 5 6; do
      sql "with p as (insert into posts(id,title,summary,body_markdown,status,published_at) values (gen_random_uuid(),'t$n','s','b','published',now()) returning id) insert into post_slugs(slug,post_id,is_current) select 'proof-$n', id, true from p" >/dev/null
    done
    docker run -d --name pv2-proof-web --network $NET -e NODE_ENV=production -e HOSTNAME=0.0.0.0 -e API_INTERNAL_URL=http://127.0.0.1:8000 pv2-proof-web:$T >/dev/null
    P=$(docker port pv2-proof-pg 3000 | sed 's/.*://'); echo "site port $P"
    ready
    echo "=== switch ON"
    python3 -I $W/probe.py $P on
    echo "=== totals in the database"
    sql "select s.slug, coalesce(v.views,0) from post_slugs s left join post_view_counts v using(post_id) order by 1"
    echo "=== api access log: count of (source, path, status)"
    docker logs pv2-proof-api 2>&1 | python3 -I $W/tally.py
    echo "=== switch OFF (VIEW_COUNT_ENABLED unset)"
    docker rm -f pv2-proof-api >/dev/null
    api
    ready
    docker exec pv2-proof-api sh -c 'echo "VIEW_COUNT_ENABLED=[${VIEW_COUNT_ENABLED-unset}]"'
    python3 -I $W/probe.py $P off
    sql "select s.slug, coalesce(v.views,0) from post_slugs s left join post_view_counts v using(post_id) where s.slug='proof-1'"

##### probe.py

    import collections
    import http.client
    import sys
    
    PORT, MODE = int(sys.argv[1]), sys.argv[2]
    ORIGIN = "https://blog.curryxu.com"
    
    
    def send(method, slug, what, headers):
        """headers is a list of pairs, so that one name can be sent on two lines."""
        c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=20)
        c.putrequest(method, f"/api/v1/posts/{slug}/{what}")
        for name, value in headers:
            c.putheader(name, value)
        if method == "POST":
            c.putheader("Content-Length", "0")
        c.endheaders()
        r = c.getresponse()
        body = r.read().decode()
        c.close()
        return r.status, r.getheader("Retry-After"), body
    
    
    def view(slug, xff, ua="Mozilla/5.0 proof", origin=ORIGIN, extra=()):
        headers = [("Origin", origin), ("User-Agent", ua)]
        headers += [("X-Forwarded-For", line) for line in xff]
        return send("POST", slug, "views", headers + list(extra))
    
    
    def stats(slug):
        status, _, body = send("GET", slug, "stats", [])
        return f"{status} {body}"
    
    
    def run(label, slug, n, request):
        results = [request(i) for i in range(1, n + 1)]
        tally = collections.Counter(status for status, _, _ in results)
        refused = [(i, r) for i, r in enumerate(results, 1) if r[0] == 429]
        line = f"{label}: {n} sent, statuses {dict(tally)}"
        if refused:
            i, (_, retry, body) = refused[0]
            line += f", first 429 at #{i}, Retry-After={retry}, body={body}"
        print(line)
    
    
    def forged(i):
        return f"10.{i}.{i}.{i}, 198.18.0.{i}"
    
    
    def one(label, result):
        print(f"{label}: {result[0]}" + (f" Retry-After={result[1]}" if result[1] else ""))
    
    
    if MODE == "off":
        print("GET stats  :", stats("proof-1"))
        one("POST views", view("proof-1", ["203.0.113.99"]))
        one("POST views, wrong origin", view("proof-1", ["203.0.113.99"], origin="https://evil.example"))
        for i in range(35):
            assert view("proof-1", ["203.0.113.99"])[0] == 404
        print("35 more POSTs: all 404 (no 429)")
        sys.exit()
    
    print("before:", stats("proof-1"))
    
    run("S1 forged prefix differs each time, rightmost 203.0.113.7", "proof-1", 33,
        lambda i: view("proof-1", [f"{forged(i)}, 203.0.113.7"]))
    one("S1 rightmost 203.0.113.8", view("proof-1", ["10.1.1.1, 203.0.113.8"]))
    print("S1 total:", stats("proof-1"), "(expected 2)")
    
    run("S2 two header lines, first varies, second 203.0.113.20", "proof-2", 33,
        lambda i: view("proof-2", [forged(i), "203.0.113.20"]))
    one("S2 second line 203.0.113.21", view("proof-2", [forged(1), "203.0.113.21"]))
    print("S2 total:", stats("proof-2"), "(expected 2)")
    
    run("S3 different User-Agent each time, rightmost 203.0.113.30", "proof-3", 35,
        lambda i: view("proof-3", [f"{forged(i)}, 203.0.113.30"], ua=f"Mozilla/5.0 n{i}"))
    print("S3 total:", stats("proof-3"), "(expected 30: one per distinct UA until the limit)")
    for _ in range(5):
        view("proof-3", ["203.0.113.31"], ua="Mozilla/5.0 same")
    view("proof-3", ["203.0.113.32"], ua="Googlebot/2.1")
    print("S3 after 5x same reader and 1 bot:", stats("proof-3"), "(expected 31)")
    
    tricks = [
        lambda i: view("proof-4", [f"127.0.0.1, ::1, junk{i}, 203.0.113.40"]),
        lambda i: view("proof-4", [f"{forged(i)}, 203.0.113.40:{40000 + i}"]),
        lambda i: view("proof-4", ["203.0.113.40"], extra=[("Connection", "X-Forwarded-For")]),
        lambda i: view("proof-4", ["203.0.113.40"], extra=[
            ("x-middleware-override-headers", "x-forwarded-for"),
            ("x-middleware-request-x-forwarded-for", f"10.0.0.{i}")]),
        lambda i: view("proof-4", ["203.0.113.40"], extra=[
            ("Forwarded", f"for=10.0.0.{i}"), ("X-Real-IP", f"10.0.0.{i}"),
            ("X_Forwarded_For", f"10.0.0.{i}")]),
        lambda i: view("proof-4", [f"10.0.0.{i}", "", f"10.9.9.{i}, 203.0.113.40"]),
    ]
    run("S4 mixed tricks, rightmost 203.0.113.40", "proof-4", 36, lambda i: tricks[i % 6](i))
    print("S4 total:", stats("proof-4"), "(expected 1)")
    
    run("S5 IPv6 rotating inside one /64", "proof-5", 33,
        lambda i: view("proof-5", [f"{forged(i)}, 2001:db8:1:2::{i:x}"]))
    one("S5 another /64", view("proof-5", ["2001:db8:1:3::1"]))
    print("S5 total:", stats("proof-5"), "(expected 2)")
    
    one("S6 wrong origin", view("proof-6", ["203.0.113.60"], origin="https://evil.example"))
    print("S6 total:", stats("proof-6"), "(expected 0)")

##### tally.py

    import collections
    import json
    import re
    import sys
    
    seen = collections.Counter()
    for line in sys.stdin:
        try:
            record = json.loads(line)
        except ValueError:
            continue
        m = re.match(r'(.*):\d+ - "POST (\S+) HTTP/1.1" (\d+)', record.get("message", ""))
        if record.get("logger") == "uvicorn.access" and m:
            seen[m.groups()] += 1
    for (source, path, status), n in sorted(seen.items(), key=lambda kv: (kv[0][1], kv[0][0], kv[0][2])):
        print(f"{n:3d}  {source:22s} {path} {status}")

##### Observed output

    INFO  [alembic.runtime.migration] Running upgrade 0009 -> 0010, post language
    INFO  [alembic.runtime.migration] Running upgrade 0010 -> 0011, post view counts
    site port 32776
    === switch ON
    before: 200 {"views":0}
    S1 forged prefix differs each time, rightmost 203.0.113.7: 33 sent, statuses {204: 30, 429: 3}, first 429 at #31, Retry-After=60, body={"type":"about:blank","title":"Too Many Requests","status":429,"detail":"Too many requests","statusCode":429,"message":"Too many requests","error":"Too Many Requests","code":"views_busy","retryAfterSeconds":60}
    S1 rightmost 203.0.113.8: 204
    S1 total: 200 {"views":2} (expected 2)
    S2 two header lines, first varies, second 203.0.113.20: 33 sent, statuses {204: 30, 429: 3}, first 429 at #31, Retry-After=60, body={"type":"about:blank","title":"Too Many Requests","status":429,"detail":"Too many requests","statusCode":429,"message":"Too many requests","error":"Too Many Requests","code":"views_busy","retryAfterSeconds":60}
    S2 second line 203.0.113.21: 204
    S2 total: 200 {"views":2} (expected 2)
    S3 different User-Agent each time, rightmost 203.0.113.30: 35 sent, statuses {204: 30, 429: 5}, first 429 at #31, Retry-After=60, body={"type":"about:blank","title":"Too Many Requests","status":429,"detail":"Too many requests","statusCode":429,"message":"Too many requests","error":"Too Many Requests","code":"views_busy","retryAfterSeconds":60}
    S3 total: 200 {"views":30} (expected 30: one per distinct UA until the limit)
    S3 after 5x same reader and 1 bot: 200 {"views":31} (expected 31)
    S4 mixed tricks, rightmost 203.0.113.40: 36 sent, statuses {204: 30, 429: 6}, first 429 at #31, Retry-After=60, body={"type":"about:blank","title":"Too Many Requests","status":429,"detail":"Too many requests","statusCode":429,"message":"Too many requests","error":"Too Many Requests","code":"views_busy","retryAfterSeconds":60}
    S4 total: 200 {"views":1} (expected 1)
    S5 IPv6 rotating inside one /64: 33 sent, statuses {204: 30, 429: 3}, first 429 at #31, Retry-After=60, body={"type":"about:blank","title":"Too Many Requests","status":429,"detail":"Too many requests","statusCode":429,"message":"Too many requests","error":"Too Many Requests","code":"views_busy","retryAfterSeconds":60}
    S5 another /64: 204
    S5 total: 200 {"views":2} (expected 2)
    S6 wrong origin: 403
    S6 total: 200 {"views":0} (expected 0)
    === totals in the database
    proof-1|2
    proof-2|2
    proof-3|31
    proof-4|1
    proof-5|2
    proof-6|0
    === api access log: count of (source, path, status)
     30  203.0.113.7            /api/v1/posts/proof-1/views 204
      3  203.0.113.7            /api/v1/posts/proof-1/views 429
      1  203.0.113.8            /api/v1/posts/proof-1/views 204
     30  203.0.113.20           /api/v1/posts/proof-2/views 204
      3  203.0.113.20           /api/v1/posts/proof-2/views 429
      1  203.0.113.21           /api/v1/posts/proof-2/views 204
     30  203.0.113.30           /api/v1/posts/proof-3/views 204
      5  203.0.113.30           /api/v1/posts/proof-3/views 429
      5  203.0.113.31           /api/v1/posts/proof-3/views 204
      1  203.0.113.32           /api/v1/posts/proof-3/views 204
     30  203.0.113.40           /api/v1/posts/proof-4/views 204
      6  203.0.113.40           /api/v1/posts/proof-4/views 429
      1  2001:db8:1:2::1        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::10       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::11       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::12       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::13       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::14       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::15       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::16       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::17       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::18       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::19       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::1a       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::1b       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::1c       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::1d       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::1e       /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::1f       /api/v1/posts/proof-5/views 429
      1  2001:db8:1:2::2        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::20       /api/v1/posts/proof-5/views 429
      1  2001:db8:1:2::21       /api/v1/posts/proof-5/views 429
      1  2001:db8:1:2::3        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::4        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::5        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::6        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::7        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::8        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::9        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::a        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::b        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::c        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::d        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::e        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:2::f        /api/v1/posts/proof-5/views 204
      1  2001:db8:1:3::1        /api/v1/posts/proof-5/views 204
      1  203.0.113.60           /api/v1/posts/proof-6/views 403
    === switch OFF (VIEW_COUNT_ENABLED unset)
    VIEW_COUNT_ENABLED=[unset]
    GET stats  : 404 {"type":"about:blank","title":"Not Found","status":404,"detail":"Not Found","statusCode":404,"message":"Not Found","error":"Not Found"}
    POST views: 404
    POST views, wrong origin: 404
    35 more POSTs: all 404 (no 429)
    proof-1|2

##### Notes
- Changing User-Agent makes one address count as a new reader each time: S3 added 30 views from one address within a minute. This is what dedupe on (address, User-Agent, post) gives; the rate limit is the only bound, at 30 per minute per address (and 600 per minute for the whole site, from the code, not exercised here).
- The limit is per real address, so a sender with many addresses or many IPv6 /64s gets 30 per minute from each. Not a header forgery.
- Containers pv2-proof-pg/api/web and images pv2-proof-api/web removed; other containers not touched.

## Human Acceptance

未做。没有人做过人工验收，本次归档不代填。

## 归档记录

- 时间：2027-01-01。PR #28 已于 2026-12-31 合并（`df78feb`），`main` 上该提交的 ci、deploy、sdd-check 均成功。上文「上线状态与门禁」里「未推送、未开 PR、未合并、未归档」是合并前的记录。
- 依据：主人 2027-01-01 00 点授权「该归档就归档，该合并就合并」「所有东西不要等我，你们就按照自己的推荐来……有什么取舍，只有实在进行不下去的才停下来等我」。
- **D45（上文两处「未批准」的后续）**：2027-01-01 协调者依据主人过夜授权代定接受，不是主人对 D45 的单独批准，待主人复看，可改。理由与授权原话见 design.md 的 D45。
- 归档前门禁：tasks 5/5；最新 OpenSpec Verify 的 CRITICAL 为 0；Baseline Compliance 的偏离只有 D45，处理如上；归档时工作区干净，分支含最新 `origin/main`（`df78feb`）。
- tasks.md「Workflow follow-up」里的线上核对（冒烟与政策版本号、伪造 `X-Forwarded-For`、桌面页面与布局偏移、两个网络各读一次）：本次归档都没有做。开关 `VIEW_COUNT_ENABLED` 本次没有动。
- 同一批规划的 `add-post-reactions`、`add-post-comments` 尚未实现到主分支，不归档。
