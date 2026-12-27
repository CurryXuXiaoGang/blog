# Design

## Context

动机见 proposal.md。按三个前置 change 的规划写（2026-12-27）：`add-backend-runtime`（实施中）、`add-post-reading`（已批准）、`add-author-api`（已提交 7866014，接口以它 design.md「给写作页面的接口约定」为准，含单篇 `readingMinutes`）。三者都还没有进本分支。

登录约定取自 curryxu 仓库 `docs/contracts/login.md` 第 3 版与协调方给的 `amr` 约定，对方未上线。页面形态以主人看过的样图为准。

## Goals / Non-Goals

**Goals:** 作者在电脑和手机上写、预览、发布；任何情况下不丢输入。

**Non-Goals:** 见 proposal.md。另外不改后端、部署模板与脚本，不新增渲染接口，不做 Service Worker。

## Decisions

**D1 编辑器用原生 `<textarea>`。**

| 方案 | 版本与许可证 | 依赖与体积 | 手机中文输入法与无障碍 |
|---|---|---|---|
| **textarea（选）** | — | 无依赖，0 | 浏览器原生 |
| `codemirror` | 6.0.2，MIT | 7 个 `@codemirror/*` 直接依赖；gzip 体积没有实测 | 自绘编辑区（contenteditable），需在真机验证 |
| `@uiw/react-md-editor` | 4.2.8，MIT | 解包约 4.96 MB，另带自己的预览渲染器；gzip 体积没有实测 | 内部仍是 textarea；自带渲染器与发布后不一致 |

版本与许可证取自 npm（2026-12-27）。输入法与无障碍两列的库评价是按其实现方式的判断，没有实测。——理由：零依赖、不丢原生输入行为；Markdown 语法高亮不值这些代价——来源：Agent 自定（协调）：比较并倾向 textarea——依据：arch §4、§7 依赖。

**D2 页面与取数。** `/write`（列表，`?page=N`）与 `/write/edit`（`?id=`；无 `id` 是新文章）。两页是服务端渲染的空壳（动态渲染，只读环境变量 `AUTH_SERVICE_URL` 并作为属性传给客户端组件，不读任何请求 Cookie 与请求头），数据由浏览器经生成的客户端同源请求 `/api/v1/admin/`。`robots: noindex, nofollow`。`proxy.ts` 不改。——备选：`/write/[id]`（新文章首次保存要换路由，组件重挂载丢状态）；服务端取数（要在 Next 里读 `cx_access`）——来源：Agent 自定（协调）：外壳无内容、服务端不读 Cookie、noindex；两个地址与查询参数为 Agent 自定——依据：隐私承诺、arch §3。

**D3 身份与续期放 `lib/`。** `lib/login.ts`：续期（单飞）与登录链接；`lib/admin-api.ts`：调用生成客户端，把结果归成固定几类（需登录、需两步验证、非作者、续期后仍 401、身份服务不可用、冲突、字段错误、不存在、网络等）。续期请求：`POST <AUTH_SERVICE_URL>/api/auth/refresh`，`credentials: 'include'`，无请求体、无自定义头、不带 `X-Client`（不触发预检）。按 login.md 核对：续期接口对博客来源开放带凭证的 CORS；`Origin` 名单含三个站；`blog.curryxu.com` 到 `curryxu.com` 是同站，`cx_refresh`（`SameSite=Strict`、`Path=/api/auth`）会带上；新 `cx_access` 的 `Domain=curryxu.com`，博客同源请求能带上。博客没有设内容安全策略，不拦这个跨域请求。以上是按约定推断，上线后实测（Workflow follow-up）。——来源：Agent 自定（协调）：续期一次、各状态显示什么、链接由读者点击；分层与单飞为 Agent 自定——依据：arch §3、§4。

**D4 新文章首次有内容才创建。** 四项全空不调 `POST`。创建成功后 `history.replaceState` 到 `?id=`。——备选：点「写新文章」就创建（没有删除功能，会攒空草稿）——来源：Agent 自定。

**D5 保存控制器。** 一篇文章一个控制器，所有写请求（保存、发布、下线、放弃）排成一队，各用上一次响应的 `version`。停输 3 秒保存，连续输入最迟 30 秒；组字期间不保存；响应只更新版本与状态，不回写输入框。网络错误后在下一次改动、`online` 事件或手动点击时重试；冲突、需登录、无权时停止自动保存。转入后台时立即保存一次。——备选：只手动保存——来源：Agent 自定（协调）：自动加手动、状态可见；时间值与重试条件为 Agent 自定——依据：design §6。

**D6 本机备份用 `localStorage`。** 键 `cx-write:backup:<id 或 new>`，值只有四个内容字段、`baseVersion`、`changedAt`。停输 1 秒写，`visibilitychange`、`pagehide` 时立即写；内容与服务器一致时删。只有身份校验通过、文章载入后才提示恢复。恢复时沿用 `baseVersion`，服务器若已变就自然走冲突界面。——备选：IndexedDB（异步，页面被回收前不一定写完）；`sessionStorage`（关标签页即丢）——来源：Agent 自定（协调）：本地备份、只存内容、保存即清、提示恢复——依据：BR-9。

**D7 离开确认。** `beforeunload`，加 `window` 捕获阶段的链接点击拦截（页眉的链接是客户端路由，不触发 `beforeunload`）。写作页内部链接用普通 `<a>`。iOS Safari 不保证弹出确认，靠 D6 兜底。——来源：Agent 自定——依据：design §6。

**D8 冲突界面。** 收到 409 `version_conflict` 后读最新内容，就地列出有差异的字段（别处版本与本机内容上下两块只读文本，手机同样），按钮「用本机内容覆盖」（用最新版本号保存）与「改用别处的版本」。本机没有未保存内容时只刷新并说明「内容已在别处改过，请确认后再操作」。不做行级 diff。——备选：自动合并——来源：Agent 自定（协调）：不覆盖、看到两边、作者选——依据：arch §3。

**D9 预览在浏览器里用同一个渲染器。** 点「预览」时动态加载预览组件，它引用 `features/post-reading` 的 `renderMarkdown`。`add-post-reading` 的管线全是纯 JS 包，可在浏览器运行；Task 1 核对实现里没有服务端专用代码。为「样子和发布后一样」，从文章页抽出纯展示组件 `ArticleView`（标题、日期、阅读时长、目录、正文），文章页与预览共用，文章页输出不变。先保存再预览，`readingMinutes` 取保存响应；保存失败时预览当前输入、不显示时长。预览不含上一篇下一篇与更新日期。——备选：新增服务端渲染接口（要让 Next 或后端再处理一次身份）；另写一份前端渲染（两套消毒规则）——来源：Agent 自定（协调）：复用渲染器、按需加载；抽 `ArticleView`、链接开新标签为 Agent 自定——依据：BR-5、arch §3、§4。

脚本体积（估计，没有实测）：预览按需块 gzip 约 100–150 KB（解析与消毒管线加常用语言高亮）；不预览时写作页比文章页多不超过约 30 KB。文章页 150 KB 预算不适用于写作页，原有的文章页体积测试须照过。Task 9 量实际值记入 verification.md。

**D10 按钮与读者看到什么。**

| 按钮 | 页面做什么 | 读者看到 |
|---|---|---|
| 保存修改、保存草稿、自动保存 | `PUT` | 不变 |
| 预览 | 保存后本地渲染 | 不变 |
| 发布、更新 | 确认 → 保存 → `publish` | 立即是新内容；地址有变则旧地址从此 301 |
| 放弃修改 | 确认 → 等在途请求 → `discard` → 用响应替换输入框 | 不变 |
| 下线 | 确认 → 保存 → `unpublish` | 404 |

未发布的修改存在 `add-author-api` 的 `post_working_copies`；本 change 不加表、不加字段。改地址只进工作稿，发布时才生效。发布时间只在首次发布确定，确认框文案按 `publishedAt` 是否为空区分。确认框用原生 `<dialog>`；请求中按钮不可用，防连点。——来源：Agent 自定（协调补充要求）——依据：BR-2、BR-4、design §6。

**D11 缺替代文字提示。** 发布确认框里统计正文中替代文字为空的 Markdown 图片与无 `alt` 的 `<img>`，只提示。——来源：Agent 自定——依据：design §7。

**D12 手机操作条。** 窄于 1024px 时「发布 / 更新」「保存」与保存状态放在固定于可视区底部的操作条；其余按钮在正文下方。页面声明 `interactive-widget=resizes-content`，并用 `visualViewport` 补偿 iOS 键盘遮挡；`scroll-padding-bottom` 避免挡住焦点。≥1024px 按样图右侧卡片。——备选：按钮只放正文下方（样图画法，长文时要滚到底，输入法弹出时够不着）——**与样图的差别**——来源：Agent 自定——依据：design §7、§8。

**D13 测试用假登录服务。** `apps/web/e2e/fake-auth/server.mjs`（只用 `node:crypto` 与 `node:http`）：启动时生成 RSA 密钥，提供 JWKS、按测试 Cookie 值决定结果的续期接口（带与真实服务相同的 CORS 与 Cookie 属性），和签发各类令牌的测试端点。由 Playwright `webServer` 起。api 容器经 `host.docker.internal` 取公钥；`docker-compose.yml` 让 `AUTH_SERVICE_URL`、`AUTHOR_ACCOUNT_ID`、`PUBLIC_SITE_URL` 可由环境变量传入（默认值与现在一致）。e2e 里作者编号是假字符串 `e2e-author`。`add-author-api` 的 `admin-api.spec.ts` 依赖「公钥取不到」与默认 `PUBLIC_SITE_URL`，须随之改断言（见 plan Task 1）。——备选：拦截浏览器请求（测不到真实的 Cookie 与跨域）——来源：Agent 自定（协调）：自签密钥、假 JWKS 与续期——依据：arch §5。

**D14 本机联调。** 全部用 `localhost`：登录服务与主页 `http://localhost:5174`（先启动），博客：

```
AUTH_SERVICE_URL=http://localhost:5174 PUBLIC_SITE_URL=http://localhost:3001 \
AUTHOR_ACCOUNT_ID=<本地登录库里的编号> WEB_PORT=3001 make dev
```

站点与 api 读同名变量。线上两者都用默认值，不改模板。——来源：Agent 自定——依据：login.md §14。

**D15 列表页。** 每页 10 项，时间按 `Asia/Shanghai` 显示到分钟：草稿「上次保存」，已发布「发布于」首发日期，下线写「读者看不到」。——来源：Agent 自定；版式按样图（人确认）。

## 更简单的备选（需主人决定，默认不采用）

「已发布文章保存即生效」。页面侧少：「更新」「放弃修改」两个按钮、两个确认框、旧内容提示条、2 个需求场景组；tasks 少 4.2 的一半，plan Task 7 约缩小三分之一。后端少什么见 `add-author-api` 同名一节（`discard` 接口与 `hasUnpublishedChanges`；工作稿表仍需要）。风险：自动保存把写到一半的句子直接给读者；打字中途的地址可能变成永久占用的旧地址。页面侧增加的范围不大，建议不采用。

## Baseline Compliance

| 基线条款 | 本设计如何满足 | 是否偏离及理由 |
|---|---|---|
| arch §1 技术栈 | Next 16、React 19、TypeScript strict | 否 |
| arch §2 绿灯 | 每个 Task 跑 `make check`，页面行为跑 `make e2e` | 否 |
| arch §3 前端结构 | `features/post-authoring`，经 `index.ts` 引用 `post-reading`；接口经生成客户端 | 否 |
| arch §3 权限在服务端 | 数据与操作全由后端校验；页面外壳无受保护内容 | 否 |
| arch §4「服务端能做的事不放到客户端」 | 取数与预览渲染在浏览器 | **偏离**：D2、D9，隐私承诺要求 Next 服务端不读 `cx_access`，需 G1 批准 |
| arch §4 编码 | 无 `any`；`fetch` 只在 `lib/`；正文经消毒管线转 React 元素 | 否 |
| arch §5 测试 | Vitest 与 Playwright；不访问真实服务 | 否 |
| arch §6 文章页 JS 预算 | 渲染器只在写作页按需加载；现有体积测试照跑 | 否 |
| arch §7 权限、CORS、个人数据 | 博客不新开 CORS；不接触令牌（HttpOnly）；备份只存文章内容 | 否 |
| arch §7 依赖、§9 | 无新依赖；无新工具目录 | 否 |
| design §2 令牌 | 只用现有令牌与 `--aside-width` | 否 |
| design §5 组件 | 带 `label` 的带边框输入框；每屏一个主要按钮；就地提示条 | 否 |
| design §6 状态 | 保存状态、离开确认、二次确认、空与错误状态 | 否 |
| design §6「HTTP 状态码必须与页面一致」 | 写作页的「文章不存在」「无权」是页内状态，外壳为 200 | **偏离**：身份与数据在浏览器取得，需 G1 批准 |
| design §7、§8 可访问性与响应式 | D12、D11；axe、键盘、320px、44px | 否 |
| design §9 文案 | 简体中文，日期 `YYYY-MM-DD` | 否 |
| prod §4 BR-1 至 BR-6 | 读者侧只经发布接口改变；预览消毒；地址与时间规则由后端执行 | 否 |
| prod §8 AC-1、AC-2、AC-3、AC-6 | 见两份 spec | 否 |
| prod §8 AC-4、AC-5 | 不适用：无按用量计费；不新增个人数据（本机备份是作者自己的文章内容，保存即删，可「丢弃」） | 否 |

## Risks / Trade-offs

- [登录服务实现与约定不一致，续期失败] → 失败只会显示提示，不丢稿；上线后实测。
- [`add-author-api` 的 `POST /posts` 没有幂等键，创建成功但响应丢失后重试会多一篇草稿] → 记为对 A 的缺口，本期接受。
- [共用设备上本机备份残留未发布内容] → 保存即删；只在通过身份校验后提示恢复。
- [两个标签页写新文章共用 `new` 备份位] → 后写的覆盖；服务器保存不受影响。
- [iOS 键盘与固定操作条的行为只能真机确认] → 人工验收在 iPhone 与 Android 各走一遍。
- [前置 change 的实现与规划不一致（客户端函数名、渲染器导出）] → Task 1 核对，不一致先 `/openspec-update-change`。
- [预览按需块超过估计] → 不设硬上限，记录实测值；主人可要求只保留常用语言高亮。
- [e2e 依赖容器访问宿主机] → compose 里加 `host-gateway`；本机运行时不支持时停下报告。

## Migration Plan

无数据与接口变化。随常规发布上线，主人批准 `production` 即可；回滚换旧镜像，`/write` 回到 404，工作稿保留。须在 `add-author-api` 上线后发布。`docker-compose.yml` 的改动只影响本地与测试。

## Test Strategy

| Requirement | 层 |
|---|---|
| 静默续期、需要登录、两步验证、身份无法确认 | Vitest（`lib/` 归类与单飞）+ e2e（假登录服务） |
| 登录服务地址可配置 | Vitest（默认值）+ e2e（假服务地址） |
| 自动与手动保存、状态与错误、本机备份、离开确认、冲突 | Vitest（假时钟驱动控制器、备份、组件）+ e2e（断网、两个上下文） |
| 外壳与收录、列表、空与失败、新建与载入、按状态操作 | 组件测试 + e2e |
| 预览、发布与更新确认、下线与放弃确认 | 组件测试 + e2e（经公开页面断言） |
| 身份不够时的页面 | e2e |
| 手机与无障碍 | e2e（320×400、尺寸、键盘、axe 双主题）+ 真机人工验收 |

测试名包含 Requirement 或 Scenario 名称。

## Open Questions

- 删除草稿或文章是否需要（本期不做，需主人决定）。
- 登录服务上线后，跨子域续期与 `?mfa=1` 的实际行为。
