# Design

## Context
见 proposal.md - Why。现状（2026-12-25 只读核对，提交 b15b840）：
- 认证相关代码在 `apps/web`：`app/{login,register,forgot-password,account,legal,service-unavailable}`、`features/account`、`lib/{auth-api,session,security}`、`proxy.ts`、`testing/auth-stub`。
- 博客后端只剩 `/healthz`、`/readyz`，迁移里只有建账号表又删表的历史，本次不动 `apps/api`。
- 任务定义有 `AUTH_API_BASE_URL` 与密钥 `AUTH_API_SERVICE_KEY`；执行角色可读 `curryxu-blog/*`，CI 角色可 `DescribeSecret`。
- `deploy.yml` 在 `apps/web/**`、`app.yaml`、`release.sh`、`smoke.sh`、`lib/**` 变化时由 push 到 main 触发，停在 `production` 审批。合并不等于上线。
- 没有 `not-found` 页，现在的 404 是框架默认英文页，与页眉不对齐。

## Goals / Non-Goals
**Goals:** 博客与账号体系解耦；运行时不再有任何认证配置与密钥。
**Non-Goals:** 令牌校验、续期、后端、数据库；仓库改名；curryxu.com 与秘书侧改动。

## Decisions
- **D1 删除认证页面、会话与认证调用代码，旧地址不跳转** —— 备选：301 到 curryxu.com —— 没有真实用户 —— 人确认 —— prod.md §7。
- **D2 页眉链接直接写在页眉组件里，地址为常量** —— 备选：保留 `features/account`；用环境变量 —— 只有一个环境需要这些地址，删掉插槽后依赖更少 —— Agent 自定 —— arch.md §3。
- **D3 新增页脚，只放「用户协议」「隐私政策」** —— 备选：放页眉；不放（博客上将没有任何协议链接）—— 协议链接原来只在注册页 —— Agent 自定（**请主人确认**）—— docs/baseline/design.md §5。
- **D4 新增中文 404 页** —— 备选：沿用框架默认页 —— 旧地址会落到它上面，且删掉 /login 后「其他页面同样对齐」只能用它验证 —— Agent 自定 —— docs/baseline/design.md §6、§9。
- **D5 整个删除 `proxy.ts`、`lib/security`、`lib/config`、`SITE_ORIGIN`、`TRUSTED_PROXY_HOPS`** —— 备选：保留来源校验待评论功能用 —— 删后没有写请求，也没有重定向；将来的写接口在后端校验 Origin —— Agent 自定 —— arch.md §7。
- **D6 一并删除只有认证页使用的 `components/form`、`RetryLink`、`server-logger`、`sanitize-html`；保留通用的 `lib/logging/logger.ts` 与生成的接口客户端** —— 备选：留着备用 —— 无使用方；git 历史可取回 —— Agent 自定 —— arch.md §3。
- **D7 收回密钥权限：删 `base.yaml` 的 `secrets-read` 策略与 `ci.yaml` 的 `DescribeAppSecret`** —— 备选：保留 —— 最小权限 —— Agent 自定 —— arch.md §7。
- **D8 密钥在新版本上线并确认后由管理员删除，保留默认恢复期，不强制立删** —— 备选：随合并删除 —— 旧任务定义仍引用它，提前删会让旧任务起不来 —— Agent 自定 —— arch.md §8。
- **D9 冒烟 7 项改 6 项**（`account-redirect`、`login-page`、`register-page` 换成 `account-link`、`login-gone`；明文重定向改用 `/healthz?from=smoke`）—— 备选：只删不补 —— 需要能区分新旧版本 —— Agent 自定 —— arch.md §8。
- **D10 能力 `account` 整体下线，两条仍有效的后端需求移到新能力 `integration-curryxu`** —— 备选：保留 `account` —— 其 Purpose 写着由秘书提供，delta 改不了已有 Purpose，而主规格禁止手改 —— Agent 自定 —— CLAUDE.md 规则 5、prod.md §3。`.openspec.yaml` 已声明 `retire_capabilities: true`。
- **D11 一个 change 涉及 4 个 capability** —— 备选：拆分 —— 超出 sdd-standard §2 的 3 个上限；拆开会出现半删状态 —— Agent 自定（**偏离，需 G1 批准**）。
- **D12 同分支更新基线** —— `arch.md` §1（SES 行）、§3、§4、§7、遗留事项，`prod.md` §2、§3 中「由我的秘书提供」、`auth-api`、密钥名的表述；`prod.md` §3 能力地图加 `integration-curryxu`、标注 `account` 已下线 —— 备选：另开 change —— 否则基线与代码矛盾 —— Agent 自定（**需基线维护人 G1 批准**）—— sdd-standard §1。
- **D13 `.gitignore` 里 `auth-service-key.local` 与 `.gitleaks.toml` 的测试密钥豁免保留** —— 备选：删除 —— 本机可能还有该文件；历史扫描仍会命中测试值 —— Agent 自定 —— arch.md §7。
- **D14 删掉依赖已删除认证测试的手册小节「访客 IP 通道与限流归属」、用例 52 的 N2 断言和用例 50 的 `X-Forwarded-For` 关键词** —— 备选：保留认证测试文件 —— 它们随认证代码删除，限流已不存在 —— Agent 自定 —— 实施中发现，计划遗漏。
- **D15 404 页「回到首页」用行内样式 `display: inline-block`** —— 备选：新增样式文件；保持行内 —— 实测只有 18px 高，低于 24×24；不为一条声明加文件 —— Agent 自定 —— docs/baseline/design.md §7。
- **D16 删掉 `deploy/tests/fakes/mktemp`** —— 备选：保留 —— 只有 `secrets.sh` 的用例用它 —— Agent 自定 —— arch.md §5。
- **D17 不生成 CloudFormation 变更集（偏离基线：docs/baseline/arch.md §10）** —— 备选：由管理员在发布前与收回权限前生成 —— verify 发现的缺项（W2）；cfn-lint 与模板断言已通过 —— 人确认（主人接受，2026-12-25）—— arch.md §10。

## Baseline Compliance
| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §2 绿灯 | `make check`，另跑 `make e2e` | 否 |
| arch.md §3 分层 | 只删除与小幅新增页脚、404 页 | 否；条文按 D12 更新 |
| arch.md §5 可追溯 | 见 Test Strategy | 否 |
| arch.md §7 安全 | 删密钥与权限 | 否；条文按 D12 更新 |
| arch.md §10 影响清单 | Impact 已逐项回答；cfn-lint 经 `make check` 通过 | 偏离：没有变更集（D17，主人接受） |
| arch.md §8 发布与回滚 | 发布方式不变；回滚限制见 Migration Plan | 否 |
| docs/baseline/design.md §2、§7、§9 | 页脚与 404 页只用令牌，中文文案，axe 检查 | 否 |
| docs/baseline/design.md §5 页脚 | 本次只放协议链接 | 部分实现：订阅源未上线，版权与回顶部不在范围 |
| prod.md §8 AC-1、AC-2 | 无草稿、无他人数据、无需登录功能 | 不适用 |
| prod.md §8 AC-3、AC-4、AC-5 | 只有普通链接，无运行时外部调用、无成本、无个人数据 | 不适用 |
| prod.md §8 AC-6 | 404 页即错误状态；本次无列表，无空状态 | 否 |
| sdd-standard §2 规模上限 | tasks 13 条 | 偏离：4 个 capability（D11） |

## Risks / Trade-offs
- [早于登录页上线发布，账号与协议链接打不开] → 登录页尚未开始编码；等 curryxu-Login模块 通知上线后才合并和发布，审批发布前再人工打开三个 curryxu.com 地址。
- [晚于秘书切换发布，线上登录、注册、协议页报错] → 切换前完成发布与冒烟。
- [合并后迟迟不审批，期间别的合并会把本改动一起带上线] → 到发布时间再合并。
- [回滚到旧镜像后认证页不可用（新模板不给配置）] → 公开页与 `/healthz` 不受影响；秘书切换后旧认证本来就不可用。
- [`curryxu` 仓库仍有能发布 `curryxu-blog-app` 栈的流水线，会用旧代码覆盖线上] → 改名 change 重跑 `ci-role.sh` 后该仓库即失去权限。
- [与仓库改名 change 冲突：`deploy/README.md`、`deploy/tests/run.sh`；本 change 改 `ci.yaml`，对方改 `ci-role.sh`] → 改名先合并，本 change 实施前合入 main。

## Migration Plan
前置：curryxu-Login模块 已通知登录页上线（2026-12-25 时尚未开始编码）；仓库改名 change 已合并、`ci-role.sh` 已重跑（`blog` 仓库能发布）；curryxu.com 的 `/account`、`/legal/terms`、`/legal/privacy` 可打开。
1. 合并并批准发布 → 冒烟通过。此步必须在秘书切换之前。
2. 管理员运行 `deploy/deploy.sh ci-role` 与 `deploy/deploy.sh infra`（收回权限）。`ci-role.sh` 须用含改名与本改动的 main。
3. 管理员删除密钥 `curryxu-blog/auth-service-key`（默认恢复期）；删本机 key 文件。
4. 通知秘书侧从 `auth.trusted_client_ip_keys` 去掉该值。
回退：秘书切换前可 revert 本改动并重新发布（密钥删除后须先恢复，权限须重新部署）；切换后不回退认证功能。

## Test Strategy
| Scenario | 层 |
|---|---|
| integration-curryxu：账号链接、协议链接 | Vitest 组件测试 + Playwright |
| integration-curryxu：旧地址 404、带 Cookie 请求、账号服务不可达 | Playwright |
| integration-curryxu：后端接口与数据表 | 已有 pytest（`test_account_removed.py`、`test_migrations.py`、`test_openapi.py`） |
| site-shell：404 页与对齐 | Playwright（含 axe） |
| site-deployment：健康检查、无认证配置启动 | Vitest + `scripts/check-web-image.sh` |
| site-deployment：冒烟各场景 | `deploy/tests/run.sh` |
| site-deployment：HTTPS 与明文重定向 | 模板断言 + 发布后冒烟 |

删除类需求（account 的 REMOVED）不单独写测试，相应旧测试一并删除。

## 附：将来做评论、写作时的约定（备查，本次不实现）
来源：curryxu-Login模块 出具的接口约定，主人已批准第 3 版，以 curryxu 仓库的 docs/contracts/login.md 为准，下面只是摘要。
- 令牌在 Cookie `cx_access`，RS256，15 分钟过期。公钥 `https://curryxu.com/api/auth/jwks.json`，按 kid 取并缓存。只允许 RS256，校验 `iss=https://curryxu.com`、`aud=curryxu`、`exp`。用户编号是 `sub`（字符串），昵称是 `nickname`。
- 续期由浏览器带凭证调 `POST https://curryxu.com/api/auth/refresh`，成功后重发原请求一次。博客服务器收不到续期 Cookie，不能替用户续期。
- 续期返回 401 跳 `https://curryxu.com/login?next=<完整网址>`。服务端渲染页面遇到没有令牌或过期也直接跳这里。
- 续期成功但重发仍 401，显示错误不再跳。取不到公钥返回 503，也不跳。
- Cookie 认证的写请求校验 `Origin` 等于 `https://blog.curryxu.com`。
- 公开页面不读登录 Cookie，以便静态生成和缓存。
- 以下四条由 curryxu-Login模块 于 2026-12-25 补充答复：
  - `cx_access`：`Domain=curryxu.com; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=900`。
  - 博客页面续期用 `fetch(url,{method:"POST",credentials:"include"})`，登录服务对 `https://blog.curryxu.com` 开放带凭证跨域；`cx_refresh` 只属于 `curryxu.com`、`SameSite=Strict`，两站同站，请求会带上它。
  - `next` 放行 `https://blog.curryxu.com` 下任何完整网址（URL 编码）。
  - access 过期但会话有效时，`/login` 自动续期后跳回 `next`，只有协议更新未同意时先停下确认。
- 只存用户编号，不建外键，不存邮箱。
- 开始存个人数据时提供 `POST https://blog.curryxu.com/api/internal/account-events`，头 `Authorization: Bearer <登录服务签名令牌>`，请求体空；令牌 `aud=blog-events`、`type=account.deleted`、`sub`=用户编号、`jti`=事件编号。清完返回 2xx，否则一直重试，同一 `jti` 可能多次到达。做到时通知 curryxu-Login模块 把博客加进通知名单。
- 数据库：共用实例 PostgreSQL 16.16，做后端时本地与测试改用 16（现为 18.7）。库名 `blog`，应用账号 `blog_app`，由秘书仓库的脚本建。

做后端的 change 须先处理以下与基线的出入：arch.md §1 写 PostgreSQL 18；arch.md §3 接口前缀约定里没有 `/api/internal/`；docs/baseline/design.md §6 要求未登录时显示「需要登录」页，约定是直接跳转。

## Open Questions
- 协议链接的位置（D3）是否认可。
- `site-deployment` 主规格的 Purpose 仍提「服务密钥」：delta 改不了；sdd-standard §3.2 说直接改主规格，CLAUDE.md 规则 5 说禁止手改，两者冲突，需主人定。
