# Verification: add-post-reading

## Implementation Evidence

### 协调者决定

- 2026-12-28，协调者决定，见待办 79：接受提交 `203e59f` 给 `apps/web/src/styles/no-hardcoded-values.test.ts` 加的例外（只放行 `features/post-listing/PostList.module.css` 的 `.titleLink`，仍要求悬停与聚焦下划线）。依据 owner 2026-12-27 批准的 design D19 与 `site-shell` delta。plan 的改动清单漏了这个测试文件，plan.md 不改。这次是先提交后提问；今后放宽任何检查先问再改。G2 请 owner 一并确认。见 design D20。
- 2026-12-28，协调者决定，见待办 79：`jsx-a11y/no-noninteractive-tabindex` 只在表格容器与代码块 `pre` 两行关闭（`eslint.config.mjs` 不改），两处用 `role="group"`；highlight.js 用实装的 11.11.2（design D8 已改）。见 design D21。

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
| post-reading · GFM；一级标题；危险内容；安全的 HTML | `web/src/features/post-reading/markdown/renderMarkdown.test.tsx` |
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

- proxy 检查通过后页面第二次读取失败时，返回 200 加失败文案（D6 两次读取固有），带 `noindex`；规格已补场景，待 owner 在 G2 确认。
- 数据库只保证至多一个当前 slug。
- 嵌套极深的 Markdown 抛 `RangeError`；阅读时长正则有两个边角（属性空白跨空行、大量未闭合注释时变慢）。二者都只有作者能触发。
- 正文里写原始 HTML 占用 id `footnote-label` 时，「脚注」会进目录。
- 读取超时在日志里记成 `DOMException`，看不出是超时。
- 页头、页脚链接手机上不足 44px（改动前就如此）。

### 尚未验证

- tasks.md 4.3：owner 对手机截图的回复（截图在 `.superpowers/shots/`，不进仓库）。
- 线上环境：ALB 对响应头的透传、独立镜像除 ⑦ 以外的行为；还没有写作界面，文章页无法做线上验收。
- Lighthouse、LCP；真机。
