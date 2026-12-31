# Verification: add-account-events

## Implementation Evidence

时间：2026-12-31。代码 commit：`c58fc7a`（实现 `541b747` + 合入 `origin/main` `6a9ceb1`，不变基）。测试用真实 PostgreSQL 容器与本地假登录服务，没有访问 AWS 与真实登录服务。

### 命令与结果（合并后的代码）

| 命令（均经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock`） | 结果 |
|---|---|
| `make check` | 退出码 0：接口契约、ruff、mypy、eslint、prettier、tsc、构建通过；pytest 1515 passed；vitest 2192 passed（65 个文件）；deploy-check 131 通过 / 0 失败 |
| `make e2e`（全量） | 退出码 0：562 passed，10 skipped，0 failed |
| `openspec validate add-account-events --strict` | 通过 |

TDD：实现前 `pytest tests/unit/test_auth.py tests/integration/test_account_events.py` 为 35 failed、37 passed（新用例因缺 `verify_event` 或 404 失败），实现后 72 passed（实现子代理的记录）。e2e 用例没有先看到失败。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 合格通知经站点地址送达 | `account-events.spec.ts`「接收账号注销通知__合格通知经站点地址送达」 |
| 同一通知重复到达 | `test_account_events.py`「…合格通知与同一通知重复到达」 |
| 伪造或不合格的令牌 | `test_auth.py`「…伪造或不合格的令牌」、`test_account_events.py`「…不执行清理」、e2e 不带令牌 |
| 拿访问令牌冒充 | `test_account_events.py`「…不执行清理」、e2e「拿访问令牌冒充」 |
| 连续的未知密钥编号 / 公钥取不到 | `test_account_events.py` 同名两条 |
| 全部成功 / 一项失败 | `test_account_events.py`「清理全部完成才确认送达__…」 |
| 接受后数据库与日志 / 拒绝后的日志 | `test_account_events.py`「处理通知不留账号信息__…」 |

### 基线自检

- 无新迁移（`git diff 6a9ceb1 HEAD -- apps/api/alembic` 为空）。
- `apps/api/app` 的 diff 里两行 `logger.` 是原有语句移进 `if log:`，没有新增日志语句。
- 分层与 SQL 位置由 `test_layering.py`（在 pytest 内）覆盖。
- 合入的 main 改了 `docs/baseline/design.md`（纯文本代码块换行），晚于本 change 的 `x-baseline-rev`（`106265f`）；本 change 不涉及界面，不受影响。

## OpenSpec Verify

- 时间：2026-12-31 16:30（+08:00）
- 代码 commit：`321e5a0`（与 `c58fc7a` 相比只多本文件）；评审范围 `6a9ceb1..321e5a0`
- 上下文：新上下文（独立子代理，未参与规划与实现）
- 结论：**没有 CRITICAL，可以合并**；2 条 WARNING 都不是本 PR 代码的错误，是批 2 登记清理前必须处理的事

| 维度 | 结果 |
|---|---|
| 完整性 | 任务 3/3；要求 4/4 有实现 |
| 正确性 | 要求 4/4 与规格一致；Scenario 10/10 有自动化测试 |
| 一致性 | D1–D9 均照做；没有多存、多公开或新增日志语句 |

核对方式：读全部 diff 与相关代码；读合并后的日志（`merged-check.log`：pytest 1515 passed、vitest 2192 passed、deploy-check 131/0；`merged-e2e.log`：562 passed、10 skipped，新 e2e 三条都执行了），没有重跑全套。另用临时脚本（未入库，不连数据库）向真实路由与校验器发了 21 种令牌：

- 204：数据库连不上且清理列表为空；`aud` 是含 `blog-events` 的数组。
- 401：深层嵌套的头部（最长约 60 KB）、坏 UTF-8、超大整数、`kid` / `alg` / `crit` 类型不对、`alg=none`、`b64=false`、空签名、`sub` 不是字符串、`type` 是数组、`nbf` 在将来、访问令牌等其余 19 种。没有 500。
- 事件令牌交给访问令牌校验器也被拒绝；全程只取一次公钥。

### 发现（OpenSpec Verify 与代码评审合并，按严重程度）

CRITICAL：无。

| 编号 | 级别 | 位置 | 问题与建议 | 处理 |
|---|---|---|---|---|
| W1 | WARNING | `design.md:53`（Migration Plan）；`apps/api/app/core/account_events.py:13-19`；`31c5c46` 的 `add-post-interactions/design.md:292` | 批 2 上线后如果回滚到本 PR 的镜像（或滚动更新时旧任务还在接请求），清理列表是空的，仍返回 204；登录服务把 2xx 当送达、不再重发，而读者数据还在库里，这个账号的数据就永远不会被删（BR-8）。批 2 的设计写的是「回滚后注销通知得到 404，登录服务继续重试」，本 PR 上线后这句不再成立。建议：本 PR 的代码不改；批 2 改正那句话，并写明回滚与滚动更新期间漏删怎么处理：登录服务**无法重发通知**（博客返回 2xx 即删除、不记是谁），漏删只能人工对照：博客库里有而登录库 `users` 表没有的账号编号；**此办法未演练**。（2026-12-31 订正：原建议是请登录服务重发该时段的事件，实际做不到；任务书「补充要求六」） | 本 PR 不改代码；已写进 design「给登记清理处理的后续批次」，由批 2 改正并定补救办法 |
| W2 | WARNING | `apps/api/app/core/account_events.py:17-18`；`apps/api/app/core/problem.py` 的 `_unhandled_exception_handler`；`design.md`「以后的清理处理抛错」 | 清理处理抛出的数据库错误会连堆栈进日志。`hide_parameters` 不遮 PostgreSQL 的 DETAIL，脱敏过滤器也不遮（已用 `Key (user_id)=(900000000789) already exists.` 试过 `redact`，原样输出）。批 2 往 `deleted_accounts` 插行时，同一通知重复或并发到达就会触发唯一约束：编号进日志，还返回 500。现在列表为空，不会发生。建议：批 2 用 `ON CONFLICT DO NOTHING`，并测「重复通知」与「清理抛数据库错误时日志无编号」 | 同上，已写进 design；批 2 处理 |
| S1 | SUGGESTION | `apps/api/app/core/account_events.py:9` | 约定「不得提交」只写在注释里，没有强制。现有 service 方法大多自己 `commit`（`admin_service.py`、`media/service.py`），直接登记它们会破坏全有或全无。会话之外的动作（删 S3 图片、清内存索引）也不随回滚撤销。建议：批 2 与多作者第 5 批登记不提交的函数，外部删除做成可重复执行 | 同上，已写进 design |
| S2 | SUGGESTION | `deploy/smoke.sh`；`design.md:53` | 合并到 `main` 会自动发布，但冒烟不检查这个地址。登录服务发布前应确认线上已是新版。建议：发布后手工发一次不带令牌的 `POST https://blog.curryxu.com/api/v1/internal/account-events`，得到 401 才放行（404 表示还没上线） | 合并发布后手工核对，记在状态文件 |
| S3 | SUGGESTION | `apps/api/tests/integration/test_account_events.py:82-93` | （实施时推迟的小问题一）`_REFUSED` 的令牌在导入时签发，有效 15 分钟，合并后全套 pytest 用了 14 分 9 秒。若轮到它们时已过期，「受众 curryxu」「没有 type」等用例会因过期而得到 401，不再证明原因。单元测试现签现用，覆盖了同样的主要情形，不影响合并。建议：改成 lambda，与 `test_auth.py` 一致 | 已修 `329a2c4`，限定范围复审通过 |
| S4 | SUGGESTION | `apps/api/tests/` | （实施时推迟的小问题二）`aud` 数组、「数据库不可用且列表为空」没有测试。本次用临时脚本实测都是 204，与 plan 的 Review Focus 一致。建议：接受，不补 | 接受，不补 |
| S5 | SUGGESTION | `docs/baseline/arch.md` §3 接口约定、遗留事项「账号注销与数据导出的对接」 | 基线没有 `/api/v1/internal/` 这类服务间接口，遗留事项也还写着通知方式待确认。D9 已决定留给批 2。建议：批 2 一并改，别漏 | 留给批 2（D9） |
| S6 | SUGGESTION | `design.md` D5 | 不写拒绝原因，登录服务若把受众或类型配错，这边只能从访问日志看到 401。这是按「不新增应用日志」定的，不建议在本 PR 改；要加日志须先问主人 | 不改；要加日志须主人决定 |

### 安全核对

- **绕过验签**：算法固定为 RS256，先验签再看 `type`；`exp`、`iss`、`aud`、`sub` 都必须有。
- **两种令牌互相冒充**：受众不同，两个方向都被拒绝；其他服务的 `mysecretary-events` 令牌也不通过。
- **未知 `kid`**：与写作接口共用一个校验器和 30 秒限频；已缓存的公钥不受影响。限频按进程算，滚动更新时新旧任务各算各的。换钥后最多晚 30 秒，设计已写明。
- **站点转发**：`next.config.ts` 原有的 `/api/v1/:path*` 覆盖它，`proxy.ts` 不拦；e2e 证明 204 与 401 都能到达。没有放开 CORS，也不读 Cookie。
- **事务**：在返回响应前提交；抛错由 `get_session` 回滚，返回 500。
- **重放**：有效期内重放只会重复执行同一账号的清理，要求清理可重复执行。

### 看过但不作判断

- 站点转发层对大请求体的处理：所有公开 POST 共有，本 PR 没有改变。
- 公开接口没有按来源限流：设计已接受（每次只验一次签）。
- 登录服务那边的实现与重试时长：不在本仓库，没有核对。
- 注销后仍有效的访问令牌：范围已定给批 2。

### 合入最新 main 之后的全套检查

验证与评审之后又合入两次 `origin/main`（都不变基）：`4b4f173`（提交 `1ccc1e0`，自动合并）与 `7ac2cce`（提交 `cec20c1`）。后一次有冲突：`main.py`、`router.py` 两边各加的行都保留；`openapi.json` 与客户端取 main 版后用 `make api-client` 重新生成。**这两次合并没有再做独立评审。**

| 代码 commit | 命令（经 `lockf` 排队） | 结果 |
|---|---|---|
| `329a2c4` | `make check` | pytest 1515、vitest 2192、deploy-check 131/0 |
| `1ccc1e0` | `make check`、`make e2e` | pytest 1559、vitest 2381、deploy-check 131/0；e2e 568 passed、10 skipped |
| `cec20c1` | `make check`、`make e2e` | pytest 1585、vitest 2469、deploy-check 132/0；e2e 583 passed、10 skipped |

## Baseline Compliance

对照 `docs/baseline/arch.md` v1.4。没有界面，`docs/baseline/design.md` 不适用。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| §2 绿灯与接口契约 | `merged-check.log`：`make check` 各项通过；`openapi.json` 与客户端已随接口重新生成 | 符合 |
| §3 依赖方向 | `core/account_events.py` 只依赖 SQLAlchemy 类型；`main.py` 建空列表，由上层登记，`core` 不导入 `content` | 符合 |
| §3 模块内分层 | 路由只解析请求头、验签、调用执行函数；没有新增 SQL | 符合 |
| §3 接口约定 | 前缀 `/api/v1/`；401、503 为 problem+json（集成与 e2e 断言）；契约只增不改 | 符合；`/internal/` 未写进基线，见 S5 |
| §3 个人数据强制规则 | 没有新表、新迁移，不保存账号编号（行数不变的测试） | 不适用 |
| §4 Python 编码 | 领域异常转 problem+json；不吞异常；取公钥有 3 秒超时；ruff、mypy strict 通过；注释只写原因 | 符合 |
| §4 日志 | 没有新增日志语句；DEBUG 级别下接受与拒绝都查不到编号、`jti`、令牌 | 符合；以后的清理见 W2 |
| §5 测试分层 | 单元测校验器，集成连真实 PostgreSQL，e2e 经站点；测试名含 Requirement 或 Scenario | 符合；小问题见 S3 |
| §7 安全与隐私 | RS256 + JWKS；不读 `cx_access`，「只有 `/api/v1/admin/` 读它」仍成立；令牌不入库、不进日志 | 符合 |
| §8 发布与回滚 | 无迁移；改动在 `deploy.yml` 触发路径内，合并即发布 | 符合；见 W1、S2 |
| §10 影响清单 | proposal 的 Impact 逐项写了 | 符合 |

## Human Acceptance

未做。没有人做过人工验收，本次归档不代填。

## 归档记录

- 时间：2027-01-01。PR #27 已于 2026-12-31 合并（`5f38ed0`），`main` 上该提交的 ci、deploy、sdd-check 均成功。
- 依据：主人 2027-01-01 00 点授权「该归档就归档，该合并就合并」。
- 归档前门禁：tasks 3/3；最新 OpenSpec Verify 的 CRITICAL 为 0；Baseline Compliance 没有偏离；归档时工作区干净，分支含最新 `origin/main`（`df78feb`）。
- S2 的线上手工核对（不带令牌 POST 得到 401）：本次归档没有做。
