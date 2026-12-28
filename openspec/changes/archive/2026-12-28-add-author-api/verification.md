# Verification: add-author-api

## Implementation Evidence

### 实施前核对

- plan Task 1 Step 1 由协调会话对照实际代码核对（合并提交 `83a59b1`）：两个前置 change 已归档；`post-content` 主规格存在，delta 要改的三条需求与场景名一致；content 五个模块、`Post`、`PostSlug`、`Settings.public_site_url`、`proxy.ts`、`listPosts` 存在；alembic head 为 0006；`app.yaml` 的 api 容器有 `Secrets`（`DB_PASSWORD`）；`release.sh`、`rollback.sh` 读 `base` 输出当栈参数；`base.yaml` 有 `ExecutionRole`。
- 唯一出入：实际签名是 `reading_minutes(body_markdown: str) -> int`（plan 写的参数名是 `markdown`）。
- 新隐私政策已于 2026-12-28 上线，原文为「看文章时，博客不读取它；打开写作后台或在那里操作时，博客会读取它，用来确认您是不是博客作者、是否通过了两步验证。博客不保存它。」design D16 引的字样不同、意思一样；规划不改。
- 基线自 `x-baseline-rev` f219c4f 起有变化（两个前置 change 带入：PostgreSQL 16、暂不引入 CloudFront、公开列表接口的 CORS 例外、发布与回滚说明、列表标题链接样式），与本 change 的 design 无冲突。

### 新增依赖

版本取自 `apps/api/uv.lock`，许可证取自安装后的包元数据（`License-Expression`，没有该字段时取 `License`）。

| 包 | 版本 | 许可证 | 说明 |
|---|---|---|---|
| PyJWT（`crypto`） | 2.15.1 | MIT | 新增，运行依赖 |
| cryptography | 51.0.1 | Apache-2.0 OR BSD-3-Clause | 新增，由 PyJWT 引入 |
| cffi | 2.1.1 | MIT-0 | 新增，由 cryptography 引入 |
| pycparser | 3.12 | BSD-3-Clause | 新增，由 cffi 引入 |
| httpx | 0.29.0 | BSD-3-Clause | 由开发依赖转运行依赖 |
| httpcore | 1.0.9 | BSD-3-Clause | 随 httpx 进入运行依赖 |
| certifi | 2026.11.20 | MPL-2.0 | 同上 |
| anyio | 4.16.0 | MIT | httpx 的依赖（原已随 FastAPI 使用） |
| idna | 3.22 | BSD-3-Clause | httpx 的依赖 |
| h11 | 0.16.0 | MIT | 原已随 uvicorn 使用 |
| typing-extensions | 4.16.0 | PSF-2.0 | 原已在运行依赖中 |

### 提交

`git log --first-parent --oneline ec265ae..HEAD`（新到旧）。`4a3f3e2` 是合并 origin/main，无冲突、无文件变化。

```
befa216 test: drop the two inline check suppressions added by add-author-api
2c67499 test: prove a save survives an unreachable key endpoint and can be retried
eda4b41 docs(spec): make two recorded decisions match the code
ff396f8 docs(spec): record the agent decisions made while implementing add-author-api
d4738c4 docs: fix the authoring API rollout and release steps after the final review
d9d7053 docs: describe the authoring API rollout and record its baseline changes
0c535f2 test: cover reading with an arbitrary login cookie and no login service
6dd3fe5 test: prove a long article body passes through the site intact
1bdf889 feat: store the author account id in SSM and inject it into the api container
2e1330f test: prove the login cookie stays private and reaches the authoring API through the site
26c5bbe feat: unpublish, discard edits and delete drafts
0d733fd feat: publish posts and move addresses at publish time
8bb9556 feat: save posts without overwriting newer versions
b31963a docs(spec): run infra before merging now that releases need no approval
c506c86 feat: create, list and read posts for the author
8bb07cf feat: guard the authoring API and describe its errors
4a3f3e2 chore: merge origin/main into feature/add-author-api
4b3fa3e feat: verify login access tokens
6b00adc feat: add post working copies
83a59b1 chore: merge feature/add-post-reading into feature/add-author-api
520a0a0 docs(spec): approve add-author-api
41beb86 docs(spec): revise add-author-api after coordinator review
6d41a7d docs(spec): add readingMinutes to add-author-api AdminPost
7866014 docs(spec): propose add-author-api
```

### 全量验证

主控会话在 `eda4b41`（当前代码）上运行，各一次，2026-12-28。

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` | 退出 0。ruff、ruff format（78 个文件）、eslint、prettier、mypy（78 个文件）、tsc 无告警；接口契约检查通过；pytest 367 passed；vitest 19 个文件 172 passed；deploy-check 通过 123 / 失败 0；actionlint 未安装，脚本跳过 |
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e` | 退出 0。139 passed，4 skipped（仅截图用例）；含 next build 与 api 镜像构建 |
| `openspec validate add-author-api --strict` | valid |

之后补两条接口层用例（`2c67499`，只改测试）：`make check` 退出 0（pytest 369 passed，vitest 172 passed，deploy-check 通过 123 / 失败 0，actionlint 未安装跳过）。变异确认后还原、`apps/api/app` 无差异：503 时仍执行保存处理函数，「取不到公钥」失败（版本号 4 而非 3）；取公钥最小间隔由 30 改为 31 秒，「恢复后可重试」失败（得 503）。

本分支曾在两个测试文件里加过行内抑制（`test_auth.py` 的 `# type: ignore[misc]`、`test_credential_privacy.py` 的 `# noqa: S608`），`befa216` 已去掉：冻结断言改调 `identity.__setattr__`，全表扫描改用 SQLAlchemy 的 `table()` / `literal_column()` / `select()`（临时用例逐表比对新旧查询结果一致，含需加引号的表名）。变异确认后还原、`apps/api/app` 无差异：去掉 `Identity` 的 `frozen` 后冻结断言失败，在测试里向表中临时写入令牌、账号编号后隐私用例分别失败；`make check` 退出 0（pytest 369 passed，vitest 172 passed，deploy-check 通过 123 / 失败 0，actionlint 未安装跳过）。

G2 前协调者要求的三处改动（2026-12-28）：

- **放弃修改空操作**（D8）与**正文只拒绝 NUL、代理项**（D9）：改实现前运行 `test_admin_save.py`、`test_admin_unpublish_discard.py`，5 failed / 73 passed（新用例：`POST`、`PUT` 带控制字符的正文得 400；两次放弃与只差首尾空白的放弃加了版本号）；改后 78 passed。
- 渲染器对照用例新增 3 条（服务端与浏览器一致两条、复制一条），改前即通过（渲染器未改）。临时让渲染器把 U+0001 换成回车、复制内容丢掉 U+0002 后 3 条失败 / 59 通过，还原后 62 通过。
- `post-reading.spec.ts` 新增「正文带控制字符时原样显示，页面接管时不报错」；`make e2e E2E_ARGS="e2e/post-reading.spec.ts"` 23 passed。全量 `make e2e` 没有在这次改动后重跑，留给 verify。
- `make check` 退出 0：pytest 372 passed，vitest 175 passed，deploy-check 通过 123 / 失败 0，actionlint 未安装跳过。
- README、tasks 的两步验证说明按 2026-12-28 已上线改写。

verify 之后按协调者要求做的改动（2026-12-28），对应「OpenSpec Verify」里的问题；该节原文不改：

- W1：新增 `test_admin_access.py::test_写作接口只对作者开放__每一个注册的写作路由都拒绝未登录请求`，从应用实际注册的路由取 `/api/v1/admin` 下的全部路由与方法，实现未改。先确认它会失败：临时在 `api_v1` 挂不带守卫的 `GET /admin/oops`、临时在应用上直接挂 `POST /api/v1/admin/direct`、临时挂载子应用 `/api/v1/admin/files`，三次都失败；去掉后通过。
- W2、S2：`post-authoring` 补两句和两个 Scenario，对应已有用例 `test_删除草稿__发布过的不能删`、`test_放弃修改__没有可放弃的改动时什么都不变`、`test_放弃修改__只差首尾空白时工作稿保持原样`。来源：人确认（owner 2026-12-28），原为协调者建议；见下文「owner 对 G2 的答复」。
- S1、S3：隐私政策引文改成线上原文；README「改掉写错的编号」写明在主检出根目录运行。
- S4：协调者转给 `add-write-pages`。
- `make check` 退出 0：pytest 373 passed，vitest 175 passed，deploy-check 通过 123 / 失败 0，actionlint 未安装跳过。实现与前端未改，`make e2e` 没有重跑。

第 2 次 verify 之后按协调者要求做的改动（2026-12-28），只改测试与一句规格；验证者写的内容不改：

- S7：新增 `…__每一个注册的写作路由都拒绝无权账号`，用有效令牌遍历全部路由与方法，非作者得 403 `not_author`，作者未过两步验证得 403 `mfa_required`。匿名那条同时改为核对 code。
- S5：路径参数按转换器代入（`path` 代 `a/b`，`int`、`float` 代数字，其余代 UUID）。
- 先确认会失败：临时加只验登录的 `GET /admin/login-only`，两条无权账号用例失败（2 failed / 1 passed）；临时加不带守卫的 `GET /admin/posts/{rest:path}`，三条全失败。临时加带守卫的 `path`、`int`、`float`、`uuid` 路由，三条通过（无误报）。去掉后 `test_admin_access.py` 33 passed，实现未改。
- S9：`post-authoring`「版本冲突不覆盖」的例外补上重复删除返回 204。
- S6（在 `/api/v1` 上挂子应用）、S8（守卫不经 `AuthorRoute`）：协调者决定不做，理由是现在没有这两种写法。
- `make check` 退出 0：pytest 375 passed，vitest 175 passed，deploy-check 通过 123 / 失败 0，actionlint 未安装跳过。

### 逐 Task 先失败后通过

取自实施时的各 Task 报告与进度账本（`.superpowers/sdd/plan/`，不入库）。「全量」指当时的 `make check`。

| Task | 先失败（RED） | 通过（GREEN） | 变异检查（改坏确认失败后还原） | 评审 | 全量失败记录 |
|---|---|---|---|---|---|
| 1 工作稿表 | 工作稿结构 3 failed；迁移 0007 往返 1 failed | 9 passed；`make test` api 163、web 171 | 无。过程中改过两处测试代码（临时库删除失败、teardown 报错） | 通过 | 无 |
| 2 令牌校验与配置 | `test_auth` 收集失败（模块不存在）；配置与脱敏 9 failed / 40 passed | 86 passed；全量 api 209、web 171 | 8 项（锁、限频、leeway、算法、旧钥兜底、缓存过期、空 sub、amr 类型）各令用例失败 | 通过 | **两次**：第 1 次 `ruff format --check`（新测试文件）；第 2 次 mypy 2 处 `no-untyped-call`（同一文件）；第 3 次通过 |
| 3 守卫与错误体 | 27 failed / 2 passed | 31 passed；全量 api 239、web 171 | 2 次（admin 路径判定恒真；500 响应头与账号比较） | 通过 | 无 |
| 4 新建、列表、读取 | 21 failed / 30 passed | 52 passed；全量 api 260、web 171 | 空列表、不存在的文章、并发新建各一 | 通过 | 无 |
| 5 保存与版本冲突 | 53 failed（含改前 NUL 与孤立代理项 500） | 53 passed；全量 api 313、web 171 | 去行锁；保存允许已删行 | 通过 | 无 |
| 6 发布 | 28 failed（此前一次因测试辅助函数参数名冲突 TypeError） | 28 passed；全量 api 341、web 171 | 5 项（行锁、地址冲突转换、错误归类、更新时间、空操作） | 通过 | 无 |
| 7 下线、放弃、删除 | 19 failed / 31 passed；客户端测试 1 failed / 2 passed | 50 passed；全量 api 363、web 172 | 5 项。变异脚本前两次运行无效（子进程用到全局 pytest），改正后得结果 | 通过 | 无 |
| 8 隐私与经站点链路 | e2e 令牌用例先得 503（期望 401）；集成用例对已有行为做变异。大请求体：未接线时 2 failed / 4 passed；请求体缓冲改为 100kb 时仅长正文用例失败 | `make check` api 367、web 172；`make e2e` 139 passed、4 skipped | 日志、数据库、公开接口读 Cookie、页面随 Cookie 变化等。其中一次 web 变异让 tsc 构建失败、未跑到用例；日志用例初稿有一次因测试本身写错失败（原样内容重发本应返回 200，却期望 409） | 首评「需修改」（大请求体未被证明），两轮修订后通过 | 无 |
| 9 部署参数与权限 | `deploy/tests/run.sh` 102 / 21；模板断言 4 条、查询断言 19 条失败 | run.sh 123 / 0；全量 api 365、web 172 | 4 项。CI 角色那项第一次改出的 YAML 不合法，不算证据，重做 | 通过 | 无。另有一次 heredoc 解析失败（未执行任何内容），随后的无效测试运行被停止 |
| 10 文档与基线 | 纯文档，不适用 TDD | 全量 api 367、web 172、deploy 123 / 0 | — | 通过 | 无 |

终审（`ec265ae..d9d7053`）：代码无 Critical / Important；文档 Important 由 `d4738c4`、`ff396f8` 修订（`make check` 367 / 172 / 123，`validate --strict` valid）；之后 `eda4b41` 只改 design.md 两处。`d4738c4`、`ff396f8` 经一次限定范围的独立复审通过；复审指出一处决定记录与代码不符，由 `eda4b41` 改正（`eda4b41` 与其后的测试提交 `2c67499` 没有再单独复审）。账本未记这次复审。

### Scenario 覆盖

缩写：`I/` = `apps/api/tests/integration/`，`U/` = `apps/api/tests/unit/`，`E/` = `apps/web/e2e/`，`D` = `deploy/tests/run.sh`。参数化用例只写函数名。
「页面组合」= 经管理接口的动作只在公开接口上断言；网页部分靠现有 e2e（直接写库造数据），没有「经写作接口操作后打开网页」的用例。

| capability | Requirement | Scenario | 测试 | 结论 |
|---|---|---|---|---|
| integration-curryxu | 按登录服务约定校验访问令牌 | 合格令牌 | `U/test_auth.py::test_合格令牌`；`I/test_admin_access.py::test_写作接口只对作者开放__作者通过两步验证` | 直接 |
| integration-curryxu | 按登录服务约定校验访问令牌 | 不合格令牌 | `U/test_auth.py::test_不合格令牌`；`I/test_admin_access.py::test_写作接口只对作者开放__未登录或令牌无效` | 组合证明：六种在校验器层断言；HTTP 401 只对过期与乱码断言 |
| integration-curryxu | 按登录服务约定校验访问令牌 | amr 形状不对 | `U/test_auth.py::test_amr形状不对`；`I/test_admin_access.py::test_写作接口只对作者开放__已登录但无权` | 组合证明：形状在校验器层，403 `mfa_required` 在接口层 |
| integration-curryxu | 按登录服务约定校验访问令牌 | 时钟误差与换钥 | `U/test_auth.py::test_时钟误差与换钥__过期20秒通过`、`::test_时钟误差与换钥__新kid在30秒后通过且限频` | 组合证明：校验器层，无 HTTP 200 断言 |
| integration-curryxu | 只在写作接口读取登录 Cookie | 作者带登录状态看文章 | `I/test_credential_privacy.py::test_只在写作接口读取登录Cookie__公开接口不读它`；`E/admin-api.spec.ts::与不带时相同，没有写作入口` | 组合证明：「没请求公钥」只在接口层断言 |
| integration-curryxu | 只在写作接口读取登录 Cookie | 登录服务不可达时照常阅读 | `I/test_credential_privacy.py::test_登录服务不可达时照常阅读__公开接口`；`E/admin-api.spec.ts::带任意 cx_access 时照常打开，正文不变` | **部分直接**：公开接口在公钥不可达下直接证明；两个页面只在登录服务可达时带任意 Cookie 验证。没有在不可达时打开页面的用例（web 不调用登录服务是读代码得出） |
| integration-curryxu | 登录凭据与账号编号不外泄 | 各种结果下的日志与数据库 | `I/test_credential_privacy.py::test_各种结果下的日志与数据库` | 直接 |
| integration-curryxu | 登录凭据与账号编号不外泄 | 部署输出 | `D::部署输出__参数不存在时经标准输入写入，编号不进命令行参数与输出`、`::部署输出__写入失败时停止，错误信息里的编号被遮掉`、`::发布时把 base 输出传给应用栈`、`::回滚时把 base 输出传给应用栈` | 组合证明：基础设施部署直接断言输出；发布与回滚断言不读参数（只拿 ARN） |
| post-authoring | 写作接口只对作者开放 | 作者通过两步验证 | `I/test_admin_access.py::test_写作接口只对作者开放__作者通过两步验证` | 直接 |
| post-authoring | 写作接口只对作者开放 | 未登录或令牌无效 | `I/test_admin_access.py::test_写作接口只对作者开放__未登录或令牌无效` | 直接 |
| post-authoring | 写作接口只对作者开放 | 已登录但无权 | `I/test_admin_access.py::test_写作接口只对作者开放__已登录但无权` | 直接 |
| post-authoring | 写作接口只对作者开放 | 拒绝时不泄露内容是否存在 | `I/test_admin_access.py::test_写作接口只对作者开放__拒绝时不泄露内容是否存在` | 直接 |
| post-authoring | 身份服务不可用时拒绝 | 取不到公钥 | `I/test_admin_save.py::test_身份服务不可用时拒绝__取不到公钥` | 直接 |
| post-authoring | 身份服务不可用时拒绝 | 恢复后可重试 | `I/test_admin_save.py::test_身份服务不可用时拒绝__恢复后可重试` | 直接 |
| post-authoring | 作者配置缺失时一律拒绝 | 未配置时通过两步验证的账号被拒 | `I/test_admin_access.py::test_作者配置缺失时一律拒绝__未配置时通过两步验证的账号被拒` | 直接 |
| post-authoring | 作者配置缺失时一律拒绝 | 未配置时发布仍成功 | `D::发布时把 base 输出传给应用栈`（`None`）；`U/test_config.py::test_作者配置缺失时一律拒绝__空串视为未配置`；上一行用例里公开列表 200 | 组合证明：假 aws；首页 200 未在未配置状态下单独断言；线上人工核对 |
| post-authoring | 写请求只接受本站来源 | 本站来源 | `I/test_admin_access.py::test_写请求只接受本站来源__本站来源` | 直接 |
| post-authoring | 写请求只接受本站来源 | 其他子域或缺失来源 | `I/test_admin_access.py::test_写请求只接受本站来源__其他子域或缺失来源` | 直接（403）；「文章总数不变」未断言 |
| post-authoring | 写作接口的响应不被缓存 | 成功响应 | `I/test_admin_posts.py::test_新建与读取文章__只有标题的草稿` | 直接 |
| post-authoring | 写作接口的响应不被缓存 | 错误响应 | `I/test_admin_access.py::test_写作接口只对作者开放__未登录或令牌无效` | 直接 |
| post-authoring | 新建与读取文章 | 只有标题的草稿 | `I/test_admin_posts.py::test_新建与读取文章__只有标题的草稿` | 直接 |
| post-authoring | 新建与读取文章 | 阅读时长按编辑中的正文计算 | `I/test_admin_publish.py::test_新建与读取文章__阅读时长按编辑中的正文计算` | 直接 |
| post-authoring | 新建与读取文章 | 空正文的阅读时长 | `I/test_admin_posts.py::test_新建与读取文章__空正文的阅读时长` | 直接 |
| post-authoring | 新建与读取文章 | 空列表 | `I/test_admin_posts.py::test_新建与读取文章__空列表` | 直接 |
| post-authoring | 新建与读取文章 | 不存在的文章 | `I/test_admin_posts.py::test_新建与读取文章__不存在的文章` | 直接 |
| post-authoring | 重复新建不产生重复草稿 | 响应丢失后重发 | `I/test_admin_posts.py::test_重复新建不产生重复草稿__响应丢失后重发` | 直接 |
| post-authoring | 重复新建不产生重复草稿 | 两个相同请求同时到达 | `I/test_admin_posts.py::test_重复新建不产生重复草稿__两个相同请求同时到达` | 直接 |
| post-authoring | 重复新建不产生重复草稿 | 编号不合格 | `I/test_admin_posts.py::test_重复新建不产生重复草稿__编号不合格` | 直接 |
| post-authoring | 删除草稿 | 删除草稿 | `I/test_admin_unpublish_discard.py::test_删除草稿__删除草稿_删除后的迟到请求` | 直接 |
| post-authoring | 删除草稿 | 发布过的不能删 | `I/test_admin_unpublish_discard.py::test_删除草稿__发布过的不能删` | 直接 |
| post-authoring | 删除草稿 | 过期版本 | `I/test_admin_unpublish_discard.py::test_删除草稿__过期版本_不存在的编号_须带版本号` | 直接 |
| post-authoring | 删除草稿 | 删除后的迟到请求 | `I/test_admin_unpublish_discard.py::test_删除草稿__删除草稿_删除后的迟到请求` | 直接 |
| post-authoring | 删除草稿 | 身份或来源不对 | `I/test_admin_unpublish_discard.py::test_删除草稿__身份或来源不对` | 直接 |
| post-authoring | 保存只改工作稿 | 改已发布文章后读者看不到 | `I/test_admin_save.py::test_保存只改工作稿__改已发布文章后读者看不到_改回线上内容` | 页面组合 |
| post-authoring | 保存只改工作稿 | 改回线上内容 | 同上 | 直接 |
| post-authoring | 版本冲突不覆盖 | 两台设备先后保存 | `I/test_admin_save.py::test_版本冲突不覆盖__两台设备先后保存` | 直接 |
| post-authoring | 版本冲突不覆盖 | 过期版本不能发布、下线与放弃 | `I/test_admin_unpublish_discard.py::test_版本冲突不覆盖__过期版本不能发布_下线与放弃` | 直接 |
| post-authoring | 版本冲突不覆盖 | 响应丢失后重发同样内容 | `I/test_admin_save.py::test_版本冲突不覆盖__响应丢失后重发同样内容` | 直接 |
| post-authoring | 字段限制与错误定位 | 保存超长字段 | `I/test_admin_save.py::test_字段限制与错误定位__保存超长字段` | 直接 |
| post-authoring | 字段限制与错误定位 | 边界值与含 NUL 字符 | `I/test_admin_save.py::test_字段限制与错误定位__边界值按码点计`、`::test_字段限制与错误定位__不允许的字符` | 直接 |
| post-authoring | 发布与更新 | 首次发布草稿 | `I/test_admin_publish.py::test_发布与更新__首次发布草稿` | 页面组合 |
| post-authoring | 发布与更新 | 缺字段不能发布 | `I/test_admin_publish.py::test_发布与更新__缺字段不能发布` | 直接 |
| post-authoring | 发布与更新 | 更新已发布文章 | `I/test_admin_publish.py::test_发布与更新__更新已发布文章__发布修改后更新时间变晚` | 页面组合 |
| post-authoring | 发布与更新 | 下线后再发布 | `I/test_admin_publish.py::test_发布与更新__下线后再发布` | 直接 |
| post-authoring | 地址变更在发布时生效 | 改地址后旧地址跳转 | `I/test_admin_publish.py::test_地址变更在发布时生效__改地址后旧地址跳转_再改回旧地址`；页面 301：`E/post-address.spec.ts::旧地址 301` | 页面组合 |
| post-authoring | 地址变更在发布时生效 | 地址被占用 | `I/test_admin_publish.py::test_地址变更在发布时生效__地址被占用` | 直接 |
| post-authoring | 地址变更在发布时生效 | 改回旧地址 | `I/test_admin_publish.py::test_地址变更在发布时生效__改地址后旧地址跳转_再改回旧地址` | 页面组合 |
| post-authoring | 下线 | 下线立即生效 | `I/test_admin_unpublish_discard.py::test_下线__下线立即生效_下线文章可放弃修改` | 页面组合 |
| post-authoring | 下线 | 草稿不能下线 | `I/test_admin_unpublish_discard.py::test_下线__草稿与已下线文章不能下线` | 直接 |
| post-authoring | 放弃修改 | 放弃已发布文章的修改 | `I/test_admin_unpublish_discard.py::test_放弃修改__放弃已发布文章的修改` | 直接 |
| post-authoring | 放弃修改 | 草稿不能放弃 | `I/test_admin_unpublish_discard.py::test_放弃修改__草稿不能放弃` | 直接 |
| post-content | 文章内容与状态 | 写入一篇完整的已发布文章 | `I/test_post_list_api.py::test_文章内容与状态__写入一篇完整的已发布文章后公开列表接口返回1篇`；`I/test_post_schema.py::test_文章内容与状态__写入一篇完整的已发布文章` | 直接 |
| post-content | 文章内容与状态 | 不合法的状态或缺失字段被拒绝 | `I/test_post_schema.py::test_文章内容与状态__不合法的状态或缺失字段被拒绝` | 直接 |
| post-content | 文章别名唯一且不复用 | 换过 slug 后保留旧值 | `I/test_post_schema.py::test_文章别名唯一且不复用__换过slug后保留旧值` | 直接 |
| post-content | 文章别名唯一且不复用 | 别的文章不能占用用过的 slug | `I/test_post_schema.py::test_文章别名唯一且不复用__别的文章不能占用用过的slug` | 直接 |
| post-content | 文章别名唯一且不复用 | 格式不合法被拒绝 | `I/test_post_schema.py::test_文章别名唯一且不复用__格式不合法被拒绝` | 直接 |
| post-content | 草稿与下线文章永不对外 | 列表与上下篇里没有未公开文章 | `I/test_admin_unpublish_discard.py::test_草稿与下线文章永不对外__列表与上下篇里没有未公开文章`；首页：`E/post-listing.spec.ts::按发布时间倒序，不含草稿与下线文章` | 页面组合 |
| post-content | 草稿与下线文章永不对外 | 直接访问与旧地址都是 404 | `I/test_admin_unpublish_discard.py::test_草稿与下线文章永不对外__直接访问与旧地址都是404`；页面：`E/post-address.spec.ts::不存在的地址、草稿与下线文章` | 页面组合 |
| post-content | 草稿与下线文章永不对外 | 对外接口不能写入 | `I/test_admin_unpublish_discard.py::test_草稿与下线文章永不对外__对外接口不能写入` | 直接 |
| post-content | 更新时间只随公开内容变化 | 发布修改 | `I/test_admin_publish.py::test_发布与更新__更新已发布文章__发布修改后更新时间变晚` | 直接 |
| post-content | 更新时间只随公开内容变化 | 无内容变化的操作 | `I/test_admin_unpublish_discard.py::test_更新时间只随公开内容变化__无内容变化的操作` | 直接 |

### 基线自检（实施方自检）

本节是实施方的自查，正式的 Baseline Compliance 核对在 verify 阶段做。依据为上面的全量验证与对 `ec265ae..HEAD` 差异的读查。

| 条款 | 核对内容与证据 |
|---|---|
| arch §1 技术栈 | 仍是 FastAPI、SQLAlchemy 异步、Alembic；新增依赖见上表 |
| arch §1、§7 密钥放 Secrets Manager | 偏离：SSM SecureString（D4，owner 批准），arch.md 两处已注明例外 |
| arch §1 IaC、CI/CD；§8 手动批准 | 只改 CloudFormation 与 `deploy/`；`deploy/cfn/ci.yaml` 与工作流文件无改动；arch.md 按 D20 改写发布说明 |
| arch §2 绿灯 | `make check`、`make e2e` 退出 0 |
| arch §3 分层 | `test_layering.py` 通过；`admin_service.py` 不导入 FastAPI、无 SQL 语句；SQL 在 `content/repositories.py`；`content` 只导入 `content` 与 `core` |
| arch §3 个人数据 `user_id` | 不适用（D14）：工作稿表无账号编号 |
| arch §3 接口约定 | admin 前缀、problem+json、分页、`private, no-store` 有用例；`openapi.json` 与 `ec265ae` 逐键比较无删除、无改值 |
| arch §3 数据库约定 | 只新增迁移 0007（加表并回填），已有迁移未改；无新外键；往返与 `alembic check` 用例通过 |
| arch §4 编码 | 取公钥超时 3 秒；配置经 pydantic-settings；新增 app 代码无 `print`、`noqa`、`type: ignore`；日志用例查不到令牌与编号 |
| arch §5 测试 | 真实 PostgreSQL；公钥用 `MockTransport` 或本地假服务；部署用假 aws。部分用例名不带 Requirement / Scenario 名（如 `test_权限不足用403`） |
| arch §6 公开读路径 | 公开接口的响应头与错误体不变有用例 |
| arch §7 账号与角色 | 只在服务端判定；`amr` 须含 `mfa`；§7 与遗留事项已回填 |
| arch §7 输入、依赖、CORS | 参数化查询；admin 响应不带 CORS 头有断言；依赖表见上。pip-audit、pnpm audit、gitleaks 只在 CI 跑，实施期间没有本地记录 |
| arch §8 发布与回滚 | 迁移只扩展；回滚不降库 |
| arch §9 工具目录 | 未新增 |
| docs/baseline/design.md | 无界面改动（`apps/web/src` 只有生成的客户端与其测试） |
| prod BR 与 AC | 按三份 spec 的用例，见 Scenario 覆盖；AC-4、AC-5 不适用 |
| 隐私承诺 | 只在写作接口读 `cx_access`；合并前提为新政策已上线（D16） |

### 与计划不一致之处

- admin 的 SQL 放进 `content/repositories.py`，没有建 `admin_repository.py`。
- `docker-compose.yml` 也改了（plan 的文件清单没有）：传 `AUTH_SERVICE_URL`、`AUTHOR_ACCOUNT_ID`，加 `extra_hosts`。
- 守卫用自定义 `APIRoute`（`AuthorRoute`），因为只靠依赖时坏请求体会先得 400。
- 孤立代理项与 NUL 返回 400（改前实测为 500；plan 只提了 NUL）。
- 本 change 就加了假公钥接口 `apps/web/e2e/fake-auth/server.mjs`；e2e 的 503 用例换成另一账号 403 `not_author`（503 仍由后端测试覆盖）。来源：协调方决定，2026-12-28，待办 79；**不是 owner 批准**，G2 时由 owner 确认。design 的 Test Strategy 已相应改写。
- 实施中改了发布顺序（`b31963a`，D20：合并前运行 `infra`）。
- 终审修订按协调方要求把 `deploy/README.md` 上线步骤第 2 步的隐私政策引文换成线上现行措辞；design、tasks、plan 里的引文在 verify 之后也已改成线上原文；合并前提本身不变。
- 没有改动可放弃时，`discard` 按 D8 是空操作（协调者决定，2026-12-28）；plan 字面是总加版本号。
- plan 文件清单之外的改动：`core/openapi.py`；`FieldError`、`CurrentVersion` 移到 `core/schemas.py`；`GoneError`、`ValidationFailed` 加在 `core/errors.py`；测试辅助 `overlap.py`、`build_app` 的额外参数；`deploy/tests/assert_queries.py`。
- 其余 Agent 自定项见 design 的 Decisions。

### 上线步骤的影响与只读核对

owner 在**合并前**从本分支运行 `deploy/deploy.sh infra`（D20）。「这一步不影响线上表现」的依据（只读代码与模板核对，未访问线上）：

- Task 9 之前本分支的 `deploy/` 与 origin/main 相同（`ec265ae..26c5bbe` 在 `deploy/` 无差异；本地的 origin/main 引用仍指向 `ec265ae`，本节编写时未重新 fetch）。
- `base.yaml` 的改动只增不减：一个参数、一个条件、一条条件内联策略、一个条件输出（另改一行注释）。
- main 上的 `release.sh`、`rollback.sh` 按名字读输出，忽略新输出。
- CI 角色不需要新权限。
- `base.yaml`、`infra.sh` 不在 `deploy.yml` 的触发路径里。

限制：线上栈的实际状态无法从代码核实；合并前若从 `main` 运行 `infra`，新增部分会被撤掉（须从本分支重跑）；预算是否创建取决于线上成本分配标签的当时状态。

### 剩余风险与未验证

发布与权限

- 发布现在没有生产审批。按 design 与协调方记录，`main` 只能经 PR 合并，`e2e`、`security` 必过，审批人数 0（本会话未向 GitHub 核实）。`check` 不是必过项，而 arch §8 写「PR 必须通过 `make check`」；`deploy` 工作流在发布前会跑它。是否加为必过项由 owner 定。
- CI 角色能注册任务定义并传执行角色，理论上可借任务读到该参数（design Risks）。

未验证

- 真实的 `aws ssm put-parameter --value file:///dev/stdin` 没有运行过（已有的旁证见下「协调者查证」）。
- 真实的 CloudFormation 变更集、IAM 生效、ECS 注入。
- `host.docker.internal:host-gateway` 在 Linux CI 上（只在 macOS 验证过）。
- 线上栈状态；文档里的 aws、gh、deploy 命令从未执行。
- 草稿与下线地址在网页上的表现，只经公开接口和直接写库的 e2e 间接覆盖。

仍然成立的遗留小项

- `test_working_copy_schema.py` 从另一个测试模块导入私有函数。
- 取公钥的 3 秒超时是 httpx 的分阶段超时，没有总时限。
- 公钥集合里只有不可用的键时算取成功，之后得 401（design 已记为决定）。
- 1 MB 上限只看 `Content-Length`，分块请求不受限（D3）；`is_admin_path` 用原始 scope path（未设 `root_path`）；超长数字的 `Content-Length` 会让 `int()` 报错（记录为仅内存传输可达）。
- `savedAt` 取事务开始时间，锁等待时顺序可能略有偏差。
- 发布过的文章带过期版本删除得 `not_draft`（协调者认可）。
- 下线、发布等测试里有重复的辅助函数。
- 日志脱敏只认完整 JWT，单独记录某一段会漏过（现有路径有用例查）。
- `infra.sh` 对「数字后没有换行」的输入没有用例；写后查不到参数的错误文案未说明可以安全重跑（`deploy/README.md` 表里写了）。

### 协调者查证，2026-12-28

以下两条是协调者查的，不是本实施验证的。

- `--value file:///dev/stdin`：AWS CLI v2 的源码（`awscli/paramfile.py` 的 `get_file`）把 `file://` 后面的路径当文件打开来读，没有排除 `ssm put-parameter`。协调者在这台电脑上用管道试过同样的读法，读到的值正确，没有多出换行。真实的 `put-parameter` 仍没有运行过。
- 执行角色只要 `ssm:GetParameters`：AWS 的 ECS 文档写明只有用自己管理的密钥时才需要 `kms:Decrypt`，默认密钥不用。线上 `base` 栈现在是 `UPDATE_COMPLETE`，执行角色没有权限边界，后端任务的出站没有限制，能访问 `https://curryxu.com` 取公钥。

## OpenSpec Verify

- 时间：2026-12-28（约 14:10–14:45 CST）
- commit：`27f9ef1`（工作区干净；`origin/main` = `ec265ae`，已包含）
- 上下文：新上下文，验证者没有参与实施；没有开子代理
- 结论：**CRITICAL 0，WARNING 2，SUGGESTION 4**。本次只核对和记录，没有改代码。

| 维度 | 结果 |
|---|---|
| 完整性 | tasks 13/13；22 条 ADDED / MODIFIED 需求都有实现；61 个场景 |
| 正确性 | 22/22 需求有实现与实测依据；「登录服务不可达时照常阅读」的两个页面仍是部分直接证明（web 非测试源码不读 Cookie、不调登录服务，靠代码检索） |
| 一致性 | 按 design 实现；两处规格文字与实现有出入（W2、S2） |

`openspec validate add-author-api --strict`：valid。

### 问题

**WARNING（两条，均待答复）**

- **W1** 新增的写作路由忘了加守卫时没有任何东西兜底：`apps/api/app/core/admin.py:62`（中间件只加缓存头和限请求体）、`apps/api/app/content/admin_router.py:24`（守卫只挂在这个路由组上）。实测另建一个 `/admin` 路由组加 `GET /oops`，后端 372 项测试全部通过。现有八个接口都受保护，问题只在以后新增。建议加一条测试：遍历应用里全部 `/api/v1/admin/` 路由，逐个断言匿名请求被拒。处理结论：待定。
- **W2** 规格写「版本号不是当前值时 MUST 返回 409 `version_conflict`」（`specs/post-authoring/spec.md:163`，列了删除草稿），实现对发布过的文章带旧版本删除返回 `not_draft`（`apps/api/app/content/admin_service.py:296`）。协调者已认可、design 已记，但规格没写这个例外，归档后主规格会与实现不符。建议归档前用 `/openspec-update-change` 补一句。处理结论：待定。

**SUGGESTION**

- **S1** 合并前提仍引旧的隐私政策字样「打开写作后台时才读取」：`tasks.md:36`、`plan.md:28`、`design.md:81`、`design.md:237`。照字面核对会找不到（偏向不合并，不会误放行）；以 `deploy/README.md` 为准。处理结论：待定。
- **S2** 「放弃修改」在只差首尾空白时保持工作稿原样（`admin_service.py:279`），规格写「使编辑内容回到线上内容」（`specs/post-authoring/spec.md:245`）。可与 W2 一起补一句。处理结论：待定。
- **S3** `deploy/README.md:481`「改掉写错的编号」没写在哪个目录运行 `deploy/deploy.sh restart`；应在主检出根目录（账号核对用那里的 `deploy.local.env`）。处理结论：待定。
- **S4** 发布、下线、放弃的响应丢失后重发得 409 `version_conflict`（符合规格，只有保存有「内容相同即成功」的例外）。`add-write-pages` 要处理，否则作者会看到「内容已在别处修改」。处理结论：转给 `add-write-pages`。

### 重点核对 13 项

实测环境：自己起的 `postgres:16.16` 容器、本分支后端（uvicorn，DEBUG 日志）、自写的假公钥接口和现场生成的 RSA 密钥；站点部分用 `next start`。账号编号全是假值。实测脚本是一次性的，用完已删。

1. **谁能写：通过（兜底缺失见 W1）。** 八个接口逐个试，请求只声明 `Content-Length` 不发请求体：没有令牌、过期 31 秒、`none` / `None`、HS256（公钥 PEM、DER、JWKS 原文当密钥）、别的私钥、`aud` 或 `iss` 不对或缺失、`exp` 缺失、`kid` 缺失 / 空 / 未知、`sub` 缺失 / 非字符串 → 401；`amr` 缺失 / 字符串 / 对象 / 只有 `pwd` → 403 `mfa_required`；别的账号、带尾空格 → 403 `not_author`；作者编号未设或空串 → 403 `not_author`；公钥取不到 → 503 且数据不变。对照：作者的写请求会一直等请求体。数据库语句日志里，整个拒绝阶段没有任何被拒请求查过文章表（仅有的两条来自脚本里那个放行的作者 `GET`）。深层嵌套头部、超长、乱码令牌也是 401。
2. **冒充：通过。** 六个写接口对 `Origin` 缺失、`null`、`curryxu.com`、`mysecretary.curryxu.com`、全大写、主机大写、`:443`、`:8443`、`http`、尾斜杠、后缀域、尾点、两个值，都是 403 `origin_not_allowed`。直连和经站点的实请求、预检都没有任何 `Access-Control-*` 头。
3. **草稿不外泄：通过。** 草稿、下线（含旧地址）、已发布文章未更新的修改（含待改地址），在首页、文章页、公开列表、详情、上一篇下一篇里都看不到；对应地址 404、无 `Location`，与从未存在的地址一致。写作接口 200、201、204、400、401、403、404、405、409、413、500、503 都是 `private, no-store`。站点层对 `/api/v1/admin/posts/` 的 308 和对 `/api/v1/admin` 的 404 不带该头，响应里没有内容。
4. **隐私承诺：通过。** 带作者 Cookie 与不带时首页、文章页、公开列表、详情逐字节相同，无 `Set-Cookie`。后端 DEBUG 日志、全库 `pg_dump`、PostgreSQL 语句日志里没有任何 JWT、账号编号或 `cx_access` 值；数据库停掉时的 500 响应也不含。新增行里没有邮箱、私钥、本机路径、真实账号编号或 AWS 账号 ID（命中的两处是测试假值）。部署脚本输出不含编号由假 aws 用例覆盖。
5. **不丢稿子：通过。** 用表级 `SHARE` 锁让两个真实请求确实重叠：两台设备同时改（5 轮，一 200 一 409）；原请求在途时重发同样内容（两个 200，版本只加 1）；同编号同时新建（201 + 200，一行）；保存与发布两种先后（后到者 409，不会发布没看过的内容）；删除与保存两种先后；删除与发布两种先后；下线与保存、保存与放弃。删除后迟到的四项全空保存得 404、同编号新建 410、再删 204，不复活。
6. **发布和地址：通过。** 两篇抢一个地址 5 轮都是一 200 一 400 `slug_taken`，输家仍是草稿；两篇已发布文章同时改到同一地址，输家线上内容与地址不变。换地址旧址 301、换回、下线后两址 404、再发布后首次发布时间与更新时间不变。8 线程对 6 篇做 1200 次随机保存 / 发布 / 下线 / 放弃，同时另一连接采样 507 次：「发布过的文章恰有一个当前地址」从未被破坏，无 500。数据库本身只保证「至多一个」，「至少一个」靠应用事务。
7. **迁移：通过。** PostgreSQL 16.16 上停在 0006 写入已发布、草稿、下线、带历史地址、无地址的数据后升到 0007：`posts`、`post_slugs` 两表内容指纹前后一致，回填的工作稿逐字相同、时间沿用，`alembic check` 无差异。`ec265ae` 的旧代码和用它构建的镜像（带 `AUTHOR_ACCOUNT_ID`）连升级后的库：`/readyz`、列表、详情、301、404 正常，写作地址 404。
8. **部署：按代码、模板和假 aws 通过；真实 AWS 未验证。** `base` 只增一个参数、一条条件权限、一个条件输出；`main` 上的脚本不读新输出。没运行 `infra` 时输出为 `None` → 传空串 → 应用栈不注入变量。`release.sh`、`rollback.sh` 读输出失败即停（见第 10 项变异）。`deploy/cfn/ci.yaml` 与工作流文件无改动，CI 角色没有 SSM 权限（有断言）。没有运行任何 aws 命令或 `deploy.sh` 子命令。
9. **放宽过的检查：没有发现检查被减弱。** 没有新增抑制注释或跳过标记，lint、类型、CI 配置无改动。既有部署断言的删改是改成更严的整列表相等和序号顺延。`admin-api.spec.ts` 里经站点的 503 用例（`2e1330f`）在 `6dd3fe5` 换成另一账号 403 `not_author`：经站点不再覆盖 503，后端集成测试覆盖，本次也实测过；这是协调者决定。`4adc571` 删掉「正文含控制字符得 400」一条用例、换成逐字保存并公开，与 D9 一致。放宽后：写作接口与公开接口对含全部 C0（NUL 除外）、DEL、C1 等的正文逐字返回，NUL 与单独代理项 400，单行字段仍拒绝；文章页与复制由 e2e 覆盖；经写作接口发布 256 组夹控制字符的注入写法，文章页没有脚本、事件属性或危险协议链接。渲染器代码没有改动。
10. **先失败后通过：抽查 9 条，8 条改坏即失败，1 条是兜底探测。** 每条改完 `git restore`，最后工作区干净。

    | 改坏什么 | 结果 |
    |---|---|
    | 去掉作者账号比对 | 3 failed / 27 passed |
    | 去掉两步验证检查 | 1 failed / 29 passed |
    | `Origin` 只要带了就放行 | 7 failed / 23 passed |
    | 去掉 `FOR UPDATE` | 9 failed / 99 passed |
    | 主键冲突不再转 `slug_taken` | 2 failed / 28 passed |
    | 去掉放弃修改空操作 | 3 failed / 20 passed |
    | `release.sh` 读不到输出当空串 | 部署脚本测试 121 / 2 |
    | 站点请求体上限压到 100 KB | `make e2e E2E_ARGS=e2e/admin-api.spec.ts`：只有长正文一条失败（400），7 通过 |
    | 加一个不带守卫的 `/admin` 路由 | 372 passed（即 W1） |

11. **依赖：通过。** 安装版本与许可证与上文表一致（PyJWT 2.15.1 MIT、cryptography 51.0.1 Apache-2.0 OR BSD-3-Clause、httpx 0.29.0 BSD-3-Clause 等 11 项）。按 CI 的写法跑 `pip-audit`：No known vulnerabilities found；`pnpm audit --audit-level=high`：No known vulnerabilities found。前端依赖无改动。本机没有 gitleaks，没跑（CI 会跑）。
12. **记录：没有发现把未批准事项写成 owner 已批准。** 「协调者决定」「Agent 自定」「需 owner 认可」的条目都按原身份记录。写成 owner 批准的是规划阶段的 D4、D16、D19、D20、更简单备选和 `arch.md` 两处 SSM 例外；这些事件本身验证者无法独立核实。`arch.md` §7、§8 的具体措辞仍列在「需 owner 认可」。实施会话先定后记的几项（放弃修改、过期版本删除、控制字符、`savedAt`、文案、改错编号、措辞）按未批准处理。
13. **上线步骤：命令、目录、预期输出与脚本一致（S1、S3 两处小瑕疵），没有实际运行。** `DEPLOY_ENV_FILE=../../deploy/deploy.local.env` 从本 worktree 根目录指向主检出；`infra.sh` 成功时打印「作者账号编号已写入 …」和「监听器快照正常（…，新增 0 张）」；重跑发布用 `deploy.yml` 的 `mode=release`。线上隐私政策原文、登录页与 `/api/auth/session` 的行为没有访问核实。**第 4 步要用本 worktree：运行 `infra` 之前不要清理它。**

### 检查

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` | 退出 0，一次通过：pytest 372、vitest 175、部署脚本 123 / 0；actionlint 未安装跳过 |
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make e2e` | 退出 0，一次通过：140 passed、4 skipped |

派单 worker 补记：第一次开验证会话时根目录错开在主检出（终端的默认目录），约 70 秒后发现并停掉，没有写任何文件；它停掉前约 9 秒在本 worktree 发起过一次 `make check`，随会话一起中断，没有结果，停掉后没有查到它留下的进程、容器或网络。上表是重开后的会话的结果。

两次全量没有失败。结束时负载一度到 157（8 核，进程靠前的是本机安全软件扫描）。第 10 项里那次 e2e 子集失败是变异造成的预期结果；其中后端与部署脚本的变异测试（含两次全套）直接运行、没有加锁，当时没有别的重任务由本会话在跑。

`main..HEAD` 的作者与提交者邮箱全是 noreply（唯一非 `users.noreply` 的是 `ec265ae` 合并提交的 GitHub `noreply@github.com`）。

### 过 G2 还需要 owner 做什么

**看这 5 处代码**

| 位置 | 管什么 |
|---|---|
| `apps/api/app/core/admin.py:37-44` | 两步验证和「只有作者账号」 |
| `apps/api/app/core/admin.py:31-35` | 别的网站不能替你写 |
| `apps/api/app/core/auth.py:69-76` | 登录令牌怎么验真 |
| `deploy/lib/common.sh:117-121` | 发布时读不到作者配置就停下，不清掉线上的 |
| `deploy/cfn/base.yaml:226-233` | 线上新增的唯一一条权限 |

**要决定的事**

1. 以后新加写作功能时如果忘了上锁，现在没有自动报警。要不要合并前补一条测试？**推荐：补**（只加测试，不改功能）。
2. 删一篇发布过的文章时，即使手里是旧版本，系统回答「只能下线」而不是「内容已在别处修改」。**推荐：接受**，并让规格补上这句。
3. 发布、下线、放弃修改会让这篇文章排到后台列表最前面。**推荐：接受**。
4. 报错和部署提示的中文文字、标题等单行框不收看不见的控制字符、编号填错时的改法、架构文档的两处措辞：这些是 Agent 自己定的，还没经过你确认。**推荐：接受**。
5. 有一条浏览器级测试（登录服务连不上）换成了「别人的账号被拒」，前者仍在后端测。**推荐：接受**。
6. 合并就自动上线、没人点批准；理论上发布流水线的账号能间接读到你的作者编号。编号不是密码，知道它登录不了。**推荐：接受**。
7. GitHub 上 `main` 的必过检查没有包含 `check`（记录如此，本次没有去 GitHub 核实）。**推荐：加上**。

**要动手的事（按顺序）**：打开线上隐私政策，看到「打开写作后台或在那里操作时，博客会读取它」→ 合并前按 `deploy/README.md`「启用写作接口的上线步骤」在本 worktree 运行 `infra` 并输入编号 → 合并 → 上线后按第 6 步验证。

### 第 2 次

- 时间：2026-12-28（约 15:10–15:25 CST）
- commit：`b3a548d`（工作区干净）
- 上下文：新上下文，验证者没有参与实施和修复；没有开子代理
- 范围：只查 `d2c087b` 之后的 `0103114`（只加测试）和 `b3a548d`（只改文档）
- 结论：**CRITICAL 0，WARNING 0，SUGGESTION 5**。只核对和记录，没有改代码。

#### 第 1 次问题的处理结果

| 编号 | 结果 |
|---|---|
| W1 新写作路由没有守卫时无兜底 | **已解决**。常见的漏法（挂在 `api_v1`、直接挂在应用上、带路径参数的写接口）都让新用例失败。仍有几种不常见的漏法，见下面 S5–S8 |
| W2 过期版本删除发布过的文章 | **已解决**。`specs/post-authoring/spec.md:163` 写明例外，Scenario 在 `:180-183`；来源待 owner 在 G2 确认 |
| S1 合并前提引旧的隐私政策字样 | **已解决**。`tasks.md`、`plan.md`、`design.md` 两处都改成「打开写作后台或在那里操作时，博客会读取它」，与 `deploy/README.md:427` 一致 |
| S2 只差首尾空白时放弃修改 | **已解决**。`specs/post-authoring/spec.md:250`，Scenario 在 `:261-264`；来源同 W2 |
| S3 「改掉写错的编号」没写目录 | **已解决**。该小节写明「本节的命令都在主检出的根目录运行」 |
| S4 发布、下线、放弃的响应丢失 | **已转出**。按协调者转述：已转给写作页面的 worker 并写进它的规划（没收到响应时先读最新状态）。验证者没有去别的 worktree 核对 |

#### 本次问题（都是 SUGGESTION，均待答复）

- **S5** `apps/api/tests/integration/test_admin_access.py:376`：路径参数一律换成 UUID，不带守卫的 `GET /admin/posts/{rest:path}` 会被前面的 `/posts/{post_id}` 接走，用例照样通过（31 passed），而匿名请求 `/api/v1/admin/posts/a/b` 得 200。
- **S6** `test_admin_access.py:348`：只认以 `/api/v1/admin` 开头的注册路径，挂载在 `/api/v1` 上的子应用里的 `/admin/hidden` 不在清单里（匿名 200），新用例不失败；同文件另有 7 项因该挂载盖住探针路由而失败，这是顺带发现，不是专门的检查。
- **S7** `test_admin_access.py:374`：只用匿名请求，守卫只验登录、不验两步验证和作者账号的新路由能通过（31 passed，非作者且未过两步验证得 200）。建议以后再补一轮「已登录的非作者得 403」。
- **S8** `test_admin_access.py:377`：请求不带请求体，只挂 `Depends(require_author)`、没用 `AuthorRoute` 的路由能通过（31 passed）；匿名发坏 JSON 得 400 而不是 401。处理函数没有执行，不是越权。
- **S9** `specs/post-authoring/spec.md:163`：列出的两个例外之外，重复删除已删草稿不论版本号返回 204（`apps/api/app/content/admin_service.py:294-295`）；`spec.md:123` 已写「重复删除返回 204」，只是两处没有互相指明。

#### 依据

1. **W1 改坏试验**。每种单独做，只跑 `test_admin_access.py`，做完 `git restore`，每次之后 `git status --porcelain` 为空。

   | 临时改动 | 新用例 | 整个文件 |
   |---|---|---|
   | `api_v1` 上加 `GET /admin/oops` | 失败（得 200） | 1 failed / 30 passed |
   | 应用上直接加 `POST /api/v1/admin/direct` | 失败（得 200） | 1 failed / 30 passed |
   | 加 `DELETE /admin/posts/{post_id}/oops` | 失败（得 200） | 1 failed / 30 passed |
   | 子应用挂载在 `/api/v1` | 通过（S6） | 7 failed / 24 passed |
   | `GET /admin/posts/{rest:path}` | 通过（S5） | 31 passed |
   | 只挂依赖、不用 `AuthorRoute` | 通过（S8） | 31 passed |
   | 守卫只验登录 | 通过（S7） | 31 passed |

   另试过在 `on_startup` 里注册路由：本应用用 `lifespan`，该路由没有生效（404），不算漏法。

   路由清单取自应用实际注册的路由（`iter_route_contexts(app.routes)`）。用例实际遍历的清单，共 8 个，与 `app.openapi()` 里的 admin 接口一致：`GET /api/v1/admin/posts`、`POST /api/v1/admin/posts`、`GET /api/v1/admin/posts/{post_id}`、`PUT /api/v1/admin/posts/{post_id}`，以及 `POST /api/v1/admin/posts/{post_id}/` 下的 `publish`、`unpublish`、`discard`、`delete`。

2. **W2、S2 规格与实现**。
   - 删除：`admin_service.py:296-298` 先判断是否发布过、再比版本号。用例 `test_admin_unpublish_discard.py:267` `test_删除草稿__发布过的不能删`：已发布与下线各一篇，当前版本 2，用 2 和 1 删除都得 409 `not_draft`，列表与地址不变。
   - 放弃修改：`admin_service.py:278-280` 没有修改时直接返回。用例 `test_admin_unpublish_discard.py:176` `test_放弃修改__没有可放弃的改动时什么都不变`（内容相同，已发布），`:199` `test_放弃修改__只差首尾空白时工作稿保持原样`（已发布与下线，断言版本、内容、响应前后一致）。「下线且内容完全相同」没有单独用例，走同一分支。
   - 来源：`design.md`「规格补充（G2 前）」和「Implementation Evidence」都写「协调者建议，2026-12-28，待 owner 在 G2 确认」，没有写成已批准。

3. **S1、S3 旧字样**。`git grep` 搜「打开写作后台时才读取」和「才读取」，只剩一处：本文件第 1 次的 S1 条目（记录当时发现了什么，按要求不改）。另外「实施前核对」里「design D16 引的字样不同……规划不改」一句没有引旧字样，是实施前的历史记录。

4. **改动范围**。`git diff --numstat d2c087b b3a548d` 共 7 个文件：1 个测试文件（+42）、`deploy/README.md`（1 行）、`openspec/changes/add-author-api/` 下 5 个文档。`apps/api/app`、`apps/web`、`deploy/deploy.sh`、`deploy/lib`、`deploy/cfn`、`deploy/tests`、`scripts`、`.github`、`Makefile` 无差异。「## OpenSpec Verify」起到文件末尾（含「## Baseline Compliance」）在 `d2c087b` 与 `b3a548d` 的 SHA-256 相同。`b3a548d` 对本文件的改动只有两处，都在「Implementation Evidence」：在三处改动之后插入「verify 之后按协调者要求做的改动」8 行；「与计划不一致之处」的隐私政策引文一条改写 1 行（原说旧引文仍在，现说已改）。

#### 检查

| 命令 | 结果 |
|---|---|
| `lockf -k -t 3600 /tmp/curryxu-full-check.lock make check` | 退出 0：pytest 373 passed，vitest 19 个文件 175 passed，部署脚本 123 / 0；actionlint 未安装跳过 |
| `openspec validate add-author-api --strict` | valid |
| `make e2e` | 没有重跑（实现与前端未改；推送后由 CI 跑） |

改坏试验在 `make check` 之前做完，两者没有同时跑。两个提交的作者与提交者邮箱都是 noreply。

#### 对第 1 次「过 G2 还需要 owner 做什么」的更新

决定事项 1（补测试）已做；事项 2 的规格已补，仍待 owner 确认。其余事项和动手步骤不变。

### 第 3 次

- 时间：2026-12-28
- commit：`6f5cace`（工作区干净）
- 上下文：派单 worker 自己核对，没有另开会话；没有参与实施和修复
- 范围：只查 `6f5cace`（守卫用例加两轮、规格补半句、实施记录）
- 结论：**CRITICAL 0，WARNING 0，SUGGESTION 1**。通过。

依据：

- `git show --stat 6f5cace` 只有 `test_admin_access.py`、`specs/post-authoring/spec.md`、`verification.md`，实现没有改动。
- 临时在 `api_v1` 上加只验登录的 `GET /admin/login-only`，跑 `test_admin_access.py -k 每一个注册`：非作者、作者未过两步验证两条失败，匿名一条通过（2 failed / 1 passed）。`git restore` 后 `git status --porcelain` 为空。
- 规格半句「重复删除已删除的草稿返回 204」与同文件「删除草稿」的「重复删除返回 204」一致。第 2 次的 S5、S7、S9 已处理，S6、S8 按实施记录由协调者决定不做。
- SUGGESTION：`test_admin_access.py:378` 在路由返回 JSON `null` 时以 `AttributeError` 失败，不是断言失败；照样拦得住，只是报错不直观。
- `make e2e` 没有重跑。

### owner 对 G2 的答复

待办 79 事件 e2196（2026-12-28），原话：

> 写作接口的代码看过，那 9 件小事也认可，可以通过验证关卡吗? → 通过，按建议做
> 复查通过后，可以推送写作接口的分支并开 PR 吗? → 可以，推送并开 PR

认可的 9 件（e2183 列出，对应来源已在 `design.md` 改为「人确认（owner 2026-12-28）」）：

1. 发布过的文章删除，不论版本号都是 `not_draft`。
2. 只差首尾空白算没有修改。
3. 发布、下线、放弃会刷新 `savedAt`，列表顺序随之变化。
4. 标题、摘要、地址不许有换行和控制字符；正文只拒绝存不进去的。
5. 接口错误的中文文案。
6. 改错编号用覆盖参数加 `restart`。
7. 测试用的假登录服务提前建，经站点的 503 用例换成 403 `not_author`。
8. 没有人工审批后，合并进 `main` 的工作流改动理论上能读到作者账号编号，接受这个风险。
9. 项目文档按现状改的几句（README、`arch.md` 的发布和账号部分）。

没有列出的决定保持原来源；`infra.sh` 的提示文案没有单独列给 owner，仍是「Agent 自定」。上文第 1、2 次记录里的「待确认」「待定」是当时的状态，没有回改。

## Baseline Compliance

核对于 `27f9ef1`。适用：`docs/baseline/arch.md`。`docs/baseline/design.md`（界面规范）不适用：没有界面改动，`apps/web/src` 只改了生成的客户端与测试。

| 条款 | 结果与依据 |
|---|---|
| §1 技术栈 | 符合：FastAPI、SQLAlchemy 异步、Alembic |
| §1、§7 密钥放 Secrets Manager | 偏离：SSM SecureString（D4；记录为 owner 2026-12-27 批准），`arch.md` 两处已注明 |
| §2 绿灯 | 符合：`make check`、`make e2e` 退出 0 |
| §3 分层与依赖方向 | 符合：`content` 只依赖 `content` 与 `core`，SQL 语句只在 `repositories.py`，`admin_service.py` 不导入 FastAPI；分层测试通过 |
| §3 接口约定 | 符合：admin 前缀、problem+json、分页默认 10 最大 50、`private, no-store`；`openapi.json` 相对 `ec265ae` 只增 6 个路径，无删改 |
| §3 数据库约定 | 符合：只新增 0007（加表、回填），旧迁移未改；`timestamptz`、含 `created_at` 与 `updated_at`、无新外键；`alembic check` 无差异 |
| §3 个人数据 `user_id` | 不适用（D14） |
| §4 Python | 符合：ruff、mypy strict 通过；取公钥超时 3 秒；领域异常转 problem+json；无 `print`、拼接 SQL、新增抑制注释；日志实测无令牌与编号 |
| §4 TypeScript | 符合：eslint、prettier、tsc 通过 |
| §5 测试 | 基本符合：真实 PostgreSQL、假公钥接口、不访问真实服务；部分用例名不带 Requirement / Scenario 名 |
| §7 账号、权限、输入、CORS、依赖 | 符合：服务端判权、`amr` 须含 `mfa`、参数化查询、展示端消毒未改且实测、admin 无 CORS 头、依赖扫描无高危 |
| §8 发布与回滚 | 迁移只扩展、回滚不降库（实测旧版本可用）；「PR 必须通过 `make check`」与 GitHub 必过检查不含 `check` 不一致（记录如此，非本次引入，见决定事项 7） |

## 推送后的 CI（PR 8，`9b222bc`）

- `check`、`e2e`、`sdd-check` 通过；`security` 失败：gitleaks 在 478 个提交里报 1 处，`apps/api/tests/integration/test_credential_privacy.py:78`（提交 `0c535f2`）。解开是假令牌（头部 `{"alg":"RS256","kid":"none"}`、载荷 `{}`、签名为 `sig`），不是密钥。同一作业里排在它后面的 actionlint 因此没有运行。
- 此前各轮验证本机没装 gitleaks，没有发现。
- Agent 自定（待协调者与 owner 认可，这是对扫描放宽一个字面量）：按仓库已有写法，在 `.gitleaks.toml` 只放行这一个完整字符串。历史里的值改测试抹不掉，改写历史需要强制推送，不采用。
- 本地用校验过的 gitleaks v8.30.1 复扫：改前 1 处，改后无；另一个只差签名的假令牌仍报 1 处。
