# Tasks

## 1. 工作稿与身份

- [x] 1.1 核对两个前置 change 已合并归档，建工作稿表并回填（Req: 文章内容与状态、新建与读取文章；Verify: 真实 PostgreSQL 迁移测试与 `alembic check`）
- [x] 1.2 实现令牌校验、公钥缓存与两个配置项，加依赖（Req: 按登录服务约定校验访问令牌、身份服务不可用时拒绝；Verify: 单元测试用自签密钥与假公钥接口）
- [x] 1.3 实现写作接口守卫、不缓存与错误体字段（Req: 写作接口只对作者开放、作者配置缺失时一律拒绝、写请求只接受本站来源、写作接口的响应不被缓存；Verify: 集成测试）

## 2. 写作与保存

- [x] 2.1 实现新建（带编号、重复返回已有）、列表与读取（Req: 新建与读取文章、重复新建不产生重复草稿；Verify: 集成测试）
- [x] 2.2 实现保存、版本冲突与字段限制（Req: 保存只改工作稿、版本冲突不覆盖、字段限制与错误定位；Verify: 集成测试含并发保存）

## 3. 发布与下线

- [x] 3.1 实现发布与更新、地址变更和更新时间规则（Req: 发布与更新、地址变更在发布时生效、更新时间只随公开内容变化、文章别名唯一且不复用；Verify: 集成测试经公开接口断言）
- [x] 3.2 实现下线、放弃修改与删除草稿，更新接口契约与客户端（Req: 下线、放弃修改、删除草稿、草稿与下线文章永不对外；Verify: 集成测试、`make api-contract`）

## 4. 隐私与链路

- [x] 4.1 验证公开路径不读登录 Cookie，日志与数据库不含令牌和编号（Req: 只在写作接口读取登录 Cookie、登录凭据与账号编号不外泄；Verify: 集成测试）
- [x] 4.2 验证经站点转发的来源、Cookie、大请求体与带 Cookie 看页面（Req: 写请求只接受本站来源、只在写作接口读取登录 Cookie；Verify: `make e2e`）

## 5. 部署

- [x] 5.1 `infra.sh` 提示写入参数，`base` 栈授读权限与条件输出（Req: 作者配置缺失时一律拒绝、登录凭据与账号编号不外泄；Verify: 脚本测试、模板断言、cfn-lint）
- [x] 5.2 应用栈条件注入参数，`release.sh`、`rollback.sh` 传递（Req: 作者配置缺失时一律拒绝；Verify: 脚本测试覆盖有参数与无参数，`make deploy-check`）

## 6. 文档与基线

- [x] 6.1 更新 deploy/README.md：查编号步骤、手动步骤、参数注意事项，并把「发布要手动批准」的说法改成现状；README.md 的发布说明同改（Req: 作者配置缺失时一律拒绝；Verify: `make check`）
- [x] 6.2 回填 arch.md §1 密钥与配置行与 CI/CD 行、§7 账号与安全、§8 发布一条、两条遗留事项（Req: 按登录服务约定校验访问令牌；Verify: diff 只含这些位置，`make check`）

## Workflow follow-up

- **合并 PR 前 MUST 确认新隐私政策已上线**：打开 `https://curryxu.com/legal/privacy`，看到「打开写作后台或在那里操作时，博客会读取它」的说明；看不到就不合并（合并即触发发布）。归档收尾只开 PR，不本地合并
- **合并前**（PR 检查全过、G2 通过、看过线上隐私政策之后）：主人用管理员 AWS 登录，在本分支的 worktree 里运行 `deploy/deploy.sh infra` 并输入账号编号（`DEPLOY_ENV_FILE` 指向主检出的 `deploy/deploy.local.env`）；随后合并 PR，自动迁移并上线，不用再做别的。忘了先运行就合并：发布照常成功、写作接口全部拒绝，补运行 `infra` 再重跑一次 `deploy` 工作流
- 上线后：首页与文章页照常；`curl` 不带 Cookie 请求 `/api/v1/admin/posts` 得 401
- 上线后（两步验证已于 2026-12-28 上线，主人当天已开启）：主人从 `https://curryxu.com/login?mfa=1&next=https://blog.curryxu.com/` 登录，打开 `/api/v1/admin/posts` 得 200；403 `mfa_required` 就重新登录一次，403 `not_author` 说明编号写错了
- 主人查编号时确认：地址栏直接打开 `/api/auth/session` 能看到 `user.id`
