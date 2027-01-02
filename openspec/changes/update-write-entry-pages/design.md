## Context

首页在自己的页面文件里读开关，把按钮作为 `action` 传给公共标题行 `ListingLayout`。分类页与排行榜也用它，只是没传。普通标签页不用这个标题行，本次不放（协调者 2027-01-02），`TagPosts` 不改。

## Goals / Non-Goals

目标见 proposal.md。不改按钮本身的样子与行为，不改后端接口。

## Decisions

- **D1 按钮组件从 `features/post-authoring/` 原样挪到 `components/`** —— 备选：经 `post-authoring/index.ts` 导出（该入口带着编辑器等客户端模块，有进列表页首屏的风险）；另开一个子目录 `index.ts`（绕开基线的意图）；继续深层导入（违反 arch.md §3）。理由：它只依赖 `lib/`，本来就是通用界面件；features 引 components 合规。来源：Agent 自定。依据：arch.md §3。首屏字节改前改后作证：分类页 +202、排行榜 +207（gzip），接受——多出来的就是这两页新显示的按钮组件与样式名，首页、文章页没有变大，离 153600 仍有两千多字节（普通标签页与分类页同一路由，一起变大）。来源：Agent 自定。
- **D2 按钮只在 `ListingLayout` 里画，去掉 `action`，改为必填 `writingOpen: boolean`** —— 备选：各页自己传 `action`。理由：以后谁用这个标题行忘了读开关，编译不过，而不是悄悄只给登录的人看。来源：协调者 2027-01-02。依据：arch.md §4。
- **D3 `writingIsOpen(page)` 提到 `lib/writing-open.ts`** —— 备选：各页复制一份。理由：同一判断一处；日志带页名（分类页记 `tags`），404 不记（`logReadFailure` 已如此）。来源：Agent 自定。依据：arch.md §3。
- **D4 开关与列表并行读；只有首页、分类页、排行榜读** —— 备选：串行。理由：不加页面时延；不多打无用请求。地址最后是 404 时这次读取白做，与首页相同。来源：Agent 自定。依据：arch.md §8。
- **D5 页面能打开就有按钮，含没有文章、列表读不出来时；404 页没有** —— 备选：列表读不出来时不放。理由：首页读不出来时就有。来源：Agent 自定。
- **D6 普通标签页不放** —— 备选：放。理由：主人这次答的只有分类和排行榜。来源：协调者 2027-01-02。

- **D7 「链接可辨识」用 MODIFIED，正文只删「首页的」三字，场景「首页的写文章」扩到分类页与排行榜** —— 备选：另加一条 ADDED 需求。理由：同一件事只写一处；删字后正文仍在 500 字内。来源：Agent 自定。依据：schema 的 specs 规则。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch.md §3 features 只经 index.ts、components 不导入 features | D1：按钮进 components/，只依赖 lib/ | 否 |
| arch.md §3 后端调用经生成的客户端 | D3：仍用 `getOpenWriting` | 否 |
| arch.md §3 公开 GET 缓存头 | 页面缓存头改前改后比对 | 否 |
| arch.md 全量测试与类型检查 | 本机跑相关 Vitest、tsc、eslint；全量与 e2e 由 PR 的 CI 跑 | 否 |
| design.md §5 链接 | 该行「只加这一处」按 e5318 改为列表页 | 否（本 change 修改基线，走 PR） |
| design.md §7 可点区域、对比度、无横向滚动 | 同首页按钮；320/390/1280 深浅色测 | 否 |
| AC-7 界面文字中英文 | 沿用 `writeEntry` 文字；中英各有场景 | 否 |
| AC-1、AC-3 至 AC-6 | 不适用：不新增内容展示、长任务、成本、个人数据 | 否 |
| AC-2 登录 | 沿用首页规则，见 delta 场景 | 否 |

## Risks / Trade-offs

- [PR 75 的「喜欢」页仍传 `action` 并从旧路径引组件] → 合并时 `tsc` 报缺 `writingOpen` 与旧路径；要改的几行交协调者。
- [开放写作关闭时每个列表页多一次 404 请求] → 与首页相同，并行读，超时 3 秒。
- [别的 PR 也可能改「链接可辨识」] → 合并时以最新主规格重写本 delta。
- [端到端不在本机用 compose 跑] → 用构建产物加假接口跑相关文件，完整一套由 CI 跑。

## Migration Plan

无接口、数据、地址变化；回滚即撤销本次提交。

## Test Strategy

- 组件/页面单测（Vitest）：首页、分类页、排行榜在开关开与关两种下按钮有无与指向；读不出开关；普通标签页与 `/tags` 没有按钮、不读开关；中英文。
- E2E（Playwright）：`write-entry.spec.ts` 把页面参数化（关着：谁看得到、后退恢复与换账号、不跳、版式、HTML 与 Cookie 无关、链接样式）；`open-writing.spec.ts` 已有的开启组补这几页；`write-access.spec.ts` 更新「只有首页」两处。
- 首屏字节：首页、分类页、排行榜、文章页改前改后，首页与文章页不得变大，变大则停下上报；分类页与排行榜的增量按 D1 接受。
