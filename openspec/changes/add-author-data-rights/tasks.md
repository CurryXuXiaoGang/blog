# Tasks

## 1. 导出
- [ ] 1.1 加导出接口、状态接口与次数限制（Req: 导出自己的内容；Verify: 后端集成解包核对）

## 2. 退出与注销
- [x] 2.1 加迁移：retired_handles 表与 media.object_removed_at（Req: 退出后只保留主页地址、删除全部内容；Verify: 迁移测试）
- [x] 2.2 实现删除全部内容与退出接口（Req: 删除全部内容、退出写作、站长的内容不受退出与注销影响；Verify: 后端集成含账号编号扫描与回滚）
- [x] 2.3 保留主页地址并停用资料表的 updated_at（Req: 退出后只保留主页地址；Verify: 后端集成）
- [x] 2.4 登记注销处理（Req: 账号注销后处理作者内容、站长的内容不受退出与注销影响；Verify: 后端集成经接收接口，含「把空归属也删了」的反证）
- [x] 2.5 实现保留并匿名（Req: 保留并匿名；Verify: 后端集成）
- [x] 2.6 让写请求与清理互斥（Req: 退出写作；Verify: 并发集成测试）
- [x] 2.7 定时移走图片原文件（Req: 删除全部内容；Verify: 后端集成）
- [x] 2.8 日志脱敏去掉数据库错误的 DETAIL（Req: 账号注销后处理作者内容；Verify: 后端单元）

## 3. 页面与收尾
- [x] 3.1 公开署名「已注销的作者」，含订阅源与结构化数据（Req: 匿名文章的署名、作者资料功能开关；Verify: 后端集成与 Vitest）
- [ ] 3.2 加导出或退出写作页与入口（Req: 退出写作、导出自己的内容；Verify: Vitest 与 e2e）
- [ ] 3.3 能力地图补 author-data，跑全量检查（Req: 导出自己的内容；Verify: make check 与 make e2e 写入 verification.md）
- [ ] 3.4 对照 V3.7 写出「存什么、公开什么、记什么日志、保存多久」交协调方（Req: 删除全部内容；Verify: verification.md 记录逐条结果）

## Workflow follow-up
- 部署后用测试账号走一次注销通知（第 6 批开门时一起做）
- 打开受邀作者前逐条核对 design.md「账号编号的发布与回滚」，报协调方并附提交号与部署记录
- 以后删除 `author_profiles.updated_at` 列
