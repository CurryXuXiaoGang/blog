# Verification: add-write-pages

## Implementation Evidence

实施提交到 `cd8230b`；之后按协调者 2026-12-28 的决定补改，见「实施后补定」。这些决定都待 owner 确认。

### 实施前核对

- 生成客户端 8 个函数、`CreateInput.id` 必填、`AdminPost.readingMinutes`、`renderMarkdown` 与 `Article` 导出、渲染器无 `server-only`、`node:`、`process.env`：通过。
- `add-author-api`：开工时未归档；PR 8（`c9e89e1`）合并后在 Task 2 与 3 之间普通 merge `origin/main`，归档核对补做完成。合并只带来文档、spec 与 `.gitleaks.toml`，delta 与主 spec 无重名冲突，delta 未改；`openspec validate add-write-pages --strict` 通过。
- 基线在 `x-baseline-rev` 之后有改动（arch v1.4、design 链接行），来自已合并的 change，判断不需要重做规划。

### 新增依赖

无。接口、部署脚本、`proxy.ts` 未改。

### 提交（`c9e89e1` 之后）

- `5cf184c` docs(spec): propose add-write-pages
- `6bc1880` docs(spec): 按评审修订 add-write-pages 规划
- `046c393` docs(spec): approve add-write-pages
- `be94f33` docs(spec): 按写作接口的实际做法修订 add-write-pages
- `9279df5` Merge branch 'feature/add-author-api' into feature/add-write-pages
- `bb3b684` test: add fake login service for write pages
- `4cb0672` feat: add admin api session handling
- `1e2963f` test: name admin api tests after their requirements
- `1ee86f3` feat: add write list page
- `8a5ea21` docs(spec): mark the list page details as waiting for the owner
- `de15ef9` Merge branch 'main' into feature/add-write-pages
- `83b2ecb` feat: add post editor with autosave
- `a90bdf8` fix: keep edits and the address safe in the post editor
- `18695b4` feat: keep unsaved drafts locally
- `46f57b6` fix: keep another tab's backup of the same post
- `af21331` docs(spec): except button-styled links on the writing pages from underlines
- `b93f654` feat: title the writing pages and drop underlines from button links
- `e1747ca` feat: resolve edit conflicts
- `712d53b` fix: never save older content over a version changed elsewhere
- `7c4d95a` feat: publish from write page
- `7110c3e` feat: delete never-published drafts
- `5cb1140` fix: act only on what the author confirmed
- `b5ed1a5` feat: preview drafts in the browser
- `7b02c5e` feat: make write pages usable on phones
- `6c2f82b` test: tighten phone checks
- `7875bff` fix: keep br line breaks when copying code
- `cd8230b` fix: keep delete and publish outcomes right after lost replies
- `b9d6e42` docs(spec): record implementation evidence for add-write-pages
- `2918ed2` fix: show the offline status on the edit page
- `b18873c` fix: keep one backup per open page
- `054366b` fix: ask before discarding unsaved content
- `41f60b7` fix: wait for the choice in a conflict, refuse to save nothing
- `f98c587` feat: say what readers have after publishing
- `d1e01c6` fix: say the day of the last save unless it is today
- `cd31597` fix: enlarge the inputs on touch, take the caret margin from the tokens
- `6aec136` fix: keep the keyboard's place when its button goes away
- `ce1cfd9` test: cover the later decisions on the writing pages in the browser
- `788e110` docs(spec): record the coordinator's later decisions on the writing pages
- `4f4398b` fix: save an emptied post that may exist, name the conflict as the reason
- `6c9b650` fix: never take another tab's new post for this page's own
- `6dd4e78` docs(spec): let the author choose when a first version is not this page's

提交邮箱全部是 noreply。到 `6dd4e78` 为止，`Co-Authored-By` 行 15 个写 Claude Sonnet 5.6，25 个写 Claude Opus 5.6（用 Opus 的子代理按自己会话的署名写的）。

### 全量验证（实施到 `cd8230b` 时；补改后的结果见「实施后补定」）

| 命令 | 结果 |
|---|---|
| `make check` | 退出码 0：pytest 375；Vitest 38 文件 699；部署脚本 123 通过 0 失败 |
| `make e2e` | 退出码 0：253 通过，10 跳过（都是只在 `SCREENSHOTS=1` 时跑的截图用例） |

过程中 `make check` 失败过：Task 3 一次（lint：内部链接要用 `next/link`）；D23 一次（格式）；Task 7 一次（测试替身在 node 环境引用 `HTMLDialogElement`）；Task 8 两次（一次格式；一次负载约 10.8 时新用例 5 秒超时，原因判断为渲染器在用例里首次编译，改为文件加载时引入，超时上限未改）。

e2e 的意外失败：Task 4 一次（新用例期望文字写漏）；Task 5 一次没有定位（推测是关标签页时保存请求赶在断网解除后发出，改为先等「保存失败」再关页，之后 6 轮重复 54 项通过）；Task 9 截图轮一次（负载 76，列表顺序与保存先后不符，推测虚拟机时钟回拨，未证实）。`write-list`「三种状态」原来有同样的偶发可能，现在保存时间用 SQL 写定。

### 逐 Task 先失败后通过

| Task | 红 | 绿 |
|---|---|---|
| 1.1 假登录服务 | `make e2e E2E_ARGS="e2e/write-harness.spec.ts"`：旧服务 11 项全失败；实现后清理函数为空时 2 失败 | 全量 e2e 152 通过 4 跳过；`make check` 0 |
| 1.2 续期与归类 | Vitest：两个套件因模块不存在失败 | 41/41；`make check` 0 |
| 2.1、2.2 外壳与列表 | Vitest 5 文件失败；e2e 14 失败；两条防回归用例临时改坏后失败 | e2e 168 通过 4 跳过；Vitest 242 |
| D23 列表细节 | 标题 2 失败；下划线 e2e 两轮红；清单守卫临时改坏后失败 | e2e 19；Vitest 412 |
| 3.1 编辑与保存 | Vitest 36 与 34 失败；e2e 12/12 失败。评审修复：13 单测与 3 e2e 失败 | Vitest 329；e2e 15 |
| 3.2 备份 | Vitest 40 失败；e2e 7 失败。评审修复：5 失败 | Vitest 409；e2e 9（重复 6 轮 54） |
| 3.3 冲突 | Vitest 35 失败。e2e 的红是**实现之后**退回源码补跑的（4 失败），顺序不对。评审修复：5 失败 | Vitest 456；e2e 28 |
| 4.1–4.3 发布、下线、删除 | e2e 23 失败；Vitest 115 与 40 失败。评审修复：24 失败 | e2e 写作页 82；Vitest 645 |
| 5.1 预览 | Vitest 14 失败；e2e 7 失败 | e2e 119 通过 4 跳过；Vitest 659 |
| 5.2 复制换行 | Vitest 4 失败（复制得 `甲乙`） | 64/64；Vitest 676 |
| 6.1 手机 | Vitest 8 失败；e2e 10 失败；已通过的防回归用例靠改坏样式确认会失败 | e2e 全量 248 通过 10 跳过；收紧后写作页 119 |
| 整分支评审修复 | Vitest 18 失败 | 468/468；写作页 e2e 113 通过 6 跳过；Vitest 699 |

实现后才通过的防回归用例，都临时改坏实现确认过会失败。Task 3.3 有一次 e2e 命令前多了 `uptime;`，不是规定的单行写法。

#### 5.2 为什么改了三条已有期望值

「手写 pre br 1..3」三条的**复制**期望值各多一个开头换行（页面显示的期望值不变）：这些正文以 `<pre><br>` 开头，页面上本来就多一行，旧期望值记的是复制时丢换行的错误行为。换行只在给复制按钮取代码文字时计算，目录文字不变（补了用例，临时改坏后失败）。来源：协调者决定，2026-12-28，见待办 79。这不是 owner 批准。

### 实施后补定（协调者决定，2026-12-28，待 owner 确认）

内容见 design D32、D33。每条先写用例、看它因行为缺失而失败，再改。

| 项 | 红 | 绿 |
|---|---|---|
| 1 已下线标签 | Vitest 3 失败；e2e「下线」「服务器内部错误但其实已成功」失败 | Vitest 704；e2e 45 通过 6 跳过 |
| 2 每页一份备份 | e2e 两个标签页 4 失败（旧做法互相覆盖）；Vitest 98 失败（多数因新接口还不存在） | 功能目录 503；e2e 27 |
| 3 丢弃先确认 | Vitest 14 失败；e2e 见下 | 507 |
| 4、6、10 冲突停用、空白提示、冲突正文 | Vitest 8 失败；e2e 见下 | 544（含样式检查） |
| 5 发布成功提示 | Vitest 8 失败；e2e 见下 | 556 |
| 7 保存日期 | Vitest 3 失败，跨零点另 1 失败；e2e 见下 | 564 |
| 8 输入框 17px | e2e 见下（没有单元测试） | e2e 163 |
| 9 焦点 | Vitest 11 失败；e2e 见下 | 578 |
| 11 补齐断言 | 只缺断言的场景写完即通过；「默认地址」临时改坏默认值后失败 | e2e 163 |
| 12 列表顺序 | 只改测试数据，没有红 | e2e 163 |
| 13 8px 改令牌 | Vitest 1 失败（得到 `408px`） | 564 |

3–12 的 e2e 在第 3 项之前的代码上跑过一次：26 失败、248 通过、10 跳过，失败都因上述行为还没有；其后同样的用例全部通过。另外临时改坏实现 7 处（备份 4 处、焦点 3 处），每处都有用例失败。

因这些决定改过的已有断言：备份的键、数量与链接（决定 2，「没有新改动就不盖掉另一个标签页写的」现在要求两份都在）；三处丢弃多一步确认（3）；冲突正文改查文本框的值（10）；编辑页测试固定系统时间（7）；列表顺序的时间（12）。

| 命令 | 结果 |
|---|---|
| `make check`（`ce1cfd9`） | 退出码 0，一次通过：pytest 375；Vitest 40 文件 781；部署脚本测试全部通过 |
| `make e2e SCREENSHOTS=1 E2E_ARGS="e2e/write- e2e/post-reading"`（代码与 `ce1cfd9` 相同） | 退出码 0，一次通过：163 通过，0 失败，0 跳过 |

完整 `make e2e` 没有在补改后跑，留给 verify。`E2E_ARGS="write-"` 会匹配到 worktree 目录名而跑全部用例，所以写成 `e2e/write-`。

### 独立评审后的修改

来源：清空后保存与冲突原因两条是协调者决定，2026-12-28，待 owner 确认；版本 1 的规则是协调者决定，2026-12-29，待 owner 确认（design D34）。

| 项 | 红 | 绿 |
|---|---|---|
| 新建没收到回音后清空，点「保存草稿」 | Vitest 2 失败（没有发保存） | 556 |
| 先前有保存失败时，由「放弃修改」发现的冲突：按钮的原因 | Vitest 2 失败（说明的是先前那次失败） | 556 |
| 同一个新文章地址开在两个标签页 | Vitest 1 失败；e2e 1 失败（没有冲突界面，内容被盖掉） | Vitest 563；e2e 见下 |
| 肯定没建成的那份不算发过 | Vitest 1 失败 | 563 |
| 恢复没建过的备份进冲突 | Vitest 控制器 1、页面 1 失败 | 563 |
| 清空分支进冲突 | Vitest 1 失败 | 563 |
| 第一份到了没回音、第二份不同；连着两份都没回音 | 旧规则一律覆盖，所以在旧代码上就通过；临时改成只记最近一份、或都不记，分别 1 条、5 条失败 | 563 |

另存为新草稿没收到回音后清空：检查过，不另存空的，写了内容再点用同一个编号存上；补了用例，写完即通过。

`saveController.test.ts` 里写着旧规则的两条（新建时版本 1、恢复备份时版本 1）改了期望值：是规则改了，不是放宽。

| 命令 | 结果 |
|---|---|
| `make check`（`6dd4e78`） | 退出码 0，一次通过：pytest 375；Vitest 40 文件 795；部署脚本 123 通过 0 失败 |
| `make e2e SCREENSHOTS=1 E2E_ARGS="e2e/write- e2e/post-reading"`（`6dd4e78`） | 第一次 163 通过、1 失败（7.1 分钟；排队时负载约 295，运行中约 155 到 214）；没有改动，重跑 164 通过、0 失败，退出码 0（6.3 分钟，结束时负载约 31） |

第一次失败的是 `write-backup.spec.ts`「标签页被回收后恢复」：等不到「恢复」提示。失败时的页面显示「已保存」，标题就是没保存的那句，说明新建请求到了服务器，内容没丢，所以没有可恢复的。从代码推断：关掉标签页时页面会再存一次，而关页同时解除了测试里的断网，这次保存偶尔会送到；这段代码和测试的写法这一轮都没有改。没有复现过，测试也没有改，以后可能还会偶尔失败。

检查前 `git fetch origin`，`origin/main` 没有新提交，没有合并。

### 脚本体积

量于 `7b02c5e`，补改后没有重量。

量法：`make check` 产出的生产构建用 `next start` 启动；取页面 HTML 里全部带 `src` 的脚本（不含 `nomodule`），逐个下载后用 Node `gzipSync` 默认级别压缩再相加。预览的按需块是在浏览器里第一次点「预览」之后才请求的脚本，同样方法相加。

| 项 | gzip 字节 | KB（÷1024） | 文件数 |
|---|---|---|---|
| `/write` 首屏脚本 | 158,300 | 154.6 | 8 |
| `/write/edit` 首屏脚本 | 158,300 | 154.6 | 8 |
| 预览按需块 | 152,409 | 148.8 | 3 |

两页脚本相同。D9 的估计是预览块 100–150 KB、写作页比文章页多不超过约 30 KB：预览块接近上限；写作页比文章页（Task 8 量得 140,569 字节）多 17,731 字节，约 17.3 KB。文章页的 150 KB 预算不适用于写作页。

### 截图

本 worktree 的 `.superpowers/shots/`（不进仓库），84 张：320、375、1280，浅色与深色；补改后全部重出（最后一次在 `6dd4e78`），新增 `edit-offline`（已下线的编辑页）、`published`（发布成功）、`confirm-drop`（丢弃确认）。`t4/`、`t9/` 是过程中的旧图。与样图不一致：
1. 手机编辑页有页面标题（样图没有；基线要求每页一个 h1）。
2. 手机上旧内容提示在「编辑 / 预览」之下（样图在上；D12 要求切换在顶部）。
3. 手机的提示与确认框用电脑版完整文字（样图缩短）。
4. 手机预览显示「这是预览…」（样图省略，spec 要求）。
5. 手机列表时间写全（样图缩写，D23）。
6. 预览的语言标签在右侧、目录满 3 个标题才出现（与文章页一致）。
7. 页眉「账号」紧挨「首页」（现有页眉）。
8. 尺寸按令牌：按钮 48px、正文 15px。
9. 冲突界面、需要登录、恢复提示没有样图。

### 与计划不一致

- 多出的文件：`Dock.tsx`、`useWide.ts`、`PreviewPane.tsx` 等（见 D29、D30）。
- 截图存到 `.superpowers/shots/`，不是 `test-results/screenshots/`。
- `replaceState` 推迟一个微任务；本机备份在首次改动后 1 秒内写（计划写停止输入 1 秒）。
- 44×44 检查只覆盖 `main`，不含页眉页脚。
- 其余实现判断见 design.md D23–D33。

### 待 owner 确认

**协调者决定，2026-12-28，待 owner 确认**：上面「实施后补定」的 13 项（design D32、D33），以及照现状保留的以下各项。版本 1 的规则（design D34）是协调者决定，2026-12-29，同样待 owner 确认。

- D23 全部；恢复提示与列表小标题的文案；选择前显示服务器内容、保存不可用；断网提示照样图；超限才显示计数；新文章标题也是「编辑文章」；手机预览没有「保存」「发布」，电脑的「返回编辑」在最下面。
- 「内容已在别处改过」不被自动保存清掉；「没确认成功」在自动保存后仍留着；别处只改状态也进冲突界面；列表读不出时不显示备份；`alt=""` 不算缺失；其余确认框和失败文案；与样图不一致的 9 处。
- 页眉页脚链接不足 44px：这次不做，协调者另记。

**规划里没写、没有单独决定过的可见内容**
- 按编号打开时也核对身份；保存被拒后改回原样会清掉提示；上一次停在「没确认成功」、下一次第一下就身份失败时只写身份原因。
- 恢复提示不说明服务器版本是否更新；「本机备份不可用」的位置；预览返回后的滚动位置；操作条提示最多半屏；列表窄于 144px 时链接换行。

### 已知的小问题，没有处理

- 草稿已删除而本机有几份备份时，重新载入后显示的可能换成另一份。
- 还开着的页面补写回备份后，列表不会自己更新，要重新载入。
- 备份写不进去之后，存储空出来时不会自己再写，要等下一次改动或页面切换。
- 恢复一份备份而它原来的页面还开着时，列表里会有两项相同的内容。
- 同样的内容从别的设备发布时，这里也会显示「已发布」或「已更新」。
- 「另存为新草稿」成功后，以及点「保存」遇到冲突、按钮变成不可用后，焦点会丢。
- 「放弃修改」两次都没确认成功且其间别处改过时，停用按钮的说明指向不存在的元素（冲突面板照常可用）。
- e2e「标签页被回收后恢复」在负载很高时失败过一次（评审读代码判断是测试时序：关页时断网解除，保存请求发了出去；内容没丢）。同样写法的其他 4 处 `loseTab` 用例有同样可能。

### Scenario 覆盖

以读测试代码得出。原来部分覆盖的 10 项已补齐（两项是「已下线」的实现缺口，八项是缺断言）。

合计 104 个场景（原 87，新增 17）：完整 104，部分 0，无 0。

| Requirement | Scenario | tests | coverage |
|---|---|---|---|
| 写作页面静默续期 | 续期后继续保存 | `apps/web/src/lib/admin-api.test.ts`「静默续期_成功后重发一次」<br>`apps/web/e2e/write-access.spec.ts`「续期后继续读取：页面不跳转」<br>`apps/web/e2e/write-edit.spec.ts`「续期后继续保存」 | 完整 |
| 写作页面静默续期 | 续期后仍 401 | `apps/web/e2e/write-access.spec.ts`「续期后仍 401」<br>`apps/web/src/lib/admin-api.test.ts`「静默续期_仍401返回still_unauthenticated且只续期一次」<br>`apps/web/src/features/post-authoring/AuthNotice.test.tsx`「身份无法确认时可重试 / %s：重试按钮，没有登录链接」 | 完整 |
| 需要登录时给登录链接 | 未登录打开写作页 | `apps/web/e2e/write-access.spec.ts`「未登录打开写作页」<br>`apps/web/src/features/post-authoring/AuthNotice.test.tsx`「需要登录时给登录链接 / 链接带当前完整网址」 | 完整 |
| 需要登录时给登录链接 | 编辑途中会话失效 | `apps/web/e2e/write-backup.spec.ts`「编辑途中会话失效」 | 完整 |
| 未过两步验证时给链接 | 打开写作页 | `apps/web/e2e/write-access.spec.ts`「未登录打开写作页」<br>`apps/web/src/features/post-authoring/AuthNotice.test.tsx`「未过两步验证时给链接 / 说明与带 mfa=1 的链接」 | 完整 |
| 未过两步验证时给链接 | 关闭两步验证后 | `apps/web/e2e/write-edit.spec.ts`「编辑途中失去权限」<br>`apps/web/src/features/post-authoring/Editor.test.tsx`「身份不够时的页面 / 编辑途中失去权限：表单与输入仍在，按钮旁给出提示」<br>`apps/web/e2e/write-edit.spec.ts`「关闭两步验证后」 | 完整 |
| 身份无法确认时可重试 | 公钥取不到 | `apps/web/e2e/write-access.spec.ts`「公钥取不到」 | 完整 |
| 身份无法确认时可重试 | 续期接口出错 | `apps/web/e2e/write-access.spec.ts`「续期接口出错」<br>`apps/web/src/lib/admin-api.test.ts`「续期返回 %i 时不重发,归为 %s」<br>`apps/web/src/lib/admin-api.test.ts`「续期抛错归为 auth_unavailable」<br>`apps/web/src/lib/login.test.ts`「身份无法确认时可重试_续期%s」<br>`apps/web/src/features/post-authoring/saveController.test.ts`「保存状态与错误提示 / $kind：不自己重发，下一次改动或联网时重试」<br>`apps/web/src/features/post-authoring/AuthNotice.test.tsx`「身份无法确认时可重试 / %s：重试按钮，没有登录链接」<br>`apps/web/e2e/write-edit.spec.ts`「续期接口出错」 | 完整 |
| 写作页面的登录服务地址可配置 | 默认地址 | `apps/web/src/app/write/page.test.tsx`「写作页面的登录服务地址可配置 / 默认地址：没有配置时用 https://curryxu.com」<br>`apps/web/src/features/post-authoring/AuthNotice.test.tsx`「需要登录时给登录链接 / 链接带当前完整网址」<br>`apps/web/src/app/write/page.test.tsx`「写作页面的登录服务地址可配置 / 默认地址：没登录时「去登录」指向它」 | 完整 |
| 写作页面的登录服务地址可配置 | 本机联调地址 | `apps/web/e2e/write-access.spec.ts`「本机联调地址：续期请求与链接都指向配置的地址」<br>`apps/web/src/app/write/page.test.tsx`「写作页面的登录服务地址可配置 / 本机联调地址：按请求时的配置」 | 完整 |
| 写作页面外壳与收录 | 带与不带登录 Cookie 的初始页面 | `apps/web/e2e/write-access.spec.ts`「带与不带登录 Cookie 的初始页面」 | 完整 |
| 写作页面外壳与收录 | 公开页面没有入口 | `apps/web/e2e/write-access.spec.ts`「公开页面没有入口」 | 完整 |
| 写作页面不许被嵌入 | 两个写作页面带响应头 | `apps/web/e2e/write-access.spec.ts`「写作页面不许被嵌入_两个写作页面带响应头」 | 完整 |
| 写作页面不许被嵌入 | 其他页面不受影响 | `apps/web/e2e/write-access.spec.ts`「写作页面不许被嵌入_其他页面不受影响」 | 完整 |
| 文章管理列表 | 三种状态 | `apps/web/e2e/write-list.spec.ts`「三种状态」<br>`apps/web/src/features/post-authoring/PostTable.test.tsx`「文章管理列表 / 三种状态：按接口顺序显示状态、时间与编辑链接」 | 完整 |
| 文章管理列表 | 超过一页 | `apps/web/e2e/write-list.spec.ts`「超过一页」 | 完整 |
| 列表的空状态与读取失败 | 没有文章 | `apps/web/e2e/write-list.spec.ts`「没有文章」<br>`apps/web/src/features/post-authoring/PostTable.test.tsx`「列表的空状态与读取失败 / 没有文章」 | 完整 |
| 列表的空状态与读取失败 | 读取失败后重试 | `apps/web/e2e/write-list.spec.ts`「读取失败后重试」 | 完整 |
| 编辑页的新建与载入 | 首次保存前后刷新 | `apps/web/e2e/write-edit.spec.ts`「首次保存前后刷新」 | 完整 |
| 编辑页的新建与载入 | 什么都不填 | `apps/web/e2e/write-edit.spec.ts`「什么都不填」<br>`apps/web/src/features/post-authoring/saveController.test.ts`「编辑页的新建与载入 / 什么都不填：不创建草稿」 | 完整 |
| 编辑页的新建与载入 | 文章不存在 | `apps/web/e2e/write-edit.spec.ts`「文章不存在」 | 完整 |
| 新建重试不产生重复草稿 | 新建成功但响应丢失 | `apps/web/e2e/write-edit.spec.ts`「新建成功但响应丢失」 | 完整 |
| 新建重试不产生重复草稿 | 服务器上这篇已被改过 | `apps/web/src/features/post-authoring/saveController.test.ts`「新建重试_200版本大于1进冲突状态」<br>`apps/web/src/features/post-authoring/Editor.test.tsx`「服务器上这篇已被改过 / 重试新建时才知道：显示两份内容与两个选项」 | 完整 |
| 新建重试不产生重复草稿 | 同一个新文章地址开在两个标签页 | `apps/web/e2e/write-backup.spec.ts`「新建重试不产生重复草稿 / 另一个标签页先建成：进冲突，服务器内容不变」<br>`apps/web/src/features/post-authoring/saveController.test.ts`「新建重试_200版本1但不是本页发过的内容则进冲突」 | 完整 |
| 新建重试不产生重复草稿 | 连着两份都没有回音 | `apps/web/src/features/post-authoring/saveController.test.ts`「新建重试_连着两份都没回音，服务器上是「%s」：认得出来」 | 完整 |
| 新建重试不产生重复草稿 | 编号被占用 | `apps/web/src/features/post-authoring/saveController.test.ts`「新建重试_id_in_use换编号再建一次且回调onIdChange」<br>`apps/web/src/features/post-authoring/Editor.test.tsx`「编号被占用 / 地址栏与本机备份都改用新编号」 | 完整 |
| 新建重试不产生重复草稿 | 两个标签页同时写新文章 | `apps/web/e2e/write-backup.spec.ts`「两个标签页同时写新文章」 | 完整 |
| 按文章状态提供操作 | 已发布文章保存后读者看不到 | `apps/web/e2e/write-publish.spec.ts`「已发布文章保存后读者看不到」 | 完整 |
| 按文章状态提供操作 | 没有修改时 | `apps/web/e2e/write-publish.spec.ts`「没有修改时」 | 完整 |
| 删除草稿的入口与确认 | 确认删除 | `apps/web/e2e/write-delete.spec.ts`「取消，再确认删除」 | 完整 |
| 删除草稿的入口与确认 | 取消 | `apps/web/e2e/write-delete.spec.ts`「取消，再确认删除」 | 完整 |
| 删除草稿的入口与确认 | 发布过的文章 | `apps/web/e2e/write-delete.spec.ts`「发布过的文章」 | 完整 |
| 删除草稿的结果处理 | 有待发的自动保存时删除 | `apps/web/e2e/write-delete.spec.ts`「有待发的自动保存时删除」<br>`apps/web/src/features/post-authoring/Editor.test.tsx`「确认删除 / 删备份、不再问离开、回到列表，之后不写请求也不写备份」 | 完整 |
| 删除草稿的结果处理 | 版本过期 | `apps/web/e2e/write-delete.spec.ts`「版本过期」<br>`apps/web/src/features/post-authoring/saveController.test.ts`「版本过期 / 本机没有改动：只刷新，草稿仍在」<br>`apps/web/e2e/write-delete.spec.ts`「版本过期」（断言提示紧挨按钮） | 完整 |
| 删除草稿的结果处理 | 已在别处发布 | `apps/web/e2e/write-delete.spec.ts`「已在别处发布」<br>`apps/web/src/features/post-authoring/Actions.test.tsx`「删除草稿的结果处理 / %s：在按钮旁说明」 | 完整 |
| 删除草稿的结果处理 | 删除请求网络失败后重试 | `apps/web/e2e/write-delete.spec.ts`「删除请求网络失败后重试」 | 完整 |
| 正在编辑的草稿已被删除 | 另一台设备删掉后另存 | `apps/web/e2e/write-delete.spec.ts`「另一台设备删掉后另存」 | 完整 |
| 正在编辑的草稿已被删除 | 丢弃 | `apps/web/e2e/write-delete.spec.ts`「丢弃」<br>`apps/web/src/features/post-authoring/Editor.test.tsx`「丢弃 / 删掉本机备份，回到列表，不再问」 | 完整 |
| 正在编辑的草稿已被删除 | 关掉页面后再打开 | `apps/web/e2e/write-delete.spec.ts`「关掉页面后再打开」 | 完整 |
| 正在编辑的草稿已被删除 | 全空时另存 | `apps/web/src/features/post-authoring/Editor.test.tsx`「正在编辑的草稿已被删除 / 全空时点「另存为新草稿」：提示先写内容，不建草稿」 | 完整 |
| 自动保存与手动保存 | 停止输入后自动保存 | `apps/web/e2e/write-edit.spec.ts`「停止输入后自动保存」<br>`apps/web/src/features/post-authoring/saveController.test.ts`「自动保存_停止输入 3 秒后保存一次」 | 完整 |
| 自动保存与手动保存 | 保存途中继续输入 | `apps/web/e2e/write-edit.spec.ts`「保存途中继续输入」 | 完整 |
| 自动保存与手动保存 | 保存时间不是今天 | `apps/web/e2e/write-edit.spec.ts`「保存时间不是今天就带日期」<br>`apps/web/src/features/post-authoring/SaveStatus.test.tsx`「自动保存与手动保存 / 保存时间不是今天就带日期：%s」 | 完整 |
| 输入内容里存不进去的字符 | 粘贴两行标题 | `apps/web/e2e/write-edit.spec.ts`「输入内容里存不进去的字符_粘贴两行标题」 | 完整 |
| 输入内容里存不进去的字符 | 摘要框按回车 | `apps/web/e2e/write-edit.spec.ts`「输入内容里存不进去的字符_摘要框按回车」 | 完整 |
| 输入内容里存不进去的字符 | 正文保留换行与制表符 | `apps/web/e2e/write-edit.spec.ts`「输入内容里存不进去的字符_正文保留换行与制表符」 | 完整 |
| 保存状态与错误提示 | 断网时保存 | `apps/web/e2e/write-edit.spec.ts`「断网时保存」<br>`apps/web/e2e/write-quality.spec.ts`「保存状态与错误在两个按钮上方，两个按钮并排」 | 完整 |
| 保存状态与错误提示 | 字段不合格时发布 | `apps/web/e2e/write-publish.spec.ts`「字段不合格时发布」<br>`apps/web/src/features/post-authoring/Editor.test.tsx`「字段不合格时发布 / 同时标在输入框上，改过的不再标」<br>`apps/web/src/features/post-authoring/Actions.test.tsx`「字段不合格时发布 / 列出原因；改过的那一项不再列」<br>`apps/web/e2e/write-publish.spec.ts`「字段不合格时发布」（断言提示紧挨按钮） | 完整 |
| 保存状态与错误提示 | 空白文章点保存草稿 | `apps/web/e2e/write-edit.spec.ts`「空白文章点保存草稿」 | 完整 |
| 未保存内容的本机备份 | 标签页被回收后恢复 | `apps/web/e2e/write-backup.spec.ts`「标签页被回收后恢复」 | 完整 |
| 未保存内容的本机备份 | 恢复没建过的备份而服务器已有这篇 | `apps/web/src/features/post-authoring/Editor.test.tsx`「恢复没建过的备份而服务器已有这篇 / 显示两份内容与两个选项，不保存」<br>`apps/web/src/features/post-authoring/saveController.test.ts`「未保存内容的本机备份 / 备份时没建过而服务器是版本 1：进冲突，不保存」 | 完整 |
| 未保存内容的本机备份 | 保存成功后清除 | `apps/web/e2e/write-backup.spec.ts`「保存成功后清除」<br>`apps/web/src/features/post-authoring/Editor.test.tsx`「保存成功后清除 / 再次打开没有恢复提示」 | 完整 |
| 未保存内容的本机备份 | 本机存储不可用 | `apps/web/src/features/post-authoring/Editor.test.tsx`「本机存储不可用 / 写明「本机备份不可用」，编辑与保存照常」 | 完整 |
| 未保存内容的本机备份 | 两个标签页编辑同一篇 | `apps/web/e2e/write-backup.spec.ts`「两份都列出，逐份恢复，都不丢」<br>`apps/web/src/features/post-authoring/backup.test.ts`「两个标签页编辑同一篇 / 各写各的，谁也不盖掉谁」 | 完整 |
| 未保存内容的本机备份 | 另一页丢弃了这一页的备份 | `apps/web/e2e/write-backup.spec.ts`「另一页丢弃了这一页的备份：还没存上就补写回来」 | 完整 |
| 未保存内容的本机备份 | 丢弃前确认 | `apps/web/e2e/write-backup.spec.ts`「丢弃一份，另一份还在」<br>`apps/web/src/features/post-authoring/Editor.test.tsx`「丢弃前确认 / 编辑页：写明备份的标题，点「先不丢弃」什么都不变」 | 完整 |
| 从列表找回本机内容 | 没创建成功就关掉的新文章 | `apps/web/e2e/write-backup.spec.ts`「没创建成功就关掉的新文章」<br>`apps/web/src/features/post-authoring/PostTable.test.tsx`「从列表找回本机内容 / 列表上方列出标题与时间，没建过的链接带标记」 | 完整 |
| 从列表找回本机内容 | 未登录 | `apps/web/e2e/write-backup.spec.ts`「未登录」<br>`apps/web/src/features/post-authoring/PostTable.test.tsx`「未登录 / 列表得 $kind：不读也不显示备份」 | 完整 |
| 从列表找回本机内容 | 点哪一份就只问哪一份 | `apps/web/e2e/write-backup.spec.ts`「两份都列出，逐份恢复，都不丢」<br>`apps/web/src/features/post-authoring/Editor.test.tsx`「从列表找回本机内容 / 点哪一份就只问哪一份：%s」 | 完整 |
| 离开前确认 | 点页眉链接 | `apps/web/e2e/write-backup.spec.ts`「点页眉链接」 | 完整 |
| 离开前确认 | 已全部保存 | `apps/web/e2e/write-backup.spec.ts`「已全部保存」 | 完整 |
| 两处修改的冲突处理 | 手机与电脑先后保存 | `apps/web/e2e/write-conflict.spec.ts`「手机与电脑先后保存，再选择用本机内容」<br>`apps/web/src/features/post-authoring/Editor.test.tsx`「手机与电脑先后保存 / 显示两份内容与两个选项，按钮附近写原因，备份留着」 | 完整 |
| 两处修改的冲突处理 | 选择用本机内容 | `apps/web/e2e/write-conflict.spec.ts`「手机与电脑先后保存，再选择用本机内容」 | 完整 |
| 两处修改的冲突处理 | 还没选时只有预览可用 | `apps/web/e2e/write-conflict.spec.ts`「两处修改的冲突处理 / 还没选时只有预览可用 — ${width}px」（草稿）<br>`apps/web/src/features/post-authoring/Actions.test.tsx`「两处修改的冲突处理 / 还没选时都不可用，原因是旁边的红字：%s」（含已发布、已下线） | 完整 |
| 两处修改的冲突处理 | 空字段与长正文 | `apps/web/e2e/write-conflict.spec.ts`「两处修改的冲突处理 / 还没选时只有预览可用 — ${width}px」<br>`apps/web/src/features/post-authoring/ConflictPanel.test.tsx`「两处修改的冲突处理 / 空的一边写「（空）」，正文也一样」 | 完整 |
| 预览 | 与发布后一致 | `apps/web/e2e/write-preview.spec.ts`「预览 / 与发布后一致 — ${width}px」 | 完整 |
| 预览 | 预览时保存失败 | `apps/web/e2e/write-preview.spec.ts`「预览 / 预览时保存失败」 | 完整 |
| 预览 | 渲染脚本加载失败 | `apps/web/e2e/write-preview.spec.ts`「预览 / 渲染脚本加载失败」 | 完整 |
| 发布与更新的确认 | 首次发布 | `apps/web/e2e/write-publish.spec.ts`「首次发布」 | 完整 |
| 发布与更新的确认 | 更新并改地址 | `apps/web/e2e/write-publish.spec.ts`「更新并改地址」 | 完整 |
| 发布与更新的确认 | 再次发布与取消 | `apps/web/e2e/write-publish.spec.ts`「再次发布与取消」 | 完整 |
| 发布成功后告诉作者 | 发布与更新之后 | `apps/web/e2e/write-publish.spec.ts`「首次发布」<br>`apps/web/e2e/write-publish.spec.ts`「更新并改地址」 | 完整 |
| 发布成功后告诉作者 | 响应丢失但其实已发布 | `apps/web/e2e/write-publish.spec.ts`「已经成功但响应丢失」<br>`apps/web/src/features/post-authoring/saveController.test.ts`「已经成功但响应丢失_先没确认成功、联网后认出来：同样告诉作者」 | 完整 |
| 下线与放弃修改的确认 | 下线 | `apps/web/e2e/write-publish.spec.ts`「下线与放弃修改的确认」<br>`apps/web/e2e/write-publish.spec.ts`「下线与放弃修改的确认」（断言标题旁的「已下线」）<br>`apps/web/src/features/post-authoring/Editor.test.tsx`「下线 / 确认后标题旁出现「已下线」且内容仍在，再发布后消失」 | 完整 |
| 下线与放弃修改的确认 | 放弃修改 | `apps/web/e2e/write-publish.spec.ts`「放弃修改」 | 完整 |
| 发布、下线与放弃的响应丢失 | 已经成功但响应丢失 | `apps/web/e2e/write-publish.spec.ts`「已经成功但响应丢失」 | 完整 |
| 发布、下线与放弃的响应丢失 | 请求没有到达服务器 | `apps/web/e2e/write-publish.spec.ts`「请求没有到达服务器」 | 完整 |
| 发布、下线与放弃的响应丢失 | 别处改过 | `apps/web/e2e/write-publish.spec.ts`「别处改过」 | 完整 |
| 发布、下线与放弃的响应丢失 | 读不到最新状态 | `apps/web/e2e/write-publish.spec.ts`「读不到最新状态」<br>`apps/web/src/features/post-authoring/Actions.test.tsx`「读不到最新状态 / %s：没确认成功，请重试」<br>`apps/web/e2e/write-publish.spec.ts`「读不到最新状态」（断言提示紧挨按钮） | 完整 |
| 发布、下线与放弃的响应丢失 | 没确认成功后不补发布 | `apps/web/e2e/write-publish.spec.ts`「发布没确认成功_之后自动保存不补发布」 | 完整 |
| 发布、下线与放弃的响应丢失 | 服务器内部错误但其实已成功 | `apps/web/e2e/write-publish.spec.ts`「服务器内部错误但其实已成功」<br>`apps/web/e2e/write-publish.spec.ts`「服务器内部错误但其实已成功」（断言「已下线」）<br>`apps/web/src/features/post-authoring/Editor.test.tsx`「服务器内部错误但其实已成功 / 显示「已下线」，不显示冲突」 | 完整 |
| 保存没收到回音 | 保存已成功但响应丢失后继续输入 | `apps/web/src/features/post-authoring/saveController.test.ts`「保存没收到回音_相同则接着保存：$kind」 | 完整 |
| 保存没收到回音 | 回音丢失后又断网重试 | `apps/web/e2e/write-conflict.spec.ts`「回音丢失后又断网重试」 | 完整 |
| 保存没收到回音 | 别处确实改过 | `apps/web/e2e/write-conflict.spec.ts`「别处确实改过」 | 完整 |
| 身份不够时的页面 | 不是作者 | `apps/web/e2e/write-edit.spec.ts`「身份不够时的页面_不是作者打开新文章」<br>`apps/web/e2e/write-access.spec.ts`「不是作者」 | 完整 |
| 身份不够时的页面 | 编辑途中失去权限 | `apps/web/e2e/write-edit.spec.ts`「编辑途中失去权限」<br>`apps/web/src/features/post-authoring/Editor.test.tsx`「身份不够时的页面 / 编辑途中失去权限：表单与输入仍在，按钮旁给出提示」 | 完整 |
| 手机上的操作条 | 长文与输入法 | `apps/web/e2e/write-quality.spec.ts`「长文与输入法」 | 完整 |
| 手机上的操作条 | 其余按钮位置 | `apps/web/e2e/write-quality.spec.ts`「其余按钮位置」 | 完整 |
| 写作页面的手机与无障碍 | 320px | `apps/web/e2e/write-quality.spec.ts`「320px」<br>`apps/web/e2e/write-quality.spec.ts`「320px / 出错、找回与删除时」 | 完整（正文段落内的行内链接按例外不计尺寸） |
| 写作页面的手机与无障碍 | 只用键盘发布 | `apps/web/e2e/write-quality.spec.ts`「只用键盘发布 — ${width}px」 | 完整 |
| 写作页面的手机与无障碍 | 输入框的字号 | `apps/web/e2e/write-quality.spec.ts`「输入框的字号：窄屏或手指操作时 17px」 | 完整 |
| 键盘焦点的去处 | 按钮消失后焦点在标题上 | `apps/web/e2e/write-focus.spec.ts`「按钮消失后焦点在标题上 / …」（恢复、丢弃、两种冲突选择、重试、下线共 6 条） | 完整 |
| 键盘焦点的去处 | 进出预览 | `apps/web/e2e/write-focus.spec.ts`「进出预览 / 电脑上：进去在文章标题上，回来在「预览」上」 | 完整 |
| 代码高亮与复制 | 复制代码 | `apps/web/e2e/post-reading.spec.ts`「代码高亮与复制 / 复制代码」<br>`apps/web/src/features/post-reading/CopyButton.test.tsx`「代码高亮与复制 / 复制代码：写入原文并在 aria-live 区域显示「已复制」」 | 完整 |
| 代码高亮与复制 | 剪贴板不可用 | `apps/web/e2e/post-reading.spec.ts`「代码高亮与复制 / 剪贴板不可用」<br>`apps/web/src/features/post-reading/CopyButton.test.tsx`「代码高亮与复制 / 剪贴板不可用：显示「复制失败」」 | 完整 |
| 代码高亮与复制 | 手写换行的代码块 | `apps/web/src/features/post-reading/renderMarkdown.test.tsx`「代码高亮与复制_手写换行的代码块」 | 完整 |
| 链接可辨识 | 正文链接始终带下划线 | `apps/web/e2e/site-shell.spec.ts`「链接可辨识__正文链接始终带下划线」 | 完整 |
| 链接可辨识 | 导航链接悬停时出现下划线 | `apps/web/e2e/site-shell.spec.ts`「链接可辨识__导航链接悬停时出现下划线」 | 完整 |
| 链接可辨识 | 导航链接键盘聚焦时出现下划线 | `apps/web/e2e/site-shell.spec.ts`「链接可辨识__导航链接键盘聚焦时出现下划线」 | 完整 |
| 链接可辨识 | 列表标题静止时 | `apps/web/e2e/post-listing.spec.ts`「链接可辨识 / 列表标题静止时」 | 完整 |
| 链接可辨识 | 列表标题悬停时出现下划线 | `apps/web/e2e/post-listing.spec.ts`「链接可辨识 / 列表标题悬停时出现下划线 — ${scheme}」 | 完整 |
| 链接可辨识 | 列表标题键盘聚焦时出现下划线 | `apps/web/e2e/post-listing.spec.ts`「链接可辨识 / 列表标题键盘聚焦时出现下划线 — ${scheme}」 | 完整 |
| 链接可辨识 | 分页链接不在例外内 | `apps/web/e2e/post-listing.spec.ts`「链接可辨识 / 分页链接不在例外内」 | 完整 |
| 链接可辨识 | 写作页面里按钮样子的链接 | `apps/web/e2e/write-list.spec.ts`「写作页面里按钮样子的链接：${name}」 | 完整 |


### 基线自检

按 design.md「Baseline Compliance」表：arch §1 技术栈、§2 绿灯、§3 前端结构与服务端权限、§4 编码（无 `any`，`fetch` 只在 `lib/`）、§5 测试、§6 体积、§7 权限与个人数据；design §2 令牌、§3 行高、§5–§9；prod §4、§8；隐私政策承诺（Next 服务端与 `proxy.ts` 不读 `cx_access`）。偏离只有表里已批准的两项。另有一处尺寸没用令牌：操作条提示区 `max-height: 50vh`（`Dock.tsx` 的 8px 已改用 `--space-2`）。

### 上线步骤

合并即上线。合并前先确认隐私政策页面已写明博客会读取登录信息（tasks.md Workflow follow-up）。本次没有运行任何 aws 命令或部署脚本。

### 剩余风险与未验证

- 打字时冒出错误，操作条变高会盖住光标行：这次不改。真机上看接着打字会不会自己滚回来。
- 只能在真手机上看：iPhone 与 Android 的中文输入法、键盘弹出时操作条与光标行、输入框放大（`visualViewport` 只用替身测过）。
- Safari、Firefox、浏览器文字放大 200% 未测。
- README 的本机联调命令没有对着真实登录服务试过；线上 15 分钟后静默续期、`?mfa=1` 未测。
- 次要项留待以后：删除请求标记清得偏晚；`renderMarkdown` 出错没有兜底；迟到的 401 会再续期一次；下划线守卫可被其他写法绕过；`leaveGuard` 放行标记保留到下一次离开。
- 仓库里 `apps/api/tests/integration/test_credential_privacy.py` 有一个假令牌（随 add-author-api 提交），已由 `main` 上的 `.gitleaks.toml` 精确放行，本分支没改两者。
- 子代理想清理自己在 `/tmp` 的临时文件时被权限检查拒绝，没有绕过，文件还在。

## OpenSpec Verify

时间：2026-12-29 02:20 至 06:30（Asia/Shanghai），分两轮。验证会话是新上下文，没有参与实施，没用子代理；第二轮由同一个验证会话接着做，不是又一个新上下文。
commit：第一轮 `d64ab6a`（含 `main` 的 `c9e89e1`）；第二轮 `56ce68e`（含 `main` 的 `b4c6160`，即 PR 9、PR 10）。下面注明「第一轮」的项目量于 `d64ab6a`，其后改到的代码在第二轮重新试过。

### 记分

| 维度 | 结果 |
|---|---|
| 完整性 | 任务 16/16；四份增量的要求都有实现 |
| 正确性 | 104 个场景与上表一一对应，点名的测试都存在 |
| 一致性 | 与 design 一致；偏离基线只有已批准的两项 |

**现状：CRITICAL 0，未处理的 WARNING 0。**

### 第一轮发现与处理

| 级别 | 发现 | 处理（第二轮复核） |
|---|---|---|
| WARNING 1 | `e2e/write-backup.spec.ts` 的 `loseTab` 偶发失败：关页解除模拟断网，最后一次保存偶尔送到服务器。内容没丢 | 已修 `bf06ceb`：关页前清掉登录 Cookie。相关 5 条各 20 次，100/100 通过；临时去掉清 Cookie 一步后 40 次失败 5 次，已还原 |
| WARNING 2 | `saveController.ts` 里「发布前内容变了要再确认」没有测试 | 已补 `7a67160`。临时删掉该条件，`saveController` 用例 1 失败，已还原 |
| SUGGESTION 1 | 预览里的「复制」按钮与目录链接小于 44×44（与文章页共用组件原有尺寸） | 不改，`cad22f0` 记为已知限制（协调者决定，待 owner 确认） |
| SUGGESTION 2 | 点「保存」遇冲突、按钮变不可用后焦点回到页面开头 | 同上 |
| SUGGESTION 3 | 请求进行中连按两次 Esc 能关掉确认框 | 已修 `a812046`。临时去掉按键拦截，单元用例 1 失败，已还原；生产构建上连按 6 次关不掉，只发出 1 次操作 |
| SUGGESTION 4 | 续期只在单个页面内合并，两个标签页各续一次 | 不改，`cad22f0` 记为已知限制（协调者决定，待 owner 确认）；对真实登录服务的影响没有验证 |
| SUGGESTION 5 | 本文件「脚本体积」的数字是补改前量的 | 原表保留，现值见下 |

第二轮没有新发现。

### 重点项

| 项 | 结论与依据 |
|---|---|
| 不会自己发布 | 通过。第一轮：生产构建、真后端、真 PostgreSQL、真浏览器，五种操作 × 十种出错共 50 组，确认前 0 次请求，确认后至多 2 次（请求没到达时规格允许的一次重试），之后打字、自动保存、切后台、断网恢复、刷新、重开都不再发。第二轮抽发布与下线 × 响应丢失、丢失后不可达、不可达、断网、502、登录过期，共 12 组通过 |
| 不丢字 | 通过。第一轮覆盖杀页面、两个标签页、两台设备、保存没回音、登录过期、别处删除、存储满与禁用。第二轮重试：网站真停掉后关页与崩溃都能找回，两个标签页两份备份都在。边界：打字后不到 1 秒页面崩溃会丢这几个字（规格为停输 1 秒写备份） |
| 输入法 | 通过（第一轮，Chromium 模拟组字）：组字期间不保存、不改框内容、焦点不动 |
| 登录和续期 | 通过（第一轮）：单页内续期一次、不自动跳转，令牌不进本机存储、网址、页面和日志，备份只有四个内容字段、`baseVersion`、`changedAt` |
| 读者看不到 | 通过。第二轮对 `b4c6160` 的生产构建：首页、第 2 页、文章页、404、重定向、`/healthz`、`/api/readyz`、公开接口、`/login`、robots、sitemap 一致，没有写作入口；两个写作页带与不带 Cookie 的可见内容相同、`noindex, nofollow`、`frame-ancestors 'none'` |
| 预览消毒 | 通过（第一轮，约 41 个攻击样本）：没有脚本执行、事件属性、危险网址；与文章页逐元素一致。本轮没有改到预览与渲染代码 |
| 第 1 版规则 | 通过。第二轮重试同一新地址两个标签页：进冲突，服务器内容不变 |
| 手机和无障碍 | 通过（除两条已知限制）。第二轮在 `56ce68e` 上：320、375、1280 浅色与深色，页眉页脚 4 个链接 44×44 命中、无横向滚动、axe 无 serious/critical；各写作界面复跑，只有预览的目录链接与「复制」不足 44；375 与 1280 只用键盘走完写、预览、发布 |
| 规格 | `openspec validate add-write-pages --strict` 通过；ADDED 名称与主规格无重名，两条 MODIFIED 含主规格原文全部行 |
| 合并 `main` | 没有合错：`next.config.ts` 同时有 `images.unoptimized`、写作页 `frame-ancestors 'none'`、HSTS；`instrumentation.ts`、`lib/logging/`、主规格与 `main` 相同；`next-config.test.ts` 两边的测试都在 |
| 日志与查询串（PR 10） | 写作页面没有新增日志写法：分支里只有 `instrumentation.ts` 的过滤用到 `console`，写作功能不调用日志 |
| 放宽过的检查 | 没有发现（第一轮）；本轮改动只增加用例和一步清 Cookie |
| 先失败后通过 | 第一轮改坏 12 处，11 处如期失败，1 处即 WARNING 2；第二轮对三处修改各改坏一次，都失败，均已还原 |
| 记录 | 待办 79 的同意内容与 design「人确认」一致；`cad22f0` 写的是「协调者决定，待 owner 确认」，没有写成批准 |
| 上线影响 | 没有 infra、迁移、后端、依赖、`proxy.ts`、部署脚本改动（`deploy/` 只改 README）。线上冒烟与回滚没有执行 |
| 密钥和隐私 | gitleaks 8.30.1（SHA 与发布清单一致）全历史 539 个提交 0 处；`origin/main..HEAD` 49 个提交作者与提交者都是 noreply；新增内容只有 `a@example.com`、`noreply@anthropic.com`，没有密钥、令牌、账号编号、本机路径、局域网 IP |

### 检查

| 命令（均经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock`） | 结果 |
|---|---|
| 第一轮 `make check`（`d64ab6a`） | 退出码 0 |
| 第一轮 `make e2e`（`d64ab6a`） | 退出码 2：274 通过、10 跳过、1 失败（即 WARNING 1），当时负载约 17–30，没有重跑 |
| 第二轮 `make check`（`56ce68e`） | 退出码 0：pytest 375；Vitest 42 文件 805；部署脚本 123 通过 0 失败 |
| 第二轮 `make e2e`（`56ce68e`） | 退出码 0：285 通过、10 跳过、0 失败 |
| `make e2e E2E_ARGS=…`（`loseTab` 5 条 `--repeat-each=20`） | 退出码 0：100 通过 |

第二轮另有两次命令写错、没有跑任何测试：一次当前目录不在仓库根（`No rule to make target`）；一次 `--grep` 的引号与竖线被 Makefile 交给 shell（`Error 127`）。05:39 另一个开错的会话起过一次 `make check`，终端被关而中止，不是测试失败，不计。

### 脚本体积（`56ce68e`，gzip 字节）

| 项 | 字节 |
|---|---|
| 文章页首屏（`main` 为 140,566） | 140,569 |
| `/write` 首屏 | 160,133 |
| `/write/edit` 首屏 | 160,133 |
| 预览按需块（3 个文件） | 152,452 |

### 归档后：PR 11 的 CI 失败与修复

PR 11 在 `608cfba` 上 `e2e` 失败 1 条（284 通过、10 跳过）：`write-quality`「长文与输入法」往上移 40 行后，光标行上沿为 -2px。浏览器只把光标移进视口，光标比行矮；下沿原来已用 `scroll-padding-bottom` 多留一格间距，上沿没有，Linux 的字体取整让它露出 2px（本机 macOS 通过）。修法：操作条显示时 `scroll-padding-top` 也留 `var(--space-2)`。先红后绿：`Dock.test.tsx`「光标行离窗口上沿也留一格间距」改前失败。断言与超时没有放宽。`c9771dc` 上 PR 11 的 4 项检查全部通过。

本机随后跑同一个文件时发现另一个原有问题：页脚链接有 `position: relative`（点击范围），滚到底部操作条后面时画在操作条上面，点「保存草稿」会点到链接。修法：操作条加 `z-index: 1`。先红后绿：`write-quality`「页脚链接滚到操作条后面时，不盖在按钮上」改前点到「用户协议」。修后 `make check`（Vitest 806）与 `write-quality`、`tap-target` 共 35 过 6 跳过。

## Baseline Compliance

对照 `56ce68e`。

| 基线条款 | 核对 | 结果 |
|---|---|---|
| arch §2 绿灯 | `make check` 与 `make e2e` 见上 | 符合 |
| arch §3 前端结构 | `features` 之间经 `index.ts` 引用（`post-reading`、`post-listing`）；`components/` 不导入 `features` | 符合 |
| arch §3 后端调用与权限 | `features/`、`components/`、`app/` 里没有 `fetch(`；权限由后端校验，页面外壳无受保护内容 | 符合 |
| arch §4 TypeScript | 类型检查与 lint 通过；没有 `any`；没有 `dangerouslySetInnerHTML` | 符合 |
| arch §4「服务端能做的事不放到客户端」 | 取数与预览渲染在浏览器 | 偏离，已批准（owner 2026-12-27，design D2、D9） |
| arch §5 测试 | Vitest 与 Playwright，用假登录服务和容器里的 PostgreSQL | 符合 |
| arch §6 文章页脚本预算 | 140,569 字节，低于 150 KB | 符合 |
| arch §7 权限与个人数据 | 不新开 CORS，不接触令牌；备份只有文章内容；不新增个人数据表 | 符合 |
| design §2 令牌 | 样式检查通过；一处例外：操作条提示区 `max-height: 50vh` | 符合（例外已记于「基线自检」） |
| design §5、§6 组件与状态 | 确认框、保存状态、空与错误状态齐 | 符合 |
| design §6 HTTP 状态码 | 「文章不存在」「无权」为页内状态，外壳 200 | 偏离，已批准（owner 2026-12-27） |
| design §7、§8 可访问性与响应式 | axe、键盘、320px 通过；预览目录链接与「复制」小于 44×44，保存遇冲突后焦点回页面开头 | 已知限制（协调者决定，待 owner 确认） |
| design §9 文案 | 简体中文，日期 `YYYY-MM-DD` | 符合 |
| design §5 链接一行 | 本 change 补了「按钮样子的链接」 | 样图经 owner 批准；文字补充待 owner 确认 |

## Human Acceptance

关键功能人工验收：未做。关键代码人工 review：未做。owner 授权先合并（待办 79 事件 e2289，协调者在 e2306 记下条件与 2026-12-29 08:00 的期限），回来后补。

授权原话（owner 2026-12-28 23:38，群聊「curryxuPM」，记于待办 79 事件 e2289）：「你们可以自己提交pr，并且merge pr，我都批准，只要保证密钥密码啥的没有泄漏，我明天上班之前你们都可以做，只要告诉我你们merge了哪些pr。」它同意推送、开 PR 和合并，不表示 owner 看过代码或验收过页面；标着「待 owner 确认」的事项仍未批准。期限按 2026-12-29 08:00。

- [ ] iPhone 真机：中文输入、键盘弹出时操作条与光标行、输入框不再放大（字号已改为 17px）；打字时冒出错误后接着打字，光标行会不会自己滚回来。
- [ ] Android 真机：中文输入、键盘弹出时操作条与光标行。
