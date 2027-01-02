# Tasks

## 0. 开工对齐

- [x] 0.1 确认 `add-article-rail` 的代码已合进本分支；MODIFIED 以最新主规格叠上它和前面几块的改动为底（Req: 作者卡片；Verify: `openspec validate add-article-sidebar --strict` 与逐条 diff）

## 1. 作者卡片

- [x] 1.1 单个作者的接口加阅读总数，重新生成客户端（Req: 作者的阅读总数、作者公开资料；Verify: 后端集成与 `make api-contract`）
- [x] 1.2 做作者卡片，代替「关于作者」，宽屏在右、窄屏在文章末尾（Req: 作者卡片、文章页署名；Verify: Vitest、`authors.spec.ts`）
- [x] 1.3 卡片里笔名与简介左对齐，改 `authors.spec.ts` 里量「关于作者」的用例（Req: 作者名字的对齐与点击范围；Verify: `authors.spec.ts`）
- [x] 1.4 笔名照样图：静止时不带下划线，卡片里用正文字色，标题下与日期同色（Req: 链接可辨识；Verify: `no-hardcoded-values.test.ts`、`article-sidebar.spec.ts`）

## 2. 目录

- [x] 2.1 宽屏目录留在屏幕上、能收起（Req: 文章目录；Verify: 端到端，含关闭脚本）
- [x] 2.2 标出正在读的一节（Req: 文章目录；Verify: Vitest 与端到端）
- [x] 2.3 右栏铺到页眉右端（Req: 文章页右栏的宽度；Verify: 端到端量四种宽度）
- [x] 2.4 目录的标题行留在框的最上面，不盖住当前项与键盘走到的项（Req: 文章目录；Verify: `followSections.test.ts`、`article-sidebar.spec.ts`）
- [x] 2.5 右栏排到正文之后，键盘次序与看到的一致（Req: 作者卡片；Verify: `Article.test.tsx`、`article-sidebar.spec.ts`）

## 3. 标题区

- [x] 3.1 标题下那一行照样图重排，标签到右边（Req: 文章页标题区、文章页的标签、英文界面的文字；Verify: Vitest 与 `post-reading.spec.ts`、`write-preview.spec.ts`）
- [x] 3.2 标签用首页列表那一份，手机上另起一行靠左（Req: 文章页标题区、文章页的标签、链接可辨识；Verify: `Article.test.tsx`、`article-sidebar.spec.ts`）

## 4. 收尾

- [x] 4.1 量首屏脚本并改设计基线（Req: 文章目录；Verify: `post-quality.spec.ts` 输出 ≤ 153600，阅读 diff）
