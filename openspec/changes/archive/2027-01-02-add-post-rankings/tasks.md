# Tasks

## 0. 开工对齐

- [x] 0.1 确认前置已归档，MODIFIED 的「分类导航」以最新主规格为底（Req: 分类导航；Verify: `openspec validate add-post-rankings --strict` 与逐条 diff）

## 1. 排序

- [x] 1.1 用真正的语句在 200 位作者、5000 篇、10 万个赞上量三种排序的首页与末页，超过 100 毫秒就停下报告（Req: 列表接口的排序；Verify: 一次性测量，结果写进 verification.md）——已量：latest 末页超过 100 毫秒，已停下报告
- [x] 1.2 列表接口加 sort 与 sorts，重新生成客户端（Req: 列表接口的排序；Verify: 后端集成与 `make api-contract`）

## 2. 最热

- [x] 2.1 首页与分类页加页签和 sort=hot，含翻页、标题、canonical（Req: 最新与最热页签；Verify: Vitest 与端到端）——Vitest 已过；GitHub 上 `bd7fa173` 的 e2e 已过（800 passed，10 skipped）

## 3. 排行榜

- [x] 3.1 加 /ranking 与带名次的列表（Req: 排行榜；Verify: Vitest 与端到端）——Vitest 已过；GitHub 上 `bd7fa173` 的 e2e 已过（800 passed，10 skipped）
- [x] 3.2 导航按 sorts 显示「排行榜」（Req: 分类导航；Verify: Vitest）
- [x] 3.3 改设计基线两行，量文章页首屏脚本（Req: 排行榜；Verify: 阅读 diff，`post-quality.spec.ts` 不变大）——基线已改；首屏脚本在 GitHub 上 `bd7fa173` 量得 152088 字节，没有变大
