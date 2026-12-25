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
