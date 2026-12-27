# Tasks

## 1. 数据库版本与账号断言
- [x] 1.1 把本地与测试的 PostgreSQL 换成 16.16、compose 数据卷改名，并同步修改 arch.md §1 三处版本（Req: 博客数据库不保存账号数据；Verify: `make test` 通过，含空库升级到最新迁移）
- [x] 1.2 把两处断言改为只查没有账号接口与账号表（Req: 博客后端不提供账号接口、博客数据库不保存账号数据；Verify: pytest 集成与单元用例通过）

## 2. 后端连接线上数据库
- [x] 2.1 增加分项数据库配置、verify-full 与根证书包（Req: 后端只经校验证书的加密连接访问线上数据库；Verify: 单元与集成测试覆盖 URL 拼装、无 TLS 返回 503、报错不含密码；`docker build apps/api` 成功）

## 3. 站点转发
- [x] 3.1 增加 `/api/v1/*` 与 `/api/readyz` 转发，并让 `make dev`、`make e2e` 指向各自的后端端口（Req: 博客后端经站点域名访问；Verify: Vitest 与 `make e2e`）
- [x] 3.2 把站点基础镜像改为 Docker Hub 的 `node:26-slim`，并在镜像检查里加入双容器转发检查（Req: 博客后端经站点域名访问、数据库故障时站点仍可访问；Verify: `make deploy-check`，含基础镜像来源断言）

## 4. 基础设施
- [ ] 4.1 `base` 栈加入站规则、读密钥、后端仓库与日志组、输出，`infra.sh` 读共用栈三个值（Req: 后端只经校验证书的加密连接访问线上数据库；Verify: 模板断言、cfn-lint、脚本测试）
- [ ] 4.2 应用栈改为两个容器、1 GB，后端只监听回环、用 `/healthz` 自检并开启容器重启策略（Req: 发布时新版本通过健康检查才接收流量，失败时保持旧版本、站点任务只接受来自负载均衡的连接、后端进程退出后原地恢复；Verify: 模板断言）
- [ ] 4.3 CI 角色按 design D13 补权限（Req: 数据库迁移先于应用发布；Verify: 模板断言逐条核对动作、资源与条件）

## 5. 发布、回滚、冒烟
- [ ] 5.1 增加迁移栈模板，`release.sh` 先检查基础设施、构建两个镜像、迁移、再更新应用（Req: 数据库迁移先于应用发布、基础设施未就绪时发布不改动线上；Verify: 脚本测试覆盖成功、迁移失败、未启动、缺输出、构建失败）
- [ ] 5.2 `rollback.sh` 支持两个镜像与无后端的旧版本（Req: 可回滚到仓库中保留的任一版本；Verify: 脚本测试三个场景）
- [ ] 5.3 冒烟加 `api-readyz`（Req: 发布后自动冒烟检查；Verify: 脚本测试 7 项通过与 503 失败）
- [ ] 5.4 `deploy.yml` 触发路径、干净检查与镜像标签 dirty 判断算上后端（Req: 发布时新版本通过健康检查才接收流量，失败时保持旧版本；Verify: 工作流断言与脚本测试）

## 6. 文档
- [ ] 6.1 更新 deploy/README.md（上线步骤、回滚、费用、删除顺序、权限）与 arch.md §1、§8 的现状说明（Req: 可回滚到仓库中保留的任一版本；Verify: `make check`，README 用例通过）

## Workflow follow-up
- 合并后、批准发布前：主人在更新过的 main 上运行 `deploy/deploy.sh infra` 与 `deploy/deploy.sh ci-role`，再批准 `production`
- 上线后：冒烟 7 项、手机打开首页（本次上线页面与之前一致）与 `/api/readyz`、`nc` 验证 3000 与 8000 不可直连、`mysecretary.curryxu.com/health` 仍为 200
