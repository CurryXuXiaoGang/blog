# Tasks

## 1. 资料与公开接口
- [x] 1.1 加资料表、站长行与模型（Req: 作者公开资料；Verify: 迁移测试，单一迁移头）
- [x] 1.2 提供作者列表与详情接口（Req: 作者公开资料、作者主页；Verify: 后端集成含账号编号扫描）
- [x] 1.3 给文章列表与详情加署名字段和按作者筛选（Req: 首页最新文章列表、作者主页；Verify: 后端集成、make api-contract）
- [x] 1.4 加默认关闭的功能开关与部署参数（Req: 作者资料功能开关；Verify: 后端集成、deploy 测试）

## 2. 读者页面
- [x] 2.1 列表项显示笔名链接（Req: 首页最新文章列表；Verify: Vitest）
- [x] 2.2 文章页显示署名与关于作者（Req: 文章页署名；Verify: Vitest）
- [x] 2.3 加作者主页与分页（Req: 作者主页；Verify: Vitest 与 e2e）
- [x] 2.4 首页作者卡片按人数切换（Req: 首页作者列表；Verify: Vitest 三个场景）

## 3. 作者维护资料
- [x] 3.1 提供资料读写接口与校验（Req: 维护自己的资料；Verify: 后端集成，含隔离登记表）
- [x] 3.2 加资料页（Req: 维护自己的资料；Verify: Vitest 与 e2e）
- [x] 3.3 编辑页写明署名与草稿可见范围（Req: 编辑页说明署名；Verify: Vitest）

## 4. 收尾
- [x] 4.1 能力地图补 author-profile，跑全量检查（Req: 作者公开资料；Verify: make check 与 make e2e 写入 verification.md）

## Workflow follow-up
- 部署后打开首页、任一文章与 /authors/curry/ 核对署名（开关打开后）
- 打开开关前（不在本次归档内，由打开的人做）：逐条核对 design.md「账号编号的发布与回滚」——清理处理已发布且旧任务换完、回滚下限已记、curryxu主页 已对照隐私政策确认；附提交号与部署记录报协调方
- 打开开关前：订阅源与文章页 JSON-LD 仍写 curry（design.md Risks）。`add-author-bylines` 上线前站长不得改笔名，否则与 seo-metadata 规格里 author 为作者名的要求不符
