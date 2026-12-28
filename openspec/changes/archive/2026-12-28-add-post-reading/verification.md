# Verification: add-post-reading

## Implementation Evidence

### 协调者决定

- 2026-12-28，协调者决定，见待办 79：接受提交 `203e59f` 给 `apps/web/src/styles/no-hardcoded-values.test.ts` 加的例外（只放行 `features/post-listing/PostList.module.css` 的 `.titleLink`，仍要求悬停与聚焦下划线）。依据 owner 2026-12-27 批准的 design D19 与 `site-shell` delta。plan 的改动清单漏了这个测试文件，plan.md 不改。这次是先提交后提问；今后放宽任何检查先问再改。owner 2026-12-28 批准。见 design D20。
- 2026-12-28，协调者决定，见待办 79：`jsx-a11y/no-noninteractive-tabindex` 只在表格容器与代码块 `pre` 两行关闭（`eslint.config.mjs` 不改），两处用 `role="group"`；highlight.js 用实装的 11.11.2（design D8 已改）。owner 2026-12-28 批准这两行 lint 关闭。见 design D21。

### 首屏脚本体积（非 nomodule 的 script[src] 逐个 gzip 求和，上限 153600 字节）

| 页面 | 量时的提交 | 脚本数 | gzip 字节 |
|---|---|---|---|
| 首页 `/` | 203e59f | 6 | 140072 |
| 文章页（最小版，已发布示例文章） | 0b13d3e | 6 | 140008 |
| 文章页（完整版，示例文章含 3 个代码块、宽表格、长链接） | d63df9d | 7 | 140543（比最小版多 535） |
| 文章页（Task 8 预算用例的示例文章） | a47939d | 7 | 140551 |

### 最终检查结果

记录时间：2026-12-28（verify 前收尾之后）。代码提交 `4651690`。以下两条由主控会话自己运行，不是子代理转述。

| 命令（都经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock`） | 结果 |
|---|---|
| `make check` | 退出码 0。接口契约一致；ruff、mypy、ESLint、Prettier、tsc 通过；pytest 155 passed；Vitest 18 个文件 132 passed；前端构建与两个镜像构建通过；deploy 测试通过 102 / 失败 0，`deploy-check 通过`（actionlint 未安装，跳过） |
| `make e2e` | 退出码 0：124 passed、4 skipped（截图用例，未开 `SCREENSHOTS`）；文章页首屏脚本 140566 字节 / 7 个文件 |

`make check` 包含 arch.md §2 的 `make test`、`make typecheck`、`make lint`、`make build`。

### 先失败、后通过

| Task | 改实现前 | 改实现后 |
|---|---|---|
| 1 文章表与迁移 | 只建裸表：5 failed、2 passed（约束用例 `DID NOT RAISE IntegrityError`） | 13 passed；`make test` 后端 92、前端 52 |
| 2 列表接口 | 15 failed、20 passed（接口 404，缺 `etag`） | 42 passed；`make check` 后端 115 |
| 3 详情接口与阅读时长 | 24 failed、37 passed | `make check` 后端 141、前端 53；评审修复轮 10 failed → 75 passed，`make check` 后端 155 |
| 4 首页 | Vitest 6 failed；e2e 25 failed、1 passed | e2e 四个文件 60 passed；`make check` 前端 59 |
| 5 文章地址 | e2e 6 failed、28 passed；`proxy.test.ts` 因模块缺失整套失败 | 23 例；e2e 45 passed；`make check` 前端 82 |
| 6 Markdown 渲染 | 因模块缺失整套失败；去掉消毒后 5 failed | 16 passed；评审修复轮 7 failed → 23 passed，`make check` 前端 105 |
| 7 文章页 | Vitest 11 failed、24 passed；e2e 16 failed、7 passed | Vitest 119 passed；e2e 23 passed |
| 8 手机宽度与脚本体积 | 5 failed、1 passed、3 skipped | 9 passed；全量 e2e 114 passed、3 skipped |
| 9 镜像检查 | 期望取反后 ⑦ 两项失败 | `make web-image-check` 全部通过 |
| 终审修复 | 各项见提交 `0c73382`、`caec71c`（断线用例均临时改坏验证过） | `make check`、`make e2e`（122 passed、4 skipped）、`make web-image-check` 7/7 |

改前就通过的防回归用例，都临时改坏实现确认会失败后还原。有两处例外：

- 脚本体积用例用引入 `rehype-highlight`（189790 字节 > 153600）验证。
- `//other.example/` 的 e2e 无法靠改坏 `proxy.ts` 弄失败（框架在 proxy 之前就规范化了路径），改用换测试输入验证；proxy 自身的行为由单元用例覆盖。

### verify 前收尾（协调者，2026-12-28）

| 项 | 改实现前 | 改实现后 |
|---|---|---|
| 第二次读取失败加 `noindex` | `vitest run src/app/posts`：1 failed、5 passed | 6 passed |
| 读取失败记日志 | `vitest run src/proxy.test.ts src/app`：7 failed、44 passed（没有日志行） | Vitest 全部 132 passed |
| 手机列表间距 | e2e：标题上方 29.95px、下方 18.91px，相差 11.05 | e2e 两个文件 51 passed |
| 任务列表缩进 | e2e：复选框偏右 44px | 同上 |
| 嵌套缩进用例的选择器（评审发现选错条目） | 改坏实现后 `Expected >= 16, Received 0` | 还原后通过 |

防回归断言（成功读取没有 `noindex`、404 和成功读取不记日志）都临时改坏验证过。

评审：通过，1 个 Important（上表最后一行）已在 `4651690` 修复；现有断言与检查没有放宽。

`noindex`：200 的情形只有单元用例证明，没有在运行中的页面上核对。503 页面上 Next 对大于 400 的状态码本来就加 `noindex`，在那里写 e2e 断言删掉本项目代码也不会失败，所以没有加。

### 场景与测试

路径省略前缀 `apps/`。

| 规格 · 场景 | 测试 |
|---|---|
| post-content · 写入一篇完整的已发布文章 | `api/tests/integration/test_post_schema.py`、`test_post_list_api.py` |
| post-content · 不合法的状态或缺失字段；换过 slug 后保留旧值；不能占用用过的 slug；格式不合法；修改正文只更新更新时间；改动首次发布时间 | `test_post_schema.py` |
| post-content · 列表与上下篇里没有未公开文章；直接访问与旧地址都是 404 | `test_post_detail_api.py` |
| post-content · 对外接口不能写入 | `test_post_detail_api.py`、`test_post_list_api.py` |
| post-listing · 按发布时间倒序 | `web/src/app/page.test.tsx`、`web/e2e/post-listing.spec.ts` |
| post-listing · 不靠下划线辨认标题；宽屏两栏；窄屏单栏；卡片样式；超出范围；320px 长标题；无障碍 | `web/e2e/post-listing.spec.ts` |
| post-listing · 日期按上海时区 | `web/src/lib/dates.test.ts`、e2e |
| post-listing · 阅读顺序；第二页；没有文章（页面）；文章数据读不到 | `page.test.tsx`、`post-listing.spec.ts` |
| post-listing · 取最近三篇；没有文章（接口）；参数超限；304；下线后立即生效；curryxu.com 可读取；其他来源不放行；换一个来源；带 Cookie 不改变结果 | `test_post_list_api.py` |
| post-listing · 通配来源被拒绝 | `api/tests/unit/test_config.py` |
| post-reading · 发布后修改过；当天内没有另一天的更新 | `web/src/features/post-reading/Article.test.tsx` |
| post-reading · 正文左对齐 | `web/e2e/post-reading.spec.ts` |
| post-reading · 中英混合；极短与空正文 | `api/tests/unit/test_reading_minutes.py` |
| post-reading · GFM；一级标题；危险内容；安全的 HTML | `web/src/features/post-reading/renderMarkdown.test.tsx` |
| post-reading · 复制代码；剪贴板不可用 | `CopyButton.test.tsx`、`post-reading.spec.ts` |
| post-reading · 目录两个场景；上下篇两个场景 | `Article.test.tsx`、`post-reading.spec.ts`、`test_post_detail_api.py` |
| post-reading · 旧地址 301；健康检查与其他地址；不存在的地址；不合法的 slug；接口不可用；恢复后重试 | `web/e2e/post-address.spec.ts`、`web/src/proxy.test.ts`、`page.test.tsx`、`scripts/check-web-image.sh` |
| post-reading · 地址检查通过后读取失败 | `web/src/app/posts/[slug]/page.test.tsx` |
| post-reading · 详情读取与缓存；下线后立即生效 | `test_post_detail_api.py` |
| post-reading · 320px 与无障碍；脚本体积 | `web/e2e/post-quality.spec.ts` |
| site-shell · 正文链接；导航悬停；导航聚焦 | `web/e2e/site-shell.spec.ts` |
| site-shell · 列表标题静止、悬停、聚焦；分页链接 | `web/e2e/post-listing.spec.ts` |

覆盖偏弱处：中英混合是分段证明的；通配来源只测了配置加载；列表与上下篇没有端到端逐篇打开草稿和下线文章。

### 实现阶段基线自查（对照 design.md「Baseline Compliance」）

不代替验证阶段的核对。

| 条款 | 自查 |
|---|---|
| arch §1 技术栈 / CloudFront | 栈一致；未引入 CloudFront，arch.md 那一行已按 D13 修改 |
| arch §2 绿灯 | 见上 |
| arch §3 分层、接口与数据库约定 | `test_layering.py` 与契约检查通过；分页、problem+json、ETag、迁移只扩展 |
| prod §4 BR-1 | 下线后下一次请求即消失，有用例 |
| arch §4 编码规范 | 读接口带超时；新增配置 `CORS_ALLOW_ORIGIN` 启动时校验；无 `dangerouslySetInnerHTML` |
| arch §5 测试 | 数据库用例连真实 PostgreSQL |
| arch §6 脚本预算 | 见上文体积表；终审修复后 140566，收尾后 140566（`4651690`） |
| arch §6 Lighthouse、LCP | 未验证：仓库没有 Lighthouse CI |
| arch §7 消毒 / CORS | 消毒有用例；CORS 按 D5 例外 |
| design §2、§4、§5 | 样式检查通过，例外见 D20；阅读栏左对齐按 D11 |

规划之后 arch.md 由 v1.3 变为 v1.4（来自 `add-backend-runtime`），与本 change 不冲突，未修订规划。

### 评审

每个 Task 做过一次独立评审；整分支终审 0 个 Critical、1 个 Important（文章标题与上下篇链接手机上不足 44px），连同顺手项在 `0c73382`、`caec71c` 修完，复审 11 项全部解决。

按 owner 2026-12-27 批准的样图对齐（协调者 2026-12-28 指示，plan.md 不改）：摘要与作者简介用 `fg-2`；「最新文章」下加 1px 分隔线；上一篇、下一篇在 640px 以上两栏、下一篇右对齐，标签单独一行、去冒号；任务列表去圆点。

改过的既有断言：`renderMarkdown.test.tsx` 两条（代码块头部文本多了「复制」）；`proxy.test.ts` 的 `//other.example` 期望改为 `/other.example`；`Article.test.tsx` 导航文本去掉两个冒号；`public-pages.spec.ts` 去掉两条 `Cache-Control` 断言（plan D7）。

### 已知问题

- proxy 检查通过后页面第二次读取失败时，返回 200 加失败文案（D6 两次读取固有），带 `noindex`；规格已补场景，owner 2026-12-28 批准。
- 数据库只保证至多一个当前 slug。
- 嵌套极深的 Markdown 抛 `RangeError`；阅读时长正则有两个边角（属性空白跨空行、大量未闭合注释时变慢）。二者都只有作者能触发。
- 正文里写原始 HTML 占用 id `footnote-label` 时，「脚注」会进目录。
- 读取超时在日志里记成 `DOMException`，看不出是超时。
- 页头、页脚链接手机上不足 44px（改动前就如此）。
- 查询串只是不进后端日志。网页容器连不上后端时，Next 自带的转发会把完整地址（含查询串，不含 Cookie）写进错误日志。第一步上线时就是这样，本次不改：不是本次引入，只在后端出故障时出现，公开接口的查询参数只有页码和每页条数，日志在 owner 自己的 AWS 账号里；要改就得改写全局 console 或换掉转发方式，风险大于收益。以后处理，见待办 91。

### 尚未验证

- 线上环境：ALB 对响应头的透传、独立镜像除 ⑦ 以外的行为；还没有写作界面，文章页无法做线上验收。
- Lighthouse、LCP；真机。

### owner 的批准（2026-12-28）

待办 79，说明与问题在事件 e1977，回答在事件 e1980。原话：

- 「第二步的截图和代码看过，那几件事也认可，可以通过验证关卡吗」→「通过，按建议做」
- 「修好并复查通过后，可以直接推送分支并开 PR 吗」→「可以，复查通过就推送并开 PR」

- **owner 已看过代码。**
- tasks.md 4.3：owner 看过手机截图，没有提出要改的地方。看的是 `fa1394f` 时的截图；之后的「还没有文章」居中与翻页居中，在问 owner 的说明里写明了。
- 认可的事项记为「协调者决定，owner 2026-12-28 批准」：样式检查例外（D20）、两行 lint 关闭（D21）、第二次读取失败可以回 200、读取失败留日志。
- 访问日志去掉查询串、回滚说明、两处居中写在同一条说明的「正在改」里，不在上面四项内：协调者决定，e1977 已告知 owner，owner 2026-12-28 通过时没有提异议。日志这一项告知时没说明只限后端，已在 e2005 向 owner 更正。
- D22、D24 及其余标「Agent 自定」的细节仍是 Agent 自定，不算 owner 批准过。

### verify 之后的修改（协调者决定，2026-12-28，见待办 79）

代码提交到 `1a60026`，之后只改文档。这一节是实现证据，不是验证结论，待做 verify 的会话复查。

| 项 | 改实现前 | 改实现后 |
|---|---|---|
| W1 带斜杠的接口地址 | 集成测试 3 条 `307 == 404`；e2e 1 条 307，`location` 为 `http://127.0.0.1:8100/…` | 通过 |
| W3 访问日志查询串 | 记录为 `GET /healthz?x=secret HTTP/1.1`；改过测试写法后临时拆掉过滤器再次确认失败 | 只有路径；5 passed |
| S1 畸形嵌套 | 5 条服务端与浏览器结构不一致；第一版修法让 `<pre>` 开头换行丢失（防回归用例失败） | `src/features/post-reading` 38 passed |
| S2 404 不记日志 | 防回归用例：改前通过；临时删掉那一行后 3 failed | 还原后 3 passed |
| 样图对齐（空状态、读取失败、翻页居中） | e2e 5 条失败（颜色 `rgb(15, 16, 17)`，偏离中线 53 至 366px） | 通过 |
| W2、S3、S4 | 只改文档 | — |

| 命令（都经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock`） | 结果 |
|---|---|
| `make check` | 退出码 0：pytest 159、Vitest 19 个文件 141、deploy 102/0；actionlint 未安装，跳过 |
| `make e2e SCREENSHOTS=1` | 退出码 0：134 passed（含截图用例）；文章页首屏脚本 140566 字节 / 7 个文件 |

#### 第 2 轮（复查的 R1–R3，2026-12-28）

R1、R3 只改说法。R2 改代码与用例。

| 项 | 改实现前 | 改实现后 |
|---|---|---|
| R2 代码块开头的空行（1、2、3 个；页面文字与复制内容） | `renderMarkdown.test.tsx` 25 failed、34 passed；Chromium 里围栏代码块少行 | 59 passed；`post-reading.spec.ts` 22 passed |
| 手写 `<pre>` 开头有空行又带行内标签 | 往返用例失败；只拆掉 `span` 包装时 Chromium 报 `Minified React error #418` | 通过 |
| 手写 `<pre>` 直接接文字（防回归） | 改前通过；临时拆掉补换行后 2、3 个空行的两条失败 | 还原后通过 |

只有一个空行的围栏代码块（```` ``` ````、空行、```` ``` ````）显示为空：remark 把它和空代码块解析成同一个值 `""`，不是 HTML 解析器丢的。

| 命令（都经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock`） | 结果 |
|---|---|
| `make check` | 退出码 0：pytest 159、Vitest 19 个文件 171、deploy 102/0；actionlint 未安装，跳过 |
| `make e2e E2E_ARGS="e2e/post-reading.spec.ts --reporter=line"` | 退出码 0：22 passed。完整的 `make e2e` 留给复查的会话 |

## OpenSpec Verify

- 时间：2026-12-28（+0800）；commit：`fa1394f`（含 `origin/main` 7093215）；新上下文：是，验证者未参与实施；只核对和记录，没有改代码，没有归档。
- 方式：读产物与实现；`make check`、`make e2e`；另用本分支与 `origin/main` 的生产镜像加 PostgreSQL 16.16 起临时容器做黑盒探测与 Chromium 实测。探测脚本在仓库外，不入库。

### 记分

| 维度 | 结果 |
|---|---|
| Completeness | 任务 13/14；需求 25 条（新增 24、修改 1）都有实现 |
| Correctness | 25/25 有实现；66 个场景按上文「场景与测试」有对应用例，偏弱处同上文 |
| Coherence | 基本遵循；与 D6 有一处不符（W1） |

`openspec validate add-post-reading --strict`：通过。

### 检查

| 命令（经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock`） | 结果 |
|---|---|
| `make check` | 一次通过：pytest 155、Vitest 18 个文件 132、deploy 102/0；actionlint 未安装，跳过 |
| `make e2e` | 一次通过：124 passed、4 skipped（截图用例） |

### CRITICAL（1）

| # | 问题 | 处理 |
|---|---|---|
| C1 | `tasks.md:27` 任务 4.3 未完成：owner 对手机截图的回复还没有记录 | 等 owner 回复 |

### WARNING（3）

| # | 问题 | 处理 |
|---|---|---|
| W1 | `apps/api/app/main.py:35`：`/api/v1/posts%2F`、`/api/v1/posts/<slug>%2F` 经站点返回 307，`Location` 是 `http://127.0.0.1:8000/…`，把容器内部地址带给访客（违反 D6「Location 必须指向本站」）。第一步镜像对同一地址返回 404，是本 change 加了路由后出现的。建议关掉后端的斜杠跳转（`redirect_slashes=False`）并补用例 | 待答复 |
| W2 | `design.md:191`、`deploy/README.md:456-472` 都没写「不要整体 revert 已执行过的迁移文件」。实测：库在 0006 时，不含 0006 的代码树跑迁移报 `Can't locate revision identified by '0006'`，之后的发布会停在迁移这一步（线上仍是旧版本） | 待答复 |
| W3 | `apps/api/app/core/logging.py:49`：后端访问日志带查询串（实测 `GET /api/v1/posts?utm=…` 原样记下，只有 `secret=` 这类键值会打码）。记录方式来自第一步，本 change 起有了公开读接口。网页容器日志没有查询串 | 待答复 |

### SUGGESTION（5）

| # | 问题 | 处理 |
|---|---|---|
| S1 | `apps/web/src/features/post-reading/renderMarkdown.tsx:128-129`：畸形嵌套 `<math><mtext><table><mglyph><style>…` 使文章页报 React 418（服务端与浏览器结果不一致）；没有脚本执行，只有作者能写出 | 待答复 |
| S2 | `apps/web/src/lib/read-failure.ts:17`：删掉「404 不记日志」这行，`proxy.test.ts` 与 `src/app` 的 51 条仍全过；只有首页读列表回 404 时靠它，没有用例 | 待答复 |
| S3 | 本文件「场景与测试」把 `renderMarkdown.test.tsx` 写在 `features/post-reading/markdown/` 下，实际没有 `markdown/` 这层 | 待答复 |
| S4 | 改两条既有断言的裁定、按样图对齐的指示只记在本文件，没进 `design.md` 的 Decisions | 待答复 |
| S5 | `apps/api/alembic/versions/20261227_0006_posts.py:80-86`：库只保证至多一个当前 slug，规格要求恰有一个（design Risks 已记） | 留给写作后台 |

### 十二项重点核对

1. **草稿与下线不外泄：通过。** 首页、第 2 页及其 RSC 数据、列表接口、详情、上下篇都没有；6 个草稿、下线及其旧地址在 11 种请求方式下（直连与经站点、带斜杠与否、HEAD、POST、RSC、预取、伪造子请求头等）状态码、响应头、正文与从未存在的地址一致。下线后下一次请求即消失，带旧 ETag 也一样。POST/PUT/PATCH/DELETE 返回 405。未比较响应耗时。
2. **消毒：通过。** 48 段攻击样本加 5 段嵌套写法，在生产构建的页面上没有脚本执行；DOM 里没有 script、事件属性、`javascript:`/`data:` 地址、svg、math、iframe、form、srcset；作者的 id、name 都带 `user-content-` 前缀，页面自身 id 无重复。作者的图片地址照常发请求（D12），`class="sr-only"` 可让标题不可见。另见 S1。
3. **地址与状态码：301、308、404、503 通过；一处泄露内部地址（W1）。** 带 `//`、`%2F`、`..`、超长、大写、查询串及伪造 `X-Forwarded-Host` 的地址都没有跳到别的网站。`/healthz`、`/healthz/`、`/api/v1/`、`/api/v1/x/`、`/api/v1`、`/login/`、`/api/readyz/` 与第一步镜像逐一对照一致。
4. **跨站读取：通过。** 12 种来源（含子域、`null`、`*`、带端口或斜杠的变体）乘 9 类请求，只有 `https://curryxu.com` 对列表接口的 GET（200 与 304）得到放行头，任何响应都没有 `Access-Control-Allow-Credentials`。
5. **隐私：部分通过。** 产品代码不读 `cx_access`；带与不带 Cookie，首页、文章页、接口的响应头和正文一致，没有 `Set-Cookie`；日志里没有 Cookie 和请求头。查询串见 W3。
6. **迁移：升级与回退通过；文档缺一句（W2）。** PostgreSQL 16.16 上 0005 → 0006 成功；只跑迁移时旧版本不重启和重启后都正常；换新版本再退回第一步镜像也正常。
7. **发布：通过。** 本地对新版本跑 `deploy/smoke.sh`，6 项通过；`http-redirect` 是 ALB 行为，本地没有 HTTPS 入口，未验证。`release.sh`、`rollback.sh`、`smoke.sh`、CI 角色与 infra 模板没有改动；`app.yaml` 只多 `CORS_ALLOW_ORIGIN`，不需要重跑 infra 或 ci-role。
8. **放宽的检查：成立。** 样式检查只放行一个文件里的 `.titleLink`，仍要求悬停与聚焦下划线，并有自检；lint 只关两行，配置未改；删掉的两条 `Cache-Control` 断言在主规格里没有对应要求（D7）。原首页单一 h1 的断言在新用例里保留。没有发现别处放宽。
9. **改前就通过的用例：抽查 8 条，7 条改坏后失败**（更新时间、未公开旧地址 404、空正文 1 分钟、主机加端口、段落内 style、成功读取无 `noindex`、重试链接），第 8 条见 S2；均已 `git restore`。`noindex` 已在运行中的生产页面核对：用假后端让第一次读成功、第二次失败，得到 200、`noindex`、失败文案、不含标题。
10. **版式：** 320px 浅深两色无横向滚动，axe 无 serious/critical；200% 字号不溢出；键盘可达且焦点环可见。深色下可读，未勾选的禁用复选框偏淡。与样图仍看得见的差别：代码块头部（样图语言名在左、「复制」是右侧链接色文字、下有分隔线；实现两者靠右、带边框按钮、无分隔线、代码上方留白大）；空状态（样图居中、次要色；实现靠左、正文色）；只有一页时样图仍有「第 1 页」，实现不显示，分页样图居中、实现靠左；手机首页标题与摘要间距更大；手机上下篇样图两栏、实现上下排；电脑目录卡样图与标题顶对齐、实现与正文顶对齐；手机收起的目录框更高。
11. **依赖：通过。** 实装版本与 design 表一致（highlight.js 11.11.2 为 BSD-3-Clause，其余新增直接依赖 MIT）；`pnpm audit` 无已知漏洞；浏览器脚本里没有渲染器代码（仅 CSS 有高亮类名）。自量首屏脚本：首页 140008、文章页 140566 字节。
12. **决定来源：通过。** D20、D21、D23 写「协调者决定」，规格补句写「协调者建议……待 owner 在 G2 确认」，D22、D24 写「Agent 自定」，都没有写成 owner 的决定。

### 结论

1 项 CRITICAL（等 owner 回复截图）、3 项 WARNING、5 项 SUGGESTION。现在不能归档。

## Baseline Compliance

对照 `docs/baseline/arch.md` 代码规范与 `docs/baseline/design.md` 界面规范，`fa1394f`。

| 条款 | 结果 | 依据 |
|---|---|---|
| arch §3 分层与依赖方向 | 符合 | SQL 只在 `repositories.py`；`content` 只依赖 `core`；`test_layering.py` 通过 |
| arch §3 前端结构与接口客户端 | 符合 | `features/` 经 `index.ts`；读接口经生成客户端 |
| arch §3 接口约定 | 符合 | 分页、problem+json、ETag、`Cache-Control`；只新增两个 GET |
| arch §3 数据库约定 | 符合 | `timestamptz`、时间列、外键索引、只扩展 |
| arch §4 Python / TypeScript | 符合 | ruff、mypy、ESLint、Prettier、tsc 通过；调用后端 3 秒超时；无 `dangerouslySetInnerHTML`；配置启动时校验 |
| arch §4 日志 | 有欠缺 | 页面日志只有约定字段；后端访问日志带查询串（W3） |
| arch §5 测试 | 符合 | 数据库用例连真实 PostgreSQL；场景有用例 |
| arch §6 脚本预算 | 符合 | 140566 ≤ 153600 |
| arch §6 Lighthouse、LCP | 未验证 | 仓库没有 Lighthouse CI |
| arch §7 消毒、依赖 | 符合 | 见上第 2、11 项 |
| arch §7 CORS | 按已批准偏离 | D5 |
| design §2 令牌 | 符合 | 样式检查通过；新增只有两个宽度令牌 |
| design §4、§5 阅读栏、图片尺寸 | 按已批准偏离 | D11、D12 |
| design §5 链接、文章卡片、目录、代码块、分页 | 符合 | 列表标题按 D19；代码块右上角语言与复制 |
| design §6 状态与状态码 | 符合 | 空、读取失败、404、503；第二次读取失败回 200 待 owner 确认（D23） |
| design §7 可访问性 | 基本符合 | axe、键盘、焦点环通过；页头页脚链接手机上不足 44px（改动前就如此）、重试链接宽度不足 44px |
| design §8 响应式 | 符合 | 320px 无横向滚动；只在 Chromium 上测，Firefox、Safari、真机未验证 |
| design §9 文案 | 符合 | 简体中文，日期 `YYYY-MM-DD` |
| design §10 走查清单 | 已核对 | 上列各项；中文标题没有等宽字体；本 change 的样式没有动效；标题层级跳级与否取决于作者正文 |

## OpenSpec Verify（第 2 次）

- 时间：2026-12-28（+0800）；commit：`ab3ee13`（含 `origin/main` 7093215）；只查 `a1d9bc3` 之后的 9 个提交和受影响处。新上下文：部分——验证者没有参与实施和修改，但派发过第 1 次验证、读过其结论。
- 上文第 1 次记录和 Baseline Compliance 里的「待 owner 确认」是当时的状态：owner 已于 2026-12-28 答复（待办 79 事件 e1980：通过 G2，复查通过就推送并开 PR）。
- 方式：读改动；`make check`、`make e2e` 各一次；`ab3ee13` 的生产镜像加 PostgreSQL 16.16 临时容器做黑盒探测与 Chromium 实测（探测脚本与第 1 次同一批攻击样本，在仓库外，不入库）；逐项改坏实现看测试是否失败，之后 `git restore`。

### 检查

| 命令（经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock`） | 结果 |
|---|---|
| `make check` | 一次通过：pytest 159、Vitest 19 个文件 141、deploy 102/0；actionlint 未安装，跳过 |
| `make e2e` | 一次通过：130 passed、4 skipped（截图用例） |

### CRITICAL（0）

### WARNING（2）

| # | 问题 | 处理 |
|---|---|---|
| R1 | `apps/web/next.config.ts:26-27`：后端连接失败时（`ECONNREFUSED`、后端回 500 后复用连接的 `ECONNRESET`），网页容器的错误日志记下 `Failed to proxy <内部地址>/…?<完整查询串>`。实测数据库停掉后 6 次请求记 3 条，日志里没有 Cookie。这是第一步就有的行为（`origin/main` 的网页镜像同样记），不是本轮引入；但 owner 被告知「问号后面的内容不再记进服务器日志」，只对后端日志成立。第 1 次记录第 5 项「网页容器日志没有查询串」不对 | 待答复 |
| R2 | `apps/web/src/features/post-reading/renderMarkdown.tsx:43-55`：代码块开头的空行，重建又多吃一个。`<pre>` 里第一个子节点是元素时没有补换行：两个空行开头的围栏代码块，`a1d9bc3` 保住一行，现在全丢；`<pre><b>⏎…`、`<pre><code>⏎⏎…` 同样各少一行。单个空行开头的围栏代码块在 `a1d9bc3` 就已丢（原有问题）。与 D27「开头的换行先补一个以免被吃掉」不符；现有用例只覆盖 `<pre>` 直接接文本 | 待答复 |

### SUGGESTION（2）

| # | 问题 | 处理 |
|---|---|---|
| R3 | 本文件第 147 行把「访问日志去掉查询串、回滚说明、两处居中」记为 owner 批准。e1977 里这三项写在「正在改」的说明里，问题中的「那几件事」指另外列出的四项；owner 在同一条消息上回答「通过，按建议做」。建议改记为「已告知 owner，owner 通过时没有提异议」 | 待答复 |
| S5 | 第 1 次遗留：库只保证至多一个当前 slug | 留给写作后台 |

### 复查结果

1. **W1 已修复。** 生产构建上 `%2F`、`%2f`、结尾斜杠、双斜杠各写法的响应头和接口响应正文都没有 `127.0.0.1`、`localhost`；301、308 照旧；api-proxy 用例与 `make e2e` 通过。后端直连 `/healthz/`、`/readyz/` 为 404；ECS、ALB、镜像 `HEALTHCHECK`、compose、发布与冒烟脚本用的都是不带斜杠的地址。
2. **W3 后端部分已修复。** 访问日志只有方法、路径、状态码，数据库停掉时的后端日志也没有查询串；脱敏过滤器仍在（拆掉后用例失败）。网页容器见 R1。
3. **W2 已修复。** README 与 design 的说法与 `release.sh` 先迁移后发应用、`rollback.sh` 不跑迁移一致，和第 1 次实测的 `Can't locate revision` 一致。
4. **S1 已修复，带出 R2。** 第 1 次的攻击样本在生产构建上重跑：没有脚本执行，没有 script、svg、math、iframe、form、srcset、事件属性和 `javascript:`/`data:` 地址，页面 id 无重复。154 篇嵌套结构页面在 Chromium 里没有 React 418 和其他控制台错误。复制按钮和目录跳转正常。
5. **S2、S3、S4 已改对。** 改坏实现后失败：`redirect_slashes`（集成 3 条、e2e 1 条）、查询串过滤器（1 条）、重建（5 条）、`<pre>` 补换行（1 条）、404 不记日志（3 条）、两处居中（e2e 5 条）。
6. **owner 答复记录：** 原话、事件号、4.3 与「Agent 自定不算批准」记得准确；措辞见 R3。
7. **居中与截图：** 320、375、1280 宽浅深两色，空状态、分页第 1/2 页、读取失败、文章页都没有横向滚动，axe 无 serious/critical，居中偏差 0px。

### 结论

0 项 CRITICAL、2 项 WARNING、2 项 SUGGESTION。按派发要求，有 WARNING 即停：不归档、不推送、不开 PR。

## OpenSpec Verify（第 3 次）

- 时间：2026-12-28（+0800）；commit：`2a1068e`（含 `origin/main` 7093215）；只查 `06185d0` 之后的 2 个提交和受影响处。新上下文：部分——验证者没有参与实施和修改，但做过第 2 次复查。
- 方式：读改动；`make check`、`make e2e` 各一次；生产镜像加 PostgreSQL 16.16 临时容器，Chromium 实测与黑盒探测（脚本在仓库外，不入库）；改坏实现看测试是否失败，之后 `git restore`。

### 检查

| 命令（经 `lockf -k -t 3600 /tmp/curryxu-full-check.lock`） | 结果 |
|---|---|
| `make check` | 一次通过：pytest 159、Vitest 19 个文件 171、deploy 102/0；actionlint 未安装，跳过 |
| `make e2e` | 一次通过：131 passed、4 skipped（截图用例） |

### CRITICAL（0）、WARNING（0 条未处理）、SUGGESTION（1 条新增）

| # | 问题 | 处理 |
|---|---|---|
| T1 | `apps/web/src/features/post-reading/renderMarkdown.tsx` 的 `textOf`：手写 `<pre>` 里用 `<br>` 换的行，页面上有，复制结果里没有。本轮之前就如此，Markdown 围栏代码块不受影响 | 建议写作后台开放前顺手处理 |

### 本次复查

1. **R2 已修复。** 112 个用例（围栏有无语言、波浪线、列表、引用、引用里的列表、只有空行；手写 `<pre>` 配 `code`、`b`、`br`、`span`、行内标签、表格、`details`；1–3 个换行，各带 CRLF 版本）页面文字与复制内容都和原文一致（CRLF 原文复制出来仍是 CRLF），控制台无报错。写在其他 HTML 块里的 `<pre>` 用换行实体测，因为空行会结束那种块。围栏里只有 1 个空行显示为空，按已接受的例外。
2. **手写 `<pre>` 开头空行加行内标签：** 生产构建上不丢行，无 418。
3. **消毒没有减弱：** 同一批攻击样本重跑，没有脚本执行、禁用节点、事件属性、`javascript:`/`data:` 地址和无前缀的作者 id；154 篇嵌套结构页面无控制台报错。
4. **R1 的说法与实测一致：** 后端正常时，跨空闲超时点的 32 次请求网页日志没有查询串；数据库停掉时记到；后端日志始终没有。理由成立。
5. **R3 记录准确：** 三项记为「已告知，通过时没有提异议」，与 e1977、e1980 一致；更正与 e2005 一致。
6. **改坏即失败：** 拆掉第一次解析前的补换行（14 条）、重建前的补换行（26 条）、`span` 包装（单元 1 条；e2e 1 条报 React 418）。
7. W1 复测仍无内部地址；`/healthz`、`/readyz` 不变。

### 第 1、2 次各条的处理结果

| 条目 | 结果 |
|---|---|
| C1 任务 4.3 | 已完成：owner 看过截图（e1980） |
| W1 带斜杠的接口地址 | 已修（`3707265`），第 2 次核实 |
| W2 迁移文件警告 | 已修（`a2af9fa`），第 2 次核实 |
| W3 查询串进后端日志 | 已修（`818f708`）；网页容器部分见 R1 |
| S1 畸形嵌套报 418 | 已修（`50d5e66`），第 2 次核实 |
| S2 404 不记日志缺用例 | 已修（`f5b7d5a`） |
| S3 测试路径写错 | 已修（`666b9b0`） |
| S4 两项决定没进 design | 已修（D25） |
| S5 当前 slug 只保证至多一个 | 接受：留给写作后台，`add-author-api` 规格要求每篇发布过的文章恰有一个当前 slug |
| R1 网页容器错误日志记查询串 | 接受：第一步起就如此，只在后端故障时出现，理由见 design D26；owner 已收到更正（e2005），待办 91 |
| R2 代码块开头空行 | 已修（`7b32e22`）；单个空行且无其他内容的围栏显示为空，接受：remark 把它与空代码块解析成同一个值 |
| R3 批准措辞 | 已修（`2a1068e`） |

### 结论

没有 CRITICAL，没有未写明理由的 WARNING。可以归档。

## Baseline Compliance（复查后，`2a1068e`）

只写与上面 `fa1394f` 那张表不同的地方，其余不变。

| 条款 | 结果 | 依据 |
|---|---|---|
| arch §4 日志 | 符合 | 结构化 JSON 与脱敏不变；基线禁记的是密码、令牌、手机号、证件号与完整请求体。后端访问日志已不记查询串（W3）；网页容器连不上后端时仍记完整地址，基线未禁止，已接受并向 owner 说明（design D26、待办 91） |
| design §6 状态与状态码 | 符合 | 第二次读取失败回 200：协调者决定，owner 2026-12-28 批准（e1980） |
| arch §5 测试 | 符合 | pytest 159、Vitest 171、e2e 131 passed |

没有未批准的偏离。

## 推送后的 CI 失败与修复（2026-12-28）

- PR #7 的 `ci / e2e` 在 `5f34fff` 上失败 1 条（130 passed、1 failed）：`post-listing.spec.ts`「手机上一行与两行标题的间距一样」，标题上方 17px、下方 18.09px，容差 1px。`check`、`security`、`sdd-check` 通过。
- 原因：标题行高 17px × 1.3 = 22.1px 是小数，Linux 字体的文字内容高 19px，上半行距向下取整，下方多出 1.09px。macOS 上量不出来，所以本机三次复查都没发现。本机 Linux 容器（Playwright 镜像）里复现出同一组数值。
- 修法：`PostList.module.css` 的 `.heading` 行高取整到整数像素（`round()`，22px）。测试与容差不改。同一容器里改后为 17px、18px。来源：Agent 自定。
- 本机 `make check`（pytest 159、Vitest 171、deploy 102/0，actionlint 跳过）与 `make e2e`（131 passed、4 skipped）通过。未推送，CI 未重跑。
