# Implementation Plan: add-writer-controls

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development（逐 Task 执行；本仓库禁止 Native / executing-plans）。

Spec: openspec/changes/add-writer-controls/
Execution: superpowers:subagent-driven-development
Standards: docs/sdd/sdd-standard.md、docs/baseline/README.md

**Goal:** 站长能停掉和恢复某个人的写作。

**实施前置**：`add-blog-admin` 已归档、`add-open-writing` 已合入 main。开工先核对 `stop_writing`、`resume_writing`、`writing_stops`、名单上限常量的实际名字与锁。另建工作区，从分支 `CurryXuXiaoGang/plan-blog-admin-2` 取本目录。

## Global Constraints

- 每个接口用 `app.core.admin.OwnerRoute`；别人得到的 404 与不存在的接口相同。
- 停写、恢复的对象只放请求正文。
- 响应、页面、日志里没有账号编号和邮箱；日志只有动作与内部编号。
- 锁的次序（design D10）：账号锁 → 名单行 → 停写队列 → 内容。停写不锁名单行：账号锁 → 停写队列（独占）；写请求在名单行之后共享停写队列。
- API 的中文句子登记在 `serverReasons.json`；中英文一起加；「禁止 `any`」；组件里禁止写死色值、字号、间距。
- 「**不 mock 数据库**」「测试名包含 Requirement 或 Scenario 的名称。」「**绿灯 = `make check` 通过。**」

## Tasks

### Task 1: 作者与停写的接口
- OpenSpec tasks: 1.1、1.2、1.3、1.4
- Proves: blog-admin / 停掉与恢复写作、后台操作的日志、下线任何一篇文章（被停写的人的文章）
- Files: Modify `apps/api/app/content/site_admin/{router,service,repositories,schemas}.py`、`tests/integration/{test_admin_access,test_site_admin_posts}.py`；Create `tests/integration/test_site_admin_writers.py`
- Interfaces: `SiteAdminService.list_writers(page, page_size)`、`stop(profile_id) -> datetime`、`resume(stopped_at) -> None`
- RED: 规格每个场景的接口部分；停写与退出、与注销同时到达；日志整行；注销后「已退出」里也没有他；站长自己的资料编号停写得 404；四种身份对三个新路由；响应里没有账号编号；锁超时按 D7 分三种代码。
- GREEN: 停写：由资料编号查账号编号（没有或为站长即 404）→ 账号锁 → `lock_stops(exclusive=True)` → `stop_writing`，返回 None 即 404 → 提交。恢复：按停写时间查账号编号 → 账号锁 → 查资料编号 → `resume_writing`，False 即 404 → 提交。提交后记日志。先 `limit_lock_waits(LOCK_SECONDS)`；按卡在哪把锁上回 429（design D7）：账号锁 `writer_leaving`，停写队列 `writer_busy`，其他 `review_busy`。
- Verify: `uv run pytest tests/integration/test_site_admin_writers.py tests/integration/test_site_admin_posts.py tests/integration/test_admin_access.py tests/unit/test_reasons_registered.py`
- Commit: `feat(api): let the site owner stop and resume a writer`

### Task 2: 「作者」一栏
- OpenSpec tasks: 2.1、2.2
- Proves: blog-admin / 后台的栏目、停掉与恢复写作、作者一栏的中英文
- Files: Create `apps/web/src/app/site-admin/authors/page.tsx`、`features/blog-admin/Writers.tsx` 与测试；Modify `features/blog-admin/{AdminShell.tsx,messages.ts,index.ts}`、`lib/admin-api.ts`、`lib/dates.ts`（现在只到分钟；`add-open-writing` 已加到秒的写法就直接用）；生成接口客户端
- Interfaces: `createAdminApi().writers(page)`、`.stopWriter(profileId)`、`.resumeWriter(stoppedAt)`
- RED: 规格每个场景的页面部分；当前栏 `aria-current="page"`；停写时间到秒、Asia/Shanghai；「现在 N 人，上限 200」的 N、200 取自接口；恢复得 404 时写已恢复过并重读；失败保留列表。
- GREEN: 复用 `ConfirmDialog`、`Pagination`、`ReadState`；进出后台用普通 `<a>`。核对代理与重写规则已覆盖 `/write/admin/authors`。
- Verify: `pnpm --dir apps/web exec vitest run src/features/blog-admin src/app src/proxy.test.ts`；`make api-contract`
- Commit: `feat(web): manage writers from the admin pages`

### Task 3: 端到端、手册与收尾
- OpenSpec tasks: 3.1、3.2、3.3
- Proves: blog-admin / 停掉与恢复写作、别人打开后台是不存在
- Files: Modify `apps/web/e2e/{blog-admin,admin-hidden}.spec.ts`、`deploy/README.md`、`docs/baseline/prod.md`；Create `openspec/changes/add-writer-controls/verification.md`；Modify 本 change 的 `specs/blog-admin/spec.md`
- Interfaces: 无
- RED: 作者与站长两个窗口：停掉 → 保存被拒并看到停写说明 → 恢复 → 能存。别人打开 /write/admin/authors 与 /no-such-page 相同。320px、键盘、axe。
- GREEN: 不过就修。开放写作在端到端里默认关着：本文件在 beforeAll 用 `add-open-writing` 的 `openWriting(true)` 打开，afterAll 关回。手册两句放在「急的时候先做什么」。对照当时主规格的「后台的栏目」：另一个 change 已归档的话，把两边并成一条（三栏、「文章与资料修改总数」，场景「切到作者」「文章和资料一起排」「超过一页」都在），改本 change 的增量后再 validate。
- Verify: `make e2e E2E_ARGS="e2e/blog-admin.spec.ts e2e/admin-hidden.spec.ts"`；草稿 PR 上的 `make check` 与 `make e2e`
- Commit: `test(web): stop and resume a writer end to end`

## Review Focus

1. 停掉以后有没有哪条写入的路还通。
2. 停写、恢复、退出、注销两两同时发生，最后留下什么。
3. 网址、响应、日志里有没有账号编号、邮箱，或能看出停了谁。

## Coverage: tasks.md → Plan Task

| tasks.md | Plan Task |
|---|---|
| 1.1、1.2、1.3、1.4 | 1 |
| 2.1、2.2 | 2 |
| 3.1、3.2、3.3 | 3 |
