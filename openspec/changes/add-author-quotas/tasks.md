# Tasks

## 1. 图片按账号限额
- [x] 1.1 用量按归属统计并按身份取上限（Req: 上传上限、图片页只显示自己的用量；Verify: 后端集成含并发）
- [x] 1.2 全站 5 GB 上限与提示文案（Req: 上传上限；Verify: 后端集成与 Vitest）

## 2. 草稿与发布上限
- [ ] 2.1 新建时限 100 篇草稿（Req: 草稿数量上限；Verify: 后端集成与 Vitest）
- [ ] 2.2 首次发布限每天 5 篇（Req: 每日发布上限；Verify: 后端集成含并发、Vitest）

## 3. 额度显示
- [ ] 3.1 提供额度接口并登记隔离用例（Req: 写作页显示我的额度；Verify: 后端集成、make api-contract）
- [ ] 3.2 写作页显示额度与八成提示（Req: 写作页显示我的额度；Verify: Vitest 与 e2e）
- [ ] 3.3 跑全量检查（Req: 上传上限；Verify: make check 与 make e2e 写入 verification.md）

## Workflow follow-up
- 部署后站长确认图片页用量与之前一致
