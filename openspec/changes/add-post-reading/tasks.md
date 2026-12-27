# Tasks

## 1. 文章内容与公开接口

- [x] 1.1 核对 main 已含 `add-backend-runtime`，建两张表、约束、触发器与模型（Req: 文章内容与状态、文章别名唯一且不复用、发布时间不可改；Verify: 真实 PostgreSQL 16 集成测试与 `alembic check`）
- [x] 1.2 实现列表接口（含完整链接与恒空的封面图地址）、缓存与按配置来源的跨站放行（Req: 公开文章列表接口、列表接口缓存与下线即时生效、列表接口跨站读取；Verify: 单元与接口集成测试）
- [x] 1.3 实现详情接口、阅读时长、上下篇与旧 slug 301，更新契约与客户端（Req: 公开文章详情接口、阅读时长、草稿与下线文章永不对外；Verify: 单元与集成测试、`make api-contract`）
- [x] 1.4 在应用模板的 api 容器写入允许来源，发布与回滚脚本不改（Req: 列表接口跨站读取；Verify: 模板断言与 `make deploy-check`）

## 2. 首页列表

- [x] 2.1 实现文章列表、分页、空状态与读取失败，建 e2e 插数据工具（Req: 首页最新文章列表、首页分页、空状态与读取失败、首页手机宽度与可访问性；Verify: Vitest 与 e2e）
- [x] 2.2 按样图实现两栏与单栏版式、作者卡片与列表卡片（Req: 首页版式；Verify: e2e 断言位置、对齐与卡片样式，现有 site-shell 用例仍通过）
- [x] 2.3 把列表里的文章标题改为正文字色、悬停与聚焦时才有下划线，并改 docs/baseline/design.md §5「文章卡片」一行（Req: 链接可辨识；Verify: e2e 浅深两色的静止、悬停、聚焦断言，分页链接仍带下划线；基线 diff 只含这一行）

## 3. 文章页

- [ ] 3.1 用 proxy 实现 301、404、503 与斜杠行为（Req: 文章地址与旧地址跳转、不存在与未公开的文章返回 404、文章读取失败；Verify: Vitest 与 e2e 状态码断言）
- [ ] 3.2 实现服务端 Markdown 渲染器与依赖（Req: Markdown 呈现、展示前消毒；Verify: Vitest）
- [ ] 3.3 实现文章页头部、高亮复制、目录与上下篇（Req: 文章页内容、代码高亮与复制、文章目录、上一篇与下一篇；Verify: Vitest 与 e2e）
- [ ] 3.4 验证 320px、双主题无障碍与脚本体积（Req: 文章页手机宽度、可访问性与脚本体积；Verify: e2e）

## 4. 交付

- [ ] 4.1 改 arch.md §1 CloudFront 行与 §7 CORS 行（Req: 列表接口跨站读取；Verify: diff 只含这两行，`make check` 通过）
- [ ] 4.2 镜像检查增加跳转地址不含内部主机名（Req: 文章地址与旧地址跳转；Verify: `scripts/check-web-image.sh` 全部通过）
- [ ] 4.3 用示例数据截首页与文章页的手机宽度图给主人看（Req: 文章页手机宽度、可访问性与脚本体积；Verify: 320px 与 375px 图已发给主人，主人回复记入 verification.md）

## Workflow follow-up

- 合并后主人照常批准 `production`，无其他手动步骤
- 上线后：手机打开首页应显示「还没有文章」；请求 `/api/v1/posts?page_size=3`，带 `Origin: https://curryxu.com` 核对放行头、ETag 与空的 `items`；curryxu 侧改动上线后手机打开 curryxu.com 确认区块按空列表显示；`/posts/nope/` 为 404
- 写作后台上线并发布第一篇后，在线验收文章页
