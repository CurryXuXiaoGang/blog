# Verification: add-write-english

## Implementation Evidence

时间：2026-12-30。下表在代码提交 `291a171` 上；之后的两处版面修改见后面一节。

### 全量命令

| 命令 | 结果 |
|---|---|
| `make check`（`291a171`） | 退出码 0：pytest 610 passed；vitest 57 个文件、1839 passed；接口契约、lint、类型检查、构建、deploy-check 通过 |
| `make e2e`（`291a171`，分两片 `--shard=1/2`、`2/2`） | 两片退出码 0：251 passed、4 skipped；248 passed、6 skipped；合计 499 passed、10 skipped、0 failed。第一次整套一起跑时被 Claude Code 的内存压力回收杀掉（跑了约 341 条，到那时没有失败），清掉自己留下的容器后分片重跑 |
| `openspec validate add-write-english --strict` | `Change 'add-write-english' is valid` |

对照 main：pytest 608 → 610，vitest 1267 → 1839，e2e 485 → 499（另有 10 条按设计跳过）。

### 各 Task 先失败后通过

防回归用例改前就通过的，都临时改坏实现确认会失败，再还原。

| Task | 改前（RED） | 改坏确认 | 提交 |
|---|---|---|---|
| 1 打开语言 | 31 failed / 202 passed（页面仍固定中文） | — | `5d3206a` |
| 2 文字表与列表 | 12 failed / 37 passed（`./messages` 不存在、文字是中文） | 列表换语言不重读：改坏后读取 2 次 | `5a836fc` |
| 3 服务器原因 | pytest 3 failed（没有 `code`、`params`）与登记检查 `FileNotFoundError`；vitest 11 failed | 收集器、登记检查、队列与图片页用语、JSON 的键各改坏一次 | `5e787b1` `401bc00` |
| 4 编辑页 | 39 failed / 180 passed | 控制器依赖加 `t`：3 条失败；冲突框换 `key`：失败 | `4a49f9f` `1cc1b79` `04ad510` |
| 5 确认框 | 13 failed / 276 passed | — | `6a6d2f5` |
| 6 插图区 | 37 failed | 插两次、依赖加 `t` 各失败；上传原因中文钉住的 13 条改坏后失败 | `38c2e90` `3bde4a5` |
| 7 图片页 | 15 failed / 98 passed | 把「Untitled」标成 zh-CN：2 条失败 | `812d9d9` |
| 8 预览 | 4 failed / 150 passed | — | `f2ae280` |
| 9 lint | 8 failed / 11 passed（没有规则） | 去掉豁免：13 failed | `49b4152` |
| 10 端到端与窄屏 | 窄屏 1 failed / 3 passed（32px 冲突面板横向溢出 16px） | 两轮改坏：13 条与 6 条按预期失败 | `88e31e4` |
| 评审后修复 | — | 冲突面板选择、`blog_lang` 断言各改坏一次 | `45d73f0` `ea9c3fd` `291a171` |

与计划不一致：plan Task 10 预期列表、编辑页、确认框、图片页在 320px 改前溢出，实际没有；只有冲突面板的「Use the other version」在 32px 溢出。

地址含控制字符的裁定：临时把 `admin_service.py` 那句中文改掉，`test_reasons_registered.py` 1 failed（`not listed in serverReasons.json`），还原后 2 passed。

### Scenario → 测试

`write-language` 指 `apps/web/e2e/write-language.spec.ts`；其余是 `apps/web/src/features/post-authoring/` 下的组件与单元测试。

| Requirement / Scenario | 测试 |
|---|---|
| 写作页面的界面语言 / 选了英文后进写作页、在写作页点按钮记到账号、没点过按浏览器语言 | write-language 同名用例 |
| 写作页面的首屏 / 返回的页面已是英文、带不带登录 Cookie 一样 | write-language 同名用例 |
| 切换语言不影响稿子 / 写到一半切换、自动保存时机不变 | write-language；Editor |
| 切换语言不影响稿子 / 图片上传中切换、组字中切换 | write-language；ImagePanel |
| 切换语言不影响稿子 / 确认框开着时账号答复到达 | write-language；Actions；Editor |
| 切换语言不影响稿子 / 冲突与恢复提示 | write-language（两条）；Editor |
| 写作页面的英文界面 / 列表与编辑页 | PostTable；Editor |
| 写作页面的英文界面 / 发布确认框 | confirmText；Actions |
| 写作页面的英文界面 / 图片页 | ImageLibrary；usage |
| 写作页面的英文界面 / 空状态与读取失败 | PostTable；ImageLibrary |
| 写作页面的英文界面 / 没有权限 | AuthNotice；PostTable |
| 写作页面的英文界面 / 离开未保存的页面 | leaveGuard；Editor |
| 服务器原因用界面语言 / 带数字的原因 | reasons；ImagePanel；`test_media_upload.py` |
| 服务器原因用界面语言 / 显示后再切换 | Editor；ImagePanel |
| 服务器原因用界面语言 / 不认识的原因 | reasons |
| 作者写的内容不翻译 / 英文界面编辑中文文章、没有标题 | Editor；PostTable；Actions |
| 预览用作者的界面语言 / 英文预览、预览中切换 | Editor；Preview；`post-reading/Article.test.tsx` |
| 写作页面英文界面的窄屏 / 320px 各页面、放大字号 | write-language「320px 各页面，根字号 16 / 32」 |
| 其他规格的中文文字 / 中文界面不变、中文写作页面文字不变 | 现有中文组件与 e2e 用例原样通过 |
| 其他规格的中文文字 / 英文界面的状态码不变 | `apps/web/e2e/not-found.spec.ts` |

### 删掉和接替的「写作页固定中文」用例

| 删掉 | 接替 |
|---|---|
| LanguageProvider `%s 固定中文，不写 Cookie，不改偏好` | `写作页面的界面语言 / %s 按初始语言显示，点过的写记录` |
| LanguageProvider `/writer 不算写作页` | 无：路径判断已删除 |
| LanguageProvider `写作页照样记录，显示中文` | `写作页面的界面语言 / 写作页换成账号语言并记录` |
| LanguageProvider `Cookie 写入抛错时仍换字` | `%s：Cookie 写入抛错时仍换语言` |
| SiteHeader `写作页面固定中文 / %s 没有语言按钮` | `写作页面的界面语言 / %s 的页眉跟界面语言，有语言按钮` |
| layout `写作页面固定中文：带 x-ui-fixed 时 html 为 zh-CN…` | `写作页面的界面语言 / 请求带 x-ui-fixed 无效，html 照记录的语言` |
| proxy `写作页面固定中文 / %s 放行并带请求头 x-ui-fixed…`、`/ %s 不带该请求头` | `写作页面的界面语言 / %s 原样放行，不改请求头` |
| Article `写作页面固定中文 / 预览：偏好是英文时仍是中文` | `预览用作者的界面语言 / 英文预览：控件跟界面语言，正文不变` |
| 页面测试 `写作的标签页标题是固定的「写作」`、`编辑页的标签页标题是固定的「编辑文章」` | `Accept-Language: %s 时标题是 %s`、`标签标题跟着页面正在用的语言` |
| language.spec `写作页面固定中文 / 选了英文后进写作页` | write-language `选了英文后进写作页`（含 `blog_lang` 仍是 `en`）与 `返回的页面已是英文` |
| language.spec `写作页面固定中文 / 从写作页点回博客` | write-language `选了英文后进写作页` 末段 |
| write-images-account `账号语言是英文：图片页仍是中文…` | `账号语言是英文：图片页与首页都是英文` |
| account.spec `写作页全中文，点「博客」后是账号语言` | `写作页与首页都是账号语言` |

改写而非删除：language.spec `从写作页点博客`（链接现在是 `Blog`）、两条「打开时直接是目标语言」（标题改为 `Write` / `Title`）。

改过期望值的旧用例：Actions、Editor 两条用了接口从不返回的句子（「请填写摘要」「格式不对」），换成接口真实的句子；预览说明那句按对照表改。

### 按钮内边距实测（协调者要求，2026-12-30）

真实构建，「改前」是在同一页面的同一批按钮上套回旧样式（`padding: 0 16px; white-space: nowrap`）。中英两种界面，宽 320 与 390。临时用例量完即删。

| 根字号 | 单行按钮高度 | 编辑页底部固定栏 | 滚到底页脚链接在固定栏上方可点 |
|---|---|---|---|
| 16px（320、390） | 48 → 48px | 89 → 89px | 是 |
| 32px，390 宽 | 48 → 63px | 108 → 123px | 是 |
| 32px，320 宽 | 48 → 63px（换行的 108px） | 108 → 168px | 是 |

### 两处版面问题（协调者 2026-12-30 定，已改）

先加检查再改（`write-language`）：按钮与链接里的单词不得分在两行，补上各确认框与「发布后改过正文」状态；图片描述框的提示在 390、375 宽须不超过可用宽度的 92%。改前失败 2 条：32px 下四个状态的 “changes” 断开；提示 350px、可用 316px。改后相关 e2e（`write-language`、`write-images`、`write-publish`、`write-quality`、`write-edit`、`tap-target`，连同量宽度的临时用例）111 passed、6 skipped。代码提交 `c81e325`；同一内容上 `make check` 退出码 0：pytest 610 passed、vitest 1839 passed、deploy-check 129 通过 0 失败。第一次跑时 `test_readyz__数据库挂起时2秒内返回503` 超时 1 条（3.44 秒，上限 3 秒；机器负载高，稍后记到的 15 分钟平均负载 9.3），没有改上限，重跑通过。整套 `make e2e` 没有在这个提交上跑，由复查的人跑。

| 量的地方（英文） | 改前 | 改后 |
|---|---|---|
| “Save changes” 按钮内可用宽度，320 宽、32px（“changes” 宽 111px） | 110px，断开 | 126px，完整 |
| 两个按钮位置与大小，16px，320 / 375 / 390 宽 | 宽 144 / 171.5 / 179，高 48 | 不变 |
| 提示文字宽 / 可用宽，390 | 350 / 316 | 279 / 332 |
| 提示文字宽 / 可用宽，375 | 350 / 301 | 279 / 317 |
| 提示文字宽 / 可用宽，320 | 350 / 246 | 279 / 262（仍截断，记 D16） |

中文界面同样的量法前后数字相同。列表页、图片页、冲突面板、确认框在 320 宽、16px 与 32px 下，按钮与链接没有别的断词；另把扫描临时扩到 `main` 里的全部文字，只有 32px 时地址提示里的网址从中间换行（记 D16，没改）。

### 文章页首屏脚本

改动代码前 `146007` 字节，改后 `146058` 字节（gzip，同样 8 个脚本，预算 153600，余量 7542）。改前数来自动代码之前跑的 `post-quality.spec.ts`「脚本体积」。

多出的 51 字节（两版各构建一次逐模块比对）：181 个模块里只有两个内容变了——页眉按钮（加 `onMouseDown`，删固定中文判断，D5）和语言模块（加三个标签标题中英 6 条与 `CONTENT_LANG` 导出，删 `/write` 路径判断与 `fixed`，D2）。原始字节只多 23；打包器同时把模块在脚本块之间重新分组，逐文件压缩之和因此是 +51。协调者 2026-12-30 接受。

公开页面不含写作页文字：没有现成的自动检查，这次手工查。取首页、文章页、不存在页面的全部脚本，搜 12 句只在写作页用的中英文（如「保存草稿」「丢弃本机内容」「Save draft」「Overwrite with mine」），一句都没有；对照 `/write/edit` 的脚本 12 句全有。

### 基线自检（design.md 的 Baseline Compliance）

| 条款 | 依据 | 结论 |
|---|---|---|
| prod §1 中英两套、文章不翻译 | Scenario 表；lint 检查拦中文字面量 | 符合 |
| prod §2、§8 AC-2/3/6 | 权限代码未改；英文无权限、失败、空状态有用例 | 符合 |
| arch §3 分层、problem+json、OpenAPI | `make check` 的接口契约检查通过；错误响应只多 `code`、`params` | 符合 |
| arch §4 strict、注释写为什么 | `make check` 的 mypy、tsc、lint 通过 | 符合 |
| arch §5 分层与可追溯 | 上表 | 符合 |
| arch §6 体积预算 | 146058 ≤ 153600 | 符合 |
| arch §7 只有 `/api/v1/admin/` 读 `cx_access` | 「带不带登录 Cookie 一样」；前端非测试代码不读它 | 符合 |
| design 基线 44×44、320px、读屏名称、令牌 | write-language 窄屏与 axe；`no-hardcoded-values.test.ts` | 符合 |
| 隐私政策 V3.4 | 没有新的 Cookie、存储或收集 | 符合 |

### 整分支评审

结论「修完可合」，没有 Critical。唯一 Important 是若干「Agent 自定」决定没写进 design.md，已补 D16。建议给长用例加 `test.slow()`：等于放宽超时，没做；单跑该文件时最长 13.3 秒（上限 30 秒）。

### 还没验证

- iPhone 上组字、打字时点语言按钮，键盘与光标（tasks.md 的 Workflow follow-up）。
- 部署后的线上页面。
- GitHub 的 Linux 检查：只用本机 Playwright Linux 浏览器跑过新用例文件（Task 10，16 passed），站点和 API 仍在 macOS 上。

## OpenSpec Verify

时间：2026-12-30。提交：`e18bca6`（`origin/main` `d826a87` 已在其中，结束前再 fetch 一次，没有变化）。上下文：新上下文（没有参与实施）。

### 结论

| 维度 | 状态 |
|---|---|
| Completeness | 13/13 任务；ADDED 8 条、MODIFIED 1 条都有实现；REMOVED「写作页面固定中文」确认已去掉 |
| Correctness | 场景都有测试；`openspec validate add-write-english --strict` 通过 |
| Coherence | 实现与 D1–D16 一致；主规格有一处归档后会自相矛盾（W1） |

**CRITICAL 0，WARNING 1（已处理），SUGGESTION 7。**

### CRITICAL

无。

### WARNING

| # | 问题 | 处理 |
|---|---|---|
| W1 | `openspec/specs/site-shell/spec.md:323` 仍写「语言按钮（写作页面没有）」。本 change 让写作页有了语言按钮，增量里没有 site-shell 的 MODIFIED，归档后主规格互相矛盾 | 已处理：协调者 2026-12-30 决定用 `/openspec-update-change` 补 site-shell 的 MODIFIED，只删括号里的话（design D17；不是 owner 批准）。`openspec/specs` 里另搜「写作页」「English」「zh-CN」逐条看过，没有别的矛盾句子 |

### SUGGESTION

| # | 问题 | 处理 |
|---|---|---|
| S1 | 切换语言时，页面上已有的状态与提示换字，读屏会再念一遍（`SaveStatus.tsx:44`、`:86`，`ImagePanel.tsx:341`）。design.md:359 已写明接受（不是 owner 定的） | 只告知 |
| S2 | 图片描述框占位提示在深色下对比度 3.78（浅色 4.61），低于 4.5；是浏览器默认颜色，main 上相同，axe 不查（`write.module.css:332`） | 建议另开小改动 |
| S3 | 根字号 32px 时占位提示在 320、390 宽都被截断（中文也是）；16px 时只有 320 宽被截。D16（design.md:92）只提了 320 | 只告知 |
| S4 | 中文界面有两处看得见的行为变化：非 problem+json 的上传 413 改显示“提交的内容过大”；通用校验 400 改显示通用说明。上线期间新页面配旧后端时，日限额、容量满只显示通用说明（D16，`reasons.ts:9`） | 只告知 |
| S5 | 图片描述框标 `zh-CN`，英文占位提示也带上这个标记（`ImagePanel.tsx:437`、`:440`，D16） | 只告知 |
| S6 | 320 宽加 32px 时中文「保存修改」折成「保存修 / 改」（D14 已定中文放不下时换行） | 只告知 |
| S7 | 图片页用量不到 1 MB 时显示 “under 1 MB of 2 GB used”，句首小写（`messages.ts:404`–`405`，与对照表一致） | 只告知 |

协调者 2026-12-30 答复：7 条都不改代码；S1（读屏再念一遍）接受；S2（深色下对比度）与 S7（句首小写）记下，以后另开 change；S3 已把 D16 写准。

### 检查命令

| 命令 | 结果 |
|---|---|
| `make check`（第一次） | **失败**：pytest 610、vitest 1839、lint、类型、构建等通过后，`deploy/tests/run.sh` 被它自己的单例 90 秒看门狗结束（`Terminated: 15`，`make: *** [deploy-check] Error 143`）。当时负载约 68–87。本 change 没改 `deploy/`，没改上限 |
| `make check`（第二次，负载约 7–10） | 退出码 0：pytest 610 passed；vitest 57 个文件、1839 passed；deploy-check 129 通过、0 失败；actionlint 未安装、跳过 |
| `make e2e --shard=1/2`、`2/2` | 251 passed、4 skipped；249 passed、6 skipped；合计 500 passed、10 skipped、0 failed |
| Linux 浏览器（`playwright:v1.66.0-noble`，写作页、语言、账号用例，加复查用的 18 条临时探针） | 296 passed、6 skipped；站点和 API 仍在 macOS 上 |

跳过的 10 条都是给 owner 看的截图用例（`post-quality.spec.ts:169`、`write-quality.spec.ts:668`，只在 `SCREENSHOTS=1` 时跑），main 上同样跳过。

### 复查做过的独立核对

- **稿子不丢**（生产构建、假登录、真浏览器）：正文与摘要框的撤销序列切换与不切换一致；保存进行中连点只有 1 次 PUT；账号答复晚 3 秒时切与不切都是 1 次 PUT、时间相同、焦点不动；CDP 组字中点按钮只有 `compositionstart`，文字完整；带失败项的上传队列切换后 4 个上传各一次。
- **语言规则**：没登录是会话 Cookie、没有保存请求；账号语言优先且不写回；点一次只发 1 次 POST；A 退出后 B（账号没选过语言）不会被写入；只有 `blog_lang`、`cx_access`、`cx_refresh` 三个 Cookie，localStorage、sessionStorage、IndexedDB 为空。
- **服务器原因**：错误响应只多 `code`、`params`；旧接口的响应形状与不认识的 code 显示通用说明，没有中文。
- **公开页面**：首页、文章页、不存在页面的脚本里 180 条写作页文字 0 条；文章页首屏脚本 146058 字节。
- **版面**：中英 × 320/390/768/1280 × 16/32px，浅色深色：没有横向滚动、断词、小于 44 的目标、固定栏遮挡、axe serious/critical。两处后加的版面修改只对英文、只在放不下时生效；320 宽来回切换按钮不跳、光标不动。Linux 上 “changes” 113px、可用 126px。
- **先失败后通过**：临时改坏 13 处（含控制器依赖、队列依赖、冲突面板 key、账号答复即保存、原因 code、后端漏 code、登记检查、标签标题、按钮失焦、离开提醒、确认框文字、内容 `lang`、写死中文），对应检查都失败，还原后工作区干净。
- **上线影响**：改动只在 `apps/api`、`apps/web`、`docs/baseline/prod.md`、`openspec`；没有 infra、迁移、环境变量、权限、依赖变化；7 项冒烟检查不受影响；换回旧镜像即可退回。
- **公开仓库**：新增内容与提交说明里没有邮箱（除协作者署名的 noreply）、密钥、账号编号、本机路径、局域网地址；作者与提交者邮箱全是 noreply。

### 没核到的

- 真 iPhone 上组字与键盘；Safari、Firefox；线上登录服务；部署后的页面；GitHub 上的检查。
- 隐私政策里 `cx_access` 的内容与 15 分钟、`cx_refresh` 的 400 天与 30 天由登录服务决定，本仓库核不了。

## Baseline Compliance

提交 `e18bca6`，2026-12-30。

| 条款 | 依据 | 结论 |
|---|---|---|
| arch §2 绿灯 = `make check` | 第二次退出码 0（第一次见上） | 符合 |
| arch §3 分层、接口契约 | 契约检查通过；错误响应只加字段 | 符合 |
| arch §4 Python（ruff、mypy、无 `print`） | `make check`；改动未引入 | 符合 |
| arch §4 TS（strict、无 `any`、组件内不散落 `fetch`） | tsc、lint 通过；改动未引入 | 符合 |
| arch §5 场景可追溯 | 测试名带 Requirement / Scenario | 符合 |
| arch §6 文章页首屏脚本 ≤ 150 KB | 146058 ≤ 153600 | 符合 |
| arch §7 只有 `/api/v1/admin/` 读 `cx_access` | `app/core/admin.py:40` 是唯一读取处 | 符合 |
| design §2 令牌 | 新样式用令牌；只有断点 `639.98px` 与容器阈值 `9.75rem` 是数字 | 符合 |
| design §2.4、§7 对比度 | axe 通过；占位提示深色 3.78（S2，main 上就有） | 既有不足 |
| design §7 键盘、焦点、44×44、语言标记 | 实测 | 符合（S1、S5） |
| design §8 320px、200% 字号 | 实测矩阵 | 符合（S3、S6） |
| design §9 文案 | 英文逐句对照 design.md 的表；中文只改预览说明一句 | 符合（S7） |
| design §10 其余项（链接、标题层级、图片、表单 label、动效） | 本 change 未改结构与动效 | 符合 |
