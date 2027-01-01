# Tasks

## 1. 首页去掉介绍，左边放分类

- [ ] 1.1 加八个分类的固定名单与写法对照（Req: 分类页；Verify: Vitest 覆盖大小写、全角、空白与不是分类的名称）
- [ ] 1.2 做分类导航，含中英文名、图标、当前项与手机上滚到当前项（Req: 分类导航；Verify: Vitest）
- [ ] 1.3 首页换成新版式，删掉介绍、作者卡片与标题行的两个入口（Req: 首页最新文章列表、首页版式、空状态与读取失败、首页入口、英文界面的文字；Verify: 首页 Vitest 与 `post-listing`、`authors`、`footer`、`post-browsing` 四个端到端文件）

## 2. 分类页

- [ ] 2.1 八个分类的 /tags?name= 用同一版式，空的给 200，标题与 canonical 用固定写法（Req: 分类页、单个标签的文章、浏览页的语言与标题；Verify: 标签页 Vitest）
- [ ] 2.2 端到端走一遍：点分类、后退、翻页、320px、键盘、没有脚本、axe（Req: 分类导航、分类页、首页入口；Verify: `post-browsing.spec.ts`）

## 3. 基线与体积

- [ ] 3.1 更新两份基线各一行（Req: 分类导航；Verify: 阅读 diff）
- [ ] 3.2 量文章页首屏脚本，不得比改前大（Req: 分类导航；Verify: `post-quality.spec.ts` 的输出，改前改后各一次）

## Workflow follow-up

- 部署后在手机和电脑上各点一遍八个分类
