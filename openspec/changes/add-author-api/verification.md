# Verification: add-author-api

## Implementation Evidence

### 实施前核对

- plan Task 1 Step 1 由协调会话对照实际代码核对（合并提交 `83a59b1`）：两个前置 change 已归档；`post-content` 主规格存在，delta 要改的三条需求与场景名一致；content 五个模块、`Post`、`PostSlug`、`Settings.public_site_url`、`proxy.ts`、`listPosts` 存在；alembic head 为 0006；`app.yaml` 的 api 容器有 `Secrets`（`DB_PASSWORD`）；`release.sh`、`rollback.sh` 读 `base` 输出当栈参数；`base.yaml` 有 `ExecutionRole`。
- 唯一出入：实际签名是 `reading_minutes(body_markdown: str) -> int`（plan 写的参数名是 `markdown`）。
- 新隐私政策已于 2026-12-28 上线，原文为「看文章时，博客不读取它；打开写作后台或在那里操作时，博客会读取它，用来确认您是不是博客作者、是否通过了两步验证。博客不保存它。」design D16 引的字样不同、意思一样；规划不改。
- 基线自 `x-baseline-rev` f219c4f 起有变化（两个前置 change 带入：PostgreSQL 16、暂不引入 CloudFront、公开列表接口的 CORS 例外、发布与回滚说明、列表标题链接样式），与本 change 的 design 无冲突。

### 新增依赖

版本取自 `apps/api/uv.lock`，许可证取自安装后的包元数据（`License-Expression`，没有该字段时取 `License`）。

| 包 | 版本 | 许可证 | 说明 |
|---|---|---|---|
| PyJWT（`crypto`） | 2.15.1 | MIT | 新增，运行依赖 |
| cryptography | 51.0.1 | Apache-2.0 OR BSD-3-Clause | 新增，由 PyJWT 引入 |
| cffi | 2.1.1 | MIT-0 | 新增，由 cryptography 引入 |
| pycparser | 3.12 | BSD-3-Clause | 新增，由 cffi 引入 |
| httpx | 0.29.0 | BSD-3-Clause | 由开发依赖转运行依赖 |
| httpcore | 1.0.9 | BSD-3-Clause | 随 httpx 进入运行依赖 |
| certifi | 2026.11.20 | MPL-2.0 | 同上 |
| anyio | 4.16.0 | MIT | httpx 的依赖（原已随 FastAPI 使用） |
| idna | 3.22 | BSD-3-Clause | httpx 的依赖 |
| h11 | 0.16.0 | MIT | 原已随 uvicorn 使用 |
| typing-extensions | 4.16.0 | PSF-2.0 | 原已在运行依赖中 |
