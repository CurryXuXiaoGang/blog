# Tasks

## 0. 开工对齐

- [x] 0.1 确认第一步已归档；MODIFIED 的需求以最新主规格为底重写（site-shell「链接可辨识」若 PR 46 已归档要带上「写文章」例外）（Req: 链接可辨识；Verify: `openspec validate add-list-details --strict`，逐条 diff 主规格只有本 change 有意的改动）

## 1. 接口

- [x] 1.1 用实现好的查询在 5000 篇、10 万个赞上量一次第 1 页，超过 50 毫秒就停下报告（Req: 公开文章列表接口；Verify: 一次性测量，结果写进 verification.md）
- [x] 1.2 列表接口带上标签、阅读量、点赞数，开关关着给 null，重新生成客户端（Req: 公开文章列表接口；Verify: 后端集成与 `make api-contract`）

## 2. 列表每项

- [x] 2.1 加数字的短写法与读屏文字（Req: 列表每项的内容；Verify: Vitest）
- [x] 2.2 列表每项换成新内容，归档页保留日期（Req: 列表每项的内容、首页最新文章列表、链接可辨识、英文界面的文字；Verify: Vitest）
- [x] 2.3 端到端看版式与无障碍，改基线「文章卡片」「链接」两行（Req: 列表每项的内容、链接可辨识；Verify: `post-listing.spec.ts`、`authors.spec.ts`，文章页脚本体积不变大。这三项验证本机没跑，由 GitHub 跑）
