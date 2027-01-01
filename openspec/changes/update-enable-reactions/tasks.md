# Tasks

## 1. 打开点赞收藏

- [x] 1.1 改模板断言，再在应用栈模板里打开开关（Req: 线上站点打开点赞收藏；Verify: 断言先失败后通过，`make deploy-check` 通过）
- [x] 1.2 更新部署手册、产品基线与 compose 注释（Req: 线上站点打开点赞收藏；Verify: 对照代码复读；`openspec validate --strict`）
- [x] 1.3 核对开关关闭时单独取消接口也 404 有测试（Req: 线上站点打开点赞收藏；Verify: 指出测试名，没有就补一条）

## 2. 打开后的核对

- [x] 2.1 开关全开，中英文、手机与电脑截图文章页、首页、/me 并查看（Req: 线上站点打开点赞收藏；Verify: 截图）
- [ ] 2.2 跑相关端到端与体积门禁（Req: 线上站点打开点赞收藏；Verify: 命令输出与 GitHub 检查）

## Workflow follow-up

- update-reaction-requests 上线后：合最新 `main`，按新接口改部署手册与 design 的 Test Strategy，重跑开关关闭的测试与端到端。
- curryxu主页 核对后，PR 转就绪、合并，再归档。
