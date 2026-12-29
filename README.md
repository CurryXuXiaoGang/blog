# curryxu

curry 的个人博客。

<!-- SDD:START（由 SDD 脚手架维护；修改走 PR） -->
## 开发流程（SDD）

本仓库用「OpenSpec 管规格 + Superpowers 管执行」的流程开发，两者都已内置在仓库里，clone 后不需要另外安装。

- 在仓库根目录运行 `claude` 即可开始（首次会询问是否信任该目录）。
- 本机需要 Node >= 22.20（用 nvm、fnm 或 volta 管理版本即可，包装器会自动找到合适的版本）。
- 操作手册：[docs/sdd/workflow.md](docs/sdd/workflow.md)
- 流程与产物格式标准：[docs/sdd/sdd-standard.md](docs/sdd/sdd-standard.md)
- 项目基线索引：[docs/baseline/README.md](docs/baseline/README.md)
- 环境自检：`.sdd/scripts/doctor.sh`
<!-- SDD:END -->

## 本地开发

前置工具要求见 [docs/baseline/arch.md §2「本地环境前置」](docs/baseline/arch.md)（Docker 运行时、Node 26、pnpm 12、uv、GNU Make ≥ 3.81）。用到 Node 或 pnpm 的 `make` 目标会先检查版本（要求取自 `.node-version` 与 `apps/web/package.json` 的 `packageManager`），不符就直接报错退出，不会拖到 `next build` 才失败。

**首次安装**

```
cd apps/api && uv sync
pnpm --dir apps/web install
```

**常用命令**

```
make dev        # 起 PostgreSQL + API（热更新）+ 前端热更新，Ctrl-C 一起退出
make check      # 全量检查（绿灯）：契约 + lint + typecheck + test + build
make e2e        # 端到端冒烟（Playwright）
make migrate    # 数据库迁移
make api-client # 重新生成前端接口客户端
```

**端口覆盖**（宿主机已占用默认端口时）

```
POSTGRES_PORT=5433 make dev   # API 仍在 8000，前端在 3000
```

**联调写作接口**（`/api/v1/admin/`）：本机另起登录服务（`http://localhost:5174`）后，这样启动，把占位符换成本地登录库里你那个账号的编号：

```
WEB_PORT=3001 AUTH_SERVICE_URL=http://localhost:5174 PUBLIC_SITE_URL=http://localhost:3001 AUTHOR_ACCOUNT_ID=<本地账号编号> make dev
```

浏览器里一律用 `localhost`（站点在 `http://localhost:3001`），不要混用 `127.0.0.1`，否则登录 Cookie 带不过来。本地账号同样要通过两步验证，否则写作接口返回 403。

**生成的文件**（不手改）：`apps/api/openapi.json`、`apps/web/src/lib/api-client/`；执行 `make api-client` 更新。

## 部署

站点 `blog.curryxu.com` 通过 GitHub Actions（OIDC）自动发布；合并到 `main` 即发布（改到网站代码或发布脚本时），没有人工审批。

首次部署（base 栈、CI 角色）和应急操作由 owner 在本机用管理员凭证执行。

图片上传上线时顺序固定，前两步由 owner 在合并**之前**从本改动分支运行：

1. `deploy/deploy.sh infra`（建图片桶与任务角色）
2. `deploy/deploy.sh ci-role`（允许 CI 把任务角色传给 ECS）
3. 合并 PR，自动发布

删掉 base 栈后图片桶会保留，重建前要先把它导入回栈。步骤见 [deploy/README.md「启用图片上传的上线步骤」与「图片桶」](deploy/README.md#启用图片上传的上线步骤)。

完整说明见 [deploy/README.md](deploy/README.md)，涵盖：前置条件、首次部署步骤、上线后手工验收、日常发布、回滚、费用估算与排错。
