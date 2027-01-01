# Tasks

## 1. 打开阅读量

- [x] 1.1 改模板断言，再在应用栈模板里打开开关（Req: 线上站点打开阅读量；Verify: `assert_templates.py` 先失败后通过，`make deploy-check` 通过）
- [x] 1.2 更新 `deploy/README.md`「阅读量开关」与 `docs/baseline/prod.md`（Req: 线上站点打开阅读量；Verify: 对照脚本复读；`openspec validate --strict`）

## 2. 打开后的核对

- [x] 2.1 按线上状态（阅读量开、点赞收藏关）中英文、手机与电脑截图文章页、首页、/me 并查看，含短文章长目录桌面页与布局偏移（Req: 线上站点打开阅读量；Verify: 截图与测量值；归档时部分完成，缺项见 verification.md「页面核对」）
- [x] 2.2 跑相关端到端与体积门禁（Req: 线上站点打开阅读量；Verify: 命令输出与 GitHub 检查）

## Workflow follow-up

- 补仅阅读量状态的截图与布局偏移测量（见 verification.md「页面核对」）。
- 合并发布后由协调者安排：两个不同网络各读一次确认阅读量加 2。
