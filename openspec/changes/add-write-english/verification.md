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
