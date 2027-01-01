# Tasks

## 1. 搜索与相关文章
- [x] 1.1 搜索与相关接口带笔名，关闭时响应不变（Req: 搜索结果与相关文章署名；Verify: 后端集成）
- [x] 1.2 页面显示笔名链接（Req: 搜索结果与相关文章署名；Verify: Vitest）

## 2. 订阅源与站点地图
- [x] 2.1 订阅条目按开关用该文笔名（Req: 订阅源内容；Verify: 后端集成）
- [x] 2.2 开启时站点地图加作者主页（Req: 站点地图；Verify: 后端集成）

## 3. 页头
- [x] 3.1 JSON-LD 按开关取该文笔名与主页（Req: 文章结构化数据；Verify: 后端集成与 Vitest）
- [x] 3.2 补作者主页元信息的测试（Req: 作者主页的元信息；Verify: Vitest 与 e2e）
- [x] 3.3 跑全量检查与首屏脚本体积（Req: 站点地图；Verify: make check 与 make e2e 写入 verification.md）

## Workflow follow-up
- 打开开关并部署后用订阅阅读器看作者名（人工验收）
