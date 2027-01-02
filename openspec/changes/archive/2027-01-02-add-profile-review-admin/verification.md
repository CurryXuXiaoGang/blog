# Verification

实施阶段的记录（2027-01-02，代码到 `9b7908a7`）。本 change 还没做完：3.1、4.2 未勾。独立的 OpenSpec Verify 与 Baseline Compliance 还没做。

## 先红后绿

| 内容 | 红 | 绿 |
|---|---|---|
| 邮件文字 | `assert_templates.py`「有提交时提醒站长 / 有人提交」失败，给出旧句子 | 改 `AlarmDescription` 后该脚本退出码 0 |
| 概况与待办 | 4 条失败（`profiles` 为空、没有 `pendingProfiles`） | 五个相关文件 `220 passed` |
| 页面 | 29 条失败加 `readPending` 无法导入 | `vitest run`（`features`、`app`、`lib`、`proxy`、`styles`）78 个文件 `3529 passed` |
| 390 宽的排版 | 截图里两个按钮把简介挤成窄列（只看截图，没有断言） | 改样式后重拍；`features/blog-admin`、`styles` 13 个文件 `422 passed` |

## 合并

- `origin/feature/add-blog-admin-web`（`fdee9913`）合到 `add-profile-review`：两边都保留；`openapi.json` 与接口客户端重新生成。`decided_soon` 用一个带提示语的版本，`hold_writer` 改用 `unless_writer_leaving`。
- 合并后两个分支动过的后端测试：`1040 passed, 6 failed`。三条在 `add-profile-review` 上就会失败（两条名单缺资料审核的地址，一条缺 `profile_rate`）；三条是 PR 58 的测试通过文章时没带 `profileSeen` 或作者没有资料。改测试后两个文件 `72 passed`，断言没有放宽。
- 之后又合了 `add-profile-review` 的 `d573b2bd` 及之前的提交，无冲突。

## 检查

| 命令 | 结果 |
|---|---|
| `ruff check`、`ruff format --check`、`mypy .` | 通过 |
| `eslint src e2e`、`prettier --check src e2e` | 通过 |
| `make api-contract` | PASSED |
| `tsc --noEmit` | **失败，3 处**：审核页的通过请求没带 `profileSeen`、两个测试的详情缺 `profile` |
| `scripts/deploy-check.sh` | 模板与脚本测试通过；**站点镜像构建失败**，原因同上 |
| `openspec validate --strict` | 通过（提示依赖的主规格还没归档） |

## 端到端

`e2e/open-writing-acceptance.spec.ts`：`2 passed, 1 skipped`（中英文的资料通过与退回、键盘、320/390/1280、浅色与深色 axe）。

- **跑在 `next dev` 上，不是 `make e2e`**：站点现在构建不出来。临时配置没有提交。
- 跳过的一条是四个窗口从提交到公开，**等 add-open-writing**，也等 `add-profile-review` 的 tasks 3.5。它从没运行过。
- 三次失败过的运行：第一次是测试里的简介超过 100 字；第二次创建文章得到 500，没有留下接口日志，重跑没有再现，原因没有查明（栈是几个会话共用的）。
- 截图在 `.superpowers/shots/admin-profile-*.png`，左下角的圆标是开发服务器的。

## 没验证的

- `make check`、`make e2e` 整套。
- 主规格的 MODIFIED 要到归档时对当时的主规格重抄（`add-writer-controls` 也改「后台的栏目」）。
- 邮件真的发出：要站长运行 `deploy/deploy.sh infra`，本次没有运行任何改动 AWS 的命令。

## 合入审核页之后（2027-01-02，`942f694b`）

上面「检查」里的类型检查和站点镜像构建失败、端到端只能跑在 `next dev` 上，到这里都不再成立。

- 合 `add-profile-review` 的 `7b1fcf01`（`252b7875`）。冲突都是同一件事的两种写法或两处并列的新增：并列的两边都留，其余取 `add-profile-review` 的写法；接口客户端重新生成。
- 合并后两边重复的资料文字（5 个键重名，2 句换了键名又写一遍）和样式只留一份，见 design D12。另外删掉一处重复的 `profile_rate`（`ruff` 报错），语言测试里两个同名的造数函数改名。
- 四个主规格的 MODIFIED 逐条和现在的 `openspec/specs/` 比过：原有场景都在，只有要改的句子和新增场景不同，不用重抄。

| 命令 | 结果 |
|---|---|
| `tsc --noEmit`、`eslint src e2e`、`prettier --check` | 通过 |
| `vitest run` | 104 个文件 `4182 passed` |
| 审核、资料、后台、站长、作者、账号相关的后端测试 | `1127 passed` |
| `ruff check`、`ruff format --check`、`mypy .`、`make api-contract` | 通过 |
| `scripts/deploy-check.sh`（含站点镜像构建） | `通过 133 / 失败 0` |
| `scripts/e2e.sh`，`E2E_ARGS` 为 `open-writing-acceptance`、`profile-review`、`blog-admin` 三个文件（生产构建） | `25 passed, 1 skipped` |
| `openspec validate --strict`、`.sdd/scripts/check.sh` | 通过（57 项） |

仍没做：四个窗口那条（`test.fixme`，等 `add-open-writing`，tasks 3.1 不勾）；`make check`、`make e2e` 整套（tasks 4.2 不勾）；OpenSpec Verify 与 Baseline Compliance。

## OpenSpec Verify

- 时间：2027-01-02　commit：`75fe2fb2`（比较范围 `8d5988b1..75fe2fb2`，只看本 change 自己的改动）
- 新上下文：是。复查者没有参与实现，没有派子 Agent。

| 维度 | 结果 |
|---|---|
| Completeness | tasks 5/7（3.1、4.2 未勾）；增量里的 Requirement 都找到了实现 |
| Correctness | 有缺口：一个前端缺陷（W1），两个场景缺直接测试（W2），一处只测了中文（W3） |
| Coherence | design D1–D3、D5–D12 与实现一致（D4 已取消）；分层与目录沿用现有写法 |

### CRITICAL（2，归档前要解决）

- **C1 tasks 3.1 未完成。** 四窗口那条是 `test.fixme`（`apps/web/e2e/open-writing-acceptance.spec.ts:237`），等 `add-open-writing`（PR 55），从没运行过。处理：保持未勾，照实记录。
  - 复查后的处理（2027-01-02）：仍未勾，等 PR 55。
- **C2 tasks 4.2 未勾。** 它要求的 `make check`、`make e2e` 在 `75fe2fb2` 上已由 GitHub 跑通（见下），产品基线已改；主规格核对记录在上一节（`942f694b`）。`origin/main` 上还没有 `blog-admin` 主规格（PR 58 未合入），归档时要再对一次。处理：本次不改 tasks，交作者决定是否勾选。
  - 复查后的处理（2027-01-02）：仍未勾：等新提交的 GitHub 检查通过后由协调者决定。

### WARNING（4，只记录，未改代码）

- **W1 决定没有回音后，那一项的「通过」「退回」可能点了没反应。** `ProfileRow.tsx:72-90`：`outcome` 为 `null`（决定没回音，重读也失败）时调 `onDecided` 就返回，`sending.current` 一直是 `true`。随后列表重读成功、资料没变时，`Pending.tsx:93` 的 `key` 不变，组件沿用旧状态。按钮看上去可用（`disabled` 数为 0），点了没有对话框、没有提示，焦点也没有去处；整页刷新后恢复。不会公开任何东西。临时用例复现（跑完已删）：`dialog after second click: NONE`、`dialog after return click: NONE`、`alert: none | disabled: 0`。从代码看，回 `review_gone` 而重读到同一 `seen`（作者改了又改回）走的是同一条路，这一种没有单独复现。现有用例「连重读也读不出来时」只覆盖了重读列表同样失败的情况。建议：`onDecided(null)` 时复位 `sending` 和 `busy`，并补这条用例。
  - 复查后的处理（2027-01-02）：已修（`4d250a43`）。名单每读到一次，已经得到答复的那一行就解锁；自己的答复还没到时不解锁，不会重复发出同一个决定。三条用例：查它的重读失败、`review_gone` 后读到同一份、答复没到时重读；前两条改前失败，第三条去掉解锁条件会失败。
- **W2 「通过的文章所有人都看得到」的场景缺直接测试。** 「从提交到公开」只有上面那条 fixme；「英文界面看别人的文章」没找到直接的用例（`e2e/authors.spec.ts:169` 只看作者主页一类的界面）。「我的文章」由 `test_文章管理列表__只列自己的` 覆盖。建议：随 3.1 一起补。
  - 复查后的处理（2027-01-02）：「英文界面看别人的文章」加了直接用例（`e2e/open-writing-acceptance.spec.ts`，行为本来就对）；「从提交到公开」仍随 3.1。
- **W3 场景「文章加资料」的「英文界面的数字也是 3」没有测。** `AdminEntry.test.tsx` 新增的那条只跑中文；英文只测过纯文章的数字。建议：把它改成中英两组。
  - 复查后的处理（2027-01-02）：「文章加资料」改成中英两组；让数字漏掉资料时两组都失败。
- **W4 提醒邮件只有中文。** `deploy/cfn/base.yaml:466`。规格给的原句就是中文，收件人只有站长；prod BR-13 点名的是发给读者和作者的邮件。按本次复查任务「缺一种算问题」记在这里，要不要补英文由产品负责人定。
  - 复查后的处理（2027-01-02）：协调者决定补英文（2027-01-02）：同一条告警说明，中文在前、英文在后；规格、部署手册和 `assert_templates.py` 的逐字断言一起改（`d86702a1`），断言先失败后通过。

### SUGGESTION（3）

- **S1 读屏分不清资料项是谁的。** `ProfileRow.tsx:129,137` 两个按钮的 `aria-describedby` 只指向「改了资料」，有两份以上时听到的一样；确认框也不写笔名。文章项是用标题描述的（`Pending.tsx:37`）。
  - 复查后的处理（2027-01-02）：已改（`4d250a43`）：两个按钮还指向现在公开的笔名，只改简介时也有；确认框文字没变。改前两条用例失败。
- **S2 fixme 那条解除前要改。** 它的注释还说在等审核页送回资料（已经合入）；`publicPages` 看的 `/tags/` 只列标签名，查不到标题，这一处断言是空的，应加上 `/tags/示例标签/`。
  - 复查后的处理（2027-01-02）：fixme 的注释改准；查的页面加上 `/tags/示例标签/`，并在通过后确认它列出这篇。这一条仍是 `fixme`，没有运行过。
- **S3 缺一条固定用例：资料通过、退回在来源不对时 403。** 实现是对的（见安全复查 1），但现有用例的来源检查没有点到这两个地址。
  - 复查后的处理（2027-01-02）：加了 6 种组合的固定用例（通过、退回 × 别的网站、`null`、没有来源），答 403、库不变（`d86702a1`）；去掉来源检查时 6 条都失败。

### 处理结论

本次只记录，不改实现和测试。没有跳过的检查项。**有 2 个 CRITICAL，现在不能归档。**

### 运行过的命令

| 命令 | 结果（`75fe2fb2`） |
|---|---|
| `openspec validate add-profile-review-admin --strict` | `Change 'add-profile-review-admin' is valid` |
| `.sdd/scripts/check.sh` | `57 passed, 0 failed` |
| 后端 pytest：`test_profile_reviews`、`test_profile_proposals`、`test_review_privacy`、`test_review_read`、`test_owner_stats`、`test_admin_access`、`test_site_admin_posts`、`test_author_and_reader`、`test_account_events`、`test_author_leave` | `448 passed` |
| `vitest run src/features/blog-admin src/features/post-authoring src/lib src/styles` | `3251 passed` |
| `tsc --noEmit`、`eslint src e2e`、`prettier --check src e2e` | 通过 |
| `ruff check`、`ruff format --check`、`mypy .`、`make api-contract` | 通过 |
| `deploy/tests/assert_templates.py` | 退出码 0 |
| `scripts/e2e.sh`（`open-writing-acceptance`、`profile-review`、`blog-admin`；开跑前观察 60 秒无人占用） | `25 passed, 1 skipped` |

GitHub（PR 65，`75fe2fb2`）：

| 任务 | 结果 |
|---|---|
| [make-check](https://github.com/CurryXuXiaoGang/blog/actions/runs/53221400540/job/164812675955) | pass：pytest `3122 passed`，Vitest `4182 passed`，deploy `通过 133 / 失败 0` |
| [e2e](https://github.com/CurryXuXiaoGang/blog/actions/runs/53221400540/job/164812675832) | pass：`768 passed, 11 skipped` |
| [security](https://github.com/CurryXuXiaoGang/blog/actions/runs/53221400540/job/164812675547) | pass |
| [check](https://github.com/CurryXuXiaoGang/blog/actions/runs/53221400527/job/164812675179) | pass |

### 安全复查

路径省略 `apps/`。

1. **只有主人能看、通过、退回：通过。**
   - `api/app/core/admin.py:125-137` `require_owner`：先验令牌；不是站长回 404（与不存在的地址一样）；再查两步验证和 `Origin`；在读请求体之前执行。资料三个地址都挂在它后面（`content/review/profiles_router.py`）。
   - 待办只认查询令牌、不认 Cookie（`core/owner.py:16-31`）。
   - `test_审核时不露账号__别人读取与用错请求方法`（作者、陌生人 404 且响应头一致，未登录 401，库不变）；`test_写作接口只对作者开放__每一个注册的写作路由都拒绝无权账号`；`test_总后台读等待审核的内容__拿错凭证`。
   - CSRF：临时用例对 approve、return 各发 `Origin` 为 `https://curryxu.com`、`https://evil.example`、`null`、缺失，8 次都是 `403 origin_not_allowed`，库不变（`1 passed`，用例已删）。
2. **没通过的笔名和简介不公开：通过。**
   - 四个 `proposed*` 列是延迟加载的（`content/authors/models.py:37-41`），公开查询不读。
   - `test_作者公开资料__改了还没通过_每个公开出口都是旧的`（`tests/integration/test_profile_proposals.py:164`）：首页、标签、归档、文章页、搜索、订阅源、作者列表与主页等公开出口逐字节与提交前相同，总后台的账号统计仍只有旧名，退回后也一样；`test_review_privacy.py` 的出口表含站点地图，并有用例保证新地址漏登记会失败。
   - 有意看得到的只有三处：作者本人、站长后台、站长查询令牌的待办（`content/owner_stats/service.py:115`，含新笔名、不含简介，规格如此）。总后台在本仓库外，它怎么显示这段文字没有核。
   - 既有行为（不是本 change 引入）：别人取同一个笔名会得到 `name_taken`，因此能探知某个名字已被占着，包括在等通过的。
3. **站长不会通过没看过的版本：通过。**
   - `content/review/profiles_service.py:65-75`：锁作者名单行 → `pen-names` → 资料行 `FOR UPDATE`（`:99`），锁内用当前内容算 `seen_of(handle, name, bio)` 比对（`:104`），不一致就 409、什么都不写。作者保存走同样的次序（`content/authors/service.py:198-217`）。
   - `test_单独审笔名和简介__看的时候又改了`、`…改资料与通过同时到达`（两种先后）、`…两个窗口一个通过一个退回恰有一个成功`。
   - 页面交回的是画面上这一版的 `profileId` 和 `seen`；资料变了 `key` 就变，行和对话框重新开始（`Pending.tsx:93`）。
4. **陌生人的内容：通过。** 笔名、简介只作为 React 文本节点显示并用 `<bdi>` 隔开（`ProfileField.tsx`、`withAuthored.tsx`）；`features/blog-admin` 新增文件里没有 `dangerouslySetInnerHTML`、Markdown 渲染、链接或图片；后台页面另有 `img-src 'self'`（`web/src/proxy.ts:23-31`）。用例「带标签的简介」「笔名和简介与我们的句子隔开」。
5. **提醒邮件不带内容：通过。** 邮件说明是固定句子（`deploy/cfn/base.yaml:466`），指标过滤器只数 `message` 恰为 `review_submitted` 的行，`assert_templates.py:1620` 逐字断言。没有实际发信。
6. **网址里不放读者或作者做了什么：通过。** 决定的 `profileId`、`seen`、原因都在请求正文；列表只带 `page`、`page_size`，页面只带 `?page=`。`test_审核时不露账号__网址里没有资料编号`、`admin-api.test.ts`「资料编号只放请求正文，不进网址」。
7. **中英文：页面通过，邮件见 W4。** 新增的页面键都在 `messages.ts` 有中英两份（`Record<AdminKey, string>` 让缺一种过不了类型检查）；`language.test.tsx` 两种语言逐键核对两个确认框和五种结果，端到端两种语言各走一遍通过与退回。数字一处只测了中文（W3）。本 change 没有新增 `title` 属性；读屏说明用的是同一个「改了资料」键。

## Baseline Compliance

- 时间：2027-01-02　commit：`75fe2fb2`　依据：`docs/baseline/README.md` 索引下的 `arch.md`、`design.md`、`prod.md`

| 条款 | 结果 | 依据 |
|---|---|---|
| arch §2 绿灯 `make check` | 符合 | GitHub make-check pass |
| arch §3 分层与目录 | 符合 | `owner_stats`、`site_admin` 经 `authors.repositories` 查询；新组件在 `features/blog-admin/`，跨 feature 走 `index.ts`；调用经生成的客户端 |
| arch §3 接口、分页、缓存 | 符合 | 只加字段；每次最多取 50；后台响应 `private, no-store` |
| arch §4 编码规范 | 符合 | ruff、mypy、tsc、eslint、prettier 通过；无新日志、无 `any`、无 `dangerouslySetInnerHTML` |
| arch §5 测试 | 部分 | 后端连真实 PostgreSQL；「每个 Scenario 至少一个测试」有缺口（W2、W3） |
| arch §7 权限 | 符合 | 安全复查 1 |
| design §2 令牌 | 符合 | 新样式只用 `--space-12`；`styles` 用例通过；没有新颜色 |
| design §6 状态 | 部分 | 通过、退回都先确认；空、失败、重试齐全；W1 那条路点了没有任何反应 |
| design §7 可访问性 | 部分 | 两个确认框、列表、结果页浅深色 axe 无 serious / critical；焦点落到结果上；只用键盘走过通过，退回在端到端里是鼠标点的；S1 |
| design §8 响应式 | 符合 | 320、390、1280 无横向滚动（端到端） |
| design §9 文案 | 符合 | 与 design D5、D10 一致 |
| design §10 走查清单 | 部分 | 令牌、对比、浅深色、320px、标题层级、表单标签、中英文、axe 已核；**浏览器字号 200% 没有做**；`prefers-reduced-motion` 依据是没有新增动效，没有实测 |
| prod BR-5、BR-6、BR-7、BR-9 | 符合 | 安全复查 2、4、5 |
| prod BR-13 / AC-7 | 页面符合 | W3、W4 |
| prod BR-1 / AC-1 | 部分 | 公开出口有后端用例；四窗口验收未跑（C1） |
| prod §3 能力地图 | 符合 | `blog-admin` 一行已补资料审核 |

没做的：人工验收、邮件实际送达（要站长运行 `deploy/deploy.sh infra`）、200% 字号走查、看端到端截图。

## 处理复查发现之后（2027-01-02）

本机只跑了相关的：

| 命令 | 结果 |
|---|---|
| 后端 pytest：`test_profile_reviews`、`test_profile_proposals`、`test_review_privacy`、`test_admin_access`、`test_site_admin_posts`、`test_owner_stats` | `251 passed` |
| `vitest run src/features/blog-admin` | 10 个文件 `425 passed` |
| `tsc --noEmit`、`eslint src e2e`、`prettier --check src e2e`、`ruff`、`mypy`、`make api-contract` | 通过 |
| `deploy/tests/assert_templates.py` | 退出码 0 |
| `openspec validate --strict` | 通过 |
| `scripts/e2e.sh`，`open-writing-acceptance`、`blog-admin`（`4ae480b5`，排锁） | `22 passed, 1 skipped` |

整套检查等解完与 `main` 的冲突再跑。

## 再复查：`6b9d1377..4ae480b5`（2027-01-02）

- commit：`4ae480b5`（三个提交）；只看这段改动。复查者没有参与实现，这次是接着上一次复查的会话做的（不是新上下文），没有派子 Agent。
- 结论：W1–W4、S1、S3 已解决；S2 改了但那条仍是 `fixme`，没运行过；没有发现新的 CRITICAL 或 WARNING。**C1、C2 仍在，现在不能归档。**

| 项 | 结论 | 依据（反证都是临时改实现或配置，跑完已还原） |
|---|---|---|
| W1 | 已解决：名单重读后可再点；自己的答复没到时仍锁着 | `profiles.test.tsx` 三条新用例通过；换回 `6b9d1377` 的 `ProfileRow.tsx`，前两条失败；去掉 `answered` 条件，第三条失败 |
| W2 | 「英文界面看别人的文章」已有直接用例并通过；「从提交到公开」仍随 C1 | 端到端 `open-writing-acceptance.spec.ts:239` 通过 |
| W3 | 已解决 | `AdminEntry.test.tsx` 中英两组通过；让数字漏掉资料，两组都失败 |
| W4 | 已解决：中文在前、英文在后，规格、部署手册、逐字断言一致 | `assert_templates.py` 退出码 0；换回旧 `base.yaml` 退出码 1。邮件没有实际发过 |
| S1 | 已解决 | 两条新用例通过，换回旧 `ProfileRow.tsx` 时失败；笔名至少 1 个字符（`authors/service.py` `_name_error`），指向的那一句不会是空的 |
| S2 | 注释和查的页面已改；没运行过 | `test.fixme` |
| S3 | 已解决 | 6 条新用例通过；去掉 `core/admin.py` 的来源检查，6 条都失败 |

安全：这三次提交没有改公开出口、接口鉴权和网址，没有新增外链或 HTML 渲染；邮件说明仍是固定句子。

| 命令（`4ae480b5`） | 结果 |
|---|---|
| `vitest run src/features/blog-admin` | 10 个文件 `425 passed` |
| `tsc --noEmit`、`eslint src e2e`、`prettier --check src e2e`、`ruff check`、`ruff format --check`、`mypy .` | 通过 |
| pytest：`test_profile_reviews`、`test_profile_proposals`、`test_review_privacy` | `76 passed` |
| `openspec validate add-profile-review-admin --strict` | 通过 |
| `scripts/e2e.sh`，`open-writing-acceptance`、`blog-admin`、`profile-review`（先拿 `/tmp/curryxu-full-check.lock` 和 `/tmp/curryxu-e2e.lock`） | `26 passed, 1 skipped`（跳过的是四窗口那条） |

GitHub：`6b9d1377` 的 ci 成功（run 53224727258）。PR 现在和 `main` 冲突，`4ae480b5` 及之后的提交**没有跑任何检查**；整套 `make check`、`make e2e` 没有在这些提交上跑过。

## 合入上游之后（2027-01-02）

- 依次 merge `add-profile-review`（`fe58d99b`，`8894a5f3`）、`add-blog-admin-web`（`f8ae3ef8`，`b96544d7`）、`origin/main`（`cbd40484`，`33995ae4`）。文本冲突只有接口客户端的导出文件，用 `make api-client` 重新生成；路由和导出两边都在。
- 合并后 `tsc` 报 2 处、单元测试 2 条失败：`PendingProfile` 多了 `uncommonLetters`；英文混用字母那句换过；新检查要求后台英文一律叫 author。按 design D13 跟进。
- 上游带进来的中英文字表检查（`message-tables.test.ts`）已经登记了后台的两张表。

| 命令 | 结果 |
|---|---|
| `tsc --noEmit`、`eslint .`、`prettier --check src e2e` | 通过 |
| `vitest run src/features/blog-admin src/lib/admin-api src/lib/api-client src/message-tables.test.ts` | 13 个文件 `558 passed` |
| 资料审核、审核详情、后台权限、总后台、作者相关的后端测试（8 个文件） | `316 passed` |
| `make api-contract`、`openspec validate --strict` | 通过 |

浏览器测试与整套检查交给 GitHub。

## 合入开放写作之后，归档之前（2027-01-02，`ed2a5935`）

- merge `add-open-writing`（`9b3d9c04`）与 `origin/main`（`2add48d3`）。冲突：接口客户端重新生成；`deploy/cfn/app.yaml` 和 `assert_templates.py` 里两边各加的一个环境变量都保留，开放写作开关默认仍是 `false`。
- **任务 3.1**：四个窗口那条去掉 `fixme`，两位写作者自己开始写作。本机 `scripts/e2e.sh` 只跑 `open-writing-acceptance.spec.ts`（生产构建，两把锁）：**`4 passed`**。之前三次没过都是用例本身的问题：标签页地址写错（站点用 `/tags?name=`），返回值类型没改导致构建失败，搜索结果给标题里的词加了标记；改为查文章地址，并在通过后确认各页确实列出它。资料的通过与退回是同一文件里的另外两条。
- 上游的中英文字表检查不认识开放写作的两张表（两个分支各自进来），已登记。
- **任务 4.2**：GitHub 在 `29f3db68` 上 make-check、e2e、security、check 全部通过。合入 PR 55 以后的整套由归档这次推送的检查验证，**没过就不合并**。
- 主规格的 MODIFIED 对照当时的 `openspec/specs/`：原有场景都在，只有要改的句子和新增场景不同；未归档的别的 change 没有改这几条。

| 命令 | 结果 |
|---|---|
| `tsc --noEmit`、`eslint .`、`prettier --check src e2e`、`ruff check`、`mypy .`、`make api-contract` | 通过 |
| 后台页面、写作页、开放写作页、字表、`admin-api` 的单元测试 | 49 个文件 `2798 passed` |
| 资料审核、后台权限、总后台、开始写作相关的后端测试（14 个文件） | `652 passed` |
| `deploy/tests/assert_templates.py` | 退出码 0 |

## OpenSpec Verify

- 时间：2027-01-02　commit：`18a116fa`（已含 `origin/main`：PR 58、44）
- 新上下文：**否。这是实现者按协调者的归档任务做的收口核对，不是一次新的独立复查**；独立复查是上面两次（`75fe2fb2`、`6b9d1377..4ae480b5`），之后合入上游带来的改动没有再独立复查。
- CRITICAL：**0**。
  - C1 已关闭：任务 3.1 的四窗口用例去掉了 `fixme`，本机 `4 passed`（见上一节，`ed2a5935`）。
  - C2 已关闭：任务 4.2 按协调者决定勾选，依据是 GitHub 在 `29f3db68` 上整套通过；主规格的 MODIFIED 在合入 `18a116fa` 后又对过一遍，原有场景都在。合入之后的整套由归档这次推送的检查验证，没过就不合并。
- WARNING、SUGGESTION：W1–W4、S1–S3 的处理见上，没有新增。

## Baseline Compliance

- 时间：2027-01-02　commit：`18a116fa`。上一次记录里的「部分」项：W1、W2、W3、S1 与 C1 已处理；没有未批准的偏离。
- 仍没做（不是偏离，照实留着）：浏览器字号 200% 走查、`prefers-reduced-motion` 实测（没有新增动效）、邮件实际送达。

合入 `18a116fa` 之后本机：`tsc`、`eslint`、`prettier`、`make api-contract`、`assert_templates.py` 通过；网页相关单元测试 85 个文件 `3526 passed`。

## 归档后复查：合并与归档提交（2027-01-02，`cb2d7890`）

- 范围：`29f3db68`、`ed2a5935`，合并 `f293d3da`、`71b6d3a7`（PR 55、62、`main`），并看了归档前的 `18a116fa`（PR 58、44）。复查者没有参与实现，是接着前两次复查的会话做的（不是新上下文），没有派子 Agent。
- 结论：**CRITICAL 1（C3）/ WARNING 2（W5、W6）/ SUGGESTION 1（S4）。C3 解决前不应合并。** 只记录，没有改实现和测试。

### CRITICAL

- **C3 GitHub 的 `e2e` 在 `cb2d7890` 上失败：`1 failed, 10 skipped, 901 passed`**（run 53249361164）。上面「C1、C2 已关闭」写明整套由归档这次推送的检查验证，「没过就不合并」，现在没过。
  - 失败的是 `apps/web/e2e/site-icons.spec.ts:86`「文章页与作者主页声明三个图标」：`/authors/icon-writer/` 期望 200，实际 404。
  - 原因是两边行为撞在一起，文本没有冲突：这个用例来自 `main`（PR 44），造的是一个没有任何文章的作者；`b61cafc8`（随 PR 62 进来，`main` 没有）让这样的主页在第一篇公开之前是 404（`content/authors/repositories.py` 的 `find_author`）。合并保留了产品行为，旧用例没有跟上。
  - 建议：给这个用例的作者加一篇已公开的文章。不是改回产品行为。
  - 处理：由 PR 63 的 `5f8b8f80` 解决，整套检查在 `00e303ce` 上全过。

### WARNING

- **W5 PR 又和 `main` 冲突（`mergeStateStatus: DIRTY`）。** 归档之后 `main` 合入了 PR 52（`ce43c7fb`）。GitHub 这样报；本机 `git merge-tree cb2d7890 origin/main` 退出码 0、没有列出冲突文件，两者不一致，原因没有查。解完后整套检查要重跑。
  - 处理：不单独合并 PR 65，这个冲突不用解。
- **W6 四窗口用例最后一步的断言是空的：换成作者的窗口也照样通过。** 场景「我的文章」是乙打开 `/write` 看不到甲的文章，用例确实用乙的窗口（`open-writing-acceptance.spec.ts:346-347`），但只断言「看不到标题」，没有先确认列表已经读出来：把这两行换成甲（作者本人，列表里应当有这篇）的窗口，整条仍 `1 passed`。说明这条断言在列表还没渲染时就通过了，证明不了任何事。「我的文章」另有后端用例 `test_文章管理列表__只列自己的`（`test_admin_ownership.py:82`）覆盖。建议：先断言列表或空状态已出现，再断言没有这个标题。
  - 处理：由 PR 72 解决。

### SUGGESTION

- **S4 四窗口用例只走中文界面。** 它只用 `zh-CN`；英文界面另有「英文界面看别人的文章」一条，文章是直接造的，不经过审核。按场景够用，记一笔。

### 任务 3.1 是否真跑了、断言够不够

- 跑了。`test.fixme` 已去掉。本机在 `cb2d7890` 上单独跑这个文件：`4 passed`（拿 `/tmp/curryxu-full-check.lock`，`e2e.sh` 自己拿 `/tmp/curryxu-e2e.lock`）。GitHub 整套里唯一的失败不是它。
- 四个窗口是真的四个浏览器上下文（甲、乙、没登录、站长），两位写作者走 `/write/start` 自己开始写作，站长在页面上点「通过并发布」。
- 通过前：首页、标签列表、标签页、归档、搜索、订阅源都不含文章地址，甲主页和文章页 404。通过后同一批页面（标签列表除外）确实含这个地址，所以通过前的「不含」不是看了空处。乙和没登录的人在首页看到标题、笔名，点笔名到主页看到文章。
- 不够的地方见 W6。资料的通过与退回在同一文件另外两条（中英文各一，键盘走通过，axe 与三种宽度）。

### 合并取舍

| 项 | 结论 |
|---|---|
| `f293d3da`：`app.yaml`、`assert_templates.py` | 两个环境变量都保留（`OPEN_WRITING_ENABLED` 引用参数，`REACTIONS_ENABLED=true`）；`assert_templates.py` 退出码 0 |
| `f293d3da`、此前几次：接口客户端 | 重新生成，两边的操作和类型都在；GitHub `make-check` 通过（含接口契约） |
| `71b6d3a7`、`18a116fa` | 没有手工解过的冲突（`git show --remerge-diff` 为空） |
| 开放写作带来的停写、开关 × 资料审核 | 停写前提交的资料站长仍能处理、开关关着时照常审（`test_open_writing_with_reviews.py`）；资料三个地址在权限表里（`test_open_writing_access.py`） |
| 主规格 | 归档只改了 4 条要求里要改的句子；`check.sh` `71 passed`。PR 55 头 `fad8d3ec` 与这次归档没有改同名的要求 |
| 语义冲突 | 发现一处：C3 |

PR 55 在合入时取的是 `9b3d9c04`；之后它又推了提交（并入了 PR 64，头 `fad8d3ec`），**那部分不在本分支里，没有复查**。

### `29f3db68` 与中英文

- 列表里补了「少见文字」提示，和审核页共用 `nameNote`，两样都有时只说混用。英文把 writer 改成 author 两处。
- 两种语言的文字都在：`messages.ts` 的两张表受类型约束，字表检查 `message-tables.test.ts` 通过，开放写作的两张表已登记。
- 测试：列表里的「少见文字」提示只有中文用例（`profiles.test.tsx`），英文的同一个键只在审核页测过（`Review.test.tsx:527`、`language.test.tsx:330-332`），列表页没有英文断言。两处用同一个函数和同一个键，记在这里，不单列问题。

### 运行过的命令

| 命令（`cb2d7890`） | 结果 |
|---|---|
| `vitest run`：`blog-admin`、`open-writing`、`post-authoring`、`message-tables`、`admin-api` | 49 个文件 `2798 passed` |
| pytest：资料审核、资料提议、隐私出口、开放写作与审核、开放写作权限、停写、开始写作（7 个文件） | `328 passed` |
| `deploy/tests/assert_templates.py` | 退出码 0 |
| `.sdd/scripts/check.sh` | `71 passed, 0 failed` |
| `scripts/e2e.sh`，`open-writing-acceptance.spec.ts` | `4 passed` |
| 同上，四窗口那条的变异副本（最后两步换成甲的窗口；跑完已删） | `1 passed`（见 W6） |

GitHub（`cb2d7890`）：`make-check`、`security`、`check` 通过，**`e2e` 失败**（见 C3）。邮件没有实际发过，200% 字号没有走查。
