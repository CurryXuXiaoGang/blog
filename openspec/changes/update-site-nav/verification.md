# Verification: update-site-nav

## Implementation Evidence

时间：2026-12-29。最终代码提交：494aa32（分支 feature/update-site-nav，基点 0c57e80）。实现按 plan.md 的 10 个 Task 用子代理完成，每个 Task 后单独评审，全部通过；整分支评审（新上下文，只读）结论 0 Critical、0 Important。

### 命令与结果

| 命令 | 提交 | 结果 |
|---|---|---|
| `make check`（契约、lint、类型、测试、构建、部署检查） | 494aa32 | 退出码 0；pytest 375 passed；vitest 43 个文件 827 passed |
| `make e2e`（全量） | 8c6db5d 的内容 | 314 passed、10 skipped（只在 SCREENSHOTS=1 时生成的截图用例），0 failed |
| `make e2e E2E_ARGS="e2e/tap-target.spec.ts"` | 494aa32 的内容 | 9 passed |

8c6db5d 与 494aa32 之间只改了 `e2e/tap-target.spec.ts` 的一行断言（见下）。

评审与取整要求的取舍：整分支评审要求页眉项间距精确比较（`toBe(32)`，改前旧用例是 `toBe(20)`），8c6db5d 照做；随后按派活方「CI 在 Linux 上跑、量位置的用例要留够误差」的要求改回 `toBeCloseTo(32, 0)`（误差 0.5px，提交 494aa32）。请 owner 认可。

### 先失败后通过

| Task | 提交 | 改前失败 |
|---|---|---|
| 1 站名与链接 | 538a2da | 单元 2 failed；`header` e2e 2 failed。「不向账号服务发请求」改前即通过，临时在页眉加一个指向假账号服务的图片，用例失败后还原 |
| 2 「下载」下拉 | ed63a09 | `SiteNav.test.tsx` 模块不存在（整个文件失败，没有逐条失败）；`header` e2e 3 failed |
| 3 尺寸与底色 | c8d6d0b | `site-shell`/`keyboard` 5 failed（高 58≠65、深色底 rgb(25,26,27) 等）。「在博客首页」「随页面滚走」改前即通过，临时加当前页样式与 sticky 后失败，再还原 |
| 4 手机菜单 | 67fe140 | 单元 12 failed；`header` e2e 8 failed |
| 5 关闭脚本与换行 | 2bb9738、b385b2b | 关闭脚本两个尺寸失败；根字号 48px 换行后首行右边缘差 25px。根字号 32px 的用例改前即通过：五项仍在一行，整个导航换行靠右由 Task 3 覆盖 |
| 6 点击范围 | 6e5a944 | 「菜单」按钮圆角处 4 个偏移点点不中。导航项已带点击范围类，临时去掉后 5 failed，再还原 |
| 7 离开提醒 | d9e5762 | 现有行为补证明（D11），无 RED。替代：协议判断改成只认同源，新单元用例失败；去掉点击监听，4 个新 e2e 用例全失败；均已还原 |
| 8 标题与标签 | 363dbf2 | 单元 3 failed；`post-listing` e2e 4 failed。「其他页面不变」与读取失败时的站名地址改前即通过，临时改坏默认标题与站名地址后失败；文章页与写作页的标题两行没有单独改坏过 |
| 9 「博客首页」字样 | 5e680ae | 单元 4 failed；e2e 4 failed |
| 10 设计基线 | da65c4d | 纯文档，无 RED |

中间状态的失败：Task 4 后跑过一次全量 e2e，10 failed（5 个在 `tap-target`，归 Task 6；5 个写作页用例数全页列表项时算进了页眉，b385b2b 限定到正文后通过）。

### Scenario → 测试

单元与组件在 `apps/web/src`，端到端在 `apps/web/e2e`。

| Requirement / Scenario | 测试 |
|---|---|
| 页眉站名：各页的站名链接 | `SiteHeader.test.tsx`；`header.spec.ts`「各页的站名链接指向 curryxu.com 主页」 |
| 页眉站名：读不到文章时 | `post-listing.spec.ts`「空状态与读取失败 / 文章数据读不到」 |
| 导航入口：宽屏顺序与地址 | `SiteHeader.test.tsx`；`header.spec.ts`「宽屏上导航依次为…靠右」 |
| 导航入口：点「博客」 | `header.spec.ts`「在文章页点「博客」回博客首页」 |
| 导航入口：已登录时名称不变 | `header.spec.ts`「已登录时仍写「账号」，不向账号服务发请求」 |
| 下载下拉：展开与收起；Esc、点别处、移开焦点 | `SiteNav.test.tsx`「下载」下拉；`header.spec.ts` 两个「下载」用例 |
| 版式：宽屏尺寸、滚动、在博客首页 | `site-shell.spec.ts`「页眉版式与主页一致__…」 |
| 版式：放大字号时换行 | `header.spec.ts`「放大字号」两个用例 |
| 手机菜单：顺序与分组、Esc 与点别处、不超宽、拉宽窗口 | `SiteNav.test.tsx` 手机菜单；`header.spec.ts`「手机页眉的菜单」 |
| 关闭脚本：手机宽度、宽屏 | `header.spec.ts`「关闭脚本」 |
| 外观跟随系统偏好、配色取值、键盘焦点可见、链接可辨识 | `site-shell.spec.ts`、`keyboard.spec.ts`、`post-listing.spec.ts` |
| 字号、字重与行高 | `site-shell.spec.ts`「字号、字重与行高__…」 |
| 页面正文与页眉对齐 | `layout.spec.ts` |
| 页眉链接的点击范围：手机宽度、外观不变 | `tap-target.spec.ts` |
| 不存在的地址 | `not-found.spec.ts` |
| 离开前确认：点页眉链接、已全部保存 | `write-backup.spec.ts`「离开前确认」 |
| 离开前确认：别的网站取消、手机菜单、确认离开 | `write-backup.spec.ts`「离开前确认：页眉的各个入口」；`leaveGuard.test.ts` |
| 首页标签标题：首页与分页、其他页面不变 | `post-listing.spec.ts`「首页的浏览器标签标题 / …」；`page.test.tsx` |
| 首页列表、版式、空状态与读取失败 | `post-listing.spec.ts`、`page.test.tsx` |

### 基线自检（对照 design.md 的 Baseline Compliance）

| 条款 | 依据 |
|---|---|
| design.md §2.1 令牌、§5 链接下划线 | `src/styles` 单元随 `make check` 通过；下划线豁免清单只增加 plan 写明的 `.dropdownLink`、`.sheetLink` |
| §2.4 对比度、§7 可访问性 | `header.spec.ts` 下拉与菜单展开时的 axe（浅、深）；`tap-target.spec.ts` |
| §4 圆角、§5 顶部导航 | 偏离见 D4、D15；基线「顶部导航」一行已改（da65c4d） |
| §8 响应式 | 320px 收起与展开、关闭脚本时无横向滚动的用例 |
| arch.md §3 分层 | `SiteHeader.test.tsx`「不导入 @/features」 |
| arch.md §4 服务端优先 | 关闭脚本的用例看到全部链接，说明链接由服务端渲染 |
| arch.md §6 首屏脚本 | 现有 `post-quality.spec.ts` 随全量 e2e 通过 |
| arch.md §7 隐私 | 页眉只用 `usePathname`；「不向账号服务发请求」用例 |

### 实施中发现、待 owner 决定

- `/?page=999`、`/?page=abc` 返回 404，但标签标题是「博客 · curryxu」（本地实测；改前是「curryxu」）。原因是首页的静态 `metadata` 对同一路由的 404 也生效。规格只说「首页（含分页）」用该标题、「其他页面」不变，没有点明超范围分页属于哪一类。本次未改。

### 还没验证

- 没有在 GitHub 的 Linux 环境跑过（本分支未推送）。根字号 48px 的换行用例需要 CI 有中文字体。
- 没有和线上 curryxu.com 实际页面逐像素对照，只对照 design.md 的数值表。
- 读写接口都不可用时，离开写作页后按后退看到现有的「文章读不出来 / 重试」页；本机备份仍在，但没有测过点「重试」后是否给出「恢复」。
