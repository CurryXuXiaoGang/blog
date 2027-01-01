# Verification: add-category-picker

## Implementation Evidence

2027-01-02，代码与测试的最后提交 `83696960`（之后只有文档提交）。命令在仓库根目录跑。电脑很忙，按任务书只跑相关测试。

### 命令与结果（实施者在最后提交上亲自跑的）

| 命令 | 结果 |
|---|---|
| `pnpm --dir apps/web exec vitest run --maxWorkers=2 src/features/post-authoring/TagField.test.tsx` | 106 passed |
| 同上，`Editor.test.tsx` | 229 passed |
| 同上，`messages.test.ts` | 567 passed |
| 同上，`src/styles/no-hardcoded-values.test.ts` | 4 passed |
| `pnpm --dir apps/web exec tsc --noEmit` | 退出码 0 |
| `pnpm --dir apps/web exec eslint <本分支改过的 ts / tsx / mjs>` | 退出码 0 |
| `pnpm --dir apps/web exec prettier --check <同上，加 write.module.css>` | All matched files use Prettier code style |
| `openspec validate add-category-picker --strict` | valid |

整套 `make check`：由 PR 的 CI 跑，待补。构建：未在本机跑，由 CI 跑。

### 端到端（实施中在本机跑的，之后改为由 GitHub 跑）

| 运行 | 结果 |
|---|---|
| `write-tags.spec.ts` 第 1 次 | 33 failed，全部是 `service "postgres" is not running`：别的运行拆掉了共用的 compose，不是测试结果 |
| `write-tags.spec.ts` 第 2 次 | 33 passed |
| `write-tags.spec.ts` 改坏代码后选跑 9 条 | 7 failed、2 passed，符合预期（见下） |
| `write-quality.spec.ts` | 26 passed、6 skipped（截图用例） |

- `write-preview.spec.ts`：未在本机跑，第一次在 GitHub 上跑，待补。
- `write-tags.spec.ts` 第 2 次之后只删了一处临时探针、加了一句注释，提交的版本没有整份重跑：由 GitHub 跑，待补。
- 协调者 2027-01-02 决定端到端改由 GitHub 在草稿 PR 上跑。

### 提交

| 提交 | 内容 |
|---|---|
| `7e18e4e7` | 分类名单与写法对照 |
| `7030a965` | lint 忽略名单加 `categories.ts`：协调者批准，见 D17（发起人提交） |
| `aaf0d52d` | 开关按钮 |
| `3d3a6fb0` | 第九个分类「生活」 |
| `eaaadd3d` | 点击时按钮不动（D13），编辑页层面的测试 |
| `83696960` | 端到端 |

### Scenario → 测试

| Scenario | 测试 |
|---|---|
| 点一下选上，再点取消 | `TagField.test.tsx`「点一下选上，再点取消」；`write-tags.spec.ts`「点选分类标签」 |
| 已满 5 个 | `TagField.test.tsx`「已满 5 个时不加上」「已满时同一个词留着」 |
| 旧文章写法不同 | `TagField.test.tsx`「旧文章写法不同」；`Editor.test.tsx`「打开写法不同的旧文章，不点就不改」「点旧文章里写法不同的分类才改」 |
| 与自己输入的一起用 | `TagField.test.tsx`「与自己输入的一起用」 |
| 手机、键盘与只读 | `write-tags.spec.ts`（320 / 390 / 1280、键盘、只读、axe）；`TagField.test.tsx`「只读时不能点，已选的看得出」「键盘取消后焦点留在按钮上」 |
| 中文界面 | `TagField.test.tsx`「输入框的占位灰字（zh）」「「最多 5 个」与名字同一行、同样的样式（zh）」「固定列出九个」 |
| 英文界面（点选分类标签） | `TagField.test.tsx`「英文界面」、占位灰字与「最多 5 个」的 en 两例；`write-tags.spec.ts` 英文界面两例 |
| 英文界面点选 | `TagField.test.tsx`「英文界面点选」「换界面语言后，提示里的分类名跟着换」；`write-tags.spec.ts`「英文界面：点 Software，存的是软件」（320、390） |
| 输入与分类相同的文字 | `TagField.test.tsx`「编辑标签 / 输入与分类相同的文字」 |
| 编辑标签的原有 Scenario | 现有用例（`TagField.test.tsx`、`write-tags.spec.ts`），只改 D10 列的断言 |

### 任务书特别要守住的五条

1. 不丢字也不乱加：`TagField.test.tsx`「没加完的字留着」「拼音组字中点分类」「拼音组字中取消分类」「组字中点过分类后转入后台」，每组都有焦点留在输入框与移到按钮两种；`write-tags.spec.ts` 用真实输入法，但 Chromium 里焦点没有移走（D26）。
2. 打开不点就走不变：`Editor.test.tsx`、`write-tags.spec.ts`（查服务器的 `hasUnpublishedChanges`）。
3. 点完马上发布、失败重试不少：`Editor.test.tsx`。
4. 保存中、只读、发布中：`Editor.test.tsx`（发布中见 D25）。
5. 三种宽度换行、不换位置、44×44：`write-tags.spec.ts`。

### 测试先失败的原因

- 分类名单与写法：`@/lib/categories` 不存在，整个文件解析失败。加名单后「输入与分类相同的文字」因旧按钮 `ai` 仍在而失败，改 `offered` 后因存成 `ai` 失败。`categoryOf` 的用例另用改坏函数的办法看过失败（5 条、3 条）。
- 开关按钮：首次 27 failed、78 passed：没有名为「分类」的分组或其中的按钮、占位文字仍是旧的、没有「（最多 5 个）」、没有选中样式的 CSS 规则。守护类用例另改坏代码 8 种，逐种看到失败；`unfinished` 那条补的用例写完就通过，去掉对应一行后失败。
- 「生活」：1 failed、105 passed，收到的名单止于「商业」。
- 编辑页：D13 一条因没有 `scrollBy` 调用而失败；另一条失败是测试写错（发布中确认框其实开着），改的是断言。其余写完就通过，用 10 种改坏逐条看过失败。
- 端到端：不适用 RED。改坏代码看过失败的有：D13 页顶两例（移动 88 / 65 px）、没加完的字四例、只读一例。滚动后的 D13 两例去掉 `scrollBy` 仍通过（Chromium 的滚动锚定自己扶住了），它们只防补偿两次。其余约 10 条新端到端用例没有看过失败。

### 失败过几次、为什么

除上面有意的 RED 与改坏外：lint 7 个「界面文字不写死中文」错误（D17 批准后消失）；一条发布中的断言写错 1 次；新增测试数组的换行被 prettier 拒 1 次；端到端第 1 次因共用 compose 被拆全部失败 1 次。没有超时。

### 基线自检

| 条款 | 依据 | 结论 |
|---|---|---|
| arch.md 分层、禁止 `any`、`features` 不深引用 | 名单在 `lib/`；tsc、eslint 通过 | 符合 |
| arch.md §5 测试名含 Requirement 名 | 上表 | 符合 |
| design 基线：只用令牌 | `no-hardcoded-values.test.ts` 通过 | 符合 |
| design 基线：按钮边框对比度 | 未选中的分类按钮用 `border` | 偏离，已批准（D15） |
| design 基线：44×44、320px、焦点、`aria-pressed`、axe | `write-tags.spec.ts` 第 2 次 33 passed | 本机 Chromium 符合；最终版待 CI |
| BR-13、AC-7 中英两套 | `messages.test.ts`、上表两行界面语言 | 符合 |

### 合并 main 以后（2027-01-02，发起人跑的，代码提交 `9e8b7bde`）

合并 `d5816895`，没有冲突；「编辑标签」的 MODIFIED 原文与最新主规格仍然一致。

| 命令 | 结果 |
|---|---|
| `vitest run --maxWorkers=2 TagField.test.tsx` | 107 passed（新增「与下面的距离比各行之间大」，先看到失败：还没有这条样式） |
| 同上，`Editor.test.tsx` / `Editor.review.test.tsx` / `ownerPages.test.tsx` / `messages.test.ts` | 229 / 51 / 18 / 684 passed |
| 同上，`no-hardcoded-values.test.ts` | 两次失败（「去掉下划线的地方」那条），两次都是没改代码接着跑两遍、都 4 passed。第二次留下了原因：`Test timed out in 5000ms`，那时最近一分钟负载约 47；第一次没有留下原因 |
| `tsc --noEmit`；`eslint` 与 `prettier --check`（`post-authoring` 整个目录和改过的文件） | 退出码 0 |
| `pnpm build` | 成功 |
| gitleaks v8.30.1（`origin/main..9e8b7bde`） | no leaks found |

- **编辑页快照**：更新前 `ownerPages.test.tsx` 12 条编辑页失败、6 条列表页通过。更新后逐行核对，变化的行只有标签区：「（最多 5 个）」、九个分类按钮的分组、占位灰字。
- **审核中只读**：`Editor.review.test.tsx` 的禁用名单加了「软件」「生活」。
- **换行（生产构建，接口用假数据，Chromium）**：390px 是 4+4+1，1280px 一行，320px 是 4+3+2；按钮最小一边 48px，都没有横向滚动。
- **文章页首屏脚本（gzip）**：见下面「第一轮 CI 与之后的改动」。
- **编辑页脚本（gzip）**：改前 219430 B（`ea6f24dd`），改后 224515 B。后者包含同时合进来的 PR 42 等改动，不全是本 change 的；两次的接口一次是真的、一次是假数据。

### 第一次推送（`a6fde6de`）以后的改动

带 × 的标签与输入框的间距从 4px 改为 12px（D28，协调者决定）。先改测试，看到失败（样式里还没有包含带 × 标签的那条规则），再改样式：`TagField.test.tsx` 107 passed，`no-hardcoded-values.test.ts` 见上，eslint、prettier、`pnpm build` 通过。重新构建后三种宽度重拍了截图。

### 第一轮 CI 与之后的改动（2027-01-02）

`a6fde6de` 与 `a9347c65` 两次结果相同：make-check、security、check 通过；e2e 734 passed、2 failed、10 skipped。main（`d5816895`）是 719 passed、没有失败，所以是本 change 引起的，不是随机失败。

| 失败的用例 | 原因 | 处理 |
|---|---|---|
| `write-review.spec.ts`「英文界面 320px：……没有中文」 | 英文界面上的分类按钮是中文 | 按钮改写英文名（D9，协调者决定），用例一个字没改 |
| `write-images.spec.ts`「页面已在最顶上时收起状态，正文框也不动」375px | 标签区变高，正文框下移 172px，落到 1400 高的窗口底部操作条下面，点它时浏览器自己滚了 551px | 窗口加高到 1600，断言没改（D30，协调者批准） |

英文名（`f95da0a4`）：先看到 `TagField.test.tsx` 5 failed（按钮、可访问名与提示还是中文，找不到「Software」）。改后在该提交上：`TagField` 113、`ownerPages` 18、`Editor` 229、`messages` 684、`no-hardcoded-values` 4 passed；tsc、eslint、prettier、`pnpm build` 通过。编辑页快照 12 处只有分类按钮那 9 行变了：去掉 `lang`，英文的 4 处换成英文名。

本机端到端（`f95da0a4`，`write-tags`、`write-images`、`write-review` 三份，最近一分钟负载约 40）：68 passed、2 failed。

- 上表两条都过了，新加的英文界面两条（320、390）也过了。
- 失败的两条在 `a9347c65` 的 CI 上是通过的，都是等结果等满 5 秒：`write-review.spec.ts:282` 停在「尚未保存」；`write-tags.spec.ts:103`「never-ended，焦点移走」停在「保存中」，发布还没有回来。怀疑是电脑太忙，**没有证实**。
- 想单独重跑这两条各 3 次，没有跑起来：3100 端口被另一份端到端测试占着。以推送后的 CI 为准。

英文界面换行（生产构建，接口用假数据，Chromium）：320px 与 390px 都是 3+2+2+2，1280px 是 7+2；没有横向滚动，按钮最小一边 48px；点「Software」「Project management」后发给接口的标签是「软件」「项目管理」。

文章页首屏脚本（gzip）：改前 152231 B（main 的 CI），改后 152231 B（`a9347c65` 的 CI）；英文名之后的数字以最新一次 CI 为准。编辑页脚本 224712 B。

### 还没做、交给后面的

- 真机（iPhone Safari）没有测：输入法组字中点同一个词（选上与取消两种）、D13。
- plan.md Task 4「焦点不留住时由浏览器结束组字」与实测不符（D26），规划文字未改。

## OpenSpec Verify

2027-01-02 04:06，独立复查，新上下文，没有参与写代码。先看 `a6fde6de` 与 `a9347c65`，再看 `1f23d495` 改动的部分。

| 维度 | 结果 |
|---|---|
| 完整性 | 任务 5/5；新增 1 条、修改 1 条需求都有实现 |
| 正确性 | 场景都有测试；下面列的都在真浏览器里实际试过 |
| 一致性 | D1–D31 与代码一致；`lib/categories.ts`、`lib/category-labels.ts` 与 `add-home-categories` 逐字相同 |

**CRITICAL 0，WARNING 0，SUGGESTION 2。可以合并。**

第一轮在 `a9347c65` 上查出 2 条 WARNING，都是 e2e 里的旧测试没跟上：`write-review.spec.ts:432`（英文页上有中文按钮）与 `write-images.spec.ts:363`（标签区变高后 1400 高的窗口会滚）。处理：按钮在英文界面改写英文名（D9），那条查汉字的测试没有改；窗口加高到 1600，断言没有改（D30）。两条在 `1f23d495` 的 CI 上都通过。

**SUGGESTION（都不拦合并）**
- 刚取消的分类按钮，鼠标还停着、或手机上刚点过时，底色会暂时是灰的，点别处就好。页面上别的按钮也这样，是原有样式（`write.module.css` 的 `.button:hover`）。
- 200% 字号加 320px 宽时，输入框里的灰字后半截被截断；「Project management」在按钮里折成两行，字是完整的。

**实际试过的**（生产构建，接口是复查者写的假接口，会核对版本号；Chromium 和 WebKit 各一遍）

| 内容 | 提交 | 结果 |
|---|---|---|
| 没加完的字（鼠标、键盘、焦点移走）与组字中的拼音（鼠标、焦点移走）时点分类 | `a9347c65` | 字都在，没被加成标签，保存的只有点的分类；接着选字、按回车照常加上。WebKit 的组字是模拟事件 |
| 打开已发布的「ai」「ＡＩ」和没有标签的文章，停几秒离开 | `a6fde6de`；Chromium 在 `a9347c65` 上重跑 | 没有发出保存，「更新」不可用，没有留下本机备份 |
| 点完马上「发布」「更新」「提交审核」，接口快慢各一遍 | `a6fde6de` | 刚点的都在 |
| 断网、500 以后重试；两个窗口同时改 | `a6fde6de` | 标签和正文都没少；会停下来问，没有盖掉别处的字 |
| 一口气连点六下、双击 | `a9347c65` | 结果正确 |
| 满 5 个再点 | `a6fde6de`，英文界面 `1f23d495` | 不选上，写明上限，原来的不动，没加完的字还在，没有发保存 |
| 320、390、1280px，100% 与 200% 字号，深浅色 | `a9347c65`，英文界面 `1f23d495` | 按钮移动 0px，最小一边 48px，没有横向滚动；axe（Chromium）没有严重问题 |
| 键盘 Tab、空格、回车 | `a6fde6de` | 依次走过九个，焦点与焦点环留在按钮上 |
| 英文界面：名字、点选、取消、提示、重新打开、发布、提交审核、打开不点 | `1f23d495` | 九个英文名，读屏名字相同；存下去的是「软件」「生活」「职场」；提示是「Added Software」「Removed Software」「Up to 5 tags」；320 与 390px 都是 3+2+2+2 |
| 选好以后切换界面语言 | `1f23d495` | 仍是已选，存的仍是中文；没加完的字按离开标签区处理，加成了标签，没有丢 |

**和样图对**：选中与没选中的样子、「标签（最多 5 个）」、灰字都一样。不一样的：多一个「生活」（主人加的）；按钮高 48px；淡蓝底略灰；间距差一两个像素（后三样见 D29）。

**改坏试验**（15 处，都有测试失败，已还原）：去掉满 5 个的判断 7 项；点分类时清掉输入框 11 项；打开就改写旧标签 3 项；把没加完的字也加上 9 项；添加和取消都用画面上的旧标签 1 项（只改取消那一处时没有测试失败，连点试过是对的）；不补偿按钮被推走 1 项；组字状态不清 2 项；少一个「生活」1 项；只读时也能点 2 项；组名没有英文 1 项；存成英文名 1 项；按钮仍写中文 3 项；提示里仍说中文 3 项；撑宽度的字仍是中文 1 项；一个英文名写错 2 项。

**GitHub**（`1f23d495`，与 main `d5816895` 合并后的结果）：check、security 通过；make-check 通过（后端 2747 passed，网页 3643 passed）；e2e 通过（738 passed，10 skipped，只在设了 `SCREENSHOTS` 时才跑）。文章页首屏脚本 152231 B，与改前相同。上面「本机端到端」失败的两条在这次 CI 上也通过。

**安全**：只改编辑页，接口、权限、存的内容都没有变；分类名是写死的文字，不经过 HTML 拼接。

**没有验证**：真的 iPhone（组字中点分类、点分类时页面会不会跳）；真的读屏软件。

## Baseline Compliance

2027-01-02 04:06，`1f23d495`。

| 基线条款 | 证据 | 结论 |
|---|---|---|
| arch §2、§5 | GitHub 四项通过；测试名含 Requirement 名 | 符合 |
| arch §3 前端 | 共用名单在 `lib/`，没有跨 `features` 引用 | 符合 |
| arch §6 | 文章页首屏脚本没有变大 | 符合 |
| docs/baseline/design.md §5 按钮边框对比度 | 未选中的分类用浅边框 | 偏离，照样图，已批准（D15） |
| docs/baseline/design.md §6–§8 | 不丢输入、焦点、44×44、320px、200% 字号都试过 | 符合 |
| docs/baseline/design.md §9、prod BR-13、AC-7 | 界面文字与九个按钮中英都有；存进文章的标签不翻译 | 符合 |

没有 design 里没写明的偏离。

## Human Acceptance

未做。

**主人的原话**（同意做和上线，不是验收）：
- 待办 191 的 e4697：「可以，做好就直接上线」
- 2027-01-01 23:4x：「博客首页的左侧导航栏再加一个生活，排在商业下面」
- 加分类时：「记住中英文都要做的」

可以在手机上这样试：
1. 打开写作页，新建一篇。「标签」下面有九个分类，点「软件」变蓝，再点一下变回来。
2. 在标签的输入框里用拼音打到一半，点「硬件」：打的字还在，页面没有跳。
3. 选满 5 个，再点第六个：不会选上，下面写「最多 5 个标签」。
4. 右上角切到 English：按钮变成 Software、Life 等；发布以后，文章页上的标签仍是中文。
5. 打开一篇旧文章，什么都不点就返回：列表里没有「有未发布的修改」。
