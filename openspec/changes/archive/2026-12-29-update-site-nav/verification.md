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

## OpenSpec Verify

时间：2026-12-29。核对的代码提交：2768156（分支 feature/update-site-nav，origin/main 为 80c5d04，落后 0）。新上下文：是（没有参与实施）。本节与下一节之后只有本文件的提交。

### 核对前按协调者决定做的两处改动

| 提交 | 内容 | 先失败 |
|---|---|---|
| 6451a52 | 返回 404 的分页地址不再用首页的标签标题；post-listing 增量补场景「打不开的分页地址」，design.md 补 D20 | 改前端到端用例在 /?page=999 读到「博客 · curryxu」；单元用例改前因 `generateMetadata` 不存在而失败 |
| 2768156 | 两个用例标题改为「回博客首页链接」；关闭脚本的用例加断言「下载」分组里是「我的秘书」 | 去掉分组的 `aria-labelledby` 后两个尺寸都失败 |

上一节「实施中发现、待 owner 决定」的超范围分页一项由 6451a52 处理。

### 结果

| 维度 | 结果 |
|---|---|
| 完整性 | tasks 11/11；增量里的需求都有实现 |
| 正确性 | ADDED 与 MODIFIED 场景都有测试；MODIFIED 各条与主规格逐行比对，只有预期改动 |
| 一致性 | 实现符合 design.md 的决定 |

CRITICAL 0、WARNING 0、SUGGESTION 6。密钥扫描未做（见「未验证」），因此不下「可以归档」的结论。

SUGGESTION（均未改）：

1. `apps/web/e2e/header.spec.ts:37`、`:380`：「页眉站名回到 curryxu 主页」「页眉导航入口与主页一致」「关闭脚本时页眉入口仍可用」的用例名不含完整的 Requirement 名，部分也不含 Scenario 名（arch.md §5）。对应关系见上面的 Scenario 表。
2. `openspec/changes/update-site-nav/design.md:96`：D8 的依据写 e2585；「先上线导航栏、两样随后做」是 owner 在 e2600 选的。
3. `openspec/specs/post-authoring/spec.md:691`、`:695`：主规格仍写「回首页链接」，页面文字是「回到博客首页」。只是叫法，行为一致。
4. `apps/web/src/components/SiteNav.tsx:20`：从文章页用键盘点「博客」后焦点落到 body（main 上留在链接上）；下一次 Tab 仍接着原位置走。
5. `apps/web/src/components/SiteHeader.module.css:48`：`.nav { display: block }` 没有作用。
6. 页眉以外有三处链接高 20 到 24px（文章正文链接、404 页返回链接、首页文章标题链接），小于移动端 44px 的设计取向；样式本分支没改。

### 命令与结果

| 命令 | 提交 | 结果 |
|---|---|---|
| `make check` | 2768156 | 退出码 0；pytest 375 passed；vitest 43 个文件 831 passed；镜像检查 13 项通过；部署脚本测试 123 通过 0 失败；actionlint 本机未装，脚本自行跳过 |
| `make e2e`（全量） | 2768156 | 退出码 0；315 passed、10 skipped（截图模式专用） |
| `make e2e`（改过页眉相关的 8 个文件，浏览器在 Playwright Linux 镜像里） | 2768156 | 123 passed |
| `openspec validate update-site-nav --strict` | 6451a52 前的工作区 | valid |

两项全量检查各跑一次，都一次通过。Linux 浏览器那一轮先失败过一次：本机镜像是 v1.66.1（Chromium 1260），项目锁的是 1.66.0（要 1259），123 条里 121 条连不上浏览器；在自己的容器里把 1259 链到 1260 后重跑通过。这一轮只有浏览器在 Linux（arm64），站点仍在 macOS 上跑。

### 实测（生产构建的站点镜像、真浏览器、本地测试数据）

| 项 | 结论 |
|---|---|
| 稿子不丢 | 通过。电脑与手机菜单各 6 个入口，写请求被拒与刚打完字两种情况，共 24 组：取消后内容不变；确认离开只问一次；回来都给出「恢复」且内容一致 |
| 断网后按后退 | 显示「文章读不出来 / 重试」；恢复网络点「重试」后给出「恢复」，内容找回（新文章与已保存文章都试）。main 上表现相同，是原有行为 |
| 看文章不碰登录 | 通过。首页、文章页带与不带登录 Cookie，去掉脚本标签后内容相同、都不写 Cookie；浏览器只请求本站；`apps/web/src` 里没有读 cx_access 的代码 |
| 手机与无障碍 | 320/375/768/1280 × 浅深色，96 种页面状态无横向滚动、axe 无 serious/critical；页眉控件 44×44 都点得中；根字号 32px 无横向滚动；键盘能打开、走完、关上下拉和菜单 |
| 关闭脚本 | 四个宽度、浅深色、五个页面，6 个入口都可见可点，没有按钮，无横向滚动 |
| 与主页一致 | 见下 |
| 上线影响 | `deploy/`、`apps/api`、工作流、依赖清单与锁文件相对 origin/main 无改动；无迁移、环境变量、权限变化。文章页首屏脚本 gzip 141878 字节，main 140569，多 1309。冒烟脚本对本地新镜像 7 项过 6 项，`http-redirect` 依赖负载均衡，本机不能验。main 的站点镜像对同一套数据库与接口能正常运行，换回旧镜像即可退回 |

与主页的对照：读主页仓库 main（a77d972，`apps/home` 的页眉与设计时的 301bfce 相比没有改动）。本机连不上 curryxu.com，改用主页的 `tokens.css`、`globals.css`、`Header.module.css` 加照 `Header.tsx` 写的静态结构渲染后逐项比较计算样式：入口、顺序、文字、尺寸、字号、颜色、下拉与菜单面板一致。地址对应一致。仍不同的地方：

- 没有「English」按钮，宽屏下导航各项因此靠右多 111px。
- 固定写「账号」，未登录时不换成「登录」。
- 「博客」是站内地址 `/`。
- 点下拉或菜单里的链接后面板收起（主页不主动收起）。
- 放大字号换行后每一行导航靠右（D16）。
- 页眉链接另有看不见的 44×44 点击范围扩展。
- 关闭脚本时入口直接排开（主页关掉脚本打不开）。
- 「菜单」按钮的计算字号与主页不同；按钮里没有文字，看不出来。

### 放宽过的检查

- `tap-target.spec.ts` 页眉项间距用 `toBeCloseTo(32, 0)`（误差 0.5px），旧用例是精确的 20px。`site-shell.spec.ts` 另有取整后精确等于 32 的断言。
- 写作页用例数列表项改为只数正文里的，断言内容不变。
- 下划线豁免清单增加 `.dropdownLink`、`.sheetLink`，属于设计基线 §5 允许的导航链接。
- 其余改动是名称、地址、尺寸随规格更新。点击范围用例的命中判断加上了 button，重叠判断取链接框与扩展区的较大者，没有变松。没有新增跳过用例或关闭规则。

### 先失败后通过的抽查

临时改坏实现，用例失败后 `git restore`：

| 改坏的地方 | 失败的用例 |
|---|---|
| 去掉离开提醒的点击监听 | e2e「离开前确认」5 条 |
| 去掉换页时的重置 | 单元「换页后收起」 |
| 关闭脚本样式失效 | e2e「关闭脚本」2 条 |
| 导航项间距改小 | e2e 版式 2 条 |
| 站名指回 / | 单元站名用例 |
| Esc 后不归还焦点 | 单元 2 条 |
| 菜单链接点了不收起 | 单元 4 条 |
| 标签标题不分打不开的地址 | 单元 4 条 |

### 未验证

- 密钥扫描：本机没有 gitleaks 命令，下载发布包被会话的权限检查拦下，没有改用别的办法。本地有现成的 `zricethezav/gitleaks:v8.30.1` 镜像，是否使用待定。另用 grep 查过 origin/main..HEAD 的新增内容：没有邮箱、常见格式的密钥、AWS 账号 ID、本机路径；作者与提交者邮箱全是 noreply。grep 不能代替全历史扫描。
- 没有和线上 curryxu.com 实际页面对照。
- 没有在 GitHub 的 x64 runner 上跑。
- 真手机（iOS Safari、安卓）没试：菜单开合、点击手感、从别的网站按返回时的页面状态、系统字体下的换行。
- 实施评审提过：有些端到端用例打开页面后立刻点按钮，CI 上可能偶发失败。本次几轮没有出现。

## Baseline Compliance

对照 docs/baseline/arch.md 与 docs/baseline/design.md，提交 2768156。

| 条款 | 结论 | 依据 |
|---|---|---|
| arch.md §3 分层 | 符合 | 页眉在 `components`，不引用 `features`（单元用例） |
| arch.md §4 编码与服务端优先 | 符合 | lint、类型检查通过；链接由服务端渲染 |
| arch.md §5 测试 | 基本符合 | 每个场景有测试；用例命名见 SUGGESTION 1 |
| arch.md §6 首屏脚本 ≤ 150 KB | 符合 | 141878 字节 |
| arch.md §7 隐私与依赖 | 符合 | 页眉不读 Cookie、不请求账号服务；无新依赖 |
| design.md §2 令牌与对比度 | 符合 | `src/styles` 单元通过；axe 无 serious/critical |
| design.md §3 字体 | 符合 | 系统字体、rem 字号 |
| design.md §4 圆角 | 偏离已记录 | 下拉面板用 `radius-lg`（D4） |
| design.md §5 链接与顶部导航 | 符合 | 悬停与聚焦出现下划线；基线「顶部导航」一行已改（D15） |
| design.md §6 状态 | 符合 | 离开确认、404 状态码与页面一致 |
| design.md §7 可访问性 | 符合 | 页眉 44×44、键盘、焦点环；页眉外见 SUGGESTION 6 |
| design.md §8 响应式 | 符合 | 320px 无横向滚动；下拉点按打开 |
| design.md §9 文案 | 符合 | 与主页中文文案一致 |

走查清单 §10：令牌、浅深色、下划线、键盘、非等宽标题、320px、放大字号、状态与状态码、文案、axe 均已核对；图片、表单控件、`prefers-reduced-motion` 本次没有相关改动。

## 复查后的处理

时间：2026-12-29。协调者认可复查结论：CRITICAL 0、WARNING 0。

- **密钥扫描**：复查时没做，原因是下载 gitleaks 发布包被会话的自动检查拦下。由协调者在推送前对最终提交补做，没扫过不推送。
- **SUGGESTION 2**：已改。design.md D8 的依据改为 e2600；proposal.md 里同样的一句一并改准。
- **其余 5 条**（SUGGESTION 1、3、4、5、6）：不改代码，记为留给 add-english-ui 的小项。

结论：可以归档。推送前仍须补做密钥扫描。

## 归档后检查

时间：2026-12-29。提交 61e211f（归档提交）。`make check` 跑一次，退出码 0：pytest 375 passed；vitest 43 个文件 831 passed；部署脚本测试 123 通过 0 失败；actionlint 本机未装，脚本自行跳过。之后只有本文件的这一节，代码与 2768156 相同，没有重跑 `make e2e`。
