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
- 终审修订按协调方要求把 `deploy/README.md` 上线步骤第 2 步的隐私政策引文换成线上现行措辞；design 的 D16、Migration Plan 和 `tasks.md` 说明仍是旧引文「打开写作后台时才读取」；合并前提本身不变。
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
