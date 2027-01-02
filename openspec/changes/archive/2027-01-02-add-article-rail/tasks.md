# Tasks

## 0. 开工对齐

- [x] 0.1 确认 `update-reaction-requests` 与 `add-list-details` 的代码已合进本分支；MODIFIED 与 REMOVED 以最新主规格为底（Req: 文章页互动栏；Verify: `openspec validate add-article-rail --strict` 与逐条 diff）

## 1. 数字随页面到

- [x] 1.1 详情接口加 views 与 likes，读失败给 null，重新生成客户端（Req: 公开文章详情接口、文章页显示阅读量；Verify: 后端集成与 `make api-contract`）
- [x] 1.2 标题下显示阅读量，计数不再先发读取请求（Req: 文章页显示阅读量、文章页标题区；Verify: Vitest 与 `post-views.spec.ts`）

## 2. 互动栏

- [x] 2.1 画好外壳与卡片版面，宽屏在左、窄屏在底（Req: 文章页互动栏、文章页版面；Verify: 端到端量位置）
- [x] 2.2 按钮的逻辑与提示后下载，提示浮在旁边（Req: 文章页互动栏；Verify: Vitest 与 `post-reactions.spec.ts`）
- [x] 2.3 加分享（Req: 分享文章；Verify: Vitest 与端到端）

## 3. 收尾

- [x] 3.1 量首屏脚本，不得大于 152210 字节（Req: 文章页互动栏；Verify: `post-quality.spec.ts` 输出）；本机量得 152136；合入 PR 52 与 main 后 GitHub 在 `32db5f9c` 上量得 152978，协调者定合并后以上限 153600 为准
- [x] 3.2 改设计基线两处，核对写作预览没有走样（Req: 文章页版面；Verify: 阅读 diff，`write-preview.spec.ts`）；GitHub 在 211aabb5 上 `write-preview.spec.ts` 通过，`post-images.spec.ts` 查出预览的目录链接小于 44×44；已改样式，本机用构建好的网站加假接口在 320、375、1280 量得 48×48，GitHub 在 `32db5f9c` 上端到端全部通过
