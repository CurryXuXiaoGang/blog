# Implementation Plan: add-open-writing

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。步骤用 RED → GREEN → Verify → Commit。

Spec: openspec/changes/add-open-writing/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 登录的人填笔名、同意守则就能写；站长这条路不放宽；默认关着。

**Architecture:** 身份判断集中在 `core/admin.py` 一处；开始写作在 `content/authors/`，走读者守卫。

**Tech Stack:** FastAPI、SQLAlchemy 2 异步、Alembic、CloudFormation、Next.js 16 / React 19、pytest、Vitest、Playwright。零新依赖。

## 实施前置

`add-post-review`、`add-post-reactions`、`add-author-data-rights` 已合入 main；开工前按合入后的代码核对本计划里的函数名，并确认 `app.state.account_cleanups` 同时有 `erase_deleted_account`（写已注销标记）和 `account_cleanup`（清作者内容）：两个分支都改了 `main.py` 这一行，合并时容易只剩一个，少了任何一个都不能开工。

## Global Constraints

- design.md「谁能做什么」那张表是判断对错的唯一标准。
- 「**权限只在服务端校验**」「`core` 不得依赖 `content` 或 `tools`」「`repositories` 是**唯一**发 SQL 的地方。」「迁移必须向前兼容」「已应用的迁移文件不得修改」
- 锁的次序：`lock_account` → `lock_quota("writers")` → 名单行 → 内容。`add-profile-review` 已合入时，`create_profile` 里先拿 `lock_quota("pen-names")` 再查别人等待通过的笔名，排在名额锁之后，并加测试。`lock_quota("writing-stops")` 只有停写会拿，排在名单行之后，不会成环。
- 账号编号不进日志、响应、测试快照；不新增日志。
- 「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」
- 开关关着时现有测试一条都不改（名单里的人能写的那几条除外，逐条写明原因）。
- 新文字中英文一起加；组件里禁止写死色值、字号、间距；320px 无横向滚动；可点区域 44×44。
- 锁的每一处都要先证明去掉它测试会失败，再放回来。
- `app.state.account_cleanups` 两个清理都在，由测试断言；新表随注销删除。
- 现有测试里名单中的作者要能写，改用测试助手里「开放写作已生效」的应用，断言不改（design D22）；逐个文件记进 verification.md。
- 后端测试命令加 `-v -o faulthandler_timeout=150 -o faulthandler_exit_on_timeout=true`；Vitest 加 `--maxWorkers=2`；一次只跑一份要数据库或浏览器的。
- 端到端由 GitHub 在草稿 PR 上跑整套（协调者决定，2027-01-02）：用例照写；本机等 5 分钟还没轮到就不等，取消自己起的排队，接着做后面的 Task。「先看到失败」能用单元或集成测试证明的用它们证明；只能用端到端证明的，在 verification.md 写明「在 GitHub 上第一次跑」，不写成看到过失败。
- 端到端「中间一篇的版式」差 84 像素会随机失败：存下完整输出并记进 verification.md，再重跑，不改断言。
- 「草稿和下线的文章不会出现在公开列表里」失败：先存完整输出到 `.superpowers/`，停下报告，不要重跑盖过去。
- 不打开任何开关；不运行 `deploy/` 下会连线上的脚本。
- 「**绿灯 = `make check` 通过。**」：整套由 GitHub 在草稿 PR 上跑。

## 分工（2027-01-02，design D25）

Task 6、7、8 由页面会话在 `feature/add-open-writing-web` 做，只改 `apps/web`（不动生成的客户端与 `serverReasons.json`）；Task 8 里的 `scripts/e2e.sh` 如果要改，由本分支改。本分支的次序是 1、2、3、4、5、10、11、9；Task 9 在页面合回来之后做。`tests/unit/test_guidelines_version.py` 也在合回来之后加。

## Tasks

### Task 1: 存储与开关
- OpenSpec tasks: 1.1、1.2
- Proves: open-writing / 开放写作开关（默认关闭、只开了一个开关、没有配置站长）
- Files: Create `apps/api/alembic/versions/<日期>_<接在 main 最后一个后面>_open_writing.py`；Modify `app/core/writers/models.py`、`app/core/config.py`、`deploy/cfn/app.yaml`、`deploy/release.sh`、`deploy/tests/assert_templates.py`、`deploy/tests/run.sh`；Test `tests/integration/test_migrations.py`、`tests/unit/test_config.py`
- Interfaces: `AuthorAccount.guidelines_version: str | None`；`class WritingStop(Base): user_id; stopped_at`；`Settings.open_writing_enabled: bool = False`（空串算关）；`Settings.open_writing: bool`（property，D3 的三个条件）；参数 `OpenWritingEnabled`，环境变量 `OPEN_WRITING_ENABLED`
- RED: 三个条件 8 种组合只有一种为真；`writing_stops` 恰两列；应用栈参数默认 `false` 且发布时显式传。
- GREEN: 照 `AuthorProfilesEnabled` 的写法。
- Verify: `uv run pytest tests/integration/test_migrations.py tests/unit/test_config.py`；`make deploy-check`
- Commit: `feat: add the switch and storage of open writing`

### Task 2: 守卫
- OpenSpec tasks: 1.3、1.5
- Proves: post-authoring / 写作接口只对作者开放；open-writing / 导出与退出始终可用、打开过再关掉
- Files: Modify `app/core/admin.py`、`app/core/writers/{__init__,repositories}.py`、`content/author_data/router.py`；Create `tests/integration/test_open_writing_access.py`；Modify `tests/integration/{admin_client,test_admin_access,test_author_leave,test_author_export}.py`
- Interfaces: `async def find_writer(session, user_id) -> WriterRecord`（`listed: bool`、`stopped_at: datetime | None`）；`require_author(request)`、`require_member(request)`、`class MemberRoute(APIRoute)`；403 的 `writing_stopped` 带 `params={"stoppedAt": <秒>, "canLeave": 1 或 0}`
- 已核对：现在的 `identify` 在认站长之前就要求 `mfa`，`AuthorRoute` 与 `_MyDataRoute` 都先调它；改成只对站长要求，`run_write` 仍在收请求体前拒绝未登录、来源不对和没过验证的站长。没有配置站长时不查库，按「没开始过，开关关」答复。
- RED: 权限表逐格参数化，遍历 `_admin_operations` 的每个路由；没过两步验证的站长在开关开、关、名单里碰巧有站长编号三种情况下都是 mfa_required；站长草稿的标题不出现在任何别人的响应里；过了两步验证的站长读 `/admin/my-data` 与导出是 200；停写后退出的人导出得 writing_stopped。
- GREEN: 次序：Origin → 验令牌 → 是站长则只看 `mfa` → 已注销 401 → 查名单与停写 → 按表返回。没开始过且开关关着：没有 `mfa` 标记回 mfa_required，有则回 not_author，与开放前相同。`require_member` 与 `require_author` 共用「先认站长」这一段（站长没有名单行，只看 `mfa`）；别人则放行停写与关闭，要求名单里有行，没有行时：有停写记录回 writing_stopped，否则与 `require_author` 相同。测试助手 `build_app` 加 `open_writing` 参数，默认关。
- Verify: `uv run pytest tests/integration/test_open_writing_access.py tests/integration/test_admin_access.py tests/integration/test_author_leave.py tests/integration/test_author_export.py tests/integration/test_review_read.py`
- Commit: `feat(api): admit whoever has started writing, and the owner as before`

### Task 3: 停写与写请求互斥
- OpenSpec tasks: 1.4
- Proves: open-writing / 停写的人不能重新开始
- Files: Modify `app/core/writers/{repositories,service}.py`；Create `tests/integration/test_writing_stops.py`
- Interfaces: `async def stop_writing(session, user_id, now) -> datetime | None`（None：名单里没有这一行，什么都没写）、`async def resume_writing(session, stopped_at) -> bool`（都不提交）；`hold_membership(session, user_id, *, by_owner: bool = False)`：拿到行锁后再查 `writing_stops`，在则抛 403 `writing_stopped`；只有站长处理提交的两条路径（`publish_reviewed`、`give_back`）传 `by_owner=True`，只锁行、不查停写
- RED: 停写与保存、提交、上传各一条同时到达：要么写成功在先，要么 403；同一秒停两个人得到不同时间；恢复删掉整行；没有的时间恢复返回 False；停写后、开关关掉后，待审核列表与总数里仍有他的提交（`_waits_as_submitted` 只看名单行，不得加停写条件），站长通过、退回都成功；停掉没开始过、已退出、已注销的账号都返回 None，`writing_stops` 里没有它；站长通过时作者刚退出，得到 409 `review_gone`，没有未处理的异常。
- GREEN: `stop_writing`：`lock_account` → `lock_member(exclusive=True)`，没有行就返回 None → 已停写则返回原时间 → `lock_quota("writing-stops")` → 取整到秒，已有人用就加一秒直到没人用 → 插入。
- Verify: `uv run pytest tests/integration/test_writing_stops.py tests/integration/test_author_leave.py`
- Commit: `feat(api): stop one account from writing, and let it back`

### Task 4: 开始写作
- OpenSpec tasks: 2.1
- Proves: open-writing / 开始写作、写作账号名额、只看不存
- Files: Create `app/content/authors/start_router.py`、`start_service.py`、`app/core/writers/guidelines.py`、`tests/integration/test_start_writing.py`；Modify `app/content/authors/{service,repositories,schemas}.py`、`app/core/quota/limits.py`、`app/router.py`
- Interfaces: `GET /api/v1/open-writing -> {guidelinesVersion}`（公开，不查库，关着 404）；`POST /api/v1/me/writing {name, handle, bio, guidelinesVersion, agreed: true} -> OwnProfile`，新建 201、已有 200；`create_profile(session, user_id, *, handle, name, bio) -> AuthorProfile`；`GUIDELINES_VERSION: str`；`MAX_WRITERS = 200`；code 见 design D26（字段的错在 `validation_failed` 的 `errors` 里）：`guidelines_changed`、`writers_full`、`start_limit`、`owner_writes`；`app.state.start_rate = KeyedWindowCounter(3, 86400)`，只在真的新建时计
- RED: 规格每个场景；三个条件缺任一时，未登录、站长、普通账号请求开始写作都是 404，且没有验过令牌、没有开事务；同时提交两次只有一份；199 个时两人同时开始一成一败；主页地址与退出同时发生时不会重新分出去；只读各页后扫描全部表找不到账号编号。
- GREEN: 路由类在守卫之前先看 `settings.open_writing`，为假直接 404。之后一个事务：`begin_write`（账号锁、拒绝已注销）→ 是站长 409 → 停写 403 → 已在名单返回现有资料 → `lock_quota("writers")` 数行 → 插名单行 → `create_profile` → 再查一次 `is_handle_retired` → 提交。笔名规则用现有 `_name_error`；账号编号恰为 `removed`、`departed` 的按没有权限拒绝。`start_rate` 加进 `app.state.account_counters`；退出时不清它。公开 GET 照 `cached_json`。
- Verify: `uv run pytest tests/integration/test_start_writing.py tests/integration/test_author_profiles.py tests/unit/test_reasons_registered.py`
- Commit: `feat(api): let a signed-in reader start writing`

### Task 5: 与注销、退出互斥，编号只在规定的地方
- OpenSpec tasks: 2.2、2.3
- Proves: open-writing / 开始写作与注销同时发生；integration-curryxu / 两条
- Files: Modify `app/content/author_data/service.py`；Test `tests/integration/{test_account_events,test_author_leave,test_credential_privacy}.py`
- Interfaces: `account_cleanup` 与 `leave` 第一步 `lock_account`；注销清理另删 `writing_stops`，退出不删
- RED: 退出写作以后再读 `/admin/my-data`，四种身份依次得到 not_started、writing_stopped、mfa_required、not_author，被停写还没退出的得到 200（tasks 3.6 的服务端部分）；`app.state.account_cleanups` 恰含读者与作者两个清理；停写与退出、开始与退出、四种一起到达各一条，结束后扫描全部表；开始写作停在提交前，注销通知到达，两者结束后扫描全部表只剩已注销标记；先证明去掉 `lock_account` 这条会失败；`[erase_deleted_account, account_cleanup]` 与反过来两种登记次序都过，并断言已注销标记确实写下了；整条流程（开始、写、提交、通过、停写、退出）后编号只在规格列出的表里，DEBUG 日志没有。
- GREEN: 见 Interfaces。
- Verify: `uv run pytest tests/integration/test_account_events.py tests/integration/test_author_leave.py tests/integration/test_credential_privacy.py`
- Commit: `fix(api): leave nothing behind when an account is deleted while it starts writing`

### Task 6: 守则页与首页入口
- OpenSpec tasks: 3.2、3.3、3.7
- Proves: open-writing / 作者守则页、默认关闭、开放后不说博客是某一个人的；post-authoring / 首页的写文章入口、写作页面外壳与收录
- 标签页、归档页、订阅说明页的说明归 `update-page-descriptions`：这里不改它们；它还没合进来时，「不说是某一个人的」那条测试先只覆盖其余页面，并在 verification.md 记「等它合入后补三页」。
- Files: Create `apps/web/src/app/write/guidelines/page.tsx`、`features/open-writing/{index.ts,guidelines.ts,Guidelines.tsx,open-writing.module.css}` 与测试、`features/open-writing/guidelines.approved.md`（定稿全文，只供测试比对）；Modify `src/app/page.tsx`、`features/post-authoring/WriteEntry.tsx` 与测试、`src/proxy.ts`、`next.config.ts`、`lib/i18n/messages.ts`；Test `apps/api/tests/unit/test_guidelines_version.py`
- Interfaces: `guidelines.ts` 导出 `VERSION`、`zh: string[]`、`en: string[]`；`WriteEntry({ className, open })`：`open` 为真时始终渲染，`signed-out` 时 `href` 为 `loginUrl(authUrl, 站点/write)`，其余 `/write`；为假时与现在相同；首页在服务端问 `GET /api/v1/open-writing` 得到 `open`，读不出按假；`proxy.ts` 对 `/write/start`、`/write/guidelines` 先问 `GET /api/v1/open-writing`，404 即回不存在页
- RED: 关着时首页 HTML 与改动前相同、两页 404；开启时标签页、归档页、文章页仍没有指向 /write 的链接（现有 e2e「公开页面没有入口」按规格改；同一条需求里 /write 与 /write/images 不收录、初始页面与 Cookie 无关的现有测试保留不动）；读不出开关时没登录的人看不到入口；生效时各公开页面中英文的正文、说明、分享字段与结构化数据里都没有「curry 的博客」一类的话；`signed-out` 指向登录页且 `next` 是 `/write`；中英文条数相同、不超过 10 条；网页与后端版本号一致（pytest 读网页文件，照 `test_reasons_registered.py`）。
- GREEN: 守则用主人定稿，逐字比对，`VERSION` 为 `2027-01-01`；`robots` noindex。
- Verify: `pnpm --dir apps/web exec vitest run src/app src/features/open-writing src/proxy.test.ts`；`uv run pytest tests/unit/test_guidelines_version.py`
- Commit: `feat(web): show the way to writing and its guidelines`

### Task 7: 开始写作页与写作页说明
- OpenSpec tasks: 3.1、3.4、3.6
- Proves: open-writing / 开始写作；post-authoring / 身份不够时的页面；author-data / 退出的回应丢了也认得出
- Files: Modify `features/author-data/DataPanel.tsx` 与测试；Create `apps/web/src/app/write/start/page.tsx`、`features/open-writing/StartForm.tsx`；Modify `lib/{admin-api,reader-api}.ts`、`features/post-authoring/{AuthNotice.tsx,saveController.ts,messages.ts,serverReasons.json}` 与测试；生成接口客户端
- Interfaces: `AdminFailure` 加 `not_started`、`writing_paused`、`{kind: 'writing_stopped'; stoppedAt: number}`，都算身份失败；时间按 Asia/Shanghai 显示到秒
- RED: 退出丢了回应后再问得到 not_started、writing_stopped、mfa_required、not_author 各一条都显示「已退出写作」，先证明现在的代码误报前三种；200、401、断网、500 各一条不显示；第二次点退出直接得到这四种时同样算；规格每个场景的中英文文字；不勾选不发请求并说明原因；失败保留输入、焦点到第一个错误；「先填一下笔名」的链接是普通 `<a>`，显示它时没有预取（照 `WriteEntry` 的做法）；表单控件都没有 `name`（D24）；编辑途中变成停写时输入与本机备份都在；`/write/start` 已开始过的人直接到 `/write`。
- GREEN: 文字照 design.md 的「页面文字」表；「同意」链接用页脚已有的用户协议与隐私政策地址。
- Verify: `pnpm --dir apps/web exec vitest run src/lib src/features/open-writing src/features/post-authoring src/app/write`；`make api-contract`
- Commit: `feat(web): start writing with a pen name`

### Task 8: 端到端
- OpenSpec tasks: 3.5
- Proves: open-writing / 首页的写文章入口、开始写作、只看不存
- Files: Create `apps/web/e2e/open-writing.spec.ts`；Modify `e2e/{auth,seed}.ts`、`scripts/e2e.sh`
- Interfaces: e2e 的 API 默认不开开放写作（design D23），`seed.ts` 加 `openWriting(on)`：带着环境变量重建 api 容器并等它就绪；要名单里的作者能写的文件在 beforeAll 打开、afterAll 关回；`auth.ts` 加没有两步验证的普通账号
- RED: 首页 → 登录 → 开始 → 新建 → 提交；320px、390px、键盘、axe；390 与 1280 宽、中英文各截一套图放 `.superpowers/shots/`；生效时逐页找「curry 的博客」一类的话；现有 e2e 的断言不改。
- GREEN: 无新实现；不过就修。
- Verify: 草稿 PR 上的整套 `make e2e`；本机 5 分钟内轮得到才跑 `make e2e E2E_ARGS="e2e/open-writing.spec.ts e2e/write-access.spec.ts e2e/layout.spec.ts"`。本机没跑时这个 Task 以用例写完、tsc 与 eslint 通过、`playwright test --list` 列得出用例为完成，tasks.md 3.5 留着不勾，状态文件写「端到端待 GitHub」；截图也留给派活的人补。
- Commit: `test(web): walk from the home page to a submitted post`

### Task 9: 基线、命名与收尾
- OpenSpec tasks: 4.1、4.2
- Proves: open-writing / 开放写作开关
- Files: Modify `docs/baseline/{prod,arch}.md`、`deploy/README.md` 与 design.md 清单里的代码文件；Create `openspec/changes/add-open-writing/verification.md`
- Interfaces: 无
- RED: 无（文档与改名；改名靠现有测试守住）
- GREEN: 按清单逐条，在 main 现有的基线文字上改（PR 48、59 已改过，不盖掉）；增量与主规格逐条比对，以 main 为准（design「2027-01-02 与 main 对齐」）；deploy/README 写开关怎么开、怎么关、不得回滚到哪里、注销漏删的人工核对办法。
- Verify: `grep -rn "受邀\|invited" apps docs/baseline deploy`；草稿 PR 上的 `make check` 与 `make e2e`
- Commit: `docs: say who may write now`

### Task 10: 订阅源的固定文字
- OpenSpec tasks: 3.8
- Proves: feeds / 订阅源里的固定文字中英文写在一起、订阅源内容；author-profile / 维护自己的资料；author-data / 匿名文章的署名
- 在 Task 5 之后、Task 6 之前做，和网页无关。
- Files: Modify `app/content/feeds/service.py`、`app/content/authors/service.py`（保留笔名）；Test `tests/integration/{test_feeds_api,test_author_profiles,test_author_leave}.py` 与现有断言旧文字的用例
- Interfaces: 无新接口；`services.FORMER_AUTHOR` 仍是网页与接口用的那一份，不改
- RED: 开关两种状态下 subtitle、没有资料的作者、匿名作者各是中英文写在一处；站长的、没有资料的、匿名的三篇，条目 id 恰为 `urn:uuid:<文章编号>`，链接、published、updated、title、summary 与改之前的固定值相同；把笔名改成「已注销的作者 · former author」或「未署名 · unsigned」（不分大小写）被拒。
- GREEN: 三个常量。
- Verify: `uv run pytest tests/integration/test_feeds_api.py tests/integration/test_author_profiles.py tests/integration/test_author_leave.py`
- Commit: `feat(api): word the feed in Chinese and English at once`

### Task 11: 下载被拒的网址不写原因
- OpenSpec tasks: 3.9
- Proves: author-data / 网址里看不出某个人的状态
- 在 Task 8 之后、Task 9 之前做。先 `git fetch origin`、merge origin/main；还没有 `app/content/author_data/router.py` 的 `_back_to_page`（PR 47）就跳过：3.9 不勾，verification.md 与状态文件写「待 PR 47」，接着做 Task 9。
- 合进 PR 47 后，`author-data` 增量里的「导出自己的内容」要以 main 的新正文为底重写，只改「谁能下载」那半句，否则归档会把它的改动盖掉。
- Files: Modify `app/content/author_data/router.py`；Test `tests/integration/test_author_export.py`
- Interfaces: `_back_to_page(refused)`：code 不在 `{"export_busy", "export_limit", "export_spent"}` 时写 `refused`；不再带 `wait`
- RED: 参数化六种拒绝（unauthenticated、not_started、writing_stopped、mfa_required、not_author、storage_unavailable），断言 Location 逐字都是 `/write/data?refused=refused`；现在的代码会写出各自的原因。三种认识的各一条，没有 `wait`。PR 47 里断言旧网址的几处（带 `wait`、`unauthenticated`、`not_author`、`storage_unavailable`）是被本条取代的行为，改成新值，逐条记进 verification.md；其余断言不改。
- GREEN: 一个集合、一行判断。
- Verify: `uv run pytest tests/integration/test_author_export.py`；`pnpm --dir apps/web exec vitest run src/features/author-data`
- Commit: `fix(api): keep the reason of a refused download out of the address`

## Review Focus

1. 站长没过两步验证时，有没有任何一条路落到普通作者，或往库里写站长的编号。
2. 开关关着时有没有任何可见变化。
3. 开始写作、停写、退出、注销两两同时发生，最后留下什么。
4. 别人的响应里有没有站长的草稿。
5. 被停写的人的提交有没有从待审核列表里消失。
6. 守则有没有一个字和定稿不同。
7. 有没有哪个网址能看出某个人的状态。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1、1.2 | 1 |
| 1.3、1.5 | 2 |
| 1.4 | 3 |
| 2.1 | 4 |
| 2.2、2.3 | 5 |
| 3.2、3.3、3.7 | 6 |
| 3.1、3.4、3.6 | 7 |
| 3.5 | 8 |
| 3.8 | 10 |
| 3.9 | 11 |
| 4.1、4.2 | 9 |
