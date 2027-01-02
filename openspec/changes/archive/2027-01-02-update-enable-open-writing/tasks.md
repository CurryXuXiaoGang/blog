# Tasks

## 1. 打开开关
- [x] 1.1 先改三处检查，看到失败，再改默认值（Req: 线上站点打开开放写作；Verify: `assert_templates.py` 与 `deploy/tests/run.sh` 先红后绿）
- [x] 1.2 部署手册写怎么关与关后的样子，产品基线与 compose 注释写线上状态（Req: 线上站点打开开放写作；Verify: 对照代码复读）
- [x] 1.3 逐条核对打开之前的清单，写试用步骤（Req: 线上站点打开开放写作；Verify: 按钮与提示的文字逐条对照代码）
- [x] 1.4 跑全量检查（Req: 线上站点打开开放写作；Verify: 草稿 PR 上的 make check 与 make e2e）

## Workflow follow-up
- PR 66 进 main 以后合一次最新 main，再看一次检查；清单里没完成的都做完、主人同意以后，再合并
- 发布成功后，主人在场马上照 `trial.md` 试一遍，再归档
