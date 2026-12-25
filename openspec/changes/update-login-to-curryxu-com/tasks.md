# Tasks

## 1. 账号与协议入口
- [x] 1.1 页眉「账号」改为指向 curryxu.com 的链接（Req: 页眉账号入口指向 curryxu.com；Verify: Vitest 与 Playwright 断言 href）
- [x] 1.2 新增页脚与两个协议链接（Req: 页脚提供协议链接；Verify: Vitest 断言 href，Playwright 查 320px、键盘焦点与 axe）
- [x] 1.3 新增中文 404 页（Req: 不存在的地址显示中文说明页、页面正文与页眉对齐；Verify: Playwright 查状态码、标题、对齐与 axe）

## 2. 删除认证代码
- [x] 2.1 删除认证页面、`features/account`、`lib/{auth-api,session,security,config}`、`proxy.ts`、`server-logger` 与只被它们使用的组件及单测（Req: 旧账号地址不存在；Verify: Playwright 断言六个地址 404 且无 Location）
- [x] 2.2 删除认证桩与相关 e2e，精简其余 e2e 与 `playwright.config.ts`（Req: 公开页面不依赖登录状态；Verify: `make e2e` 通过，含带 Cookie 请求用例）
- [x] 2.3 移除 `sanitize-html` 依赖并更新锁文件（Req: 旧账号地址不存在；Verify: `make check` 中 lint、typecheck、build 通过）
- [x] 2.4 改镜像检查为不带认证配置启动，去掉密钥相关项（Req: 站点提供自足的健康检查；Verify: `bash scripts/check-web-image.sh` 通过）

## 3. 部署配置与冒烟
- [x] 3.1 先改脚本测试与模板断言并见红（Req: 发布后自动冒烟检查；Verify: `bash deploy/tests/run.sh` 按预期失败）
- [x] 3.2 删除 `app.yaml` 的认证与代理参数、环境变量、密钥，删 `secrets.sh`，改 `release.sh`、`rollback.sh`、`deploy.sh`、`lib/common.sh`（Req: 站点经 HTTPS 提供服务；Verify: `make deploy-check` 通过）
- [x] 3.3 收回 `base.yaml` 与 `ci.yaml` 的密钥权限（Req: 站点经 HTTPS 提供服务；Verify: cfn-lint 与模板断言通过，只核对不部署）
- [x] 3.4 把冒烟检查改为 6 项（Req: 发布后自动冒烟检查；Verify: `bash deploy/tests/run.sh` 全部通过）

## 4. 文档与基线
- [x] 4.1 更新 `deploy/README.md`，含上线前置、手动步骤与回滚限制（Req: 发布后自动冒烟检查；Verify: `git grep -nE 'AUTH_API|secrets\.sh' -- deploy/README.md` 无结果）
- [ ] 4.2 按 design.md D12 更新 `arch.md`、`prod.md`（Req: 博客后端不提供账号接口；Verify: `git grep -nE 'auth-api|auth-service-key' -- docs/baseline` 无结果，维护人评审）

## Workflow follow-up
- 按 design.md 的 Migration Plan 审批发布、收回权限、删除密钥、通知秘书侧。
- 发布后在能访问两个域名的网络上点一遍账号与协议链接。
