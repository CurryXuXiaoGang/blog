# Verification: update-write-entry-pages

## Implementation Evidence

时间：2027-01-02。代码检查时的提交：`78b27a24`（分支 feature/update-write-entry-pages，从 `2fc224da` 切出）。

### 提交

| 提交 | 内容 |
|---|---|
| `a6ed81ae`、`8f5cffd4` | docs(spec)：批准的规划 |
| `944bf3b7` | feat：分类页、排行榜的「写文章」 |
| `bea91e5d` | test：端到端；设计基线 §5 一行 |
| `30cbc1c5`、`e68615f1` | docs(spec)：勾任务、记录两页变大的理由 |
| `78b27a24` | test：换账号一步补断言；design 的 Test Strategy 更正 |

### 命令与结果（主会话自己跑的）

| 命令（在 apps/web，用 node_modules/.bin） | 结果 |
|---|---|
| `vitest run --maxWorkers=2`（`bea91e5d`，之后只改过端到端与文档） | 121 个文件、4410 个用例通过 |
| `tsc --noEmit`、`eslint .`、`prettier --check .`（`78b27a24`） | 退出 0 |
| `openspec validate update-write-entry-pages --strict`、`.sdd/scripts/check.sh` | 通过；78 项 0 失败 |
| `make check`、`make e2e` | **本机没有跑**，由 PR 的 CI 跑，待补 |

### 先失败的记录（子 Agent 执行；主会话核对过日志里的计数，日志不入库）

| 用例 | 结果 |
|---|---|
| 单测：首页、标签页、排行榜（写产品代码之前） | 12 败 203 过：找不到链接。首页新增的 2 条一开始就过（守住现状），后来作为重复删掉 |
| 端到端（改动前的构建） | 92 败 61 过。失败是分类页、排行榜找不到链接；其中 5 条是假接口缺数据，不是代码 |

### 端到端（对假接口，不是 compose）

主会话在 `78b27a24` 上跑：`write-entry.spec.ts` 整个文件，以及 `write-access.spec.ts`、`open-writing.spec.ts` 里匹配本次改动的用例，149 通过（1.9 分钟），退出 0。命令：`sh .superpowers/t4/measure.sh <三个文件> -g … --grep-invert 首页到开始写作`。假接口与脚本在 `.superpowers/` 下，不入库。

**由 PR 的 CI 跑，待补：**
- `open-writing.spec.ts` 的四条「首页到开始写作」（本次没改；假接口没有开始写作页的数据，本机没跑完）。
- 上述两个文件里没匹配到的其他用例。
- 全部端到端在真实环境上的结果：数据库、登录服务在本机都是假的。假接口的排行榜不按阅读量排序。

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 公开页面没有入口 | `write-access.spec.ts` 同名 |
| 登录后只有首页有一个入口 | `write-access.spec.ts` 同名 |
| 开启时只有首页一处 | `open-writing.spec.ts` 同名（没登录、已登录） |
| 带与不带登录 Cookie 的初始页面、图片页不收录 | 原有用例，未改 |
| 登录后从首页到写作页、没登录或问不到时不显示、登录状态变了以后回到首页、初始页面与登录 Cookie 无关 | `write-entry.spec.ts`，首页、分类页、排行榜三份 |
| 答复很慢、没有写作权限的账号 | `write-entry.spec.ts` 原有用例（首页） |
| 开启时没登录的人点写文章 | `open-writing.spec.ts`「开启时点写文章」 |
| 开启时问不到登录状态或关闭脚本、读不出开关时 | 原有单测（`WriteEntry.test.tsx`、`app/page.test.tsx`），本次未加端到端 |
| 分类页与排行榜 | `write-entry.spec.ts`、`open-writing.spec.ts` 的最热、第二页、没有文章 |
| 分类页与排行榜上看不到的人 | `write-entry.spec.ts`「没登录或问不到时不显示」 |
| 列表读不出来时 | `app/tags/page.test.tsx`、`app/ranking/page.test.tsx` |
| 其他页面照旧没有 | `write-access.spec.ts`、`open-writing.spec.ts`；`app/tags/page.test.tsx` |
| 出现时页面不动（首页与分类页、排行榜） | `write-entry.spec.ts`「出现时页面不动」「字号调大时下面不动」 |
| 没登录时没有空白 | `write-entry.spec.ts` 同名（首页） |
| 各种宽度下不挤（首页与分类页、排行榜） | `write-entry.spec.ts`、`open-writing.spec.ts`，含「项目管理」320px 英文 |
| 首页的写文章（链接样式） | `write-entry.spec.ts` 同名，三页深浅色 |
| 「链接可辨识」其余场景 | 原有用例，未改 |

缺口：最热、第二页、没有文章的分类只用中文界面查过；英文在三类页面的第一页查过。两个场景标题仍写「只有首页」，内容已是三类页面；为了和现有测试名对得上没有改名。

### 改过的现有用例

| 文件 | 用例 | 改了什么 |
|---|---|---|
| `write-access.spec.ts` | 公开页面没有入口 | 清单加排行榜（分类页原来就在），先给文章记阅读 |
| `write-access.spec.ts` | 登录后只有首页有一个入口 | 首页、分类页、排行榜各一个；加查搜索、作者、订阅为 0 |
| `open-writing.spec.ts` | 开启时只有首页一处 | 同上，并查一个不存在的排序地址 |
| `open-writing.spec.ts` | 各种宽度下不挤，没登录 | 扩到三类页面，首页用例名不变 |
| `write-entry.spec.ts` | 首页的几组用例 | 参数化到三类页面，首页断言不变；回到首页一条加换账号；样例文章加标签与阅读 |
| `app/ranking/page.test.tsx` | 只在首页：登录后的排行榜没有「写文章」 | 按 e5318 改为「有」 |

没有放宽别的用例。

### 首屏字节与缓存头（gzip，改前 `8f5cffd4` → 改后）

| 页面 | 改前 | 改后 |
|---|---|---|
| 首页 | 150427 | 150427 |
| 分类页（普通标签页同一路由，数字相同） | 150690 | 150892（+202） |
| 排行榜 | 150061 | 150268（+207） |
| 文章页（上限 153600） | 149222 | 149220 |
| 不存在的地址 | 146706 | 146706 |

脚本个数与 `cache-control`（`private, no-cache, no-store, max-age=0, must-revalidate`）都没变。

**多出来的是什么（对比两次构建的产物）**：三页各自只有一个脚本不同。分类页、排行榜改后的脚本多出两个模块：`WriteEntry` 组件（含 `writeEntry` 文字键）和它的样式名映射 `{write:"…_write"}`；改前没有。首页改前改后都带这两段，差别只是模块编号与样式名哈希。普通标签页与分类页是同一路由、同一批脚本，所以一起变大。接受的理由见 design D1（Agent 自定）：多的是按钮本身，没超上限。

### 截图（示例文章，开放写作开启、没登录，不入库）

分类页 390、1280 × 中英文，排行榜 390、1280 中文，首页 390、1280 中文对照。主会话逐张看过：标题行与首页一致，390 宽时按钮在标题行右端、搜索框在下一行，1280 宽时紧挨搜索框左侧；没有重叠、折行、裁切。排行榜的阅读数是 6、9、12（假接口不按阅读量排序）。

### 基线自检

| 条款 | 依据 |
|---|---|
| arch.md §3 分层 | `components/WriteEntry.tsx` 只引 `lib/`；`ListingLayout` 引 `components/` |
| arch.md §3 生成的客户端 | `lib/writing-open.ts` 用 `getOpenWriting` |
| arch.md §3 缓存头 | 见上表，未变 |
| design.md §5 链接 | 已改那一行，走 PR |
| design.md §7 | 端到端查 44×44、axe、无横向滚动 |
| AC-7 | 中英文端到端与单测 |
