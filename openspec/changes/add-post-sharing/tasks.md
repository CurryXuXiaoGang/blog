# Tasks

## 1. 先证明两个前提

- [x] 1.1 打开 `htmlLimitedBots`，证明自定义 User-Agent 拿到的 metadata 在 head 且 404、503 状态不变（Req: 元信息直接在页头；Verify: e2e 与 next-config 单测）
- [x] 1.2 做出两个 XML 端点的外壳（缓存、HEAD、限流）和 rewrite，证明经站点后 ETag、304、HEAD、429 保留（Req: 站点地图的缓存与限流、订阅源的缓存与限流；Verify: pytest 集成与 e2e）

## 2. 站点地图与订阅源

- [x] 2.1 生成站点地图内容（Req: 站点地图；Verify: pytest 集成覆盖发布状态、改 slug、空、读取失败）
- [x] 2.2 生成订阅源内容（Req: 订阅源内容、条目语言、订阅源只含已发布内容、订阅源始终合法；Verify: pytest 单元与集成，再跑 `make api-client`）

## 3. 页面元信息与分享

- [x] 3.1 加公共 metadata 帮助函数，给各页补简介、canonical、收录声明与发现链接（Req: 页面标题与简介、规范地址与收录、订阅发现与页脚链接；Verify: Vitest）
- [x] 3.2 补分享卡片字段与默认图，让镜像拷 `public/`（Req: 分享卡片字段、分享图的选择；Verify: Vitest 与 `bash deploy/tests/run.sh`）
- [x] 3.3 按规则选文章分享图（Req: 分享图的选择；Verify: Vitest 覆盖格式与边界尺寸）
- [x] 3.4 在文章页输出 JSON-LD（Req: 文章结构化数据；Verify: Vitest）

## 4. 爬虫规则与页脚

- [x] 4.1 加 `public/robots.txt`（Req: 爬虫规则文件；Verify: e2e）
- [x] 4.2 页脚加「订阅」中英链接并更新现有页脚断言（Req: 订阅发现与页脚链接、页脚链接的点击范围；Verify: Vitest 与 e2e）
- [x] 4.3 加中英订阅说明页 /subscribe 与复制按钮（Req: 订阅说明页、页面标题与简介、规范地址与收录；Verify: Vitest 与 e2e 无脚本、320px、axe）

## 5. 整体验收

- [x] 5.1 端到端核对页头、发现链接、匿名取图与经站点的两个 XML（Req: 分享图的选择、订阅发现与页脚链接、站点地图、订阅源内容；Verify: `make e2e`）
- [x] 5.2 跑全量检查并记录证据（Req: 全部；Verify: `make check` 与 `make e2e` 输出写入 verification.md）（本机没有跑这两条：协调者改由 GitHub 在 PR 上跑，结果以 GitHub 为准，本会话没有看到；本机跑过的见 verification.md）

## Workflow follow-up

- 部署后用订阅阅读器打开 /feed.xml，并把一篇文章链接发到常用聊天软件看卡片
- 可选（owner）：Search Console 添加网址前缀资源、HTML 标记验证、提交 sitemap.xml（步骤见 design.md Migration Plan）
