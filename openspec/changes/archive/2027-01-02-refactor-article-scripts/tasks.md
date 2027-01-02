# Tasks

## 1. 接口客户端晚下载

- [x] 1.1 改 `ViewCount.tsx` 为看满 5 秒时下载接口客户端，并补 Vitest（Req: 停留后计一次阅读；Verify: `vitest run src/features/post-views`，新用例先失败后通过，5 秒改 1 秒时「没有计数」的用例失败）
- [x] 1.2 补端到端：首屏不带、晚下载的文件没下到（Req: 停留后计一次阅读；Verify: 假接口上跑 post-views.spec.ts，改前「首屏不带」失败，改后通过）

## 2. 页面不变的守卫

- [x] 2.1 补端到端：关掉脚本看得到阅读量，点语言按钮阅读量立刻换（Req: 文章页显示阅读量；Verify: 假接口上两条用例通过）
- [x] 2.2 记录首屏字节改前改后与各项证据到 verification.md（Req: 文章页手机宽度、可访问性与脚本体积；Verify: `node .superpowers/slim/list.cjs` 的输出）
