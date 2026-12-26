# Verification: update-login-to-curryxu-com

## Implementation Evidence

时间：2026-12-25。被验证的代码 commit：`f219c4f`（其后只有本文件与 design.md 的文档提交）。分支 `feature/update-login-to-curryxu-com`，已并入 origin/main `5d2b472`。

### 命令与结果（在 f219c4f 上一次性运行）

| 命令 | 结果 |
|---|---|
| `make check` | 退出码 0：ruff 通过；mypy 48 个文件无问题；pytest 77 passed；Vitest 12 个文件 50 passed；镜像检查 ①–⑤ 通过；部署脚本测试 55 通过 / 0 失败；deploy-check 通过 |
| `make e2e` | 退出码 0：55 passed |
| `openspec validate --all --strict` | 5 passed, 0 failed |
| `git diff origin/main --stat -- openspec/specs` | 只有 site-deployment/spec.md 一行（Purpose，主人批准的例外，单独提交 `01e6a4a`） |
| `git grep -nE "features/account\|lib/(auth-api\|session\|security\|config)\|AUTH_API\|SITE_ORIGIN\|TRUSTED_PROXY\|sanitize-html" -- apps/web scripts` | 无结果 |
| `git grep -nE "auth-api\|auth-service-key" -- docs/baseline` | 无结果 |

日志里只有 `UV_NATIVE_TLS` 弃用提示与 docker buildx 缺失提示两类警告，来自本机环境。

实施过程中机器负载高，有过前端测试超时（含实施前的基线运行：532 项中 2 项超时、4 个文件的 worker 未启动）。相关文件单独重跑通过，没有改超时或跳过测试。没有运行任何访问或修改 AWS 的命令。

### Scenario → 测试

| Capability / Scenario | 测试 |
|---|---|
| integration-curryxu / 首页的账号链接 | `SiteHeader.test.tsx`、`e2e/header.spec.ts` |
| integration-curryxu / 404 页上的账号链接 | `e2e/header.spec.ts`（`/no-such-page`） |
| integration-curryxu / 首页页脚的两个链接 | `SiteFooter.test.tsx`、`e2e/footer.spec.ts` |
| integration-curryxu / 小屏与键盘 | `e2e/footer.spec.ts` |
| integration-curryxu / 六个旧地址都返回 404 | `e2e/public-pages.spec.ts` |
| integration-curryxu / 带着旧登录 Cookie 访问 | `e2e/public-pages.spec.ts` |
| integration-curryxu / 带登录 Cookie 的请求得到相同页面 | `e2e/public-pages.spec.ts` |
| integration-curryxu / 账号服务不可达时首页照常 | `e2e/public-pages.spec.ts` |
| integration-curryxu / 已删除的账号接口都返回 404 | `apps/api/tests/integration/test_account_removed.py` |
| integration-curryxu / 接口契约里只剩探针 | `apps/api/tests/unit/test_openapi.py` |
| integration-curryxu / 探针不受影响 | `test_openapi.py::test_openapi__含healthz与readyz`、`e2e/smoke.spec.ts`（readyz） |
| integration-curryxu / 新库、旧库升级后没有账号表 | `apps/api/tests/integration/test_migrations.py` |
| site-deployment / 访客用 HTTPS 打开首页、明文请求被重定向 | `deploy/tests/assert_templates.py`、`e2e/public-pages.spec.ts`（HSTS）；线上部分由发布后冒烟证明 |
| site-deployment / 健康检查返回成功、没有认证配置也能启动 | `app/healthz/route.test.ts`、`scripts/check-web-image.sh` |
| site-deployment / 发布后自动冒烟检查（五个） | `deploy/tests/run.sh` |
| site-shell / 打开不存在的地址、两种外观下的可访问性 | `e2e/not-found.spec.ts` |
| site-shell / 页面正文与页眉对齐（四个） | `e2e/layout.spec.ts` |

### 基线自检（按 design.md 的 Baseline Compliance 表）

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 | `make check`、`make e2e` 见上 | 符合 |
| arch.md §3 分层 | `SiteHeader.test.tsx` 守卫 components 不导入 features | 符合 |
| arch.md §5 可追溯 | 上表；`keyboard.spec.ts` 等支撑用例不对应 Scenario | 符合 |
| arch.md §7 安全 | 模板断言：无 `secretsmanager:` 动作、任务定义无 `Secrets` | 符合（线上权限在管理员重部署后才收回） |
| arch.md §8 发布与回滚 | 发布方式未变；回滚限制写在 deploy/README.md | 符合（未实际回滚演练） |
| design.md §2、§7、§9 | 样式令牌守卫、axe、24×24 断言 | 符合 |
| design.md §5 页脚 | 只放协议链接 | 部分实现，已在 design.md 写明 |
| prod.md §8 | 无个人数据、无运行时外部调用 | 符合 |
| sdd-standard §2 规模上限 | 4 个 capability | 偏离，design.md D11 已批准 |

### 并入 origin/main（PR #3）之后的复核

时间：2026-12-25。commit `ab3e4cc`（并入 `df34b72`）。6 处「本分支删除、main 修改」的冲突一律保持删除；`account` 的 delta 移除清单与合并后的主规格需求逐条一致（PR #3 只给已有需求加了 Scenario）；工作流的 SHA 固定沿用 main。

| 命令 | 结果 |
|---|---|
| `make check` | 退出码 0：pytest 78 passed；Vitest 50 passed；其余步骤通过 |
| `make e2e` | 退出码 0：55 passed |
| `openspec validate --all --strict` | 5 passed, 0 failed |
| `git diff origin/main --stat -- openspec/specs .github` | 只有 site-deployment/spec.md 的 Purpose 一行；工作流与 main 一致 |

### 尚未做

- `/openspec-verify-change`（应在新上下文运行）、人工验收、归档。
- 基线改动（arch.md、prod.md）待维护人评审。
- 终审记下、未处理的小项：两个测试名没带 Requirement 名（`SiteHeader.test.tsx` 的导入守卫、`layout.test.tsx` 页脚用例）；`@testing-library/user-event` 已无使用方；`.gitleaks.toml` 注释过时（D13 保留该文件）；`assert_templates.py` 不检查 `ManagedPolicyArns`。

## OpenSpec Verify

### 第 1 次（2026-12-25）

- commit：`7deb8ce`（代码与 `ab3e4cc` 相同，之后只有本文件的文档提交）。`origin/main` 为 `df34b72`，本分支不落后。
- 新上下文：是。验证者没有参与规划与实施。
- schema：`team-sdd`。

| 维度 | 结果 |
|---|---|
| Completeness | tasks 13/13。delta 中 ADDED 9 条、MODIFIED 2 条需求均有实现；REMOVED 42 条（account 38、site-deployment 4）已确认代码中不再提供，其中 account 的 38 条名称与主规格逐条一致 |
| Correctness | 11/11 条需求有实现证据；Scenario 均有自动化检查（归属说明见 S4） |
| Coherence | design.md D1–D16 与实现一致，未发现相悖；新代码沿用现有写法 |

独立运行的命令（在共享锁下，先删 `apps/web/.next`）：

| 命令 | 结果 |
|---|---|
| `make check` | 退出码 0：ruff 通过；mypy 48 个文件无问题；pytest 78 passed；Vitest 12 个文件 50 passed；镜像检查 ①–⑤ 通过（峰值内存 52 MB，200/200）；部署脚本测试 55 通过 / 0 失败；deploy-check 通过。actionlint 本机未安装，被跳过 |
| `make e2e` | 退出码 0：55 passed |
| `openspec validate --all --strict` | 5 passed, 0 failed |
| `gh pr checks 4` | check（ci）、check（sdd-check）、e2e、security 均 pass |

记录之外的实测：

- 本地 `next start`：六个旧地址、`/service-unavailable`、带 `next` 参数的 `/login` 返回 404 且没有 `Location` 与 `Set-Cookie`；`/login/` 先 308 到 `/login` 再 404（框架去尾斜杠，plan.md Review Focus 第 5 条已预期）。
- 首页与 404 页在浅色、深色、宽 320 与 1280、根字号 16px 与 32px（200%）下没有横向滚动、没有越出视口的链接或标题、没有脚本错误、没有向本站以外发请求。
- 回滚说法：用 `origin/main`（`df34b72`）构建旧镜像，不给任何认证配置启动：`/` 与 `/healthz` 为 200；`/login`、`/register`、`/account`、`/legal/terms` 为 500；首页账号链接是站内 `/account`。与 `deploy/README.md`「回滚」一节相符。

没有验证：线上行为、三个 `curryxu.com` 地址能否打开、任何 AWS 资源（未运行访问或修改 AWS 的命令）。

#### CRITICAL（0）

无。

#### WARNING（2）

| # | 问题 | 建议 | 处理结论 |
|---|---|---|---|
| W1 | `tasks.md` 4.1 写的验证 `git grep -nE 'AUTH_API\|secrets\.sh' -- deploy/README.md`「无结果」现在不成立：命中 `deploy/README.md:374`、`:376`（回退说明，`f219c4f` 加入）。plan.md Task 6 的两条验证也互相矛盾（一条要求无结果，一条允许回退说明里出现） | 手册内容本身是对的，建议主人接受并以此行作为理由；若要字面通过，改验证条件而不是删回退说明 | 主人接受（2026-12-25）。回退说明与验证条件都不改 |
| W2 | `arch.md` §10 要求 Impact 回答「CloudFormation 变更集与 cfn-lint 结果」。cfn-lint 经 `make check` 通过；`base.yaml`、`ci.yaml`、`app.yaml` 的变更集没有生成，proposal.md 与 design.md 也没有记为偏离 | 主人接受（模板差异只是去掉参数、环境变量、密钥引用、一条内联策略与一条语句），或由管理员在发布前与上线步骤第 2 步前生成变更集查看 | 主人接受（2026-12-25）。不生成变更集，偏离记在 design.md D17 |

#### SUGGESTION（4）

| # | 问题 | 处理结论 |
|---|---|---|
| S1 | 残留小项：`apps/api/tests/integration/test_account_removed.py:3` 仍写 `spec: account/spec.md`（该能力归档后下线）；`.gitleaks.toml:48-52` 注释提到已删除的认证桩与 `secrets.sh`；`@testing-library/user-event`（`apps/web/package.json:30`）已无使用方；`assert_templates.py` 不检查执行角色的 `ManagedPolicyArns` | 只报告，未改 |
| S2 | design.md 的 Open Questions 仍列着协议链接位置（D3）与 `site-deployment` Purpose 两项；后者 plan.md 已记主人批准，前者应由 G1 批准覆盖，归档前宜写明结论 | 只报告 |
| S3 | 被移除的「站点经 HTTPS 在公开域名提供服务」含「站点生成的重定向地址 MUST 使用这个公开域名」，替代需求「站点经 HTTPS 提供服务」没有这一句，Reason 只提到账号页场景。当前实测唯一的站内重定向（`/login/`）是相对地址，不受影响 | 只报告；将来加重定向前宜决定是否补回 |
| S4 | 上文 Scenario → 测试表把「明文请求被重定向」归给 `assert_templates.py` 与 e2e，这两处并不检查它。实际依据是 `deploy/tests/run.sh`（80 监听器不是 301 时 `infra` 停止）与发布后冒烟的 `http-redirect`（重定向由共用 ALB 完成） | 以本行为准 |

结论：没有 CRITICAL；2 条 WARNING 已由主人接受（2026-12-25，经 Orca 协调会话转达，item 61）。

G2 现状（2026-12-25，人工验收与审阅之后更新）：**通过**。线上验收不在其中，见 Human Acceptance 未勾的两组。

| G2 条件（sdd-standard §5） | 现状 |
|---|---|
| CRITICAL = 0，WARNING 均已处理或写明理由 | 满足 |
| Baseline Compliance 无未批准的偏离 | 满足：D11 随 G1 批准，W2 的偏离由主人接受（D17），基线改动（D12）已由维护人确认 |
| 关键功能完成人工验收 | 满足：「合并前（本地）」四项通过，见 Human Acceptance |
| 关键代码经过人工 review | 满足：主人审阅了 PR #4 的关键代码改动，见「人工 review 与基线确认」 |

## Baseline Compliance

核对对象：`7deb8ce`，2026-12-25。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch.md §2 绿灯 | 上表 `make check`、`make e2e` | 符合 |
| arch.md §3 分层与目录 | `features/` 已无内容；`SiteHeader.test.tsx` 守卫 components 不导入 features；`app/`、`components/` 里没有 `fetch(` | 符合 |
| arch.md §4 编码 | `make lint`、`make typecheck` 通过 | 符合 |
| arch.md §5 测试与可追溯 | 见 OpenSpec Verify；数据库测试连真实 PostgreSQL | 符合（S4 为归属记录问题） |
| arch.md §7 密钥与权限 | 模板断言：执行角色与 CI 角色无 `secretsmanager:` 动作，任务定义无 `Secrets`；CI `security` 通过 | 仓库内符合；线上权限与密钥要按上线步骤 2、3 才收回 |
| arch.md §7 隐私 | 新页面只有普通链接；浏览器实测无向站外请求 | 符合 |
| arch.md §8 发布与回滚 | `deploy.yml` 未改；旧镜像实测见上 | 符合（未做线上回滚演练） |
| arch.md §10 影响清单 | proposal.md Impact | 偏离：没有变更集（W2），主人接受（2026-12-25，design.md D17） |
| docs/baseline/design.md §2 令牌 | `no-hardcoded-values.test.ts` 通过；页脚样式只用令牌 | 符合 |
| docs/baseline/design.md §5 链接与页脚 | 页脚与 404 链接常驻下划线；页脚没有版权、订阅、回到顶部 | 部分实现，design.md 已写明（随 G1 批准） |
| docs/baseline/design.md §7 可访问性 | axe（首页、404，浅色与深色）、焦点环、24×24 用例通过 | 符合 |
| docs/baseline/design.md §8 响应式 | 320px 与 200% 字号实测无横向滚动 | 符合（只测 Chromium） |
| docs/baseline/design.md §9 文案 | 「账号」「用户协议」「隐私政策」「页面不存在」「回到首页」 | 符合 |
| docs/baseline/design.md §10 走查（动效、图片、表单） | 本次没有新增动效、图片、表单 | 不适用 |
| prod.md §8 AC-6 | 404 页状态码 404 且内容一致 | 符合；AC-1–AC-5 不适用（理由见 design.md） |
| sdd-standard §2 规模上限 | 4 个 capability | 偏离，design.md D11（随 G1 批准） |
| 基线改动本身（D12） | `arch.md` v1.3、`prod.md` §3 与代码一致 | 维护人确认通过（2026-12-25） |

## Human Acceptance

来源：主人在 Orca item 61 对「本地验收和改动审阅做完了吗?」回答「做完了，都通过」，由 Orca 协调会话转达；验证者据此记录，没有代做任何一项。回答覆盖「合并前（本地）」四项、PR #4 关键代码改动审阅、`arch.md` 与 `prod.md` 的基线改动；后两组清单不在其中。

验收人：主人（curry）
时间：2026-12-25
结论：「合并前（本地）」四项通过。「合并与批准发布前」两项有据可查、一项待主人确认；「发布后」尚未验收。

验收限制：主人的老账号要到「我的秘书」切换那天才搬到 curryxu.com，在那之前线上只能用新注册的账号验收。

### 人工 review 与基线确认

| 项目 | 对象 | 结论 |
|---|---|---|
| 关键代码人工 review | PR #4 的关键代码改动（代码与 `ab3e4cc` 相同） | 通过（主人，2026-12-25，item 61） |
| 基线改动确认（D12） | `docs/baseline/arch.md`、`docs/baseline/prod.md` | 通过（主人，2026-12-25，item 61） |

合并前（本地，`make dev` 后打开 http://localhost:3000 ）：

- [x] 首页页眉有「首页」「账号」，页脚有「用户协议」「隐私政策」；浅色与深色都看一遍，页脚位置认可（D3）。
- [x] 打开 `/no-such-page`：中文「页面不存在」，「回到首页」可用。
- [x] 打开 `/login`、`/account`、`/legal/terms`：都是这个 404 页。
- [x] 看 `docs/baseline/arch.md`、`prod.md` 的差异（D12）；确认实施中追加的 D14–D16（G1 之后的「Agent 自定」）。

合并与批准发布前：

- [x] curryxu-Login模块 已通知登录页上线；秘书侧尚未切换。
  - 依据（2026-12-26，由 Orca 协调会话转达 curryxu-Login模块 的通知）：登录页与登录服务 2026-12-26 10:11 上线（版本 `ce66e0b5`），线上检查 18 项通过，主人在 iPhone 上验收过注册、验证码、登录、退出、注销；秘书侧尚未切换；`blog.curryxu.com` 已在跳转名单里。记录者没有独立复核。
- [ ] 浏览器打开 `https://curryxu.com/account`、`/legal/terms`、`/legal/privacy` 都正常。
  - 待主人在浏览器确认。2026-12-26 从本机访问 `curryxu.com` 连接被重置，记录者没能检查。
- [x] 仓库改名已合并且 `ci-role.sh` 已重跑。
  - 依据：改名（PR #2）已在 `main`；`blog` 仓库的 deploy 运行 `51804567228`（2026-12-25，`main` 的 `df34b72`）成功，其中取 AWS 角色、发布、冒烟三步均通过。信任策略按仓库名整串匹配，能取到角色即说明 CI 角色已按新仓库名更新（由运行结果推断，没有读取线上 IAM）。

发布后（按 `deploy/README.md`「上线后手工验收清单」与「账号功能下线的上线步骤」）：

- [ ] 冒烟 6 项全部通过。
- [ ] 线上点「账号」与两个协议链接能打开；`/login` 是中文 404。
- [ ] 之后依次：收回权限、删密钥、通知秘书侧。
