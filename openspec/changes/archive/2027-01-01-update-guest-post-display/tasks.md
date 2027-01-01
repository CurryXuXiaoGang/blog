# Tasks

## 1. 署名
- [x] 1.1 订阅源不再把别人的条目写成站长或站点（Req: 订阅源内容；Verify: 后端集成，开关开关各一组）
- [x] 1.2 详情接口给出 guest 与 unsigned，结构化数据省略作者（Req: 公开文章详情接口、文章结构化数据；Verify: 后端集成与 Vitest）

## 2. 图片与链接
- [x] 2.1 别人文章里的外站图片改成链接（Req: 别人文章里的外部图片显示成链接、外部图片照常显示；Verify: Vitest 与 Playwright）
- [x] 2.2 外站链接加标记（Req: 别人文章里的链接标明来历；Verify: Vitest）

## 3. 收尾
- [x] 3.1 改写按作者连表的条件，结果不变（Req: 订阅源内容；Verify: 后端集成；改前改后的执行计划与耗时写入 verification.md）
- [x] 3.2 跑全量检查（Req: 文章结构化数据；Verify: 草稿 PR 上的 make check 与 make e2e；依据：`195357d3` 上 check、make-check、e2e、security 四项都通过）
